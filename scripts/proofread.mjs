#!/usr/bin/env node
/**
 * Thin bridge CLI converging `editor` 3-layer proofreading onto `Planners-note`:
 *   - push / --data: validate l1/l2/l3 against pure .md, translate to replace/flag, push to Planners-note
 *   - summary / --summary: read accepted/rejected/pending counts & rejected items from .planners-note/
 *   - verify-list / --verify-list: read checked flag items & detail/direction from .planners-note/
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlannersNoteApi, plannersNoteCliPath } from './lib/planners-note.mjs';

export const USAGE = `Editor Proofread Bridge (Planners-note)

Usage:
  node scripts/proofread.mjs push --data <review-data.json> [--surface] [--open] [--session <id>] [--runtime <local|antigravity>] [--json]
  node scripts/proofread.mjs summary <source.md> [--json]
  node scripts/proofread.mjs status <source.md> [--json]
  node scripts/proofread.mjs verify-list <source.md> [--json]
  node scripts/proofread.mjs --summary <source.md> [--json]
  node scripts/proofread.mjs --status <source.md> [--json]
  node scripts/proofread.mjs --verify-list <source.md> [--json]
  node scripts/proofread.mjs --help

Subcommands:
  push         Validate l1/l2/l3 data against source .md and push replace/flag suggestions to Planners-note
  summary      Read counts, rejected_items, verify_list, and tasks directly from .planners-note/
  status       Alias of summary (includes follow-up verification suggestions and dismissed flags)
  verify-list  List checked flag suggestions (with reason & detail/direction) standalone

--data <review-data.json> Required Schema:
  Top-level object: { article, l1, l2, l3 } (l1/l2/l3 are arrays; empty [] allowed)
  - article.title   (required, non-empty string)
  - article.source  (required, non-empty string path to source .md)
  - id (all layers) (required, globally unique slug matching /^[a-z0-9][a-z0-9-]*$/)
  - l1[] (replace): required: id, before (non-empty), after (string, != before)
                    optional: type, note, all (boolean), nth (int >= 0)
  - l2[] (replace): required: id, severity ("high" | "medium" | "low"), before (non-empty), after (string, != before)
                    optional: tag, note, all (boolean), nth (int >= 0)
  - l3[] (flag):    required: id, level (non-empty, e.g. 高/中/低 or high/medium/low),
                    context (non-empty), reason (non-empty), direction (non-empty; formatted into Planners-note neutral detail as "核查方向：...")
                    optional: anchor (non-empty override for matching), tag, nth (int >= 0)
  - Retired field:  do NOT pass "default" on l1/l2 (system always defaults to keeping original text).

Planners-note v2.0 Collaboration:
  - Local \`wait\` atomically claims waking tasks (no redundant \`tasks --take\` needed in local mode).
  - Dismiss resolved flags via the single canonical path: \`planners-note suggest <source.md> --dismiss <id>\`.
`;

class ProofreadError extends Error {
  constructor(message) {
    super(message);
    this.isProofreadError = true;
  }
}

const fail = (msg) => { throw new ProofreadError(msg); };

const VERIFY_DETAIL_PREFIX = '核查方向：';

function cleanTag(value) {
  return String(value || '').replace(/\s*·\s*L\d+\s*$/i, '').trim();
}

function formatVerifyDetail(direction) {
  const trimmed = String(direction || '').trim();
  if (!trimmed) return '';
  return /^核查方向[:：]/.test(trimmed) ? trimmed : `${VERIFY_DETAIL_PREFIX}${trimmed}`;
}

function stripVerifyDetailPrefix(detail) {
  return String(detail || '').replace(/^核查方向[:：]\s*/, '').trim();
}

function formatVerifyItem(s) {
  const detail = typeof s.detail === 'string' ? s.detail : '';
  return {
    id: s.id,
    exact: s.anchor?.exact ?? '',
    headingPath: s.anchor?.headingPath ?? [],
    prefix: s.anchor?.prefix ?? '',
    suffix: s.anchor?.suffix ?? '',
    reason: s.reason ?? '',
    detail,
    direction: stripVerifyDetailPrefix(detail),
    status: s.status,
  };
}

