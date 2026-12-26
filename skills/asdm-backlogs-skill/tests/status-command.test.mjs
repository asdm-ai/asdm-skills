// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { setStatusOf, status } from '../scripts/lib/cli-status.mjs';
import { CommandError } from '../scripts/lib/options.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
import { call, collector, FEATURE_DOC, makeSuite, NEEDS_SQLITE } from './helpers.mjs';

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

test('status：a step takes todo and done only — a work status on a step names the entry that is to be claimed instead, and nothing changes', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const before = snapshotOf(suite);
  // The claim of a step is the claim of the entry that holds it: a task for the step of a task, the Hotfix entry for its verification step.
  for (const [code, claim] of [['STEP1.1.1', 'TASK1.1'], ['HOTFIX1.1', 'HOTFIX1']]) {
    for (const word of ['doing', '进行中', 'blocked', 'cancelled']) {
      const result = await call(suite.root, ['status', code, word]);
      assert.equal(result.code, 2, result.stderr);
      assert.ok(result.stderr.includes(`asdm-backlogs: ${code} 是步骤，只有待开始和已完成两种状态；要开始做它，先认领它所在的条目：asdm-backlogs status ${claim} doing`), result.stderr);
    }
  }
  // A word that names no status at all is reported as such.
  const unknown = await call(suite.root, ['status', 'STEP1.1.1', 'paused']);
  assert.equal(unknown.code, 2);
  assert.ok(unknown.stderr.includes('a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language: paused'), unknown.stderr);
  assert.deepEqual(snapshotOf(suite), before);
  // An English workspace states it in English.
  const english = await makeSuite(t, { lang: 'en-US' });
  const result = await call(english.root, ['status', 'STEP1.1.1', 'doing']);
  assert.equal(result.code, 2);
  assert.ok(result.stderr.includes('asdm-backlogs: STEP1.1.1 is a step, which is either todo or done; to start on it, claim the entry that holds it: asdm-backlogs status TASK1.1 doing'), result.stderr);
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
  assert.match(refused.stderr, /^asdm-backlogs: TASK1\.1 不能设为 ✅ 已完成：它下面的条目还没有全部完成：STEP1\.1\.1、STEP1\.1\.2；确实需要放行时，用 --force --reason "<原因>"\n$/);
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
  assert.match(claimed.stderr, /TASK1\.2 不能设为 🔶 进行中：它已是「进行中」，且有一个没有结束的工作时段——已被认领/);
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
  assert.match(refused.stderr, /TASK1\.1 cannot be changed to ✅ Done: its entries are not all completed: STEP1\.1\.1, STEP1\.1\.2; to carry it through after all, use --force --reason "<why>"/);
});

test('status：an entry is not set in progress while an entry it depends on is not completed; a reason carries it through, and once the upstream entry is completed the entry starts', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await suite.run(['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1'])).code, 0);
  const refused = await suite.run(['status', 'TASK1.2', 'doing']);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /^asdm-backlogs: TASK1\.2 不能设为 🔶 进行中：它的上游依赖还没有完成：TASK1\.1（⬜ 待开始）；确实需要放行时，用 --force --reason "<原因>"\n$/);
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
  assert.match(refused.stderr, /TASK1\.2 cannot be changed to 🔶 In progress: the entries it depends on are not all completed: TASK1\.1 \(⬜ Not started\); to carry it through after all, use --force --reason "<why>"/);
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

/** The environment of the command line without the variables that name who brings a change about and the session — the IDE that runs the tests may set the latter. */
const WITHOUT_IDENTITY = Object.fromEntries(Object.entries(process.env).filter(([name]) => !['ASDM_ACTOR', 'ASDM_SOURCE', 'CODEBUDDY_SESSION_ID'].includes(name)));

/** Runs `status` with the environment the test states, as the command line runs it; an error ends it the way the command line ends. */
async function statusWith(suite, env, ...args) {
  const stdout = collector();
  try {
    return { code: await status({ args, cwd: suite.root, stdout, env: { ...WITHOUT_IDENTITY, ...env } }), stdout: stdout.text };
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    return { code: error.exitCode, stdout: stdout.text, stderr: `asdm-backlogs: ${error.message}\n` };
  }
}

