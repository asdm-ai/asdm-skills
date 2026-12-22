// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The tracking of an item as the store holds it since its table structure reached version 4: the events of an item, the times that depend on its status, the work sessions that open and close with its status, the estimate and the planned period, and how the command line finds an entry by its code.
import { backlogOf } from './backlogs.mjs';
import { compareCodes } from './codes.mjs';
import { CommandError } from './options.mjs';
import { changeRow, getRow, insertRow, newGuid, nowIso, transaction } from './schema.mjs';

/** How long a work session may stay open before `check` reports it: a day, in milliseconds. */
export const OPEN_SESSION_LIMIT_MS = 24 * 60 * 60 * 1000;

/** An hour in milliseconds. */
export const HOUR_MS = 60 * 60 * 1000;

/** The current time of a call, as every function of the tracking takes it by default; a test can hold it still. */
export const clock = () => nowIso();

/**
 * The entry a code names, among the entries of the store that are not deleted
 * and are not reservations. A code is held by several entries when tasks of
 * two requirements carry the same code; `req` — the code of the requirement
 * the entry belongs to — tells them apart. A code that is not registered, or
 * that is held by several entries while no requirement is named, is an error.
 * With `deleted` the entry is one that was marked as deleted.
 */
export function resolveEntry(db, code, { req, deleted = false } = {}) {
  let requirement;
  if (req !== undefined) {
    requirement = db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NULL").get(req);
    if (!requirement) throw new CommandError(`${req} is not registered in the tracking store`);
  }
  const items = db
    .prepare(`SELECT * FROM item WHERE code = ? AND deleted_at IS ${deleted ? 'NOT ' : ''}NULL ORDER BY rowid`)
    .all(code)
    // A reserved number is no entry yet: its record names no documents.
    .filter((item) => !String(item.path).startsWith('reserved:'))
    .filter((item) => (item.kind === 'req' ? requirement === undefined || item.code === req : requirement === undefined || item.root_id === requirement.id));
  if (items.length === 1) return items[0];
  if (items.length === 0) {
    const deleted = db.prepare('SELECT code FROM item WHERE code = ? AND deleted_at IS NOT NULL').get(code);
    // An entry that was marked as deleted is not changed: it is restored first.
    if (deleted) throw new CommandError(`${code} is marked as deleted; restore it with \`asdm-backlogs restore ${code}\` first`);
    throw new CommandError(deleted ? `${code} is not marked as deleted` : `${code} is not registered in the tracking store; run \`asdm-backlogs sync\` first`);
  }
  const owners = [...new Set(items.map((item) => (item.kind === 'req' ? item.code : getRow(db, 'item', item.root_id)?.code ?? item.root_id)))];
  throw new CommandError(`${code} is held by several entries (${owners.join(', ')}); name the requirement with --req`);
}

/** Appends an event of an item: what happened, the status before and after when the event is a change of status, when, who brought it about, where it came from and — when a rule was overridden — why. Returns the event. */
export function recordEvent(db, { itemId, kind, fromStatus = null, toStatus = null, at = clock(), actor = 'agent', source = 'cli', sessionId = null, reason = null }) {
  return insertRow(db, 'event', { id: newGuid(), item_id: itemId, kind, from_status: fromStatus, to_status: toStatus, at, actor, source, session_id: sessionId, reason });
}

/** The events of an item from the first to the last. */
export function eventsOf(db, itemId) {
  return db.prepare('SELECT * FROM event WHERE item_id = ? ORDER BY at, rowid').all(itemId);
}

/** The work sessions of an item that have not ended. */
export function openSessions(db, itemId) {
  return db.prepare('SELECT * FROM work_log WHERE item_id = ? AND ended_at IS NULL ORDER BY started_at').all(itemId);
}

/** Opens a work session of an item and returns it; `sessionId` names the session of the board or of an agent the work session belongs to, when there is one. */
export function openWork(db, itemId, { at = clock(), actor = 'agent', source = 'cli', note = '', sessionId = null } = {}) {
  return insertRow(db, 'work_log', { id: newGuid(), item_id: itemId, actor, source, started_at: at, note, session_id: sessionId });
}

/** Ends every work session of an item that has not ended; a session that began after `at` ends when it began. Returns how many sessions were ended. */
export function closeWork(db, itemId, { at = clock() } = {}) {
  const open = openSessions(db, itemId);
  for (const session of open) changeRow(db, 'work_log', session.id, { ended_at: at < session.started_at ? session.started_at : at });
  return open.length;
}

