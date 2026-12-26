// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createSessions, interruptSessions, OUTCOMES, recordSession, sessionOf } from '../scripts/lib/sessions.mjs';
import { changeRow } from '../scripts/lib/schema.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
import { updateDocument } from '../scripts/lib/frontmatter.mjs';
import { activityOf, openWork, ACTIVE_WINDOW_MS, STALE_AFTER_MS, touchActivity } from '../scripts/lib/tracking.mjs';
import { call, LEGACY_HOTFIX, makeWorkspace, NEEDS_SQLITE, writeFeatureDoc, writeHotfixRecord } from './helpers.mjs';

const FEATURE = `# REQ001 特性 1：登录

> **状态：⏳ 待开始**

### TASK1.1: 建页

**状态：⬜ 待开始**

- [ ] **STEP1.1.1**（静态·准备）：准备。
  - 验证动作：test -f page.md
  - 期望输出：文件存在
- [ ] **STEP1.1.2**（静态·检查）：检查。
  - 验证动作：test -f page.md
  - 期望输出：文件存在

### TASK1.2: 联调

**状态：⬜ 待开始**

- [ ] **STEP1.2.1**（静态·联调）：联调。
  - 验证动作：test -f page.md
  - 期望输出：文件存在
`;

// A second feature under the same requirement: its entries lie neither above nor under those of the first one.
const OTHER = FEATURE.replaceAll('TASK1.', 'TASK2.').replaceAll('STEP1.', 'STEP2.').replace('特性 1：登录', '特性 2：导出');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `predicate` holds, for as long as `limit`; a wait that runs out fails the test. */
async function until(predicate, { limit = 5000, what = 'a condition' } = {}) {
  const end = Date.now() + limit;
  while (!predicate()) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

/**
 * A hook of the tests that waits until the test lets it go: every call is
 * listed with what it was given, and answers once `release` is called — the
 * oldest call first, or the call about the entry `code` names. A call whose
 * work is told to stop ends the way a hook that honours its signal does.
 */
function gate() {
  const calls = [];
  const waiting = [];
  const hook = (session, context) => {
    calls.push({ session, context });
    return new Promise((resolve, reject) => {
      context?.signal?.addEventListener('abort', () => reject(context.signal.reason ?? new Error('the work was told to stop')));
      waiting.push({ session, resolve });
    });
  };
  hook.calls = calls;
  hook.release = (code, answer = { conclusion: 'execute' }) => {
    const index = code === undefined ? 0 : waiting.findIndex((entry) => entry.session.code === code);
    assert.ok(index >= 0, `no call waits for ${code}`);
    const [entry] = waiting.splice(index, 1);
    entry.resolve(typeof answer === 'function' ? answer(entry.session) : answer);
  };
  return hook;
}

/** A hook that never answers on its own and only ends when its work is told to stop. */
function silent() {
  const seen = [];
  const hook = (session, { signal }) => {
    seen.push({ session, signal });
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason ?? new Error('the work was told to stop'))));
  };
  hook.seen = seen;
  return hook;
}

/**
 * A workspace in a temporary directory with two features of two tasks and a
 * Hotfix record, and the sessions of an open workspace of it with the hooks
 * the test states. The work of the sessions stops, the store closes and the
 * directory goes away when the test ends, in that order.
 */
