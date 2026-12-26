// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { executionRequestOf } from '../scripts/lib/actions.mjs';
import { createSessions, executionWork, followExecution, statusWork } from '../scripts/lib/sessions.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
import { call, LEGACY_HOTFIX, makeWorkspace, NEEDS_SQLITE, writeFeatureDoc, writeHotfixRecord } from './helpers.mjs';

const FAKE = fileURLToPath(new URL('./fake-agent.mjs', import.meta.url));
const SCRIPT = fileURLToPath(new URL('../scripts/asdm-backlogs.mjs', import.meta.url));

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

/** The path of the document of the first feature as the store writes it: the overview in the directory of the feature. */
const FEATURE_PATH = '.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md';
/** The path of the Hotfix record of the requirement as the earlier layout wrote it; the request of a draft names the requirement. */
const RECORD_PATH = '.asdm/workspace/backlogs/REQ001/hotfix';
/** A second feature under the same requirement, with one task. */
const OTHER = `# REQ001 特性 2：导出

> **状态：⏳ 待开始**

### TASK2.1: 导出页

**状态：⬜ 待开始**

- [ ] **STEP2.1.1**（静态·准备）：准备。
  - 验证动作：test -f export.md
  - 期望输出：文件存在
`;
/** The path of the document of the first task of the first feature as the store writes it. */
const TASK_PATH = '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md';
/** The document of a Hotfix entry as the command `hotfix create` writes one — its frontmatter, its six sections and a verification step —, which the agent of a draft writes under `hotfix/`. */
const HOTFIX_PATH = '.asdm/workspace/backlogs/REQ001/hotfix/HOTFIX2-export-name.md';
const HOTFIX_DOCUMENT = `---
schema: 1
kind: "hotfix"
code: "HOTFIX2"
title: "导出的文件名不对"
status: "todo"
review: "draft"
relates_to:
  - "FT02"
owner: "Lei Xu"
date: "2026-12-22"
found_in: "verification"
reported_by: "agent"
---

# HOTFIX2：导出的文件名不对

### 问题

导出的文件名不对。

### 根因

### 修复

### 影响范围

特性 2 的导出页。

### 验证

- [ ] **HOTFIX2.1**：演示。
  - verify: echo demo
  - expect: demo

### 与特性的关系

与特性 FT02 的导出页有关。
`;
/** The document of a task as the command `task create` writes one, which the agent of a draft writes into the directory of the feature. */
const NEW_TASK_PATH = '.asdm/workspace/backlogs/REQ001/FT01/TASK1.3-third.md';
const TASK_DOCUMENT = `---
schema: 1
kind: "task"
code: "TASK1.3"
title: "第三页"
status: "todo"
review: "draft"
feature: "FT01"
depends_on: []
owner: "Lei Xu"
assignee: "agent"
estimate_agent_hours: 0
estimate_human_hours: 0
---

# TASK1.3: 第三页

#### 执行和验收步骤

- [ ] **STEP1.3.1** (ui · 演示)：演示。
  - verify: test -f page.md
  - expect: 文件存在
`;
/** The path of a file of the workspace as the store writes it. */
const storePath = (root, file) => relative(root, file).split(sep).join('/');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `predicate` holds, for as long as `limit`; a wait that runs out fails the test. */
async function until(predicate, { limit = 15000, what = 'a condition' } = {}) {
  const end = Date.now() + limit;
  while (!predicate()) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

/** Whether a process is still there. */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

/** A turn of the fake agent that calls a tool which writes — as an agent that executes does. */
const writing = (index) => ({ toolCalls: [{ toolCallId: `call-${index}`, title: 'Write', kind: 'edit', input: { file_path: FEATURE_PATH, content: `record ${index}` }, output: 'written' }] });

/**
 * A workspace in a temporary directory — a requirement with a feature of two
 * tasks and a Hotfix record, its management area a Git repository with the
 * baseline committed —, the fake agent of the tests as its command line with
 * the turns `turns` state, and the sessions of an open workspace of it with
 * the work of the execution actions and the hooks the test states. The
 * report of the fake agent is written outside the workspace, so that Git
 * does not see it change. The work of the sessions stops, the store closes
 * and the directories go away when the test ends, in that order.
 */
async function setup(t, { turns = [], env = {}, hooks = {}, agent = {}, usage = null } = {}) {
  const made = makeWorkspace();
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-execution-'));
  const held = {};
  t.after(() => {
    held.sessions?.stop();
    held.workspace?.close();
    made.remove();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await call(made.root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  const suite = join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  const feature = join(suite, 'FT01', 'REQ001-FT01-login.md');
  writeFeatureDoc(feature, FEATURE);
  writeHotfixRecord(join(suite, 'REQ001-Hotfix-demo.md'), LEGACY_HOTFIX);
  // The second feature lies in the directory named by its own code.
  writeFeatureDoc(join(suite, 'FT02', 'REQ001-FT02-export.md'), OTHER);
  assert.equal((await call(made.root, ['sync'])).code, 0);
  const git = (...args) => execFileSync('git', ['-C', join(made.root, '.asdm'), '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { stdio: 'ignore' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'baseline');
  const report = join(dir, 'report.json');
  const workspace = openWorkspace({ cwd: made.root });
  workspace.settings = { ...workspace.settings, agent: { command: process.execPath, args: [FAKE], ...agent } };
  // The record files of the conversations are looked for under a directory of the test, not under the home of the user.
  const recordHome = join(dir, 'home');
  const agentEnv = { ...process.env, FAKE_TURNS: JSON.stringify(turns), FAKE_REPORT: report, ...env };
  const sessions = createSessions(workspace, { ...statusWork(workspace, { env: agentEnv, usage, recordHome }), ...executionWork(workspace, { env: agentEnv, usage, recordHome }), ...hooks });
  Object.assign(held, { workspace, sessions });
  const db = workspace.db;
  /** The session `id` as the store holds it, with its record read. */
  const row = (id) => {
    const stored = db.prepare('SELECT * FROM session WHERE id = ?').get(id);
    return stored === undefined ? undefined : { ...stored, detail: JSON.parse(stored.detail) };
  };
  const item = (code) => db.prepare('SELECT * FROM item WHERE code = ? AND deleted_at IS NULL').get(code);
  return {
    root: made.root,
    workspace,
    sessions,
    feature,
    /** The document of the first task of the first feature, as `writeFeatureDoc` wrote it. */
    task: (code = 'TASK1.1') => join(suite, 'FT01', `${code}-${{ 'TASK1.1': 'build-page', 'TASK1.2': 'integrate' }[code]}.md`),
    run: (argv) => call(made.root, argv),
    row,
    view: (id) => sessions.get(id),
    item,
    events: (code) => db.prepare('SELECT * FROM event WHERE item_id = ? ORDER BY at, rowid').all(item(code).id),
    work: (code) => db.prepare('SELECT * FROM work_log WHERE item_id = ? ORDER BY started_at, rowid').all(item(code).id),
    report: () => JSON.parse(readFileSync(report, 'utf8')),
    /** Triggers the execution of `code` and returns the session. */
    start: (code = 'TASK1.1') => sessions.trigger({ action: 'execute', code }).session,
    /** The directory the record files of the conversations are looked for under, for the workspace of the test. */
    recordHome,
    /** Puts the record file of the first conversation of the fake agent in place — the command line keeps one for a conversation it saved. */
    keepRecordOf: (text = '{}') => {
      const dir = join(recordHome, '.codebuddy', 'projects', realpathSync(made.root).split(sep).filter((part) => part !== '').join('-'));
      mkdirSync(dir, { recursive: true });
      const file = join(dir, 'fake-session-1.jsonl');
      writeFileSync(file, text);
      return file;
    },
    /** Waits until the session `id` ended and returns its row. */
    ended: async (id) => {
      await until(() => row(id)?.status === 'ended', { what: 'the session to end' });
      return row(id);
    },
  };
}

test('交给 agent 执行：the session claims the entry through the command layer — in progress, by the agent, from the page, with the session in the event — and opens the work session of the agent, which closes when the agent is done', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ text: '没有未完成的步骤' }] });
  const session = made.start();
  const ended = await made.ended(session.id);
  assert.equal(ended.status, 'ended');
  assert.equal(ended.detail.outcome, 'success', JSON.stringify(ended.detail));
  // The claim: the status, who brought it about, where it came from, and the session.
  assert.equal(made.item('TASK1.1').status, 'doing');
  const claim = made.events('TASK1.1').find((event) => event.kind === 'status' && event.to_status === 'doing');
  assert.deepEqual([claim.from_status, claim.to_status, claim.actor, claim.source, claim.session_id], ['todo', 'doing', 'agent', 'ui-agent', session.id]);
  // The work session of the agent opened with the claim and closed when the agent ended.
  const work = made.work('TASK1.1');
  assert.equal(work.length, 1);
  assert.deepEqual([work[0].actor, work[0].source, work[0].session_id, work[0].ended_at !== null], ['agent', 'ui-agent', session.id, true], JSON.stringify({ work, ended: ended.detail }));
  // Nothing of the document was changed by the fake agent; the completion was checked and nothing was written, for the steps are not done.
  assert.deepEqual(made.item('TASK1.1').status === 'doing', true);
  assert.equal(ended.detail.completion.conclusion, null);
  assert.deepEqual(ended.detail.execution, { step: 0, turns: 1, phase: 'idle', text: '没有未完成的步骤', limited: false });
});

test('交给 agent 执行：the agent process gets the session in its environment, and the commands it runs itself record the same session, the agent as the actor and the page as the source; the process has every tool and keeps its conversation', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ text: '好的' }] });
  const session = made.start();
  const ended = await made.ended(session.id);
  const report = made.report();
  assert.deepEqual([report.env.CODEBUDDY_SESSION_ID, report.env.ASDM_ACTOR, report.env.ASDM_SOURCE], [session.id, 'agent', 'ui-agent']);
  assert.equal(report.env.CODEBUDDY_IDE_SESSION, null);
  assert.equal(report.argv.includes('--tools'), false);
  assert.equal(report.argv.includes('--no-session-persistence'), false);
  assert.deepEqual(report.argv.slice(1, 3), ['--permission-mode', 'bypassPermissions']);
  // The conversation of the agent process is the agent session of the board's session, and its record is kept.
  assert.equal(ended.agent_session_id, 'fake-session-1');
  assert.deepEqual(ended.detail.record, { kept: true, agentSessionId: 'fake-session-1', file: null });
  // A command the agent runs itself — the command line in the environment the board hands it — records the same session.
  execFileSync(process.execPath, [SCRIPT, 'status', 'STEP1.1.1', 'done'], { cwd: made.root, env: { ...process.env, CODEBUDDY_SESSION_ID: session.id, ASDM_ACTOR: 'agent', ASDM_SOURCE: 'ui-agent' }, stdio: 'ignore' });
  const event = made.events('STEP1.1.1').find((entry) => entry.kind === 'status');
  assert.deepEqual([event.actor, event.source, event.session_id], ['agent', 'ui-agent', session.id]);
});

