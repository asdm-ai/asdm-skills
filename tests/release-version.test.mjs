// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyVersion, isoDate, listTags, nextVersion, releaseDate, releaseTags, RELEASE_TIME_ZONE, repositoryRoot, versionedPaths } from '../scripts/release/version.mjs';

const SKILL = 'azure-devops-skill';
const script = join(repositoryRoot, 'scripts', 'release', 'version.mjs');

function run(...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: repositoryRoot, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** Runs the script on a machine whose clock seems to be set to `clock`: the workflow runs on one set to UTC. */
function runOn(clock, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: repositoryRoot, encoding: 'utf8', env: { ...process.env, TZ: clock } });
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

test('the date is the day of the run in the release time zone, and is printed as the changelog prints it', () => {
  assert.equal(RELEASE_TIME_ZONE, 'Asia/Shanghai');
  // Half past eleven in the evening of December 19 in UTC is the morning of December 20 in Shanghai: the release made then is a release of December 20.
  assert.equal(releaseDate(new Date('2026-12-19T23:21:00Z')), '20261220');
  // The day changes at midnight of the release time zone, not at midnight of UTC.
  assert.equal(releaseDate(new Date('2026-12-20T15:59:59Z')), '20261220');
  assert.equal(releaseDate(new Date('2026-12-20T16:00:00Z')), '20261221');
  assert.equal(isoDate('20261220'), '2026-12-20');
  assert.throws(() => isoDate('2026-12-20'), /not a date/);
});

test('the date is the same on a machine set to another clock', () => {
  assert.equal(releaseDate(new Date('2026-12-19T23:21:00Z'), 'UTC'), '20261219');
  assert.equal(releaseDate(new Date('2026-12-19T23:21:00Z'), 'America/Los_Angeles'), '20261219');
  assert.throws(() => releaseDate(new Date(), 'Mars/Olympus_Mons'), /unknown time zone/);
});

test('a run on the workflow, whose clock is UTC, numbers a release with the day of the release time zone', () => {
  const expected = nextVersion({ skill: SKILL, base: '0.1', date: releaseDate(), tags: listTags() });
  for (const clock of ['UTC', 'America/Los_Angeles', 'Asia/Shanghai']) {
    const result = runOn(clock, '--skill', SKILL, '--base', '0.1', '--dry-run');
    assert.equal(result.status, 0, `${clock}: ${result.stderr}`);
    assert.equal(result.stdout, `${expected}\n`, clock);
  }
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

/** The version a skill states in its `SKILL.md`. */
function statedVersion(skill) {
  const meta = readFileSync(join(repositoryRoot, 'skills', skill, 'SKILL.md'), 'utf8');
  const match = /^  version: "([^"]+)"$/m.exec(meta);
  assert.ok(match, `skills/${skill}/SKILL.md states no version`);
  return match[1];
}

/** Where a version stands among the releases: by its date, then by its sequence number; a version that was never released stands before every release. */
const releaseOrder = (version) => {
  const match = /^\d+\.\d+\.(\d{8})-(\d+)$/.exec(version);
  return match ? `${match[1]}-${match[2].padStart(6, '0')}` : '';
};

test('every file of this repository carries the newest version a skill states', () => {
  const { version } = JSON.parse(readFileSync(join(repositoryRoot, 'package.json'), 'utf8'));
  const skills = readdirSync(join(repositoryRoot, 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  assert.ok(skills.length > 1, 'the repository holds more than one skill');
  // The skills are versioned on their own: a skill states the version of its last release — the major and minor parts, the date and a sequence number — or a placeholder before its first one. The package states the newest of them.
  const stated = skills.map((skill) => statedVersion(skill));
  for (const [index, skill] of skills.entries()) assert.match(stated[index], /^\d+\.\d+\.(?:\d{8}-\d+|\d+)$/, `skills/${skill}/SKILL.md states ${stated[index]}`);
  if (stated.every((value) => releaseOrder(value) === '')) {
    assert.equal(version, '0.1.0-dev', 'no skill was released: the package states its own placeholder');
    return;
  }
  const newest = [...stated].sort((left, right) => releaseOrder(right).localeCompare(releaseOrder(left)))[0];
  assert.equal(version, newest, 'package.json does not state the newest version a skill states');
  for (const file of versionedPaths(skills[0]).slice(2)) {
    const text = readFileSync(join(repositoryRoot, file), 'utf8');
    const holder = JSON.parse(text);
    const statedVersionOfRepository = Array.isArray(holder.plugins) ? holder.plugins.find((plugin) => plugin.source === './') : holder;
    assert.equal(statedVersionOfRepository.version, version, file);
    assert.equal(`${JSON.stringify(holder, null, 2)}\n`, text, `${file}: not in the two-space JSON layout the release script writes`);
  }
});
