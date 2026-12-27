// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { assignBacklog, createBacklog } from '../scripts/lib/backlogs.mjs';
import { changeRow, insertRow, listRows, nowIso, openDatabase } from '../scripts/lib/schema.mjs';
import { parseDocument, updateDocument } from '../scripts/lib/frontmatter.mjs';
import { call, makeWorkspace, NEEDS_SQLITE, reconfirm, writeFeatureDoc, writeHotfixRecord } from './helpers.mjs';

// A feature document as the earlier layout wrote it; `writeFeatureDoc` writes its entries as the documents of the new layout.
const FEATURE = `# REQ001 特性 1：登录

> **状态：⏳ 待开始**

### TASK1.1: 建页

**状态：⬜ 待开始**

- [ ] **STEP1.1.1**（静态·准备）：准备。
  - 验证动作：test -f page.md
  - 期望输出：文件存在
`;

// A Hotfix record as the earlier layout wrote it, with two entries: the first is being fixed, the second is to triage.
const HOTFIX = `# REQ001 Hotfix 记录

> 特性合入之后发现的缺陷与调整。

## 当前条目

## HOTFIX1：看板的列太窄（2026-12-19 立档 · 修复中）

**日期**：2026-12-19　**发现环节**：看板的计划视图　**状态**：🔶 修复中

### 问题

列太窄。

### 根因

样式里的列宽太小。

### 修复

把列宽调大。

### 影响范围

看板的计划视图。

### 验证

- [ ] **HOTFIX1.1**（界面·计划视图）：打开看板 → 每一列不窄于 260 像素。
- [x] **HOTFIX1.2**（静态·样式）：样式文件里有列宽。

### 与特性的关系

特性 4 的看板。

## HOTFIX2：列表命令不显示计划（2026-12-19 立档 · 待排查）

**日期**：2026-12-19　**发现环节**：list 命令　**状态**：待排查

### 问题

### 根因

### 修复

### 影响范围

### 验证

- [ ] **HOTFIX2.1**（静态·检查）：检查。

### 与特性的关系

特性 3 的 list。
`;