test('交给 agent 执行：the progress of a conversation of several turns is told as it happens — the step the agent is at — and every command it ran stands in the record with the tool and its input', { skip: NEEDS_SQLITE }, async (t) => {
  const seen = [];
  const made = await setup(t, { turns: [writing(1), writing(2), writing(3)], hooks: { onProgress: (view) => seen.push(view.detail.execution?.step) } });
  const session = made.start();
  const ended = await made.ended(session.id);
  // Three turns changed something and a fourth changed nothing: that ended the work.
  assert.deepEqual([ended.detail.execution.step, ended.detail.execution.turns, ended.detail.execution.limited], [3, 4, false]);
  // The step was told as it changed: 0 at the start, then 1, 2 and 3 — and nothing beyond.
  assert.deepEqual([...new Set(seen.filter((step) => step !== undefined))], [0, 1, 2, 3]);
  assert.deepEqual(
    ended.detail.commands.map((command) => [command.title, command.kind, command.input.content, command.output, command.turn]),
    [
      ['Write', 'edit', 'record 1', 'written', 1],
      ['Write', 'edit', 'record 2', 'written', 2],
      ['Write', 'edit', 'record 3', 'written', 3],
    ],
  );
  assert.equal(ended.detail.outcome, 'success');
});

test('交给 agent 执行：once the agent ended, the board goes through the action complete — an entry whose steps are done is completed at once, by the agent, from the page, with the session in the event', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ text: '三个步骤都做完了' }] });
  assert.equal((await made.run(['status', 'STEP1.1.1', 'done'])).code, 0);
  assert.equal((await made.run(['status', 'STEP1.1.2', 'done'])).code, 0);
  // Ticking the first step brought the task in progress from the command line; the work session of that command is ended, so that the entry is not claimed when the board comes to execute it.
  assert.equal((await made.run(['work', 'stop', 'TASK1.1'])).code, 0);
  const session = made.start();
  const ended = await made.ended(session.id);
  assert.equal(made.item('TASK1.1').status, 'done', JSON.stringify(ended.detail));
  const completion = made.events('TASK1.1').find((event) => event.kind === 'status' && event.to_status === 'done');
  assert.deepEqual([completion.from_status, completion.actor, completion.source, completion.session_id], ['doing', 'agent', 'ui-agent', session.id]);
  assert.equal(ended.detail.completion.by, 'children-done');
  assert.equal(ended.detail.completion.verification.ok, true);
  assert.equal(ended.detail.outcome, 'success');
});