async function setup(t, { hooks = {}, agent = {} } = {}) {
  const made = makeWorkspace();
  const held = {};
  t.after(() => {
    held.sessions?.stop();
    held.workspace?.close();
    made.remove();
  });
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await call(made.root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  const suite = join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  const feature = join(suite, 'FT01', 'REQ001-FT01-login.md');
  writeFeatureDoc(feature, FEATURE);
  // The second feature lies in the directory named by its own code.
  writeFeatureDoc(join(suite, 'FT02', 'REQ001-FT02-export.md'), OTHER);
  writeHotfixRecord(join(suite, 'REQ001-Hotfix-demo.md'), LEGACY_HOTFIX);
  assert.equal((await call(made.root, ['sync'])).code, 0);
  const workspace = openWorkspace({ cwd: made.root });
  // The limits are read from the `agent` group of the settings when the sessions are made.
  workspace.settings = { ...workspace.settings, agent };
  const sessions = createSessions(workspace, hooks);
  Object.assign(held, { workspace, sessions });
  const row = (id) => sessionOf(workspace.db, id);
  const code = (id) => workspace.db.prepare('SELECT code FROM item WHERE id = ?').get(id)?.code;
  return {
    root: made.root,
    workspace,
    sessions,
    feature,
    suite,
    /** The document of a task of the first feature, as `writeFeatureDoc` wrote it. */
    task: (code) => join(suite, 'FT01', `${code}-${{ 'TASK1.1': 'build-page', 'TASK1.2': 'integrate' }[code]}.md`),
    run: (argv) => call(made.root, argv),
    row,
    code,
    view: (id) => sessions.get(id),
    stages: (id) => row(id).detail.stages.map((stage) => stage.stage),
    item: (name) => workspace.db.prepare('SELECT id FROM item WHERE code = ? AND deleted_at IS NULL').get(name),
    changes: () => workspace.db.prepare('SELECT total_changes() AS count').get().count,
  };
}

const codes = (calls) => calls.map((call) => call.session.code);

test('会话：a session waits in the queue, is assessed, carried out, verified and ends as a success; the store is written when the stage changes and at no other time', { skip: NEEDS_SQLITE }, async (t) => {
  const calls = [];
  const { sessions, row, changes } = await setup(t, {
    hooks: {
      evaluate: async (session, { progress }) => {
        calls.push(['evaluate', session.code]);
        // Progress noted inside the assessment is kept, but nothing is written for it.
        for (let step = 1; step <= 5; step += 1) progress({ step });
        return { conclusion: 'execute', reason: '步骤都有记录' };
      },
      commit: async (session) => (calls.push(['commit', session.code]), { written: [session.code] }),
      verify: async (session) => (calls.push(['verify', session.code]), { ok: true, results: [] }),
    },
  });
  const before = changes();
  const { session, existing } = sessions.trigger({ action: 'complete', code: 'TASK1.1', note: '请核对步骤' });
  assert.equal(existing, null);
  assert.deepEqual([session.status, session.stage, session.outcome, session.attention, session.code, session.group], ['queued', 'waiting', null, false, 'TASK1.1', 'status']);
  assert.deepEqual(session.detail.request, { action: 'complete', code: 'TASK1.1', note: '请核对步骤', reason: null, batch: null });
  assert.deepEqual(session.detail.stages.map((stage) => stage.stage), ['waiting']);
  assert.equal(changes(), before + 1);
  await until(() => row(session.id).status === 'ended', { what: 'the end of the session' });
  const stored = row(session.id);
  assert.deepEqual([stored.status, stored.stage, stored.ended_at !== null, stored.started_at !== null], ['ended', null, true, true]);
  assert.deepEqual(stored.detail.stages.map((stage) => stage.stage), ['waiting', 'evaluating', 'committing', 'verifying']);
  // Every stage states when it began.
  assert.ok(stored.detail.stages.every((stage) => typeof stage.at === 'string'));
  assert.deepEqual([stored.detail.outcome, stored.detail.checks, stored.detail.commit, stored.detail.step], ['success', { ok: true, results: [] }, { written: ['TASK1.1'] }, 5]);
  assert.equal(sessions.get(session.id).attention, false);
  assert.deepEqual(calls, [['evaluate', 'TASK1.1'], ['commit', 'TASK1.1'], ['verify', 'TASK1.1']]);
  // The request, the assessment, the commit, the verification and the end: one write for each change, and none for the five notes of progress.
  assert.equal(changes(), before + 5);
  // What the assessment saw of the entry: its status, the status its document stated, the entries it depends on and the time its document was last modified.
  assert.deepEqual(Object.keys(stored.detail.snapshot), ['status', 'document', 'upstream', 'modifiedAt']);
  assert.deepEqual([stored.detail.snapshot.status, stored.detail.snapshot.upstream, typeof stored.detail.snapshot.modifiedAt], ['todo', [], 'number']);
});

test('并发：at most three assessments run at once; the other sessions wait in the queue in the order of the requests and take a place as one comes free', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { sessions, row } = await setup(t, { hooks: { evaluate, evaluateTimeoutMs: 8000 } });
  assert.deepEqual(sessions.limits, { evaluate: 3, run: 2, queue: 20 });
  const ids = ['TASK1.1', 'TASK1.2', 'HOTFIX1', 'TASK2.1', 'TASK2.2'].map((name) => sessions.trigger({ action: 'review', code: name }).session.id);
  await until(() => evaluate.calls.length === 3, { what: 'three assessments' });
  await sleep(30);
  assert.deepEqual(codes(evaluate.calls), ['TASK1.1', 'TASK1.2', 'HOTFIX1']);
  assert.deepEqual(ids.map((id) => row(id).status), ['running', 'running', 'running', 'queued', 'queued']);
  assert.deepEqual(ids.map((id) => row(id).stage), ['evaluating', 'evaluating', 'evaluating', 'waiting', 'waiting']);
  // A place comes free: the next request takes it.
  evaluate.release('TASK1.2', { conclusion: 'do_not_execute', reason: '没有可复核的记录' });
  await until(() => row(ids[1]).status === 'ended' && row(ids[3]).stage === 'evaluating', { what: 'the fourth assessment' });
  assert.deepEqual(codes(evaluate.calls), ['TASK1.1', 'TASK1.2', 'HOTFIX1', 'TASK2.1']);
  assert.equal(row(ids[1]).detail.outcome, 'rejected');
  assert.deepEqual(ids.map((id) => row(id).status), ['running', 'ended', 'running', 'running', 'queued']);
  for (const name of ['TASK1.1', 'HOTFIX1', 'TASK2.1']) evaluate.release(name, { conclusion: 'do_not_execute' });
  await until(() => row(ids[4]).stage === 'evaluating', { what: 'the fifth assessment' });
  evaluate.release('TASK2.2', { conclusion: 'do_not_execute' });
  await until(() => ids.every((id) => row(id).status === 'ended'), { what: 'the end of every session' });
  assert.equal(sessions.open().length, 0);
});

test('并发：at most two executions run at once, and one at a time in a feature — a request waits for its feature while a place is free', { skip: NEEDS_SQLITE }, async (t) => {
  const run = gate();
  const { sessions, row } = await setup(t, { hooks: { run, evaluateTimeoutMs: 8000 }, agent: { runConcurrency: 3 } });
  assert.equal(sessions.limits.run, 3);
  const ids = ['TASK1.1', 'TASK1.2', 'TASK2.1', 'TASK2.2'].map((name) => sessions.trigger({ action: 'execute', code: name }).session.id);
  await until(() => run.calls.length === 2, { what: 'two executions' });
  await sleep(30);
  // The first request of each feature runs; the second of each waits for the first although a third place is free.
  assert.deepEqual(codes(run.calls), ['TASK1.1', 'TASK2.1']);
  assert.deepEqual(ids.map((id) => row(id).stage), ['executing', 'waiting', 'executing', 'waiting']);
  assert.deepEqual(ids.map((id) => row(id).detail.stages.map((stage) => stage.stage)), [['waiting', 'executing'], ['waiting'], ['waiting', 'executing'], ['waiting']]);
  run.release('TASK1.1', { outcome: 'success' });
  await until(() => row(ids[0]).status === 'ended' && row(ids[1]).stage === 'executing', { what: 'the second execution of the feature' });
  assert.deepEqual(codes(run.calls), ['TASK1.1', 'TASK2.1', 'TASK1.2']);
  assert.deepEqual([row(ids[0]).detail.outcome, row(ids[0]).detail.stages.map((stage) => stage.stage)], ['success', ['waiting', 'executing']]);
  for (const name of ['TASK1.2', 'TASK2.1']) run.release(name, { outcome: 'success' });
  await until(() => row(ids[3]).stage === 'executing', { what: 'the last execution' });
  run.release('TASK2.2', { outcome: 'success' });
  await until(() => ids.every((id) => row(id).status === 'ended'), { what: 'the end of every session' });
});

test('排队：no more sessions wait than the limit; a request beyond it is refused and nothing is recorded for it', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { sessions, row } = await setup(t, { hooks: { evaluate, evaluateTimeoutMs: 8000 }, agent: { evalConcurrency: 1, queueLimit: 2 } });
  assert.equal(sessions.limits.queue, 2);
  const assessing = sessions.trigger({ action: 'review', code: 'TASK1.1' }).session.id;
  // The first session takes the only place of assessment before the others wait.
  await until(() => row(assessing).stage === 'evaluating', { what: 'the assessment' });
  const waiting = ['TASK1.2', 'HOTFIX1'].map((name) => sessions.trigger({ action: 'review', code: name }).session.id);
  assert.deepEqual(waiting.map((id) => row(id).status), ['queued', 'queued']);
  assert.throws(() => sessions.trigger({ action: 'review', code: 'TASK2.1' }), (error) => error.code === 'E_QUEUE_FULL' && error.exitCode === 1 && /排队的会话已有 2 个，达到上限/.test(error.message));
  assert.equal(sessions.open().length, 3);
  // A place that comes free lets a request in again.
  evaluate.release('TASK1.1', { conclusion: 'do_not_execute' });
  await until(() => row(waiting[0]).stage === 'evaluating', { what: 'a waiting session' });
  assert.equal(sessions.trigger({ action: 'review', code: 'TASK2.1' }).existing, null);
  assert.equal(sessions.open().length, 3);
});

