// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The sessions the board starts for an agent. A session is one request a person made on the page — an action on an entry —, from the click to its end: it waits in the queue, an agent assesses it or carries it out, a person confirms what needs confirming, the server commits the change through the command layer, verifies it and ends the session. The sessions are recorded in the table `session` of the tracking store; they lock their entry and the entries above and under it while they wait or run, and the assessments, the executions and the commits each have a limit of how many may run at once. A status action the board can carry out at once takes the fast lane and is no session. The work of the status actions is here too: what an agent is asked with the facts of the entry, how the server writes through the command layer and verifies it — the validation layer —, and the three ways out of a session that ended as refused.
import { stepStatusIn } from './docs.mjs';
import { readVocab } from './vocab.mjs';
import { parseDocument } from './frontmatter.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTIONS, CONCLUSIONS, continuationOf, executionRequestOf, notReachedOf, parseConclusion, proposalOf } from './actions.mjs';
import { isReading, noticeOf, startAgent } from './agent.mjs';
import { check as checkCommand, titlesOf } from './cli-inspect.mjs';
import { addDependency, listDependencies, readDependsLine, readPreconditionsHeading, wouldCircle } from './cli-dep.mjs';
import { setStatusOf, statusNamed } from './cli-status.mjs';
import { syncWorkspace } from './cli-sync.mjs';
import { compareCodes } from './codes.mjs';
import { CommandError } from './options.mjs';
import { storePath } from './paths.mjs';
import { ancestorsOf, dependsOn, isBlocked, isReady, upstreamOf, waitingFor, WORK_KINDS } from './ready.mjs';
import { SESSION_STAGES, SESSION_STATUSES, changeRow, getRow, insertRow, newGuid, nowIso, transaction } from './schema.mjs';
import { STEP_STATUSES, wordsOf } from './status.mjs';
import { childrenOf, estimateOf, openChildren, openSessions, openWork, recordEvent, resolveEntry, workedTotalMs, HOUR_MS, writeFrontmatter, setStepDone, confirmPlanChange } from './tracking.mjs';
import { recordDirOf } from './usage.mjs';
import { agentSettings } from './workspace.mjs';

/** How a session ended: the action was carried out and verified; there was nothing to do any more; the agent advised against it; the entry changed again while the session ran; something failed — the agent, the commit or the verification —; it ran out of time; it was cancelled, by a person or with the board; or the board stopped while it ran. */
export const OUTCOMES = Object.freeze(['success', 'unnecessary', 'rejected', 'changed', 'failed', 'timeout', 'cancelled', 'interrupted']);

/** What a person answers to a session that waits for them: to carry the action out after all, or to drop it. */
export const DECISIONS = Object.freeze(['execute', 'drop']);

/** How the entry of the session that locks an entry lies to it: it is the entry itself; it lies above; or it lies under. */
export const LOCK_RELATIONS = Object.freeze(['self', 'ancestor', 'descendant']);

/** How long the board waits for the work of a cancelled session to stop before it lets go of the place the session holds. */
export const CANCEL_GRACE_MS = 5000;

// The messages in the working languages.
const TEXT = {
  'zh-CN': {
    unknownAction: (action) => `没有这个动作：${action}`,
    inputMissing: (input, action) => `动作「${action}」需要${input === 'reason' ? '原因' : input === 'note' ? '说明' : input}`,
    notAnEntry: '动作针对的是特性、任务、步骤或 Hotfix 条目，不是需求',
    queueFull: (limit) => `排队的会话已有 ${limit} 个，达到上限；先取消一些再触发`,
    noSession: (id) => `没有编号为 ${id} 的会话`,
    ended: (id) => `会话 ${id} 已经结束`,
    committing: (id) => `会话 ${id} 正在写入，不能取消；等它写完`,
    notConfirming: (id) => `会话 ${id} 不在等待确认，不能应答`,
    unknownDecision: (decision) => `应答只能是 execute（确认执行）或 drop（放弃），不是 ${decision}`,
    stopping: '看板正在停止，不再接受新的触发',
    notRejected: (id) => `会话 ${id} 不是被拒绝的会话，没有三条出路`,
    decided: (id) => `会话 ${id} 的出路已经选过`,
    reasonNeeded: '强制放行需要原因',
    locked: (id) => `条目正由另一个会话处理，等它结束再放行会话 ${id}`,
  },
  'en-US': {
    unknownAction: (action) => `there is no action ${action}`,
    inputMissing: (input, action) => `the action ${action} needs ${input === 'reason' ? 'a reason' : input === 'note' ? 'a note' : input}`,
    notAnEntry: 'an action is about a feature, a task, a step or a Hotfix entry, not about a requirement',
    queueFull: (limit) => `${limit} sessions wait in the queue already, which is the limit; cancel some before you trigger more`,
    noSession: (id) => `there is no session ${id}`,
    ended: (id) => `the session ${id} has ended`,
    committing: (id) => `the session ${id} is being committed and cannot be cancelled; wait until it is written`,
    notConfirming: (id) => `the session ${id} does not wait for a confirmation and cannot be answered`,
    unknownDecision: (decision) => `an answer is execute or drop, not ${decision}`,
    stopping: 'the board is stopping and takes no new request',
    notRejected: (id) => `the session ${id} was not rejected and has no ways out`,
    decided: (id) => `a way out of the session ${id} was chosen already`,
    reasonNeeded: 'carrying a session through takes a reason',
    locked: (id) => `another session works on the entry; let it end before the session ${id} is carried through`,
  },
};

/**
 * An error of the sessions that the interface of the board answers with its
 * status: `code` names what went wrong — `E_ACTION`, `E_INPUT` and
 * `E_DECISION` for a request that is not well formed, `E_NO_ENTRY` for a code
 * that names no entry, `E_NO_SESSION` for a session that is not there,
 * `E_QUEUE_FULL` when no more session can wait, and `E_ENDED`,
 * `E_COMMITTING` and `E_NOT_CONFIRMING` for a session that cannot be changed
 * as asked.
 */
export class SessionError extends CommandError {
  constructor(message, { exitCode = 1, code = 'E_SESSION' } = {}) {
    super(message, exitCode);
    this.name = 'SessionError';
    this.code = code;
  }
}

/** The details of a session as an object; details that cannot be read are an empty object. */
function detailOf(text) {
  try {
    const detail = JSON.parse(text);
    return detail !== null && typeof detail === 'object' && !Array.isArray(detail) ? detail : {};
  } catch {
    return {};
  }
}

/** A session as the store holds it, with its details as an object; `undefined` stays `undefined`. */
const read = (row) => (row === undefined ? undefined : { ...row, detail: typeof row?.detail === 'string' ? detailOf(row.detail) : (row.detail ?? {}) });

/**
 * Writes a session into the store and returns it with its details as an
 * object. This is how a session comes into the table — the board does it when
 * a person triggers an action, and a script does it to put sessions in place.
 * A session that ended states how it ended in `detail.outcome`; one that
 * waits or runs states no outcome and has not ended.
 */
export function recordSession(db, { id = newGuid(), itemId, action, status = 'queued', stage, batchId = null, agentSessionId = null, startedAt = nowIso(), endedAt = null, detail = {} } = {}) {
  if (!SESSION_STATUSES.includes(status)) throw new RangeError(`unknown status of a session: ${status}`);
  const ended = status === 'ended';
  const at = ended ? null : (stage ?? 'waiting');
  if (at !== null && !SESSION_STAGES.includes(at)) throw new RangeError(`unknown stage of a session: ${at}`);
  const body = { ...detail };
  if (ended ? !OUTCOMES.includes(body.outcome) : body.outcome != null) throw new RangeError(ended ? `a session that ended states how it ended: one of ${OUTCOMES.join(', ')}` : 'a session that has not ended states no outcome');
  // What every session states: no outcome while it waits or runs, and the stage it is in with when it began.
  if (!ended) body.outcome = null;
  body.stages ??= at === null ? [] : [{ stage: at, at: startedAt }];
  return read(insertRow(db, 'session', { id, item_id: itemId, action, status, stage: at, batch_id: batchId, agent_session_id: agentSessionId, started_at: startedAt, ended_at: ended ? (endedAt ?? nowIso()) : null, detail: JSON.stringify(body) }));
}

/** The session `id` with its details as an object; `undefined` when there is none. */
export function sessionOf(db, id) {
  return read(getRow(db, 'session', id));
}

/** The sessions of the store, the earliest first; only those that have not ended with `open`. */
export function sessionsOf(db, { open = false } = {}) {
  return db.prepare(`SELECT * FROM session ${open ? 'WHERE ended_at IS NULL ' : ''}ORDER BY started_at, rowid`).all().map(read);
}

/** Whether a session needs a person: one that waits for their confirmation; one that ended with the agent advising against the action, or with the rule of the command refusing the commit, and leaves them the choice what to do — until they chose a way out —; one whose verification did not pass. */
export function needsAttention(session) {
  const { status, stage, detail } = read(session);
  if (status === 'running') return stage === 'confirming';
  if (detail.outcome === 'rejected') return !WAYS_OUT.includes(detail.decision?.decision);
  return detail.outcome === 'failed' && detail.failure?.kind === 'verification';
}

/** How a person can leave a session that ended as rejected: they drop it, or they deal with the entries it waits for first; carrying it through goes on in the same session and is not a way out of it. */
export const WAYS_OUT = Object.freeze(['drop', 'complete-upstream']);

/**
 * A session as the page and the work of the board see it: what the fixed
 * columns state, the code and the kind of its entry, the group of its action,
 * how it ended so far, whether it needs a person, and its details.
 */
export function sessionView(db, row) {
  const session = read(row);
  // The entry of a session that ended while its entry left the index is named by its codes alone.
  const item = session.item_id === null ? undefined : getRow(db, 'item', session.item_id);
  return {
    id: session.id,
    itemId: session.item_id,
    code: item?.code ?? session.code ?? null,
    kind: item?.kind ?? null,
    action: session.action,
    group: ACTIONS[session.action]?.group ?? null,
    status: session.status,
    stage: session.stage,
    outcome: session.detail.outcome ?? null,
    batchId: session.batch_id,
    agentSessionId: session.agent_session_id,
    startedAt: session.started_at,
    endedAt: session.ended_at,
    attention: needsAttention(session),
    detail: session.detail,
  };
}

/**
 * Whether an action is still worth an agent by the rule of its definition:
 * an entry that was deleted is not, and a status action is not when the entry
 * has the status the action writes already; there is nothing to execute on
 * an entry that is completed or cancelled. Everything else is — whether
 * there is something to align, to review or to draft is for the agent to
 * find out.
 */
export function stillNeeded(db, session) {
  const item = session.itemId === null ? undefined : getRow(db, 'item', session.itemId);
  if (item === undefined || item.deleted_at !== null) return { needed: false, because: 'deleted' };
  const definition = ACTIONS[session.action];
  // A status action that writes nothing — the review — has no status the entry could have already.
  const target = definition?.group === 'status' ? (definition.direct?.writes?.status ?? definition.agent?.writes?.status) : undefined;
  if (target !== undefined && item.status === target) return { needed: false, because: 'satisfied' };
  if (session.action === 'execute' && (item.status === 'done' || item.status === 'cancelled')) return { needed: false, because: 'satisfied' };
  return { needed: true, because: null };
}

/** The entries a session locks: its own entry, the entries above it and the entries under it that are not deleted. */
function scopeOf(db, itemId) {
  const ids = new Set(ancestorsOf(db, getRow(db, 'item', itemId)).map((entry) => entry.id));
  const visit = (parent) => {
    for (const child of db.prepare('SELECT id FROM item WHERE parent_id = ? AND deleted_at IS NULL').all(parent)) {
      ids.add(child.id);
      visit(child.id);
    }
  };
  visit(itemId);
  return ids;
}

/**
 * The sessions that have not ended and lock the entry `itemId`: the entry of
 * the session is the entry itself, lies above it or lies under it. Each comes
 * with how the entry of the session lies to the entry — `self`, `ancestor`
 * or `descendant`. Two entries that merely lie under the same feature do not
 * lock each other.
 */
function lockersOf(db, itemId) {
  const lockers = [];
  const above = new Set(ancestorsOf(db, getRow(db, 'item', itemId)).map((entry) => entry.id));
  for (const session of sessionsOf(db, { open: true })) {
    if (above.has(session.item_id)) lockers.push({ session, relation: session.item_id === itemId ? 'self' : 'ancestor' });
    else if (scopeOf(db, session.item_id).has(itemId)) lockers.push({ session, relation: 'descendant' });
  }
  return lockers;
}

/**
 * Whether the document and the store agree on an entry as they stand now.
 * `consistent` is `true` when they do; `false` when one side changed since
 * they were last in step — `how` says which: `use-document` or
 * `write-document` — or when both changed and disagree (`conflict`); `null`
 * when the entry was deleted or its document cannot be read.
 */