test('status：the session is recorded with the event when the environment names one, and the event has none otherwise', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const sessions = (code) => suite.rows('event').filter((event) => event.item_id === suite.item(code).id && event.kind === 'status').map((event) => event.session_id);
  assert.equal((await statusWith(suite, {}, 'TASK1.1', 'doing')).code, 0);
  assert.deepEqual(sessions('TASK1.1'), [null]);
  assert.equal((await statusWith(suite, { CODEBUDDY_SESSION_ID: 'sess-7f3a' }, 'STEP1.1.1', 'done')).code, 0);
  assert.deepEqual(sessions('STEP1.1.1'), ['sess-7f3a']);
  // A blank value names no session.
  assert.equal((await statusWith(suite, { CODEBUDDY_SESSION_ID: '  ' }, 'STEP1.1.2', 'done')).code, 0);
  assert.deepEqual(sessions('STEP1.1.2'), [null]);
  // A caller states the session itself: the library records it with the event of a change and with that of the work session of a claim made once nobody works on the entry.
  const workspace = openWorkspace({ cwd: suite.root });
  try {
    setStatusOf(workspace, { code: 'TASK1.2', word: 'doing', sessionId: 'sess-direct' });
  } finally {
    workspace.close();
  }
  await suite.run(['work', 'stop', 'TASK1.2']);
  const again = openWorkspace({ cwd: suite.root });
  try {
    setStatusOf(again, { code: 'TASK1.2', word: 'doing', sessionId: 'sess-direct' });
  } finally {
    again.close();
  }
  assert.deepEqual(suite.rows('event').filter((event) => event.item_id === suite.item('TASK1.2').id && event.session_id === 'sess-direct').map((event) => event.kind), ['status', 'work']);
});

test('status：a reason stated with blocked or cancelled is recorded with the event; blocking without a reason records none', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const reasons = (code) => suite.rows('event').filter((event) => event.item_id === suite.item(code).id && event.kind === 'status').map((event) => [event.to_status, event.reason]);
  assert.equal((await statusWith(suite, {}, 'TASK1.1', 'blocked', '--reason', '等待 TASK1.2')).code, 0);
  assert.equal((await statusWith(suite, {}, 'TASK1.1', 'cancelled', '--reason', '不再需要')).code, 0);
  assert.equal(suite.item('TASK1.1').status, 'cancelled');
  assert.deepEqual(reasons('TASK1.1'), [['blocked', '等待 TASK1.2'], ['cancelled', '不再需要']]);
  assert.equal((await statusWith(suite, {}, 'TASK1.2', 'blocked')).code, 0);
  // Other statuses take no reason: the one given is not recorded.
  await statusWith(suite, {}, 'TASK1.2', 'todo');
  await statusWith(suite, {}, 'TASK1.2', 'doing', '--reason', '说明');
  assert.deepEqual(reasons('TASK1.2'), [['blocked', null], ['todo', null], ['doing', null]]);
});

test('status：ASDM_ACTOR and ASDM_SOURCE override the agent and the command line; a value that is not known changes nothing', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const result = await statusWith(suite, { ASDM_ACTOR: 'human', ASDM_SOURCE: 'board', CODEBUDDY_SESSION_ID: 'sess-2b' }, 'TASK1.1', 'doing');
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(suite.rows('event').filter((event) => event.item_id === suite.item('TASK1.1').id && event.kind === 'status').map((event) => [event.actor, event.source, event.session_id]), [['human', 'board', 'sess-2b']]);
  // The work session that opens with the status names the same.
  assert.deepEqual(suite.rows('work_log').map((session) => [session.actor, session.source]), [['human', 'board']]);
  const before = snapshotOf(suite);
  const refused = [await statusWith(suite, { ASDM_ACTOR: 'robot' }, 'STEP1.1.1', 'done'), await statusWith(suite, { ASDM_SOURCE: 'page' }, 'STEP1.1.1', 'done')];
  assert.deepEqual(refused.map((attempt) => attempt.code), [2, 2]);
  assert.match(refused[0].stderr, /^asdm-backlogs: ASDM_ACTOR 的取值是 agent、human、unknown 之一：robot\n$/);
  assert.deepEqual(snapshotOf(suite), before);
});

