// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const skillDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(skillDir, path), 'utf8');
const skill = read('SKILL.md');

function frontMatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  assert.ok(match, 'SKILL.md starts with a front matter block');
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const top = line.match(/^([a-z-]+):\s*(.*)$/);
    if (top) fields[top[1]] = top[2].replace(/^"(.*)"$/, '$1');
  }
  return fields;
}

const body = () => skill.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');

// The paths are returned with forward slashes on every system, so that a test can match a directory by name.
function filesUnder(directory) {
  return readdirSync(join(skillDir, directory)).flatMap((entry) => {
    const path = join(directory, entry).split(sep).join('/');
    return statSync(join(skillDir, path)).isDirectory() ? filesUnder(path) : [path];
  });
}

// Every command that starts with `ke`, as a whole word followed by its command name.
function keCommands(text) {
  return new Set([...text.matchAll(/(^|[^A-Za-z0-9-])ke ([a-z][a-zA-Z-]+)/gm)].map((match) => match[2]));
}

test('the metadata has the six required fields and the name equals the directory name', () => {
  const meta = frontMatter(skill);
  assert.deepEqual(Object.keys(meta).sort(), ['allowed-tools', 'compatibility', 'description', 'license', 'metadata', 'name']);
  assert.equal(meta.name, basename(skillDir));
  assert.match(meta.name, /^[a-z0-9]+(-[a-z0-9]+)*-skill$/);
  assert.equal(meta.license, 'Apache-2.0');
  assert.ok(meta.description.length > 0 && meta.description.length <= 1024, 'description is at most 1,024 characters');
  assert.ok(meta.compatibility.length > 0 && meta.compatibility.length <= 500, 'compatibility is at most 500 characters');
  assert.match(skill, /^  author: asdm-ai$/m);
});

test('the body is shorter than 500 lines', () => {
  assert.ok(body().trimEnd().split(/\r?\n/).length < 500);
});

test('every reference linked from SKILL.md exists and is one level deep', () => {
  const links = [...skill.matchAll(/references\/((?:en-US|zh-CN))\/([A-Za-z0-9-]+\.md)/g)];
  assert.ok(links.length > 0);
  for (const [, language, file] of links) assert.ok(statSync(join(skillDir, 'references', language, file)).isFile(), `${language}/${file} exists`);
  assert.doesNotMatch(skill, /references\/[^\s)]+\/[^\s)]+\/[^\s)]+/, 'a link goes deeper than one level');
});

test('the English and the Chinese references have the same file names', () => {
  const names = (language) => readdirSync(join(skillDir, 'references', language)).sort();
  assert.deepEqual(names('en-US'), names('zh-CN'));
  assert.ok(names('zh-CN').length > 0);
  for (const name of names('zh-CN')) assert.match(name, /^[a-z-]+\.md$/);
});

test('the readiness checks and the compatibility field name the same lowest ke version', () => {
  const bash = skill.match(/REQUIRED_VERSION="([0-9.]+)"/);
  assert.ok(bash, 'the bash readiness check states REQUIRED_VERSION');
  const versions = new Set([bash[1]]);
  for (const language of ['en-US', 'zh-CN']) {
    const powershell = read(`references/${language}/cli-readiness.md`).match(/\$required = "([0-9.]+)"/);
    assert.ok(powershell, `the PowerShell readiness check in ${language} states $required`);
    versions.add(powershell[1]);
  }
  const compatibility = new Set(frontMatter(skill).compatibility.match(/\d+\.\d+\.\d+/g));
  assert.equal(compatibility.size, 1);
  assert.deepEqual(versions, compatibility);
});

test('the ke command lines are the same in both languages', () => {
  const commands = (language) => keCommands(filesUnder(`references/${language}`).map(read).join('\n'));
  const english = commands('en-US');
  const chinese = commands('zh-CN');
  assert.ok(english.size > 0);
  assert.deepEqual([...english].sort(), [...chinese].sort());
});

test('no internal name, number or plan of the source repository appears in the skill', () => {
  const internal = /itol|citic|ccb-|leansoftx|qa-healthcare|D[0-9]+-[0-9]+|Part[0-9]+ Phase|All rights reserved/;
  // The list itself lives in this test file, so the tests are not scanned.
  for (const path of filesUnder(".").filter((path) => !path.startsWith("tests/"))) assert.doesNotMatch(read(path), internal, relative(skillDir, path));
});

test('the body pins the snapshot: queries name it with --snapshot', () => {
  const text = body();
  assert.match(text, /--snapshot "\$SNAPSHOT_ID"/);
  assert.match(text, /\{"snapshotId"/);
  let inCode = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) inCode = !inCode;
    if (inCode && /^\s*ke (query|link|action)\b/.test(line)) assert.match(line, /--snapshot/, line);
  }
});
