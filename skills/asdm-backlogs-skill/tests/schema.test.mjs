// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { changeRow, getMeta, getRow, insertRow, listRows, LOCAL_TABLES, newGuid, nowIso, openDatabase, readMeta, RECORD_TABLES, setMeta, TABLES, transaction } from '../scripts/lib/schema.mjs';
import { addBacklog, addItem, assign, link, NEEDS_SQLITE, openStore } from './helpers.mjs';

// The indexes of the store, by name.
const INDEXES = ['backlog_item_item', 'backlog_item_open', 'event_at', 'event_item', 'item_child_code', 'item_file_live', 'item_file_path', 'item_parent', 'item_req_code', 'item_root', 'link_to', 'session_batch', 'session_item', 'session_open', 'usage_item', 'usage_root', 'usage_turn', 'work_log_item', 'work_log_open'];

const indexesOf = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name").all().map((row) => row.name);

test('the tables and their indexes are created', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((row) => row.name);
  assert.deepEqual(tables, [...TABLES].sort());
  assert.deepEqual([...TABLES].sort(), ['backlog', 'backlog_item', 'event', 'item', 'item_file', 'link', 'meta', 'session', 'usage', 'usage_progress', 'work_log']);
  assert.equal(TABLES.length, 11);
  // The tables whose records carry a revision number travel with the ledger; the sessions the board starts and the reading progress of the usage carry none.
  assert.equal(RECORD_TABLES.length + LOCAL_TABLES.length + 1, TABLES.length);
  assert.deepEqual(LOCAL_TABLES, ['session', 'usage_progress']);
  assert.deepEqual(indexesOf(db), INDEXES);
  assert.equal(readMeta(db).schema_version, '5');
});

test('a duplicate requirement code is rejected', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  addItem(db, { code: 'REQ001' });
  assert.throws(() => addItem(db, { code: 'REQ001' }), /UNIQUE constraint failed: item\.code/);
  addItem(db, { code: 'REQ002' });
});

test('a duplicate feature code inside one requirement is rejected', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const first = addItem(db, { code: 'REQ001' });
  const second = addItem(db, { code: 'REQ002' });
  addItem(db, { kind: 'ft', code: 'FT01', rootId: first.id, parentId: first.id });
  assert.throws(() => addItem(db, { kind: 'ft', code: 'FT01', rootId: first.id, parentId: first.id }), /UNIQUE constraint failed: item\.root_id, item\.code/);
  // The same code is free inside another requirement.
  addItem(db, { kind: 'ft', code: 'FT01', rootId: second.id, parentId: second.id });
});

test('a requirement has at most one open record in one backlog', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const req = addItem(db, { code: 'REQ001' });
  const backlog = addBacklog(db, { name: 'Sprint 1' });
  const record = assign(db, backlog.id, req.id);
  assert.throws(() => assign(db, backlog.id, req.id), /UNIQUE constraint failed: backlog_item\.backlog_id, backlog_item\.item_id/);
  // Once the old record is removed, the requirement may enter the backlog again.
  changeRow(db, 'backlog_item', record.id, { removed_at: '2026-12-31T00:00:00.000Z' });
  assign(db, backlog.id, req.id);
});

test('a soft-deleted record frees its code', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const req = addItem(db, { code: 'REQ001' });
  const removed = changeRow(db, 'item', req.id, { deleted_at: '2026-12-31T00:00:00.000Z' });
  assert.equal(removed.rev, 2);
  addItem(db, { code: 'REQ001' });
});

test('a change bumps the revision and writes the update time', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const req = addItem(db, { code: 'REQ001' });
  assert.equal(req.rev, 1);
  assert.equal(req.created_at, req.updated_at);
  const before = new Date(req.updated_at).getTime();
  const changed = changeRow(db, 'item', req.id, { status: 'doing' });
  assert.equal(changed.rev, 2);
  assert.equal(changed.status, 'doing');
  assert.ok(new Date(changed.updated_at).getTime() >= before);
  assert.equal(changed.created_at, req.created_at);
});

test('meta values are written, replaced and read back', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  setMeta(db, 'lang', 'zh-CN');
  setMeta(db, 'mode', 'personal');
  setMeta(db, 'lang', 'en-US');
  assert.deepEqual(readMeta(db), { lang: 'en-US', mode: 'personal', schema_version: '5' });
});