test('交给 agent 执行：when the steps are not done the agent assesses whether the entry can be completed, and its conclusion stays with the session — nothing is written', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ text: '做了一部分' }, { text: '{"conclusion":"do_not_execute","reason":"STEP1.1.1 未勾选","suggestion":"先完成第一个步骤"}' }] });
  const session = made.start();
  const ended = await made.ended(session.id);
  assert.equal(made.item('TASK1.1').status, 'doing');
  assert.deepEqual([ended.detail.completion.by, ended.detail.completion.conclusion, ended.detail.completion.reason], ['agent', 'do_not_execute', 'STEP1.1.1 未勾选']);
  assert.equal(ended.detail.outcome, 'success');
});

test('交给 agent 执行：when the agent makes no progress the turn runs out of time — the work session closes, and what was changed meanwhile is listed in the result', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ hang: true }], agent: { noProgressTimeoutMs: 400, turnTimeoutMs: 2000 } });
  const session = made.start();
  await until(() => made.row(session.id)?.stage === 'executing', { what: 'the execution to begin' });
  // What the agent wrote meanwhile stands in the document of the task.
  appendFileSync(made.task('TASK1.1'), '\n实测记录（2026-12-22）：hang → **通过**\n');
  const ended = await made.ended(session.id);
  assert.equal(ended.detail.outcome, 'timeout');
  assert.match(ended.detail.failure.message, /没有进展/);
  assert.equal(made.work('TASK1.1')[0].ended_at !== null, true);
  assert.equal(ended.detail.workSessionsClosed, 1);
  // The document the agent wrote, the Plan and the ledger changed; nothing outside the documents did.
  const changed = ended.detail.result.changed;
  const taskPath = TASK_PATH;
  const diff = changed.find((file) => file.path === taskPath)?.diff;
  // The status the claim wrote into the frontmatter, and the record the agent wrote meanwhile.
  assert.deepEqual([diff.added.includes('实测记录（2026-12-22）：hang → **通过**'), diff.removed.includes('status: "todo"')], [true, true]);
  assert.equal(changed.find((file) => file.path === taskPath)?.document, true);
  assert.equal(ended.detail.result.outside.length, 0);
  assert.equal(ended.detail.result.ledger, true);
  assert.equal(alive(made.report().pid), false);
});

