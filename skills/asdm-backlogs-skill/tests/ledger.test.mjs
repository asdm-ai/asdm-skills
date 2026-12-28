// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The ledger of the personal mode on table structure version 6: the history of the store as records with the number of their format, appended and never revised; both sides of a merge Git could not make are kept; a ledger of an earlier version is refused.
import assert from 'node:assert/strict';
import test from 'node:test';
import { exportLedger, exportRecords, importLedger, LEDGER_FORMAT, LEDGER_TABLES, parseLedger } from '../scripts/lib/ledger.mjs';
import { changeRow, deleteRow, getRow, insertRow, listRows, LOCAL_TABLES, newGuid, nowIso, openDatabase, RECORD_TABLES, INDEX_TABLES } from '../scripts/lib/schema.mjs';
import { addBacklog, addItem, assign, NEEDS_SQLITE, openStore } from './helpers.mjs';

/** Fills a store with history: an event, a work session and the usage of a turn — each naming its entry by the codes of the entry —, a plan with its record, and a reserved number. The index is filled as well, to show that it does not travel. */
function fill(db) {
  const req = addItem(db, { code: 'REQ001' });
  const task = addItem(db, { kind: 'task', code: 'TASK1.1', rootId: req.id, parentId: req.id });
  const backlog = addBacklog(db, { name: 'Sprint 1' });
  const member = assign(db, backlog.id, req.id);
  const at = '2026-12-20T01:00:00.000Z';
  // The plan was made and last changed at the time the history begins, as a store of another day would hold it.
  db.prepare('UPDATE backlog SET created_at = ?, updated_at = ? WHERE id = ?').run(at, at, backlog.id);
  const event = insertRow(db, 'event', { id: newGuid(), item_id: task.id, kind: 'status', from_status: 'todo', to_status: 'doing', at, actor: 'agent', source: 'cli' });
  const work = insertRow(db, 'work_log', { id: newGuid(), item_id: task.id, actor: 'agent', source: 'cli', started_at: at });
  const turn = insertRow(db, 'usage', { id: newGuid(), item_id: task.id, root_id: req.id, turn: 1, started_at: at, ended_at: at, source: 'cli' });
  const reserved = insertRow(db, 'reservation', { req_code: 'REQ002', slug: 'demo' });
  return { req, task, backlog, member, event, work, turn, reserved };
}

const line = (table, data) => `${JSON.stringify({ format: LEDGER_FORMAT, table, data })}\n`;

test('账本：the ledger holds the history only — one record per line with the number of its format — sorted, and it repeats itself exactly', { skip: NEEDS_SQLITE }, () => {
  assert.deepEqual(LEDGER_TABLES, RECORD_TABLES);
  assert.deepEqual([...RECORD_TABLES], ['backlog', 'backlog_item', 'event', 'reservation', 'usage', 'work_log']);
  // The index is built again out of the documents and does not travel.
  assert.deepEqual([...INDEX_TABLES], ['item', 'item_file', 'link']);
  const db = openStore();
  fill(db);
  insertRow(db, 'item_file', { id: newGuid(), item_id: db.prepare('SELECT id FROM item').get().id, path: 'a.png', type: 'image', role: 'evidence', source: 'explicit' });
  const text = exportLedger(db);
  assert.equal(exportLedger(db), text);
  const records = text.split('\n').filter((entry) => entry !== '').map((entry) => JSON.parse(entry));
  assert.deepEqual(records.map((record) => record.table), ['backlog', 'backlog_item', 'event', 'reservation', 'usage', 'work_log']);
  for (const record of records) {
    assert.equal(record.format, 1);
    // A record names its entry by the codes of the entry, never by its identifier in the index.
    assert.equal('item_id' in record.data, false, record.table);
    assert.equal('root_id' in record.data, false, record.table);
    assert.equal('rev' in record.data, false, record.table);
  }
  assert.deepEqual(exportRecords(db).find((record) => record.table === 'event').data, { id: records[2].data.id, req_code: 'REQ001', code: 'TASK1.1', kind: 'status', from_status: 'todo', to_status: 'doing', at: '2026-12-20T01:00:00.000Z', actor: 'agent', source: 'cli', session_id: null, who: null, reason: null, from_substatus: null, to_substatus: null });
  // Within a table the records stand in the order of their identifiers, and an empty store gives an empty ledger.
  const identifiers = records.filter((record) => record.table === 'work_log').map((record) => record.data.id);
  assert.deepEqual(identifiers, [...identifiers].sort());
  assert.equal(exportLedger(openStore()), '');
});

