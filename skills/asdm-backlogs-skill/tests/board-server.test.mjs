// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { startBoard, TOKEN_HEADER } from '../scripts/lib/board/server.mjs';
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

const TOKEN = 'test-token-of-the-board';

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
    board = await startBoard(workspace, { port: 0, token: TOKEN, openDocument: async (file) => (opened.push(file), true) });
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

/** A call of the interface of the board; `token` `null` leaves the token out, `headers` replace what the request states by default. */
function callApi(board, path, { method = 'GET', body, token = TOKEN, headers = {} } = {}) {
  const { pathname, search } = new URL(path, board.base);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: board.port,
        path: `${pathname}${search}`,
        method,
        headers: {
          ...(token === null ? {} : { [TOKEN_HEADER]: token }),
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
  assert.equal(board.url, `http://localhost:${board.port}/?token=${TOKEN}`);
  assert.equal(board.base, `http://127.0.0.1:${board.port}`);
  // The host names of this machine are answered.
  for (const host of [`localhost:${board.port}`, `127.0.0.1:${board.port}`, `[::1]:${board.port}`]) {
    const result = await callApi(board, '/api/settings', { headers: { host } });
    assert.equal(result.status, 200, result.text);
  }
  // The three files of the page are served as they lie in `board/`, without a build.
  const script = await callApi(board, '/app.js', { token: null });
  assert.equal(script.status, 200);
  assert.match(script.headers['content-type'], /^text\/javascript/);
  assert.match(script.text, /^\/\/ SPDX-License-Identifier: Apache-2\.0/);
  const style = await callApi(board, '/style.css', { token: null });
  assert.equal(style.status, 200);
  assert.match(style.headers['content-type'], /^text\/css/);
  assert.match(style.headers['content-security-policy'], /default-src 'self'/);
  // The official mark of asdm.ai is served for the top left of the page and as the icon of the tab.
  const logo = await callApi(board, '/asdm-logo.svg', { token: null });
  assert.equal(logo.status, 200);
  assert.match(logo.headers['content-type'], /^image\/svg\+xml/);
  assert.match(logo.text, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*viewBox="0 0 128 128"/);
});

test('文案：the texts of the page are served as they lie, without a token, and nothing else under /locales', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  // The texts of the page lie in a file per language under `board/locales/`, with the list of the languages. The page reads them as it reads itself — without a token, for the token is checked of the interface alone.
  const locales = new URL('../board/locales/', import.meta.url);
  assert.deepEqual(
    JSON.parse(readFileSync(new URL('languages.json', locales), 'utf8')).map(({ code }) => code),
    ['zh-CN', 'en-US'],
  );
  for (const name of ['languages.json', 'zh-CN.json', 'en-US.json']) {
    const result = await callApi(board, `/locales/${name}`, { token: null });
    assert.equal(result.status, 200, name);
    assert.match(result.headers['content-type'], /^application\/json; charset=utf-8/);
    assert.equal(result.text, readFileSync(new URL(name, locales), 'utf8'));
    assert.match(result.headers['content-security-policy'], /default-src 'self'/);
  }
  // Only the files of the list are served: another file under `/locales`, the directory itself, and a file of the skill that the list does not name lead nowhere.
  for (const path of ['/locales/', '/locales/other.json', '/locales/zh-CN.json/', '/locales/../SKILL.md', '/README.md']) {
    assert.equal((await callApi(board, path, { token: null })).status, 404, path);
  }
});

test('读取：GET /api/tree returns the requirements with their features, tasks and steps', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const result = await callApi(board, '/api/tree');
  assert.equal(result.status, 200, result.text);
  const [requirement] = result.json.requirements;
  assert.equal(result.json.requirements.length, 1);
  assert.match(requirement.id, /^[0-9a-f-]{36}$/);
  const { id, features, ...head } = requirement;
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
  assert.equal(features.length, 1);
  assert.match(features[0].id, /^[0-9a-f-]{36}$/);
  const { id: featureId, tasks, ...featureHead } = features[0];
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

test('令牌：a call without the access token, or with a wrong one, is refused with 403', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature, read } = await setup(t);
  // The page itself is served without a token; the interface never is.
  const page = await callApi(board, '/', { token: null });
  assert.equal(page.status, 200);
  assert.match(page.headers['content-type'], /^text\/html/);
  assert.match(page.text, /<script type="module" src="\/app.js"><\/script>/);
  assert.equal((await callApi(board, '/api/tree', { token: null })).status, 403);
  assert.equal((await callApi(board, '/api/tree', { token: 'another-token' })).status, 403);
  assert.equal((await callApi(board, '/api/tree', { token: TOKEN.slice(0, -1) })).status, 403);
  assert.equal((await callApi(board, '/favicon.ico', { token: null })).status, 204);
  // A write without the token changes nothing.
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.2', status: 'done' }, token: null })).status, 403);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.2', status: 'done' }, token: 'another-token' })).status, 403);
  assert.equal(read(feature), FEATURE);
});

