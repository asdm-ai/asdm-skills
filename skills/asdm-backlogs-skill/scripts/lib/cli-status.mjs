// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that change the status of an entry and that keep the work sessions: `status`, which writes the status into the tracking store, records the event, writes it back into the document and exports the ledger — the command line and the board both call it —, and `work`, which opens and closes a work session by hand and lists the sessions.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { statusFromWords } from './docs.mjs';
import { CommandError } from './options.mjs';
import { STEP_STATUSES, STATUSES, symbolOf, TODO_SYMBOL, wordsOf, writeStatus } from './status.mjs';
import { changeStatus, clock, closeWork, displayHours, displayTime, isClaimed, openChildren, openSessions, openWork, parseArguments, recordEvent, resolveEntry } from './tracking.mjs';
import { waitingFor } from './ready.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';

// The texts of the commands in the working languages. The messages of the rules are stated in the language of the workspace.
const TEXT = {
  'zh-CN': {
    colon: '：',
    separator: '；',
    paren: (text) => `（${text}）`,
    forced: (reason) => `（已放行：${reason}）`,
    already: (code, label) => `${code}已经是 ${label}`,
    claim: '它已是「进行中」，且有一个没有结束的工作时段——已被认领',
    incomplete: (codes) => `它下面的条目还没有全部完成：${codes.join('、')}`,
    upstream: (entries) => `它的上游依赖还没有完成：${entries.join('、')}`,
    carry: '确实需要放行时，用 --force --reason "<原因>"',
    forceNeedsReason: 'option --force takes --reason "<why>"',
    requirement: 'a requirement takes the status of its Plan; change the status line of the Plan instead',
    unknownStatus: 'a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language',
    stepStatus: 'a step is either todo or done',
    missingDocument: (path) => `the document at ${path} is missing; run \`asdm-backlogs sync\` first`,
    started: (code, at) => `${code}：开始计时（${at}）`,
    stopped: (code, at, hours) => `${code}：结束计时（${at}），这一段 ${hours} 小时`,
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
    claim: 'it is in progress already and a work session is open — it is claimed',
    incomplete: (codes) => `its entries are not all completed: ${codes.join(', ')}`,
    upstream: (entries) => `the entries it depends on are not all completed: ${entries.join(', ')}`,
    carry: 'to carry it through after all, use --force --reason "<why>"',
    forceNeedsReason: 'option --force takes --reason "<why>"',
    requirement: 'a requirement takes the status of its Plan; change the status line of the Plan instead',
    unknownStatus: 'a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language',
    stepStatus: 'a step is either todo or done',
    missingDocument: (path) => `the document at ${path} is missing; run \`asdm-backlogs sync\` first`,
    started: (code, at) => `${code}: work session opened (${at})`,
    stopped: (code, at, hours) => `${code}: work session closed (${at}), ${hours} hour(s) in this session`,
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
  const status = allowed.includes(word) ? word : statusFromWords(word);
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
 * can, in the working language:
 *
 * - an entry is not set in progress while an entry it depends on is neither completed nor cancelled — nor is it when it is in progress with a work session that has not ended, as it is claimed then;
 * - an entry is completed only when every entry under it is completed or cancelled.
 *
 * What needs a judgment — an upstream entry that was completed without being marked so — is not decided here: the agent decides, and carries a status through with a reason.
 */
export function refusalFor(db, item, status, lang) {
  const text = TEXT[lang];
  if (status === 'doing') {
    const waiting = waitingFor(db, item).filter((other) => other.status !== 'done' && other.status !== 'cancelled');
    if (waiting.length > 0) return text.upstream(waiting.map((other) => `${other.code}${text.paren(statusLabel(other.status, lang, other.kind))}`));
    if (item.status === 'doing' && isClaimed(db, item)) return text.claim;
  }
  if (status === 'done') {
    const open = openChildren(db, item);
    if (open.length > 0) return text.incomplete(open.map((child) => child.code));
  }
  return null;
}

/**
 * Sets the status of an entry of an open workspace as every caller does —
 * the command line and the page of the board. The rules of the command are
 * checked first: what they refuse is refused unless `force` comes with a
 * `reason`, which is recorded with the event. Then the status is written
 * into the document of the entry — its status line or its checkbox —, into
 * the tracking store — with the event and the times and the work sessions
 * that follow the status —, and the ledger is exported. Nothing changes when
 * the document cannot take the status. Returns the line of the result and
 * whether anything changed.
 */
export function setStatusOf(workspace, { code, word, req, force = false, reason, actor = 'agent', source = 'cli', at = clock(), exportLedger = true }) {
  const { db, root, paths, lang } = workspace;
  const text = TEXT[lang];
  const item = resolveEntry(db, code, { req });
  if (item.kind === 'req') throw new CommandError(text.requirement);
  const status = statusNamed(word, lang, item.kind);
  if (force && (reason === undefined || reason.trim() === '')) throw new CommandError(text.forceNeedsReason, 2);
  const refusal = refusalFor(db, item, status, lang);
  if (refusal !== null && !force) throw new CommandError(`${item.code} cannot be set to ${statusLabel(status, lang, item.kind)}${text.colon}${refusal}${text.separator}${text.carry}`);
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
  // An entry that has the status already is left as it is — except one in progress, which is claimed again when nobody works on it.
  if (item.status === status && written === document && status !== 'doing') return { line: text.already(item.code, label), changed: false, item };
  if (written !== document) writeFileSync(file, written);
  if (item.status === status) {
    // In progress once more while nobody works on the entry: a work session opens for the one who claims it.
    openWork(db, item.id, { at, actor, source });
    recordEvent(db, { itemId: item.id, kind: 'work', at, actor, source });
  } else {
    changeStatus(db, item, status, { at, actor, source, reason: refusal !== null ? reason : null, docStatus: status });
  }
  if (exportLedger) writeLedger(paths, db);
  return { line: `${item.code}${text.colon}${from} → ${label}${refusal !== null ? text.forced(reason) : ''}`, changed: true, status };
}

/** `status <code> <status> [--force --reason "<why>"] [--req REQnnn]`: changes the status of a feature, a task, a step or a Hotfix entry — the tracking store, the event, the document and the ledger together; steps take `done` and `todo`. */
export function status({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 2, flags: ['force'], values: ['reason', 'req'], command: 'status' });
  const workspace = openWorkspace({ cwd });
  try {
    const result = setStatusOf(workspace, { code: words[0], word: words[1], req: options.req, force: options.force === true, reason: options.reason });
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
      stdout.write(`${text.stopped(item.code, displayTime(at), displayHours(ms))}\n`);
      return 0;
    }
    if (action === 'list') {
      const { options } = parseArguments(rest, { count: 0, flags: ['open'], values: ['req'], command: 'work list' });
      const sessions = listSessions(db, { open: options.open === true, req: options.req });
      for (const session of sessions) {
        stdout.write(`${session.code}  ${displayTime(session.started_at)} → ${session.ended_at === null ? text.open : displayTime(session.ended_at)}  ${displayHours(session.ms)} h${session.note ? `  ${session.note}` : ''}\n`);
      }
      stdout.write(`${text.total(sessions.length, sessions.filter((session) => session.ended_at === null).length)}\n`);
      return 0;
    }
    throw new CommandError(text.unknownAction(action), 2);
  } finally {
    workspace.close();
  }
}
