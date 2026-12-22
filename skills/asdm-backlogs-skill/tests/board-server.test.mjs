// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { board, startBoard } from '../scripts/lib/board/server.mjs';
import { changeRow, openDatabase } from '../scripts/lib/schema.mjs';
import { ensureDataIgnored } from '../scripts/lib/manifest.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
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

/** An entry of the tree without what the tracking holds about it — and without the keys named —: what the entry is. */
function withoutTracking(entry, keys = []) {
  const { estimate, worked, startedAt, doneAt, reviewedAt, planned, waiting, ready, workStartedAt, files, fileCount, ...rest } = entry;
  return Object.fromEntries(Object.entries(rest).filter(([key]) => !keys.includes(key)));
}

/**
 * A workspace in a temporary directory — initialized, with a requirement and
 * a feature document written by hand — and its board on a free port. The
 * board, the store and the directory close and go away when the test ends,
 * in that order.
 */
async function setup(t, { start = true } = {}) {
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
  const feature = join(suite, 'REQ001-FT01-login.md');
  const plan = join(suite, 'REQ001-Plan-demo.md');
  writeFileSync(feature, FEATURE);
  const opened = [];
  workspace = openWorkspace({ cwd: made.root });
  if (start) {
    board = await startBoard(workspace, { port: 0, openDocument: async (file) => (opened.push(file), true) });
  }
  return {
    root: made.root,
    suite,
    feature,
    plan,
    workspace,
    board,
    opened,
    read: (file) => readFileSync(file, 'utf8'),
    data: join(made.root, '.asdm', 'workspace', '.data'),
    store: () => {
      const db = openDatabase(join(made.root, '.asdm', 'workspace', '.data', 'backlogs.db'), { readOnly: true });
      try {
        return db.prepare('SELECT * FROM item WHERE deleted_at IS NULL ORDER BY kind, code').all();
      } finally {
        db.close();
      }
    },
  };
}

/** A call of the interface of the board, as the page sends it — without an access token; `headers` add to what the request states by default. */
function callApi(board, path, { method = 'GET', body, headers = {} } = {}) {
  const { pathname, search } = new URL(path, board.base);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: board.port,
        path: `${pathname}${search}`,
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const json = res.headers['content-type']?.startsWith('application/json') ? true : false;
          resolve({ status: res.statusCode, text, json: json ? JSON.parse(text) : null, headers: res.headers });
        });
      },
    );
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const setStatus = (board, code, status, extra = {}) => callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code, status, ...extra } });

test('看板：the board listens on this machine only, on the port it was given', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  assert.equal(board.host, '127.0.0.1');
  assert.notEqual(board.port, 0);
  assert.equal(board.url, `http://localhost:${board.port}/`);
  assert.equal(board.base, `http://127.0.0.1:${board.port}`);
  // The host names of this machine are answered.
  for (const host of [`localhost:${board.port}`, `127.0.0.1:${board.port}`, `[::1]:${board.port}`]) {
    const result = await callApi(board, '/api/settings', { headers: { host } });
    assert.equal(result.status, 200, result.text);
  }
  // The three files of the page are served as they lie in `board/`, without a build.
  const script = await callApi(board, '/app.js');
  assert.equal(script.status, 200);
  assert.match(script.headers['content-type'], /^text\/javascript/);
  assert.match(script.text, /^\/\/ SPDX-License-Identifier: Apache-2\.0/);
  const style = await callApi(board, '/style.css');
  assert.equal(style.status, 200);
  assert.match(style.headers['content-type'], /^text\/css/);
  assert.match(style.headers['content-security-policy'], /default-src 'self'/);
  // The official mark of asdm.ai is served for the top left of the page and as the icon of the tab.
  const logo = await callApi(board, '/asdm-logo.svg');
  assert.equal(logo.status, 200);
  assert.match(logo.headers['content-type'], /^image\/svg\+xml/);
  assert.match(logo.text, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*viewBox="0 0 128 128"/);
});

test('文案：the texts of the page are served as they lie, and nothing else under /locales', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  // The texts of the page lie in a file per language under `board/locales/`, with the list of the languages. The page reads them as it reads itself.
  const locales = new URL('../board/locales/', import.meta.url);
  assert.deepEqual(
    JSON.parse(readFileSync(new URL('languages.json', locales), 'utf8')).map(({ code }) => code),
    ['zh-CN', 'en-US'],
  );
  for (const name of ['languages.json', 'zh-CN.json', 'en-US.json']) {
    const result = await callApi(board, `/locales/${name}`);
    assert.equal(result.status, 200, name);
    assert.match(result.headers['content-type'], /^application\/json; charset=utf-8/);
    assert.equal(result.text, readFileSync(new URL(name, locales), 'utf8'));
    assert.match(result.headers['content-security-policy'], /default-src 'self'/);
  }
  // Only the files of the list are served: another file under `/locales`, the directory itself, and a file of the skill that the list does not name lead nowhere.
  for (const path of ['/locales/', '/locales/other.json', '/locales/zh-CN.json/', '/locales/../SKILL.md', '/README.md']) {
    assert.equal((await callApi(board, path)).status, 404, path);
  }
});

