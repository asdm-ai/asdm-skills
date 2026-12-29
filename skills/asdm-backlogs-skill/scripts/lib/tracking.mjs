// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The tracking of an entry as the store holds it since its table structure reached version 6: the events of an entry, the times that depend on its status, the work sessions that open and close with its status, and the reading of the arguments of a command. Every record of the history names an entry by the code of its requirement and its own code.
import { stepLineOf, stepMarkOf } from './docs.mjs';
import { backlogOf } from './backlogs.mjs';
import { compareCodes, kindOfCode } from './codes.mjs';
import { CommandError } from './options.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseCode } from './codes.mjs';
import { parseDocument, updateDocument } from './frontmatter.mjs';
import { drift, planRevisionOf } from './revision.mjs';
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

/**
 * Appends an event of an entry: what happened, the status before and after when the event is a change of status — with the sub-status before and after (Plan decision 92) —, when, who brought it about, where the change came from, the identity a caller declared — which agent, which person — and — when a rule was overridden — why. Returns the event as it is stored.
 */
export function recordEvent(db, { entry, kind, fromStatus = null, toStatus = null, fromSubstatus = null, toSubstatus = null, at = clock(), actor = 'agent', source = 'cli', sessionId = null, who = null, reason = null }) {
  const key = keyOf(entry);
  // The identifier of the entry in the index is written while callers still read it; the codes are what names the entry for good.
  return insertRow(db, 'event', { id: newGuid(), item_id: entry.id ?? null, req_code: key.reqCode, code: key.code, kind, from_status: fromStatus, to_status: toStatus, at, actor, source, session_id: sessionId, who, reason, from_substatus: fromSubstatus, to_substatus: toSubstatus });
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
export function openWork(db, entry, { at = clock(), actor = 'agent', source = 'cli', note = '', sessionId = null, who = null } = {}) {
  const key = keyOf(entry);
  return insertRow(db, 'work_log', { id: newGuid(), item_id: entry.id ?? null, req_code: key.reqCode, code: key.code, actor, source, started_at: at, last_activity_at: at, note, session_id: sessionId, who });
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
export function changeStatus(db, entry, status, { at = clock(), actor = 'agent', source = 'cli', sessionId = null, who = null, reason = null, substatus } = {}) {
  return transaction(db, () => {
    // What the store holds now decides, not the row the caller read before.
    const current = getRow(db, 'item', entry.id) ?? entry;
    // An entry in progress with a work session that has not ended is claimed: it is not set in progress again, and nothing changes.
    if (status === 'doing' && current.status === 'doing' && openSessions(db, entry).length > 0) return null;
    const from = current.status;
    const changes = { status };
    // A sub-status given with the status is written with it; the one the entry had is recorded as the sub-status it had.
    if (substatus !== undefined) changes.substatus = substatus;
    if (status !== from) {
      if (status === 'doing') {
        if (current.started_at === null) changes.started_at = at;
        if (openSessions(db, entry).length === 0) openWork(db, entry, { at, actor, source, sessionId, who });
      } else if (from === 'doing') {
        closeWork(db, entry, { at });
      }
      if (status === 'done') changes.done_at = at;
      else if (from === 'done') changes.done_at = null;
    }
    const row = changeRow(db, 'item', entry.id, changes);
    recordEvent(db, { entry: row, kind: 'status', fromStatus: from, toStatus: status, fromSubstatus: current.substatus ?? null, toSubstatus: substatus !== undefined ? substatus : (current.substatus ?? null), at, actor, source, sessionId, who, reason });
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
  // The estimate of an entry is the sum of its estimate of the agent hours and of the human hours; an entry that states neither — as one written before the two estimates existed — takes the estimate it states, or the sum of what lies under it.
  if (entry.estimate_agent_hours !== null || entry.estimate_human_hours !== null) return (entry.estimate_agent_hours ?? 0) + (entry.estimate_human_hours ?? 0);
  if (entry.estimate_hours !== null && entry.estimate_hours !== undefined) return entry.estimate_hours;
  return childrenOf(db, entry).reduce((sum, child) => sum + estimateOf(db, child), 0);
}

/** How long a task counts as active after its last activity, and how long without activity makes an open work session look stalled. */
export const ACTIVE_WINDOW_MS = 15 * 60 * 1000;
export const STALE_AFTER_MS = 2 * 60 * 60 * 1000;

/**
 * Notes that a command touched an entry — the claim, a tick, a
 * verification, an estimate, a planned period, a work session: the open
 * work sessions of the entry state the time as their last activity, in one
 * write. Commands that only arrange — a review, a dependency, a registered
 * file — do not touch an entry, so that a confirmation recorded for a person
 * does not make it look active.
 */
export function touchActivity(db, entry, { at = clock() } = {}) {
  const key = keyOf(entry);
  db.prepare('UPDATE work_log SET last_activity_at = ? WHERE req_code = ? AND code = ? AND ended_at IS NULL AND (last_activity_at IS NULL OR last_activity_at < ?)').run(at, key.reqCode, key.code, at);
}

/**
 * The activity of an entry as the board shows it (Plan decision 64 ①): one
 * of `idle`, `active`, `working` and `stale`, with the time of the last
 * activity, the time the open work session began and who works in it.
 * `idle` — the entry has no open work session: the page shows it by its
 * status alone. `active` — an agent session of the board is executing the
 * entry, or a command touched it within the last fifteen minutes: a moving
 * icon with the stage and the time used. `working` — the work session is
 * open and nothing happened for a while, less than two hours: a still mark
 * with the time used and who works. `stale` — the work session is open and
 * nothing happened for two hours or more: a still warning with the time of
 * the last activity. `running` tells whether a session of the board is
 * executing the entry now; the sessions table states it.
 */
export function activityOf(db, entry, { at = clock(), running = false } = {}) {
  const key = keyOf(entry);
  const open = openSessions(db, entry).sort((one, other) => (one.started_at < other.started_at ? -1 : 1));
  if (open.length === 0) return { activity: 'idle', lastActivityAt: null, startedAt: null, actor: null, running: false };
  const startedAt = open[0].started_at;
  const lastActivityAt = open.map((session) => session.last_activity_at ?? session.started_at).sort().at(-1);
  const idleMs = Date.parse(at) - Date.parse(lastActivityAt);
  const actor = open.find((session) => session.actor !== null)?.actor ?? open[0].actor;
  const activity = running || idleMs <= ACTIVE_WINDOW_MS ? 'active' : idleMs >= STALE_AFTER_MS ? 'stale' : 'working';
  return { activity, lastActivityAt, startedAt, actor, running };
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

// ---- The documents of the entries: what the commands write

/** The path of the document of an entry, below the root of the workspace: the Plan of a requirement is the document of the requirement. */
export function documentPathOf(workspace, entry) {
  const file = join(workspace.root, entry.path);
  if (entry.kind !== 'req') return file;
  const plan = readdirSync(file).find((name) => new RegExp(`^${entry.code}-Plan-[a-z0-9-]+\\.md$`).test(name));
  if (plan === undefined) throw new CommandError(`${entry.code} has no Plan in ${entry.path}`);
  return join(file, plan);
}

/** The frontmatter of the document of an entry as it is now, or `null` when the document carries none. */
export function frontmatterOf(workspace, entry) {
  const file = documentPathOf(workspace, entry);
  if (!existsSync(file)) throw new CommandError(`the document at ${entry.path} is missing; run \`asdm-backlogs sync\` first`);
  return parseDocument(readFileSync(file, 'utf8')).data;
}

/**
 * Changes the frontmatter of the document of an entry and nothing else —
 * the body stays as it was, byte for byte. `changes` is a mapping that is
 * merged into the frontmatter, or a function that changes a copy of it; a
 * value of `undefined` takes a field away. Returns whether the document
 * changed: a document that states the change already is not written. A
 * document of a newer `schema` than this skill writes is refused.
 */
export function writeFrontmatter(workspace, entry, changes) {
  const file = documentPathOf(workspace, entry);
  if (!existsSync(file)) throw new CommandError(`the document at ${entry.path} is missing; run \`asdm-backlogs sync\` first`);
  const text = readFileSync(file, 'utf8');
  // A document without a frontmatter is not one a status can be written into: `check` reports it, and the frontmatter is added by hand first.
  if (parseDocument(text).data === null) throw new CommandError(`${entry.code}: the document ${entry.path} has no frontmatter, so no status can be written into it; add the frontmatter the data dictionary asks for first`);
  let written;
  try {
    written = updateDocument(text, typeof changes === 'function' ? (data) => { const next = changes(data); return next === undefined ? data : next; } : changes);
  } catch (error) {
    throw new CommandError(`${entry.path}: ${error.message}`);
  }
  if (written === text) return false;
  writeFileSync(file, written);
  return true;
}

/**
 * Records that a change to the plan content of the document of `entry` — a
 * dependency a person confirmed on the board — is confirmed: the fingerprint
 * of the plan content is written as the document is now, as `review passed`
 * writes it, when the document states the confirmation of a person. A
 * document that records the fingerprint already, or that nobody confirmed,
 * is left as it is. Returns whether the document was written.
 */
export function confirmPlanChange(workspace, entry) {
  const file = documentPathOf(workspace, entry);
  const text = readFileSync(file, 'utf8');
  const { data } = parseDocument(text);
  if (data === null || data.review !== 'confirmed' || data.reviewed_by !== 'user') return false;
  const revision = planRevisionOf(text);
  if (data.reviewed_revision === revision) return false;
  writeFileSync(file, updateDocument(text, { reviewed_revision: revision }));
  return true;
}

/**
 * Writes the status of a step into the brackets of its line in the document
 * that holds it — the character between them states the status (Plan
 * decisions 92 and 93) —; nothing else in the document changes. Returns
 * whether the document changed: a box that states the status already is
 * left alone.
 */
export function setStepStatus(workspace, entry, status) {
  const file = documentPathOf(workspace, entry);
  if (!existsSync(file)) throw new CommandError(`the document at ${entry.path} is missing; run \`asdm-backlogs sync\` first`);
  const text = readFileSync(file, 'utf8');
  const pattern = stepLineOf(entry.code);
  let found = false;
  const written = text.replace(/^[^\n]*(?:\n|$)/gm, (line) => {
    const match = pattern.exec(line);
    if (!match) return line;
    found = true;
    // Only the character between the brackets changes.
    const box = match.index + match[1].length;
    return `${line.slice(0, box)}${stepMarkOf(status)}${line.slice(box + 1)}`;
  });
  if (!found) throw new CommandError(`${entry.code} is not in the document ${entry.path}; run \`asdm-backlogs sync\` first`);
  if (written === text) return false;
  writeFileSync(file, written);
  return true;
}

/** Ticks the box of a step, or takes the tick away: the two statuses a step took before Plan decision 92. */
export const setStepDone = (workspace, entry, done) => setStepStatus(workspace, entry, done ? 'done' : 'todo');

/**
 * Appends a recorded result to a step in the document that holds it: the
 * line goes to the end of the part of the step labelled `record` — in the
 * block form, one item on a line —, and the part is made when the step has
 * none. Nothing else in the document changes.
 */
export function appendStepRecord(workspace, entry, line) {
  const file = documentPathOf(workspace, entry);
  const text = readFileSync(file, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const pattern = stepLineOf(entry.code);
  const start = lines.findIndex((line) => pattern.test(line));
  if (start === -1) throw new CommandError(`${entry.code} is not in the document ${entry.path}; run \`asdm-backlogs sync\` first`);
  // The block of the step: the lines indented under it.
  let end = start + 1;
  while (end < lines.length && (/^\s+\S/.test(lines[end]) || (lines[end] === '' && end + 1 < lines.length && /^\s+\S/.test(lines[end + 1])))) end += 1;
  let record = -1;
  for (let index = start + 1; index < end; index += 1) if (/^\s+[-*]\s+record\b/.test(lines[index])) record = index;
  const indent = '      ';
  if (record === -1) {
    // No part of the step holds its results yet: one is made at the end of the block, after a blank line of the frontmatter's body when there is none.
    lines.splice(end, 0, '  - record:', `${indent}- ${line}`);
  } else {
    // The end of the part: the last line indented under it before the next part of the step.
    let last = record + 1;
    while (last < end && !/^\s+[-*]\s+(verify|expect|assert)\b/.test(lines[last])) last += 1;
    lines.splice(last, 0, `${indent}- ${line}`);
  }
  writeFileSync(file, lines.join(eol));
}

/**
 * The documents the execution of an entry depends on for Plan decision 69:
 * the overview of its feature and the document of its task — the entry
 * itself when it is one of them. A step names the task that holds it.
 */
function gateDocumentsOf(db, entry) {
  const task = entry.kind === 'step' ? getRow(db, 'item', entry.parent_id) : entry.kind === 'task' ? entry : null;
  const feature = task === null ? (entry.kind === 'ft' ? entry : null) : getRow(db, 'item', task.parent_id);
  return [feature, task].filter((document) => document !== null);
}

/** Why a document does not let the execution start: `not-confirmed` — its review is not confirmed; `agent-confirmed` — an agent's review passed, a person's did not; `changed` — it was changed after its review passed. `null` when it lets it start. */
function gateReasonOf(workspace, document) {
  const file = documentPathOf(workspace, document);
  let data;
  try {
    data = parseDocument(readFileSync(file, 'utf8')).data;
  } catch (error) {
    return { reason: 'unreadable', message: error.message };
  }
  if (data === null || data.review !== 'confirmed') return { reason: 'not-confirmed' };
  if (data.reviewed_by !== 'user') return { reason: 'agent-confirmed' };
  const changed = drift(file);
  return changed === null ? null : { reason: 'changed', commit: changed.reviewedCommit ?? null };
}

/**
 * The execution gate of an entry (Plan decision 69): to set a task in
 * progress, to tick a step — from the command line or from the board — the
 * overview of the feature and the document of the task have to be confirmed
 * by a person and not changed since. Returns the documents that do not let
 * it start, each with its reason; an empty list lets it start.
 */
export function gateOf(workspace, entry) {
  const open = [];
  for (const document of gateDocumentsOf(workspace.db, entry)) {
    const reason = gateReasonOf(workspace, document);
    if (reason !== null) open.push({ code: document.code, path: document.path, ...reason });
  }
  return open;
}

/** Whether a reason a person states for carrying a status through cites a decision — `DECISION<number>`, or `#<number>` for one ruled before the documents were converted. */
export const citesDecision = (reason) => typeof reason === 'string' && /(?:^|[^A-Za-z0-9_])(?:DECISION\d+|#\d+)(?!\d)/.test(reason);

/**
 * The decision a reference names, as the workspace records it: a document
 * under `decisions/` of the requirement of the entry for `DECISION<number>`
 * — with the words of the person who ruled it —, or a row of the table of
 * the decisions of the Plan of the requirement for `#<number>`. `null` when
 * the workspace records no such decision.
 */
export function decisionOf(workspace, entry, reference) {
  const { reqCode } = keyOf(entry);
  const suite = join(workspace.root, '.asdm', 'workspace', 'backlogs', reqCode);
  const document = /^DECISION(\d+)$/.exec(reference);
  if (document !== null) {
    const dir = join(suite, 'decisions');
    if (!existsSync(dir)) return null;
    for (const name of readdirSync(dir).sort()) {
      const found = /^DECISION(\d+)-/.exec(name);
      if (found === null || Number(found[1]) !== Number(document[1]) || !name.endsWith('.md')) continue;
      const data = parseDocument(readFileSync(join(dir, name), 'utf8')).data;
      if (data === null || data.type !== 'decision') continue;
      return { reference, file: join(dir, name), quote: typeof data.quote === 'string' ? data.quote : null, ruledBy: data.ruled_by ?? null };
    }
    return null;
  }
  const row = /^#(\d+)$/.exec(reference);
  if (row === null) return null;
  const plan = workspace.db.prepare("SELECT path FROM item WHERE kind = 'req' AND code = ?").get(reqCode)?.path;
  if (plan === undefined) return null;
  const file = join(workspace.root, plan, `${reqCode}-Plan-${planNameOf(join(workspace.root, plan), reqCode)}`);
  if (!existsSync(file)) return null;
  // The table of the decisions of the Plan numbers its rows in its first column.
  return new RegExp(`^\|\s*${Number(row[1])}\s*\|`, 'm').test(readFileSync(file, 'utf8')) ? { reference, file, quote: null, ruledBy: null } : null;
}

/** The second part of the name of the Plan of a requirement — the slug — as the directory of the requirement states it. */
function planNameOf(suiteDir, reqCode) {
  for (const name of readdirSync(suiteDir)) {
    const found = new RegExp(`^${reqCode}-Plan-(.+)\.md$`).exec(name);
    if (found !== null) return found[1];
  }
  throw new CommandError(`${reqCode} has no Plan in ${suiteDir}`);
}

/**
 * Whether the document at `file` is committed in the repository of the
 * management area — in Git, and with no change that is not committed — and
 * the short number of the commit it is in. `null` when it is not.
 */
export function committedStateOf(workspace, file) {
  const git = (...args) => spawnSync('git', ['-C', workspace.paths.asdm, ...args], { encoding: 'utf8' });
  const inside = git('rev-parse', '--is-inside-work-tree');
  if (inside.status !== 0 || inside.stdout.trim() !== 'true') return null;
  const relative = workspace.paths.asdm === dirname(file) ? basename(file) : join(dirname(file), basename(file)).slice(workspace.paths.asdm.length + 1);
  if (git('ls-files', '--error-unmatch', '--', relative).status !== 0) return null;
  if (git('status', '--porcelain', '--', relative).stdout.trim() !== '') return null;
  const head = git('rev-parse', '--short', 'HEAD');
  return head.status === 0 ? head.stdout.trim() : null;
}

/** The time now as a document states the time a review passed: the day and the time with the zone of this machine. */
export function reviewTime(now = new Date()) {
  const pad = (number) => String(number).padStart(2, '0');
  const offset = -now.getTimezoneOffset();
  const sign = offset < 0 ? '-' : '+';
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

/** The day now as a document states a day. */
export function today(now = new Date()) {
  return reviewTime(now).slice(0, 10);
}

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
export function confirmHumanHours(db, entry, hours, { at = clock(), actor = 'human', who = null } = {}) {
  const key = keyOf(entry);
  const value = Number(hours);
  if (!Number.isFinite(value) || value < 0) throw new CommandError(`the human hours of ${key.code} are a number of hours of 0 or more: ${hours}`, 2);
  const id = entryId(`confirm/${key.reqCode}`, key.code);
  const data = { req_code: key.reqCode, code: key.code, actor, source: 'confirm', started_at: at, ended_at: at, last_activity_at: at, hours: value, who };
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
  // The agent hours are the time the model calls of the turns attributed to the entry took; an entry no turn was attributed to has none. A turn is counted once however many segments it holds under the entry (Plan decision 96).
  // A turn that counted for a requirement alone — attributed to no entry of it — is an agent hour of the requirement.
  const turns = key.code === key.reqCode
    ? db.prepare("SELECT COUNT(DISTINCT COALESCE(agent_session_id, '') || '|' || COALESCE(request_id, id)) AS turns, SUM(model_ms) AS total FROM usage WHERE req_code = ? AND (code = ? OR code IS NULL)").get(key.reqCode, key.code)
    : db.prepare("SELECT COUNT(DISTINCT COALESCE(agent_session_id, '') || '|' || COALESCE(request_id, id)) AS turns, SUM(model_ms) AS total FROM usage WHERE req_code = ? AND code = ?").get(key.reqCode, key.code);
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