test('账本：importing a ledger adds what the store does not hold, writes over what differs and leaves what is the same', { skip: NEEDS_SQLITE }, async () => {
  const source = openStore();
  const filled = fill(source);
  const text = exportLedger(source);
  // The records need the entry they name only by its codes: an empty store takes them all.
  const target = openStore();
  assert.deepEqual(importLedger(target, text), { inserted: 6, updated: 0, unchanged: 0, both: 0, markers: 0, conflicts: [] });
  assert.equal(exportLedger(target), text);
  assert.deepEqual(importLedger(target, text), { inserted: 0, updated: 0, unchanged: 6, both: 0, markers: 0, conflicts: [] });
  // A record the store lacks is added; a work session the ledger states as ended is written over the open one.
  deleteRow(target, 'work_log', filled.work.id);
  assert.deepEqual(importLedger(target, text), { inserted: 1, updated: 0, unchanged: 5, both: 0, markers: 0, conflicts: [] });
  const { item_id, root_id, ...record } = filled.work;
  const result = importLedger(target, line('work_log', { ...record, ended_at: '2026-12-20T02:00:00.000Z' }));
  assert.deepEqual([result.inserted, result.updated, result.unchanged], [0, 1, 0]);
  assert.equal(getRow(target, 'work_log', filled.work.id).ended_at, '2026-12-20T02:00:00.000Z');
  // A record read from a line holds no identifier of the index: the store has the work session without one until its index is built again.
  assert.equal(getRow(target, 'work_log', filled.work.id).item_id, null);
  // The lines of a ledger may come in any order: a plan is read before the record that puts a requirement in it.
  const reversed = openStore();
  assert.deepEqual(importLedger(reversed, text.trim().split('\n').reverse().join('\n')).inserted, 6);
  assert.equal(exportLedger(reversed), text);
});

test('冲突：a ledger that holds both sides of a merge Git could not make is read on both sides and kept as one record', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { work, backlog } = fill(db);
  // One side ended the work session and the other did not; one side renamed the plan later than the other.
  const { item_id: workItem, root_id: workRoot, ...workRecord } = work;
  const { item_id: planItem, root_id: planRoot, ...backlogRecord } = backlog;
  const ended = line('work_log', { ...workRecord, ended_at: '2026-12-20T02:00:00.000Z' });
  const open = line('work_log', { ...workRecord, note: 'still at it' });
  const renamedEarly = line('backlog', { ...backlogRecord, name: 'Sprint 1 (A)', updated_at: '2026-12-20T01:30:00.000Z' });
  const renamedLate = line('backlog', { ...backlogRecord, name: 'Sprint 1 (B)', updated_at: '2026-12-20T03:00:00.000Z' });
  const text = [line('event', { id: newGuid(), req_code: 'REQ001', code: 'TASK1.1', kind: 'work', at: nowIso(), actor: 'agent', source: 'cli' }), `<<<<<<< HEAD\n${ended}${renamedEarly}=======\n${open}${renamedLate}>>>>>>> other\n`].join('');
  const result = importLedger(db, text);
  assert.deepEqual([result.inserted, result.updated, result.unchanged, result.both, result.markers, result.conflicts], [1, 2, 0, 2, 1, []]);
  // The time that only moves forward is the later one; the column only one side states is kept; the name is the one updated last.
  const merged = getRow(db, 'work_log', work.id);
  assert.deepEqual([merged.ended_at, merged.note], ['2026-12-20T02:00:00.000Z', 'still at it']);
  assert.equal(getRow(db, 'backlog', backlog.id).name, 'Sprint 1 (B)');
  // Two versions that say the same are one record.
  assert.deepEqual(importLedger(openStore(), `${ended}${ended}`).both, 0);
  assert.equal(parseLedger(text).markers, 1);
});

