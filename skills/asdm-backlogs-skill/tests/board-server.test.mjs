// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { board, startBoard } from '../scripts/lib/board/server.mjs';
import { AgentError } from '../scripts/lib/agent.mjs';
import { setStatusOf } from '../scripts/lib/cli-status.mjs';
import { writeFrontmatter } from '../scripts/lib/tracking.mjs';
import { changeRow, nowIso, openDatabase } from '../scripts/lib/schema.mjs';
import { ensureDataIgnored } from '../scripts/lib/manifest.mjs';
import { recordSession, verifyWrite } from '../scripts/lib/sessions.mjs';
import { noteFailure, writeTurn } from '../scripts/lib/usage.mjs';
import { AGENT_DEFAULTS, openWorkspace } from '../scripts/lib/workspace.mjs';
import { parseDocument, updateDocument } from '../scripts/lib/frontmatter.mjs';
import { AGENT_OF_TESTS, call, collector, LEGACY_HOTFIX, makeBareDirectory, makeWorkspace, NEEDS_SQLITE, reconfirm, writeFeatureDoc, writeHotfixRecord } from './helpers.mjs';

const FEATURE = `# REQ001 特性 1：登录

> **状态：⏳ 待开始**

### TASK1.1: 建页

**状态：⬜ 待开始**

- [ ] **STEP1.1.1**（静态·准备）：准备。
  - 验证动作：test -f page.md
  - 期望输出：文件存在
- [ ] **STEP1.1.2**（静态·检查）：检查。
  - 验证动作：test -f page.md
  - 期望输出：文件存在

### TASK1.2: 联调

**状态：⬜ 待开始**

- [ ] **STEP1.2.1**（静态·联调）：联调。
  - 验证动作：test -f page.md
  - 期望输出：文件存在
`;

/** An entry of the tree without what the frontmatter and the tracking hold about it — and without the keys named —: what the entry is. */
function withoutTracking(entry, keys = []) {
  const { estimate, worked, usage, startedAt, doneAt, reviewedAt, reviewedBy, decision, changed, owner, assignee, activity, hours, planned, waiting, ready, workStartedAt, work, files, fileCount, ...rest } = entry;
  return Object.fromEntries(Object.entries(rest).filter(([key]) => !keys.includes(key)));
}

// The documents of the tasks of the sample feature, as `writeFeatureDoc` writes them beside the overview.
const TASK_DOCUMENTS = { 'TASK1.1': 'TASK1.1-build-page.md', 'TASK1.2': 'TASK1.2-integrate.md' };
const taskDocument = (suite, code) => join(suite, 'FT01', TASK_DOCUMENTS[code]);
/** The documents `writeFeatureDoc` writes for the sample feature, as texts by the code of their entry — what they are before any command touched them. */
function pristine() {
  const { dir, remove } = makeBareDirectory();
  try {
    const feature = writeFeatureDoc(join(dir, 'REQ001-FT01-login.md'), FEATURE);
    return Object.fromEntries([['FT01', feature], ...Object.entries(TASK_DOCUMENTS).map(([code, name]) => [code, join(dir, 'FT01', name)])].map(([code, file]) => [code, readFileSync(file, 'utf8')]));
  } finally {
    remove();
  }
}
/** The frontmatter of a document as it lies on disk. */
const frontmatterOf = (file) => parseDocument(readFileSync(file, 'utf8')).data;

/**
 * A workspace in a temporary directory — initialized, with a requirement and
 * a feature document written by hand — and its board on a free port. The
 * board, the store and the directory close and go away when the test ends,
 * in that order. `sessionHooks` is the work of the sessions the board starts,
 * and `agent` what the settings state in their `agent` group — the limits of
 * the sessions. With `git` the management area is a Git repository with the
 * baseline committed, as the validation layer tells the files that changed
 * from it.
 */
async function setup(t, { start = true, agentCheck = AGENT_OF_TESTS, sessionHooks = {}, agent = {}, lang = 'zh-CN', git = false } = {}) {
  const made = makeWorkspace();
  let workspace;
  let board;
  t.after(async () => {
    if (board) await board.close();
    if (workspace) workspace.close();
    made.remove();
  });
  assert.equal((await call(made.root, ['init', '--lang', lang])).code, 0);
  assert.equal((await call(made.root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  const suite = join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  const feature = join(suite, 'FT01', 'REQ001-FT01-login.md');
  const plan = join(suite, 'REQ001-Plan-demo.md');
  writeFeatureDoc(feature, FEATURE);
  if (git) commitBaseline(made.root);
  const opened = [];
  workspace = openWorkspace({ cwd: made.root });
  workspace.settings = { ...workspace.settings, agent };
  if (start) {
    board = await startBoard(workspace, { port: 0, openDocument: async (file) => (opened.push(file), true), agentCheck, sessionHooks });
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
    /** Every row of a table of the store. */
    rows: (table) => workspace.db.prepare(`SELECT * FROM ${table}`).all().map((row) => ({ ...row })),
    /** The rows of a table of the store that are about the entry `code`. */
    of: (table, code) => {
      const { id } = workspace.db.prepare('SELECT id FROM item WHERE code = ?').get(code);
      return workspace.db.prepare(`SELECT * FROM ${table} WHERE item_id = ?`).all(id).map((row) => ({ ...row }));
    },
  };
}

/** Makes the management area of the workspace a Git repository with everything committed: the validation layer compares the files Git sees as changed with this baseline. */
function commitBaseline(root) {
  const area = join(root, '.asdm');
  execFileSync('git', ['-C', area, 'init', '-q']);
  execFileSync('git', ['-C', area, 'add', '-A']);
  execFileSync('git', ['-C', area, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'baseline']);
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

test('读取：GET /api/tree?full=1 returns the requirements with their features, tasks and steps', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite } = await setup(t);
  const result = await callApi(board, '/api/tree?full=1');
  assert.equal(result.status, 200, result.text);
  const [requirement] = result.json.requirements;
  assert.equal(result.json.requirements.length, 1);
  assert.match(requirement.id, /^[0-9a-f-]{36}$/);
  const { id, features, estimate, worked, usage, startedAt, doneAt, reviewedAt, reviewedBy, decision, changed, owner, assignee, activity, hours, planned, waiting, ready, workStartedAt, work, files, fileCount, ...head } = requirement;
  // What the entry is: its code, its status, its title, where its documents lie — the requirement is its directory, and its Plan is named apart —, its review as the frontmatter of its Plan states it, what it holds under it summed (Plan decision 116), and nothing that is reserved or scheduled.
  assert.deepEqual(head, {
    code: 'REQ001',
    status: 'todo',
    symbol: '⬜',
    word: '待开始',
    substatus: null,
    substatusTexts: null,
    substatuses: [],
    title: '演示',
    path: '.asdm/workspace/backlogs/REQ001',
    // The document is opened at the entry itself: no line is needed.
    line: null,
    review: 'draft',
    reserved: false,
    slug: null,
    backlog: null,
    progress: { tasks: 2, tasksDone: 0, steps: 3, stepsDone: 0 },
    // The entries directly under the requirement by their status: one feature, and nothing begun yet.
    byStatus: { todo: 1, doing: 0, blocked: 0, cancelled: 0, done: 0 },
    firstStartedAt: null,
    hotfixes: [],
    plan: '.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md',
    // No order was given to the entries at the top of the tree: they come by their code.
    entryOrder: ['FT01'],
  });
  // What the frontmatter and the tracking hold about the requirement: its Plan is a draft that nobody passed, the owner the template left, no estimate and no work yet, no times, no period of its own, nothing it waits for, no work session open, and no activity.
  assert.deepEqual([reviewedAt, reviewedBy, decision, changed, owner, assignee, estimate, worked, startedAt, doneAt, planned, waiting, ready, workStartedAt, work], [null, null, null, false, 'TODO', null, 0, 0, null, null, { start: null, end: null, from: null }, [], false, null, null]);
  assert.deepEqual(activity, { activity: 'idle', lastActivityAt: null, startedAt: null, actor: null, running: false });
  // The four hours of an entry: the estimate and the actual time of an agent and of a person; nothing was estimated or worked beyond the zeros of the template.
  assert.deepEqual(hours, { agent: { estimate: 0, actual: null }, human: { estimate: 0, actual: null } });
  // The usage of the requirement and of the entries under it: nothing yet — no turn, no tokens, no time of the model.
  assert.deepEqual(usage, { turns: 0, calls: 0, inputTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0, outputTokens: 0, thinkingTokens: 0, credit: null, modelMs: 0 });
  assert.deepEqual(result.json.usage, usage);
  // The files linked to the requirement are the documents of its directory; the documents of a feature are linked to the feature.
  assert.deepEqual(files.map((file) => [file.path, file.type]), [
    ['.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md', 'doc'],
    ['.asdm/workspace/backlogs/REQ001/REQ001-Solution-demo.md', 'doc'],
    ['.asdm/workspace/backlogs/REQ001/review-log.md', 'doc'],
  ]);
  assert.equal(fileCount, 3);
  assert.equal(features.length, 1);
  assert.match(features[0].id, /^[0-9a-f-]{36}$/);
  const { id: featureId, tasks } = features[0];
  const featureHead = withoutTracking(features[0], ['id', 'tasks']);
  assert.deepEqual(featureHead, { code: 'FT01', status: 'todo', symbol: '⬜', word: '待开始', substatus: null, substatusTexts: null, substatuses: [], title: '登录', path: '.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md', line: null, review: 'confirmed', progress: { tasks: 2, tasksDone: 0, steps: 3, stepsDone: 0 }, byStatus: { todo: 2, doing: 0, blocked: 0, cancelled: 0, done: 0 }, firstStartedAt: null });
  // The review of the feature as its frontmatter states it — confirmed by a person on a decision, and not changed since —, and who owns it and who executes it (Plan decisions 69 and 70).
  const [feature] = features;
  assert.deepEqual([feature.review, feature.reviewedAt, feature.reviewedBy, feature.decision, feature.changed, feature.owner, feature.assignee], ['confirmed', '2026-12-19T10:00:00.000Z', 'user', 'DECISION1', false, 'Lei Xu', 'agent']);
  assert.deepEqual([feature.files.map((file) => file.path), feature.fileCount], [['.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md'], 1]);
  assert.deepEqual(tasks.map((task) => [task.code, task.title, task.status, task.word, task.path, task.line, task.review, task.reviewedBy, task.decision, task.changed, task.owner, task.assignee]), [
    ['TASK1.1', '建页', 'todo', '待开始', '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md', null, 'confirmed', 'user', 'DECISION1', false, 'Lei Xu', 'agent'],
    ['TASK1.2', '联调', 'todo', '待开始', '.asdm/workspace/backlogs/REQ001/FT01/TASK1.2-integrate.md', null, 'confirmed', 'user', 'DECISION1', false, 'Lei Xu', 'agent'],
  ]);
  // A step states the line it lies at in the document of the entry that holds it: the page opens that document at the step.
  const lineOf = (code, task = 'TASK1.1') => readFileSync(taskDocument(suite, task), 'utf8').split('\n').findIndex((line) => line.includes(`**${code}**`)) + 1;
  assert.deepEqual(tasks[0].steps.map((step) => [step.code, step.title, step.status, step.path, step.line, step.records]), [
    ['STEP1.1.1', '准备', 'todo', '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md', lineOf('STEP1.1.1'), []],
    ['STEP1.1.2', '检查', 'todo', '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md', lineOf('STEP1.1.2'), []],
  ]);
  // A task states the files linked to it — its own document —, and a step none of its own.
  assert.deepEqual([tasks[0].fileCount, tasks[0].files.map((file) => file.path), tasks[0].steps[0].fileCount], [1, ['.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md'], 0]);
  // An entry is opened at its own document — no line is stated —; a step is opened at its line in the document of the entry that holds it.
  assert.deepEqual(
    [features[0], ...tasks, ...tasks.flatMap((task) => task.steps)].map((entry) => [entry.code, entry.line]),
    [
      ['FT01', null],
      ['TASK1.1', null],
      ['TASK1.2', null],
      ['STEP1.1.1', lineOf('STEP1.1.1')],
      ['STEP1.1.2', lineOf('STEP1.1.2')],
      ['STEP1.2.1', lineOf('STEP1.2.1', 'TASK1.2')],
    ],
  );
  assert.equal(result.json.lang, 'zh-CN');
  assert.equal(result.json.mode, 'personal');
  assert.deepEqual(result.json.problems, []);
  assert.equal(result.headers['cache-control'], 'no-store');
});

test('读取：GET /api/tree returns the requirements down to their features and Hotfix entries alone — the tasks and the steps come by GET /api/tree/children — with what each entry holds under it summed (Plan decision 116)', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const whole = (await callApi(board, '/api/tree?full=1')).json;
  const result = await callApi(board, '/api/tree');
  assert.equal(result.status, 200, result.text);
  const tree = result.json;
  // The tree is the whole tree without the entries under a feature and under a Hotfix entry: everything else is stated alike — the requirements, their features and Hotfix entries, the usage, the entries that can be started and the problems.
  const { requirements, ...rest } = whole;
  assert.deepEqual({ ...tree, requirements: [] }, { ...rest, requirements: [] });
  assert.deepEqual(tree.requirements.map((requirement) => requirement.code), requirements.map((requirement) => requirement.code));
  const [requirement] = tree.requirements;
  const [feature] = requirement.features;
  assert.deepEqual([feature.tasks, requirement.hotfixes], [undefined, []]);
  // What an entry holds under it is stated where the entries under it are not: the progress of the requirement and that of the feature are what the whole tree counts under them, and so are the entries directly under the feature by their status.
  assert.deepEqual([requirement.progress, feature.progress, feature.byStatus, feature.firstStartedAt], [{ tasks: 2, tasksDone: 0, steps: 3, stepsDone: 0 }, { tasks: 2, tasksDone: 0, steps: 3, stepsDone: 0 }, { todo: 2, doing: 0, blocked: 0, cancelled: 0, done: 0 }, null]);
  // The usage and the hours of a feature are its own and those of the entries under it, as before.
  assert.deepEqual([feature.usage, feature.worked, requirement.usage.turns], [whole.requirements[0].features[0].usage, 0, 0]);
});

test('读取：GET /api/tree/children returns the tasks under a feature and the steps under a task or a Hotfix entry — by the parents named, or along the path of an entry; a requirement that is not there is refused', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  // The tasks under the feature, without the steps under them, each with what it holds under it.
  const tasks = (await callApi(board, '/api/tree/children?req=REQ001&parents=FT01')).json;
  assert.deepEqual([tasks.req, Object.keys(tasks.children)], ['REQ001', ['FT01']]);
  assert.deepEqual(tasks.children.FT01.map((task) => [task.code, task.steps, task.progress, task.byStatus]), [
    ['TASK1.1', undefined, { tasks: 1, tasksDone: 0, steps: 2, stepsDone: 0 }, { todo: 2, doing: 0, blocked: 0, cancelled: 0, done: 0 }],
    ['TASK1.2', undefined, { tasks: 1, tasksDone: 0, steps: 1, stepsDone: 0 }, { todo: 1, doing: 0, blocked: 0, cancelled: 0, done: 0 }],
  ]);
  // Several parents at once, and a parent that is not there is left out: the steps under a task come with their records and the line they lie at, as the whole tree states them.
  const whole = (await callApi(board, '/api/tree?full=1')).json.requirements[0].features[0];
  const both = (await callApi(board, '/api/tree/children?req=REQ001&parents=FT01,TASK1.1,NO-SUCH')).json.children;
  assert.deepEqual([Object.keys(both), both['TASK1.1']], [['FT01', 'TASK1.1'], whole.tasks[0].steps]);
  assert.deepEqual(both.FT01.map((task) => task.code), whole.tasks.map((task) => task.code));
  // The path of an entry: the entries under every entry above it, down to the requirement — the step under TASK1.2 takes the steps under TASK1.2 and the tasks under FT01.
  const path = (await callApi(board, '/api/tree/children?req=REQ001&path=STEP1.2.1')).json.children;
  assert.deepEqual([Object.keys(path), path.FT01.map((task) => task.code), path['TASK1.2'].map((step) => step.code)], [['TASK1.2', 'FT01'], ['TASK1.1', 'TASK1.2'], ['STEP1.2.1']]);
  // An entry named by its identifier in the index is found the same way; an entry that stands right under the requirement has no entry above it but the requirement.
  assert.deepEqual(Object.keys((await callApi(board, `/api/tree/children?req=REQ001&path=${whole.tasks[0].steps[0].id}`)).json.children), ['TASK1.1', 'FT01']);
  // The same path with no requirement named: the requirement is the one the entry belongs to, and the answer names it.
  const byId = (await callApi(board, `/api/tree/children?path=${whole.tasks[1].steps[0].id}`)).json;
  assert.deepEqual([byId.req, Object.keys(byId.children)], ['REQ001', ['TASK1.2', 'FT01']]);
  assert.deepEqual((await callApi(board, '/api/tree/children?req=REQ001&path=FT01')).json.children, {});
  // A requirement that is not there is refused; the call has to name one.
  assert.equal((await callApi(board, '/api/tree/children?req=REQ999&parents=FT01')).status, 404);
  assert.equal((await callApi(board, '/api/tree/children?parents=FT01')).status, 400);
});

