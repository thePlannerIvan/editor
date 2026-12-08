#!/usr/bin/env node
/**
 * editor 融合 Planners-note 后的全链路回归网：
 *   1. 文档与词表卫生检查 + 已退役旧生成器清理检查；
 *   2. proofread.mjs 参数解析、--help、与数据校验闸门（废除 default / 缺源 / 找不到 / 多义 / 重叠 / 代码块保护 / 清洗行号）；
 *   3. 推送 l1/l2 -> replace、l3 -> flag 到 Planners-note 旁路审阅队列（磁盘 .md 零污染）；
 *   4. 真实 Playwright Chromium 打开 Planners-note：红绿成对渲染、纯删借邻字、悬停理由浮卡、点绿采纳/点红驳回/存疑勾选派发；
 *   5. proofread.mjs summary / verify-list 直接读取旁路状态与待查清单。
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createReporter, loadPlaywright } from './lib/helpers.mjs';

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROOFREAD = join(SKILL_DIR, 'scripts', 'proofread.mjs');
const { check, equal, summary } = createReporter();

function runNode(args, options = {}) {
  return spawnSync(process.execPath, args, { encoding: 'utf8', ...options });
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
    { id: 'l1-1', type: '的地得 · L3', before: '能够平静的表达', after: '能够平静地表达', note: '动词前用“地”' },
    { id: 'l1-2', type: '标点 · L5', before: '但发出去朋友说', after: '但发出去，朋友说', note: '句中停顿补逗号' },
    { id: 'l1-3', type: '多余空格 · L9', before: 'Estée Lauder的 “Every', after: 'Estée Lauder的“Every', note: '去掉空格' },
    { id: 'l1-4', type: '规范用字 · L11', before: '粘稠', after: '黏稠', all: true, note: '两处。' },
    { id: 'l1-5', type: '错别字 · L27', before: '波色因配方', after: '玻色因配方', note: '表内错字也应支持修订' },
  ],
  l2: [
    { id: 'l2-1', severity: 'medium', tag: '强调不足 · L3', note: '加「非常」。', before: '这是一件很重要的**加粗**事情', after: '这是一件非常重要的**加粗**事情' },
    { id: 'l2-2', severity: 'medium', tag: '用词重复 · L7', note: '删去重复的「具体的」。', before: '对抗岁月的具体的“抗皱”', after: '对抗岁月的“抗皱”' },
  ],
  l3: [
    { id: 'l3-1', level: '高', tag: '名言 · L31', context: '人是所有社会关系的总和', reason: '通行译法有「人的本质」。', direction: '核对《关于费尔巴哈的提纲》中译本。' },
  ],
};

async function main() {
  const hygiene = runNode([join(SKILL_DIR, 'evals', 'test_doc_hygiene.mjs')]);
  check('文档与领域词表守卫通过', hygiene.status === 0, (hygiene.stdout || hygiene.stderr || '').trim());

  const resolverCheck = runNode([join(SKILL_DIR, 'scripts', 'lib', 'planners-note.mjs'), '--check']);
  check('planners-note 模块定位成功', resolverCheck.status === 0, resolverCheck.stderr || resolverCheck.stdout);

  const helpRes = runNode([PROOFREAD, '--help']);
  check('proofread.mjs --help 正常退出', helpRes.status === 0 && helpRes.stdout.includes('summary'));
  const helpOut = helpRes.stdout || '';
  const helpRequiredTokens = [
    'article.title',
    'article.source',
    '/^[a-z0-9][a-z0-9-]*$/',
    'before',
    'after',
    'severity',
    'level',
    'context',
    'reason',
    'direction',
    'default',
  ];
  const missingHelpTokens = helpRequiredTokens.filter((token) => !helpOut.includes(token));
  check(
    'proofread.mjs --help 输出 --data <json> 严格必填字段契约',
    missingHelpTokens.length === 0,
    missingHelpTokens.length ? `missing tokens: ${missingHelpTokens.join(', ')}` : '',
  );

  const workspace = mkdtempSync(join(tmpdir(), 'editor-pmd-eval-'));
  try {
    const articlePath = join(workspace, 'article.md');
    const dataPath = join(workspace, 'review-data.json');
    writeFileSync(articlePath, ARTICLE, 'utf8');
    const fixture = { ...FIXTURE, article: { title: '夹具文章', source: articlePath } };
    writeFileSync(dataPath, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');

    // ---------- 校验闸门正反例 ----------
    const withDefault = { ...fixture, l1: [{ id: 'l1-d', type: 'x', before: '能够平静的表达', after: '能够平静地表达', default: 'reject' }] };
    writeFileSync(join(workspace, 'with-default.json'), JSON.stringify(withDefault));
    const defRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'with-default.json')]);
    check('传入已废除的 default 字段 → 拒绝', defRes.status !== 0 && /default/.test(`${defRes.stdout}${defRes.stderr}`));

    const notFound = { ...fixture, l1: [{ id: 'l1-x', type: 'x', before: '原文里没有这句', after: '改成这样' }] };
    writeFileSync(join(workspace, 'not-found.json'), JSON.stringify(notFound));
    const nfRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'not-found.json')]);
    check('锚点找不到 → 拒绝', nfRes.status !== 0 && /锚点没找到/.test(`${nfRes.stdout}${nfRes.stderr}`));

    const inCode = { ...fixture, l1: [{ id: 'l1-code', type: 'x', before: '波色因 不应被校对', after: '玻色因' }] };
    writeFileSync(join(workspace, 'in-code.json'), JSON.stringify(inCode));
    const codeRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'in-code.json')]);
    check('代码块内容不参与校对锚定 → 拒绝', codeRes.status !== 0 && /锚点没找到/.test(`${codeRes.stdout}${codeRes.stderr}`));

    const ambiguous = { ...fixture, l1: [{ id: 'l1-a', type: 'x', before: '粘稠', after: '黏稠' }] };
    writeFileSync(join(workspace, 'ambiguous.json'), JSON.stringify(ambiguous));
    const ambRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'ambiguous.json')]);
    check('锚点多义且无 all/nth → 拒绝', ambRes.status !== 0 && /出现 2 次/.test(`${ambRes.stdout}${ambRes.stderr}`));

    const overlap = {
      ...fixture,
      l1: [
        { id: 'l1-a', type: 'x', before: '能够平静的表达', after: '能够平静地表达' },
        { id: 'l1-b', type: 'x', before: '平静的表达', after: '平静地表达' },
      ],
    };
    writeFileSync(join(workspace, 'overlap.json'), JSON.stringify(overlap));
    const ovRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'overlap.json')]);
    check('修订范围重叠 → 拒绝', ovRes.status !== 0 && /重叠/.test(`${ovRes.stdout}${ovRes.stderr}`));

    const badSev = { ...fixture, l2: [{ ...fixture.l2[0], severity: 'critical' }] };
    writeFileSync(join(workspace, 'bad-sev.json'), JSON.stringify(badSev));
    const sevRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'bad-sev.json')]);
    check('非法 severity → 拒绝', sevRes.status !== 0 && /severity/.test(`${sevRes.stdout}${sevRes.stderr}`));

    const dup = { ...fixture, l1: [FIXTURE.l1[0], { ...FIXTURE.l1[1], id: 'l1-1' }] };
    writeFileSync(join(workspace, 'dup.json'), JSON.stringify(dup));
    const dupRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'dup.json')]);
    check('重复 id → 拒绝', dupRes.status !== 0 && /重复/.test(`${dupRes.stdout}${dupRes.stderr}`));

    for (const [label, badNth] of [['负整数 -1', -1], ['字符串 "0"', '0']]) {
      const badL3Nth = { ...fixture, l3: [{ ...fixture.l3[0], nth: badNth }] };
      const badL3Path = join(workspace, `bad-l3-nth-${String(badNth)}.json`);
      writeFileSync(badL3Path, JSON.stringify(badL3Nth));
      const l3NthRes = runNode([PROOFREAD, 'push', '--data', badL3Path]);
      check(`非法 l3[].nth（${label}）→ 拒绝`, l3NthRes.status !== 0 && /l3\s+l3-1\.nth\s+必须是非负整数/.test(`${l3NthRes.stdout}${l3NthRes.stderr}`), `${l3NthRes.stdout}${l3NthRes.stderr}`);
    }

    // ---------- 推送进 Planners-note 并验证纯净无锚点 ----------
    const pushRes = runNode([PROOFREAD, 'push', '--data', dataPath, '--surface', '--json']);
    check('proofread push --surface 退出码 0', pushRes.status === 0, pushRes.stderr || pushRes.stdout);
    const pushed = pushRes.status === 0 ? JSON.parse(pushRes.stdout) : null;
    check('推送返回结构化计数 (5 条 l1 含 2 处 all=6 个 replace, 2 条 l2, 1 条 l3)',
      Boolean(pushed && pushed.ok && pushed.pushed.replace === 8 && pushed.pushed.flag === 1 && existsSync(pushed.surface_path)),
      pushRes.stdout);
    check('推送后原稿 .md 逐字节纯净无锚点', readFileSync(articlePath, 'utf8') === ARTICLE);
    check('reason 已清洗掉调试行号 (· L3)',
      pushed?.suggestions?.every((s) => !/·\s*L\d+/.test(s.reason || '') && !/\bL[123]\b/.test(s.reason || '')));

    // ---------- Playwright 真实浏览器端到端审阅闭环 ----------
    const { requireModule } = await import(pathToFileURL(join(SKILL_DIR, 'scripts', 'lib', 'planners-note.mjs')).href);
    const pmdRoot = requireModule();
    const { startServer } = await import(pathToFileURL(join(pmdRoot, 'scripts', 'lib', 'server.mjs')).href);

    const srv = await startServer({ docPath: articlePath, port: 0, idleExitGraceMs: 0 });
    const pw = await loadPlaywright();
    const browser = await pw.chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
      await page.goto(srv.baseUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean(window.__plannersNoteApp?.editor));
      await page.waitForSelector('.cm-pmd-replace[data-suggestion-id="l1-1"]');

      // 1. 纯删/纯增借邻字成对呈现
      const pairCheck = await page.evaluate(() => {
        const getPair = (id) => {
          const el = document.querySelector(`.cm-pmd-replace[data-suggestion-id="${id}"]`);
          return {
            del: el?.querySelector('.cm-pmd-del')?.textContent ?? '',
            ins: el?.querySelector('.cm-pmd-ins')?.textContent ?? '',
          };
        };
        return {
          p12: getPair('l1-2'),
          p13: getPair('l1-3'),
          p22: getPair('l2-2'),
          p15: getPair('l1-5'),
        };
      });
      check('纯新增（逗号）借邻字成对呈现', pairCheck.p12.del === '去' && pairCheck.p12.ins === '去，', JSON.stringify(pairCheck.p12));
      check('纯空白删除（多余空格）借左右邻字成对', pairCheck.p13.del === '的 “' && pairCheck.p13.ins === '的“', JSON.stringify(pairCheck.p13));
      check('纯删除（多余词语）借邻字成对', pairCheck.p22.del === '的具体的' && pairCheck.p22.ins === '的', JSON.stringify(pairCheck.p22));
      check('表格单元格内的错字可正常锚定成红绿对', pairCheck.p15.del.includes('波') && pairCheck.p15.ins.includes('玻'), JSON.stringify(pairCheck.p15));

      // 2. 悬停显示纯文字理由浮卡且零按钮
      await page.hover('.cm-pmd-replace[data-suggestion-id="l1-1"] .cm-pmd-ins');
      const pop1 = await page.evaluate(() => {
        const p = document.querySelector('#suggestionPopover');
        return { hidden: p?.hidden, text: p?.innerText ?? '', buttons: p?.querySelectorAll('button').length ?? 0 };
      });
      check('悬停修订项显示纯文字理由浮卡且零按钮', !pop1.hidden && pop1.text.includes('动词前用“地”') && pop1.buttons === 0);

      await page.hover('.cm-pmd-flag[data-suggestion-id="l3-1"]');
      const pop3 = await page.evaluate(() => {
        const p = document.querySelector('#suggestionPopover');
        return { hidden: p?.hidden, text: p?.innerText ?? '' };
      });
      check('悬停存疑显示原因与核查方向', !pop3.hidden && pop3.text.includes('人的本质') && pop3.text.includes('核查方向'));

      // 3. 点绿采纳 l1-1, l1-2, l1-5, l2-2；点红驳回 l2-1；勾选存疑 l3-1 并派发查证
      await page.click('.cm-pmd-replace[data-suggestion-id="l1-1"] .cm-pmd-ins');
      await page.click('.cm-pmd-replace[data-suggestion-id="l1-2"] .cm-pmd-ins');
      await page.click('.cm-pmd-replace[data-suggestion-id="l1-5"] .cm-pmd-ins');
      await page.click('.cm-pmd-replace[data-suggestion-id="l2-2"] .cm-pmd-ins');
      await page.click('.cm-pmd-replace[data-suggestion-id="l2-1"] .cm-pmd-del');
      await page.click('.cm-pmd-flag-badge[data-suggestion-id="l3-1"]');
      await page.waitForSelector('#reviewDock #verifyFlagsBtn');
      await page.click('#reviewDock #verifyFlagsBtn');

      await page.waitForFunction(() => {
        const txt = window.__plannersNoteApp.editor.getContent();
        return txt.includes('平静地表达')
          && txt.includes('但发出去，朋友说')
          && txt.includes('玻色因配方')
          && txt.includes('对抗岁月的“抗皱”')
          && !window.__plannersNoteApp.editor.isDirty();
      });
      await page.waitForFunction(async () => {
        const res = await fetch('/api/tasks').then((r) => r.json());
        return res.tasks.some((t) => t.kind === 'flag_verify');
      });

      const diskText = readFileSync(articlePath, 'utf8');
      check('落盘纯净 .md 包含点绿修改且保留未点(l1-3)/点红(l2-1)/代码块',
        diskText.includes('平静地表达')
          && diskText.includes('但发出去，朋友说')
          && diskText.includes('玻色因配方')
          && diskText.includes('对抗岁月的“抗皱”')
          && diskText.includes('Estée Lauder的 “Every')
          && diskText.includes('这是一件很重要的**加粗**事情')
          && diskText.includes('// 代码块里的 波色因 不应被校对改动')
          && !diskText.includes('<!-- b:'));
    } finally {
      await browser.close();
      await srv.close();
    }

    // ---------- summary & verify-list CLI ----------
    const sumRes = runNode([PROOFREAD, 'summary', articlePath, '--json']);
    check('proofread summary 退出码 0', sumRes.status === 0, sumRes.stderr || sumRes.stdout);
    const sum = sumRes.status === 0 ? JSON.parse(sumRes.stdout) : null;
    equal('summary 统计准确 (accepted=4, rejected=1, pending=3, flag_checked=1)',
      sum ? [sum.counts.accepted, sum.counts.rejected, sum.counts.pending, sum.counts.flag_checked] : null,
      [4, 1, 3, 1]);
    check('summary 包含被驳回建议用于风格记忆判断',
      Boolean(sum?.rejected_items?.some((r) => r.id === 'l2-1')));

    const verifyRes = runNode([PROOFREAD, '--verify-list', articlePath, '--json']);
    check('proofread --verify-list 返回勾选的存疑项与核查方向',
      verifyRes.status === 0 && JSON.parse(verifyRes.stdout).items.some((it) => it.id === 'l3-1' && it.verifyHint.includes('费尔巴哈')));
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }

  const { total, failures, results } = summary();
  console.log(`\n${failures === 0 ? '✓ 全绿' : '✗ 有红'}：${total - failures}/${total} 条通过`);
  if (failures) {
    results.filter((item) => !item.ok).forEach((item) => console.log(`  · ${item.name}${item.detail ? `\n    ${item.detail}` : ''}`));
  }
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
