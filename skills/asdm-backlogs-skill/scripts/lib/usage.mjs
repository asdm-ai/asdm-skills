// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The usage of the turns of a conversation: how it is read from the record file the command line keeps — every model call leaves a record with its tokens —, how the turn of a session the board started is written to the usage table, and how the record of a conversation that is kept no longer is removed once its usage was read. The usage is not in the protocol the board talks to the agent with, and the record file is an internal format of the command line: whatever cannot be read is reported and skipped, so that nothing else is kept from working.
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { compareCodes, kindOfCode } from './codes.mjs';
import { CommandError } from './options.mjs';
import { changeRow, deleteRow, getRow, insertRow, listRows, newGuid, nowIso, transaction } from './schema.mjs';
import { hoursTotalOf, keyById, recordHumanEstimate, HUMAN_GAP_LIMIT_MS } from './tracking.mjs';
import { parseDocument } from './frontmatter.mjs';

/** How long to wait before a record file is read once more when it holds fewer usage records than the turn made model calls: the command line writes a record when its call ends, and the last one may still be on its way. */
export const REREAD_WAIT_MS = 500;

/**
 * Why the usage of a turn could not be read. `reason` names what went wrong:
 * `missing` — there is no record file, or the turn has no number to select its
 * records by; `unreadable` — the file cannot be read; `malformed` — a line is
 * not a record, or a record holds no numbers that can be read.
 */
export class UsageError extends Error {
  constructor(message, reason) {
    super(message);
    this.name = 'UsageError';
    this.reason = reason;
  }
}

/**
 * The directory under which the command line keeps the records of the
 * conversations of a workspace: the projects of the user, in the directory
 * named after the real path of the workspace with every separator turned into
 * a dash. `null` when the path of the workspace cannot be resolved.
 */
export function recordDirOf(cwd, { home = homedir() } = {}) {
  try {
    return join(home, '.codebuddy', 'projects', realpathSync(cwd).split(sep).filter((part) => part !== '').join('-'));
  } catch {
    return null;
  }
}

/** Where the record file of a conversation lies when the command line kept it: the directory of the workspace and the identifier of the conversation. `null` when there is no conversation or the directory cannot be resolved. */
export function recordPathOf(cwd, agentSessionId, { home = homedir() } = {}) {
  if (typeof agentSessionId !== 'string' || agentSessionId === '') return null;
  const dir = recordDirOf(cwd, { home });
  return dir === null ? null : join(dir, `${agentSessionId}.jsonl`);
}

/** The complete lines of a record file, without their line endings: a last line that no newline ends is still being written and is left out. */
function completeLines(buffer) {
  const end = buffer.lastIndexOf(0x0a);
  return (end === -1 ? Buffer.alloc(0) : buffer.subarray(0, end))
    .toString('utf8')
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.trim() !== '');
}

/** The records of the lines of a record file; a line that is not a JSON object is an error that names the line. */
function recordsOf(lines, file) {
  return lines.map((line, index) => {
    let record;
    try {
      record = JSON.parse(line);
    } catch (error) {
      throw new UsageError(`${file}: line ${index + 1} is not JSON (${error.message})`, 'malformed');
    }
    if (record === null || typeof record !== 'object' || Array.isArray(record)) throw new UsageError(`${file}: line ${index + 1} is not a record`, 'malformed');
    return record;
  });
}

/** A finite number as a record states it; `undefined` for anything else. */
const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/**
 * The usage of one model call as the record of the call states it — when it
 * holds one; `null` when the record holds no usage, as for a message of the
 * user or a piece of the text of the agent. The tokens of the call and its
 * time are what every record with usage states; the part of the input that
 * came from the cache is stated in one of two ways, and the part that did not
 * is what remains when it is not stated. The time of a record is the end of
 * its call, and the call states how long it took, so the call began that much
 * earlier. A record with usage that states no tokens or no time cannot be
 * read.
 */
export function callOf(record) {
  const data = record?.providerData;
  const raw = data?.rawUsage;
  if (raw === undefined || raw === null) return null;
  const input = number(raw.prompt_tokens);
  const output = number(raw.completion_tokens);
  const at = number(record.timestamp);
  if (input === undefined || output === undefined || at === undefined) throw new UsageError('a usage record without the tokens of the call or without its time', 'malformed');
  const hit = number(raw.prompt_cache_hit_tokens) ?? number(raw.prompt_tokens_details?.cached_tokens) ?? 0;
  const calls = Array.isArray(raw.model_calls) ? raw.model_calls : [];
  const modelMs = calls.reduce((sum, call) => sum + (number(call?.duration_ms) ?? 0), 0);
  const model = typeof data.model === 'string' && data.model !== '' ? data.model : (calls.map((call) => call?.model).find((value) => typeof value === 'string' && value !== '') ?? null);
  return {
    at,
    input,
    hit,
    miss: number(raw.prompt_cache_miss_tokens) ?? Math.max(0, input - hit),
    output,
    thinking: number(raw.completion_tokens_details?.reasoning_tokens) ?? number(raw.completion_thinking_tokens) ?? 0,
    credit: number(raw.credit) ?? null,
    modelMs,
    model,
  };
}

/** A credit as a line states it: up to six decimals, without trailing zeros. */
const roundCredit = (value) => Number(value.toFixed(6));

/** The usage of a turn without any call: no tokens, no time; `model` is what the turn states elsewhere. */
export function noUsage(model = null) {
  return { startedAt: null, endedAt: null, model, modelCalls: 0, inputTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0, outputTokens: 0, thinkingTokens: 0, credit: null, modelMs: 0 };
}

/**
 * The calls of one turn summed up as the usage table holds them: the turn
 * began when its first call began and ended when its last call ended; the
 * credit is stated only when a call stated one.
 */
