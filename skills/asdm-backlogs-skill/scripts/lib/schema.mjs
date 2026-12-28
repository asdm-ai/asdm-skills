// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The tracking store of ASDM backlogs on node:sqlite: the tables, their indexes and the meta table.
import { createHash, randomUUID } from 'node:crypto';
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
 * holds it. Version 6 makes the store an index that is built again out of the
 * documents on every run of `sync`, and the history of the suite: the index
 * tables — the entries, their links and the files linked to them — can be
 * emptied at any time, and the history tables — the events, the work sessions,
 * the usage of the turns of a conversation, the sessions the board starts, the
 * plans and the reserved numbers — name an entry by the code of its
 * requirement and its own code, not by an identifier of the index. A work
 * session states when it was last active. A store of an earlier version is
 * not converted: a store of a version no migration starts from is refused
 * without a file being changed (Plan decision 64).
 *
 * Version 7 appends the columns of the sub-status of an entry — `substatus`
 * on the entries of the index, `from_substatus` and `to_substatus` on the
 * events (Plan decisions 92 and 93). A store of version 6 is brought to it
 * the first time it is opened for writing. The columns stand last in a store
 * that is created now as well, so that a migrated store and a new one hold
 * them in the same place.
 *
 * The columns of the index that callers still read: the identifier of an
 * entry in the index (`item_id`) — the history names an entry by its codes
 * and is pointed at the index again when it is built —, the order among
 * siblings (`seq`) — the requirements are ordered on the board — and the
 * mark of deletion (`deleted_at`). The status a document stated at the last
 * run went with the last caller that read it when the window of STEP4G.3.2
 * to STEP4G.7.2 closed: the documents are the one source of the status.
 */
export const SCHEMA_VERSION = 8;

/**
 * The migrations of the table structure, by the version a store states: each
 * brings a store of that version to the next one.
 */
const MIGRATIONS = {
  6: (db) => {
    db.exec('ALTER TABLE item ADD COLUMN substatus TEXT');
    db.exec('ALTER TABLE event ADD COLUMN from_substatus TEXT');
    db.exec('ALTER TABLE event ADD COLUMN to_substatus TEXT');
  },
  7: (db) => {
    db.exec('ALTER TABLE usage ADD COLUMN segment INTEGER NOT NULL DEFAULT 1');
    db.exec('DROP INDEX IF EXISTS usage_turn');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS usage_turn ON usage (agent_session_id, request_id, segment) WHERE agent_session_id IS NOT NULL AND request_id IS NOT NULL');
    // The usage read so far was attributed by the turn: every conversation whose record file is still there is read again from its beginning and attributed by the call (Plan decision 96).
    db.exec('UPDATE usage_progress SET offset = 0, size = 0');
  },
};

/**
 * The identifier an entry of the index takes while callers still name an entry by it: the same for the same entry on every run, as it is worked out of the code of the requirement and the code of the entry — the index is built again out of the documents, and the history that names an entry by its identifier keeps reaching it.
 */
