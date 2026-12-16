// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { skillVersion } from '../scripts/lib/core/skill-meta.mjs';
import { isolatedEnv } from './helpers/fixtures.mjs';

const entry = fileURLToPath(new URL('../scripts/ado.mjs', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

function run(args, extraEnv = {}) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', cwd: repositoryRoot, env: isolatedEnv(extraEnv) });
}

test('--version prints the version from SKILL.md', () => {
  const result = run(['--version']);
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), skillVersion());
});

test('--help lists the command groups', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  for (const group of ['env', 'pr', 'policy', 'pipeline', 'repo', 'endpoint']) {
    assert.match(result.stdout, new RegExp(`\\b${group}\\b`));
  }
});

test('a command that is not implemented yet exits with code 2 once the target is known', () => {
  const result = run(['pr', 'create', '--repository', 'example'], {
    ADO_TARGET: 'cloud',
    ADO_CLOUD_PAT: 'fictitious-token',
    ADO_CLOUD_ORG_URL: 'https://example.invalid',
  });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /not available in this version/);
});

test('the target is checked before a command runs', () => {
  const result = run(['pr', 'create']);
  assert.equal(result.status, 3);
  assert.match(result.stderr, /ADO_TARGET/);
});