test('地址：a request under another host is refused with 403', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const evil = `evil.example:${board.port}`;
  assert.equal((await callApi(board, '/api/tree', { headers: { host: evil } })).status, 403);
  assert.equal((await callApi(board, '/', { headers: { host: evil } })).status, 403);
  // A write that a page of another site would send is refused as well, token or not.
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'done' }, headers: { origin: 'http://evil.example' } })).status, 403);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'done' }, headers: { origin: `http://localhost:${board.port}` } })).status, 200);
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
    const req = request({ host: '127.0.0.1', port: board.port, path: '/api/status', method: 'POST', headers: { [TOKEN_HEADER]: TOKEN, 'content-type': 'application/json' } }, (res) => {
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

test('令牌文件：the access token is written for its owner only while the board runs, and stays out of Git', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, workspace, data } = await setup(t, { start: false });
  const tokenFile = join(data, 'board-token');
  const running = await startBoard(workspace, { port: 0, tokenFile });
  try {
    assert.equal(readFileSync(tokenFile, 'utf8'), `${running.token}\n`);
    assert.match(running.token, /^[0-9a-f]{64}$/);
    if (process.platform !== 'win32') assert.equal(statSync(tokenFile).mode & 0o777, 0o600);
    // The token file goes with the rules that keep the data files out of Git.
    const gitignore = join(root, '.asdm', '.gitignore');
    assert.ok(readFileSync(gitignore, 'utf8').includes('workspace/.data/board-token'));
    assert.deepEqual(ensureDataIgnored(gitignore), []);
  } finally {
    await running.close();
  }
  assert.equal(existsSync(tokenFile), false);
});

test('端口：a port that is taken is an error, and nothing is written for it', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, workspace, data } = await setup(t);
  const tokenFile = join(data, 'board-token');
  await assert.rejects(startBoard(workspace, { port: board.port, tokenFile }), { code: 'EADDRINUSE' });
  assert.equal(existsSync(tokenFile), false);
});

test('文档：the text of a Markdown document of the requirement suites is read, and nothing outside them is served', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature, suite } = await setup(t);
  const read = (path) => callApi(board, `/api/doc?path=${encodeURIComponent(path)}`);
  const document = await read('.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md');
  assert.equal(document.status, 200);
  assert.deepEqual(document.json, { path: '.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md', text: FEATURE });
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
 * names of the events it tells; `token` `null` leaves the token out. The
 * answer of the service is `response`; `ended` tells whether the channel was
 * closed, by the page (`close()`) or by the service.
 */
function openEvents(board, { token = TOKEN } = {}) {
  let text = '';
  const channel = { events: [], ended: false, response: null };
  const req = request({ host: '127.0.0.1', port: board.port, path: '/api/events', method: 'GET', headers: token === null ? {} : { [TOKEN_HEADER]: token } }, (res) => {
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

test('通道：the channel tells the page of a change of the workspace, once the access token was checked', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature, read, data, suite } = await setup(t);
  // The token travels in the header of the channel as in every call; a channel without it, or with a wrong one, is refused.
  assert.equal((await callApi(board, '/api/events', { token: null })).status, 403);
  assert.equal((await callApi(board, '/api/events', { token: 'another-token' })).status, 403);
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
  const page = (await callApi(board, '/', { token: null })).text;
  // The list page of a requirement — `/requirements/REQnnn`, with or without a slash at the end — and the page of an entry of a requirement — a feature, a task or a Hotfix entry — are the page of the board itself, which opens what the route names there; the page is served without a token, as at its root.
  for (const path of ['/requirements/REQ001', '/requirements/REQ001/', '/requirements/REQ001/FT01', '/requirements/REQ001/TASK1.1', '/requirements/REQ001/FT01/', '/requirements/REQ001/HOTFIX1']) {
    const result = await callApi(board, path, { token: null });
    assert.equal(result.status, 200, path);
    assert.match(result.headers['content-type'], /^text\/html/);
    assert.equal(result.text, page);
  }
  // Only a requirement and an entry of it — not a step, which has no page, and not a path deeper than that — make such a route; anything else under `/requirements` leads nowhere, as before.
  for (const path of ['/requirements', '/requirements/', '/requirements/XT001', '/requirements/REQ1', '/requirements/REQ001/XT01', '/requirements/REQ001/STEP1.1.1', '/requirements/REQ001/HOTFIX1.1', '/requirements/REQ001/REQ001', '/requirements/REQ001/FT01/TASK1.1']) {
    assert.equal((await callApi(board, path, { token: null })).status, 404, path);
  }
});
