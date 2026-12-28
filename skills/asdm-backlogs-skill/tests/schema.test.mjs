// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { changeRow, columnsOf, entryId, getMeta, getRow, insertRow, listRows, LOCAL_TABLES, newGuid, nowIso, openDatabase, readMeta, RECORD_TABLES, INDEX_TABLES, setMeta, TABLES, transaction } from '../scripts/lib/schema.mjs';
import { addBacklog, addItem, assign, link, NEEDS_SQLITE, openStore } from './helpers.mjs';

// The indexes of the store, by name.
const INDEXES = ['backlog_item_item', 'backlog_item_open', 'event_at', 'event_entry', 'event_item', 'item_child_code', 'item_file_live', 'item_file_path', 'item_parent', 'item_req_code', 'item_root', 'link_to', 'session_batch', 'session_entry', 'session_item', 'session_open', 'usage_entry', 'usage_item', 'usage_root', 'usage_turn', 'work_log_entry', 'work_log_item', 'work_log_open'];

const indexesOf = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name").all().map((row) => row.name);

test('the tables and their indexes are created', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((row) => row.name);
  assert.deepEqual(tables, [...TABLES].sort());
  assert.deepEqual([...TABLES].sort(), ['backlog', 'backlog_item', 'event', 'item', 'item_file', 'link', 'meta', 'reservation', 'session', 'usage', 'usage_progress', 'work_log']);
  assert.equal(TABLES.length, 12);
  // The tables of the history travel with the ledger; the index is built again out of the documents, and the sessions the board starts and the reading progress of the usage stay in the store.
  assert.equal(RECORD_TABLES.length + INDEX_TABLES.length + LOCAL_TABLES.length + 1, TABLES.length);
  assert.deepEqual(INDEX_TABLES, ['item', 'item_file', 'link']);
  assert.deepEqual(LOCAL_TABLES, ['session', 'usage_progress']);
  assert.deepEqual(indexesOf(db), INDEXES);
  assert.equal(readMeta(db).schema_version, '8');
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
  changeRow(db, 'item', req.id, { deleted_at: '2026-12-31T00:00:00.000Z' });
  addItem(db, { code: 'REQ001' });
});

test('a change writes the update time; no table keeps a revision number — the ledger is appended and never revised', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  for (const table of TABLES) assert.equal(columnsOf(db, table).includes('rev'), false, table);
  const req = addItem(db, { code: 'REQ001' });
  assert.equal(req.created_at, req.updated_at);
  const before = new Date(req.updated_at).getTime();
  const changed = changeRow(db, 'item', req.id, { status: 'doing' });
  assert.equal(changed.status, 'doing');
  assert.ok(new Date(changed.updated_at).getTime() >= before);
  assert.equal(changed.created_at, req.created_at);
});

test('meta values are written, replaced and read back', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  setMeta(db, 'lang', 'zh-CN');
  setMeta(db, 'mode', 'personal');
  setMeta(db, 'lang', 'en-US');
  assert.deepEqual(readMeta(db), { lang: 'en-US', mode: 'personal', schema_version: '8' });
});

