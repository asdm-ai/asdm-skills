// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The status command on the layout of feature 4G: the status is written into the frontmatter of the document of the entry, or into the box of a step; the execution gate of Plan decision 69 and the identity of Plan decision 70.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { setStatusOf, status } from '../scripts/lib/cli-status.mjs';
import { CommandError } from '../scripts/lib/options.mjs';
import { call, makeSuite, NEEDS_SQLITE } from './helpers.mjs';

/** Whether Git is there; a test that needs it is skipped when it is not. */
const NEEDS_GIT = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return false;
  } catch {
    return 'git is not available';
  }
})();

/** The lines of a document that differ between two texts. */
function changedLines(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  return b.map((line, index) => [line, index]).filter(([line, index]) => line !== a[index]).map(([, index]) => index + 1);
}

/** Makes the management area a Git repository and commits everything that is there; returns the short number of the commit. */
function commitArea(root) {
  const area = join(root, '.asdm');
  const git = (...args) => execFileSync('git', ['-C', area, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { stdio: 'ignore' });
  if (!exists(area)) git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'state');
  return execFileSync('git', ['-C', area, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
}
const exists = (area) => existsSync(join(area, '.git'));

/** Confirms the documents of a feature and of a task by a person — the decision of the sample, its words — once they are committed; returns the commit the documents were confirmed in. */
async function confirmByPerson(suite, codes = ['FT01', 'TASK1.1']) {
  const commit = commitArea(suite.root);
  for (const code of codes) assert.equal((await call(suite.root, ['review', 'passed', code, '--decision', 'DECISION1', '--quote', '确认样例'])).code, 0);
  return commit;
}

const eventsOf = (suite, code) => suite.rows('event').filter((event) => event.code === code).map((event) => [event.kind, event.from_status, event.to_status, event.actor, event.who, event.reason]);

test('status：the status of a task is written into the frontmatter of its document — the body stays as it was —, into the index with its event, and the ledger is exported', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const before = readFileSync(suite.task1, 'utf8');
  const result = await call(suite.root, ['status', 'TASK1.1', 'todo']);
  assert.equal(result.code, 0, result.stderr);
  // The entry has the status already: nothing is written.
  assert.equal(result.stdout.trim(), 'TASK1.1已经是 ⬜ 待开始');
  assert.equal(readFileSync(suite.task1, 'utf8'), before);
  // Blocked needs no reason, cancelled may state one; the words of the working language are taken as well as the codes.
  const blocked = await call(suite.root, ['status', 'TASK1.1', 'blocked', '--reason', 'waiting for the design']);
  assert.equal(blocked.stdout.trim(), 'TASK1.1：⬜ 待开始 → ⛔ 阻塞');
  const after = readFileSync(suite.task1, 'utf8');
  assert.deepEqual(changedLines(before, after), [6]);
  assert.match(after.split('\n')[5], /^status: "blocked"$/);
  assert.equal(suite.item('TASK1.1').status, 'blocked');
  assert.deepEqual(eventsOf(suite, 'TASK1.1'), [['status', 'todo', 'blocked', 'agent', null, 'waiting for the design']]);
  assert.ok(readFileSync(suite.ledger, 'utf8').includes('"code":"TASK1.1"'));
  const words = await call(suite.root, ['status', 'TASK1.1', '待开始']);
  assert.equal(words.stdout.trim(), 'TASK1.1：⛔ 阻塞 → ⬜ 待开始');
  // A Hotfix entry states its status with its own words.
  const hotfix = await call(suite.root, ['status', 'HOTFIX1', 'todo']);
  assert.equal(hotfix.stdout.trim(), 'HOTFIX1：🔶 进行中 → ⬜ 待开始');
  assert.match(readFileSync(suite.hotfix, 'utf8').split('\n')[5], /^status: "todo"$/);
  // A Hotfix entry is landed only when every verification step of it is completed.
  const landed = await call(suite.root, ['status', 'HOTFIX1', 'done']);
  assert.equal(landed.code, 1);
  assert.ok(landed.stderr.includes('HOTFIX1 不能设为 ✅ 已完成：它下面的条目还没有全部完成：HOTFIX1.1'), landed.stderr);
  // A requirement takes a status like every entry (Plan decision 92): it is written into the frontmatter of its Plan.
  const requirement = await call(suite.root, ['status', 'REQ001', 'doing']);
  assert.equal(requirement.code, 0, requirement.stderr);
  assert.match(readFileSync(suite.plan, 'utf8'), /^status: "doing"$/m);
});

test('status：a step is ticked in the document that holds it; ticking the first step of a task brings the task in progress, and ticking its last step does not complete it', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  await confirmByPerson(suite, ['FT01', 'TASK1.1']);
  const before = readFileSync(suite.task1, 'utf8');
  const first = await call(suite.root, ['status', 'STEP1.1.1', 'done']);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(first.stdout.trim(), 'STEP1.1.1：⬜ 待开始 → ✅ 已完成');
  // Only the line of the box changed, and the frontmatter of the task states that it is in progress.
  const after = readFileSync(suite.task1, 'utf8');
  const stepLine = before.split('\n').findIndex((line) => line.includes('**STEP1.1.1**')) + 1;
  assert.deepEqual(changedLines(before, after), [6, stepLine]);
  assert.equal(after.split('\n')[stepLine - 1], '- [x] **STEP1.1.1** (build · 建页)：建出登录页。');
  assert.match(after.split('\n')[5], /^status: "doing"$/);
  assert.equal(suite.item('TASK1.1').status, 'doing');
  assert.deepEqual(eventsOf(suite, 'TASK1.1').filter((event) => event[0] === 'status'), [['status', 'todo', 'doing', 'agent', null, null]]);
  assert.equal(suite.rows('work_log').filter((work) => work.code === 'TASK1.1' && work.actor === 'agent').length, 1);
  // The last step does not complete the task.
  const last = await call(suite.root, ['status', 'STEP1.1.2', 'done']);
  assert.equal(last.stdout.trim(), 'STEP1.1.2：⬜ 待开始 → ✅ 已完成');
  assert.equal(suite.item('TASK1.1').status, 'doing');
  // A box that is ticked is taken back with todo.
  const back = await call(suite.root, ['status', 'STEP1.1.2', 'todo']);
  assert.equal(back.stdout.trim(), 'STEP1.1.2：✅ 已完成 → ⬜ 待开始');
  assert.equal(readFileSync(suite.task1, 'utf8').split('\n').some((line) => line.startsWith('- [ ] **STEP1.1.2**')), true);
});