export function turnOf(calls) {
  if (calls.length === 0) return noUsage();
  const first = calls.reduce((one, other) => (other.at < one.at ? other : one));
  const last = calls.reduce((one, other) => (other.at > one.at ? other : one));
  const sum = (key) => calls.reduce((total, call) => total + call[key], 0);
  // The credit is rounded to what the command line states — a fraction of a unit —, so that the sum of fractions does not show the arithmetic of the machine.
  const credit = calls.some((call) => call.credit !== null) ? roundCredit(calls.reduce((total, call) => total + (call.credit ?? 0), 0)) : null;
  return {
    startedAt: new Date(first.at - first.modelMs).toISOString(),
    endedAt: new Date(last.at).toISOString(),
    model: last.model,
    modelCalls: calls.length,
    inputTokens: sum('input'),
    cacheHitTokens: sum('hit'),
    cacheMissTokens: sum('miss'),
    outputTokens: sum('output'),
    thinkingTokens: sum('thinking'),
    credit,
    modelMs: sum('modelMs'),
  };
}

/**
 * One share of the usage of a segment among `count` entries that were in
 * progress together — the `at`th share from 0 (Plan decision 115): the
 * numbers are divided and what does not divide goes to the first, so that
 * the shares add up to the whole.
 */
function sharedPart(usage, count, at) {
  const share = (value) => Math.floor(value / count) + (at === 0 ? value % count : 0);
  const credit = usage.credit === null ? null : roundCredit(usage.credit / count);
  return { ...usage, modelCalls: share(usage.modelCalls), inputTokens: share(usage.inputTokens), cacheHitTokens: share(usage.cacheHitTokens), cacheMissTokens: share(usage.cacheMissTokens), outputTokens: share(usage.outputTokens), thinkingTokens: share(usage.thinkingTokens), credit: credit === null ? null : (at === 0 ? roundCredit(usage.credit - credit * (count - 1)) : credit), modelMs: share(usage.modelMs) };
}

