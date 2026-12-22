// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { exportLedger, exportRecords, importLedger, LEDGER_TABLES, parseLedger } from '../scripts/lib/ledger.mjs';
import { changeRow, getRow, insertRow, listRows, LOCAL_TABLES, newGuid, nowIso, RECORD_TABLES, setMeta } from '../scripts/lib/schema.mjs';
import { addBacklog, addItem, assign, link, NEEDS_SQLITE, openStore } from './helpers.mjs';

/** Fills a store with records in every table the ledger holds: the items, a plan with its record, a link, an event, a work session and a file linked to an item. */
function fill(db) {
  const reqA = addItem(db, { code: 'REQ001' });
  const reqB = addItem(db, { code: 'REQ002' });
  const feature = addItem(db, { kind: 'ft', code: 'FT01', rootId: reqB.id, parentId: reqB.id });
  const task = changeRow(db, 'item', addItem(db, { kind: 'task', code: 'TASK1.1', rootId: reqB.id, parentId: feature.id }).id, { status: 'doing' });
  addItem(db, { kind: 'step', code: 'STEP1.1.1', rootId: reqB.id, parentId: task.id });
  const backlog = addBacklog(db, { name: 'Sprint 1' });
  assign(db, backlog.id, reqA.id);
  link(db, task.id, reqA.id);
  const at = '2026-12-20T01:00:00.000Z';
  const event = insertRow(db, 'event', { id: newGuid(), item_id: task.id, kind: 'status', from_status: 'todo', to_status: 'doing', at, actor: 'agent', source: 'cli' });
  const work = insertRow(db, 'work_log', { id: newGuid(), item_id: task.id, actor: 'agent', source: 'cli', started_at: at });
  const file = insertRow(db, 'item_file', { id: newGuid(), item_id: reqB.id, path: '.asdm/workspace/backlogs/REQ002/a.png', type: 'image', role: 'evidence', source: 'explicit' });
  return { reqA, reqB, feature, task, backlog, event, work, file };
}

const NOTHING = { updated: 0, unchanged: 0, superseded: 0, conflicts: [] };

function requirement(code, id = newGuid()) {
  return { table: 'item', id, rev: 1, data: { id, kind: 'req', parent_id: null, root_id: id, code, path: '.', seq: 1, status: 'todo', doc_status: null } };
}

test('账本：the export is sorted by table and by identifier and repeats itself exactly', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  fill(db);
  const first = exportLedger(db);
  assert.equal(exportLedger(db), first);
  assert.ok(first.endsWith('\n'));
  assert.equal(first.trim().split('\n').length, 11);
  const records = exportRecords(db);
  // The tables come in the order of their names; the records of a table in the order of their identifiers.
  assert.deepEqual(records.map((record) => record.table), ['backlog', 'backlog_item', 'event', 'item', 'item', 'item', 'item', 'item', 'item_file', 'link', 'work_log']);
  const ids = records.filter((record) => record.table === 'item').map((record) => record.id);
  assert.deepEqual(ids, [...ids].sort());
  assert.deepEqual(Object.keys(records[0]), ['table', 'id', 'rev', 'data']);
  assert.deepEqual(Object.keys(records.find((record) => record.table === 'link')), ['table', 'rev', 'data']);
  assert.deepEqual(JSON.parse(first.split('\n')[0]), records[0]);
});

test('账本：the meta table is not part of the ledger', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  setMeta(db, 'lang', 'zh-CN');
  assert.equal(exportLedger(db), '');
  assert.deepEqual(exportRecords(db), []);
});

test('账本：an export imported into an empty store leaves the same records', { skip: NEEDS_SQLITE }, () => {
  const source = openStore();
  fill(source);
  const text = exportLedger(source);
  const target = openStore();
  assert.deepEqual(importLedger(target, text), { inserted: 11, ...NOTHING });
  assert.equal(exportLedger(target), text);
  assert.deepEqual(exportRecords(target), exportRecords(source));
  // A second import of the same ledger changes nothing.
  assert.deepEqual(importLedger(target, text), { inserted: 0, ...NOTHING, unchanged: 11 });
});

