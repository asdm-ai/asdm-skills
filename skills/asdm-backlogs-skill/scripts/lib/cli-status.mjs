// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that change the status of an entry and that keep the work sessions: `status`, which writes the status into the tracking store, records the event, writes it back into the document and exports the ledger — the command line and the board both call it —, and `work`, which opens and closes a work session by hand and lists the sessions.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { refusalText } from './actions.mjs';
import { parentCode } from './codes.mjs';
import { statusFromWords } from './docs.mjs';
import { CommandError } from './options.mjs';
import { STEP_STATUSES, STATUSES, symbolOf, TODO_SYMBOL, wordsOf, writeStatus } from './status.mjs';
import { ACTORS, SOURCES } from './schema.mjs';
import { changeStatus, clock, closeWork, displayTime, durationLabel, isClaimed, openChildren, openSessions, openWork, parseArguments, recordEvent, resolveEntry } from './tracking.mjs';
import { waitingFor } from './ready.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the commands in the working languages. The messages of the rules are stated in the language of the workspace.
const TEXT = {
  'zh-CN': {
    colon: '：',
    separator: '；',
    paren: (text) => `（${text}）`,
    forced: (reason) => `（已放行：${reason}）`,
    already: (code, label) => `${code}已经是 ${label}`,
    rewritten: (code, label) => `${code}：文档重新写入 ${label}（跟踪库已是这个状态）`,
    carry: '确实需要放行时，用 --force --reason "<原因>"',
    refused: (code, label, why, carry) => `${code} 不能设为 ${label}：${why}；${carry}`,
    unknownActor: (value) => `ASDM_ACTOR 的取值是 ${ACTORS.join('、')} 之一：${value}`,
    unknownSource: (value) => `ASDM_SOURCE 的取值是 ${SOURCES.join('、')} 之一：${value}`,
    forceNeedsReason: 'option --force takes --reason "<why>"',
    requirement: 'a requirement takes the status of its Plan; change the status line of the Plan instead',
    unknownStatus: 'a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language',
    stepStatus: 'a step is either todo or done',
    stepClaimed: (code, claim) => `${code} 是步骤，只有待开始和已完成两种状态；要开始做它，先认领它所在的条目：asdm-backlogs status ${claim} doing`,
    missingDocument: (path) => `the document at ${path} is missing; run \`asdm-backlogs sync\` first`,
    started: (code, at) => `${code}：开始计时（${at}）`,
    stopped: (code, at, time) => `${code}：结束计时（${at}），这一段 ${time}`,
    nothingToStop: (code) => `${code}：没有进行中的工作时段`,
    openAlready: (code, at) => `${code} has a work session open already, since ${at}; stop it with \`asdm-backlogs work stop ${code}\``,
    open: '进行中',
    total: (count, open) => `共 ${count} 个工作时段（进行中 ${open} 个）`,
    unknownAction: (action) => `unknown action: ${action}; work start <code>, work stop <code> or work list`,
  },
  'en-US': {
    colon: ': ',
    separator: '; ',
    paren: (text) => ` (${text})`,
    forced: (reason) => ` (carried through: ${reason})`,
    already: (code, label) => `${code} is ${label} already`,
    rewritten: (code, label) => `${code}: the document was written again with ${label} (the store has it already)`,
    carry: 'to carry it through after all, use --force --reason "<why>"',
    refused: (code, label, why, carry) => `${code} cannot be changed to ${label}: ${why}; ${carry}`,
    unknownActor: (value) => `ASDM_ACTOR is one of ${ACTORS.join(', ')}: ${value}`,
    unknownSource: (value) => `ASDM_SOURCE is one of ${SOURCES.join(', ')}: ${value}`,
    forceNeedsReason: 'option --force takes --reason "<why>"',
    requirement: 'a requirement takes the status of its Plan; change the status line of the Plan instead',
    unknownStatus: 'a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language',
    stepStatus: 'a step is either todo or done',
    stepClaimed: (code, claim) => `${code} is a step, which is either todo or done; to start on it, claim the entry that holds it: asdm-backlogs status ${claim} doing`,
    missingDocument: (path) => `the document at ${path} is missing; run \`asdm-backlogs sync\` first`,
    started: (code, at) => `${code}: work session opened (${at})`,
    stopped: (code, at, time) => `${code}: work session closed (${at}), ${time} in this session`,
    nothingToStop: (code) => `${code} has no work session open`,
    openAlready: (code, at) => `${code} has a work session open already, since ${at}; stop it with \`asdm-backlogs work stop ${code}\``,
    open: 'open',
    total: (count, open) => `${count} work session(s), ${open} of them open`,
    unknownAction: (action) => `unknown action: ${action}; work start <code>, work stop <code> or work list`,
  },
};