function verifiedEntry(db, root, itemId) {
  const item = getRow(db, 'item', itemId);
  if (item === undefined) return { consistent: null, how: 'deleted' };
  // The status of the entry as its document states it, in the frontmatter — or, for a step, in its box.
  let document;
  try {
    const file = item.kind === 'req' ? planPathOf(root, item.path) : join(root, item.path);
    const { data, body } = parseDocument(readFileSync(file, 'utf8'));
    document = item.kind === 'step' ? stepStatusIn(body, item.code) : data?.status ?? null;
  } catch {
    return { consistent: null, how: 'document-unreadable' };
  }
  if (document === null || document === undefined) return { consistent: null, how: 'entry-missing' };
  if (document === item.status) return { consistent: true, how: 'none', status: item.status };
  return { consistent: false, how: 'document', document, store: item.status };
}

/** The Plan of a requirement: the first document of its directory named after the Plan. */
function planPathOf(root, dir) {
  const found = readdirSync(join(root, dir)).find((name) => /^[A-Z]{3}\d{3}-Plan-[a-z0-9-]+\.md$/.test(name));
  return found === undefined ? null : join(dir, found);
}

/** What `check` reports for the workspace as it stands now, without changing anything: whether it found a problem, and its lines. */
function checkedWorkspace(workspace, check) {
  const lines = [];
  try {
    const code = check({ cwd: workspace.root, stdout: { write(chunk) { lines.push(String(chunk)); return true; } } });
    return { ok: code === 0, lines: lines.join('').split('\n').filter((line) => line !== '') };
  } catch (error) {
    return { ok: false, lines: [], error: error.message };
  }
}

// ---- The validation layer: what follows a commit through the command layer

/**
 * What Git sees as changed in the repository of the management area — the
 * lines of `git status --porcelain`, each with the path it names — or `null`
 * when the management area is not in a Git repository, or Git is not there:
 * the files that changed cannot be told then.
 */