test('条目锁：a session locks its entry, the entries above it and the entries under it; a request for one of them leads to the session, and nothing is queued twice', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { sessions, row, item, code } = await setup(t, { hooks: { evaluate, evaluateTimeoutMs: 8000 } });
  const first = sessions.trigger({ action: 'complete', code: 'TASK1.1' }).session;
  await until(() => row(first.id).stage === 'evaluating', { what: 'the assessment' });
  // The same action on the same entry leads to the session that is there.
  assert.deepEqual(sessions.trigger({ action: 'complete', code: 'TASK1.1' }), { session: sessions.get(first.id), existing: 'same' });
  // Another action on the entry, an entry under it and the feature above it are locked by the same session.
  for (const [action, name, relation] of [
    ['pause', 'TASK1.1', 'self'],
    ['complete', 'STEP1.1.2', 'ancestor'],
    ['review', 'STEP1.1.1', 'ancestor'],
    ['complete', 'FT01', 'descendant'],
  ]) {
    const found = sessions.trigger({ action, code: name });
    assert.deepEqual([found.existing, found.session.id, found.session.code], [relation, first.id, 'TASK1.1'], `${action} ${name}`);
  }
  assert.equal(sessions.open().length, 1);
  assert.equal(evaluate.calls.length, 1);
  // A task beside it is not locked — two tasks under one feature do not lock each other —, nor is a Hotfix entry of the requirement.
  const second = sessions.trigger({ action: 'complete', code: 'TASK1.2' }).session;
  assert.equal(sessions.trigger({ action: 'review', code: 'HOTFIX1' }).existing, null);
  await until(() => evaluate.calls.length === 3, { what: 'three assessments' });
  // What is locked: the requirement, the feature, the tasks and their steps, and the Hotfix entry with its steps; each states the session that locks it and how its entry lies to it.
  const locks = new Map(sessions.locked().map((lock) => [lock.itemId, lock]));
  assert.deepEqual(
    [...locks.values()].map((lock) => code(lock.itemId)).sort(),
    ['FT01', 'HOTFIX1', 'HOTFIX1.1', 'HOTFIX1.2', 'REQ001', 'STEP1.1.1', 'STEP1.1.2', 'STEP1.2.1', 'TASK1.1', 'TASK1.2'],
  );
  assert.deepEqual(locks.get(item('TASK1.1').id), { itemId: item('TASK1.1').id, sessionId: first.id, stage: 'evaluating', status: 'running', relation: 'self' });
  assert.deepEqual([locks.get(item('FT01').id).relation, locks.get(item('REQ001').id).relation, locks.get(item('STEP1.1.1').id).relation, locks.get(item('TASK1.2').id).sessionId, locks.get(item('HOTFIX1.1').id).relation], ['ancestor', 'ancestor', 'descendant', second.id, 'descendant']);
  for (const name of ['TASK1.1', 'TASK1.2', 'HOTFIX1']) evaluate.release(name, { conclusion: 'do_not_execute' });
  await until(() => sessions.open().length === 0, { what: 'the end of every session' });
  assert.deepEqual(sessions.locked(), []);
  // A session about a step locks the task above it.
  const step = sessions.trigger({ action: 'review', code: 'STEP1.2.1' }).session;
  await until(() => row(step.id).stage === 'evaluating', { what: 'the assessment of the step' });
  assert.equal(sessions.trigger({ action: 'complete', code: 'TASK1.2' }).existing, 'descendant');
  assert.deepEqual(sessions.locked().map((lock) => code(lock.itemId)).sort(), ['FT01', 'REQ001', 'STEP1.2.1', 'TASK1.2']);
  evaluate.release('STEP1.2.1', { conclusion: 'do_not_execute' });
});

test('条目锁：cancelling a session frees its entry at once — a waiting one before any agent is asked, a running one with its work told to stop — and the next request starts a new session', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { sessions, row } = await setup(t, { hooks: { evaluate, evaluateTimeoutMs: 8000 }, agent: { evalConcurrency: 1 } });
  const assessing = sessions.trigger({ action: 'review', code: 'TASK1.1' }).session.id;
  const waiting = sessions.trigger({ action: 'review', code: 'TASK1.2' }).session.id;
  await until(() => row(assessing).stage === 'evaluating', { what: 'the assessment' });
  // A waiting session is cancelled at once, before any agent was asked.
  const cancelled = sessions.cancel(waiting);
  assert.deepEqual([cancelled.status, cancelled.stage, cancelled.outcome, typeof cancelled.detail.cancelled.at], ['ended', null, 'cancelled', 'string']);
  assert.deepEqual(codes(evaluate.calls), ['TASK1.1']);
  assert.throws(() => sessions.cancel(waiting), (error) => error.code === 'E_ENDED' && /已经结束/.test(error.message));
  assert.throws(() => sessions.cancel('no-such-session'), (error) => error.code === 'E_NO_SESSION' && /没有编号为 no-such-session 的会话/.test(error.message));
  // The entry of the cancelled session is free again.
  const again = sessions.trigger({ action: 'complete', code: 'TASK1.2' });
  assert.equal(again.existing, null);
  assert.notEqual(again.session.id, waiting);
  sessions.cancel(again.session.id);
  // A running session is cancelled as well: its work is told to stop, and nothing stays locked.
  const work = evaluate.calls[0];
  assert.equal(work.context.signal.aborted, false);
  assert.deepEqual([sessions.cancel(assessing).outcome, work.context.signal.aborted, sessions.locked().length], ['cancelled', true, 0]);
  // The place of the cancelled session is free for the next request once its work stopped.
  const next = sessions.trigger({ action: 'review', code: 'TASK1.1' }).session;
  assert.notEqual(next.id, assessing);
  await until(() => row(next.id).stage === 'evaluating', { what: 'the next assessment' });
  // The work that was told to stop changes nothing when it ends.
  await sleep(30);
  assert.deepEqual([row(assessing).detail.outcome, row(assessing).detail.stages.map((stage) => stage.stage)], ['cancelled', ['waiting', 'evaluating']]);
  evaluate.release('TASK1.1', { conclusion: 'do_not_execute' });
});

