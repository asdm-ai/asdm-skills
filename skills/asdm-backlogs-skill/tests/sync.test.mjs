// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The sync command on the layout of feature 4G: the documents are checked, the index of the store is built again out of them, a status changed by hand in a document is recorded, and the history travels with the ledger.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { updateDocument } from '../scripts/lib/frontmatter.mjs';
import { openDatabase } from '../scripts/lib/schema.mjs';
import { call, makeSuite, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

const INDEX_LINE = '索引：需求 1、特性 1、任务 2、步骤 4、Hotfix 条目 1';
const SAMPLE = fileURLToPath(new URL('./fixtures/suite-zh/REQ001/', import.meta.url));

/** The lines of the report of a run of `sync` that succeeds. */
async function lines(workspace) {
  const result = await workspace.run(['sync']);
  assert.equal(result.code, 0, result.stderr);
  return result.stdout.trimEnd().split('\n');
}

/** The digest of every file of a directory, by its path below `base`. */
function digestsOf(dir, base = dir, found = new Map()) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) digestsOf(path, base, found);
    else found.set(path.slice(base.length + 1), createHash('sha256').update(readFileSync(path)).digest('hex'));
  }
  return found;
}

/** The line of a report that starts with `start`. */
const lineOf = (report, start) => {
  const found = report.find((line) => line.startsWith(start));
  assert.notEqual(found, undefined, `${start}… is not in the report:\n${report.join('\n')}`);
  return found;
};

/** Rewrites a document of the suite with the text `change` returns for the text it had. */
function edit(path, change) {
  writeFileSync(path, change(readFileSync(path, 'utf8')));
}

/** A document of a third task of the feature, written as the documents of the sample are. */
const THIRD_TASK = '---\nschema: 1\nkind: "task"\ncode: "TASK1.3"\ntitle: "收尾"\nstatus: "todo"\nreview: "draft"\nfeature: "FT01"\n---\n\n# TASK1.3: 收尾\n\n- [ ] **STEP1.3.1** (static · 收尾)：收尾。\n  - verify: none\n  - expect: none\n';

test('索引：the documents of a suite are the index of the store — every entry with its kind, its code, its parent, its document and the status its document states', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  assert.deepEqual(workspace.rows('item').map((row) => [row.kind, row.code, row.status, row.path.slice('.asdm/workspace/backlogs/REQ001'.length + 1)]), [
    ['req', 'REQ001', 'todo', ''],
    ['ft', 'FT01', 'doing', 'FT01/REQ001-FT01-login.md'],
    ['task', 'TASK1.1', 'todo', 'FT01/TASK1.1-build-page.md'],
    ['step', 'STEP1.1.1', 'todo', 'FT01/TASK1.1-build-page.md'],
    ['step', 'STEP1.1.2', 'todo', 'FT01/TASK1.1-build-page.md'],
    ['task', 'TASK1.2', 'doing', 'FT01/TASK1.2-integrate.md'],
    ['step', 'STEP1.2.1', 'todo', 'FT01/TASK1.2-integrate.md'],
    ['step', 'STEP1.2.2', 'todo', 'FT01/TASK1.2-integrate.md'],
    ['hotfix', 'HOTFIX1', 'doing', 'hotfix/HOTFIX1-narrow-columns.md'],
    ['step', 'HOTFIX1.1', 'todo', 'hotfix/HOTFIX1-narrow-columns.md'],
    ['step', 'HOTFIX1.2', 'done', 'hotfix/HOTFIX1-narrow-columns.md'],
  ]);
  // Every entry hangs below its requirement, and an entry below the requirement below its parent.
  const byCode = new Map(workspace.rows('item').map((row) => [row.code, row]));
  assert.equal(byCode.get('REQ001').parent_id, null);
  for (const [code, parent] of [['FT01', 'REQ001'], ['TASK1.1', 'FT01'], ['STEP1.1.1', 'TASK1.1'], ['HOTFIX1', 'REQ001'], ['HOTFIX1.1', 'HOTFIX1']]) {
    assert.equal(byCode.get(code).parent_id, byCode.get(parent).id, code);
    assert.equal(byCode.get(code).root_id, byCode.get('REQ001').id, code);
  }
  // The report states the index and what was added; nothing was read from a document by hand. A ledger is imported only when it holds records, and a suite that was indexed from nothing has no history yet.
  const report = await lines(workspace);
  assert.deepEqual(report.slice(0, 3), [INDEX_LINE, '登记：需求 0、特性 0、任务 0、步骤 0、Hotfix 条目 0', '采用文档 0']);
  assert.equal(report.some((line) => line.startsWith('导入账本')), false);
  // A first run records no event: the index was built from nothing, and the recording starts with the next change.
  assert.deepEqual(workspace.rows('event'), []);
});

