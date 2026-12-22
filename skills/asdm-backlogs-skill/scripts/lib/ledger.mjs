// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The ledger of the personal mode: the records of the tracking store as JSON Lines that travel through Git.
import { columnsOf, getRow, insertRow, listRows, primaryKeyOf, RECORD_TABLES, replaceRow, transaction } from './schema.mjs';

/** The tables the ledger holds: the ones whose records carry a revision number — the usage of the turns of a conversation among them. The sessions the board starts (`session`) and the reading progress of the usage (`usage_progress`) carry none: they stay in the local store, and a line that names their table is not read. */
export const LEDGER_TABLES = [...RECORD_TABLES];

// Items are applied from the top level down, so that a parent is in the store
// before a record names it — a step comes last because it belongs to a task or
// to a Hotfix entry; the other tables follow. An event, a work session, a
// file linked to an item and the usage of a turn name the item, so they come
// after the items as well.
const ITEM_LEVEL = ['req', 'ft', 'task', 'hotfix', 'step'];
const TABLE_LEVEL = { backlog: 10, backlog_item: 11, link: 12, event: 13, work_log: 14, item_file: 15, usage: 16 };

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function identityOf(table, row) {
  const key = {};
  for (const column of primaryKeyOf(table)) key[column] = row[column];
  return key;
}

/** The columns that identify a row, joined into one text that sorts in a defined order. */
function identifierOf(table, row) {
  return primaryKeyOf(table).map((column) => String(row[column])).join('|');
}

/**
 * The records of the store, one per row of the tables that carry a revision
 * number: `{ table, id, rev, data }`, where `data` is the row as it is
 * stored. A link has no identifier of its own, so its record has no `id`.
 * The records are sorted by table and by identifier, so that the same
 * content always gives the same sequence.
 */
export function exportRecords(db) {
  const records = [];
  for (const table of LEDGER_TABLES) {
    const rows = [...listRows(db, table)].sort((a, b) => compare(identifierOf(table, a), identifierOf(table, b)));
    for (const row of rows) {
      const record = { table };
      if (primaryKeyOf(table).length === 1) record.id = row[primaryKeyOf(table)[0]];
      record.rev = row.rev;
      record.data = row;
      records.push(record);
    }
  }
  return records;
}

/** The ledger of the store as JSON Lines, one record per line, each line ending with a newline. */
export function exportLedger(db) {
  return exportRecords(db).map((record) => `${JSON.stringify(record)}\n`).join('');
}

/**
 * Reads the lines of a ledger into records. Blank lines are skipped. A line
 * that is not a record of a table the ledger holds stops the reading with an
 * error that names the line; nothing is read from a store here.
 */