test('an unknown kind, status, type or link type is rejected', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const req = addItem(db, { code: 'REQ001' });
  assert.throws(() => addItem(db, { kind: 'epic', code: 'EPIC1', rootId: req.id }), /CHECK constraint failed/);
  assert.throws(() => addItem(db, { code: 'REQ002', status: 'open' }), /CHECK constraint failed/);
  assert.throws(() => addItem(db, { code: 'REQ003', doc_status: 'open' }), /CHECK constraint failed/);
  // A plan has no kind any more: naming one is refused as a column the table does not have.
  assert.throws(() => addBacklog(db, { name: 'Sprint 1', kind: 'milestone' }), /backlog has no column kind/);
  assert.throws(() => addBacklog(db, { name: 'Sprint 2', status: 'open' }), /CHECK constraint failed/);
  assert.throws(() => link(db, req.id, req.id, { type: 'blocks' }), /CHECK constraint failed/);
  assert.throws(() => addItem(db, { code: 'REQ004', rev: 0 }), /CHECK constraint failed/);
});

test('a record cannot name a parent that does not exist', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const req = addItem(db, { code: 'REQ001' });
  assert.throws(() => addItem(db, { kind: 'task', code: 'TASK1.1', rootId: req.id, parentId: newGuid() }), /FOREIGN KEY constraint failed/);
});

test('a failed transaction is rolled back', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  assert.throws(() => transaction(db, () => {
    addItem(db, { code: 'REQ001' });
    throw new Error('stop');
  }), /stop/);
  assert.equal(listRows(db, 'item').length, 0);
  assert.equal(transaction(db, () => transaction(db, () => 'joined')), 'joined');
});

test('a store in a file is created with its directory', { skip: NEEDS_SQLITE }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-'));
  let store;
  try {
    const file = join(dir, 'data', 'backlogs.db');
    store = openDatabase(file);
    setMeta(store, 'lang', 'zh-CN');
    store.close();
    store = openDatabase(file);
    assert.equal(readMeta(store).lang, 'zh-CN');
  } finally {
    // Windows cannot remove a file while a store holds it open.
    store?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('版本 2：a new store is of version 2 and holds a Hotfix entry with its verification steps', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  assert.equal(getMeta(db, 'schema_version'), '5');
  const requirement = addItem(db, { code: 'REQ001' });
  const entry = addItem(db, { kind: 'hotfix', code: 'HOTFIX1', rootId: requirement.id, parentId: requirement.id });
  assert.equal(entry.kind, 'hotfix');
  const step = addItem(db, { kind: 'step', code: 'HOTFIX1.1', rootId: requirement.id, parentId: entry.id });
  assert.equal(step.parent_id, entry.id);
  // The code of an entry is unique inside its requirement, as the code of a feature is.
  assert.throws(() => addItem(db, { kind: 'hotfix', code: 'HOTFIX1', rootId: requirement.id, parentId: requirement.id }), /UNIQUE constraint failed/);
});

// The item table as version 1 of the skill wrote it: the kind `hotfix` was not allowed.
const ITEM_VERSION_1 = `CREATE TABLE item_old (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('req', 'ft', 'task', 'step')),
  parent_id  TEXT REFERENCES item (id),
  root_id    TEXT NOT NULL REFERENCES item (id),
  code       TEXT NOT NULL,
  path       TEXT NOT NULL,
  seq        INTEGER,
  status     TEXT NOT NULL CHECK (status IN ('todo', 'doing', 'done', 'blocked', 'cancelled')),
  doc_status TEXT CHECK (doc_status IN ('todo', 'doing', 'done', 'blocked', 'cancelled')),
  rev        INTEGER NOT NULL DEFAULT 1 CHECK (rev >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`;

/** Turns the store at `file` into one of version 1, as an earlier version of the skill left it. */
function asVersion1(file) {
  const db = openDatabase(file);
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    transaction(db, () => {
      db.exec(ITEM_VERSION_1);
      db.exec('INSERT INTO item_old SELECT id, kind, parent_id, root_id, code, path, seq, status, doc_status, rev, deleted_at, created_at, updated_at FROM item');
      db.exec('DROP TABLE item');
      db.exec('ALTER TABLE item_old RENAME TO item');
    });
    setMeta(db, 'schema_version', '1');
  } finally {
    db.close();
  }
}

/** Turns the store at `file` into one of version 2, as an earlier version of the skill left it: the plan table still has its column `kind`, and no description and no period. */
function asVersion2(file) {
  const db = openDatabase(file);
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    transaction(db, () => {
      db.exec(`CREATE TABLE backlog_old (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL CHECK (kind IN ('sprint', 'iteration', 'version')),
  status     TEXT NOT NULL CHECK (status IN ('planning', 'active', 'closed')),
  rev        INTEGER NOT NULL DEFAULT 1 CHECK (rev >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
)`);
      db.exec("INSERT INTO backlog_old (id, name, kind, status, rev, created_at, updated_at, deleted_at) SELECT id, name, 'iteration', status, rev, created_at, updated_at, deleted_at FROM backlog");
      db.exec('DROP TABLE backlog');
      db.exec('ALTER TABLE backlog_old RENAME TO backlog');
    });
    setMeta(db, 'schema_version', '2');
  } finally {
    db.close();
  }
}

