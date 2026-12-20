// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { assignBacklog, createBacklog } from '../scripts/lib/backlogs.mjs';
import { changeRow, insertRow, openDatabase } from '../scripts/lib/schema.mjs';
import { makeSuite, NEEDS_SQLITE } from './helpers.mjs';

/** Changes the store of the suite through the library, as a command of an earlier version or a test does. */
function edit(suite, fn) {
  const db = openDatabase(suite.store);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

test('工作时段：a session opens when an entry comes into progress, closes when it leaves it, and another one opens when it returns', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const sessions = (code) => suite.rows('work_log').filter((session) => session.item_id === suite.item(code).id);
  assert.deepEqual(sessions('TASK1.2'), []);
  assert.equal((await suite.run(['status', 'TASK1.2', 'doing'])).code, 0);
  // The session opens at the time of the actual start.
  assert.deepEqual(sessions('TASK1.2').map((session) => [session.ended_at, session.actor, session.source]), [[null, 'agent', 'cli']]);
  assert.equal(sessions('TASK1.2')[0].started_at, suite.item('TASK1.2').started_at);
  const open = await suite.run(['work', 'list', '--open']);
  // The line of the session, the total and the end of the output.
  assert.equal(open.stdout.split('\n').length, 3);
  assert.match(open.stdout, /^TASK1\.2  \d{4}-\d{2}-\d{2} \d{2}:\d{2} → 进行中  0 h\n共 1 个工作时段（进行中 1 个）\n$/);
  // Leaving progress closes the session.
  await suite.run(['status', 'TASK1.2', 'todo']);
  assert.ok(sessions('TASK1.2')[0].ended_at !== null);
  assert.equal((await suite.run(['work', 'list', '--open'])).stdout, '共 0 个工作时段（进行中 0 个）\n');
  // Coming back opens another session; completing the entry closes it and writes the time of completion, while the time of the actual start stays the first one.
  const first = suite.item('TASK1.2').started_at;
  await suite.run(['status', 'TASK1.2', 'doing']);
  await suite.run(['status', 'STEP1.2.1', 'done']);
  await suite.run(['status', 'STEP1.2.2', 'done']);
  await suite.run(['status', 'TASK1.2', 'done']);
  assert.deepEqual(sessions('TASK1.2').map((session) => session.ended_at !== null), [true, true]);
  const done = suite.item('TASK1.2');
  assert.deepEqual([done.status, done.done_at !== null, done.started_at], ['done', true, first]);
  assert.match((await suite.run(['show', 'TASK1.2'])).stdout, /^实际开始时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}\n实际完成时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}\n/m);
  // Opening the entry again clears the time of completion; the event keeps the history.
  await suite.run(['status', 'TASK1.2', 'todo']);
  assert.equal(suite.item('TASK1.2').done_at, null);
  assert.deepEqual(suite.rows('event').filter((event) => event.item_id === done.id && event.kind === 'status').map((event) => [event.from_status, event.to_status]), [['todo', 'doing'], ['doing', 'todo'], ['todo', 'doing'], ['doing', 'done'], ['done', 'todo']]);
  const all = await suite.run(['work', 'list']);
  assert.equal(all.stdout.split('\n').length, 4);
  assert.match(all.stdout, /共 2 个工作时段（进行中 0 个）\n$/);
});

test('工作时段：a session is opened and closed by hand, and an entry is not timed twice', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const started = await suite.run(['work', 'start', 'TASK1.1', '--note', '补充记录']);
  assert.equal(started.code, 0, started.stderr);
  assert.match(started.stdout, /^TASK1\.1：开始计时（\d{4}-\d{2}-\d{2} \d{2}:\d{2}）\n$/);
  // A session is open already: the entry is not timed twice.
  assert.equal((await suite.run(['work', 'start', 'TASK1.1'])).code, 1);
  assert.match((await suite.run(['work', 'start', 'TASK1.1'])).stderr, /TASK1\.1 has a work session open already, since .+; stop it with `asdm-backlogs work stop TASK1\.1`/);
  assert.match((await suite.run(['work', 'list', '--open'])).stdout, /^TASK1\.1  .+ → 进行中  0 h  补充记录\n共 1 个工作时段（进行中 1 个）\n$/);
  const stopped = await suite.run(['work', 'stop', 'TASK1.1']);
  assert.match(stopped.stdout, /^TASK1\.1：结束计时（.+），这一段 0 小时\n$/);
  assert.equal((await suite.run(['work', 'stop', 'TASK1.1'])).stdout, 'TASK1.1：没有进行中的工作时段\n');
  // A session by hand is an event of its own, with the note as its reason; the status of the entry did not change.
  assert.deepEqual(suite.rows('event').filter((event) => event.item_id === suite.item('TASK1.1').id).map((event) => [event.kind, event.reason]), [['created', null], ['work', '补充记录'], ['work', null]]);
  assert.equal(suite.item('TASK1.1').status, 'todo');
  // An unknown code and an unknown action change nothing.
  assert.equal((await suite.run(['work', 'start', 'TASK9.9'])).code, 1);
  assert.equal(suite.rows('work_log').length, 1);
});