test('交给 agent 执行：a session that is cancelled while the agent works ends at once, its agent process is ended, the work session closes, and what the agent changed meanwhile is listed in its record', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ ...writing(1), delayMs: 15000 }] });
  const session = made.start();
  await until(() => made.sessions.live().get(session.id)?.commands?.length === 1, { what: 'the first command of the agent' });
  appendFileSync(made.task('TASK1.1'), '\n实测记录（2026-12-22）：cancelled → **通过**\n');
  const cancelled = made.sessions.cancel(session.id);
  assert.deepEqual([cancelled.status, cancelled.outcome], ['ended', 'cancelled']);
  await until(() => made.row(session.id).detail.result !== undefined, { what: 'the record of what the work left' });
  const ended = made.row(session.id);
  assert.equal(made.work('TASK1.1')[0].ended_at !== null, true);
  assert.equal(ended.detail.result.changed.some((file) => file.path === TASK_PATH), true);
  assert.deepEqual(ended.detail.commands.map((command) => command.title), ['Write']);
  assert.equal(made.sessions.locked().length, 0);
  await until(() => !alive(made.report().pid), { what: 'the agent process to end' });
});

test('交给 agent 执行：an entry that is claimed by someone else is not claimed again — the session ends as refused with what the rule stated and needs a person; carried through with a reason, it runs again and claims the entry', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ text: '第一次' }, { text: '第二次' }] });
  assert.equal((await made.run(['status', 'TASK1.1', 'doing'])).code, 0);
  const session = made.start();
  const refused = await made.ended(session.id);
  assert.equal(refused.detail.outcome, 'rejected');
  assert.match(refused.detail.conclusion.reason, /已被认领/);
  assert.deepEqual([refused.detail.claim.refused, refused.detail.claim.by.source], [true, 'cli']);
  assert.equal(made.view(session.id).attention, true);
  assert.equal(made.work('TASK1.1').length, 1);
  // Carried through with a reason: back to the queue, and the claim goes through.
  const again = made.sessions.force(session.id, { reason: '演示放行（DECISION1）' });
  assert.equal(again.status, 'queued');
  const ended = await made.ended(session.id);
  assert.equal(ended.detail.outcome, 'success');
  assert.equal(ended.detail.claim.forced, true);
  const work = made.work('TASK1.1').find((entry) => entry.session_id === session.id);
  assert.deepEqual([work.actor, work.source, work.ended_at !== null], ['agent', 'ui-agent', true]);
});