test('迁移：a store of version 2 is brought to the version this skill reads when it is opened for writing: the plans lose their kind and gain a description and a period', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'backlogs.db');
  let db = openDatabase(file);
  const requirement = addItem(db, { code: 'REQ001' });
  const backlog = addBacklog(db, { name: '迭代 1', status: 'active' });
  assign(db, backlog.id, requirement.id);
  db.close();
  asVersion2(file);
  // Opened for reading only, the store of version 2 is refused with a hint.
  assert.throws(() => openDatabase(file, { readOnly: true }), /schema version 2; this version of the skill reads version 5\. Run `asdm-backlogs sync` once/);
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '5');
    const plan = getRow(db, 'backlog', backlog.id);
    // The plan keeps what it held, starts without a description and without a period, and has no kind any more.
    assert.deepEqual(Object.keys(plan), ['id', 'name', 'description', 'starts_on', 'ends_on', 'status', 'rev', 'created_at', 'updated_at', 'deleted_at']);
    assert.deepEqual([plan.name, plan.description, plan.starts_on, plan.ends_on, plan.status, plan.rev], ['迭代 1', '', null, null, 'active', 1]);
    assert.deepEqual(db.prepare('SELECT item_id, backlog_id, removed_at FROM backlog_item').all().map((row) => ({ ...row })), [{ item_id: requirement.id, backlog_id: backlog.id, removed_at: null }]);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    // A kind is not a column of a plan any more.
    assert.throws(() => insertRow(db, 'backlog', { id: newGuid(), name: 'x', kind: 'sprint' }), /backlog has no column kind/);
    const made = insertRow(db, 'backlog', { id: newGuid(), name: '迭代 2', description: '说明', starts_on: '2026-01-01', ends_on: '2026-01-31', status: 'planning' });
    assert.deepEqual([made.description, made.starts_on, made.ends_on], ['说明', '2026-01-01', '2026-01-31']);
  } finally {
    db.close();
  }
});

test('迁移：a store of version 1 is brought to the version this skill reads when it is opened for writing, and its records stay', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'backlogs.db');
  let db = openDatabase(file);
  const requirement = addItem(db, { code: 'REQ001' });
  addItem(db, { kind: 'ft', code: 'FT01', rootId: requirement.id, parentId: requirement.id });
  const backlog = addBacklog(db, { name: '迭代 1' });
  assign(db, backlog.id, requirement.id);
  const before = listRows(db, 'item');
  db.close();
  asVersion1(file);
  // Opened for reading only, the store of version 1 is refused with a hint.
  assert.throws(() => openDatabase(file, { readOnly: true }), /schema version 1; this version of the skill reads version 5\. Run `asdm-backlogs sync` once/);
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '5');
    assert.deepEqual(listRows(db, 'item'), before);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.deepEqual(indexesOf(db), INDEXES);
    // The records of the other tables still name the items, and the kind `hotfix` is accepted now.
    assert.deepEqual(db.prepare('SELECT item_id FROM backlog_item').all().map((row) => row.item_id), [requirement.id]);
    const entry = addItem(db, { kind: 'hotfix', code: 'HOTFIX1', rootId: requirement.id, parentId: requirement.id });
    assert.equal(entry.kind, 'hotfix');
    assert.throws(() => addItem(db, { kind: 'later', code: 'x', rootId: requirement.id, parentId: requirement.id }), /CHECK constraint failed/);
  } finally {
    db.close();
  }
  // Opening it again does not change anything.
  db = openDatabase(file);
  try {
    assert.equal(listRows(db, 'item').length, before.length + 1);
    assert.equal(getMeta(db, 'schema_version'), '5');
  } finally {
    db.close();
  }
});

// The item table as version 3 of the skill wrote it: without the columns that version 4 adds.
const ITEM_VERSION_3 = `  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('req', 'ft', 'task', 'step', 'hotfix')),
  parent_id  TEXT REFERENCES item (id),
  root_id    TEXT NOT NULL REFERENCES item (id),
  code       TEXT NOT NULL,
  path       TEXT NOT NULL,
  seq        INTEGER,
  status     TEXT NOT NULL CHECK (status IN ('todo', 'doing', 'done', 'blocked', 'cancelled')),
  doc_status TEXT CHECK (doc_status IN ('todo', 'doing', 'done', 'blocked', 'cancelled')),
  rev        INTEGER NOT NULL DEFAULT 1 CHECK (rev >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL`;

