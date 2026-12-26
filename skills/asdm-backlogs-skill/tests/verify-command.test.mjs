// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The verify command (Plan decision 69): the verification and the assertions of a step run in one shell, the evidence is kept, the record the tool captured is appended to the step, and a step with assertions is ticked only after they passed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { call, makeSuite, NEEDS_SQLITE } from './helpers.mjs';

const NEEDS_GIT = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return false;
  } catch {
    return 'git is not available';
  }
})();

/** The first step of TASK1.1 written in the block form with a verification, two assertions — the second one fails when `failing` is set — and a record. */
function stepText({ failing = false, assertions = true } = {}) {
  return [
    '- [ ] **STEP1.1.1** (build · 建页)：建出登录页。',
    '  - verify:',
    '      ```sh',
    '      ls .asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md',
    '      ```',
    '  - expect:',
    '      - 列出 Plan 文档',
    ...(assertions ? ['  - assert:', '      - test -f .asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md', `      - test ${failing ? '!' : ''}-f .asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md`] : []),
    '  - record:',
    '      - 2026-12-25 10:30+08:00 · agent · 通过 · 示例记录',
    '',
  ].join('\n');
}

/** Rewrites the first step of TASK1.1 in the document. */
function writeStep(suite, options) {
  const text = readFileSync(suite.task1, 'utf8');
  const start = text.search(/- \[[ x]\] \*\*STEP1\.1\.1\*\*/);
  const end = text.indexOf('- [ ] **STEP1.1.2**');
  writeFileSync(suite.task1, `${text.slice(0, start)}${stepText(options)}${text.slice(end)}`);
}

