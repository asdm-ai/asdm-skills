// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Locates the workspace root whose .env files provide configuration.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

function containsMarker(directory) {
  return existsSync(join(directory, '.asdm'));
}

function gitTopLevel(start) {
  const result = spawnSync('git', ['-C', start, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (result.status !== 0) return null;
  return result.stdout.trim() || null;
}

/**
 * Returns the workspace root, determined by the first rule that applies:
 * 1. the nearest ancestor directory (starting at `start`) that contains a `.asdm` directory;
 * 2. the top-level directory of the git repository that contains `start`;
 * 3. `start` itself.
 */
export function findWorkspaceRoot(start = process.cwd(), { hasMarker = containsMarker, gitRoot = gitTopLevel } = {}) {
  let directory = resolve(start);
  for (;;) {
    if (hasMarker(directory)) return directory;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return gitRoot(start) ?? resolve(start);
}