/** Turns the store at `file` into one of version 3, as an earlier version of the skill left it: the items have none of the columns of version 4, and the store has no events, no work sessions and no files of an item. */
function asVersion3(file) {
  const db = openDatabase(file);
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    transaction(db, () => {
      db.exec(`CREATE TABLE item_old (${ITEM_VERSION_3})`);
      db.exec('INSERT INTO item_old SELECT id, kind, parent_id, root_id, code, path, seq, status, doc_status, rev, deleted_at, created_at, updated_at FROM item');
      db.exec('DROP TABLE item');
      db.exec('ALTER TABLE item_old RENAME TO item');
      db.exec('DROP TABLE item_file');
      db.exec('DROP TABLE work_log');
      db.exec('DROP TABLE event');
    });
    setMeta(db, 'schema_version', '3');
  } finally {
    db.close();
  }
}

const TRACKING_COLUMNS = ['estimate_hours', 'planned_start_at', 'planned_end_at', 'reviewed_at', 'started_at', 'done_at'];

test('版本 4：a new store is brought to the current version; the items have the columns of version 4 and the store holds the events, the work sessions and the files of an item', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  assert.equal(getMeta(db, 'schema_version'), '5');
  const requirement = addItem(db, { code: 'REQ001' });
  // The columns of version 4 start out empty.
  assert.deepEqual(Object.fromEntries(TRACKING_COLUMNS.map((column) => [column, requirement[column]])), Object.fromEntries(TRACKING_COLUMNS.map((column) => [column, null])));
  const at = nowIso();
  const event = insertRow(db, 'event', { id: newGuid(), item_id: requirement.id, kind: 'status', from_status: 'todo', to_status: 'doing', at, actor: 'agent', source: 'cli' });
  assert.deepEqual([event.rev, event.session_id, event.reason], [1, null, null]);
  assert.throws(() => insertRow(db, 'event', { id: newGuid(), item_id: requirement.id, kind: 'later', at, actor: 'agent', source: 'cli' }), /CHECK constraint failed/);
  assert.throws(() => insertRow(db, 'event', { id: newGuid(), item_id: requirement.id, kind: 'status', to_status: 'open', at, actor: 'agent', source: 'cli' }), /CHECK constraint failed/);
  assert.throws(() => insertRow(db, 'event', { id: newGuid(), item_id: requirement.id, kind: 'status', at, actor: 'robot', source: 'cli' }), /CHECK constraint failed/);
  assert.throws(() => insertRow(db, 'event', { id: newGuid(), item_id: requirement.id, kind: 'status', at, actor: 'agent', source: 'mail' }), /CHECK constraint failed/);
  assert.throws(() => insertRow(db, 'event', { id: newGuid(), item_id: newGuid(), kind: 'status', at, actor: 'agent', source: 'cli' }), /FOREIGN KEY constraint failed/);
  const work = insertRow(db, 'work_log', { id: newGuid(), item_id: requirement.id, actor: 'agent', source: 'cli', started_at: at });
  assert.deepEqual([work.ended_at, work.note, work.rev], [null, '', 1]);
  assert.throws(() => insertRow(db, 'work_log', { id: newGuid(), item_id: requirement.id, actor: 'robot', source: 'cli', started_at: at }), /CHECK constraint failed/);
  const file = insertRow(db, 'item_file', { id: newGuid(), item_id: requirement.id, path: 'a.png', type: 'image', role: 'evidence', source: 'explicit' });
  assert.deepEqual([file.referrer, file.rev, file.deleted_at], ['', 1, null]);
  assert.throws(() => insertRow(db, 'item_file', { id: newGuid(), item_id: requirement.id, path: 'b.txt', type: 'text', role: 'evidence', source: 'explicit' }), /CHECK constraint failed/);
  assert.throws(() => insertRow(db, 'item_file', { id: newGuid(), item_id: requirement.id, path: 'b.txt', type: 'evidence', role: 'proof', source: 'explicit' }), /CHECK constraint failed/);
  assert.throws(() => insertRow(db, 'item_file', { id: newGuid(), item_id: requirement.id, path: 'b.txt', type: 'evidence', role: 'evidence', source: 'guess' }), /CHECK constraint failed/);
  // A file is linked to an item once — for each document that refers to it.
  assert.throws(() => insertRow(db, 'item_file', { id: newGuid(), item_id: requirement.id, path: 'a.png', type: 'image', role: 'evidence', source: 'link' }), /UNIQUE constraint failed: item_file\.item_id, item_file\.path, item_file\.referrer/);
  insertRow(db, 'item_file', { id: newGuid(), item_id: requirement.id, path: 'a.png', type: 'image', role: 'evidence', source: 'link', referrer: 'REQ001-Plan.md' });
  // Once the link is marked as deleted, the file can be linked again.
  changeRow(db, 'item_file', file.id, { deleted_at: at });
  insertRow(db, 'item_file', { id: newGuid(), item_id: requirement.id, path: 'a.png', type: 'image', role: 'evidence', source: 'explicit' });
});

