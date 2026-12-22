// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { basename, join } from 'node:path';
import test from 'node:test';
import { startBoard, TOKEN_HEADER } from '../scripts/lib/board/server.mjs';
import { openDatabase } from '../scripts/lib/schema.mjs';
import { skillVersion } from '../scripts/asdm-backlogs.mjs';
import { AGENT_DEFAULTS, openWorkspace } from '../scripts/lib/workspace.mjs';
import { AGENT_OF_TESTS, call, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

const FEATURE = `# REQ001 特性 1：登录

> **状态：⏳ 待开始**

### TASK1.1: 建页

**状态：⬜ 待开始**

- [ ] **STEP1.1.1**（静态·准备）：准备。
`;

const TOKEN = 'test-token-of-the-board';

/**
 * A workspace in a temporary directory — initialized, with two requirements
 * and a feature document written by hand — and its board on a free port.
 * The board, the store and the directory close and go away when the test
 * ends, in that order.
 */
async function setup(t) {
  const made = makeWorkspace();
  let workspace;
  let board;
  t.after(async () => {
    if (board) await board.close();
    if (workspace) workspace.close();
    made.remove();
  });
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await call(made.root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  assert.equal((await call(made.root, ['req', 'create', '--slug', 'other', '--title', '另一个'])).code, 0);
  const suite = join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  const feature = join(suite, 'REQ001-FT01-login.md');
  writeFileSync(feature, FEATURE);
  const opened = [];
  workspace = openWorkspace({ cwd: made.root });
  board = await startBoard(workspace, { port: 0, token: TOKEN, openDocument: async (file) => (opened.push(file), true), agentCheck: AGENT_OF_TESTS });
  const data = join(made.root, '.asdm', 'workspace', '.data');
  return {
    root: made.root,
    suite,
    feature,
    board,
    opened,
    data,
    backlogs: join(made.root, '.asdm', 'workspace', 'backlogs'),
    read: (file) => readFileSync(file, 'utf8'),
    ledger: () => readFileSync(join(data, 'backlogs.jsonl'), 'utf8'),
    api: (path, body) => callApi(board, path, body),
    // The rows of the plans and of their memberships as the store holds them.
    plans: () => {
      const db = openDatabase(join(data, 'backlogs.db'), { readOnly: true });
      try {
        return { backlogs: db.prepare('SELECT * FROM backlog ORDER BY created_at, name').all(), memberships: db.prepare('SELECT * FROM backlog_item ORDER BY added_at, removed_at').all() };
      } finally {
        db.close();
      }
    },
  };
}

/** A call of the interface of the board with the token; a body makes it a write. */
function callApi(board, path, body) {
  const write = body !== undefined;
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: board.port, path, method: write ? 'POST' : 'GET', headers: { [TOKEN_HEADER]: TOKEN, ...(write ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8'), json: res.headers['content-type']?.startsWith('application/json') ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null }));
    });
    req.on('error', reject);
    req.end(write ? JSON.stringify(body) : undefined);
  });
}

test('计划：a plan is created through the board with its description, its period and its status, carried by the ledger, and a second one of the same name is refused', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, ledger, plans } = await setup(t);
  const created = await api('/api/backlogs', { name: ' 迭代 1 ', description: '第一季', startsOn: '2026-01-01', endsOn: '2026-01-31', status: 'active' });
  assert.equal(created.status, 200, created.text);
  assert.deepEqual(created.json.backlog, { id: created.json.backlog.id, name: '迭代 1', description: '第一季', startsOn: '2026-01-01', endsOn: '2026-01-31', status: 'active' });
  assert.match(created.json.backlog.id, /^[0-9a-f-]{36}$/);
  // The ledger is exported again after the write.
  // The record of the ledger states the plan as it is stored — without a kind, which a plan no longer has.
  const record = JSON.parse(ledger().split('\n').find((line) => line.includes(created.json.backlog.id)));
  assert.deepEqual(Object.keys(record.data), ['id', 'name', 'description', 'starts_on', 'ends_on', 'status', 'rev', 'created_at', 'updated_at', 'deleted_at']);
  assert.equal(record.data.description, '第一季');
  // A plan of that name exists already: the write is refused and nothing is added.
  const again = await api('/api/backlogs', { name: '迭代 1' });
  assert.equal(again.status, 409);
  assert.match(again.json.error, /a plan named "迭代 1" exists already/);
  assert.equal(plans().backlogs.length, 1);
  // A plan starts in planning, without a description and without a period; a name, a period or a status that is not well formed is a request that is not well formed.
  const plain = await api('/api/backlogs', { name: '冲刺 1' });
  assert.deepEqual([plain.json.backlog.description, plain.json.backlog.startsOn, plain.json.backlog.endsOn, plain.json.backlog.status], ['', null, null, 'planning']);
  for (const body of [{ name: '' }, { name: '   ' }, { name: '两\n行' }, { name: 'x'.repeat(81) }, { name: '计划 2', startsOn: '2026-01-01', endsOn: '2025-12-31' }, { name: '计划 2', startsOn: '01/01/2026' }, { name: '计划 2', startsOn: '2026-02-30' }, { name: '计划 2', status: 'finished' }, { name: '计划 2', description: 'x'.repeat(2001) }]) {
    assert.equal((await api('/api/backlogs', body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await api('/api/backlogs', {})).status, 400);
  assert.equal(plans().backlogs.length, 2);
});