test('读取：the progress of an entry follows the entries under it — a step and a task set in progress or done are counted where they lie, in the tree and in the entries under an entry alike', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  for (const [code, status] of [['STEP1.1.1', 'done'], ['STEP1.1.2', 'done'], ['TASK1.1', 'done'], ['STEP1.2.1', 'doing']]) {
    assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code, status } })).status, 200, code);
  }
  const [requirement] = (await callApi(board, '/api/tree')).json.requirements;
  const [feature] = requirement.features;
  const [task, other] = (await callApi(board, '/api/tree/children?req=REQ001&parents=FT01')).json.children.FT01;
  // Two steps and a task are done; a step is in progress, and the task that holds it came into progress with it. The entries directly under the feature are one done and one in progress; the entries under TASK1.2 are one in progress.
  assert.deepEqual([requirement.progress, feature.progress, feature.byStatus, task.progress, task.byStatus, other.byStatus, requirement.firstStartedAt !== null], [
    { tasks: 2, tasksDone: 1, steps: 3, stepsDone: 2 },
    { tasks: 2, tasksDone: 1, steps: 3, stepsDone: 2 },
    { todo: 0, doing: 1, blocked: 0, cancelled: 0, done: 1 },
    { tasks: 1, tasksDone: 1, steps: 2, stepsDone: 2 },
    { todo: 0, doing: 0, blocked: 0, cancelled: 0, done: 2 },
    { todo: 0, doing: 1, blocked: 0, cancelled: 0, done: 0 },
    true,
  ]);
  // The whole tree states the same under the entries it holds.
  const whole = (await callApi(board, '/api/tree?full=1')).json.requirements[0];
  assert.deepEqual([whole.progress, whole.features[0].progress, whole.features[0].tasks[0].progress, whole.firstStartedAt], [requirement.progress, feature.progress, task.progress, requirement.firstStartedAt]);
});

test('读取：a task or a step that was cancelled is no part of the progress — the progress is what was done out of what was not cancelled, while the entries by status still name it (Plan decision 122)', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  for (const [code, status] of [['STEP1.1.1', 'done'], ['STEP1.1.2', 'done'], ['TASK1.1', 'done'], ['STEP1.2.1', 'cancelled'], ['TASK1.2', 'cancelled']]) {
    // A step that was not begun is cancelled only with a reason.
    const set = await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code, status, ...(status === 'cancelled' ? { force: 'cancelled for the test of the progress' } : {}) } });
    assert.equal(set.status, 200, `${code}: ${set.text}`);
  }
  const [requirement] = (await callApi(board, '/api/tree')).json.requirements;
  const [feature] = requirement.features;
  const [task, other] = (await callApi(board, '/api/tree/children?req=REQ001&parents=FT01')).json.children.FT01;
  // One task of two was cancelled: the feature and the requirement are done to the last task that was not cancelled; the step under the cancelled task counts no more; the cancelled task itself counts no task, and the entries by status still name both.
  assert.deepEqual([requirement.progress, feature.progress, feature.byStatus, task.progress, other.progress, other.byStatus], [
    { tasks: 1, tasksDone: 1, steps: 2, stepsDone: 2 },
    { tasks: 1, tasksDone: 1, steps: 2, stepsDone: 2 },
    { todo: 0, doing: 0, blocked: 0, cancelled: 1, done: 1 },
    { tasks: 1, tasksDone: 1, steps: 2, stepsDone: 2 },
    { tasks: 0, tasksDone: 0, steps: 0, stepsDone: 0 },
    { todo: 0, doing: 0, blocked: 0, cancelled: 1, done: 0 },
  ]);
});

test('属性：GET /api/properties states the frontmatter of an entry and what is read from it — the review with its decision and whether the document changed after it, the owner and the assignee, the four hours, the dependencies, the plan, the environment and the children; the tree carries the recorded results of every step', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite, read } = await setup(t);
  // A recorded result under the first step of TASK1.1: one the tool captured, and one written in any other form.
  const task = taskDocument(suite, 'TASK1.1');
  writeFileSync(task, read(task).replace('  - expect: 文件存在\n- [ ] **STEP1.1.2**', '  - expect: 文件存在\n  - record:\n      - 2026-12-25 11:20+08:00 · tool · 通过 · 断言 2/2；证据 TASK1.1-verify.log；提交 0f825b2；工作区 干净\n      - 随手记了一句\n- [ ] **STEP1.1.2**'));
  const properties = await callApi(board, '/api/properties?code=TASK1.1');
  assert.equal(properties.status, 200, properties.text);
  const { frontmatter, ...stated } = properties.json;
  assert.deepEqual([properties.json.code, properties.json.kind, properties.json.path, frontmatter], ['TASK1.1', 'task', '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md', frontmatterOf(task)]);
  // The review as the frontmatter states it, with the word of its state in the working language; nothing changed after it passed; who owns the entry and who executes it; no dependency, no period, no environment of its own; the two steps below it.
  assert.deepEqual([stated.status, stated.review, stated.reviewText, stated.reviewedAt, stated.reviewedBy, stated.decision, stated.changed, stated.reviewNote, stated.owner, stated.assignee, stated.summary, stated.depends, stated.relatesTo, stated.planned, stated.environment, stated.children], ['todo', 'confirmed', '已确认', '2026-12-19T10:00:00.000Z', 'user', 'DECISION1', false, null, 'Lei Xu', 'agent', null, [], [], { start: null, end: null, from: null }, { baseline: null, branch: null, env: null, env_min: null, env_checked_on: null, ports: null, test_data: null, external: null, production: null }, { total: 2, done: 0 }]);
  assert.deepEqual(stated.hours, { agent: { estimate: 0, actual: null }, human: { estimate: 0, actual: null } });
  // The feature states its environment and the hours of the entries under it as well.
  const feature = (await callApi(board, '/api/properties?code=FT01')).json;
  assert.deepEqual([feature.kind, feature.path, feature.environment, feature.hours, feature.children, feature.reviewText], ['ft', '.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md', { baseline: { repo: 'asdm-skills', ref: 'main' }, branch: 'feat/login', env: null, env_min: null, env_checked_on: null, ports: null, test_data: null, external: null, production: null }, { agent: { estimate: 0, actual: null }, human: { estimate: 0, actual: null } }, { total: 2, done: 0 }, '已确认']);
  // The tree carries the recorded results of the step in the order they were written: the one the tool captured with its assertions, its evidence, its commit and the state of the working tree, the other as it was written.
  const step = (await callApi(board, '/api/tree?full=1')).json.requirements[0].features[0].tasks[0].steps[0];
  assert.deepEqual(step.records, [
    { raw: '2026-12-25 11:20+08:00 · tool · 通过 · 断言 2/2；证据 TASK1.1-verify.log；提交 0f825b2；工作区 干净', time: '2026-12-25 11:20+08:00', operator: 'tool', conclusion: '通过', text: '断言 2/2；证据 TASK1.1-verify.log；提交 0f825b2；工作区 干净', passed: 2, total: 2, evidence: 'TASK1.1-verify.log', commit: '0f825b2', clean: true },
    { raw: '随手记了一句' },
  ]);
  // A change to the plan content after the review passed is said of the entry: in its properties and in the tree.
  writeFileSync(task, read(task).replace('**STEP1.1.2** (static · 检查)：检查。', '**STEP1.1.2** (static · 检查)：再检查一遍。'));
  assert.equal((await callApi(board, '/api/properties?code=TASK1.1')).json.changed, true);
  assert.equal((await callApi(board, '/api/tree?full=1')).json.requirements[0].features[0].tasks[0].changed, true);
  // A call that names no entry, or an entry that is not there, is refused.
  assert.equal((await callApi(board, '/api/properties')).status, 400);
  assert.equal((await callApi(board, '/api/properties?code=TASK9.9')).status, 404);
});