test('无需处理：when the turn of a session comes, the server says first whether the action is still worth an agent — an entry that has the status already, or that was deleted, ends the session without an assessment', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { sessions, row, run, task } = await setup(t, { hooks: { evaluate, evaluateTimeoutMs: 8000 }, agent: { evalConcurrency: 1 } });
  const blocker = sessions.trigger({ action: 'review', code: 'TASK2.1' }).session.id;
  await until(() => row(blocker).stage === 'evaluating', { what: 'the assessment' });
  const start = sessions.trigger({ action: 'start', code: 'TASK1.1' }).session.id;
  const gone = sessions.trigger({ action: 'review', code: 'STEP1.2.1' }).session.id;
  assert.equal(sessions.trigger({ action: 'review', code: 'STEP1.2.1' }).existing, 'same');
  // The entry is set in progress from the command line, and another one is taken out of its document, while both sessions wait.
  assert.equal((await run(['status', 'TASK1.1', 'doing'])).code, 0);
  // The step is taken out of the document of its task.
  writeFileSync(task('TASK1.2'), readFileSync(task('TASK1.2'), 'utf8').replace(/^- \[ \] \*\*STEP1\.2\.1\*\*[^\n]*\n(?:  - [^\n]*\n)*/m, ''));
  assert.equal((await run(['sync'])).code, 0);
  evaluate.release('TASK2.1', { conclusion: 'do_not_execute' });
  await until(() => row(start).status === 'ended' && row(gone).status === 'ended', { what: 'the two sessions' });
  for (const id of [start, gone]) {
    assert.deepEqual([row(id).detail.outcome, row(id).detail.stages.map((stage) => stage.stage), sessions.get(id).attention], ['unnecessary', ['waiting'], false]);
  }
  assert.deepEqual([row(start).detail.unnecessary.because, row(gone).detail.unnecessary.because], ['satisfied', 'deleted']);
  // No agent was asked for either.
  assert.deepEqual(codes(evaluate.calls), ['TASK2.1']);
});

test('提交之前重新核对：an entry that changed between the assessment and the commit is assessed once more before anything is written', { skip: NEEDS_SQLITE }, async (t) => {
  const commit = gate();
  const assessed = [];
  const { sessions, row, run, stages } = await setup(t, {
    hooks: {
      evaluate: async (session) => (assessed.push(session.code), { conclusion: 'execute' }),
      commit,
      verify: async () => ({ ok: true }),
    },
  });
  const first = sessions.trigger({ action: 'complete', code: 'TASK1.1' }).session.id;
  await until(() => commit.calls.length === 1, { what: 'the first commit' });
  const second = sessions.trigger({ action: 'complete', code: 'TASK2.1' }).session.id;
  // The second session was assessed and waits for the commit, which goes one at a time.
  await until(() => row(second).stage === 'committing', { what: 'the second session at its commit' });
  assert.deepEqual(assessed, ['TASK1.1', 'TASK2.1']);
  const before = row(second).detail.snapshot;
  // The entry changes from the command line meanwhile.
  assert.equal((await run(['estimate', 'TASK2.1', '--agent', '3', '--human', '0'])).code, 0);
  commit.release('TASK1.1', { written: ['TASK1.1'] });
  await until(() => row(first).status === 'ended' && commit.calls.length === 2, { what: 'the first session and the second commit' });
  commit.release('TASK2.1', { written: ['TASK2.1'] });
  await until(() => row(first).status === 'ended' && row(second).status === 'ended', { what: 'the end of both sessions' });
  assert.deepEqual([row(first).detail.outcome, row(second).detail.outcome], ['success', 'success']);
  assert.deepEqual(assessed, ['TASK1.1', 'TASK2.1', 'TASK2.1']);
  assert.deepEqual(stages(second), ['waiting', 'evaluating', 'committing', 'waiting', 'evaluating', 'committing', 'verifying']);
  // The entry changed in its document between the assessment and the commit: the time of its last modification moved.
  const later = (snapshot) => snapshot.modifiedAt > before.modifiedAt;
  assert.deepEqual([row(second).detail.reevaluations, row(second).detail.recheck.before.modifiedAt, later(row(second).detail.recheck.now)], [1, before.modifiedAt, true]);
  // The commit came after the second assessment, with what the entry was then.
  assert.deepEqual(codes(commit.calls), ['TASK1.1', 'TASK2.1']);
  assert.equal(later(row(second).detail.snapshot), true);
});

test('状态已变化：an entry that changed again after the second assessment ends the session as changed, and nothing is written', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const commit = gate();
  const { sessions, row, run, stages } = await setup(t, { hooks: { evaluate, commit, verify: async () => ({ ok: true }) } });
  const first = sessions.trigger({ action: 'complete', code: 'TASK1.1' }).session.id;
  await until(() => evaluate.calls.length === 1, { what: 'the first assessment' });
  evaluate.release('TASK1.1');
  await until(() => commit.calls.length === 1, { what: 'the first commit' });
  const second = sessions.trigger({ action: 'complete', code: 'TASK2.1' }).session.id;
  await until(() => row(second).stage === 'evaluating', { what: 'the second assessment' });
  const before = row(second).detail.snapshot;
  evaluate.release('TASK2.1');
  await until(() => row(second).stage === 'committing', { what: 'the second session at its commit' });
  assert.equal((await run(['estimate', 'TASK2.1', '--agent', '3', '--human', '0'])).code, 0);
  commit.release('TASK1.1', { written: ['TASK1.1'] });
  // The entry changed since the assessment: the session goes back to the queue and is assessed once more.
  await until(() => row(second).detail.reevaluations === 1 && row(second).stage === 'evaluating', { what: 'the second assessment of the second session' });
  assert.equal(evaluate.calls.filter((call) => call.session.code === 'TASK2.1').length, 2);
  assert.equal((await run(['estimate', 'TASK2.1', '--agent', '4', '--human', '0'])).code, 0);
  evaluate.release('TASK2.1');
  await until(() => row(second).status === 'ended', { what: 'the end of the second session' });
  assert.deepEqual([row(second).detail.outcome, sessions.get(second).attention], ['changed', false]);
  assert.deepEqual([row(second).detail.recheck.before.modifiedAt > before.modifiedAt, row(second).detail.recheck.now.modifiedAt > row(second).detail.recheck.before.modifiedAt], [true, true]);
  assert.deepEqual(stages(second), ['waiting', 'evaluating', 'committing', 'waiting', 'evaluating', 'committing']);
  // Nothing was written for the second session; the first was committed and verified.
  assert.deepEqual(codes(commit.calls), ['TASK1.1']);
  assert.equal(row(first).detail.outcome, 'success');
});