function requireNonEmptyString(value, where) {
  if (typeof value !== 'string' || value.trim() === '') fail(`${where} 必须是非空字符串`);
  return value;
}

function uniqueIds(items, layer) {
  const seen = new Set();
  for (const item of items) {
    const id = requireNonEmptyString(item && item.id, `${layer} 每一项的 id`);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) fail(`${layer} 的 id「${id}」只能用 a-z0-9-，且以字母数字开头`);
    if (seen.has(id)) fail(`${layer} 的 id 重复：${id}`);
    seen.add(id);
  }
}

function spanHunk(before, after) {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < before.length - prefix
    && suffix < after.length - prefix
    && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) suffix += 1;
  return {
    start: prefix,
    del: before.slice(prefix, before.length - suffix),
    ins: after.slice(prefix, after.length - suffix),
  };
}

function findAll(text, needle) {
  const out = [];
  if (!needle) return out;
  let pos = 0;
  while ((pos = text.indexOf(needle, pos)) !== -1) {
    out.push(pos);
    pos += 1;
  }
  return out;
}

function validateData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('review-data.json 必须是对象');
  if (!data.article || typeof data.article !== 'object') fail('缺 article');
  requireNonEmptyString(data.article.title, 'article.title');
  requireNonEmptyString(data.article.source, 'article.source');

  const allIds = new Set();
  for (const layer of ['l1', 'l2', 'l3']) {
    if (!Array.isArray(data[layer])) fail(`${layer} 必须是数组`);
    uniqueIds(data[layer], layer);
    for (const item of data[layer]) {
      if (allIds.has(item.id)) fail(`跨层 id 重复：${item.id}`);
      allIds.add(item.id);
    }
  }

  for (const item of data.l1) {
    if ('default' in item && item.default !== undefined) {
      fail(`l1 的 ${item.id}.default 已废除：系统统一为默认保留原文，请移除 default 字段`);
    }
    const before = item.before ?? item.orig;
    const after = item.after ?? item.new;
    requireNonEmptyString(before, `l1 ${item.id}.before`);
    if (typeof after !== 'string') fail(`l1 ${item.id}.after 必须是字符串`);
    if (before === after) fail(`l1 ${item.id} 的 before 与 after 完全相同`);
    if (item.all !== undefined && typeof item.all !== 'boolean') fail(`l1 ${item.id}.all 必须是布尔值`);
    if (item.nth !== undefined && (!Number.isInteger(item.nth) || item.nth < 0)) fail(`l1 ${item.id}.nth 必须是非负整数`);
  }

  for (const item of data.l2) {
    if ('default' in item && item.default !== undefined) {
      fail(`l2 的 ${item.id}.default 已废除：系统统一为默认保留原文，请移除 default 字段`);
    }
    if (!['high', 'medium', 'low'].includes(item.severity)) {
      fail(`l2 的 ${item.id}.severity 只能是 high / medium / low`);
    }
    requireNonEmptyString(item.before, `l2 ${item.id}.before`);
    if (typeof item.after !== 'string') fail(`l2 ${item.id}.after 必须是字符串`);
    if (item.before === item.after) fail(`l2 ${item.id} 的 before 与 after 完全相同`);
    if (item.all !== undefined && typeof item.all !== 'boolean') fail(`l2 ${item.id}.all 必须是布尔值`);
    if (item.nth !== undefined && (!Number.isInteger(item.nth) || item.nth < 0)) fail(`l2 ${item.id}.nth 必须是非负整数`);
  }

  for (const item of data.l3) {
    requireNonEmptyString(item.level, `l3 ${item.id}.level`);
    requireNonEmptyString(item.context, `l3 ${item.id}.context`);
    if (item.anchor !== undefined) requireNonEmptyString(item.anchor, `l3 ${item.id}.anchor`);
    requireNonEmptyString(item.reason, `l3 ${item.id}.reason`);
    requireNonEmptyString(item.direction, `l3 ${item.id}.direction`);
    if (item.nth !== undefined && (!Number.isInteger(item.nth) || item.nth < 0)) fail(`l3 ${item.id}.nth 必须是非负整数`);
  }
}

