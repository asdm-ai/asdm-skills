// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import test from 'node:test';
import { assignBacklog, createBacklog } from '../scripts/lib/backlogs.mjs';
import { changeRow, insertRow, listRows, nowIso, openDatabase } from '../scripts/lib/schema.mjs';
import { call, link, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

const FEATURE = `# REQ001 特性 1：登录

> **状态：⏳ 待开始**

### TASK1.1: 建页

**状态：⬜ 待开始**

- [ ] **STEP1.1.1**（静态·准备）：准备。
`;

// A Hotfix record with two entries that state all six sections; the first is being fixed, the second is to triage.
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

/** A workspace with two requirements, the first with a hand-written feature document, after a run of sync. */
async function setup(t) {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  assert.equal((await call(root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await call(root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  assert.equal((await call(root, ['req', 'create', '--slug', 'other', '--title', '另一个'])).code, 0);
  const backlogs = join(root, '.asdm', 'workspace', 'backlogs');
  const suite = join(backlogs, 'REQ001');
  const feature = join(suite, 'REQ001-FT01-login.md');
  writeFileSync(feature, FEATURE);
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
      const files = [store, ...readdirSync(suite).map((file) => join(suite, file))];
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
  assert.equal(result.stdout, '没有发现问题。\n待同步（运行 sync 处理）：状态 0 处、进度概要 0 份、删除标记 0 个、账本记录 0 条\n');
  assert.deepEqual(workspace.snapshot(), before);
  // What sync would settle is counted, not reported as a problem.
  writeFileSync(workspace.feature, FEATURE.replace('**状态：⬜ 待开始**', '**状态：🔶 进行中**'));
  const changed = workspace.snapshot();
  const pending = await call(workspace.root, ['check']);
  assert.equal(pending.code, 0, pending.stderr);
  assert.match(pending.stdout, /^没有发现问题。\n待同步（运行 sync 处理）：状态 1 处、进度概要 1 份、删除标记 0 个、账本记录 0 条\n$/);
  assert.deepEqual(workspace.snapshot(), changed);
});

test('检查：missing documents and codes that appear twice are reported', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const copy = join(workspace.suite, 'REQ001-FT01-copy.md');
  copyFileSync(workspace.feature, copy);
  const twice = await call(workspace.root, ['check']);
  assert.equal(twice.code, 1);
  // The document that sorts last is the duplicate; the one that sorts first stays.
  assert.match(twice.stdout, /^编号冲突（1）\n- \.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT01-login\.md：特性 FT01 出现两次，只登记了排在前面的那份\n待同步（运行 sync 处理）：状态 0 处、进度概要 1 份、删除标记 0 个、账本记录 0 条\n/);
  rmSync(copy);
  rmSync(workspace.feature);
  // A document that is gone is not a problem by itself — a run of sync marks its entries as deleted —, but the links that reached it are broken until the progress summary of the Plan is written again.
  const gone = await call(workspace.root, ['check']);
  assert.equal(gone.code, 1);
  assert.match(gone.stdout, /^文档问题（1）\n- \.asdm\/workspace\/backlogs\/REQ001\/REQ001-Plan-demo\.md：指向 \.\/REQ001-FT01-login\.md 的链接没有可以打开的文件\n待同步（运行 sync 处理）：状态 0 处、进度概要 1 份、删除标记 3 个、账本记录 0 条\n/);
  // Once sync ran, the entries are marked as deleted and the summary no longer links to the document.
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  const settled = await call(workspace.root, ['check']);
  assert.equal(settled.code, 0);
  assert.match(settled.stdout, /^没有发现问题。\n待同步（运行 sync 处理）：状态 0 处、进度概要 0 份、删除标记 0 个、账本记录 0 条\n/);
  // The ledger of another clone names a requirement whose code is held by another record.
  writeFileSync(workspace.feature, FEATURE);
  const ledger = join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.jsonl');
  const id = '33333333-3333-4333-8333-333333333333';
  writeFileSync(ledger, `${readFileSync(ledger, 'utf8')}${JSON.stringify({ table: 'item', id, rev: 1, data: { id, kind: 'req', parent_id: null, root_id: id, code: 'REQ002', path: '.asdm/workspace/backlogs/REQ002', seq: 2, status: 'todo', doc_status: 'todo' } })}\n`);
  const taken = await call(workspace.root, ['check']);
  assert.equal(taken.code, 1);
  assert.match(taken.stdout, /^编号冲突（1）\n- REQ002 的编号已被另一条记录占用，账本里的这条记录没有导入（标识 33333333-3333-4333-8333-333333333333）\n/);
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
  assert.equal(result.stdout, '没有发现问题。\n用量读取失败（只是提示，不算问题；记录文件还在的，下次运行 sync 会重试）（2）\n- /records/conversation-1.jsonl：/records/conversation-1.jsonl: line 3 is not JSON\n- /records/conversation-2.jsonl：there is no record file for the turn: /records/conversation-2.jsonl\n待同步（运行 sync 处理）：状态 0 处、进度概要 0 份、删除标记 0 个、账本记录 0 条\n');
  assert.deepEqual(workspace.snapshot(), before);
  // A problem of the workspace is reported as one, and the notice stands apart from it.
  writeFileSync(workspace.feature, FEATURE.replace('**状态：⬜ 待开始**', '**状态：🔶 进行中**'));
  const mixed = await call(workspace.root, ['check']);
  assert.equal(mixed.code, 0, mixed.stderr);
  assert.match(mixed.stdout, /^没有发现问题。\n用量读取失败（[^\n]*）（2）\n- \/records\/conversation-1\.jsonl：[^\n]*\n- \/records\/conversation-2\.jsonl：[^\n]*\n待同步（运行 sync 处理）：状态 1 处、进度概要 1 份、删除标记 0 个、账本记录 0 条\n$/);
});

test('检查：a status that changed on both sides is reported as a conflict and nothing changes', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  writeFileSync(workspace.feature, FEATURE.replace('**状态：⬜ 待开始**', '**状态：🔶 进行中**'));
  workspace.storeStatus('TASK1.1', 'done');
  const before = workspace.snapshot();
  const result = await call(workspace.root, ['check']);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /^状态冲突（1）\n- TASK1\.1：文档里是 🔶 进行中，跟踪库里是 ✅ 已完成\n/);
  assert.deepEqual(workspace.snapshot(), before);
});

test('列表：the entries are listed by level with their status and the title from their document', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await call(workspace.root, ['req', 'reserve', '003', 'alink-entry'])).code, 0);
  workspace.storeStatus('TASK1.1', 'done');
  const result = await call(workspace.root, ['list', '--req', 'REQ001']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    result.stdout,
    [
      'REQ001  演示  ⏳ 待开始',
      '  FT01  登录  ⏳ 待开始',
      '    TASK1.1  建页  ✅ 已完成',
      '      STEP1.1.1  准备  ⬜ 待开始',
      '共 4 个条目：需求 1、特性 1、任务 1、步骤 1。',
      '',
    ].join('\n'),
  );
  const all = await call(workspace.root, ['list']);
  assert.equal(all.code, 0, all.stderr);
  assert.equal(all.stdout.split('\n')[0], 'REQ001  演示  ⏳ 待开始');
  assert.match(all.stdout, /^REQ002  另一个  ⏳ 待开始$/m);
  assert.match(all.stdout, /^REQ003  （预留给 alink-entry）  ⏳ 待开始$/m);
  assert.match(all.stdout, /共 6 个条目：需求 3、特性 1、任务 1、步骤 1。\n$/);
  // The listing ends with the total, so that the item records of the ledger and the lines of a listing can be counted against each other.
  const records = readFileSync(join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(records.filter((record) => record.table === 'item').length, 6);
  // A reserved number is not created; every other entry carries the event of its creation.
  assert.equal(records.filter((record) => record.table === 'event').length, 5);
});