test('a record with a larger revision overwrites the older one', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { task } = fill(db);
  const result = importLedger(db, JSON.stringify({ table: 'item', id: task.id, rev: 5, data: { ...task, status: 'done', rev: 5 } }));
  assert.deepEqual(result, { inserted: 0, ...NOTHING, updated: 1 });
  const stored = getRow(db, 'item', task.id);
  assert.equal(stored.status, 'done');
  assert.equal(stored.rev, 5);
});

test('a record with a smaller revision leaves a newer record as it is', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { task } = fill(db);
  const result = importLedger(db, JSON.stringify({ table: 'item', id: task.id, rev: 1, data: { ...task, status: 'done', rev: 1 } }));
  assert.deepEqual(result, { inserted: 0, ...NOTHING, superseded: 1 });
  assert.equal(getRow(db, 'item', task.id).status, 'doing');
});

test('the same revision with different content is a conflict', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { task } = fill(db);
  const result = importLedger(db, JSON.stringify({ table: 'item', id: task.id, rev: task.rev, data: { ...task, status: 'done' } }));
  assert.deepEqual(result, { inserted: 0, ...NOTHING, conflicts: [{ table: 'item', id: task.id, code: 'TASK1.1', reason: 'content', rev: task.rev, message: `revision ${task.rev} differs from the record in the store` }] });
  assert.equal(getRow(db, 'item', task.id).status, 'doing');
});

test('a requirement code that is taken is a conflict, and the other records are imported', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { reqA } = fill(db);
  const taken = requirement('REQ001');
  const feature = { table: 'item', id: newGuid(), rev: 1, data: { id: null, kind: 'ft', parent_id: taken.id, root_id: taken.id, code: 'FT01', path: '.', seq: 1, status: 'todo', doc_status: null } };
  feature.data.id = feature.id;
  const backlog = { table: 'backlog', id: newGuid(), rev: 1, data: { id: null, name: 'Sprint 2', status: 'planning' } };
  backlog.data.id = backlog.id;
  const result = importLedger(db, [taken, feature, backlog].map((record) => JSON.stringify(record)).join('\n'));
  assert.equal(result.inserted, 1);
  assert.deepEqual(result.conflicts.map((conflict) => [conflict.reason, conflict.id]), [['code', taken.id], ['reference', feature.id]]);
  assert.equal(result.conflicts[0].holder, reqA.id);
  assert.match(result.conflicts[0].message, /REQ001 belongs to another record/);
  assert.ok(getRow(db, 'backlog', backlog.id));
  assert.equal(getRow(db, 'item', taken.id), undefined);
  assert.equal(getRow(db, 'item', feature.id), undefined);
  assert.equal(getRow(db, 'item', reqA.id).rev, 1);
});

test('a record that was deleted takes no code', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  fill(db);
  const deleted = requirement('REQ001');
  deleted.data.deleted_at = '2026-12-31T00:00:00.000Z';
  assert.deepEqual(importLedger(db, JSON.stringify(deleted)), { inserted: 1, ...NOTHING });
  assert.equal(getRow(db, 'item', deleted.id).deleted_at, '2026-12-31T00:00:00.000Z');
});

test('a link is found again by its three columns', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { task, reqA } = fill(db);
  const data = { from_id: task.id, to_id: reqA.id, type: 'depends_on', rev: 2 };
  const result = importLedger(db, JSON.stringify({ table: 'link', rev: 2, data }));
  assert.deepEqual(result, { inserted: 0, ...NOTHING, updated: 1 });
  assert.equal(getRow(db, 'link', { from_id: task.id, to_id: reqA.id, type: 'depends_on' }).rev, 2);
  assert.equal(listRows(db, 'link').length, 1);
  const missing = importLedger(db, JSON.stringify({ table: 'link', rev: 1, data: { from_id: task.id, to_id: newGuid(), type: 'relates_to', rev: 1 } }));
  assert.deepEqual(missing.conflicts.map((conflict) => conflict.reason), ['reference']);
});

