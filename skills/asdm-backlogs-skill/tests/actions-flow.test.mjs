// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The status actions from the click to the verification, with the fake agent of the tests in the place of the command line: the fast lane of the board, the assessment by an agent process that only reads, the commit through the command layer with who brings the change about and the session it belongs to, the verification of the validation layer, the conclusions of the agent in their kinds, the comparison of the entry before the commit, and the three ways out of a session that was rejected.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { startBoard } from '../scripts/lib/board/server.mjs';
import { setStatusOf } from '../scripts/lib/cli-status.mjs';
import { statusWork } from '../scripts/lib/sessions.mjs';
import { AGENT_DEFAULTS, openWorkspace } from '../scripts/lib/workspace.mjs';
import { parseDocument } from '../scripts/lib/frontmatter.mjs';
import { AGENT_OF_TESTS, call, makeWorkspace, NEEDS_SQLITE, reconfirm, writeFeatureDoc } from './helpers.mjs';

const FAKE = fileURLToPath(new URL('./fake-agent.mjs', import.meta.url));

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The documents of the tasks of the sample feature, as `writeFeatureDoc` writes them beside the overview.
const TASK_DOCUMENTS = { 'TASK1.1': 'TASK1.1-build-page.md', 'TASK1.2': 'TASK1.2-integrate.md' };
const statusIn = (suite, code) => parseDocument(readFileSync(join(suite, 'FT01', TASK_DOCUMENTS[code]), 'utf8')).data.status;

/** Waits until `predicate` holds, for as long as `limit`; a wait that runs out fails the test. */
async function until(predicate, what, limit = 8000) {
  const end = Date.now() + limit;
  while (!predicate()) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

/** An assessment that waits until the test lets it go with `release`; every call is listed, and a call whose work is told to stop ends. */
function gate() {
  const waiting = [];
  const hook = (session, context) => {
    const calls = (hook.calls ??= []);
    calls.push({ session, context });
    return new Promise((resolve, reject) => {
      const entry = { session, resolve };
      context?.signal?.addEventListener('abort', () => {
        const index = waiting.indexOf(entry);
        if (index >= 0) waiting.splice(index, 1);
        reject(context.signal.reason ?? new Error('the work was told to stop'));
      });
      waiting.push(entry);
    });
  };
  hook.release = (answer = { conclusion: 'execute' }) => {
    assert.ok(waiting.length > 0, 'no assessment waits');
    const [entry] = waiting.splice(0, 1);
    entry.resolve(typeof answer === 'function' ? answer(entry.session) : answer);
  };
  return hook;
}

/** The answer of the fake agent as a conclusion a person has to decide about, with the steps it proposes to check. */
const needsHuman = (...codes) => ({ text: `\`\`\`json\n{"conclusion":"needs_human","reason":"有通过的实测记录却没有勾选的步骤","suggestion":"确认后勾选并完成","proposal":${JSON.stringify(codes.map((code) => ({ code, status: 'done' })))}}\n\`\`\`` });

/**
 * A workspace in a temporary directory — a requirement with a feature of two
 * tasks, the management area a Git repository with the baseline committed —
 * and its board on a free port, with the fake agent as the command line of
 * the settings. `turns` is the script the fake agent answers by — one process
 * is started for each assessment, so every assessment gets the first turn —,
 * `hooks` what a test puts in the place of the work of the sessions, and
 * `dependencies` pairs of codes to link before the board starts. The board,
 * the store and the directory close and go away when the test ends, in that
 * order.
 */
async function setup(t, { turns = [{ text: '{"conclusion":"execute"}' }], hooks = {}, dependencies = [], agent = {} } = {}) {
  const made = makeWorkspace();
  const held = {};
  t.after(async () => {
    await held.board?.close();
    held.workspace?.close();
    made.remove();
  });
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await call(made.root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  const suite = join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  const feature = join(suite, 'FT01', 'REQ001-FT01-login.md');
  writeFeatureDoc(feature, FEATURE);
  assert.equal((await call(made.root, ['sync'])).code, 0);
  // A dependency is plan content: the document of the entry is confirmed again, as a person would confirm it after the change.
  for (const [code, other] of dependencies) {
    assert.equal((await call(made.root, ['dep', 'add', code, 'depends_on', other])).code, 0);
    assert.equal(await reconfirm({ root: made.root, store: join(made.root, '.asdm', 'workspace', '.data', 'backlogs.db') }, 'REQ001', code), 1);
  }
  const area = join(made.root, '.asdm');
  execFileSync('git', ['-C', area, 'init', '-q']);
  execFileSync('git', ['-C', area, 'add', '-A']);
  execFileSync('git', ['-C', area, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'baseline']);
  const report = join(made.root, 'fake-report.json');
  const workspace = openWorkspace({ cwd: made.root });
  Object.assign(held, { workspace });
  // The fake agent is the command line of the settings; its script comes with the environment the board hands the process.
  workspace.settings = { ...workspace.settings, agent: { command: process.execPath, args: [FAKE], ...agent } };
  const work = statusWork(workspace, { env: { ...process.env, FAKE_TURNS: JSON.stringify(turns), FAKE_REPORT: report } });
  const board = await startBoard(workspace, { port: 0, openDocument: async () => true, agentCheck: AGENT_OF_TESTS, sessionHooks: { ...work, ...hooks } });
  held.board = board;
  const db = workspace.db;
  const item = (code) => ({ ...db.prepare('SELECT * FROM item WHERE code = ? AND deleted_at IS NULL').get(code) });
  return {
    root: made.root,
    workspace,
    board,
    feature,
    suite,
    /** The document of a task of the sample feature. */
    task: (code) => join(suite, 'FT01', TASK_DOCUMENTS[code]),
    report: () => (existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null),
    read: (file) => readFileSync(file, 'utf8'),
    item,
    events: (code) => db.prepare('SELECT * FROM event WHERE item_id = ? ORDER BY at, rowid').all(item(code).id).map((row) => ({ ...row })),
    work: (code) => db.prepare('SELECT * FROM work_log WHERE item_id = ?').all(item(code).id).map((row) => ({ ...row })),
    /** A call of the interface of the board. */
    call: (path, { method = 'GET', body } = {}) =>
      fetch(`http://127.0.0.1:${board.port}${path}`, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) }).then(async (response) => ({ status: response.status, json: await response.json() })),
    session: (id) => board.sessions.get(id),
  };
}