/** The usage records of the lines of a record file that belong to the turn `conversationRequestId`, in the order of the file. */
function callsOf(buffer, file, conversationRequestId) {
  return recordsOf(completeLines(buffer), file)
    .filter((record) => record.providerData?.conversationRequestId === conversationRequestId)
    .map(callOf)
    .filter((call) => call !== null);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads the usage of the turn `conversationRequestId` of a conversation from
 * its record file. The turn made `modelCalls` model calls when the number is
 * known — the board counts the phases of the turn —; when the file holds
 * fewer usage records than that, it is read once more after a short wait,
 * since the record of the last call may still be on its way. A turn that is
 * still short is stated as it was read and marked incomplete. Returns
 * `{ ok: true, usage, complete }` — `usage` is `null` for a turn that made no
 * call —, or `{ ok: false, reason, message }` when there is no record file,
 * the file cannot be read, or a record holds nothing that can be read: the
 * caller skips the turn and reports it.
 */
export async function readUsage(recordFile, conversationRequestId, modelCalls = null, { waitMs = REREAD_WAIT_MS } = {}) {
  // A turn that made no call has nothing to read, whether or not the command line wrote a record.
  if (modelCalls === 0) return { ok: true, usage: null, complete: true };
  if (typeof conversationRequestId !== 'string' || conversationRequestId === '') return { ok: false, reason: 'missing', message: 'the turn has no number to select its records by' };
  const read = () => {
    if (recordFile === null || recordFile === undefined || !existsSync(recordFile)) return { ok: false, reason: 'missing', message: `there is no record file for the turn: ${recordFile ?? 'none'}` };
    let buffer;
    try {
      buffer = readFileSync(recordFile);
    } catch (error) {
      return { ok: false, reason: 'unreadable', message: `${recordFile} cannot be read: ${error.message}` };
    }
    try {
      return { ok: true, calls: callsOf(buffer, recordFile, conversationRequestId) };
    } catch (error) {
      return { ok: false, reason: error instanceof UsageError ? error.reason : 'unreadable', message: error.message };
    }
  };
  let found = read();
  if (found.ok && modelCalls !== null && found.calls.length < modelCalls && waitMs > 0) {
    await sleep(waitMs);
    found = read();
  }
  if (!found.ok) return found;
  const complete = modelCalls === null || found.calls.length >= modelCalls;
  // A turn whose calls left no record is stated as it was read — nothing — and marked incomplete.
  if (found.calls.length === 0) return { ok: true, usage: { ...noUsage(), startedAt: nowIso(), endedAt: nowIso() }, complete: false };
  return { ok: true, usage: turnOf(found.calls), complete };
}

/** The key a record of the usage carries for an entry, as the totals are kept by it: the code of the requirement and the code of the entry. */
const usageKey = (row) => `${row.req_code}|${row.code}`;

/**
 * Writes the usage of one segment of a turn of a conversation into the usage
 * table, once per segment: a segment that is in the store already — written
 * by the board after the turn, or read from a record file that was kept by a
 * run of sync — is replaced when the record states something else, and left
 * as it is when it states the same, so that reading a record file again
 * leaves the ledger alone. The number of the turn in its conversation is
 * written when the record is made and stays. What the board wrote about a
 * turn it started — the entry, the requirement, the session and the source —
 * is exact and is kept when a run of sync reads the turn again: only the
 * numbers are completed then. `segment` is the number of the segment of the
 * turn the row holds, from 1 — a turn the board wrote is one segment.
 * `complete` states whether every call of the turn was read.
 */
export function writeTurn(db, { id = newGuid(), entry = null, sessionId = null, agentSessionId, requestId, segment = 1, turn, source, complete = true, startedAt, endedAt, model = null, modelCalls, inputTokens, cacheHitTokens, cacheMissTokens, outputTokens, thinkingTokens, credit, modelMs }) {
  // An entry is named by the code of its requirement and its own code; a turn that counted for a requirement alone names the requirement only.
  const reqCode = entry?.reqCode ?? entry?.req_code ?? null;
  if (entry !== null && entry !== undefined && typeof reqCode !== 'string') throw new TypeError(`an entry is named by the code of its requirement: ${JSON.stringify(entry)}`);
  const data = {
    req_code: reqCode,
    code: entry?.code ?? null,
    session_id: sessionId,
    agent_session_id: agentSessionId,
    request_id: requestId,
    segment,
    turn,
    started_at: startedAt,
    ended_at: endedAt,
    model,
    model_calls: modelCalls,
    input_tokens: inputTokens,
    cache_hit_tokens: cacheHitTokens,
    cache_miss_tokens: cacheMissTokens,
    output_tokens: outputTokens,
    thinking_tokens: thinkingTokens,
    credit,
    model_ms: modelMs,
    source,
    complete: complete ? 1 : 0,
  };
  const existing = db.prepare('SELECT * FROM usage WHERE agent_session_id = ? AND request_id = ? AND segment = ?').get(agentSessionId, requestId, segment);
  if (existing === undefined) return insertRow(db, 'usage', { id, ...data });
  // The board wrote this turn: where it is attributed stands; the number of the turn and of its segment stand in every case.
  const kept = new Set(['turn', 'segment', ...(existing.source === 'ui-agent' && source === 'cli' ? ['req_code', 'code', 'session_id', 'source'] : [])]);
  const changed = Object.keys(data).filter((column) => !kept.has(column) && (data[column] ?? null) !== (existing[column] ?? null));
  return changed.length === 0 ? existing : changeRow(db, 'usage', existing.id, Object.fromEntries(changed.map((column) => [column, data[column]])));
}

/** Notes that the usage of a conversation could not be read — why, and where its record lies —, so that the check reports it; a note that is there for the conversation is replaced. */
export function noteFailure(db, agentSessionId, file, message) {
  const data = { file, failed: message, read_at: nowIso() };
  const current = getRow(db, 'usage_progress', agentSessionId);
  return current === undefined ? insertRow(db, 'usage_progress', { agent_session_id: agentSessionId, offset: 0, ...data }) : changeRow(db, 'usage_progress', agentSessionId, data);
}

/**
 * Removes the record of a conversation once its usage was read: the record
 * file and the directory the command line made for the outputs of the tools
 * the agent used. A record that is not there is left alone. Returns what was
 * removed.
 */
export function removeRecord(recordFile) {
  const removed = { file: false, directory: false };
  if (recordFile === null || recordFile === undefined) return removed;
  if (existsSync(recordFile)) {
    rmSync(recordFile);
    removed.file = true;
  }
  const directory = recordFile.replace(/\.jsonl$/, '');
  if (existsSync(directory) && statSync(directory).isDirectory()) {
    rmSync(directory, { recursive: true, force: true });
    removed.directory = true;
  }
  return removed;
}

/**
 * The hook the sessions of the board tell of every turn: it reads the usage
 * of the turn from the record of the conversation, writes it to the usage
 * table — attributed to the entry of the session, which is exact, unlike the
 * attribution by time of a conversation nobody started from the page —, and
 * removes the record when the session keeps no conversation, as a status or
 * proposal session does; an execution or a draft keeps its record. A turn
 * whose usage cannot be read is skipped and noted for the check; the hook
 * never throws, so that the session goes on whatever the record file holds.
 * `home` is the home directory the records are looked for under.
 */
export function usageReader(workspace, { home = homedir(), waitMs = REREAD_WAIT_MS } = {}) {
  const { db, root } = workspace;
  return async function usage(session, { agentSessionId, requestId, model = null, recordFile = null, keep = true, turn = 1, modelCalls = null }) {
    const result = await readUsage(recordFile, requestId, modelCalls, { waitMs });
    if (!result.ok) {
      noteFailure(db, agentSessionId, recordFile ?? recordPathOf(root, agentSessionId, { home }), result.message);
      return result;
    }
    if (result.usage !== null) {
      // The model of the turn as the agent stated it in the protocol stands in when the record states none.
      const stated = typeof model === 'string' && model !== '' ? model : model?.responseModelId ?? model?.requestModelId ?? null;
      const row = writeTurn(db, { entry: keyById(db, session.itemId), sessionId: session.id, agentSessionId, requestId, turn, source: 'ui-agent', complete: result.complete, ...result.usage, model: result.usage.model ?? stated });
      return { ...result, row, ...(keep ? {} : { removed: removeRecord(recordFile) }) };
    }
    return result;
  };
}

// ---- The conversations nobody started from the page: collected when the workspace is synced

/** The byte of a newline, as the records of a file are cut by it. */
const NEWLINE = 0x0a;

/** The work sessions of the store with the status of their entries — what the calls and the turns of a conversation are attributed by; the sessions that state hours alone are left out there. */
const workSessionsOf = (db) => db.prepare('SELECT work_log.*, item.status, item.done_at, item.parent_id FROM work_log JOIN item ON item.req_code = work_log.req_code AND item.code = work_log.code').all();

/**
 * How the usage of a turn is attributed when nobody started the conversation
 * from the page — a conversation of the IDE, or of a handover —: it is an
 * estimate by time. Every work session that was open while the turn ran is a
 * candidate; the usage of an entry counts until it is completed or
 * cancelled, so a work session that stayed open past that time is not one.
 * A work session that names the conversation comes first — it is the one the
 * agent opened while it worked in this conversation. Among the candidates
 * that remain, an entry that lies under another one — a task under its
 * feature, a step under its task — takes the usage: the planning of a feature
 * is counted for the feature until its tasks exist, and once a task exists
 * the work done while it is in progress is counted for the task (Plan
 * decision 77). One entry left, the turn is attributed to it; several
 * entries of one requirement that do not lie under one another share the
 * turn — tasks implemented together, whose work cannot be told apart (Plan
 * decision 115) —, and the attribution names them all in `shared`; a turn
 * during which nobody worked counts for the workspace alone; entries of
 * several requirements, or no work session at all, leave the turn to the
 * workspace alone. `work` is the work sessions read already, when the caller
 * reads them for many turns or calls at once (Plan decision 96).
 */
export function attributeTurn(db, { agentSessionId, startedAt, endedAt }, { work } = {}) {
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  const open = (work ?? workSessionsOf(db))
    // What states human hours is no span of work.
    .filter((work) => work.source !== 'estimate' && work.source !== 'confirm')
    .filter((work) => Date.parse(work.started_at) <= end && (work.ended_at === null || Date.parse(work.ended_at) >= start))
    .filter((work) => !(['done', 'cancelled'].includes(work.status) && work.done_at !== null && Date.parse(work.done_at) <= start));
  if (open.length === 0) return { reqCode: null, code: null };
  // Whether the entry of `work` lies under the entry of `other`: a parent of it, up from its own.
  const under = (work, other) => {
    for (let at = work.parent_id; at !== null && at !== undefined; ) {
      if (at === other.item_id) return true;
      at = db.prepare('SELECT parent_id FROM item WHERE id = ?').get(at)?.parent_id ?? null;
    }
    return false;
  };
  const choose = (sessions) => {
    const keys = new Set(sessions.map((work) => `${work.req_code}|${work.code}`));
    if (keys.size === 1) return { reqCode: sessions[0].req_code, code: sessions[0].code };
    // The entries under which no other entry of the sessions lies take the usage — the task and not the feature above it: once a task exists and is in progress, its work is not counted for the feature.
    const deepest = sessions.filter((work) => !sessions.some((other) => other !== work && under(other, work)));
    if (deepest.length === 1 && deepest.length < sessions.length) return { reqCode: deepest[0].req_code, code: deepest[0].code };
    // Entries of several requirements leave the turn to the workspace alone.
    const roots = new Set(sessions.map((work) => work.req_code));
    if (roots.size > 1) return { reqCode: null, code: null };
    // Several entries of one requirement that do not lie under one another share the turn equally (Plan decision 115): the attribution names them all, by their code, and the caller divides the numbers among them.
    return { reqCode: [...roots][0], code: null, shared: deepest.map((work) => ({ reqCode: work.req_code, code: work.code })).sort((one, other) => (one.code < other.code ? -1 : one.code > other.code ? 1 : 0)) };
  };
  // The entry a work session that names the conversation claimed comes first: the agent opened it while it worked in this conversation.
  const own = open.filter((work) => work.session_id === agentSessionId);
  return own.length > 0 ? choose(own) : choose(open);
}

/**
 * The segments of the calls of a turn nobody started from the page: the
 * calls in the order of the record file, each attributed as a turn is — by
 * the work sessions open when the call ended (Plan decision 96) —; the calls
 * that follow one another with the same entry form one segment, so that a
 * turn that ran across two tasks in turn is two segments, and a turn spent
 * on one entry is one; calls whose usage is shared by the same entries form
 * one segment as well (Plan decision 115). `work` is the work sessions read
 * already.
 */
function segmentsOf(db, calls, agentSessionId, { work } = {}) {
  // What tells two attributions apart: the entry, or the entries that share the usage.
  const keyOf = (entry) => (entry.shared === undefined ? `${entry.reqCode}|${entry.code}` : `${entry.reqCode}|(${entry.shared.map((sharer) => sharer.code).join('+')})`);
  const segments = [];
  for (const call of calls) {
    const endedAt = new Date(call.at).toISOString();
    const entry = attributeTurn(db, { agentSessionId, startedAt: endedAt, endedAt }, { work });
    const last = segments.at(-1);
    if (last !== undefined && keyOf(last.entry) === keyOf(entry)) last.calls.push(call);
    else segments.push({ entry, calls: [call] });
  }
  return segments;
}

/**
 * The complete lines of a record file from the byte `base` on: each with the
 * byte it begins at, so that the next run can start where a turn began.
 */
function linesFrom(buffer, base) {
  const end = buffer.lastIndexOf(NEWLINE);
  const complete = end === -1 ? buffer.subarray(0, 0) : buffer.subarray(0, end + 1);
  const lines = [];
  let start = 0;
  while (start < complete.length) {
    const stop = complete.indexOf(NEWLINE, start);
    const text = complete.subarray(start, stop).toString('utf8').replace(/\r$/, '');
    if (text.trim() !== '') lines.push({ text, at: base + start });
    start = stop + 1;
  }
  return { lines, next: base + complete.length };
}

/** Whether a record was written for the workspace `root`: its `cwd` is the root, by its real path when it can be resolved. */
function inWorkspace(record, root) {
  if (typeof record.cwd !== 'string' || record.cwd === '') return true;
  if (record.cwd === root) return true;
  try {
    return realpathSync(record.cwd) === realpathSync(root);
  } catch {
    return false;
  }
}

/**
 * The usage of the conversations of the workspace that nobody started from
 * the page, collected from their record files: the directory of the records
 * of the workspace is scanned, every record file is read on from where the
 * last run stopped, and every turn is written to the usage table in
 * segments: each call is attributed by the time it ended, and the calls that
 * follow one another with the same entry form one row (Plan decision 96). A
 * turn that is the last one of its
 * record file may still be going on: the next run starts where that turn
 * began and reads it whole, and the record of the turn takes what it states
 * then. A record file that cannot be read is skipped and noted for the check,
 * and read again from its beginning by the next run; a note whose record
 * file is gone is dropped, as there is nothing to read again. A turn the
 * board wrote already — the record of an execution or a draft is kept — is
 * left to the board: only its numbers are completed. Returns how many record
 * files were read, how many turns were written or replaced, and how many
 * record files could not be read.
 */
export function collectUsage(workspace, { home = workspace.usageHome ?? homedir() } = {}) {
  const { db, root } = workspace;
  const report = { files: 0, turns: 0, failed: 0 };
  const dir = recordDirOf(root, { home });
  const notes = listRows(db, 'usage_progress');
  // A note of a conversation whose record file is gone has nothing to read again.
  for (const note of notes) {
    if (note.failed !== null && (note.file === null || !existsSync(note.file))) deleteRow(db, 'usage_progress', note.agent_session_id);
  }
  if (dir === null || !existsSync(dir)) {
    report.human = estimateHumanPresence(workspace, { home });
    return report;
  }
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.jsonl'))
    .sort();
  for (const name of files) {
    const file = join(dir, name);
    const agentSessionId = name.slice(0, -'.jsonl'.length);
    const progress = getRow(db, 'usage_progress', agentSessionId);
    const before = progress?.offset ?? 0;
    let size;
    try {
      size = statSync(file).size;
    } catch {
      continue;
    }
    // A record file that did not grow since it was read holds nothing new — its last turn may be read again only when the file grew —, unless reading it failed.
    if (progress !== undefined && progress.size === size && progress.failed === null) continue;
    // A record file that grew shorter than what was read was written again from its beginning: it is read again the same way, and a turn is in the store once.
    const base = size < before ? 0 : before;
    let buffer;
    try {
      const handle = openSync(file, 'r');
      try {
        buffer = Buffer.alloc(size - base);
        readSync(handle, buffer, 0, buffer.length, base);
      } finally {
        closeSync(handle);
      }
    } catch (error) {
      noteFailure(db, agentSessionId, file, `${file} cannot be read: ${error.message}`);
      continue;
    }
    report.files += 1;
    let read;
    try {
      read = turnsOf(buffer, base, file, root);
    } catch (error) {
      noteFailure(db, agentSessionId, file, error.message);
      continue;
    }
    const conversation = read.agentSessionId ?? agentSessionId;
    const written = transaction(db, () => {
      // The work sessions the calls are attributed by are read once: they do not change while the file is read.
      const work = workSessionsOf(db);
      let count = 0;
      for (const turn of read.turns) {
        if (turn.calls.length === 0) continue;
        // The rows the turn has in the store — the board may have written one —, in the order of their segments.
        const known = db.prepare('SELECT id, turn, source FROM usage WHERE agent_session_id = ? AND request_id = ? ORDER BY segment').all(conversation, turn.id);
        // A turn the board wrote is one segment the board attributed by its session: it is not cut by its calls, and only its numbers are completed (writeTurn keeps what the board wrote — the entry named here does not matter, and the turn is never shared).
        const whole = turnOf(turn.calls);
        const segments = known.some((row) => row.source === 'ui-agent') ? [{ entry: null, calls: turn.calls }] : segmentsOf(db, turn.calls, conversation, { work });
        // The number of the turn in its conversation follows the turns that are in the store already — the board may have written some —, as the file is read in order; the number of a turn the store holds already is the one it was written with.
        const number = known.length === 0 ? db.prepare('SELECT COUNT(DISTINCT request_id) AS count FROM usage WHERE agent_session_id = ?').get(conversation).count + 1 : known[0].turn;
        // The rows of the turn are numbered in a row: a segment shared by several entries is a row for each of them, with the numbers divided equally among them (Plan decision 115).
        let rows = 0;
        for (const segment of segments) {
          const usage = turnOf(segment.calls);
          // The entry of the segment — none when the usage counts for the workspace alone, or the turn is the board's —, or the entries that share it.
          const sharers = segment.entry?.shared ?? [segment.entry === null || segment.entry?.reqCode === null ? null : segment.entry];
          sharers.forEach((entry, at) => writeTurn(db, { entry, agentSessionId: conversation, requestId: turn.id, segment: ++rows, turn: number, source: 'cli', complete: true, ...sharedPart(usage, sharers.length, at) }));
        }
        // A segment the turn no longer has — its attribution changed as it went on — is taken away; what the board wrote stays.
        for (const row of known.slice(rows)) if (row.source !== 'ui-agent') deleteRow(db, 'usage', row.id);
        if (known.length === 0) count += 1;
      }
      return count;
    });
    report.turns += written;
    // The last turn of what was read may go on: the next run starts where it began.
    const last = read.turns.at(-1);
    const offset = last !== undefined && last.id === read.open ? last.firstAt : read.next;
    const data = { file, offset, size, read_at: nowIso() };
    if (progress === undefined) insertRow(db, 'usage_progress', { agent_session_id: agentSessionId, ...data });
    else changeRow(db, 'usage_progress', agentSessionId, { ...data, failed: null });
  }
  // What could not be read: by this run, or by the board after a turn — every note that states a failure.
  report.failed = listRows(db, 'usage_progress').filter((note) => note.failed !== null).length;
  // The presence of a person between their actions, estimated from what the workspace states — the last thing a run does with the records.
  report.human = estimateHumanPresence(workspace, { home });
  return report;
}

// ---- The presence of a person: estimated from their actions when the workspace is synced

/** Whether a time as a document states it names a time of day and not a day alone. */
const isTime = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value);

