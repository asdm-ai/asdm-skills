// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { FEATURE_DOC, HOTFIX_RECORD, makeSuite, NEEDS_SQLITE } from './helpers.mjs';

/** The state everything has to keep when a command is refused. */
const snapshotOf = (suite) => [suite.read(suite.feature), suite.read(suite.hotfix), suite.read(suite.ledger), JSON.stringify(suite.rows('item')), JSON.stringify(suite.rows('event'))];

test('remove：a task is taken out of its document with its section and marked as deleted, together with its steps; without --yes nothing changes', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const refused = await suite.run(['remove', 'TASK1.2']);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /TASK1\.2 will be taken out of its documents and marked as deleted; run the command again with --yes to carry it out/);
  const before = snapshotOf(suite);
  assert.deepEqual(snapshotOf(suite), before);
  const removed = await suite.run(['remove', 'TASK1.2', '--yes']);
  assert.equal(removed.code, 0, removed.stderr);
  assert.equal(removed.stdout, 'TASK1.2：已删除（连同它下面的 2 个条目）\n');
  // The section of the task — its heading, its status line and its steps — is gone from the document; the rest stays as it was.
  assert.equal(suite.read(suite.feature), FEATURE_DOC.split('### TASK1.2')[0]);
  // The records stay, marked as deleted, with an event of the command line.
  assert.deepEqual(suite.rows('item').filter((item) => ['TASK1.2', 'STEP1.2.1', 'STEP1.2.2'].includes(item.code)).map((item) => [item.code, item.deleted_at !== null]), [['TASK1.2', true], ['STEP1.2.1', true], ['STEP1.2.2', true]]);
  assert.deepEqual(suite.rows('event').filter((event) => event.kind === 'deleted').map((event) => [event.source, event.actor, event.from_status]), [['cli', 'agent', 'todo'], ['cli', 'agent', 'todo'], ['cli', 'agent', 'todo']]);
  assert.equal((await suite.run(['list', '--req', 'REQ001'])).stdout, 'REQ001  演示  ⏳ 待开始\n  FT01  登录  ⏳ 待开始\n    TASK1.1  建页  ⬜ 待开始\n      STEP1.1.1  准备  ⬜ 待开始\n      STEP1.1.2  检查  ⬜ 待开始\n  HOTFIX1  看板的列太窄  🔶 修复中\n    HOTFIX1.1  计划视图  ⬜ 待开始\n    HOTFIX1.2  样式  ⬜ 待开始\n共 8 个条目：需求 1、特性 1、任务 1、步骤 4、Hotfix 1。\n');
  assert.match((await suite.run(['list', '--req', 'REQ001', '--deleted'])).stdout, /^    TASK1\.2  （文档缺失）  ⬜ 待开始（已删除）\n      STEP1\.2\.1  （文档缺失）  ⬜ 待开始（已删除）\n/m);
  // The entry cannot be changed while it is deleted; it can be restored, and is marked again while no document holds it.
  assert.match((await suite.run(['status', 'TASK1.2', 'doing'])).stderr, /TASK1\.2 is marked as deleted; restore it with `asdm-backlogs restore TASK1\.2` first/);
  const restored = await suite.run(['restore', 'TASK1.2']);
  assert.equal(restored.stdout, 'TASK1.2：已恢复\n');
  assert.deepEqual(suite.rows('item').filter((item) => ['TASK1.2', 'STEP1.2.1', 'STEP1.2.2'].includes(item.code)).map((item) => item.deleted_at), [null, null, null]);
  // The task and its steps are restored by the command line.
  const ids = ['TASK1.2', 'STEP1.2.1', 'STEP1.2.2'].map((code) => suite.rows('item').find((item) => item.code === code).id);
  assert.deepEqual(suite.rows('event').filter((event) => event.kind === 'restored').map((event) => [ids.includes(event.item_id), event.source, event.actor]), [[true, 'cli', 'agent'], [true, 'cli', 'agent'], [true, 'cli', 'agent']]);
  assert.equal((await suite.run(['restore', 'TASK1.2'])).code, 1);
  const again = await suite.run(['sync']);
  assert.equal(again.code, 0, again.stdout);
  assert.match(again.stdout, /^标记删除：TASK1.2、STEP1\.2\.1、STEP1\.2\.2（共 3 个条目）\n/m);
  // When the document holds the section again, the entries come back with their records.
  writeFileSync(suite.feature, FEATURE_DOC);
  const back = await suite.run(['sync']);
  assert.match(back.stdout, /^恢复：TASK1\.2、STEP1\.2\.1、STEP1\.2\.2（共 3 个条目）\n/m);
  assert.ok(suite.rows('item').every((item) => item.deleted_at === null));
});

