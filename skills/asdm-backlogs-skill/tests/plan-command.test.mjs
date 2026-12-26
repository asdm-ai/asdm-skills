// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { makeSuite, NEEDS_SQLITE } from './helpers.mjs';

const plan = (suite, name) => suite.rows('backlog').find((row) => row.name === name);

test('计划：plan create, plan update and plan remove do what the board does, with the same checks', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const created = await suite.run(['plan', 'create', '--name', ' 迭代 1 ', '--description', '第一季', '--start', '2026-01-01', '--end', '2026-01-31', '--status', 'active']);
  assert.equal(created.code, 0, created.stderr);
  assert.equal(created.stdout, '计划「迭代 1」已创建\n');
  // The name is trimmed, and the plan is in the ledger.
  assert.deepEqual([plan(suite, '迭代 1').description, plan(suite, '迭代 1').starts_on, plan(suite, '迭代 1').ends_on, plan(suite, '迭代 1').status], ['第一季', '2026-01-01', '2026-01-31', 'active']);
  assert.ok(suite.read(suite.ledger).includes('"name":"迭代 1"'));
  // What the board refuses, the command refuses: a name that is taken (1), a day that is no day, a period that ends before it begins, a status that is not one, a name or a description that is too long (2).
  const refused = [
    [['--name', '迭代 1'], 1],
    [['--name', '迭代 2', '--start', '2026-13-01'], 2],
    [['--name', '迭代 2', '--start', '2026-01-31', '--end', '2026-01-01'], 2],
    [['--name', '迭代 2', '--status', 'later'], 2],
    [['--name', 'x'.repeat(81)], 2],
    [['--name', '迭代 2', '--description', 'x'.repeat(2001)], 2],
  ];
  for (const [argv, code] of refused) {
    const result = await suite.run(['plan', 'create', ...argv]);
    assert.equal(result.code, code, argv.join(' '));
  }
  assert.equal((await suite.run(['plan', 'create'])).code, 2);
  assert.equal(suite.rows('backlog').length, 1);
  // A plan is named by its name or by its identifier; a field that is not named stays, a side named "none" is cleared.
  const updated = await suite.run(['plan', 'update', '迭代 1', '--name', '迭代一', '--description', '第二季']);
  assert.equal(updated.stdout, '计划「迭代一」已更新\n');
  const id = plan(suite, '迭代一').id;
  assert.equal((await suite.run(['plan', 'update', id, '--start', '2026-01-02'])).code, 0);
  assert.deepEqual([plan(suite, '迭代一').starts_on, plan(suite, '迭代一').ends_on, plan(suite, '迭代一').status, plan(suite, '迭代一').description], ['2026-01-02', '2026-01-31', 'active', '第二季']);
  // A period cannot end before it begins, as on the board.
  assert.equal((await suite.run(['plan', 'update', '迭代一', '--start', '2026-02-01'])).code, 2);
  assert.equal((await suite.run(['plan', 'update', '迭代一', '--start', 'none'])).code, 0);
  assert.equal(plan(suite, '迭代一').starts_on, null);
  assert.equal((await suite.run(['plan', 'update', 'no-such-plan'])).code, 1);
  assert.equal((await suite.run(['plan', 'update'])).code, 2);
  // Removing a plan leaves the ledger without it as a plan that is live.
  const removed = await suite.run(['plan', 'remove', '迭代一']);
  assert.equal(removed.stdout, '计划「迭代一」已删除，其中的 0 个需求改为未排期\n');
  assert.equal(plan(suite, '迭代一').deleted_at !== null, true);
  assert.equal((await suite.run(['plan', 'remove', '迭代一'])).code, 1);
  assert.equal((await suite.run(['plan', 'remove'])).code, 2);
});