/**
 * The actions of a person in the workspace, by their time: the changes a
 * person made — the events whose actor is a person —, the decisions a person
 * ruled — the time of ruling of the documents that record a decision, when
 * they state a time and not a day alone —, and the messages a person sent to
 * a conversation, in the record files the command line keeps. An action
 * names the entry it concerns when it concerns one; a message names its
 * conversation and concerns the entry the conversation claimed.
 */
export function humanActionsOf(workspace, { home = workspace.usageHome ?? homedir() } = {}) {
  const { db, paths, root } = workspace;
  const actions = [];
  for (const event of db.prepare("SELECT at, req_code, code FROM event WHERE actor = 'human' AND req_code IS NOT NULL").all()) {
    const at = Date.parse(event.at);
    if (!Number.isNaN(at)) actions.push({ at, entry: { reqCode: event.req_code, code: event.code }, agentSessionId: null });
  }
  let names = [];
  try {
    names = readdirSync(paths.backlogs, { withFileTypes: true }).filter((found) => found.isDirectory() && kindOfCode(found.name) === 'req').map((found) => found.name);
  } catch {
    names = [];
  }
  // The documents that record a decision lie under `decisions/` of a requirement; they alone are read, not the whole suite — this runs with every sync.
  for (const name of names) {
    const directory = join(paths.backlogs, name, 'decisions');
    let files = [];
    try {
      files = readdirSync(directory).filter((file) => file.endsWith('.md')).sort();
    } catch {
      files = [];
    }
    for (const file of files) {
      let data;
      try {
        data = parseDocument(readFileSync(join(directory, file), 'utf8')).data;
      } catch {
        continue;
      }
      if (data?.type !== 'decision' || !isTime(data.ruled_at)) continue;
      const at = Date.parse(data.ruled_at);
      if (!Number.isNaN(at)) actions.push({ at, entry: { reqCode: name, code: name }, agentSessionId: null });
    }
  }
  const dir = recordDirOf(root, { home });
  if (dir !== null && existsSync(dir)) {
    // What a record file held the last time it was read is kept for the life of the workspace object — the board keeps one for as long as it runs —, and read again only when the file changed.
    const known = workspace.recordMessages ?? new Map();
    workspace.recordMessages = known;
    for (const name of readdirSync(dir).filter((entry) => entry.endsWith('.jsonl')).sort()) {
      const file = join(dir, name);
      let stats;
      try {
        stats = statSync(file);
      } catch {
        continue;
      }
      let messages = known.get(name);
      if (messages === undefined || messages.size !== stats.size || messages.mtimeMs !== stats.mtimeMs) {
        messages = { size: stats.size, mtimeMs: stats.mtimeMs, actions: userMessagesIn(file, name) };
        known.set(name, messages);
      }
      actions.push(...messages.actions);
    }
  }
  return actions.sort((one, other) => one.at - other.at);
}