test('迁移：a store of version 3 is brought to version 4 when it is opened for writing: the items gain the columns of version 4 and keep their records', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'backlogs.db');
  let db = openDatabase(file);
  const requirement = addItem(db, { code: 'REQ001' });
  const task = changeRow(db, 'item', addItem(db, { kind: 'task', code: 'TASK1.1', rootId: requirement.id, parentId: requirement.id }).id, { status: 'done' });
  const backlog = addBacklog(db, { name: '迭代 1' });
  assign(db, backlog.id, requirement.id);
  link(db, task.id, requirement.id);
  const before = listRows(db, 'item');
  db.close();
  asVersion3(file);
  // Opened for reading only, the store of version 3 is refused with a hint.
  assert.throws(() => openDatabase(file, { readOnly: true }), /schema version 3; this version of the skill reads version 5\. Run `asdm-backlogs sync` once/);
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '5');
    const after = listRows(db, 'item');
    assert.equal(after.length, before.length);
    for (const [index, row] of after.entries()) {
      const tracking = Object.fromEntries(TRACKING_COLUMNS.map((column) => [column, row[column]]));
      const record = Object.fromEntries(Object.entries(row).filter(([column]) => !TRACKING_COLUMNS.includes(column)));
      assert.deepEqual(record, Object.fromEntries(Object.entries(before[index]).filter(([column]) => !TRACKING_COLUMNS.includes(column))));
      // The columns of version 4 start out empty — also the time of completion of the item that was completed before.
      assert.deepEqual(Object.values(tracking), TRACKING_COLUMNS.map(() => null));
    }
    assert.equal(after[1].status, 'done');
    // The columns of version 4 follow the columns of version 3, in their order.
    assert.deepEqual(Object.keys(after[1]).slice(-TRACKING_COLUMNS.length), TRACKING_COLUMNS);
    // The tables of version 4 are there and empty; the records of the other tables still name the items.
    for (const table of ['event', 'work_log', 'item_file']) assert.deepEqual(listRows(db, table), []);
    assert.deepEqual(db.prepare('SELECT item_id, backlog_id FROM backlog_item').all().map((row) => ({ ...row })), [{ item_id: requirement.id, backlog_id: backlog.id }]);
    assert.equal(listRows(db, 'link').length, 1);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.deepEqual(indexesOf(db), INDEXES);
    // The columns that were added are written to from now on.
    const changed = changeRow(db, 'item', task.id, { estimate_hours: 2.5, started_at: '2026-12-20T01:00:00.000Z', done_at: '2026-12-20T02:00:00.000Z' });
    assert.deepEqual([changed.estimate_hours, changed.started_at, changed.done_at, changed.rev], [2.5, '2026-12-20T01:00:00.000Z', '2026-12-20T02:00:00.000Z', 3]);
    insertRow(db, 'event', { id: newGuid(), item_id: task.id, kind: 'estimate', at: nowIso(), actor: 'agent', source: 'cli' });
    assert.equal(listRows(db, 'event').length, 1);
  } finally {
    db.close();
  }
  // Opening it again does not change anything.
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '5');
    assert.equal(listRows(db, 'item').length, before.length);
    assert.equal(getRow(db, 'item', task.id).estimate_hours, 2.5);
    assert.equal(listRows(db, 'event').length, 1);
  } finally {
    db.close();
  }
});

// The fixed columns of a session the board starts, in the order the table declares them.
const SESSION_COLUMNS = ['id', 'item_id', 'action', 'status', 'stage', 'batch_id', 'agent_session_id', 'started_at', 'ended_at', 'detail'];

// The columns of a usage record of a turn, in the order the table declares them.
const USAGE_COLUMNS = ['id', 'item_id', 'root_id', 'session_id', 'agent_session_id', 'request_id', 'turn', 'started_at', 'ended_at', 'model', 'model_calls', 'input_tokens', 'cache_hit_tokens', 'cache_miss_tokens', 'output_tokens', 'thinking_tokens', 'credit', 'model_ms', 'source', 'complete', 'rev', 'created_at', 'updated_at'];

/** A usage record of a turn as the board writes one for a session it started: every turn of the conversation `agent` once. */
function addUsage(db, { id = newGuid(), itemId = null, rootId = null, sessionId = null, agent = 'agent-session-1', requestId = newGuid(), turn = 1, source = 'ui-agent', ...rest } = {}) {
  return insertRow(db, 'usage', { id, item_id: itemId, root_id: rootId, session_id: sessionId, agent_session_id: agent, request_id: requestId, turn, started_at: '2026-12-22T01:00:00.000Z', ended_at: '2026-12-22T01:00:30.000Z', model: 'glm-5.4', model_calls: 3, input_tokens: 30000, cache_hit_tokens: 28000, cache_miss_tokens: 2000, output_tokens: 600, thinking_tokens: 120, credit: 4.84, model_ms: 21000, source, ...rest });
}

