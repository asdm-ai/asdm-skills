// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyVersion, isoDate, nextVersion, releaseTags, repositoryRoot, utcDate, versionedPaths } from '../scripts/release/version.mjs';

const SKILL = 'azure-devops-skill';
const script = join(repositoryRoot, 'scripts', 'release', 'version.mjs');

function run(...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: repositoryRoot, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function contents(paths) {
  return paths.map((path) => readFileSync(join(repositoryRoot, path), 'utf8'));
}

/** A small copy of the files that carry a version, with a skill named `demo-skill`. */
function sampleRepository() {
  const root = mkdtempSync(join(tmpdir(), 'asdm-skills-version-'));
  const write = (file, text) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  write('skills/demo-skill/SKILL.md', '---\nname: demo-skill\ndescription: A sample.\nmetadata:\n  author: asdm-ai\n  version: "0.1.0-dev"\n---\n\n# Demo\n');
  write('skills/demo-skill/CHANGELOG.md', '# Changelog\n\n## [Unreleased / 未发布]\n\n### Added\n\n- First version.\n');
  write('package.json', '{\n  "name": "@asdm-ai/asdm-skills",\n  "version": "0.1.0-dev"\n}\n');
  write('.claude-plugin/plugin.json', '{\n  "name": "asdm-skills",\n  "version": "0.1.0-dev"\n}\n');
  write('.claude-plugin/marketplace.json', '{\n  "name": "asdm-skills",\n  "plugins": [\n    {\n      "name": "asdm-skills",\n      "source": "./",\n      "version": "0.1.0-dev"\n    }\n  ]\n}\n');
  write('.codebuddy-plugin/plugin.json', '{\n  "name": "asdm-skills",\n  "version": "0.1.0-dev"\n}\n');
  write('.codebuddy-plugin/marketplace.json', '{\n  "name": "asdm-skills",\n  "plugins": [\n    {\n      "name": "asdm-skills",\n      "source": "./",\n      "version": "0.1.0-dev"\n    }\n  ]\n}\n');
  return root;
}

function remove(root) {
  rmSync(root, { recursive: true, force: true });
}

test('the sequence is 1 on a day without a release of the skill', () => {
  assert.equal(nextVersion({ skill: 'demo-skill', base: '0.1', date: '20261216', tags: [] }), '0.1.20261216-1');
});

test('the sequence is the number of the day\'s releases of the skill plus one', () => {
  const tags = ['demo-skill/v0.1.20261216-1', 'demo-skill/v0.1.20261216-2'];
  assert.equal(nextVersion({ skill: 'demo-skill', base: '0.1', date: '20261216', tags }), '0.1.20261216-3');
});

test('only the tags of the stated skill, base and date are counted', () => {
  const tags = [
    'demo-skill/v0.1.20261215-1',
    'demo-skill/v0.1.20261215-4',
    'demo-skill/v0.2.20261216-1',
    'demo-skill/v0.1.20261216-1-hotfix',
    'other-skill/v0.1.20261216-1',
    'v0.1.20261216-1',
  ];
  assert.deepEqual(releaseTags({ skill: 'demo-skill', base: '0.1', date: '20261216', tags }), []);
  assert.equal(nextVersion({ skill: 'demo-skill', base: '0.1', date: '20261216', tags }), '0.1.20261216-1');
});

test('the date is taken in UTC and printed as the changelog prints it', () => {
  assert.equal(utcDate(new Date('2026-12-16T23:30:00Z')), '20261216');
  assert.equal(isoDate('20261216'), '2026-12-16');
  assert.throws(() => isoDate('2026-12-16'), /not a date/);
});

test('without --write nothing is modified', () => {
  const paths = versionedPaths(SKILL);
  const before = contents(paths);
  const result = run('--skill', SKILL, '--base', '0.1', '--dry-run');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^0\.1\.\d{8}-\d+\n$/);
  assert.deepEqual(contents(paths), before);
});

test('invalid arguments end with exit code 2 and no output', () => {
  const unknownSkill = run('--skill', 'Not A Skill', '--base', '0.1', '--dry-run');
  assert.equal(unknownSkill.status, 2);
  assert.equal(unknownSkill.stdout, '');
  const badBase = run('--skill', SKILL, '--base', '1', '--dry-run');
  assert.equal(badBase.status, 2);
  const both = run('--skill', SKILL, '--base', '0.1', '--write', '--dry-run');
  assert.equal(both.status, 2);
});

test('a skill that does not exist ends with exit code 1 and writes nothing', () => {
  const root = sampleRepository();
  try {
    assert.throws(() => applyVersion({ root, skill: 'missing-skill', version: '0.1.20261216-1', date: '20261216' }), /not a skill/);
    assert.equal(readFileSync(join(root, 'package.json'), 'utf8'), '{\n  "name": "@asdm-ai/asdm-skills",\n  "version": "0.1.0-dev"\n}\n');
  } finally {
    remove(root);
  }
});

test('with --write every file that carries a version holds the same version', () => {
  const root = sampleRepository();
  const version = '0.1.20261216-1';
  try {
    applyVersion({ root, skill: 'demo-skill', version, date: '20261216' });
    assert.match(readFileSync(join(root, 'skills/demo-skill/SKILL.md'), 'utf8'), new RegExp(`\\n  version: "${version}"\\n`));
    const changelog = readFileSync(join(root, 'skills/demo-skill/CHANGELOG.md'), 'utf8');
    assert.equal(changelog, `# Changelog\n\n## [${version}] - 2026-12-16\n\n### Added\n\n- First version.\n`);
    for (const file of versionedPaths('demo-skill').slice(2)) {
      const data = JSON.parse(readFileSync(join(root, file), 'utf8'));
      const holder = Array.isArray(data.plugins) ? data.plugins[0] : data;
      assert.equal(holder.version, version, file);
    }
  } finally {
    remove(root);
  }
});

test('the write is refused when the changelog has no Unreleased heading, and nothing is written', () => {
  const root = sampleRepository();
  try {
    const first = '0.1.20261216-1';
    applyVersion({ root, skill: 'demo-skill', version: first, date: '20261216' });
    assert.throws(() => applyVersion({ root, skill: 'demo-skill', version: '0.1.20261216-2', date: '20261216' }), /no "Unreleased" heading/);
    assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version, first);
    assert.match(readFileSync(join(root, 'skills/demo-skill/SKILL.md'), 'utf8'), new RegExp(`version: "${first}"`));
  } finally {
    remove(root);
  }
});

test('every file of this repository carries the version of the package', () => {
  const { version } = JSON.parse(readFileSync(join(repositoryRoot, 'package.json'), 'utf8'));
  const skillMeta = readFileSync(join(repositoryRoot, 'skills', SKILL, 'SKILL.md'), 'utf8');
  assert.match(skillMeta, new RegExp(`^  version: "${version.replace(/\./g, '\\.')}"$`, 'm'));
  for (const file of versionedPaths(SKILL).slice(2)) {
    const text = readFileSync(join(repositoryRoot, file), 'utf8');
    const holder = JSON.parse(text);
    const stated = Array.isArray(holder.plugins) ? holder.plugins.find((plugin) => plugin.source === './') : holder;
    assert.equal(stated.version, version, file);
    assert.equal(`${JSON.stringify(holder, null, 2)}\n`, text, `${file}: not in the two-space JSON layout the release script writes`);
  }
});
