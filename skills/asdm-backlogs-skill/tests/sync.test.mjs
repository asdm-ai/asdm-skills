// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { changeRow, openDatabase } from '../scripts/lib/schema.mjs';
import { call, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

const FEATURE = `# REQ001 特性 1：登录

> **状态：⏳ 待开始**

### TASK1.1: 建页

**状态：⬜ 待开始**

- [ ] **STEP1.1.1**（静态·准备）：准备。
- [ ] **STEP1.1.2**（静态·检查）：检查。

### TASK1.2: 联调

**状态：⬜ 待开始**

- [ ] **STEP1.2.1**（静态·联调）：联调。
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

const START = '<!-- backlogs:progress:start -->';
const END = '<!-- backlogs:progress:end -->';

/** A workspace with a requirement whose feature document was written by hand. */
async function setup(t) {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  assert.equal((await call(root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await call(root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  const suite = join(root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  const feature = join(suite, 'REQ001-FT01-login.md');
  const plan = join(suite, 'REQ001-Plan-demo.md');
  writeFileSync(feature, FEATURE);
  return {
    root,
    suite,
    feature,
    plan,
    read: (file) => readFileSync(file, 'utf8'),
    replace: (file, from, to) => writeFileSync(file, readFileSync(file, 'utf8').replace(from, to)),
    items: () => {
      const db = openDatabase(join(root, '.asdm', 'workspace', '.data', 'backlogs.db'), { readOnly: true });
      try {
        return db.prepare('SELECT * FROM item ORDER BY kind, code').all();
      } finally {
        db.close();
      }
    },
    // Changes the status of an entry in the store, as the board of a later version does.
    store: (code, status) => {
      const db = openDatabase(join(root, '.asdm', 'workspace', '.data', 'backlogs.db'));
      try {
        const item = db.prepare('SELECT id FROM item WHERE code = ?').get(code);
        changeRow(db, 'item', item.id, { status });
      } finally {
        db.close();
      }
    },
  };
}

const sync = (root) => call(root, ['sync']);

test('同步：a requirement directory that is not registered is registered with its features, tasks and steps', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  // A second requirement arrived from another clone: only its documents are here.
  const other = join(workspace.root, '.asdm', 'workspace', 'backlogs', 'REQ002');
  mkdirSync(other);
  writeFileSync(join(other, 'REQ002-Plan-other.md'), '# REQ002 Plan：另一个\n\n> **状态：🔶 进行中**\n\n<!-- backlogs:progress:start -->\n<!-- backlogs:progress:end -->\n');
  writeFileSync(join(other, 'REQ002-FT01-first.md'), '# REQ002 特性 1：第一项\n\n> **状态：⏳ 待开始**\n\n### TASK1.1: 唯一\n\n**状态：✅ 已完成**\n');
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /登记：需求 1、特性 2、任务 3、步骤 3\n/);
  assert.match(result.stdout, /采用文档 0、写入文档 0、位置更新 0\n/);
  const items = workspace.items();
  assert.equal(items.length, 10);
  const req = items.find((item) => item.code === 'REQ001');
  const otherReq = items.find((item) => item.code === 'REQ002');
  assert.equal(req.path, '.asdm/workspace/backlogs/REQ001');
  assert.equal(req.status, 'todo');
  // The requirement takes the status of its Plan.
  assert.deepEqual([otherReq.status, otherReq.doc_status], ['doing', 'doing']);
  const ft = items.find((item) => item.code === 'FT01' && item.root_id === req.id);
  assert.equal(ft.path, '.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md');
  assert.deepEqual([ft.parent_id, ft.root_id, ft.seq], [req.id, req.id, 1]);
  const task = items.find((item) => item.code === 'TASK1.1' && item.root_id === req.id);
  assert.deepEqual([task.parent_id, task.root_id, task.seq], [ft.id, req.id, 1]);
  const step = items.find((item) => item.code === 'STEP1.2.1');
  const task2 = items.find((item) => item.code === 'TASK1.2');
  assert.deepEqual([step.parent_id, step.root_id, step.seq], [task2.id, req.id, 1]);
  // Every entry starts from the status of its document.
  assert.ok(items.every((item) => item.doc_status === item.status));
  // A second run registers nothing and changes nothing.
  const again = await sync(workspace.root);
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /登记：需求 0、特性 0、任务 0、步骤 0\n/);
  assert.deepEqual(workspace.items(), items);
});

test('同步：the store takes the status of a document that changed', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  workspace.replace(workspace.feature, '**状态：⬜ 待开始**\n\n- [ ] **STEP1.1.1**', '**状态：🔶 进行中**\n\n- [x] **STEP1.1.1**');
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /采用文档 2、写入文档 0、位置更新 0\n/);
  const task = workspace.items().find((item) => item.code === 'TASK1.1');
  assert.deepEqual([task.status, task.doc_status], ['doing', 'doing']);
  assert.deepEqual(
    workspace.items().find((item) => item.code === 'STEP1.1.1').status,
    'done',
  );
  // Nothing is written back: the document keeps what it says.
  assert.match(workspace.read(workspace.feature), /\*\*状态：🔶 进行中\*\*/);
});

test('同步：the document takes the status of the store after the store changed', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  workspace.store('TASK1.2', 'done');
  workspace.store('STEP1.2.1', 'done');
  workspace.store('FT01', 'doing');
  workspace.store('REQ001', 'doing');
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /采用文档 0、写入文档 4、位置更新 0\n/);
  const feature = workspace.read(workspace.feature);
  assert.match(feature, /^> \*\*状态：🔶 进行中\*\*$/m);
  assert.match(feature, /\*\*状态：✅ 已完成\*\*\n\n- \[x\] \*\*STEP1\.2\.1\*\*/);
  // The other lines of the document are as they were.
  assert.equal(feature.replace(/^> \*\*状态：🔶 进行中\*\*$/m, '> **状态：⏳ 待开始**').replace('**状态：✅ 已完成**\n\n- [x] **STEP1.2.1**', '**状态：⬜ 待开始**\n\n- [ ] **STEP1.2.1**'), FEATURE);
  // The status line of the Plan follows the store as well.
  assert.match(workspace.read(workspace.plan), /^> \*\*状态：🔶 进行中\*\*$/m);
  const store = Object.fromEntries(workspace.items().map((item) => [item.code, item]));
  assert.deepEqual([store['TASK1.2'].status, store['TASK1.2'].doc_status, store.REQ001.status, store.REQ001.doc_status], ['done', 'done', 'doing', 'doing']);
  // A third run has nothing left to do.
  const again = await sync(workspace.root);
  assert.match(again.stdout, /采用文档 0、写入文档 0、位置更新 0\n/);
});

test('同步：a status that changed on both sides is a conflict, and neither side changes', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  workspace.replace(workspace.feature, '**状态：⬜ 待开始**', '**状态：🔶 进行中**');
  workspace.store('TASK1.1', 'done');
  const result = await sync(workspace.root);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /状态冲突（1）\n- TASK1\.1：文档里是 🔶 进行中，跟踪库里是 ✅ 已完成；两边都不改，等人工决定/);
  assert.match(workspace.read(workspace.feature), /\*\*状态：🔶 进行中\*\*/);
  const task = workspace.items().find((item) => item.code === 'TASK1.1');
  assert.deepEqual([task.status, task.doc_status], ['done', 'todo']);
});

test('同步：a task without a status line cannot be written to and is reported', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  workspace.store('TASK1.2', 'done');
  workspace.replace(workspace.feature, '**状态：⬜ 待开始**\n\n- [ ] **STEP1.2.1**', '- [ ] **STEP1.2.1**');
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /文档问题（1）\n- TASK1\.2：TASK1\.2 has no status line in the document/);
  assert.equal(workspace.items().find((item) => item.code === 'TASK1.2').status, 'done');
});

test('同步：a status in a document that cannot be read is a conflict', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  workspace.replace(workspace.feature, '**状态：⬜ 待开始**', '**状态：稍后再定**');
  const result = await sync(workspace.root);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /状态冲突（1）\n- TASK1\.1：文档里是 读不出的状态，跟踪库里是 ⬜ 待开始/);
  assert.match(result.stdout, /文档问题（1）\n- .*REQ001-FT01-login\.md 第 7 行：TASK1\.1 的状态读不出来/);
});

test('同步：a feature document that was renamed is followed', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  const renamed = join(workspace.suite, 'REQ001-FT01-signin.md');
  renameSync(workspace.feature, renamed);
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /位置更新 6\n/);
  assert.equal(workspace.items().find((item) => item.code === 'FT01').path, '.asdm/workspace/backlogs/REQ001/REQ001-FT01-signin.md');
  assert.doesNotMatch(result.stdout, /文件缺失/);
});

test('进度概要：the table between the markers is generated from the feature documents and the text outside them stays', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const before = workspace.read(workspace.plan);
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /进度概要：更新了 1 份 Plan\n/);
  const after = workspace.read(workspace.plan);
  const block = (text) => text.slice(text.indexOf(START), text.indexOf(END) + END.length);
  // The fourth column of the template's table — the deliverables — is the Plan's own and stays, empty until it is filled in.
  assert.equal(
    block(after),
    [
      START,
      '| 特性 | 任务 | 状态 | 交付物 |',
      '|---|---|---|---|',
      '| **[FT01](./REQ001-FT01-login.md)** | **登录** | ⏳ 待开始 | |',
      '| | TASK1.1: 建页 | ⬜ 待开始 | |',
      '| | TASK1.2: 联调 | ⬜ 待开始 | |',
      '',
      END,
    ].join('\n'),
  );
  // Everything outside the markers is as it was.
  assert.equal(after.slice(0, after.indexOf(START)), before.slice(0, before.indexOf(START)));
  assert.equal(after.slice(after.indexOf(END)), before.slice(before.indexOf(END)));
  // The status follows a change in the feature document.
  workspace.replace(workspace.feature, '**状态：⬜ 待开始**', '**状态：🔶 进行中**');
  await sync(workspace.root);
  assert.match(block(workspace.read(workspace.plan)), /\| \| TASK1\.1: 建页 \| 🔶 进行中 \|/);
  const again = await sync(workspace.root);
  assert.match(again.stdout, /进度概要：无\n/);
});

test('进度概要：the columns beyond the third keep what the Plan already holds', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const text = workspace.read(workspace.plan);
  const held = [
    '| 特性 | 任务 | 状态 | 交付物 |',
    '|---|---|---|---|',
    `| **[FT01](./REQ001-FT01-login.md)** | **登录** | ⏳ 待开始 | 登录页与联调 |`,
    '| | TASK1.1: 建页 | ✅ 已完成（2026-12-18） | 页面 |',
    '| | TASK9.9: 旧任务 | ✅ 已完成 | 已删除的任务 |',
    '',
  ].join('\n');
  writeFileSync(workspace.plan, text.replace(`${START}\n| 特性 | 任务 | 状态 | 交付物 |\n|---|---|---|---|\n`, `${START}\n${held}`));
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  const plan = workspace.read(workspace.plan);
  assert.match(plan, /\| \*\*\[FT01\]\(\.\/REQ001-FT01-login\.md\)\*\* \| \*\*登录\*\* \| ⏳ 待开始 \| 登录页与联调 \|/);
  assert.match(plan, /\| \| TASK1\.1: 建页 \| ⬜ 待开始 \| 页面 \|/);
  assert.match(plan, /\| \| TASK1\.2: 联调 \| ⬜ 待开始 \| \|/);
  assert.doesNotMatch(plan, /TASK9\.9/);
  // The table is written as the Plan writes it, so nothing changes on a second run.
  const again = await sync(workspace.root);
  assert.match(again.stdout, /进度概要：无\n/);
});

test('进度概要：a Plan without the two markers is reported and left as it is', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const text = workspace.read(workspace.plan).replace(START, '').replace(END, '');
  writeFileSync(workspace.plan, text);
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /进度概要：无\n/);
  assert.match(result.stdout, /文档问题（1）\n- \.asdm\/workspace\/backlogs\/REQ001\/REQ001-Plan-demo\.md：没有进度概要的两个标记/);
  assert.equal(workspace.read(workspace.plan), text);
});

test('账本：the ledger holds one line per record of the store', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const ledger = join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.jsonl');
  assert.equal((await sync(workspace.root)).code, 0);
  const lines = readFileSync(ledger, 'utf8').split('\n').filter((line) => line !== '');
  const records = lines.map((line) => JSON.parse(line));
  const items = records.filter((record) => record.table === 'item');
  assert.equal(items.length, workspace.items().length);
  // Every entry the documents registered carries its first event: it was created.
  assert.deepEqual(records.filter((record) => record.table === 'event').map((record) => [record.data.item_id, record.data.kind]).sort(), items.filter((record) => !String(record.data.path).startsWith('reserved:')).map((record) => [record.data.id, 'created']).sort());
  const sorted = items.map((record) => record.id);
  assert.deepEqual(sorted, [...sorted].sort());
  // A ledger of another clone holds a larger revision: its status was changed there and is now written to the document here.
  const task = items.find((record) => record.data.code === 'TASK1.2');
  const other = { ...task, rev: 3, data: { ...task.data, status: 'done', rev: 3 } };
  writeFileSync(ledger, `${lines.map((line) => (JSON.parse(line).table === 'item' && JSON.parse(line).data.code === 'TASK1.2' ? JSON.stringify(other) : line)).join('\n')}\n`);
  rmSync(join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.db'));
  const fresh = await call(workspace.root, ['init']);
  assert.match(fresh.stdout, new RegExp(`导入账本：新增 ${lines.length}、更新 0、冲突 0`));
  const result = await sync(workspace.root);
  assert.match(result.stdout, /登记：需求 0、特性 0、任务 0、步骤 0\n/);
  assert.match(result.stdout, /写入文档 1、位置更新 0/);
  assert.match(workspace.read(workspace.feature), /\*\*状态：✅ 已完成\*\*\n\n- \[ \] \*\*STEP1\.2\.1\*\*/);
  const stored = workspace.items().find((item) => item.code === 'TASK1.2');
  assert.deepEqual([stored.status, stored.doc_status], ['done', 'done']);
});

test('删除：a document that is gone and an entry that left its document are marked as deleted, and they come back when the documents hold them again', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  const before = workspace.items();
  rmSync(workspace.feature);
  const gone = await sync(workspace.root);
  // A deletion is not a problem: the entries are marked, each with its event, and their records stay.
  assert.equal(gone.code, 0, gone.stdout);
  assert.match(gone.stdout, /^标记删除：FT01、TASK1.1、STEP1.1.1、STEP1.1.2、TASK1.2、STEP1.2.1（共 6 个条目）\n/m);
  assert.doesNotMatch(gone.stdout, /文件缺失/);
  const marked = workspace.items();
  assert.equal(marked.length, before.length);
  assert.ok(marked.filter((item) => item.code !== 'REQ001').every((item) => item.deleted_at !== null));
  // They are not listed and cannot be changed until they are restored.
  assert.equal((await call(workspace.root, ['list', '--req', 'REQ001'])).stdout, 'REQ001  演示  ⏳ 待开始\n共 1 个条目：需求 1、特性 0、任务 0、步骤 0。\n');
  assert.match((await call(workspace.root, ['list', '--req', 'REQ001', '--deleted'])).stdout, /^    TASK1\.2  （文档缺失）  ⬜ 待开始（已删除）\n/m);
  assert.match((await call(workspace.root, ['status', 'TASK1.1', 'doing'])).stderr, /TASK1\.1 is marked as deleted; restore it with `asdm-backlogs restore TASK1\.1` first/);
  // The document comes back in part: what it holds again is restored — the same records, not new ones — and the rest stays deleted.
  writeFileSync(workspace.feature, FEATURE.split('### TASK1.2')[0]);
  const back = await sync(workspace.root);
  assert.equal(back.code, 0, back.stdout);
  assert.match(back.stdout, /^恢复：FT01、TASK1\.1、STEP1\.1\.1、STEP1\.1\.2（共 4 个条目）\n/m);
  const restored = workspace.items();
  assert.equal(restored.length, before.length);
  for (const code of ['FT01', 'TASK1.1', 'STEP1.1.1', 'STEP1.1.2']) {
    assert.equal(restored.find((item) => item.code === code).id, before.find((item) => item.code === code).id);
    assert.equal(restored.find((item) => item.code === code).deleted_at, null);
  }
  assert.equal(restored.find((item) => item.code === 'TASK1.2').deleted_at !== null, true);
  // In full: the rest comes back too, with a record of each return.
  writeFileSync(workspace.feature, FEATURE);
  const all = await sync(workspace.root);
  assert.equal(all.code, 0, all.stdout);
  assert.match(all.stdout, /^恢复：TASK1\.2、STEP1\.2\.1（共 2 个条目）\n/m);
  assert.ok(workspace.items().every((item) => item.deleted_at === null));
  assert.equal(workspace.items().length, before.length);
  // A document that cannot be read as a whole is reported, and nothing is marked.
  writeFileSync(join(workspace.suite, 'REQ001-FT01-second.md'), FEATURE);
  const twice = await sync(workspace.root);
  assert.equal(twice.code, 1);
  assert.match(twice.stdout, /编号冲突（1）\n- \.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT01-second\.md：特性 FT01 出现两次，只登记了排在前面的那份\n/);
  assert.doesNotMatch(twice.stdout, /^标记删除：/m);
  assert.ok(workspace.items().every((item) => item.deleted_at === null));
});

test('编号冲突：a feature code that appears twice is reported, and the first document alone is registered', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  writeFileSync(join(workspace.suite, 'REQ001-FT01-second.md'), FEATURE.replace('特性 1：登录', '特性 1：另一份'));
  const result = await sync(workspace.root);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /编号冲突（1）\n- \.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT01-second\.md：特性 FT01 出现两次，只登记了排在前面的那份\n/);
  assert.equal(workspace.items().filter((item) => item.code === 'FT01').length, 1);
  assert.match(result.stdout, /登记：需求 0、特性 1、任务 2、步骤 3\n/);
});

test('编号冲突：a record of the ledger whose code is taken is reported and not imported', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  const ledger = join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.jsonl');
  const id = '22222222-2222-4222-8222-222222222222';
  const other = { table: 'item', id, rev: 1, data: { id, kind: 'req', parent_id: null, root_id: id, code: 'REQ001', path: '.asdm/workspace/backlogs/REQ001', seq: 1, status: 'todo', doc_status: 'todo' } };
  writeFileSync(ledger, `${readFileSync(ledger, 'utf8')}${JSON.stringify(other)}\n`);
  const result = await sync(workspace.root);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /导入账本：新增 0、更新 0、冲突 1\n/);
  assert.match(result.stdout, /编号冲突（1）\n- REQ001 的编号已被另一条记录占用，账本里的这条记录没有导入（标识 22222222-2222-4222-8222-222222222222）\n/);
  assert.equal(workspace.items().filter((item) => item.code === 'REQ001').length, 1);
  // The ledger that is exported holds the records of the store alone.
  assert.equal(readFileSync(ledger, 'utf8').includes(id), false);
});

test('an English workspace reports in English and writes an English progress summary', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  assert.equal((await call(root, ['init', '--lang', 'en-US'])).code, 0);
  assert.equal((await call(root, ['req', 'create', '--slug', 'demo', '--title', 'A Demo'])).code, 0);
  const suite = join(root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  const feature = join(suite, 'REQ001-FT01-first.md');
  writeFileSync(feature, '# REQ001 Feature 1: The First\n\n> **Status: ⏳ Not started**\n\n### TASK1.1: Build\n\n**Status: ⬜ Not started**\n\n- [ ] **STEP1.1.1** (static · Prepare): Prepare.\n');
  const result = await sync(root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Registered: 0 requirements, 1 features, 1 tasks, 1 steps\n/);
  assert.match(result.stdout, /Progress summary: 1 Plan\(s\) updated\n/);
  const plan = readFileSync(join(suite, 'REQ001-Plan-demo.md'), 'utf8');
  assert.match(plan, /\| Feature \| Task \| Status \| Deliverable \|\n\|---\|---\|---\|---\|\n\| \*\*\[FT01\]\(\.\/REQ001-FT01-first\.md\)\*\* \| \*\*The First\*\* \| ⏳ Not started \| \|\n\| \| TASK1\.1: Build \| ⬜ Not started \| \|\n\n<!-- backlogs:progress:end -->/);
  // The store takes the status of a document that changed; the document is written in English when the store changes.
  writeFileSync(feature, readFileSync(feature, 'utf8').replace('**Status: ⬜ Not started**', '**Status: 🔶 In progress**'));
  await sync(root);
  const db = openDatabase(join(root, '.asdm', 'workspace', '.data', 'backlogs.db'));
  try {
    const task = db.prepare("SELECT id FROM item WHERE code = 'TASK1.1'").get();
    changeRow(db, 'item', task.id, { status: 'done' });
  } finally {
    db.close();
  }
  await sync(root);
  assert.match(readFileSync(feature, 'utf8'), /\*\*Status: ✅ Done\*\*/);
});

test('a reserved number whose documents appeared becomes the requirement', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const { root } = workspace;
  // Another clone reserved the number for this slug; here only the reservation and the documents are known.
  const ledger = join(root, '.asdm', 'workspace', '.data', 'backlogs.jsonl');
  // The record of the requirement, not the event of its creation.
  const reservation = JSON.parse(readFileSync(ledger, 'utf8').split('\n').find((line) => JSON.parse(line).table === 'item'));
  writeFileSync(ledger, `${JSON.stringify({ ...reservation, data: { ...reservation.data, path: 'reserved:demo' } })}\n`);
  rmSync(join(root, '.asdm', 'workspace', '.data', 'backlogs.db'));
  const init = await call(root, ['init']);
  assert.equal(init.code, 0, init.stderr);
  const result = await sync(root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /登记：需求 1、特性 1、任务 2、步骤 3\n/);
  const requirement = workspace.items().find((item) => item.code === 'REQ001');
  assert.equal(requirement.path, '.asdm/workspace/backlogs/REQ001');
  assert.doesNotMatch(result.stdout, /文件缺失/);
});

test('同步 Hotfix：the entries of the Hotfix record and their verification steps are registered, and the progress summary states them', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const record = join(workspace.suite, 'REQ001-Hotfix-demo.md');
  writeFileSync(record, HOTFIX);
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /登记：需求 0、特性 1、任务 2、步骤 6、Hotfix 2\n/);
  const items = workspace.items();
  const req = items.find((item) => item.code === 'REQ001');
  const entries = items.filter((item) => item.kind === 'hotfix');
  assert.deepEqual(
    entries.map((item) => [item.code, item.status, item.doc_status, item.seq, item.parent_id === req.id, item.root_id === req.id, item.path]),
    [
      ['HOTFIX1', 'doing', 'doing', 1, true, true, '.asdm/workspace/backlogs/REQ001/REQ001-Hotfix-demo.md'],
      ['HOTFIX2', 'todo', 'todo', 2, true, true, '.asdm/workspace/backlogs/REQ001/REQ001-Hotfix-demo.md'],
    ],
  );
  const first = entries[0];
  assert.deepEqual(
    items.filter((item) => item.kind === 'step' && item.code.startsWith('HOTFIX')).map((item) => [item.code, item.status, item.parent_id === first.id, item.path.endsWith('REQ001-Hotfix-demo.md')]),
    [
      ['HOTFIX1.1', 'todo', true, true],
      ['HOTFIX1.2', 'done', true, true],
      ['HOTFIX2.1', 'todo', false, true],
    ],
  );
  // The progress summary states every entry after the features, with a link to the record; the ledger holds the records.
  const plan = workspace.read(workspace.plan);
  const rows = plan.split('\n').filter((line) => line.includes('HOTFIX'));
  assert.deepEqual(rows, [
    '| **[HOTFIX1](./REQ001-Hotfix-demo.md)** | **看板的列太窄** | 🔶 修复中 |',
    '| **[HOTFIX2](./REQ001-Hotfix-demo.md)** | **列表命令不显示计划** | ⬜ 待排查 |',
  ]);
  assert.ok(plan.indexOf('| **[FT01]') < plan.indexOf('| **[HOTFIX1]'));
  assert.match(workspace.read(join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.jsonl')), /"kind":"hotfix"[^\n]*"code":"HOTFIX1"/);
  // A second run changes nothing.
  const again = await sync(workspace.root);
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /登记：需求 0、特性 0、任务 0、步骤 0\n/);
  assert.equal(workspace.items().length, items.length);
});

test('同步 Hotfix：the document and the store keep the status of an entry and of a verification step in step, in both directions', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const record = join(workspace.suite, 'REQ001-Hotfix-demo.md');
  writeFileSync(record, HOTFIX);
  assert.equal((await sync(workspace.root)).code, 0);
  // The store changed: the entry is landed in the document, and the step is ticked.
  workspace.store('HOTFIX1', 'done');
  workspace.store('HOTFIX1.1', 'done');
  assert.equal((await sync(workspace.root)).code, 0);
  let text = workspace.read(record);
  assert.equal(text, HOTFIX.replace('**状态**：🔶 修复中', '**状态**：✅ 已落位').replace('- [ ] **HOTFIX1.1**', '- [x] **HOTFIX1.1**'));
  assert.match(workspace.read(workspace.plan), /\| \*\*\[HOTFIX1\]\(\.\/REQ001-Hotfix-demo\.md\)\*\* \| \*\*看板的列太窄\*\* \| ✅ 已落位 \|/);
  // The document changed: the store follows, for the entry and for a step.
  workspace.replace(record, '**状态**：待排查', '**状态**：⛔ 阻塞');
  workspace.replace(record, '- [ ] **HOTFIX2.1**', '- [x] **HOTFIX2.1**');
  const follow = await sync(workspace.root);
  assert.equal(follow.code, 0, follow.stderr);
  assert.match(follow.stdout, /采用文档 2、写入文档 0、位置更新 0\n/);
  const statusOf = (code) => workspace.items().find((item) => item.code === code).status;
  assert.deepEqual([statusOf('HOTFIX1'), statusOf('HOTFIX1.1'), statusOf('HOTFIX2'), statusOf('HOTFIX2.1')], ['done', 'done', 'blocked', 'done']);
  assert.match(workspace.read(workspace.plan), /\| \*\*\[HOTFIX2\]\(\.\/REQ001-Hotfix-demo\.md\)\*\* \| \*\*列表命令不显示计划\*\* \| ⛔ 阻塞 \|/);
  // Both sides changed and disagree: a conflict, and neither side changes.
  workspace.store('HOTFIX2', 'doing');
  workspace.replace(record, '**状态**：⛔ 阻塞', '**状态**：✅ 已落位');
  const conflict = await sync(workspace.root);
  assert.equal(conflict.code, 1);
  assert.match(conflict.stdout, /状态冲突（1）\n- HOTFIX2：文档里是 ✅ 已完成，跟踪库里是 🔶 进行中；两边都不改，等人工决定\n/);
  assert.equal(statusOf('HOTFIX2'), 'doing');
  assert.ok(workspace.read(record).includes('**状态**：✅ 已落位'));
});

test('同步 Hotfix：an entry whose status cannot be read is a conflict, and missing sections and a stray step are reported', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  const record = join(workspace.suite, 'REQ001-Hotfix-demo.md');
  // The second entry states a status that cannot be read and lacks its section of verification, whose step was moved out of every entry.
  const broken = HOTFIX.replace('**状态**：待排查', '**状态**：稍后处理')
    .replace('### 影响范围\n\n### 验证\n\n- [ ] **HOTFIX2.1**（静态·检查）：检查。', '### 影响范围')
    .trimEnd();
  writeFileSync(record, `${broken}\n\n## 附注\n\n- [ ] **HOTFIX2.1**（静态·检查）：检查。\n`);
  // A new entry takes the status of its document as well as it can be read; the conflict shows at the next run.
  assert.equal((await sync(workspace.root)).code, 0);
  const result = await sync(workspace.root);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /状态冲突（1）\n- HOTFIX2：文档里是 读不出的状态，跟踪库里是 ⬜ 待开始；两边都不改，等人工决定\n/);
  const path = '.asdm/workspace/backlogs/REQ001/REQ001-Hotfix-demo.md';
  assert.match(result.stdout, new RegExp(`文档问题（3）\\n- ${path} 第 38 行：HOTFIX2 的状态读不出来\\n- ${path} 第 54 行：HOTFIX2\\.1 不在 Hotfix 条目里（这一行之前没有条目）\\n- ${path} 第 36 行：HOTFIX2 缺少「验证」这一节\\n`));
  assert.equal(workspace.items().filter((item) => item.kind === 'hotfix').length, 2);
  assert.equal(workspace.items().filter((item) => item.code === 'HOTFIX2.1').length, 0);
});

