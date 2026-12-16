// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { isolatedEnv, SENTINEL } from './helpers/fixtures.mjs';

const entry = fileURLToPath(new URL('../scripts/ado.mjs', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

function run(args, extraEnv = {}) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', cwd: repositoryRoot, env: isolatedEnv(extraEnv) });
}

test('env lists every variable with its source and never prints a value', () => {
  const result = run(['env'], {
    ADO_TARGET: 'cloud',
    ADO_CLOUD_PAT: SENTINEL,
    ADO_CLOUD_ORG_URL: 'https://example.invalid',
    ADO_OUTPUT: 'table',
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.includes(SENTINEL), false);
  assert.match(result.stdout, /ADO_TARGET\s+set\s+environment/);
  assert.match(result.stdout, /ADO_CLOUD_PAT\s+set\s+environment/);
  assert.match(result.stdout, /ADO_OUTPUT\s+set\s+environment/);
  assert.match(result.stdout, /ADO_MAX_RETRIES\s+set\s+default \(= 3\)/);
  assert.match(result.stdout, /ADO_SERVER_PAT\s+not set/);
});

test('a command other than env stops with exit code 3 when no target is stated', () => {
  const result = run(['whoami'], { ADO_CLOUD_PAT: SENTINEL, ADO_CLOUD_ORG_URL: 'https://example.invalid' });
  assert.equal(result.status, 3);
  assert.match(result.stderr, /ADO_TARGET/);
  assert.equal(`${result.stdout}${result.stderr}`.includes(SENTINEL), false);
});

test('the target option is honoured: env shows it and other commands validate the target', () => {
  const shown = run(['env', '--target', 'server']);
  assert.equal(shown.status, 0);
  assert.match(shown.stdout, /^target: server$/m);
  const incomplete = run(['whoami', '--target', 'cloud'], { ADO_CLOUD_ORG_URL: 'https://example.invalid' });
  assert.equal(incomplete.status, 3);
  assert.match(incomplete.stderr, /ADO_CLOUD_PAT/);
  const unknown = run(['whoami', '--target', 'elsewhere'], {});
  assert.equal(unknown.status, 2);
});