test('起草文档：the request names what is to be drafted — the Hotfix record of the requirement, or the tasks and the steps of a feature — in both languages, with the note of the person and how the commands of the skill are run', () => {
  const command = 'node /skills/asdm-backlogs/scripts/asdm-backlogs.mjs';
  const hotfix = executionRequestOf('zh-CN', { action: 'draft', facts: { code: 'REQ001', title: '演示需求', kind: 'req', path: RECORD_PATH }, note: '列太窄', command });
  for (const value of ['起草文档', '需求：REQ001 演示需求', RECORD_PATH, '说明：列太窄', '起草条目', 'hotfix create --req REQ001 --title', '问题、根因、修复、影响范围、验证、与特性的关系', `${command} sync`, '只回复文字说明改了什么']) assert.ok(hotfix.includes(value), `the request does not say ${value}`);
  // A record that does not exist yet is created first.
  const missing = executionRequestOf('zh-CN', { action: 'draft', facts: { code: 'REQ001', kind: 'req', path: null }, command });
  assert.ok(missing.includes(`Hotfix 记录还没有建出：先运行 ${command} hotfix create --req REQ001`));
  const feature = executionRequestOf('en-US', { action: 'draft', facts: { code: 'FT02', title: 'Export', kind: 'ft', kindWord: 'feature', path: FEATURE_PATH }, command });
  for (const value of ['Draft documents', 'Entry: FT02 Export(feature)', 'Task breakdown', 'Steps of execution and acceptance', `Then run ${command} sync.`]) assert.ok(feature.includes(value), `the request does not say ${value}`);
  const execute = executionRequestOf('en-US', { action: 'execute', facts: { code: 'TASK1.1', title: 'Build the page', kind: 'task', kindWord: 'task', path: FEATURE_PATH }, answer: 'Use the first layout', command });
  for (const value of ['Have the agent execute', 'from the first step that is not completed', 'status <step code> done', 'What a person answered the last question: Use the first layout', 'stop and ask']) assert.ok(execute.includes(value), `the request does not say ${value}`);
});

test('交给 agent 执行：the request the agent receives names the script of the skill where it lies — a path that does not exist had the real command line look for the script itself (the rehearsal of REQ000 TASK4D.9)', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ text: '没有未完成的步骤' }] });
  const session = made.start();
  await made.ended(session.id);
  const text = made.report().turns.map((turn) => turn.text).join('\n');
  const named = /node (\S+asdm-backlogs\.mjs)/.exec(text)?.[1];
  assert.ok(named !== undefined, 'the request does not name the script of the skill');
  assert.ok(existsSync(named), `the request names a script that is not there: ${named}`);
  assert.equal(realpathSync(named), realpathSync(SCRIPT));
});

