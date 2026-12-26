// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The remove command deletes the documents of an entry and records it; the restore command takes them back from the history of Git.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { call, makeSuite, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

/** Whether Git is there; a test that needs it is skipped when it is not. */
const NEEDS_GIT = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return false;
  } catch {
    return 'git is not available';
  }
})();

/** Makes the management area a Git repository with one commit of everything that is there and returns the short number of the commit. */
function commitArea(root) {
  const area = join(root, '.asdm');
  const git = (...args) => execFileSync('git', ['-C', area, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { stdio: 'ignore' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'before');
  return execFileSync('git', ['-C', area, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
}

const eventsOf = (suite, code) => suite.rows('event').filter((event) => event.code === code).map((event) => [event.kind, event.actor, event.source]);

test('删除：without --yes nothing is deleted and the command says what it would delete', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const before = readFileSync(suite.task1, 'utf8');
  const result = await call(suite.root, ['remove', 'TASK1.1']);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes('TASK1.1 的任务文档将被删除，之后可以用 asdm-backlogs restore TASK1.1 --from <提交> 从 Git 历史取回；加 --yes 再运行一次才会执行'), result.stderr);
  assert.equal(readFileSync(suite.task1, 'utf8'), before);
  assert.deepEqual(eventsOf(suite, 'TASK1.1'), []);
});

test('删除：remove --yes deletes the document of a task, records the deletion of it and of its steps, and the index follows', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const result = await call(suite.root, ['remove', 'TASK1.1', '--yes']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.split('\n')[0], 'TASK1.1：已删除（连同它下面的 2 个条目）');
  assert.equal(existsSync(suite.task1), false);
  // The feature keeps its other task and its overview.
  assert.deepEqual(readdirSync(join(suite.suite, 'FT01')).sort(), ['REQ001-FT01-login.md', 'TASK1.2-integrate.md', 'artifacts']);
  assert.deepEqual(eventsOf(suite, 'TASK1.1'), [['deleted', 'agent', 'cli']]);
  assert.deepEqual(eventsOf(suite, 'STEP1.1.1'), [['deleted', 'agent', 'cli']]);
  assert.deepEqual(eventsOf(suite, 'STEP1.1.2'), [['deleted', 'agent', 'cli']]);
  // The index no longer holds the entry; the other documents are untouched.
  assert.equal(suite.item('TASK1.1'), undefined);
  assert.equal(suite.item('TASK1.2').code, 'TASK1.2');
  // The command states the deletion and nothing else: the index was built again without a problem.
  assert.deepEqual(result.stdout.trimEnd().split('\n'), ['TASK1.1：已删除（连同它下面的 2 个条目）']);
  // The entry is not in the index any more, so it cannot be removed again.
  const again = await call(suite.root, ['remove', 'TASK1.1', '--yes']);
  assert.equal(again.code, 1);
  assert.ok(again.stderr.includes('TASK1.1 is not in the index of the tracking store; run `asdm-backlogs sync` first'), again.stderr);
});

test('删除：a step is taken out of the document that holds it — its line and the lines of its parts —, and the task stays', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const result = await call(suite.root, ['remove', 'STEP1.2.2', '--yes']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.split('\n')[0], 'STEP1.2.2：已删除');
  const text = readFileSync(suite.task2, 'utf8');
  assert.equal(text.includes('STEP1.2.2'), false);
  assert.equal(text.includes('playwright-cli screenshot'), false);
  // The first step of the task, written in the block form, is still there in full.
  assert.ok(text.includes('- [ ] **STEP1.2.1** (static · 检查)：检查页面上的文字。'));
  assert.ok(text.includes('      - test -f src/pages/Login.tsx'));
  assert.equal(existsSync(suite.task2), true);
  assert.deepEqual(eventsOf(suite, 'STEP1.2.2'), [['deleted', 'agent', 'cli']]);
  assert.equal(suite.item('STEP1.2.2'), undefined);
  assert.equal(suite.item('TASK1.2').code, 'TASK1.2');
});