/** The status a word names — one of the five, or its word in the working language — for an entry of a kind; a step only takes `todo` and `done`. */
export function statusNamed(word, lang, kind = 'task') {
  const allowed = kind === 'step' ? STEP_STATUSES : STATUSES;
  // A word is the code of a status — `doing` — or the word of a status in the working language; a step takes `todo` and `done` only.
  const status = STATUSES.includes(word) ? word : statusFromWords(word);
  if (status === undefined || !allowed.includes(status)) throw new CommandError(kind === 'step' && STATUSES.includes(status) ? TEXT[lang].stepStatus : `${TEXT[lang].unknownStatus}: ${word}`, 2);
  return status;
}

/** The label of a status as a line of the command states it: the symbol and the word in the working language; a Hotfix entry states its status with its own words. */
export function statusLabel(status, lang, kind = 'task') {
  return `${symbolOf(status, { todoSymbol: kind === 'req' || kind === 'ft' ? TODO_SYMBOL : '⬜' })} ${wordsOf(status, lang, { kind })}`;
}

/**
 * Why an entry cannot be set to `status` by a rule of the command — the
 * rules are hard, an agent does not decide about them — or `null` when it
 * can. The result names the kind of the refusal — one of `REFUSAL_KINDS`: an
 * entry it depends on is not completed, an entry under it is not completed,
 * the entry is claimed —, states it with `text` in the working language and
 * lists the entries it is about with `entries`:
 *
 * - an entry is not set in progress while an entry it depends on is neither completed nor cancelled — nor is it when it is in progress with a work session that has not ended, as it is claimed then;
 * - an entry is completed only when every entry under it is completed or cancelled.
 *
 * What needs a judgment — an upstream entry that was completed without being marked so — is not decided here: the agent decides, and carries a status through with a reason.
 */
export function refusalFor(db, item, status, lang) {
  if (status === 'doing') {
    const waiting = waitingFor(db, item).filter((other) => other.status !== 'done' && other.status !== 'cancelled');
    if (waiting.length > 0) {
      return { kind: 'upstream', text: refusalText('upstream', lang, waiting.map((other) => `${other.code}${TEXT[lang].paren(statusLabel(other.status, lang, other.kind))}`)), entries: waiting.map(named) };
    }
    if (item.status === 'doing' && isClaimed(db, item)) return { kind: 'claimed', text: refusalText('claimed', lang), entries: [] };
  }
  if (status === 'done') {
    const open = openChildren(db, item);
    if (open.length > 0) return { kind: 'incomplete', text: refusalText('incomplete', lang, open.map((child) => child.code)), entries: open.map(named) };
  }
  return null;
}

/** An entry a refusal is about: its code, its status and its kind. */
const named = (entry) => ({ code: entry.code, status: entry.status, kind: entry.kind });

/**
 * Sets the status of an entry of an open workspace as every caller does —
 * the command line and the page of the board. The rules of the command are
 * checked first: what they refuse is refused — the message is stated in the
 * working language and ends with the way to carry it through — unless `force`
 * comes with a `reason`. Then the status is written into the document of the
 * entry — its status line or its checkbox —, into the tracking store — with
 * the event and the times and the work sessions that follow the status —,
 * and the ledger is exported. The event names `actor` and `source`, the
 * session with `sessionId` when there is one, and `reason`: the reason a
 * rule was carried through, and the reason a person states when an entry is
 * blocked or cancelled — blocking may go without one. Nothing changes when
 * the document cannot take the status. The whole of it — reading the
 * document, changing it, writing it back and exporting the ledger — runs
 * inside the lock of the workspace. Returns the line of the result and
 * whether anything changed.
 */
export function setStatusOf(workspace, options) {
  return withWorkspaceLock(workspace.paths, () => setStatusLocked(workspace, options), { lang: workspace.lang });
}

