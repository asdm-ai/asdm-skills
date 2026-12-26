// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The proposal actions from the click to the write, with the fake agent of the tests in the place of the command line: the analysis of dependencies — an agent reads the document of a feature and proposes what depends on what, a person confirms all or part of it or drops it, and the server registers the dependencies through the command layer and verifies them — and the alignment of progress — an agent finds the entries whose steps and statuses are out of step, a person confirms, and the server writes the statuses one by one, lists what the rule refused, and syncs the workspace.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { startBoard } from '../scripts/lib/board/server.mjs';
import { listDependencies } from '../scripts/lib/cli-dep.mjs';
import { setStatusOf } from '../scripts/lib/cli-status.mjs';
import { statusWork } from '../scripts/lib/sessions.mjs';
import { AGENT_DEFAULTS, openWorkspace } from '../scripts/lib/workspace.mjs';
import { parseDocument } from '../scripts/lib/frontmatter.mjs';
import { AGENT_OF_TESTS, call, makeWorkspace, NEEDS_SQLITE, reconfirm, writeFeatureDoc } from './helpers.mjs';

const FAKE = fileURLToPath(new URL('./fake-agent.mjs', import.meta.url));

const ALPHA = `# REQ001 特性 1：登录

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

// The document of the second feature states the two sections the agent of the analysis reads: the line of dependencies on line 5 and the preconditions on line 8.
const BETA = `# REQ001 特性 2：支付

> **状态：⏳ 待开始**

> **前置依赖**：无
> **分支与归档**：（略）

## 前置条件

- 登录特性先完成。

### TASK2.1: 下单

**状态：⬜ 待开始**

- [ ] **STEP2.1.1**（静态·下单）：下单。
  - 验证动作：test -f order.md
  - 期望输出：文件存在
`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `predicate` holds, for as long as `limit`; a wait that runs out fails the test. */
async function until(predicate, what, limit = 8000) {
  const end = Date.now() + limit;
  while (!predicate()) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

/** The answer of the fake agent as a conclusion a person has to decide about, with a proposal of dependencies. */
const proposes = (...pairs) => ({ text: `\`\`\`json\n{"conclusion":"needs_human","reason":"文档写明的依赖","suggestion":"确认后登记","proposal":${JSON.stringify(pairs.map(([code, dependsOn]) => ({ code, dependsOn })))}}\n\`\`\`` });

/**
 * A workspace in a temporary directory — a requirement with two features,
 * the management area a Git repository with the baseline committed — and its
 * board on a free port, with the fake agent as the command line of the
 * settings. `turns` is the script the fake agent answers by — one process is
 * started for each assessment, so every assessment gets the first turn — and
 * `dependencies` pairs of codes to link before the board starts. The board,
 * the store and the directory close and go away when the test ends, in that
 * order.
 */
async function setup(t, { turns = [{ text: '{"conclusion":"execute"}' }], dependencies = [] } = {}) {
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
  // The two features as the documents of the new layout: the overview of each in the directory of its feature, every task in a document of its own.
  const plan = join(suite, 'REQ001-Plan-demo.md');
  const files = { plan, alpha: writeFeatureDoc(join(suite, 'REQ001-FT01-login.md'), ALPHA), beta: writeFeatureDoc(join(suite, 'REQ001-FT02-pay.md'), BETA), task: (code) => join(suite, /^TASK2/.test(code) ? 'FT02' : 'FT01', `${code}-${{ 'TASK1.1': 'build-page', 'TASK1.2': 'integrate', 'TASK2.1': 'task-2' }[code]}.md`) };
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
  workspace.settings = { ...workspace.settings, agent: { command: process.execPath, args: [FAKE] } };
  const work = statusWork(workspace, { env: { ...process.env, FAKE_TURNS: JSON.stringify(turns), FAKE_REPORT: report } });
  const board = await startBoard(workspace, { port: 0, openDocument: async () => true, agentCheck: AGENT_OF_TESTS, sessionHooks: work });
  held.board = board;
  const db = workspace.db;
  const item = (code) => ({ ...db.prepare('SELECT * FROM item WHERE code = ? AND deleted_at IS NULL').get(code) });
  return {
    root: made.root,
    workspace,
    board,
    files,
    item,
    report: () => (existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null),
    read: (file) => readFileSync(file, 'utf8'),
    dependencies: () => listDependencies(workspace),
    events: (code) => db.prepare('SELECT * FROM event WHERE item_id = ? ORDER BY at, rowid').all(item(code).id).map((row) => ({ ...row })),
    /** A call of the interface of the board. */
    call: (path, { method = 'GET', body } = {}) =>
      fetch(`http://127.0.0.1:${board.port}${path}`, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) }).then(async (response) => ({ status: response.status, json: await response.json() })),
    session: (id) => board.sessions.get(id),
  };
}

