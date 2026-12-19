// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { exportLedger, exportRecords, importLedger, parseLedger } from '../scripts/lib/ledger.mjs';
import { changeRow, getRow, listRows, newGuid, setMeta } from '../scripts/lib/schema.mjs';
import { addBacklog, addItem, assign, link, NEEDS_SQLITE, openStore } from './helpers.mjs';

/** Fills a store with records in every table the ledger holds. */
function fill(db) {
  const reqA = addItem(db, { code: 'REQ001' });
  const reqB = addItem(db, { code: 'REQ002' });
  const feature = addItem(db, { kind: 'ft', code: 'FT01', rootId: reqB.id, parentId: reqB.id });
  const task = changeRow(db, 'item', addItem(db, { kind: 'task', code: 'TASK1.1', rootId: reqB.id, parentId: feature.id }).id, { status: 'doing' });
  addItem(db, { kind: 'step', code: 'STEP1.1.1', rootId: reqB.id, parentId: task.id });
  const backlog = addBacklog(db, { name: 'Sprint 1' });
  assign(db, backlog.id, reqA.id);
  link(db, task.id, reqA.id);
  return { reqA, reqB, feature, task, backlog };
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
  assert.equal(first.trim().split('\n').length, 8);
  const records = exportRecords(db);
  assert.deepEqual(records.map((record) => record.table), ['backlog', 'backlog_item', 'item', 'item', 'item', 'item', 'item', 'link']);
  const ids = records.filter((record) => record.table === 'item').map((record) => record.id);
  assert.deepEqual(ids, [...ids].sort());
  assert.deepEqual(Object.keys(records[0]), ['table', 'id', 'rev', 'data']);
  assert.deepEqual(Object.keys(records[7]), ['table', 'rev', 'data']);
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
  assert.deepEqual(importLedger(target, text), { inserted: 8, ...NOTHING });
  assert.equal(exportLedger(target), text);
  assert.deepEqual(exportRecords(target), exportRecords(source));
  // A second import of the same ledger changes nothing.
  assert.deepEqual(importLedger(target, text), { inserted: 0, ...NOTHING, unchanged: 8 });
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