test('索引：sync writes no document — not a status, not a progress summary', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  const before = digestsOf(workspace.suite);
  const report = await lines(workspace);
  assert.deepEqual(digestsOf(workspace.suite), before);
  // The progress summary of a Plan is written by the step that takes it over; until then the report says none was written.
  assert.ok(report.includes('进度概要：无'), report.join('\n'));
});

test('重建：the index can be built again — a store that was deleted is made again with the same index, and the history comes back from the ledger', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  // A change that was recorded: a status set by hand in a document.
  edit(workspace.task1, (text) => text.replace('status: "todo"', 'status: "doing"'));
  await lines(workspace);
  assert.deepEqual(workspace.rows('event').map((row) => [row.kind, row.code, row.to_status]), [['status', 'TASK1.1', 'doing']]);
  const indexed = workspace.rows('item').map((row) => [row.kind, row.code, row.status]);
  rmSync(workspace.store);
  // The history came back from the ledger before the index was built again.
  const report = await lines(workspace);
  assert.equal(lineOf(report, '导入账本：'), '导入账本：新增 2、更新 0、两边都保留 0');
  assert.equal(lineOf(report, '索引：'), INDEX_LINE);
  assert.deepEqual(workspace.rows('item').map((row) => [row.kind, row.code, row.status]).sort(), indexed.sort());
  // The history was imported from the ledger: the event is there again and names its entry.
  assert.deepEqual(workspace.rows('event').map((row) => [row.kind, row.code, row.to_status, row.req_code]), [['status', 'TASK1.1', 'doing', 'REQ001']]);
  assert.equal(workspace.rows('event')[0].item_id, workspace.item('TASK1.1').id);
});

test('手改：a status that was changed in a document by hand is recorded as read from the document and pointed out', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  edit(workspace.task1, (text) => text.replace('status: "todo"', 'status: "doing"'));
  const report = await lines(workspace);
  assert.equal(lineOf(report, '登记：'), '登记：需求 0、特性 0、任务 0、步骤 0、Hotfix 条目 0');
  assert.equal(lineOf(report, '采用文档'), '采用文档 1；手改的状态 1 处已采用；下次请用 asdm-backlogs status 改状态');
  // The event and the work session of the change are in the ledger now, by the codes of the entry.
  const records = readFileSync(workspace.ledger, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line));
  assert.deepEqual(records.map((record) => [record.format, record.table, record.data.code]), [[1, 'event', 'TASK1.1'], [1, 'work_log', 'TASK1.1']]);
  assert.ok(records.every((record) => !('item_id' in record.data) && !('rev' in record.data)));
  const [event] = workspace.rows('event');
  assert.deepEqual([event.kind, event.code, event.from_status, event.to_status, event.actor, event.source, event.req_code], ['status', 'TASK1.1', 'todo', 'doing', 'unknown', 'document', 'REQ001']);
  assert.equal(event.item_id, workspace.item('TASK1.1').id);
  // The times and the work session that follow a status follow here too.
  assert.equal(workspace.item('TASK1.1').status, 'doing');
  assert.notEqual(workspace.item('TASK1.1').started_at, null);
  assert.deepEqual(workspace.rows('work_log').map((row) => [row.code, row.actor, row.source, row.ended_at]), [['TASK1.1', 'unknown', 'document', null]]);
  // A ticked box is a status that was changed by hand as well, and a requirement follows the status of its Plan.
  edit(workspace.task1, (text) => text.replace('- [ ] **STEP1.1.1**', '- [x] **STEP1.1.1**'));
  edit(workspace.plan, (text) => text.replace('status: "todo"', 'status: "doing"'));
  assert.equal(lineOf(await lines(workspace), '采用文档'), '采用文档 2；手改的状态 2 处已采用；下次请用 asdm-backlogs status 改状态');
  assert.deepEqual(workspace.rows('event').map((row) => [row.code, row.to_status]), [['TASK1.1', 'doing'], ['REQ001', 'doing'], ['STEP1.1.1', 'done']]);
});