test('status：a step is not ticked while an entry the task depends on is not completed — the tick is refused with the reason, and carried through only with a reason that cites a decision', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  // TASK1.2 depends on TASK1.1, which is not started; the dependency is part of the plan content, so it is written before the confirmation.
  writeFileSync(suite.task2, readFileSync(suite.task2, 'utf8').replace('feature: "FT01"', 'feature: "FT01"\ndepends_on:\n  - "TASK1.1"'));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  await confirmByPerson(suite, ['FT01', 'TASK1.2']);
  const ticked = await call(suite.root, ['status', 'STEP1.2.1', 'done']);
  assert.equal(ticked.code, 0, ticked.stderr);
  // A task that is not started yet is brought in progress by its first step only when what it depends on is completed.
  const blocked = await call(suite.root, ['status', 'TASK1.2', 'todo']);
  assert.equal(blocked.code, 0, blocked.stderr);
  const refused = await call(suite.root, ['status', 'STEP1.2.2', 'done']);
  assert.equal(refused.code, 1);
  assert.ok(refused.stderr.includes('STEP1.2.2 不能设为 ✅ 已完成：它的上游依赖还没有完成：TASK1.1（⬜ 待开始）'), refused.stderr);
  assert.equal(readFileSync(suite.task2, 'utf8').includes('- [ ] **STEP1.2.2**'), true);
  // A reason that cites no decision does not carry it through.
  const noDecision = await call(suite.root, ['status', 'STEP1.2.2', 'done', '--force', '--reason', 'because I say so']);
  assert.equal(noDecision.code, 2);
  assert.ok(noDecision.stderr.includes('the reason of --force has to cite a decision: DECISION<number>, or #<number>'), noDecision.stderr);
  const carried = await call(suite.root, ['status', 'STEP1.2.2', 'done', '--force', '--reason', '按 DECISION1 放行']);
  assert.equal(carried.code, 0, carried.stderr);
  assert.equal(carried.stdout.trim(), 'STEP1.2.2：⬜ 待开始 → ✅ 已完成（已放行：按 DECISION1 放行）');
  assert.deepEqual(eventsOf(suite, 'STEP1.2.2'), [['status', 'todo', 'done', 'agent', null, '按 DECISION1 放行']]);
});