test('an unknown kind, status, type or link type is rejected', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const req = addItem(db, { code: 'REQ001' });
  assert.throws(() => addItem(db, { kind: 'epic', code: 'EPIC1', rootId: req.id }), /CHECK constraint failed/);
  assert.throws(() => addItem(db, { code: 'REQ002', status: 'open' }), /CHECK constraint failed/);
  // The status a document stated at the last run went with the last caller that read it: naming it is refused as a column the table does not have.
  assert.throws(() => addItem(db, { code: 'REQ003', doc_status: 'todo' }), /item has no column doc_status/);
  // A plan has no kind any more: naming one is refused as a column the table does not have.
  assert.throws(() => addBacklog(db, { name: 'Sprint 1', kind: 'milestone' }), /backlog has no column kind/);
  assert.throws(() => addBacklog(db, { name: 'Sprint 2', status: 'open' }), /CHECK constraint failed/);
  assert.throws(() => link(db, req.id, req.id, { type: 'blocks' }), /CHECK constraint failed/);
  assert.throws(() => addItem(db, { code: 'REQ004', rev: 0 }), /item has no column rev/);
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

test('版本 6：every table of the history names an entry by the code of its requirement and its own code, a work session states when it was last active, and the reserved numbers are a table of their own', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  for (const table of ['event', 'work_log', 'usage', 'session']) {
    const columns = columnsOf(db, table);
    assert.ok(columns.includes('req_code') && columns.includes('code'), `${table} names an entry by its codes`);
    // The identifier in the index stays for the callers that are not rewritten yet (see the note on the version in `schema.mjs`).
    assert.ok(columns.includes('item_id'), `${table} still names an entry by its identifier in the index`);
  }
  assert.ok(columnsOf(db, 'backlog_item').includes('req_code'));
  assert.ok(columnsOf(db, 'work_log').includes('last_activity_at'));
  assert.deepEqual(columnsOf(db, 'reservation'), ['req_code', 'slug', 'created_at']);
  assert.deepEqual(listRows(db, 'reservation'), []);
  // A reserved number is kept for a slug, once.
  insertRow(db, 'reservation', { req_code: 'REQ001', slug: 'alink-entry' });
  assert.throws(() => insertRow(db, 'reservation', { req_code: 'REQ001', slug: 'again' }), /UNIQUE constraint failed: reservation\.req_code/);
  assert.equal(listRows(db, 'reservation')[0].created_at !== null, true);
});

test('版本 6：a record of the history that names an entry by its identifier in the index names it by its codes as well', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const req = addItem(db, { code: 'REQ001' });
  const feature = addItem(db, { kind: 'ft', code: 'FT01', rootId: req.id, parentId: req.id });
  const task = addItem(db, { kind: 'task', code: 'TASK1.1', rootId: req.id, parentId: feature.id });
  const backlog = addBacklog(db, { name: 'Sprint 1' });
  const base = { actor: 'agent', source: 'cli', started_at: nowIso() };
  // An entry below the requirement: the code of the requirement and its own code.
  assert.deepEqual(pick(insertRow(db, 'event', { id: newGuid(), item_id: task.id, kind: 'status', to_status: 'doing', at: nowIso(), actor: 'agent', source: 'cli' }), ['req_code', 'code']), { req_code: 'REQ001', code: 'TASK1.1' });
  assert.deepEqual(pick(insertRow(db, 'work_log', { id: newGuid(), item_id: task.id, ...base }), ['req_code', 'code']), { req_code: 'REQ001', code: 'TASK1.1' });
  assert.deepEqual(pick(insertRow(db, 'session', { id: newGuid(), item_id: feature.id, action: 'execute', status: 'queued', started_at: nowIso() }), ['req_code', 'code']), { req_code: 'REQ001', code: 'FT01' });
  assert.deepEqual(pick(insertRow(db, 'usage', { id: newGuid(), item_id: feature.id, root_id: req.id, turn: 1, started_at: nowIso(), ended_at: nowIso(), source: 'cli' }), ['req_code', 'code']), { req_code: 'REQ001', code: 'FT01' });
  // The requirement itself, and a plan that takes it in.
  assert.deepEqual(pick(insertRow(db, 'event', { id: newGuid(), item_id: req.id, kind: 'status', to_status: 'doing', at: nowIso(), actor: 'agent', source: 'cli' }), ['req_code', 'code']), { req_code: 'REQ001', code: 'REQ001' });
  assert.equal(insertRow(db, 'backlog_item', { id: newGuid(), backlog_id: backlog.id, item_id: req.id, added_at: nowIso() }).req_code, 'REQ001');
  // The codes a record states itself are kept, and a record that names no entry leaves them empty.
  assert.deepEqual(pick(insertRow(db, 'event', { id: newGuid(), item_id: task.id, req_code: 'REQ009', code: 'TASK9.9', kind: 'work', at: nowIso(), actor: 'agent', source: 'cli' }), ['req_code', 'code']), { req_code: 'REQ009', code: 'TASK9.9' });
  assert.deepEqual(pick(insertRow(db, 'usage', { id: newGuid(), turn: 2, started_at: nowIso(), ended_at: nowIso(), source: 'cli' }), ['req_code', 'code']), { req_code: null, code: null });
});

