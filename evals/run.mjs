#!/usr/bin/env node
/**
 * editor 审阅面的全链路回归网（真跑，不链桩）。
 *
 *   ① 文档与领域词表守卫；
 *   ② 生成器：块级保真（表格/代码/图片/有序与缩进列表）、邻字成对、废除 default、清洗行号、重叠/缺源/多义/重id闸门；
 *   ③ 页面校验：缺 {{REVIEW_BRIDGE}} 必须报 bridge_placeholder；
 *   ④ 无插件宿主：serve、capabilities、draft、feedback、wake、路径穿越；
 *   ⑤ 真实浏览器端到端 UI 与 export-clean CLI 门禁。
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { moduleScript } from '../scripts/lib/review-core.mjs';
import { createReporter, httpJson, httpText, waitFor } from './lib/helpers.mjs';

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KEEP = process.argv.includes('--keep');
const { check, equal, summary } = createReporter();

function run(args, options = {}) {
  return spawnSync(process.execPath, args, { encoding: 'utf8', ...options });
}
function pageDataFrom(html) {
  const match = html.match(/var DATA = (\{[\s\S]*?\});\n<\/script>/);
  if (!match) return null;
  try { return JSON.parse(match[1]); } catch { return null; }
}
function runsOf(data, id) {
  const out = [];
  for (const block of data.blocks || []) {
    if (block.kind === 'table') {
      for (const row of block.rows || []) {
        for (const cell of row.cells || []) {
          for (const run of cell.runs || []) {
            if (run.d === id || run.i === id || (Array.isArray(run.x) && run.x.includes(id))) out.push(run);
          }
        }
      }
      continue;
    }
    for (const run of block.runs || []) {
      if (run.d === id || run.i === id || (Array.isArray(run.x) && run.x.includes(id))) out.push(run);
    }
  }
  return out;
}

const ARTICLE = `# 测试文章

这是一件很重要的**加粗**事情，能够平静的表达，能够不被打扰。

但发出去朋友说投放成本很低。

对抗岁月的具体的“抗皱”和“紧致”。

Estée Lauder的 “Every Woman” 宣言。

> 引用段落里也有一个粘稠的比喻，后来还是很粘稠。

- 无序列表第一项
  - 缩进子列表第一项
1. 有序列表第一项
2. 有序列表第二项

![测试配图](https://example.com/demo.png)

\`\`\`js
// 代码块里的 波色因 不应被校对改动
const x = 1;
\`\`\`

| 维度 | 说明 |
| --- | --- |
| 核心词 | 波色因配方 |

---

记住，人是所有社会关系的总和。
`;

const FIXTURE = {
  article: {},
  l1: [
    { id: 'l1-1', type: '的地得 · L3', before: '能够平静的表达', after: '能够平静地表达' },
    { id: 'l1-2', type: '标点 · L5', before: '但发出去朋友说', after: '但发出去，朋友说' },
    { id: 'l1-3', type: '多余空格 · L9', before: 'Estée Lauder的 “Every', after: 'Estée Lauder的“Every' },
    { id: 'l1-4', type: '规范用字 · L11', before: '粘稠', after: '黏稠', all: true, note: '两处。' },
    { id: 'l1-5', type: '错别字 · L27', before: '波色因配方', after: '玻色因配方', note: '表内错字也应支持修订' },
  ],
  l2: [
    { id: 'l2-1', severity: 'medium', tag: '强调不足 · L3', note: '加「非常」。', before: '这是一件很重要的**加粗**事情', after: '这是一件非常重要的**加粗**事情' },
    { id: 'l2-2', severity: 'medium', tag: '用词重复 · L7', note: '删去重复的「具体的」。', before: '对抗岁月的具体的“抗皱”', after: '对抗岁月的“抗皱”' },
  ],
  l3: [
    { id: 'l3-1', level: '高', tag: '名言 · L31', context: '人是所有社会关系的总和', reason: '通行译法有「人的本质」。', direction: '核对中译本。' },
  ],
};

async function main() {
  const hygiene = run([join(SKILL_DIR, 'evals', 'test_doc_hygiene.mjs')]);
  check('文档与领域词表守卫通过', hygiene.status === 0, (hygiene.stdout || hygiene.stderr || '').trim());

  const workspace = mkdtempSync(join(tmpdir(), 'editor-eval-'));
  const articlePath = join(workspace, 'article.md');
  const dataPath = join(workspace, 'review-data.json');
  const reviewDir = join(workspace, 'review');
  writeFileSync(articlePath, ARTICLE, 'utf8');
  const fixture = { ...FIXTURE, article: { title: '夹具文章', source: articlePath, clean: join(workspace, 'article-校对版.md') } };
  writeFileSync(dataPath, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');

  const build = run([join(SKILL_DIR, 'scripts', 'build-review-page.mjs'), '--data', dataPath, '--review-dir', reviewDir]);
  check('build 退出码 0', build.status === 0, (build.stderr || build.stdout || '').trim());
  let built = null;
  if (build.status === 0) {
    try { built = JSON.parse(build.stdout); } catch { built = null; }
  }
  check('build 输出是 JSON 且 status=surface_ready', built && built.status === 'surface_ready', build.stdout?.slice(0, 300));
  if (!built) {
    report();
    return;
  }
  equal('counts 与夹具一致', built.counts, { l1: 5, l2: 2, l3: 1 });
  check('三个产物都在（页面 / surface / draft 路径）',
    existsSync(built.entry) && existsSync(built.surface) && built.draft.endsWith('review-draft.json'));
  check('官方校验器通过', /^(OK|合规)/.test(built.validator || ''), built.validator);

  const entryHtml = readFileSync(built.entry, 'utf8');
  const bridgeHits = (entryHtml.match(/\{\{REVIEW_BRIDGE\}\}/g) || []).length;
  const bareLines = (entryHtml.match(/^\s*\{\{REVIEW_BRIDGE\}\}\s*$/gm) || []).length;
  check('页面里裸注入点恰好一处且独占一行', bridgeHits === 1 && bareLines === 1);
  check('DSH 令牌已内联', entryHtml.includes('DSH_TOKENS_BEGIN') && entryHtml.includes('--dsw-alias-bg-base:'));

  const data = pageDataFrom(entryHtml);
  check('页面内联数据可 JSON.parse', data !== null);
  if (data) {
    equal('页面数据的件数与夹具一致', [data.counts.l1, data.counts.l2, data.counts.l3], [5, 2, 1]);
    check('标签尾部的行号标记已清洗', !/·\s*L\d+/.test(data.items['l1-1'].tag) && data.items['l1-1'].tag === '的地得', data.items['l1-1'].tag);

    const kinds = data.blocks.map((b) => b.kind);
    check('块模型包含 table / code / image / li / quote / hr',
      ['table', 'code', 'image', 'li', 'quote', 'hr'].every((k) => kinds.includes(k)), JSON.stringify(kinds));
    const orderedLis = data.blocks.filter((b) => b.kind === 'li' && b.ordered);
    check('有序列表保留编号 prefix（1. / 2.）',
      orderedLis.length === 2 && orderedLis[0].prefix === '1. ' && orderedLis[1].prefix === '2. ');
    const indentedLi = data.blocks.find((b) => b.kind === 'li' && b.indent > 0);
    check('缩进子列表保留缩进 prefix', Boolean(indentedLi && indentedLi.prefix === '  - '));
    const codeBlock = data.blocks.find((b) => b.kind === 'code');
    check('代码块原样保护、未参与校对锚定', Boolean(codeBlock && codeBlock.raw.includes('波色因')));

    const r12 = runsOf(data, 'l1-2');
    check('纯新增（逗号）通过邻字成对同时拥有红字和绿字',
      data.items['l1-2'].hadRed && data.items['l1-2'].hadGreen
        && r12.some((run) => run.d === 'l1-2' && run.t === '去')
        && r12.some((run) => run.i === 'l1-2' && run.t === '去，'));

    const r13 = runsOf(data, 'l1-3');
    check('纯空白删除（多余空格）借左右邻字成对',
      data.items['l1-3'].hadRed && data.items['l1-3'].hadGreen
        && r13.some((run) => run.d === 'l1-3' && run.t === '的 “')
        && r13.some((run) => run.i === 'l1-3' && run.t === '的“'));

    const r22 = runsOf(data, 'l2-2');
    check('纯删除（多余词语）借邻字成对',
      data.items['l2-2'].hadRed && data.items['l2-2'].hadGreen
        && r22.some((run) => run.d === 'l2-2' && run.t === '的具体的')
        && r22.some((run) => run.i === 'l2-2' && run.t === '的'));

    const r14 = runsOf(data, 'l1-4');
    check('all:true 的两处「粘稠」都进页面', data.items['l1-4'].occurrences === 2 && r14.filter((r) => r.i === 'l1-4').length === 2);

    const r15 = runsOf(data, 'l1-5');
    check('表格单元格内的错字可正常锚定成红绿对',
      r15.some((run) => run.d === 'l1-5') && r15.some((run) => run.i === 'l1-5'));
  }

  const surface = JSON.parse(readFileSync(built.surface, 'utf8'));
  check('surface wake 指向 editor-decisions/3 与 export-clean.mjs',
    surface.wake.text.includes('editor-decisions/3') && surface.wake.text.includes('export-clean.mjs'));

  // ---------- 反面对照：注入点校验 ----------
  const absentDir = join(workspace, 'broken-absent');
  cpSync(reviewDir, absentDir, { recursive: true });
  writeFileSync(join(absentDir, 'index.html'), entryHtml.replace('{{REVIEW_BRIDGE}}', ''), 'utf8');
  const absentCheck = run([moduleScript(join('scripts', 'validate-surface.mjs')), join(absentDir, 'review-surface.json'), '--text']);
  check('反面对照：缺注入点报 bridge_placeholder_absent 警告',
    `${absentCheck.stdout}${absentCheck.stderr}`.includes('bridge_placeholder_absent'));

  const notBareDir = join(workspace, 'broken-not-bare');
  cpSync(reviewDir, notBareDir, { recursive: true });
  writeFileSync(join(notBareDir, 'index.html'), entryHtml.replace('{{REVIEW_BRIDGE}}', '<script>{{REVIEW_BRIDGE}}</script>'), 'utf8');
  const notBareCheck = run([moduleScript(join('scripts', 'validate-surface.mjs')), join(notBareDir, 'review-surface.json'), '--text']);
  check('反面对照：非裸注入点必须报 bridge_placeholder_not_bare 错误',
    notBareCheck.status !== 0 && `${notBareCheck.stdout}${notBareCheck.stderr}`.includes('bridge_placeholder_not_bare'));

  // ---------- 生成器输入闸门 ----------
  const withDefault = { ...fixture, l1: [{ id: 'l1-d', type: 'x', before: '能够平静的表达', after: '能够平静地表达', default: 'reject' }] };
  writeFileSync(join(workspace, 'with-default.json'), JSON.stringify(withDefault), 'utf8');
  const defBuild = run([join(SKILL_DIR, 'scripts', 'build-review-page.mjs'), '--data', join(workspace, 'with-default.json'), '--review-dir', join(workspace, 'with-default')]);
  check('传入已废除的 default 字段 → 生成器拒绝', defBuild.status !== 0 && /default/.test(`${defBuild.stdout}${defBuild.stderr}`));

  const notFound = { ...fixture, l1: [{ id: 'l1-x', type: 'x', before: '原文里没有这句', after: '改成这样' }] };
  writeFileSync(join(workspace, 'not-found.json'), JSON.stringify(notFound), 'utf8');
  const notFoundBuild = run([join(SKILL_DIR, 'scripts', 'build-review-page.mjs'), '--data', join(workspace, 'not-found.json'), '--review-dir', join(workspace, 'not-found')]);
  check('锚点找不到 → 生成器拒绝', notFoundBuild.status !== 0 && /锚点没找到/.test(`${notFoundBuild.stdout}${notFoundBuild.stderr}`));

  const ambiguous = { ...fixture, l1: [{ id: 'l1-a', type: 'x', before: '粘稠', after: '黏稠' }] };
  writeFileSync(join(workspace, 'ambiguous.json'), JSON.stringify(ambiguous), 'utf8');
  const ambiguousBuild = run([join(SKILL_DIR, 'scripts', 'build-review-page.mjs'), '--data', join(workspace, 'ambiguous.json'), '--review-dir', join(workspace, 'ambiguous')]);
  check('锚点多义且没有 all/nth → 生成器拒绝', ambiguousBuild.status !== 0 && /出现 2 次/.test(`${ambiguousBuild.stdout}${ambiguousBuild.stderr}`));

  const nth = { ...fixture, l1: [{ id: 'l1-a', type: 'x', before: '粘稠', after: '黏稠', nth: 1 }] };
  writeFileSync(join(workspace, 'nth.json'), JSON.stringify(nth), 'utf8');
  const nthDir = join(workspace, 'nth');
  const nthBuild = run([join(SKILL_DIR, 'scripts', 'build-review-page.mjs'), '--data', join(workspace, 'nth.json'), '--review-dir', nthDir]);
  const nthData = nthBuild.status === 0 ? pageDataFrom(readFileSync(join(nthDir, 'index.html'), 'utf8')) : null;
  check('nth 只取指定一处', nthBuild.status === 0 && nthData && nthData.items['l1-a'].occurrences === 1);

  const overlap = {
    ...fixture,
    l1: [
      { id: 'l1-a', type: 'x', before: '能够平静的表达', after: '能够平静地表达' },
      { id: 'l1-b', type: 'x', before: '平静的表达', after: '平静地表达' },
    ],
  };
  writeFileSync(join(workspace, 'overlap.json'), JSON.stringify(overlap), 'utf8');
  const overlapBuild = run([join(SKILL_DIR, 'scripts', 'build-review-page.mjs'), '--data', join(workspace, 'overlap.json'), '--review-dir', join(workspace, 'overlap')]);
  check('修订范围重叠 → 生成器拒绝', overlapBuild.status !== 0 && /重叠/.test(`${overlapBuild.stdout}${overlapBuild.stderr}`));

  const missingSource = { ...fixture, article: { ...fixture.article, source: join(workspace, 'missing.md') } };
  writeFileSync(join(workspace, 'missing-source.json'), JSON.stringify(missingSource), 'utf8');
  const missingBuild = run([join(SKILL_DIR, 'scripts', 'build-review-page.mjs'), '--data', join(workspace, 'missing-source.json'), '--review-dir', join(workspace, 'missing')]);
  check('article.source 不存在 → 生成器拒绝', missingBuild.status !== 0 && /不存在/.test(`${missingBuild.stdout}${missingBuild.stderr}`));

  const badSeverity = { ...fixture, l2: [{ ...fixture.l2[0], severity: 'critical' }] };
  writeFileSync(join(workspace, 'bad-severity.json'), JSON.stringify(badSeverity), 'utf8');
  const badBuild = run([join(SKILL_DIR, 'scripts', 'build-review-page.mjs'), '--data', join(workspace, 'bad-severity.json'), '--review-dir', join(workspace, 'bad')]);
  check('非法 severity 被生成器拒绝', badBuild.status !== 0 && /severity/.test(`${badBuild.stdout}${badBuild.stderr}`));

  const duplicate = { ...fixture, l1: [FIXTURE.l1[0], { ...FIXTURE.l1[1], id: 'l1-1' }] };
  writeFileSync(join(workspace, 'duplicate.json'), JSON.stringify(duplicate), 'utf8');
  const dupBuild = run([join(SKILL_DIR, 'scripts', 'build-review-page.mjs'), '--data', join(workspace, 'duplicate.json'), '--review-dir', join(workspace, 'duplicate')]);
  check('重复 id 被生成器拒绝', dupBuild.status !== 0 && /重复/.test(`${dupBuild.stdout}${dupBuild.stderr}`));

  // ---------- 无插件宿主 ----------
  const host = spawn(process.execPath, [moduleScript(join('scripts', 'serve-review.mjs')), built.surface, '--port', '0', '--no-open'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let hostOut = '';
  host.stdout.on('data', (chunk) => { hostOut += chunk.toString('utf8'); });
  host.stderr.on('data', (chunk) => { hostOut += chunk.toString('utf8'); });
  try {
    const url = await waitFor(() => (hostOut.match(/http:\/\/127\.0\.0\.1:\d+\/[^"\s]*/) || [])[0], 15000, '宿主启动');
    const base = url.slice(0, url.indexOf('/index.html')) || url.replace(/\/$/, '');
    const page = await httpText(url);
    check('宿主 serve 页面 200 且注入桥', page.status === 200 && page.text.includes('__review/bridge.js') && !page.text.includes('{{REVIEW_BRIDGE}}'));

    const caps = await httpJson('GET', `${base}/__review/capabilities`);
    check('宿主报告 draft 能力', JSON.parse(caps.text).capabilities.includes('draft'));

    const draft = { dataVersion: 'fixture', html: '<p>草稿</p>', manualBlocks: [], resolutions: {}, saved_at: '2026-11-26T00:00:00.000Z' };
    const wroteDraft = await httpJson('POST', `${base}/__review/draft`, draft);
    check('POST draft 返回 ok', wroteDraft.status === 200 && JSON.parse(wroteDraft.text).ok === true);
    const draftOnDisk = await waitFor(() => existsSync(built.draft) && JSON.parse(readFileSync(built.draft, 'utf8')), 3000, 'draft 落盘');
    equal('draft 落盘与提交同义', draftOnDisk, draft);

    const decision = {
      contract: 'editor-decisions/3',
      article: fixture.article,
      submitted_at: '2026-11-26T00:00:00.000Z',
      page: { host: 'local', pre_check: false },
      final_text: ARTICLE,
      l3_find: ['l3-1'],
      default_accepted: false,
      accepted_changes: [],
      rejected_changes: [],
      untouched_changes: ['l1-1'],
      manual_blocks: [],
      stats: { total_revisions: 7, accepted: 0, rejected: 0, untouched: 7, l3_total: 1, l3_checked: 1, manual_blocks: 0 },
    };
    const wrote = await httpJson('POST', `${base}/__review/write`, decision);
    check('POST write 返回 ok（editor-decisions/3）', wrote.status === 200 && JSON.parse(wrote.text).ok === true);
    const onDisk = await waitFor(() => existsSync(built.feedback) && readFileSync(built.feedback, 'utf8'), 3000, 'feedback 落盘');
    equal('落盘的决定与提交逐字节同义', JSON.parse(onDisk), decision);

    const woke = await httpJson('POST', `${base}/__review/wake`, { unit: 'decisions' });
    check('POST wake 被受理（本地宿主无 agent，woke=false 是正确值）',
      woke.status === 200 && JSON.parse(woke.text).ok === true && JSON.parse(woke.text).woke === false);

    const traversal = await httpText(`${base}/../etc/passwd`);
    check('路径穿越被挡（不返回 200）', traversal.status !== 200, `status=${traversal.status}`);
  } catch (error) {
    check('无插件宿主整条链', false, error.message);
  } finally {
    try {
      const url = (hostOut.match(/http:\/\/127\.0\.0\.1:\d+/) || [])[0];
      if (url) await httpJson('POST', `${url}/__review/shutdown`).catch(() => {});
    } catch { /* ignore */ }
    host.kill('SIGTERM');
  }

  const e2e = run([join(SKILL_DIR, 'evals', 'test_browser_and_export.mjs')]);
  check('真实浏览器 UI 与 export-clean 端到端通过', e2e.status === 0, (e2e.stdout || e2e.stderr || '').trim());

  if (!KEEP) rmSync(workspace, { recursive: true, force: true });
  else console.log(`\n临时目录保留在：${workspace}`);
  report();
}

function report() {
  const { total, failures, results } = summary();
  console.log(`\n${failures === 0 ? '✓ 全绿' : '✗ 有红'}：${total - failures}/${total} 条通过`);
  if (failures) {
    console.log('\n失败项：');
    results.filter((item) => !item.ok).forEach((item) => console.log(`  · ${item.name}${item.detail ? `\n    ${item.detail}` : ''}`));
  }
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
