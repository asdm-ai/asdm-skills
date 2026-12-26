// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_WAIT_MS, QUIET_MS, watchWorkspace } from '../scripts/lib/board/watch.mjs';
import { makeWorkspace } from './helpers.mjs';

/** How long a test waits to be sure that nothing more is told; well past the quiet period. */
const SETTLED_MS = QUIET_MS * 3;

/**
 * A workspace whose directory of the suites does not exist yet — as after
 * `init` alone — with the data directory made, and its directories as the
 * watcher takes them. The directory goes away when the test ends.
 */
function made(t) {
  const made = makeWorkspace();
  const data = join(made.root, '.asdm', 'workspace', '.data');
  const backlogs = join(made.root, '.asdm', 'workspace', 'backlogs');
  mkdirSync(data, { recursive: true });
  t.after(made.remove);
  return { dirs: { backlogs, data }, backlogs, data, suite: join(backlogs, 'REQ001') };
}

/**
 * Watches the directories of the workspace and counts the changes that are
 * told; the watching ends when the test ends. The test begins once the
 * watching is in place: a change is made and waited for, then the files
 * are left to stay quiet and the count starts over. On macOS the system
 * takes a moment — longer when the machine is busy — before it reports
 * changes to a watching that just began, and a change in that moment is
 * not reported; from the first change that was reported on, none is lost.
 */