export function parseLedger(text) {
  const records = [];
  String(text ?? '').split(/\r?\n/).forEach((line, index) => {
    if (line.trim() === '') return;
    const where = `ledger line ${index + 1}`;
    let record;
    try {
      record = JSON.parse(line);
    } catch (error) {
      throw new Error(`${where}: not JSON (${error.message})`);
    }
    if (record === null || typeof record !== 'object' || Array.isArray(record)) throw new Error(`${where}: not a record`);
    const { table, data } = record;
    if (!LEDGER_TABLES.includes(table)) throw new Error(`${where}: not a table of the ledger: ${table}`);
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${where}: no data`);
    const rev = data.rev ?? record.rev;
    if (!Number.isInteger(rev) || rev < 1) throw new Error(`${where}: no revision number`);
    if (record.rev !== undefined && record.rev !== rev) throw new Error(`${where}: the revision ${record.rev} of the line is not the revision ${rev} of the record`);
    for (const column of primaryKeyOf(table)) {
      if (data[column] === undefined || data[column] === null) throw new Error(`${where}: no ${column}`);
    }
    if (table === 'item' && !ITEM_LEVEL.includes(data.kind)) throw new Error(`${where}: no known kind: ${data.kind}`);
    records.push({ table, rev, data });
  });
  return records;
}

function levelOf(record) {
  return record.table === 'item' ? ITEM_LEVEL.indexOf(record.data.kind) : TABLE_LEVEL[record.table];
}

/** The order in which records are applied: items from the top level down, then backlogs, their records and the links. */
function byDependency(a, b) {
  return compare(levelOf(a), levelOf(b)) || compare(identifierOf(a.table, a.data), identifierOf(b.table, b.data));
}

/** The other record that is not deleted and holds the code of an item, or `undefined` when the code is free. */
function codeHolder(db, data) {
  if (data.deleted_at !== null && data.deleted_at !== undefined) return undefined;
  const requirement = data.kind === 'req';
  const sql = requirement
    ? "SELECT id FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NULL AND id <> ?"
    : "SELECT id FROM item WHERE kind <> 'req' AND root_id = ? AND code = ? AND deleted_at IS NULL AND id <> ?";
  const row = db.prepare(sql).get(...(requirement ? [data.code, data.id] : [data.root_id, data.code, data.id]));
  return row === undefined ? undefined : row.id;
}

function sameContent(db, table, data, existing) {
  return columnsOf(db, table).every((column) => (data[column] === undefined ? null : data[column]) === (existing[column] === undefined ? null : existing[column]));
}

function constraintConflict(error) {
  const message = String(error?.message ?? error);
  if (/UNIQUE constraint failed/.test(message)) return { reason: 'code', message };
  if (/FOREIGN KEY constraint failed/.test(message)) return { reason: 'reference', message: 'it names a record that is not in the store' };
  return undefined;
}

/**
 * The data of a record as the store can take it: a plan of a ledger written
 * before the table structure reached version 3 states a kind, which the store
 * no longer holds, and states no description, which every plan has now — it
 * starts without one, as a plan that was there before has none.
 */
function asStored(table, data) {
  if (table !== 'backlog' || (!('kind' in data) && data.description !== undefined)) return data;
  const rest = { ...data };
  delete rest.kind;
  if (rest.description === undefined) rest.description = '';
  return rest;
}

function applyRecord(db, record, result) {
  const { table, rev } = record;
  const data = asStored(table, record.data);
  const described = { table, id: data.id, code: data.code ?? null };
  if (table === 'item') {
    const holder = codeHolder(db, data);
    if (holder !== undefined) {
      result.conflicts.push({ ...described, reason: 'code', holder, message: `${data.code} belongs to another record (${holder})` });
      return;
    }
  }
  const key = identityOf(table, data);
  const existing = getRow(db, table, key);
  try {
    if (existing === undefined) {
      insertRow(db, table, data);
      result.inserted += 1;
    } else if (rev > existing.rev) {
      replaceRow(db, table, key, data);
      result.updated += 1;
    } else if (rev < existing.rev) {
      result.superseded += 1;
    } else if (sameContent(db, table, data, existing)) {
      result.unchanged += 1;
    } else {
      result.conflicts.push({ ...described, reason: 'content', rev, message: `revision ${rev} differs from the record in the store` });
    }
  } catch (error) {
    const conflict = constraintConflict(error);
    if (conflict === undefined) throw error;
    result.conflicts.push({ ...described, ...conflict });
  }
}

/**
 * Imports a ledger into the store in one transaction. A record that is not
 * in the store is inserted; a record with a larger revision number replaces
 * the one in the store; one with a smaller revision number leaves the store
 * as it is. The same revision number with different content is a conflict.
 * A record whose requirement code is taken, or that names a record which is
 * not in the store, is a conflict as well; the other records are imported.
 * A ledger that cannot be read stops the import before anything is written.
 */
export function importLedger(db, text) {
  const records = parseLedger(text);
  return transaction(db, () => {
    const result = { inserted: 0, updated: 0, unchanged: 0, superseded: 0, conflicts: [] };
    for (const record of [...records].sort(byDependency)) applyRecord(db, record, result);
    return result;
  });
}