/**
 * The messages of the user in a record file, as actions — the time of each
 * and the conversation it belongs to. The file is read as bytes, and a line
 * is read as text and parsed only when it can be a message of the user: a
 * record that names the role `user` holds the word as a string of JSON, and
 * no other line does, for a quotation mark inside a string of JSON is
 * written escaped. The record files of a workspace grow to hundreds of
 * megabytes, and this runs with every sync.
 */
function userMessagesIn(file, name) {
  const actions = [];
  let buffer;
  try {
    buffer = readFileSync(file);
  } catch {
    return actions;
  }
  for (const line of completeLineBuffers(buffer)) {
    if (!line.includes(USER_STRING)) continue;
    let record;
    try {
      record = JSON.parse(line.toString('utf8'));
    } catch {
      continue;
    }
    // A message of the user: the record states it on the line or in the message it carries.
    const user = record?.type === 'message' && (record.role === 'user' || record.message?.role === 'user');
    if (!user || typeof record.timestamp !== 'number') continue;
    actions.push({ at: record.timestamp, entry: null, agentSessionId: record.sessionId ?? name.slice(0, -'.jsonl'.length) });
  }
  return actions;
}

/** The word `user` as a string of JSON. */
const USER_STRING = Buffer.from('"user"');

/**
 * The complete lines of a record file as bytes, without their line endings
 * and without the lines that hold nothing but spaces; a last line that no
 * newline ends is still being written and is left out. The lines are not
 * read as text until one of them is needed.
 */
