// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The tracking of an entry on table structure version 6: the events, the times and the work sessions name an entry by the code of its requirement and its own code; the index is built out of the documents.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { changeRow, getRow, listRows, openDatabase } from '../scripts/lib/schema.mjs';
import { changeStatus, checkedDay, checkedHours, childrenOf, closeWork, eventsOf, gateOf, isClaimed, keyOf, openChildren, openSessions, openWork, parseArguments, plannedOf, recordDeleted, recordEvent, resolveEntry, workedMs, workedTotalMs } from '../scripts/lib/tracking.mjs';
import { addItem, call, makeSuite, NEEDS_SQLITE, openStore } from './helpers.mjs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const SAMPLE = fileURLToPath(new URL('./fixtures/suite-zh/REQ001/', import.meta.url));
const AT = '2026-12-26T01:00:00.000Z';
const LATER = '2026-12-26T02:00:00.000Z';

/** The store of a suite opened for writing, and a way to close it. */
function open(suite) {
  const db = openDatabase(suite.store);
  return { db, close: () => db.close() };
}

test('编号：an entry is named in the history by the code of its requirement and its own code; the identifier in the index is written beside them while callers still read it', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const { db, close } = open(suite);
  t.after(close);
  const task = resolveEntry(db, 'TASK1.1');
  assert.deepEqual([task.kind, task.code, task.req_code], ['task', 'TASK1.1', 'REQ001']);
  assert.deepEqual(keyOf(task), { reqCode: 'REQ001', code: 'TASK1.1' });
  assert.deepEqual(keyOf({ reqCode: 'REQ001', code: 'TASK1.1' }), { reqCode: 'REQ001', code: 'TASK1.1' });
  // The requirement's own key has the same code twice.
  assert.deepEqual(keyOf(resolveEntry(db, 'REQ001')), { reqCode: 'REQ001', code: 'REQ001' });
  assert.throws(() => keyOf({ id: 'x' }), /named by the code of its requirement and its own code/);
  assert.throws(() => keyOf(null), TypeError);
  // An event, a work session and the reading of both take the entry of the index or its key alike.
  recordEvent(db, { entry: task, kind: 'review', at: AT, actor: 'agent', source: 'cli', reason: '第七轮' });
  openWork(db, { reqCode: 'REQ001', code: 'TASK1.1' }, { at: AT, actor: 'human', source: 'board', sessionId: 's1' });
  const events = eventsOf(db, { reqCode: 'REQ001', code: 'TASK1.1' });
  assert.deepEqual(events.map((event) => [event.kind, event.req_code, event.code, event.reason, 'item_id' in event]), [['review', 'REQ001', 'TASK1.1', '第七轮', true]]);
  // What the tracking writes names the entry by its codes; the identifier in the index is written when the entry of the index was given, and left out when only its key was — the index points at it again when it is built.
  assert.equal(events[0].item_id, task.id);
  assert.equal(recordEvent(db, { entry: { reqCode: 'REQ001', code: 'TASK1.1' }, kind: 'review', at: AT, reason: '第八轮' }).item_id, null);
  const sessions = openSessions(db, task);
  assert.deepEqual(sessions.map((session) => [session.req_code, session.code, session.actor, session.source, session.session_id, session.last_activity_at, session.item_id]), [['REQ001', 'TASK1.1', 'human', 'board', 's1', AT, null]]);
  assert.equal(workedMs(db, task, { at: LATER }), 60 * 60 * 1000);
  assert.equal(closeWork(db, task, { at: LATER }), 1);
  assert.deepEqual(openSessions(db, task), []);
  assert.equal(getRow(db, 'work_log', sessions[0].id).ended_at, LATER);
  // The history of another entry with the same code in another requirement would be told apart by the code of the requirement.
  assert.deepEqual(eventsOf(db, { reqCode: 'REQ009', code: 'TASK1.1' }), []);
});