/** The milliseconds worked on an item: a session that ended takes its length, one that goes on takes the time from its beginning to `at`. */
export function workedMs(db, itemId, { at = clock() } = {}) {
  return db
    .prepare('SELECT started_at, ended_at FROM work_log WHERE item_id = ?')
    .all(itemId)
    .reduce((sum, session) => sum + Math.max(0, new Date(session.ended_at ?? at).getTime() - new Date(session.started_at).getTime()), 0);
}

/**
 * Changes the status of an item in the store as one change and records the
 * event. The times that depend on the status follow: the time of the actual
 * start is written when the item is in progress for the first time, the
 * time of completion when it is completed — and cleared when it is opened
 * again, as the event keeps the history —, and a work session opens when
 * the item comes into progress and closes when it leaves it. `docStatus`
 * is written along when the document of the item states the status already.
 * The check and the write are one transaction and read what the store holds
 * now, not the row the caller read before: an entry that is in progress with
 * a work session that has not ended is claimed and is not set in progress
 * again — nothing changes and `null` is returned —, so that two processes
 * never claim the same entry, even when a caller does not hold the lock of the
 * workspace. Returns the item as it is stored afterwards.
 */
export function changeStatus(db, item, status, { at = clock(), actor = 'agent', source = 'cli', sessionId = null, reason = null, docStatus } = {}) {
  return transaction(db, () => {
    // What the store holds now decides, not the row the caller read before.
    const current = getRow(db, 'item', item.id) ?? item;
    // An entry in progress with a work session that has not ended is claimed: it is not set in progress again, and nothing changes.
    if (status === 'doing' && current.status === 'doing' && openSessions(db, item.id).length > 0) return null;
    const from = current.status;
    const changes = { status };
    if (docStatus !== undefined) changes.doc_status = docStatus;
    if (status !== from) {
      if (status === 'doing') {
        if (current.started_at === null) changes.started_at = at;
        if (openSessions(db, item.id).length === 0) openWork(db, item.id, { at, actor, source, sessionId });
      } else if (from === 'doing') {
        closeWork(db, item.id, { at });
      }
      if (status === 'done') changes.done_at = at;
      else if (from === 'done') changes.done_at = null;
    }
    const row = changeRow(db, 'item', item.id, changes);
    recordEvent(db, { itemId: item.id, kind: 'status', fromStatus: from, toStatus: status, at, actor, source, sessionId, reason });
    return row;
  });
}

/**
 * Marks an entry as deleted — with every entry under it — at `at`: the
 * time of deletion is written, the work sessions that are open are closed,
 * and each entry gets its event. An entry that is deleted already is left
 * as it is. Returns the codes that were marked, the entry first.
 */
export function markDeleted(db, item, { at = clock(), actor = 'unknown', source = 'document' } = {}) {
  return transaction(db, () => {
    const codes = [];
    const visit = (given) => {
      // What the store holds now decides, not the row the caller read before.
      const entry = getRow(db, 'item', given.id);
      if (entry.deleted_at !== null) return;
      closeWork(db, entry.id, { at });
      changeRow(db, 'item', entry.id, { deleted_at: at });
      recordEvent(db, { itemId: entry.id, kind: 'deleted', fromStatus: entry.status, at, actor, source });
      codes.push(entry.code);
      for (const child of childrenOf(db, entry.id)) visit(child);
    };
    visit(item);
    return codes;
  });
}

/** The children of an item that are not deleted, by their code. */
export function childrenOf(db, itemId) {
  return db.prepare('SELECT * FROM item WHERE parent_id = ? AND deleted_at IS NULL').all(itemId).sort((a, b) => compareCodes(a.code, b.code));
}

/** The children of an item that are neither completed nor cancelled: an item is completed only when every one of them is. */
export function openChildren(db, item) {
  return childrenOf(db, item.id).filter((child) => child.status !== 'done' && child.status !== 'cancelled');
}

/** Whether an item has a work session that has not ended — it is claimed by whoever works on it. */
export const isClaimed = (db, item) => openSessions(db, item.id).length > 0;

/** The estimate of an item in hours: its own when it has one, else the sum of the estimates of its children. */
export function estimateOf(db, item) {
  if (item.estimate_hours !== null) return item.estimate_hours;
  return childrenOf(db, item.id).reduce((sum, child) => sum + estimateOf(db, child), 0);
}

