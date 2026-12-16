// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { readSkillMeta, skillDirName, skillName, skillVersion } from '../scripts/lib/core/skill-meta.mjs';

test('the name in SKILL.md equals the skill directory name', () => {
  assert.equal(skillName(), skillDirName());
  assert.match(skillName(), /^[a-z0-9]+(-[a-z0-9]+)*$/);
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
  assert.equal(typeof meta['allowed-tools'], 'string');
  assert.equal(typeof meta.metadata, 'object');
  assert.equal(typeof meta.metadata.author, 'string');
});