/** Commits the management area and confirms the overview of the feature and the two tasks by a person; returns the commit. */
async function confirm(suite, codes = ['FT01', 'TASK1.1', 'TASK1.2']) {
  const area = join(suite.root, '.asdm');
  const git = (...args) => execFileSync('git', ['-C', area, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { stdio: 'ignore' });
  if (!existsSync(join(area, '.git'))) git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'state');
  for (const code of codes) assert.equal((await call(suite.root, ['review', 'passed', code, '--decision', 'DECISION1', '--quote', '确认样例'])).code, 0);
  return execFileSync('git', ['-C', area, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
}

test('verify：runs the verification and the assertions of a step in one shell, keeps the evidence with its fingerprint, appends the record the tool captured and records the event', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  writeStep(suite);
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const commit = await confirm(suite);
  // The step states assertions: it is not ticked before the tool ran them.
  const early = await call(suite.root, ['status', 'STEP1.1.1', 'done']);
  assert.equal(early.code, 1);
  assert.ok(early.stderr.includes('STEP1.1.1 带断言，勾选之前要先运行 asdm-backlogs verify STEP1.1.1，并且最近一条工具捕获的实测记录是「通过」（现在还没有工具捕获的记录）'), early.stderr);
  const result = await call(suite.root, ['verify', 'STEP1.1.1']);
  assert.equal(result.code, 0, result.stderr);
  const archive = join(suite.suite, 'FT01', 'artifacts', 'TASK1.1');
  const files = readdirSync(archive).filter((name) => /^TASK1\.1-verify-STEP1\.1\.1-\d{12}\.log(\.sha256)?$/.test(name)).sort();
  assert.deepEqual(files.map((name) => name.endsWith('.sha256')), [false, true]);
  assert.equal(result.stdout.trim(), `STEP1.1.1：通过（断言 2/2；证据 .asdm/workspace/backlogs/REQ001/FT01/artifacts/TASK1.1/${files[0]}）`);
  const evidence = readFileSync(join(archive, files[0]), 'utf8');
  for (const line of ['step: STEP1.1.1', 'task: TASK1.1', `commit: ${commit}`, 'working tree: 有未提交的改动', 'conclusion: 通过', 'assertions: 2/2', '--- verification ---', 'ls .asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md', '--- assertion 2 ---', 'REQ001-Plan-demo.md', 'verify=0', 'assert-0=0', 'assert-1=0']) assert.ok(evidence.includes(line), line);
  assert.equal(evidence.includes('__ASDM_BACKLOGS_EXIT__'), false);
  // The fingerprint of the evidence file is kept beside it.
  const { createHash } = await import('node:crypto');
  assert.equal(readFileSync(join(archive, files[1]), 'utf8'), `${createHash('sha256').update(evidence).digest('hex')}  ${files[0]}\n`);
  // The record the tool captured is appended to the step in the form of a log, and the event is recorded.
  const text = readFileSync(suite.task1, 'utf8');
  assert.match(text, /- record:\n      - 2026-12-25 10:30\+08:00 · agent · 通过 · 示例记录\n      - \d{4}-\d{2}-\d{2}T[\d:]+[+-]\d{2}:\d{2} · tool · 通过 · 断言 2\/2；证据 TASK1\.1-verify-STEP1\.1\.1-\d{12}\.log；提交 [0-9a-f]{7,}；工作区 有未提交的改动\n/);
  const event = suite.rows('event').find((row) => row.kind === 'verify');
  assert.deepEqual([event.code, event.who, event.reason], ['STEP1.1.1', 'tool', 'passed: assertions 2/2; evidence ' + files[0]]);
  // Now the step can be ticked.
  const ticked = await call(suite.root, ['status', 'STEP1.1.1', 'done']);
  assert.equal(ticked.code, 0, ticked.stderr);
});

test('verify：a failing assertion gives the conclusion failed and the exit code 1; the step is ticked then only with a reason that cites a decision; a step without assertions is unasserted and needs no verification', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  writeStep(suite, { failing: true });
  await call(suite.root, ['sync']);
  await confirm(suite);
  const failed = await call(suite.root, ['verify', 'STEP1.1.1']);
  assert.equal(failed.code, 1);
  assert.equal(failed.stdout.trim().startsWith('STEP1.1.1：未通过（断言 1/2；证据 '), true, failed.stdout);
  const refused = await call(suite.root, ['status', 'STEP1.1.1', 'done']);
  assert.equal(refused.code, 1);
  assert.ok(refused.stderr.includes('（最近一条是「未通过」）'), refused.stderr);
  const noDecision = await call(suite.root, ['status', 'STEP1.1.1', 'done', '--force', '--reason', 'just because']);
  assert.equal(noDecision.code, 2);
  const carried = await call(suite.root, ['status', 'STEP1.1.1', 'done', '--force', '--reason', '按 DECISION1 放行']);
  assert.equal(carried.code, 0, carried.stderr);
  // A step that states no assertion: the tool records that it is unasserted, and the step is ticked without a verification.
  writeStep(suite, { assertions: false });
  writeFileSync(suite.task1, readFileSync(suite.task1, 'utf8').replace('- [x] **STEP1.1.1**', '- [ ] **STEP1.1.1**'));
  await call(suite.root, ['sync']);
  await confirm(suite);
  const unasserted = await call(suite.root, ['verify', 'STEP1.1.1']);
  { const ticked = await call(suite.root, ['status', 'STEP1.1.1', 'done']); assert.equal(ticked.code, 0, ticked.stderr); }
  assert.equal(unasserted.stdout.trim().startsWith('STEP1.1.1：未断言（断言 0/0；证据 '), true, unasserted.stdout);
  assert.equal((await call(suite.root, ['status', 'STEP1.1.1', 'done'])).code, 0);
  assert.equal(existsSync(join(suite.suite, 'FT01', 'artifacts', 'TASK1.1')), true);
});

test('verify：what is not a step, a step that is not in the index and a missing code are refused', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await call(suite.root, ['verify', 'TASK1.1'])).code, 1);
  assert.equal((await call(suite.root, ['verify', 'STEP9.9.9'])).code, 1);
  assert.equal((await call(suite.root, ['verify'])).code, 2);
});
