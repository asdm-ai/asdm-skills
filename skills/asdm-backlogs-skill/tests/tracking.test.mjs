// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { assignBacklog, createBacklog } from '../scripts/lib/backlogs.mjs';
import { setStatusOf } from '../scripts/lib/cli-status.mjs';
import { changeRow, insertRow, openDatabase } from '../scripts/lib/schema.mjs';
import { changeStatus } from '../scripts/lib/tracking.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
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
  assert.match(open.stdout, /^TASK1\.2  \d{4}-\d{2}-\d{2} \d{2}:\d{2} → 进行中  1 分钟\n共 1 个工作时段（进行中 1 个）\n$/);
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
  assert.match((await suite.run(['work', 'list', '--open'])).stdout, /^TASK1\.1  .+ → 进行中  1 分钟  补充记录\n共 1 个工作时段（进行中 1 个）\n$/);
  const stopped = await suite.run(['work', 'stop', 'TASK1.1']);
  assert.match(stopped.stdout, /^TASK1\.1：结束计时（.+），这一段 1 分钟\n$/);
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
  assert.match((await suite.run(['work', 'stop', 'TASK1.1'])).stdout, /^TASK1\.1: work session closed \(.+\), 1 min in this session\n$/);
  assert.equal((await suite.run(['estimate', 'TASK1.1', '2'])).stdout, 'TASK1.1: estimate 2 hour(s)\n');
  assert.match((await suite.run(['show', 'TASK1.1'])).stdout, /^TASK1\.1  建页\nStatus: 🔶 In progress\nCreated: .+\nReview passed: —\nPlanned: —\nStarted: .+\nCompleted: —\nEstimate: 2 hour\(s\)\nWorked: 1 min\nDepends on: —\nNeeded by: —\nFiles linked: —\nEvents:\n- .+  created \(unknown, document\)\n- .+  status ⬜ Not started → 🔶 In progress \(agent, command line\)\n- .+  work session \(agent, command line\)\n- .+  estimate \(agent, command line\)\n$/);
});

test('变迁：the event of a change names the session and the reason the library is given, and has none when they are not given', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const events = (code) => suite.rows('event').filter((event) => event.item_id === suite.item(code).id && event.kind === 'status');
  edit(suite, (db) => changeStatus(db, suite.item('TASK1.1'), 'blocked', { actor: 'human', source: 'ui-agent', sessionId: 'sess-9', reason: '等待接口就绪' }));
  assert.deepEqual(events('TASK1.1').map((event) => [event.to_status, event.actor, event.source, event.session_id, event.reason]), [['blocked', 'human', 'ui-agent', 'sess-9', '等待接口就绪']]);
  edit(suite, (db) => changeStatus(db, suite.item('TASK1.1'), 'todo'));
  assert.deepEqual(events('TASK1.1').map((event) => [event.session_id, event.reason]), [['sess-9', '等待接口就绪'], [null, null]]);
});

test('工作时段：a work session names the session it belongs to — the session of the event it follows, and the one a caller states when it claims an entry nobody works on', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const work = (code) => suite.rows('work_log').filter((session) => session.item_id === suite.item(code).id);
  // The session that opens with a change of status is the one of the event.
  edit(suite, (db) => changeStatus(db, suite.item('TASK1.1'), 'doing', { actor: 'human', source: 'ui-agent', sessionId: 'sess-board-1' }));
  assert.deepEqual(work('TASK1.1').map((session) => [session.actor, session.source, session.session_id, session.ended_at]), [['human', 'ui-agent', 'sess-board-1', null]]);
  // The same through the function the command line and the board share.
  const workspace = openWorkspace({ cwd: suite.root });
  try {
    setStatusOf(workspace, { code: 'TASK1.2', word: 'doing', actor: 'human', source: 'ui-agent', sessionId: 'sess-board-2' });
  } finally {
    workspace.close();
  }
  assert.deepEqual(work('TASK1.2').map((session) => [session.actor, session.source, session.session_id]), [['human', 'ui-agent', 'sess-board-2']]);
  assert.deepEqual(suite.rows('event').filter((event) => event.kind === 'status' && event.to_status === 'doing').map((event) => event.session_id), ['sess-board-1', 'sess-board-2']);
  // The claim of an entry in progress that nobody works on opens a work session that names the one the caller states; a session opened by hand names none.
  await suite.run(['work', 'stop', 'TASK1.1']);
  assert.deepEqual((await suite.run(['work', 'list', '--open'])).stdout.split('\n').map((line) => line.slice(0, 7)), ['TASK1.2', '共 1 个工作', '']);
  const again = openWorkspace({ cwd: suite.root });
  try {
    setStatusOf(again, { code: 'TASK1.1', word: 'doing', sessionId: 'sess-board-3' });
  } finally {
    again.close();
  }
  assert.deepEqual(work('TASK1.1').map((session) => session.session_id), ['sess-board-1', 'sess-board-3']);
  await suite.run(['work', 'stop', 'TASK1.1']);
  assert.equal((await suite.run(['work', 'start', 'TASK1.1'])).code, 0);
  assert.deepEqual(work('TASK1.1').map((session) => session.session_id), ['sess-board-1', 'sess-board-3', null]);
});

