#!/usr/bin/env node
/**
 * 确定性干净版导出与结构完整性门禁 CLI。
 *
 * 用法：
 *   node scripts/export-clean.mjs --feedback <review-feedback.json>
 *     [--out <clean.md>] [--source <source.md>] [--data <review-data.json>] [--dry-run]
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { cleanTag, structureStats } from './lib/md-blocks.mjs';

function usage() {
  console.log([
    '用法：node scripts/export-clean.mjs --feedback <review-feedback.json>',
    '        [--out <clean.md>] [--source <source.md>] [--data <review-data.json>] [--dry-run]',
    '',
    '读取审阅提交的反馈文件，校验残留标记与结构完整性，原子写出干净版并在 stdout 输出摘要。',
  ].join('\n'));
}

function parseArgs(argv) {
  const args = { dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { usage(); process.exit(0); }
    if (arg === '--dry-run') { args.dryRun = true; continue; }
    if (!arg.startsWith('--')) throw new Error(`多余的参数：${arg}`);
    const key = arg.slice(2);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} 缺一个值`);
    args[key] = value;
    i += 1;
  }
  if (!args.feedback) throw new Error('缺 --feedback');
  return args;
}

function fail(message) {
  const err = new Error(message);
  err.isExportError = true;
  throw err;
}

function defaultCleanPath(feedback) {
  if (feedback.article && typeof feedback.article.clean === 'string' && feedback.article.clean.trim()) {
    return resolve(feedback.article.clean);
  }
  if (feedback.article && typeof feedback.article.source === 'string' && feedback.article.source.trim()) {
    return resolve(feedback.article.source);
  }
  fail('无法确定输出路径：请传入 --out 或在反馈里提供 article.clean / article.source');
}

function enrichL3(feedbackPath, dataFlag, l3Ids) {
  const ids = Array.isArray(l3Ids) ? l3Ids : [];
  if (!ids.length) return [];
  const dataPath = dataFlag ? resolve(dataFlag) : join(dirname(feedbackPath), 'review-data.json');
  if (!existsSync(dataPath)) return ids.map((id) => ({ id }));
  try {
    const data = JSON.parse(readFileSync(dataPath, 'utf8'));
    const map = new Map((data.l3 || []).map((item) => [item.id, item]));
    return ids.map((id) => {
      const hit = map.get(id);
      if (!hit) return { id };
      return {
        id,
        tag: cleanTag(hit.tag),
        level: hit.level,
        context: hit.context,
        reason: hit.reason,
        direction: hit.direction,
      };
    });
  } catch {
    return ids.map((id) => ({ id }));
  }
}

function compareStructure(sourceStats, cleanStats) {
  const warnings = [];
  const exactFields = [
    ['headings', '标题'],
    ['tables', '表格'],
    ['code_blocks', '代码块'],
    ['dividers', '分割线'],
  ];
  for (const [key, label] of exactFields) {
    if (sourceStats[key] !== cleanStats[key]) {
      warnings.push(`结构变化：${label}数量从 ${sourceStats[key]} 变为 ${cleanStats[key]}`);
    }
  }
  if (sourceStats.paragraphs > 0 && cleanStats.paragraphs < Math.floor(sourceStats.paragraphs * 0.7)) {
    warnings.push(`结构变化：段落数明显减少（原稿 ${sourceStats.paragraphs} → 干净版 ${cleanStats.paragraphs}）`);
  }
  return warnings;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const feedbackPath = resolve(args.feedback);
  if (!existsSync(feedbackPath)) fail(`找不到反馈文件：${feedbackPath}`);

  let feedback;
  try {
    feedback = JSON.parse(readFileSync(feedbackPath, 'utf8'));
  } catch (error) {
    fail(`反馈文件不是合法 JSON：${error.message}`);
  }
  if (!feedback || typeof feedback !== 'object') fail('反馈文件顶层必须是对象');
  if (feedback.contract !== 'editor-decisions/3') {
    fail(`不支持的反馈契约：${feedback.contract}（仅支持 editor-decisions/3）`);
  }
  if (typeof feedback.final_text !== 'string' || !feedback.final_text.trim()) {
    fail('final_text 为空，拒绝写出干净版');
  }
  if (/class=["']ai-(?:del|ins|check)["']|data-ai-id=/i.test(feedback.final_text)) {
    fail('final_text 仍残留未清理的修订 HTML 标记，拒绝写出干净版');
  }

  const outPath = args.out ? resolve(args.out) : defaultCleanPath(feedback);
  const sourcePath = args.source
    ? resolve(args.source)
    : (feedback.article && feedback.article.source ? resolve(feedback.article.source) : null);
  const inPlace = Boolean(sourcePath && outPath === sourcePath);
  const backupPath = inPlace
    ? join(dirname(feedbackPath), `source.orig${extname(sourcePath) || '.md'}`)
    : null;

  const cleanStats = structureStats(feedback.final_text);
  let sourceStats = null;
  let warnings = [];
  const compareBase = (backupPath && existsSync(backupPath)) ? backupPath : sourcePath;
  if (compareBase && existsSync(compareBase)) {
    sourceStats = structureStats(readFileSync(compareBase, 'utf8'));
    warnings = compareStructure(sourceStats, cleanStats);
  }

  if (!args.dryRun) {
    if (backupPath && existsSync(sourcePath) && !existsSync(backupPath)) {
      mkdirSync(dirname(backupPath), { recursive: true });
      copyFileSync(sourcePath, backupPath);
    }
    mkdirSync(dirname(outPath), { recursive: true });
    const tmpPath = join(dirname(outPath), `.export-clean-${process.pid}-${Date.now()}.tmp`);
    writeFileSync(tmpPath, feedback.final_text, 'utf8');
    renameSync(tmpPath, outPath);
  }

  const l3Find = Array.isArray(feedback.l3_find) ? feedback.l3_find : [];
  console.log(JSON.stringify({
    status: args.dryRun ? 'dry_run_ok' : 'exported',
    contract: feedback.contract,
    clean_path: outPath,
    source_path: sourcePath,
    backup_path: backupPath && (existsSync(backupPath) || args.dryRun) ? backupPath : null,
    stats: feedback.stats || {},
    l3_find: l3Find,
    l3_items: enrichL3(feedbackPath, args.data, l3Find),
    integrity: {
      ok: true,
      source_stats: sourceStats,
      clean_stats: cleanStats,
      warnings,
    },
  }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(`✗ ${error.message}`);
  process.exit(1);
}