test('读取：an inserted feature comes after the feature it follows in the tree: the features stand in the order of their codes', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite } = await setup(t);
  // A feature document for the feature number `n` with the letter `letter` of an inserted feature, with a task and a step.
  const document = (n, letter, title) => FEATURE.replaceAll('TASK1.', `TASK${n}${letter}.`).replaceAll('STEP1.', `STEP${n}${letter}.`).replace('特性 1：登录', `特性 ${n}${letter}：${title}`);
  // Two features inserted after FT01 and the feature FT02, each in the directory named by its code.
  writeFeatureDoc(join(suite, 'FT02', 'REQ001-FT02-other.md'), document(2, '', '另一个'));
  writeFeatureDoc(join(suite, 'FT01B', 'REQ001-FT01B-more.md'), document(1, 'B', '再插入'));
  writeFeatureDoc(join(suite, 'FT01A', 'REQ001-FT01A-extra.md'), document(1, 'A', '插入'));
  const result = await callApi(board, '/api/tree?full=1');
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

test('写入：POST /api/status changes the status line of the document through the command layer and keeps the rest of it', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, board, feature, plan, read, data, suite } = await setup(t);
  const task = taskDocument(suite, 'TASK1.1');
  const before = pristine();
  const result = await setStatus(board, 'TASK1.1', 'doing');
  assert.equal(result.status, 200, result.text);
  assert.deepEqual([result.json.changed, result.json.code, result.json.status, result.json.path, result.json.line], [true, 'TASK1.1', 'doing', '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md', 'TASK1.1：⬜ 待开始 → 🔶 进行中']);
  // Only the status of the task changed in the frontmatter of its own document, byte for byte; the overview of the feature is not touched.
  assert.equal(read(task), updateDocument(before['TASK1.1'], { status: 'doing' }));
  assert.equal(read(feature), before.FT01);
  // The progress summary of the Plan follows at the next read: the board keeps the workspace in step before it reads.
  assert.equal((await callApi(board, '/api/tree?full=1')).json.requirements[0].features[0].tasks[0].status, 'doing');
  assert.match(read(plan), /\| TASK1\.1 \| \[建页\]\(FT01\/TASK1\.1-build-page\.md\) \| 🔶 进行中 \|/);
  // The ledger was exported again.
  assert.match(read(join(data, 'backlogs.jsonl')), /"code":"TASK1.1"[^\n]*"to_status":"doing"/);
  // The answer states the verification of the validation layer; the management area of this workspace is not a Git repository, so the check of the files states that it could not be made.
  assert.deepEqual([result.json.verification.ok, result.json.verification.checks.store.ok, result.json.verification.checks.status.ok, result.json.verification.checks.check.ok, result.json.verification.checks.files], [true, true, true, true, { ok: null, verified: false, changed: [], outside: [], reason: 'not a Git repository' }]);
  // A feature takes its status in the frontmatter of its overview, a step its checkbox in the document of its task; the same status again on a step changes nothing.
  assert.equal((await setStatus(board, 'FT01', 'doing')).status, 200);
  assert.equal((await setStatus(board, 'STEP1.1.1', 'done')).status, 200);
  assert.equal(read(feature), updateDocument(before.FT01, { status: 'doing' }));
  assert.equal(read(task), updateDocument(before['TASK1.1'], { status: 'doing' }).replace('- [ ] **STEP1.1.1**', '- [x] **STEP1.1.1**'));
  assert.equal((await setStatus(board, 'STEP1.1.1', 'done')).json.changed, false);
  // An entry in progress that is worked on is claimed: the rule of the command refuses the same status again, and nothing changes.
  const again = await setStatus(board, 'TASK1.1', 'doing');
  assert.deepEqual([again.status, again.json.error], [409, 'TASK1.1 不能设为 🔶 进行中：它已是「进行中」，且有一个没有结束的工作时段——已被认领；确实需要放行时，用 --force --reason "<原因>"，原因里要引用一条决策（DECISION<编号>，或转换之前的 #<编号>）']);
  assert.equal((await call(root, ['list', '--status', 'doing'])).stdout.split('\n').filter((line) => line.includes('TASK')).length, 1);
});

test('免令牌：the interface answers a call that carries no access token — a read and a write alike', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite, read } = await setup(t);
  // The page and the interface are served alike: the board opens at the address of this machine, and no token is asked for.
  const page = await callApi(board, '/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-type'], /^text\/html/);
  assert.match(page.text, /<script type="module" src="\/app.js"><\/script>/);
  assert.equal((await callApi(board, '/favicon.ico')).status, 204);
  // A read is answered.
  const tree = await callApi(board, '/api/tree?full=1');
  assert.equal(tree.status, 200, tree.text);
  assert.equal(tree.json.requirements[0].code, 'REQ001');
  // A header of a token — as the page of an earlier version sent it — is neither needed nor looked at.
  assert.equal((await callApi(board, '/api/tree?full=1', { headers: { 'x-board-token': 'a-token-of-an-earlier-start' } })).status, 200);
  // A write is carried out: the status line of the document states it.
  const written = await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'doing' } });
  assert.equal(written.status, 200, written.text);
  assert.equal(written.json.changed, true);
  // The frontmatter of the document of the task states it.
  assert.equal(frontmatterOf(taskDocument(suite, 'TASK1.1')).status, 'doing');
});

test('地址：a request under another host is refused with 403, and so is a write from another site', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite, read } = await setup(t);
  const evil = `evil.example:${board.port}`;
  const before = pristine();
  assert.equal((await callApi(board, '/api/tree?full=1', { headers: { host: evil } })).status, 403);
  assert.equal((await callApi(board, '/', { headers: { host: evil } })).status, 403);
  // The interface has no access token: these two checks are what keeps a page of another site out of it.
  // A write that a page of another site would send is refused, whatever origin it names — `null` among them, as a page that states no origin sends — and changes nothing.
  for (const origin of ['http://evil.example', 'null']) {
    assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'doing' }, headers: { origin } })).status, 403, origin);
  }
  assert.deepEqual([read(taskDocument(suite, 'TASK1.1')), read(taskDocument(suite, 'TASK1.2'))], [before['TASK1.1'], before['TASK1.2']]);
  // A write from the page of the board is carried out, and one that names no origin at all — a script of this machine sends none.
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'doing' }, headers: { origin: `http://localhost:${board.port}` } })).status, 200);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.2', status: 'doing' } })).status, 200);
});

test('手改：a status changed by hand in the document is taken over by the sync before the board reads or writes, and the status interface then writes through the command layer', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite, read, of } = await setup(t);
  // The document of TASK1.1 was changed by hand to completed; the index still says not started.
  const hand = FEATURE.replace('### TASK1.1: 建页\n\n**状态：⬜ 待开始**', '### TASK1.1: 建页\n\n**状态：✅ 已完成**');
  writeFeatureDoc(join(suite, 'REQ001-FT01-login.md'), hand);
  // The board keeps the workspace in step before it reads: the tree states the hand-made status, and no conflict is left to the user.
  const tree = await callApi(board, '/api/tree?full=1');
  assert.equal(tree.json.requirements[0].features[0].tasks[0].status, 'done');
  assert.deepEqual(tree.json.problems, []);
  // The status interface writes from there through the command layer: the event goes from the hand-made status to the one asked for.
  const result = await setStatus(board, 'TASK1.1', 'doing');
  assert.deepEqual([result.status, result.json.changed, result.json.line], [200, true, 'TASK1.1：✅ 已完成 → 🔶 进行中']);
  assert.equal(of('event', 'TASK1.1').filter((row) => row.kind === 'status').at(-1).from_status, 'done');
  assert.equal(frontmatterOf(taskDocument(suite, 'TASK1.1')).status, 'doing');
});

test('快速通道：POST /api/status starts an entry of the next ones through the command layer — the store, the document, the event and the work session agree, and the answer states the four checks', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite, read, of } = await setup(t, { git: true });
  const result = await setStatus(board, 'TASK1.1', 'doing');
  assert.equal(result.status, 200, result.text);
  const { verification } = result.json;
  assert.equal(verification.ok, true);
  assert.deepEqual(Object.keys(verification.checks), ['store', 'status', 'check', 'files']);
  assert.deepEqual([verification.checks.store, verification.checks.status, verification.checks.check.ok, verification.checks.files], [
    { ok: true, rewritten: false, how: 'none', document: null, store: 'doing' },
    { ok: true, expected: 'doing', actual: 'doing' },
    true,
    // The ledger was written by the sync that precedes the write already — it registered the entries of the document —, so the commit changed the document alone among the files Git sees.
    { ok: true, verified: true, changed: ['workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md'], outside: [] },
  ]);
  // The status in the frontmatter of its document, the store, the event — brought about by a person on the page — and the work session agree.
  assert.equal(frontmatterOf(taskDocument(suite, 'TASK1.1')).status, 'doing');
  const [event] = of('event', 'TASK1.1').filter((row) => row.kind === 'status');
  assert.deepEqual([event.actor, event.source, event.session_id, event.from_status, event.to_status, event.reason], ['human', 'board', null, 'todo', 'doing', null]);
  const [work] = of('work_log', 'TASK1.1');
  assert.deepEqual([work.actor, work.source, work.session_id, work.ended_at], ['human', 'board', null, null]);
});