test('排期：a requirement is put into a plan, moved to another and taken out; the history stays and the ledger follows', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, ledger, plans, root } = await setup(t);
  const first = (await api('/api/backlogs', { name: '迭代 1' })).json.backlog;
  const second = (await api('/api/backlogs', { name: '迭代 2' })).json.backlog;
  // Both requirements are not scheduled.
  const listed = await api('/api/backlogs');
  assert.deepEqual(listed.json.backlogs.map((plan) => [plan.name, plan.items]), [
    ['迭代 1', []],
    ['迭代 2', []],
  ]);
  assert.equal((await api('/api/tree')).json.requirements.find((requirement) => requirement.code === 'REQ001').backlog, null);
  // Into the first plan.
  const into = await api('/api/assign', { req: 'REQ001', backlog: first.id });
  assert.equal(into.status, 200, into.text);
  assert.deepEqual(into.json, { req: 'REQ001', backlog: { id: first.id, name: '迭代 1' }, problems: [] });
  const [membership] = plans().memberships;
  assert.equal(membership.backlog_id, first.id);
  assert.equal(membership.removed_at, null);
  assert.match(ledger(), /"table":"backlog_item"/);
  // The tree and the list name the plan.
  assert.deepEqual((await api('/api/tree')).json.requirements.find((requirement) => requirement.code === 'REQ001').backlog, { id: first.id, name: '迭代 1', status: 'planning' });
  assert.equal((await call(root, ['list', '--req', 'REQ001'])).stdout.split('\n')[0], 'REQ001  演示  ⏳ 待开始  （迭代 1）');
  // Into the first plan again: nothing changes.
  assert.equal((await api('/api/assign', { req: 'REQ001', backlog: first.id })).status, 200);
  assert.equal(plans().memberships.length, 1);
  // On to the second plan: the first membership gets its time of removal and stays.
  const moved = await api('/api/assign', { req: 'REQ001', backlog: second.id });
  assert.equal(moved.json.backlog.name, '迭代 2');
  const history = plans().memberships;
  assert.equal(history.length, 2);
  assert.equal(history[0].backlog_id, first.id);
  assert.notEqual(history[0].removed_at, null);
  assert.equal(history[1].backlog_id, second.id);
  assert.equal(history[1].removed_at, null);
  assert.deepEqual((await api('/api/backlogs')).json.backlogs.map((plan) => plan.items), [[], ['REQ001']]);
  // Out of every plan.
  const out = await api('/api/assign', { req: 'REQ001', backlog: null });
  assert.deepEqual(out.json, { req: 'REQ001', backlog: null, problems: [] });
  assert.equal(plans().memberships.filter((record) => record.removed_at === null).length, 0);
  assert.equal((await call(root, ['list', '--req', 'REQ001'])).stdout.split('\n')[0], 'REQ001  演示  ⏳ 待开始');
  assert.equal((await call(root, ['list'])).stdout.includes('（迭代'), false);
  // A requirement that is not registered, or a plan that does not exist, is refused and nothing changes.
  assert.equal((await api('/api/assign', { req: 'REQ009', backlog: first.id })).status, 404);
  assert.equal((await api('/api/assign', { req: 'REQ001', backlog: 'no-such-plan' })).status, 409);
  assert.equal((await api('/api/assign', { req: 'TASK1.1', backlog: first.id })).status, 400);
  assert.equal((await api('/api/assign', { req: 'REQ001', backlog: 7 })).status, 400);
  assert.equal((await api('/api/assign', { req: 'REQ001' })).status, 200);
  // It was in no plan: nothing was added.
  assert.equal(plans().memberships.length, 2);
});