test('执行的门槛：a task is not set in progress while the overview of its feature or its own document is not confirmed by a person — not confirmed, confirmed by an agent only, or changed after the review passed', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  // The overview and the task state a confirmation of a person without a fingerprint: that counts as changed after the review passed. The fingerprint `makeSuite` wrote with it is taken away.
  for (const path of [suite.feature, suite.task1]) writeFileSync(path, readFileSync(path, 'utf8').replace(/^reviewed_revision: .*\n/m, ''));
  const refused = await call(suite.root, ['status', 'TASK1.1', 'doing']);
  assert.equal(refused.code, 1);
  assert.ok(refused.stderr.includes('TASK1.1 不能设为 🔶 进行中：FT01 的文档在评审通过后被改动（评审通过时的提交 未知）；TASK1.1 的文档在评审通过后被改动（评审通过时的提交 未知）；确实需要放行时，用 --force --reason "<原因>"，原因里要引用一条决策（DECISION<编号>，或转换之前的 #<编号>）'), refused.stderr);
  assert.equal(suite.item('TASK1.1').status, 'todo');
  // The conclusion of an agent does not let it start.
  assert.equal((await call(suite.root, ['review', 'passed', 'FT01'])).code, 0);
  assert.equal((await call(suite.root, ['review', 'passed', 'TASK1.1'])).code, 0);
  const agent = await call(suite.root, ['status', 'TASK1.1', 'doing']);
  assert.ok(agent.stderr.includes('FT01 的文档由 agent 评审通过，人还没有确认（reviewed_by 不是 user）；TASK1.1 的文档由 agent 评审通过，人还没有确认（reviewed_by 不是 user）'), agent.stderr);
  // A document whose review is not confirmed at all.
  writeFileSync(suite.task1, readFileSync(suite.task1, 'utf8').replace('review: "confirmed"', 'review: "pending"'));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const pending = await call(suite.root, ['status', 'TASK1.1', 'doing']);
  assert.ok(pending.stderr.includes('FT01 的文档由 agent 评审通过，人还没有确认（reviewed_by 不是 user）；TASK1.1 的文档尚未经人确认（review 不是 confirmed）'), pending.stderr);
  // The confirmation of a person, recorded by an agent with the decision and its words once the documents are committed, lets it start.
  const commit = await confirmByPerson(suite);
  const allowed = await call(suite.root, ['status', 'TASK1.1', 'doing']);
  assert.equal(allowed.code, 0, allowed.stderr);
  assert.equal(allowed.stdout.trim(), 'TASK1.1：⬜ 待开始 → 🔶 进行中');
  const data = readFileSync(suite.task1, 'utf8').split('\n').slice(0, 12);
  assert.ok(data.includes(`reviewed_commit: "${commit}"`), data.join('\n'));
  assert.ok(data.some((line) => line.startsWith('reviewed_revision: "')));
  // A change to the plan content after the confirmation closes the gate again; a change of the status alone does not.
  writeFileSync(suite.task1, readFileSync(suite.task1, 'utf8').replace('建出登录页。', '建出登录页（改）。'));
  const changed = await call(suite.root, ['status', 'TASK1.1', 'doing']);
  assert.ok(changed.stderr.includes('TASK1.1 的文档在评审通过后被改动'), changed.stderr);
});