test('提交之前重新核对：a session a person carried through with a reason is assessed once more when the document of its entry changed meanwhile — a step of the same task was committed first —, and goes on to the commit although the agent still advises against it: the decision of the person stands, with the reason', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const commit = gate();
  const { sessions, row, stages, task } = await setup(t, { hooks: { evaluate, commit, verify: async () => ({ ok: true }) } });
  const first = sessions.trigger({ action: 'complete', code: 'TASK1.1' }).session.id;
  await until(() => evaluate.calls.length === 1, { what: 'the first assessment' });
  evaluate.release('TASK1.1');
  await until(() => commit.calls.length === 1, { what: 'the first commit' });
  // The session on the sibling of the same document is refused by the agent; a person carries it through with a reason, and it waits for the commit, which goes one at a time.
  const second = sessions.trigger({ action: 'complete', code: 'TASK1.2' }).session.id;
  await until(() => row(second).stage === 'evaluating', { what: 'the second assessment' });
  evaluate.release('TASK1.2', { conclusion: 'do_not_execute', reason: 'a step is open' });
  await until(() => row(second).status === 'ended', { what: 'the refusal of the second session' });
  assert.equal(row(second).detail.outcome, 'rejected');
  sessions.force(second, { reason: 'the step was verified by hand (DECISION1)' });
  await until(() => row(second).stage === 'committing', { what: 'the second session at its commit' });
  // Meanwhile the document of the entry changes — as it does when a step of the same task was committed first — without the entry itself changing.
  const later = new Date(Date.now() + 2000);
  utimesSync(task('TASK1.2'), later, later);
  commit.release('TASK1.1', { written: ['TASK1.1'] });
  // The entry is compared with what it was when it was assessed: the document changed, so the session is assessed once more.
  await until(() => row(second).detail.reevaluations === 1 && row(second).stage === 'evaluating', { what: 'the second assessment of the carried-through session' });
  evaluate.release('TASK1.2', { conclusion: 'do_not_execute', reason: 'a step is open' });
  // The agent still advises against it; the person decided otherwise, and the commit follows with the reason.
  await until(() => commit.calls.length === 2, { what: 'the commit of the carried-through session' });
  assert.equal(row(second).stage, 'committing');
  assert.deepEqual(row(second).detail.decision, { by: 'human', decision: 'force', reason: 'the step was verified by hand (DECISION1)', at: row(second).detail.decision.at });
  commit.release('TASK1.2', { written: ['TASK1.2'] });
  await until(() => row(second).status === 'ended', { what: 'the end of the second session' });
  assert.equal(row(second).detail.outcome, 'success');
  assert.equal(sessions.get(second).attention, false);
  assert.deepEqual(stages(second), ['waiting', 'evaluating', 'committing', 'waiting', 'evaluating', 'committing', 'verifying']);
  assert.deepEqual(codes(commit.calls), ['TASK1.1', 'TASK1.2']);
});

test('批次：sessions triggered with one batch state it, and the batch is cancelled at once', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { sessions, row, code } = await setup(t, { hooks: { evaluate, evaluateTimeoutMs: 8000 }, agent: { evalConcurrency: 1 } });
  const batch = ['TASK1.1', 'TASK1.2', 'HOTFIX1'].map((name) => sessions.trigger({ action: 'review', code: name, batch: 'b-7' }).session.id);
  const alone = sessions.trigger({ action: 'review', code: 'TASK2.1' }).session.id;
  await until(() => row(batch[0]).stage === 'evaluating', { what: 'the assessment' });
  assert.deepEqual(batch.map((id) => [row(id).batch_id, row(id).detail.request.batch, sessions.get(id).batchId]), [['b-7', 'b-7', 'b-7'], ['b-7', 'b-7', 'b-7'], ['b-7', 'b-7', 'b-7']]);
  assert.deepEqual([row(alone).batch_id, row(alone).detail.request.batch], [null, null]);
  const result = sessions.cancelBatch('b-7');
  assert.deepEqual([result.cancelled.map((session) => session.id), result.kept], [batch, []]);
  assert.deepEqual(batch.map((id) => row(id).detail.outcome), ['cancelled', 'cancelled', 'cancelled']);
  // Nothing of the batch stays locked; the session outside the batch is not touched and takes the place that came free.
  await until(() => row(alone).status === 'running', { what: 'the session outside the batch' });
  assert.deepEqual(sessions.locked().map((lock) => code(lock.itemId)).sort(), ['FT02', 'REQ001', 'STEP2.1.1', 'STEP2.1.2', 'TASK2.1']);
  assert.deepEqual(sessions.cancelBatch('none'), { cancelled: [], kept: [] });
  evaluate.release('TASK2.1', { conclusion: 'do_not_execute' });
});

test('结论：the conclusion of the agent decides — carried out and verified, refused with the reason and the suggestion, left to a person, not readable, not reached, or an agent that failed', { skip: NEEDS_SQLITE }, async (t) => {
  const committed = [];
  const answers = {
    'TASK1.1': { conclusion: 'execute' },
    'TASK1.2': { conclusion: 'do_not_execute', reason: '上游 TASK1.1 未完成', suggestion: '先完成 TASK1.1' },
    HOTFIX1: { conclusion: 'needs_human', reason: 'STEP1.1.1 未勾选' },
    'TASK2.1': { text: '我无法给出结论。' },
    'TASK2.2': { outcome: 'timeout', message: '没有进展' },
  };
  const { sessions, row, stages } = await setup(t, {
    hooks: {
      evaluate: async (session) => {
        if (session.code === 'STEP1.2.1') throw new Error('the agent process ended before it answered');
        return answers[session.code];
      },
      commit: async (session) => (committed.push(session.code), { written: [session.code] }),
      verify: async () => ({ ok: true }),
    },
  });
  const ids = Object.fromEntries(Object.keys(answers).map((name) => [name, sessions.trigger({ action: name === 'HOTFIX1' ? 'review' : 'complete', code: name }).session.id]));
  await until(() => Object.values(ids).every((id) => row(id).status === 'ended' || row(id).stage === 'confirming'), { what: 'every session' });
  const outcomeOf = (name) => row(ids[name]).detail.outcome;
  assert.deepEqual(Object.fromEntries(Object.keys(answers).map((name) => [name, outcomeOf(name)])), { 'TASK1.1': 'success', 'TASK1.2': 'rejected', HOTFIX1: null, 'TASK2.1': 'failed', 'TASK2.2': 'timeout' });
  // Carried out: the commit and the verification came.
  assert.deepEqual([committed, stages(ids['TASK1.1']), row(ids['TASK1.1']).detail.checks], [['TASK1.1'], ['waiting', 'evaluating', 'committing', 'verifying'], { ok: true }]);
  // Refused: the reason and the suggestion are kept, nothing was written, and the person has to decide what to do.
  const { at, ...finding } = row(ids['TASK1.2']).detail.conclusion;
  assert.deepEqual([finding, typeof at, stages(ids['TASK1.2']), sessions.get(ids['TASK1.2']).attention], [{ conclusion: 'do_not_execute', reason: '上游 TASK1.1 未完成', suggestion: '先完成 TASK1.1', proposal: null }, 'string', ['waiting', 'evaluating'], true]);
  // Left to a person: the session waits for them, and it needs them.
  assert.deepEqual([row(ids.HOTFIX1).stage, sessions.get(ids.HOTFIX1).attention, stages(ids.HOTFIX1)], ['confirming', true, ['waiting', 'evaluating', 'confirming']]);
  // Not readable, not reached: failures and timeouts write nothing and do not need a person.
  assert.deepEqual(
    [row(ids['TASK2.1']).detail.failure, row(ids['TASK2.2']).detail.failure, sessions.get(ids['TASK2.1']).attention, sessions.get(ids['TASK2.2']).attention],
    [{ kind: 'conclusion', message: 'the agent returned no conclusion that can be read', text: '我无法给出结论。' }, { kind: 'agent', message: '没有进展' }, false, false],
  );
  assert.deepEqual(committed, ['TASK1.1']);
  // An agent that fails before it answers ends the session as failed, with what it said.
  const broken = sessions.trigger({ action: 'review', code: 'STEP1.2.1' }).session.id;
  await until(() => row(broken).status === 'ended', { what: 'the failed assessment' });
  assert.deepEqual([row(broken).detail.outcome, row(broken).detail.failure], ['failed', { kind: 'agent', message: 'the agent process ended before it answered' }]);
});

