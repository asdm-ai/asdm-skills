// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { startBoard } from '../scripts/lib/board/server.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
import { parseDocument, updateDocument } from '../scripts/lib/frontmatter.mjs';
import { planRevisionOf } from '../scripts/lib/revision.mjs';
import { AGENT_OF_TESTS, call, makeWorkspace, NEEDS_SQLITE, writeHotfixRecord } from './helpers.mjs';

// A Hotfix record as the earlier layout wrote it: an entry that is being fixed and states two verification steps, the first of them done; `writeHotfixRecord` writes the entry as a document of the new layout.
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

/** A workspace with a requirement and the document of a Hotfix entry, and the board on a free port; everything closes when the test ends. */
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
  const suite = join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  // The Plan of the requirement states the confirmation of a person, with the fingerprint of its plan content: the gate of the execution lets the entries start (Plan decision 69).
  const plan = join(suite, 'REQ001-Plan-demo.md');
  const confirmed = updateDocument(readFileSync(plan, 'utf8'), { review: 'confirmed', reviewed_at: '2026-12-19', reviewed_by: 'user', decision: 'DECISION1' });
  writeFileSync(plan, updateDocument(confirmed, { reviewed_revision: planRevisionOf(confirmed) }));
  const entry = writeHotfixRecord(join(suite, 'REQ001-Hotfix-demo.md'), RECORD);
  workspace = openWorkspace({ cwd: made.root });
  board = await startBoard(workspace, { port: 0, openDocument: async () => true, agentCheck: AGENT_OF_TESTS });
  const read = () => readFileSync(entry, 'utf8');
  return { root: made.root, suite, entry, board, workspace, read, status: () => parseDocument(read()).data.status };
}

function callApi(board, path, body) {
  const write = body !== undefined;
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: board.port, path, method: write ? 'POST' : 'GET', headers: { ...(write ? { 'content-type': 'application/json' } : {}) } }, (res) => {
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
  const { board, read } = await setup(t);
  const tree = await callApi(board, '/api/tree?full=1');
  assert.equal(tree.status, 200);
  const [entry] = tree.json.requirements[0].hotfixes;
  assert.match(entry.id, /^[0-9a-f-]{36}$/);
  // What the frontmatter and the tracking hold about the entry is stated apart from what the entry is.
  const { id, steps, estimate, worked, usage, startedAt, doneAt, reviewedAt, reviewedBy, decision, changed, owner, assignee, activity, hours, planned, waiting, ready, workStartedAt, work, files, fileCount, ...head } = entry;
  // What the entry is, with what it holds under it summed (Plan decision 116): the steps of a Hotfix entry are no part of the progress, so they are stated by status alone; the entry began when its own work began.
  assert.deepEqual(head, { code: 'HOTFIX1', status: 'doing', symbol: '🔶', word: '进行中', substatus: null, substatusTexts: null, substatuses: [], title: '看板的列太窄', path: '.asdm/workspace/backlogs/REQ001/hotfix/HOTFIX1-narrow-columns.md', line: null, review: 'confirmed', progress: { tasks: 0, tasksDone: 0, steps: 0, stepsDone: 0 }, byStatus: { todo: 1, doing: 0, blocked: 0, cancelled: 0, done: 1 }, firstStartedAt: startedAt });
  // The entry relates to the feature FT01 its document names — which no document states here — and nothing more is known of who owns it.
  assert.deepEqual([reviewedAt, reviewedBy, decision, changed, owner, assignee, activity, files.map((file) => file.path), fileCount], ['2026-12-19T10:00:00.000Z', 'user', 'DECISION1', false, 'Lei Xu', null, { activity: 'idle', lastActivityAt: null, startedAt: null, actor: null, running: false }, ['.asdm/workspace/backlogs/REQ001/hotfix/HOTFIX1-narrow-columns.md'], 1]);
  // A verification step is named by its description; it is opened in the document of its entry, at the line it lies at.
  const lineOf = (code) => read().split('\n').findIndex((line) => line.includes(`**${code}**`)) + 1;
  assert.deepEqual(
    steps.map((step) => [step.code, step.status, step.symbol, step.word, step.title, step.path, step.line]),
    [
      ['HOTFIX1.1', 'done', '✅', '已完成', '样式文件里有列宽。', '.asdm/workspace/backlogs/REQ001/hotfix/HOTFIX1-narrow-columns.md', lineOf('HOTFIX1.1')],
      ['HOTFIX1.2', 'todo', '⬜', '待开始', '打开看板 → 每一列不窄于 260 像素。', '.asdm/workspace/backlogs/REQ001/hotfix/HOTFIX1-narrow-columns.md', lineOf('HOTFIX1.2')],
    ],
  );
  // The tree read without `?full=1` holds the entry without its steps; they come by GET /api/tree/children, stated as the whole tree states them (Plan decision 116).
  const [bare] = (await callApi(board, '/api/tree')).json.requirements[0].hotfixes;
  assert.deepEqual([bare.steps, bare.byStatus], [undefined, { todo: 1, doing: 0, blocked: 0, cancelled: 0, done: 1 }]);
  assert.deepEqual((await callApi(board, '/api/tree/children?req=REQ001&parents=HOTFIX1')).json.children, { HOTFIX1: steps });
  // The entries are registered by the run of sync that precedes the read.
  assert.equal((await callApi(board, '/api/backlogs')).status, 200);
});