/** A workspace with two requirements, the first with the documents of a feature written by hand — the overview of FT01 and its task TASK1.1 with its step —, after a run of sync. */
async function setup(t) {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  assert.equal((await call(root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await call(root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  assert.equal((await call(root, ['req', 'create', '--slug', 'other', '--title', '另一个'])).code, 0);
  const backlogs = join(root, '.asdm', 'workspace', 'backlogs');
  const suite = join(backlogs, 'REQ001');
  const feature = writeFeatureDoc(join(suite, 'REQ001-FT01-login.md'), FEATURE);
  const task = join(suite, 'FT01', 'TASK1.1-build-page.md');
  const store = join(root, '.asdm', 'workspace', '.data', 'backlogs.db');
  const sync = async () => assert.equal((await call(root, ['sync'])).code, 0);
  await sync();
  const items = () => {
    const db = openDatabase(store, { readOnly: true });
    try {
      return db.prepare('SELECT * FROM item ORDER BY rowid').all();
    } finally {
      db.close();
    }
  };
  return {
    root,
    backlogs,
    suite,
    feature,
    task,
    store,
    sync,
    items,
    storeStatus: (code, status) => {
      const db = openDatabase(store);
      try {
        changeRow(db, 'item', db.prepare('SELECT id FROM item WHERE code = ?').get(code).id, { status });
      } finally {
        db.close();
      }
    },
    // The content and the modification times of every file that a read-only command must leave alone.
    snapshot: () => {
      const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));
      const files = [store, ...walk(suite)];
      return Object.fromEntries(
        files.map((file) => [file, `${statSync(file).mtimeMs}:${createHash('sha256').update(readFileSync(file)).digest('hex')}`]),
      );
    },
  };
}

test('检查：a clean workspace has no problem, and a run changes nothing', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const before = workspace.snapshot();
  const result = await call(workspace.root, ['check']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '没有发现问题。\n');
  assert.deepEqual(workspace.snapshot(), before);
  // The status is content of the execution: a status set in the document is neither a problem nor a change after the review passed, and a run still changes nothing.
  writeFileSync(workspace.task, updateDocument(readFileSync(workspace.task, 'utf8'), { status: 'doing' }));
  const changed = workspace.snapshot();
  const pending = await call(workspace.root, ['check']);
  assert.equal(pending.code, 0, pending.stderr);
  assert.equal(pending.stdout, '没有发现问题。\n');
  assert.deepEqual(workspace.snapshot(), changed);
});

test('检查：a feature with two overviews and a task whose feature is gone are reported, and a ledger of the layout from before is refused', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  // A second overview in the directory of the feature: the one that sorts last is the duplicate; the one that sorts first stays.
  const copy = join(workspace.suite, 'FT01', 'REQ001-FT01-second.md');
  copyFileSync(workspace.feature, copy);
  const twice = await call(workspace.root, ['check']);
  assert.equal(twice.code, 1);
  assert.match(twice.stdout, /^问题（1）\n- \.asdm\/workspace\/backlogs\/REQ001\/FT01\/REQ001-FT01-second\.md：FT01 有两份特性概览\n$/);
  rmSync(copy);
  rmSync(workspace.feature);
  // A document that is gone is no problem by itself — the next run of sync takes its entries out of the index —; until the progress summary of the Plan is written again, its link to the document is broken.
  const gone = await call(workspace.root, ['check']);
  assert.equal(gone.code, 1);
  assert.match(gone.stdout, /^问题（1）\n- \.asdm\/workspace\/backlogs\/REQ001\/REQ001-Plan-demo\.md：指向 FT01\/REQ001-FT01-login\.md 的链接没有可以打开的文件\n$/);
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  assert.deepEqual(workspace.items().map((item) => item.code), ['REQ001', 'REQ002']);
  // The overview back: the index holds the feature again and there is no problem.
  writeFeatureDoc(join(workspace.suite, 'REQ001-FT01-login.md'), FEATURE);
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  const settled = await call(workspace.root, ['check']);
  assert.equal(settled.code, 0, settled.stdout);
  assert.equal(settled.stdout, '没有发现问题。\n');
  // A record of the ledger in the format of the earlier layout — an item with an identifier and a revision — cannot be read.
  const ledger = join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.jsonl');
  const id = '33333333-3333-4333-8333-333333333333';
  writeFileSync(ledger, `${readFileSync(ledger, 'utf8')}${JSON.stringify({ table: 'item', id, rev: 1, data: { id, kind: 'req', parent_id: null, root_id: id, code: 'REQ002', path: '.asdm/workspace/backlogs/REQ002', seq: 2, status: 'todo', doc_status: 'todo' } })}\n`);
  const taken = await call(workspace.root, ['check']);
  assert.equal(taken.code, 1);
  assert.match(taken.stdout, /^问题（1）\n- 账本无法读取：[^\n]*\n$/);
});

test('检查：usage that could not be read from a record file is stated as a notice — with where the record lies and why — and is no problem', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  // The note the board or a run of sync left: the usage of a conversation could not be read.
  const db = openDatabase(join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.db'));
  try {
    insertRow(db, 'usage_progress', { agent_session_id: 'conversation-1', file: '/records/conversation-1.jsonl', offset: 0, failed: '/records/conversation-1.jsonl: line 3 is not JSON', read_at: nowIso() });
    insertRow(db, 'usage_progress', { agent_session_id: 'conversation-2', file: '/records/conversation-2.jsonl', offset: 120, failed: 'there is no record file for the turn: /records/conversation-2.jsonl', read_at: nowIso() });
    // A conversation whose records were read states no failure and is not reported.
    insertRow(db, 'usage_progress', { agent_session_id: 'conversation-3', file: '/records/conversation-3.jsonl', offset: 4096, failed: null, read_at: nowIso() });
  } finally {
    db.close();
  }
  const before = workspace.snapshot();
  const result = await call(workspace.root, ['check']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '提示（2）\n- /records/conversation-1.jsonl：会话记录读取失败，下次运行 sync 会重试：/records/conversation-1.jsonl: line 3 is not JSON\n- /records/conversation-2.jsonl：会话记录读取失败，下次运行 sync 会重试：there is no record file for the turn: /records/conversation-2.jsonl\n没有发现问题。\n');
  assert.deepEqual(workspace.snapshot(), before);
  // A problem of the workspace is reported as one, and the notice stands apart from it.
  writeFileSync(workspace.feature, readFileSync(workspace.feature, 'utf8').replace('estimate_agent_hours: 0', 'estimate_agent_hours: "one"'));
  const mixed = await call(workspace.root, ['check']);
  assert.equal(mixed.code, 1, mixed.stderr);
  assert.match(mixed.stdout, /^提示（2）\n- \/records\/conversation-1\.jsonl：[^\n]*\n- \/records\/conversation-2\.jsonl：[^\n]*\n问题（1）\n- [^\n]*REQ001-FT01-login\.md：FT01 的 frontmatter 里 estimate_agent_hours 不符合数据字典：[^\n]*\n$/);
});