test('身份：a command line that declares nothing is an agent; an agent session names the agent; a person names themselves — the identity goes into the events and the work sessions and lets nothing through', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  await confirmByPerson(suite);
  // Nothing declared: an agent, with no name.
  assert.equal((await call(suite.root, ['status', 'TASK1.1', 'doing'])).code, 0);
  assert.deepEqual(eventsOf(suite, 'TASK1.1').at(-1), ['status', 'todo', 'doing', 'agent', null, null]);
  // An agent session declares the agent it is; the session is recorded when the environment names it.
  const agent = await call(suite.root, ['status', 'TASK1.1', 'todo'], { env: { ASDM_ACTOR: 'agent', ASDM_AGENT: 'codebuddy', CODEBUDDY_SESSION_ID: 'session-7' } });
  assert.equal(agent.code, 0, agent.stderr);
  const event = suite.rows('event').filter((row) => row.code === 'TASK1.1').at(-1);
  assert.deepEqual([event.actor, event.who, event.session_id], ['agent', 'codebuddy', 'session-7']);
  // A person in their own terminal declares themselves; the name is required.
  const nameless = await call(suite.root, ['status', 'TASK1.1', 'doing'], { env: { ASDM_ACTOR: 'human' } });
  assert.equal(nameless.code, 2);
  assert.ok(nameless.stderr.includes('ASDM_ACTOR is human: name the person in ASDM_USER'), nameless.stderr);
  const human = await call(suite.root, ['status', 'TASK1.1', 'doing'], { env: { ASDM_ACTOR: 'human', ASDM_USER: 'Lei Xu' } });
  assert.equal(human.code, 0, human.stderr);
  assert.deepEqual(eventsOf(suite, 'TASK1.1').at(-1), ['status', 'todo', 'doing', 'human', 'Lei Xu', null]);
  assert.deepEqual(suite.rows('work_log').filter((work) => work.code === 'TASK1.1').map((work) => [work.actor, work.who]), [['agent', null], ['human', 'Lei Xu']]);
  // A value that is not known is a usage error, and nothing changes.
  const before = readFileSync(suite.task1, 'utf8');
  const bogus = await call(suite.root, ['status', 'TASK1.1', 'todo'], { env: { ASDM_ACTOR: 'robot' } });
  assert.equal(bogus.code, 2);
  assert.equal(readFileSync(suite.task1, 'utf8'), before);
});

test('计时与确认：a person who starts a timer by hand is timed as a person; hours confirm gives the estimate and records the number a person confirms — an agent cannot confirm', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const started = await call(suite.root, ['work', 'start', 'TASK1.1'], { env: { ASDM_ACTOR: 'human', ASDM_USER: 'Lei Xu' } });
  assert.equal(started.code, 0, started.stderr);
  assert.deepEqual(suite.rows('work_log').filter((work) => work.code === 'TASK1.1').map((work) => [work.actor, work.who, work.ended_at]), [['human', 'Lei Xu', null]]);
  assert.equal((await call(suite.root, ['work', 'stop', 'TASK1.1'], { env: { ASDM_ACTOR: 'human', ASDM_USER: 'Lei Xu' } })).code, 0);
  // An agent does not confirm human hours.
  const agent = await call(suite.root, ['hours', 'confirm', 'TASK1.1']);
  assert.equal(agent.code, 1);
  assert.ok(agent.stderr.includes('hours confirm is for a person: declare it on the command line with ASDM_ACTOR=human and ASDM_USER=<name>'), agent.stderr);
  // A person confirms the number, or corrects it.
  const confirmed = await call(suite.root, ['hours', 'confirm', 'TASK1.1', '--human', '1.5'], { env: { ASDM_ACTOR: 'human', ASDM_USER: 'Lei Xu' } });
  assert.equal(confirmed.code, 0, confirmed.stderr);
  assert.equal(confirmed.stdout.trim(), 'TASK1.1：人工时估计 0 小时，确认 1.5 小时');
  const row = suite.rows('work_log').find((work) => work.source === 'confirm');
  assert.deepEqual([row.code, row.hours, row.actor, row.who], ['TASK1.1', 1.5, 'human', 'Lei Xu']);
  // A number of hours that is not one is a usage error.
  assert.equal((await call(suite.root, ['hours', 'confirm', 'TASK1.1', '--human', '-1'], { env: { ASDM_ACTOR: 'human', ASDM_USER: 'Lei Xu' } })).code, 2);
});