const post = (made, path, body) => made.call(path, { method: 'POST', body });

/** Asks the board for the analysis of dependencies of an entry; the session it starts, once it waits for a person or ended. */
async function analyse(made, code = 'FT02', action = 'analyze-deps') {
  const result = await post(made, '/api/actions', { action, code });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  const id = result.json.session.id;
  await until(() => made.session(id).status === 'ended' || made.session(id).stage === 'confirming', `the analysis of ${code}`);
  return made.session(id);
}

test('分析依赖：an agent reads the document of the feature and proposes dependencies; the session waits for a person, and once they confirm, the server registers each one through the command layer, verifies it and ends as a success with the difference', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [proposes(['FT02', 'FT01'], ['TASK1.2', 'TASK1.1'])] });
  const { item, files, read, workspace } = made;
  const beta = read(files.beta);
  // The page asks with `analyze-deps`; the board starts the session of the action `analyze-dependencies`.
  const pending = await analyse(made);
  assert.deepEqual([pending.action, pending.group, pending.status, pending.stage, pending.attention, pending.detail.request, pending.detail.conclusion.proposal], ['analyze-dependencies', 'proposal', 'running', 'confirming', true, { action: 'analyze-dependencies', code: 'FT02', note: null, reason: null, batch: null }, [{ code: 'FT02', dependsOn: 'FT01' }, { code: 'TASK1.2', dependsOn: 'TASK1.1' }]]);
  // While the session waits, the entry is locked: a request for the same action leads to that session.
  const again = await post(made, '/api/actions', { action: 'analyze-deps', code: 'FT02' });
  assert.deepEqual([again.json.existing, again.json.session.id], ['same', pending.id]);
  // The agent process was started with the tools that read and find alone and was asked once: with the document, where its two sections lie, the dependencies registered already, and the form of the answer.
  // The agent process was started with the tools that read and find alone — keeping its conversation for the usage of the turn to be read — and was asked once: with the document, where its two sections lie, the dependencies registered already, and the form of the answer.
  const asked = made.report().turns[0].text;
  assert.deepEqual(made.report().argv, ['--acp', '--permission-mode', 'bypassPermissions', '--model', AGENT_DEFAULTS.model, '--tools', 'Read,Glob,Grep']);
  for (const part of ['动作：分析依赖', '条目：FT02 支付（特性）', `所在文档（相对工作区根目录）：.asdm/workspace/backlogs/REQ001/FT02/REQ001-FT02-pay.md`, '已登记的依赖（这个条目依赖的、以及依赖它的）：（无）', '"dependsOn"', 'FT01']) assert.ok(asked.includes(part), `the agent was not told ${part}`);
  // Where the dependencies and the preconditions of the feature lie: the line of the frontmatter that states the former, the heading of the section that states the latter.
  for (const part of [/「前置依赖」所在行：第 \d+ 行：depends_on: \[\]/, /「前置条件」所在行：第 \d+ 行：## 前置条件/]) assert.match(asked, part);
  // Nothing is written while the person has not confirmed.
  assert.deepEqual([made.dependencies(), read(files.beta) === beta], [[], true]);
  const confirmed = await post(made, '/api/sessions/confirm', { id: pending.id, decision: 'execute', items: [0, 1] });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
  await until(() => made.session(pending.id).status === 'ended', 'the end of the confirmed session');
  const done = made.session(pending.id);
  // The session ended as a success after its stages; the decision, what was written, the difference and the verification are kept.
  const { at, ...decision } = done.detail.decision;
  assert.deepEqual([done.outcome, done.attention, done.detail.stages.map((stage) => stage.stage), decision, done.detail.commit?.written ?? null, done.detail.diff?.refused ?? null, done.detail.checks?.ok ?? null], ['success', false, ['waiting', 'evaluating', 'confirming', 'committing', 'verifying'], { by: 'human', decision: 'execute', items: [0, 1], reason: null }, [{ code: 'FT02', dependsOn: 'FT01', changed: true }, { code: 'TASK1.2', dependsOn: 'TASK1.1', changed: true }], [], true], JSON.stringify(done.detail));
  // The difference states, for every dependency, what the entry waited for and whether it was one of the next ones before and after.
  assert.deepEqual(done.detail.diff.items.map((entry) => [entry.code, entry.line, entry.waiting, entry.ready]), [
    ['FT02', 'FT02 依赖 FT01', { before: [], after: ['FT01'] }, { before: null, after: null }],
    ['TASK1.2', 'TASK1.2 依赖 TASK1.1', { before: [], after: ['TASK1.1'] }, { before: true, after: false }],
  ]);
  // The verification: both dependencies are in the store and `dep list` states them, `check` reports no problem, and the files that changed are the documents and the ledger.
  assert.deepEqual([done.detail.checks.checks.store.ok, [...done.detail.checks.checks.store.lines].sort(), done.detail.checks.checks.check.ok, done.detail.checks.checks.files.ok, done.detail.checks.checks.files.outside], [true, ['FT02：前置依赖：FT01', 'TASK1.2：前置依赖：TASK1.1'], true, true, []]);
  // The frontmatter of the documents states what was registered, and the entries wait for what they depend on.
  assert.deepEqual([parseDocument(read(files.beta)).data.depends_on, parseDocument(read(files.task('TASK1.2'))).data.depends_on, item('FT02').status, [...made.dependencies()].sort()], [['FT01'], ['TASK1.1'], 'todo', ['FT02：前置依赖：FT01', 'TASK1.2：前置依赖：TASK1.1']]);
  // The lock of the workspace is free again: a write through the command layer goes through.
  assert.equal(setStatusOf(workspace, { code: 'TASK1.1', word: 'doing', actor: 'human', source: 'board' }).changed, true);
});