export function entryId(reqCode, code) {
  const hex = createHash('sha256').update(`${reqCode}/${code}`, 'utf8').digest('hex');
  // Laid out as a UUID whose version says it was not made at random (version 8, RFC 9562).
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// How long a call on the store waits for a lock another process holds, in milliseconds — the board keeps the workspace in step while a command writes, and the other way round.
export const BUSY_TIMEOUT_MS = 5000;

/** The kinds of the four levels of an item, and the Hotfix entry that belongs to a requirement like a feature does. */
export const ITEM_KINDS = ['req', 'ft', 'task', 'step', 'hotfix'];

/** The statuses an item can take; a step only takes `todo` and `done`. */
export const ITEM_STATUSES = ['todo', 'doing', 'done', 'blocked', 'cancelled'];

/** The statuses of a plan — planning, in progress and completed. */
export const BACKLOG_STATUSES = ['planning', 'active', 'closed'];

/** The types of a link between two items. */
export const LINK_TYPES = ['depends_on', 'relates_to'];

/** The kinds of the events of an item: it was created, its status, its review, its schedule or its estimate changed, a work session was opened or closed by hand, it was deleted or restored. */
export const EVENT_KINDS = ['created', 'status', 'review', 'schedule', 'estimate', 'work', 'deleted', 'restored'];

/** Who brought about an event or a work session: an agent, a person — or unknown, as for a change that was read in a document. */
export const ACTORS = ['agent', 'human', 'unknown'];

/** Where an event or a work session comes from: the command line, the page of the board, an agent that the page set to work, a document, the ledger or the migration of the store; a work session also comes from an estimate of the presence of a person between two of their actions, or from the hours of work a person confirmed. */
export const SOURCES = ['cli', 'board', 'ui-agent', 'document', 'ledger', 'migration', 'estimate', 'confirm'];

/** The types of a file that is linked to an item, by what the file holds. */
export const FILE_TYPES = ['doc', 'report', 'evidence', 'image', 'other'];

/** The roles a file takes for the item it is linked to: a document of a requirement that is neither its Plan nor its Solution — a draft, for one — is a document. */
export const FILE_ROLES = ['solution', 'plan', 'feature', 'hotfix', 'review-log', 'document', 'evidence', 'test-report', 'screenshots', 'asset'];

/** How a file came to be linked to an item: by the convention of the directories, by a link in a document, or by a command that named it. */
export const FILE_SOURCES = ['convention', 'link', 'explicit'];

/** The sources of a usage record of a turn: an agent the page set to work, or the command line — a conversation nobody started from the page. */
export const USAGE_SOURCES = ['ui-agent', 'cli'];

/** The tables of the index: the entries, the files linked to them and their links. Every run of `sync` builds them again out of the documents; they can be emptied at any time, and they do not travel with the ledger. */
export const INDEX_TABLES = ['item', 'item_file', 'link'];

/** The tables of the history, in the order the ledger exports them: the plans and which requirements they hold, the events, the reserved numbers, the usage of the turns of a conversation and the work sessions. A record is appended and never has a revision number; the usage of the turns is among them because it is the base data for judging how work is done, and everyone who shares a workspace is to see it. */
export const RECORD_TABLES = ['backlog', 'backlog_item', 'event', 'reservation', 'usage', 'work_log'];

/** The tables that stay in the local store of the personal mode and do not travel with the ledger. The sessions the board starts are among them, and so is how far the records of a conversation were read for their usage. */
export const LOCAL_TABLES = ['session', 'usage_progress'];

/** Every table of the store. */
export const TABLES = ['meta', ...INDEX_TABLES, ...RECORD_TABLES, ...LOCAL_TABLES];

/** The statuses of a session the board starts: it waits in the queue, it runs, or it has ended. */
export const SESSION_STATUSES = ['queued', 'running', 'ended'];

/** The stages a session goes through: waiting for its turn, the assessment by an agent, waiting for a person to confirm, the commit through the command layer, the verification that follows it, and — for an execution — the agent at work. */
export const SESSION_STAGES = ['waiting', 'evaluating', 'confirming', 'committing', 'verifying', 'executing'];

// A requirement's code is unique among the records that are not deleted; the codes of the
// other levels are unique inside one requirement. A requirement has at most one
// record that was not removed from a backlog.
// The columns of the item table, apart from its name.
// The column of the sub-status is the last one: the migration of version 7 appends it to the stores that exist, and a store that is created now holds it in the same place (Plan decisions 92 and 93).
// The columns that state the estimate in hours, the planned period, the time the review passed, and the times of the actual start and completion: they are read by the callers that are not rewritten on the frontmatter yet and go with the steps that rewrite them; the documents state all of it.
const ITEM_TRACKING_COLUMNS = [
  ['estimate_hours', 'REAL'],
  ['planned_start_at', 'TEXT'],
  ['planned_end_at', 'TEXT'],
  ['reviewed_at', 'TEXT'],
  ['started_at', 'TEXT'],
  ['done_at', 'TEXT'],
  ['estimate_agent_hours', 'REAL'],
  ['estimate_human_hours', 'REAL'],
];

const ITEM_TRACKING = ITEM_TRACKING_COLUMNS.map(([name, type]) => `  ${name.padEnd(15)} ${type}`).join(',\n');

const ITEM_COLUMNS = `
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('req', 'ft', 'task', 'step', 'hotfix')),
  parent_id  TEXT REFERENCES item (id),
  root_id    TEXT NOT NULL REFERENCES item (id),
  req_code   TEXT,
  code       TEXT NOT NULL,
  path       TEXT NOT NULL,
  seq        INTEGER,
  status     TEXT NOT NULL CHECK (status IN ('todo', 'doing', 'done', 'blocked', 'cancelled')),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
${ITEM_TRACKING},
  substatus  TEXT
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
  req_code   TEXT,
  item_id    TEXT REFERENCES item (id),
  added_at   TEXT NOT NULL,
  removed_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS backlog_item_open
  ON backlog_item (backlog_id, item_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS backlog_item_item ON backlog_item (item_id);

-- A requirement number kept for a requirement that is to come: the number — the code of the requirement —, the slug it is kept for, and when it was kept. It is history, not an index: no document states it.
CREATE TABLE IF NOT EXISTS reservation (
  req_code   TEXT PRIMARY KEY,
  slug       TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS link (
  from_id    TEXT NOT NULL REFERENCES item (id),
  to_id      TEXT NOT NULL REFERENCES item (id),
  type       TEXT NOT NULL CHECK (type IN ('depends_on', 'relates_to')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (from_id, to_id, type)
);

CREATE INDEX IF NOT EXISTS link_to ON link (to_id);

-- The events of an entry, appended to and never changed: what happened to it — its kind —, the status it had and the one it took, when, who brought it about, where the change came from, the session of an agent when an agent did it, and the reason when a rule was overridden. The entry is named by the code of its requirement and its own code; the column item_id names it in the index while callers still do (see the note on the version at the top of this module). The two columns of the sub-status are the last ones: the migration of version 7 appends them to the stores that exist, and a store that is created now holds them in the same order.
CREATE TABLE IF NOT EXISTS event (
  id          TEXT PRIMARY KEY,
  req_code    TEXT,
  code        TEXT,
  item_id     TEXT REFERENCES item (id),
  kind        TEXT NOT NULL CHECK (kind IN ('created', 'status', 'review', 'schedule', 'estimate', 'work', 'deleted', 'restored', 'verify')),
  from_status TEXT CHECK (from_status IS NULL OR from_status IN ('todo', 'doing', 'done', 'blocked', 'cancelled')),
  to_status   TEXT CHECK (to_status IS NULL OR to_status IN ('todo', 'doing', 'done', 'blocked', 'cancelled')),
  at          TEXT NOT NULL,
  actor       TEXT NOT NULL CHECK (actor IN ('agent', 'human', 'unknown')),
  source      TEXT NOT NULL CHECK (source IN ('cli', 'board', 'ui-agent', 'document', 'ledger', 'migration', 'estimate', 'confirm')),
  session_id  TEXT,
  reason      TEXT,
  who         TEXT,
  from_substatus TEXT,
  to_substatus   TEXT
);

CREATE INDEX IF NOT EXISTS event_entry ON event (req_code, code);
CREATE INDEX IF NOT EXISTS event_item ON event (item_id);
CREATE INDEX IF NOT EXISTS event_at ON event (at);

-- A work session of an item: when it began and when it ended — the end is empty while it goes on —, who worked, where the session came from, a note, and the session of the board or of an agent it belongs to when there is one. The sessions of an item add up to the time actually worked on it. The column of the session is the last one: the migration of version 5 appends it to the stores that exist, and a store that is created now is to hold its columns in the same order. A session with the source estimate or confirm states human hours in the column hours instead of a span: the presence a run of sync estimated between two actions of a person, or the human hours a person confirmed.
CREATE TABLE IF NOT EXISTS work_log (
  id               TEXT PRIMARY KEY,
  req_code         TEXT,
  code             TEXT,
  item_id          TEXT REFERENCES item (id),
  actor            TEXT NOT NULL CHECK (actor IN ('agent', 'human', 'unknown')),
  source           TEXT NOT NULL CHECK (source IN ('cli', 'board', 'ui-agent', 'document', 'ledger', 'migration', 'estimate', 'confirm')),
  started_at       TEXT NOT NULL,
  ended_at         TEXT,
  last_activity_at TEXT,
  hours            REAL,
  note             TEXT NOT NULL DEFAULT '',
  session_id       TEXT,
  who              TEXT
);

CREATE INDEX IF NOT EXISTS work_log_entry ON work_log (req_code, code);
CREATE INDEX IF NOT EXISTS work_log_item ON work_log (item_id);
CREATE INDEX IF NOT EXISTS work_log_open ON work_log (item_id) WHERE ended_at IS NULL;

-- A file that is linked to an item — a document, a report, evidence or an image of the requirement suite —, with its role for the item, how the link came about, and the document that refers to the file when a link in a document made it. A file that disappears gets its time of deletion and is restored when it appears again; the referrer is empty when no document made the link.
CREATE TABLE IF NOT EXISTS item_file (
  id         TEXT PRIMARY KEY,
  item_id    TEXT NOT NULL REFERENCES item (id),
  path       TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('doc', 'report', 'evidence', 'image', 'other')),
  role       TEXT NOT NULL CHECK (role IN ('solution', 'plan', 'feature', 'hotfix', 'review-log', 'document', 'evidence', 'test-report', 'screenshots', 'asset')),
  source     TEXT NOT NULL CHECK (source IN ('convention', 'link', 'explicit')),
  referrer   TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS item_file_live
  ON item_file (item_id, path, referrer) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS item_file_path ON item_file (path);

-- A session the board starts: a request a person made on the page — an action on an entry —, from the click to its end. The columns are the ones every view groups and sorts by; the request, the times of the stages, the conclusion of the agent, the commands that ran, the difference before and after, the result of the verification and the usage of every turn lie in \`detail\` as one JSON object. The records carry no revision number: they stay in the local store and do not travel with the ledger.
CREATE TABLE IF NOT EXISTS session (
  id               TEXT PRIMARY KEY,
  req_code         TEXT,
  code             TEXT,
  item_id          TEXT REFERENCES item (id),
  action           TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('queued', 'running', 'ended')),
  stage            TEXT CHECK (stage IS NULL OR stage IN ('waiting', 'evaluating', 'confirming', 'committing', 'verifying', 'executing')),
  batch_id         TEXT,
  agent_session_id TEXT,
  started_at       TEXT NOT NULL,
  ended_at         TEXT,
  detail           TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS session_entry ON session (req_code, code);
CREATE INDEX IF NOT EXISTS session_item ON session (item_id);
CREATE INDEX IF NOT EXISTS session_open ON session (item_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS session_batch ON session (batch_id);

-- The usage of one segment of a turn of a conversation, one row per segment: the entry it is attributed to — the entry of the session for a session the board starts, the entry whose work session was open when the call ended otherwise —, the requirement whose statistics count it (empty when even that cannot be told), the session of the board and the conversation of the agent it belongs to, the number the command line gave the turn, its number in the conversation and the number of the segment of the turn the row holds (a turn the board wrote is one segment), when the segment began and ended, the model and how many calls the segment holds, the tokens — input, of which cache hits and misses; output, of which reasoning —, the credit the command line converted it to (empty when it states none; it is not converted into money), the time the model calls took altogether, where it comes from, and whether every call of the turn was read. A segment of a turn of a conversation is in the store once: the records travel with the ledger.
CREATE TABLE IF NOT EXISTS usage (
  id                TEXT PRIMARY KEY,
  req_code          TEXT,
  code              TEXT,
  item_id           TEXT REFERENCES item (id),
  root_id           TEXT REFERENCES item (id),
  session_id        TEXT,
  agent_session_id  TEXT,
  request_id        TEXT,
  segment           INTEGER NOT NULL DEFAULT 1 CHECK (segment >= 1),
  turn              INTEGER NOT NULL CHECK (turn >= 1),
  started_at        TEXT NOT NULL,
  ended_at          TEXT NOT NULL,
  model             TEXT,
  model_calls       INTEGER NOT NULL DEFAULT 0 CHECK (model_calls >= 0),
  input_tokens      INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  cache_hit_tokens  INTEGER NOT NULL DEFAULT 0 CHECK (cache_hit_tokens >= 0),
  cache_miss_tokens INTEGER NOT NULL DEFAULT 0 CHECK (cache_miss_tokens >= 0),
  output_tokens     INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  thinking_tokens   INTEGER NOT NULL DEFAULT 0 CHECK (thinking_tokens >= 0),
  credit            REAL,
  model_ms          INTEGER NOT NULL DEFAULT 0 CHECK (model_ms >= 0),
  source            TEXT NOT NULL CHECK (source IN ('ui-agent', 'cli')),
  complete          INTEGER NOT NULL DEFAULT 1 CHECK (complete IN (0, 1)),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS usage_turn ON usage (agent_session_id, request_id, segment) WHERE agent_session_id IS NOT NULL AND request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS usage_entry ON usage (req_code, code);
CREATE INDEX IF NOT EXISTS usage_item ON usage (item_id);
CREATE INDEX IF NOT EXISTS usage_root ON usage (root_id);

-- How far the record file of a conversation was read for its usage — the bytes the next run starts at, the size of the file when it was read, and why reading it failed when it did —, one row per conversation: a run of sync goes on from there, so that nothing is counted twice, and the check reports the failures. The records carry no revision number: they stay in the local store.
CREATE TABLE IF NOT EXISTS usage_progress (
  agent_session_id TEXT PRIMARY KEY,
  file             TEXT,
  offset           INTEGER NOT NULL DEFAULT 0,
  size             INTEGER NOT NULL DEFAULT 0,
  failed           TEXT,
  read_at          TEXT NOT NULL
);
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
    case 'event':
    case 'work_log':
    case 'item_file':
    case 'session':
    case 'usage':
      return ['id'];
    case 'reservation':
      return ['req_code'];
    case 'usage_progress':
      return ['agent_session_id'];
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
 * The version of the table structure a file states, or `undefined` when the
 * file holds no table structure — a file that is not a store, or one that is
 * empty because it was just created.
 */
function statedVersion(db, file) {
  try {
    const version = getMeta(db, 'schema_version');
    return version === undefined ? undefined : Number(version);
  } catch (error) {
    if (/no such table/.test(error.message)) return undefined;
    throw new Error(`the file ${file} is not a tracking store: ${error.message}`);
  }
}

/** The error that refuses the data of an earlier version: nothing is converted, and the way to a workspace of this version is named. */
function oldData(version, file) {
  return new Error(`the tracking store at ${file} has table structure version ${version}, and this version of the skill reads version ${SCHEMA_VERSION} only; the data of an earlier version is not converted. Create a new workspace, or delete the directory .asdm/workspace/.data/ and run \`asdm-backlogs init\` again, then arrange the existing documents as the manual says. Nothing was changed`);
}