test('记录：an entry the documents hold that the index did not know is recorded as created', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  writeFileSync(workspace.file('FT01', 'TASK1.3-closing.md'), THIRD_TASK);
  const report = await lines(workspace);
  assert.equal(lineOf(report, '索引：'), '索引：需求 1、特性 1、任务 3、步骤 5、Hotfix 条目 1');
  assert.equal(lineOf(report, '登记：'), '登记：需求 0、特性 0、任务 1、步骤 1、Hotfix 条目 0');
  assert.deepEqual(workspace.rows('event').map((row) => [row.kind, row.code, row.actor, row.source]), [
    ['created', 'TASK1.3', 'unknown', 'document'],
    ['created', 'STEP1.3.1', 'unknown', 'document'],
  ]);
});

test('删除：an entry that left the documents leaves the index, and its history stays by the codes of the entry', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  writeFileSync(workspace.file('FT01', 'TASK1.3-closing.md'), THIRD_TASK);
  await lines(workspace);
  edit(workspace.task1, (text) => text.replace('status: "todo"', 'status: "doing"'));
  await lines(workspace);
  // The third task and its step are gone from the documents, and the task that was changed by hand as well.
  rmSync(workspace.file('FT01', 'TASK1.3-closing.md'));
  rmSync(workspace.task1);
  const report = await lines(workspace);
  assert.equal(lineOf(report, '索引：'), '索引：需求 1、特性 1、任务 1、步骤 2、Hotfix 条目 1');
  assert.deepEqual(workspace.rows('item').map((row) => row.code), ['REQ001', 'FT01', 'TASK1.2', 'STEP1.2.1', 'STEP1.2.2', 'HOTFIX1', 'HOTFIX1.1', 'HOTFIX1.2']);
  // Nothing is marked as deleted: the history keeps what happened and names the entries that left by their codes.
  assert.ok(workspace.rows('item').every((row) => row.deleted_at === null));
  assert.deepEqual(workspace.rows('event').map((row) => [row.kind, row.code, row.req_code, row.item_id === null]), [
    ['created', 'TASK1.3', 'REQ001', true],
    ['created', 'STEP1.3.1', 'REQ001', true],
    ['status', 'TASK1.1', 'REQ001', true],
  ]);
  // A requirement whose directory is gone leaves the index as well.
  rmSync(workspace.suite, { recursive: true });
  await lines(workspace);
  assert.deepEqual(workspace.rows('item'), []);
});

