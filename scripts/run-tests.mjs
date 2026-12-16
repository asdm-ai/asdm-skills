// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Runs every *.test.mjs file in the repository with Node's built-in test runner.
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SKIPPED_DIRECTORIES = new Set(['.git', 'node_modules']);

function collectTestFiles(directory, found) {
  for (const entry of readdirSync(directory)) {
    if (SKIPPED_DIRECTORIES.has(entry)) continue;
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      collectTestFiles(path, found);
    } else if (entry.endsWith('.test.mjs')) {
      found.push(path);
    }
  }
}

const testFiles = [];
collectTestFiles(root, testFiles);
testFiles.sort();

if (testFiles.length === 0) {
  console.error('run-tests: no test files found (expected at least one *.test.mjs)');
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...testFiles], { cwd: root, stdio: 'inherit' });
if (result.error) {
  console.error(`run-tests: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