test('硬规则：an entry that waits for an upstream entry is refused with 409 — the message names the upstream entry in the working language — and nothing changes; a reason carries it through', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, board, suite, read, of } = await setup(t);
  // The entries of the documents are registered first, as the board does before it reads; the dependency is written into the frontmatter of the task, which is confirmed again — a dependency is plan content.
  assert.equal((await call(root, ['sync'])).code, 0);
  assert.equal((await call(root, ['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1'])).code, 0);
  assert.equal(await reconfirm({ root, store: join(root, '.asdm', 'workspace', '.data', 'backlogs.db') }, 'REQ001', 'TASK1.2'), 1);
  // The command wrote the dependency into the document: it is the state the refusal leaves as it is.
  const before = read(taskDocument(suite, 'TASK1.2'));
  const statusEvents = () => of('event', 'TASK1.2').filter((row) => row.kind === 'status');
  const refused = await setStatus(board, 'TASK1.2', 'doing');
  assert.deepEqual([refused.status, refused.json.error], [409, 'TASK1.2 不能设为 🔶 进行中：它的上游依赖还没有完成：TASK1.1（⬜ 待开始）；确实需要放行时，用 --force --reason "<原因>"，原因里要引用一条决策（DECISION<编号>，或转换之前的 #<编号>）']);
  assert.deepEqual([read(taskDocument(suite, 'TASK1.2')), statusEvents(), of('work_log', 'TASK1.2')], [before, [], []]);
  // The same refusal in English, in a workspace whose working language is English.
  const english = await setup(t, { lang: 'en-US' });
  assert.equal((await call(english.root, ['sync'])).code, 0);
  assert.equal((await call(english.root, ['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1'])).code, 0);
  assert.equal(await reconfirm({ root: english.root, store: join(english.root, '.asdm', 'workspace', '.data', 'backlogs.db') }, 'REQ001', 'TASK1.2'), 1);
  const englishBefore = english.read(taskDocument(english.suite, 'TASK1.2'));
  const inEnglish = await setStatus(english.board, 'TASK1.2', 'doing');
  assert.equal(inEnglish.status, 409, inEnglish.text);
  assert.match(inEnglish.json.error, /^TASK1\.2 cannot be changed to .*: the entries it depends on are not all completed: TASK1\.1 \(.*\); to carry it through after all, use --force --reason "<why>" with a reason that cites a decision \(DECISION<number>, or #<number> for one ruled before the documents were converted\)$/);
  assert.equal(english.read(taskDocument(english.suite, 'TASK1.2')), englishBefore);
  // A force without a reason, or with a reason that cites no decision, is not well formed; with a reason that cites one the rule is carried through and the reason is recorded with the event (Plan decision 69).
  assert.equal((await setStatus(board, 'TASK1.2', 'doing', { force: true })).status, 400);
  assert.equal((await setStatus(board, 'TASK1.2', 'doing', { force: true, reason: '上游其实已完成，只是没有标记' })).status, 400);
  const forced = await setStatus(board, 'TASK1.2', 'doing', { force: true, reason: '上游其实已完成，只是没有标记（DECISION1）' });
  assert.deepEqual([forced.status, forced.json.changed, forced.json.verification.ok], [200, true, true]);
  const [event] = of('event', 'TASK1.2').filter((row) => row.kind === 'status');
  assert.deepEqual([event.actor, event.source, event.to_status, event.reason], ['human', 'board', 'doing', '上游其实已完成，只是没有标记（DECISION1）']);
});

test('阻塞：blocking an entry from the board takes a reason, and the reason is recorded with the event', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite, read, of } = await setup(t);
  const task = taskDocument(suite, 'TASK1.2');
  const before = read(task);
  const missing = await setStatus(board, 'TASK1.2', 'blocked');
  assert.deepEqual([missing.status, missing.json.error, read(task)], [400, 'a reason is required to block an entry', before]);
  const blocked = await setStatus(board, 'TASK1.2', 'blocked', { reason: '等待设计确认' });
  assert.deepEqual([blocked.status, blocked.json.verification.ok, frontmatterOf(task).status], [200, true, 'blocked']);
  const [event] = of('event', 'TASK1.2').filter((row) => row.kind === 'status');
  assert.deepEqual([event.actor, event.source, event.to_status, event.reason], ['human', 'board', 'blocked', '等待设计确认']);
});

test('校验层：a document that lost the write of a status is written again through the write function of the command layer, and the document and the store agree afterwards with the status that was expected', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, workspace, suite, read, of } = await setup(t);
  assert.equal((await call(root, ['sync'])).code, 0);
  const entry = (code) => ({ ...workspace.db.prepare('SELECT * FROM item WHERE code = ?').get(code) });
  const options = { actor: 'human', source: 'board' };
  const before = pristine();
  // A status that opens no work session: the command layer wrote it, then the document lost the write — it stands as it did before, while the store still states the status.
  setStatusOf(workspace, { code: 'TASK1.2', word: 'blocked', reason: '等待确认', ...options });
  const blocked = taskDocument(suite, 'TASK1.2');
  const written = read(blocked);
  writeFileSync(blocked, before['TASK1.2']);
  const repaired = verifyWrite(workspace, { item: entry('TASK1.2'), status: 'blocked', write: () => writeFrontmatter(workspace, entry('TASK1.2'), { status: 'blocked' }), before: null });
  assert.deepEqual([repaired.ok, repaired.checks.store, repaired.checks.status.actual, read(blocked) === written, of('event', 'TASK1.2').filter((row) => row.kind === 'status').length], [true, { ok: true, rewritten: true, how: 'document', document: 'todo', store: 'blocked', after: 'none' }, 'blocked', true, 1]);
  // A status that opened a work session — the entry is in progress and claimed: the document is written again all the same by the write function of the command layer, which opens no second work session and records no second event.
  setStatusOf(workspace, { code: 'TASK1.1', word: 'doing', ...options });
  const started = taskDocument(suite, 'TASK1.1');
  const inProgress = read(started);
  writeFileSync(started, before['TASK1.1']);
  const again = verifyWrite(workspace, { item: entry('TASK1.1'), status: 'doing', write: () => writeFrontmatter(workspace, entry('TASK1.1'), { status: 'doing' }), before: null });
  assert.deepEqual([again.ok, again.checks.store.rewritten, again.checks.status.actual, read(started) === inProgress, of('work_log', 'TASK1.1').length, of('event', 'TASK1.1').filter((row) => row.kind === 'status').length], [true, true, 'doing', true, 1, 1]);
});

test('请求：a call that is not well formed ends with 400 and changes nothing', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite, read } = await setup(t);
  const before = pristine();
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'STEP1.1.1', status: 'finished' } })).status, 400);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'finished' } })).status, 400);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1' } })).status, 400);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', status: 'done' } })).status, 400);
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'REQ001', status: 'paused' } })).status, 400);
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
  assert.deepEqual([read(taskDocument(suite, 'TASK1.1')), read(taskDocument(suite, 'TASK1.2'))], [before['TASK1.1'], before['TASK1.2']]);
});

test('任务没有 frontmatter：the board does not write a status into a document that has no frontmatter', { skip: NEEDS_SQLITE }, async (t) => {
  const { suite, read, board, workspace } = await setup(t);
  const task = taskDocument(suite, 'TASK1.2');
  const text = read(task);
  // The document lost its frontmatter: `check` reports it, and no status can be written into it.
  writeFileSync(task, text.slice(text.indexOf('\n---\n', 4) + 5));
  const result = await setStatus(board, 'TASK1.2', 'blocked', { reason: '等待确认' });
  assert.equal(result.status, 409, result.text);
  assert.match(result.json.error, /TASK1\.2: the document .* has no frontmatter/);
  assert.equal(workspace.db.prepare("SELECT status FROM item WHERE code = 'TASK1.2'").get().status, 'todo');
  assert.equal(read(task).includes('status:'), false);
});

test('令牌文件：the board writes no access token — no file in the data directory, nothing in what it returns, no rule for it in .gitignore', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, workspace, data } = await setup(t, { start: false });
  const tokenFile = join(data, 'board-token');
  const running = await startBoard(workspace, { port: 0, agentCheck: AGENT_OF_TESTS });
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
  await assert.rejects(startBoard(workspace, { port: board.port, agentCheck: AGENT_OF_TESTS }), { code: 'EADDRINUSE' });
  assert.equal(existsSync(join(data, 'board-token')), false);
});

test('文档：the text of a Markdown document of the requirement suites is read, and nothing outside them is served', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, feature, suite } = await setup(t);
  const read = (path) => callApi(board, `/api/doc?path=${encodeURIComponent(path)}`);
  // The overview of the feature lies in the directory of the feature; its text is read as it lies on disk.
  const document = await read('.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md');
  const text = readFileSync(feature, 'utf8');
  assert.equal(document.status, 200);
  assert.deepEqual(document.json, { path: '.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md', kind: 'markdown', text, truncated: false, lines: text.split('\n').length, total: text.split('\n').length, size: Buffer.byteLength(text) });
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
  assert.equal((await callApi(board, '/api/doc-image?path=.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md')).status, 404);
  // A document is opened by the code of its entry as well: a task in its own document, a step in the document of its task, a feature in its overview, the requirement in its Plan; a document that is no entry — the Solution — is opened by its path alone.
  const byCode = async (code) => (await callApi(board, `/api/doc?code=${encodeURIComponent(code)}`)).json;
  assert.deepEqual([Object.keys(await byCode('TASK1.1')), (await byCode('TASK1.1')).path, (await byCode('STEP1.1.1')).path, (await byCode('FT01')).path, (await byCode('REQ001')).path], [['path', 'kind', 'text', 'truncated', 'lines', 'total', 'size'], '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md', '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md', '.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md', '.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md']);
  assert.equal((await callApi(board, '/api/doc?code=TASK9.9')).status, 404);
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
  // `events` names the events in the order they came; `data` holds what each of them carried, in the same order.
  const channel = { events: [], data: [], ended: false, response: null };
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
        if (event) {
          channel.events.push(event[1]);
          const data = /^data: (.*)$/m.exec(frame);
          channel.data.push(data ? JSON.parse(data[1]) : null);
        }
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
  // A change made outside the board — a status written by hand into the frontmatter of a task document in the directory of the feature — is told within two seconds.
  const task = taskDocument(suite, 'TASK1.1');
  const start = Date.now();
  writeFileSync(task, updateDocument(readFileSync(task, 'utf8'), { status: 'done' }));
  assert.equal(await changesTold(channel, changesOn(channel) + 1), true, 'the change is told');
  assert.ok(Date.now() - start < 2000);
  // The page reads the tree after the change was told, and the service keeps the workspace in step before it answers: the index took the status of the document and the ledger states it.
  assert.equal((await callApi(board, '/api/tree?full=1')).json.requirements[0].features[0].tasks[0].status, 'done');
  assert.match(read(join(data, 'backlogs.jsonl')), /"code":"TASK1.1"[^\n]*"to_status":"done"/);
  // A change made on the board is told as well.
  assert.equal((await setStatus(board, 'TASK1.2', 'doing')).status, 200);
  assert.equal(await changesTold(channel, changesOn(channel) + 1), true, 'the change made on the board is told');
  // The page closing its channel takes it off the service: nothing stays open.
  channel.close();
  const end = Date.now() + 3000;
  while (board.connections() > 0 && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(board.connections(), 0);
  assert.deepEqual([frontmatterOf(task).status, frontmatterOf(taskDocument(suite, 'TASK1.2')).status], ['done', 'doing']);
});

test('通道：the channel tells the page of a change in the activity of the entries — a work session that opens, one that is touched again, a session of the board that executes an entry — and tells nothing while the activity stays as it is', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const channel = openEvents(board);
  t.after(channel.close);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(channel.events[0], 'ready');
  const activities = () => channel.data.filter((_, index) => channel.events[index] === 'activity');
  const told = () => activities().length;
  // Nothing is in progress: a change of the files the board itself writes at its start tells of no activity.
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(told(), 0);
  // A work session opens through the board: the entry is active from then on, with the time of its last activity and who works.
  assert.equal((await setStatus(board, 'TASK1.1', 'doing')).status, 200);
  await until(() => told() >= 1, 'the activity is told');
  const [first] = activities();
  assert.equal(first.entries.length, 1);
  const [entry] = first.entries;
  assert.deepEqual([entry.code, entry.activity, entry.actor, entry.running, entry.startedAt !== null, entry.lastActivityAt === entry.startedAt], ['TASK1.1', 'active', 'human', false, true, true]);
  // A write that touches nothing in progress — the status of another entry that opens no work session — tells of a change of the workspace and of no activity.
  const before = told();
  const changes = changesOn(channel);
  assert.equal((await setStatus(board, 'TASK1.2', 'blocked', { reason: '等待确认' })).status, 200);
  assert.equal(await changesTold(channel, changes + 1), true);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(told(), before);
  // The entry is paused: its work session ends and it is idle; the page is told that nothing is in progress any more.
  assert.equal((await setStatus(board, 'TASK1.1', 'todo')).status, 200);
  await until(() => told() >= before + 1, 'the end of the activity is told');
  assert.deepEqual(activities().at(-1).entries, []);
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
  writeFeatureDoc(feature, `${FEATURE}\n`);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(changesOn(channel), told);
});