/** Triggers an action; the session it starts, once it ended. */
async function run(made, body) {
  const result = await made.call('/api/actions', { method: 'POST', body });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.equal(result.json.session?.status, 'queued', JSON.stringify(result.json));
  await until(() => made.session(result.json.session.id).status === 'ended' || made.session(result.json.session.id).stage === 'confirming', `the session on ${body.code}`);
  return made.session(result.json.session.id);
}

const post = (made, path, body) => made.call(path, { method: 'POST', body });

test('快速通道：POST /api/actions carries a status action out at once when the board can — no session is recorded —, hands it to an agent otherwise, and refuses what a rule of the command refuses', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { dependencies: [['TASK1.2', 'TASK1.1']] });
  const { board, events, work } = made;
  // Starting an entry of the next ones, pausing it, blocking it with a reason: each is written at once through the command layer by a person on the page, verified, and nothing is recorded as a session.
  const started = await made.call('/api/actions', { method: 'POST', body: { action: 'start', code: 'TASK1.1' } });
  assert.deepEqual([started.json.session, started.json.existing, started.json.direct.code, started.json.direct.action, started.json.direct.status, started.json.direct.changed, started.json.direct.verification.ok, started.json.direct.verification.checks.files.outside], [null, null, 'TASK1.1', 'start', 'doing', true, true, []], JSON.stringify(started.json.direct.verification));
  const statusEvents = events('TASK1.1').filter((row) => row.kind === 'status');
  assert.deepEqual([statusEvents.at(-1).actor, statusEvents.at(-1).source, work('TASK1.1').length, board.sessions.open().length], ['human', 'board', 1, 0]);
  const paused = await made.call('/api/actions', { method: 'POST', body: { action: 'pause', code: 'TASK1.1' } });
  assert.deepEqual([paused.json.direct.status, paused.json.direct.verification.checks.status.actual, work('TASK1.1')[0].ended_at !== null], ['todo', 'todo', true]);
  const blocked = await made.call('/api/actions', { method: 'POST', body: { action: 'block', code: 'TASK1.1', reason: '等待设计确认' } });
  assert.deepEqual([blocked.status, blocked.json.direct.status, events('TASK1.1').filter((row) => row.kind === 'status').at(-1).reason], [200, 'blocked', '等待设计确认']);
  // Blocking without a reason is not well formed.
  assert.equal((await made.call('/api/actions', { method: 'POST', body: { action: 'block', code: 'TASK1.2' } })).status, 400);
  // An entry that cannot be started is not carried out at once: the request starts a session — the agent assesses it, and when it concludes that the action can be carried out while the rule of the command refuses, the session ends as rejected with what the rule stated; nothing is written.
  const notReady = await made.call('/api/actions', { method: 'POST', body: { action: 'start', code: 'TASK1.2' } });
  assert.deepEqual([notReady.json.direct, notReady.json.session.action, notReady.json.session.code, notReady.json.session.status], [undefined, 'start', 'TASK1.2', 'queued']);
  await until(() => board.sessions.get(notReady.json.session.id).status === 'ended', 'the assessment of the entry that cannot be started');
  assert.deepEqual([board.sessions.get(notReady.json.session.id).outcome, board.sessions.get(notReady.json.session.id).detail.failure.kind, events('TASK1.2').filter((row) => row.kind === 'status'), work('TASK1.2'), board.sessions.open().length], ['rejected', 'rule', [], [], 0]);
  // A person who asks an agent to look at an entry gets a session — the action start handed to the agent, never the fast lane —, and its conclusion is written as any assessed change.
  const analysed = await made.call('/api/actions', { method: 'POST', body: { action: 'analyze', code: 'TASK1.1' } });
  assert.deepEqual([analysed.json.existing, analysed.json.session.status, analysed.json.session.action, analysed.json.session.detail.request], [null, 'queued', 'start', { action: 'start', code: 'TASK1.1', note: null, reason: null, batch: null, via: 'analyze' }]);
  await until(() => board.sessions.get(analysed.json.session.id).status === 'ended', 'the analysis');
  assert.deepEqual([board.sessions.get(analysed.json.session.id).outcome, events('TASK1.1').filter((row) => row.kind === 'status').at(-1).source, work('TASK1.1').at(-1).session_id], ['success', 'ui-agent', analysed.json.session.id]);
  // Completing an entry whose entries are all completed is carried out at once; one with an entry that is not completed goes to an agent; the review is never carried out directly.
  await made.call('/api/status', { method: 'POST', body: { code: 'STEP1.1.1', status: 'done' } });
  await made.call('/api/status', { method: 'POST', body: { code: 'STEP1.1.2', status: 'done' } });
  const completed = await made.call('/api/actions', { method: 'POST', body: { action: 'complete', code: 'TASK1.1' } });
  assert.deepEqual([completed.json.session, completed.json.direct.status, completed.json.direct.verification.ok], [null, 'done', true]);
  const assessed = await made.call('/api/actions', { method: 'POST', body: { action: 'complete', code: 'TASK1.2' } });
  assert.deepEqual([assessed.json.session.action, assessed.json.session.code], ['complete', 'TASK1.2']);
  // The review is never carried out directly; an entry locked by a session that runs leads to that session.
  const reviewed = await made.call('/api/actions', { method: 'POST', body: { action: 'review', code: 'STEP1.1.1' } });
  assert.equal(reviewed.json.session.action, 'review');
});