function completeLineBuffers(buffer) {
  const lines = [];
  const end = buffer.lastIndexOf(NEWLINE);
  let start = 0;
  while (start < end) {
    const stop = buffer.indexOf(NEWLINE, start);
    let last = stop === -1 || stop > end ? end : stop;
    if (last > start && buffer[last - 1] === 0x0d) last -= 1;
    let blank = true;
    for (let index = start; index < last && blank; index += 1) blank = buffer[index] === 0x20 || buffer[index] === 0x09;
    if (!blank) lines.push(buffer.subarray(start, last));
    start = (stop === -1 || stop > end ? end : stop) + 1;
  }
  return lines;
}

/** The entry the work sessions of a conversation claimed — one entry, or none when the conversation claimed several or none. */
function entryClaimedBy(db, agentSessionId) {
  if (agentSessionId === null || agentSessionId === undefined) return null;
  const rows = db.prepare("SELECT DISTINCT req_code, code FROM work_log WHERE session_id = ? AND source NOT IN ('estimate', 'confirm')").all(agentSessionId);
  return rows.length === 1 ? { reqCode: rows[0].req_code, code: rows[0].code } : null;
}

/**
 * Estimates the presence of a person between their actions and records it:
 * the time between two actions of a person that lie no more than half an
 * hour apart counts as human presence, and is attributed to the entry the
 * later action concerns — or the earlier one, or the entry the conversation
 * claimed —; a longer gap counts as no presence. Every span is recorded
 * once, however often the run is made again. Returns how many actions were
 * found and how many spans were recorded by this run.
 */