test('列表：the filter by status takes a status or its word in the working language', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  workspace.storeStatus('TASK1.1', 'done');
  workspace.storeStatus('FT01', 'blocked');
  const done = await call(workspace.root, ['list', '--status', 'done']);
  assert.equal(done.stdout, '    TASK1.1  建页  ✅ 已完成\n共 1 个条目：需求 0、特性 0、任务 1、步骤 0。\n');
  const word = await call(workspace.root, ['list', '--status', '已完成', '--req', 'REQ001']);
  assert.equal(word.stdout, '    TASK1.1  建页  ✅ 已完成\n共 1 个条目：需求 0、特性 0、任务 1、步骤 0。\n');
  const blocked = await call(workspace.root, ['list', '--status', '阻塞']);
  assert.equal(blocked.stdout, '  FT01  登录  ⛔ 阻塞\n共 1 个条目：需求 0、特性 1、任务 0、步骤 0。\n');
  const todo = await call(workspace.root, ['list', '--status', 'todo', '--req', 'REQ002']);
  assert.equal(todo.stdout, 'REQ002  另一个  ⏳ 待开始\n共 1 个条目：需求 1、特性 0、任务 0、步骤 0。\n');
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

// A feature document of the suite of the workspace: the feature `code` with the title `title`, a task and a step, as `ft create` writes it for the feature number `n` with the letter `letter` of an inserted feature.
function featureDocument(code, n, letter, title) {
  return FEATURE.replaceAll('TASK1.', `TASK${n}${letter}.`).replaceAll('STEP1.', `STEP${n}${letter}.`).replace('特性 1：登录', `特性 ${code}：${title}`);
}

test('列表：inserted features are listed by their code, whatever sequence number they were registered with', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  // Two features inserted after FT01 and the feature FT02.
  writeFileSync(join(workspace.suite, 'REQ001-FT02-other.md'), featureDocument('FT02', 2, '', '另一个'));
  writeFileSync(join(workspace.suite, 'REQ001-FT01B-more.md'), featureDocument('FT01B', 1, 'B', '再插入'));
  writeFileSync(join(workspace.suite, 'REQ001-FT01A-extra.md'), featureDocument('FT01A', 1, 'A', '插入'));
  await workspace.sync();
  // `ft create --after` registers an inserted feature with the sequence number of the feature it follows.
  const db = openDatabase(workspace.store);
  try {
    for (const [code, seq] of [['FT02', 2], ['FT01A', 1], ['FT01B', 1]]) changeRow(db, 'item', db.prepare('SELECT id FROM item WHERE code = ?').get(code).id, { seq });
  } finally {
    db.close();
  }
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
  assert.match(result.stdout, /共 13 个条目：需求 1、特性 4、任务 4、步骤 4。\n$/);
});