test('版本 5：the store holds the usage of every turn of a conversation — one row per turn, with a revision number — and how far the records of a conversation were read, without one', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const requirement = addItem(db, { code: 'REQ001' });
  const task = addItem(db, { kind: 'task', code: 'TASK1.1', rootId: requirement.id, parentId: requirement.id });
  // A turn of a session the board starts: attributed to the entry of the session, with the session and the conversation it belongs to.
  const turn = addUsage(db, { itemId: task.id, rootId: requirement.id, sessionId: 'sess-1', turn: 1 });
  assert.deepEqual(Object.keys(turn), USAGE_COLUMNS);
  assert.deepEqual([turn.item_id, turn.root_id, turn.session_id, turn.agent_session_id, turn.request_id, turn.turn, turn.source, turn.complete, turn.rev], [task.id, requirement.id, 'sess-1', 'agent-session-1', turn.request_id, 1, 'ui-agent', 1, 1]);
  assert.deepEqual([turn.model, turn.model_calls, turn.input_tokens, turn.cache_hit_tokens, turn.cache_miss_tokens, turn.output_tokens, turn.thinking_tokens, turn.credit, turn.model_ms], ['glm-5.4', 3, 30000, 28000, 2000, 600, 120, 4.84, 21000]);
  // A turn of a conversation nobody started from the page: it comes from the command line and may be attributed to no entry — then it counts for the requirement alone, or for the workspace alone.
  const outside = addUsage(db, { rootId: requirement.id, turn: 2, source: 'cli', credit: null, complete: 0 });
  assert.deepEqual([outside.item_id, outside.root_id, outside.session_id, outside.source, outside.credit, outside.complete], [null, requirement.id, null, 'cli', null, 0]);
  const loose = addUsage(db, { turn: 3, source: 'cli' });
  assert.deepEqual([loose.item_id, loose.root_id, loose.session_id], [null, null, null]);
  // The source is the agent the page set to work or the command line; a turn is numbered from one; a record states whether it is complete; the counts of tokens are not negative.
  assert.throws(() => addUsage(db, { source: 'board' }), /CHECK constraint failed/);
  assert.throws(() => addUsage(db, { turn: 0 }), /CHECK constraint failed/);
  assert.throws(() => addUsage(db, { complete: 2 }), /CHECK constraint failed/);
  assert.throws(() => addUsage(db, { input_tokens: -1 }), /CHECK constraint failed/);
  // A turn of a conversation is in the store once, whatever wrote it: the board after a turn, or a run of sync over the record file that was kept.
  assert.throws(() => addUsage(db, { itemId: task.id, sessionId: 'sess-9', requestId: turn.request_id }), /UNIQUE constraint failed: usage\.agent_session_id, usage\.request_id/);
  // The same number of a turn in another conversation is another turn.
  assert.equal(addUsage(db, { agent: 'agent-session-2', turn: 1 }).turn, 1);
  assert.equal(listRows(db, 'usage').length, 4);
  // A record names entries of the store, and takes a revision number that goes up with a change.
  assert.throws(() => addUsage(db, { itemId: newGuid() }), /FOREIGN KEY constraint failed/);
  assert.throws(() => addUsage(db, { rootId: newGuid() }), /FOREIGN KEY constraint failed/);
  assert.equal(changeRow(db, 'usage', turn.id, { complete: 0 }).rev, 2);
  // How far the records of a conversation were read: one row per conversation, with the reason of a failure when reading failed; no revision number and no times of a record.
  const progress = insertRow(db, 'usage_progress', { agent_session_id: 'agent-session-1', file: '/records/agent-session-1.jsonl', offset: 4096, size: 8192, failed: null, read_at: nowIso() });
  assert.deepEqual(Object.keys(progress), ['agent_session_id', 'file', 'offset', 'size', 'failed', 'read_at']);
  assert.throws(() => insertRow(db, 'usage_progress', { agent_session_id: 'agent-session-2', read_at: nowIso(), rev: 1 }), /usage_progress has no column rev/);
  assert.throws(() => insertRow(db, 'usage_progress', { agent_session_id: 'agent-session-2', read_at: nowIso(), created_at: nowIso() }), /usage_progress has no column created_at/);
  assert.equal(getRow(db, 'usage_progress', 'agent-session-1').failed, null);
});