/** What `setStatusOf` does while it holds the lock of the workspace. */
function setStatusLocked(workspace, { code, word, req, force = false, reason, actor = 'agent', source = 'cli', sessionId = null, at = clock(), exportLedger = true }) {
  const { db, root, paths, lang } = workspace;
  const text = TEXT[lang];
  const item = resolveEntry(db, code, { req });
  if (item.kind === 'req') throw new CommandError(text.requirement);
  // A step has no status of its own beyond todo and done: to start on it, the entry that holds it is claimed, and the message says so.
  if (item.kind === 'step' && !STEP_STATUSES.includes(statusNamed(word, lang, 'task'))) throw new CommandError(text.stepClaimed(item.code, parentCode(item.code)), 2);
  const status = statusNamed(word, lang, item.kind);
  if (force && (reason === undefined || reason.trim() === '')) throw new CommandError(text.forceNeedsReason, 2);
  const label = statusLabel(status, lang, item.kind);
  // The document of the entry has to be able to take the status before anything is changed.
  const file = join(root, item.path);
  if (!existsSync(file)) throw new CommandError(text.missingDocument(item.path));
  const document = readFileSync(file, 'utf8');
  let written;
  try {
    written = writeStatus(document, item.code, status, { lang });
  } catch (error) {
    throw new CommandError(error.message);
  }
  const from = statusLabel(item.status, lang, item.kind);
  // The store has the status already and only the document lags behind — a write that did not reach it —: the status is written into the document anew. An entry that is not in progress, or one that is in progress and claimed, needs nothing more: no rule is consulted, no work session opens and no event is recorded, for the entry was not changed but its document repaired.
  const repairing = item.status === status && written !== document && !force;
  if (repairing) {
    writeFileSync(file, written);
    if (exportLedger) writeLedger(paths, db);
    if (status !== 'doing' || isClaimed(db, item)) return { line: text.rewritten(item.code, label), changed: true, status, rewritten: true };
  }
  const refusal = refusalFor(db, item, status, lang);
  if (refusal !== null && !force) throw new CommandError(text.refused(item.code, label, refusal.text, text.carry));
  // A reason goes with the event when a rule was carried through, and when a person states why the entry is blocked or cancelled; other statuses take none.
  const stated = (refusal !== null || status === 'blocked' || status === 'cancelled') && reason !== undefined && reason.trim() !== '' ? reason : null;
  // An entry that has the status already is left as it is — except one in progress, which is claimed again when nobody works on it.
  if (item.status === status && written === document && status !== 'doing') return { line: text.already(item.code, label), changed: false, item };
  if (written !== document) writeFileSync(file, written);
  let carried = refusal !== null;
  if (item.status === status) {
    // In progress once more while nobody works on the entry: a work session opens for the one who claims it.
    openWork(db, item.id, { at, actor, source, sessionId });
    recordEvent(db, { itemId: item.id, kind: 'work', at, actor, source, sessionId });
  } else {
    // The check of the claim is made inside the transaction of the store: an entry claimed while this command was on its way is not set in progress again.
    const changed = changeStatus(db, item, status, { at, actor, source, sessionId, reason: stated, docStatus: status });
    if (changed === null) {
      // Only a caller that does not hold the lock of the workspace gets here: the rule is refused unless the status is carried through.
      if (!force) throw new CommandError(text.refused(item.code, label, refusalText('claimed', lang), text.carry));
      openWork(db, item.id, { at, actor, source, sessionId });
      recordEvent(db, { itemId: item.id, kind: 'work', at, actor, source, sessionId });
      carried = true;
    }
  }
  if (exportLedger) writeLedger(paths, db);
  return { line: `${item.code}${text.colon}${from} → ${label}${carried ? text.forced(reason) : ''}`, changed: true, status };
}

/**
 * Who brings a change about, where it comes from and which session it
 * belongs to, as the environment of the command line states them: an agent
 * that runs the command — an IDE, for example — sets them. `ASDM_ACTOR` and
 * `ASDM_SOURCE` override the agent and the command line; `CODEBUDDY_SESSION_ID`
 * — a variable of CodeBuddy that is not public — names the session and is
 * recorded when it is set. A value that is not known is a usage error.
 */
export function identityFrom(env, lang) {
  const text = TEXT[lang];
  const given = (name) => (env[name] ?? '').trim();
  const actor = given('ASDM_ACTOR');
  const source = given('ASDM_SOURCE');
  if (actor !== '' && !ACTORS.includes(actor)) throw new CommandError(text.unknownActor(actor), 2);
  if (source !== '' && !SOURCES.includes(source)) throw new CommandError(text.unknownSource(source), 2);
  return { actor: actor === '' ? 'agent' : actor, source: source === '' ? 'cli' : source, sessionId: given('CODEBUDDY_SESSION_ID') || null };
}