test('旧格式：a ledger written before the format was numbered is refused before anything is written', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  fill(db);
  const before = exportLedger(db);
  const old = `${JSON.stringify({ table: 'event', id: newGuid(), rev: 1, data: { id: newGuid(), item_id: newGuid(), kind: 'created', at: nowIso(), actor: 'agent', source: 'cli' } })}\n`;
  assert.throws(() => importLedger(db, old), /^Error: ledger line 1: a record without the number of its format — the ledger was written by an earlier version of this skill, and its data is not converted\. Create a new workspace, or delete the directory \.asdm\/workspace\/\.data\/ and run `asdm-backlogs init` again, then arrange the existing documents as the manual says\. Nothing was changed$/);
  // A ledger of a format this version does not read is refused as well.
  assert.throws(() => importLedger(db, `${JSON.stringify({ format: 2, table: 'event', data: { id: newGuid() } })}\n`), /ledger line 1: the ledger states format 2, and this version of the skill reads format 1/);
  assert.equal(exportLedger(db), before);
});

test('读不出：what is not a record of a table of the ledger stops the reading with the line it is on, and nothing is written', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { req } = fill(db);
  const before = exportLedger(db);
  const event = { id: newGuid(), req_code: 'REQ001', code: 'TASK1.1', kind: 'created', at: nowIso(), actor: 'agent', source: 'cli' };
  assert.throws(() => importLedger(db, `${line('event', event)}{not json`), /ledger line 2: not JSON/);
  assert.throws(() => importLedger(db, '[1, 2]\n'), /ledger line 1: not a record/);
  // The index, the sessions of the board and the reading progress of the usage are no tables of the ledger.
  for (const table of ['item', 'link', 'item_file', 'session', 'usage_progress', 'meta']) {
    assert.throws(() => importLedger(db, line(table, { id: newGuid(), code: 'REQ001' })), new RegExp(`ledger line 1: not a table of the ledger: ${table}`), table);
  }
  assert.throws(() => importLedger(db, `${JSON.stringify({ format: 1, table: 'event' })}\n`), /ledger line 1: no data/);
  assert.throws(() => importLedger(db, line('event', { ...event, id: undefined })), /ledger line 1: no id/);
  assert.throws(() => importLedger(db, line('reservation', { slug: 'demo' })), /ledger line 1: no req_code/);
  assert.equal(exportLedger(db), before);
  // Blank lines are nothing; the parsing alone reads no store.
  assert.deepEqual(parseLedger(`${line('event', event)}\n\n  \n`), { records: [{ table: 'event', data: event }], markers: 0 });
  assert.deepEqual(parseLedger(''), { records: [], markers: 0 });
});

test('指向：a record that names a record the store does not hold is reported, and the other records are imported', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { backlog } = fill(db);
  const event = { id: newGuid(), req_code: 'REQ001', code: 'TASK1.1', kind: 'created', at: nowIso(), actor: 'agent', source: 'cli' };
  const stray = { id: newGuid(), backlog_id: newGuid(), req_code: 'REQ001', added_at: nowIso() };
  const result = importLedger(db, `${line('backlog_item', stray)}${line('event', event)}`);
  assert.deepEqual([result.inserted, result.conflicts.length], [1, 1]);
  assert.deepEqual([result.conflicts[0].table, result.conflicts[0].id, result.conflicts[0].reason], ['backlog_item', stray.id, 'reference']);
  assert.equal(getRow(db, 'event', event.id).code, 'TASK1.1');
  // A plan that is there takes the record.
  assert.equal(importLedger(db, line('backlog_item', { ...stray, backlog_id: backlog.id })).inserted, 1);
});

test('本地：the sessions the board starts and the reading progress of the usage stay in the store', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { task } = fill(db);
  const session = insertRow(db, 'session', { id: newGuid(), item_id: task.id, action: 'execute', status: 'ended', started_at: nowIso() });
  const progress = insertRow(db, 'usage_progress', { agent_session_id: 's1', offset: 10, size: 10, read_at: nowIso() });
  const text = exportLedger(db);
  assert.equal(text.includes('"table":"session"'), false);
  assert.equal(text.includes('usage_progress'), false);
  assert.equal(text.includes('"detail"'), false);
  assert.deepEqual(LOCAL_TABLES, ['session', 'usage_progress']);
  assert.ok(session.id !== undefined && progress.agent_session_id === 's1');
});