test('status：the refusal is stated in the working language of the workspace and ends with the way to carry it through', { skip: NEEDS_SQLITE }, async (t) => {
  const zh = await makeSuite(t);
  const refused = await zh.run(['status', 'TASK1.1', 'done']);
  assert.equal(refused.stderr, 'asdm-backlogs: TASK1.1 不能设为 ✅ 已完成：它下面的条目还没有全部完成：STEP1.1.1、STEP1.1.2；确实需要放行时，用 --force --reason "<原因>"\n');
  assert.doesNotMatch(refused.stderr, /cannot be set to/);
  const en = await makeSuite(t, { lang: 'en-US' });
  const english = await en.run(['status', 'TASK1.1', 'Done']);
  assert.equal(english.stderr, 'asdm-backlogs: TASK1.1 cannot be changed to ✅ Done: its entries are not all completed: STEP1.1.1, STEP1.1.2; to carry it through after all, use --force --reason "<why>"\n');
  assert.doesNotMatch(english.stderr, /cannot be set to/);
  // The other two kinds of refusal are stated the same way.
  await en.run(['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1']);
  assert.equal((await en.run(['status', 'TASK1.2', 'In progress'])).stderr, 'asdm-backlogs: TASK1.2 cannot be changed to 🔶 In progress: the entries it depends on are not all completed: TASK1.1 (⬜ Not started); to carry it through after all, use --force --reason "<why>"\n');
  assert.equal((await zh.run(['status', 'TASK1.2', 'doing'])).code, 0);
  assert.equal((await zh.run(['status', 'TASK1.2', 'doing'])).stderr, 'asdm-backlogs: TASK1.2 不能设为 🔶 进行中：它已是「进行中」，且有一个没有结束的工作时段——已被认领；确实需要放行时，用 --force --reason "<原因>"\n');
});

/** Runs the command line in a process of its own — as processes claim an entry beside each other — and returns its exit code and output. */
function start(cwd, args) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../scripts/asdm-backlogs.mjs', import.meta.url)), ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (text) => (stdout += text));
  child.stderr.setEncoding('utf8').on('data', (text) => (stderr += text));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, stdout, stderr })));
}

test('status：of eight processes that claim the same entry at once exactly one succeeds, five rounds; one work session stays open and one event records each claim', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const claims = () => suite.rows('event').filter((event) => event.kind === 'status' && event.from_status === 'todo' && event.to_status === 'doing').length;
  const open = () => suite.rows('work_log').filter((session) => session.ended_at === null).length;
  for (let round = 1; round <= 5; round += 1) {
    const results = await Promise.all(Array.from({ length: 8 }, () => start(suite.root, ['status', 'TASK1.1', 'doing'])));
    assert.deepEqual(results.map((result) => result.code).sort(), [0, 1, 1, 1, 1, 1, 1, 1], `round ${round}: ${results.map((result) => result.stdout + result.stderr).join('')}`);
    for (const refused of results.filter((result) => result.code === 1)) assert.match(refused.stderr, /^asdm-backlogs: TASK1\.1 不能设为 🔶 进行中：它已是「进行中」，且有一个没有结束的工作时段——已被认领；/);
    assert.equal(open(), 1, `round ${round}: open work sessions`);
    assert.equal(claims(), round, `round ${round}: events of the claim`);
    // The next round starts over: the entry is back to not started and its work session is closed.
    assert.equal((await suite.run(['status', 'TASK1.1', 'todo'])).code, 0);
    assert.equal(open(), 0);
  }
});