test('a line that is not a record stops the import before anything is written', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  fill(db);
  const before = exportLedger(db);
  assert.throws(() => importLedger(db, `${JSON.stringify(requirement('REQ003'))}\n{not json`), /ledger line 2: not JSON/);
  assert.throws(() => importLedger(db, JSON.stringify({ table: 'meta', rev: 1, data: { key: 'lang', value: 'en' } })), /ledger line 1: not a table of the ledger/);
  assert.throws(() => importLedger(db, JSON.stringify({ table: 'item', rev: 1, data: { kind: 'req' } })), /ledger line 1: no id/);
  assert.throws(() => importLedger(db, JSON.stringify({ table: 'item', id: 'x', rev: 2, data: { id: 'x', kind: 'epic', rev: 1 } })), /ledger line 1: the revision 2/);
  assert.equal(exportLedger(db), before);
});

test('the lines of a ledger are read and blank lines are skipped', { skip: NEEDS_SQLITE }, () => {
  const records = parseLedger(`${JSON.stringify(requirement('REQ003'))}\n\n  \n`);
  assert.deepEqual(records.map((record) => [record.table, record.rev, record.data.code]), [['item', 1, 'REQ003']]);
  assert.deepEqual(parseLedger(''), []);
});

test('账本：a plan of a ledger written before the store reached version 3 states a kind; it is imported without it', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const id = newGuid();
  const data = { id, name: '迭代 1', kind: 'iteration', status: 'planning', rev: 1, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null };
  const record = { table: 'backlog', id, rev: 1, data };
  const result = importLedger(db, `${JSON.stringify(record)}\n`);
  assert.equal(result.inserted, 1);
  const plan = db.prepare('SELECT * FROM backlog WHERE id = ?').get(id);
  // The plan is in the store with what it states, without its kind, and without a description and a period.
  assert.deepEqual([plan.name, plan.status, plan.description, plan.starts_on, plan.ends_on], ['迭代 1', 'planning', '', null, null]);
  // The same ledger again changes nothing: the kind the line states is not part of the comparison.
  assert.deepEqual(importLedger(db, `${JSON.stringify(record)}\n`).unchanged, 1);
  // A record of a table that still holds the column is refused when it names a column the table does not have.
  assert.throws(() => importLedger(db, `${JSON.stringify({ table: 'backlog', id: newGuid(), rev: 1, data: { ...data, id: newGuid(), colour: 'red' } })}\n`), /backlog has no column colour/);
});

