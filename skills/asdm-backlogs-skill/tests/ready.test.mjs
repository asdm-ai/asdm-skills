// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { assignBacklog, createBacklog } from '../scripts/lib/backlogs.mjs';
import { openDatabase } from '../scripts/lib/schema.mjs';
import { isReady, readyEntries, waitingFor } from '../scripts/lib/ready.mjs';
import { makeSuite, NEEDS_SQLITE, reconfirm, writeFeatureDoc } from './helpers.mjs';

// A second feature document of REQ001 with two tasks of one step.
const OTHER = `# REQ001 特性 2：导出

> **状态：⏳ 待开始**

### TASK2.1: 建页

**状态：⬜ 待开始**

- [ ] **STEP2.1.1**（静态·准备）：准备。

### TASK2.2: 联调

**状态：⬜ 待开始**

- [ ] **STEP2.2.1**（静态·联调）：联调。
`;

/** A suite with the second feature document and a way to complete an entry with its steps. */
async function setup(t, { lang } = {}) {
  const suite = await makeSuite(t, { lang });
  writeFeatureDoc(join(suite.suite, 'REQ001-FT02-export.md'), OTHER);
  assert.equal((await suite.run(['sync'])).code, 0);
  // The sample has TASK1.2 in progress; the tests start from every task not started.
  for (const code of ['TASK1.2']) assert.equal((await suite.run(['status', code, 'todo'])).code, 0);
  const complete = async (code) => {
    const steps = suite.rows('item').filter((item) => item.parent_id === suite.item(code).id).map((item) => item.code);
    for (const step of steps) assert.equal((await suite.run(['status', step, 'done'])).code, 0);
    assert.equal((await suite.run(['status', code, 'done'])).code, 0);
  };
  return { ...suite, complete };
}

test('next：an entry is ready once every entry it depends on is completed, along the whole chain; what is in progress, completed, cancelled or blocked is not listed', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await setup(t);
  await suite.run(['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1']);
  await suite.run(['dep', 'add', 'TASK2.1', 'depends_on', 'TASK1.2']);
  // A dependency is plan content: the documents are confirmed again for what they now state.
  await reconfirm(suite, 'TASK1.2', 'TASK2.1');
  // TASK2.1 waits for TASK1.2 and, through it, for TASK1.1.
  assert.deepEqual(suite.query((db) => waitingFor(db, suite.item('TASK2.1')).map((entry) => entry.code)), ['TASK1.2', 'TASK1.1']);
  assert.equal(suite.query((db) => isReady(db, suite.item('TASK2.2'))), true);
  // A blocked entry is not listed.
  // Blocking needs a reason (Plan decision 93).
  await suite.run(['status', 'TASK2.2', 'blocked', '--reason', 'waiting for the design']);
  assert.equal((await suite.run(['next'])).stdout, 'TASK1.1  建页  未排期  预估 0 小时\n共 1 个可以开始的条目\n');
  // An entry in progress is not listed, and what depends on it waits.
  await suite.run(['status', 'TASK1.1', 'doing']);
  assert.equal((await suite.run(['next'])).stdout, '共 0 个可以开始的条目\n');
  await suite.complete('TASK1.1');
  assert.equal((await suite.run(['next'])).stdout, 'TASK1.2  联调  未排期  预估 0 小时  上游依赖 TASK1.1\n共 1 个可以开始的条目\n');
  await suite.complete('TASK1.2');
  assert.equal((await suite.run(['next'])).stdout, 'TASK2.1  建页  未排期  预估 0 小时  上游依赖 TASK1.2\n共 1 个可以开始的条目\n');
  // A cancelled upstream entry lets the entry that depends on it start.
  await suite.run(['dep', 'add', 'TASK2.2', 'depends_on', 'TASK2.1']);
  await reconfirm(suite, 'TASK2.2');
  await suite.run(['status', 'TASK2.2', 'todo']);
  await suite.run(['status', 'TASK2.1', 'cancelled']);
  assert.equal((await suite.run(['next'])).stdout, 'TASK2.2  联调  未排期  预估 0 小时  上游依赖 TASK2.1\n共 1 个可以开始的条目\n');
  // The estimate of a ready entry is stated.
  await suite.run(['estimate', 'TASK2.2', '--agent', '1', '--human', '1']);
  assert.match((await suite.run(['next'])).stdout, /^TASK2\.2  联调  未排期  预估 2 小时  上游依赖 TASK2\.1\n/);
});

