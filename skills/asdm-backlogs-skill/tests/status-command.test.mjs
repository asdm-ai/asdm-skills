// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FEATURE_DOC, makeSuite, NEEDS_SQLITE } from './helpers.mjs';

/** The lines of a document that differ between two texts. */
function changedLines(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  return b.map((line, index) => [line, index]).filter(([line, index]) => line !== a[index]).map(([, index]) => index + 1);
}

/** The state everything has to keep when a command is refused: the documents, the store and the ledger. */
const snapshotOf = (suite) => [suite.read(suite.feature), suite.read(suite.hotfix), suite.read(suite.ledger), JSON.stringify(suite.rows('item')), JSON.stringify(suite.rows('event')), JSON.stringify(suite.rows('work_log'))];

test('status：the status of a feature, a task, a step and a Hotfix entry is written into the store, the document and the ledger, and an event records the change', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // A feature: its status line in its document.
  const feature = await suite.run(['status', 'FT01', 'doing']);
  assert.equal(feature.code, 0, feature.stderr);
  assert.equal(feature.stdout, 'FT01：⏳ 待开始 → 🔶 进行中\n');
  assert.match(suite.read(suite.feature), /^> \*\*状态：🔶 进行中\*\*$/m);
  const stored = suite.item('FT01');
  assert.deepEqual([stored.status, stored.doc_status, stored.rev], ['doing', 'doing', 2]);
  assert.ok(stored.started_at !== null);
  // The time of completion is not written before the entry is completed.
  assert.equal(stored.done_at, null);
  // The event names the status before and after, the agent and the command line; a work session opened with the status.
  assert.deepEqual(suite.rows('event').filter((event) => event.item_id === stored.id).map((event) => [event.kind, event.from_status, event.to_status, event.actor, event.source, event.reason, event.rev]), [
    ['created', null, 'todo', 'unknown', 'document', null, 1],
    ['status', 'todo', 'doing', 'agent', 'cli', null, 1],
  ]);
  assert.deepEqual(suite.rows('work_log').map((session) => [session.item_id, session.ended_at, session.actor, session.source]), [[stored.id, null, 'agent', 'cli']]);
  // The ledger holds the event, the session and the entry with its new revision.
  const records = suite.read(suite.ledger).trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(records.filter((record) => record.table === 'event').length, suite.rows('event').length);
  assert.equal(records.find((record) => record.table === 'item' && record.data.code === 'FT01').rev, 2);
  assert.equal(records.filter((record) => record.table === 'work_log').length, 1);
  // A task, and a step through its checkbox.
  const task = await suite.run(['status', 'TASK1.1', 'doing']);
  assert.equal(task.stdout, 'TASK1.1：⬜ 待开始 → 🔶 进行中\n');
  assert.match(suite.read(suite.feature), /^\*\*状态：🔶 进行中\*\*$/m);
  const step = await suite.run(['status', 'STEP1.1.1', 'done']);
  assert.equal(step.stdout, 'STEP1.1.1：⬜ 待开始 → ✅ 已完成\n');
  assert.match(suite.read(suite.feature), /^- \[x\] \*\*STEP1\.1\.1\*\*/m);
  // A Hotfix entry states its status with its own words, in the line of its dates; it is completed once its verification steps are.
  for (const code of ['HOTFIX1.1', 'HOTFIX1.2']) {
    const check = await suite.run(['status', code, 'done']);
    assert.equal(check.stdout, `${code}：⬜ 待开始 → ✅ 已完成\n`);
    assert.match(suite.read(suite.hotfix), new RegExp(`^- \\[x\\] \\*\\*${code}\\*\\*`, 'm'));
  }
  const entry = await suite.run(['status', 'HOTFIX1', 'done']);
  assert.equal(entry.code, 0, entry.stderr);
  assert.equal(entry.stdout, 'HOTFIX1：🔶 修复中 → ✅ 已落位\n');
  assert.match(suite.read(suite.hotfix), /\*\*状态\*\*：✅ 已落位$/m);
  // A step goes back as it came.
  const back = await suite.run(['status', 'STEP1.1.1', 'todo']);
  assert.equal(back.stdout, 'STEP1.1.1：✅ 已完成 → ⬜ 待开始\n');
  assert.match(suite.read(suite.feature), /^- \[ \] \*\*STEP1\.1\.1\*\*/m);
});

