// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { changeRow, openDatabase } from '../scripts/lib/schema.mjs';
import { startBoard, TOKEN_HEADER } from '../scripts/lib/board/server.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
import { AGENT_OF_TESTS, call, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

const TOKEN = 'test-token-of-the-board';

// A Hotfix record whose entry is being fixed and states two verification steps, the first of them done.
const RECORD = `# REQ001 Hotfix 记录

## 当前条目

## HOTFIX1：看板的列太窄（2026-12-19 立档 · 修复中）

**日期**：2026-12-19　**发现环节**：看板的计划视图　**状态**：🔶 修复中

### 问题

### 根因

### 修复

### 影响范围

### 验证

- [x] **HOTFIX1.1**（静态·样式）：样式文件里有列宽。
- [ ] **HOTFIX1.2**（界面·计划视图）：打开看板 → 每一列不窄于 260 像素。

### 与特性的关系

特性 4 的看板。
`;

/** A workspace with a requirement and its Hotfix record, and the board on a free port; everything closes when the test ends. */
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
  const record = join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001', 'REQ001-Hotfix-demo.md');
  writeFileSync(record, RECORD);
  workspace = openWorkspace({ cwd: made.root });
  board = await startBoard(workspace, { port: 0, token: TOKEN, openDocument: async () => true, agentCheck: AGENT_OF_TESTS });
  return { root: made.root, record, board, workspace, read: () => readFileSync(record, 'utf8') };
}

function callApi(board, path, body) {
  const write = body !== undefined;
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: board.port, path, method: write ? 'POST' : 'GET', headers: { [TOKEN_HEADER]: TOKEN, ...(write ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(write ? JSON.stringify(body) : undefined);
  });
}

const setStatus = (board, code, status) => callApi(board, '/api/status', { req: 'REQ001', code, status });

test('看板 Hotfix：the tree states the Hotfix entries of a requirement with their verification steps', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const tree = await callApi(board, '/api/tree');
  assert.equal(tree.status, 200);
  const [entry] = tree.json.requirements[0].hotfixes;
  assert.match(entry.id, /^[0-9a-f-]{36}$/);
  // What the tracking holds about the entry is stated apart from what the entry is.
  const { id, steps, estimate, worked, usage, startedAt, doneAt, reviewedAt, planned, waiting, ready, workStartedAt, work, files, fileCount, ...head } = entry;
  assert.deepEqual(head, { code: 'HOTFIX1', status: 'doing', symbol: '🔶', word: '修复中', title: '看板的列太窄', path: '.asdm/workspace/backlogs/REQ001/REQ001-Hotfix-demo.md', line: RECORD.split('\n').findIndex((line) => line.startsWith('## HOTFIX1')) + 1 });
  assert.deepEqual(
    steps.map((step) => [step.code, step.status, step.symbol, step.word, step.title, step.line]),
    [
      ['HOTFIX1.1', 'done', '✅', '已完成', '样式', RECORD.split('\n').findIndex((line) => line.includes('**HOTFIX1.1**')) + 1],
      ['HOTFIX1.2', 'todo', '⬜', '待开始', '计划视图', RECORD.split('\n').findIndex((line) => line.includes('**HOTFIX1.2**')) + 1],
    ],
  );
  // The entries are registered by the run of sync that precedes the read.
  assert.equal((await callApi(board, '/api/backlogs')).status, 200);
});

test('看板 Hotfix：the status of an entry and the checkbox of a verification step are written into the Hotfix record', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, read, root } = await setup(t);
  // A verification step is ticked.
  assert.equal((await setStatus(board, 'HOTFIX1.2', 'done')).status, 200);
  assert.equal(read(), RECORD.replace('- [ ] **HOTFIX1.2**', '- [x] **HOTFIX1.2**'));
  // The entry is landed: the words at the end of its line of dates change, and nothing else.
  const landed = await setStatus(board, 'HOTFIX1', 'done');
  assert.equal(landed.status, 200, JSON.stringify(landed.json));
  assert.equal(landed.json.changed, true);
  assert.equal(read(), RECORD.replace('- [ ] **HOTFIX1.2**', '- [x] **HOTFIX1.2**').replace('**状态**：🔶 修复中', '**状态**：✅ 已落位'));
  assert.equal((await callApi(board, '/api/tree')).json.requirements[0].hotfixes[0].word, '已落位');
  // The Plan states the entry as landed.
  assert.match(readFileSync(join(root, '.asdm', 'workspace', 'backlogs', 'REQ001', 'REQ001-Plan-demo.md'), 'utf8'), /\| \*\*\[HOTFIX1\]\(\.\/REQ001-Hotfix-demo\.md\)\*\* \| \*\*看板的列太窄\*\* \| ✅ 已落位 \|/);
  // A verification step takes todo or done only; an entry that is not there is reported.
  assert.equal((await setStatus(board, 'HOTFIX1.2', 'doing')).status, 400);
  assert.equal((await setStatus(board, 'HOTFIX9', 'done')).status, 404);
  assert.equal((await setStatus(board, 'HOTFIX1', 'landed')).status, 400);
});

test('看板 Hotfix：a status that the record and the store disagree on is reported by the read that keeps the workspace in step, and a status asked of the board is written to both sides through the command layer', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, record, workspace } = await setup(t);
  // A read registers the entry; then the store changes the status, and the record is edited as well.
  assert.equal((await callApi(board, '/api/tree')).status, 200);
  const id = workspace.db.prepare("SELECT id FROM item WHERE code = 'HOTFIX1'").get().id;
  changeRow(workspace.db, 'item', id, { status: 'done' });
  writeFileSync(record, RECORD.replace('**状态**：🔶 修复中', '**状态**：待排查'));
  // The read that precedes every write of the board states the conflict of the two sides and decides nothing: the record and the store stay as they are.
  const tree = await callApi(board, '/api/tree');
  assert.ok(tree.json.problems.some((line) => /HOTFIX1/.test(line) && /待开始/.test(line) && /已完成/.test(line)), JSON.stringify(tree.json.problems));
  assert.ok(readFileSync(record, 'utf8').includes('**状态**：待排查'));
  assert.equal(workspace.db.prepare("SELECT status FROM item WHERE code = 'HOTFIX1'").get().status, 'done');
  // A status the person asks the board for is their decision: the command layer writes it into the record and the store, and the event records it.
  const result = await setStatus(board, 'HOTFIX1', 'doing');
  assert.equal(result.status, 200, result.text);
  assert.deepEqual([result.json.changed, result.json.verification.checks.store.ok, readFileSync(record, 'utf8').includes('**状态**：🔶 修复中'), workspace.db.prepare("SELECT status FROM item WHERE code = 'HOTFIX1'").get().status], [true, true, true, 'doing']);
  assert.deepEqual((await callApi(board, '/api/tree')).json.problems, []);
});