test('next：the active plans come first, then the planning ones and the closed ones, and a requirement that is not scheduled comes last; inside a plan an entry that others depend on comes first', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await setup(t);
  // Three more requirements with the same documents.
  const { LEGACY_FEATURE } = await import('./helpers.mjs');
  for (const [slug, code] of [['second', 'REQ002'], ['third', 'REQ003'], ['fourth', 'REQ004']]) {
    assert.equal((await suite.run(['req', 'create', '--slug', slug, '--title', slug])).code, 0);
    writeFeatureDoc(join(suite.root, '.asdm', 'workspace', 'backlogs', code, `${code}-FT01-login.md`), LEGACY_FEATURE);
  }
  assert.equal((await suite.run(['sync'])).code, 0);
  const plans = {};
  const db = openDatabase(suite.store);
  try {
    for (const [name, status] of [['已完成', 'closed'], ['规划中', 'planning'], ['迭代 1', 'active']]) plans[name] = createBacklog(db, { name, status });
    for (const [code, name] of [['REQ001', '迭代 1'], ['REQ003', '规划中'], ['REQ004', '已完成']]) assignBacklog(db, { itemId: db.prepare("SELECT id FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NULL").get(code).id, backlogId: plans[name].id });
  } finally {
    db.close();
  }
  // REQ002 is not scheduled; in it TASK1.1 depends on TASK1.2, so TASK1.2 — which nothing depends on — comes first.
  await suite.run(['dep', 'add', 'TASK1.1', 'depends_on', 'TASK1.2', '--req', 'REQ002']);
  await reconfirm(suite, 'REQ002', 'TASK1.1');
  const result = await suite.run(['next']);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(
    result.stdout.split('\n').map((line) => line.split('  ')[0]),
    ['TASK1.1', 'TASK1.2', 'TASK2.1', 'TASK2.2', 'TASK1.1', 'TASK1.2', 'TASK1.1', 'TASK1.2', 'TASK1.2', '共 9 个可以开始的条目', ''],
  );
  const one = await suite.run(['next', '--req', 'REQ002']);
  // TASK1.1 waits for TASK1.2, which is not started: it is not listed.
  assert.equal(one.stdout, 'TASK1.2  联调  未排期  预估 0 小时\n共 1 个可以开始的条目\n');
  assert.equal((await suite.run(['next', '--req', 'REQ009'])).code, 1);
});

test('next：an English workspace names the plan or says that the requirement is not scheduled', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await setup(t, { lang: 'en-US' });
  assert.equal((await suite.run(['next'])).stdout, 'TASK1.1  Build the page  not scheduled  estimate 0 hour(s)\nTASK1.2  Integrate  not scheduled  estimate 0 hour(s)\nTASK2.1  建页  not scheduled  estimate 0 hour(s)\nTASK2.2  联调  not scheduled  estimate 0 hour(s)\n4 entries can be started\n');
  // A requirement in a plan is listed with the name of the plan.
  const db = openDatabase(suite.store);
  try {
    const plan = createBacklog(db, { name: 'Iteration 1' });
    assignBacklog(db, { itemId: suite.item('REQ001').id, backlogId: plan.id });
    const entries = readyEntries(db, { plans: [{ ...plan, items: ['REQ001'] }] });
    assert.deepEqual(entries.map((entry) => [entry.code, entry.plan.name, entry.requirement.code]), [
      ['TASK1.1', 'Iteration 1', 'REQ001'],
      ['TASK1.2', 'Iteration 1', 'REQ001'],
      ['TASK2.1', 'Iteration 1', 'REQ001'],
      ['TASK2.2', 'Iteration 1', 'REQ001'],
    ]);
  } finally {
    db.close();
  }
  assert.equal((await suite.run(['next', '--req', 'REQ001'])).stdout.split('\n')[1], 'TASK1.2  Integrate  Iteration 1  estimate 0 hour(s)');
});
