// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The tracking of an entry as the store holds it since its table structure reached version 6: the events of an entry, the times that depend on its status, the work sessions that open and close with its status, and the reading of the arguments of a command. Every record of the history names an entry by the code of its requirement and its own code.
import { backlogOf } from './backlogs.mjs';
import { compareCodes, kindOfCode } from './codes.mjs';
import { CommandError } from './options.mjs';
import { changeRow, entryId, getRow, insertRow, newGuid, nowIso, transaction } from './schema.mjs';

/** How long a work session may stay open before `check` reports it: a day, in milliseconds. */
export const OPEN_SESSION_LIMIT_MS = 24 * 60 * 60 * 1000;

/** An hour in milliseconds. */
export const HOUR_MS = 60 * 60 * 1000;

/** The current time of a call, as every function of the tracking takes it by default; a test can hold it still. */
export const clock = () => nowIso();

/**
 * The entry a code names in the index of the store. A code is held by several
 * entries when tasks of two requirements carry the same code; `req` — the
 * code of the requirement the entry belongs to — tells them apart. A code
 * that is not in the index is an error: the index is built out of the
 * documents, so the documents are where the entry has to be first.
 */
export function resolveEntry(db, code, { req } = {}) {
  const requirement = req === undefined ? undefined : db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ?").get(req);
  if (req !== undefined && requirement === undefined) throw new CommandError(`${req} is not registered in the tracking store; run \`asdm-backlogs sync\` first`);
  const items = db
    .prepare('SELECT * FROM item WHERE code = ? ORDER BY rowid')
    .all(code)
    // A reserved number is no entry yet: its record names no documents.
    .filter((item) => !String(item.path).startsWith('reserved:'))
    .filter((item) => requirement === undefined || item.kind === 'req' || item.req_code === req);
  if (items.length === 1) return items[0];
  if (items.length === 0) throw new CommandError(`${code} is not in the index of the tracking store; run \`asdm-backlogs sync\` first`);
  const owners = [...new Set(items.map((item) => item.kind === 'req' ? item.code : item.req_code))];
  throw new CommandError(`${code} is held by several entries (${owners.join(', ')}); name the requirement with --req`);
}

/**
 * The key of an entry in the history: the code of its requirement and its
 * own code. Every record of the history names an entry this way — never by
 * its identifier in the index, which is not the same in another clone of
 * the workspace. An entry of the index carries both codes; a key can be
 * given as `{ reqCode, code }` as well. The requirement's own key has the
 * same code twice.
 */
export function keyOf(entry) {
  if (entry === null || entry === undefined) throw new TypeError('an entry is required');
  if (typeof entry.reqCode === 'string' && typeof entry.code === 'string') return { reqCode: entry.reqCode, code: entry.code };
  if (typeof entry.req_code === 'string' && typeof entry.code === 'string') return { reqCode: entry.req_code, code: entry.code };
  throw new TypeError(`an entry is named by the code of its requirement and its own code: ${JSON.stringify(entry)}`);
}

/** Appends an event of an entry: what happened, the status before and after when the event is a change of status, when, who brought it about, where the change came from and — when a rule was overridden — why. Returns the event as it is stored. */
export function recordEvent(db, { entry, kind, fromStatus = null, toStatus = null, at = clock(), actor = 'agent', source = 'cli', sessionId = null, reason = null }) {
  const key = keyOf(entry);
  return insertRow(db, 'event', { id: newGuid(), req_code: key.reqCode, code: key.code, kind, from_status: fromStatus, to_status: toStatus, at, actor, source, session_id: sessionId, reason });
}

/** The events of an entry from the first to the last. */
export function eventsOf(db, entry) {
  const key = keyOf(entry);
  return db.prepare('SELECT * FROM event WHERE req_code = ? AND code = ? ORDER BY at, rowid').all(key.reqCode, key.code);
}

/** The work sessions of an entry that have not ended. */
export function openSessions(db, entry) {
  const key = keyOf(entry);
  return db.prepare('SELECT * FROM work_log WHERE req_code = ? AND code = ? AND ended_at IS NULL ORDER BY started_at').all(key.reqCode, key.code);
}

