#!/usr/bin/env node
/**
 * editor 融合 Planners-note 后的全链路回归网：
 *   1. 文档与词表卫生检查 + 已退役旧生成器清理检查；
 *   2. proofread.mjs 参数解析、--help、与数据校验门禁（废除 default / 缺源 / 找不到 / 多义 / 重叠 / 代码块与行内代码保护 / 清洗行号）；
 *   3. 推送 l1/l2 -> replace、l3 -> flag 到 Planners-note 旁路审阅队列（磁盘 .md 零污染）；
 *   4. 真实 Playwright Chromium 打开 Planners-note：红绿成对渲染、纯删借邻字、悬停理由浮卡、点绿采纳/点红驳回/存疑勾选派发；
 *   5. proofread.mjs summary / verify-list 直接读取旁路状态与待查清单。
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
  check('文档与领域词表门禁通过', hygiene.status === 0, (hygiene.stdout || hygiene.stderr || '').trim());

  const resolverCheck = runNode([join(SKILL_DIR, 'scripts', 'lib', 'planners-note.mjs'), '--check']);
  const resolverJson = resolverCheck.status === 0 ? JSON.parse(resolverCheck.stdout) : null;
  check(
    'planners-note 模块定位成功并暴露唯一公开 ESM API 入口 (scripts/api.mjs)',
    Boolean(resolverJson?.ok && typeof resolverJson.api === 'string' && resolverJson.api.endsWith(join('scripts', 'api.mjs'))),
    resolverCheck.stderr || resolverCheck.stdout,
  );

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
    'detail',
    '--dismiss',
    'tasks --take',
  ];
  const missingHelpTokens = helpRequiredTokens.filter((token) => !helpOut.includes(token));
  check(
    'proofread.mjs --help 输出 --data <json> 严格必填字段契约与 v2.0 协作提示',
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

    // ---------- 校验门禁正反例 ----------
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

    // 行内代码（`...`）与链接引用定义块（[ref]: ...）屏蔽测试
    const shieldingMdPath = join(workspace, 'shielding.md');
    writeFileSync(shieldingMdPath, [
      '# 行内代码与引用定义屏蔽',
      '',
      '技术键名 `波色因术语` 保持原样，而正文里的波色因术语应当改为玻色因术语，详见 [参考资料][ref-bosein]。',
      '',
      '另外，只出现在代码里的 `独家内部键名` 不应被校对命中。',
      '',
      '[ref-bosein]: https://example.com/bosein "波色因术语与仅在引用定义中的词条"',
      '',
    ].join('\n'), 'utf8');

    const onlyInlineCodeData = {
      article: { title: '屏蔽测试', source: shieldingMdPath },
      l1: [{ id: 'l1-inline-code', type: '错字', before: '独家内部键名', after: '外部键名' }],
      l2: [],
      l3: [],
    };
    writeFileSync(join(workspace, 'only-inline-code.json'), JSON.stringify(onlyInlineCodeData));
    const onlyInlineRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'only-inline-code.json')]);
    check('行内代码（`...`）内容不参与校对锚定 → 拒绝', onlyInlineRes.status !== 0 && /锚点没找到/.test(`${onlyInlineRes.stdout}${onlyInlineRes.stderr}`));

    const onlyLinkDefData = {
      article: { title: '屏蔽测试', source: shieldingMdPath },
      l1: [{ id: 'l1-link-def', type: '错字', before: '仅在引用定义中的词条', after: '改后词条' }],
      l2: [],
      l3: [],
    };
    writeFileSync(join(workspace, 'only-link-def.json'), JSON.stringify(onlyLinkDefData));
    const onlyLinkDefRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'only-link-def.json')]);
    check('链接引用定义块（[ref]: ...）内容不参与校对锚定 → 拒绝', onlyLinkDefRes.status !== 0 && /锚点没找到/.test(`${onlyLinkDefRes.stdout}${onlyLinkDefRes.stderr}`));

    const prosePlusCodeAndDefData = {
      article: { title: '屏蔽测试', source: shieldingMdPath },
      l1: [{ id: 'l1-prose-only', type: '错字', before: '波色因术语', after: '玻色因术语' }],
      l2: [],
      l3: [],
    };
    writeFileSync(join(workspace, 'prose-plus-code.json'), JSON.stringify(prosePlusCodeAndDefData));
    const proseOnlyRes = runNode([PROOFREAD, 'push', '--data', join(workspace, 'prose-plus-code.json'), '--session', 'sess-shield-99', '--runtime', 'antigravity', '--json']);
    check('同词同时出现在行内代码、链接引用定义与正文时：不误报多义且精准命中正文唯一处', proseOnlyRes.status === 0, proseOnlyRes.stderr || proseOnlyRes.stdout);
    const proseOnlyOut = proseOnlyRes.status === 0 ? JSON.parse(proseOnlyRes.stdout) : null;
    check(
      'proofread push 透传 --session 与 --runtime 到 next_cmds.{open,wait}',
      Boolean(
        proseOnlyOut?.next_cmds?.open?.includes('--session "sess-shield-99"')
        && proseOnlyOut?.next_cmds?.open?.includes('--runtime "antigravity"')
        && proseOnlyOut?.next_cmds?.wait?.includes('--session "sess-shield-99"')
        && proseOnlyOut?.next_cmds?.wait?.includes('--runtime "antigravity"'),
      ),
      JSON.stringify(proseOnlyOut?.next_cmds),
    );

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

    // ---------- 推送进 Planners-note 并验证纯净无锚点、detail 映射与 v2.0 紧凑回执 ----------
    const pushRes = runNode([PROOFREAD, 'push', '--data', dataPath, '--surface', '--json']);
    check('proofread push --surface 退出码 0', pushRes.status === 0, pushRes.stderr || pushRes.stdout);
    const pushed = pushRes.status === 0 ? JSON.parse(pushRes.stdout) : null;
    check('推送返回结构化计数 (5 条 l1 含 2 处 all=6 个 replace, 2 条 l2, 1 条 l3) 与 v2.0 紧凑回执',
      Boolean(
        pushed
        && pushed.ok
        && pushed.status === 'ok'
        && pushed.partial === false
        && Array.isArray(pushed.added)
        && pushed.added.length === 9
        && Array.isArray(pushed.dismissed)
        && pushed.dismissed.length === 0
        && Array.isArray(pushed.rejected)
        && pushed.rejected.length === 0
        && pushed.pushed.replace === 8
        && pushed.pushed.flag === 1
        && existsSync(pushed.surface_path),
      ),
      pushRes.stdout);
    check('pushed.added 均携带内联 resolved 定位与中性 detail 字段',
      Boolean(
        pushed?.added?.length === 9
        && pushed.added.every((s) => s.resolved?.status === 'resolved'
          && Number.isInteger(s.resolved.from)
          && Number.isInteger(s.resolved.to)
          && s.source === 'editor'
          && typeof s.detail === 'string'),
      ),
      JSON.stringify(pushed?.added?.map((s) => ({ id: s.id, source: s.source, detail: s.detail, resolved: s.resolved }))));
    const pushedFlag = pushed?.added?.find((s) => s.id === 'l3-1');
    check(
      'l3[].direction 经 editor 格式化为中性 detail（核查方向：...）',
      pushedFlag?.kind === 'flag'
        && pushedFlag?.detail === '核查方向：核对《关于费尔巴哈的提纲》中译本。',
      JSON.stringify(pushedFlag),
    );
    check('推送后原稿 .md 逐字节纯净无锚点', readFileSync(articlePath, 'utf8') === ARTICLE);
    check('reason 已清洗掉调试行号 (· L3)',
      pushed?.suggestions?.every((s) => !/·\s*L\d+/.test(s.reason || '') && !/\bL[123]\b/.test(s.reason || '')));

    // 验证已带「核查方向：」前缀的 direction 不会重复拼接前缀
    const prefixedMdPath = join(workspace, 'prefixed.md');
    writeFileSync(prefixedMdPath, '# 前缀幂等测试\n\n数据显示去年营收增长 300%。\n', 'utf8');
    const prefixedDataPath = join(workspace, 'prefixed-data.json');
    writeFileSync(prefixedDataPath, JSON.stringify({
      article: { title: '前缀幂等测试', source: prefixedMdPath },
      l1: [],
      l2: [],
      l3: [{
        id: 'l3-prefixed',
        level: '中',
        context: '去年营收增长 300%',
        reason: '口径需核实',
        direction: '核查方向：核对年报原文',
      }],
    }), 'utf8');
    const prefixedPushRes = runNode([PROOFREAD, 'push', '--data', prefixedDataPath, '--json']);
    const prefixedPushed = prefixedPushRes.status === 0 ? JSON.parse(prefixedPushRes.stdout) : null;
    check(
      '已带「核查方向：」前缀的 l3[].direction 不重复拼接前缀',
      prefixedPushRes.status === 0 && prefixedPushed?.added?.[0]?.detail === '核查方向：核对年报原文',
      prefixedPushRes.stderr || prefixedPushRes.stdout,
    );

    // ---------- 公开 ESM API 接缝隔离 & partial/rejected 回执显式告警测试 ----------
    const { loadPlannersNoteApi, plannersNoteCliPath, requireModule } = await import(
      pathToFileURL(join(SKILL_DIR, 'scripts', 'lib', 'planners-note.mjs')).href
    );
    const pmdRoot = requireModule();
    const pmdCliPath = plannersNoteCliPath();
    const pmdApi = await loadPlannersNoteApi();
    const realApiHref = pathToFileURL(join(pmdRoot, 'scripts', 'api.mjs')).href;

    const apiOnlyStubRoot = join(workspace, 'api-only-planners-note');
    mkdirSync(join(apiOnlyStubRoot, 'scripts'), { recursive: true });
    writeFileSync(join(apiOnlyStubRoot, 'scripts', 'planners-note.mjs'), '// stub cli marker only\n', 'utf8');
    writeFileSync(join(apiOnlyStubRoot, 'scripts', 'api.mjs'), [
      `import { parseDocument, maskInlineCodeSpans, resolveAmbientSession, listSuggestions, listTasks } from ${JSON.stringify(realApiHref)};`,
      'export { parseDocument, maskInlineCodeSpans, resolveAmbientSession, listSuggestions, listTasks };',
      'export async function pushSuggestions(_docPath, payload) {',
      '  const items = Array.isArray(payload) ? payload : (payload?.suggestions ?? []);',
      '  return {',
      '    ok: false,',
      '    status: "partial",',
      '    partial: true,',
      '    added: items.slice(0, 1).map((item) => ({',
      '      id: item.id, kind: item.kind, source: item.source, status: "pending",',
      '      resolved: { status: "resolved", from: item.from, to: item.to, tier: 1, confidence: 1 },',
      '    })),',
      '    dismissed: [],',
      '    rejected: [{',
      '      index: 1,',
      '      id: items[1]?.id ?? "l3-1",',
      '      code: "anchor_ambiguous",',
      '      exact: items[1]?.exact ?? "",',
      '      match_count: 2,',
      '      candidates: [{ nth: 0, line: 3, context: "...示例..." }, { nth: 1, line: 9, context: "...示例..." }],',
      '      message: "Simulated partial rejection from public api.mjs",',
      '    }],',
      '  };',
      '}',
      'export async function buildSurface() { throw new Error("buildSurface must not be called on partial rejection"); }',
      '',
    ].join('\n'), 'utf8');

    const partialMdPath = join(workspace, 'partial.md');
    writeFileSync(partialMdPath, '# 局部拒绝测试\n\n第一句能够平静的表达，第二句人是所有社会关系的总和。\n', 'utf8');
    const partialDataPath = join(workspace, 'partial-data.json');
    writeFileSync(partialDataPath, JSON.stringify({
      article: { title: '局部拒绝测试', source: partialMdPath },
      l1: [{ id: 'l1-ok', type: '的地得', before: '平静的表达', after: '平静地表达', note: '动词前用地' }],
      l2: [],
      l3: [{ id: 'l3-rej', level: '高', context: '人是所有社会关系的总和', reason: '核实译文', direction: '查中译本' }],
    }), 'utf8');
    const partialPushRes = runNode(
      [PROOFREAD, 'push', '--data', partialDataPath, '--surface', '--json'],
      { env: { ...process.env, PLANNERS_NOTE_HOME: apiOnlyStubRoot } },
    );
    check(
      '仅暴露 scripts/api.mjs（无 scripts/lib/）时 proofread push 正常走公开接缝，且对 partial/rejected 回执显式报错并列出候选行号',
      partialPushRes.status !== 0
        && /l3-rej/.test(partialPushRes.stderr)
        && /anchor_ambiguous/.test(partialPushRes.stderr)
        && /partial/.test(partialPushRes.stderr)
        && /nth=0@L3/.test(partialPushRes.stderr),
      `status=${partialPushRes.status}\nstdout=${partialPushRes.stdout}\nstderr=${partialPushRes.stderr}`,
    );

    const apiOnlySummaryRes = runNode(
      [PROOFREAD, 'summary', articlePath, '--json'],
      { env: { ...process.env, PLANNERS_NOTE_HOME: apiOnlyStubRoot } },
    );
    check(
      '仅暴露 scripts/api.mjs（无 scripts/lib/）时 proofread summary 正常读取旁路状态',
      apiOnlySummaryRes.status === 0 && JSON.parse(apiOnlySummaryRes.stdout).counts.flag_total === 1,
      apiOnlySummaryRes.stderr || apiOnlySummaryRes.stdout,
    );

    // ---------- Playwright 真实浏览器端到端审阅闭环 ----------
    const { startServer, listSuggestions } = pmdApi;

    const srv = await startServer({ docPath: articlePath, port: 0, idleExitGraceMs: 0 });
    const pw = await loadPlaywright();
    const browser = await pw.chromium.launch({ headless: true });
    let dispatchedFlagTask = null;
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
        return { hidden: p?.hidden, text: p?.innerText ?? '', buttons: p?.querySelectorAll('button').length ?? 0 };
      });
      check('悬停存疑显示原因浮卡且零按钮', !pop3.hidden && pop3.text.includes('人的本质') && pop3.buttons === 0, JSON.stringify(pop3));

      // 3. 点绿采纳 l1-1, l1-2, l1-5, l2-2；点红驳回 l2-1；勾选存疑 l3-1 并派发查证
      await page.click('.cm-pmd-replace[data-suggestion-id="l1-1"] .cm-pmd-ins');
      await page.click('.cm-pmd-replace[data-suggestion-id="l1-2"] .cm-pmd-ins');
      await page.click('.cm-pmd-replace[data-suggestion-id="l1-5"] .cm-pmd-ins');
      await page.click('.cm-pmd-replace[data-suggestion-id="l2-2"] .cm-pmd-ins');
      await page.click('.cm-pmd-replace[data-suggestion-id="l2-1"] .cm-pmd-del');
      await page.click('.cm-pmd-flag-badge[data-suggestion-id="l3-1"]');
      await page.waitForSelector('#verifyFlagsBtn');
      await page.click('#verifyFlagsBtn');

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
      dispatchedFlagTask = await page.evaluate(async () => {
        const res = await fetch('/api/tasks').then((r) => r.json());
        return res.tasks.find((t) => t.kind === 'flag_verify') ?? null;
      });
      check(
        '派发的 flag_verify 任务完整透传 editor 的 detail（核查方向：...）',
        Boolean(
          dispatchedFlagTask
          && dispatchedFlagTask.items?.[0]?.detail === '核查方向：核对《关于费尔巴哈的提纲》中译本。'
          && dispatchedFlagTask.text.includes('核查方向：核对《关于费尔巴哈的提纲》中译本。'),
        ),
        JSON.stringify(dispatchedFlagTask),
      );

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

      // 通过内核公开 /api/sync compare: true 构造真实的 source=external 冲突（不改动磁盘 .md）
      const compareRes = await page.evaluate(async (altContent) => {
        const r = await fetch('/api/sync', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ content: altContent, compare: true }),
        });
        return r.json();
      }, diskText.replace('无序列表第一项', '外部冲突第一项'));
      check(
        '内核 compare 模式产生真实 source=external 合并冲突且原稿 .md 不变',
        Boolean(
          compareRes?.ok
          && compareRes.conflicts?.some((c) => c.source === 'external')
          && readFileSync(articlePath, 'utf8') === diskText,
        ),
        JSON.stringify(compareRes),
      );
    } finally {
      await browser.close();
      await srv.close();
    }

    const allStored = await listSuggestions(articlePath);
    check(
      '旁路队列中确含内核 source=external 冲突供 summary/status 排除验证',
      allStored.suggestions.some((s) => s.source === 'external'),
    );

    // ---------- summary & verify-list CLI ----------
    const sumRes = runNode([PROOFREAD, 'summary', articlePath, '--json']);
    check('proofread summary 退出码 0', sumRes.status === 0, sumRes.stderr || sumRes.stdout);
    const sum = sumRes.status === 0 ? JSON.parse(sumRes.stdout) : null;
    equal('summary 统计准确 (accepted=4, rejected=1, pending=3, flag_checked=1，已排除 external 冲突)',
      sum ? [sum.counts.accepted, sum.counts.rejected, sum.counts.pending, sum.counts.flag_checked] : null,
      [4, 1, 3, 1]);
    check('summary 包含被驳回建议用于风格记忆判断',
      Boolean(sum?.rejected_items?.some((r) => r.id === 'l2-1')));
    check(
      'summary.verify_list 读回 detail 与去前缀 direction',
      Boolean(
        sum?.verify_list?.some((it) => it.id === 'l3-1'
          && it.detail === '核查方向：核对《关于费尔巴哈的提纲》中译本。'
          && it.direction === '核对《关于费尔巴哈的提纲》中译本。'),
      ),
      JSON.stringify(sum?.verify_list),
    );

    const verifyRes = runNode([PROOFREAD, '--verify-list', articlePath, '--json']);
    const verifyJson = verifyRes.status === 0 ? JSON.parse(verifyRes.stdout) : null;
    check('proofread --verify-list 返回勾选的存疑项、detail 与 direction',
      Boolean(
        verifyJson?.items?.some((it) => it.id === 'l3-1'
          && it.detail === '核查方向：核对《关于费尔巴哈的提纲》中译本。'
          && it.direction === '核对《关于费尔巴哈的提纲》中译本。'),
      ),
      verifyRes.stderr || verifyRes.stdout);

    // ---------- 查证回流：补推规范 v2.0 source=agent 建议、显式消标 flag 与 status 子命令 ----------
    const followupPayloadPath = join(workspace, 'followup.json');
    writeFileSync(followupPayloadPath, JSON.stringify({
      suggestions: [
        {
          id: 'followup-agent-1',
          kind: 'replace',
          source: 'agent',
          exact: '投放成本很低',
          replacement: '获客投放成本很低',
          reason: '查证后补充口径限定',
        },
      ],
    }), 'utf8');
    const followupPush = runNode([pmdCliPath, 'suggest', articlePath, '--file', followupPayloadPath, '--dismiss', 'l3-1']);
    check('planners-note suggest 支持规范 v2.0 载荷补推查证建议并同步 --dismiss 清除已核实无误的 flag', followupPush.status === 0, followupPush.stderr || followupPush.stdout);

    const statusRes = runNode([PROOFREAD, 'status', articlePath, '--json']);
    check('proofread status 子命令正常退出', statusRes.status === 0, statusRes.stderr || statusRes.stdout);
    const statusJson = statusRes.status === 0 ? JSON.parse(statusRes.stdout) : null;
    equal(
      'status/summary 计入查证补推的 agent 建议、排除 external 合并冲突、并反映 flag_dismissed=1',
      statusJson ? [
        statusJson.counts.replace_total,
        statusJson.counts.pending,
        statusJson.counts.flag_checked,
        statusJson.counts.flag_dismissed,
        statusJson.verify_list.length,
      ] : null,
      [9, 4, 0, 1, 0],
    );

    const statusFlagRes = runNode([PROOFREAD, '--status', articlePath, '--json']);
    check('proofread --status 标志正常退出且输出一致', statusFlagRes.status === 0 && JSON.parse(statusFlagRes.stdout).counts.flag_dismissed === 1);

    // ---------- 符号链接路径调用与跨运行时目录模块发现 ----------
    const symlinkBinDir = join(workspace, 'symlink-bin');
    mkdirSync(symlinkBinDir, { recursive: true });
    const symlinkProofread = join(symlinkBinDir, 'proofread-link.mjs');
    const symlinkResolver = join(symlinkBinDir, 'planners-note-resolver-link.mjs');
    const symlinkHygiene = join(symlinkBinDir, 'doc-hygiene-link.mjs');
    symlinkSync(PROOFREAD, symlinkProofread);
    symlinkSync(join(SKILL_DIR, 'scripts', 'lib', 'planners-note.mjs'), symlinkResolver);
    symlinkSync(join(SKILL_DIR, 'evals', 'test_doc_hygiene.mjs'), symlinkHygiene);

    const symProofRes = runNode([symlinkProofread, 'status', articlePath, '--json']);
    check('经符号链接调用 proofread.mjs 仍正常执行主模块并输出 JSON', symProofRes.status === 0 && symProofRes.stdout.trim().startsWith('{'), symProofRes.stderr || symProofRes.stdout);

    const symResolverRes = runNode([symlinkResolver, '--check']);
    check('经符号链接调用 scripts/lib/planners-note.mjs --check 不静默吞掉输出', symResolverRes.status === 0 && symResolverRes.stdout.includes('"ok": true'), symResolverRes.stderr || symResolverRes.stdout);

    const symHygieneRes = runNode([symlinkHygiene]);
    check('经符号链接调用 evals/test_doc_hygiene.mjs 仍正常执行断言', symHygieneRes.status === 0 && symHygieneRes.stdout.includes('passed'), symHygieneRes.stderr || symHygieneRes.stdout);

    // 跨运行时目录发现：editor 安装在 ~/.gemini/config/skills/editor，而 planners-note 安装在 ~/.codex/skills/planners-note
    const fakeHome = join(workspace, 'fake-home');
    const isolatedEditorDir = join(fakeHome, '.gemini', 'config', 'skills', 'editor');
    const crossRuntimePmdDir = join(fakeHome, '.codex', 'skills', 'planners-note');
    mkdirSync(join(fakeHome, '.gemini', 'config', 'skills'), { recursive: true });
    mkdirSync(join(fakeHome, '.codex', 'skills'), { recursive: true });
    cpSync(join(SKILL_DIR, 'scripts'), join(isolatedEditorDir, 'scripts'), { recursive: true });
    symlinkSync(pmdRoot, crossRuntimePmdDir);

    const crossEnv = { ...process.env, HOME: fakeHome };
    delete crossEnv.PLANNERS_NOTE_HOME;
    delete crossEnv.PLANNERS_MODULES_HOME;
    const crossCheckRes = runNode([join(isolatedEditorDir, 'scripts', 'lib', 'planners-note.mjs'), '--check'], { env: crossEnv });
    check(
      '跨运行时目录（~/.gemini/.../editor -> ~/.codex/skills/planners-note）自动定位成功',
      crossCheckRes.status === 0 && crossCheckRes.stdout.includes('.codex/skills/planners-note'),
      crossCheckRes.stderr || crossCheckRes.stdout,
    );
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