test('版本 5：a new store is of version 5 and holds the sessions the board starts — with their fixed columns and without a revision number —; a work session names the session it belongs to', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  assert.equal(getMeta(db, 'schema_version'), '5');
  const requirement = addItem(db, { code: 'REQ001' });
  const task = addItem(db, { kind: 'task', code: 'TASK1.1', rootId: requirement.id, parentId: requirement.id });
  const at = nowIso();
  // A session starts in the queue; everything beyond the fixed columns lies in the JSON column `detail`.
  const queued = insertRow(db, 'session', { id: newGuid(), item_id: task.id, action: 'start', status: 'queued', stage: 'waiting', started_at: at, detail: JSON.stringify({ request: { note: '先做这个' } }) });
  assert.deepEqual(Object.keys(queued), SESSION_COLUMNS);
  assert.deepEqual([queued.batch_id, queued.agent_session_id, queued.ended_at], [null, null, null]);
  assert.deepEqual(JSON.parse(queued.detail), { request: { note: '先做这个' } });
  // A record of the session table takes no revision number and no times of a record.
  assert.throws(() => insertRow(db, 'session', { id: newGuid(), item_id: task.id, action: 'start', status: 'queued', started_at: at, rev: 1 }), /session has no column rev/);
  assert.throws(() => insertRow(db, 'session', { id: newGuid(), item_id: task.id, action: 'start', status: 'queued', started_at: at, created_at: at }), /session has no column created_at/);
  // A session is queued, running or ended; its stage is one of the stages, and none once it ended.
  assert.throws(() => insertRow(db, 'session', { id: newGuid(), item_id: task.id, action: 'start', status: 'paused', started_at: at }), /CHECK constraint failed/);
  assert.throws(() => insertRow(db, 'session', { id: newGuid(), item_id: task.id, action: 'start', status: 'running', stage: 'paused', started_at: at }), /CHECK constraint failed/);
  const ended = insertRow(db, 'session', { id: newGuid(), item_id: task.id, action: 'review', status: 'ended', stage: null, started_at: at, ended_at: at, batch_id: 'batch-1', agent_session_id: 'agent-session-1', detail: '{"outcome":"success"}' });
  assert.deepEqual([ended.stage, ended.batch_id, ended.agent_session_id, JSON.parse(ended.detail).outcome], [null, 'batch-1', 'agent-session-1', 'success']);
  // A session names an entry of the store.
  assert.throws(() => insertRow(db, 'session', { id: newGuid(), item_id: newGuid(), action: 'start', status: 'queued', started_at: at }), /FOREIGN KEY constraint failed/);
  // The sessions of an entry that have not ended are the ones that lock it.
  assert.deepEqual(db.prepare('SELECT id FROM session WHERE item_id = ? AND ended_at IS NULL ORDER BY id').all(task.id).map((row) => row.id), [queued.id]);
  assert.deepEqual(listRows(db, 'session').map((row) => row.status), ['queued', 'ended']);
  // A work session names the session it belongs to when there is one; the column is the last one, where the migration puts it in a store that exists.
  const work = insertRow(db, 'work_log', { id: newGuid(), item_id: task.id, actor: 'human', source: 'ui-agent', started_at: at, session_id: ended.id });
  assert.deepEqual([work.session_id, work.rev, Object.keys(work).at(-1)], [ended.id, 1, 'session_id']);
  assert.equal(insertRow(db, 'work_log', { id: newGuid(), item_id: task.id, actor: 'agent', source: 'cli', started_at: at }).session_id, null);
});

test('版本 5：a store of a version this skill does not read yet is refused without the hint to run sync', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'backlogs.db');
  const db = openDatabase(file);
  // A store a later version of the skill brought further: the version is higher than the one this skill reads.
  setMeta(db, 'schema_version', String(6));
  db.close();
  assert.throws(() => openDatabase(file, { readOnly: true }), /^Error: the tracking store has schema version 6; this version of the skill reads version 5$/);
  // Nothing is written to a store of a higher version, neither for reading nor for writing.
  assert.throws(() => openDatabase(file), /^Error: the tracking store has schema version 6; this version of the skill reads version 5$/);
});

// The work session table as version 4 of the skill wrote it: a work session names no session.
const WORK_LOG_VERSION_4 = ['id', 'item_id', 'actor', 'source', 'started_at', 'ended_at', 'note', 'rev'];

/** The columns `columns` of a row, in their order. */
const pick = (row, columns) => Object.fromEntries(columns.map((column) => [column, row[column]]));