test('计划：assign puts a requirement into a plan and out of it, and order sets the order of the requirements', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await suite.run(['req', 'create', '--slug', 'other', '--title', '另一个'])).code, 0);
  await suite.run(['plan', 'create', '--name', '迭代 1']);
  const into = await suite.run(['assign', 'REQ001', '--to', '迭代 1']);
  assert.equal(into.stdout, 'REQ001 已排入「迭代 1」\n');
  // The listing names the plan of the requirement.
  assert.equal((await suite.run(['list', '--req', 'REQ001'])).stdout.split('\n')[0], 'REQ001  演示需求  ⏳ 待开始  （迭代 1）');
  assert.equal((await suite.run(['assign', 'REQ002', '--to', plan(suite, '迭代 1').id])).stdout, 'REQ002 已排入「迭代 1」\n');
  // What is refused: a plan that does not exist, a code that is no requirement, a requirement that is not registered, and a command line that names neither a plan nor --none.
  assert.equal((await suite.run(['assign', 'REQ001', '--to', 'no-such-plan'])).code, 1);
  assert.equal((await suite.run(['assign', 'TASK1.1', '--to', '迭代 1'])).code, 2);
  assert.equal((await suite.run(['assign', 'REQ009', '--to', '迭代 1'])).code, 1);
  assert.equal((await suite.run(['assign', 'REQ001'])).code, 2);
  assert.equal((await suite.run(['assign', 'REQ001', '--to', '迭代 1', '--none'])).code, 2);
  assert.equal((await suite.run(['assign'])).code, 2);
  const out = await suite.run(['assign', 'REQ001', '--none']);
  assert.equal(out.stdout, 'REQ001 已移出计划\n');
  assert.equal((await suite.run(['list', '--req', 'REQ001'])).stdout.split('\n')[0], 'REQ001  演示需求  ⏳ 待开始');
  // The order of the requirements — the priority of the moment — is the one the codes name.
  const ordered = await suite.run(['order', 'REQ002', 'REQ001']);
  assert.equal(ordered.stdout, '需求的顺序：REQ002、REQ001\n');
  assert.deepEqual(suite.query((db) => db.prepare("SELECT code FROM item WHERE kind = 'req' AND deleted_at IS NULL ORDER BY seq").all().map((row) => row.code)), ['REQ002', 'REQ001']);
  assert.equal((await suite.run(['order', 'REQ001', 'REQ001'])).code, 2);
  assert.equal((await suite.run(['order', 'REQ009'])).code, 1);
  assert.equal((await suite.run(['order', '--reqs'])).code, 2);
  // With no code, the order is stated and left as it is.
  assert.equal((await suite.run(['order'])).stdout, '需求的顺序：REQ002、REQ001\n');
});

test('工作区：workspace set changes the name and the description of the workspace as the board does', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const result = await suite.run(['workspace', 'set', '--name', '示例工作区', '--description', '用来演示的工作区']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '工作区的名称与说明已更新\n');
  const settings = JSON.parse(readFileSync(join(suite.root, '.asdm', 'workspace', '.data', 'settings.json'), 'utf8'));
  assert.deepEqual(settings.workspace, { name: '示例工作区', description: '用来演示的工作区' });
  // Without a name, or with one that is too long, nothing changes.
  assert.equal((await suite.run(['workspace', 'set'])).code, 2);
  assert.equal((await suite.run(['workspace', 'set', '--name', 'x'.repeat(81)])).code, 2);
  assert.equal((await suite.run(['workspace', 'set', '--description', 'x'.repeat(2001), '--name', 'y'])).code, 2);
  assert.deepEqual(JSON.parse(readFileSync(join(suite.root, '.asdm', 'workspace', '.data', 'settings.json'), 'utf8')).workspace, { name: '示例工作区', description: '用来演示的工作区' });
});

test('an English workspace states the results of the commands of the plans in English', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t, { lang: 'en-US' });
  assert.equal((await suite.run(['plan', 'create', '--name', 'Iteration 1'])).stdout, 'Plan "Iteration 1" created\n');
  assert.equal((await suite.run(['plan', 'update', 'Iteration 1', '--name', 'Sprint 1'])).stdout, 'Plan "Sprint 1" updated\n');
  assert.equal((await suite.run(['assign', 'REQ001', '--to', 'Sprint 1'])).stdout, 'REQ001 is in the plan "Sprint 1" now\n');
  assert.equal((await suite.run(['assign', 'REQ001', '--none'])).stdout, 'REQ001 is not scheduled any more\n');
  assert.equal((await suite.run(['order', 'REQ001'])).stdout, 'The order of the requirements: REQ001\n');
  assert.equal((await suite.run(['plan', 'remove', 'Sprint 1'])).stdout, 'Plan "Sprint 1" removed; its 0 requirement(s) are not scheduled any more\n');
  assert.equal((await suite.run(['workspace', 'set', '--name', 'Demo'])).stdout, 'The name and the description of the workspace were changed\n');
});
