// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { changeRow, getMeta, listRows, newGuid, openDatabase, readMeta, setMeta, TABLES, transaction } from '../scripts/lib/schema.mjs';
import { addBacklog, addItem, assign, link, NEEDS_SQLITE, openStore } from './helpers.mjs';

test('the five tables and their indexes are created', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((row) => row.name);
  assert.deepEqual(tables, [...TABLES].sort());
  assert.equal(TABLES.length, 5);
  const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name").all().map((row) => row.name);
  assert.deepEqual(indexes, ['backlog_item_item', 'backlog_item_open', 'item_child_code', 'item_parent', 'item_req_code', 'item_root', 'link_to']);
  assert.equal(readMeta(db).schema_version, '2');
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
  assert.deepEqual(readMeta(db), { lang: 'en-US', mode: 'personal', schema_version: '2' });
});

test('an unknown kind, status, type or link type is rejected', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const req = addItem(db, { code: 'REQ001' });
  assert.throws(() => addItem(db, { kind: 'epic', code: 'EPIC1', rootId: req.id }), /CHECK constraint failed/);
  assert.throws(() => addItem(db, { code: 'REQ002', status: 'open' }), /CHECK constraint failed/);
  assert.throws(() => addItem(db, { code: 'REQ003', doc_status: 'open' }), /CHECK constraint failed/);
  assert.throws(() => addBacklog(db, { name: 'Sprint 1', kind: 'milestone' }), /CHECK constraint failed/);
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
  assert.equal(getMeta(db, 'schema_version'), '2');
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
      db.exec('INSERT INTO item_old SELECT * FROM item');
      db.exec('DROP TABLE item');
      db.exec('ALTER TABLE item_old RENAME TO item');
    });
    setMeta(db, 'schema_version', '1');
  } finally {
    db.close();
  }
}

test('迁移：a store of version 1 is brought to version 2 when it is opened for writing, and its records stay', { skip: NEEDS_SQLITE }, (t) => {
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
  assert.throws(() => openDatabase(file, { readOnly: true }), /schema version 1; this version of the skill reads version 2\. Run `asdm-backlogs sync` once/);
  db = openDatabase(file);
  try {
    assert.equal(getMeta(db, 'schema_version'), '2');
    assert.deepEqual(listRows(db, 'item'), before);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name").all().map((row) => row.name);
    assert.deepEqual(indexes, ['backlog_item_item', 'backlog_item_open', 'item_child_code', 'item_parent', 'item_req_code', 'item_root', 'link_to']);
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
    assert.equal(getMeta(db, 'schema_version'), '2');
  } finally {
    db.close();
  }
});