test('评估：an agent process that only reads assesses the action with the facts of the entry; its conclusion that the action can be carried out is written through the command layer and verified, and the session ends as a success', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t);
  const { item, events, work, suite } = made;
  // TASK1.2 is blocked and nothing it depends on is open: the rule of the command lets it be started, and the agent concludes so.
  setStatusOf(made.workspace, { code: 'TASK1.2', word: 'blocked', reason: '等待确认' });
  const ended = await run(made, { action: 'analyze', code: 'TASK1.2', note: '上游其实已经完成' });
  // The session ended as a success after its stages; its record holds what the agent concluded, what was written and the verification.
  assert.deepEqual([ended.outcome, ended.attention, ended.detail.stages.map((stage) => stage.stage), ended.detail.request.via, ended.detail.conclusion.conclusion, ended.detail.commit.written, ended.detail.checks.ok, ended.detail.checks.checks.status.actual, ended.detail.checks.checks.files.outside], ['success', false, ['waiting', 'evaluating', 'committing', 'verifying'], 'analyze', 'execute', [{ code: 'TASK1.2', status: 'doing', changed: true, line: 'TASK1.2：⛔ 阻塞 → 🔶 进行中' }], true, 'doing', []]);
  // The agent process was started with the tools that read and find alone and was asked once, with the facts of the entry in the working language; it keeps its conversation for as long as the usage of the turn is read from its record.
  const report = made.report();
  assert.deepEqual(report.argv, ['--acp', '--permission-mode', 'bypassPermissions', '--model', AGENT_DEFAULTS.model, '--tools', 'Read,Glob,Grep']);
  assert.equal(report.turns.length, 1);
  const asked = report.turns[0].text;
  for (const part of ['动作：开始', '条目：TASK1.2 联调（任务）', '当前状态：阻塞 (blocked)', '说明：上游其实已经完成', '上游依赖：（无）', '被阻塞（自身或上级条目阻塞）：是 / yes', '进行中的工作时段：（无）', '"conclusion"']) assert.ok(asked.includes(part), `the agent was not told ${part}`);
  assert.equal(asked.includes('下级条目'), false);
  // The store, the status line of the document, the event — brought about by a person, from the agent set to work from the page, naming the session — and the work session agree.
  assert.deepEqual([item('TASK1.2').status, statusIn(suite, 'TASK1.2')], ['doing', 'doing']);
  const event = events('TASK1.2').filter((row) => row.kind === 'status').at(-1);
  assert.deepEqual([event.actor, event.source, event.session_id, event.from_status, event.to_status, event.reason], ['human', 'ui-agent', ended.id, 'blocked', 'doing', null]);
  const open = work('TASK1.2').at(-1);
  assert.deepEqual([open.actor, open.source, open.session_id, open.ended_at], ['human', 'ui-agent', ended.id, null]);
});