/** Turns the store at `file` into one of version 4, as an earlier version of the skill left it: the work sessions have no column of a session, and the store holds no sessions of the board. */
function asVersion4(file) {
  const db = openDatabase(file);
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    transaction(db, () => {
      const columns = WORK_LOG_VERSION_4.join(', ');
      db.exec(`CREATE TABLE work_log_old AS SELECT ${columns} FROM work_log`);
      // A table made with AS has no constraints; the ones of the table are written as they were.
      db.exec('DROP TABLE work_log');
      db.exec(`CREATE TABLE work_log (
  id         TEXT PRIMARY KEY,
  item_id    TEXT NOT NULL REFERENCES item (id),
  actor      TEXT NOT NULL CHECK (actor IN ('agent', 'human', 'unknown')),
  source     TEXT NOT NULL CHECK (source IN ('cli', 'board', 'ui-agent', 'document', 'ledger', 'migration')),
  started_at TEXT NOT NULL,
  ended_at   TEXT,
  note       TEXT NOT NULL DEFAULT '',
  rev        INTEGER NOT NULL DEFAULT 1 CHECK (rev >= 1)
)`);
      db.exec(`INSERT INTO work_log (${columns}) SELECT ${columns} FROM work_log_old`);
      db.exec('DROP TABLE work_log_old');
      db.exec('DROP TABLE session');
      db.exec('DROP TABLE usage');
      db.exec('DROP TABLE usage_progress');
    });
    setMeta(db, 'schema_version', '4');
  } finally {
    db.close();
  }
}

test('迁移：a store of version 4 is brought to version 5 when it is opened for writing: the work sessions keep their records and gain the column of the session, and the tables of the sessions, of the usage and of the reading progress are created', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'backlogs.db');
  let db = openDatabase(file);
  const requirement = addItem(db, { code: 'REQ001' });
  const task = changeRow(db, 'item', addItem(db, { kind: 'task', code: 'TASK1.1', rootId: requirement.id, parentId: requirement.id }).id, { status: 'doing' });
  const at = '2026-12-20T01:00:00.000Z';
  const open = insertRow(db, 'work_log', { id: newGuid(), item_id: task.id, actor: 'agent', source: 'cli', started_at: at });
  const closed = insertRow(db, 'work_log', { id: newGuid(), item_id: task.id, actor: 'human', source: 'board', started_at: at, ended_at: at, note: '手工计时' });
  const event = insertRow(db, 'event', { id: newGuid(), item_id: task.id, kind: 'status', from_status: 'todo', to_status: 'doing', at, actor: 'agent', source: 'cli', session_id: 'sess-1' });
  const items = listRows(db, 'item');
  const sessions = listRows(db, 'session');
  assert.equal(sessions.length, 0);
  db.close();
  asVersion4(file);
  // Opened for reading only, the store of version 4 is refused with a hint.
  assert.throws(() => openDatabase(file, { readOnly: true }), /schema version 4; this version of the skill reads version 5\. Run `asdm-backlogs sync` once/);
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '5');
    // Every work session keeps what it held; the column of the session starts out empty and is the last one, as in a store that is created now.
    const after = listRows(db, 'work_log');
    assert.equal(after.length, 2);
    for (const row of after) {
      const before = [open, closed].find((entry) => entry.id === row.id);
      assert.deepEqual(pick(row, WORK_LOG_VERSION_4), pick(before, WORK_LOG_VERSION_4));
      assert.equal(row.session_id, null);
    }
    assert.deepEqual(Object.keys(after[0]), [...WORK_LOG_VERSION_4, 'session_id']);
    // The other tables are as they were: the items, and the event with the session it names since version 4.
    assert.deepEqual(listRows(db, 'item'), items);
    assert.deepEqual(listRows(db, 'event'), [event]);
    // The table of the sessions is there and empty, with its indexes; so are the tables of the usage and of the reading progress, which a store of version 4 did not hold; the work sessions name their items.
    assert.deepEqual(listRows(db, 'session'), []);
    assert.deepEqual(listRows(db, 'usage'), []);
    assert.deepEqual(listRows(db, 'usage_progress'), []);
    assert.deepEqual(indexesOf(db), INDEXES);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    // The column that was added is written to from now on, a session of the board is recorded, and so is the usage of one of its turns.
    assert.equal(changeRow(db, 'work_log', open.id, { session_id: 'sess-9' }).session_id, 'sess-9');
    const session = insertRow(db, 'session', { id: 'sess-1', item_id: task.id, action: 'complete', status: 'queued', stage: 'waiting', started_at: at });
    assert.deepEqual(Object.keys(session), SESSION_COLUMNS);
    assert.deepEqual(Object.keys(addUsage(db, { itemId: task.id, rootId: requirement.id, sessionId: 'sess-1' })), USAGE_COLUMNS);
  } finally {
    db.close();
  }
  // Opening it again does not change anything.
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '5');
    assert.equal(listRows(db, 'work_log').length, 2);
    assert.equal(getRow(db, 'work_log', open.id).session_id, 'sess-9');
    assert.equal(listRows(db, 'session').length, 1);
    assert.equal(listRows(db, 'usage').length, 1);
  } finally {
    db.close();
  }
});