async function watch(t, dirs) {
  const told = [];
  const stop = watchWorkspace(dirs, () => told.push(Date.now()));
  t.after(stop);
  // A change is made again and again until it was told.
  const end = Date.now() + 15000;
  while (told.length === 0) {
    writeFileSync(join(dirs.data, 'settings.json'), `${Date.now()}\n`);
    await until(() => told.length >= 1, 1000);
    assert.ok(told.length >= 1 || Date.now() < end, 'the watching reports a change');
  }
  await sleep(SETTLED_MS);
  told.length = 0;
  return { told, stop };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `ready` is true, for as long as `limit`; returns whether it came to be. */
async function until(ready, limit = 5000) {
  const end = Date.now() + limit;
  while (!ready()) {
    if (Date.now() > end) return false;
    await sleep(20);
  }
  return true;
}

test('监听：a change of a document is told once the files have stayed quiet, and then once only', async (t) => {
  const { dirs, suite } = made(t);
  mkdirSync(suite, { recursive: true });
  const { told } = await watch(t, dirs);
  const document = join(suite, 'REQ001-Plan-demo.md');
  const start = Date.now();
  writeFileSync(document, '# Plan\n');
  assert.equal(await until(() => told.length >= 1), true, 'the change is told');
  // The change is not told before the files stayed quiet.
  assert.ok(told[0] - start >= QUIET_MS - 5, `told after ${told[0] - start} ms`);
  await sleep(SETTLED_MS);
  assert.equal(told.length, 1);
});

test('监听：saves that follow each other closely are told as one change', async (t) => {
  const { dirs, suite } = made(t);
  mkdirSync(suite, { recursive: true });
  const { told } = await watch(t, dirs);
  const document = join(suite, 'REQ001-FT01-login.md');
  for (let save = 0; save < 5; save += 1) writeFileSync(document, `# REQ001 特性 1：登录\n\n${save}\n`);
  assert.equal(await until(() => told.length >= 1), true, 'the saves are told');
  await sleep(SETTLED_MS);
  assert.equal(told.length, 1);
});

test('监听：a long run of saves is told while it is still going on, and not save by save', async (t) => {
  const { dirs, suite } = made(t);
  mkdirSync(suite, { recursive: true });
  const { told } = await watch(t, dirs);
  const document = join(suite, 'REQ001-Plan-demo.md');
  const end = Date.now() + MAX_WAIT_MS + 400;
  let saves = 0;
  while (Date.now() < end) {
    writeFileSync(document, `${Date.now()}\n`);
    saves += 1;
    await sleep(40);
  }
  // The run lasted longer than a change may wait: it was told before the run was over, and far more rarely than it was saved.
  assert.ok(told.length >= 1, 'told during the run');
  await sleep(SETTLED_MS);
  assert.ok(told.length <= 10, `told ${told.length} times for ${saves} saves`);
});

test('监听：a save that renames a temporary file over the document is seen', async (t) => {
  const { dirs, suite } = made(t);
  mkdirSync(suite, { recursive: true });
  const document = join(suite, 'REQ001-Plan-demo.md');
  writeFileSync(document, '# Plan\n');
  const { told } = await watch(t, dirs);
  assert.equal(told.length, 0, 'nothing changes after the watching began');
  // The way an editor saves: the text goes into a temporary file, which is renamed over the document.
  const temporary = `${document}.tmp`;
  writeFileSync(temporary, '# Plan\n\nchanged\n');
  renameSync(temporary, document);
  assert.equal(await until(() => told.length >= 1), true, 'the save is seen');
  await sleep(SETTLED_MS);
  assert.equal(told.length, 1);
});

test('监听：the directory of the suites is watched from the moment it appears, with the suites in it', async (t) => {
  const { dirs, backlogs, suite } = made(t);
  const { told } = await watch(t, dirs);
  // Before the directory exists, nothing else in the directory above it counts.
  mkdirSync(join(backlogs, '..', 'Sprints'));
  writeFileSync(join(backlogs, '..', 'Sprints', 'v1.md'), '# v1\n');
  await sleep(SETTLED_MS);
  assert.equal(told.length, 0);
  mkdirSync(suite, { recursive: true });
  writeFileSync(join(suite, 'REQ001-Plan-demo.md'), '# Plan\n');
  assert.equal(await until(() => told.length >= 1), true, 'the appearance of the directory is told');
  // The directory that appeared is watched like the ones that existed from the start.
  await sleep(SETTLED_MS);
  const before = told.length;
  writeFileSync(join(suite, 'REQ001-Plan-demo.md'), '# Plan\n\n1\n');
  assert.equal(await until(() => told.length > before), true, 'a change in the new suite is told');
});

test('监听：a suite that appears while the board runs is watched', async (t) => {
  const { dirs, backlogs } = made(t);
  mkdirSync(backlogs);
  const { told } = await watch(t, dirs);
  const suite = join(backlogs, 'REQ002');
  mkdirSync(suite);
  writeFileSync(join(suite, 'REQ002-Plan-demo.md'), '# Plan\n');
  assert.equal(await until(() => told.length >= 1), true, 'the appearance of the suite is told');
  await sleep(SETTLED_MS);
  const before = told.length;
  writeFileSync(join(suite, 'REQ002-Plan-demo.md'), '# Plan\n\n1\n');
  assert.equal(await until(() => told.length > before), true, 'a change in the new suite is told');
});

test('监听：the directory of a feature and the hotfix directory of a suite are watched — a task document or a Hotfix entry that appears or goes away is told, and a feature directory that appears while the board runs is watched', { skip: process.platform === 'win32' ? 'a file of a directory that is watched cannot be removed on Windows until the watching ends' : false }, async (t) => {
  const { dirs, suite } = made(t);
  mkdirSync(join(suite, 'FT01'), { recursive: true });
  mkdirSync(join(suite, 'hotfix'));
  const { told } = await watch(t, dirs);
  const settle = async () => {
    await sleep(SETTLED_MS);
    return told.length;
  };
  // A task document appears in the directory of the feature, changes, and goes away again.
  const task = join(suite, 'FT01', 'TASK1.1-build-page.md');
  writeFileSync(task, '# TASK1.1\n');
  assert.equal(await until(() => told.length >= 1), true, 'the task document that appeared is told');
  let before = await settle();
  writeFileSync(task, '# TASK1.1\n\n1\n');
  assert.equal(await until(() => told.length > before), true, 'a change of the task document is told');
  before = await settle();
  rmSync(task);
  assert.equal(await until(() => told.length > before), true, 'the task document that was removed is told');
  // A Hotfix entry appears under `hotfix/`.
  before = await settle();
  writeFileSync(join(suite, 'hotfix', 'HOTFIX1-narrow-columns.md'), '# HOTFIX1\n');
  assert.equal(await until(() => told.length > before), true, 'the Hotfix entry that appeared is told');
  // A directory of a feature that appears while the board runs is watched from the next look on.
  before = await settle();
  mkdirSync(join(suite, 'FT02'));
  writeFileSync(join(suite, 'FT02', 'REQ001-FT02-other.md'), '# REQ001 特性 2\n');
  assert.equal(await until(() => told.length > before), true, 'the feature that appeared is told');
  before = await settle();
  writeFileSync(join(suite, 'FT02', 'TASK2.1-build.md'), '# TASK2.1\n');
  assert.equal(await until(() => told.length > before), true, 'a change in the directory of the new feature is told');
});

test('监听：a suite that is removed while it is watched is not watched any more', { skip: process.platform === 'win32' ? 'a directory that is watched cannot be removed on Windows until the watching ends' : false }, async (t) => {
  const { dirs, backlogs, suite } = made(t);
  mkdirSync(suite, { recursive: true });
  const document = join(suite, 'REQ001-Plan-demo.md');
  writeFileSync(document, '# Plan\n');
  const { told } = await watch(t, dirs);
  assert.equal(told.length, 0);
  rmSync(suite, { recursive: true });
  assert.equal(await until(() => told.length >= 1), true, 'the removal is told');
  // The suite can be made again under the same name, and it is watched again.
  mkdirSync(suite);
  writeFileSync(document, '# Plan\n');
  assert.equal(await until(() => told.length >= 2), true, 'a change in the suite that was made again is told');
});

test('监听：only the ledger and the settings count in the data directory', async (t) => {
  const { dirs } = made(t);
  mkdirSync(dirs.backlogs);
  const { told } = await watch(t, dirs);
  // The tracking store, its journal and its files of a write-ahead log are written by the board itself.
  for (const name of ['backlogs.db', 'backlogs.db-journal', 'backlogs.db-wal', 'backlogs.db-shm']) writeFileSync(join(dirs.data, name), 'x');
  await sleep(SETTLED_MS);
  assert.equal(told.length, 0);
  writeFileSync(join(dirs.data, 'backlogs.jsonl'), '{}\n');
  assert.equal(await until(() => told.length >= 1), true, 'the ledger counts');
  writeFileSync(join(dirs.data, 'settings.json'), '{}\n');
  assert.equal(await until(() => told.length >= 2), true, 'the settings count');
});

test('监听：a file whose name starts with a dot does not count, and nothing is told after the watching ended', async (t) => {
  const { dirs, backlogs, suite } = made(t);
  mkdirSync(suite, { recursive: true });
  const { told, stop } = await watch(t, dirs);
  writeFileSync(join(backlogs, '.DS_Store'), 'x');
  writeFileSync(join(suite, '.hidden.md'), '# hidden\n');
  await sleep(SETTLED_MS);
  assert.equal(told.length, 0);
  stop();
  writeFileSync(join(suite, 'REQ001-Plan-demo.md'), '# Plan\n');
  await sleep(SETTLED_MS);
  assert.equal(told.length, 0, 'nothing is told once the watching ended');
});

test('监听：a change inside a directory that the system reports to the directory above it is not counted twice', async (t) => {
  const { dirs, suite } = made(t);
  mkdirSync(suite, { recursive: true });
  // Windows tells of a change inside a directory as a change of the directory itself, in the directory above it: the system is put in the place of `fs.watch`, so that the rule is tried on every system in the same way.
  const watchers = new Map();
  const fake = (dir, listener) => {
    const watcher = { listener, on() {}, close() {} };
    watchers.set(dir, watcher);
    return watcher;
  };
  const told = [];
  const stop = watchWorkspace(dirs, () => told.push(Date.now()), { watch: fake });
  t.after(stop);
  assert.ok(watchers.has(dirs.backlogs) && watchers.has(suite) && watchers.has(dirs.data));
  watchers.get(suite).listener('change', 'REQ001-Plan-demo.md');
  assert.equal(await until(() => told.length >= 1), true, 'a document that changed is told');
  await sleep(SETTLED_MS);
  told.length = 0;
  // The same change as the directory above it sees it on Windows.
  watchers.get(dirs.backlogs).listener('change', 'REQ001');
  await sleep(SETTLED_MS);
  assert.equal(told.length, 0, 'the directory itself is not a change');
  // A file that lies in the directory of the suites itself is a change, as is a directory that appears in it.
  watchers.get(dirs.backlogs).listener('change', 'REQ000-Plan-x.md');
  assert.equal(await until(() => told.length >= 1), true, 'a file of the directory itself is told');
  await sleep(SETTLED_MS);
  const before = told.length;
  watchers.get(dirs.backlogs).listener('rename', 'REQ002');
  assert.equal(await until(() => told.length > before), true, 'a directory that appears is told');
  // A change of the tracking store is not a change, as the watcher of the data directory tells of it.
  told.length = 0;
  watchers.get(dirs.data).listener('change', 'backlogs.db');
  await sleep(SETTLED_MS);
  assert.equal(told.length, 0);
});