test('结论：advised against — the session ends as rejected with the reason and the suggestion of the agent, it needs a person, and nothing is written', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ text: '我认为现在不能完成。{"conclusion":"do_not_execute","reason":"上游 TASK1.1 未完成","suggestion":"先完成 TASK1.1"}' }] });
  const { item, events, work } = made;
  const before = made.read(made.task('TASK1.1'));
  const ended = await run(made, { action: 'complete', code: 'TASK1.1' });
  const { at, ...finding } = ended.detail.conclusion;
  assert.deepEqual([ended.outcome, ended.attention, ended.detail.stages.map((stage) => stage.stage), finding, typeof at], ['rejected', true, ['waiting', 'evaluating'], { conclusion: 'do_not_execute', reason: '上游 TASK1.1 未完成', suggestion: '先完成 TASK1.1', proposal: null }, 'string']);
  assert.deepEqual([item('TASK1.1').status, made.read(made.task('TASK1.1')) === before, events('TASK1.1').filter((row) => row.kind === 'status'), work('TASK1.1'), made.board.sessions.locked().length], ['todo', true, [], [], 0]);
});

test('结论：left to a person — the session waits; the steps the person confirms are checked first, then the entry is completed, and the session ends as a success', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [needsHuman('STEP1.1.1', 'STEP1.1.2')] });
  const { item, events, suite } = made;
  const document = made.task('TASK1.1');
  const before = made.read(document);
  const pending = await run(made, { action: 'complete', code: 'TASK1.1' });
  assert.deepEqual([pending.status, pending.stage, pending.attention, pending.detail.conclusion.proposal], ['running', 'confirming', true, [{ code: 'STEP1.1.1', status: 'done' }, { code: 'STEP1.1.2', status: 'done' }]]);
  // Nothing is written while the person has not confirmed.
  assert.equal(made.read(document), before);
  const confirmed = await post(made, '/api/sessions/confirm', { id: pending.id, decision: 'execute', items: [0, 1] });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
  await until(() => made.session(pending.id).status === 'ended', 'the end of the confirmed session');
  const done = made.session(pending.id);
  // The steps and the task were written in order, each through the command layer and naming the session; the verification passed.
  assert.deepEqual([done.outcome, done.attention, done.detail.commit.written.map((written) => [written.code, written.status]), done.detail.checks.ok], ['success', false, [['STEP1.1.1', 'done'], ['STEP1.1.2', 'done'], ['TASK1.1', 'done']], true]);
  // The boxes of the two steps are ticked and the status of the task is completed in the frontmatter of its document.
  assert.equal(made.read(document).includes('- [x] **STEP1.1.1**') && made.read(document).includes('- [x] **STEP1.1.2**') && statusIn(suite, 'TASK1.1') === 'done', true);
  assert.deepEqual([item('STEP1.1.1').status, item('TASK1.1').status, events('STEP1.1.1').at(-1).source, events('STEP1.1.1').at(-1).session_id, events('TASK1.1').at(-1).source, events('TASK1.1').at(-1).session_id], ['done', 'done', 'ui-agent', pending.id, 'ui-agent', pending.id]);
  // Only the parts the person selects are written: a proposal of two steps confirmed with one leaves the other as it is, and the rule of the command then refuses to complete the entry.
  const other = await setup(t, { turns: [needsHuman('STEP1.1.1', 'STEP1.1.2')] });
  const half = await run(other, { action: 'complete', code: 'TASK1.1' });
  await post(other, '/api/sessions/confirm', { id: half.id, decision: 'execute', items: [1] });
  await until(() => other.session(half.id).status === 'ended', 'the end of the half-confirmed session');
  const refused = other.session(half.id);
  assert.deepEqual([refused.outcome, refused.attention, refused.detail.commit?.written ?? null, refused.detail.failure, other.item('STEP1.1.2').status, other.item('STEP1.1.1').status, other.item('TASK1.1').status], ['rejected', true, null, { kind: 'rule', message: 'TASK1.1 不能设为 ✅ 已完成：它下面的条目还没有全部完成：STEP1.1.1；确实需要放行时，用 --force --reason "<原因>"，原因里要引用一条决策（DECISION<编号>，或转换之前的 #<编号>）' }, 'done', 'todo', 'doing']);
  // The step that was confirmed brought the task in progress: ticking the first step of a task does that.
  assert.equal(statusIn(other.suite, 'TASK1.1'), 'doing');
});