test('编号：a code names one entry of the index; one that several requirements hold needs the requirement named', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // A second requirement whose feature has a task with the same code.
  const other = join(suite.root, '.asdm', 'workspace', 'backlogs', 'REQ002');
  mkdirSync(join(other, 'FT01'), { recursive: true });
  const frontmatter = (kind, code, extra) => `---\nschema: 1\nkind: "${kind}"\ncode: "${code}"\ntitle: "演示"\n${extra}---\n\n# ${code}\n`;
  writeFileSync(join(other, 'REQ002-Plan-demo.md'), frontmatter('requirement', 'REQ002', 'status: "todo"\nreview: "confirmed"\nreviewed_at: "2026-12-18"\nreviewed_by: "user"\n'));
  writeFileSync(join(other, 'FT01', 'REQ002-FT01-login.md'), frontmatter('feature', 'FT01', 'status: "doing"\nreview: "confirmed"\nreviewed_at: "2026-12-18"\nreviewed_by: "user"\ndepends_on: []\nbaseline:\n  repo: "a"\n  ref: "main"\nbranch: "b"\n'));
  writeFileSync(join(other, 'FT01', 'TASK1.1-build-page.md'), frontmatter('task', 'TASK1.1', 'status: "todo"\nreview: "draft"\nfeature: "FT01"\n'));
  assert.equal((await suite.run(['sync'])).code, 0);
  const { db, close } = open(suite);
  t.after(close);
  assert.throws(() => resolveEntry(db, 'TASK1.1'), /TASK1\.1 is held by several entries \(REQ001, REQ002\); name the requirement with --req/);
  assert.equal(resolveEntry(db, 'TASK1.1', { req: 'REQ002' }).req_code, 'REQ002');
  assert.throws(() => resolveEntry(db, 'TASK1.1', { req: 'REQ009' }), /REQ009 is not registered in the tracking store; run `asdm-backlogs sync` first/);
  // A code the documents do not hold is not in the index: the documents are where it has to be first.
  assert.throws(() => resolveEntry(db, 'TASK9.9'), /TASK9\.9 is not in the index of the tracking store; run `asdm-backlogs sync` first/);
  assert.throws(() => resolveEntry(db, 'HOTFIX9'), /HOTFIX9 is not in the index of the tracking store/);
});

test('状态：a status opens a work session when the entry comes into progress, closes it when the entry leaves it, and writes the times that follow', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const { db, close } = open(suite);
  t.after(close);
  const task = resolveEntry(db, 'TASK1.1');
  const doing = changeStatus(db, task, 'doing', { at: AT, actor: 'agent', source: 'cli', sessionId: 's1' });
  assert.deepEqual([doing.status, doing.started_at, doing.done_at], ['doing', AT, null]);
  assert.equal(isClaimed(db, doing), true);
  assert.deepEqual(openSessions(db, doing).map((session) => [session.session_id, session.started_at]), [['s1', AT]]);
  const done = changeStatus(db, doing, 'done', { at: LATER, actor: 'agent', source: 'cli' });
  assert.deepEqual([done.status, done.done_at], ['done', LATER]);
  assert.deepEqual(openSessions(db, done), []);
  // The events tell the story by the codes of the entry, from the first to the last.
  assert.deepEqual(eventsOf(db, done).map((event) => [event.kind, event.from_status, event.to_status, event.at, event.session_id]), [['status', 'todo', 'doing', AT, 's1'], ['status', 'doing', 'done', LATER, null]]);
  // Opened again, the time of completion is cleared and the event keeps the history.
  const reopened = changeStatus(db, done, 'todo', { at: LATER });
  assert.deepEqual([reopened.status, reopened.done_at, eventsOf(db, reopened).length], ['todo', null, 3]);
});

test('认领的检查：changeStatus reads what the store holds now — an entry in progress that is claimed is not set in progress again', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const { db, close } = open(suite);
  t.after(close);
  const task = resolveEntry(db, 'TASK1.1');
  changeStatus(db, task, 'doing', { at: AT });
  // The row the caller read before says todo; the store says doing with a session that has not ended.
  assert.equal(changeStatus(db, task, 'doing', { at: LATER }), null);
  assert.equal(openSessions(db, task).length, 1);
  assert.equal(eventsOf(db, task).length, 1);
  // Once nobody works on it any more, the status itself opens no session of its own — the command that claims it does, for the one who claims.
  closeWork(db, task, { at: LATER });
  assert.equal(changeStatus(db, task, 'doing', { at: LATER, actor: 'human', source: 'board' }).status, 'doing');
  assert.deepEqual(openSessions(db, task), []);
  openWork(db, task, { at: LATER, actor: 'human', source: 'board' });
  assert.deepEqual(openSessions(db, task).map((session) => session.actor), ['human']);
});