test('依赖：the links of the index are what the frontmatter of an entry states it depends on and relates to', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  const id = (code) => workspace.item(code).id;
  assert.deepEqual(workspace.rows('link').map((row) => [row.type, row.from_id, row.to_id]), [['relates_to', id('HOTFIX1'), id('FT01')]]);
  // A dependency written into a document is in the index after the next run; one that was taken away is not.
  edit(workspace.task2, (text) => text.replace('feature: "FT01"', 'feature: "FT01"\ndepends_on:\n  - "TASK1.1"'));
  await lines(workspace);
  assert.deepEqual(workspace.rows('link').map((row) => [row.type, row.from_id, row.to_id]), [['depends_on', id('TASK1.2'), id('TASK1.1')], ['relates_to', id('HOTFIX1'), id('FT01')]]);
  edit(workspace.task2, (text) => text.replace('depends_on:\n  - "TASK1.1"\n', ''));
  await lines(workspace);
  assert.equal(workspace.rows('link').length, 1);
  // A dependency on an entry that is not in the documents is not a link of the index; `check` reports it.
  edit(workspace.task2, (text) => text.replace('feature: "FT01"', 'feature: "FT01"\ndepends_on:\n  - "TASK9.9"'));
  await lines(workspace);
  assert.equal(workspace.rows('link').length, 1);
});

test('检查：a document whose frontmatter does not follow the data dictionary is reported with its field, and so is a document without a frontmatter', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  edit(workspace.task1, (text) => text.replace('estimate_hours: 4', 'estimate_hours: -1'));
  writeFileSync(workspace.file('review-log.md'), '# 评审记录\n');
  const result = await workspace.run(['sync']);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(result.stdout.includes('文档问题（2）'), result.stdout);
  assert.ok(result.stdout.includes('- .asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md：frontmatter 的 estimate_hours 不符合数据字典：estimate_hours is a number from 0 on — not -1'), result.stdout);
  assert.ok(result.stdout.includes('- .asdm/workspace/backlogs/REQ001/review-log.md：进入 backlogs 的 Markdown 文档都要有 frontmatter（kind 是 document）'), result.stdout);
  // The entry is in the index all the same: the documents are what the index is built from.
  assert.equal(workspace.item('TASK1.1').code, 'TASK1.1');
  // A document that is placed wrong is reported with its path.
  writeFileSync(workspace.file('REQ001-FT02-stray.md'), '---\nschema: 1\nkind: "feature"\ncode: "FT02"\ntitle: "放错了地方"\nstatus: "todo"\nreview: "draft"\nbaseline:\n  repo: "a"\n  ref: "main"\nbranch: "b"\n---\n\n# REQ001 特性 2\n');
  const again = await workspace.run(['sync']);
  assert.ok(again.stdout.includes('REQ001-FT02-stray.md：这是旧布局里的文件'), again.stdout);
});

test('账本：the ledger holds the history by the codes of the entries and not the index; a record of the ledger that differs is written over the store', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  // Until something happened there is nothing to travel: the index is built out of the documents.
  assert.equal(readFileSync(workspace.ledger, 'utf8'), '');
  edit(workspace.task1, (text) => text.replace('status: "todo"', 'status: "doing"'));
  await lines(workspace);
  const records = readFileSync(workspace.ledger, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line));
  assert.deepEqual(records.map((record) => [record.format, record.table, record.data.req_code, record.data.code]), [[1, 'event', 'REQ001', 'TASK1.1'], [1, 'work_log', 'REQ001', 'TASK1.1']]);
  // Another clone ended the work session: its record is written over the open one here.
  const work = records.find((record) => record.table === 'work_log').data;
  writeFileSync(workspace.ledger, `${readFileSync(workspace.ledger, 'utf8').trimEnd().split('\n').map((line) => (JSON.parse(line).table === 'work_log' ? JSON.stringify({ format: 1, table: 'work_log', data: { ...work, ended_at: '2026-12-26T02:00:00.000Z' } }) : line)).join('\n')}\n`);
  rmSync(workspace.store);
  const again = await workspace.run(['sync']);
  assert.equal(again.code, 0, again.stderr);
  assert.ok(again.stdout.includes('导入账本：新增 2、更新 0、两边都保留 0'), again.stdout);
  assert.equal(workspace.rows('work_log')[0].ended_at, '2026-12-26T02:00:00.000Z');
  // The index is built out of the documents: the status they state is what the index holds.
  assert.equal(workspace.item('TASK1.1').status, 'doing');
});