test('检查：a status changed in the index alone is no conflict — the index follows the document at the next run of sync', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  // The index is built from the documents; a status written into it by hand is not a second source.
  workspace.storeStatus('TASK1.1', 'done');
  const before = workspace.snapshot();
  const result = await call(workspace.root, ['check']);
  assert.equal(result.code, 0, result.stderr);
  // The task was completed in the index alone and was never in progress: that is pointed out, and is no problem.
  assert.equal(result.stdout, '提示（1）\n- TASK1.1 已完成，但从未处于进行中：它的工作期间的用量没有记到它上面（先建出任务并置为进行中，再动手——Plan 决策 77）\n没有发现问题。\n');
  assert.deepEqual(workspace.snapshot(), before);
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  assert.equal(workspace.items().find((item) => item.code === 'TASK1.1').status, 'todo');
});

test('列表：the entries are listed by level with their status and the title from their document', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await call(workspace.root, ['req', 'reserve', '003', 'alink-entry'])).code, 0);
  writeFileSync(workspace.task, updateDocument(readFileSync(workspace.task, 'utf8'), { status: 'done' }));
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  const result = await call(workspace.root, ['list', '--req', 'REQ001']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    result.stdout,
    [
      'REQ001  演示  ⏳ 待开始',
      '  FT01  登录  ⏳ 待开始',
      '    TASK1.1  建页  ✅ 已完成',
      '      STEP1.1.1  准备  ⬜ 待开始',
      '共 4 个条目：需求 1、特性 1、任务 1、步骤 1、Hotfix 0。',
      '',
    ].join('\n'),
  );
  const all = await call(workspace.root, ['list']);
  assert.equal(all.code, 0, all.stderr);
  assert.equal(all.stdout.split('\n')[0], 'REQ001  演示  ⏳ 待开始');
  assert.match(all.stdout, /^REQ002  另一个  ⏳ 待开始$/m);
  assert.match(all.stdout, /^REQ003  （预留给 alink-entry）  ⏳ 待开始$/m);
  assert.match(all.stdout, /共 6 个条目：需求 3、特性 1、任务 1、步骤 1、Hotfix 0。\n$/);
  // The listing ends with the total; the ledger holds the history — the creation of the two requirements by the command line, of the entries written by hand as the index found them, and the number kept for a third —, never the entries of the index.
  const records = readFileSync(join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(records.some((record) => record.table === 'item'), false);
  const created = (source) => records.filter((record) => record.table === 'event' && record.data.kind === 'created' && record.data.source === source).map((record) => record.data.code).sort();
  assert.deepEqual(created('cli'), ['REQ001', 'REQ002']);
  assert.deepEqual(created('document'), ['FT01', 'STEP1.1.1', 'TASK1.1']);
  assert.equal(records.filter((record) => record.table === 'reservation').length, 1);
});