export function estimateHumanPresence(workspace, { home = workspace.usageHome ?? homedir() } = {}) {
  const { db } = workspace;
  const actions = humanActionsOf(workspace, { home });
  let written = 0;
  transaction(db, () => {
    for (let index = 1; index < actions.length; index += 1) {
      const earlier = actions[index - 1];
      const later = actions[index];
      const gap = later.at - earlier.at;
      if (gap <= 0 || gap > HUMAN_GAP_LIMIT_MS) continue;
      const entry = later.entry ?? earlier.entry ?? entryClaimedBy(db, later.agentSessionId ?? earlier.agentSessionId);
      if (entry === null) continue;
      if (recordHumanEstimate(db, { entry, startedAt: new Date(earlier.at).toISOString(), endedAt: new Date(later.at).toISOString(), sessionId: later.agentSessionId ?? earlier.agentSessionId }) !== null) written += 1;
    }
  });
  return { actions: actions.length, written };
}

/**
 * The turns of the complete lines of a record file, in the order of the
 * file, each with the calls its records hold and the byte its first record
 * lies at; `open` is the turn of the last record that names one — the turn
 * that may go on —, and `next` the byte after the last complete line.
 */
function turnsOf(buffer, base, file, root) {
  const { lines, next } = linesFrom(buffer, base);
  const turns = new Map();
  let agentSessionId = null;
  let open = null;
  for (const line of lines) {
    let record;
    try {
      record = JSON.parse(line.text);
    } catch (error) {
      throw new UsageError(`${file}: the record at byte ${line.at} is not JSON (${error.message})`, 'malformed');
    }
    if (record === null || typeof record !== 'object' || Array.isArray(record)) throw new UsageError(`${file}: the record at byte ${line.at} is not a record`, 'malformed');
    if (agentSessionId === null && typeof record.sessionId === 'string' && record.sessionId !== '') agentSessionId = record.sessionId;
    const id = record.providerData?.conversationRequestId;
    if (typeof id !== 'string' || id === '') continue;
    open = id;
    if (!turns.has(id)) turns.set(id, { id, firstAt: line.at, calls: [] });
    // A record of another directory is not read: the record files of a workspace hold its conversations alone, but a path that moved leaves records behind.
    if (!inWorkspace(record, root)) continue;
    const call = callOf(record);
    if (call !== null) turns.get(id).calls.push(call);
  }
  return { turns: [...turns.values()], agentSessionId, open, next };
}

// ---- What the usage adds up to, for the page and for the export

/** An hour in milliseconds. */
const HOUR_MS = 60 * 60 * 1000;

/** The usage of nothing: every count zero, the credit empty. */
export function noTotals() {
  return { turns: 0, calls: 0, inputTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0, outputTokens: 0, thinkingTokens: 0, credit: null, modelMs: 0 };
}

/** Adds usage up: every count, the credit when a part states one, the time of the model calls. */
export function addTotals(...parts) {
  const total = noTotals();
  for (const part of parts) {
    if (part === null || part === undefined) continue;
    for (const key of ['turns', 'calls', 'inputTokens', 'cacheHitTokens', 'cacheMissTokens', 'outputTokens', 'thinkingTokens', 'modelMs']) total[key] += part[key] ?? 0;
    if (part.credit !== null && part.credit !== undefined) total.credit = roundCredit((total.credit ?? 0) + part.credit);
  }
  return total;
}

/** A row of the usage table as the totals are made of; the turns are counted apart, as a turn may hold several rows. */
const totalsOfRow = (row) => ({ turns: 0, calls: row.model_calls, inputTokens: row.input_tokens, cacheHitTokens: row.cache_hit_tokens, cacheMissTokens: row.cache_miss_tokens, outputTokens: row.output_tokens, thinkingTokens: row.thinking_tokens, credit: row.credit, modelMs: row.model_ms });

/** The turn a row of the usage table belongs to: its conversation and the number the command line gave the turn; a row that names no turn is one of its own. */
const turnKey = (row) => `${row.agent_session_id ?? ''}|${row.request_id ?? row.id}`;

/**
 * The usage of the store by the entry it is attributed to, and by the
 * requirement whose statistics count it when it is attributed to no entry:
 * what the page and the export add up over an entry and the entries under it.
 * A turn is counted once under an entry however many rows it holds there.
 */
export function usageTotals(db) {
  const byEntry = new Map();
  const byRequirement = new Map();
  const loose = noTotals();
  // The different turns of every bucket, by the key of the bucket.
  const turns = new Map();
  const note = (key, row) => {
    if (!turns.has(key)) turns.set(key, new Set());
    turns.get(key).add(turnKey(row));
  };
  for (const row of db.prepare('SELECT id, req_code, code, agent_session_id, request_id, model_calls, input_tokens, cache_hit_tokens, cache_miss_tokens, output_tokens, thinking_tokens, credit, model_ms FROM usage').all()) {
    const totals = totalsOfRow(row);
    if (row.req_code !== null && row.code !== null) {
      byEntry.set(usageKey(row), addTotals(byEntry.get(usageKey(row)), totals));
      note(usageKey(row), row);
    } else if (row.req_code !== null) {
      byRequirement.set(row.req_code, addTotals(byRequirement.get(row.req_code), totals));
      note(row.req_code, row);
    } else {
      addTotalsInto(loose, totals);
      note('', row);
    }
  }
  // The turns of a bucket are the different turns among its rows.
  const withTurns = (totals, key) => ({ ...totals, turns: turns.get(key)?.size ?? 0 });
  return {
    byEntry: new Map([...byEntry].map(([key, totals]) => [key, withTurns(totals, key)])),
    byRequirement: new Map([...byRequirement].map(([key, totals]) => [key, withTurns(totals, key)])),
    loose: withTurns(loose, ''),
  };
}