test('路由：the page is served at the routes of the pages of the board, so that a refresh stays on the page', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const page = (await callApi(board, '/')).text;
  // The list page of a requirement — `/requirements/REQnnn`, with or without a slash at the end — and the page of an entry of a requirement — a feature, a task or a Hotfix entry — are the page of the board itself, which opens what the route names there; the page is served at each of them as at its root. The activity center is the page of the board as well, at `/activity`, with or without a slash at the end.
  for (const path of ['/requirements/REQ001', '/requirements/REQ001/', '/requirements/REQ001/FT01', '/requirements/REQ001/TASK1.1', '/requirements/REQ001/FT01/', '/requirements/REQ001/HOTFIX1', '/activity', '/activity/']) {
    const result = await callApi(board, path);
    assert.equal(result.status, 200, path);
    assert.match(result.headers['content-type'], /^text\/html/);
    assert.equal(result.text, page);
  }
  // The script of the activity center is served as it lies, as the script of the page is.
  const script = await callApi(board, '/activity.js');
  assert.equal(script.status, 200);
  assert.match(script.headers['content-type'], /^text\/javascript/);
  assert.match(script.text, /^\/\/ SPDX-License-Identifier: Apache-2\.0/);
  assert.match(script.text, /export function createActivity\(/);
  // Only a requirement and an entry of it — not a step, which has no page, and not a path deeper than that — make such a route; anything else under `/requirements` leads nowhere, as before; and the activity center has no page under its route.
  for (const path of ['/requirements', '/requirements/', '/requirements/XT001', '/requirements/REQ1', '/requirements/REQ001/XT01', '/requirements/REQ001/STEP1.1.1', '/requirements/REQ001/HOTFIX1.1', '/requirements/REQ001/REQ001', '/requirements/REQ001/FT01/TASK1.1', '/activity/REQ001', '/activity/other']) {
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
      ['REQ001-Plan-demo.md', false, 'markdown', 'doc'],
      ['REQ001-Solution-demo.md', false, 'markdown', 'doc'],
      ['review-log.md', false, 'markdown', 'doc'],
      ['FT01', true, undefined, undefined],
      ['artifacts', true, undefined, undefined],
      ['assets', true, undefined, undefined],
    ],
  );
  // A file comes with its size, and a directory alone; the directory of the feature holds the overview and the documents of the tasks.
  assert.equal(listed.json.entries[0].size, statSync(join(suite, 'REQ001-Plan-demo.md')).size);
  assert.deepEqual(Object.keys(listed.json.entries[3]).sort(), ['directory', 'name', 'path']);
  assert.deepEqual((await callApi(board, '/api/files?path=.asdm/workspace/backlogs/REQ001/FT01')).json.entries.map((entry) => [entry.name, entry.directory, entry.kind, entry.type]), [
    ['REQ001-FT01-login.md', false, 'markdown', 'doc'],
    ['TASK1.1-build-page.md', false, 'markdown', 'doc'],
    ['TASK1.2-integrate.md', false, 'markdown', 'doc'],
  ]);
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
  const tree = (await callApi(board, '/api/tree?full=1')).json;
  assert.deepEqual(tree.next.map((entry) => entry.code), ['TASK1.2']);
  const task = tree.requirements[0].features[0].tasks[0];
  assert.deepEqual([task.code, task.status, task.ready, task.workStartedAt !== null, task.startedAt !== null, task.worked > 0 || task.worked === 0], ['TASK1.1', 'doing', false, true, true, true]);
  // What the entry depends on keeps it from being ready, and the entry states what it waits for.
  assert.equal((await callApi(board, '/api/assign', { method: 'POST', body: { req: 'REQ001', backlog: null } })).status, 200);
});

test('检查：GET /api/settings states whether the agent command line is there, with its settings, as the check at the start found', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t);
  const { status, json } = await callApi(board, '/api/settings');
  assert.equal(status, 200);
  // Whether it is there and its version come from the check; the model and the other settings are the defaults of the settings file, which states nothing about the agent.
  assert.deepEqual(json.agent, { ...AGENT_DEFAULTS, available: true, version: 'test-agent 0', reason: null, detail: null });
  // The promise of the check settles with that state: the command `board` states it.
  assert.deepEqual(await board.agentChecked, json.agent);
});

test('检查：a command line that is not there is stated with the reason, and a handshake that failed since with the error of the command line', { skip: NEEDS_SQLITE }, async (t) => {
  const { board } = await setup(t, { agentCheck: async () => ({ available: false, version: null, reason: 'command', detail: 'the agent command line "no-such-agent" was not found' }) });
  const settled = await board.agentChecked;
  assert.equal(settled.available, false);
  assert.equal(settled.detail, 'the agent command line "no-such-agent" was not found');
  const missing = (await callApi(board, '/api/settings')).json.agent;
  assert.equal(missing.available, false);
  assert.equal(missing.detail, 'the agent command line "no-such-agent" was not found');
  // The first handshake that fails states it as the command line did: perhaps nobody is logged in.
  board.agentUnavailable(new AgentError('the agent command line "codebuddy" ended with 1: Not logged in. Run `codebuddy` to sign in.', { code: 'E_HANDSHAKE' }));
  const failed = (await callApi(board, '/api/settings')).json.agent;
  assert.equal(failed.available, false);
  assert.equal(failed.reason, 'handshake');
  assert.match(failed.detail, /Not logged in\. Run `codebuddy` to sign in\./);
  assert.equal(failed.model, 'glm-5.4');
});

test('board 命令：the command prints the address of the board — with no token in it —, states whether the agent command line is there, runs until a stop signal and ends with 0; a start that fails after the board began to listen ends the board', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  // A stop signal ends the command once it runs — also when a check before it failed; a signal that no listener waits for does nothing.
  t.after(() => {
    process.emit('SIGTERM');
    made.remove();
  });
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  const out = collector();
  const running = board({ cwd: made.root, stdout: out, port: 0, agentCheck: async () => ({ available: false, version: null, reason: 'command', detail: 'the agent command line "no-such-agent" was not found' }) });
  // The command runs until a stop signal comes; the address and the word about the agent command line come first.
  await until(() => out.text.includes('agent 命令行：不可用——the agent command line "no-such-agent" was not found'), 'the command to state the agent command line');
  // The address carries no token, and the command says nothing of one.
  assert.match(out.text, /^看板：(http:\/\/localhost:\d+\/)\n工作区：[^\n]+\n只监听本机（127\.0\.0\.1:\d+）；按 Ctrl\+C 停止。\n/);
  assert.doesNotMatch(out.text, /token|令牌/);
  // The page opens at the address the command printed, as a browser opens it.
  const page = await new Promise((resolve, reject) => {
    request(/^看板：([^\n]+)\n/.exec(out.text)[1], (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject).end();
  });
  assert.equal(page.status, 200);
  assert.match(page.text, /<script type="module" src="\/app.js"><\/script>/);
  const tokenFile = join(made.root, '.asdm', 'workspace', '.data', 'board-token');
  // Nothing of a token is written while the board runs.
  assert.equal(existsSync(tokenFile), false);
  process.emit('SIGTERM');
  assert.equal(await running, 0);
  assert.equal(existsSync(tokenFile), false);
  assert.deepEqual([process.listenerCount('SIGINT'), process.listenerCount('SIGTERM'), process.listenerCount('SIGHUP')], [0, 0, 0]);
  // A start that fails after the board began to listen — here on its second line of output: the board ends, and the failure is the one that happened.
  const failing = { writes: 0, write: () => {
    failing.writes += 1;
    if (failing.writes === 2) throw new Error('the output could not be written');
    return true;
  } };
  await assert.rejects(board({ cwd: made.root, stdout: failing, port: 0, agentCheck: AGENT_OF_TESTS }), /the output could not be written/);
  assert.equal(failing.writes, 2);
  // A port that is taken is refused with a message that names it — and the first port after it that is free on this machine, with the command that starts the board on it.
  const other = openWorkspace({ cwd: made.root });
  const holder = await startBoard(other, { port: 0, agentCheck: AGENT_OF_TESTS });
  try {
    await assert.rejects(board({ cwd: made.root, stdout: { write: () => true }, port: holder.port, agentCheck: AGENT_OF_TESTS }), (error) => {
      assert.equal(error.exitCode, 1);
      const message = /^端口 \d+ 已被占用：这个工作区的看板可能已经在运行，先停掉它再启动；本机可用的端口有 (\d+)，确认后用 asdm-backlogs board --port \1 启动。$/.exec(error.message);
      assert.ok(message, error.message);
      assert.ok(Number(message[1]) > holder.port);
      return true;
    });
  } finally {
    await holder.close();
    other.close();
  }
});