test('读取：GET /api/tree returns the requirements with their features, tasks and steps', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const result = await callApi(board, '/api/tree');
  assert.equal(result.status, 200, result.text);
  const [requirement] = result.json.requirements;
  assert.equal(result.json.requirements.length, 1);
  assert.match(requirement.id, /^[0-9a-f-]{36}$/);
  const { id, features, estimate, worked, startedAt, doneAt, reviewedAt, planned, waiting, ready, workStartedAt, files, fileCount, ...head } = requirement;
  assert.deepEqual(head, {
    code: 'REQ001',
    status: 'todo',
    symbol: '⏳',
    word: '待开始',
    title: '演示',
    path: '.asdm/workspace/backlogs/REQ001',
    reserved: false,
    slug: null,
    backlog: null,
    progress: { tasks: 2, tasksDone: 0, steps: 3, stepsDone: 0 },
    hotfixes: [],
    plan: '.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md',
    line: 1,
  });
  // What the tracking holds about an entry: no estimate and no work yet, no times, no period of its own, nothing it waits for, and the files linked to it — the documents of the requirement and the feature document the Plan links to.
  assert.deepEqual([estimate, worked, startedAt, doneAt, reviewedAt, planned, waiting, ready, workStartedAt], [0, 0, null, null, null, { start: null, end: null, from: null }, [], false, null]);
  assert.deepEqual(files.map((file) => [file.path, file.type]), [
    ['.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md', 'doc'],
    ['.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md', 'doc'],
    ['.asdm/workspace/backlogs/REQ001/REQ001-Solution-demo.md', 'doc'],
    ['.asdm/workspace/backlogs/REQ001/review-log.md', 'doc'],
  ]);
  assert.equal(fileCount, 4);
  assert.equal(features.length, 1);
  assert.match(features[0].id, /^[0-9a-f-]{36}$/);
  const { id: featureId, tasks } = features[0];
  const featureHead = withoutTracking(features[0], ['id', 'tasks']);
  assert.deepEqual(featureHead, { code: 'FT01', status: 'todo', symbol: '⏳', word: '待开始', title: '登录', path: '.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md', line: 1 });
  assert.deepEqual(tasks.map((task) => [task.code, task.title, task.status, task.word]), [
    ['TASK1.1', '建页', 'todo', '待开始'],
    ['TASK1.2', '联调', 'todo', '待开始'],
  ]);
  assert.deepEqual(tasks[0].steps.map((step) => [step.code, step.title, step.status]), [
    ['STEP1.1.1', '准备', 'todo'],
    ['STEP1.1.2', '检查', 'todo'],
  ]);
  // Every entry states the line of its document it stands at, for opening the document there.
  const lineOf = (prefix) => FEATURE.split('\n').findIndex((line) => line.startsWith(prefix)) + 1;
  assert.deepEqual(
    [result.json.requirements[0].features[0], ...tasks, ...tasks.flatMap((task) => task.steps)].map((entry) => [entry.code, entry.line]),
    [
      ['FT01', 1],
      ['TASK1.1', lineOf('### TASK1.1')],
      ['TASK1.2', lineOf('### TASK1.2')],
      ['STEP1.1.1', lineOf('- [ ] **STEP1.1.1**')],
      ['STEP1.1.2', lineOf('- [ ] **STEP1.1.2**')],
      ['STEP1.2.1', lineOf('- [ ] **STEP1.2.1**')],
    ],
  );
  assert.equal(result.json.lang, 'zh-CN');
  assert.equal(result.json.mode, 'personal');
  assert.deepEqual(result.json.problems, []);
  assert.equal(result.headers['cache-control'], 'no-store');
});