test('起草文档：a draft of the Hotfix record has the agent write an entry into the record; once the session ended the entry is registered, and the result states the files that changed with the lines they gained and the entry the document gained', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ toolCalls: [{ toolCallId: 'w-1', title: 'Write', kind: 'edit', input: { file_path: HOTFIX_PATH }, output: 'ok', write: { file: HOTFIX_PATH, text: HOTFIX_DOCUMENT, append: false } }] }] });
  // Another document was changed before the session began — a step of a task was ticked, which Git states as a change already —; what the agent wrote is still told apart.
  assert.equal((await made.run(['status', 'STEP1.2.1', 'done'])).code, 0);
  const { session } = made.sessions.trigger({ action: 'draft', code: 'REQ001' });
  const ended = await made.ended(session.id);
  assert.equal(ended.detail.outcome, 'success', JSON.stringify(ended.detail));
  // The work session of the agent opened with the draft and closed when it ended; no status was written.
  const work = made.work('REQ001');
  assert.deepEqual([work.length, work[0].actor, work[0].source, work[0].session_id, work[0].ended_at !== null], [1, 'agent', 'ui-agent', session.id, true]);
  assert.equal(made.events('REQ001').some((event) => event.kind === 'status' && event.session_id === session.id), false);
  // The entry the agent wrote stands in its own document under `hotfix/` and is registered by the run of sync that follows.
  assert.equal(made.item('HOTFIX2')?.kind, 'hotfix');
  assert.deepEqual(ended.detail.result.entries.map((entry) => [entry.code, entry.kind, entry.title]), [
    ['HOTFIX2', 'hotfix', '导出的文件名不对'],
    ['HOTFIX2.1', 'step', '演示。'],
  ]);
  // The new document is stated with every line it gained; the document changed before the session is not told as a change of this session.
  const written = ended.detail.result.changed.find((file) => file.path === HOTFIX_PATH);
  assert.deepEqual([written.document, written.diff.added.includes('# HOTFIX2：导出的文件名不对'), written.diff.removed.length, ended.detail.result.changed.some((file) => file.path === storePath(made.root, made.task('TASK1.2')))], [true, true, 0, false]);
  assert.deepEqual([ended.detail.result.outside.length, ended.detail.result.check.ok, ended.detail.execution.turns, ended.detail.commands.length], [0, true, 2, 1]);
});

test('起草文档：a draft of a feature has the agent write a task with its steps into a document of its own in the directory of the feature, and they are registered once the session ended', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ toolCalls: [{ toolCallId: 'w-1', title: 'Write', kind: 'edit', input: { file_path: NEW_TASK_PATH }, output: 'ok', write: { file: NEW_TASK_PATH, text: TASK_DOCUMENT, append: false } }] }] });
  const { session } = made.sessions.trigger({ action: 'draft', code: 'FT01' });
  const ended = await made.ended(session.id);
  assert.equal(ended.detail.outcome, 'success', JSON.stringify(ended.detail));
  assert.deepEqual([made.item('TASK1.3')?.kind, made.item('STEP1.3.1')?.kind], ['task', 'step']);
  assert.deepEqual(ended.detail.result.entries.map((entry) => entry.code).sort(), ['STEP1.3.1', 'TASK1.3'], JSON.stringify(ended.detail.result));
  const document = ended.detail.result.changed.find((file) => file.path === NEW_TASK_PATH);
  assert.deepEqual([document.document, document.diff.added.includes('# TASK1.3: 第三页')], [true, true]);
});

test('起草文档：when the agent has nothing to draft it writes nothing, and the session ends as a success with no change to the documents', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ text: '没有可以起草的条目' }] });
  const { session } = made.sessions.trigger({ action: 'draft', code: 'REQ001' });
  const ended = await made.ended(session.id);
  assert.deepEqual([ended.detail.outcome, ended.detail.result.entries.length, ended.detail.result.changed.some((file) => file.document)], ['success', 0, false]);
  assert.equal(ended.detail.execution.text, '没有可以起草的条目');
});