/** Opens a work session of an entry and returns it; `sessionId` names the session of the board or of an agent the work session belongs to, when there is one. The time of the last activity is when it opens. */
export function openWork(db, entry, { at = clock(), actor = 'agent', source = 'cli', note = '', sessionId = null } = {}) {
  const key = keyOf(entry);
  return insertRow(db, 'work_log', { id: newGuid(), req_code: key.reqCode, code: key.code, actor, source, started_at: at, last_activity_at: at, note, session_id: sessionId });
}

/** Ends every work session of an entry that has not ended; a session that began after `at` ends when it began. Returns how many sessions were ended. */
export function closeWork(db, entry, { at = clock() } = {}) {
  const key = keyOf(entry);
  const open = openSessions(db, entry);
  for (const session of open) changeRow(db, 'work_log', session.id, { ended_at: at < session.started_at ? session.started_at : at, last_activity_at: at });
  return open.length;
}

/** The milliseconds worked on an entry: a session that ended takes its length, one that goes on takes the time from its beginning to `at`. */
export function workedMs(db, entry, { at = clock() } = {}) {
  const key = keyOf(entry);
  return db
    .prepare('SELECT started_at, ended_at FROM work_log WHERE req_code = ? AND code = ?')
    .all(key.reqCode, key.code)
    .reduce((sum, session) => sum + Math.max(0, new Date(session.ended_at ?? at).getTime() - new Date(session.started_at).getTime()), 0);
}

/**
 * Changes the status of an entry in the index as one change and records the
 * event — by the codes of the entry. The times that depend on the status
 * follow: the time of the actual start is written when the entry is in
 * progress for the first time, the time of completion when it is completed —
 * and cleared when it is opened again, as the event keeps the history —, and
 * a work session opens when the entry comes into progress and closes when it
 * leaves it. The check and the write are one transaction and read what the
 * store holds now, not the row the caller read before: an entry that is in
 * progress with a work session that has not ended is claimed and is not set
 * in progress again — nothing changes and `null` is returned —, so that two
 * processes never claim the same entry, even when a caller does not hold the
 * lock of the workspace. Returns the entry as it is stored afterwards.
 */
export function changeStatus(db, entry, status, { at = clock(), actor = 'agent', source = 'cli', sessionId = null, reason = null } = {}) {
  return transaction(db, () => {
    // What the store holds now decides, not the row the caller read before.
    const current = getRow(db, 'item', entry.id) ?? entry;
    // An entry in progress with a work session that has not ended is claimed: it is not set in progress again, and nothing changes.
    if (status === 'doing' && current.status === 'doing' && openSessions(db, entry).length > 0) return null;
    const from = current.status;
    const changes = { status };
    if (status !== from) {
      if (status === 'doing') {
        if (current.started_at === null) changes.started_at = at;
        if (openSessions(db, entry).length === 0) openWork(db, entry, { at, actor, source, sessionId });
      } else if (from === 'doing') {
        closeWork(db, entry, { at });
      }
      if (status === 'done') changes.done_at = at;
      else if (from === 'done') changes.done_at = null;
    }
    const row = changeRow(db, 'item', entry.id, changes);
    recordEvent(db, { entry: row, kind: 'status', fromStatus: from, toStatus: status, at, actor, source, sessionId, reason });
    return row;
  });
}

/**
 * Records that an entry was taken out of its documents — with every entry
 * under it — at `at`: the work sessions that are open are closed and each
 * entry gets its event. The documents are what the command changes; the
 * index follows when it is built again. Returns the codes that were
 * recorded, the entry first.
 */
export function recordDeleted(db, entry, { at = clock(), actor = 'agent', source = 'cli' } = {}) {
  return transaction(db, () => {
    const codes = [];
    const visit = (given) => {
      closeWork(db, given, { at });
      recordEvent(db, { entry: given, kind: 'deleted', fromStatus: given.status, at, actor, source });
      codes.push(given.code);
      for (const child of childrenOf(db, given)) visit(child);
    };
    visit(entry);
    return codes;
  });
}