/** The milliseconds worked on an item and on the entries under it. */
export function workedTotalMs(db, item, { at = clock() } = {}) {
  return childrenOf(db, item.id).reduce((sum, child) => sum + workedTotalMs(db, child, { at }), workedMs(db, item.id, { at }));
}

/**
 * The period an item is planned for: the one that was set for the item, or —
 * when none was — the period of the plan its requirement is in. `from` names
 * where the period comes from: `item`, `plan` or nothing.
 */
export function plannedOf(db, item) {
  if (item.planned_start_at !== null || item.planned_end_at !== null) return { start: item.planned_start_at, end: item.planned_end_at, from: 'item' };
  const requirement = item.kind === 'req' ? item : getRow(db, 'item', item.root_id);
  const plan = requirement ? backlogOf(db, requirement.id) : undefined;
  if (!plan) return { start: null, end: null, from: null };
  return { start: plan.starts_on, end: plan.ends_on, from: 'plan', plan };
}

/**
 * Reads the arguments of a command: the first `count` arguments are its
 * words — a code, a status —, and what follows are its options. An option of
 * `flags` stands alone; an option of `values` takes one value, written as
 * `--name value` or `--name=value`. A word that is missing, a word that comes
 * after the options, an option that is not known, a flag that is given a value
 * it cannot take, a value that is missing and an option given twice are usage
 * errors; `command` names the command in these messages. Returns the words
 * and the options by name.
 */
export function parseArguments(args, { count, flags = [], values = [], command }) {
  const words = [];
  let index = 0;
  while (index < args.length && words.length < count) {
    if (args[index].startsWith('--')) break;
    words.push(args[index]);
    index += 1;
  }
  const fail = (message) => {
    throw new CommandError(`asdm-backlogs ${command}: ${message}`, 2);
  };
  if (words.length < count) fail(`${count - words.length} argument(s) missing`);
  const options = {};
  for (; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith('--') || arg === '--') fail(`unexpected argument: ${arg}`);
    const cut = arg.indexOf('=');
    const name = cut === -1 ? arg.slice(2) : arg.slice(2, cut);
    if (flags.includes(name)) {
      if (cut !== -1) fail(`option --${name} takes no value`);
      options[name] = true;
      continue;
    }
    if (!values.includes(name)) fail(`unknown option: ${arg}`);
    if (name in options) fail(`option --${name} is given twice`);
    const value = cut === -1 ? args[index + 1] : arg.slice(cut + 1);
    if (cut === -1) index += 1;
    if (value === undefined || value.length === 0) fail(`option --${name} needs a value`);
    options[name] = value;
  }
  return { words, options };
}

/** A number of hours as a text states it — at least 0 — or a usage error; `what` names the number in the message. */
export function checkedHours(text, what = 'the estimate') {
  const given = String(text ?? '').trim();
  const value = Number(given);
  if (given === '' || !Number.isFinite(value) || value < 0) throw new CommandError(`${what} is a number of hours of 0 or more: ${text}`, 2);
  return value;
}

/** A day as the store holds a planned period — `YYYY-MM-DD` — or a usage error; `what` names the day in the message. */
export function checkedDay(text, what = 'a day of the planned period') {
  const value = String(text ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (date === null || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new CommandError(`${what} is a day, written as YYYY-MM-DD: ${text}`, 2);
  return value;
}

/** A time of the store as a line states it: the day for a day, the day and the minute in the time of this machine for a time; `null` when there is none. */
export function displayTime(value) {
  if (value === null || value === undefined) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A length of time in the working language: in hours once there is an hour, in minutes below — so that a short session is not stated as no time at all. */
export function durationLabel(ms, lang = 'zh-CN') {
  const hours = ms / HOUR_MS;
  if (hours === 0 || hours >= 1) return lang === 'zh-CN' ? `${displayHours(ms)} 小时` : `${displayHours(ms)} hour(s)`;
  const minutes = Math.max(1, Math.round(hours * 60));
  return lang === 'zh-CN' ? `${minutes} 分钟` : `${minutes} min`;
}

/** A duration in hours as a line states it: up to one decimal, without a decimal point for whole hours. */
export function displayHours(ms) {
  const hours = Math.round((ms / HOUR_MS) * 10) / 10;
  return String(hours);
}