test('结论：a conclusion that cannot be read, and an agent that cannot be started, end the session as failed — nothing is written and nobody is needed', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ text: '我无法给出结论。' }] });
  const before = made.read(made.task('TASK1.1'));
  const unreadable = await run(made, { action: 'complete', code: 'TASK1.1' });
  assert.deepEqual([unreadable.outcome, unreadable.attention, unreadable.detail.failure], ['failed', false, { kind: 'conclusion', message: 'the agent returned no conclusion that can be read', text: '我无法给出结论。' }]);
  assert.deepEqual([made.item('TASK1.1').status, made.read(made.task('TASK1.1')) === before, made.events('TASK1.1').filter((row) => row.kind === 'status')], ['todo', true, []]);
  // A conclusion that is not one of the three is not read either.
  const unknown = await setup(t, { turns: [{ text: '{"conclusion":"maybe"}' }] });
  assert.equal((await run(unknown, { action: 'complete', code: 'TASK1.1' })).outcome, 'failed');
  // The command line the settings name is not there.
  const missing = await setup(t, { agent: { command: join(made.root, 'no-such-agent') } });
  const notStarted = await run(missing, { action: 'complete', code: 'TASK1.1' });
  assert.deepEqual([notStarted.outcome, notStarted.detail.failure.kind, notStarted.detail.failure.message], ['failed', 'agent', `the agent command line "${join(made.root, 'no-such-agent')}" was not found`]);
});