test('确认：a session that waits for a person is carried out when they confirm it, with what they selected, and ends as cancelled when they drop it', { skip: NEEDS_SQLITE }, async (t) => {
  const committed = [];
  const evaluate = gate();
  const { sessions, row } = await setup(t, {
    hooks: {
      evaluate,
      commit: async (session, { signal }) => (committed.push([session.code, signal.aborted]), { written: [session.code] }),
      verify: async () => ({ ok: true }),
    },
  });
  /** Triggers a session, lets its assessment answer `answer` and waits until it waits for a person or ended. */
  const ask = async (name, action, answer) => {
    const id = sessions.trigger({ action, code: name }).session.id;
    await until(() => row(id).stage === 'evaluating', { what: `the assessment of ${name}` });
    evaluate.release(name, answer);
    await until(() => ['confirming', 'ended'].includes(row(id).stage), { what: `${name} to wait or to end` });
    return id;
  };
  // A conclusion a person has to decide about, confirmed without anything else.
  const plain = await ask('TASK1.1', 'complete', { conclusion: 'needs_human', reason: 'STEP1.1.1 未勾选' });
  const confirmed = sessions.confirm(plain, { decision: 'execute' });
  const { at, ...answer } = confirmed.detail.decision;
  assert.deepEqual([confirmed.status, confirmed.stage, typeof at, answer], ['running', 'committing', 'string', { by: 'human', decision: 'execute', items: null, reason: null }]);
  await until(() => row(plain).status === 'ended', { what: 'the confirmed session' });
  assert.deepEqual([row(plain).detail.outcome, row(plain).detail.stages.map((stage) => stage.stage)], ['success', ['waiting', 'evaluating', 'confirming', 'committing', 'verifying']]);
  // A proposal, confirmed with the parts the person selected and a reason.
  const proposal = await ask('TASK1.2', 'review', { conclusion: 'execute', proposal: [{ code: 'TASK1.1', status: 'done' }, { code: 'TASK1.2', status: 'done' }] });
  assert.equal(row(proposal).detail.conclusion.proposal.length, 2);
  sessions.confirm(proposal, { decision: 'execute', items: [1], reason: '第一项还不成立' });
  await until(() => row(proposal).status === 'ended', { what: 'the confirmed proposal' });
  assert.deepEqual([row(proposal).detail.outcome, row(proposal).detail.decision.items, row(proposal).detail.decision.reason], ['success', [1], '第一项还不成立']);
  // Dropped.
  const dropped = await ask('HOTFIX1', 'review', { conclusion: 'needs_human' });
  const gone = sessions.confirm(dropped, { decision: 'drop' });
  assert.deepEqual([gone.status, gone.outcome, gone.detail.decision.decision], ['ended', 'cancelled', 'drop']);
  assert.deepEqual(committed, [['TASK1.1', false], ['TASK1.2', false]]);
  // What cannot be answered.
  assert.throws(() => sessions.confirm(plain, { decision: 'execute' }), (error) => error.code === 'E_ENDED');
  assert.throws(() => sessions.confirm('no-such-session', { decision: 'execute' }), (error) => error.code === 'E_NO_SESSION');
  const assessing = sessions.trigger({ action: 'review', code: 'TASK2.1' }).session.id;
  await until(() => row(assessing).stage === 'evaluating', { what: 'the assessment' });
  assert.throws(() => sessions.confirm(assessing, { decision: 'execute' }), (error) => error.code === 'E_NOT_CONFIRMING' && /不在等待确认/.test(error.message));
  const pending = await ask('TASK2.2', 'review', { conclusion: 'needs_human' });
  assert.throws(() => sessions.confirm(pending, { decision: 'later' }), (error) => error.code === 'E_DECISION' && error.exitCode === 2);
  assert.equal(row(pending).stage, 'confirming');
  sessions.cancel(assessing);
  sessions.cancel(pending);
  assert.equal(sessions.locked().length, 0);
});

test('超时：an assessment whose hook does not answer in time ends the session as timed out, its work is told to stop and its place is free', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = silent();
  const { sessions, row } = await setup(t, { hooks: { evaluate, evaluateTimeoutMs: 80 }, agent: { evalConcurrency: 1 } });
  const first = sessions.trigger({ action: 'review', code: 'TASK1.1' }).session.id;
  const second = sessions.trigger({ action: 'review', code: 'TASK1.2' }).session.id;
  await until(() => row(first).status === 'ended', { what: 'the first session' });
  assert.deepEqual([row(first).detail.outcome, row(first).detail.failure, evaluate.seen[0].signal.aborted], ['timeout', { kind: 'agent', message: 'the work of the session did not answer in time' }, true]);
  // The place came free and the next session took it — and ran out of time as well.
  await until(() => row(second).status === 'ended', { what: 'the second session' });
  assert.deepEqual([row(second).detail.outcome, evaluate.seen.length, sessions.locked().length], ['timeout', 2, 0]);
});