test('排序：the requirements are ordered through the board; the order lives in the tracking store, outlasts a run of sync and is carried by the ledger', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, root, data, ledger } = await setup(t);
  // A third requirement, and a plan that holds two of the three.
  assert.equal((await call(root, ['req', 'create', '--slug', 'third', '--title', '第三个'])).code, 0);
  const plan = (await api('/api/backlogs', { name: '迭代 1' })).json.backlog;
  await api('/api/assign', { req: 'REQ001', backlog: plan.id });
  await api('/api/assign', { req: 'REQ003', backlog: plan.id });
  const codes = async () => (await api('/api/tree')).json.requirements.map((requirement) => requirement.code);
  // The sequence number and the revision number of every requirement, as the store holds them.
  const numbers = () => {
    const db = openDatabase(join(data, 'backlogs.db'), { readOnly: true });
    try {
      return Object.fromEntries(db.prepare("SELECT code, seq, rev FROM item WHERE kind = 'req' AND deleted_at IS NULL").all().map((row) => [row.code, [row.seq, row.rev]]));
    } finally {
      db.close();
    }
  };
  // The requirements stand in the order of their numbers, as sync registered them.
  assert.deepEqual(await codes(), ['REQ001', 'REQ002', 'REQ003']);
  const before = numbers();
  // Within the plan REQ003 goes in front of REQ001; REQ002, which is in no plan, keeps its place after the two.
  const first = await api('/api/order', { reqs: ['REQ003', 'REQ001'] });
  assert.deepEqual(first.json, { order: ['REQ003', 'REQ001', 'REQ002'], problems: [] });
  assert.deepEqual(await codes(), ['REQ003', 'REQ001', 'REQ002']);
  // Every requirement is numbered afresh from 1, and the revision number of each one that was written goes up.
  assert.deepEqual(numbers(), { REQ001: [2, before.REQ001[1] + 1], REQ002: [3, before.REQ002[1] + 1], REQ003: [1, before.REQ003[1] + 1] });
  const record = (code) => ledger().split('\n').filter((line) => line.includes('"item"')).map((line) => JSON.parse(line)).find((entry) => entry.data.code === code);
  assert.deepEqual([record('REQ003').data.seq, record('REQ003').rev], [1, before.REQ003[1] + 1]);
  // An order that is the order there, or no requirement at all, changes nothing.
  const kept = numbers();
  assert.deepEqual((await api('/api/order', { reqs: ['REQ003', 'REQ001'] })).json.order, ['REQ003', 'REQ001', 'REQ002']);
  assert.deepEqual((await api('/api/order', { reqs: [] })).json.order, ['REQ003', 'REQ001', 'REQ002']);
  assert.deepEqual(numbers(), kept);
  // The order lives in the tracking store: a run of sync leaves it as it is, and check finds nothing left to do.
  assert.equal((await call(root, ['sync'])).code, 0);
  assert.deepEqual(await codes(), ['REQ003', 'REQ001', 'REQ002']);
  const check = await call(root, ['check']);
  assert.equal(check.code, 0, check.stderr);
  assert.match(check.stdout, /账本记录 0 条/);
  // Requirements that are named take their places together: REQ002 — which stands last — goes in front of REQ003, which is named after it; REQ001, which is not named, closes ranks behind them.
  assert.deepEqual((await api('/api/order', { reqs: ['REQ002', 'REQ003'] })).json.order, ['REQ002', 'REQ003', 'REQ001']);
  assert.deepEqual(await codes(), ['REQ002', 'REQ003', 'REQ001']);
  // A body that does not name the requirements well, a requirement named twice or one that is not registered: refused, and nothing changes.
  const stable = numbers();
  for (const body of [{}, { reqs: 'REQ001' }, { reqs: ['REQ001', 7] }, { reqs: { code: 'REQ001' } }]) {
    assert.equal((await api('/api/order', body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await api('/api/order', { reqs: ['REQ001', 'REQ001'] })).status, 400);
  assert.match((await api('/api/order', { reqs: ['REQ001', 'REQ001'] })).json.error, /named twice/);
  for (const code of ['REQ009', 'TASK1.1']) {
    const missing = await api('/api/order', { reqs: [code] });
    assert.equal(missing.status, 409, code);
    assert.match(missing.json.error, /is not registered in the tracking store/);
  }
  assert.deepEqual(numbers(), stable);
});