// ---- The activity center: the sessions of the board and the entries in progress from outside the board

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `predicate` holds, for as long as `limit`; a wait that runs out fails the test. */
async function until(predicate, what, limit = 5000) {
  const end = Date.now() + limit;
  while (!predicate()) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

/** A hook of assessment that waits until the test lets it go with `release`; every call is listed with what it was given, and a call whose work is told to stop ends and waits no more. */
function gate() {
  const calls = [];
  const waiting = [];
  const hook = (session, context) => {
    calls.push({ session, context });
    return new Promise((resolve, reject) => {
      const entry = { session, resolve };
      context?.signal?.addEventListener('abort', () => {
        const index = waiting.indexOf(entry);
        if (index >= 0) waiting.splice(index, 1);
        reject(context.signal.reason ?? new Error('the work was told to stop'));
      });
      waiting.push(entry);
    });
  };
  hook.calls = calls;
  hook.release = (code, answer = { conclusion: 'execute' }) => {
    const index = code === undefined ? 0 : waiting.findIndex((entry) => entry.session.code === code);
    assert.ok(index >= 0, `no call waits for ${code}`);
    const [entry] = waiting.splice(index, 1);
    entry.resolve(answer);
  };
  return hook;
}

const post = (board, path, body, options = {}) => callApi(board, path, { method: 'POST', body, ...options });
const trigger = (board, body, options) => post(board, '/api/actions', body, options);

/** Waits until the channel told `count` changes of sessions, for as long as `limit`. */
async function sessionsTold(channel, count, limit = 3000) {
  const end = Date.now() + limit;
  while (channel.events.filter((event) => event === 'session').length < count) {
    if (Date.now() > end) return false;
    await sleep(10);
  }
  return true;
}

/** The day of a time in the timezone of this machine, written `YYYY-MM-DD`. */
function dayOf(value) {
  const date = new Date(value);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

test('活动中心：GET /api/sessions states the sessions in three groups with their counts, what needs a person, the concurrency and the days of the history', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, workspace } = await setup(t);
  const empty = (await callApi(board, '/api/sessions')).json;
  const today = dayOf(Date.now());
  assert.deepEqual([empty.groups, empty.counts, empty.attention, empty.concurrency, empty.date, empty.days, empty.limits], [{ queued: [], running: [], ended: [] }, { queued: 0, running: 0, ended: 0 }, 0, { evaluating: 0, confirming: 0, committing: 0, executing: 0 }, today, [], { evaluate: 3, run: 2, queue: 20 }]);
  // The board has not read the workspace yet: the tree registers the entries the sessions are to be about.
  assert.equal((await callApi(board, '/api/tree?full=1')).status, 200);
  // Sessions put into the store as a script does it: two that ended today, one that waits for a person, one that is being assessed, and one that ended on an earlier day.
  const now = Date.now();
  const minute = 60 * 1000;
  const at = (ms) => new Date(ms).toISOString();
  const entry = (code) => workspace.db.prepare('SELECT id FROM item WHERE code = ? AND deleted_at IS NULL').get(code).id;
  recordSession(workspace.db, { itemId: entry('TASK1.1'), action: 'complete', status: 'ended', startedAt: at(now - 2 * minute), endedAt: at(now - minute), batchId: 'b-1', detail: { outcome: 'success', stages: [{ stage: 'waiting', at: at(now - 2 * minute) }] } });
  recordSession(workspace.db, { itemId: entry('TASK1.2'), action: 'start', status: 'ended', startedAt: at(now - 2 * minute), endedAt: at(now - 30_000), detail: { outcome: 'rejected', conclusion: { conclusion: 'do_not_execute', reason: '上游未完成', suggestion: '先完成 TASK1.1' } } });
  recordSession(workspace.db, { itemId: entry('STEP1.1.1'), action: 'review', status: 'running', stage: 'evaluating', startedAt: at(now - 20_000), detail: {} });
  recordSession(workspace.db, { itemId: entry('STEP1.1.2'), action: 'analyze-dependencies', status: 'running', stage: 'confirming', batchId: 'b-1', startedAt: at(now - 20_000), detail: { conclusion: { proposal: [{ code: 'STEP1.1.1', status: 'done' }] } } });
  recordSession(workspace.db, { itemId: entry('STEP1.2.1'), action: 'review', status: 'ended', startedAt: at(now - 24 * 60 * minute - 10 * minute), endedAt: at(now - 24 * 60 * minute - 5 * minute), detail: { outcome: 'success' } });
  const { groups, counts, attention, concurrency, date, days } = (await callApi(board, '/api/sessions')).json;
  // Two sessions need a person whatever the day shown: the one that waits for a confirmation and the one that was refused.
  assert.deepEqual([counts, attention, concurrency, date], [{ queued: 0, running: 2, ended: 2 }, 2, { evaluating: 1, confirming: 1, committing: 0, executing: 0 }, today]);
  // The sessions that ended on an earlier day are not in the group of today; the day they ended is offered for the history, after today.
  const earlier = dayOf(now - 24 * 60 * minute - 5 * minute);
  assert.notEqual(earlier, today);
  assert.deepEqual(days, [today, earlier]);
  assert.deepEqual([groups.queued.length, groups.running.map((session) => [session.code, session.action, session.stage, session.attention, session.group]), groups.ended.map((session) => [session.code, session.outcome, session.batchId, session.attention])], [0, [['STEP1.1.1', 'review', 'evaluating', false, 'status'], ['STEP1.1.2', 'analyze-dependencies', 'confirming', true, 'proposal']], [['TASK1.1', 'success', 'b-1', false], ['TASK1.2', 'rejected', null, true]]]);
  const byDay = (await callApi(board, `/api/sessions?date=${earlier}`)).json;
  assert.deepEqual([byDay.date, byDay.counts, byDay.groups.ended.map((session) => [session.code, session.detail.stages.length])], [earlier, { queued: 0, running: 2, ended: 1 }, [['STEP1.2.1', 0]]]);
  // A session as the page sees it states its entry, its action, how it ended and its details.
  const [success] = groups.ended;
  assert.deepEqual(Object.keys(success).sort(), ['action', 'agentSessionId', 'attention', 'batchId', 'code', 'detail', 'endedAt', 'group', 'id', 'itemId', 'kind', 'outcome', 'stage', 'startedAt', 'status', 'usage']);
  // The usage of a session the fake agent answered: no turn was read, and the record of the conversation was not there to be read.
  assert.deepEqual([success.usage.turns.length, success.usage.failure !== null], [0, false]);
  assert.deepEqual([success.code, success.kind, success.action, success.group, success.status, success.stage, success.outcome, success.batchId, success.agentSessionId, success.detail.stages[0].stage, typeof success.startedAt, typeof success.endedAt], ['TASK1.1', 'task', 'complete', 'status', 'ended', null, 'success', 'b-1', null, 'waiting', 'string', 'string']);
  // A day that is not a day is not a well formed request.
  assert.equal((await callApi(board, '/api/sessions?date=yesterday')).status, 400);
  assert.equal((await callApi(board, '/api/sessions?date=2026-13-45')).status, 400);
});

test('动作：POST /api/actions starts a session for an entry, which runs to its end with the work the board was given; the page follows it with GET /api/sessions', { skip: NEEDS_SQLITE }, async (t) => {  const calls = [];
  const { board } = await setup(t, {
    sessionHooks: {
      evaluate: async (session) => (calls.push(['evaluate', session.code]), { conclusion: 'execute' }),
      commit: async (session) => (calls.push(['commit', session.code]), { written: [session.code] }),
      verify: async () => ({ ok: true }),
    },
  });
  const started = await trigger(board, { action: 'complete', code: 'TASK1.1', note: '请核对步骤', batch: 'b-1' });
  assert.equal(started.status, 200, started.text);
  assert.deepEqual([started.json.existing, started.json.session.status, started.json.session.stage, started.json.session.code, started.json.session.batchId, started.json.session.detail.request], [null, 'queued', 'waiting', 'TASK1.1', 'b-1', { action: 'complete', code: 'TASK1.1', note: '请核对步骤', reason: null, batch: 'b-1' }]);
  await until(() => calls.length === 2, 'the end of the session');
  const { counts, groups } = (await callApi(board, '/api/sessions')).json;
  assert.deepEqual([counts, groups.ended[0].outcome, groups.ended[0].detail.stages.map((stage) => stage.stage)], [{ queued: 0, running: 0, ended: 1 }, 'success', ['waiting', 'evaluating', 'committing', 'verifying']]);
  assert.deepEqual(calls, [['evaluate', 'TASK1.1'], ['commit', 'TASK1.1']]);
});

test('动作：a request that is not well formed ends with 400, one that names no entry with 404, one that finds the queue full with 409; a locked entry leads to the session that locks it', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { board, suite, read, feature } = await setup(t, { sessionHooks: { evaluate }, agent: { evalConcurrency: 1, queueLimit: 1 } });
  const before = pristine();
  // A Hotfix entry gives an entry that lies neither above nor under the tasks.
  writeHotfixRecord(join(suite, 'REQ001-Hotfix-demo.md'), LEGACY_HOTFIX);
  assert.equal((await callApi(board, '/api/tree?full=1')).status, 200);
  const first = (await trigger(board, { action: 'review', code: 'TASK1.1' })).json.session;
  await until(() => board.sessions.get(first.id).stage === 'evaluating', 'the assessment');
  const second = (await trigger(board, { action: 'review', code: 'TASK1.2' })).json.session;
  assert.equal(second.status, 'queued');
  // The queue holds one session, which is the limit: the next request is refused and nothing is recorded for it.
  const full = await trigger(board, { action: 'review', code: 'HOTFIX1' });
  assert.deepEqual([full.status, full.json.error], [409, '排队的会话已有 1 个，达到上限；先取消一些再触发']);
  assert.equal(board.sessions.open().length, 2);
  // A locked entry leads to the session that locks it: the same action on the same entry, another action, an entry under the session's entry, and the feature above it.
  for (const [body, existing, id] of [
    [{ action: 'review', code: 'TASK1.1' }, 'same', first.id],
    [{ action: 'pause', code: 'TASK1.1' }, 'self', first.id],
    [{ action: 'review', code: 'STEP1.1.1' }, 'ancestor', first.id],
    [{ action: 'complete', code: 'FT01' }, 'descendant', first.id],
    [{ action: 'review', code: 'STEP1.2.1' }, 'ancestor', second.id],
  ]) {
    const found = await trigger(board, body);
    assert.deepEqual([found.status, found.json.existing, found.json.session.id], [200, existing, id], `${body.action} ${body.code}`);
  }
  assert.equal(board.sessions.open().length, 2);
  // Not well formed: a request without an action or without a code, with an action that does not exist, with a field that is not text, or with a body that is not JSON.
  for (const body of [{}, { code: 'TASK1.1' }, { action: 'review' }, { action: 'fly', code: 'TASK1.1' }, { action: 'review', code: '   ' }, { action: 'review', code: 'REQ001' }, { action: 'review', code: 'TASK1.1', batch: 7 }, { action: 'block', code: 'TASK1.1' }]) {
    const refused = await trigger(board, body);
    assert.equal(refused.status, 400, JSON.stringify(body));
  }
  assert.equal((await post(board, '/api/actions', 'not json')).status, 400);
  // An entry that is not there.
  const missing = await trigger(board, { action: 'review', code: 'TASK9.9' });
  assert.deepEqual([missing.status, missing.json.error], [404, 'TASK9.9 is not in the index of the tracking store; run `asdm-backlogs sync` first']);
  // A write does not come from another site.
  assert.equal((await trigger(board, { action: 'review', code: 'HOTFIX1' }, { headers: { origin: 'http://evil.example' } })).status, 403);
  assert.equal(board.sessions.open().length, 2);
  // Nothing was written into the documents of the feature.
  assert.deepEqual([read(feature), read(taskDocument(suite, 'TASK1.1')), read(taskDocument(suite, 'TASK1.2'))], [before.FT01, before['TASK1.1'], before['TASK1.2']]);
  evaluate.release('TASK1.1', { conclusion: 'do_not_execute' });
  // The waiting session takes the place that came free.
  await until(() => board.sessions.get(second.id).stage === 'evaluating', 'the second assessment');
  evaluate.release('TASK1.2', { conclusion: 'do_not_execute' });
});