/** `status <code> <status> [--force --reason "<why>"] [--req REQnnn]`: changes the status of a feature, a task, a step or a Hotfix entry — the tracking store, the event, the document and the ledger together; steps take `done` and `todo`. Who brings the change about, where it comes from and the session are taken from the environment (`identityFrom`). */
export function status({ args = [], cwd, stdout, env = process.env }) {
  const { words, options } = parseArguments(args, { count: 2, flags: ['force'], values: ['reason', 'req'], command: 'status' });
  const workspace = openWorkspace({ cwd });
  try {
    const { sessionId, actor, source } = identityFrom(env, workspace.lang);
    const result = setStatusOf(workspace, { code: words[0], word: words[1], req: options.req, force: options.force === true, reason: options.reason, sessionId, actor, source });
    stdout.write(`${result.line}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** The work sessions of the workspace, the latest first, each with the code of its item and its length in milliseconds up to `at`; only the ones that are open with `open`, only those of the requirement named with `req`. */
export function listSessions(db, { open = false, req, at = clock() } = {}) {
  const requirement = req === undefined ? undefined : db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NULL").get(req);
  return db
    .prepare('SELECT work_log.*, item.code, item.root_id FROM work_log JOIN item ON item.id = work_log.item_id ORDER BY work_log.started_at DESC, work_log.rowid DESC')
    .all()
    .filter((session) => !open || session.ended_at === null)
    .filter((session) => requirement === undefined || session.root_id === requirement.id)
    .map((session) => ({ ...session, ms: Math.max(0, new Date(session.ended_at ?? at).getTime() - new Date(session.started_at).getTime()) }));
}

/** `work start <code> [--note "<text>"]`: opens a work session of an entry by hand. */
export const workStart = (options) => work({ ...options, action: 'start' });

/** `work stop <code>`: closes the work sessions of an entry that are open. */
export const workStop = (options) => work({ ...options, action: 'stop' });

/** `work list [--open]`: lists the work sessions of the workspace, the latest first — only the open ones with `--open`. */
export const workList = (options) => work({ ...options, action: 'list' });

/** The three commands of the work sessions; the command line names the action. */
function work({ action, args = [], cwd, stdout }) {
  const rest = args;
  const workspace = openWorkspace({ cwd });
  const { db, lang, paths } = workspace;
  const text = TEXT[lang];
  try {
    if (action === 'start' || action === 'stop') {
      const { words, options } = parseArguments(rest, { count: 1, values: ['note', 'req'], command: `work ${action}` });
      const item = resolveEntry(db, words[0], { req: options.req });
      const at = clock();
      const open = openSessions(db, item.id);
      if (action === 'start') {
        if (open.length > 0) throw new CommandError(text.openAlready(item.code, displayTime(open[0].started_at)));
        const note = options.note ?? '';
        openWork(db, item.id, { at, note });
        recordEvent(db, { itemId: item.id, kind: 'work', at, reason: note === '' ? null : note });
        writeLedger(paths, db);
        stdout.write(`${text.started(item.code, displayTime(at))}\n`);
        return 0;
      }
      if (open.length === 0) {
        stdout.write(`${text.nothingToStop(item.code)}\n`);
        return 0;
      }
      const ms = open.reduce((sum, session) => sum + Math.max(0, new Date(at).getTime() - new Date(session.started_at).getTime()), 0);
      closeWork(db, item.id, { at });
      recordEvent(db, { itemId: item.id, kind: 'work', at, reason: options.note ?? null });
      writeLedger(paths, db);
      stdout.write(`${text.stopped(item.code, displayTime(at), durationLabel(ms, lang))}\n`);
      return 0;
    }
    if (action === 'list') {
      const { options } = parseArguments(rest, { count: 0, flags: ['open'], values: ['req'], command: 'work list' });
      const sessions = listSessions(db, { open: options.open === true, req: options.req });
      for (const session of sessions) {
        stdout.write(`${session.code}  ${displayTime(session.started_at)} → ${session.ended_at === null ? text.open : displayTime(session.ended_at)}  ${durationLabel(session.ms, lang)}${session.note ? `  ${session.note}` : ''}\n`);
      }
      stdout.write(`${text.total(sessions.length, sessions.filter((session) => session.ended_at === null).length)}\n`);
      return 0;
    }
    throw new CommandError(text.unknownAction(action), 2);
  } finally {
    workspace.close();
  }
}