/**
 * Creates the tables and the indexes of a store that holds no table
 * structure yet and records the schema version. A file that states a later
 * version is refused before anything is written: it is for the skill that
 * wrote it. A file of an earlier version is brought to this version when a
 * migration starts from the version it states (Plan decisions 92 and 93),
 * and refused — nothing converted (Plan decision 64) — when none does.
 */
export function applySchema(db, { file = ':memory:' } = {}) {
  const stated = statedVersion(db, file);
  if (stated === undefined) {
    db.exec(SCHEMA);
    setMeta(db, 'schema_version', SCHEMA_VERSION);
    return;
  }
  if (stated > SCHEMA_VERSION) throw new Error(`the tracking store has schema version ${stated}; this version of the skill reads version ${SCHEMA_VERSION}`);
  if (stated < SCHEMA_VERSION) migrate(db, stated, file);
}

/**
 * Brings a store of an earlier version to the version of this module: one
 * migration after the other, each inside a transaction that writes the
 * version it brought the store to. A version no migration starts from is
 * refused before anything is changed.
 */
function migrate(db, stated, file) {
  let version = stated;
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (step === undefined) throw oldData(version, file);
    transaction(db, () => {
      step(db);
      version += 1;
      setMeta(db, 'schema_version', version);
    });
  }
}