test('列表：the filter by status takes a status or its word in the working language', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  writeFileSync(workspace.task, updateDocument(readFileSync(workspace.task, 'utf8'), { status: 'done' }));
  writeFileSync(workspace.feature, updateDocument(readFileSync(workspace.feature, 'utf8'), { status: 'blocked' }));
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  const done = await call(workspace.root, ['list', '--status', 'done']);
  assert.equal(done.stdout, '    TASK1.1  建页  ✅ 已完成\n共 1 个条目：需求 0、特性 0、任务 1、步骤 0、Hotfix 0。\n');
  const word = await call(workspace.root, ['list', '--status', '已完成', '--req', 'REQ001']);
  assert.equal(word.stdout, '    TASK1.1  建页  ✅ 已完成\n共 1 个条目：需求 0、特性 0、任务 1、步骤 0、Hotfix 0。\n');
  const blocked = await call(workspace.root, ['list', '--status', '阻塞']);
  assert.equal(blocked.stdout, '  FT01  登录  ⛔ 阻塞\n共 1 个条目：需求 0、特性 1、任务 0、步骤 0、Hotfix 0。\n');
  const todo = await call(workspace.root, ['list', '--status', 'todo', '--req', 'REQ002']);
  assert.equal(todo.stdout, 'REQ002  另一个  ⏳ 待开始\n共 1 个条目：需求 1、特性 0、任务 0、步骤 0、Hotfix 0。\n');
  const unknown = await call(workspace.root, ['list', '--status', 'later']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /状态可以是 todo、doing、done、blocked、cancelled/);
  const unknownRequirement = await call(workspace.root, ['list', '--req', 'REQ009']);
  assert.equal(unknownRequirement.code, 1);
  assert.match(unknownRequirement.stderr, /REQ009 is not registered in the tracking store/);
});

test('列表：a requirement in a plan is listed with the name of the plan, one that is not scheduled without', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  // REQ001 is put into a plan through the library of the plans, as the board does.
  const db = openDatabase(workspace.store);
  let plan;
  try {
    plan = createBacklog(db, { name: '迭代 1' });
    assignBacklog(db, { itemId: db.prepare("SELECT id FROM item WHERE kind = 'req' AND code = 'REQ001'").get().id, backlogId: plan.id });
  } finally {
    db.close();
  }
  const all = await call(workspace.root, ['list']);
  assert.equal(all.code, 0, all.stderr);
  assert.equal(all.stdout.split('\n')[0], 'REQ001  演示  ⏳ 待开始  （迭代 1）');
  assert.match(all.stdout, /^REQ002  另一个  ⏳ 待开始$/m);
  const one = await call(workspace.root, ['list', '--req', 'REQ001']);
  assert.equal(one.stdout.split('\n')[0], 'REQ001  演示  ⏳ 待开始  （迭代 1）');
  // Out of the plan again: the line has no plan any more.
  const again = openDatabase(workspace.store);
  try {
    assignBacklog(again, { itemId: again.prepare("SELECT id FROM item WHERE kind = 'req' AND code = 'REQ001'").get().id, backlogId: null });
  } finally {
    again.close();
  }
  assert.equal((await call(workspace.root, ['list', '--req', 'REQ001'])).stdout.split('\n')[0], 'REQ001  演示  ⏳ 待开始');
});

// A feature document of the suite of the workspace for the feature `code` with the title `title`: the feature number `n` with the letter `letter` of an inserted feature, as the layout from before wrote it.
function featureDocument(code, n, letter, title) {
  return FEATURE.replaceAll('TASK1.', `TASK${n}${letter}.`).replaceAll('STEP1.', `STEP${n}${letter}.`).replace('特性 1：登录', `特性 ${n}${letter}：${title}`);
}

test('列表：inserted features are listed by their code, whatever number they were inserted after', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  // A feature inserted after FT01 and the feature FT02, each in the directory named by its code.
  writeFeatureDoc(join(workspace.suite, 'FT02', 'REQ001-FT02-other.md'), featureDocument('FT02', 2, '', '另一个'));
  writeFeatureDoc(join(workspace.suite, 'FT01B', 'REQ001-FT01B-more.md'), featureDocument('FT01B', 1, 'B', '再插入'));
  writeFeatureDoc(join(workspace.suite, 'FT01A', 'REQ001-FT01A-extra.md'), featureDocument('FT01A', 1, 'A', '插入'));
  await workspace.sync();
  assert.deepEqual(readdirSync(workspace.suite).sort(), ['FT01', 'FT01A', 'FT01B', 'FT02', 'REQ001-Plan-demo.md', 'REQ001-Solution-demo.md', 'review-log.md']);
  const result = await call(workspace.root, ['list', '--req', 'REQ001']);
  assert.equal(result.code, 0, result.stderr);
  const codes = result.stdout.split('\n').map((line) => /^\s*(\S+)\s{2}/.exec(line)?.[1]).filter(Boolean);
  assert.deepEqual(codes, [
    'REQ001',
    'FT01', 'TASK1.1', 'STEP1.1.1',
    'FT01A', 'TASK1A.1', 'STEP1A.1.1',
    'FT01B', 'TASK1B.1', 'STEP1B.1.1',
    'FT02', 'TASK2.1', 'STEP2.1.1',
  ]);
  assert.match(result.stdout, /共 13 个条目：需求 1、特性 4、任务 4、步骤 4、Hotfix 0。\n$/);
});