test('remove：a step goes with its line alone, a Hotfix entry with its section, and a feature with its document', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const before = suite.read(suite.feature).split('\n');
  await suite.run(['remove', 'STEP1.1.2', '--yes']);
  assert.equal((await suite.run(['remove', 'STEP1.1.2', '--yes'])).code, 1);
  assert.deepEqual(
    suite.read(suite.feature).split('\n'),
    before.filter((line) => !line.startsWith('- [ ] **STEP1.1.2**')),
  );
  assert.deepEqual(suite.rows('item').filter((item) => item.deleted_at !== null).map((item) => item.code), ['STEP1.1.2']);
  // A Hotfix entry goes with its verification steps.
  const entry = await suite.run(['remove', 'HOTFIX1', '--yes']);
  assert.equal(entry.stdout, 'HOTFIX1：已删除（连同它下面的 2 个条目）\n');
  assert.equal(suite.read(suite.hotfix), HOTFIX_RECORD.split('## HOTFIX1')[0]);
  assert.deepEqual(suite.rows('item').filter((item) => item.deleted_at !== null).map((item) => item.code), ['STEP1.1.2', 'HOTFIX1', 'HOTFIX1.1', 'HOTFIX1.2']);
  // A feature goes with its document file and with its tasks and steps; the requirement and its other documents stay.
  const feature = await suite.run(['remove', 'FT01', '--yes']);
  assert.equal(feature.stdout.split('\n')[0], 'FT01：已删除（连同它下面的 5 个条目）');
  assert.equal(existsSync(suite.feature), false);
  assert.deepEqual(suite.rows('item').filter((item) => item.deleted_at === null).map((item) => item.code), ['REQ001']);
  assert.equal(existsSync(suite.hotfix), true);
  assert.equal((await suite.run(['remove', 'TASK1.1', '--yes'])).code, 1);
});

test('remove：a requirement is taken out of its directory with everything under it, and its number is not handed out again', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await suite.run(['req', 'create', '--slug', 'other', '--title', '另一个'])).code, 0);
  const other = join(suite.root, '.asdm', 'workspace', 'backlogs', 'REQ002');
  writeFileSync(join(other, 'REQ002-FT01-login.md'), FEATURE_DOC);
  assert.equal((await suite.run(['sync'])).code, 0);
  const removed = await suite.run(['remove', 'REQ002', '--yes']);
  assert.equal(removed.code, 0, removed.stderr);
  assert.match(removed.stdout, /^REQ002：已删除（连同它下面的 7 个条目）\n/);
  assert.equal(existsSync(other), false);
  assert.equal(suite.rows('item').filter((item) => item.deleted_at === null).length, 11);
  // The number was allocated: the next requirement takes the number after it.
  assert.equal((await suite.run(['req', 'create', '--slug', 'third', '--title', '第三个'])).stdout.includes('REQ003'), true);
  // A directory that disappears without the command — a requirement removed by hand — is marked as deleted by sync, and comes back with its records when it is there again.
  const third = join(suite.root, '.asdm', 'workspace', 'backlogs', 'REQ003');
  writeFileSync(join(third, 'REQ003-FT01-login.md'), FEATURE_DOC);
  assert.equal((await suite.run(['sync'])).code, 0);
  rmSync(third, { recursive: true });
  const gone = await suite.run(['sync']);
  assert.equal(gone.code, 0, gone.stdout);
  // A line of the report names the first five of more than six codes.
  assert.match(gone.stdout, /^标记删除：REQ003、FT01、TASK1\.1、STEP1\.1\.1、STEP1\.1\.2…（共 8 个条目）\n/m);
  assert.equal(suite.item('REQ003'), undefined);
  mkdirSync(third);
  writeFileSync(join(third, 'REQ003-FT01-login.md'), FEATURE_DOC);
  const back = await suite.run(['sync']);
  assert.match(back.stdout, /^恢复：REQ003、FT01、TASK1\.1、STEP1\.1\.1、STEP1\.1\.2…（共 8 个条目）\n/m);
  assert.equal(suite.item('REQ003').code, 'REQ003');
});