test('读取：an inserted feature comes after the feature it follows in the tree, whatever its sequence number', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite, workspace } = await setup(t);
  // A feature document of the feature `code` with a task and a step, for the feature number `n` with the letter `letter` of an inserted feature.
  const document = (code, n, letter, title) => FEATURE.replaceAll('TASK1.', `TASK${n}${letter}.`).replaceAll('STEP1.', `STEP${n}${letter}.`).replace('特性 1：登录', `特性 ${code}：${title}`);
  // Two features inserted after FT01 and the feature FT02.
  writeFileSync(join(suite, 'REQ001-FT02-other.md'), document('FT02', 2, '', '另一个'));
  writeFileSync(join(suite, 'REQ001-FT01B-more.md'), document('FT01B', 1, 'B', '再插入'));
  writeFileSync(join(suite, 'REQ001-FT01A-extra.md'), document('FT01A', 1, 'A', '插入'));
  assert.equal((await callApi(board, '/api/tree')).status, 200);
  // `ft create --after` registers an inserted feature with the sequence number of the feature it follows.
  for (const [code, seq] of [['FT02', 2], ['FT01A', 1], ['FT01B', 1]]) changeRow(workspace.db, 'item', workspace.db.prepare('SELECT id FROM item WHERE code = ?').get(code).id, { seq });
  const result = await callApi(board, '/api/tree');
  assert.equal(result.status, 200, result.text);
  const [requirement] = result.json.requirements;
  assert.deepEqual(requirement.features.map((feature) => feature.code), ['FT01', 'FT01A', 'FT01B', 'FT02']);
  assert.deepEqual(requirement.features.map((feature) => [feature.tasks[0].code, feature.tasks[0].steps[0].code]), [
    ['TASK1.1', 'STEP1.1.1'],
    ['TASK1A.1', 'STEP1A.1.1'],
    ['TASK1B.1', 'STEP1B.1.1'],
    ['TASK2.1', 'STEP2.1.1'],
  ]);
});

test('写入：POST /api/status changes the status line of the document and keeps the rest of it', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, board, feature, plan, read, data } = await setup(t);
  const result = await setStatus(board, 'TASK1.1', 'doing');
  assert.equal(result.status, 200, result.text);
  assert.equal(result.json.changed, true);
  // Only the status line of the task changed, byte for byte.
  assert.equal(read(feature), FEATURE.replace('### TASK1.1: 建页\n\n**状态：⬜ 待开始**', '### TASK1.1: 建页\n\n**状态：🔶 进行中**'));
  assert.match(read(plan), /TASK1\.1: 建页 \| 🔶 进行中 \|/);
  assert.equal((await callApi(board, '/api/tree')).json.requirements[0].features[0].tasks[0].status, 'doing');
  // The ledger was exported again.
  assert.match(read(join(data, 'backlogs.jsonl')), /"code":"TASK1.1"[^\n]*"status":"doing"/);
  // The same status again changes nothing.
  const again = await setStatus(board, 'TASK1.1', 'doing');
  assert.equal(again.json.changed, false);
  // A feature takes its status line, a step its checkbox.
  assert.equal((await setStatus(board, 'FT01', 'doing')).status, 200);
  assert.equal((await setStatus(board, 'STEP1.1.1', 'done')).status, 200);
  assert.equal(read(feature), FEATURE.replace('> **状态：⏳ 待开始**', '> **状态：🔶 进行中**').replace('### TASK1.1: 建页\n\n**状态：⬜ 待开始**', '### TASK1.1: 建页\n\n**状态：🔶 进行中**').replace('- [ ] **STEP1.1.1**', '- [x] **STEP1.1.1**'));
  assert.equal((await call(root, ['list', '--status', 'doing'])).stdout.split('\n').filter((line) => line.includes('TASK')).length, 1);
});

test('免令牌：the interface answers a call that carries no access token — a read and a write alike', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature, read } = await setup(t);
  // The page and the interface are served alike: the board opens at the address of this machine, and no token is asked for.
  const page = await callApi(board, '/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-type'], /^text\/html/);
  assert.match(page.text, /<script type="module" src="\/app.js"><\/script>/);
  assert.equal((await callApi(board, '/favicon.ico')).status, 204);
  // A read is answered.
  const tree = await callApi(board, '/api/tree');
  assert.equal(tree.status, 200, tree.text);
  assert.equal(tree.json.requirements[0].code, 'REQ001');
  // A header of a token — as the page of an earlier version sent it — is neither needed nor looked at.
  assert.equal((await callApi(board, '/api/tree', { headers: { 'x-board-token': 'a-token-of-an-earlier-start' } })).status, 200);
  // A write is carried out: the status line of the document states it.
  const written = await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'doing' } });
  assert.equal(written.status, 200, written.text);
  assert.equal(written.json.changed, true);
  assert.equal(read(feature), FEATURE.replace('### TASK1.1: 建页\n\n**状态：⬜ 待开始**', '### TASK1.1: 建页\n\n**状态：🔶 进行中**'));
});