/** The children of an entry in the index, by their code. */
export function childrenOf(db, entry) {
  return db.prepare('SELECT * FROM item WHERE parent_id = ?').all(entry.id).sort((a, b) => compareCodes(a.code, b.code));
}

/** The children of an entry that are neither completed nor cancelled: an entry is completed only when every one of them is. */
export function openChildren(db, entry) {
  return childrenOf(db, entry).filter((child) => child.status !== 'done' && child.status !== 'cancelled');
}

/** Whether an entry has a work session that has not ended — it is claimed by whoever works on it. */
export const isClaimed = (db, entry) => openSessions(db, entry).length > 0;

/** The estimate of an entry in hours: its own when it has one, else the sum of the estimates of its children. */
export function estimateOf(db, entry) {
  if (entry.estimate_hours !== null) return entry.estimate_hours;
  return childrenOf(db, entry).reduce((sum, child) => sum + estimateOf(db, child), 0);
}

/** The milliseconds worked on an entry and on the entries under it. */
export function workedTotalMs(db, entry, { at = clock() } = {}) {
  return childrenOf(db, entry).reduce((sum, child) => sum + workedTotalMs(db, child, { at }), workedMs(db, entry, { at }));
}

/**
 * The period an entry is planned for: the one that was set for the entry, or —
 * when none was — the period of the plan its requirement is in. `from` names
 * where the period comes from: `entry`, `plan` or nothing.
 */
export function plannedOf(db, entry) {
  if (entry.planned_start_at !== null || entry.planned_end_at !== null) return { start: entry.planned_start_at, end: entry.planned_end_at, from: 'entry' };
  const requirement = entry.kind === 'req' ? entry : db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ?").get(entry.req_code);
  const plan = requirement ? backlogOf(db, requirement.id) : undefined;
  if (!plan) return { start: null, end: null, from: null };
  return { start: plan.starts_on, end: plan.ends_on, from: 'plan', plan };
}

/** Whether a code is the code of a step — of a task or a verification step of a Hotfix entry. */
export const isStepCode = (code) => kindOfCode(code) === 'step';

/** The key of the entry of the index an identifier names — while a caller still holds one (see the note on the version in `schema.mjs`); `null` when the index holds no such entry. */
export function keyById(db, id) {
  const row = db.prepare('SELECT * FROM item WHERE id = ?').get(id);
  return row === undefined ? null : keyOf(row);
}

/** How long a person may be taken to have stayed between two of their actions: half an hour. A longer gap counts as no presence. */
export const HUMAN_GAP_LIMIT_MS = 30 * 60 * 1000;

/**
 * Records that a person was present between two of their actions — an
 * estimate a run of sync makes, not a measurement: the span is written once,
 * however often the run is made again. The session states the hours of the
 * span; `sessionId` names the conversation the actions lie in when they do.
 */
export function recordHumanEstimate(db, { entry, startedAt, endedAt, sessionId = null }) {
  const key = keyOf(entry);
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!(end > start)) return null;
  // The identifier is worked out of what the record states, so that the next run finds it there.
  const id = entryId(`estimate/${key.reqCode}/${key.code}`, `${start}/${end}`);
  if (getRow(db, 'work_log', id) !== undefined) return null;
  return insertRow(db, 'work_log', { id, req_code: key.reqCode, code: key.code, actor: 'human', source: 'estimate', started_at: startedAt, ended_at: endedAt, last_activity_at: endedAt, hours: (end - start) / HOUR_MS, session_id: sessionId });
}

/**
 * Records the human hours of an entry a person confirmed — the number the
 * tool estimated, or the one the person corrected it to. There is one
 * confirmation for an entry: a later one replaces the earlier. It is the
 * number that counts as the actual human hours of the entry.
 */