test('英文：an English workspace reports in English', { skip: NEEDS_SQLITE }, async (t) => {
  const report = await lines(await makeSuite(t, { lang: 'en-US' }));
  assert.deepEqual(report.slice(0, 3), ['Index: 1 requirements, 1 features, 2 tasks, 4 steps, 1 Hotfix entries', 'Registered: 0 requirements, 0 features, 0 tasks, 0 steps, 0 Hotfix entries', 'Status changes taken from the documents 0']);
});

test('预留：a number that was reserved and whose documents appeared becomes the requirement itself', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  t.after(made.remove);
  const run = (argv) => call(made.root, argv);
  assert.equal((await run(['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await run(['req', 'reserve', '001', 'demo'])).code, 0);
  cpSync(SAMPLE, join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001'), { recursive: true });
  const result = await run(['sync']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(lineOf(result.stdout.trimEnd().split('\n'), '索引：'), INDEX_LINE);
  const db = openDatabase(join(made.root, '.asdm', 'workspace', '.data', 'backlogs.db'), { readOnly: true });
  try {
    const requirement = db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = 'REQ001'").get();
    assert.equal(requirement.path, '.asdm/workspace/backlogs/REQ001');
    assert.equal(requirement.status, 'todo');
  } finally {
    db.close();
  }
});

test('目录：a directory of the backlogs that is not a requirement is reported', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  writeFileSync(join(workspace.suite, '..', 'notes.txt'), 'x\n');
  const result = await workspace.run(['sync']);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(result.stdout.includes('- .asdm/workspace/backlogs/notes.txt：不是需求目录，已忽略'), result.stdout);
});

test('数据目录：sync makes a store that is missing, with the language of the settings', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  rmSync(workspace.store);
  assert.equal(lineOf(await lines(workspace), '索引：'), INDEX_LINE);
  const db = openDatabase(workspace.store, { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT value FROM meta WHERE key = 'lang'").get().value, 'zh-CN');
  } finally {
    db.close();
  }
});

test('进度概要：the progress summary the sync writes into a Plan states its headings and its words in the working language of the workspace — English in a workspace that works in English', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  t.after(() => made.remove());
  assert.equal((await call(made.root, ['init', '--lang', 'en-US'])).code, 0);
  assert.equal((await call(made.root, ['req', 'create', '--slug', 'demo', '--title', 'Demo'])).code, 0);
  assert.equal((await call(made.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'demo', '--title', 'Demo feature'])).code, 0);
  const plan = readFileSync(join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001', 'REQ001-Plan-demo.md'), 'utf8');
  const table = plan.slice(plan.indexOf('<!-- backlogs:progress:start -->'), plan.indexOf('<!-- backlogs:progress:end -->'));
  // The headings and every word of the table are English: no Chinese stands in a workspace that works in English.
  assert.match(table, /\| Type \| Code \| Title \| Status \| Review \| Summary \|/);
  assert.equal(/\p{Script=Han}/u.test(table), false, table);
});

test('索引：the sub-status a document states is written into the record of its entry by sync, and taken out again when the document no longer states it', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await makeSuite(t);
  const state = (path, change) => writeFileSync(path, updateDocument(readFileSync(path, 'utf8'), change));
  state(workspace.plan, (data) => ({ ...data, substatus: 'planning' }));
  state(workspace.hotfix, (data) => ({ ...data, substatus: 'triaging' }));
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  assert.deepEqual(workspace.rows('item').filter((row) => row.substatus !== null).map((row) => [row.code, row.substatus]), [['REQ001', 'planning'], ['HOTFIX1', 'triaging']]);
  state(workspace.plan, ({ substatus, ...data }) => data);
  state(workspace.hotfix, (data) => ({ ...data, substatus: 'fixing' }));
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  assert.deepEqual(workspace.rows('item').filter((row) => row.substatus !== null).map((row) => [row.code, row.substatus]), [['HOTFIX1', 'fixing']]);
});
