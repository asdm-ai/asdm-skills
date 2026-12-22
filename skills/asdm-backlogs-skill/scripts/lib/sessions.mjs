// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The sessions the board starts for an agent. A session is one request a person made on the page — an action on an entry —, from the click to its end: it waits in the queue, an agent assesses it or carries it out, a person confirms what needs confirming, the server commits the change through the command layer, verifies it and ends the session. The sessions are recorded in the table `session` of the tracking store; they lock their entry and the entries above and under it while they wait or run, and the assessments, the executions and the commits each have a limit of how many may run at once. A status action the board can carry out at once takes the fast lane and is no session. The work of the status actions is here too: what an agent is asked with the facts of the entry, how the server writes through the command layer and verifies it — the validation layer —, and the three ways out of a session that ended as refused.
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { ACTIONS, CONCLUSIONS, parseConclusion, proposalOf } from './actions.mjs';
import { startAgent } from './agent.mjs';
import { check as checkCommand, titlesOf } from './cli-inspect.mjs';
import { setStatusOf } from './cli-status.mjs';
import { compareCodes } from './codes.mjs';
import { findSuiteEntry, scanSuite } from './docs.mjs';
import { CommandError } from './options.mjs';
import { ancestorsOf, dependsOn, isBlocked, isReady, waitingFor, WORK_KINDS } from './ready.mjs';
import { SESSION_STAGES, SESSION_STATUSES, changeRow, getRow, insertRow, newGuid, nowIso, transaction } from './schema.mjs';
import { STEP_STATUSES, decideSync, wordsOf } from './status.mjs';
import { childrenOf, estimateOf, openChildren, openSessions, resolveEntry, workedTotalMs, HOUR_MS } from './tracking.mjs';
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
  const item = getRow(db, 'item', session.item_id);
  return {
    id: session.id,
    itemId: session.item_id,
    code: item?.code ?? null,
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
 * has the status the action writes already. Everything else is — whether
 * there is something to align or to review is for the agent to find out.
 */
export function stillNeeded(db, session) {
  const item = getRow(db, 'item', session.itemId);
  if (item === undefined || item.deleted_at !== null) return { needed: false, because: 'deleted' };
  const definition = ACTIONS[session.action];
  // A status action that writes nothing — the review — has no status the entry could have already.
  const target = definition?.group === 'status' ? (definition.direct?.writes?.status ?? definition.agent?.writes?.status) : undefined;
  if (target !== undefined && item.status === target) return { needed: false, because: 'satisfied' };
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
  if (item === undefined || item.deleted_at !== null) return { consistent: null, how: 'deleted' };
  const requirement = item.kind === 'req' ? item : getRow(db, 'item', item.root_id);
  let entry;
  try {
    entry = findSuiteEntry(scanSuite(join(root, requirement.path)), item.code);
  } catch {
    return { consistent: null, how: 'document-unreadable' };
  }
  if (entry === undefined) return { consistent: null, how: 'entry-missing' };
  const decision = decideSync(entry.status, item.doc_status, item.status);
  if (decision === 'none') return { consistent: true, how: 'none', status: item.status };
  return { consistent: false, how: decision, document: entry.status ?? null, store: item.status };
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
 * The validation layer after a commit through the command layer, in the order
 * of the design. First the document and the tracking store are compared on
 * `item`: when they disagree the status is written once more with `write` —
 * the function of the command layer — and compared again; `sync` is not run,
 * for it would take the old status of the document over. Then the status is
 * the one expected, then `check` reports no problem, and last the files Git
 * sees as changed beyond what it saw before the commit — `before` is what
 * `gitChangesOf` stated then — lie among `documents` and the ledger; when the
 * management area is not in a Git repository the check states that it could
 * not be made. Nothing is undone when a check does not pass: the result is
 * reported. Returns `ok` — whether every check passed, a check that could not
 * be made aside — and `checks` by name.
 */
export function verifyWrite(workspace, { item, status, write, before, documents = [], check = checkCommand, git = gitChangesOf }) {
  const { db, root, paths } = workspace;
  const checks = {};
  // What the document and the store stated when the entry was looked at first is kept; `after` states how they stand once the status was written again.
  const found = verifiedEntry(db, root, item.id);
  let agreement = found;
  let rewritten = false;
  if (found.consistent === false) {
    write();
    rewritten = true;
    agreement = verifiedEntry(db, root, item.id);
  }
  checks.store = { ok: agreement.consistent === true, rewritten, how: found.how, document: found.document ?? null, store: found.store ?? found.status ?? null, ...(rewritten ? { after: agreement.how } : {}) };
  const now = getRow(db, 'item', item.id);
  checks.status = { ok: now?.status === status, expected: status, actual: now?.status ?? null };
  const report = checkedWorkspace(workspace, check);
  checks.check = { ok: report.ok, lines: report.lines, ...(report.error ? { error: report.error } : {}) };
  const after = git(workspace);
  if (before === null || after === null) checks.files = { ok: null, verified: false, changed: [], outside: [], reason: 'not a Git repository' };
  else {
    // Git names the real path of the repository; the files of the workspace are named from it the same way.
    const real = realpathSync(root);
    const expected = new Set([paths.ledger, ...documents.map((path) => join(root, path))].map((file) => relative(after.top, join(real, relative(root, file))).split(sep).join('/')));
    const changed = after.changed.filter((path) => !before.changed.includes(path));
    checks.files = { ok: changed.every((path) => expected.has(path)), verified: true, changed, outside: changed.filter((path) => !expected.has(path)) };
  }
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
  const verification = verifyWrite(workspace, { item, status: word, write: () => setStatusOf(workspace, { code, req, word, force, reason, actor, source, sessionId }), before: seen, documents: [...new Set([item.path, ...documents])], check, git });
  return { ...written, verification };
}

/**
 * Records what the start of the board finds: every session that has not
 * ended — the board stopped while it waited or ran — ends as interrupted,
 * and nothing is carried on. Its entry is verified as it stands now, and the
 * result is kept with the session: whether the document and the store agree
 * on the entry, and what `check` reports for the workspace. The entries the
 * sessions locked are free from then on. Returns the sessions as they ended.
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
          detail: JSON.stringify({ ...session.detail, outcome: 'interrupted', interrupted: { at, stage: session.stage, verification: { entry: verifiedEntry(db, root, session.item_id), check: report } } }),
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
    document: item.doc_status,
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
 * - `run(session, { signal, snapshot, progress })` has an agent carry an execution action out and returns `{ outcome, message }`;
 * - `commit(session, { signal })` writes the change through the command layer and returns what was written; an error it throws ends the session as failed, or as `error.sessionOutcome` when it states one;
 * - `verify(session, written)` checks what was written and returns `{ ok, ... }`;
 * - `onChange(session)` is told of every change of a session.
 *
 * A session that waits or runs is written to the store when its stage changes and at no other time. The limits come from the `agent` group of the settings: how many assessments and how many executions run at once, and how many sessions may wait.
 */
export function createSessions(workspace, { evaluate, run, commit, verify, needed, onChange, evaluateTimeoutMs, runTimeoutMs = null, cancelGraceMs = CANCEL_GRACE_MS } = {}) {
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

  /** Takes a place for the session that leaves the queue; `cancelRequested` is set when its work is to stop. */
  function enter(session, place) {
    const work = { place, unit: place === 'run' ? unitOf(db, getRow(db, 'item', session.item_id)) : null, controller: new AbortController(), cancelRequested: false, clock: null, snapshot: null, progress: {} };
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
    const stored = read(changeRow(db, 'session', id, changes));
    hooks.onChange?.(sessionView(db, stored));
    schedule();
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

  /** What the context of a hook lets it do: stop when the board asks, read what was assessed, and note progress that is kept until the next change of stage. */
  const contextOf = (work) => ({ signal: work.controller.signal, snapshot: work.snapshot, progress: (patch) => Object.assign(work.progress, patch) });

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
    if (conclusion === 'do_not_execute') return end(id, 'rejected', { ...entered.progress, conclusion: finding });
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
      const verifying = move(id, 'verifying', { commit: written ?? null });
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
    const detail = { ...session.detail, outcome: null, stages: [...(session.detail.stages ?? []), { stage: 'committing', at }], decision: { by: 'human', decision: 'force', reason, at }, snapshot: snapshotOf(db, root, session.item_id), forced: { at } };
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
     * the action needs, and one that names a requirement, is not well formed;
     * one that names no entry states so; one that finds the queue full is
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
      if (item.kind === 'req') throw new SessionError(text.notAnEntry, { exitCode: 2, code: 'E_INPUT' });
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
  const open = openSessions(db, item.id).sort((one, other) => (one.started_at < other.started_at ? -1 : 1))[0];
  const children = action === 'complete' || action === 'align-progress' ? childrenOf(db, item.id) : [];
  return {
    code: item.code,
    kind: item.kind,
    title: titles.get(`${item.path}|${item.code}`) ?? null,
    status: item.status,
    path: item.path,
    upstream: dependsOn(db, item).map(named),
    waiting: waitingFor(db, item).filter((other) => other.status !== 'done' && other.status !== 'cancelled').map(named),
    blocked: isBlocked(db, item),
    work: open ? { since: open.started_at, actor: open.actor, source: open.source } : null,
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
    `- ${text.work}：${facts.work ? `${facts.work.since}（${facts.work.actor}，${facts.work.source}）` : text.none}`,
    `- ${text.hours}：${Math.round(facts.hours * 10) / 10} / ${Math.round(facts.estimate * 10) / 10}`,
    ...(facts.children.length > 0 || action === 'complete' ? [`- ${text.children}：${facts.children.length === 0 ? text.none : facts.children.map((child) => `[${child.status === 'done' ? 'x' : ' '}] ${child.code}${child.title ? ` ${child.title}` : ''}（${said(child.status, lang, child.kind)}）`).join('；')}`] : []),
    '',
    text.ask,
    text.shape,
    ...text.rules.map((rule) => `- ${rule}`),
  ].join('\n');
}

/**
 * The work of the board for the status actions — the hooks the sessions of
 * the board run with unless a test puts its own in their place:
 *
 * - `evaluate` has an agent process assess the action: the process is started
 *   with the settings of the workspace, reads only — it gets the tools that
 *   read and find documents —, is asked once with the facts of the entry in
 *   the working language, and is ended once it answered; its conclusion is
 *   parsed, and what cannot be read ends the assessment without a conclusion;
 * - `commit` writes through the command layer with `setStatusOf` — the person
 *   on the page brings the change about, it comes from the agent set to work
 *   from the page, and the event names the session —, after the steps a person
 *   confirmed are written; a rule of the command that refuses the write ends
 *   the session as rejected with the message of the rule, so that the person
 *   can carry it through with a reason;
 * - `verify` is the validation layer on what was written; an action that
 *   writes nothing is verified by the files Git sees alone.
 *
 * `start` is the way an agent process is started, `env` the environment it
 * gets, and `check` and `git` are the commands the validation layer runs.
 */
export function statusWork(workspace, { env = process.env, start = startAgent, check = checkCommand, git = gitChangesOf } = {}) {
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

  return {
    async evaluate(session, { signal, progress }) {
      const item = getRow(db, 'item', session.itemId);
      const request = session.detail.request ?? {};
      const facts = factsOf(db, root, item, { action: session.action, titles: titlesOf(workspace.paths, root) });
      const text = assessmentOf(lang, { action: session.action, via: request.via ?? null, note: request.note, facts });
      progress({ facts });
      const agent = await start({ cwd: root, settings, readOnly: true, env });
      try {
        // A session that is cancelled or a board that stops ends the process; a turn that waits on it ends with it.
        signal?.addEventListener('abort', () => agent.end().catch(() => {}), { once: true });
        if (signal?.aborted) throw Object.assign(new Error('the work of the session was told to stop'), { stopped: true });
        await agent.initialize();
        const { sessionId: conversation } = await agent.newSession();
        const turn = await agent.prompt(conversation, text);
        progress({ agentSessionId: conversation, model: turn.model, tools: turn.toolCalls.map(({ title, kind, status }) => ({ title, kind, status })) });
        if (turn.stopReason !== 'end_turn') {
          const why = turn.timeout === 'no-progress' || turn.timeout === 'turn' ? 'timeout' : turn.stopReason === 'cancelled' ? 'cancelled' : 'other';
          return { outcome: why === 'timeout' ? 'timeout' : 'failed', message: `${ASKED[lang]?.notReached[why] ?? why}${turn.text ? `: ${turn.text.slice(0, 500)}` : ''}` };
        }
        const conclusion = parseConclusion(turn.text);
        if (conclusion === null) return { text: turn.text };
        return { ...conclusion, proposal: proposalOf(turn.text) };
      } finally {
        await agent.end().catch(() => {});
      }
    },

    async commit(session) {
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
      if (definition.verify.includes('status')) return committed?.verification ?? { ok: true };
      const after = git(workspace);
      if (committed?.before === null || after === null) return { ok: true, checks: { files: { ok: null, verified: false, reason: 'not a Git repository' } } };
      const fresh = after.changed.filter((path) => !committed.before.changed.includes(path));
      return { ok: fresh.length === 0, checks: { files: { ok: fresh.length === 0, verified: true, changed: fresh, outside: fresh } } };
    },
  };
}