export function gitChangesOf(workspace) {
  try {
    const top = execFileSync('git', ['-C', workspace.paths.asdm, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const lines = execFileSync('git', ['-C', top, 'status', '--porcelain'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter((line) => line !== '');
    // A line names one path — after the two columns of its state —, or the new path of a rename.
    return { top, changed: lines.map((line) => line.slice(3).split(' -> ').at(-1)) };
  } catch {
    return null;
  }
}

/**
 * What the validation layer states about the files of a commit: the files
 * Git sees as changed beyond what it saw before the commit — `before` is what
 * `gitChangesOf` stated then — lie among `documents` — paths relative to the
 * root of the workspace — and the ledger; when the management area is not in
 * a Git repository the check states that it could not be made.
 */
function filesBeyond(workspace, { before, documents = [], git = gitChangesOf }) {
  const { root, paths } = workspace;
  const after = git(workspace);
  if (before === null || after === null) return { ok: null, verified: false, changed: [], outside: [], reason: 'not a Git repository' };
  // Git names the real path of the repository; the files of the workspace are named from it the same way.
  const real = realpathSync(root);
  const expected = new Set([paths.ledger, ...documents.map((path) => join(root, path))].map((file) => relative(after.top, join(real, relative(root, file))).split(sep).join('/')));
  const changed = after.changed.filter((path) => !before.changed.includes(path));
  return { ok: changed.every((path) => expected.has(path)), verified: true, changed, outside: changed.filter((path) => !expected.has(path)) };
}

/**
 * The validation layer after a commit through the command layer, in the order
 * of the design. First the document and the tracking store are compared on
 * `item`: when they disagree the status is written once more with `write` —
 * the function of the command layer — and compared again; `sync` is not run,
 * for it would take the old status of the document over. Then the status is
 * the one expected, then `check` reports no problem, and last the files Git
 * sees as changed beyond what it saw before the commit lie among `documents`
 * and the ledger. Nothing is undone when a check does not pass: the result is
 * reported. Returns `ok` — whether every check passed, a check that could not
 * be made aside — and `checks` by name.
 */
export function verifyWrite(workspace, { item, status, write, before, documents = [], check = checkCommand, git = gitChangesOf }) {
  const { db } = workspace;
  const checks = {};
  // What the document and the store stated when the entry was looked at first is kept; `after` states how they stand once the status was written again.
  const found = verifiedEntry(db, workspace.root, item.id);
  let agreement = found;
  let rewritten = false;
  if (found.consistent === false) {
    write();
    rewritten = true;
    agreement = verifiedEntry(db, workspace.root, item.id);
  }
  checks.store = { ok: agreement.consistent === true, rewritten, how: found.how, document: found.document ?? null, store: found.store ?? found.status ?? null, ...(rewritten ? { after: agreement.how } : {}) };
  const now = getRow(db, 'item', item.id);
  checks.status = { ok: now?.status === status, expected: status, actual: now?.status ?? null };
  const report = checkedWorkspace(workspace, check);
  checks.check = { ok: report.ok, lines: report.lines, ...(report.error ? { error: report.error } : {}) };
  checks.files = filesBeyond(workspace, { before, documents, git });
  const failed = Object.entries(checks).filter(([, result]) => result.ok === false).map(([name]) => name);
  return { ok: failed.length === 0, checks, ...(failed.length > 0 ? { message: `the verification after the commit did not pass: ${failed.join(', ')}` } : {}) };
}

/**
 * Writes the status of an entry through the command layer — as the command
 * line `status` does — and verifies what was written: the fast lane of the
 * board. `before` is what Git saw before the write when the caller read it;
 * it is read here otherwise. The rules of the command decide before anything
 * is written; an error of the command layer is thrown as it came.
 */
export function commitStatus(workspace, { code, req, word, force = false, reason, actor = 'human', source = 'board', sessionId = null, documents = [], before, check, git }) {
  const seen = before ?? gitChangesOf(workspace);
  const written = setStatusOf(workspace, { code, req, word, force, reason, actor, source, sessionId });
  const item = resolveEntry(workspace.db, code, { req });
  // A document that lost the write gets the status written again by the write function of the command layer — the rules held at the first write, and no second work session opens. The box of a step is written again as a box; the status of any other entry in the frontmatter of its document.
  const verification = verifyWrite(workspace, { item, status: word, write: () => (item.kind === 'step' ? setStepDone(workspace, item, word === 'done') : writeFrontmatter(workspace, item, { status: word })), before: seen, documents: [...new Set([item.path, ...documents])], check, git });
  return { ...written, verification };
}

/**
 * Records what the start of the board finds: every session that has not
 * ended — the board stopped while it waited or ran — ends as interrupted,
 * and nothing is carried on. Its entry is verified as it stands now, and the
 * result is kept with the session: whether the document and the store agree
 * on the entry, and what `check` reports for the workspace. A work session
 * an agent held for the session — it executed or drafted — ends with it, so
 * that the entry is not left claimed. The entries the sessions locked are
 * free from then on. Returns the sessions as they ended.
 */
export function interruptSessions(workspace, { check = checkCommand } = {}) {
  const { db, root } = workspace;
  const open = sessionsOf(db, { open: true });
  if (open.length === 0) return [];
  const at = nowIso();
  // `check` reads the store through a connection of its own, so it runs before anything is written.
  const report = checkedWorkspace(workspace, check);
  return transaction(db, () =>
    open.map((session) =>
      read(
        changeRow(db, 'session', session.id, {
          status: 'ended',
          stage: null,
          ended_at: at,
          detail: JSON.stringify({ ...session.detail, outcome: 'interrupted', interrupted: { at, stage: session.stage, workSessionsClosed: closeWorkOf(db, session.item_id, session.id, at), verification: { entry: verifiedEntry(db, root, session.item_id), check: report } } }),
        }),
      ),
    ),
  );
}

/** The entry the rule "one execution at a time in a feature" is about: the feature or the Hotfix entry an entry belongs to, or the entry itself when it lies under neither. */
function unitOf(db, item) {
  return ancestorsOf(db, item).find((entry) => entry.kind === 'ft' || entry.kind === 'hotfix')?.id ?? item.id;
}

/**
 * What the store and the document of an entry state at a moment — the status,
 * the revision number, the status the document had when it was last in step,
 * the statuses of the entries it depends on and the time its document was
 * last modified. A session keeps this from its assessment and compares it
 * before it commits.
 */
function snapshotOf(db, root, itemId) {
  const item = getRow(db, 'item', itemId);
  const file = join(root, item.path);
  return {
    status: item.status,
    rev: item.rev,
    document: null,
    upstream: dependsOn(db, item)
      .map((other) => [other.code, other.status])
      .sort(([left], [right]) => compareCodes(left, right)),
    modifiedAt: existsSync(file) ? statSync(file).mtimeMs : null,
  };
}

/** A whole number above zero, or `fallback` when the setting states none. */
function countOf(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** What a step of a session ends with when the board has no way to carry it out — an action this version of the board does not connect to an agent yet. */
function notConnected(step) {
  const message = `${step} is not connected to an agent in this version of the board`;
  return () => {
    throw Object.assign(new Error(message), { sessionOutcome: 'failed', failure: { kind: step, message } });
  };
}

/**
 * Whether the case the board carries out without an agent — the fast lane —
 * holds for an entry: the action is one the board can execute directly, and
 * its case is `always`, or `ready` and the entry is one of the next ones, or
 * `children-done` and every entry under it is completed or cancelled.
 */
export function directCase(definition, db, item) {
  if (definition.direct === null) return false;
  if (definition.direct.when === 'always') return true;
  if (definition.direct.when === 'ready') return WORK_KINDS.includes(item.kind) && isReady(db, item);
  if (definition.direct.when === 'children-done') return openChildren(db, item).length === 0;
  return false;
}

/** Whether the verdict of `needed` says the action is still worth an agent; a hook may answer with `true` or `false`, or with `{ needed, because }`. */
const verdictOf = (verdict) => (typeof verdict === 'object' && verdict !== null ? verdict.needed === true : verdict === true);

/** Why `needed` found nothing to do, as the hook stated it. */
const becauseOf = (verdict) => (typeof verdict === 'object' && verdict !== null ? verdict : { needed: false, because: null });

/**
 * The sessions of one open workspace. `trigger` starts a session, `cancel`
 * and `confirm` are what a person does with one, `get`, `open` and `locked`
 * are what the page reads, and `stop` ends the work when the board stops.
 *
 * The work of a session is not done here — what an agent is asked, what is
 * written and how it is verified is given by the caller:
 *
 * - `needed(session)` says whether the action is still worth an agent when the turn of the session comes; by default an entry that was deleted and a status the entry has already make it unnecessary;
 * - `evaluate(session, { signal, snapshot, progress })` has an agent assess a status or a proposal action and returns `{ conclusion, reason, suggestion, proposal }` — the conclusion is one of `CONCLUSIONS` —, or `{ outcome: 'timeout' | 'failed', message }` when no conclusion was reached; what it notes with `progress(patch)` is kept until the next change of stage;
 * - `run(session, { signal, snapshot, progress, settle })` has an agent carry an execution action out and returns `{ outcome, message }`; what it notes with `progress(patch)` is told to the page at once and kept until the next change of stage, and what it states with `settle(patch)` is written into the record of the session when the session ended meanwhile — cancelled, for one — and is kept in memory otherwise;
 * - `commit(session, { signal })` writes the change through the command layer and returns what was written; an error it throws ends the session as failed, or as `error.sessionOutcome` when it states one;
 * - `verify(session, written)` checks what was written and returns `{ ok, ... }`;
 * - `onChange(session)` is told of every change of a session, and `onProgress(session)` of every progress a hook notes between two stages — in memory alone, nothing is written to the store for it.
 *
 * A session that waits or runs is written to the store when its stage changes and at no other time. The limits come from the `agent` group of the settings: how many assessments and how many executions run at once, and how many sessions may wait.
 */
export function createSessions(workspace, { evaluate, run, commit, verify, needed, onChange, onProgress, evaluateTimeoutMs, runTimeoutMs = null, cancelGraceMs = CANCEL_GRACE_MS } = {}) {
  const { db, root } = workspace;
  const text = TEXT[workspace.lang] ?? TEXT['zh-CN'];
  const settings = agentSettings(workspace);
  const limits = {
    evaluate: countOf(settings.evalConcurrency, 3),
    run: countOf(settings.runConcurrency, 2),
    queue: countOf(settings.queueLimit, 20),
  };
  const hooks = {
    evaluate: evaluate ?? notConnected('the assessment'),
    run: run ?? notConnected('the execution'),
    commit: commit ?? notConnected('the commit'),
    verify: verify ?? (async () => ({ ok: true })),
    needed: needed ?? ((session) => stillNeeded(db, session)),
    onChange,
    onProgress,
  };
  // The assessment of a session ends when its hook does not answer in time: the agent ends a turn on its own timeouts, so this only catches a hook that ignores them. An execution has no limit of the board — it reports its own progress.
  const timeouts = { eval: evaluateTimeoutMs ?? countOf(settings.noProgressTimeoutMs, 120000) + 5000, run: runTimeoutMs };

  /** What the engine holds in memory about a session that runs: the place it holds — an assessment, an execution or the commit —, what stops its work, what was assessed and what it noted. The store holds the rest. */
  const running = new Map();
  let committing = false;
  let stopped = false;
  let scheduled = false;

  /** How many sessions hold a place of `kind` — `eval`, `run` or `commit`. */
  const placesOf = (kind) => [...running.values()].filter((work) => work.place === kind).length;

  /** Takes a place for the session that leaves the queue; `cancelRequested` is set when its work is to stop. `agentSessionId` is the conversation of the agent process the work noted with `progress`, written to the store with the next change. */
  function enter(session, place) {
    const work = { id: session.id, place, unit: place === 'run' ? unitOf(db, getRow(db, 'item', session.item_id)) : null, controller: new AbortController(), cancelRequested: false, clock: null, snapshot: null, progress: {}, agentSessionId: undefined };
    running.set(session.id, work);
    return work;
  }

  /** Lets go of the place of a session whose work stopped. */
  function leave(id, work) {
    if (work.clock !== null) clearTimeout(work.clock);
    if (running.get(id) === work) running.delete(id);
    schedule();
  }

  /** Asks the work of a session to stop and lets go of its place once it stopped — or when it did not within the grace time, so that a hook that ignores its signal blocks no place for good. */
  function stopWork(id, work) {
    work.cancelRequested = true;
    work.controller.abort();
    work.clock = setTimeout(() => leave(id, work), cancelGraceMs);
    work.clock.unref?.();
  }

  /** Whether the work of a session goes on — it was not cancelled, the board did not stop. */
  const going = (work) => !stopped && !work.cancelRequested;

  /**
   * Writes one change of a session to the store — a change of its stage, or
   * its end — and tells of it. This is the only place a session that waits or
   * runs is written: what a hook notes between two stages stays in memory
   * until the next change. Returns the session as it is stored; a session that
   * ended, and every session once the board stopped, takes no change any more.
   */
  function write(id, { status, stage, agentSessionId, patch = {} } = {}) {
    const current = sessionOf(db, id);
    if (current === undefined) throw new SessionError(text.noSession(id), { code: 'E_NO_SESSION' });
    if (current.status === 'ended' || stopped) return current;
    const ended = status === 'ended';
    const at = nowIso();
    const detail = { ...current.detail, ...patch };
    if (!ended) detail.stages = [...(current.detail.stages ?? []), { stage, at }];
    const changes = { status, stage: ended ? null : stage, detail: JSON.stringify(detail) };
    if (ended) changes.ended_at = at;
    if (agentSessionId !== undefined) changes.agent_session_id = agentSessionId;
    // The conversation of the agent process that the work of the session noted while it ran is the session's agent session from this change on.
    else if (current.agent_session_id === null && running.get(id)?.agentSessionId !== undefined) changes.agent_session_id = running.get(id).agentSessionId;
    const stored = read(changeRow(db, 'session', id, changes));
    hooks.onChange?.(sessionView(db, stored));
    schedule();
    return stored;
  }

  /**
   * Records what the work of a session left behind in the record of a
   * session that ended meanwhile — one that was cancelled while the agent
   * worked, for one: the files it changed and the work session it closed
   * belong in its record all the same. A session that did not end takes
   * what its work notes with `progress`; nothing is written here then.
   */
  function settle(id, patch) {
    const current = sessionOf(db, id);
    if (current === undefined || current.status !== 'ended') return current;
    const stored = read(changeRow(db, 'session', id, { detail: JSON.stringify({ ...current.detail, ...patch }) }));
    hooks.onChange?.(sessionView(db, stored));
    return stored;
  }

  /** Moves a session that waits or runs to a stage; `queued` sends it back to the queue. */
  const move = (id, stage, patch) => write(id, { status: stage === 'queued' ? 'queued' : 'running', stage: stage === 'queued' ? 'waiting' : stage, patch });

  /** Ends a session: how it ended is kept with what else is stated about it. */
  const end = (id, outcome, patch = {}) => write(id, { status: 'ended', patch: { outcome, ...patch } });

  /** Looks at the sessions that can start now — at the next turn, and only once however many asked for it. */
  function schedule() {
    if (stopped || scheduled) return;
    scheduled = true;
    setImmediate(() => {
      scheduled = false;
      pump();
    });
  }

  /** Starts what can start: the next commit when none is being carried out, and every waiting session that finds a free place of its kind, in the order the requests came. */
  function pump() {
    if (stopped) return;
    // The commits go one after the other: a document is written as a whole file, and two writes at once would lose one of them.
    if (!committing) {
      const next = db.prepare("SELECT id FROM session WHERE status = 'running' AND stage = 'committing' AND ended_at IS NULL ORDER BY started_at, rowid LIMIT 1").get();
      if (next !== undefined) {
        committing = true;
        carryOut(next.id)
          .catch(() => {})
          .finally(() => {
            committing = false;
            schedule();
          });
      }
    }
    for (const { id } of db.prepare("SELECT id FROM session WHERE status = 'queued' AND ended_at IS NULL ORDER BY started_at, rowid").all()) {
      const session = sessionOf(db, id);
      if (session?.status !== 'queued') continue;
      if ((ACTIONS[session.action]?.group ?? 'status') === 'execution') {
        // An execution takes a place of its own, and the feature it belongs to has one execution at a time.
        if (placesOf('run') >= limits.run || [...running.values()].some((work) => work.unit === unitOf(db, getRow(db, 'item', session.item_id)))) continue;
        work(session, 'run');
      } else {
        if (placesOf('eval') >= limits.evaluate) continue;
        work(session, 'eval');
      }
    }
  }

  /** Runs `ask` and ends the wait when it did not answer within `ms`, with the work told to stop; `null` is no limit. */
  function within(work, ms, ask) {
    if (ms === null || ms === undefined) return Promise.resolve().then(ask);
    let clock;
    const guard = new Promise((_, reject) => {
      clock = setTimeout(() => {
        work.controller.abort();
        reject(Object.assign(new Error('the work of the session did not answer in time'), { timeout: true }));
      }, ms);
      clock.unref?.();
    });
    return Promise.race([Promise.resolve().then(ask), guard]).finally(() => clearTimeout(clock));
  }

  /** How a session ends when its hook threw, and what to keep of the error: a hook that ran out of time ends the session as timed out; one that states the outcome ends it so. */
  function failureOf(error, kind) {
    if (error?.timeout === true) return { outcome: 'timeout', failure: { kind, message: error.message } };
    return { outcome: OUTCOMES.includes(error?.sessionOutcome) ? error.sessionOutcome : 'failed', failure: error?.failure ?? { kind, message: error?.message ?? String(error) } };
  }

  /** The session a work is about as the page sees it while the work runs: the record of the store with what the work noted since the last change of stage. */
  const liveView = (work) => {
    const view = sessionView(db, sessionOf(db, work.id));
    return view === undefined ? view : { ...view, detail: { ...view.detail, ...work.progress } };
  };

  /** What the context of a hook lets it do: stop when the board asks, read what was assessed, note progress — kept in memory until the next change of stage and told to the page at once —, and state what the work left behind for the record of a session that ended meanwhile. */
  const contextOf = (work) => ({
    signal: work.controller.signal,
    snapshot: work.snapshot,
    progress: (patch) => {
      Object.assign(work.progress, patch);
      if (typeof patch?.agentSessionId === 'string' && patch.agentSessionId !== '') work.agentSessionId = patch.agentSessionId;
      hooks.onProgress?.(liveView(work));
    },
    settle: (patch) => settle(work.id, patch),
  });

  /**
   * Has an agent do the work of a session that took its place — an
   * assessment (`eval`) or an execution (`run`). The server says first
   * whether the action is still worth an agent: when it is not, the session
   * ends as unnecessary without an agent being asked. An assessment ends with
   * the conclusion of the agent (`conclude`); an execution with what the
   * agent states. What did not come from the hooks — the store could not be
   * written — ends the session as failed, so that it does not wait for a turn
   * that fails the same way.
   */
  async function work(session, place) {
    const entered = enter(session, place);
    const kind = place === 'run' ? 'execution' : 'agent';
    try {
      const verdict = await hooks.needed(sessionView(db, session));
      if (!going(entered)) return;
      if (!verdictOf(verdict)) return end(session.id, 'unnecessary', { unnecessary: { at: nowIso(), ...becauseOf(verdict) } });
      entered.snapshot = snapshotOf(db, root, session.item_id);
      const started = move(session.id, place === 'run' ? 'executing' : 'evaluating', { snapshot: entered.snapshot });
      const ask = place === 'run' ? hooks.run : hooks.evaluate;
      let result;
      try {
        result = await within(entered, timeouts[place], () => ask(sessionView(db, started), contextOf(entered)));
      } catch (error) {
        if (!going(entered)) return;
        const failure = failureOf(error, kind);
        return end(session.id, failure.outcome, { ...entered.progress, failure: failure.failure });
      }
      if (!going(entered)) return;
      if (place === 'run') return end(session.id, OUTCOMES.includes(result?.outcome) ? result.outcome : 'failed', { ...entered.progress, ...(result?.message ? { failure: { kind, message: result.message } } : {}) });
      conclude(session.id, result, entered);
    } catch (error) {
      if (going(entered)) end(session.id, 'failed', { ...entered.progress, failure: { kind, message: error.message } });
    } finally {
      leave(session.id, entered);
    }
  }

  /** What follows the assessment of a session: the conclusion of the agent decides between the commit, the wait for a person and an end; what cannot be read is a failure, and nothing is written. */
  function conclude(id, result, entered) {
    const conclusion = result?.conclusion;
    if (!CONCLUSIONS.includes(conclusion) && result?.outcome !== undefined) {
      // The hook states how the session ends — it ran out of time, or failed — without a conclusion.
      return end(id, OUTCOMES.includes(result.outcome) ? result.outcome : 'failed', { ...entered.progress, ...(result.message ? { failure: { kind: 'agent', message: result.message } } : {}) });
    }
    if (!CONCLUSIONS.includes(conclusion)) return end(id, 'failed', { ...entered.progress, failure: { kind: 'conclusion', message: 'the agent returned no conclusion that can be read', text: typeof result?.text === 'string' ? result.text : null } });
    const finding = { conclusion, reason: result.reason ?? '', suggestion: result.suggestion ?? '', proposal: result.proposal ?? null, at: nowIso() };
    if (conclusion === 'do_not_execute') {
      // A person carried the session through with a reason, and the entry was assessed once more because it changed in the meantime — a session on a sibling of the same document was committed first, for example, which changes the time the document was modified. That the agent still advises against the action does not undo what the person decided: the session goes on to the commit, where the rules of the command and the verification hold as with any session carried through (REQ000 FT04D, the ruling of 2026-12-22).
      if (sessionOf(db, id)?.detail?.decision?.decision === 'force') return move(id, 'committing', { ...entered.progress, conclusion: finding });
      return end(id, 'rejected', { ...entered.progress, conclusion: finding });
    }
    // What a person has to decide, and every proposal a person confirms, wait for them.
    if (conclusion === 'needs_human' || finding.proposal !== null) return move(id, 'confirming', { ...entered.progress, conclusion: finding });
    return move(id, 'committing', { ...entered.progress, conclusion: finding });
  }

  /**
   * Carries a session out through the command layer — one commit at a time —,
   * verifies what was written and ends the session. Before anything is written
   * the entry is compared with what it was when it was assessed: when it
   * changed in the meantime the session is assessed once more, and it ends as
   * changed when the entry changed again after that. A session that is being
   * committed when the board stops stays as it is; the next start of the
   * board records it as interrupted.
   */
  async function carryOut(id) {
    const session = sessionOf(db, id);
    if (session?.status !== 'running' || session.stage !== 'committing') return;
    const entered = enter(session, 'commit');
    try {
      const now = snapshotOf(db, root, session.item_id);
      const before = session.detail.snapshot ?? null;
      if (JSON.stringify(now) !== JSON.stringify(before)) {
        const recheck = { at: nowIso(), before, now };
        if ((session.detail.reevaluations ?? 0) === 0) {
          // Back to the queue for one more assessment, where the session takes its turn like any other.
          return move(id, 'queued', { reevaluations: 1, recheck });
        }
        return end(id, 'changed', { recheck });
      }
      let written;
      try {
        written = await hooks.commit(sessionView(db, session), { signal: entered.controller.signal });
      } catch (error) {
        if (!going(entered)) return;
        const failure = failureOf(error, 'commit');
        return end(id, failure.outcome, { failure: failure.failure });
      }
      // What the commit states as `diff` — what changed, before and after — stands at the top of the record, where the page shows it under its own heading.
      const verifying = move(id, 'verifying', { commit: written ?? null, ...(written?.diff !== undefined ? { diff: written.diff } : {}) });
      const checks = await hooks.verify(sessionView(db, verifying), written);
      // A verification that did not pass ends the session as failed and needs a person: what was written stays, and is reported.
      if (checks?.ok === false) return end(id, 'failed', { checks, failure: { kind: 'verification', message: checks.message ?? 'the verification after the commit did not pass' } });
      return end(id, 'success', { checks: checks ?? null });
    } catch (error) {
      if (going(entered)) end(id, 'failed', { failure: { kind: 'commit', message: error.message } });
    } finally {
      leave(id, entered);
    }
  }

  /** The session `id` as the page sees it; `undefined` when there is none. */
  function get(id) {
    const session = sessionOf(db, id);
    return session === undefined ? undefined : sessionView(db, session);
  }

  /** The session `id` as the store holds it, or the error of a request that names none. */
  function existing(id) {
    const session = sessionOf(db, id);
    if (session === undefined) throw new SessionError(text.noSession(String(id)), { code: 'E_NO_SESSION' });
    return session;
  }

  /**
   * Cancels a session that waits, runs or waits for a person: it ends as
   * cancelled at once — its entry is free again —, and the work it started
   * is told to stop. A session that is being committed cannot be cancelled
   * while it is written. Returns the session as it ended.
   */
  function cancel(id) {
    const session = existing(id);
    if (session.status === 'ended') throw new SessionError(text.ended(id), { code: 'E_ENDED' });
    const entered = running.get(id);
    if (entered?.place === 'commit') throw new SessionError(text.committing(id), { code: 'E_COMMITTING' });
    const ended = end(id, 'cancelled', { cancelled: { at: nowIso() } });
    if (entered !== undefined) stopWork(id, entered);
    return sessionView(db, ended);
  }

  /**
   * The session a person answers with one of the three ways out: it ended
   * as rejected — the agent advised against the action, or the rule of the
   * command refused the commit — and nobody chose yet. Any other session is
   * an error that names why.
   */
    function rejected(id) {
      const session = existing(id);
      if (session.status !== 'ended') throw new SessionError(text.notRejected(id), { code: 'E_NOT_REJECTED' });
      if (session.detail.outcome !== 'rejected') throw new SessionError(text.notRejected(id), { code: 'E_NOT_REJECTED' });
      if (WAYS_OUT.includes(session.detail.decision?.decision)) throw new SessionError(text.decided(id), { code: 'E_DECIDED' });
      return session;
    }

  /** Records what a person decided about a session that ended as rejected; the session stays as it ended. */
  function decide(id, decision, extra = {}) {
    const session = rejected(id);
    const detail = { ...session.detail, decision: { by: 'human', decision, ...extra, at: nowIso() } };
    const stored = read(changeRow(db, 'session', id, { detail: JSON.stringify(detail) }));
    hooks.onChange?.(sessionView(db, stored));
    return sessionView(db, stored);
  }

  /**
   * Carries a session that ended as rejected through after all — the person
   * states the `reason`: the session goes on from where it ended to the
   * commit, which writes through the command layer with the rule carried
   * through, and to the verification; it ends as success when both pass. No
   * new session is started. The entry is compared with nothing it was
   * assessed on: the person decided with the reason of the agent before
   * them. A session whose entry is locked by another session cannot be
   * carried through meanwhile. Returns the session.
   */
  function force(id, { reason } = {}) {
    if (stopped) throw new SessionError(text.stopping, { code: 'E_STOPPING' });
    if (typeof reason !== 'string' || reason.trim() === '') throw new SessionError(text.reasonNeeded, { exitCode: 2, code: 'E_INPUT' });
    const session = rejected(id);
    if (lockersOf(db, session.item_id).length > 0) throw new SessionError(text.locked(id), { code: 'E_LOCKED' });
    const at = nowIso();
    const decision = { by: 'human', decision: 'force', reason, at };
    // An execution is carried out by an agent, not committed by the server: the session goes back to the queue, and its work claims the entry with the reason — or takes the reason as the answer to what the agent asked.
    if (ACTIONS[session.action]?.group === 'execution') {
      const stored = read(changeRow(db, 'session', id, { status: 'queued', stage: 'waiting', ended_at: null, detail: JSON.stringify({ ...session.detail, outcome: null, stages: [...(session.detail.stages ?? []), { stage: 'waiting', at }], decision, forced: { at } }) }));
      hooks.onChange?.(sessionView(db, stored));
      schedule();
      return sessionView(db, stored);
    }
    const detail = { ...session.detail, outcome: null, stages: [...(session.detail.stages ?? []), { stage: 'committing', at }], decision, snapshot: snapshotOf(db, root, session.item_id), forced: { at } };
    const stored = read(changeRow(db, 'session', id, { status: 'running', stage: 'committing', ended_at: null, detail: JSON.stringify(detail) }));
    hooks.onChange?.(sessionView(db, stored));
    schedule();
    return sessionView(db, stored);
  }

  const api = {
    /**
     * Starts a session for an action on an entry, or finds the session that
     * is there for the entry already. The entry is locked while a session
     * about it — about the entry itself, about an entry above it or about an
     * entry under it — waits or runs: a request for the same action on the
     * same entry leads to that session (`existing` is `same`), one for
     * another action or for a locked entry above or under it leads to the
     * session that locks it (`self`, `ancestor` or `descendant`); nothing is
     * queued twice. A request that names no known action or lacks an input
     * the action needs, and one that names a requirement, is not well formed
     * — `draft` alone takes a requirement: it drafts the Hotfix record of
     * it; one that names no entry states so; one that finds the queue full is
     * refused. `via` names how the person asked for the action on the page —
     * `analyze` when they asked an agent to look at an entry that cannot be
     * started —, and is kept with the request. `direct`, when given, is the
     * fast lane: it is asked whether the action is carried out without an
     * agent for this entry, and answers the result when it is — no session is
     * recorded then. Returns the session and `existing` — `null` for a session
     * that was started now.
     */
    trigger({ action, code, req, note = null, reason = null, batch = null, via = null, direct = null } = {}) {
      if (stopped) throw new SessionError(text.stopping, { code: 'E_STOPPING' });
      const definition = ACTIONS[action];
      if (definition === undefined) throw new SessionError(text.unknownAction(String(action)), { exitCode: 2, code: 'E_ACTION' });
      for (const input of definition.required) {
        const value = input === 'code' ? code : input === 'reason' ? (reason ?? note) : note;
        if (typeof value !== 'string' || value.trim() === '') throw new SessionError(text.inputMissing(input, action), { exitCode: 2, code: 'E_INPUT' });
      }
      let item;
      try {
        item = resolveEntry(db, code, { req });
      } catch (error) {
        throw new SessionError(error.message, { exitCode: error.exitCode ?? 1, code: 'E_NO_ENTRY' });
      }
      // An action is about an entry; the drafting of documents alone takes a requirement as well — the Hotfix record is the requirement's.
      // The status actions go by the command layer, which takes a requirement like every entry (Plan decision 92); every other action — but drafting — is for an entry, not for a requirement.
      if (item.kind === 'req' && action !== 'draft' && !['start', 'complete', 'pause', 'block', 'cancel'].includes(action)) throw new SessionError(text.notAnEntry, { exitCode: 2, code: 'E_INPUT' });
      const lockers = lockersOf(db, item.id);
      if (lockers.length > 0) {
        const same = lockers.find(({ session }) => session.item_id === item.id && session.action === action);
        const found = same ?? lockers[0];
        return { session: sessionView(db, found.session), existing: same === undefined ? found.relation : 'same' };
      }
      // The fast lane comes after the lock and before the queue: an action the board can carry out at once is not recorded as a session.
      if (direct !== null && definition.group === 'status' && via !== 'analyze' && directCase(definition, db, item)) {
        return { session: null, existing: null, direct: direct(item, definition) };
      }
      const waiting = db.prepare("SELECT COUNT(*) AS count FROM session WHERE status = 'queued' AND ended_at IS NULL").get().count;
      if (waiting >= limits.queue) throw new SessionError(text.queueFull(limits.queue), { code: 'E_QUEUE_FULL' });
      const at = nowIso();
      const session = recordSession(db, { itemId: item.id, action, batchId: batch, startedAt: at, detail: { request: { action, code: item.code, note, reason, batch, ...(via !== null ? { via } : {}) }, stages: [{ stage: 'waiting', at }], outcome: null, reevaluations: 0 } });
      hooks.onChange?.(sessionView(db, session));
      schedule();
      return { session: sessionView(db, session), existing: null };
    },

    /** Cancels the session `id`: one that waits, runs or waits for a person ends as cancelled at once and its work is told to stop; one that is being committed cannot be cancelled while it is written. Returns the session as it ended. */
    cancel,

    /** Cancels every session that waits or runs in the batch `batchId`; one that is being committed is left alone and named in `kept`. Returns the sessions that ended and the ones that were kept. */
    cancelBatch(batchId) {
      const open = sessionsOf(db, { open: true }).filter((session) => session.batch_id === batchId);
      const isCommitting = (session) => running.get(session.id)?.place === 'commit';
      return { cancelled: open.filter((session) => !isCommitting(session)).map((session) => cancel(session.id)), kept: open.filter(isCommitting).map((session) => sessionView(db, session)) };
    },

    /**
     * Answers a session that waits for a person: `drop` ends it as cancelled;
     * `execute` has the server commit what was proposed or assessed. `items`
     * names the parts of a proposal the person selected and `reason` what
     * they stated; both are kept with the decision. Returns the session.
     */
    confirm(id, { decision, items = null, reason = null } = {}) {
      const session = existing(id);
      if (session.status === 'ended') throw new SessionError(text.ended(id), { code: 'E_ENDED' });
      if (session.stage !== 'confirming') throw new SessionError(text.notConfirming(id), { code: 'E_NOT_CONFIRMING' });
      if (!DECISIONS.includes(decision)) throw new SessionError(text.unknownDecision(String(decision)), { exitCode: 2, code: 'E_DECISION' });
      const answer = { by: 'human', decision, items, reason, at: nowIso() };
      const stored = decision === 'drop' ? end(id, 'cancelled', { decision: answer }) : move(id, 'committing', { decision: answer });
      return sessionView(db, stored);
    },

    /** Carries a session that ended as rejected through after all, with the `reason` a person states: it goes on to the commit — through the command layer, with the rule carried through — and the verification, in the same session. */
    force,

    /** Drops a session that ended as rejected: the person leaves it at that; it stays rejected, nothing else is started, and it needs no one any more. */
    drop(id) {
      return decide(id, 'drop');
    },

    /**
     * Deals with the upstream first: the session that ended as rejected —
     * about an entry that waits for others — is left as it ended, and for
     * every entry it waits for that is neither completed nor cancelled a
     * session of the action `complete` is started, in the batch `batch` when
     * one is given; an entry that is locked leads to the session that locks
     * it. Returns the session and the requests that were made.
     */
    completeUpstream(id, { batch = null } = {}) {
      if (stopped) throw new SessionError(text.stopping, { code: 'E_STOPPING' });
      const session = rejected(id);
      const item = getRow(db, 'item', session.item_id);
      const open = waitingFor(db, item).filter((other) => other.status !== 'done' && other.status !== 'cancelled');
      const stored = decide(id, 'complete-upstream', { upstream: open.map((other) => other.code) });
      const started = open.map((other) => api.trigger({ action: 'complete', code: other.code, batch, via: 'complete-upstream' }));
      return { session: stored, started };
    },


    /** The session `id` as the page sees it; `undefined` when there is none. */
    get,

    /** Every session that waits or runs, the earliest first. */
    open: () => sessionsOf(db, { open: true }).map((session) => sessionView(db, session)),

    /** The entries that are locked — every entry a session that waits or runs is about, lies above or lies under —, each with the session that locks it and how its entry lies to it. */
    locked: () => {
      const locks = new Map();
      for (const session of sessionsOf(db, { open: true })) {
        const own = new Set(ancestorsOf(db, getRow(db, 'item', session.item_id)).map((entry) => entry.id));
        for (const itemId of scopeOf(db, session.item_id)) {
          if (!locks.has(itemId)) locks.set(itemId, { itemId, sessionId: session.id, stage: session.stage, status: session.status, relation: itemId === session.item_id ? 'self' : own.has(itemId) ? 'ancestor' : 'descendant' });
        }
      }
      return [...locks.values()];
    },

    /** The limits the sessions run under. */
    limits,

    /** What the work of the sessions that run noted since their last change of stage, by session — in memory alone; the page shows it while the store keeps the record of the last change. */
    live: () => new Map([...running.values()].filter((work) => Object.keys(work.progress).length > 0).map((work) => [work.id, { ...work.progress }])),

    /** Records what the work of a session that ended meanwhile left behind in its record; a session that did not end takes nothing. */
    settle,

    /** Stops the work of every session that runs: their hooks are told to stop and nothing is started any more. The sessions stay as the store holds them; the next start of the board records them as interrupted. */
    stop() {
      stopped = true;
      for (const entered of running.values()) {
        entered.cancelRequested = true;
        entered.controller.abort();
      }
      running.clear();
    },
  };
  return api;
}

// ---- The status actions: what an agent is asked, what the server writes and how it verifies what was written

/** How the kinds of entries and the conclusions are named in the request made of an agent, in the working languages. */
const ASKED = {
  'zh-CN': {
    kinds: { req: '需求', ft: '特性', task: '任务', step: '步骤', hotfix: 'Hotfix 条目' },
    title: '你在评估看板上的一次状态动作。你只读取文档，不写入任何内容：结论由服务端经命令层写入。',
    action: '动作',
    entry: '条目',
    document: '所在文档（相对工作区根目录）',
    status: '当前状态',
    note: '说明',
    none: '（无）',
    facts: '条目的事实（服务端给出）',
    upstream: '上游依赖',
    waiting: '等待链（尚未完成的上游）',
    blocked: '被阻塞（自身或上级条目阻塞）',
    work: '进行中的工作时段',
    lastActivity: '上次活动',
    hours: '工时与预估（小时）',
    children: '下级条目（含勾选状态）',
    checked: '已勾选',
    unchecked: '未勾选',
    ask: '请判断这个动作现在能否执行。需要时用读取与查找文档的工具核对文档里的记录，例如步骤的实测记录与证据。只回答一个 JSON 对象，不要别的文字：',
    shape: '{"conclusion": "execute" | "do_not_execute" | "needs_human", "reason": "原因", "suggestion": "建议", "proposal": [{"code": "STEP1.1.1", "status": "done"}]}',
    rules: [
      'execute：可以执行，服务端会经命令层写入，硬规则仍会核对。',
      'do_not_execute：不应执行，用 reason 说明原因，用 suggestion 给出建议（例如先完成哪个上游条目）；什么都不写入。',
      'needs_human：需要人来决定；用 proposal 列出建议写入的条目与状态（例如有通过的实测记录却没有勾选的步骤），人确认后服务端先写入这些，再执行动作。',
    ],
    notReached: { timeout: 'agent 在限定时间内没有给出结论', cancelled: 'agent 的这一轮被取消', other: 'agent 没有给出结论' },
  },
  'en-US': {
    kinds: { req: 'requirement', ft: 'feature', task: 'task', step: 'step', hotfix: 'Hotfix entry' },
    title: 'You are assessing a status action a person triggered on the board. You read documents only and write nothing: the conclusion is written by the server through the command layer.',
    action: 'Action',
    entry: 'Entry',
    document: 'Document (relative to the root of the workspace)',
    status: 'Status now',
    note: 'Note',
    none: '(none)',
    facts: 'Facts of the entry (given by the server)',
    upstream: 'Entries it depends on',
    waiting: 'What it waits for (upstream entries not completed)',
    blocked: 'Blocked (by itself or by an entry above it)',
    work: 'Work session that is open',
    lastActivity: 'last activity',
    hours: 'Hours worked and estimate',
    children: 'Entries under it (with whether they are checked)',
    checked: 'checked',
    unchecked: 'not checked',
    ask: 'Decide whether the action can be carried out now. Read the documents with the tools that read and find them when you need to — the recorded results and the evidence of steps, for example. Answer with one JSON object and nothing else:',
    shape: '{"conclusion": "execute" | "do_not_execute" | "needs_human", "reason": "why", "suggestion": "what to do instead", "proposal": [{"code": "STEP1.1.1", "status": "done"}]}',
    rules: [
      'execute: the action can be carried out; the server writes it through the command layer, and the rules of the command are checked again.',
      'do_not_execute: the action is not to be carried out; reason says why and suggestion what to do instead — which upstream entry to complete first, for example; nothing is written.',
      'needs_human: a person has to decide; proposal lists the entries and statuses the server would write first — steps whose recorded results passed while they are not checked, for example; once the person confirms, the server writes those and then carries the action out.',
    ],
    notReached: { timeout: 'the agent gave no conclusion in time', cancelled: 'the turn of the agent was cancelled', other: 'the agent gave no conclusion' },
  },
};

/** The status of an entry as a request names it: the word in the working language and the word of the store. */
const said = (status, lang, kind = 'task') => `${wordsOf(status, lang, { kind })} (${status})`;

/**
 * The facts of an entry as the board states them to an agent: what it is and
 * where its document lies, its status, the entries it depends on and the
 * ones it waits for, whether it is blocked, the work session that is open,
 * the hours worked and the estimate — and, for the action `complete`, the
 * entries under it with whether they are checked. Nothing is written.
 */
export function factsOf(db, root, item, { action, titles = new Map() } = {}) {
  const named = (other) => ({ code: other.code, kind: other.kind, status: other.status });
  const open = openSessions(db, item).sort((one, other) => (one.started_at < other.started_at ? -1 : 1))[0];
  const children = action === 'complete' || action === 'align-progress' ? childrenOf(db, item) : [];
  return {
    code: item.code,
    kind: item.kind,
    title: titles.get(`${item.path}|${item.code}`) ?? null,
    status: item.status,
    path: item.path,
    upstream: dependsOn(db, item).map(named),
    waiting: waitingFor(db, item).filter((other) => other.status !== 'done' && other.status !== 'cancelled').map(named),
    blocked: isBlocked(db, item),
    // The work session that is open, with the time of the last activity — what tells an entry that is being worked on from one that was left.
    work: open ? { since: open.started_at, actor: open.actor, source: open.source, lastActivityAt: open.last_activity_at ?? open.started_at } : null,
    hours: workedTotalMs(db, item) / HOUR_MS,
    estimate: estimateOf(db, item),
    children: children.map((child) => ({ ...named(child), title: titles.get(`${child.path}|${child.code}`) ?? null })),
  };
}

/** The request the board makes of an agent for a status action, in the working language: the action, the entry, the note of the person, the facts of the entry and the form of the answer. */
export function assessmentOf(lang, { action, via = null, note = null, facts }) {
  const text = ASKED[lang] ?? ASKED['zh-CN'];
  const definition = ACTIONS[action];
  const line = (label, value) => `${label}：${value}`;
  const list = (entries) => (entries.length === 0 ? text.none : entries.map((entry) => `${entry.code}${entry.title ? ` ${entry.title}` : ''}（${said(entry.status, lang, entry.kind)}${entry.kind === 'step' ? (entry.status === 'done' ? `，${text.checked}` : `，${text.unchecked}`) : ''}）`).join('；'));
  return [
    text.title,
    '',
    line(text.action, `${definition.title[lang]}${via === 'analyze' ? `（${ACTIONS.start.agent.detail[lang]}）` : ''}`),
    line(text.entry, `${facts.code}${facts.title ? ` ${facts.title}` : ''}（${text.kinds[facts.kind] ?? facts.kind}）`),
    line(text.document, facts.path),
    line(text.status, said(facts.status, lang, facts.kind)),
    line(text.note, note ?? text.none),
    '',
    text.facts,
    `- ${text.upstream}：${list(facts.upstream)}`,
    `- ${text.waiting}：${list(facts.waiting)}`,
    `- ${text.blocked}：${facts.blocked ? '是 / yes' : '否 / no'}`,
    `- ${text.work}：${facts.work ? `${facts.work.since}（${facts.work.actor}，${facts.work.source}；${text.lastActivity} ${facts.work.lastActivityAt}）` : text.none}`,
    `- ${text.hours}：${Math.round(facts.hours * 10) / 10} / ${Math.round(facts.estimate * 10) / 10}`,
    ...(facts.children.length > 0 || action === 'complete' ? [`- ${text.children}：${facts.children.length === 0 ? text.none : facts.children.map((child) => `[${child.status === 'done' ? 'x' : ' '}] ${child.code}${child.title ? ` ${child.title}` : ''}（${said(child.status, lang, child.kind)}）`).join('；')}`] : []),
    '',
    text.ask,
    text.shape,
    ...text.rules.map((rule) => `- ${rule}`),
  ].join('\n');
}

/**
 * The work of the board for the status actions and for the proposal actions
 * — the hooks the sessions of the board run with unless a test puts its own
 * in their place:
 *
 * - `evaluate` has an agent process assess the action: the process is started
 *   with the settings of the workspace, reads only — it gets the tools that
 *   read and find documents —, is asked once with the facts of the entry in
 *   the working language, and is ended once it answered; its conclusion is
 *   parsed, and what cannot be read ends the assessment without a conclusion.
 *   A proposal action is asked with where the two sections of the document
 *   lie, and what it proposes is read in the shape of its action — a code
 *   that is no entry, a dependency that would form a circle and a status that
 *   is not one end the assessment as a failure; nothing to propose ends the
 *   session as unnecessary;
 * - `commit` writes through the command layer with `setStatusOf` — the person
 *   on the page brings the change about, it comes from the agent set to work
 *   from the page, and the event names the session —, after the steps a person
 *   confirmed are written; a rule of the command that refuses the write ends
 *   the session as rejected with the message of the rule, so that the person
 *   can carry it through with a reason. What a person confirmed of a proposal
 *   is written part by part — a dependency with `addDependency`, a status
 *   with `setStatusOf` — and what the rule refuses there is not forced and is
 *   listed; the difference before and after is kept with the session;
 * - `verify` is the validation layer on what was written; an action that
 *   writes nothing is verified by the files Git sees alone.
 *
 * `start` is the way an agent process is started, `env` the environment it
 * gets, and `check` and `git` are the commands the validation layer runs.
 * `usage`, when given, is told of every turn with where the record of the
 * conversation lies and that a status or proposal session keeps no record
 * once the usage was read — the place the usage is read from; the table of
 * the usage is made by a later task. `recordHome` is the home directory the
 * record files are looked for under.
 */
export function statusWork(workspace, { env = process.env, start = startAgent, check = checkCommand, git = gitChangesOf, usage = null, recordHome = homedir() } = {}) {
  const { db, root, lang } = workspace;
  const settings = agentSettings(workspace);

  /** Writes a status through the command layer for a session; `documents` collects the documents that were written. A rule of the command that refuses ends the session as rejected with what the rule stated. */
  function writeThrough(options, documents) {
    try {
      const result = setStatusOf(workspace, options);
      documents.push(resolveEntry(db, options.code, { req: options.req }).path);
      return result;
    } catch (error) {
      if (!(error instanceof CommandError) || error.exitCode === 2) throw error;
      throw Object.assign(error, { sessionOutcome: 'rejected', failure: { kind: 'rule', message: error.message } });
    }
  }

  /** The parts of the proposal of a session a person confirmed — the ones they ticked, every part when they named none. */
  const confirmedOf = (session) => {
    const proposal = session.detail.conclusion?.proposal ?? [];
    const decision = session.detail.decision ?? null;
    return (decision?.decision === 'execute' ? (decision.items ?? proposal.map((_, index) => index)) : []).map((index) => proposal[index]).filter((part) => part !== undefined);
  };

  /** What an entry waits for — the entries it depends on, directly or through others, that are neither completed nor cancelled. */
  const waitingCodesOf = (entry) => waitingFor(db, entry).filter((other) => other.status !== 'done' && other.status !== 'cancelled').map((other) => other.code);

  /** Whether an entry is one of the next ones; an entry that is not a task or a Hotfix entry never is. */
  const readinessOf = (entry) => (WORK_KINDS.includes(entry.kind) ? isReady(db, entry) : null);

  /**
   * Writes the dependencies a person confirmed, one after the other through
   * `addDependency` — the write of `dep add`, with the lock of the workspace —
   * and verifies them: each one is in the store and `dep list` states it,
   * `check` reports no problem, and the files Git sees as changed lie among
   * the documents of the entries and the ledger. What the rule of the command
   * refuses — a circle — is not forced and is listed. The difference states,
   * for each dependency, what the entry waited for and whether it was one of
   * the next ones before and after.
   */
  function commitDependencies(session, parts) {
    const before = git(workspace);
    const documents = new Set();
    const items = [];
    const refused = [];
    for (const part of parts) {
      const entry = resolveEntry(db, part.code);
      const was = { waiting: waitingCodesOf(entry), ready: readinessOf(entry) };
      try {
        const { changed, line } = addDependency(workspace, { code: part.code, dependsOn: part.dependsOn });
        // A dependency is plan content: the person confirmed this change on the board, so the document records the confirmation of the plan content as it is now (Plan decision 69).
        if (changed) confirmPlanChange(workspace, entry);
        documents.add(entry.path);
        const now = getRow(db, 'item', entry.id);
        items.push({ code: part.code, dependsOn: part.dependsOn, line, changed, waiting: { before: was.waiting, after: waitingCodesOf(now) }, ready: { before: was.ready, after: readinessOf(now) } });
      } catch (error) {
        if (!(error instanceof CommandError) || error.exitCode === 2) throw error;
        refused.push({ code: part.code, dependsOn: part.dependsOn, message: error.message });
      }
    }
    const listed = listDependencies(workspace);
    const verification = verified([...documents], before, { store: { ok: items.every((item) => upstreamOf(db, resolveEntry(db, item.code).id).some((other) => other.code === item.dependsOn)), lines: listed } });
    return { written: items.map(({ code, dependsOn, changed }) => ({ code, dependsOn, changed })), diff: { items, refused }, verification };
  }

  /**
   * Writes the statuses a person confirmed, one after the other through
   * `setStatusOf` — the person on the page brings the change about, it comes
   * from the agent set to work from the page, and the event names the session
   * —; what the rule of the command refuses is not forced and is listed. Once
   * every status is written the workspace is synced once, so that the progress
   * summary of the Plans follows. The verification is the validation layer
   * on every entry written — its status, the agreement of its document and
   * the store —, `check`, and the files, the Plans among them.
   */
  function commitStatuses(session, parts) {
    const before = git(workspace);
    const documents = new Set();
    const items = [];
    const refused = [];
    const written = [];
    for (const part of parts) {
      const entry = resolveEntry(db, part.code);
      try {
        const result = setStatusOf(workspace, { code: part.code, word: part.status, actor: 'human', source: 'ui-agent', sessionId: session.id });
        documents.add(entry.path);
        written.push(entry);
        items.push({ code: part.code, status: part.status, before: entry.status, after: getRow(db, 'item', entry.id).status, line: result.line, changed: result.changed });
      } catch (error) {
        if (!(error instanceof CommandError) || error.exitCode === 2) throw error;
        refused.push({ code: part.code, status: part.status, message: error.message });
      }
    }
    const report = syncWorkspace(workspace);
    for (const entry of written) {
      const requirement = getRow(db, 'item', entry.root_id);
      const plan = planPathOf(root, requirement.path);
      if (plan !== null) documents.add(storePath(root, join(root, plan)));
    }
    if (report.agents) documents.add(storePath(root, workspace.paths.agents));
    const ids = items.map((item) => ({ item, id: resolveEntry(db, item.code).id }));
    const verification = verified([...documents], before, {
      status: { ok: ids.every(({ item, id }) => getRow(db, 'item', id).status === item.status) },
      store: { ok: ids.every(({ id }) => verifiedEntry(db, root, id).consistent === true) },
    });
    return { written: items.map(({ code, status, changed }) => ({ code, status, changed })), diff: { items, refused }, verification };
  }

  /** The validation layer on what a proposal wrote: `own` names the checks that are the action's own, then `check`, then the files — which must lie among `documents` and the ledger. */
  function verified(documents, before, own) {
    const report = checkedWorkspace(workspace, check);
    const checks = { ...own, check: { ok: report.ok, lines: report.lines, ...(report.error ? { error: report.error } : {}) }, files: filesBeyond(workspace, { before, documents, git }) };
    const failed = Object.entries(checks).filter(([, result]) => result.ok === false).map(([name]) => name);
    return { ok: failed.length === 0, checks, ...(failed.length > 0 ? { message: `the verification after the commit did not pass: ${failed.join(', ')}` } : {}) };
  }

  /** Why a proposal cannot be written as it stands — a code that is no entry, a dependency that would form a circle, a status that is not one —, or `null` when it can. */
  function problemOf(action, parts) {
    const text = PROPOSED[lang] ?? PROPOSED['zh-CN'];
    const entryOf = (code) => {
      try {
        return resolveEntry(db, code);
      } catch {
        return undefined;
      }
    };
    for (const part of parts) {
      const item = entryOf(part.code);
      if (item === undefined) return text.unknownCode(part.code);
      if (action === 'analyze-dependencies') {
        const other = entryOf(part.dependsOn);
        if (other === undefined) return text.unknownCode(part.dependsOn);
        if (item.id === other.id || wouldCircle(db, item, other)) return text.circle(item.code, other.code);
      } else {
        // A status word, or a sub-status of the entries of the kind (Plan decision 93); any other word is reported.
        const named = statusNamed(part.status, lang, { vocab: readVocab(workspace.paths.settings), kind: item.kind });
        if (named === undefined) return text.unknownStatus(part.code, part.status);
      }
    }
    return null;
  }

  /**
   * Has an agent process — started with the settings of the workspace and
   * reading only — answer one request, and ends it. The conversation is kept
   * by the command line for as long as the usage of the turn is read from its
   * record; a session that keeps no conversation has it removed once it was
   * read. A turn that did not end well states how the session ends instead
   * of the turn.
   */
  async function ask(text, { signal, progress, session }) {
    const agent = await start({ cwd: root, settings, readOnly: true, keepSession: true, env });
    try {
      // A session that is cancelled or a board that stops ends the process; a turn that waits on it ends with it.
      signal?.addEventListener('abort', () => agent.end().catch(() => {}), { once: true });
      if (signal?.aborted) throw Object.assign(new Error('the work of the session was told to stop'), { stopped: true });
      await agent.initialize();
      const { sessionId: conversation } = await agent.newSession();
      const turn = await agent.prompt(conversation, text);
      progress({ agentSessionId: conversation, model: turn.model, tools: turn.toolCalls.map(({ title, kind, status }) => ({ title, kind, status })) });
      // The usage of the turn is read from the record of the conversation; the turn made as many model calls as it went through the phase `model_done`, and a status or proposal session keeps the record no longer once the usage was read.
      await usage?.(session, { agentSessionId: conversation, requestId: turn.requestId, model: turn.model, recordFile: recordFileOf(root, conversation, { home: recordHome }), keep: false, turn: 1, modelCalls: turn.phases.filter(({ phase }) => phase === 'model_done').length });
      if (turn.stopReason !== 'end_turn') {
        const why = turn.timeout === 'no-progress' || turn.timeout === 'turn' ? 'timeout' : turn.stopReason === 'cancelled' ? 'cancelled' : 'other';
        return { outcome: why === 'timeout' ? 'timeout' : 'failed', message: `${ASKED[lang]?.notReached[why] ?? why}${turn.text ? `: ${turn.text.slice(0, 500)}` : ''}` };
      }
      return { turn };
    } finally {
      await agent.end().catch(() => {});
    }
  }

  return {
    async evaluate(session, { signal, progress }) {
      const item = getRow(db, 'item', session.itemId);
      const request = session.detail.request ?? {};
      const facts = factsOf(db, root, item, { action: session.action, titles: titlesOf(workspace.paths, root) });
      const proposal = ACTIONS[session.action]?.group === 'proposal';
      const text = proposal ? proposalRequestOf(root, lang, { action: session.action, note: request.note, facts, current: listDependencies(workspace, { code: item.code }) }) : assessmentOf(lang, { action: session.action, via: request.via ?? null, note: request.note, facts });
      progress({ facts });
      const answered = await ask(text, { signal, progress, session });
      if (answered.turn === undefined) return answered;
      const conclusion = parseConclusion(answered.turn.text);
      if (conclusion === null) return { text: answered.turn.text };
      if (!proposal) return { ...conclusion, proposal: proposalOf(answered.turn.text) };
      // A proposal the agent advises against waits for nobody; one it proposes has to be read, and every code it names has to be an entry.
      if (conclusion.conclusion === 'do_not_execute') return conclusion;
      const parts = proposalOf(answered.turn.text, session.action);
      if (parts === null) return { outcome: 'failed', message: `${(PROPOSED[lang] ?? PROPOSED['zh-CN']).unreadable}: ${answered.turn.text.slice(0, 500)}`, text: answered.turn.text };
      const problem = problemOf(session.action, parts);
      if (problem !== null) return { outcome: 'failed', message: problem, text: answered.turn.text };
      // Nothing to propose is nothing to do: the session ends as unnecessary and waits for nobody.
      if (parts.length === 0) return { outcome: 'unnecessary' };
      return { ...conclusion, proposal: parts };
    },

    async commit(session) {
      if (ACTIONS[session.action]?.group === 'proposal') {
        const parts = confirmedOf(session);
        return session.action === 'analyze-dependencies' ? commitDependencies(session, parts) : commitStatuses(session, parts);
      }
      const definition = ACTIONS[session.action];
      // What an assessed change writes: the status the action writes — directly or through an agent —, brought about by the person on the page and coming from the agent set to work from the page.
      const target = definition.agent?.writes?.status ?? definition.direct?.writes?.status;
      const writes = target === undefined ? null : { status: target, actor: 'human', source: 'ui-agent' };
      const decision = session.detail.decision ?? null;
      const forced = decision?.decision === 'force';
      const item = getRow(db, 'item', session.itemId);
      const req = getRow(db, 'item', item.root_id)?.code;
      const documents = [];
      const written = [];
      // What a person confirmed is written first — the parts of the proposal of the agent they selected —, through the command layer as well.
      const proposal = session.detail.conclusion?.proposal ?? [];
      const selected = decision?.decision === 'execute' ? (decision.items ?? proposal.map((_, index) => index)) : [];
      for (const index of selected) {
        const part = proposal[index];
        if (part === undefined || !STEP_STATUSES.includes(part.status)) continue;
        setStatusOf(workspace, { code: part.code, word: part.status, actor: 'human', source: 'ui-agent', sessionId: session.id });
        documents.push(resolveEntry(db, part.code).path);
        written.push({ code: part.code, status: part.status });
      }
      // An action that writes nothing — the review — is verified by the files alone.
      if (writes?.status === undefined) return { written, read: true, before: git(workspace) };
      const options = { code: session.code, req, word: writes.status, force: forced, reason: forced ? decision.reason : undefined, actor: writes.actor, source: writes.source, sessionId: session.id };
      const before = git(workspace);
      const result = writeThrough(options, documents);
      written.push({ code: session.code, status: writes.status, line: result.line, changed: result.changed });
      const verification = verifyWrite(workspace, { item, status: writes.status, write: () => writeThrough(options, documents), before, documents, check, git });
      return { written, verification };
    },

    async verify(session, committed) {
      const definition = ACTIONS[session.action];
      // What a proposal wrote was verified as it was written, entry by entry.
      if (definition.group === 'proposal') return committed?.verification ?? { ok: true };
      if (definition.verify.includes('status')) return committed?.verification ?? { ok: true };
      const after = git(workspace);
      if (committed?.before === null || after === null) return { ok: true, checks: { files: { ok: null, verified: false, reason: 'not a Git repository' } } };
      const fresh = after.changed.filter((path) => !committed.before.changed.includes(path));
      return { ok: fresh.length === 0, checks: { files: { ok: fresh.length === 0, verified: true, changed: fresh, outside: fresh } } };
    },
  };
}

// ---- The proposal actions: what an agent is asked, and the structure of what it proposes

/**
 * What the board says to an agent about a proposal action, in the working
 * languages: the two sections of the document the agent reads, the shape of
 * the answer and its rules, and why a proposal cannot be written.
 */
const PROPOSED = {
  'zh-CN': {
    title: '你在处理看板上的一次提议动作。你只读取文档，不写入任何内容：你提出的方案由人确认之后，才由服务端经命令层写入。',
    dependsLine: '「前置依赖」所在行',
    preconditionsLine: '「前置条件」所在行',
    line: (at, content) => `第 ${at} 行：${content}`,
    noSection: '文档里没有这一节',
    current: '已登记的依赖（这个条目依赖的、以及依赖它的）',
    ask: {
      'analyze-dependencies': '请读取这份文档的「前置依赖」与「前置条件」两节，整理出这个特性及其任务依赖的条目。只回答一个 JSON 对象，不要别的文字：',
      'align-progress': '请读取这份文档，找出步骤的勾选与任务、特性的状态不一致的地方，给出每个条目应有的状态。只回答一个 JSON 对象，不要别的文字：',
    },
    shape: {
      'analyze-dependencies': '{"conclusion": "needs_human" | "execute" | "do_not_execute", "reason": "原因", "suggestion": "建议", "proposal": [{"code": "FT02", "dependsOn": "FT01"}]}',
      'align-progress': '{"conclusion": "needs_human" | "execute" | "do_not_execute", "reason": "原因", "suggestion": "建议", "proposal": [{"code": "TASK1.1", "status": "done"}]}',
    },
    rules: {
      'analyze-dependencies': [
        '方案由人确认后才写入，conclusion 填 needs_human；认为不应登记时填 do_not_execute，用 reason 说明。',
        'proposal 的每一项是一条依赖：code 是依赖的条目，dependsOn 是它依赖的条目，两者都是跟踪库里登记的编号。',
        '只提出「前置依赖」与「前置条件」两节里写明的依赖；已经登记的（见「已登记的依赖」）和会成环的不要提。',
        '没有需要登记的依赖时，proposal 给空列表。',
      ],
      'align-progress': [
        '方案由人确认后才写入，conclusion 填 needs_human；认为不应改动时填 do_not_execute，用 reason 说明。',
        'proposal 的每一项是一个要改的状态：code 是条目，status 是目标状态（todo、doing、done、blocked、cancelled 之一，步骤只能是 todo 或 done）。',
        '只提出文档与跟踪库里不一致的地方：步骤都已勾选而任务或特性没有标为完成；任务标了完成却有步骤未勾选。',
        '没有不一致时，proposal 给空列表。',
      ],
    },
    unreadable: 'agent 没有给出可以读取的方案',
    unknownCode: (code) => `方案里的 ${code} 不是跟踪库里登记的条目`,
    circle: (code, other) => `方案里的 ${code} 依赖 ${other} 会成环`,
    unknownStatus: (code, status) => `方案里 ${code} 的状态「${status}」无法识别`,
  },
  'en-US': {
    title: 'You are handling a proposal action a person triggered on the board. You read documents only and write nothing: what you propose is written by the server through the command layer once a person confirms it.',
    dependsLine: 'Line "Depends on"',
    preconditionsLine: 'Line "Preconditions"',
    line: (at, content) => `line ${at}: ${content}`,
    noSection: 'the document has no such section',
    current: 'Registered dependencies (what the entry depends on, and what depends on it)',
    ask: {
      'analyze-dependencies': 'Read the sections "Depends on" and "Preconditions" of this document and work out what this feature and its tasks depend on. Answer with one JSON object and nothing else:',
      'align-progress': 'Read this document, find where the check marks of the steps and the statuses of the tasks and of the feature are out of step, and state the status each entry should have. Answer with one JSON object and nothing else:',
    },
    shape: {
      'analyze-dependencies': '{"conclusion": "needs_human" | "execute" | "do_not_execute", "reason": "why", "suggestion": "what to do instead", "proposal": [{"code": "FT02", "dependsOn": "FT01"}]}',
      'align-progress': '{"conclusion": "needs_human" | "execute" | "do_not_execute", "reason": "why", "suggestion": "what to do instead", "proposal": [{"code": "TASK1.1", "status": "done"}]}',
    },
    rules: {
      'analyze-dependencies': [
        'Nothing is written before a person confirms the proposal, so conclusion is needs_human; when nothing is to be registered conclusion is do_not_execute and reason says why.',
        'each part of proposal is one dependency: code is the entry that depends, dependsOn the entry it depends on; both are codes registered in the tracking store.',
        'propose the dependencies the sections "Depends on" and "Preconditions" state alone; not those registered already (see the registered dependencies) and none that would form a circle.',
        'when there is no dependency to register, proposal is an empty list.',
      ],
      'align-progress': [
        'Nothing is written before a person confirms the proposal, so conclusion is needs_human; when nothing is to change conclusion is do_not_execute and reason says why.',
        'each part of proposal is one status to write: code is the entry, status the status it is to take (one of todo, doing, done, blocked, cancelled; a step takes todo or done alone).',
        'propose what is out of step between the document and the tracking store alone: steps all checked while their task or feature is not marked completed, and a task marked completed while a step is not checked.',
        'when nothing is out of step, proposal is an empty list.',
      ],
    },
    unreadable: 'the agent returned no proposal that can be read',
    unknownCode: (code) => `the proposal names ${code}, which is not an entry of the tracking store`,
    circle: (code, other) => `the proposal has ${code} depend on ${other}, which would form a circle`,
    unknownStatus: (code, status) => `the status "${status}" the proposal gives ${code} is not a status`,
  },
};

/**
 * The request the board makes of an agent for a proposal action, in the
 * working language: the action, the entry and its document, where the two
 * sections the agent reads lie — by their line numbers, or that the document
 * has none — with the dependencies registered already for `analyze-dependencies`,
 * and the facts of the entry for `align-progress`; then the form of the answer
 * and its rules. `current` is what `dep list` states for the entry.
 */
export function proposalRequestOf(root, lang, { action, note = null, facts, current = [] }) {
  const text = PROPOSED[lang] ?? PROPOSED['zh-CN'];
  const asked = ASKED[lang] ?? ASKED['zh-CN'];
  const definition = ACTIONS[action];
  const line = (label, value) => `${label}：${value}`;
  let document = '';
  try {
    document = readFileSync(join(root, facts.path), 'utf8');
  } catch {
    // A document that cannot be read states no section; the agent is told where it lies.
  }
  const place = (section) => (section === null ? text.noSection : text.line(section.line, section.text));
  const children = facts.children.map((child) => `[${child.status === 'done' ? 'x' : ' '}] ${child.code}${child.title ? ` ${child.title}` : ''}（${said(child.status, lang, child.kind)}）`).join('；');
  return [
    text.title,
    '',
    line(asked.action, definition.title[lang]),
    line(asked.entry, `${facts.code}${facts.title ? ` ${facts.title}` : ''}（${asked.kinds[facts.kind] ?? facts.kind}）`),
    line(asked.document, facts.path),
    ...(action === 'analyze-dependencies'
      ? [line(text.dependsLine, place(readDependsLine(document))), line(text.preconditionsLine, place(readPreconditionsHeading(document))), line(text.current, current.length === 0 ? asked.none : current.join('；')), ...(note !== null ? [line(asked.note, note)] : [])]
      : [line(asked.status, said(facts.status, lang, facts.kind)), line(asked.note, note ?? asked.none), '', asked.facts, `- ${asked.children}：${facts.children.length === 0 ? asked.none : children}`, `- ${asked.upstream}：${facts.upstream.length === 0 ? asked.none : facts.upstream.map((entry) => entry.code).join('；')}`, `- ${asked.waiting}：${facts.waiting.length === 0 ? asked.none : facts.waiting.map((entry) => entry.code).join('；')}`]),
    '',
    text.ask[action],
    text.shape[action],
    ...text.rules[action].map((rule) => `- ${rule}`),
  ].join('\n');
}

// ---- The execution actions: what an agent is asked, how it works, and what follows its work

/** Who brings about what an agent that executes writes — the claim of the entry, the work session, the completion —, and where it comes from: the agent, set to work from the page. */
const FROM_EXECUTING = Object.freeze({ actor: 'agent', source: 'ui-agent' });

/** How many turns an agent may take for one execution action before the board ends its work: a turn that changes nothing ends it earlier. */
const MAX_TURNS = 8;

/**
 * Where the command line keeps the record of a conversation it saved: under
 * the directory of the projects of the user, in the directory of the
 * workspace — its real path, every separator turned into a dash —, in a file
 * named after the identifier of the conversation. `null` when there is no
 * such file: a command line that keeps no record — the fake agent of the
 * tests —, or one that did not write it.
 */
export function recordFileOf(cwd, agentSessionId, { home = homedir() } = {}) {
  if (typeof agentSessionId !== 'string' || agentSessionId === '') return null;
  const dir = recordDirOf(cwd, { home });
  if (dir === null) return null;
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  const name = names.find((candidate) => candidate.startsWith(agentSessionId) && candidate.endsWith('.jsonl'));
  return name === undefined ? null : join(dir, name);
}

/** Ends the work sessions of an entry that belong to the session `sessionId` — the ones an agent that executed or drafted held — at `at`; a work session someone else opened stays open. Returns how many ended. */
function closeWorkOf(db, itemId, sessionId, at = nowIso()) {
  // The identifier in the index names the entry while this caller holds one; the work sessions are read by the codes of the entry.
  const entry = db.prepare('SELECT * FROM item WHERE id = ?').get(itemId);
  if (entry === undefined) return 0;
  const open = openSessions(db, entry).filter((work) => work.session_id === sessionId);
  for (const work of open) changeRow(db, 'work_log', work.id, { ended_at: at < work.started_at ? work.started_at : at });
  return open.length;
}

/** The documents of the suite an entry lies in — its Plan, its Solution, the documents of its features and of its drafts and its Hotfix record —, as paths relative to the root of the workspace; none when the suite cannot be read. */
function suitePathsOf(db, root, item) {
  const requirement = item.kind === 'req' ? item : getRow(db, 'item', item.root_id);
  if (requirement === undefined) return [];
  // Every Markdown document of the suite, at any depth: its Plan, its Solution and its drafts at its top, the overview of every feature and the documents of its tasks in the directory of the feature, the Hotfix entries under `hotfix/` and the decisions under `decisions/`.
  const walk = (dir) => {
    try {
      return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.name.startsWith('.') ? [] : entry.isDirectory() ? walk(join(dir, entry.name)) : entry.name.endsWith('.md') ? [join(dir, entry.name)] : []));
    } catch {
      return [];
    }
  };
  return walk(join(root, requirement.path)).map((file) => storePath(root, file)).sort();
}

/** The text of a document of the workspace, or `null` when it cannot be read. */
function textOf(root, path) {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
}

/** The lines a document gained and lost between two of its texts: those of the later text that were not in the earlier one, and those of the earlier one that are not in the later — counted, not placed. */
function linesBetween(before, after) {
  const counts = (text) => {
    const counted = new Map();
    // A document that did not exist has no lines — not one empty one.
    for (const line of text === '' ? [] : text.split('\n')) counted.set(line, (counted.get(line) ?? 0) + 1);
    return counted;
  };
  const had = counts(before);
  const has = counts(after);
  const added = [];
  const removed = [];
  for (const [line, number] of has) for (let index = had.get(line) ?? 0; index < number; index += 1) added.push(line);
  for (const [line, number] of had) for (let index = has.get(line) ?? 0; index < number; index += 1) removed.push(line);
  return { added, removed };
}

/**
 * The work of the board for the execution actions — the `run` hook the
 * sessions of the board run with unless a test puts its own in its place.
 * An agent process carries the action out itself: it is started with the
 * settings of the workspace, with every tool and the permissions bypassed,
 * and its conversation is kept; the commands it runs record the session of
 * the board through the environment the process gets.
 *
 * - `execute` claims the entry first — through the command layer, with the
 *   agent as the actor and the session in the event, which opens the work
 *   session of the agent —; a rule of the command that refuses the claim ends
 *   the session as refused, so that a person can carry it through with a
 *   reason. Then the agent is asked to go on from the first step that is not
 *   completed; a turn that changed nothing ends its work. Once it ended, the
 *   work session is closed and the board goes through the action `complete`
 *   once: an entry whose entries under it are completed is completed at
 *   once, otherwise the agent assesses whether it can be, and the board
 *   writes it when it can — what it concluded stays with the session when it
 *   cannot;
 * - `draft` opens a work session for the agent — no status is written — and
 *   has it draft what its target names: the Hotfix record of a requirement,
 *   or the tasks and the steps of a feature. What it wrote is adopted by a
 *   run of sync and checked.
 *
 * In either case the agent is asked again while its turn changed something,
 * up to `maxTurns` turns; what it did is told to the page as it happens. When
 * its work ends — by the agent, by a timeout, by a cancellation or by a
 * failure — the process is ended, the work session is closed, the files that
 * changed are listed with the difference of the documents among them, and
 * `check` reports on the workspace: a problem it finds ends the session as
 * failed and needs a person. The conversation record the command line kept
 * is kept for good — its location is stated with the session —, and
 * `usage`, when given, is told of every turn for the usage to be read: the
 * table of the usage is made by a later task, this is the place it is read
 * from — with `keep`, whether the session keeps the record: an execution
 * does. `env` is the environment the process gets, `start` the way it is
 * started, `check` and `git` the commands the validation layer runs, and
 * `recordHome` the home directory the record files are looked for under.
 */
/**
 * Follows what an agent that executes does, from the notifications of the
 * command line: the commands it ran — every tool call that changes
 * something, with its title, its input and the end of what it produced —,
 * how many steps it took, the phase it is in and what it said. A tool call
 * the command line only announced — the name of the tool alone — is no
 * command yet: it becomes one when the command line states the call in
 * full, and one that only reads never becomes one. `onChange` is told
 * whenever anything of it changed. Returns the state and the function the
 * notifications are given to.
 */
export function followExecution(onChange) {
  const state = { step: 0, turns: 0, phase: null, text: '', limited: false, commands: [] };
  const follow = (message) => {
    const notice = noticeOf(message);
    if (notice === null) return;
    if (notice.type === 'phase') {
      if (notice.phase !== state.phase) {
        state.phase = notice.phase;
        onChange();
      }
      return;
    }
    if (notice.type === 'tool_call_update') {
      // What the tool produced comes with the update that ends its call; the standard output and the exit code of a command are stated in the response the command line keeps for itself.
      const entry = state.commands.find((command) => command.toolCallId === notice.toolCallId);
      if (entry === undefined) return;
      let changed = false;
      if (notice.input !== null && notice.input !== undefined && Object.keys(notice.input).length > 0) entry.input = notice.input;
      if (notice.output !== '') {
        entry.output += notice.output;
        changed = true;
      }
      if (notice.response !== null && typeof notice.response === 'object') {
        if (typeof notice.response.stdout === 'string' && notice.response.stdout !== '') entry.output += notice.response.stdout;
        if (typeof notice.response.stderr === 'string' && notice.response.stderr !== '') entry.output += notice.response.stderr;
        if (notice.response.exitCode !== undefined) entry.exitCode = notice.response.exitCode;
        changed = true;
      }
      if (notice.status !== null) entry.status = notice.status;
      if (changed) onChange();
      return;
    }
    const call = notice.toolCall;
    // An announcement is no command yet: the command line states the call in full once its arguments are in.
    if (!call.complete && call.kind === 'other' && (call.input === null || typeof call.input !== 'object' || Object.keys(call.input).length === 0)) return;
    // A tool that only reads is no step of the work.
    if (isReading(call.kind, call.title ?? call.name)) return;
    const entry = state.commands.find((command) => command.toolCallId === call.toolCallId);
    const stated = { title: call.title, kind: call.kind, status: call.status, input: call.input };
    if (entry === undefined) {
      state.commands.push({ toolCallId: call.toolCallId, ...stated, turn: state.turns + 1, output: '', permission: false });
      state.step += 1;
    } else Object.assign(entry, stated);
    onChange();
  };
  return { state, follow };
}

export function executionWork(workspace, { env = process.env, start = startAgent, check = checkCommand, git = gitChangesOf, usage = null, recordHome = homedir(), maxTurns = MAX_TURNS } = {}) {
  const { db, root, lang } = workspace;
  const settings = agentSettings(workspace);
  // An execution takes as long as the agent keeps making progress: a turn of it is not held to the limit of a turn of an assessment.
  const turnTimeoutMs = countOf(settings.runTurnTimeoutMs, 30 * 60 * 1000);
  // How the commands of the skill are run by the agent: the script of the skill the board itself runs from — `scripts/asdm-backlogs.mjs`, the directory above `scripts/lib/`. The rehearsal with the real command line (REQ000 TASK4D.9) found the path one directory too high, which had the agent look for the script itself.
  const command = `node ${fileURLToPath(new URL('../asdm-backlogs.mjs', import.meta.url))}`;
  const asked = ASKED[lang] ?? ASKED['zh-CN'];

  /** What the request of an execution names: the entry with its title, its kind and its document; for the drafting of a Hotfix record the requirement and its record — `null` when there is none yet. */
  function targetOf(session, item) {
    const facts = factsOf(db, root, item, { action: session.action, titles: titlesOf(workspace.paths, root) });
    if (session.action !== 'draft' || item.kind !== 'req') return { ...facts, kindWord: asked.kinds[item.kind] ?? item.kind };
    const requirement = getRow(db, 'item', item.root_id);
    // A Hotfix entry is a document under `hotfix/` of the requirement; the directory is the place the agent writes into, whether or not it exists.
    return { ...facts, kind: 'req', path: storePath(root, join(requirement.path, 'hotfix/')) };
  }

  /** The codes of the entries of the requirement of an item, for the entries a draft added to be told apart. */
  const codesUnder = (item) => new Set(db.prepare('SELECT code FROM item WHERE root_id = ? AND deleted_at IS NULL').all(item.root_id ?? item.id).map((row) => row.code));

  /**
   * What the work of an agent left in the workspace: the files that changed —
   * a document by its text before and after, with the lines it gained and
   * lost; any other file as Git sees it changed since `seen` —, the ones
   * that are neither documents nor the ledger, the entries the documents
   * gained, and what `check` reports.
   */
  function leftOf(item, seen, texts, codesBefore, report) {
    const after = git(workspace);
    // Git names the paths from the root of its repository; the files of the workspace are named from its root — the real path, as Git names it.
    const real = seen === null || after === null ? null : realpathSync(root);
    const fresh = seen === null || after === null ? [] : after.changed.filter((path) => !seen.changed.includes(path)).map((path) => storePath(real, join(after.top, path)));
    const documents = new Set(texts.map((text) => text.path));
    const backlogs = `${storePath(root, workspace.paths.backlogs)}/`;
    const ledger = storePath(root, workspace.paths.ledger);
    // A document the agent changed is told by its text — it may have been changed before the session already, which Git states as one change —; any other file by Git alone.
    const paths = [...new Set([...fresh, ...texts.filter((text) => textOf(root, text.path) !== text.text).map((text) => text.path)])];
    const changed = paths.map((path) => {
      const document = documents.has(path) || path.startsWith(backlogs);
      // A document the agent wrote anew has every line it holds as gained.
      const before = texts.find((text) => text.path === path)?.text ?? null;
      const now = document ? textOf(root, path) : null;
      return { path, document, ...(now === null ? {} : { diff: linesBetween(before ?? '', now) }) };
    });
    const titles = titlesOf(workspace.paths, root);
    // The entries the documents gained — a Hotfix entry a draft wrote, for example.
    const entries = db
      .prepare('SELECT * FROM item WHERE root_id = ? AND deleted_at IS NULL')
      .all(item.root_id ?? item.id)
      .filter((row) => !codesBefore.has(row.code))
      .sort((one, other) => compareCodes(one.code, other.code))
      .map((row) => ({ code: row.code, kind: row.kind, path: row.path, title: titles.get(`${row.path}|${row.code}`) ?? null }));
    return {
      changed,
      outside: fresh.filter((path) => !changed.some((file) => file.document) && path !== ledger),
      ledger: fresh.includes(ledger),
      entries,
      check: { ok: report.ok, lines: report.lines, ...(report.error ? { error: report.error } : {}) },
      ...(seen === null || after === null ? { git: 'not a Git repository' } : {}),
    };
  }

  async function run(session, { signal, progress, settle }) {
    const item = getRow(db, 'item', session.itemId);
    const request = session.detail.request ?? {};
    const decision = session.detail.decision ?? null;
    const forced = decision?.decision === 'force';
    const executing = session.action === 'execute';
    const req = item.kind === 'req' ? undefined : getRow(db, 'item', item.root_id)?.code;
    const seen = git(workspace);
    const paths = suitePathsOf(db, root, item);
    const texts = paths.map((path) => ({ path, text: textOf(root, path) })).filter((text) => text.text !== null);
    const codesBefore = codesUnder(item);
    // What the agent did: told to the page as it happens and kept in the record of the session with its next change.
    const tell = () => progress({ commands: state.commands, execution: { step: state.step, turns: state.turns, phase: state.phase, text: state.text, limited: state.limited } });
    const { state, follow } = followExecution(tell);
    const ending = { outcome: 'success', message: null, failure: null };
    let agent = null;
    let conversation = null;
    let report = null;
    try {
      if (executing) {
        try {
          setStatusOf(workspace, { code: item.code, req, word: 'doing', force: forced, reason: forced ? decision.reason : undefined, ...FROM_EXECUTING, sessionId: session.id });
        } catch (error) {
          if (!(error instanceof CommandError) || error.exitCode === 2) throw error;
          // The rule of the command refused the claim — the entry is claimed by someone else, for example: the session ends as refused with what the rule stated, and a person can carry it through with a reason.
          const open = openSessions(db, item)[0];
          progress({ conclusion: { conclusion: 'do_not_execute', reason: error.message, suggestion: '', proposal: null, at: nowIso() }, claim: { refused: true, forced, by: open ? { since: open.started_at, actor: open.actor, source: open.source, sessionId: open.session_id } : null } });
          return { outcome: 'rejected', message: error.message };
        }
        progress({ claim: { refused: false, forced } });
      } else {
        // A draft writes no status; the work session of the agent opens all the same, so that the hours on the entry are the agent's.
        openWork(db, item, { ...FROM_EXECUTING, sessionId: session.id });
        recordEvent(db, { entry: item, kind: 'work', ...FROM_EXECUTING, sessionId: session.id });
      }
      // The process gets the session in its environment: every command the agent runs itself records it.
      agent = await start({ cwd: root, settings, readOnly: false, keepSession: true, sessionId: session.id, env, onUpdate: follow });
      // A session that is cancelled or a board that stops ends the process; a turn that waits on it ends with it.
      signal?.addEventListener('abort', () => agent.end().catch(() => {}), { once: true });
      if (signal?.aborted) throw Object.assign(new Error('the work of the session was told to stop'), { stopped: true });
      await agent.initialize();
      ({ sessionId: conversation } = await agent.newSession());
      progress({ agentSessionId: conversation });
      tell();
      /** Asks one turn and tells of it for the usage to be read; the record of the conversation is kept. */
      const ask = async (text) => {
        const turn = await agent.prompt(conversation, text, { turnTimeoutMs });
        await usage?.(sessionView(db, sessionOf(db, session.id)), { agentSessionId: conversation, requestId: turn.requestId, model: turn.model, recordFile: recordFileOf(root, conversation, { home: recordHome }), keep: true, turn: state.turns + 1, modelCalls: turn.phases.filter(({ phase }) => phase === 'model_done').length });
        return turn;
      };
      let text = executionRequestOf(lang, { action: session.action, facts: targetOf(session, item), note: request.note, answer: forced ? decision.reason : null, command });
      for (let turn = 1; ; turn += 1) {
        const result = await ask(text);
        state.turns = turn;
        state.text = result.text;
        for (const command of result.commands) Object.assign(state.commands.find((entry) => entry.toolCallId === command.toolCallId) ?? {}, { output: command.output, permission: command.permission });
        tell();
        if (result.stopReason !== 'end_turn') {
          const why = result.timeout !== null ? 'timeout' : result.stopReason === 'cancelled' ? 'cancelled' : 'other';
          ending.outcome = why === 'timeout' ? 'timeout' : 'failed';
          ending.message = `${notReachedOf(lang, why)}${result.text ? `: ${result.text.slice(0, 500)}` : ''}`;
          break;
        }
        // A turn that changed nothing — the agent only read and said — means it had nothing more to do, or waits for a person.
        if (turn >= maxTurns) {
          state.limited = true;
          break;
        }
        if (result.toolCalls.every((call) => isReading(call.kind))) break;
        text = continuationOf(lang);
      }
      if (executing && ending.outcome === 'success') progress({ completion: await complete(session, item, req, ask) });
    } catch (error) {
      // A session that was cancelled, or a board that stopped, ends as the engine records it; everything else is a failure of the agent.
      if (error?.stopped !== true && !signal?.aborted) {
        ending.outcome = 'failed';
        ending.message = error?.message ?? String(error);
      }
    } finally {
      if (agent !== null) await agent.end().catch(() => {});
      const at = nowIso();
      const workSessionsClosed = closeWorkOf(db, item.id, session.id, at);
      if (workSessionsClosed > 0) recordEvent(db, { entry: item, kind: 'work', at, ...FROM_EXECUTING, sessionId: session.id });
      // The workspace is kept in step with what the agent wrote, and checked.
      syncWorkspace(workspace);
      report = checkedWorkspace(workspace, check);
      const left = { commands: state.commands, execution: { step: state.step, turns: state.turns, phase: state.phase, text: state.text, limited: state.limited }, workSessionsClosed, result: leftOf(item, seen, texts, codesBefore, report), record: { kept: true, agentSessionId: conversation, file: conversation === null ? null : recordFileOf(root, conversation, { home: recordHome }) } };
      // A session that ended meanwhile — cancelled while the agent worked — takes what the work left into its record here.
      progress(left);
      settle(left);
    }
    if (ending.outcome === 'success' && !report.ok) ending.failure = { kind: 'verification', message: 'check reported a problem after the agent worked', lines: report.lines };
    if (ending.failure !== null) throw Object.assign(new Error(ending.failure.message), { sessionOutcome: 'failed', failure: ending.failure });
    return { outcome: ending.outcome, ...(ending.message === null ? {} : { message: ending.message }) };
  }

  /**
   * Goes through the action `complete` once for the entry an agent executed,
   * after its work: an entry completed already — by the agent's own command
   * — is left as it is; one whose entries under it are all completed or
   * cancelled is completed at once through the command layer — the case the
   * board carries out without an agent —; otherwise the agent assesses
   * whether it can be completed, and the board writes it when it concludes so
   * and the rule of the command allows it. Whatever it concluded stays with
   * the session when nothing was written.
   */
  async function complete(session, item, req, ask) {
    const now = () => getRow(db, 'item', item.id);
    if (['done', 'cancelled'].includes(now().status)) return { by: 'agent', status: now().status };
    const write = (by) => {
      const written = commitStatus(workspace, { code: item.code, req, word: 'done', ...FROM_EXECUTING, sessionId: session.id, documents: suitePathsOf(db, root, item), before: git(workspace), check, git });
      return { by, line: written.line, changed: written.changed, verification: written.verification };
    };
    syncWorkspace(workspace);
    if (directCase(ACTIONS.complete, db, now())) return write('children-done');
    const facts = factsOf(db, root, now(), { action: 'complete', titles: titlesOf(workspace.paths, root) });
    const turn = await ask(assessmentOf(lang, { action: 'complete', note: null, facts }));
    const conclusion = parseConclusion(turn.text);
    if (conclusion === null) return { by: 'agent', conclusion: null, text: turn.text.slice(0, 500) };
    if (conclusion.conclusion !== 'execute') return { by: 'agent', ...conclusion };
    try {
      return write('assessed');
    } catch (error) {
      if (!(error instanceof CommandError) || error.exitCode === 2) throw error;
      return { by: 'agent', ...conclusion, refused: error.message };
    }
  }

  return { run };
}