test('提交之前重新核对：an entry that changed between the assessment and the commit is assessed once more before anything is written, and a session whose entry changed again after that ends as changed', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const made = await setup(t, { hooks: { evaluate } });
  const { item, events } = made;
  setStatusOf(made.workspace, { code: 'TASK1.2', word: 'blocked', reason: '等待确认' });
  const { session } = (await made.call('/api/actions', { method: 'POST', body: { action: 'analyze', code: 'TASK1.2' } })).json;
  await until(() => made.session(session.id).stage === 'evaluating', 'the first assessment');
  // The entry changes while it is assessed: the commit compares the entry with what it was and sends the session back for one more assessment.
  setStatusOf(made.workspace, { code: 'TASK1.2', word: 'todo' });
  evaluate.release({ conclusion: 'execute' });
  await until(() => evaluate.calls.length === 2 && made.session(session.id).stage === 'evaluating', 'the second assessment');
  assert.equal(item('TASK1.2').status, 'todo');
  // The entry stays as it is: the second assessment is followed by the commit, which writes what the entry is now.
  evaluate.release({ conclusion: 'execute' });
  await until(() => made.session(session.id).status === 'ended', 'the end of the session');
  const twice = made.session(session.id);
  assert.deepEqual([twice.outcome, twice.detail.reevaluations, twice.detail.recheck.now.status, twice.detail.stages.map((stage) => stage.stage), item('TASK1.2').status, events('TASK1.2').filter((row) => row.kind === 'status').at(-1).from_status], ['success', 1, 'todo', ['waiting', 'evaluating', 'committing', 'waiting', 'evaluating', 'committing', 'verifying'], 'doing', 'todo']);
  // The entry changes again during the second assessment: the session ends as changed and nothing is written.
  const again = gate();
  const other = await setup(t, { hooks: { evaluate: again } });
  setStatusOf(other.workspace, { code: 'TASK1.2', word: 'blocked', reason: '等待确认' });
  const second = (await other.call('/api/actions', { method: 'POST', body: { action: 'analyze', code: 'TASK1.2' } })).json.session;
  await until(() => other.session(second.id).stage === 'evaluating', 'the first assessment');
  setStatusOf(other.workspace, { code: 'TASK1.2', word: 'todo' });
  again.release({ conclusion: 'execute' });
  await until(() => again.calls.length === 2 && other.session(second.id).stage === 'evaluating', 'the second assessment');
  setStatusOf(other.workspace, { code: 'TASK1.2', word: 'blocked', reason: '又变了' });
  again.release({ conclusion: 'execute' });
  await until(() => other.session(second.id).status === 'ended', 'the end of the changed session');
  const changed = other.session(second.id);
  assert.deepEqual([changed.outcome, changed.attention, changed.detail.recheck.now.status, other.item('TASK1.2').status, other.events('TASK1.2').filter((row) => row.kind === 'status').at(-1).to_status, other.work('TASK1.2').length], ['changed', false, 'blocked', 'blocked', 'blocked', 0]);
});