test('重新编号：the directory and the files are renamed, the store follows and the links stay', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const byCode = (code) => workspace.items().find((item) => item.code === code && item.kind !== 'req' && item.kind !== 'ft');
  const req = workspace.items().find((item) => item.code === 'REQ001');
  const ft = workspace.items().find((item) => item.code === 'FT01');
  const task = byCode('TASK1.1');
  const step = byCode('STEP1.1.1');
  const other = workspace.items().find((item) => item.code === 'REQ002');
  const db = openDatabase(workspace.store);
  try {
    link(db, task.id, other.id);
  } finally {
    db.close();
  }
  const before = workspace.items().length;
  const result = await call(workspace.root, ['renumber', 'REQ001']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^REQ001 已改为 REQ003：目录与 4 个文件已改名，跟踪库随之更新，关联关系保持不变\n文档内容里还有 \d+ 处写着 REQ001（标题与链接），需要手工修改\n$/);
  // The old code is gone from the names of the directory and the files.
  assert.deepEqual(readdirSync(workspace.backlogs).sort(), ['REQ002', 'REQ003']);
  assert.deepEqual(
    readdirSync(join(workspace.backlogs, 'REQ003')).sort(),
    ['REQ003-FT01-login.md', 'REQ003-Plan-demo.md', 'REQ003-Solution-demo.md', 'review-log.md'],
  );
  assert.equal(existsSync(workspace.suite), false);
  const items = workspace.items();
  assert.equal(items.length, before);
  const requirement = items.find((item) => item.id === req.id);
  assert.deepEqual([requirement.code, requirement.path, requirement.seq], ['REQ003', '.asdm/workspace/backlogs/REQ003', 3]);
  assert.equal(items.find((item) => item.id === ft.id).path, '.asdm/workspace/backlogs/REQ003/REQ003-FT01-login.md');
  assert.equal(items.find((item) => item.id === step.id).path, '.asdm/workspace/backlogs/REQ003/REQ003-FT01-login.md');
  // The links name identifiers and are untouched.
  const again = openDatabase(workspace.store, { readOnly: true });
  try {
    assert.deepEqual(listRows(again, 'link').map((row) => [row.from_id, row.to_id]), [[task.id, other.id]]);
  } finally {
    again.close();
  }
  assert.equal(readFileSync(join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.jsonl'), 'utf8').includes('"code":"REQ003"'), true);
  // The renamed suite reads back as the new requirement, and sync agrees.
  const synced = await call(workspace.root, ['sync']);
  assert.equal(synced.code, 0, synced.stdout);
  assert.match(synced.stdout, /登记：需求 0、特性 0、任务 0、步骤 0\n/);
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
  for (const [args, code, message] of [
    [['renumber'], 2, /renumber takes the code of a requirement/],
    [['renumber', 'FT01'], 2, /renumber takes the code of a requirement/],
    [['renumber', 'REQ009'], 1, /REQ009 is not registered in the tracking store/],
    [['renumber', 'REQ003'], 1, /REQ003 is a reserved number without documents/],
  ]) {
    await call(workspace.root, ['req', 'reserve', '003', 'alink-entry']);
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
  mkdirSync(suite, { recursive: true });
  writeFileSync(join(suite, 'REQ001-FT01-first.md'), '# REQ001 Feature 1: The First\n\n> **Status: ⏳ Not started**\n\n### TASK1.1: Build\n\n**Status: ⬜ Not started**\n');
  assert.equal((await call(root, ['sync'])).code, 0);
  const check = await call(root, ['check']);
  assert.equal(check.code, 0, check.stderr);
  assert.match(check.stdout, /^No problems were found\.\nWaiting for a run of sync: 0 statuses, 0 progress summaries, 0 entries to be marked as deleted, 0 records of the ledger\n$/);
  const list = await call(root, ['list']);
  assert.equal(list.stdout, 'REQ001  A Demo  ⏳ Not started\n  FT01  The First  ⏳ Not started\n    TASK1.1  Build  ⬜ Not started\n3 entries: 1 requirements, 1 features, 1 tasks, 0 steps.\n');
});

test('列表 Hotfix：the Hotfix entries of a requirement and their verification steps are listed with their status', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  writeFileSync(join(workspace.suite, 'REQ001-Hotfix-demo.md'), HOTFIX);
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
      '  HOTFIX1  看板的列太窄  🔶 修复中',
      '    HOTFIX1.1  计划视图  ⬜ 待开始',
      '    HOTFIX1.2  样式  ✅ 已完成',
      '  HOTFIX2  列表命令不显示计划  ⬜ 待排查',
      '    HOTFIX2.1  检查  ⬜ 待开始',
      '共 9 个条目：需求 1、特性 1、任务 1、步骤 4、Hotfix 2。',
      '',
    ].join('\n'),
  );
  // The filter by status takes the words of a Hotfix entry as well.
  const fixing = await call(workspace.root, ['list', '--status', '修复中']);
  assert.equal(fixing.stdout, '  HOTFIX1  看板的列太窄  🔶 修复中\n共 1 个条目：需求 0、特性 0、任务 0、步骤 0、Hotfix 1。\n');
  const all = await call(workspace.root, ['list']);
  assert.match(all.stdout, /共 10 个条目：需求 2、特性 1、任务 1、步骤 4、Hotfix 2。\n$/);
  // Without a Hotfix record its entries are marked as deleted, and the total reads as before.
  rmSync(join(workspace.suite, 'REQ001-Hotfix-demo.md'));
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  assert.equal((await call(workspace.root, ['list'])).stdout.trim().split('\n').at(-1), '共 5 个条目：需求 2、特性 1、任务 1、步骤 1。');
});