test('新建需求：a requirement is created through the board with its documents, as req create does', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, root, backlogs, ledger } = await setup(t);
  // A number that was reserved for the slug is used.
  assert.equal((await call(root, ['req', 'reserve', '004', 'alink-entry'])).code, 0);
  const created = await api('/api/requirements', { slug: 'alink-entry', title: ' 入口调整 ' });
  assert.equal(created.status, 200, created.text);
  assert.equal(created.json.code, 'REQ004');
  assert.equal(created.json.reservation, true);
  assert.equal(created.json.path, '.asdm/workspace/backlogs/REQ004');
  assert.ok(existsSync(join(backlogs, 'REQ004')));
  for (const file of ['REQ004-Solution-alink-entry.md', 'REQ004-Plan-alink-entry.md', 'review-log.md']) assert.ok(existsSync(join(backlogs, 'REQ004', file)), file);
  assert.match(readFileSync(join(backlogs, 'REQ004', 'REQ004-Solution-alink-entry.md'), 'utf8'), /入口调整/);
  const next = await api('/api/requirements', { slug: 'export', title: '导出' });
  assert.equal(next.json.code, 'REQ005');
  // The new requirements are registered, in the tree and in the ledger.
  const tree = (await api('/api/tree')).json;
  assert.deepEqual(tree.requirements.map((requirement) => [requirement.code, requirement.title, requirement.features.length]), [
    ['REQ001', '演示', 1],
    ['REQ002', '另一个', 0],
    ['REQ004', '入口调整', 0],
    ['REQ005', '导出', 0],
  ]);
  assert.match(ledger(), /"code":"REQ005"/);
  // A slug or a title that is not well formed is refused, and nothing is created.
  for (const body of [{ slug: 'Demo', title: '标题' }, { slug: 'a--b', title: '标题' }, { slug: 'ok', title: '两\n行' }, { slug: 'ok', title: '' }, { slug: '', title: '标题' }, { title: '没有简短标识' }, { slug: 7, title: '标题' }]) {
    assert.equal((await api('/api/requirements', body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await api('/api/tree')).json.requirements.length, 4);
  assert.deepEqual(readdirSync(backlogs).sort(), ['REQ001', 'REQ002', 'REQ004', 'REQ005']);
});

test('打开文档：the document of a requirement, of a feature and of a step is handed to the opener', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, opened, root, feature } = await setup(t);
  const plan = await api('/api/open', { req: 'REQ001' });
  assert.deepEqual(plan.json, { path: '.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md', opened: true });
  const featureDocument = await api('/api/open', { req: 'REQ001', code: 'FT01' });
  assert.deepEqual(featureDocument.json, { path: '.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md', opened: true });
  assert.equal((await api('/api/open', { req: 'REQ001', code: 'STEP1.1.1' })).status, 200);
  assert.deepEqual(opened, [join(root, '.asdm', 'workspace', 'backlogs', 'REQ001', 'REQ001-Plan-demo.md'), feature, feature]);
  // An entry that does not exist, or a document that is gone, is reported and nothing is opened.
  assert.equal((await api('/api/open', { req: 'REQ001', code: 'FT09' })).status, 404);
  assert.equal((await api('/api/open', { req: 'REQ009' })).status, 404);
  assert.equal((await api('/api/open', { req: 'TASK1.1' })).status, 400);
  rmSync(feature);
  const gone = await api('/api/open', { req: 'REQ001', code: 'FT01' });
  assert.equal(gone.status, 404);
  assert.match(gone.json.error, /there is no entry FT01 in REQ001/);
  assert.equal(opened.length, 3);
});

test('读取：the settings — with the workspace — and the plans are read without a token in the address', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, root } = await setup(t);
  const settings = await api('/api/settings');
  // The workspace is shown with the name of the directory of the workspace, as no other name is saved, and with that directory.
  // The agent command line comes with its settings — the defaults here — and whether it is there, as the check of the start found.
  assert.deepEqual(settings.json, { lang: 'zh-CN', mode: 'personal', workspace: { name: basename(root), description: '', root: root }, version: skillVersion(), agent: { ...AGENT_DEFAULTS, available: true, version: 'test-agent 0', reason: null, detail: null } });
  // The version is the one SKILL.md states, for the foot of the page: a placeholder before the first release, then the major and minor parts, the date and a sequence number.
  assert.match(settings.json.version, /^\d+\.\d+\.(?:\d{8}-\d+|\d+)$/);
  const backlogs = await api('/api/backlogs');
  assert.deepEqual(backlogs.json, { backlogs: [] });
  await api('/api/backlogs', { name: '迭代 2' });
  await api('/api/backlogs', { name: '迭代 1' });
  // The plans come in the order they were created, whatever their names.
  assert.deepEqual((await api('/api/backlogs')).json.backlogs.map((plan) => plan.name), ['迭代 2', '迭代 1']);
});