test('版本 6：the identifier of an entry in the index is worked out of its codes and stays the same', () => {
  for (const [reqCode, code] of [['REQ001', 'REQ001'], ['REQ001', 'TASK4G.10'], ['REQ001', 'HOTFIX34']]) {
    assert.match(entryId(reqCode, code), /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(entryId(reqCode, code), entryId(reqCode, code));
  }
  // Other entries, and the same code in another requirement, have other identifiers.
  assert.notEqual(entryId('REQ001', 'FT01'), entryId('REQ001', 'FT02'));
  assert.notEqual(entryId('REQ001', 'FT01'), entryId('REQ002', 'FT01'));
});

/** The store at `file` as an earlier version of the skill left it: its version is set to `version` and nothing else is touched. */
function asVersion(file, version) {
  rmSync(file, { force: true });
  const db = openDatabase(file);
  try {
    addItem(db, { code: 'REQ001' });
    setMeta(db, 'schema_version', String(version));
  } finally {
    db.close();
  }
}

const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

test('版本 6：a store of an earlier version is refused for writing and for reading, and not a byte of it is changed', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'backlogs.db');
  // A store that version 5 of the skill left — the one before the index was built out of the documents — is not converted (Plan decision 64).
  asVersion(file, 5);
  const before = digest(file);
  for (const readOnly of [false, true]) {
    assert.throws(() => openDatabase(file, { readOnly }), (error) => {
      assert.equal(error.message, 'the tracking store at ' + file + ' has table structure version 5, and this version of the skill reads version 8 only; the data of an earlier version is not converted. Create a new workspace, or delete the directory .asdm/workspace/.data/ and run `asdm-backlogs init` again, then arrange the existing documents as the manual says. Nothing was changed');
      return true;
    });
  }
  assert.equal(digest(file), before);
  // A store of every version before this one is refused the same way, and the tables it lacks are not created in it.
  for (const version of [1, 2, 3, 4]) {
    asVersion(file, version);
    const earlier = digest(file);
    assert.throws(() => openDatabase(file), /Nothing was changed$/);
    assert.equal(digest(file), earlier);
  }
});

test('版本 6：a store of a version this skill does not read yet is refused without the hint to run sync', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'backlogs.db');
  // A store a later version of the skill brought further: the version is higher than the one this skill reads.
  asVersion(file, 9);
  const before = digest(file);
  // Nothing is written to a store of a higher version, neither for reading nor for writing.
  assert.throws(() => openDatabase(file, { readOnly: true }), /^Error: the tracking store has schema version 9; this version of the skill reads version 8$/);
  assert.throws(() => openDatabase(file), /^Error: the tracking store has schema version 9; this version of the skill reads version 8$/);
  assert.equal(digest(file), before);
});

test('版本 6：a file that holds no table structure is refused for reading only', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // A file that is empty is no store for reading; opened for writing it becomes one.
  const empty = join(dir, 'empty.db');
  writeFileSync(empty, '');
  assert.throws(() => openDatabase(empty, { readOnly: true }), /has no table structure; run `asdm-backlogs init`/);
  assert.equal(readMeta(openDatabase(empty)).schema_version, '8');
  // A file that holds something else is no store at all.
  const other = join(dir, 'other.db');
  writeFileSync(other, 'not a database');
  assert.throws(() => openDatabase(other, { readOnly: true }), /is not a tracking store: file is not a database/);
});

