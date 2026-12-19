// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Computes the next version of a skill and, with --write, records it in every file that carries a version.
//
//   node scripts/release/version.mjs --skill <name> --base <major.minor> [--write] [--dry-run]
//
// A version is <major.minor>.<yyyymmdd>-<n>. The date is the day of the run in the release time zone
// (RELEASE_TIME_ZONE below); n is the number of tags the skill already has for that date and base, plus
// one. Without --write nothing is modified and the version is printed. With --write it is written to the
// files below and printed:
//
//   skills/<name>/SKILL.md                  metadata.version
//   skills/<name>/CHANGELOG.md              the "Unreleased" heading becomes the version and its date
//   package.json                            the version of the npm package
//   .claude-plugin/*.json                   the version of the plugin and of its marketplace entry
//   .codebuddy-plugin/*.json                the same two files for CodeBuddy
//
// The tags are read with "git tag --list" in the repository that holds this script; nothing is fetched
// and no network is used.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute path of the repository root (the directory that holds package.json). */
export const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));

const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const BASE = /^\d+\.\d+$/;
const DATE = /^\d{8}$/;
const VERSION = /^\d+\.\d+\.\d{8}-\d+$/;

/** The JSON files whose version is the version of the whole repository. */
const REPOSITORY_FILES = [
  'package.json',
  '.claude-plugin/plugin.json',
  '.claude-plugin/marketplace.json',
  '.codebuddy-plugin/plugin.json',
  '.codebuddy-plugin/marketplace.json',
];

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
const META_VERSION = /^([ \t]+version:[ \t]*)(?:"[^"\s]+"|[^\s"\r\n]+)(?=\r?$)/m;
const UNRELEASED = /^## \[Unreleased\b[^\]]*\]([^\r\n]*)/m;

/**
 * The time zone the date of a version is counted in: the local time zone of the maintainers. The
 * release workflow runs on a machine whose clock is set to UTC; without this, a release made in the
 * evening — or any time before eight in the morning in Shanghai — would carry the date of the day
 * before. With the time zone stated here, a run on the maintainers' machine and a run of the workflow
 * number a release with the same day.
 */
export const RELEASE_TIME_ZONE = 'Asia/Shanghai';

/** The date of `now` in `timeZone` as yyyymmdd, whatever the clock of the machine is set to. */
export function releaseDate(now = new Date(), timeZone = RELEASE_TIME_ZONE) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  } catch {
    throw new Error(`unknown time zone: ${timeZone}`);
  }
  const part = (type) => parts.find((piece) => piece.type === type)?.value;
  return `${part('year')}${part('month')}${part('day')}`;
}

/** `yyyymmdd` as the ISO date the changelog headings use. */
export function isoDate(date) {
  if (!DATE.test(date)) throw new Error(`not a date in yyyymmdd form: ${date}`);
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
}

/** The tags of `skill` that were released on `date` with `base`. */
export function releaseTags({ skill, base, date, tags }) {
  const prefix = `${skill}/v${base}.${date}-`;
  return tags.filter((tag) => tag.startsWith(prefix) && /^\d+$/.test(tag.slice(prefix.length)));
}

/** The next version: the base, the date, and the number of the day's tags plus one. */
export function nextVersion({ skill, base, date, tags }) {
  return `${base}.${date}-${releaseTags({ skill, base, date, tags }).length + 1}`;
}

/** Every tag of the repository that holds this script. */
export function listTags(cwd = repositoryRoot) {
  const listed = execFileSync('git', ['tag', '--list'], { cwd, encoding: 'utf8' });
  return listed.split('\n').map((tag) => tag.trim()).filter(Boolean);
}

function skillText(root, skill, file) {
  const path = join(root, 'skills', skill, file);
  try {
    return { path, text: readFileSync(path, 'utf8') };
  } catch {
    throw new Error(`no ${file} under skills/${skill}: ${skill} is not a skill of this repository`);
  }
}