test('分析依赖：only the parts a person ticks are written; a dependency that is registered already changes nothing', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [proposes(['FT02', 'FT01'], ['TASK1.2', 'TASK1.1'])] });
  const beta = made.read(made.files.beta);
  const pending = await analyse(made);
  await post(made, '/api/sessions/confirm', { id: pending.id, decision: 'execute', items: [1] });
  await until(() => made.session(pending.id).status === 'ended', 'the end of the half-confirmed session');
  const done = made.session(pending.id);
  assert.deepEqual([done.outcome, done.detail.commit.written, made.dependencies(), made.read(made.files.beta) === beta], ['success', [{ code: 'TASK1.2', dependsOn: 'TASK1.1', changed: true }], ['TASK1.2：前置依赖：TASK1.1'], true]);
  // A request that names a part that is not there writes nothing of it.
  const other = await setup(t, { turns: [proposes(['TASK1.2', 'TASK1.1'])], dependencies: [['TASK1.2', 'TASK1.1']] });
  const repeat = await analyse(other);
  await post(other, '/api/sessions/confirm', { id: repeat.id, decision: 'execute', items: [0, 7] });
  await until(() => other.session(repeat.id).status === 'ended', 'the end of the repeated session');
  const repeatDone = other.session(repeat.id);
  assert.deepEqual([repeatDone.outcome, repeatDone.detail.commit?.written, repeatDone.detail.diff?.items.map((entry) => entry.changed)], ['success', [{ code: 'TASK1.2', dependsOn: 'TASK1.1', changed: false }], [false]], JSON.stringify(repeatDone.detail));
});