export function confirmHumanHours(db, entry, hours, { at = clock(), actor = 'human' } = {}) {
  const key = keyOf(entry);
  const value = Number(hours);
  if (!Number.isFinite(value) || value < 0) throw new CommandError(`the human hours of ${key.code} are a number of hours of 0 or more: ${hours}`, 2);
  const id = entryId(`confirm/${key.reqCode}`, key.code);
  const data = { req_code: key.reqCode, code: key.code, actor, source: 'confirm', started_at: at, ended_at: at, last_activity_at: at, hours: value };
  return getRow(db, 'work_log', id) === undefined ? insertRow(db, 'work_log', { id, ...data }) : changeRow(db, 'work_log', id, data);
}

/**
 * The actual human hours of an entry and where they come from. A number a
 * person confirmed comes first; then the timers a person started and ended
 * on the entry — a timer that goes on takes the time to `at`; then the
 * presence a run of sync estimated between the actions of a person. An entry
 * with none of them has no actual human hours: `from` is `null`.
 */
export function humanHoursOf(db, entry, { at = clock() } = {}) {
  const key = keyOf(entry);
  const rows = db.prepare('SELECT * FROM work_log WHERE req_code = ? AND code = ? AND actor = ?').all(key.reqCode, key.code, 'human');
  const confirmed = rows.filter((row) => row.source === 'confirm');
  if (confirmed.length > 0) return { hours: confirmed.reduce((sum, row) => sum + (row.hours ?? 0), 0), from: 'confirm' };
  const timed = rows.filter((row) => row.source === 'cli' || row.source === 'board');
  if (timed.length > 0) return { hours: timed.reduce((sum, row) => sum + Math.max(0, Date.parse(row.ended_at ?? at) - Date.parse(row.started_at)), 0) / HOUR_MS, from: 'timer' };
  const estimated = rows.filter((row) => row.source === 'estimate');
  if (estimated.length > 0) return { hours: estimated.reduce((sum, row) => sum + (row.hours ?? 0), 0), from: 'estimate' };
  return { hours: 0, from: null };
}

/**
 * The hours of an entry itself — what the design, the discussion and the
 * planning cost is recorded on the entry it was spent on, not spread over
 * the entries under it: the estimate of the agent hours and of the human
 * hours as the document of the entry states them, and the actual hours —
 * the agent hours as the time the model calls of the turns attributed to
 * the entry took, the human hours as `humanHoursOf` reads them. The actual
 * hours are not written into any document.
 */
export function hoursOf(db, entry, { at = clock() } = {}) {
  const key = keyOf(entry);
  // The agent hours are the time the model calls of the turns attributed to the entry took; an entry no turn was attributed to has none.
  // A turn that counted for a requirement alone — attributed to no entry of it — is an agent hour of the requirement.
  const turns = key.code === key.reqCode
    ? db.prepare("SELECT COUNT(*) AS turns, SUM(model_ms) AS total FROM usage WHERE req_code = ? AND (code = ? OR code IS NULL)").get(key.reqCode, key.code)
    : db.prepare('SELECT COUNT(*) AS turns, SUM(model_ms) AS total FROM usage WHERE req_code = ? AND code = ?').get(key.reqCode, key.code);
  const human = humanHoursOf(db, entry, { at });
  return {
    agent: { estimate: entry.estimate_agent_hours ?? null, actual: turns.turns > 0 ? (turns.total ?? 0) / HOUR_MS : null },
    human: { estimate: entry.estimate_human_hours ?? null, actual: human.from === null ? null : human.hours, from: human.from },
  };
}

/** The hours of an entry with those of the entries under it: the agent hours and the human hours, the estimates and the actual hours, each added up on its own. */
export function hoursTotalOf(db, entry, { at = clock() } = {}) {
  const own = hoursOf(db, entry, { at });
  const total = { agent: { estimate: own.agent.estimate, actual: own.agent.actual }, human: { estimate: own.human.estimate, actual: own.human.actual } };
  for (const child of childrenOf(db, entry)) {
    const under = hoursTotalOf(db, child, { at });
    for (const kind of ['agent', 'human']) {
      for (const part of ['estimate', 'actual']) if (under[kind][part] !== null) total[kind][part] = (total[kind][part] ?? 0) + under[kind][part];
    }
  }
  return total;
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