test('检查：a session that has been open for more than a day is reported, and is not any more once it is closed', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  await suite.run(['status', 'TASK1.1', 'doing']);
  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  edit(suite, (db) => changeRow(db, 'work_log', suite.rows('work_log')[0].id, { started_at: twoDaysAgo }));
  const stale = await suite.run(['check']);
  assert.equal(stale.code, 1);
  assert.match(stale.stdout, /^未关闭的工作时段（1）\n- TASK1\.1：开始于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}，已经超过 24 小时没有结束；用 asdm-backlogs work stop TASK1\.1 结束它\n/);
  // Closing it by hand ends the report; the entry stays in progress.
  await suite.run(['work', 'stop', 'TASK1.1']);
  const clean = await suite.run(['check']);
  assert.equal(clean.code, 0, clean.stdout);
  assert.match(clean.stdout, /^没有发现问题。\n/);
  assert.equal(suite.item('TASK1.1').status, 'doing');
});

test('预估与计划：an estimate takes hours of 0 or more and is recorded on a task; the period takes days; the review and the show state it all', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await suite.run(['estimate', 'TASK1.1', '2'])).stdout, 'TASK1.1：预估 2 小时\n');
  assert.equal(suite.item('TASK1.1').estimate_hours, 2);
  assert.equal((await suite.run(['estimate', 'TASK1.1', '1.5'])).stdout, 'TASK1.1：预估 1.5 小时\n');
  for (const hours of ['-1', 'x', '']) {
    assert.equal((await suite.run(['estimate', 'TASK1.1', hours])).code, 2);
  }
  assert.equal(suite.item('TASK1.1').estimate_hours, 1.5);
  // The estimate of a feature is the sum of the estimates of its tasks; it is not recorded on the feature.
  assert.equal((await suite.run(['estimate', 'FT01', '3'])).code, 1);
  assert.equal(suite.item('FT01').estimate_hours, null);
  await suite.run(['estimate', 'TASK1.2', '2.5']);
  const total = await suite.run(['show', 'FT01']);
  assert.match(total.stdout, /^FT01  登录\n状态：⏳ 待开始\n.*^预估工时：4 小时（合计）\n实际工作时长：0 小时\n/ms);
  // The period of a task: two days, one side at a time, cleared again.
  assert.equal((await suite.run(['schedule', 'TASK1.1', '--start', '2026-12-21', '--end', '2026-12-25'])).stdout, 'TASK1.1：计划时间 2026-12-21 至 2026-12-25\n');
  assert.equal((await suite.run(['schedule', 'TASK1.1', '--start', '2026-12-22'])).stdout, 'TASK1.1：计划时间 2026-12-22 至 2026-12-25\n');
  for (const argv of [['--start', '2026-13-01'], ['--start', '2026-12-25', '--end', '2026-12-21'], []]) {
    assert.equal((await suite.run(['schedule', 'TASK1.1', ...argv])).code, 2);
  }
  assert.equal((await suite.run(['schedule', 'TASK1.1', '--clear'])).stdout, 'TASK1.1：已清除计划时间\n');
  assert.deepEqual([suite.item('TASK1.1').planned_start_at, suite.item('TASK1.1').planned_end_at], [null, null]);
  // Without a period of its own, an entry takes the period of the plan its requirement is in.
  const plan = edit(suite, (db) => {
    const created = createBacklog(db, { name: '迭代 1', startsOn: '2027-01-05', endsOn: '2027-01-30' });
    assignBacklog(db, { itemId: suite.item('REQ001').id, backlogId: created.id });
    return created;
  });
  assert.equal(plan.name, '迭代 1');
  const planned = await suite.run(['show', 'TASK1.1']);
  assert.match(planned.stdout, /^计划时间：2027-01-05 至 2027-01-30（取自计划「迭代 1」）\n/m);
  // The review passed.
  assert.match((await suite.run(['review', 'passed', 'FT01'])).stdout, /^FT01：评审通过（\d{4}-\d{2}-\d{2} \d{2}:\d{2}）\n$/);
  assert.ok(suite.item('FT01').reviewed_at !== null);
  // The show states the status, the times, the hours and the events of an entry that was worked on.
  await suite.run(['status', 'TASK1.1', 'doing']);
  await suite.run(['status', 'STEP1.1.1', 'done']);
  await suite.run(['status', 'STEP1.1.2', 'done']);
  await suite.run(['status', 'TASK1.1', 'done']);
  edit(suite, (db) => insertRow(db, 'link', { from_id: suite.item('TASK1.2').id, to_id: suite.item('TASK1.1').id, type: 'depends_on' }));
  const shown = await suite.run(['show', 'TASK1.2']);
  assert.equal(shown.code, 0, shown.stderr);
  const lines = shown.stdout.split('\n');
  assert.deepEqual(lines.slice(0, 2), ['TASK1.2  联调', '状态：⬜ 待开始']);
  assert.match(lines[3], /^评审通过时间：/);
  assert.match(lines[7], /^预估工时：2\.5 小时$/);
  assert.match(lines[8], /^实际工作时长：0 小时$/);
  assert.equal(lines[9], '上游依赖：TASK1.1（✅ 已完成）');
  assert.equal(lines[10], '下游依赖：—');
  // A task without evidence has no file linked to it; the feature document belongs to the feature.
  assert.equal(lines[11], '关联文件：—');
  assert.equal(lines[12], '变迁：');
  // The entry has its event of creation and that of its estimate.
  assert.match(lines[13], /^- \d{4}-\d{2}-\d{2} \d{2}:\d{2}  创建（未知，文档）$/);
  assert.match(lines[14], /^- \d{4}-\d{2}-\d{2} \d{2}:\d{2}  预估（agent，命令行）$/);
  assert.equal(lines[15], '');
  const depended = await suite.run(['show', 'TASK1.1']);
  assert.match(depended.stdout, /^下游依赖：TASK1\.2（⬜ 待开始）\n/m);
  assert.match(depended.stdout, /^- \d{4}-\d{2}-\d{2} \d{2}:\d{2}  状态 ⬜ 待开始 → 🔶 进行中（agent，命令行）\n/m);
  assert.match(depended.stdout, /^- \d{4}-\d{2}-\d{2} \d{2}:\d{2}  创建（未知，文档）\n/m);
});

test('an English workspace states the sessions and the tracking in English', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t, { lang: 'en-US' });
  await suite.run(['status', 'TASK1.1', 'doing']);
  assert.equal((await suite.run(['work', 'list', '--open'])).stdout.split('\n')[1], '1 work session(s), 1 of them open');
  assert.match((await suite.run(['work', 'stop', 'TASK1.1'])).stdout, /^TASK1\.1: work session closed \(.+\), 0 hour\(s\) in this session\n$/);
  assert.equal((await suite.run(['estimate', 'TASK1.1', '2'])).stdout, 'TASK1.1: estimate 2 hour(s)\n');
  assert.match((await suite.run(['show', 'TASK1.1'])).stdout, /^TASK1\.1  建页\nStatus: 🔶 In progress\nCreated: .+\nReview passed: —\nPlanned: —\nStarted: .+\nCompleted: —\nEstimate: 2 hour\(s\)\nWorked: 0 hour\(s\)\nDepends on: —\nNeeded by: —\nFiles linked: —\nEvents:\n- .+  created \(unknown, document\)\n- .+  status ⬜ Not started → 🔶 In progress \(agent, command line\)\n- .+  work session \(agent, command line\)\n- .+  estimate \(agent, command line\)\n$/);
});