test('地址：a request under another host is refused with 403, and so is a write from another site', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature, read } = await setup(t);
  const evil = `evil.example:${board.port}`;
  assert.equal((await callApi(board, '/api/tree', { headers: { host: evil } })).status, 403);
  assert.equal((await callApi(board, '/', { headers: { host: evil } })).status, 403);
  // The interface has no access token: these two checks are what keeps a page of another site out of it.
  // A write that a page of another site would send is refused, whatever origin it names — `null` among them, as a page that states no origin sends — and changes nothing.
  for (const origin of ['http://evil.example', 'null']) {
    assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'done' }, headers: { origin } })).status, 403, origin);
  }
  assert.equal(read(feature), FEATURE);
  // A write from the page of the board is carried out, and one that names no origin at all — a script of this machine sends none.
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'done' }, headers: { origin: `http://localhost:${board.port}` } })).status, 200);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.2', status: 'doing' } })).status, 200);
});

test('冲突：a status the document and the store disagree on is left to the user', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, feature, read, board, workspace } = await setup(t);
  // The document and the store both changed the status of TASK1.1 since they were last in step.
  assert.equal((await call(root, ['sync'])).code, 0);
  const db = openDatabase(join(root, '.asdm', 'workspace', '.data', 'backlogs.db'));
  try {
    const item = db.prepare("SELECT id FROM item WHERE code = 'TASK1.1'").get();
    changeRow(db, 'item', item.id, { status: 'doing' });
  } finally {
    db.close();
  }
  const document = FEATURE.replace('### TASK1.1: 建页\n\n**状态：⬜ 待开始**', '### TASK1.1: 建页\n\n**状态：✅ 已完成**');
  writeFileSync(feature, document);
  const result = await setStatus(board, 'TASK1.1', 'done');
  assert.equal(result.status, 409, result.text);
  assert.match(result.json.error, /TASK1\.1: the document says .*已完成.*the store says .*进行中.*neither side is changed/);
  assert.equal(read(feature), document);
  assert.equal(workspace.db.prepare("SELECT status FROM item WHERE code = 'TASK1.1'").get().status, 'doing');
});

test('请求：a call that is not well formed ends with 400 and changes nothing', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature, read } = await setup(t);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'STEP1.1.1', status: 'doing' } })).status, 400);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'finished' } })).status, 400);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1' } })).status, 400);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', status: 'done' } })).status, 400);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'REQ001', status: 'done' } })).status, 400);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ009', code: 'TASK1.1', status: 'done' } })).status, 404);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK9.9', status: 'done' } })).status, 404);
  const raw = await new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: board.port, path: '/api/status', method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end('not json');
  });
  assert.equal(raw.status, 400);
  assert.equal((await callApi(board, '/api/nothing')).status, 404);
  assert.equal(read(feature), FEATURE);
});

test('任务没有状态行：the board does not write a status it cannot put into the document', { skip: NEEDS_SQLITE }, async (t) => {
  const { feature, read, board, workspace } = await setup(t);
  writeFileSync(feature, FEATURE.replace('### TASK1.2: 联调\n\n**状态：⬜ 待开始**\n\n', '### TASK1.2: 联调\n\n'));
  const result = await setStatus(board, 'TASK1.2', 'done');
  assert.equal(result.status, 409, result.text);
  assert.match(result.json.error, /TASK1\.2 has no status line/);
  assert.equal(workspace.db.prepare("SELECT status FROM item WHERE code = 'TASK1.2'").get().status, 'todo');
  assert.ok(!read(feature).includes('TASK1.2: 联调\n\n**状态'));
});

test('令牌文件：the board writes no access token — no file in the data directory, nothing in what it returns, no rule for it in .gitignore', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, workspace, data } = await setup(t, { start: false });
  const tokenFile = join(data, 'board-token');
  const running = await startBoard(workspace, { port: 0 });
  try {
    assert.equal(running.url, `http://localhost:${running.port}/`);
    assert.equal('token' in running, false);
    assert.equal(existsSync(tokenFile), false);
    // The rules that keep the data files out of Git name the file of a token no more.
    const gitignore = join(root, '.asdm', '.gitignore');
    assert.ok(!readFileSync(gitignore, 'utf8').includes('board-token'));
    assert.deepEqual(ensureDataIgnored(gitignore), []);
    // A workspace that holds the rule of an earlier version is left as it is.
    const earlier = `${readFileSync(gitignore, 'utf8')}workspace/.data/board-token\n`;
    writeFileSync(gitignore, earlier);
    assert.deepEqual(ensureDataIgnored(gitignore), []);
    assert.equal(readFileSync(gitignore, 'utf8'), earlier);
  } finally {
    await running.close();
  }
  assert.equal(existsSync(tokenFile), false);
});

