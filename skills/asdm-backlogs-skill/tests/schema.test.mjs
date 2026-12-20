// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { changeRow, getMeta, getRow, insertRow, listRows, newGuid, nowIso, openDatabase, readMeta, setMeta, TABLES, transaction } from '../scripts/lib/schema.mjs';
import { addBacklog, addItem, assign, link, NEEDS_SQLITE, openStore } from './helpers.mjs';

test('the five tables and their indexes are created', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((row) => row.name);
  assert.deepEqual(tables, [...TABLES].sort());
  assert.deepEqual([...TABLES].sort(), ['backlog', 'backlog_item', 'event', 'item', 'item_file', 'link', 'meta', 'work_log']);
  assert.equal(TABLES.length, 8);
  const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name").all().map((row) => row.name);
  assert.deepEqual(indexes, ['backlog_item_item', 'backlog_item_open', 'event_at', 'event_item', 'item_child_code', 'item_file_live', 'item_file_path', 'item_parent', 'item_req_code', 'item_root', 'link_to', 'work_log_item', 'work_log_open']);
  assert.equal(readMeta(db).schema_version, '4');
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
  assert.deepEqual(readMeta(db), { lang: 'en-US', mode: 'personal', schema_version: '4' });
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
  assert.equal(getMeta(db, 'schema_version'), '4');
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
  assert.throws(() => openDatabase(file, { readOnly: true }), /schema version 2; this version of the skill reads version 4\. Run `asdm-backlogs sync` once/);
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '4');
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
  assert.throws(() => openDatabase(file, { readOnly: true }), /schema version 1; this version of the skill reads version 4\. Run `asdm-backlogs sync` once/);
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '4');
    assert.deepEqual(listRows(db, 'item'), before);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name").all().map((row) => row.name);
    assert.deepEqual(indexes, ['backlog_item_item', 'backlog_item_open', 'event_at', 'event_item', 'item_child_code', 'item_file_live', 'item_file_path', 'item_parent', 'item_req_code', 'item_root', 'link_to', 'work_log_item', 'work_log_open']);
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
    assert.equal(getMeta(db, 'schema_version'), '4');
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

test('版本 4：a new store is of version 4; the items have the columns of version 4 and the store holds the events, the work sessions and the files of an item', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  assert.equal(getMeta(db, 'schema_version'), '4');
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
  assert.throws(() => openDatabase(file, { readOnly: true }), /schema version 3; this version of the skill reads version 4\. Run `asdm-backlogs sync` once/);
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '4');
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
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name").all().map((row) => row.name);
    assert.deepEqual(indexes, ['backlog_item_item', 'backlog_item_open', 'event_at', 'event_item', 'item_child_code', 'item_file_live', 'item_file_path', 'item_parent', 'item_req_code', 'item_root', 'link_to', 'work_log_item', 'work_log_open']);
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
    assert.equal(getMeta(db, 'schema_version'), '4');
    assert.equal(listRows(db, 'item').length, before.length);
    assert.equal(getRow(db, 'item', task.id).estimate_hours, 2.5);
    assert.equal(listRows(db, 'event').length, 1);
  } finally {
    db.close();
  }
});
