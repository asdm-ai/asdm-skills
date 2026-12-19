// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The tracking store of ASDM backlogs on node:sqlite: the tables, their indexes and the meta table.
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Node.js ships `node:sqlite` from 22.13 on. This module can be loaded without
// it; opening a store then reports what is missing.
let DatabaseSync;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  DatabaseSync = undefined;
}

/**
 * The version of the table structure in this module; `meta.schema_version`
 * holds it. Version 2 lets an item be a Hotfix entry (`hotfix`). Version 3
 * lets a plan hold a description and a period, and a plan no longer has a
 * kind.
 */
export const SCHEMA_VERSION = 3;

/** The kinds of the four levels of an item, and the Hotfix entry that belongs to a requirement like a feature does. */
export const ITEM_KINDS = ['req', 'ft', 'task', 'step', 'hotfix'];

/** The statuses an item can take; a step only takes `todo` and `done`. */
export const ITEM_STATUSES = ['todo', 'doing', 'done', 'blocked', 'cancelled'];

/** The statuses of a plan — planning, in progress and completed. */
export const BACKLOG_STATUSES = ['planning', 'active', 'closed'];

/** The types of a link between two items. */
export const LINK_TYPES = ['depends_on', 'relates_to'];

/** The tables that hold records with a revision number, sorted by name; the ledger exports them in this order. */
export const RECORD_TABLES = ['backlog', 'backlog_item', 'item', 'link'];

/** Every table of the store. */
export const TABLES = ['meta', ...RECORD_TABLES];

// A requirement's code is unique among the records that are not deleted; the codes of the
// other three levels are unique inside one requirement. A requirement has at most one
// record that was not removed from a backlog.
// The columns of the item table, apart from its name: the table is created from them, and so is the table that replaces it in a migration.
const ITEM_COLUMNS = `
  id         TEXT PRIMARY KEY,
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
  updated_at TEXT NOT NULL
`;

// The columns of the plan table: the table is created from them, and so is the table that replaces it in a migration.
// A plan has a name and a description, a period of two days, a status and no kind — what a plan is for is stated in its name.
const BACKLOG_COLUMNS = `
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  starts_on   TEXT,
  ends_on     TEXT,
  status      TEXT NOT NULL CHECK (status IN ('planning', 'active', 'closed')),
  rev         INTEGER NOT NULL DEFAULT 1 CHECK (rev >= 1),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS item (${ITEM_COLUMNS});

CREATE UNIQUE INDEX IF NOT EXISTS item_req_code
  ON item (code) WHERE kind = 'req' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS item_child_code
  ON item (root_id, code) WHERE kind <> 'req' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS item_parent ON item (parent_id);
CREATE INDEX IF NOT EXISTS item_root ON item (root_id);

CREATE TABLE IF NOT EXISTS backlog (${BACKLOG_COLUMNS});

CREATE TABLE IF NOT EXISTS backlog_item (
  id         TEXT PRIMARY KEY,
  backlog_id TEXT NOT NULL REFERENCES backlog (id),
  item_id    TEXT NOT NULL REFERENCES item (id),
  added_at   TEXT NOT NULL,
  removed_at TEXT,
  rev        INTEGER NOT NULL DEFAULT 1 CHECK (rev >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS backlog_item_open
  ON backlog_item (backlog_id, item_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS backlog_item_item ON backlog_item (item_id);

CREATE TABLE IF NOT EXISTS link (
  from_id    TEXT NOT NULL REFERENCES item (id),
  to_id      TEXT NOT NULL REFERENCES item (id),
  type       TEXT NOT NULL CHECK (type IN ('depends_on', 'relates_to')),
  rev        INTEGER NOT NULL DEFAULT 1 CHECK (rev >= 1),
  created_at TEXT NOT NULL,
  PRIMARY KEY (from_id, to_id, type)
);

CREATE INDEX IF NOT EXISTS link_to ON link (to_id);
`;

/** A new GUID, the identifier of a record. */
export function newGuid() {
  return randomUUID();
}

/** The current time in the ISO 8601 format the store uses. */
export function nowIso() {
  return new Date().toISOString();
}

/** The columns that identify a row of a table. */
export function primaryKeyOf(table) {
  switch (table) {
    case 'meta':
      return ['key'];
    case 'item':
    case 'backlog':
    case 'backlog_item':
      return ['id'];
    case 'link':
      return ['from_id', 'to_id', 'type'];
    default:
      throw new RangeError(`unknown table: ${table}`);
  }
}

function assertTable(table) {
  if (!TABLES.includes(table)) throw new RangeError(`unknown table: ${table}`);
}

const columnCache = new WeakMap();

/** The column names of a table, in the order the table declares them. */
export function columnsOf(db, table) {
  assertTable(table);
  let tables = columnCache.get(db);
  if (!tables) {
    tables = new Map();
    columnCache.set(db, tables);
  }
  let columns = tables.get(table);
  if (!columns) {
    columns = db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);
    tables.set(table, columns);
  }
  return columns;
}

