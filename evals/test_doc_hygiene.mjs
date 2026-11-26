#!/usr/bin/env node
/**
 * editor 文档与领域词表守卫：
 *   1. GLOSSARY.md 与 docs/adr/0001-opt-in-inline-revisions.md 存在且格式合规；
 *   2. GLOSSARY.md 保持纯领域语义，不泄露文件路径、内部协议或代码标识符；
 *   3. Skill 文档与页面文案不包含已淘汰的工程黑话或无关旧系统引用。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReporter } from './lib/helpers.mjs';

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { check, summary } = createReporter();

const glossaryPath = join(SKILL_DIR, 'GLOSSARY.md');
const adrPath = join(SKILL_DIR, 'docs', 'adr', '0001-opt-in-inline-revisions.md');

check('GLOSSARY.md 存在', existsSync(glossaryPath), glossaryPath);
check('ADR-0001 存在', existsSync(adrPath), adrPath);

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

for (const docName of ['SKILL.md', 'README.md']) {
  const docPath = join(SKILL_DIR, docName);
  const text = readFileSync(docPath, 'utf8');
  check(`${docName} 已彻底清除 video-idea-system 引用`, !text.includes('video-idea-system'));
  check(`${docName} 已清除「没点的默认接受」与 ⌥ 快捷键旧规则`, !text.includes('没点的默认接受') && !text.includes('⌥'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(summary().failures ? 1 : 0);
}