test('层级：the children of an entry in the index, the ones still open, the estimate and the time worked with what lies under it', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const { db, close } = open(suite);
  t.after(close);
  const feature = resolveEntry(db, 'FT01');
  assert.deepEqual(childrenOf(db, feature).map((child) => child.code), ['TASK1.1', 'TASK1.2']);
  assert.deepEqual(openChildren(db, feature).map((child) => child.code), ['TASK1.1', 'TASK1.2']);
  assert.deepEqual(childrenOf(db, resolveEntry(db, 'TASK1.1')).map((child) => child.code), ['STEP1.1.1', 'STEP1.1.2']);
  assert.deepEqual(childrenOf(db, resolveEntry(db, 'HOTFIX1')).map((child) => child.code), ['HOTFIX1.1', 'HOTFIX1.2']);
  // An entry is completed only when every entry under it is.
  assert.deepEqual(openChildren(db, resolveEntry(db, 'HOTFIX1')).map((child) => child.code), ['HOTFIX1.1']);
  openWork(db, resolveEntry(db, 'STEP1.1.1'), { at: AT });
  assert.equal(workedMs(db, resolveEntry(db, 'TASK1.1'), { at: LATER }), 0);
  assert.equal(workedTotalMs(db, resolveEntry(db, 'TASK1.1'), { at: LATER }), 60 * 60 * 1000);
  assert.equal(workedTotalMs(db, feature, { at: LATER }), 60 * 60 * 1000);
  // The estimate is the one the entry states, or the sum of what lies under it; the period falls back to the plan of the requirement.
  assert.equal(resolveEntry(db, 'TASK1.1').estimate_hours, null);
  assert.deepEqual(plannedOf(db, resolveEntry(db, 'TASK1.1')), { start: null, end: null, from: null });
});

test('删除：recordDeleted closes the work sessions that are open and records an event for the entry and for everything under it, by their codes', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const { db, close } = open(suite);
  t.after(close);
  const feature = resolveEntry(db, 'FT01');
  openWork(db, resolveEntry(db, 'TASK1.2'), { at: AT });
  assert.deepEqual(recordDeleted(db, feature, { at: LATER, actor: 'agent', source: 'cli' }), ['FT01', 'TASK1.1', 'STEP1.1.1', 'STEP1.1.2', 'TASK1.2', 'STEP1.2.1', 'STEP1.2.2']);
  assert.deepEqual(eventsOf(db, feature).map((event) => [event.kind, event.from_status, event.actor, event.source]), [['deleted', 'doing', 'agent', 'cli']]);
  assert.deepEqual(eventsOf(db, { reqCode: 'REQ001', code: 'STEP1.2.1' }).map((event) => event.kind), ['deleted']);
  assert.deepEqual(openSessions(db, resolveEntry(db, 'TASK1.2')), []);
  // The index still holds the entries: it follows the documents when they are built again.
  assert.equal(resolveEntry(db, 'FT01').code, 'FT01');
});

test('参数：the arguments of a command are read, and a number of hours and a day are checked', () => {
  assert.deepEqual(parseArguments(['TASK1.1', 'doing', '--force', '--reason', 'why'], { count: 2, flags: ['force'], values: ['reason'], command: 'status' }), { words: ['TASK1.1', 'doing'], options: { force: true, reason: 'why' } });
  assert.throws(() => parseArguments(['TASK1.1'], { count: 2, command: 'status' }), /asdm-backlogs status: 1 argument\(s\) missing/);
  assert.throws(() => parseArguments(['TASK1.1', 'doing', '--nope'], { count: 2, command: 'status' }), /unknown option: --nope/);
  assert.equal(checkedHours('1.5'), 1.5);
  assert.throws(() => checkedHours('-1'), /is a number of hours of 0 or more/);
  assert.equal(checkedDay('2026-12-26'), '2026-12-26');
  assert.throws(() => checkedDay('2026-02-30'), /is a day, written as YYYY-MM-DD/);
});