test('status：what is not well formed is refused before anything changes, and an entry that is not in the index is named', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const before = readFileSync(suite.task1, 'utf8');
  for (const [args, message] of [
    [['status', 'TASK1.1'], '1 argument(s) missing'],
    [['status', 'TASK1.1', 'paused'], 'a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language: paused'],
    [['status', 'TASK1.1', 'doing', '--nope'], 'unknown option: --nope'],
    [['status', 'TASK1.1', 'doing', '--force'], 'option --force takes --reason "<why>"'],
  ]) {
    const result = await call(suite.root, args);
    assert.equal(result.code, 2, args.join(' '));
    assert.ok(result.stderr.includes(message), `${args.join(' ')}: ${result.stderr}`);
  }
  const missing = await call(suite.root, ['status', 'TASK9.9', 'doing']);
  assert.equal(missing.code, 1);
  assert.ok(missing.stderr.includes('TASK9.9 is not in the index of the tracking store; run `asdm-backlogs sync` first'), missing.stderr);
  assert.equal(readFileSync(suite.task1, 'utf8'), before);
  // The library refuses the same way.
  const { openWorkspace } = await import('../scripts/lib/workspace.mjs');
  const workspace = openWorkspace({ cwd: suite.root });
  t.after(() => workspace.close());
  assert.throws(() => setStatusOf(workspace, { code: 'TASK9.9', word: 'doing' }), CommandError);
});

test('status：an English workspace takes the English words of a status and states the result in English', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t, { lang: 'en-US' });
  // Blocking needs a reason (Plan decision 93).
  const result = await call(suite.root, ['status', 'TASK1.1', 'blocked', '--reason', 'waiting for the design']);
  assert.equal(result.stdout.trim(), 'TASK1.1: ⬜ NOT STARTED → ⛔ BLOCKED');
  assert.equal((await call(suite.root, ['status', 'TASK1.1', 'Not started'])).stdout.trim(), 'TASK1.1: ⛔ BLOCKED → ⬜ NOT STARTED');
});

