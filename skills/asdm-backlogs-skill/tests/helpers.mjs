// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Shared helpers of the tests: whether node:sqlite is available, records for a store, a workspace in a temporary directory and a call of the command line.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../scripts/asdm-backlogs.mjs';
import { updateDocument } from '../scripts/lib/frontmatter.mjs';
import { planRevisionOf } from '../scripts/lib/revision.mjs';
import { insertRow, newGuid, nowIso, openDatabase } from '../scripts/lib/schema.mjs';

// The tests declare no identity of their own: what the session that runs them states about itself — an agent, a person, the session of an IDE — is left out, so that a command run in the process of a test sees the same as one run by the helper below.
for (const name of ['ASDM_ACTOR', 'ASDM_AGENT', 'ASDM_USER', 'ASDM_SOURCE', 'CODEBUDDY_SESSION_ID']) delete process.env[name];

/** Whether the Node.js that runs the tests ships `node:sqlite`. */
export const hasSqlite = await import('node:sqlite').then(() => true, () => false);

/** The option that skips a test when `node:sqlite` is missing (Node.js 20). */
export const NEEDS_SQLITE = hasSqlite ? false : 'node:sqlite is not available in this Node.js';

/** A tracking store in memory. */
export function openStore() {
  return openDatabase(':memory:');
}

/** Adds an item of any level and returns its row; a requirement is its own root. */
export function addItem(db, { kind = 'req', code, id = newGuid(), rootId = null, parentId = null, path = '.', status = 'todo', ...rest } = {}) {
  return insertRow(db, 'item', {
    id,
    kind,
    parent_id: parentId,
    root_id: kind === 'req' ? id : rootId,
    // Every entry of the index names its requirement; a child takes the code of the requirement it was added to.
    req_code: kind === 'req' ? code : db.prepare('SELECT code FROM item WHERE id = ?').get(rootId)?.code ?? null,
    code,
    path,
    seq: 1,
    status,
    ...rest,
  });
}

/** Adds a backlog, which is one plan, and returns its row. */
export function addBacklog(db, { id = newGuid(), name, status = 'planning', ...rest } = {}) {
  return insertRow(db, 'backlog', { id, name, status, ...rest });
}

/** Puts a requirement into a backlog and returns the record of the relationship. */
export function assign(db, backlogId, itemId, { id = newGuid(), addedAt = nowIso(), removedAt = null } = {}) {
  return insertRow(db, 'backlog_item', { id, backlog_id: backlogId, item_id: itemId, added_at: addedAt, removed_at: removedAt });
}

/** Links two items and returns the row of the link. */
export function link(db, fromId, toId, { type = 'depends_on' } = {}) {
  return insertRow(db, 'link', { from_id: fromId, to_id: toId, type });
}

/**
 * A minimal workspace in a temporary directory: the management area `.asdm`
 * and nothing else. Returns its root directory and a function that removes it.
 */
export function makeWorkspace() {
  const root = mkdtempSync(join(tmpdir(), 'asdm-backlogs-'));
  mkdirSync(join(root, '.asdm'));
  return { root, remove: () => rmSync(root, { recursive: true, force: true }) };
}

/** A stream that collects what is written to it. */
export function collector() {
  const chunks = [];
  return {
    write(chunk) {
      chunks.push(String(chunk));
      return true;
    },
    get text() {
      return chunks.join('');
    },
  };
}

/** The check of the agent command line a board of the tests starts with: a command line that is there, without running any command line for it. */
export const AGENT_OF_TESTS = async () => ({ available: true, version: 'test-agent 0', reason: null, detail: null });

/**
 * Runs the command line in the directory `cwd` and returns its exit code
 * with the output; `stdin` replaces the standard input.
 */
export async function call(cwd, argv, { stdin, env = process.env } = {}) {
  const stdout = collector();
  const stderr = collector();
  const code = await run(argv, { cwd, stdin, stdout, stderr, env });
  return { code, stdout: stdout.text, stderr: stderr.text };
}