test('起草文档：when check reports a problem after the agent wrote — a verification step without its expected output —, the session ends as failed and needs a person, and its result carries what check said', { skip: NEEDS_SQLITE }, async (t) => {
  // The document the agent writes lacks the expected output of its verification step: that is what check reports.
  const made = await setup(t, { turns: [{ toolCalls: [{ toolCallId: 'w-1', title: 'Write', kind: 'edit', input: { file_path: HOTFIX_PATH }, output: 'ok', write: { file: HOTFIX_PATH, text: HOTFIX_DOCUMENT.replace(/^  - expect: demo\n/m, ''), append: false } }] }] });
  const { session } = made.sessions.trigger({ action: 'draft', code: 'REQ001' });
  const ended = await made.ended(session.id);
  assert.deepEqual([ended.detail.outcome, ended.detail.failure.kind, ended.detail.result.check.ok, made.view(session.id).attention], ['failed', 'verification', false, true], JSON.stringify(ended.detail));
  assert.ok(ended.detail.result.check.lines.some((line) => line.includes('HOTFIX2.1') && line.includes('期望输出')), JSON.stringify(ended.detail.result.check.lines));
  assert.deepEqual(ended.detail.failure.lines, ended.detail.result.check.lines);
});

test('同一特性只跑一个：two executions in one feature run one after the other — the second waits in the queue while the first works, and the entries stay locked until each session ended', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ ...writing(1), delayMs: 800 }, { text: 'done' }] });
  const first = made.start('TASK1.1');
  const second = made.start('TASK1.2');
  await until(() => made.row(first.id)?.stage === 'executing', { what: 'the first execution to begin' });
  assert.deepEqual([made.row(second.id).status, made.row(second.id).stage], ['queued', 'waiting']);
  // While both are open, one feature never has two executions at once; the entry of each stays locked until its session ended.
  let together = 0;
  while (made.row(second.id).status !== 'ended') {
    together = Math.max(together, made.sessions.open().filter((session) => session.stage === 'executing').length);
    if (made.row(first.id).status !== 'ended') assert.equal(made.sessions.locked().some((lock) => lock.itemId === made.item('TASK1.1').id), true);
    await sleep(10);
  }
  assert.equal(together, 1);
  const ended = await made.ended(second.id);
  assert.deepEqual([made.row(first.id).detail.outcome, ended.detail.outcome], ['success', 'success']);
  const began = new Date(ended.detail.stages.find((stage) => stage.stage === 'executing').at).getTime();
  assert.ok(began >= new Date(made.row(first.id).ended_at).getTime());
  assert.equal(made.sessions.locked().length, 0);
});

test('同一特性只跑一个：executions of two features run at once — each with an agent process of its own', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await setup(t, { turns: [{ ...writing(1), delayMs: 800 }, { text: 'done' }] });
  const one = made.start('TASK1.1');
  const two = made.start('TASK2.1');
  let together = 0;
  while (made.row(one.id).status !== 'ended' || made.row(two.id).status !== 'ended') {
    together = Math.max(together, made.sessions.open().filter((session) => session.stage === 'executing').length);
    await sleep(10);
  }
  assert.equal(together, 2);
  assert.deepEqual([made.row(one.id).detail.outcome, made.row(two.id).detail.outcome], ['success', 'success'], JSON.stringify([made.row(one.id).detail.failure, made.row(two.id).detail.failure, made.row(two.id).detail.result?.check]));
});

test('对话记录的保留：an execution keeps the record file of its conversation and states where it lies; a status action is told of its record to read the usage from and keeps no record — that is the place the usage is read from', { skip: NEEDS_SQLITE }, async (t) => {
  const usage = [];
  const made = await setup(t, { turns: [{ text: '{"conclusion":"execute","reason":""}' }], usage: (session, turn) => usage.push([session.action, turn.keep, turn.recordFile, turn.turn]) });
  const file = made.keepRecordOf();
  assert.equal((await made.run(['status', 'STEP1.1.1', 'done'])).code, 0);
  assert.equal((await made.run(['status', 'STEP1.1.2', 'done'])).code, 0);
  const { session: assessed } = made.sessions.trigger({ action: 'complete', code: 'TASK1.1' });
  assert.equal((await made.ended(assessed.id)).detail.outcome, 'success');
  const executed = made.start('TASK1.2');
  const ended = await made.ended(executed.id);
  // A status action reads the usage from the record of its one turn and keeps no record; an execution reads it from every turn and keeps the record.
  assert.deepEqual(usage, [['complete', false, file, 1], ['execute', true, file, 1], ['execute', true, file, 2]]);
  assert.deepEqual(ended.detail.record, { kept: true, agentSessionId: 'fake-session-1', file });
  assert.equal(ended.agent_session_id, 'fake-session-1');
  assert.equal(made.row(assessed.id).detail.record, undefined);
  assert.equal(existsSync(file), true);
});