test('status：a step takes the five statuses — in progress, blocked and cancelled are written into the brackets of its line; a step that is started brings its task in progress, a step set back under a completed task brings the task back in progress, and a cancelled step counts as closed', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  await confirmByPerson(suite, ['FT01', 'TASK1.1']);
  const boxOf = (code) => readFileSync(suite.task1, 'utf8').split('\n').find((line) => line.includes(`**${code}**`)).match(/^- \[.\] \*\*STEP1\.1\.1\*\*/)[0];
  const run = async (...args) => (await call(suite.root, ['status', ...args])).stdout.trim();
  // In progress: the task that is not started comes into progress with the step, and a work session opens for the step.
  assert.equal(await run('STEP1.1.1', 'doing'), 'STEP1.1.1：⬜ 待开始 → 🔶 进行中');
  assert.equal(boxOf('STEP1.1.1'), '- [>] **STEP1.1.1**');
  assert.equal(suite.item('STEP1.1.1').status, 'doing');
  assert.equal(suite.item('TASK1.1').status, 'doing');
  assert.equal(suite.rows('work_log').filter((work) => work.code === 'STEP1.1.1' && work.ended_at === null).length, 1);
  // Blocked with its reason; the task stays in progress.
  assert.equal(await run('STEP1.1.1', 'blocked', '--reason', '等待接口'), 'STEP1.1.1：🔶 进行中 → ⛔ 阻塞');
  assert.equal(boxOf('STEP1.1.1'), '- [!] **STEP1.1.1**');
  assert.equal(suite.item('TASK1.1').status, 'doing');
  assert.equal(suite.rows('event').filter((event) => event.code === 'STEP1.1.1' && event.kind === 'status').at(-1).reason, '等待接口');
  // Cancelled, then not started again.
  assert.equal(await run('STEP1.1.1', 'cancelled'), 'STEP1.1.1：⛔ 阻塞 → ⊘ 已取消');
  assert.equal(boxOf('STEP1.1.1'), '- [-] **STEP1.1.1**');
  assert.equal(await run('STEP1.1.1', 'todo'), 'STEP1.1.1：⊘ 已取消 → ⬜ 待开始');
  assert.equal(boxOf('STEP1.1.1'), '- [ ] **STEP1.1.1**');
  assert.deepEqual(eventsOf(suite, 'STEP1.1.1').map((event) => event.slice(0, 3)), [['status', 'todo', 'doing'], ['status', 'doing', 'blocked'], ['status', 'blocked', 'cancelled'], ['status', 'cancelled', 'todo']]);
  // A cancelled step counts as closed: the task is completed once every other step is.
  await run('STEP1.1.1', 'cancelled');
  await run('STEP1.1.2', 'done');
  assert.equal((await call(suite.root, ['status', 'TASK1.1', 'done'])).code, 0);
  assert.equal(suite.item('TASK1.1').status, 'done');
  // A step set back under a completed task brings the task back in progress and records it.
  assert.equal(await run('STEP1.1.2', 'todo'), 'STEP1.1.2：✅ 已完成 → ⬜ 待开始');
  assert.equal(suite.item('TASK1.1').status, 'doing');
  assert.deepEqual(eventsOf(suite, 'TASK1.1').filter((event) => event[0] === 'status').at(-1).slice(0, 3), ['status', 'done', 'doing']);
  // A step blocked under a completed task does the same; a step cancelled under a completed task leaves the task completed.
  await run('STEP1.1.2', 'done');
  await run('TASK1.1', 'done');
  await run('STEP1.1.2', 'blocked', '--reason', '示例');
  assert.equal(suite.item('TASK1.1').status, 'doing');
  await run('STEP1.1.2', 'todo');
  await run('STEP1.1.2', 'done');
  await run('TASK1.1', 'done');
  await run('STEP1.1.2', 'cancelled');
  assert.equal(suite.item('TASK1.1').status, 'done');
});

test('执行的门槛：a step is not set in progress while the document of its task is not confirmed by a person — the gate of ticking it', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  // The task states a confirmation of a person without a fingerprint: that counts as changed after the review passed.
  writeFileSync(suite.task1, readFileSync(suite.task1, 'utf8').replace(/^reviewed_revision: .*\n/m, ''));
  const refused = await call(suite.root, ['status', 'STEP1.1.1', 'doing']);
  assert.equal(refused.code, 1);
  assert.ok(refused.stderr.includes('TASK1.1 的文档在评审通过后被改动'), refused.stderr);
  assert.equal(suite.item('STEP1.1.1').status, 'todo');
  assert.equal(suite.item('TASK1.1').status, 'todo');
  assert.equal(readFileSync(suite.task1, 'utf8').split('\n').some((line) => line.startsWith('- [>] **STEP1.1.1**')), false);
});

