// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readSkillMeta, skillDir, skillVersion } from '../scripts/asdm-backlogs.mjs';

const entry = fileURLToPath(new URL('../scripts/asdm-backlogs.mjs', import.meta.url));

function runEntry(...args) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' });
}

test('the name in SKILL.md equals the skill directory name', () => {
  assert.equal(readSkillMeta().name, basename(skillDir));
  assert.match(readSkillMeta().name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test('the version is a semantic version', () => {
  assert.match(skillVersion(), /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
});

test('the required and recommended metadata fields are present', () => {
  const meta = readSkillMeta();
  assert.equal(meta.license, 'Apache-2.0');
  assert.equal(typeof meta.description, 'string');
  assert.ok(meta.description.length > 0 && meta.description.length <= 1024);
  assert.equal(typeof meta.compatibility, 'string');
  assert.ok(meta.compatibility.length > 0 && meta.compatibility.length <= 500);
  assert.equal(typeof meta['allowed-tools'], 'string');
  assert.equal(typeof meta.metadata, 'object');
  assert.equal(typeof meta.metadata.author, 'string');
});

test('the compatibility names the Node.js version that node:sqlite needs', () => {
  assert.match(readSkillMeta().compatibility, /Node\.js 22\.13 or later/);
});

test('the command line prints its name and the version of SKILL.md', () => {
  const result = runEntry('--version');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, `asdm-backlogs ${skillVersion()}\n`);
});

test('the command is registered in the package and started by the launchers', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.bin['asdm-backlogs'], './skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs');
  assert.match(readFileSync(new URL('../bin/asdm-backlogs', import.meta.url), 'utf8'), /scripts\/asdm-backlogs\.mjs/);
  assert.match(readFileSync(new URL('../bin/asdm-backlogs.cmd', import.meta.url), 'utf8'), /scripts\\asdm-backlogs\.mjs/);
});

test('an unknown option ends with exit code 2 and no output', () => {
  const result = runEntry('--no-such-option');
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
});