test('取消与确认：POST /api/sessions/cancel cancels one session or a batch, and POST /api/sessions/confirm answers a session that waits for a person', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const committed = [];
  const { board } = await setup(t, { sessionHooks: { evaluate, commit: async (session) => (committed.push(session.code), { written: [session.code] }), verify: async () => ({ ok: true }) } });
  const assessing = (await trigger(board, { action: 'review', code: 'TASK1.1' })).json.session;
  const waiting = (await trigger(board, { action: 'review', code: 'TASK1.2' })).json.session;
  await until(() => board.sessions.get(assessing.id).stage === 'evaluating' && board.sessions.get(waiting.id).stage === 'evaluating', 'two assessments');
  // One session is cancelled: it ends at once and its work is told to stop.
  const cancelled = await post(board, '/api/sessions/cancel', { id: waiting.id });
  assert.deepEqual([cancelled.status, cancelled.json.session.status, cancelled.json.session.outcome, evaluate.calls.find((call) => call.session.id === waiting.id).context.signal.aborted], [200, 'ended', 'cancelled', true]);
  // The entry is free again: a session of a batch is started on an entry under it.
  const batched = (await trigger(board, { action: 'review', code: 'STEP1.2.1', batch: 'b-9' })).json.session;
  assert.equal(batched.status, 'queued');
  await until(() => board.sessions.get(batched.id).stage === 'evaluating', 'the assessment of the batched session');
  const together = await post(board, '/api/sessions/cancel', { batch: 'b-9' });
  assert.deepEqual([together.status, together.json.cancelled.map((session) => session.id), together.json.kept, board.sessions.get(batched.id).outcome], [200, [batched.id], [], 'cancelled']);
  // What cannot be cancelled or answered: a session that ended, one that is not there, a request that names neither a session nor a batch, or both.
  assert.equal((await post(board, '/api/sessions/cancel', { id: waiting.id })).status, 409);
  assert.equal((await post(board, '/api/sessions/cancel', { id: 'no-such-session' })).status, 404);
  for (const body of [{}, { id: assessing.id, batch: 'b-9' }]) assert.equal((await post(board, '/api/sessions/cancel', body)).status, 400);
  // The assessment leaves the decision to a person: dropping ends the session as cancelled.
  evaluate.release('TASK1.1', { conclusion: 'needs_human', reason: 'STEP1.1.1 未勾选' });
  await until(() => board.sessions.get(assessing.id).stage === 'confirming', 'the confirmation');
  assert.equal((await callApi(board, '/api/sessions')).json.attention, 1);
  assert.equal((await post(board, '/api/sessions/confirm', { id: assessing.id, decision: 'later' })).status, 400);
  assert.equal((await post(board, '/api/sessions/confirm', { id: 'no-such-session', decision: 'execute' })).status, 404);
  const dropped = await post(board, '/api/sessions/confirm', { id: assessing.id, decision: 'drop' });
  assert.deepEqual([dropped.status, dropped.json.session.outcome, dropped.json.session.detail.decision.decision, committed], [200, 'cancelled', 'drop', []]);
  assert.equal((await post(board, '/api/sessions/confirm', { id: assessing.id, decision: 'execute' })).status, 409);
  // Confirmed, the session is carried out and verified.
  const pending = (await trigger(board, { action: 'review', code: 'STEP1.2.1' })).json.session;
  await until(() => board.sessions.get(pending.id).stage === 'evaluating', 'the assessment');
  assert.equal((await post(board, '/api/sessions/confirm', { id: pending.id, decision: 'execute' })).status, 409);
  evaluate.release('STEP1.2.1', { conclusion: 'execute', proposal: [{ code: 'STEP1.2.1', status: 'done' }, { code: 'STEP1.1.1', status: 'done' }] });
  await until(() => board.sessions.get(pending.id).stage === 'confirming', 'the confirmation of the proposal');
  assert.equal((await post(board, '/api/sessions/confirm', { id: pending.id, decision: 'execute', items: 'all' })).status, 400);
  const confirmed = await post(board, '/api/sessions/confirm', { id: pending.id, decision: 'execute', items: [0], reason: '第二项还不成立' });
  assert.deepEqual([confirmed.status, confirmed.json.session.stage, confirmed.json.session.detail.decision.items, confirmed.json.session.detail.decision.reason], [200, 'committing', [0], '第二项还不成立']);
  await until(() => board.sessions.get(pending.id).status === 'ended', 'the end of the confirmed session');
  assert.deepEqual([board.sessions.get(pending.id).outcome, committed], ['success', ['STEP1.2.1']]);
});

test('看板之外：GET /api/work, the tree and GET /api/outside state of every work session who works, where it came from, the session it belongs to and what happened to the entry last', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, root, suite } = await setup(t);
  // A Hotfix entry gives a third entry in progress.
  writeHotfixRecord(join(suite, 'REQ001-Hotfix-demo.md'), LEGACY_HOTFIX);
  assert.equal((await callApi(board, '/api/tree?full=1')).status, 200);
  // From the board: the work session came from the board.
  assert.equal((await setStatus(board, 'TASK1.1', 'doing')).status, 200);
  // From the command line, by the agent of an IDE that names its session; and by hand at the terminal, naming none.
  const outside = openWorkspace({ cwd: root });
  try {
    setStatusOf(outside, { code: 'TASK1.2', word: 'doing', sessionId: 'ide-session-1' });
  } finally {
    outside.close();
  }
  assert.equal((await call(root, ['work', 'start', 'HOTFIX1'])).code, 0);
  const workRead = await callApi(board, '/api/work');
  assert.equal(workRead.status, 200, workRead.text);
  const { work } = workRead.json;
  assert.deepEqual(
    work.map((session) => [session.code, session.actor, session.source, session.sessionId, session.overdue, typeof session.hours, typeof session.startedAt]),
    [['TASK1.1', 'human', 'board', null, false, 'number', 'string'], ['TASK1.2', 'agent', 'cli', 'ide-session-1', false, 'number', 'string'], ['HOTFIX1', 'agent', 'cli', null, false, 'number', 'string']],
  );
  // What happened to the entry last: the change of status for the tasks, the work session opened by hand for the Hotfix entry.
  assert.deepEqual(
    work.map((session) => [session.lastEvent.kind, session.lastEvent.toStatus, session.lastEvent.actor, session.lastEvent.source, session.lastEvent.sessionId, typeof session.lastEvent.at]),
    [['status', 'doing', 'human', 'board', null, 'string'], ['status', 'doing', 'agent', 'cli', 'ide-session-1', 'string'], ['work', null, 'agent', 'cli', null, 'string']],
  );
  // The tree states the same of an entry in progress, and no work session for the others.
  const tasks = (await callApi(board, '/api/tree?full=1')).json.requirements[0].features[0].tasks;
  assert.deepEqual(
    tasks.map((task) => [task.work.actor, task.work.source, task.work.sessionId, task.work.lastEvent.kind, task.work.startedAt === task.workStartedAt]),
    [['human', 'board', null, 'status', true], ['agent', 'cli', 'ide-session-1', 'status', true]],
  );
  assert.deepEqual([tasks[0].steps.map((step) => step.work), tasks[0].steps[0].workStartedAt], [[null, null], null]);
  // Outside the board: the entries in progress whose work session came from the command line, grouped by the session it names — the group that names none comes last.
  const { groups, count } = (await callApi(board, '/api/outside')).json;
  assert.deepEqual(
    [count, groups.map((group) => [group.sessionId, group.entries.map((entry) => [entry.code, entry.kind, entry.title, entry.actor, entry.source, entry.sessionId, entry.startedAt === work.find((session) => session.code === entry.code).startedAt, entry.lastEvent.kind])])],
    [2, [['ide-session-1', [['TASK1.2', 'task', '联调', 'agent', 'cli', 'ide-session-1', true, 'status']]], [null, [['HOTFIX1', 'hotfix', '看板的列太窄', 'agent', 'cli', null, true, 'work']]]]],
  );
  // An entry in progress from the board is not among them.
  assert.equal(groups.some((group) => group.entries.some((entry) => entry.code === 'TASK1.1')), false);
});

test('通道：the channel tells the page of every change of a session — when it is requested, when its stage changes and when it ends', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const { board } = await setup(t, { sessionHooks: { evaluate } });
  const channel = openEvents(board);
  t.after(channel.close);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(channel.events[0], 'ready');
  const told = () => channel.events.filter((event) => event === 'session').length;
  assert.equal(told(), 0);
  const { session } = (await trigger(board, { action: 'review', code: 'TASK1.1' })).json;
  // The request, then the assessment.
  assert.equal(await sessionsTold(channel, 2), true, 'the channel tells of the session');
  await post(board, '/api/sessions/cancel', { id: session.id });
  assert.equal(await sessionsTold(channel, 3), true, 'the channel tells of the end of the session');
  // The page reads the sessions anew: the one it was told of has ended.
  assert.deepEqual((await callApi(board, '/api/sessions')).json.counts, { queued: 0, running: 0, ended: 1 });
  assert.equal(evaluate.calls.length, 1);
});

test('看板重启：the sessions a stopped board left behind are recorded as interrupted when the board starts again, with the verification of their entries, and the entries can be triggered again', { skip: NEEDS_SQLITE }, async (t) => {
  const evaluate = gate();
  const held = await setup(t, { start: false, agent: { evalConcurrency: 1 } });
  const boards = [];
  t.after(async () => {
    for (const running of boards) await running.close();
  });
  const start = async () => {
    const running = await startBoard(held.workspace, { port: 0, openDocument: async () => true, agentCheck: AGENT_OF_TESTS, sessionHooks: { evaluate } });
    boards.push(running);
    return running;
  };
  const first = await start();
  const assessing = (await trigger(first, { action: 'review', code: 'TASK1.1' })).json.session;
  const waiting = (await trigger(first, { action: 'review', code: 'TASK1.2' })).json.session;
  await until(() => first.sessions.get(assessing.id).stage === 'evaluating', 'the assessment');
  assert.equal(first.sessions.get(waiting.id).status, 'queued');
  // The board stops while one session waits and one runs: both stay as they are.
  await first.close();
  assert.deepEqual(
    held.workspace.db.prepare('SELECT status, stage FROM session ORDER BY started_at, rowid').all().map((row) => ({ ...row })),
    [{ status: 'running', stage: 'evaluating' }, { status: 'queued', stage: 'waiting' }],
  );
  // The board starts again: both sessions ended as interrupted, with the stage they were in and the verification of their entries.
  const second = await start();
  const { counts, groups } = (await callApi(second, '/api/sessions')).json;
  assert.deepEqual(counts, { queued: 0, running: 0, ended: 2 });
  assert.deepEqual(
    groups.ended.map((session) => [session.id, session.outcome, session.attention, session.detail.interrupted.stage, session.detail.interrupted.verification.entry.consistent, session.detail.interrupted.verification.check.ok]),
    [[assessing.id, 'interrupted', false, 'evaluating', true, true], [waiting.id, 'interrupted', false, 'waiting', true, true]],
  );
  // The entries are free: a request starts a new session, which the board that started carries on.
  const again = await trigger(second, { action: 'review', code: 'TASK1.1' });
  assert.deepEqual([again.status, again.json.existing, again.json.session.id === assessing.id, again.json.session.status], [200, null, false, 'queued']);
  await until(() => second.sessions.get(again.json.session.id).stage === 'evaluating', 'the assessment of the new session');
  assert.equal(evaluate.calls.length, 2);
});