test('三条出路：carrying a rejected session through with a reason writes it in the same session; dropping leaves it rejected and the entry can be triggered again; dealing with the upstream first starts a session for it', { skip: NEEDS_SQLITE }, async (t) => {
  const turns = [{ text: '{"conclusion":"do_not_execute","reason":"上游 TASK1.1 未完成","suggestion":"先完成 TASK1.1"}' }];
  const dependencies = [['TASK1.2', 'TASK1.1']];
  // Carried through: the person states the reason; the same session goes on from where it ended — no new session —, the rule is carried through, and the event records the reason with the session.
  const made = await setup(t, { turns, dependencies });
  const refused = await run(made, { action: 'start', code: 'TASK1.2' });
  assert.deepEqual([refused.outcome, refused.attention], ['rejected', true]);
  // A reason that cites no decision does not carry a rule through (Plan decision 69).
  assert.equal((await post(made, '/api/sessions/force', { id: refused.id })).status, 400);
  assert.equal((await post(made, '/api/sessions/force', { id: refused.id, reason: '上游其实已完成，只是没有标记' })).status, 400);
  const forced = await post(made, '/api/sessions/force', { id: refused.id, reason: '上游其实已完成，只是没有标记（DECISION1）' });
  assert.deepEqual([forced.status, forced.json.session.status, forced.json.session.stage, forced.json.session.attention, forced.json.session.detail.decision.decision], [200, 'running', 'committing', false, 'force']);
  await until(() => made.session(refused.id).status === 'ended', 'the end of the carried session');
  const done = made.session(refused.id);
  const { at, ...decision } = done.detail.decision;
  assert.deepEqual([done.outcome, done.attention, decision, done.detail.stages.map((stage) => stage.stage), done.detail.checks.ok, made.item('TASK1.2').status], ['success', false, { by: 'human', decision: 'force', reason: '上游其实已完成，只是没有标记（DECISION1）' }, ['waiting', 'evaluating', 'committing', 'verifying'], true, 'doing']);
  assert.equal((await made.call('/api/sessions')).json.counts.ended, 1);
  const event = made.events('TASK1.2').filter((row) => row.kind === 'status').at(-1);
  assert.deepEqual([event.actor, event.source, event.session_id, event.from_status, event.to_status, event.reason], ['human', 'ui-agent', refused.id, 'todo', 'doing', '上游其实已完成，只是没有标记（DECISION1）']);
  // A session that ended otherwise, or whose way out was chosen, cannot be answered again.
  assert.equal((await post(made, '/api/sessions/force', { id: refused.id, reason: '再来一次（DECISION1）' })).status, 409);
  assert.equal((await post(made, '/api/sessions/drop', { id: refused.id })).status, 409);
  assert.equal((await post(made, '/api/sessions/drop', { id: 'no-such-session' })).status, 404);
  // Dropped: the session stays rejected, needs nobody any more, and nothing else is started; the entry is free and can be triggered again.
  const other = await setup(t, { turns, dependencies });
  const first = await run(other, { action: 'start', code: 'TASK1.2' });
  const dropped = await post(other, '/api/sessions/drop', { id: first.id });
  assert.deepEqual([dropped.status, dropped.json.session.outcome, dropped.json.session.attention, dropped.json.session.detail.decision.decision, (await other.call('/api/sessions')).json.attention, other.item('TASK1.2').status], [200, 'rejected', false, 'drop', 0, 'todo']);
  assert.equal((await post(other, '/api/sessions/force', { id: first.id, reason: '已经放弃（DECISION1）' })).status, 409);
  const again = await run(other, { action: 'start', code: 'TASK1.2' });
  assert.deepEqual([again.id !== first.id, again.outcome, (await other.call('/api/sessions')).json.counts.ended], [true, 'rejected', 2]);
  // The upstream first: the rejected session stays as it ended with the choice recorded, and a session of the action complete starts for the entry it waits for, in the batch given.
  const third = await setup(t, { turns, dependencies });
  const waiting = await run(third, { action: 'start', code: 'TASK1.2' });
  const upstream = await post(third, '/api/sessions/complete-upstream', { id: waiting.id, batch: 'b-up' });
  assert.equal(upstream.status, 200, JSON.stringify(upstream.json));
  const { at: atUpstream, ...chosen } = upstream.json.session.detail.decision;
  assert.deepEqual([upstream.json.session.outcome, upstream.json.session.attention, chosen, upstream.json.started.length, upstream.json.started[0].existing, upstream.json.started[0].session.action, upstream.json.started[0].session.code, upstream.json.started[0].session.batchId, third.board.sessions.locked().map((lock) => lock.relation).sort()], ['rejected', false, { by: 'human', decision: 'complete-upstream', upstream: ['TASK1.1'] }, 1, null, 'complete', 'TASK1.1', 'b-up', ['ancestor', 'ancestor', 'descendant', 'descendant', 'self']]);
  await until(() => third.session(upstream.json.started[0].session.id).status === 'ended', 'the session of the upstream');
  // The session of the upstream was refused by the agent as well — it is the one that needs a person now; the session that was answered first needs nobody any more.
  assert.deepEqual([third.session(waiting.id).outcome, third.session(waiting.id).attention, third.board.sessions.locked().length, (await third.call('/api/sessions')).json.attention], ['rejected', false, 0, 1]);
});