test('校验与拒绝：a verification that does not pass ends the session as failed and needs a person; a commit the command layer refuses ends it as refused', { skip: NEEDS_SQLITE }, async (t) => {
  const { sessions, row } = await setup(t, {
    hooks: {
      evaluate: async () => ({ conclusion: 'execute' }),
      commit: async (session) => {
        if (session.code === 'TASK1.2') throw Object.assign(new Error('TASK1.2 不能设为 ✅ 已完成：它下面的条目还没有全部完成'), { sessionOutcome: 'rejected' });
        return { written: [session.code] };
      },
      verify: async (session) => (session.code === 'TASK1.1' ? { ok: false, results: [{ check: 'status', ok: false, message: 'TASK1.1 is ⬜ 待开始, not ✅ 已完成' }] } : { ok: true }),
    },
  });
  const unchecked = sessions.trigger({ action: 'complete', code: 'TASK1.1' }).session.id;
  const refused = sessions.trigger({ action: 'complete', code: 'TASK1.2' }).session.id;
  await until(() => row(unchecked).status === 'ended' && row(refused).status === 'ended', { what: 'both sessions' });
  assert.deepEqual([row(unchecked).detail.outcome, row(unchecked).detail.failure, row(unchecked).detail.checks.ok, sessions.get(unchecked).attention], ['failed', { kind: 'verification', message: 'the verification after the commit did not pass' }, false, true]);
  assert.deepEqual([row(unchecked).detail.stages.map((stage) => stage.stage), row(unchecked).detail.commit], [['waiting', 'evaluating', 'committing', 'verifying'], { written: ['TASK1.1'] }]);
  assert.deepEqual([row(refused).detail.outcome, row(refused).detail.failure.kind, sessions.get(refused).attention, row(refused).detail.stages.map((stage) => stage.stage)], ['rejected', 'commit', true, ['waiting', 'evaluating', 'committing']]);
});

test('停止：stopping the sessions tells the work of every session that runs to stop and starts nothing more; the sessions stay as they are for the next start of the board', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { sessions, row } = await setup(t, { hooks: { evaluate, evaluateTimeoutMs: 8000 }, agent: { evalConcurrency: 1 } });
  const assessing = sessions.trigger({ action: 'review', code: 'TASK1.1' }).session.id;
  const waiting = sessions.trigger({ action: 'review', code: 'TASK1.2' }).session.id;
  await until(() => row(assessing).stage === 'evaluating', { what: 'the assessment' });
  sessions.stop();
  assert.equal(evaluate.calls[0].context.signal.aborted, true);
  assert.throws(() => sessions.trigger({ action: 'review', code: 'HOTFIX1' }), (error) => error.code === 'E_STOPPING');
  // The work ends after the stop: nothing is written any more.
  evaluate.release('TASK1.1');
  await sleep(30);
  assert.deepEqual([row(assessing).status, row(assessing).stage, row(waiting).status], ['running', 'evaluating', 'queued']);
  assert.equal(sessions.open().length, 2);
});

test('触发：a request that names no action, lacks what the action needs, names a requirement or names no entry is refused, and nothing is recorded', { skip: NEEDS_SQLITE }, async (t) => {
  const { sessions, row } = await setup(t);
  const refused = (request, code, exitCode = 2) => assert.throws(() => sessions.trigger(request), (error) => error.name === 'SessionError' && error.code === code && error.exitCode === exitCode);
  refused({ action: 'fly', code: 'TASK1.1' }, 'E_ACTION');
  refused({ code: 'TASK1.1' }, 'E_ACTION');
  refused({ action: 'review' }, 'E_INPUT');
  refused({ action: 'review', code: '   ' }, 'E_INPUT');
  // Blocking needs a reason; a note stands in for it.
  refused({ action: 'block', code: 'TASK1.1' }, 'E_INPUT');
  refused({ action: 'review', code: 'REQ001' }, 'E_INPUT');
  refused({ action: 'review', code: 'TASK9.9' }, 'E_NO_ENTRY', 1);
  assert.deepEqual([sessions.open().length, sessions.locked().length], [0, 0]);
  const blocked = sessions.trigger({ action: 'block', code: 'TASK1.1', note: '等待接口就绪' });
  assert.deepEqual([blocked.existing, blocked.session.group, blocked.session.detail.request], [null, 'status', { action: 'block', code: 'TASK1.1', note: '等待接口就绪', reason: null, batch: null }]);
  // Without hooks for the work, the session ends as failed and says so.
  await until(() => row(blocked.session.id).status === 'ended', { what: 'the end of the session' });
  assert.deepEqual([row(blocked.session.id).detail.outcome, row(blocked.session.id).detail.failure], ['failed', { kind: 'the assessment', message: 'the assessment is not connected to an agent in this version of the board' }]);
  const { session: execution } = sessions.trigger({ action: 'execute', code: 'TASK1.1' });
  await until(() => row(execution.id).status === 'ended', { what: 'the end of the execution' });
  assert.deepEqual([row(execution.id).detail.failure.kind, OUTCOMES.includes(row(execution.id).detail.outcome)], ['the execution', true]);
});

test('写入：a session is put into the store as a script does it — one that ended states how and when, and one that has not ended states no outcome', { skip: NEEDS_SQLITE }, async (t) => {
  const { workspace, item } = await setup(t);
  const at = '2026-12-22T01:00:00.000Z';
  const success = recordSession(workspace.db, { itemId: item('TASK1.1').id, action: 'complete', status: 'ended', startedAt: at, endedAt: at, batchId: 'b-1', detail: { outcome: 'success', stages: [{ stage: 'waiting', at }] } });
  assert.deepEqual([success.status, success.stage, success.ended_at, success.batch_id, success.detail.outcome, typeof success.detail], ['ended', null, at, 'b-1', 'success', 'object']);
  const open = recordSession(workspace.db, { itemId: item('TASK1.2').id, action: 'review', detail: { stages: [] } });
  assert.deepEqual([open.status, open.stage, open.ended_at, open.detail.outcome, open.agent_session_id], ['queued', 'waiting', null, null, null]);
  assert.throws(() => recordSession(workspace.db, { itemId: item('HOTFIX1').id, action: 'review', status: 'ended' }), /a session that ended states how it ended/);
  assert.throws(() => recordSession(workspace.db, { itemId: item('HOTFIX1').id, action: 'review', detail: { outcome: 'success' } }), /a session that has not ended states no outcome/);
  assert.throws(() => recordSession(workspace.db, { itemId: item('HOTFIX1').id, action: 'review', status: 'paused' }), /unknown status of a session/);
  assert.throws(() => recordSession(workspace.db, { itemId: item('HOTFIX1').id, action: 'review', status: 'running', stage: 'paused' }), /unknown stage of a session/);
});