test('看板 Hotfix：the status of an entry is written into the frontmatter of its document and the checkbox of a verification step into its body', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, read, status, root } = await setup(t);
  const before = read();
  // A verification step is ticked; nothing else in the document changes.
  const ticked = await setStatus(board, 'HOTFIX1.2', 'done');
  assert.equal(ticked.status, 200, JSON.stringify(ticked.json));
  assert.equal(read(), before.replace('- [ ] **HOTFIX1.2**', '- [x] **HOTFIX1.2**'));
  // The entry is landed: the status in the frontmatter changes, and nothing else.
  const landed = await setStatus(board, 'HOTFIX1', 'done');
  assert.equal(landed.status, 200, JSON.stringify(landed.json));
  assert.equal(landed.json.changed, true);
  assert.equal(read(), updateDocument(before, { status: 'done' }).replace('- [ ] **HOTFIX1.2**', '- [x] **HOTFIX1.2**'));
  assert.equal(status(), 'done');
  assert.equal((await callApi(board, '/api/tree?full=1')).json.requirements[0].hotfixes[0].word, '已完成');
  // The Plan states the entry as landed.
  assert.match(readFileSync(join(root, '.asdm', 'workspace', 'backlogs', 'REQ001', 'REQ001-Plan-demo.md'), 'utf8'), /\| Hotfix \| HOTFIX1 \| \[看板的列太窄\]\(hotfix\/HOTFIX1-narrow-columns\.md\) \| ✅ 已完成 \|/);
  // A verification step takes the five statuses as every entry does (Plan decision 92): in progress is written into the brackets of its line. A word that states no status is refused; an entry that is not there is reported.
  const progressing = await setStatus(board, 'HOTFIX1.2', 'doing');
  assert.equal(progressing.status, 200, JSON.stringify(progressing.json));
  assert.match(read(), /^- \[>\] \*\*HOTFIX1\.2\*\*/m);
  assert.equal((await setStatus(board, 'HOTFIX1.2', 'paused')).status, 400);
  assert.equal((await setStatus(board, 'HOTFIX9', 'done')).status, 404);
  // A word a Hotfix entry used before Plan decision 92 is still read as a status: here as done, which the entry's open step refuses.
  assert.equal((await setStatus(board, 'HOTFIX1', 'landed')).status, 409);
});

test('看板 Hotfix：a status changed by hand in the document is taken over by the read that keeps the workspace in step, and a status asked of the board is written into the document and the index through the command layer', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, entry, read, status, workspace } = await setup(t);
  // A read registers the entry; then the document is changed by hand.
  assert.equal((await callApi(board, '/api/tree?full=1')).status, 200);
  writeFileSync(entry, updateDocument(read(), { status: 'todo' }));
  // The read that precedes every write of the board takes the status of the document: there is one source, and no problem is reported.
  const tree = await callApi(board, '/api/tree?full=1');
  assert.deepEqual([tree.json.requirements[0].hotfixes[0].status, tree.json.requirements[0].hotfixes[0].word, tree.json.problems], ['todo', '待开始', []]);
  // A status the person asks the board for is their decision: the command layer writes it into the document and the index, and the event records it.
  const result = await setStatus(board, 'HOTFIX1', 'doing');
  assert.equal(result.status, 200, result.text);
  assert.deepEqual([result.json.changed, result.json.verification.checks.store.ok, status(), workspace.db.prepare("SELECT status FROM item WHERE code = 'HOTFIX1'").get().status, workspace.db.prepare("SELECT to_status FROM event WHERE code = 'HOTFIX1' AND kind = 'status' ORDER BY at DESC, rowid DESC").get().to_status], [true, true, 'doing', 'doing', 'doing']);
});