test('status：only the line of the entry changes in the document', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const before = suite.read(suite.feature);
  const lineOf = (text, prefix) => text.split('\n').findIndex((line) => line.startsWith(prefix)) + 1;
  await suite.run(['status', 'STEP1.2.2', 'done']);
  assert.deepEqual(changedLines(before, suite.read(suite.feature)), [lineOf(before, '- [ ] **STEP1.2.2**')]);
  const again = suite.read(suite.feature);
  await suite.run(['status', 'TASK1.2', 'blocked']);
  // The status line of the task follows its heading.
  assert.deepEqual(changedLines(again, suite.read(suite.feature)), [lineOf(again, '### TASK1.2') + 2]);
});

test('status：a task is not completed while its steps are open, and an entry in progress with an open session is not claimed again; --force --reason carries it through and records the reason', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // The steps of the task are open.
  const refused = await suite.run(['status', 'TASK1.1', 'done']);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /^asdm-backlogs: TASK1\.1 cannot be set to ✅ 已完成：它下面的条目还没有全部完成：STEP1\.1\.1、STEP1\.1\.2；确实需要放行时，用 --force --reason "<原因>"\n$/);
  const before = snapshotOf(suite);
  assert.deepEqual(snapshotOf(suite), before);
  // Nothing is carried through without a reason.
  assert.equal((await suite.run(['status', 'TASK1.1', 'done', '--force'])).code, 2);
  assert.deepEqual(snapshotOf(suite), before);
  const forced = await suite.run(['status', 'TASK1.1', 'done', '--force', '--reason', '上游其实已经完成']);
  assert.equal(forced.code, 0, forced.stderr);
  assert.equal(forced.stdout, 'TASK1.1：⬜ 待开始 → ✅ 已完成（已放行：上游其实已经完成）\n');
  assert.deepEqual(suite.rows('event').filter((event) => event.item_id === suite.item('TASK1.1').id).map((event) => [event.kind, event.reason]), [['created', null], ['status', '上游其实已经完成']]);
  assert.match(suite.read(suite.feature), /^\*\*状态：✅ 已完成\*\*$/m);
  // An entry in progress with an open work session is claimed.
  await suite.run(['status', 'TASK1.2', 'doing']);
  const claimed = await suite.run(['status', 'TASK1.2', 'doing']);
  assert.equal(claimed.code, 1);
  assert.match(claimed.stderr, /TASK1\.2 cannot be set to 🔶 进行中：它已是「进行中」，且有一个没有结束的工作时段——已被认领/);
  // Once the session was closed by hand, the entry can be claimed again.
  await suite.run(['work', 'stop', 'TASK1.2']);
  const again = await suite.run(['status', 'TASK1.2', 'doing']);
  assert.equal(again.code, 0, again.stderr);
  assert.equal(suite.rows('work_log').filter((session) => session.item_id === suite.item('TASK1.2').id && session.ended_at === null).length, 1);
});

test('status：what is not well formed is refused before anything changes', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const before = snapshotOf(suite);
  assert.equal((await suite.run(['status', 'STEP1.1.1', 'doing'])).code, 2);
  assert.equal((await suite.run(['status', 'TASK1.1', 'later'])).code, 2);
  assert.equal((await suite.run(['status', 'TASK1.1'])).code, 2);
  assert.equal((await suite.run(['status', 'TASK1.1', 'doing', '--later'])).code, 2);
  assert.equal((await suite.run(['status', 'TASK9.9', 'doing'])).code, 1);
  // A requirement takes the status of its Plan.
  assert.equal((await suite.run(['status', 'REQ001', 'doing'])).code, 1);
  assert.deepEqual(snapshotOf(suite), before);
  // The same code in two requirements is told apart by naming the requirement.
  const run = suite.run;
  assert.equal((await run(['req', 'create', '--slug', 'other', '--title', '另一个'])).code, 0);
  writeFileSync(join(suite.root, '.asdm', 'workspace', 'backlogs', 'REQ002', 'REQ002-FT01-login.md'), FEATURE_DOC);
  assert.equal((await run(['sync'])).code, 0);
  const ambiguous = await run(['status', 'TASK1.1', 'doing']);
  assert.equal(ambiguous.code, 1);
  assert.match(ambiguous.stderr, /TASK1\.1 is held by several entries \(REQ001, REQ002\); name the requirement with --req/);
  assert.equal((await run(['status', 'TASK1.1', 'doing', '--req', 'REQ002'])).code, 0);
  assert.equal(suite.query((db) => db.prepare("SELECT status FROM item WHERE code = 'TASK1.1' AND root_id = (SELECT id FROM item WHERE code = 'REQ002')").get().status), 'doing');
  assert.equal(suite.query((db) => db.prepare("SELECT status FROM item WHERE code = 'TASK1.1' AND root_id = (SELECT id FROM item WHERE code = 'REQ001')").get().status), 'todo');
});