/** The tables of the store are checked, not applied: a file that is not a store of this module's version is an error. */
function assertStore(db, file) {
  const version = statedVersion(db, file);
  if (version === undefined) throw new Error(`the tracking store at ${file} has no table structure; run \`asdm-backlogs init\` on a workspace whose store can be written`);
  if (version < SCHEMA_VERSION) {
    // A store a migration brings further is not converted while it is read only: the next opening for writing migrates it.
    if (MIGRATIONS[version] !== undefined) throw new Error(`the tracking store at ${file} has table structure version ${version}; it is brought to version ${SCHEMA_VERSION} the first time it is opened for writing — run \`asdm-backlogs sync\` and try again. Nothing was changed`);
    throw oldData(version, file);
  }
  if (version > SCHEMA_VERSION) throw new Error(`the tracking store has schema version ${version}; this version of the skill reads version ${SCHEMA_VERSION}`);
}

/**
 * Opens the tracking store at `file` (`:memory:` by default), creates the
 * table structure when it is missing and returns the database. With
 * `readOnly` the store is opened for reading only: nothing is created, and
 * the file has to be a store of the table structure of this module. The
 * board and the commands may hold the store at the same time: a call that
 * finds it locked by another process waits for it, instead of failing at
 * once.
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
  // How long a call waits for a lock another process holds — the board keeps the workspace in step while a command writes, and the other way round.
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  db.exec('PRAGMA foreign_keys = ON');
  if (readOnly) {
    try {
      assertStore(db, file);
    } catch (error) {
      db.close();
      throw error;
    }
  } else {
    try {
      applySchema(db, { file });
    } catch (error) {
      db.close();
      throw error;
    }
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
 * Inserts a row. Only the columns the table has are written; the times of a
 * record default to when it is made. Returns the row as it is stored.
 */