/** Adds `part` into `total`, which is changed and returned. */
function addTotalsInto(total, part) {
  const sum = addTotals(total, part);
  for (const key of Object.keys(total)) total[key] = sum[key];
  return total;
}

/**
 * The usage of the turns of one session of the board, in the order of its
 * turns, with the reason the usage of the conversation could not be read
 * when it could not: what the detail of the session states.
 */
export function sessionUsage(db, sessionId, agentSessionId) {
  const turns = db
    .prepare('SELECT turn, started_at, ended_at, model, model_calls, input_tokens, cache_hit_tokens, cache_miss_tokens, output_tokens, thinking_tokens, credit, model_ms, complete FROM usage WHERE session_id = ? ORDER BY turn, started_at')
    .all(sessionId)
    .map((row) => ({
      turn: row.turn,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      model: row.model,
      calls: row.model_calls,
      inputTokens: row.input_tokens,
      cacheHitTokens: row.cache_hit_tokens,
      cacheMissTokens: row.cache_miss_tokens,
      outputTokens: row.output_tokens,
      thinkingTokens: row.thinking_tokens,
      credit: row.credit,
      modelMs: row.model_ms,
      complete: row.complete === 1,
    }));
  const note = agentSessionId === null ? undefined : db.prepare('SELECT failed FROM usage_progress WHERE agent_session_id = ? AND failed IS NOT NULL').get(agentSessionId);
  return { turns, failure: note?.failed ?? null };
}

/** A field of a CSV line: text with its quotes doubled inside quotes when it holds a comma, a quote or a line break. */
const csvCell = (value) => {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/**
 * The usage of every entry as CSV, UTF-8 with a header — one line for the
 * requirement, each of its features, tasks and steps, and its Hotfix entries
 * with their steps: the code, the level, the turns, the tokens with the parts
 * of the input and of the output, the credit, the hours of the work sessions
 * and the hours the model calls took. The usage of a feature, a task or a
 * requirement is what was attributed to it and to the entries under it; the
 * line of a requirement counts the turns that could be attributed to no
 * entry of it as well. `req` names one requirement; without it every
 * requirement is exported. An entry with no usage in its scope states no
 * line; without any usage the header alone is written.
 */
export function exportUsage(workspace, { req = null, lang = workspace.lang } = {}) {
  const { db } = workspace;
  const text = CSV[lang] ?? CSV['zh-CN'];
  const totals = usageTotals(db);
  if (req !== null && db.prepare("SELECT 1 FROM item WHERE kind = 'req' AND code = ?").get(req) === undefined) throw new CommandError(`${req} is not in the index of the tracking store; run \`asdm-backlogs sync\` first`);
  const rows = listRows(db, 'item').filter((item) => item.req_code !== null && !String(item.path).startsWith('reserved:') && (req === null || item.req_code === req));
  const children = new Map();
  for (const item of rows) {
    if (!children.has(item.parent_id)) children.set(item.parent_id, []);
    children.get(item.parent_id).push(item);
  }
  for (const group of children.values()) group.sort((one, other) => compareCodes(one.code, other.code));
  // What an entry states: its own usage and that of the entries under it — by attribution —, and for a requirement the usage that counted for it alone.
  const memo = new Map();
  const usageOf = (item) => {
    if (memo.has(item.id)) return memo.get(item.id);
    const under = (children.get(item.id) ?? []).map(usageOf);
    const own = addTotals(totals.byEntry.get(`${item.req_code}|${item.code}`), ...(item.kind === 'req' ? [totals.byRequirement.get(item.code)] : []));
    return memo.set(item.id, addTotals(own, ...under)).get(item.id);
  };
  const line = (item, hours) => {
    const usage = usageOf(item);
    // The hours are stated up to four decimals; what is not stated is left empty.
    const stated = (value) => (value === null || value === undefined ? '' : Number(value.toFixed(4)));
    return [item.code, text.levels[item.kind], usage.turns, usage.calls, usage.inputTokens, usage.cacheHitTokens, usage.cacheMissTokens, usage.outputTokens, usage.thinkingTokens, usage.credit ?? '', stated(hours.agent.estimate), stated(hours.human.estimate), stated(hours.agent.actual), stated(hours.human.actual)].map(csvCell).join(',');
  };
  const lines = [text.header.map(csvCell).join(',')];
  // An entry nothing of whose scope was used, and no hours of any kind are stated for, states no line: without any the header alone is written.
  const walk = (item) => {
    const hours = hoursTotalOf(db, item);
    const usage = usageOf(item);
    if (usage.turns > 0 || Object.values(hours).some((kind) => kind.estimate !== null || kind.actual !== null)) lines.push(line(item, hours));
    for (const child of children.get(item.id) ?? []) walk(child);
  };
  for (const root of rows.filter((item) => item.kind === 'req')) walk(root);
  return `${lines.join('\n')}\n`;
}

/** The texts of the CSV in the working languages. */
const CSV = {
  'zh-CN': {
    header: ['编号', '层级', '轮次', '模型调用次数', '输入 token', '其中缓存命中', '其中缓存未命中', '输出 token', '其中思考', '额度', 'agent 预估（小时）', '人工预估（小时）', 'agent 实际（小时）', '人工实际（小时）'],
    levels: { req: '需求', ft: '特性', task: '任务', step: '步骤', hotfix: 'Hotfix' },
  },
  'en-US': {
    header: ['Code', 'Level', 'Turns', 'Model calls', 'Input tokens', 'of which cache hits', 'of which cache misses', 'Output tokens', 'of which reasoning', 'Credit', 'Agent estimate (hours)', 'Human estimate (hours)', 'Agent actual (hours)', 'Human actual (hours)'],
    levels: { req: 'requirement', ft: 'feature', task: 'task', step: 'step', hotfix: 'Hotfix' },
  },
};