test('status：an English workspace takes the English words of a status and states the result in English', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t, { lang: 'en-US' });
  const result = await suite.run(['status', 'TASK1.1', 'In progress']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, 'TASK1.1: ⬜ Not started → 🔶 In progress\n');
  assert.match(suite.read(suite.feature), /^\*\*Status: 🔶 In progress\*\*$/m);
  const refused = await suite.run(['status', 'TASK1.1', 'Done']);
  assert.match(refused.stderr, /TASK1\.1 cannot be set to ✅ Done: its entries are not all completed: STEP1\.1\.1, STEP1\.1\.2; to carry it through after all, use --force --reason "<why>"/);
});

test('status：an entry is not set in progress while an entry it depends on is not completed; a reason carries it through, and once the upstream entry is completed the entry starts', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await suite.run(['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1'])).code, 0);
  const refused = await suite.run(['status', 'TASK1.2', 'doing']);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /^asdm-backlogs: TASK1\.2 cannot be set to 🔶 进行中：它的上游依赖还没有完成：TASK1\.1（⬜ 待开始）；确实需要放行时，用 --force --reason "<原因>"\n$/);
  assert.equal(suite.item('TASK1.2').status, 'todo');
  assert.deepEqual(suite.rows('work_log'), []);
  const forced = await suite.run(['status', 'TASK1.2', 'doing', '--force', '--reason', '上游其实在别的分支上完成了']);
  assert.equal(forced.code, 0, forced.stderr);
  assert.equal(forced.stdout, 'TASK1.2：⬜ 待开始 → 🔶 进行中（已放行：上游其实在别的分支上完成了）\n');
  assert.equal(suite.rows('event').filter((event) => event.item_id === suite.item('TASK1.2').id && event.kind === 'status').at(-1).reason, '上游其实在别的分支上完成了');
  // Once the upstream entry is completed, the entry starts without a reason.
  await suite.run(['status', 'TASK1.2', 'todo']);
  for (const code of ['STEP1.1.1', 'STEP1.1.2', 'TASK1.1']) await suite.run(['status', code, 'done']);
  const started = await suite.run(['status', 'TASK1.2', 'doing']);
  assert.equal(started.code, 0, started.stderr);
  assert.equal(suite.item('TASK1.2').status, 'doing');
});

test('status：an English workspace states the rule of the upstream entries', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t, { lang: 'en-US' });
  await suite.run(['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1']);
  const refused = await suite.run(['status', 'TASK1.2', 'In progress']);
  assert.match(refused.stderr, /TASK1\.2 cannot be set to 🔶 In progress: the entries it depends on are not all completed: TASK1\.1 \(⬜ Not started\); to carry it through after all, use --force --reason "<why>"/);
});

test('status：a command waits for the store while another process holds it for writing, instead of failing with "database is locked"', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const { DatabaseSync } = await import('node:sqlite');
  // Another process — the board keeping the workspace in step — holds the store for writing.
  const holder = new DatabaseSync(suite.store);
  holder.exec('BEGIN IMMEDIATE');
  // The command runs in a process of its own, as it does beside the board; the store is synchronous, so a call in this process could not wait.
  const writing = new Promise((resolve) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('../scripts/asdm-backlogs.mjs', import.meta.url)), 'status', 'TASK1.1', 'doing'], { cwd: suite.root, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (text) => (stdout += text));
    child.stderr.setEncoding('utf8').on('data', (text) => (stderr += text));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  holder.exec('ROLLBACK');
  holder.close();
  const result = await writing;
  assert.equal(result.code, 0, result.stderr);
  assert.equal(suite.item('TASK1.1').status, 'doing');
});