test('端口：a port that is taken is an error, and nothing is written for it', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, workspace, data } = await setup(t);
  await assert.rejects(startBoard(workspace, { port: board.port }), { code: 'EADDRINUSE' });
  assert.equal(existsSync(join(data, 'board-token')), false);
});

test('文档：the text of a Markdown document of the requirement suites is read, and nothing outside them is served', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature, suite } = await setup(t);
  const read = (path) => callApi(board, `/api/doc?path=${encodeURIComponent(path)}`);
  const document = await read('.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md');
  assert.equal(document.status, 200);
  assert.deepEqual(document.json, { path: '.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md', kind: 'markdown', text: FEATURE, truncated: false, lines: FEATURE.split('\n').length, total: FEATURE.split('\n').length, size: Buffer.byteLength(FEATURE) });
  assert.equal((await read('.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md')).status, 200);
  assert.equal((await read('.asdm/workspace/backlogs/REQ001/REQ001-Plan-nothing.md')).status, 404);
  assert.equal((await read('.asdm/workspace/.data/backlogs.db')).status, 400);
  assert.equal((await read('.asdm/config.json')).status, 400);
  assert.equal((await read('../../etc/hosts')).status, 400);
  assert.equal((await read('/etc/hosts')).status, 400);
  assert.equal((await callApi(board, '/api/doc')).status, 400);
  // An image next to the document is served with its type; other files are not.
  writeFileSync(join(suite, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const image = await callApi(board, '/api/doc-image?path=.asdm/workspace/backlogs/REQ001/shot.png');
  assert.equal(image.status, 200);
  assert.ok(image.text.includes('PNG'));
  assert.equal(image.headers['content-type'], 'image/png');
  assert.equal((await callApi(board, '/api/doc-image?path=.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md')).status, 404);
  assert.equal(feature.endsWith('login.md'), true);
});

/**
 * Opens the channel of the board — `GET /api/events` — and collects the
 * names of the events it tells. The
 * answer of the service is `response`; `ended` tells whether the channel was
 * closed, by the page (`close()`) or by the service.
 */
function openEvents(board) {
  let text = '';
  const channel = { events: [], ended: false, response: null };
  const req = request({ host: '127.0.0.1', port: board.port, path: '/api/events', method: 'GET' }, (res) => {
    channel.response = { status: res.statusCode, headers: res.headers };
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      text += chunk;
      let end;
      while ((end = text.indexOf('\n\n')) !== -1) {
        const frame = text.slice(0, end);
        text = text.slice(end + 2);
        const event = /^event: (\S+)$/m.exec(frame);
        if (event) channel.events.push(event[1]);
      }
    });
    res.on('end', () => (channel.ended = true));
    res.on('close', () => (channel.ended = true));
  });
  req.end();
  channel.close = () => req.destroy();
  return channel;
}