test('重新编号：the directory and the files are renamed, the frontmatter and the index follow and the links stay', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  // A Hotfix entry that relates to the feature: the link between them is what the documents state.
  writeHotfixRecord(join(workspace.suite, 'REQ001-Hotfix-demo.md'), HOTFIX);
  await workspace.sync();
  const before = workspace.items().length;
  const result = await call(workspace.root, ['renumber', 'REQ001']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^REQ001 已改为 REQ003：目录与 4 个文件已改名，跟踪库随之更新，关联关系保持不变\n文档内容里还有 \d+ 处写着 REQ001（标题与链接），需要手工修改\n$/);
  // The old code is gone from the names of the directory and of the files that carry it; the directories named by the codes of the entries stay.
  assert.deepEqual(readdirSync(workspace.backlogs).sort(), ['REQ002', 'REQ003']);
  assert.deepEqual(readdirSync(join(workspace.backlogs, 'REQ003')).sort(), ['FT01', 'REQ003-Plan-demo.md', 'REQ003-Solution-demo.md', 'hotfix', 'review-log.md']);
  assert.deepEqual(readdirSync(join(workspace.backlogs, 'REQ003', 'FT01')).sort(), ['REQ003-FT01-login.md', 'TASK1.1-build-page.md']);
  assert.equal(existsSync(workspace.suite), false);
  // The frontmatter of the documents of the requirement states the new code; the documents of the entries keep theirs.
  const frontmatter = (path) => parseDocument(readFileSync(join(workspace.backlogs, 'REQ003', path), 'utf8')).data;
  assert.equal(frontmatter('REQ003-Plan-demo.md').code, 'REQ003');
  assert.equal(frontmatter('FT01/REQ003-FT01-login.md').code, 'FT01');
  const items = workspace.items();
  assert.equal(items.length, before);
  const item = (code) => items.find((row) => row.code === code);
  assert.deepEqual([item('REQ003').path, item('REQ003').req_code], ['.asdm/workspace/backlogs/REQ003', 'REQ003']);
  assert.equal(item('REQ001'), undefined);
  // Every entry belongs to the renamed requirement and lies in its directory.
  for (const [code, path] of [['FT01', 'FT01/REQ003-FT01-login.md'], ['TASK1.1', 'FT01/TASK1.1-build-page.md'], ['STEP1.1.1', 'FT01/TASK1.1-build-page.md'], ['HOTFIX1', 'hotfix/HOTFIX1-narrow-columns.md']]) {
    assert.deepEqual([item(code).req_code, item(code).path], ['REQ003', `.asdm/workspace/backlogs/REQ003/${path}`], code);
  }
  const again = openDatabase(workspace.store, { readOnly: true });
  try {
    // The links the Hotfix entries state to the feature are what the documents state.
    assert.deepEqual(listRows(again, 'link').map((row) => [row.from_id, row.to_id, row.type]), [['HOTFIX1', 'HOTFIX2'].map((code) => item(code).id).map((from) => [from, item('FT01').id, 'relates_to'])].flat());
    // The history follows: the events of the entries name the new requirement and reach them in the index; the number that was given up is recorded as deleted.
    const events = listRows(again, 'event');
    assert.equal(events.filter((row) => row.code === 'HOTFIX1').every((row) => row.req_code === 'REQ003' && row.item_id === item('HOTFIX1').id), true);
    assert.deepEqual(events.filter((row) => row.req_code === 'REQ001').map((row) => [row.code, row.kind, row.reason]), [['REQ001', 'deleted', 'renumbered to REQ003']]);
  } finally {
    again.close();
  }
  // The renamed suite reads back as the new requirement, and a run of sync finds nothing new.
  const synced = await call(workspace.root, ['sync']);
  assert.equal(synced.code, 0, synced.stdout);
  assert.match(synced.stdout, /登记：需求 0、特性 0、任务 0、步骤 0、Hotfix 条目 0\n/);
  const listed = await call(workspace.root, ['list', '--req', 'REQ003']);
  assert.equal(listed.stdout.split('\n')[0], 'REQ003  演示  ⏳ 待开始');
  // The number that was given up is not handed out again.
  assert.equal((await call(workspace.root, ['req', 'create', '--slug', 'third', '--title', '第三个'])).code, 0);
  assert.ok(existsSync(join(workspace.backlogs, 'REQ004')));
});

