// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The dep command on the layout of feature 4G: a dependency is written into the `depends_on` of the frontmatter of the entry, and the index holds the links the documents state.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { call, makeSuite, NEEDS_SQLITE } from './helpers.mjs';

const frontmatter = (path) => readFileSync(path, 'utf8').split('\n---')[0];

test('dep：a dependency is written into the frontmatter of the entry, the index holds the link, and taking it away removes both', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const added = await call(suite.root, ['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1']);
  assert.equal(added.code, 0, added.stderr);
  assert.equal(added.stdout.trim(), 'TASK1.2 依赖 TASK1.1');
  assert.match(frontmatter(suite.task2), /depends_on:\n  - "TASK1.1"\n/);
  // The body of the document is as it was.
  assert.equal(readFileSync(suite.task2, 'utf8').split('\n---\n').length, 2);
  const link = suite.rows('link').find((row) => row.type === 'depends_on');
  assert.deepEqual([link.from_id, link.to_id], [suite.item('TASK1.2').id, suite.item('TASK1.1').id]);
  // The same dependency is not added twice.
  const again = await call(suite.root, ['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1']);
  assert.equal(again.code, 1);
  assert.ok(again.stderr.includes('TASK1.2 已经依赖 TASK1.1'), again.stderr);
  // A second dependency is listed in the order of the codes.
  assert.equal((await call(suite.root, ['dep', 'add', 'TASK1.2', 'depends_on', 'FT01'])).code, 0);
  assert.match(frontmatter(suite.task2), /depends_on:\n  - "FT01"\n  - "TASK1.1"\n/);
  const listed = await call(suite.root, ['dep', 'list', 'TASK1.2']);
  assert.equal(listed.stdout.trim(), 'TASK1.2：前置依赖：FT01、TASK1.1');
  // Taking one away leaves the other.
  const removed = await call(suite.root, ['dep', 'remove', 'TASK1.2', 'depends_on', 'FT01']);
  assert.equal(removed.stdout.trim(), 'TASK1.2 不再依赖 FT01');
  assert.match(frontmatter(suite.task2), /depends_on:\n  - "TASK1.1"\n/);
  assert.equal(suite.rows('link').filter((row) => row.type === 'depends_on').length, 1);
  const none = await call(suite.root, ['dep', 'remove', 'TASK1.2', 'depends_on', 'FT01']);
  assert.equal(none.code, 1);
  assert.ok(none.stderr.includes('TASK1.2 does not depend on FT01'), none.stderr);
  // An entry without dependencies states none.
  assert.equal((await call(suite.root, ['dep', 'list', 'TASK1.1'])).stdout.trim(), 'TASK1.1：前置依赖：无');
});

test('dep：a circle is refused — an entry cannot depend on one that depends on it already — and a step or a requirement is no dependency', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await call(suite.root, ['dep', 'add', 'TASK1.1', 'depends_on', 'TASK1.2'])).code, 0);
  const circle = await call(suite.root, ['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1']);
  assert.equal(circle.code, 1);
  assert.ok(circle.stderr.includes('TASK1.1 已经（直接或间接）依赖 TASK1.2，TASK1.2 再依赖 TASK1.1 就会成环，没有添加'), circle.stderr);
  assert.equal(readFileSync(suite.task2, 'utf8').includes('depends_on'), false);
  // Through a third entry.
  assert.equal((await call(suite.root, ['dep', 'add', 'HOTFIX1', 'depends_on', 'TASK1.1'])).code, 0);
  const through = await call(suite.root, ['dep', 'add', 'TASK1.1', 'depends_on', 'HOTFIX1']);
  assert.equal(through.code, 1);
  // A step, a requirement and an unknown code are no dependency, and an entry names itself never.
  for (const [code, other, message] of [
    ['TASK1.1', 'STEP1.1.1', 'STEP1.1.1 is not the code of a feature, a task or a Hotfix entry'],
    ['TASK1.1', 'REQ001', 'REQ001 is not the code of a feature, a task or a Hotfix entry'],
    ['TASK1.1', 'TASK9.9', 'TASK9.9 is not in the index of the tracking store; run `asdm-backlogs sync` first'],
    ['STEP1.1.1', 'TASK1.2', 'STEP1.1.1 takes no dependency: a feature, a task or a Hotfix entry does'],
    ['TASK1.1', 'TASK1.1', 'TASK1.1 已经（直接或间接）依赖 TASK1.1，TASK1.1 再依赖 TASK1.1 就会成环，没有添加'],
  ]) {
    const result = await call(suite.root, ['dep', 'add', code, 'depends_on', other]);
    assert.equal(result.code, 1, `${code} ${other}`);
    assert.ok(result.stderr.includes(message), `${code} ${other}: ${result.stderr}`);
  }
  // What is not well formed is a usage error.
  assert.equal((await call(suite.root, ['dep', 'add', 'TASK1.1', 'needs', 'TASK1.2'])).code, 2);
  assert.equal((await call(suite.root, ['dep', 'list', 'TASK1.1', '--nope'])).code, 2);
});

test('dep：without a code every entry that depends on another one is listed with the total; an English workspace states it in English', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await call(suite.root, ['dep', 'list'])).stdout.trim(), '共 0 条依赖');
  await call(suite.root, ['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1']);
  await call(suite.root, ['dep', 'add', 'TASK1.1', 'depends_on', 'FT01']);
  assert.equal((await call(suite.root, ['dep', 'list'])).stdout.trim(), 'TASK1.1：前置依赖：FT01\nTASK1.2：前置依赖：TASK1.1\n共 2 条依赖');
  const english = await makeSuite(t, { lang: 'en-US' });
  assert.equal((await call(english.root, ['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1'])).stdout.trim(), 'TASK1.2 depends on TASK1.1');
  assert.equal((await call(english.root, ['dep', 'list', 'TASK1.2'])).stdout.trim(), 'TASK1.2: Depends on: TASK1.1');
});