test('分析依赖：dropping the proposal ends the session as cancelled and nothing changes', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [proposes(['FT02', 'FT01'])] });
  const beta = made.read(made.files.beta);
  const alpha = made.read(made.files.alpha);
  const pending = await analyse(made);
  const dropped = await post(made, '/api/sessions/confirm', { id: pending.id, decision: 'drop' });
  assert.deepEqual([dropped.status, dropped.json.session.status, dropped.json.session.outcome, dropped.json.session.attention, dropped.json.session.detail.decision.decision], [200, 'ended', 'cancelled', false, 'drop']);
  assert.deepEqual([made.dependencies(), made.read(made.files.beta) === beta, made.read(made.files.alpha) === alpha, made.board.sessions.locked().length], [[], true, true, 0]);
  // A session that ended cannot be answered again.
  assert.equal((await post(made, '/api/sessions/confirm', { id: pending.id, decision: 'execute' })).status, 409);
});

test('分析依赖：a proposal that names a code that is no entry ends the session as a failure and nothing is written', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [proposes(['FT09', 'FT01'])] });
  const beta = made.read(made.files.beta);
  const failed = await analyse(made);
  assert.deepEqual([failed.outcome, failed.attention, failed.detail.stages.map((stage) => stage.stage), failed.detail.failure, made.dependencies(), made.read(made.files.beta) === beta], ['failed', false, ['waiting', 'evaluating'], { kind: 'agent', message: '方案里的 FT09 不是跟踪库里登记的条目' }, [], true]);
  // A dependency on a code that is no entry is refused the same way.
  const other = await setup(t, { turns: [proposes(['FT02', 'TASK9.9'])] });
  assert.equal((await analyse(other)).detail.failure.message, '方案里的 TASK9.9 不是跟踪库里登记的条目');
});

test('分析依赖：a dependency that would form a circle, a proposal that cannot be read and a status action asked of a dependency are failures; nothing to propose is nothing to do', { skip: NEEDS_SQLITE }, async (t) => {
  // TASK1.2 depends on TASK1.1 already: the other way round would form a circle.
  const circle = await setup(t, { turns: [proposes(['TASK1.1', 'TASK1.2'])], dependencies: [['TASK1.2', 'TASK1.1']] });
  const refused = await analyse(circle);
  assert.deepEqual([refused.outcome, refused.detail.failure, circle.dependencies()], ['failed', { kind: 'agent', message: '方案里的 TASK1.1 依赖 TASK1.2 会成环' }, ['TASK1.2：前置依赖：TASK1.1']]);
  // A conclusion without a proposal that can be read, and a proposal of the wrong shape.
  const unreadable = await setup(t, { turns: [{ text: '{"conclusion":"needs_human"}' }] });
  assert.equal((await analyse(unreadable)).detail.failure.message, 'agent 没有给出可以读取的方案: {"conclusion":"needs_human"}');
  const wrong = await setup(t, { turns: [{ text: '{"conclusion":"needs_human","proposal":[{"code":"FT02"}]}' }] });
  assert.equal((await analyse(wrong)).outcome, 'failed');
  // An empty proposal has nothing to confirm: the session ends as unnecessary and waits for nobody.
  const empty = await setup(t, { turns: [{ text: '{"conclusion":"needs_human","reason":"依赖都已登记","proposal":[]}' }] });
  const nothing = await analyse(empty);
  assert.deepEqual([nothing.outcome, nothing.attention, nothing.detail.stages.map((stage) => stage.stage), nothing.detail.failure ?? null], ['unnecessary', false, ['waiting', 'evaluating'], null]);
});

/** The answer of the fake agent as a conclusion a person has to decide about, with a proposal of statuses. */
const aligns = (...pairs) => ({ text: JSON.stringify({ conclusion: 'needs_human', reason: '步骤的勾选与任务的状态不一致', suggestion: '确认后写入', proposal: pairs.map(([code, status]) => ({ code, status })) }) });

/** Asks the board to align the progress of an entry; the session it starts, once it waits for a person or ended. */
async function align(made, code = 'TASK1.1') {
  const result = await post(made, '/api/actions', { action: 'align-progress', code });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  const id = result.json.session.id;
  await until(() => made.session(id).status === 'ended' || made.session(id).stage === 'confirming', `the alignment of ${code}`);
  return made.session(id);
}