/** The columns `columns` of a row, in their order. */
function pick(row, columns) {
  return Object.fromEntries(columns.map((column) => [column, row[column]]));
}

/** The store at `file` as version 6 of the skill left it: the tables of this version without the columns of the sub-status, two entries and an event in it, and its version set to 6. */
function asVersion6(file) {
  rmSync(file, { force: true });
  const db = openDatabase(file);
  try {
    const requirement = addItem(db, { code: 'REQ001' });
    addItem(db, { kind: 'ft', code: 'FT01', rootId: requirement.id, parentId: requirement.id });
    insertRow(db, 'event', { id: newGuid(), item_id: requirement.id, kind: 'created', at: nowIso(), actor: 'agent', source: 'cli' });
    // The columns versions 7 and 8 append are taken away, and the index of a turn is the one that made a turn one row: what is left is the structure of version 6.
    db.exec('ALTER TABLE event DROP COLUMN to_substatus');
    db.exec('ALTER TABLE event DROP COLUMN from_substatus');
    db.exec('ALTER TABLE item DROP COLUMN substatus');
    db.exec('DROP INDEX usage_turn');
    db.exec('ALTER TABLE usage DROP COLUMN segment');
    db.exec("CREATE UNIQUE INDEX usage_turn ON usage (agent_session_id, request_id) WHERE agent_session_id IS NOT NULL AND request_id IS NOT NULL");
    setMeta(db, 'schema_version', '6');
  } finally {
    db.close();
  }
}

test('版本 7：a store of version 6 is brought to version 7 when it is opened for writing — the columns of the sub-status are appended and every record stays', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'backlogs.db');
  asVersion6(file);
  const db = openDatabase(file);
  assert.equal(readMeta(db).schema_version, '8');
  // The columns stand last, where a store created now holds them as well.
  const fresh = openStore();
  for (const table of ['item', 'event']) assert.deepEqual(columnsOf(db, table), columnsOf(fresh, table));
  assert.equal(columnsOf(db, 'item').at(-1), 'substatus');
  assert.deepEqual(columnsOf(db, 'event').slice(-2), ['from_substatus', 'to_substatus']);
  // The records are the ones of version 6.
  assert.deepEqual(listRows(db, 'item').map((row) => [row.kind, row.code, row.status, row.substatus]), [['req', 'REQ001', 'todo', null], ['ft', 'FT01', 'todo', null]]);
  assert.deepEqual(listRows(db, 'event').map((event) => [event.kind, event.from_substatus, event.to_substatus]), [['created', null, null]]);
  // The columns take a value.
  const requirement = listRows(db, 'item')[0];
  changeRow(db, 'item', requirement.id, { substatus: 'planning' });
  assert.equal(getRow(db, 'item', requirement.id).substatus, 'planning');
  db.close();
  // Opened again, the store is not migrated a second time.
  const again = openDatabase(file);
  t.after(() => again.close());
  assert.equal(readMeta(again).schema_version, '8');
  assert.equal(getRow(again, 'item', requirement.id).substatus, 'planning');
});

test('版本 7：a store of version 6 is not converted while it is read only — nothing is changed, and the way to migrate it is named', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'backlogs.db');
  asVersion6(file);
  const before = digest(file);
  assert.throws(() => openDatabase(file, { readOnly: true }), (error) => {
    assert.equal(error.message, 'the tracking store at ' + file + ' has table structure version 6; it is brought to version 8 the first time it is opened for writing — run `asdm-backlogs sync` and try again. Nothing was changed');
    return true;
  });
  assert.equal(digest(file), before);
  // Opened for writing once, it is read from then on.
  openDatabase(file).close();
  const db = openDatabase(file, { readOnly: true });
  t.after(() => db.close());
  assert.equal(readMeta(db).schema_version, '8');
});