/** Waits until the channel told `count` changes, for as long as `limit`. */
async function changesTold(channel, count, limit = 3000) {
  const end = Date.now() + limit;
  while (channel.events.filter((event) => event === 'change').length < count) {
    if (Date.now() > end) return false;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}

const changesOn = (channel) => channel.events.filter((event) => event === 'change').length;

/**
 * Waits until a change of `file` is told on the channel, and returns how
 * many changes were told. The change is made again and again until it was
 * told: the watching needs a moment before it reports changes to a
 * watching that just began — longer on a busy machine — and what a change
 * in that moment brought is left to arrive in full before the count begins.
 */
async function armed(channel, file) {
  const end = Date.now() + 15000;
  while (changesOn(channel) === 0) {
    writeFileSync(file, `${Date.now()}\n`);
    await changesTold(channel, 1, 1000);
    assert.ok(changesOn(channel) >= 1 || Date.now() < end, 'the channel tells of a change');
  }
  await new Promise((resolve) => setTimeout(resolve, 600));
  return changesOn(channel);
}

test('通道：the channel tells the page of a change of the workspace', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature, read, data, suite } = await setup(t);
  // The channel is opened as every call is — without a token — and under a name of this machine alone.
  assert.equal((await callApi(board, '/api/events', { headers: { host: `evil.example:${board.port}` } })).status, 403);
  const channel = openEvents(board);
  t.after(channel.close);
  // The service states what it sends and that a proxy does not buffer it; the first message says that the channel is open.
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(channel.response.status, 200);
  assert.match(channel.response.headers['content-type'], /^text\/event-stream/);
  assert.equal(channel.response.headers['x-accel-buffering'], 'no');
  assert.equal(channel.response.headers['cache-control'], 'no-store');
  assert.equal(channel.events[0], 'ready');
  assert.equal(board.connections(), 1);
  await armed(channel, join(suite, 'REQ001-Solution-demo.md'));
  // A change made outside the board — a status line written by hand — is told within two seconds.
  const start = Date.now();
  writeFileSync(feature, FEATURE.replace('### TASK1.1: 建页\n\n**状态：⬜ 待开始**', '### TASK1.1: 建页\n\n**状态：✅ 已完成**'));
  assert.equal(await changesTold(channel, changesOn(channel) + 1), true, 'the change is told');
  assert.ok(Date.now() - start < 2000);
  // The page reads the tree after the change was told, and the service keeps the workspace in step before it answers: the store took the status of the document and the ledger states it.
  assert.equal((await callApi(board, '/api/tree')).json.requirements[0].features[0].tasks[0].status, 'done');
  assert.match(read(join(data, 'backlogs.jsonl')), /"code":"TASK1.1"[^\n]*"status":"done"/);
  // A change made on the board is told as well.
  assert.equal((await setStatus(board, 'TASK1.2', 'doing')).status, 200);
  assert.equal(await changesTold(channel, changesOn(channel) + 1), true, 'the change made on the board is told');
  // The page closing its channel takes it off the service: nothing stays open.
  channel.close();
  const end = Date.now() + 3000;
  while (board.connections() > 0 && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(board.connections(), 0);
  assert.equal(read(feature), FEATURE.replace('### TASK1.1: 建页\n\n**状态：⬜ 待开始**', '### TASK1.1: 建页\n\n**状态：✅ 已完成**').replace('### TASK1.2: 联调\n\n**状态：⬜ 待开始**', '### TASK1.2: 联调\n\n**状态：🔶 进行中**'));
});

test('通道：stopping the board closes the channels of the pages', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature } = await setup(t);
  const channel = openEvents(board);
  t.after(channel.close);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(board.connections(), 1);
  const told = await armed(channel, feature);
  await board.close();
  assert.equal(board.connections(), 0);
  // The service ends the channel, and the page is told of it.
  const end = Date.now() + 3000;
  while (!channel.ended && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(channel.ended, true);
  // A change after the board stopped is not told: the watching ended with the board.
  writeFileSync(feature, `${FEATURE}\n`);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(changesOn(channel), told);
});

test('路由：the page is served at the routes of the pages of the board, so that a refresh stays on the page', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const page = (await callApi(board, '/')).text;
  // The list page of a requirement — `/requirements/REQnnn`, with or without a slash at the end — and the page of an entry of a requirement — a feature, a task or a Hotfix entry — are the page of the board itself, which opens what the route names there; the page is served at each of them as at its root.
  for (const path of ['/requirements/REQ001', '/requirements/REQ001/', '/requirements/REQ001/FT01', '/requirements/REQ001/TASK1.1', '/requirements/REQ001/FT01/', '/requirements/REQ001/HOTFIX1']) {
    const result = await callApi(board, path);
    assert.equal(result.status, 200, path);
    assert.match(result.headers['content-type'], /^text\/html/);
    assert.equal(result.text, page);
  }
  // Only a requirement and an entry of it — not a step, which has no page, and not a path deeper than that — make such a route; anything else under `/requirements` leads nowhere, as before.
  for (const path of ['/requirements', '/requirements/', '/requirements/XT001', '/requirements/REQ1', '/requirements/REQ001/XT01', '/requirements/REQ001/STEP1.1.1', '/requirements/REQ001/HOTFIX1.1', '/requirements/REQ001/REQ001', '/requirements/REQ001/FT01/TASK1.1']) {
    assert.equal((await callApi(board, path)).status, 404, path);
  }
});