function skillMetaWithVersion(text, version) {
  const frontmatter = FRONTMATTER.exec(text);
  if (!frontmatter) throw new Error('SKILL.md has no frontmatter');
  let found = 0;
  const body = frontmatter[1].replace(META_VERSION, (_, indent) => {
    found += 1;
    return `${indent}"${version}"`;
  });
  if (found !== 1) throw new Error('SKILL.md: expected exactly one version under metadata');
  const start = frontmatter[0].indexOf(frontmatter[1]);
  return text.slice(0, start) + body + text.slice(start + frontmatter[1].length);
}

function changelogWithVersion(text, version, date) {
  const match = UNRELEASED.exec(text);
  if (!match) {
    throw new Error('CHANGELOG.md has no "Unreleased" heading; describe the changes of this version under it first');
  }
  const heading = `## [${version}] - ${isoDate(date)}${match[1]}`;
  return text.slice(0, match.index) + heading + text.slice(match.index + match[0].length);
}

function repositoryJsonWithVersion(text, file, version) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${file}: not valid JSON`);
  }
  let holder = data;
  if (Array.isArray(data?.plugins)) {
    const own = data.plugins.filter((plugin) => plugin?.source === './');
    if (own.length !== 1) throw new Error(`${file}: expected exactly one plugin with the source "./"`);
    [holder] = own;
  }
  if (typeof holder?.version !== 'string') throw new Error(`${file}: no "version" to replace`);
  holder.version = version;
  return `${JSON.stringify(data, null, 2)}\n`;
}

/** The files that carry a version, with the content they get for `version` and `date`. */
function versionedFiles({ root, skill, version, date }) {
  const skillMeta = skillText(root, skill, 'SKILL.md');
  const changelog = skillText(root, skill, 'CHANGELOG.md');
  const files = [
    { ...skillMeta, after: skillMetaWithVersion(skillMeta.text, version) },
    { ...changelog, after: changelogWithVersion(changelog.text, version, date) },
  ];
  for (const file of REPOSITORY_FILES) {
    const path = join(root, file);
    let text;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      throw new Error(`${file}: missing`);
    }
    files.push({ path, after: repositoryJsonWithVersion(text, file, version) });
  }
  return files;
}

/** Records `version` (released on `date`) in every file of the repository at `root`. */
export function applyVersion({ root, skill, version, date }) {
  if (!VERSION.test(version)) throw new Error(`not a version: ${version}`);
  isoDate(date);
  const files = versionedFiles({ root, skill, version, date });
  for (const file of files) writeFileSync(file.path, file.after);
  return files.map((file) => file.path);
}

/** The paths of the files that carry a version, relative to the repository root. */
export function versionedPaths(skill) {
  return [`skills/${skill}/SKILL.md`, `skills/${skill}/CHANGELOG.md`, ...REPOSITORY_FILES];
}

function usage(message) {
  console.error(`version: ${message}`);
  console.error('usage: node scripts/release/version.mjs --skill <name> --base <major.minor> [--write] [--dry-run]');
  process.exit(2);
}

function main(argv) {
  let skill;
  let base;
  let write = false;
  let dryRun = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--skill' && argv[i + 1]) {
      skill = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--base' && argv[i + 1]) {
      base = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--write') {
      write = true;
    } else if (argv[i] === '--dry-run') {
      dryRun = true;
    } else {
      usage(`unknown argument ${argv[i]}`);
    }
  }
  if (!skill || !SKILL_NAME.test(skill)) usage('--skill must be the name of a skill directory under skills/');
  if (!base || !BASE.test(base)) usage('--base must be major.minor, for example 0.1');
  if (write && dryRun) usage('--write and --dry-run exclude each other');

  let version;
  try {
    const date = releaseDate();
    version = nextVersion({ skill, base, date, tags: listTags() });
    if (write) applyVersion({ root: repositoryRoot, skill, version, date });
  } catch (error) {
    console.error(`version: ${error.message}`);
    process.exit(1);
  }
  console.log(version);
}

function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    // Windows may state the drive letter in either case.
    return realpathSync(process.argv[1]).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main(process.argv.slice(2));
}