/** A temporary directory without a workspace; returns it and a function that removes it. */
export function makeBareDirectory() {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-bare-'));
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A feature document of REQ001 written by hand: two tasks of two steps, all not started. */
/** A feature document as the earlier layout wrote it; `writeFeatureDoc` turns it into the documents of the new layout. */
export const LEGACY_FEATURE = `# REQ001 特性 1：登录

> **状态：⏳ 待开始**

### TASK1.1: 建页

**状态：⬜ 待开始**

- [ ] **STEP1.1.1**（静态·准备）：准备。
- [ ] **STEP1.1.2**（静态·检查）：检查。

### TASK1.2: 联调

**状态：⬜ 待开始**

- [ ] **STEP1.2.1**（静态·联调）：联调。
- [ ] **STEP1.2.2**（静态·验收）：验收。
`;

/** A Hotfix record of REQ001 written by hand: one entry that states all six sections and two verification steps. */
/** A Hotfix record as the earlier layout wrote it; `writeHotfixRecord` turns it into the documents of the new layout. */
export const LEGACY_HOTFIX = `# REQ001 Hotfix 记录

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
- [ ] **HOTFIX1.2**（静态·样式）：样式文件里有列宽。

### 与特性的关系

特性 4 的看板。
`;

// The sample suites of the new layout in the repository, by the working language.
const SAMPLES = { 'zh-CN': 'fixtures/suite-zh/REQ001', 'en-US': 'fixtures/suite-en/REQ001' };

/**
 * A workspace in a temporary directory, initialized in the working language
 * `lang`, with a copy of the sample requirement REQ001 of the new layout — a
 * Plan, a Solution, a reference document, the feature FT01 with its overview
 * and its two tasks, a Hotfix entry and a decision — after a run of sync.
 * Returns its root, the paths of its documents and store, a way to run the
 * command line there, and ways to read the store; the directory goes away
 * when the test ends. `file(...)` names a document of the suite by its parts
 * below the directory of the requirement.
 */
export async function makeSuite(t, { lang = 'zh-CN' } = {}) {
  const made = makeWorkspace();
  t.after(made.remove);
  const run = (argv) => call(made.root, argv);
  assert.equal((await run(['init', '--lang', lang])).code, 0);
  const suite = join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  cpSync(fileURLToPath(new URL(`./${SAMPLES[lang]}/`, import.meta.url)), suite, { recursive: true });
  // The sample states the confirmation of a person; the fingerprint of the plan content is written with it, as `review passed` does, so that the execution gate lets the entries start.
  const file = (...parts) => join(suite, ...parts);
  for (const parts of [['REQ001-Plan-demo.md'], ['FT01', 'REQ001-FT01-login.md'], ['FT01', 'TASK1.1-build-page.md'], ['FT01', 'TASK1.2-integrate.md'], ['hotfix', 'HOTFIX1-narrow-columns.md']]) {
    const path = join(suite, ...parts);
    writeFileSync(path, updateDocument(readFileSync(path, 'utf8'), (data) => ({ ...data, reviewed_by: 'user', decision: data.decision ?? 'DECISION1' })));
    const confirmed = readFileSync(path, 'utf8');
    const { planRevisionOf } = await import('../scripts/lib/revision.mjs');
    writeFileSync(path, updateDocument(confirmed, { reviewed_revision: planRevisionOf(confirmed) }));
  }
  const data = join(made.root, '.asdm', 'workspace', '.data');
  const store = join(data, 'backlogs.db');
  const ledger = join(data, 'backlogs.jsonl');
  const read = (path) => readFileSync(path, 'utf8');
  const query = (fn) => {
    const db = openDatabase(store, { readOnly: true });
    try {
      return fn(db);
    } finally {
      db.close();
    }
  };
  assert.equal((await run(['sync'])).code, 0);
  return {
    root: made.root,
    suite,
    file,
    /** The documents of the sample: the Plan, the overview of the feature, the two tasks and the Hotfix entry. */
    plan: file('REQ001-Plan-demo.md'),
    feature: file('FT01', 'REQ001-FT01-login.md'),
    task1: file('FT01', 'TASK1.1-build-page.md'),
    task2: file('FT01', 'TASK1.2-integrate.md'),
    hotfix: file('hotfix', 'HOTFIX1-narrow-columns.md'),
    store,
    ledger,
    run,
    read,
    /** The entry `code` names as the store holds it. */
    item: (code) => query((db) => db.prepare('SELECT * FROM item WHERE code = ? AND deleted_at IS NULL').get(code)),
    /** Every row of a table. */
    rows: (table) => query((db) => db.prepare(`SELECT * FROM ${table}`).all()),
    query,
  };
}


// ─── From the earlier layout to the layout of feature 4G ───
// The tests keep their sample documents written the old way — a feature
// document with its tasks, one Hotfix record — because their assertions are
// phrased against those texts. The two helpers below write the same entries
// as the documents of the new layout: the overview of the feature, one
// document per task, one document per Hotfix entry. Every document is
// confirmed by a person with the fingerprint of its plan content, so that
// the execution gate of Plan decision 69 lets the tests start and tick
// entries.

const CATEGORIES = { 静态: 'static', 编译门槛: 'build', 运行时: 'process', 进程: 'process', 界面: 'ui', 生产: 'production' };
const STATUS_WORDS = { 待开始: 'todo', 待执行: 'todo', 进行中: 'doing', 执行中: 'doing', 已完成: 'done', 阻塞: 'blocked', 已取消: 'cancelled', 待排查: 'todo', 修复中: 'doing', 已落位: 'done' };
const PARTS = { 验证动作: 'verify', 期望输出: 'expect', 实测记录: 'record' };

/** The status a status line of the old layout states, by its word. */
const statusWord = (words) => STATUS_WORDS[Object.keys(STATUS_WORDS).find((word) => words.includes(word))] ?? 'todo';

/** A document of a sample: its frontmatter — confirmed by a person, with the fingerprint of the plan content — and its body. `fields` are lines of the frontmatter after the title. */
function document(status, fields, body) {
  // The fields in the order of the data dictionary: the identity, the status and the review, then the rest.
  const identity = fields.filter((line) => /^(kind|code|title):/.test(line));
  const rest = fields.filter((line) => !/^(kind|code|title):/.test(line));
  const review = [`status: "${status}"`, 'review: "confirmed"', 'reviewed_at: "2026-12-19T10:00:00.000Z"', 'reviewed_by: "user"', 'decision: "DECISION1"'];
  const text = (revision) => `${['---', 'schema: 1', ...identity, ...review, 'reviewed_commit: "0000000"', `reviewed_revision: "${revision}"`, ...rest].join('\n')}\n---\n\n${body}`;
  // The fingerprint is that of the plan content, worked out as `review passed` works it out; the fields of the execution are left out of it, so the placeholder does not count.
  return text(planRevisionOf(text('0'.repeat(64))));
}

function slug(title) {
  return { 建页: 'build-page', 联调: 'integrate', '看板的列太窄': 'narrow-columns' }[title] ?? `task-${title.length}`;
}

/** The steps of a task or of a Hotfix entry of the old layout, in the codes of the new layout. */
function stepsOf(body, hotfix) {
  const lines = [];
  for (const line of body.split('\n')) {
    const step = hotfix ? /^- \[([ x])\] \*\*(HOTFIX\d+\.\d+)\*\*（[^）]+）：(.*)$/.exec(line) : /^- \[([ x])\] \*\*(STEP[\d.]+)\*\*（([^·）]+)·?([^）]*)）：(.*)$/.exec(line);
    if (step) {
      lines.push(hotfix ? `- [${step[1]}] **${step[2]}**：${step[3]}` : `- [${step[1]}] **${step[2]}** (${CATEGORIES[step[3].trim()] ?? 'static'} · ${step[4].trim() || '步骤'})：${step[5]}`);
      // A verification step of the old layout states what tells that it passed in its description alone; the new layout wants it as the expected output.
      if (hotfix) lines.push(`  - expect: ${step[3]}`);
      continue;
    }
    const part = /^  - (验证动作|期望输出|实测记录)：(.*)$/.exec(line);
    if (part) lines.push(`  - ${PARTS[part[1]]}: ${part[2]}`);
    else if (line.trim() !== '' && !/^\*\*状态/.test(line)) lines.push(line);
  }
  return lines.join('\n');
}

/**
 * Writes the documents of the new layout for a feature document of the old
 * layout: `featurePath` names the old document below the directory of the
 * requirement and `text` holds it. The overview of the feature goes to
 * `FT01/REQ001-FT01-login.md`, every task to a document of its own with its
 * steps. Returns the path of the overview.
 */
export function writeFeatureDoc(featurePath, text) {
  // The old document lay in the directory of the requirement; the overview of the new layout lies in the directory of the feature — both are accepted.
  const holder = dirname(featurePath);
  const suite = /\/FT\d{2}[A-Z]?$/.test(holder) ? dirname(holder) : holder;
  const req = /(REQ\d{3})/.exec(suite)?.[1] ?? 'REQ001';
  const head = /^# (REQ\d{3}) 特性 (\d+)([A-Z]?)：(.+)$/m.exec(text);
  const ft = `FT${head === null ? '01' : head[2].padStart(2, '0')}${head?.[3] ?? ''}`;
  const title = head?.[4] ?? '登录';
  const featureStatus = statusWord(/> \*\*状态：([^*]*)\*\*/.exec(text)?.[1] ?? '');
  // What the old document stated above its tasks — the sections a feature overview holds — goes into the overview, apart from its line of dependencies, which the frontmatter states now.
  const above = (text.search(/^### TASK/m) === -1 ? text : text.slice(0, text.search(/^### TASK/m))).split('\n').filter((line) => !/^# |^> \*\*状态|^> \*\*前置依赖/.test(line)).join('\n').trim();
  const dir = join(suite, ft);
  mkdirSync(dir, { recursive: true });
  const overview = join(dir, `${req}-${ft}-${basename(featurePath).match(/-FT\d{2}[A-Z]?-(.+)\.md$/)?.[1] ?? 'feature'}.md`);
  // The feature states the date of its verification before the implementation, so that `check` does not point out a feature that is being executed without it.
  writeFileSync(overview, document(featureStatus, ['kind: "feature"', `code: "${ft}"`, `title: "${title}"`, 'verified_at: "2026-12-18"', 'depends_on: []', 'owner: "Lei Xu"', 'assignee: "agent"', 'estimate_agent_hours: 0', 'estimate_human_hours: 0', 'baseline:', '  repo: "asdm-skills"', '  ref: "main"', 'branch: "feat/login"'], `# ${req} 特性 ${head?.[2] ?? '1'}${head?.[3] ?? ''}：${title}\n\n${above ? `${above}\n\n` : ''}## 方案概要\n\n${title}\n`));
  const tasks = [...text.matchAll(/^### (TASK\d+[A-Z]?\.\d+[A-Z]?): (.+)\n\n\*\*状态：([^*]*)\*\*\n([\s\S]*?)(?=^### |^## |$(?![\r\n]))/gm)];
  for (const [, taskCode, taskTitle, status, body] of tasks) writeFileSync(join(dir, `${taskCode}-${slug(taskTitle)}.md`), document(statusWord(status), ['kind: "task"', `code: "${taskCode}"`, `title: "${taskTitle}"`, `feature: "${ft}"`, 'depends_on: []', 'owner: "Lei Xu"', 'assignee: "agent"', 'estimate_agent_hours: 0', 'estimate_human_hours: 0'], `# ${taskCode}: ${taskTitle}\n\n#### 执行和验收步骤\n\n${stepsOf(body, false)}\n`));
  return overview;
}

/**
 * Writes the documents of the new layout for a Hotfix record of the old
 * layout: every entry under its level-two heading becomes a document under
 * `hotfix/` named after its code. Returns the path of the first entry.
 */
export function writeHotfixRecord(recordPath, text) {
  const suite = dirname(recordPath);
  const dir = join(suite, 'hotfix');
  mkdirSync(dir, { recursive: true });
  const entries = [...text.matchAll(/^## (HOTFIX\d+)：(.+?)（(\d{4}-\d{2}-\d{2}) 立档 · ([^）]+)）\n\n\*\*日期\*\*：[^\n]*\*\*状态\*\*：([^\n]*)\n([\s\S]*?)(?=^## |$(?![\r\n]))/gm)];
  let first = null;
  for (const [, code, title, date, , status, body] of entries) {
    const path = join(dir, `${code}-${slug(title)}.md`);
    writeFileSync(path, document(statusWord(status), ['kind: "hotfix"', `code: "${code}"`, `title: "${title}"`, 'relates_to:', '  - "FT01"', 'owner: "Lei Xu"', `date: "${date}"`, 'found_in: "execution"', 'reported_by: "agent"'], `# ${code}：${title}\n\n${stepsOf(body, true).trim()}\n`));
    first ??= path;
  }
  return first;
}

/**
 * Writes the fingerprint of the plan content of the documents of the entries
 * a code names, as `review passed` does when a person confirms them — for a
 * test that changed the plan content of a confirmed document (a dependency,
 * a description) and goes on to start or tick the entry.
 */
export async function reconfirm(suite, req, ...codes) {
  if (!/^REQ\d{3}$/.test(req)) {
    codes.unshift(req);
    req = undefined;
  }
  const { planRevisionOf } = await import('../scripts/lib/revision.mjs');
  const db = openDatabase(suite.store, { readOnly: true });
  let paths;
  try {
    paths = codes.map((code) => db.prepare('SELECT path FROM item WHERE code = ? AND (? IS NULL OR req_code = ?)').get(code, req ?? null, req ?? null)?.path).filter((path) => typeof path === 'string' && path.endsWith('.md'));
  } finally {
    db.close();
  }
  for (const path of paths) {
    const file = join(suite.root, path);
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, updateDocument(text, { reviewed_revision: planRevisionOf(text) }));
  }
  return paths.length;
}