/** The store at `file` as version 7 of the skill left it: the tables of this version without the column of the segment of a turn — its index of a turn without the segment —, a usage row and a reading progress in it, and its version set to 7. */
function asVersion7(file) {
  rmSync(file, { force: true });
  const db = openDatabase(file);
  try {
    addItem(db, { code: 'REQ001' });
    insertRow(db, 'usage', { id: newGuid(), req_code: 'REQ001', agent_session_id: 'conv-1', request_id: 'turn-1', turn: 1, started_at: nowIso(), ended_at: nowIso(), source: 'cli', created_at: nowIso(), updated_at: nowIso() });
    insertRow(db, 'usage_progress', { agent_session_id: 'conv-1', file: `${file}.jsonl`, offset: 500, size: 500, read_at: nowIso() });
    // The column version 8 appends is taken away, and the index is the one that made a turn one row.
    db.exec('DROP INDEX usage_turn');
    db.exec('ALTER TABLE usage DROP COLUMN segment');
    db.exec("CREATE UNIQUE INDEX usage_turn ON usage (agent_session_id, request_id) WHERE agent_session_id IS NOT NULL AND request_id IS NOT NULL");
    setMeta(db, 'schema_version', '7');
  } finally {
    db.close();
  }
}

test('版本 8：a store of version 7 is brought to version 8 when it is opened for writing — the column of the segment of a turn is appended, the index of a turn takes the segment, the reading progress starts over and every record stays', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'backlogs.db');
  asVersion7(file);
  const db = openDatabase(file);
  assert.equal(readMeta(db).schema_version, '8');
  // The column stands last, where a store created now holds it as well — after the columns a store of this version appends.
  const fresh = openStore();
  assert.equal(columnsOf(db, 'usage').at(-1), 'segment');
  assert.ok(columnsOf(fresh, 'usage').includes('segment'));
  // The index names the segment: two rows of one turn differ by it.
  assert.match(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'usage_turn'").get().sql, /agent_session_id, request_id, segment\)/);
  const [row] = listRows(db, 'usage');
  assert.deepEqual([row.agent_session_id, row.request_id, row.turn, row.segment], ['conv-1', 'turn-1', 1, 1]);
  insertRow(db, 'usage', { id: newGuid(), req_code: 'REQ001', code: 'TASK1.1', agent_session_id: 'conv-1', request_id: 'turn-1', segment: 2, turn: 1, started_at: nowIso(), ended_at: nowIso(), source: 'cli', created_at: nowIso(), updated_at: nowIso() });
  assert.throws(() => insertRow(db, 'usage', { id: newGuid(), agent_session_id: 'conv-1', request_id: 'turn-1', segment: 2, turn: 1, started_at: nowIso(), ended_at: nowIso(), source: 'cli', created_at: nowIso(), updated_at: nowIso() }), /UNIQUE/);
  // The usage read so far was attributed by the turn: every conversation is read again from its beginning (Plan decision 96).
  const progress = getRow(db, 'usage_progress', 'conv-1');
  assert.deepEqual([progress.offset, progress.size, progress.file], [0, 0, `${file}.jsonl`]);
  db.close();
  // Opened again, the store is not migrated a second time.
  const again = openDatabase(file);
  t.after(() => again.close());
  assert.equal(readMeta(again).schema_version, '8');
  assert.equal(listRows(again, 'usage').length, 2);
});

test('版本 8：a store of version 7 is not converted while it is read only — nothing is changed, and the way to migrate it is named', { skip: NEEDS_SQLITE }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-schema-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'backlogs.db');
  asVersion7(file);
  const before = digest(file);
  assert.throws(() => openDatabase(file, { readOnly: true }), (error) => {
    assert.equal(error.message, 'the tracking store at ' + file + ' has table structure version 7; it is brought to version 8 the first time it is opened for writing — run `asdm-backlogs sync` and try again. Nothing was changed');
    return true;
  });
  assert.equal(digest(file), before);
});
