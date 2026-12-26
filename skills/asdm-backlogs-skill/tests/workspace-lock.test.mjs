// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CommandError } from '../scripts/lib/options.mjs';
import { lockFile, withWorkspaceLock } from '../scripts/lib/workspace-lock.mjs';
import { LEGACY_FEATURE, makeSuite, makeWorkspace, NEEDS_SQLITE, reconfirm } from './helpers.mjs';

const CLI = fileURLToPath(new URL('../scripts/asdm-backlogs.mjs', import.meta.url));
const LOCK = fileURLToPath(new URL('../scripts/lib/workspace-lock.mjs', import.meta.url));

/** Runs the command line in a process of its own, as processes write beside each other in a workspace; returns its exit code and output. */
function start(cwd, args) {
  const child = spawn(process.execPath, [CLI, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (text) => (stdout += text));
  child.stderr.setEncoding('utf8').on('data', (text) => (stderr += text));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, stdout, stderr })));
}

/** Starts a process that holds the lock of the workspace at `paths` for `ms` milliseconds; resolves once the lock file is there. */
async function holdElsewhere(paths, ms) {
  const child = spawn(process.execPath, [
    '--input-type=module',
    '-e',
    `import { withWorkspaceLock } from ${JSON.stringify(LOCK)}; withWorkspaceLock(${JSON.stringify(paths)}, () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${ms}));`,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  const file = lockFile(paths);
  for (let waited = 0; !existsSync(file); waited += 20) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (waited > 10_000) throw new Error('the other process did not take the lock');
  }
  return child;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('the lock is created for a section, taken again inside it, and removed afterwards', (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  // A data directory that does not exist yet is created with the lock.
  const paths = { data: join(root, 'data') };
  const file = lockFile(paths);
  let inside = false;
  const written = withWorkspaceLock(paths, () => {
    inside = existsSync(file);
    // A section inside a section — the ledger is exported inside a command — runs on the lock this process holds.
    return withWorkspaceLock(paths, () => readFileSync(file, 'utf8'));
  });
  assert.equal(inside, true);
  assert.equal(written, `${process.pid}\n`);
  assert.equal(existsSync(file), false);
  // An error inside the section releases the lock as well.
  assert.throws(() => withWorkspaceLock(paths, () => { throw new Error('inside'); }), /^Error: inside$/);
  assert.equal(existsSync(file), false);
  assert.equal(withWorkspaceLock(paths, () => 42), 42);
});

test('a lock another process holds is waited for: the one that comes later writes after the earlier one', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const holder = await holdElsewhere({ data: join(suite.root, '.asdm', 'workspace', '.data') }, 800);
  t.after(() => holder.kill());
  const before = suite.read(suite.task1);
  const began = Date.now();
  const later = await start(suite.root, ['status', 'STEP1.1.1', 'done']);
  assert.equal(later.code, 0, later.stderr);
  // Only the box of the step the command names is checked in the document of its task — and, as it is the first step, the status of the task; nothing else in the document changes.
  assert.equal(suite.read(suite.task1), before.replace('status: "todo"', 'status: "doing"').replace('- [ ] **STEP1.1.1**', '- [x] **STEP1.1.1**'));
  // It waited for the other process to release the lock: close to the 800 milliseconds that one holds it.
  assert.ok(Date.now() - began >= 500, `the command ended after ${Date.now() - began} milliseconds`);
  assert.equal((await holder).exitCode, 0);
});

test('a command that cannot get the lock in time ends with exit code 1 and says that another process is writing', async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const paths = { data: root };
  const file = lockFile(paths);
  // A lock file that is young: the process that holds it is still writing.
  writeFileSync(file, '123\n');
  for (const [lang, message] of [
    ['zh-CN', /^另一个进程正在写入工作区，等待 1 秒后仍没有完成；稍后再试$/],
    ['en-US', /^another process is writing the workspace and did not finish within 1 second\(s\); try again later$/],
  ]) {
    let ran = false;
    assert.throws(
      () => withWorkspaceLock(paths, () => { ran = true; }, { lang, waitMs: 600, retryMs: 20 }),
      (error) => error instanceof CommandError && error.exitCode === 1 && message.test(error.message),
    );
    assert.equal(ran, false);
  }
  // The lock of the other process is left to it.
  assert.equal(readFileSync(file, 'utf8'), '123\n');
});