test('status：a requirement takes the five statuses like every entry — completed only once the entries under it are —, and blocking without a reason is refused', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const started = await call(suite.root, ['status', 'REQ001', 'doing']);
  assert.equal(started.code, 0, started.stderr);
  assert.equal(started.stdout.trim(), 'REQ001：⬜ 待开始 → 🔶 进行中');
  assert.match(readFileSync(suite.plan, 'utf8'), /^status: "doing"$/m);
  const completed = await call(suite.root, ['status', 'REQ001', 'done']);
  assert.equal(completed.code, 1);
  assert.ok(completed.stderr.includes('REQ001 不能设为 ✅ 已完成：它下面的条目还没有全部完成'), completed.stderr);
  // Blocking needs a reason (Plan decision 93).
  const blocked = await call(suite.root, ['status', 'TASK1.2', 'blocked']);
  assert.equal(blocked.code, 2);
  assert.equal(suite.item('TASK1.2').status, 'doing');
  const explained = await call(suite.root, ['status', 'TASK1.2', 'blocked', '--reason', '等待接口']);
  assert.equal(explained.code, 0, explained.stderr);
  assert.equal(suite.item('TASK1.2').status, 'blocked');
});

test('status：in an English workspace a status word is read whatever the case of its letters, and every word is written in capitals', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t, { lang: 'en-US' });
  const result = await call(suite.root, ['status', 'TASK1.2', 'not started']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'TASK1.2: 🔶 IN PROGRESS → ⬜ NOT STARTED');
});

test('work start --at / work stop --at：a work session is recorded after the fact at the moment named — for a task implemented together with another —; a moment in the future or one that cannot be read is refused (Plan decision 115)', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const started = await call(suite.root, ['work', 'start', 'TASK1.1', '--at', '2026-12-28T21:28:13+08:00', '--note', '与 TASK1.2 合并实现，补记']);
  assert.equal(started.code, 0, started.stderr);
  // The time is stated in the timezone of the machine, whatever it is set to.
  const local = (iso) => { const at = new Date(iso); const pad = (number) => String(number).padStart(2, '0'); return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`; };
  assert.equal(started.stdout.trim(), `TASK1.1：开始计时（${local('2026-12-28T13:28:13Z')}）`);
  // The session began at the moment named, with its note.
  assert.deepEqual(suite.rows('work_log').map((row) => [row.code, row.started_at, row.ended_at, row.note]), [['TASK1.1', '2026-12-28T13:28:13.000Z', null, '与 TASK1.2 合并实现，补记']]);
  const stopped = await call(suite.root, ['work', 'stop', 'TASK1.1', '--at', '2026-12-28T21:31:59+08:00']);
  assert.equal(stopped.code, 0, stopped.stderr);
  assert.deepEqual(suite.rows('work_log').map((row) => [row.code, row.started_at, row.ended_at]), [['TASK1.1', '2026-12-28T13:28:13.000Z', '2026-12-28T13:31:59.000Z']]);
  // The list states the session with its note.
  const listed = await call(suite.root, ['work', 'list']);
  assert.ok(listed.stdout.includes(`TASK1.1  ${local('2026-12-28T13:28:13Z')} → ${local('2026-12-28T13:31:59Z')} `) && listed.stdout.includes('与 TASK1.2 合并实现，补记'), listed.stdout);
  // The events of the work session state its moments and its reason.
  assert.deepEqual(suite.rows('event').filter((event) => event.kind === 'work').map((event) => [event.code, event.at, event.reason]), [['TASK1.1', '2026-12-28T13:28:13.000Z', '与 TASK1.2 合并实现，补记'], ['TASK1.1', '2026-12-28T13:31:59.000Z', null]]);
  // A moment in the future, or one that cannot be read, is refused and nothing is recorded.
  const future = await call(suite.root, ['work', 'start', 'TASK1.2', '--at', '2999-01-01T00:00:00+08:00']);
  assert.notEqual(future.code, 0);
  assert.match(future.stderr, /--at 要写一个不晚于现在的时间/);
  const unreadable = await call(suite.root, ['work', 'start', 'TASK1.2', '--at', 'yesterday']);
  assert.notEqual(unreadable.code, 0);
  assert.match(unreadable.stderr, /--at 要写一个不晚于现在的时间/);
  assert.equal(suite.rows('work_log').length, 1);
});