test('手改：a status that was changed in a document by hand is taken over by sync, recorded as read from the document and pointed out', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  // A task is set in progress and a step is ticked in the document, by hand.
  workspace.replace(workspace.feature, '**状态：⬜ 待开始**', '**状态：🔶 进行中**');
  workspace.replace(workspace.feature, '- [ ] **STEP1.2.1**', '- [x] **STEP1.2.1**');
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^采用文档 2、写入文档 0、位置更新 0\n手改的状态 2 处已采用；下次请用 asdm-backlogs status 改状态\n/m);
  const task = workspace.items().find((item) => item.code === 'TASK1.1');
  const step = workspace.items().find((item) => item.code === 'STEP1.2.1');
  assert.deepEqual([task.status, task.doc_status, step.status, step.doc_status], ['doing', 'doing', 'done', 'done']);
  // The events record the changes as read from a document, by nobody known, at the time of the run; the times and the work sessions that follow a status follow here too.
  const db = openDatabase(join(workspace.root, '.asdm', 'workspace', '.data', 'backlogs.db'), { readOnly: true });
  try {
    const events = db.prepare('SELECT * FROM event WHERE item_id IN (?, ?) ORDER BY rowid').all(task.id, step.id).map((event) => [event.item_id, event.kind, event.from_status, event.to_status, event.actor, event.source]);
    assert.deepEqual(events, [
      [task.id, 'created', null, 'todo', 'unknown', 'document'],
      [step.id, 'created', null, 'todo', 'unknown', 'document'],
      [task.id, 'status', 'todo', 'doing', 'unknown', 'document'],
      [step.id, 'status', 'todo', 'done', 'unknown', 'document'],
    ]);
    assert.deepEqual(db.prepare('SELECT item_id, ended_at, actor, source FROM work_log').all().map((row) => ({ ...row })), [{ item_id: task.id, ended_at: null, actor: 'unknown', source: 'document' }]);
    assert.ok(task.started_at !== null);
  } finally {
    db.close();
  }
  // The next run finds everything in step and does not point anything out.
  const again = await sync(workspace.root);
  assert.match(again.stdout, /^采用文档 0、写入文档 0、位置更新 0\n进度概要：无\n/m);
  assert.doesNotMatch(again.stdout, /手改的状态/);
});

test('手改：an entry that was set in progress in its document while what it depends on is not completed is taken over and pointed out', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await setup(t);
  assert.equal((await sync(workspace.root)).code, 0);
  assert.equal((await call(workspace.root, ['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1'])).code, 0);
  // The status line of TASK1.2 is changed in the document while TASK1.1 has not started.
  workspace.replace(workspace.feature, '### TASK1.2: 联调\n\n**状态：⬜ 待开始**', '### TASK1.2: 联调\n\n**状态：🔶 进行中**');
  const result = await sync(workspace.root);
  assert.equal(result.code, 0, result.stderr);
  assert.match(
    result.stdout,
    /^采用文档 1、写入文档 0、位置更新 0\n手改的状态 1 处已采用；下次请用 asdm-backlogs status 改状态\n[\s\S]*上游依赖没有完成（1）\n- TASK1\.2：在文档里被改为「进行中」，但上游依赖还没有完成：TASK1\.1（⬜ 待开始）\n$/m,
  );
  assert.equal(workspace.items().find((item) => item.code === 'TASK1.2').status, 'doing');
  // Once nothing is changed by hand any more, nothing is pointed out.
  const again = await sync(workspace.root);
  assert.doesNotMatch(again.stdout, /上游依赖没有完成/);
});