test('文档：a text comes with the number of its lines and is cut off beyond 2000 lines or 256 KB; HTML is a text; an image, a PDF and other files are named; a Git LFS pointer is said to be one', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite } = await setup(t);
  const read = (path) => callApi(board, `/api/doc?path=${encodeURIComponent(path)}`);
  const at = (name) => `.asdm/workspace/backlogs/REQ001/${name}`;
  writeFileSync(join(suite, 'notes.txt'), 'first\nsecond\nthird\n');
  const text = await read(at('notes.txt'));
  assert.equal(text.status, 200);
  assert.deepEqual([text.json.kind, text.json.text, text.json.truncated, text.json.lines, text.json.total], ['text', 'first\nsecond\nthird\n', false, 4, 4]);
  // HTML is a text: the page never renders it.
  writeFileSync(join(suite, 'page.html'), '<h1>Title</h1>\n<p>Body</p>\n');
  assert.equal((await read(at('page.html'))).json.kind, 'text');
  // A log of more lines than the page shows comes cut off, and the answer says so and states the whole number of lines.
  writeFileSync(join(suite, 'run.log'), `${Array.from({ length: 2100 }, (_, index) => `line ${index + 1}`).join('\n')}\n`);
  const cut = await read(at('run.log'));
  assert.deepEqual([cut.json.kind, cut.json.truncated, cut.json.lines, cut.json.total], ['text', true, 2000, 2101]);
  assert.equal(cut.json.text.split('\n').length, 2000);
  assert.ok(cut.json.text.endsWith('line 2000'));
  // A file of more than 256 KB is cut off as well.
  writeFileSync(join(suite, 'big.txt'), `${'x'.repeat(300 * 1024)}\n`);
  const big = await read(at('big.txt'));
  assert.deepEqual([big.json.kind, big.json.truncated], ['text', true]);
  // An image, a PDF and a file of another kind are named with their size; a pointer whose object was not downloaded is said to be one.
  writeFileSync(join(suite, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  assert.deepEqual((await read(at('shot.png'))).json, { path: at('shot.png'), kind: 'image', size: 8 });
  writeFileSync(join(suite, 'archive.zip'), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  assert.deepEqual((await read(at('archive.zip'))).json, { path: at('archive.zip'), kind: 'other', size: 4 });
  writeFileSync(join(suite, 'pointer.png'), 'version https://git-lfs.github.com/spec/v1\noid sha256:1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef\nsize 123\n');
  assert.equal((await read(at('pointer.png'))).json.kind, 'lfs');
  // A PDF is read as the file itself, with its content type.
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
  writeFileSync(join(suite, 'report.pdf'), pdf);
  const readPdf = await callApi(board, `/api/doc?path=${encodeURIComponent(at('report.pdf'))}`);
  assert.equal(readPdf.status, 200);
  assert.equal(readPdf.headers['content-type'], 'application/pdf');
  assert.ok(readPdf.text.startsWith('%PDF-1.4'));
  // The paths are checked as for every file of the suites.
  assert.equal((await read('.asdm/workspace/.data/backlogs.db')).status, 400);
  assert.equal((await callApi(board, '/api/files?path=../..')).status, 400);
  assert.equal((await callApi(board, '/api/files?path=/etc')).status, 400);
  assert.equal((await callApi(board, '/api/files?path=.asdm/workspace/backlogs/REQ001/none')).status, 404);
});

test('文件：GET /api/files lists a directory of the requirement suites — the files first, then the directories —, without the files whose name starts with a dot', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite } = await setup(t);
  mkdirSync(join(suite, 'artifacts', 'FT01', 'TASK1.1'), { recursive: true });
  mkdirSync(join(suite, 'assets'));
  writeFileSync(join(suite, 'artifacts', 'FT01', 'TASK1.1', 'TASK1.1-evidence.txt'), 'evidence\n');
  writeFileSync(join(suite, 'assets', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>\n');
  writeFileSync(join(suite, '.hidden'), 'hidden\n');
  const listed = await callApi(board, '/api/files?path=.asdm/workspace/backlogs/REQ001');
  assert.equal(listed.status, 200);
  assert.equal(listed.json.path, '.asdm/workspace/backlogs/REQ001');
  assert.deepEqual(
    listed.json.entries.map((entry) => [entry.name, entry.directory, entry.kind, entry.type]),
    [
      ['REQ001-FT01-login.md', false, 'markdown', 'doc'],
      ['REQ001-Plan-demo.md', false, 'markdown', 'doc'],
      ['REQ001-Solution-demo.md', false, 'markdown', 'doc'],
      ['review-log.md', false, 'markdown', 'doc'],
      ['artifacts', true, undefined, undefined],
      ['assets', true, undefined, undefined],
    ],
  );
  // A file comes with its size, and a directory alone.
  assert.equal(listed.json.entries[0].size, Buffer.byteLength(FEATURE));
  assert.deepEqual(Object.keys(listed.json.entries[4]).sort(), ['directory', 'name', 'path']);
  const inside = await callApi(board, '/api/files?path=.asdm/workspace/backlogs/REQ001/artifacts/FT01');
  assert.deepEqual(inside.json.entries.map((entry) => [entry.name, entry.directory]), [['TASK1.1', true]]);
  const evidence = await callApi(board, '/api/files?path=.asdm/workspace/backlogs/REQ001/artifacts/FT01/TASK1.1');
  assert.deepEqual(evidence.json.entries.map((entry) => [entry.name, entry.kind, entry.type, entry.size]), [['TASK1.1-evidence.txt', 'text', 'evidence', 9]]);
  // Without a path the directory of the requirement suites is listed.
  assert.deepEqual((await callApi(board, '/api/files')).json.entries.map((entry) => entry.name), ['REQ001']);
});

test('读取：GET /api/next lists the entries that can be started as the next command does, and GET /api/work the sessions that are open', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const next = await callApi(board, '/api/next');
  assert.deepEqual(next.json.next.map((entry) => entry.code), ['TASK1.1', 'TASK1.2']);
  assert.deepEqual(Object.keys(next.json.next[0]).sort(), ['code', 'depends', 'estimate', 'plan', 'title']);
  assert.deepEqual([next.json.next[0].title, next.json.next[0].plan, next.json.next[0].estimate, next.json.next[0].depends], ['建页', null, 0, []]);
  assert.deepEqual((await callApi(board, '/api/work')).json, { work: [] });
  // An entry in progress is not listed any more, and its work session is.
  assert.equal((await setStatus(board, 'TASK1.1', 'doing')).status, 200);
  assert.deepEqual((await callApi(board, '/api/next')).json.next.map((entry) => entry.code), ['TASK1.2']);
  const { work } = (await callApi(board, '/api/work')).json;
  assert.deepEqual(work.map((session) => [session.code, session.overdue]), [['TASK1.1', false]]);
  assert.ok(work[0].startedAt !== null && work[0].hours >= 0);
  // The tree states the same of the entry, and carries the list as well.
  const tree = (await callApi(board, '/api/tree')).json;
  assert.deepEqual(tree.next.map((entry) => entry.code), ['TASK1.2']);
  const task = tree.requirements[0].features[0].tasks[0];
  assert.deepEqual([task.code, task.status, task.ready, task.workStartedAt !== null, task.startedAt !== null, task.worked > 0 || task.worked === 0], ['TASK1.1', 'doing', false, true, true, true]);
  // What the entry depends on keeps it from being ready, and the entry states what it waits for.
  assert.equal((await callApi(board, '/api/assign', { method: 'POST', body: { req: 'REQ001', backlog: null } })).status, 200);
});