test('一致：after the changes of the board the documents, the store and the ledger are in step', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, root, feature, read } = await setup(t);
  const plan = (await api('/api/backlogs', { name: '迭代 1' })).json.backlog;
  assert.equal((await api('/api/assign', { req: 'REQ001', backlog: plan.id })).status, 200);
  // The statuses are written through the command layer, which refuses to complete a task while a step under it is not completed: the step comes first.
  assert.equal((await api('/api/status', { req: 'REQ001', code: 'STEP1.1.1', status: 'done' })).status, 200);
  assert.equal((await api('/api/status', { req: 'REQ001', code: 'TASK1.1', status: 'done' })).status, 200);
  assert.equal((await api('/api/status', { req: 'REQ001', code: 'FT01', status: 'done' })).status, 200);
  // The document took the three statuses through the command layer.
  assert.equal(read(feature), FEATURE.replace('> **状态：⏳ 待开始**', '> **状态：✅ 已完成**').replace('**状态：⬜ 待开始**', '**状态：✅ 已完成**').replace('- [ ] **STEP1.1.1**', '- [x] **STEP1.1.1**'));
  // The progress summary of the Plan follows at the next read of the board, which keeps the workspace in step first.
  assert.equal((await api('/api/tree')).status, 200);
  // Nothing is left for a run of sync, and check finds no problem.
  const check = await call(root, ['check']);
  assert.equal(check.code, 0, check.stderr);
  assert.equal(check.stdout, '没有发现问题。\n待同步（运行 sync 处理）：状态 0 处、进度概要 0 份、删除标记 0 个、账本记录 0 条\n');
  const sync = await call(root, ['sync']);
  assert.equal(sync.code, 0, sync.stderr);
  assert.match(sync.stdout, /采用文档 0、写入文档 0、位置更新 0\n进度概要：无\n/);
  assert.match(read(join(root, '.asdm', 'workspace', 'backlogs', 'REQ001', 'REQ001-Plan-demo.md')), /TASK1\.1: 建页 \| ✅ 已完成 \|/);
  // The ledger holds the statuses and the plan with their records.
  const ledger = read(join(root, '.asdm', 'workspace', '.data', 'backlogs.jsonl'));
  assert.match(ledger, /"code":"TASK1.1"[^\n]*"status":"done"/);
  assert.match(ledger, /"name":"迭代 1"/);
  // The ledger holds a record per entry with the event of its creation, plus the plan and its membership.
  const total = Number(/共 (\d+) 个条目/.exec((await call(root, ['list'])).stdout)[1]);
  const records = ledger.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(records.filter((record) => record.table === 'item').length, total);
  assert.deepEqual(records.filter((record) => record.table === 'event' && record.data.kind === 'created').map((record) => record.data.kind), records.filter((record) => record.table === 'item').map(() => 'created'));
  // The three statuses the board changed are events of their own, from the board.
  assert.deepEqual(records.filter((record) => record.table === 'event' && record.data.kind === 'status').map((record) => [record.data.from_status, record.data.to_status, record.data.actor, record.data.source]), [
    ['todo', 'done', 'human', 'board'],
    ['todo', 'done', 'human', 'board'],
    ['todo', 'done', 'human', 'board'],
  ]);
  assert.equal(records.filter((record) => record.table === 'backlog' || record.table === 'backlog_item').length, 2);
});