test('重新编号：a directory with the files of two requirements is refused, and nothing changes', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  copyFileSync(join(workspace.suite, 'REQ001-Plan-demo.md'), join(workspace.suite, 'REQ001-Plan-second.md'));
  const before = workspace.snapshot();
  const result = await call(workspace.root, ['renumber', 'REQ001']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /the directory of REQ001 holds 2 Plan\(s\) and 1 Solution\(s\): it holds the files of more than one requirement/);
  assert.deepEqual(workspace.snapshot(), before);
  rmSync(join(workspace.suite, 'REQ001-Plan-second.md'));
  assert.equal((await call(workspace.root, ['req', 'reserve', '003', 'alink-entry'])).code, 0);
  for (const [args, code, message] of [
    [['renumber'], 2, /renumber takes the code of a requirement/],
    [['renumber', 'FT01'], 2, /renumber takes the code of a requirement/],
    [['renumber', 'REQ009'], 1, /REQ009 is not registered in the tracking store/],
    [['renumber', 'REQ003'], 1, /REQ003 is a reserved number without documents/],
  ]) {
    const refused = await call(workspace.root, args);
    assert.equal(refused.code, code, `${args.join(' ')}: ${refused.stderr}`);
    assert.match(refused.stderr, message);
  }
  assert.deepEqual(readdirSync(workspace.backlogs).sort(), ['REQ001', 'REQ002']);
});

test('an English workspace reports in English', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  assert.equal((await call(root, ['init', '--lang', 'en-US'])).code, 0);
  assert.equal((await call(root, ['req', 'create', '--slug', 'demo', '--title', 'A Demo'])).code, 0);
  const suite = join(root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  const dir = join(suite, 'FT01');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'REQ001-FT01-first.md'), '---\nschema: 1\nkind: "feature"\ncode: "FT01"\ntitle: "The First"\nstatus: "todo"\nreview: "pending"\nowner: "Lei Xu"\nestimate_agent_hours: 0\nestimate_human_hours: 0\nbaseline:\n  repo: "asdm-skills"\n  ref: "main"\nbranch: "feat/first"\n---\n\n# REQ001 Feature 1: The First\n');
  writeFileSync(join(dir, 'TASK1.1-build.md'), '---\nschema: 1\nkind: "task"\ncode: "TASK1.1"\ntitle: "Build"\nstatus: "todo"\nreview: "pending"\nfeature: "FT01"\nowner: "Lei Xu"\nestimate_agent_hours: 0\nestimate_human_hours: 0\n---\n\n# TASK1.1: Build\n');
  assert.equal((await call(root, ['sync'])).code, 0);
  const check = await call(root, ['check']);
  assert.equal(check.code, 0, check.stderr);
  assert.equal(check.stdout, 'No problems found.\n');
  const list = await call(root, ['list']);
  assert.equal(list.stdout, 'REQ001  A Demo  ⏳ Not started\n  FT01  The First  ⏳ Not started\n    TASK1.1  Build  ⬜ Not started\n3 entries: 1 requirements, 1 features, 1 tasks, 0 steps, 0 Hotfix entries.\n');
});