function lineNumberAt(raw, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < raw.length; i += 1) {
    if (raw.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function locateAndBuildSuggestions(rawDoc, parsedDoc, data, maskInlineCodeSpans = null) {
  const searchableBlocks = parsedDoc.blocks
    .filter((b) => b.type !== 'code' && b.type !== 'frontmatter' && b.type !== 'hr' && b.type !== 'link_ref_def')
    .map((b) => ({
      block: b,
      searchableRaw: typeof maskInlineCodeSpans === 'function' ? maskInlineCodeSpans(b.raw, '\0') : b.raw,
    }));

  const findOccurrences = (needle) => {
    const hits = [];
    for (const { block, searchableRaw } of searchableBlocks) {
      for (const rel of findAll(searchableRaw, needle)) {
        const absFrom = block.from + rel;
        hits.push({
          from: absFrom,
          to: absFrom + needle.length,
          line: lineNumberAt(rawDoc, absFrom),
          block,
        });
      }
    }
    return hits;
  };

  const replaceHunks = [];
  const flagRanges = [];
  const suggestions = [];

  const levelSeverity = (lvl) => {
    if (lvl === '高' || lvl === 'high') return 'high';
    if (lvl === '中' || lvl === 'medium') return 'medium';
    if (lvl === '低' || lvl === 'low') return 'low';
    return null;
  };

  const processReplace = (item, layer) => {
    const before = layer === 'l1' ? (item.before ?? item.orig) : item.before;
    const after = layer === 'l1' ? (item.after ?? item.new) : item.after;
    const hits = findOccurrences(before);
    if (!hits.length) {
      fail(`${layer} ${item.id} 的锚点没找到：${JSON.stringify(before.slice(0, 48))}\n`
        + '  · 锚点必须是原文非代码块内的字面文本\n'
        + '  · 不要跨段落，不要把说明写进 before/after');
    }
    if (!item.all && hits.length > 1 && item.nth === undefined) {
      fail(`${layer} ${item.id} 的锚点出现 ${hits.length} 次（${hits.map((h) => `L${h.line}`).join('、')}）。\n`
        + '  · 同一改法全篇都改：加 "all": true\n'
        + '  · 只要其中一处：加 "nth": 0/1/…\n'
        + '  · 或把锚点写长一点');
    }
    let selected;
    if (item.all) selected = hits;
    else if (item.nth !== undefined) selected = hits[item.nth] ? [hits[item.nth]] : [];
    else selected = hits.slice(0, 1);
    if (!selected.length) fail(`${layer} ${item.id} 的 nth 越界`);

    const hunk = spanHunk(before, after);
    const tag = cleanTag(layer === 'l1' ? item.type : item.tag);
    const note = String(item.note || '').trim();
    const reason = tag && note ? `${tag}：${note}` : (note || tag || '建议修改');

    selected.forEach((occ, idx) => {
      const hunkFrom = occ.from + hunk.start;
      const hunkTo = hunkFrom + hunk.del.length;
      for (const prev of replaceHunks) {
        const overlaps = (hunkFrom === hunkTo && prev.from === prev.to && hunkFrom === prev.from)
          || (hunkFrom === hunkTo && hunkFrom > prev.from && hunkFrom < prev.to)
          || (prev.from === prev.to && prev.from > hunkFrom && prev.from < hunkTo)
          || (hunkFrom < prev.to && prev.from < hunkTo);
        if (overlaps) {
          fail(`修订范围重叠：${item.id}（L${occ.line}）与 ${prev.id} 的修改区间相交。\n`
            + '  · 请合并为一条或收窄范围。');
        }
      }
      replaceHunks.push({ id: item.id, from: hunkFrom, to: hunkTo });
      suggestions.push({
        id: selected.length > 1 ? `${item.id}__${idx + 1}` : item.id,
        kind: 'replace',
        source: 'editor',
        exact: before,
        from: occ.from,
        to: occ.to,
        replacement: after,
        reason,
        severity: layer === 'l2' ? item.severity : null,
      });
    });
  };

  for (const item of data.l1) processReplace(item, 'l1');
  for (const item of data.l2) processReplace(item, 'l2');

  for (const item of data.l3) {
    const needle = item.anchor || item.context;
    const hits = findOccurrences(needle);
    if (!hits.length) {
      fail(`l3 ${item.id} 的锚点没找到：${JSON.stringify(needle.slice(0, 48))}`);
    }
    if (hits.length > 1 && item.nth === undefined) {
      fail(`l3 ${item.id} 的锚点出现 ${hits.length} 次（${hits.map((h) => `L${h.line}`).join('、')}），请加长 anchor/context 或指定 nth`);
    }
    const occ = item.nth !== undefined ? hits[item.nth] : hits[0];
    if (!occ) fail(`l3 ${item.id} 的 nth 越界`);

    for (const prev of flagRanges) {
      if (occ.from < prev.to && prev.from < occ.to) {
        fail(`事实存疑范围重叠：${item.id} 与 ${prev.id}；请收窄其中一条的 context/anchor。`);
      }
    }
    flagRanges.push({ id: item.id, from: occ.from, to: occ.to });
    const tag = cleanTag(item.tag);
    const reason = tag ? `${tag}：${item.reason}` : item.reason;
    suggestions.push({
      id: item.id,
      kind: 'flag',
      source: 'editor',
      exact: needle,
      from: occ.from,
      to: occ.to,
      reason,
      detail: formatVerifyDetail(item.direction),
      severity: levelSeverity(item.level),
    });
  }

  return suggestions;
}

function parseCli(argv) {
  const args = [...argv];
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    return { mode: 'help' };
  }

  let mode = null;
  const first = args[0];
  if (first === 'push' || first === 'summary' || first === 'status' || first === 'verify-list') {
    mode = first;
    args.shift();
  }

  const opts = {};
  const positional = [];
  const valueFlags = new Set(['data', 'session', 'runtime', 'summary', 'status', 'verify-list']);

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        opts[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        if (valueFlags.has(key)) {
          const val = args[i + 1];
          if (val === undefined || val.startsWith('--')) fail(`${arg} 缺一个值`);
          opts[key] = val;
          i += 1;
        } else {
          opts[key] = true;
        }
      }
      continue;
    }
    positional.push(arg);
  }

  if (!mode) {
    if (opts.summary) mode = 'summary';
    else if (opts.status) mode = 'status';
    else if (opts['verify-list']) mode = 'verify-list';
    else if (opts.data) mode = 'push';
    else fail('缺少子命令（push | summary | status | verify-list）或 --data');
  }

  return { mode, opts, positional };
}