/** Reads one value of the meta table; `undefined` when it is not set. */
export function getMeta(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row === undefined ? undefined : row.value;
}

/** Writes one value of the meta table. */
export function setMeta(db, key, value) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(String(key), String(value));
}

/** Every value of the meta table as a plain object. */
export function readMeta(db) {
  const meta = {};
  for (const row of db.prepare('SELECT key, value FROM meta ORDER BY key').all()) meta[row.key] = row.value;
  return meta;
}

/**
 * Brings a store of version 1 to version 2: the check of the column `kind`
 * has to allow `hotfix`, and SQLite replaces a check only by rebuilding the
 * table. The records are copied as they are; the indexes are created again;
 * the foreign keys are checked afterwards.
 */
function migrateToVersion2(db) {
  const foreignKeys = db.prepare('PRAGMA foreign_keys').get().foreign_keys;
  // The switch is a no-op inside a transaction, so it comes first.
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    transaction(db, () => {
      db.exec(`CREATE TABLE item_next (${ITEM_COLUMNS.replace(/REFERENCES item \(id\)/g, 'REFERENCES item_next (id)')})`);
      db.exec('INSERT INTO item_next SELECT * FROM item');
      db.exec('DROP TABLE item');
      db.exec('ALTER TABLE item_next RENAME TO item');
    });
  } finally {
    db.exec(`PRAGMA foreign_keys = ${foreignKeys === 0 ? 'OFF' : 'ON'}`);
  }
  db.exec(SCHEMA);
  const broken = db.prepare('PRAGMA foreign_key_check').all();
  if (broken.length > 0) throw new Error(`the migration to schema version 2 left ${broken.length} broken reference(s)`);
}

/**
 * Brings a store of version 2 to version 3: the plan table loses its column
 * `kind` and gains a description and a period. SQLite changes the columns of
 * a table only by rebuilding it. The records are copied — a plan starts
 * without a description and without a period; the indexes are created again;
 * the foreign keys are checked afterwards.
 */
function migrateToVersion3(db) {
  const foreignKeys = db.prepare('PRAGMA foreign_keys').get().foreign_keys;
  // The switch is a no-op inside a transaction, so it comes first.
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    transaction(db, () => {
      db.exec(`CREATE TABLE backlog_next (${BACKLOG_COLUMNS})`);
      db.exec("INSERT INTO backlog_next (id, name, description, starts_on, ends_on, status, rev, created_at, updated_at, deleted_at) SELECT id, name, '', NULL, NULL, status, rev, created_at, updated_at, deleted_at FROM backlog");
      db.exec('DROP TABLE backlog');
      db.exec('ALTER TABLE backlog_next RENAME TO backlog');
    });
  } finally {
    db.exec(`PRAGMA foreign_keys = ${foreignKeys === 0 ? 'OFF' : 'ON'}`);
  }
  db.exec(SCHEMA);
  const broken = db.prepare('PRAGMA foreign_key_check').all();
  if (broken.length > 0) throw new Error(`the migration to schema version 3 left ${broken.length} broken reference(s)`);
}

/**
 * Creates the tables and the indexes of the store and records the schema
 * version; a store of an earlier version is brought to this version step by
 * step.
 */
export function applySchema(db) {
  db.exec(SCHEMA);
  const version = getMeta(db, 'schema_version');
  if (version === undefined) {
    setMeta(db, 'schema_version', SCHEMA_VERSION);
    return;
  }
  if (Number(version) === SCHEMA_VERSION) return;
  if (Number(version) >= SCHEMA_VERSION) throw new Error(`the tracking store has schema version ${version}; this version of the skill reads version ${SCHEMA_VERSION}`);
  if (Number(version) < 2) migrateToVersion2(db);
  if (Number(version) < 3) migrateToVersion3(db);
  setMeta(db, 'schema_version', SCHEMA_VERSION);
}

/** The tables of the store are checked, not applied: a file that is not a store of this module's version is an error. */
function assertStore(db, file) {
  let version;
  try {
    version = getMeta(db, 'schema_version');
  } catch (error) {
    if (/no such table/.test(error.message)) version = undefined;
    else throw new Error(`the file ${file} is not a tracking store: ${error.message}`);
  }
  if (version === undefined) throw new Error(`the tracking store at ${file} has no table structure; run \`asdm-backlogs init\` on a workspace whose store can be written`);
  if (Number(version) !== SCHEMA_VERSION) {
    throw new Error(`the tracking store has schema version ${version}; this version of the skill reads version ${SCHEMA_VERSION}${Number(version) < SCHEMA_VERSION ? '. Run \`asdm-backlogs sync\` once: it brings the store to the version it reads' : ''}`);
  }
}

/**
 * Opens the tracking store at `file` (`:memory:` by default), creates the
 * table structure when it is missing and returns the database. With
 * `readOnly` the store is opened for reading only: nothing is created, and
 * the file has to be a store of the table structure of this module.
 */