test('对齐进度：steps all checked while the task is not marked completed — the agent proposes the status, a person confirms, the server writes it through the command layer and syncs the workspace once, and the progress summary of the Plan follows', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [aligns(['TASK1.1', 'done'])] });
  const { item, files, read } = made;
  setStatusOf(made.workspace, { code: 'STEP1.1.1', word: 'done' });
  setStatusOf(made.workspace, { code: 'STEP1.1.2', word: 'done' });
  const pending = await align(made);
  assert.deepEqual([pending.action, pending.status, pending.stage, pending.attention, pending.detail.request, pending.detail.conclusion.proposal], ['align-progress', 'running', 'confirming', true, { action: 'align-progress', code: 'TASK1.1', note: null, reason: null, batch: null }, [{ code: 'TASK1.1', status: 'done' }]]);
  // The agent was asked with the entry, its status and the check marks of the steps under it, and with the form of a proposal of statuses.
  const asked = made.report().turns[0].text;
  for (const part of ['动作：对齐进度', '条目：TASK1.1 建页（任务）', '当前状态：进行中 (doing)', `- 下级条目（含勾选状态）：[x] STEP1.1.1 准备（已完成 (done)）；[x] STEP1.1.2 检查（已完成 (done)）`, '"status"', `所在文档（相对工作区根目录）：.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md`]) assert.ok(asked.includes(part), `the agent was not told ${part}`);
  assert.equal(asked.includes('「前置依赖」所在行'), false);
  // Ticking the first step brought the task in progress; nothing more is written while the person has not confirmed.
  assert.equal(item('TASK1.1').status, 'doing');
  const confirmed = await post(made, '/api/sessions/confirm', { id: pending.id, decision: 'execute', items: [0] });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
  await until(() => made.session(pending.id).status === 'ended', 'the end of the confirmed session');
  const done = made.session(pending.id);
  // The session ended as a success; the difference states the status before and after, and the verification covered the status, the agreement of document and store, `check` and the files — the Plan among them.
  assert.deepEqual([done.outcome, done.attention, done.detail.stages.map((stage) => stage.stage), done.detail.commit.written, done.detail.diff, done.detail.checks.ok, Object.keys(done.detail.checks.checks).sort()], [
    'success',
    false,
    ['waiting', 'evaluating', 'confirming', 'committing', 'verifying'],
    [{ code: 'TASK1.1', status: 'done', changed: true }],
    { items: [{ code: 'TASK1.1', status: 'done', before: 'doing', after: 'done', line: 'TASK1.1：🔶 进行中 → ✅ 已完成', changed: true }], refused: [] },
    true,
    ['check', 'files', 'status', 'store'],
  ], JSON.stringify(done.detail.checks));
  // Every file Git saw changed lies among the documents of the entries written, their Plans and the ledger: nothing lies outside.
  assert.deepEqual([done.detail.checks.checks.files.ok, done.detail.checks.checks.files.outside], [true, []], JSON.stringify(done.detail.checks.checks.files));
  // The store, the status line of the document, the Plan and the event agree: the change was brought about by a person, from the agent set to work from the page, naming the session.
  assert.deepEqual([item('TASK1.1').status, parseDocument(read(files.task('TASK1.1'))).data.status, /\| TASK1\.1 \| \[建页\]\(FT01\/TASK1\.1-build-page\.md\) \| ✅ 已完成 \|/.test(read(files.plan)), made.events('TASK1.1').filter((row) => row.kind === 'status').at(-1)].map((value, index) => (index === 3 ? [value.actor, value.source, value.session_id, value.from_status, value.to_status] : value)), ['done', 'done', true, ['human', 'ui-agent', pending.id, 'doing', 'done']]);
});

