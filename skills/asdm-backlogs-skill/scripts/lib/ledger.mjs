// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The ledger of the personal mode: the history of the tracking store as JSON Lines that travels through Git. A line is a record with the number of its format; a record is appended and never revised, so there are no revision numbers and no rules of conflict. When Git could not merge two versions of the ledger, the file holds both sides between markers: a run of `sync` reads both, keeps every record and writes the ledger out again.
import { columnsOf, getRow, insertRow, primaryKeyOf, RECORD_TABLES, replaceRow, transaction } from './schema.mjs';

/** The tables the ledger holds: the history of the suite. The index — the entries, the files linked to them and their links — is built again out of the documents by every run of `sync` and does not travel. The sessions the board starts (`session`) and the reading progress of the usage (`usage_progress`) stay in the local store as well: a line that names them is not read. */
export const LEDGER_TABLES = [...RECORD_TABLES];

/** The number of the format of a line of the ledger. A line without it was written before the format was numbered, by a version of the skill whose data is not converted. */
export const LEDGER_FORMAT = 1;

// The columns of the history that name an entry by its identifier in the index
// while some callers still do (see the note on the version in `schema.mjs`).
// They are not written to the ledger: the identifier is not the same in
// another clone of the workspace. The codes of the entry — the code of its
// requirement and its own — are, and they travel.
const LOCAL_ONLY = ['item_id', 'root_id'];

// The times of a record that only move forward: the end of a work session, the
// removal of a requirement from a plan, the last activity of a work session.
// When two versions of a record are kept, the one that states such a time
// takes precedence for it.
const FORWARD = ['ended_at', 'removed_at', 'deleted_at', 'last_activity_at'];

// The line Git writes at the start of a block it could not merge, the line between the two sides and the line at its end.
const MARKER = /^(?:<{7}|>{7})(?: |$)|^={7}$/;

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The key that identifies a row of a table in the store and in the ledger. */
function identityOf(table, data) {
  const key = {};
  for (const column of primaryKeyOf(table)) key[column] = data[column];
  return key;
}

/** The columns that identify a row, joined into one text that sorts in a defined order. */
function identifierOf(table, row) {
  return primaryKeyOf(table).map((column) => String(row[column])).join('|');
}

/** The data of a record of the ledger: the row without the columns that name an entry by its identifier in the index. */
function dataOf(row) {
  const data = {};
  for (const [column, value] of Object.entries(row)) if (!LOCAL_ONLY.includes(column)) data[column] = value;
  return data;
}

/**
 * The records of the store, one per row of the tables of the history:
 * `{ format, table, data }`, where `data` is the row as it is stored. The
 * records are sorted by table and by identifier, so that the same content
 * always gives the same sequence.
 */
export function exportRecords(db) {
  const records = [];
  for (const table of LEDGER_TABLES) {
    const rows = db.prepare(`SELECT * FROM ${table}`).all().sort((a, b) => compare(identifierOf(table, a), identifierOf(table, b)));
    for (const row of rows) records.push({ format: LEDGER_FORMAT, table, data: dataOf(row) });
  }
  return records;
}

/** The ledger of the store as JSON Lines, one record per line, each line ending with a newline. */
export function exportLedger(db) {
  return exportRecords(db).map((record) => `${JSON.stringify(record)}\n`).join('');
}

/** The error that refuses a ledger of a version whose data is not converted: nothing is read, and the way to a ledger of this format is named. */
function oldLedger(where) {
  return new Error(`${where}: a record without the number of its format — the ledger was written by an earlier version of this skill, and its data is not converted. Create a new workspace, or delete the directory .asdm/workspace/.data/ and run \`asdm-backlogs init\` again, then arrange the existing documents as the manual says. Nothing was changed`);
}

/**
 * Reads the lines of a ledger into records. Blank lines are skipped. The
 * lines Git wrote around two versions it could not merge are skipped as well
 * and counted in `markers`: both versions are read, and keeping them is for
 * the import. A line that is not a record of a table the ledger holds stops
 * the reading with an error that names the line; nothing is read from a
 * store here. A record of the format of an earlier version is refused.
 */
