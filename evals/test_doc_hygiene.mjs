#!/usr/bin/env node
/**
 * editor 文档与领域词表守卫：
 *   1. GLOSSARY.md 与 docs/adr/ 存在且格式合规；
 *   2. GLOSSARY.md 保持纯领域语义，不泄露文件路径、内部协议或代码标识符；
 *   3. Skill 文档不包含已淘汰的工程黑话、已退役审阅页脚本或旧规则引用；
 *   4. 已退役自建审阅页与干净导出脚本已清理干净。
 */
import { existsSync, readFileSync } from 'node:fs';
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
check('ADR-0002 存在', existsSync(adr2Path), adr2Path);

if (existsSync(glossaryPath)) {
  const glossary = readFileSync(glossaryPath, 'utf8');
  const requiredTerms = ['原稿', '修订项', '字词标点', '表达建议', '事实存疑', '理由浮卡', '干净版', '风格记忆'];
  for (const term of requiredTerms) {
    check(`GLOSSARY.md 包含规范词条「${term}」`, glossary.includes(`**${term}`));
  }
  check('GLOSSARY.md 包含 _Avoid_ 禁用约束', glossary.includes('_Avoid_:'));
  const leakedImpl = /(?:scripts\/|assets\/|\.mjs|\.html|\.css|\.js\b|review-data\.json|review-feedback\.json|build-review-page|export-clean)/;
  check('GLOSSARY.md 不泄露实现文件与路径细节', !leakedImpl.test(glossary), glossary.match(leakedImpl)?.[0]);
}

if (existsSync(adrPath)) {
  const adr = readFileSync(adrPath, 'utf8');
  check('ADR-0001 处于 accepted 状态', /\*\*Status\*\*:\s*accepted/.test(adr));
  check('ADR-0001 明确默认保留原文与邻字成对裁决', adr.includes('默认保留原文') && adr.includes('邻字成对'));
}

if (existsSync(adr2Path)) {
  const adr2 = readFileSync(adr2Path, 'utf8');
  check('ADR-0002 标记已被 Planners-md/Planners-note 架构取代', /superseded/i.test(adr2) && /Planners-(?:md|note)/.test(adr2));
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

for (const docName of ['SKILL.md', 'README.md']) {
  const docPath = join(SKILL_DIR, docName);
  const text = readFileSync(docPath, 'utf8');
  check(`${docName} 已彻底清除 video-idea-system 引用`, !text.includes('video-idea-system'));
  check(`${docName} 已清除「没点的默认接受」与 ⌥ 快捷键旧规则`, !text.includes('没点的默认接受') && !text.includes('⌥'));
  check(`${docName} 已清除已退役脚本与 HTML 审阅页引用`,
    !/(?:build-review-page|export-clean|review-page\.|editor-decisions\/3|review-feedback\.json|planners-review-core)/.test(text));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(summary().failures ? 1 : 0);
}