export function insertRow(db, table, row) {
  const columns = columnsFor(db, table, row);
  const data = {};
  for (const name of columns) {
    if (row[name] !== undefined) data[name] = row[name] ?? null;
  }
  // A record of a history table that names an entry by its identifier in the index names it by its codes as well: the code of the requirement and the code of the entry.
  if (columns.includes('req_code') && data.req_code === undefined && data.code === undefined && data.item_id !== undefined && data.item_id !== null) {
    const entry = db.prepare('SELECT item.code, item.req_code, root.code AS root_code FROM item LEFT JOIN item AS root ON root.id = item.root_id WHERE item.id = ?').get(data.item_id);
    if (entry !== undefined) {
      data.req_code = entry.req_code ?? entry.root_code ?? entry.code;
      if (columns.includes('code')) data.code = entry.code;
    }
  }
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
 * Changes a row as one change: the given columns are set and the update time
 * is written. Returns the row as it is stored afterwards.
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
  if (columns.includes('updated_at')) data.updated_at = nowIso();
  const names = Object.keys(data);
  db.prepare(`UPDATE ${table} SET ${names.map((name) => `${name} = ?`).join(', ')} WHERE ${whereOf(identity)}`).run(...names.map((name) => data[name]), ...identity.values);
  return getRow(db, table, key);
}

/** Deletes the row of a table that `key` names; the row has to be there. */
export function deleteRow(db, table, key) {
  const identity = keyOf(table, key);
  assertRow(db, table, identity, getRow(db, table, key));
  db.prepare(`DELETE FROM ${table} WHERE ${whereOf(identity)}`).run(...identity.values);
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