test('检查 Hotfix：the changes of a Hotfix entry that wait for sync are counted, and a clean record has no problem', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  writeFileSync(join(workspace.suite, 'REQ001-Hotfix-demo.md'), HOTFIX);
  assert.equal((await call(workspace.root, ['sync'])).code, 0);
  const clean = await call(workspace.root, ['check']);
  assert.equal(clean.code, 0, clean.stderr);
  assert.match(clean.stdout, /没有发现问题。\n待同步（运行 sync 处理）：状态 0 处、进度概要 0 份、删除标记 0 个、账本记录 0 条\n/);
  workspace.storeStatus('HOTFIX1', 'done');
  writeFileSync(join(workspace.suite, 'REQ001-Hotfix-demo.md'), readFileSync(join(workspace.suite, 'REQ001-Hotfix-demo.md'), 'utf8').replace('- [ ] **HOTFIX2.1**', '- [x] **HOTFIX2.1**'));
  const pending = await call(workspace.root, ['check']);
  assert.equal(pending.code, 0, pending.stderr);
  assert.match(pending.stdout, /待同步（运行 sync 处理）：状态 2 处、进度概要 0 份、删除标记 0 个、账本记录 0 条\n/);
  // A record that lacks a section is a document issue, stated without changing anything.
  const before = workspace.snapshot();
  writeFileSync(join(workspace.suite, 'REQ001-Hotfix-demo.md'), HOTFIX.replace('### 根因\n\n### 修复\n\n### 影响范围\n\n### 验证\n\n- [ ] **HOTFIX2.1**', '### 修复\n\n### 验证\n\n- [ ] **HOTFIX2.1**'));
  const issue = await call(workspace.root, ['check']);
  assert.equal(issue.code, 1);
  assert.match(issue.stdout, /文档问题（1）\n- \.asdm\/workspace\/backlogs\/REQ001\/REQ001-Hotfix-demo\.md 第 [0-9]+ 行：HOTFIX2 缺少「根因、影响范围」这几节\n/);
  writeFileSync(join(workspace.suite, 'REQ001-Hotfix-demo.md'), HOTFIX);
  assert.equal(workspace.snapshot()[workspace.store], before[workspace.store]);
});