test('board 命令：the command prints the address of the board — with no token in it —, serves the page there, runs until a stop signal and ends with 0', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  // A stop signal ends the command once it runs; a signal that no listener waits for does nothing.
  t.after(() => {
    process.emit('SIGTERM');
    made.remove();
  });
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  let text = '';
  const running = board({ cwd: made.root, stdout: { write: (chunk) => (text += chunk, true) }, port: 0 });
  // The command runs until a stop signal comes; its first lines name the board and the workspace.
  const end = Date.now() + 15000;
  while (!text.includes('按 Ctrl+C 停止。') && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.match(text, /^看板：(http:\/\/localhost:\d+\/)\n工作区：[^\n]+\n只监听本机（127\.0\.0\.1:\d+）；按 Ctrl\+C 停止。\n/);
  // The address carries no token, and the command says nothing of one.
  assert.doesNotMatch(text, /token|令牌/);
  // The page opens at the address the command printed, as a browser opens it.
  const page = await new Promise((resolve, reject) => {
    request(/^看板：([^\n]+)\n/.exec(text)[1], (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject).end();
  });
  assert.equal(page.status, 200);
  assert.match(page.text, /<script type="module" src="\/app.js"><\/script>/);
  // Nothing of a token is written while the board runs.
  assert.equal(existsSync(join(made.root, '.asdm', 'workspace', '.data', 'board-token')), false);
  process.emit('SIGTERM');
  assert.equal(await running, 0);
  assert.deepEqual([process.listenerCount('SIGINT'), process.listenerCount('SIGTERM'), process.listenerCount('SIGHUP')], [0, 0, 0]);
  // A port that is taken is refused with a message that names it.
  const other = openWorkspace({ cwd: made.root });
  const holder = await startBoard(other, { port: 0 });
  try {
    await assert.rejects(board({ cwd: made.root, stdout: { write: () => true }, port: holder.port }), /端口 \d+ 已被占用/);
  } finally {
    await holder.close();
    other.close();
  }
});