test('a lock file left behind by a process that exited is taken away, a young one is not', (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const paths = { data: root };
  const file = lockFile(paths);
  writeFileSync(file, '4242\n');
  const old = new Date(Date.now() - 31 * 1000);
  utimesSync(file, old, old);
  let ran = false;
  assert.equal(withWorkspaceLock(paths, () => { ran = true; return 'in'; }), 'in');
  assert.equal(ran, true);
  assert.equal(existsSync(file), false);
  writeFileSync(file, '4242\n');
  assert.throws(() => withWorkspaceLock(paths, () => {}, { waitMs: 60, retryMs: 20 }));
  assert.equal(existsSync(file), true);
});

/** A task of REQ001 with forty steps, all not started: a document eight processes write into at once. */
const WIDE_TASK = `---
schema: 1
kind: "task"
code: "TASK1.3"
title: "并发写入"
status: "todo"
review: "confirmed"
reviewed_at: "2026-12-19T10:00:00.000Z"
reviewed_by: "user"
decision: "DECISION1"
feature: "FT01"
depends_on: []
owner: "Lei Xu"
assignee: "agent"
estimate_agent_hours: 0
estimate_human_hours: 0
---

# TASK1.3: 并发写入

#### 执行和验收步骤

${Array.from({ length: 40 }, (_, index) => `- [ ] **STEP1.3.${index + 1}** (static · 步骤)：步骤 1.3.${index + 1}。`).join('\n')}
`;

test('eight processes write eight different steps of the same document at once, five rounds: every round the document, the store and the ledger are complete', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const wide = suite.file('FT01', 'TASK1.3-wide.md');
  writeFileSync(wide, WIDE_TASK);
  assert.equal((await suite.run(['sync'])).code, 0);
  // The document was confirmed with the fingerprint of its plan content, as the execution gate needs.
  await reconfirm(suite, 'TASK1.3');
  const data = join(suite.root, '.asdm', 'workspace', '.data');
  for (let round = 1; round <= 5; round += 1) {
    // The processes start at once; each writes a check into the same document.
    const first = (round - 1) * 8 + 1;
    const results = await Promise.all(Array.from({ length: 8 }, (_, index) => start(suite.root, ['status', `STEP1.3.${first + index}`, 'done'])));
    assert.deepEqual(results.map((result) => result.code), [0, 0, 0, 0, 0, 0, 0, 0], results.map((result) => result.stderr).join(''));
    const document = suite.read(wide);
    // In the document every step of the round is checked, and nothing that was checked before is lost.
    assert.equal((document.match(/^- \[x\] \*\*STEP1\.3\./gm) ?? []).length, 8 * round, `round ${round}: the document`);
    assert.equal((document.match(/^- \[ \] \*\*STEP1\.3\./gm) ?? []).length, 40 - 8 * round);
    // In the store every step of the round is completed.
    const done = suite.rows('item').filter((item) => item.kind === 'step' && item.status === 'done' && item.code.startsWith('STEP1.3.')).length;
    assert.equal(done, 8 * round, `round ${round}: the store`);
    // In the history as well: every step of the round has its event of the status done.
    const ledger = suite.read(suite.ledger).trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(ledger.filter((record) => record.table === 'event' && record.data.kind === 'status' && record.data.to_status === 'done' && record.data.code.startsWith('STEP1.3.')).length, 8 * round, `round ${round}: the ledger`);
    assert.equal(existsSync(join(data, 'backlogs.lock')), false);
  }
});

test('the lock file stays out of Git', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // The suite is a Git repository, as the management area of a real workspace is.
  if (spawnSync('git', ['init', '-q'], { cwd: suite.root }).status !== 0) return t.skip('git is not available');
  assert.equal((await suite.run(['status', 'STEP1.1.1', 'done'])).code, 0);
  // The rule is in the ignore file of the management area, and a lock file that is there is not shown by Git.
  const rules = readFileSync(join(suite.root, '.asdm', '.gitignore'), 'utf8').split('\n');
  assert.ok(rules.includes('workspace/.data/backlogs.lock'));
  const lock = join(suite.root, '.asdm', 'workspace', '.data', 'backlogs.lock');
  writeFileSync(lock, 'x');
  assert.equal(spawnSync('git', ['check-ignore', '-q', lock], { cwd: suite.root }).status, 0);
  const shown = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: suite.root }).stdout.toString();
  assert.equal(shown.includes('backlogs.lock'), false);
});
