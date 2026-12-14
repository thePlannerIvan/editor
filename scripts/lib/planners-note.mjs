/**
 * Sibling / monorepo / cross-runtime resolver for `planners-note`.
 * Search order:
 *   1. $PLANNERS_NOTE_HOME (direct root)
 *   2. $PLANNERS_MODULES_HOME/planners-note
 *   3. Ancestor <skills-root>/planners-note or <repo>/<NN-category>/planners-note
 *   4. Cross-runtime user skill directories under $HOME (~/.codex/skills, ~/.dsh/skills, ~/.claude/skills, ~/.agents/skills, ~/.gemini/config/skills, ~/.planners-modules)
 * Fails loudly with explicit install instruction if missing.
 */
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MODULE_NAME = 'planners-note';
export const PUBLIC_API_ENTRY = join('scripts', 'api.mjs');
const CLI_ENTRY = join('scripts', 'planners-note.mjs');
const RUNTIME_SKILL_ROOTS = [
  '.codex/skills',
  '.dsh/skills',
  '.claude/skills',
  '.agents/skills',
  '.gemini/config/skills',
  '.planners-modules',
];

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
  if (name === MODULE_NAME && process.env.PLANNERS_NOTE_HOME) {
    out.push(resolve(process.env.PLANNERS_NOTE_HOME));
  }
  if (process.env.PLANNERS_MODULES_HOME) {
    out.push(join(resolve(process.env.PLANNERS_MODULES_HOME), name));
  }
  if (process.env.PLANNERS_MODULES_INSTALL_DIR) {
    out.push(join(resolve(process.env.PLANNERS_MODULES_INSTALL_DIR), name));
  }

  const startDirs = [HERE];
  try {
    const realHere = realpathSync(HERE);
    if (realHere !== HERE) startDirs.push(realHere);
  } catch {
    /* ignore */
  }

  for (const start of startDirs) {
    for (const dir of ancestors(start)) {
      out.push(join(dir, name));
      let entries = [];
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { /* ignore */ }
      for (const entry of entries) {
        if ((entry.isDirectory() || entry.isSymbolicLink()) && /^\d\d-/.test(entry.name)) {
          out.push(join(dir, entry.name, name));
        }
      }
    }
  }

  const home = process.env.HOME || homedir();
  if (home) {
    for (const relRoot of RUNTIME_SKILL_ROOTS) {
      out.push(join(home, relRoot, name));
    }
  }

  return [...new Set(out)];
}

export function findModule(name = MODULE_NAME) {
  for (const candidate of moduleCandidates(name)) {
    if (existsSync(join(candidate, PUBLIC_API_ENTRY)) && existsSync(join(candidate, CLI_ENTRY))) {
      return candidate;
    }
  }
  return null;
}

export function requireModule(name = MODULE_NAME) {
  const dir = findModule(name);
  if (dir) return dir;
  throw new Error(
    `找不到依赖 Skill ${name}（需含公开 ESM 入口 ${PUBLIC_API_ENTRY}）；请先运行：npx skills add https://github.com/thePlannerIvan/${name} --skill ${name}（或设 PLANNERS_MODULES_HOME）\n`
    + `已搜索路径：\n  ${moduleCandidates(name).join('\n  ')}`,
  );
}

export async function loadPlannersNoteApi() {
  const root = requireModule();
  const full = join(root, PUBLIC_API_ENTRY);
  if (!existsSync(full)) {
    throw new Error(`${MODULE_NAME} 缺少公开 ESM API 入口：${PUBLIC_API_ENTRY}（${root}）`);
  }
  return import(pathToFileURL(full).href);
}

export function plannersNoteCliPath() {
  const root = requireModule();
  const full = join(root, CLI_ENTRY);
  if (!existsSync(full)) {
    throw new Error(`${MODULE_NAME} 缺少 CLI 入口：${CLI_ENTRY}（${root}）`);
  }
  return full;
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isCli && process.argv.includes('--check')) {
  const dir = findModule();
  if (!dir) {
    try {
      requireModule();
    } catch (err) {
      console.error(err.message);
    }
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, module: MODULE_NAME, dir, api: join(dir, PUBLIC_API_ENTRY) }, null, 2));
}
