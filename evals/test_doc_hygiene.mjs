#!/usr/bin/env node
/**
 * editor 文档与领域词表门禁：
 *   1. GLOSSARY.md 与 docs/adr/ 存在且格式合规（YAML frontmatter status: accepted，已删除退役 0002）；
 *   2. GLOSSARY.md 保持纯领域语义，不泄露文件路径、内部协议或代码标识符；
 *   3. Skill 文档与测试不包含禁用词（审阅页/修订页/闸门/守卫/护栏/防线/工作稿/红字删除线/红色删除线）或旧规则引用；
 *   4. 已退役独立 HTML 校对导出脚本已彻底清理。
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReporter } from './lib/helpers.mjs';

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { check, summary } = createReporter();

const glossaryPath = join(SKILL_DIR, 'GLOSSARY.md');
const adrPath = join(SKILL_DIR, 'docs', 'adr', '0001-opt-in-inline-revisions.md');
const adr2Path = join(SKILL_DIR, 'docs', 'adr', '0002-in-place-clean-export-and-reviews-dir.md');

check('GLOSSARY.md 存在', existsSync(glossaryPath), glossaryPath);
check('ADR-0001 存在', existsSync(adrPath), adrPath);
check('已退役 ADR-0002 已删除', !existsSync(adr2Path), adr2Path);

if (existsSync(glossaryPath)) {
  const glossary = readFileSync(glossaryPath, 'utf8');
  const requiredTerms = ['原稿', '纯净文档', '修订项', '字词标点', '表达建议', '事实存疑', '理由浮卡', '干净版', '风格记忆', '门禁'];
  for (const term of requiredTerms) {
    check(`GLOSSARY.md 包含规范词条「${term}」`, glossary.includes(`**${term}`));
  }
  check('GLOSSARY.md 包含 _Avoid_ 禁用约束', glossary.includes('_Avoid_:'));
  const leakedImpl = /(?:scripts\/|assets\/|\.mjs|\.html|\.css|\.js\b|review-data\.json|review-feedback\.json|build-review-page|export-clean)/;
  check('GLOSSARY.md 不泄露实现文件与路径细节', !leakedImpl.test(glossary), glossary.match(leakedImpl)?.[0]);
}

if (existsSync(adrPath)) {
  const adr = readFileSync(adrPath, 'utf8');
  check('ADR-0001 使用 YAML frontmatter status: accepted', /^---\r?\nstatus:\s*accepted\r?\n---/.test(adr));
  check('ADR-0001 明确默认保留原文、邻字成对与纯净文档裁决', adr.includes('默认保留原文') && adr.includes('邻字成对') && adr.includes('纯净文档'));
  check('ADR-0001 不引用库顶 docs/adr/', !/(?:\.\.\/)+docs\/adr|02-skills-library\/docs\/adr/.test(adr));
  check('ADR-0001 零禁用词（审阅页/修订页/闸门/守卫等）', !/(?:红字删除线|红色删除线|审阅页|修订页|闸门|护栏|防线|守卫|工作稿)/.test(adr), adr.match(/(?:红字删除线|红色删除线|审阅页|修订页|闸门|护栏|防线|守卫|工作稿)/)?.[0]);
}

const retiredPaths = [
  'scripts/build-review-page.mjs',
  'scripts/export-clean.mjs',
  'scripts/lib/md-blocks.mjs',
  'scripts/lib/review-core.mjs',
  'assets/review-page.html',
  'assets/review-page.css',
  'assets/review-page.js',
];
for (const rel of retiredPaths) {
  check(`已退役文件已删除 (${rel})`, !existsSync(join(SKILL_DIR, rel)));
}

const forbiddenDocTerms = /(?:红字删除线|红色删除线|审阅页|修订页|闸门|护栏|防线|守卫|工作稿|(?<!DSH )Review Dock)/;
for (const docName of ['SKILL.md', 'README.md']) {
  const docPath = join(SKILL_DIR, docName);
  const text = readFileSync(docPath, 'utf8');
  check(`${docName} 已彻底清除 video-idea-system 引用`, !text.includes('video-idea-system'));
  check(`${docName} 已清除「没点的默认接受」与 ⌥ 快捷键旧规则`, !text.includes('没点的默认接受') && !text.includes('⌥'));
  check(`${docName} 已清除已退役脚本与独立校对网页引用`,
    !/(?:build-review-page|export-clean|review-page\.|editor-decisions\/3|review-feedback\.json|planners-review-core)/.test(text));
  check(`${docName} 零禁用词（审阅页/修订页/闸门/守卫/红字删除线等）`, !forbiddenDocTerms.test(text), text.match(forbiddenDocTerms)?.[0]);
}

const evalRunText = readFileSync(join(SKILL_DIR, 'evals', 'run.mjs'), 'utf8');
check('evals/run.mjs 零禁用词（闸门/守卫等）', !/(?:闸门|护栏|防线|守卫)/.test(evalRunText), evalRunText.match(/(?:闸门|护栏|防线|守卫)/)?.[0]);

function collectJsFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectJsFiles(full));
    else if (entry.isFile() && /\.(?:m?js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const codeFiles = [
  ...collectJsFiles(join(SKILL_DIR, 'scripts')),
  ...collectJsFiles(join(SKILL_DIR, 'evals')),
].filter((file) => realpathSync(file) !== realpathSync(fileURLToPath(import.meta.url)));

const internalPlannersNoteImportRe = /(?:loadPlannersNoteModule\s*\(|scripts\/lib\/(?!planners-note\.mjs)[a-z0-9-]+\.mjs|['"`]scripts['"`]\s*,\s*['"`]lib['"`]\s*,\s*['"`](?!planners-note\.mjs)[a-z0-9-]+\.mjs['"`]|import\([^)]*(?:scripts\/planners-note\.mjs|['"`]scripts['"`]\s*,\s*['"`]planners-note\.mjs['"`]))/;
const retiredVerifyHintRe = /\bverifyHint\b/;
const retiredReviewDockSelectorRe = /#reviewDock\b|\.review-dock\b/;

for (const file of codeFiles) {
  const rel = file.slice(SKILL_DIR.length + 1);
  const src = readFileSync(file, 'utf8');
  check(
    `${rel} 零直连 planners-note 内部模块导入（仅走 scripts/api.mjs 公开接缝）`,
    !internalPlannersNoteImportRe.test(src),
    src.match(internalPlannersNoteImportRe)?.[0],
  );
  check(
    `${rel} 已彻底清除已退役 verifyHint 字段`,
    !retiredVerifyHintRe.test(src),
    src.match(retiredVerifyHintRe)?.[0],
  );
  check(
    `${rel} 不耦合已退役 #reviewDock 选择器`,
    !retiredReviewDockSelectorRe.test(src),
    src.match(retiredReviewDockSelectorRe)?.[0],
  );
}

const skillMdText = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8');
check(
  'SKILL.md 明确本地 wait 原子认领（无需冗余 tasks --take）与单一规范 suggest --dismiss',
  /wait/.test(skillMdText)
    && /原子认领/.test(skillMdText)
    && /无需.*tasks --take/.test(skillMdText)
    && /suggest\s+[^\n]*--dismiss/.test(skillMdText),
);
check('SKILL.md 已清除已退役 verifyHint 引用', !retiredVerifyHintRe.test(skillMdText));

const isCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isCli) {
  const res = summary();
  console.log(`\ndoc hygiene: ${res.total - res.failures}/${res.total} passed`);
  process.exit(res.failures ? 1 : 0);
}