test('账本：the events, the work sessions and the files of an item travel with the ledger like the other records', { skip: NEEDS_SQLITE }, () => {
  const source = openStore();
  const { task, event, work, file } = fill(source);
  const text = exportLedger(source);
  const target = openStore();
  assert.deepEqual(importLedger(target, text), { inserted: 11, ...NOTHING });
  for (const [table, record] of [['event', event], ['work_log', work], ['item_file', file]]) {
    assert.deepEqual(getRow(target, table, record.id), record);
    assert.equal(exportRecords(target).find((entry) => entry.table === table && entry.id === record.id).rev, 1);
  }
  // The records of the three tables name their item, which the ledger brings in before them, whatever order the lines come in.
  const reversed = text.trim().split('\n').reverse().join('\n');
  const other = openStore();
  assert.deepEqual(importLedger(other, reversed), { inserted: 11, ...NOTHING });
  assert.deepEqual(getRow(other, 'event', event.id), event);
  // The revision number decides as for the other tables: a larger one replaces the record, the same number with other content is a conflict.
  const changed = importLedger(target, JSON.stringify({ table: 'work_log', id: work.id, rev: 2, data: { ...work, ended_at: '2026-12-20T02:00:00.000Z', rev: 2 } }));
  assert.deepEqual(changed, { inserted: 0, ...NOTHING, updated: 1 });
  assert.equal(getRow(target, 'work_log', work.id).ended_at, '2026-12-20T02:00:00.000Z');
  const conflict = importLedger(target, JSON.stringify({ table: 'event', id: event.id, rev: 1, data: { ...event, reason: 'changed' } }));
  assert.deepEqual(conflict.conflicts.map((entry) => [entry.table, entry.reason]), [['event', 'content']]);
  // A record of one of the three tables that names an item the store does not hold is a conflict, and a kind, an actor or a source the store does not know is refused by the table.
  const missing = importLedger(target, JSON.stringify({ table: 'item_file', id: newGuid(), rev: 1, data: { id: newGuid(), item_id: newGuid(), path: 'x', type: 'other', role: 'asset', source: 'explicit' } }));
  assert.deepEqual(missing.conflicts.map((entry) => entry.reason), ['reference']);
  const { data } = JSON.parse(text.split('\n').find((line) => line.includes('"table":"event"')));
  assert.throws(() => importLedger(target, JSON.stringify({ table: 'event', id: newGuid(), rev: 1, data: { ...data, id: newGuid(), kind: 'later' } })), /CHECK constraint failed/);
  // A ledger that was written before the store reached version 4 holds none of the three tables and is read as it is.
  const old = text.split('\n').filter((line) => !/"table":"(event|work_log|item_file)"/.test(line)).join('\n');
  const third = openStore();
  assert.deepEqual(importLedger(third, old), { inserted: 8, ...NOTHING });
  assert.deepEqual(listRows(third, 'event'), []);
});

test('账本：the sessions the board starts carry no revision number and stay out of the ledger; a work session travels with the session it names, and one of a ledger written before version 5 names none', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const { task, work } = fill(db);
  // The ledger holds the tables whose records carry a revision number; the table of the sessions is not among them, and neither is the reading progress of the usage.
  assert.deepEqual(LEDGER_TABLES, RECORD_TABLES);
  assert.deepEqual(LOCAL_TABLES, ['session', 'usage_progress']);
  assert.equal(LEDGER_TABLES.includes('session'), false);
  const before = exportLedger(db);
  const session = insertRow(db, 'session', { id: newGuid(), item_id: task.id, action: 'start', status: 'ended', started_at: nowIso(), ended_at: nowIso(), detail: '{"outcome":"success"}' });
  // A session in the store changes nothing in the ledger.
  assert.equal(exportLedger(db), before);
  assert.equal(exportRecords(db).some((record) => record.table === 'session'), false);
  assert.equal(listRows(db, 'session').length, 1);
  // A line that names the table of the sessions is not a record of the ledger, and nothing is read from such a ledger.
  assert.throws(() => parseLedger(`${before}{"table":"session","id":"${session.id}","data":${JSON.stringify(session)}}\n`), /ledger line \d+: not a table of the ledger: session/);
  // A work session travels with the session it names.
  const named = changeRow(db, 'work_log', work.id, { session_id: session.id });
  assert.deepEqual([named.session_id, named.rev], [session.id, 2]);
  const target = openStore();
  assert.deepEqual(importLedger(target, exportLedger(db)).conflicts, []);
  assert.equal(getRow(target, 'work_log', work.id).session_id, session.id);
  assert.equal(getRow(target, 'session', session.id), undefined);
  // A ledger written before the store reached version 5 states no session for a work session: the work session is imported without one.
  const line = exportLedger(db).split('\n').find((entry) => entry.includes('"table":"work_log"'));
  const record = JSON.parse(line);
  delete record.data.session_id;
  const earlier = openStore();
  importLedger(earlier, before);
  assert.deepEqual(importLedger(earlier, JSON.stringify(record)), { inserted: 0, ...NOTHING, updated: 1 });
  assert.equal(getRow(earlier, 'work_log', work.id).session_id, null);
  // Importing the same record again finds it unchanged: the session the line does not state is none, as the record in the store holds none.
  assert.deepEqual(importLedger(earlier, JSON.stringify(record)), { inserted: 0, ...NOTHING, unchanged: 1 });
});