export function openDatabase(file = ':memory:', { readOnly = false } = {}) {
  if (typeof file !== 'string' || file.length === 0) throw new TypeError('the path of the tracking store must be a string');
  if (!DatabaseSync) throw new Error('node:sqlite is not available; asdm-backlogs needs Node.js 22.13 or later');
  if (file !== ':memory:' && !readOnly) mkdirSync(dirname(file), { recursive: true });
  let db;
  try {
    db = readOnly ? new DatabaseSync(file, { readOnly: true }) : new DatabaseSync(file);
  } catch (error) {
    throw new Error(`the tracking store at ${file} cannot be opened: ${error.message}`);
  }
  db.exec('PRAGMA foreign_keys = ON');
  if (readOnly) {
    try {
      assertStore(db, file);
    } catch (error) {
      db.close();
      throw error;
    }
  } else {
    applySchema(db);
  }
  return db;
}

/**
 * Runs `fn` inside a transaction and returns its result; when the call fails, the
 * transaction is rolled back and the error is thrown. A call inside another
 * transaction joins it.
 */
export function transaction(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function keyOf(table, key) {
  const columns = primaryKeyOf(table);
  if (typeof key === 'string') key = { [columns[0]]: key };
  const values = columns.map((column) => key[column] ?? null);
  return { columns, values };
}

function whereOf(key) {
  return key.columns.map((column) => `${column} = ?`).join(' AND ');
}

function plain(row) {
  return row === undefined ? undefined : { ...row };
}

/** The row of a table that `key` names (the value of the identifying column, or an object of them); `undefined` when there is none. */
export function getRow(db, table, key) {
  assertTable(table);
  const identity = keyOf(table, key);
  return plain(db.prepare(`SELECT * FROM ${table} WHERE ${whereOf(identity)}`).get(...identity.values));
}

/** Every row of a table as an array of plain objects. */
export function listRows(db, table) {
  assertTable(table);
  return db.prepare(`SELECT * FROM ${table}`).all().map(plain);
}

function columnsFor(db, table, row) {
  const columns = columnsOf(db, table);
  for (const name of Object.keys(row)) {
    if (!columns.includes(name)) throw new RangeError(`${table} has no column ${name}`);
  }
  return columns;
}

/**
 * Inserts a row. Only the columns the table has are written; a revision number
 * (`rev`) and the times of a record default to their first values. Returns the row
 * as it is stored.
 */
export function insertRow(db, table, row) {
  const columns = columnsFor(db, table, row);
  const data = {};
  for (const name of columns) {
    if (row[name] !== undefined) data[name] = row[name] ?? null;
  }
  if (columns.includes('rev') && data.rev === undefined) data.rev = 1;
  const now = nowIso();
  if (columns.includes('created_at') && data.created_at === undefined) data.created_at = now;
  if (columns.includes('updated_at') && data.updated_at === undefined) data.updated_at = now;
  const names = Object.keys(data);
  db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...names.map((name) => data[name]));
  const identity = {};
  for (const column of primaryKeyOf(table)) identity[column] = data[column];
  return getRow(db, table, identity);
}

function assertRow(db, table, identity, before) {
  if (before === undefined) {
    throw new Error(`${table} has no row ${identity.columns.map((column, index) => `${column} ${identity.values[index]}`).join(', ')}`);
  }
}

/**
 * Changes a row as one change: the given columns are set, the revision number
 * goes up by one and the update time is written. Returns the row as it is
 * stored afterwards.
 */
export function changeRow(db, table, key, changes) {
  const columns = columnsFor(db, table, changes);
  const identity = keyOf(table, key);
  const before = getRow(db, table, key);
  assertRow(db, table, identity, before);
  const data = {};
  for (const name of columns) {
    if (changes[name] !== undefined) data[name] = changes[name] ?? null;
  }
  if (columns.includes('rev')) data.rev = before.rev + 1;
  if (columns.includes('updated_at')) data.updated_at = nowIso();
  const names = Object.keys(data);
  db.prepare(`UPDATE ${table} SET ${names.map((name) => `${name} = ?`).join(', ')} WHERE ${whereOf(identity)}`).run(...names.map((name) => data[name]), ...identity.values);
  return getRow(db, table, key);
}

/**
 * Overwrites a row with the columns of `row`, exactly as given; it is the import
 * of a ledger that brings a record in this way. Returns the row as it is stored.
 */
export function replaceRow(db, table, key, row) {
  const columns = columnsFor(db, table, row);
  const identity = keyOf(table, key);
  assertRow(db, table, identity, getRow(db, table, key));
  const names = columns.filter((name) => row[name] !== undefined);
  db.prepare(`UPDATE ${table} SET ${names.map((name) => `${name} = ?`).join(', ')} WHERE ${whereOf(identity)}`).run(...names.map((name) => row[name] ?? null), ...identity.values);
  return getRow(db, table, key);
}