test('计划：a plan is changed through the board — its name, its description, its period or its status — and a field the call does not name stays', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, ledger, plans } = await setup(t);
  const plan = (await api('/api/backlogs', { name: '迭代 1', description: '第一季' })).json.backlog;
  // Only the status is named: the rest stays as it is.
  const status = await api('/api/backlog', { id: plan.id, status: 'active' });
  assert.deepEqual(status.json, { backlog: { ...plan, status: 'active' }, problems: [] });
  const changed = await api('/api/backlog', { id: plan.id, name: '迭代 1（修订）', description: '第一季，含登录改版', startsOn: '2026-01-05', endsOn: '2026-02-05' });
  assert.deepEqual(changed.json.backlog, { id: plan.id, name: '迭代 1（修订）', description: '第一季，含登录改版', startsOn: '2026-01-05', endsOn: '2026-02-05', status: 'active' });
  // The period is cleared by naming a side as null; the other side is cleared too when it is named.
  assert.deepEqual((await api('/api/backlog', { id: plan.id, startsOn: null, endsOn: null })).json.backlog.startsOn, null);
  // The revision number goes up with every change, and the ledger follows.
  assert.equal(plans().backlogs[0].rev, 4);
  assert.match(ledger(), /"table":"backlog","id":"[0-9a-f-]{36}","rev":4,"data":\{[^\n]*"name":"迭代 1（修订）"/);
  // A name that is taken, a period that cannot be, a status that is not one or a plan that is not there: refused, and nothing changes.
  const other = (await api('/api/backlogs', { name: '迭代 2' })).json.backlog;
  assert.equal((await api('/api/backlog', { id: other.id, name: '迭代 1（修订）' })).status, 409);
  for (const body of [{ startsOn: '2026-03-01', endsOn: '2026-02-01' }, { status: 'later' }, { name: '' }]) {
    assert.equal((await api('/api/backlog', { id: other.id, ...body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await api('/api/backlog', { id: 'none', status: 'active' })).status, 404);
  assert.equal((await api('/api/backlog', { status: 'active' })).status, 400);
  assert.deepEqual(plans().backlogs.map((row) => [row.name, row.status]), [
    ['迭代 1（修订）', 'active'],
    ['迭代 2', 'planning'],
  ]);
});

test('计划：a plan is removed through the board; the requirements it held are not scheduled from then on, and their history stays', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, ledger, plans } = await setup(t);
  const plan = (await api('/api/backlogs', { name: '迭代 1' })).json.backlog;
  await api('/api/assign', { req: 'REQ001', backlog: plan.id });
  const removed = await api('/api/backlog/delete', { id: plan.id });
  assert.deepEqual(removed.json, { removed: { id: plan.id, name: '迭代 1' }, requirements: 1, problems: [] });
  // The plan is deleted, and the membership it held has its time of removal.
  assert.equal(plans().backlogs[0].deleted_at !== null, true);
  assert.equal(plans().memberships[0].removed_at !== null, true);
  assert.deepEqual((await api('/api/backlogs')).json, { backlogs: [] });
  assert.equal((await api('/api/tree')).json.requirements.find((requirement) => requirement.code === 'REQ001').backlog, null);
  assert.match(ledger(), /"table":"backlog","id":"[0-9a-f-]{36}","rev":2,"data":\{[^\n]*"deleted_at":"20/);
  // A plan that is not there cannot be removed again.
  assert.equal((await api('/api/backlog/delete', { id: plan.id })).status, 404);
  assert.equal((await api('/api/backlog/delete', {})).status, 400);
});

test('工作区：the name and the description of the workspace are changed through the board and saved in its settings', { skip: NEEDS_SQLITE }, async (t) => {
  const { api, root } = await setup(t);
  const settingsFile = join(root, '.asdm', 'workspace', '.data', 'settings.json');
  const changed = await api('/api/workspace', { name: ' 登录改版 ', description: '这一轮改版的工作区' });
  assert.deepEqual(changed.json, { workspace: { name: '登录改版', description: '这一轮改版的工作区', root: root } });
  // The settings keep what they held, and hold the workspace now.
  assert.deepEqual(JSON.parse(readFileSync(settingsFile, 'utf8')), { lang: 'zh-CN', workspace: { name: '登录改版', description: '这一轮改版的工作区' } });
  assert.deepEqual((await api('/api/settings')).json.workspace.name, '登录改版');
  // The description may be left out; a name that is not well formed is refused and changes nothing.
  assert.equal((await api('/api/workspace', { name: '再看板', description: '' })).status, 200);
  for (const body of [{ name: '' }, { name: 'x'.repeat(81) }, { description: '只有说明' }]) {
    assert.equal((await api('/api/workspace', body)).status, 400, JSON.stringify(body));
  }
  assert.equal(JSON.parse(readFileSync(settingsFile, 'utf8')).workspace.name, '再看板');
});