test('账本：the usage of a turn travels with the ledger like the other records, and how far the records of a conversation were read stays in the local store', { skip: NEEDS_SQLITE }, () => {
  const source = openStore();
  const { reqB, feature, task } = fill(source);
  const before = exportLedger(source);
  // A turn of a session the board starts, and one of a conversation nobody started from the page that is attributed to no entry.
  const at = '2026-12-22T01:00:00.000Z';
  const turn = insertRow(source, 'usage', { id: newGuid(), item_id: task.id, root_id: reqB.id, session_id: 'sess-1', agent_session_id: 'agent-session-1', request_id: 'request-1', turn: 1, started_at: at, ended_at: at, model: 'glm-5.4', model_calls: 3, input_tokens: 30000, cache_hit_tokens: 28000, cache_miss_tokens: 2000, output_tokens: 600, thinking_tokens: 120, credit: 4.84, model_ms: 21000, source: 'ui-agent' });
  const loose = insertRow(source, 'usage', { id: newGuid(), root_id: null, agent_session_id: 'agent-session-2', request_id: 'request-2', turn: 1, started_at: at, ended_at: at, model: 'glm-5.4', model_calls: 1, input_tokens: 1000, output_tokens: 10, source: 'cli', credit: null });
  // Both records are in the ledger — the table comes after the files linked to an item and before the work sessions — and the reading progress is not.
  const records = exportRecords(source);
  assert.deepEqual(records.map((record) => record.table), ['backlog', 'backlog_item', 'event', 'item', 'item', 'item', 'item', 'item', 'item_file', 'link', 'usage', 'usage', 'work_log']);
  assert.equal(exportLedger(source).startsWith(before), false);
  const progress = insertRow(source, 'usage_progress', { agent_session_id: 'agent-session-1', file: '/records/agent-session-1.jsonl', offset: 4096, failed: null, read_at: nowIso() });
  assert.equal(exportRecords(source).some((record) => record.table === 'usage_progress'), false);
  assert.equal(exportLedger(source).split('\n').filter((line) => line.includes('usage_progress')).length, 0);
  // A line that names the table of the reading progress is not a record of the ledger.
  assert.throws(() => parseLedger(`${JSON.stringify({ table: 'usage_progress', data: progress })}\n`), /ledger line 1: not a table of the ledger: usage_progress/);
  // The records of the usage name their entries, which the ledger brings in before them; a record that names no entry travels as it is.
  const target = openStore();
  const reversed = exportLedger(source).trim().split('\n').reverse().join('\n');
  assert.deepEqual(importLedger(target, reversed), { inserted: 13, ...NOTHING });
  assert.deepEqual(getRow(target, 'usage', turn.id), turn);
  assert.deepEqual(getRow(target, 'usage', loose.id), loose);
  assert.equal(getRow(target, 'usage_progress', 'agent-session-1'), undefined);
  // The revision number decides as for the other tables: a turn that was read again with more calls replaces the record.
  const reread = { ...turn, model_calls: 4, input_tokens: 40000, complete: 0, rev: 2 };
  assert.deepEqual(importLedger(target, JSON.stringify({ table: 'usage', id: turn.id, rev: 2, data: reread })), { inserted: 0, ...NOTHING, updated: 1 });
  assert.equal(getRow(target, 'usage', turn.id).model_calls, 4);
  // A record that names an entry the store does not hold is a conflict; a source the table does not know is refused by the table.
  const missing = importLedger(target, JSON.stringify({ table: 'usage', id: newGuid(), rev: 1, data: { ...loose, id: newGuid(), agent_session_id: 'agent-session-3', item_id: newGuid() } }));
  assert.deepEqual(missing.conflicts.map((entry) => [entry.table, entry.reason]), [['usage', 'reference']]);
  assert.throws(() => importLedger(target, JSON.stringify({ table: 'usage', id: newGuid(), rev: 1, data: { ...loose, id: newGuid(), agent_session_id: 'agent-session-3', source: 'board' } })), /CHECK constraint failed/);
});
