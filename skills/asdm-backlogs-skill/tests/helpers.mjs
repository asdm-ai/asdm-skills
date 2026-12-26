// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Shared helpers of the tests: whether node:sqlite is available, records for a store, a workspace in a temporary directory and a call of the command line.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../scripts/asdm-backlogs.mjs';
import { insertRow, newGuid, nowIso, openDatabase } from '../scripts/lib/schema.mjs';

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
    doc_status: null,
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
export const FEATURE_DOC = `# REQ001 特性 1：登录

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
export const HOTFIX_RECORD = `# REQ001 Hotfix 记录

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
  const file = (...parts) => join(suite, ...parts);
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