test('删除：a feature goes with its directory, a Hotfix entry with its document, a requirement with its directory', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await call(suite.root, ['remove', 'HOTFIX1', '--yes'])).code, 0);
  assert.equal(existsSync(suite.hotfix), false);
  assert.deepEqual(eventsOf(suite, 'HOTFIX1'), [['deleted', 'agent', 'cli']]);
  assert.deepEqual(eventsOf(suite, 'HOTFIX1.1'), [['deleted', 'agent', 'cli']]);
  assert.equal((await call(suite.root, ['remove', 'FT01', '--yes'])).code, 0);
  assert.equal(existsSync(join(suite.suite, 'FT01')), false);
  assert.deepEqual(suite.rows('item').map((row) => row.code), ['REQ001']);
  assert.equal((await call(suite.root, ['remove', 'REQ001', '--yes'])).code, 0);
  assert.equal(existsSync(suite.suite), false);
  assert.deepEqual(suite.rows('item'), []);
});

test('恢复：restore takes the documents of an entry back from a commit of the management area and records it', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  const commit = commitArea(suite.root);
  assert.equal((await call(suite.root, ['remove', 'TASK1.1', '--yes'])).code, 0);
  const result = await call(suite.root, ['restore', 'TASK1.1', '--from', commit]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.trim(), `TASK1.1：已恢复（2 个文件，取自提交 ${commit}）`);
  // The document is back as it was, with the test record that belongs to the task.
  assert.ok(existsSync(suite.task1));
  assert.ok(existsSync(join(suite.suite, 'FT01', 'artifacts', 'TASK1.1', 'TASK1.1-report.md')));
  assert.equal(suite.item('TASK1.1').code, 'TASK1.1');
  assert.deepEqual(eventsOf(suite, 'TASK1.1'), [['deleted', 'agent', 'cli'], ['restored', 'agent', 'cli'], ['created', 'unknown', 'document']]);
  // A step comes back with the document that holds it.
  assert.equal((await call(suite.root, ['remove', 'STEP1.2.2', '--yes'])).code, 0);
  const step = await call(suite.root, ['restore', 'STEP1.2.2', '--from', commit]);
  assert.equal(step.code, 0, step.stderr);
  assert.equal(readFileSync(suite.task2, 'utf8').includes('**STEP1.2.2**'), true);
  assert.equal(suite.item('STEP1.2.2').code, 'STEP1.2.2');
});

test('恢复：what cannot be taken back is reported — no commit named, a commit that is not there, an entry the commit holds no document of, a management area without Git', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const suite = await makeSuite(t);
  const commit = commitArea(suite.root);
  const missing = await call(suite.root, ['restore', 'TASK1.1']);
  assert.equal(missing.code, 2);
  assert.ok(missing.stderr.includes('restore names the commit to take the document from: --from <commit>'), missing.stderr);
  const unknown = await call(suite.root, ['restore', 'TASK1.1', '--from', 'no-such-commit']);
  assert.equal(unknown.code, 1);
  assert.ok(unknown.stderr.includes('no-such-commit is not a commit of the repository of the management area'), unknown.stderr);
  const none = await call(suite.root, ['restore', 'TASK9.9', '--from', commit]);
  assert.equal(none.code, 1);
  assert.ok(none.stderr.includes(`TASK9.9 has no document in the commit ${commit}`), none.stderr);
  assert.deepEqual(eventsOf(suite, 'TASK9.9'), []);
  // Without a repository of the management area there is no history to take a document from.
  const bare = await makeSuite(t);
  const result = await call(bare.root, ['restore', 'TASK1.1', '--from', commit]);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes('the management area .asdm is not a Git repository of its own'), result.stderr);
});

test('预留：a reserved number is kept', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  t.after(made.remove);
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await call(made.root, ['req', 'reserve', '001', 'demo'])).code, 0);
  const result = await call(made.root, ['remove', 'REQ001', '--yes']);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes('a reserved number is kept'), result.stderr);
  writeFileSync(join(made.root, 'keep.txt'), '');
});