test('认领的检查：changeStatus reads what the store holds now — a caller that read the entry before it was claimed does not set it in progress again', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const claims = () => suite.rows('event').filter((event) => event.kind === 'status' && event.from_status === 'todo' && event.to_status === 'doing').length;
  const open = () => suite.rows('work_log').filter((session) => session.ended_at === null).length;
  // The first caller sets the entry in progress; its work session opens.
  const stale = suite.item('TASK1.1');
  assert.notEqual(edit(suite, (db) => changeStatus(db, stale, 'doing')), null);
  assert.deepEqual([claims(), open()], [1, 1]);
  // The second caller read the entry while it was not started: the store says otherwise, and nothing is written.
  assert.equal(edit(suite, (db) => changeStatus(db, stale, 'doing')), null);
  assert.deepEqual([claims(), open()], [1, 1]);
  // Once nobody works on the entry it can be claimed again; and a status other than in progress is not a claim.
  edit(suite, (db) => changeStatus(db, suite.item('TASK1.1'), 'todo'));
  assert.notEqual(edit(suite, (db) => changeStatus(db, stale, 'doing')), null);
  assert.notEqual(edit(suite, (db) => changeStatus(db, stale, 'blocked')), null);
  assert.equal(suite.item('TASK1.1').status, 'blocked');
});

/** Starts a process that reads the entry, waits until every process has read it and then sets it in progress through the library — without the lock of the workspace; `next()` gives its next line of output. */
function claimer(store) {
  const script = `
    import { openDatabase } from ${JSON.stringify(fileURLToPath(new URL('../scripts/lib/schema.mjs', import.meta.url)))};
    import { changeStatus, resolveEntry } from ${JSON.stringify(fileURLToPath(new URL('../scripts/lib/tracking.mjs', import.meta.url)))};
    const db = openDatabase(${JSON.stringify(store)});
    const item = resolveEntry(db, 'TASK1.1');
    process.stdout.write('ready\\n');
    await new Promise((resolve) => process.stdin.once('data', resolve));
    const changed = changeStatus(db, item, 'doing');
    process.stdout.write(JSON.stringify({ written: changed !== null }) + '\\n');
    db.close();
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = [];
  const lines = [];
  let rest = '';
  child.stdout.setEncoding('utf8').on('data', (text) => {
    rest += text;
    for (let cut = rest.indexOf('\n'); cut !== -1; cut = rest.indexOf('\n')) {
      const line = rest.slice(0, cut);
      rest = rest.slice(cut + 1);
      if (waiting.length > 0) waiting.shift()(line);
      else lines.push(line);
    }
  });
  return {
    next: () => (lines.length > 0 ? Promise.resolve(lines.shift()) : new Promise((resolve) => waiting.push(resolve))),
    // The signal is the last input: the process ends once its work is done.
    go: () => child.stdin.end('go\n'),
    end: () => new Promise((resolve) => child.on('close', (code) => resolve(code))),
  };
}

test('认领的检查：eight processes set the same entry in progress through the library at once, without the lock of the workspace — exactly one is written, five rounds', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const claims = () => suite.rows('event').filter((event) => event.kind === 'status' && event.from_status === 'todo' && event.to_status === 'doing').length;
  const open = () => suite.rows('work_log').filter((session) => session.ended_at === null).length;
  for (let round = 1; round <= 5; round += 1) {
    const processes = Array.from({ length: 8 }, () => claimer(suite.store));
    // Every process read the entry while it was not started before any of them writes.
    for (const claiming of processes) assert.equal(await claiming.next(), 'ready');
    for (const claiming of processes) claiming.go();
    const results = await Promise.all(
      processes.map(async (claiming) => ({ written: JSON.parse(await claiming.next()).written, code: await claiming.end() })),
    );
    assert.deepEqual(results.map((result) => result.written).sort(), [false, false, false, false, false, false, false, true], `round ${round}`);
    assert.deepEqual(results.map((result) => result.code), [0, 0, 0, 0, 0, 0, 0, 0], `round ${round}`);
    assert.equal(suite.item('TASK1.1').status, 'doing');
    assert.equal(open(), 1, `round ${round}: open work sessions`);
    assert.equal(claims(), round, `round ${round}: events of the claim`);
    // The next round starts over.
    edit(suite, (db) => changeStatus(db, suite.item('TASK1.1'), 'todo'));
    assert.equal(open(), 0);
  }
});
