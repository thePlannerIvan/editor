/**
 * Sibling / monorepo resolver for `planners-note`.
 * Search order:
 *   1. $PLANNERS_MODULES_HOME/planners-note
 *   2. Ancestor <skills-root>/planners-note (published flat layout)
 *   3. Monorepo <repo>/<NN-category>/planners-note
 * Fails loudly with explicit install instruction if missing.
 */
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MODULE_NAME = 'planners-note';
const PROBE = join('scripts', 'planners-note.mjs');

function ancestors(start, maxDepth = 8) {
  const out = [];
  let current = resolve(start);
  for (let depth = 0; depth < maxDepth; depth += 1) {
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
    out.push(current);
  }
  return out;
}

export function moduleCandidates(name = MODULE_NAME) {
  const out = [];
  if (process.env.PLANNERS_MODULES_HOME) out.push(join(process.env.PLANNERS_MODULES_HOME, name));
  for (const dir of ancestors(HERE)) {
    out.push(join(dir, name));
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { /* ignore */ }
    for (const entry of entries) {
      if (entry.isDirectory() && /^\d\d-/.test(entry.name)) {
        out.push(join(dir, entry.name, name));
      }
    }
  }
  return [...new Set(out)];
}

export function findModule(name = MODULE_NAME) {
  for (const candidate of moduleCandidates(name)) {
    if (existsSync(join(candidate, PROBE))) return candidate;
  }
  return null;
}

export function requireModule(name = MODULE_NAME) {
  const dir = findModule(name);
  if (dir) return dir;
  throw new Error(
    `找不到依赖 Skill ${name}；请先运行：npx skills add https://github.com/thePlannerIvan/${name} --skill ${name}（或设 PLANNERS_MODULES_HOME）\n`
    + `已搜索路径：\n  ${moduleCandidates(name).join('\n  ')}`,
  );
}

export async function loadPlannersNoteModule(relPath) {
  const root = requireModule();
  const full = join(root, relPath);
  if (!existsSync(full)) {
    throw new Error(`${MODULE_NAME} 缺少模块文件：${relPath}（${root}）`);
  }
  return import(pathToFileURL(full).href);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--check')) {
  const dir = findModule();
  if (!dir) {
    console.error(requireModule());
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, module: MODULE_NAME, dir }, null, 2));
}