export function parseLedger(text) {
  const records = [];
  let markers = 0;
  String(text ?? '').split(/\r?\n/).forEach((line, index) => {
    if (line.trim() === '') return;
    const where = `ledger line ${index + 1}`;
    // The line that opens a block counts it; the line between the two sides and the one that closes it belong to the same block.
    if (MARKER.test(line)) {
      if (line.startsWith('<')) markers += 1;
      return;
    }
    let record;
    try {
      record = JSON.parse(line);
    } catch (error) {
      throw new Error(`${where}: not JSON (${error.message})`);
    }
    if (record === null || typeof record !== 'object' || Array.isArray(record)) throw new Error(`${where}: not a record`);
    if (record.format === undefined) throw oldLedger(where);
    if (record.format !== LEDGER_FORMAT) throw new Error(`${where}: the ledger states format ${record.format}, and this version of the skill reads format ${LEDGER_FORMAT}`);
    const { table, data } = record;
    if (!LEDGER_TABLES.includes(table)) throw new Error(`${where}: not a table of the ledger: ${table}`);
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${where}: no data`);
    for (const column of primaryKeyOf(table)) {
      if (data[column] === undefined || data[column] === null) throw new Error(`${where}: no ${column}`);
    }
    records.push({ table, data });
  });
  return { records, markers };
}

function sameRecord(db, table, data, existing) {
  return columnsOf(db, table).every((column) => (data[column] === undefined ? null : data[column]) === (existing[column] === undefined ? null : existing[column]));
}

/** The later of two times; one that is not stated loses. */
const later = (a, b) => (a === undefined || a === null ? b : b === undefined || b === null ? a : a >= b ? a : b);

/**
 * One record out of several versions of it that the ledger kept. The version
 * that was updated last is the base — the first one when the table states no
 * time of update; a column only one version states is taken from it — an
 * empty text states nothing —, and a time that only moves forward is the
 * later one. `differing` says whether the versions said different things at
 * all.
 */
function mergeVersions(db, table, versions) {
  const first = versions[0].data;
  const differing = !versions.every((version) => sameRecord(db, table, version.data, first));
  if (!differing) return { data: first, differing: false };
  let base = first;
  if (columnsOf(db, table).includes('updated_at')) {
    for (const version of versions.slice(1)) if (version.data.updated_at !== undefined && later(base.updated_at, version.data.updated_at) === version.data.updated_at && version.data.updated_at !== base.updated_at) base = version.data;
  }
  const merged = { ...base };
  for (const version of versions) {
    for (const [column, value] of Object.entries(version.data)) {
      if (FORWARD.includes(column)) merged[column] = later(merged[column], value);
      else if (merged[column] === undefined || merged[column] === null || merged[column] === '') merged[column] = value;
    }
  }
  return { data: merged, differing: true };
}

/**
 * Imports a ledger into the store in one transaction: a record the store
 * does not hold is inserted; one the store holds already is written over it
 * when the ledger states a later time than the store — a session that ended
 * elsewhere —, and left as it is when it states the same or something that
 * the store went beyond since the ledger was exported.
 * Several versions of one record — the two sides of a merge Git could not
 * make — are kept as one: what one side states is taken, and a time that
 * only moves forward is the later one. A record that names a row of another
 * table that is not in the store is a conflict, and the other records are
 * imported all the same. A ledger that cannot be read stops the import
 * before anything is written. Returns how many records were inserted,
 * written over an existing row, found the same already, and kept from both
 * sides, and how many blocks of markers the ledger held.
 */
// The latest time a record of the history states — over every column that names a time apart from the creation, which is no change —, as an ISO string or an empty string when it states none; two such strings compare in the order of time.
const latest = (row) => Object.entries(row ?? {}).filter(([column, value]) => column.endsWith('_at') && column !== 'created_at' && typeof value === 'string').map(([, value]) => value).sort().at(-1) ?? '';

export function importLedger(db, text) {
  const { records, markers } = parseLedger(text);
  return transaction(db, () => {
    const result = { inserted: 0, updated: 0, unchanged: 0, both: 0, markers, conflicts: [] };
    // The records of one row together, in the order of the tables: a plan comes before the record that puts a requirement in it.
    const groups = new Map();
    for (const record of records) {
      const key = `${LEDGER_TABLES.indexOf(record.table)}|${identifierOf(record.table, record.data)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    }
    for (const group of [...groups.entries()].sort((a, b) => compare(a[0], b[0])).map(([, group]) => group)) {
      const table = group[0].table;
      const kept = group.length === 1 ? { data: group[0].data, differing: false } : mergeVersions(db, table, group);
      const data = kept.data;
      const identity = identityOf(table, data);
      const existing = getRow(db, table, identity);
      const described = { table, id: data.id ?? null, code: data.code ?? null };
      try {
        if (existing === undefined) {
          insertRow(db, table, data);
          result.inserted += 1;
        } else if (sameRecord(db, table, data, existing) || latest(data) <= latest(existing)) {
          // A row the store holds stays as it is unless the ledger states something later: the ledger is an export of the history, and a row written here since that export is the newer one.
          result.unchanged += 1;
        } else {
          replaceRow(db, table, identity, data);
          result.updated += 1;
        }
      } catch (error) {
        if (!/FOREIGN KEY constraint failed/.test(String(error?.message ?? error))) throw error;
        result.conflicts.push({ ...described, reason: 'reference', message: 'it names a record that is not in the store' });
      }
      if (kept.differing) result.both += 1;
    }
    return result;
  });
}