test('读取：GET /api/tree states the usage of every entry — its own and that of the entries under it, and for a requirement what counted for it alone — with the usage of the workspace, and GET /api/sessions the usage of every turn of a session or why it could not be read', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, workspace } = await setup(t);
  const { db } = workspace;
  // The entries are registered once the board kept the workspace in step.
  await callApi(board, '/api/tree?full=1');
  const entry = (code) => db.prepare('SELECT * FROM item WHERE code = ? AND deleted_at IS NULL').get(code);
  const [requirement, task, step] = ['REQ001', 'TASK1.1', 'STEP1.1.1'].map(entry);
  // A turn of a session the board started about TASK1.1 — not every call of it was read —, a turn of a conversation nobody started from the page that is attributed to a step of it, one counted for the requirement alone, and one counted for the workspace alone.
  const at = nowIso();
  const usage = (input, hit, output, ms) => ({ startedAt: at, endedAt: at, model: 'glm-5.4', modelCalls: 1, inputTokens: input, cacheHitTokens: hit, cacheMissTokens: input - hit, outputTokens: output, thinkingTokens: 10, credit: 1, modelMs: ms });
  recordSession(db, { id: 'sess-usage', itemId: task.id, action: 'execute', status: 'ended', agentSessionId: 'agent-usage', startedAt: at, endedAt: at, detail: { outcome: 'success' } });
  // A turn names the entry it counts for by the code of its requirement and its own code.
  writeTurn(db, { entry: task, sessionId: 'sess-usage', agentSessionId: 'agent-usage', requestId: 'turn-1', turn: 1, source: 'ui-agent', complete: false, ...usage(3000, 2000, 300, 180000) });
  writeTurn(db, { entry: step, agentSessionId: 'ide-1', requestId: 'turn-1', turn: 1, source: 'cli', ...usage(1000, 800, 100, 60000) });
  writeTurn(db, { entry: requirement, agentSessionId: 'ide-2', requestId: 'turn-1', turn: 1, source: 'cli', ...usage(500, 0, 50, 30000) });
  writeTurn(db, { agentSessionId: 'ide-3', requestId: 'turn-1', turn: 1, source: 'cli', ...usage(200, 200, 20, 10000) });
  const tree = (await callApi(board, '/api/tree?full=1')).json;
  const flat = new Map();
  for (const requirement of tree.requirements) {
    flat.set(requirement.code, requirement);
    for (const feature of requirement.features) for (const entry of [feature, ...feature.tasks.flatMap((task) => [task, ...task.steps])]) flat.set(entry.code, entry);
    for (const entry of requirement.hotfixes.flatMap((entry) => [entry, ...entry.steps])) flat.set(entry.code, entry);
  }
  const of = (code) => flat.get(code).usage;
  assert.deepEqual(of('STEP1.1.1'), { turns: 1, calls: 1, inputTokens: 1000, cacheHitTokens: 800, cacheMissTokens: 200, outputTokens: 100, thinkingTokens: 10, credit: 1, modelMs: 60000 });
  // A task states its own usage and that of its steps; a requirement what was attributed to no entry of it as well; the workspace what counted for no requirement as well.
  assert.deepEqual(of('TASK1.1'), { turns: 2, calls: 2, inputTokens: 4000, cacheHitTokens: 2800, cacheMissTokens: 1200, outputTokens: 400, thinkingTokens: 20, credit: 2, modelMs: 240000 });
  assert.deepEqual(of('FT01'), { turns: 2, calls: 2, inputTokens: 4000, cacheHitTokens: 2800, cacheMissTokens: 1200, outputTokens: 400, thinkingTokens: 20, credit: 2, modelMs: 240000 });
  assert.deepEqual(of('REQ001'), { turns: 3, calls: 3, inputTokens: 4500, cacheHitTokens: 2800, cacheMissTokens: 1700, outputTokens: 450, thinkingTokens: 30, credit: 3, modelMs: 270000 });
  assert.deepEqual(tree.usage, { turns: 4, calls: 4, inputTokens: 4700, cacheHitTokens: 3000, cacheMissTokens: 1700, outputTokens: 470, thinkingTokens: 40, credit: 4, modelMs: 280000 });
  assert.deepEqual(of('TASK1.2'), { turns: 0, calls: 0, inputTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0, outputTokens: 0, thinkingTokens: 0, credit: null, modelMs: 0 });
  // A session states the usage of each of its turns — as the board wrote them, with whether every call was read —, or why the usage of its conversation could not be read.
  const sessions = (await callApi(board, '/api/sessions')).json;
  const ended = sessions.groups.ended;
  const read = ended.find((session) => session.id === 'sess-usage');
  assert.deepEqual(read.usage, { turns: [{ turn: 1, startedAt: at, endedAt: at, model: 'glm-5.4', calls: 1, inputTokens: 3000, cacheHitTokens: 2000, cacheMissTokens: 1000, outputTokens: 300, thinkingTokens: 10, credit: 1, modelMs: 180000, complete: false }], failure: null });
  recordSession(db, { id: 'sess-unread', itemId: task.id, action: 'start', status: 'ended', agentSessionId: 'agent-unread', startedAt: at, endedAt: at, detail: { outcome: 'success' } });
  noteFailure(db, 'agent-unread', '/records/agent-unread.jsonl', 'there is no record file for the turn: /records/agent-unread.jsonl');
  const unread = (await callApi(board, '/api/sessions')).json.groups.ended.find((session) => session.id === 'sess-unread');
  assert.deepEqual(unread.usage, { turns: [], failure: 'there is no record file for the turn: /records/agent-unread.jsonl' });
});

test('同步：the board syncs the workspace before a read only when something changed since the last sync — a document, a file of the evidence, the ledger or the settings —; a read that follows another with nothing changed in between does not sync again, and a change is read at once', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, root, feature } = await setup(t);
  assert.equal((await callApi(board, '/api/tree?full=1')).status, 200);
  // Nothing changed since: the reads that follow do not sync again.
  const syncs = board.syncs();
  assert.equal((await callApi(board, '/api/tree?full=1')).status, 200);
  assert.equal((await callApi(board, '/api/properties?code=TASK1.1')).status, 200);
  assert.equal(board.syncs(), syncs);
  // A document changed by hand: the next read syncs and states the change.
  await new Promise((resolve) => setTimeout(resolve, 20));
  writeFileSync(feature, readFileSync(feature, 'utf8').replace(/^status: "[a-z]+"$/m, 'status: "done"'));
  const changed = await callApi(board, '/api/properties?code=FT01');
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.json.frontmatter.status, 'done');
  assert.equal(board.syncs(), syncs + 1);
  // A file of the evidence appeared: the next read syncs, and the file is linked to its task.
  const evidence = join(root, '.asdm', 'workspace', 'backlogs', 'REQ001', 'FT01', 'artifacts', 'TASK1.1', 'TASK1.1-new.txt');
  mkdirSync(join(evidence, '..'), { recursive: true });
  writeFileSync(evidence, 'new\n');
  const tree = await callApi(board, '/api/tree?full=1');
  assert.equal(tree.status, 200, tree.text);
  const requirement = tree.json.requirements.find((entry) => entry.code === 'REQ001');
  const task = requirement.features.flatMap((entry) => entry.tasks).find((entry) => entry.code === 'TASK1.1');
  assert.equal(task.files.some((file) => file.path.endsWith('TASK1.1-new.txt')), true, JSON.stringify(task.files));
});

test('请求：a step is set in progress through the status interface — the character in the brackets of its line changes and the task that holds it comes into progress', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, suite } = await setup(t);
  const answer = await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'STEP1.1.1', status: 'doing' } });
  assert.equal(answer.status, 200);
  const document = readFileSync(taskDocument(suite, 'TASK1.1'), 'utf8');
  assert.match(document, /^- \[>\] \*\*STEP1\.1\.1\*\*/m);
  assert.match(document, /^status: "doing"$/m);
});

test('读取：an entry with a sub-status comes with the word of its status followed by the sub-status, and with the sub-statuses defined under its status', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, root } = await setup(t);
  assert.equal((await call(root, ['vocab', 'add', 'task.todo', 'planning', '--zh', '规划中', '--en', 'Planning'])).code, 0);
  const set = await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'TASK1.1', status: 'planning' } });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  const tree = await callApi(board, '/api/tree?full=1');
  const task = tree.json.requirements[0].features[0].tasks.find((entry) => entry.code === 'TASK1.1');
  assert.deepEqual([task.status, task.substatus, task.word], ['todo', 'planning', '待开始 · 规划中']);
  assert.deepEqual(task.substatuses, [{ code: 'planning', text: '规划中' }]);
  assert.deepEqual(task.substatusTexts, { 'zh-CN': '规划中', 'en-US': 'Planning' });
  const properties = await callApi(board, '/api/properties?req=REQ001&code=TASK1.1');
  assert.equal(properties.json.statusText, '⬜ 待开始 · 规划中');
});

test('写入：a requirement takes a status through the status interface — the frontmatter of its Plan —, and a sub-status with the word that names it', { skip: NEEDS_SQLITE }, async (t) => {
  const { board, root } = await setup(t);
  const started = await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'REQ001', status: 'doing' } });
  assert.equal(started.status, 200, JSON.stringify(started.json));
  const plan = () => readFileSync(join(root, '.asdm', 'workspace', 'backlogs', 'REQ001', 'REQ001-Plan-demo.md'), 'utf8');
  assert.match(plan(), /^status: "doing"$/m);
  assert.equal((await call(root, ['vocab', 'add', 'req.doing', 'fixing', '--zh', '修复中', '--en', 'Fixing'])).code, 0);
  const set = await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'REQ001', status: 'fixing' } });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.match(plan(), /^status: "doing"\nsubstatus: "fixing"$/m);
  const properties = await callApi(board, '/api/properties?req=REQ001&code=REQ001');
  assert.equal(properties.json.statusText, '🔶 进行中 · 修复中');
  assert.deepEqual(properties.json.substatus, 'fixing');
  // A word that is no status and no sub-status is still refused.
  assert.equal((await callApi(board, '/api/status', { method: 'POST', body: { req: 'REQ001', code: 'REQ001', status: 'paused' } })).status, 400);
});

test('写入：POST /api/plan-order keeps the order of the plans of a status as the board dragged them, and the plans are listed in that order — every plan of the status has to be named, and no other (Plan decision 111)', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, board } = await setup(t);
  const made = [];
  for (const name of ['迭代甲', '迭代乙', '迭代丙']) {
    const result = await post(board, '/api/backlogs', { name, status: 'planning' });
    assert.equal(result.status, 200, result.text);
    made.push(result.json.plan?.id ?? result.json.id ?? result.json.backlog?.id);
  }
  assert.ok(made.every((id) => typeof id === 'string'), JSON.stringify(made));
  const names = async () => (await callApi(board, '/api/backlogs')).json.backlogs.map((plan) => plan.name);
  // Made in their turn, the plans stand in the order they were created.
  assert.deepEqual(await names(), ['迭代甲', '迭代乙', '迭代丙']);
  // A plan dragged below the last one of its group: the order is kept for the status, and the plans are listed in it.
  const [first, second, third] = made;
  const reordered = await post(board, '/api/plan-order', { status: 'planning', ids: [second, third, first] });
  assert.equal(reordered.status, 200, reordered.text);
  assert.deepEqual([reordered.json.order, await names()], [[second, third, first], ['迭代乙', '迭代丙', '迭代甲']]);
  // The order is kept in the store: a board started again lists the plans the same way.
  const { planOrder } = await import('../scripts/lib/backlogs.mjs');
  const db = openDatabase(join(root, '.asdm', 'workspace', '.data', 'backlogs.db'), { readOnly: true });
  t.after(() => db.close());
  assert.deepEqual(planOrder(db, 'planning'), [second, third, first]);
  assert.equal(planOrder(db, 'active'), null);
  // Every plan of the status has to be named once, and no plan of another status.
  const short = await post(board, '/api/plan-order', { status: 'planning', ids: [first, second] });
  assert.equal(short.status, 400, short.text);
  const twice = await post(board, '/api/plan-order', { status: 'planning', ids: [first, first, second] });
  assert.equal(twice.status, 400, twice.text);
  const other = await post(board, '/api/plan-order', { status: 'active', ids: [first, second, third] });
  assert.equal(other.status, 400, other.text);
  const badStatus = await post(board, '/api/plan-order', { status: 'done', ids: [] });
  assert.equal(badStatus.status, 400, badStatus.text);
  assert.deepEqual(await names(), ['迭代乙', '迭代丙', '迭代甲']);
  // A plan made since the order was kept follows the named ones; a plan of another status is not moved.
  const late = await post(board, '/api/backlogs', { name: '迭代丁', status: 'planning' });
  const later = await post(board, '/api/backlogs', { name: '迭代戊', status: 'active' });
  assert.equal(late.status, 200, late.text);
  assert.equal(later.status, 200, later.text);
  const listed = (await callApi(board, '/api/backlogs')).json.backlogs;
  assert.deepEqual(listed.filter((plan) => plan.status === 'planning').map((plan) => plan.name), ['迭代乙', '迭代丙', '迭代甲', '迭代丁']);
  // A plan dragged into another group stands at the end of that group's order.
  const moved = await post(board, '/api/backlog', { id: made[1], status: 'active' });
  assert.equal(moved.status, 200, moved.text);
  const active = (await callApi(board, '/api/backlogs')).json.backlogs.filter((plan) => plan.status === 'active').map((plan) => plan.name);
  assert.deepEqual(active.slice(-1), ['迭代乙']);
});