test('对齐进度：what the rule refuses is not forced and is listed; the other parts are written and the session ends as a success', { skip: NEEDS_SQLITE }, async (t) => {
  // The steps of TASK1.1 are all checked; the step of TASK1.2 is not, so the rule refuses to complete it.
  const made = await setup(t, { turns: [aligns(['TASK1.1', 'done'], ['TASK1.2', 'done'])] });
  const { item } = made;
  setStatusOf(made.workspace, { code: 'STEP1.1.1', word: 'done' });
  setStatusOf(made.workspace, { code: 'STEP1.1.2', word: 'done' });
  const pending = await align(made);
  await post(made, '/api/sessions/confirm', { id: pending.id, decision: 'execute' });
  await until(() => made.session(pending.id).status === 'ended', 'the end of the confirmed session');
  const done = made.session(pending.id);
  // Confirming without naming parts confirms every part.
  const { at, ...decision } = done.detail.decision;
  assert.deepEqual([decision, done.outcome, done.attention, item('TASK1.1').status, item('TASK1.2').status], [{ by: 'human', decision: 'execute', items: null, reason: null }, 'success', false, 'done', 'todo']);
  assert.deepEqual([done.detail.commit.written, done.detail.diff.items.map((entry) => entry.code), done.detail.diff.refused], [[{ code: 'TASK1.1', status: 'done', changed: true }], ['TASK1.1'], [{ code: 'TASK1.2', status: 'done', message: 'TASK1.2 不能设为 ✅ 已完成：它下面的条目还没有全部完成：STEP1.2.1；确实需要放行时，用 --force --reason "<原因>"，原因里要引用一条决策（DECISION<编号>，或转换之前的 #<编号>）' }]]);
  // Nothing was forced: no status event of TASK1.2 names the session, and its document still says not started.
  assert.deepEqual([made.events('TASK1.2').filter((row) => row.kind === 'status'), parseDocument(made.read(made.files.task('TASK1.2'))).data.status], [[], 'todo']);
});

test('对齐进度：a task marked completed while a step is not checked goes back to not started; a status that is not one, and a code that is no entry, are failures, and nothing to align is nothing to do', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [aligns(['TASK1.2', 'todo'])] });
  const { item, read } = made;
  setStatusOf(made.workspace, { code: 'TASK1.2', word: 'done', force: true, reason: '测试：任务先标了完成（DECISION1）' });
  const pending = await align(made, 'TASK1.2');
  await post(made, '/api/sessions/confirm', { id: pending.id, decision: 'execute', items: [0] });
  await until(() => made.session(pending.id).status === 'ended', 'the end of the confirmed session');
  const done = made.session(pending.id);
  assert.deepEqual([done.outcome, done.detail.diff.items, item('TASK1.2').status, parseDocument(read(made.files.task('TASK1.2'))).data.status, /\| TASK1\.2 \| \[联调\]\(FT01\/TASK1\.2-integrate\.md\) \| ⬜ 待开始 \|/.test(read(made.files.plan))], ['success', [{ code: 'TASK1.2', status: 'todo', before: 'done', after: 'todo', line: 'TASK1.2：✅ 已完成 → ⬜ 待开始', changed: true }], 'todo', 'todo', true]);
  // A status that is not one, and a code that is no entry, end the assessment as a failure and nothing is written.
  const unknown = await setup(t, { turns: [aligns(['TASK1.1', 'finished'])] });
  assert.equal((await align(unknown)).detail.failure.message, '方案里 TASK1.1 的状态「finished」无法识别');
  const missing = await setup(t, { turns: [aligns(['TASK9.9', 'done'])] });
  assert.equal((await align(missing)).detail.failure.message, '方案里的 TASK9.9 不是跟踪库里登记的条目');
  // Nothing out of step: the session ends as unnecessary and waits for nobody.
  const empty = await setup(t, { turns: [{ text: '{"conclusion":"needs_human","reason":"没有不一致","proposal":[]}' }] });
  const nothing = await align(empty);
  assert.deepEqual([nothing.outcome, nothing.attention, item('TASK1.1').status], ['unnecessary', false, 'todo']);
  // The page asks with the names it uses: `align` is the action `align-progress`, as `analyze-deps` is `analyze-dependencies`.
  const named = await post(empty, '/api/actions', { action: 'align', code: 'TASK1.1' });
  assert.deepEqual([named.json.session.action, named.json.session.code, named.json.existing], ['align-progress', 'TASK1.1', null]);
});
