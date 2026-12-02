#!/usr/bin/env node
/**
 * editor 真实浏览器端到端回归 + export-clean CLI 黑盒回归。
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { moduleScript } from '../scripts/lib/review-core.mjs';
import { createReporter, httpJson, loadPlaywright, waitFor } from './lib/helpers.mjs';

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { check, summary } = createReporter();

const ARTICLE = `# 极简校对测试文

这是一件很重要的**加粗**事情，能够平静的表达。

但发出去朋友说成本很低。

对抗岁月的具体的“抗皱”。

Estée Lauder的 “Every Woman” 宣言。

- 无序列表项
  - 缩进子列表项
1. 有序列表第一项
2. 有序列表第二项

![测试配图](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7)

\`\`\`js
const keepMe = "波色因";
\`\`\`

| 维度 | 表现 |
| --- | --- |
| 成分 | 波色因配方 |

---

记住，人是所有社会关系的总和。
`;

const FIXTURE = {
  article: {},
  l1: [
    { id: 'l1-1', type: '的地得 · L3', before: '能够平静的表达', after: '能够平静地表达', note: '动词前用“地”' },
    { id: 'l1-2', type: '标点 · L5', before: '但发出去朋友说', after: '但发出去，朋友说', note: '句中停顿补逗号' },
    { id: 'l1-3', type: '多余空格 · L9', before: 'Estée Lauder的 “Every', after: 'Estée Lauder的“Every', note: '去掉中文与左引号间空格' },
    { id: 'l1-4', type: '错别字 · L24', before: '波色因配方', after: '玻色因配方', note: '官方商标名为“玻色因”' },
  ],
  l2: [
    { id: 'l2-1', severity: 'medium', tag: '用词重复 · L7', note: '删去重复的“具体的”', before: '对抗岁月的具体的“抗皱”', after: '对抗岁月的“抗皱”' },
  ],
  l3: [
    { id: 'l3-1', level: '高', tag: '名言 · L28', context: '人是所有社会关系的总和', reason: '通行译法常作“人的本质”。', direction: '核对《关于费尔巴哈的提纲》中译本' },
  ],
};

async function main() {
  const workspace = mkdtempSync(join(tmpdir(), 'editor-e2e-'));
  const reviewDir = join(workspace, 'review');
  const articlePath = join(workspace, 'article.md');
  const dataPath = join(reviewDir, 'review-data.json');
  const cleanPath = join(workspace, 'article-校对版.md');

  writeFileSync(articlePath, ARTICLE, 'utf8');
  const fixture = { ...FIXTURE, article: { title: '极简校对测试文', source: articlePath, clean: cleanPath } };
  const buildPrep = spawnSync('mkdir', ['-p', reviewDir]);
  if (buildPrep.status !== 0) throw new Error('mkdir failed');
  writeFileSync(dataPath, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');

  const build = spawnSync(process.execPath, [
    join(SKILL_DIR, 'scripts', 'build-review-page.mjs'),
    '--data', dataPath,
    '--review-dir', reviewDir,
  ], { encoding: 'utf8' });
  check('E2E: 生成审阅页成功', build.status === 0, build.stderr || build.stdout);
  const built = JSON.parse(build.stdout);

  const host = spawn(process.execPath, [
    moduleScript(join('scripts', 'serve-review.mjs')),
    built.surface, '--port', '0', '--no-open',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let hostOut = '';
  host.stdout.on('data', (c) => { hostOut += c.toString('utf8'); });
  host.stderr.on('data', (c) => { hostOut += c.toString('utf8'); });

  const pw = await loadPlaywright();
  let browser;
  try {
    const url = await waitFor(() => (hostOut.match(/http:\/\/127\.0\.0\.1:\d+\/[^"\s]*/) || [])[0], 15000, '本地宿主启动');
    const base = url.slice(0, url.indexOf('/index.html'));
    browser = await pw.chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('#saveState')?.textContent === '已自动保存');

    // 1. 界面零工程词禁词检查
    const visibleText = await page.evaluate(() => document.body.innerText);
    const bannedPatterns = [
      /宿主/, /final_text/, /review-feedback\.json/, /唤醒模型/, /原子片段/,
      /\bL1\b/, /\bL2\b/, /\bL3\b/, /·\s*L\d+/, /⌥/, /dataVersion/, /pre_check/, /\bJSON\b/,
    ];
    for (const pat of bannedPatterns) {
      check(`UI 禁词清零 (${pat})`, !pat.test(visibleText), visibleText.match(pat)?.[0]);
    }
    const copyHiddenOnline = await page.evaluate(() => document.getElementById('copyBtn').hidden);
    check('在线时「复制结果」按钮隐藏', copyHiddenOnline === true);
    const noticeHiddenOnline = await page.evaluate(() => document.getElementById('notice').hidden);
    check('正常连接时顶部 notice 横幅隐藏', noticeHiddenOnline === true);

    // 2. 块级渲染与全页面零原生 title 检查
    const domStats = await page.evaluate(() => ({
      tables: document.querySelectorAll('#doc table.doc-table').length,
      codes: document.querySelectorAll('#doc pre.doc-code').length,
      images: document.querySelectorAll('#doc figure.doc-img img').length,
      orderedLis: document.querySelectorAll('#doc .doc-li[data-marker="1."]').length,
      indentedLis: document.querySelectorAll('#doc .doc-li[data-indent-level="1"]').length,
      nativeTitles: document.querySelectorAll('[title]').length,
      delCount: document.querySelectorAll('#doc .ai-del').length,
      insCount: document.querySelectorAll('#doc .ai-ins').length,
    }));
    check('块级渲染包含 table / code / image / 有序与缩进列表',
      domStats.tables === 1 && domStats.codes === 1 && domStats.images === 1
        && domStats.orderedLis === 1 && domStats.indentedLis === 1,
      JSON.stringify(domStats));
    check('全页面移除所有原生 title 悬停提示', domStats.nativeTitles === 0, `nativeTitles=${domStats.nativeTitles}`);
    check('所有修订项均成对呈现（红绿数量相等）', domStats.delCount === 5 && domStats.insCount === 5, JSON.stringify(domStats));

    // 3. 零点击直出：100% 保留原稿内容与结构
    const untouchedText = await page.evaluate(() => window.__PROOFREAD_APP__.finalText());
    check('零点击直出与原稿逐字节完全一致（表格/代码/列表/图片零破坏）',
      untouchedText === ARTICLE,
      untouchedText === ARTICLE ? '' : `差异长度 src=${ARTICLE.length} out=${untouchedText.length}`);

    // 4. 悬停弹出无按钮理由浮卡
    await page.hover('#doc .ai-ins[data-ai-id="l1-1"]');
    const pop1 = await page.evaluate(() => {
      const p = document.getElementById('reasonPopover');
      return { hidden: p.hidden, text: p.innerText, buttons: p.querySelectorAll('button').length };
    });
    check('悬停修订项弹出纯文字理由浮卡且零按钮',
      !pop1.hidden && pop1.text.includes('动词前用“地”') && pop1.buttons === 0,
      JSON.stringify(pop1));

    await page.hover('#doc .ai-check[data-ai-id="l3-1"]');
    const pop3 = await page.evaluate(() => {
      const p = document.getElementById('reasonPopover');
      return { hidden: p.hidden, text: p.innerText, buttons: p.querySelectorAll('button').length };
    });
    check('悬停事实存疑弹出原因与核查方向且零按钮',
      !pop3.hidden && pop3.text.includes('人的本质') && pop3.text.includes('核查方向') && pop3.buttons === 0,
      JSON.stringify(pop3));

    // 5. 显式点绿（采纳）、点红（保留）、勾选存疑、自由手改后撤销仍保留手改内容
    await page.click('#doc .ai-ins[data-ai-id="l1-1"]');
    await page.click('#doc .ai-ins[data-ai-id="l1-2"]');
    await page.click('#doc .ai-del[data-ai-id="l2-1"]');
    await page.click('#doc .ai-ins[data-ai-id="l1-4"]');

    // 先在第一段手改加字，再撤销刚刚采纳的 l1-4（在表格里），验证手改文字不被抹掉！
    await page.click('#doc p', { position: { x: 8, y: 8 } });
    await page.keyboard.type('手改前缀');
    await page.click('#undoBtn');
    const afterUndoState = await page.evaluate(() => ({
      l14Restored: document.querySelectorAll('#doc .ai-ins[data-ai-id="l1-4"]').length === 1,
      manualPreserved: document.querySelector('#doc p').textContent.includes('手改前缀'),
    }));
    check('点撤销恢复了上一步修订且完整保留了后续手改文字',
      afterUndoState.l14Restored && afterUndoState.manualPreserved,
      JSON.stringify(afterUndoState));

    // 重新采纳 l1-4，并勾选 l3-1
    await page.click('#doc .ai-ins[data-ai-id="l1-4"]');
    await page.click('#doc .ai-check[data-ai-id="l3-1"]');

    // 点击「完成校对」真实提交到宿主
    await page.click('#submitBtn');
    await page.waitForFunction(() => document.getElementById('saveState')?.textContent === '已提交');

    const fbRaw = await waitFor(() => existsSync(built.feedback) && readFileSync(built.feedback, 'utf8'), 4000, 'feedback 落盘');
    const fb = JSON.parse(fbRaw);
    check('提交契约为 editor-decisions/3 且 default_accepted=false', fb.contract === 'editor-decisions/3' && fb.default_accepted === false);
    check('page.host 准确上报 local', fb.page && fb.page.host === 'local', JSON.stringify(fb.page));
    check('accepted / rejected / untouched / l3_find 全部准确',
      JSON.stringify(fb.accepted_changes) === JSON.stringify(['l1-1', 'l1-2', 'l1-4'])
        && JSON.stringify(fb.rejected_changes) === JSON.stringify(['l2-1'])
        && JSON.stringify(fb.untouched_changes) === JSON.stringify(['l1-3'])
        && JSON.stringify(fb.l3_find) === JSON.stringify(['l3-1']),
      JSON.stringify({ a: fb.accepted_changes, r: fb.rejected_changes, u: fb.untouched_changes, l3: fb.l3_find }));
    check('final_text 包含手改内容、点绿修改并保留了未点项(l1-3)与点红项(l2-1)',
      fb.final_text.includes('手改前缀')
        && fb.final_text.includes('平静地表达')
        && fb.final_text.includes('但发出去，朋友说')
        && fb.final_text.includes('Estée Lauder的 “Every')
        && fb.final_text.includes('对抗岁月的具体的“抗皱”')
        && fb.final_text.includes('| 成分 | 玻色因配方 |')
        && fb.final_text.includes('const keepMe = "波色因";'),
      fb.final_text);

    await httpJson('POST', `${base}/__review/shutdown`).catch(() => {});
  } finally {
    if (browser) await browser.close();
    host.kill('SIGTERM');
  }

  // 6. export-clean.mjs 正反例测试
  const dryRun = spawnSync(process.execPath, [
    join(SKILL_DIR, 'scripts', 'export-clean.mjs'),
    '--feedback', built.feedback, '--dry-run',
  ], { encoding: 'utf8' });
  check('export-clean --dry-run 退出码 0 且不提前写盘', dryRun.status === 0 && !existsSync(cleanPath), dryRun.stderr);

  const exportRes = spawnSync(process.execPath, [
    join(SKILL_DIR, 'scripts', 'export-clean.mjs'),
    '--feedback', built.feedback,
  ], { encoding: 'utf8' });
  check('export-clean 正常写出干净版', exportRes.status === 0 && existsSync(cleanPath), exportRes.stderr);
  if (exportRes.status === 0) {
    const out = JSON.parse(exportRes.stdout);
    check('export-clean 返回结构化摘要并富集 l3_items',
      out.status === 'exported'
        && out.l3_items.length === 1
        && out.l3_items[0].direction.includes('费尔巴哈')
        && out.integrity.warnings.length === 0,
      exportRes.stdout);
  }

  // 反例：结构缺失告警（缺分割线与表格）
  const structWarnFb = join(workspace, 'struct-warn-feedback.json');
  writeFileSync(structWarnFb, JSON.stringify({
    contract: 'editor-decisions/3',
    article: { source: articlePath },
    final_text: '# 仅剩标题\n\n一段正文。',
  }), 'utf8');
  const warnRes = spawnSync(process.execPath, [
    join(SKILL_DIR, 'scripts', 'export-clean.mjs'),
    '--feedback', structWarnFb, '--dry-run',
  ], { encoding: 'utf8' });
  const warnOut = warnRes.status === 0 ? JSON.parse(warnRes.stdout) : null;
  check('export-clean 结构对照能检出表格/代码块/分割线变化告警',
    Boolean(warnOut && warnOut.integrity.warnings.some((w) => w.includes('表格'))
      && warnOut.integrity.warnings.some((w) => w.includes('分割线'))),
    warnRes.stdout);

  // 反例：旧契约拒绝
  const v2FbPath = join(workspace, 'v2-feedback.json');
  writeFileSync(v2FbPath, JSON.stringify({ contract: 'editor-decisions/2', final_text: '旧版' }), 'utf8');
  const v2Res = spawnSync(process.execPath, [
    join(SKILL_DIR, 'scripts', 'export-clean.mjs'),
    '--feedback', v2FbPath, '--out', join(workspace, 'v2.md'),
  ], { encoding: 'utf8' });
  check('export-clean 拒绝已废弃的 editor-decisions/2 契约', v2Res.status !== 0, v2Res.stderr);

  // 反例：残留标记拒写
  const dirtyFbPath = join(workspace, 'dirty-feedback.json');
  const dirtyOutPath = join(workspace, 'dirty-clean.md');
  writeFileSync(dirtyFbPath, JSON.stringify({
    contract: 'editor-decisions/3',
    final_text: '含残留 <span class="ai-del" data-ai-id="l1-1">测试</span>',
  }), 'utf8');
  const dirtyRes = spawnSync(process.execPath, [
    join(SKILL_DIR, 'scripts', 'export-clean.mjs'),
    '--feedback', dirtyFbPath, '--out', dirtyOutPath,
  ], { encoding: 'utf8' });
  check('export-clean 检测到残留修订标记 → 非零退出且拒绝写盘',
    dirtyRes.status !== 0 && !existsSync(dirtyOutPath),
    dirtyRes.stderr);

  // 反例：空 final_text 拒写
  const emptyFbPath = join(workspace, 'empty-feedback.json');
  writeFileSync(emptyFbPath, JSON.stringify({ contract: 'editor-decisions/3', final_text: '   ' }), 'utf8');
  const emptyRes = spawnSync(process.execPath, [
    join(SKILL_DIR, 'scripts', 'export-clean.mjs'),
    '--feedback', emptyFbPath, '--out', dirtyOutPath,
  ], { encoding: 'utf8' });
  check('export-clean 空正文 → 非零退出且拒绝写盘', emptyRes.status !== 0 && !existsSync(dirtyOutPath), emptyRes.stderr);

  // 正例：Option A 默认原地覆写 + 自动备份 source.orig.md（二次导出不覆盖原稿备份）
  const inPlaceDir = join(workspace, 'inplace');
  const inPlaceReviewDir = join(inPlaceDir, '_reviews', 'demo-校对确认');
  const inPlaceSrc = join(inPlaceDir, 'demo.md');
  const inPlaceFb = join(inPlaceReviewDir, 'review-feedback.json');
  const origBackup = join(inPlaceReviewDir, 'source.orig.md');
  spawnSync('mkdir', ['-p', inPlaceReviewDir]);
  writeFileSync(inPlaceSrc, '# 标题\n\n最初原稿正文。\n', 'utf8');
  writeFileSync(inPlaceFb, JSON.stringify({
    contract: 'editor-decisions/3',
    article: { title: 'demo', source: inPlaceSrc },
    final_text: '# 标题\n\n第一轮校对正文。\n',
  }), 'utf8');
  const optARes1 = spawnSync(process.execPath, [
    join(SKILL_DIR, 'scripts', 'export-clean.mjs'),
    '--feedback', inPlaceFb,
  ], { encoding: 'utf8' });
  const optAOut1 = optARes1.status === 0 ? JSON.parse(optARes1.stdout) : null;
  check('export-clean 默认原地覆写并自动备份 source.orig.md',
    Boolean(
      optAOut1
      && optAOut1.clean_path === inPlaceSrc
      && optAOut1.backup_path === origBackup
      && existsSync(origBackup)
      && readFileSync(origBackup, 'utf8') === '# 标题\n\n最初原稿正文。\n'
      && readFileSync(inPlaceSrc, 'utf8') === '# 标题\n\n第一轮校对正文。\n'
    ),
    optARes1.stderr || optARes1.stdout);

  writeFileSync(inPlaceFb, JSON.stringify({
    contract: 'editor-decisions/3',
    article: { title: 'demo', source: inPlaceSrc },
    final_text: '# 标题\n\n第二轮核查后定稿。\n',
  }), 'utf8');
  const optARes2 = spawnSync(process.execPath, [
    join(SKILL_DIR, 'scripts', 'export-clean.mjs'),
    '--feedback', inPlaceFb,
  ], { encoding: 'utf8' });
  check('export-clean 二次导出更新正文且保留首次 source.orig.md 不被覆盖',
    optARes2.status === 0
      && readFileSync(inPlaceSrc, 'utf8') === '# 标题\n\n第二轮核查后定稿。\n'
      && readFileSync(origBackup, 'utf8') === '# 标题\n\n最初原稿正文。\n',
    optARes2.stderr || optARes2.stdout);

  rmSync(workspace, { recursive: true, force: true });
  return summary().failures;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then((f) => process.exit(f ? 1 : 0)).catch((err) => { console.error(err); process.exit(1); });
}