test('列表 Hotfix：the Hotfix entries of a requirement and their verification steps are listed with their status', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const first = writeHotfixRecord(join(workspace.suite, 'REQ001-Hotfix-demo.md'), HOTFIX);
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  const one = await call(workspace.root, ['list', '--req', 'REQ001']);
  assert.equal(one.code, 0, one.stderr);
  assert.equal(
    one.stdout,
    [
      'REQ001  演示  ⏳ 待开始',
      '  FT01  登录  ⏳ 待开始',
      '    TASK1.1  建页  ⬜ 待开始',
      '      STEP1.1.1  准备  ⬜ 待开始',
      '  HOTFIX1  看板的列太窄  🔶 进行中',
      '    HOTFIX1.1  打开看板 → 每一列不窄于 260 像素。  ⬜ 待开始',
      '    HOTFIX1.2  样式文件里有列宽。  ✅ 已完成',
      '  HOTFIX2  列表命令不显示计划  ⬜ 待开始',
      '    HOTFIX2.1  检查。  ⬜ 待开始',
      '共 9 个条目：需求 1、特性 1、任务 1、步骤 4、Hotfix 2。',
      '',
    ].join('\n'),
  );
  // The filter by status takes the words of a Hotfix entry as well.
  const fixing = await call(workspace.root, ['list', '--status', 'doing']);
  assert.equal(fixing.stdout, '  HOTFIX1  看板的列太窄  🔶 进行中\n共 1 个条目：需求 0、特性 0、任务 0、步骤 0、Hotfix 1。\n');
  const all = await call(workspace.root, ['list']);
  assert.match(all.stdout, /共 10 个条目：需求 2、特性 1、任务 1、步骤 4、Hotfix 2。\n$/);
  // Without its document an entry leaves the index, and the total reads as before.
  rmSync(dirname(first), { recursive: true });
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  assert.equal((await call(workspace.root, ['list'])).stdout.trim().split('\n').at(-1), '共 5 个条目：需求 2、特性 1、任务 1、步骤 1、Hotfix 0。');
});

test('检查 Hotfix：the status and the ticks of a Hotfix entry are content of the execution; a verification step that states a verification and no expected output is a problem, and one that states no part at all — the way the Hotfix records were written before — is accepted', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const first = writeHotfixRecord(join(workspace.suite, 'REQ001-Hotfix-demo.md'), HOTFIX);
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  const clean = await call(workspace.root, ['check']);
  assert.equal(clean.code, 0, clean.stderr);
  assert.equal(clean.stdout, '没有发现问题。\n');
  // The status of the first entry changes in its frontmatter, and a step of the second is ticked: neither is a problem.
  writeFileSync(first, updateDocument(readFileSync(first, 'utf8'), { status: 'done' }));
  const second = join(dirname(first), 'HOTFIX2-task-9.md');
  writeFileSync(second, readFileSync(second, 'utf8').replace('- [ ] **HOTFIX2.1**', '- [x] **HOTFIX2.1**'));
  const pending = await call(workspace.root, ['check']);
  assert.equal(pending.code, 0, pending.stderr);
  assert.equal(pending.stdout, '没有发现问题。\n');
  // A verification step that states no part at all is accepted: its description alone tells what was to be seen — the way the Hotfix records were written before the documents took a frontmatter.
  const before = workspace.snapshot();
  writeFileSync(second, readFileSync(second, 'utf8').replace(/^  - expect: .*\n/m, ''));
  // The document is confirmed again, so that the change is not reported as one after the review passed.
  assert.equal(await reconfirm(workspace, 'REQ001', 'HOTFIX2'), 1);
  const bare = await call(workspace.root, ['check']);
  assert.equal(bare.code, 0, bare.stderr);
  assert.equal(bare.stdout, '没有发现问题。\n');
  // A step that states a verification and no expected output does not say what tells that it passed: a document issue, stated without changing anything.
  writeFileSync(second, readFileSync(second, 'utf8').replace(/^(- \[[ x]\] \*\*HOTFIX2\.1\*\*[^\n]*\n)/m, '$1  - verify: 运行检查\n'));
  assert.equal(await reconfirm(workspace, 'REQ001', 'HOTFIX2'), 1);
  const issue = await call(workspace.root, ['check']);
  assert.equal(issue.code, 1);
  assert.match(issue.stdout, /^问题（1）\n- \.asdm\/workspace\/backlogs\/REQ001\/hotfix\/HOTFIX2-task-9\.md 第 [0-9]+ 行：HOTFIX2\.1 没有期望输出（expect）\n$/);
  assert.equal(workspace.snapshot()[workspace.store], before[workspace.store]);
});