test('评审：review passed takes a feature, a task and a Hotfix entry; without a decision it is the conclusion of an agent, with the decision and its words it is the confirmation of a person recorded by an agent', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // The conclusion of an agent: the time with its zone, the agent as the one who confirmed, and nothing that lets the execution start.
  for (const code of ['FT01', 'TASK1.2', 'HOTFIX1']) {
    const result = await call(suite.root, ['review', 'passed', code]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout.trimEnd(), new RegExp(`^${code}：评审通过（\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}[+-]\\d{2}:\\d{2}，agent 的结论）$`));
  }
  const task = readFileSync(suite.task2, 'utf8');
  // The time is stated in the zone of the machine — `+08:00` where the work was done, `+00:00` on a runner of the continuous integration.
  assert.match(task, /review: "confirmed"\nreviewed_at: "\d{4}-\d{2}-\d{2}T[\d:]+[+-]\d{2}:\d{2}"\nreviewed_by: "agent"\n/);
  assert.equal(task.includes('reviewed_revision'), false);
  assert.deepEqual(suite.rows('event').filter((event) => event.code === 'TASK1.2').map((event) => [event.kind, event.actor]), [['review', 'agent']]);
  // The gate of the task: its document was confirmed by an agent only, and the overview of the feature as well.
  const workspace = openWorkspaceOf(suite);
  t.after(() => workspace.db.close());
  assert.deepEqual(gateOf(workspace, suite.item('TASK1.2')).map((document) => [document.code, document.reason]), [['FT01', 'agent-confirmed'], ['TASK1.2', 'agent-confirmed']]);
  // The confirmation of a person: the decision has to be one the workspace records, the words have to be its words, and the document has to be committed.
  const unknown = await call(suite.root, ['review', 'passed', 'TASK1.1', '--decision', 'DECISION9', '--quote', '确认样例']);
  assert.equal(unknown.code, 1);
  assert.ok(unknown.stderr.includes('DECISION9 is not a decision the workspace records'), unknown.stderr);
  const other = await call(suite.root, ['review', 'passed', 'TASK1.1', '--decision', 'DECISION1', '--quote', '别的话']);
  assert.equal(other.code, 1);
  assert.ok(other.stderr.includes('the words given are not the words of the decision DECISION1'), other.stderr);
  const uncommitted = await call(suite.root, ['review', 'passed', 'TASK1.1', '--decision', 'DECISION1', '--quote', '确认样例']);
  assert.equal(uncommitted.code, 1);
  assert.ok(uncommitted.stderr.includes('the document of TASK1.1 has to be committed before the confirmation of a person is recorded'), uncommitted.stderr);
  // One of the two options alone is a usage error.
  assert.equal((await call(suite.root, ['review', 'passed', 'TASK1.1', '--quote', '确认样例'])).code, 2);
  assert.equal((await call(suite.root, ['review', 'passed', 'TASK1.1', '--decision', 'DECISION1'])).code, 2);
  // A step is not a document that is reviewed.
  assert.equal((await call(suite.root, ['review', 'passed', 'STEP1.1.1'])).code, 1);
});

/** The workspace of a suite opened for reading. */
function openWorkspaceOf(suite) {
  const workspace = { db: openDatabase(suite.store, { readOnly: true }), root: suite.root };
  return workspace;
}

test('a step in progress has a work session of its own: it opens when the step comes into progress and closes when the step leaves it, as for every entry', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const requirement = addItem(db, { code: 'REQ001' });
  const task = addItem(db, { kind: 'task', code: 'TASK1.1', rootId: requirement.id, parentId: requirement.id });
  const step = addItem(db, { kind: 'step', code: 'STEP1.1.1', rootId: requirement.id, parentId: task.id });
  const started = changeStatus(db, step, 'doing', { at: '2026-12-28T01:00:00.000Z' });
  assert.equal(started.started_at, '2026-12-28T01:00:00.000Z');
  assert.deepEqual(listRows(db, 'work_log').filter((session) => session.item_id === step.id).map((session) => session.ended_at), [null]);
  const done = changeStatus(db, step, 'done', { at: '2026-12-28T02:00:00.000Z' });
  assert.equal(done.done_at, '2026-12-28T02:00:00.000Z');
  assert.equal(listRows(db, 'work_log').filter((session) => session.item_id === step.id && session.ended_at === null).length, 0);
});