async function cmdPush(opts) {
  if (!opts.data) fail('缺 --data <review-data.json>');
  const dataPath = resolve(opts.data);
  if (!existsSync(dataPath)) fail(`找不到 data：${dataPath}`);
  let data;
  try {
    data = JSON.parse(readFileSync(dataPath, 'utf8'));
  } catch (err) {
    fail(`review-data.json 不是合法 JSON：${err.message}`);
  }
  validateData(data);

  const rawSourcePath = resolve(data.article.source);
  if (!existsSync(rawSourcePath) || !statSync(rawSourcePath).isFile()) {
    fail(`article.source 不存在：${rawSourcePath}`);
  }
  const sourcePath = realpathSync(rawSourcePath);
  const rawDoc = readFileSync(sourcePath, 'utf8');
  if (!rawDoc.trim()) fail(`article.source 是空文件：${sourcePath}`);

  const {
    buildSurface,
    maskInlineCodeSpans,
    parseDocument,
    pushSuggestions,
    resolveAmbientSession,
  } = await loadPlannersNoteApi();
  const pmdCli = plannersNoteCliPath();

  const parsedDoc = parseDocument(rawDoc);
  const suggestions = locateAndBuildSuggestions(rawDoc, parsedDoc, data, maskInlineCodeSpans);
  const pushRes = await pushSuggestions(sourcePath, { suggestions });

  // Belt-and-suspenders pure .md check (Planners-note enforces sidecar artifact integrity internally)
  if (readFileSync(sourcePath, 'utf8') !== rawDoc) {
    fail(`原稿文件在推送校对建议期间被意外修改：${sourcePath}`);
  }

  const added = Array.isArray(pushRes?.added) ? pushRes.added : [];
  const dismissed = Array.isArray(pushRes?.dismissed) ? pushRes.dismissed : [];
  const rejected = Array.isArray(pushRes?.rejected) ? pushRes.rejected : [];
  if (!pushRes?.ok || rejected.length > 0) {
    const details = rejected
      .map((r) => {
        const candNote = Array.isArray(r.candidates) && r.candidates.length > 0
          ? ` [candidates: ${r.candidates.map((c) => `nth=${c.nth}@L${c.line}`).join(', ')}]`
          : '';
        return `  · [${r.index ?? '?'}] ${r.id ?? '(no-id)'} (${r.code ?? 'rejected'}): ${r.message ?? '未知原因'}${candNote}`;
      })
      .join('\n');
    fail(
      `Planners-note 拒绝了 ${rejected.length} 条校对建议（status=${pushRes?.status ?? 'rejected'}，已写入 ${added.length} 条）：\n`
      + `${details || '  · 未返回具体拒绝原因'}`,
    );
  }

  let surfaceOut = null;
  if (opts.surface) {
    surfaceOut = await buildSurface({ docPath: sourcePath });
    if (readFileSync(sourcePath, 'utf8') !== rawDoc) {
      fail(`原稿文件在构建审阅面期间被意外修改：${sourcePath}`);
    }
  }

  const ambient = resolveAmbientSession({
    sessionId: opts.session || null,
    runtime: opts.runtime || null,
  });
  const explicitRuntime = typeof opts.runtime === 'string' && opts.runtime.trim() ? opts.runtime.trim() : null;

  if (opts.open) {
    const openArgs = [pmdCli, 'open', sourcePath, '--open'];
    if (ambient.sessionId) openArgs.push('--session', ambient.sessionId);
    if (explicitRuntime || (ambient.sessionId && ambient.runtime === 'antigravity')) {
      openArgs.push('--runtime', explicitRuntime || ambient.runtime);
    }
    const child = spawn(process.execPath, openArgs, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  }

  const forwardedFlags = [
    ...(ambient.sessionId ? [`--session "${ambient.sessionId}"`] : []),
    ...(explicitRuntime ? [`--runtime "${explicitRuntime}"`] : (ambient.sessionId && ambient.runtime === 'antigravity' ? ['--runtime "antigravity"'] : [])),
  ].join(' ');
  const flagSuffix = forwardedFlags ? ` ${forwardedFlags}` : '';

  const out = {
    ok: true,
    status: pushRes.status ?? 'ok',
    partial: false,
    doc_path: sourcePath,
    title: data.article.title,
    ...(ambient.sessionId ? { session_id: ambient.sessionId } : {}),
    pushed: {
      total: added.length,
      replace: added.filter((s) => s.kind === 'replace').length,
      flag: added.filter((s) => s.kind === 'flag').length,
    },
    added,
    dismissed,
    rejected: [],
    suggestions: added,
    ...(surfaceOut ? { surface_path: surfaceOut.surface_path, entry_path: surfaceOut.entry_path } : {}),
    next_cmds: {
      open: `node "${pmdCli}" open "${sourcePath}"${flagSuffix} --open`,
      wait: `node "${pmdCli}" wait "${sourcePath}"${flagSuffix}`,
      surface: `node "${pmdCli}" surface "${sourcePath}" --json`,
      summary: `node "${join(import.meta.dirname, 'proofread.mjs')}" summary "${sourcePath}" --json`,
    },
  };
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

async function readEditorState(docArg) {
  if (!docArg) fail('缺少原稿 Markdown 路径');
  const resolved = resolve(docArg);
  if (!existsSync(resolved) || !statSync(resolved).isFile()) fail(`文件不存在：${resolved}`);
  const sourcePath = realpathSync(resolved);
  const { listSuggestions, listTasks } = await loadPlannersNoteApi();
  const [{ suggestions }, { tasks }] = await Promise.all([
    listSuggestions(sourcePath),
    listTasks(sourcePath),
  ]);
  // Count all proofreading & follow-up verification suggestions while excluding 3-way merge external conflicts
  const list = suggestions.filter((s) => s.source !== 'external');
  return { sourcePath, suggestions: list, tasks };
}

async function cmdSummary(docArg) {
  const { sourcePath, suggestions, tasks } = await readEditorState(docArg);
  const replaces = suggestions.filter((s) => s.kind === 'replace');
  const flags = suggestions.filter((s) => s.kind === 'flag');
  const counts = {
    replace_total: replaces.length,
    accepted: replaces.filter((s) => s.status === 'accepted').length,
    rejected: replaces.filter((s) => s.status === 'rejected').length,
    pending: replaces.filter((s) => s.status === 'pending').length,
    stale: replaces.filter((s) => s.status === 'stale').length,
    flag_total: flags.length,
    flag_checked: flags.filter((s) => s.status === 'checked').length,
    flag_pending: flags.filter((s) => s.status === 'pending').length,
    flag_dismissed: flags.filter((s) => s.status === 'dismissed').length,
    flag_rejected: flags.filter((s) => s.status === 'rejected').length,
  };
  const rejectedItems = replaces
    .filter((s) => s.status === 'rejected')
    .map((s) => ({
      id: s.id,
      original: s.anchor?.exact ?? '',
      replacement: s.replacement ?? '',
      reason: s.reason ?? '',
      severity: s.severity ?? null,
    }));
  const verifyList = flags
    .filter((s) => s.status === 'checked')
    .map(formatVerifyItem);

  process.stdout.write(`${JSON.stringify({
    ok: true,
    doc_path: sourcePath,
    counts,
    rejected_items: rejectedItems,
    verify_list: verifyList,
    tasks: tasks.map((t) => ({ id: t.id, kind: t.kind, status: t.status, text: t.text })),
  }, null, 2)}\n`);
}

async function cmdVerifyList(docArg) {
  const { sourcePath, suggestions } = await readEditorState(docArg);
  const items = suggestions
    .filter((s) => s.kind === 'flag' && s.status === 'checked')
    .map(formatVerifyItem);
  process.stdout.write(`${JSON.stringify({ ok: true, doc_path: sourcePath, count: items.length, items }, null, 2)}\n`);
}

async function main() {
  const { mode, opts, positional } = parseCli(process.argv.slice(2));
  if (mode === 'help') {
    process.stdout.write(USAGE);
    return;
  }
  if (mode === 'push') return cmdPush(opts);
  if (mode === 'summary') return cmdSummary(opts.summary && opts.summary !== true ? opts.summary : positional[0]);
  if (mode === 'status') return cmdSummary(opts.status && opts.status !== true ? opts.status : positional[0]);
  if (mode === 'verify-list') return cmdVerifyList(opts['verify-list'] && opts['verify-list'] !== true ? opts['verify-list'] : positional[0]);
  fail(`未知子命令：${mode}`);
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isCli) {
  main().catch((err) => {
    const msg = err?.message ?? String(err);
    process.stderr.write(`\n✗ ${msg}\n`);
    process.exit(1);
  });
}
