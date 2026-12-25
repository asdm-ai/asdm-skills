// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { COMMANDS, PLANNED_COMMANDS, usage } from '../scripts/lib/cli/main.mjs';
import { skillVersion } from '../scripts/lib/core/skill-meta.mjs';
import { isolatedEnv } from './helpers/fixtures.mjs';

const entry = fileURLToPath(new URL('../scripts/asdm-ado.mjs', import.meta.url));
// The entry looks for configuration files in the workspace above its working directory.
// A directory outside every workspace and repository keeps that lookup away from real values,
// wherever this repository happens to be checked out.
const neutralCwd = mkdtempSync(join(tmpdir(), 'ado-test-cwd-'));
after(() => rmSync(neutralCwd, { recursive: true, force: true }));

function run(args, extraEnv = {}) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', cwd: neutralCwd, env: isolatedEnv(extraEnv) });
}

test('--version prints the version from SKILL.md', () => {
  const result = run(['--version']);
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), skillVersion());
});

/**
 * Two links in a temporary directory: one to the entry file, as the bin of the npm
 * package is, and one to the skill directory, as `skills sync` and a temporary folder have it.
 * Resolves with undefined when the system does not allow symbolic links.
 */
function links(t) {
  const directory = mkdtempSync(join(tmpdir(), 'ado-entry-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'asdm-ado');
  const folder = join(directory, 'linked-skill');
  try {
    symlinkSync(entry, file, 'file');
    symlinkSync(join(entry, '..', '..'), folder, 'dir');
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP', 'EUNKNOWN'].includes(error.code)) throw error;
    t.skip(`symbolic links cannot be created on this system: ${error.code}`);
    return undefined;
  }
  return { file, folder };
}

function versionThrough(path) {
  const result = spawnSync(process.execPath, [path, '--version'], { encoding: 'utf8', cwd: neutralCwd, env: isolatedEnv() });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), skillVersion());
}

test('--version is printed when the entry is run through a link to the file, as the bin of the npm package is', (t) => {
  const file = links(t)?.file;
  if (file) versionThrough(file);
});

test('--version is printed when the entry is run through a linked directory, as skills sync and a temporary folder have it', (t) => {
  const folder = links(t)?.folder;
  if (folder) versionThrough(join(folder, 'scripts', 'asdm-ado.mjs'));
});

test('--help lists the command groups', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  for (const group of ['env', 'pr', 'policy', 'pipeline', 'repo', 'endpoint']) {
    assert.match(result.stdout, new RegExp(`\\b${group}\\b`));
  }
});

test('a command that is not implemented yet exits with code 2 once the target is known', (t) => {
  const [planned] = PLANNED_COMMANDS;
  if (planned === undefined) {
    t.skip('every command of the skill is implemented');
    return;
  }
  const result = run([...planned.split(' '), '--help'], {
    ADO_TARGET: 'cloud',
    ADO_CLOUD_PAT: 'fictitious-token',
    ADO_CLOUD_ORG_URL: 'https://example.invalid',
  });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /not available in this version/);
});

test('the target is checked before an unimplemented command reports itself', () => {
  const [planned] = PLANNED_COMMANDS;
  const args = planned === undefined ? ['pipeline', 'create'] : planned.split(' ');
  const result = run(args);
  assert.equal(result.status, 3);
  assert.match(result.stderr, /ADO_TARGET/);
});

test('the help of one command is printed without a target, and an unknown command is named', () => {
  const helped = run(['pr', 'policy', 'list', '--help']);
  assert.equal(helped.status, 0);
  assert.match(helped.stdout, /^asdm-ado pr policy list\n/);
  assert.match(helped.stdout, /--id <text> \(required\)/);
  assert.equal(helped.stderr, '');
  const unknown = run(['wiki', 'list'], { ADO_TARGET: 'cloud', ADO_CLOUD_PAT: 'fictitious-token', ADO_CLOUD_ORG_URL: 'https://example.invalid' });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown command "wiki list"/);
});

test('every command is either implemented or planned, never both, and each is listed in the usage', () => {
  const text = usage();
  for (const [name, handler] of COMMANDS) {
    assert.equal(PLANNED_COMMANDS.has(name), false, name);
    assert.equal(typeof handler, 'function', name);
  }
  for (const name of [...COMMANDS.keys(), ...PLANNED_COMMANDS]) {
    assert.equal(name.split(' ').length <= 3, true, name);
    assert.ok(text.includes(name.split(' ').at(-1)), `${name} is missing from the usage`);
  }
});