test('已中断：what the start of the board finds — a session that waited and one that ran — ends as interrupted with the verification of its entry; nothing is carried on and the entries are free', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { workspace, sessions, row, task, item } = await setup(t, { hooks: { evaluate, evaluateTimeoutMs: 8000 }, agent: { evalConcurrency: 1 } });
  // With one place of assessment, the first request runs and the second waits.
  const assessing = sessions.trigger({ action: 'review', code: 'TASK1.1' }).session.id;
  const waiting = sessions.trigger({ action: 'review', code: 'TASK1.2' }).session.id;
  await until(() => row(assessing).stage === 'evaluating', { what: 'the assessment' });
  assert.equal(row(waiting).status, 'queued');
  // The board stops: the sessions stay as the store holds them.
  sessions.stop();
  assert.deepEqual([row(waiting).status, row(assessing).status], ['queued', 'running']);
  // The next start records both as interrupted — the earliest first —, with the stage they were in and the verification of their entries.
  const ended = interruptSessions(workspace);
  assert.deepEqual(ended.map((session) => [session.id, session.status, session.stage, session.detail.outcome, session.ended_at !== null]), [[assessing, 'ended', null, 'interrupted', true], [waiting, 'ended', null, 'interrupted', true]]);
  for (const [id, stage] of [[waiting, 'waiting'], [assessing, 'evaluating']]) {
    const { at, stage: found, verification } = row(id).detail.interrupted;
    assert.deepEqual([typeof at, found, verification.entry, verification.check.ok, verification.check.lines.at(-1)], ['string', stage, { consistent: true, how: 'none', status: 'todo' }, true, '没有发现问题。']);
  }
  // Nothing is carried on by the next start: it holds no session, nothing is locked, and the entries take a new request.
  const next = createSessions(workspace, { evaluate: async () => ({ conclusion: 'do_not_execute' }) });
  t.after(() => next.stop());
  await sleep(50);
  assert.deepEqual([next.open().length, next.locked().length], [0, 0]);
  const again = next.trigger({ action: 'review', code: 'TASK1.1' });
  assert.equal(again.existing, null);
  await until(() => next.get(again.session.id).status === 'ended', { what: 'the end of the new session' });
  assert.equal(next.get(again.session.id).outcome, 'rejected');
  // What the verification finds when the document and the index disagree: the entry — the document states what counts —, while `check` reports no problem: the next run of sync takes the status of the document.
  writeFileSync(task('TASK1.2'), updateDocument(readFileSync(task('TASK1.2'), 'utf8'), { status: 'done' }));
  changeRow(workspace.db, 'item', item('TASK1.2').id, { status: 'doing' });
  const left = recordSession(workspace.db, { itemId: item('TASK1.2').id, action: 'complete', status: 'running', stage: 'committing', detail: {} });
  const [found] = interruptSessions(workspace);
  assert.deepEqual([found.id, found.detail.interrupted.stage, found.detail.interrupted.verification.entry, found.detail.interrupted.verification.check.ok, found.detail.interrupted.verification.check.lines.at(-1)], [left.id, 'committing', { consistent: false, how: 'document', document: 'done', store: 'doing' }, true, '没有发现问题。']);
  // Nothing is left to find.
  assert.deepEqual(interruptSessions(workspace), []);
});

test('活动状态：an entry with no open work session is idle; with one it is active while a session of the board executes it or a command touched it within fifteen minutes, working until two hours without activity, and stale from then on — and only the commands of the execution touch it', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t);
  const { workspace, run } = made;
  const db = workspace.db;
  const task = () => db.prepare("SELECT * FROM item WHERE code = 'TASK1.1' AND deleted_at IS NULL").get();
  const minute = 60 * 1000;
  const now = Date.now();
  const at = (ms) => new Date(ms).toISOString();
  // No open work session: the entry is idle, whatever its status, and the page shows it by its status alone.
  assert.deepEqual(activityOf(db, task(), { at: at(now) }), { activity: 'idle', lastActivityAt: null, startedAt: null, actor: null, running: false });
  // A work session opened by an agent of the command line an hour ago and touched five minutes ago: active, with the time of the last activity, the beginning of the session and who works.
  openWork(db, task(), { at: at(now - 60 * minute), actor: 'agent', source: 'cli' });
  touchActivity(db, task(), { at: at(now - 5 * minute) });
  assert.deepEqual(activityOf(db, task(), { at: at(now) }), { activity: 'active', lastActivityAt: at(now - 5 * minute), startedAt: at(now - 60 * minute), actor: 'agent', running: false });
  // Fifteen minutes after the last activity the entry is still active; beyond that it is working — the session is open and nothing happens, for less than two hours.
  assert.equal(activityOf(db, task(), { at: at(now - 5 * minute + ACTIVE_WINDOW_MS) }).activity, 'active');
  assert.equal(activityOf(db, task(), { at: at(now - 5 * minute + ACTIVE_WINDOW_MS + 1000) }).activity, 'working');
  // Two hours without activity make it stale; a stale entry is never working (Plan decision 64 ①).
  assert.equal(activityOf(db, task(), { at: at(now - 5 * minute + STALE_AFTER_MS) }).activity, 'stale');
  assert.equal(activityOf(db, task(), { at: at(now + 3 * 60 * minute) }).activity, 'stale');
  // A session of the board executing the entry keeps it active however long nothing happened, and says that it runs.
  assert.deepEqual(activityOf(db, task(), { at: at(now + 3 * 60 * minute), running: true }), { activity: 'active', lastActivityAt: at(now - 5 * minute), startedAt: at(now - 60 * minute), actor: 'agent', running: true });
  // The commands of the execution touch the entry: an estimate moves the time of the last activity.
  const before = activityOf(db, task(), { at: at(now) }).lastActivityAt;
  assert.equal((await run(['estimate', 'TASK1.1', '--agent', '1', '--human', '1'])).code, 0);
  const touched = activityOf(db, task(), { at: at(now + 10 * minute) });
  assert.deepEqual([touched.lastActivityAt !== before, Date.parse(touched.lastActivityAt) > now], [true, true]);
  // The commands that only arrange do not: a review passed for a person, a dependency and a registered file leave the time as it is — otherwise an entry a person confirmed would look active.
  assert.equal((await run(['review', 'passed', 'TASK1.1'])).code, 0);
  assert.equal((await run(['dep', 'add', 'TASK1.1', 'depends_on', 'TASK1.2'])).code, 0);
  mkdirSync(join(made.suite, 'artifacts', 'TASK1.1'), { recursive: true });
  writeFileSync(join(made.suite, 'artifacts', 'TASK1.1', 'report.md'), '# 报告\n');
  const attached = await run(['attach', 'TASK1.1', '.asdm/workspace/backlogs/REQ001/artifacts/TASK1.1/report.md']);
  assert.equal(attached.code, 0, `${attached.stdout}\n${attached.stderr}`);
  assert.equal(activityOf(db, task(), { at: at(now + 10 * minute) }).lastActivityAt, touched.lastActivityAt);
});
