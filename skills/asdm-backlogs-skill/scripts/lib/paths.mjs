// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Locating the workspace of a command: its root directory, the directories of the management area and the paths of the data of the personal mode.
import { statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { formatCode, parseCode } from './codes.mjs';

/** The directory of the management area of a standard workspace; it is the `-asdm` repository. */
export const MANAGER = '.asdm';

/** The files of the shared memory of a workspace, with the heading each one gets in `AGENTS.md`, in the order they are compiled. */
export const MEMORY_FILES = Object.freeze([['Project', 'project.md'], ['Conventions', 'conventions.md'], ['Lessons', 'lessons.md']]);

/** Whether `path` is a directory; `false` when it cannot be read. */
export function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The root of the workspace that holds `start`: that directory itself or the
 * nearest one above it that holds a `.asdm` directory. `null` when there is
 * none up to the root of the file system.
 */
export function findWorkspaceRoot(start = process.cwd()) {
  let dir = resolve(start);
  for (;;) {
    if (isDirectory(join(dir, MANAGER))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** The directories and files of the workspace whose root directory is `root`. */
export function workspacePaths(root) {
  const asdm = join(root, MANAGER);
  const workspace = join(asdm, 'workspace');
  const data = join(workspace, '.data');
  return {
    root,
    asdm,
    config: join(asdm, 'config.json'),
    gitignore: join(asdm, '.gitignore'),
    memory: join(asdm, 'memory'),
    workspace,
    backlogs: join(workspace, 'backlogs'),
    data,
    store: join(data, 'backlogs.db'),
    ledger: join(data, 'backlogs.jsonl'),
    settings: join(data, 'settings.json'),
    agents: join(root, 'AGENTS.md'),
  };
}

/**
 * The path of an entry as the tracking store names it: relative to the root
 * of the workspace and written with forward slashes, so that the ledger
 * reads the same in every clone. A path outside the workspace stays absolute.
 */
export function storePath(root, path) {
  if (!isAbsolute(path)) return path.split(sep).join('/');
  const rel = relative(root, path);
  if (rel.startsWith('..')) return path;
  return (rel === '' ? '.' : rel).split(sep).join('/');
}

/**
 * The directory of the artifacts an entry writes to, relative to the
 * directory of its requirement and written with forward slashes: a feature, a
 * task and a step write under `<FTnn>/artifacts/`, a task and a step of it
 * under `<FTnn>/artifacts/TASKn.n/`; a Hotfix entry and one of its
 * verification steps write under `hotfix/artifacts/HOTFIX<n>/`. `null` for a
 * requirement and for a text that is not a code.
 */
export function archiveOf(code) {
  const parsed = parseCode(code);
  if (!parsed || parsed.kind === 'req') return null;
  if (parsed.hotfix || parsed.kind === 'hotfix') return `hotfix/artifacts/HOTFIX${parsed.numbers[0]}`;
  const feature = formatCode('ft', [parsed.numbers[0]], { letter: parsed.letter });
  const task = parsed.kind === 'ft' ? '' : `/${formatCode('task', parsed.numbers.slice(0, 2), { letter: parsed.letter, taskLetter: parsed.taskLetter })}`;
  return `${feature}/artifacts${task}`;
}