test('执行过的命令：a tool call the command line only announced is no command yet — it becomes one when the call is stated in full, a tool that only reads never does, and what a tool produced comes with the update that ends its call, not with the pieces of its arguments', () => {
  const changes = [];
  const { state, follow } = followExecution(() => changes.push(state.step));
  // The shape of the messages of the command line: an announcement, updates that stream the arguments in, the call stated in full, and the update that ends it.
  const call = (update, meta = {}) => ({ method: 'session/update', params: { sessionId: 's', update: { ...update, _meta: { 'codebuddy.ai/toolName': 'Bash', ...meta } } } });
  const id = 'call_1';
  follow(call({ sessionUpdate: 'tool_call', toolCallId: id, title: 'Bash', kind: 'other', status: 'in_progress', rawInput: {} }));
  assert.deepEqual([state.step, state.commands.length], [0, 0]);
  follow(call({ sessionUpdate: 'tool_call_update', toolCallId: id, rawInput: { command: '' }, content: [{ type: 'content', content: { type: 'text', text: '{"command": "' } }] }));
  follow(call({ sessionUpdate: 'tool_call_update', toolCallId: id, rawInput: { command: 'echo alpha-one' }, content: [{ type: 'content', content: { type: 'text', text: 'echo alpha-one"}' } }] }));
  assert.deepEqual([state.step, state.commands.length], [0, 0]);
  follow(call({ sessionUpdate: 'tool_call', toolCallId: id, title: '`echo alpha-one`', kind: 'execute', status: 'pending', rawInput: { command: 'echo alpha-one', description: '输出' } }, { 'codebuddy.ai/toolArgumentsComplete': true }));
  assert.deepEqual([state.step, state.commands.map((command) => [command.title, command.kind, command.input.command, command.output])], [1, [['`echo alpha-one`', 'execute', 'echo alpha-one', '']]]);
  follow(call({ sessionUpdate: 'tool_call_update', toolCallId: id, status: 'completed', content: [] }, { 'codebuddy.ai/rawResponse': { exitCode: 0, stdout: 'alpha-one\n', stderr: '' } }));
  assert.deepEqual([state.commands[0].output, state.commands[0].exitCode, state.commands[0].status], ['alpha-one\n', 0, 'completed']);
  // A tool that only reads is stated in full and still is no step of the work.
  follow(call({ sessionUpdate: 'tool_call', toolCallId: 'call_2', title: 'Read', kind: 'other', status: 'in_progress', rawInput: {} }, { 'codebuddy.ai/toolName': 'Read' }));
  follow(call({ sessionUpdate: 'tool_call', toolCallId: 'call_2', title: 'Read /ws/x.md', kind: 'read', status: 'pending', rawInput: { file_path: '/ws/x.md' } }, { 'codebuddy.ai/toolName': 'Read', 'codebuddy.ai/toolArgumentsComplete': true }));
  follow(call({ sessionUpdate: 'tool_call_update', toolCallId: 'call_2', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'the file' } }] }, { 'codebuddy.ai/toolName': 'Read' }));
  assert.deepEqual([state.step, state.commands.length], [1, 1]);
  // A tool call the fake agent of the tests sends — stated at once, by its kind — is a command from its first message.
  follow({ method: 'session/update', params: { sessionId: 's', update: { sessionUpdate: 'tool_call', toolCallId: 'call_3', title: 'Write', kind: 'edit', status: 'in_progress', rawInput: { file_path: 'x' } } } });
  assert.deepEqual([state.step, state.commands[1].title, state.commands[1].turn], [2, 'Write', 1]);
  assert.deepEqual(changes, [1, 1, 2]);
  // The phases the agent goes through are told when they change.
  follow({ method: 'session/update', params: { sessionId: 's', update: { sessionUpdate: 'session_info_update', _meta: { 'codebuddy.ai/agentPhase': { phase: 'tool_executing' } } } } });
  assert.equal(state.phase, 'tool_executing');
});
