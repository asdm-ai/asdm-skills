// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that change the status of an entry and that keep the work sessions: `status`, which writes the status into the tracking store, records the event, writes it back into the document and exports the ledger — the command line and the board both call it —, and `work`, which opens and closes a work session by hand and lists the sessions.
import { existsSync, readFileSync } from 'node:fs';
import { refusalText } from './actions.mjs';
import { parseDocument } from './frontmatter.mjs';
import { parseSteps } from './docs.mjs';
import { parentCode } from './codes.mjs';
import { STATUS_WORDS, statusFromWords } from './docs.mjs';
import { CommandError } from './options.mjs';
import { STATUSES, statusLabelOf } from './status.mjs';
import { readVocab, substatusNamed, substatusText } from './vocab.mjs';
import { ACTORS, SOURCES, changeRow, getRow } from './schema.mjs';
import { changeStatus, checkedHours, citesDecision, clock, closeWork, confirmHumanHours, displayTime, documentPathOf, durationLabel, gateOf, humanHoursOf, isClaimed, openChildren, openSessions, openWork, parseArguments, recordEvent, resolveEntry, setStepStatus, touchActivity, writeFrontmatter } from './tracking.mjs';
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
    carryDecision: '确实需要放行时，用 --force --reason "<原因>"，原因里要引用一条决策（DECISION<编号>，或转换之前的 #<编号>）',
    needsVerify: (code, latest) => `${code} 带断言，勾选之前要先运行 asdm-backlogs verify ${code}，并且最近一条工具捕获的实测记录是「通过」${latest === null ? '（现在还没有工具捕获的记录）' : `（最近一条是「${latest}」）`}`,
    reasonCitesDecision: 'the reason of --force has to cite a decision: DECISION<number>, or #<number> for one ruled before the documents were converted',
    humanNeedsName: 'ASDM_ACTOR is human: name the person in ASDM_USER',
    humanOnly: (command) => `${command} is for a person: declare it on the command line with ASDM_ACTOR=human and ASDM_USER=<name>`,
    nothingToConfirm: (code) => `${code} has no estimated human hours to confirm; state the number with --human <hours>`,
    hoursConfirmed: (code, estimated, confirmed) => `${code}：人工时估计 ${Number(estimated.toFixed(2))} 小时，确认 ${confirmed} 小时`,
    gate: {
      'not-confirmed': (document) => `${document.code} 的文档尚未经人确认（review 不是 confirmed）`,
      'agent-confirmed': (document) => `${document.code} 的文档由 agent 评审通过，人还没有确认（reviewed_by 不是 user）`,
      changed: (document) => `${document.code} 的文档在评审通过后被改动（评审通过时的提交 ${document.commit ?? '未知'}）`,
      unreadable: (document) => `${document.code} 的文档读不出来：${document.message}`,
    },
    refused: (code, label, why, carry) => `${code} 不能设为 ${label}：${why}；${carry}`,
    unknownActor: (value) => `ASDM_ACTOR 的取值是 ${ACTORS.join('、')} 之一：${value}`,
    unknownSource: (value) => `ASDM_SOURCE 的取值是 ${SOURCES.join('、')} 之一：${value}`,
    forceNeedsReason: 'option --force takes --reason "<why>"',
    blockNeedsReason: '设为阻塞必须写原因：用 --reason "<原因>"',
    unknownStatus: 'a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language',
    missingDocument: (path) => `the document at ${path} is missing; run \`asdm-backlogs sync\` first`,
    started: (code, at) => `${code}：开始计时（${at}）`,
    stopped: (code, at, time) => `${code}：结束计时（${at}），这一段 ${time}`,
    nothingToStop: (code) => `${code}：没有进行中的工作时段`,
    openAlready: (code, at) => `${code} has a work session open already, since ${at}; stop it with \`asdm-backlogs work stop ${code}\``,
    badMoment: (value) => `--at 要写一个不晚于现在的时间，如 2026-12-29T05:28:13+08:00；现在写的是 ${value}`,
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
    carryDecision: 'to carry it through after all, use --force --reason "<why>" with a reason that cites a decision (DECISION<number>, or #<number> for one ruled before the documents were converted)',
    needsVerify: (code, latest) => `${code} states assertions: run asdm-backlogs verify ${code} before it is ticked, and the latest record the tool captured has to say "passed"${latest === null ? ' (there is no record the tool captured yet)' : ` (the latest one says "${latest}")`}`,
    reasonCitesDecision: 'the reason of --force has to cite a decision: DECISION<number>, or #<number> for one ruled before the documents were converted',
    humanNeedsName: 'ASDM_ACTOR is human: name the person in ASDM_USER',
    humanOnly: (command) => `${command} is for a person: declare it on the command line with ASDM_ACTOR=human and ASDM_USER=<name>`,
    nothingToConfirm: (code) => `${code} has no estimated human hours to confirm; state the number with --human <hours>`,
    hoursConfirmed: (code, estimated, confirmed) => `${code}: human hours estimated ${Number(estimated.toFixed(2))}, confirmed ${confirmed}`,
    gate: {
      'not-confirmed': (document) => `the document of ${document.code} was not confirmed by a person (review is not confirmed)`,
      'agent-confirmed': (document) => `the document of ${document.code} passed the review of an agent, not of a person (reviewed_by is not user)`,
      changed: (document) => `the document of ${document.code} was changed after its review passed (approved in commit ${document.commit ?? 'unknown'})`,
      unreadable: (document) => `the document of ${document.code} cannot be read: ${document.message}`,
    },
    refused: (code, label, why, carry) => `${code} cannot be changed to ${label}: ${why}; ${carry}`,
    unknownActor: (value) => `ASDM_ACTOR is one of ${ACTORS.join(', ')}: ${value}`,
    unknownSource: (value) => `ASDM_SOURCE is one of ${SOURCES.join(', ')}: ${value}`,
    forceNeedsReason: 'option --force takes --reason "<why>"',
    blockNeedsReason: 'a reason is required to block an entry: give it with --reason "<why>"',
    unknownStatus: 'a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language',
    missingDocument: (path) => `the document at ${path} is missing; run \`asdm-backlogs sync\` first`,
    started: (code, at) => `${code}: work session opened (${at})`,
    stopped: (code, at, time) => `${code}: work session closed (${at}), ${time} in this session`,
    nothingToStop: (code) => `${code} has no work session open`,
    openAlready: (code, at) => `${code} has a work session open already, since ${at}; stop it with \`asdm-backlogs work stop ${code}\``,
    badMoment: (value) => `--at takes a moment that is not in the future, as 2026-12-29T05:28:13+08:00; what is given is ${value}`,
    open: 'open',
    total: (count, open) => `${count} work session(s), ${open} of them open`,
    unknownAction: (action) => `unknown action: ${action}; work start <code>, work stop <code> or work list`,
  },
};

/**
 * What a word names for an entry of a kind: `{ status, substatus }` — a
 * status, or a sub-status of the entries of the kind with the status it is
 * defined under —, or `undefined` when the word is neither. A word is the
 * code of a status, its word in the working language, the code of a
 * sub-status or its text; the words the documents used before Plan decision
 * 92 come last, so that a sub-status a workspace defines by one of them is
 * named by it. `vocab` is what `mergeVocab` returns.
 */
export function statusNamed(word, lang, { vocab = {}, kind } = {}) {
  const text = String(word).trim();
  if (STATUSES.includes(text)) return { status: text, substatus: null };
  const byWord = statusFromWords(text);
  // The word of a status comes first; then a sub-status the workspace defines; the words the documents used before Plan decision 92 come last.
  if (byWord !== undefined && Object.values(STATUS_WORDS[lang]).some((statusWord) => statusWord.toLowerCase() === text.toLowerCase())) return { status: byWord, substatus: null };
  const substatus = kind === undefined ? undefined : substatusNamed(vocab, kind, text);
  if (substatus !== undefined) return { status: substatus.status, substatus: substatus.substatus };
  if (byWord !== undefined) return { status: byWord, substatus: null };
  return undefined;
}

/** The label of a status as a line of the command states it: the symbol, the word in the working language and — with a sub-status — the text of the sub-status; the same for every entry. */
export const statusLabel = (status, lang, { substatus = null, substatusText: text = null } = {}) => statusLabelOf(status, lang, { substatus, substatusText: text });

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
 * the command line and the page of the board. The status is written into
 * the document of the entry — the `status` of its frontmatter, or the box
 * of a step —, into the index of the store — with the event, the times and
 * the work sessions that follow the status —, and the ledger is exported.
 * The rules of the command are checked first, and the execution gate of Plan
 * decision 69: a task set in progress and a step ticked need the overview of
 * the feature and the document of the task confirmed by a person and not
 * changed since. What the rules refuse is refused — the message is stated in
 * the working language and ends with the way to carry it through — unless
 * `force` comes with a `reason` that cites a decision. Ticking the first
 * step of a task brings the task in progress; ticking its last step does
 * not complete it. The event names `actor`, `source`, the declared identity
 * `who`, the session with `sessionId` when there is one, and `reason`. The
 * whole of it runs inside the lock of the workspace. Returns the line of the
 * result and whether anything changed.
 */
export function setStatusOf(workspace, options) {
  return withWorkspaceLock(workspace.paths, () => setStatusLocked(workspace, options), { lang: workspace.lang });
}

/** What `setStatusOf` does while it holds the lock of the workspace. */
function setStatusLocked(workspace, { code, word, req, force = false, reason, actor = 'agent', source = 'cli', sessionId = null, who = null, at = clock(), exportLedger = true }) {
  const { db, lang, paths } = workspace;
  const text = TEXT[lang];
  const vocab = readVocab(paths.settings);
  const item = resolveEntry(db, code, { req });
  // The word names a status, or a sub-status of the entries of the kind with the status it is defined under (Plan decisions 92 and 93).
  const named = statusNamed(word, lang, { vocab, kind: item.kind });
  if (named === undefined) throw new CommandError(`${text.unknownStatus}: ${word}`, 2);
  const { status } = named;
  const substatus = named.substatus ?? null;
  if (force && (reason === undefined || reason.trim() === '')) throw new CommandError(text.forceNeedsReason, 2);
  // Blocking needs a reason (Plan decision 93).
  if (status === 'blocked' && (reason === undefined || reason.trim() === '')) throw new CommandError(text.blockNeedsReason, 2);
  const textOf = (entryStatus, entrySubstatus) => (entrySubstatus ? substatusText(vocab, item.kind, entryStatus, entrySubstatus, lang) : null);
  const label = statusLabelOf(status, lang, { substatus, substatusText: textOf(status, substatus) });
  const from = statusLabelOf(item.status, lang, { substatus: item.substatus ?? null, substatusText: textOf(item.status, item.substatus ?? null) });
  // The task of a step: a step that is started or completed brings a task that is not started in progress, which its own dependencies may refuse.
  const task = item.kind === 'step' ? getRow(db, 'item', item.parent_id) : null;
  const same = status === item.status;
  // A sub-status written under the status the entry has changes nothing but the sub-status: no rule stands in the way and the clock is not touched. A status written again as it is — in progress — goes by the rules as before.
  const onlySubstatus = same && (item.substatus ?? null) !== substatus;
  const rules = onlySubstatus ? null : refusalFor(db, item, status, lang) ?? (task !== null && (status === 'done' || status === 'doing') && task.status === 'todo' ? refusalFor(db, task, 'doing', lang) : null);
  // The execution gate: a task set in progress, a feature set in progress, a step set in progress or completed.
  const open = onlySubstatus ? [] : (status === 'doing' || (item.kind === 'step' && status === 'done')) ? gateOf(workspace, item) : [];
  // A step that states assertions is ticked only after the tool ran them and they passed (Plan decision 69): the latest record the tool captured has to say so.
  if (item.kind === 'step' && status === 'done' && !force) {
    const captured = toolRecordsOf(workspace, item);
    if (captured.assertions > 0 && captured.latest !== '通过') throw new CommandError(text.refused(item.code, label, text.needsVerify(item.code, captured.latest), text.carryDecision));
  }
  if (item.kind === 'step' && status === 'done' && force && toolRecordsOf(workspace, item).assertions > 0 && toolRecordsOf(workspace, item).latest !== '通过' && !citesDecision(reason)) throw new CommandError(text.reasonCitesDecision, 2);
  if ((open.length > 0 || rules !== null) && !force) throw new CommandError(text.refused(item.code, label, [...open.map((document) => text.gate[document.reason](document)), ...(rules === null ? [] : [rules.text])].join(text.separator), text.carryDecision));
  // A status is carried through only with a reason that cites a decision (Plan decision 69).
  if ((open.length > 0 || rules !== null) && !citesDecision(reason)) throw new CommandError(text.reasonCitesDecision, 2);
  const carried = open.length > 0 || rules !== null;
  // A reason goes with the event when a rule was carried through, and when a person states why the entry is blocked or cancelled; other statuses take none.
  const stated = (carried || status === 'blocked' || status === 'cancelled') && reason !== undefined && reason.trim() !== '' ? reason : null;
  if (item.kind === 'step') {
    // The character in the brackets of the step's line in the document that holds it is the status of the step.
    const changed = setStepStatus(workspace, item, status);
    if (!changed && item.status === status) return { line: text.already(item.code, label), changed: false, item };
    // The change of status opens a work session for a step that comes into progress and closes it when the step leaves it, as for every entry.
    const row = changeStatus(db, item, status, { at, actor, source, sessionId, who, reason: stated });
    if (row === null) {
      // The step is in progress with a work session that has not ended already: the work goes on.
      openWork(db, item, { at, actor, source, sessionId, who });
      recordEvent(db, { entry: item, kind: 'work', at, actor, source, sessionId, who });
    }
    // A step that is started or completed brings the task that holds it in progress when it is not started or was completed; a step that is set back to not started or blocked does the same under a completed task (Plan decision 93). A cancelled step counts as closed and leaves the task as it is. Completing the last step does not complete the task.
    const brings = ((status === 'doing' || status === 'done') && (task.status === 'todo' || task.status === 'done')) || ((status === 'todo' || status === 'blocked') && task.status === 'done');
    if (brings) {
      writeFrontmatter(workspace, task, { status: 'doing' });
      changeStatus(db, task, 'doing', { at, actor, source, sessionId, who, reason: carried ? stated : null });
    }
    touchActivity(db, item, { at });
    if (exportLedger) writeLedger(workspace.paths, db);
    return { line: `${item.code}${text.colon}${from} → ${label}${carried ? text.forced(reason) : ''}`, changed: true, status };
  }
  // The frontmatter of the document of the entry states the status and the sub-status; a status written without a sub-status clears the sub-status there was.
  const written = writeFrontmatter(workspace, item, (data) => {
    data.status = status;
    if (substatus === null) delete data.substatus;
    else data.substatus = substatus;
    return data;
  });
  // An entry that has the status and the sub-status already is left as it is — except one in progress, which is claimed again when nobody works on it.
  if (!written && same && (item.substatus ?? null) === substatus && status !== 'doing') return { line: text.already(item.code, label), changed: false, item };
  if (same) {
    // Only the sub-status changed: it is recorded with the status before and after.
    if ((item.substatus ?? null) !== substatus) {
      changeRow(db, 'item', item.id, { substatus });
      recordEvent(db, { entry: item, kind: 'status', fromStatus: status, toStatus: status, fromSubstatus: item.substatus ?? null, toSubstatus: substatus, at, actor, source, sessionId, who, reason: null });
    }
    // An entry in progress is claimed again when nobody works on it.
    if (status === 'doing') {
      openWork(db, item, { at, actor, source, sessionId, who });
      recordEvent(db, { entry: item, kind: 'work', at, actor, source, sessionId, who });
    }
  } else {
    // The check of the claim is made inside the transaction of the store: an entry claimed while this command was on its way is not set in progress again.
    const row = changeStatus(db, item, status, { at, actor, source, sessionId, who, reason: stated, substatus });
    if (row === null) {
      // Only a caller that does not hold the lock of the workspace gets here: the rule is refused unless the status is carried through.
      if (!force) throw new CommandError(text.refused(item.code, label, refusalText('claimed', lang), text.carryDecision));
      openWork(db, item, { at, actor, source, sessionId, who });
      recordEvent(db, { entry: item, kind: 'work', at, actor, source, sessionId, who });
    }
  }
  // The command touched the entry: its open work sessions state the time as their last activity.
  touchActivity(db, item, { at });
  if (task !== null) touchActivity(db, task, { at });
  if (exportLedger) writeLedger(workspace.paths, db);
  return { line: `${item.code}${text.colon}${from} → ${label}${carried ? text.forced(reason) : ''}`, changed: true, status };
}

/**
 * Who brings a change about, where it comes from, which session it belongs
 * to and who says so, as the environment of the command line states them
 * (Plan decision 70): a command line that declares nothing is an agent —
 * an IDE, for example. An agent session declares `ASDM_ACTOR=agent` and
 * names the agent in `ASDM_AGENT`; a person in their own terminal declares
 * `ASDM_ACTOR=human` and names themselves in `ASDM_USER`. `ASDM_SOURCE`
 * states where the change comes from, and `CODEBUDDY_SESSION_ID` — a
 * variable of CodeBuddy that is not public — names the session and is
 * recorded when it is set. The identity goes into the events and the work
 * sessions, for the hours and the record; it lets nothing through on its
 * own. A value that is not known is a usage error.
 */
export function identityFrom(env, lang) {
  const text = TEXT[lang];
  const given = (name) => (env[name] ?? '').trim();
  const actor = given('ASDM_ACTOR');
  const source = given('ASDM_SOURCE');
  if (actor !== '' && !ACTORS.includes(actor)) throw new CommandError(text.unknownActor(actor), 2);
  if (source !== '' && !SOURCES.includes(source)) throw new CommandError(text.unknownSource(source), 2);
  if (actor === 'human' && given('ASDM_USER') === '') throw new CommandError(text.humanNeedsName, 2);
  const who = actor === 'human' ? given('ASDM_USER') : actor === 'agent' && given('ASDM_AGENT') !== '' ? given('ASDM_AGENT') : null;
  return { actor: actor === '' ? 'agent' : actor, source: source === '' ? 'cli' : source, sessionId: given('CODEBUDDY_SESSION_ID') || null, who };
}

/** `status <code> <status> [--force --reason "<why>"] [--req REQnnn]`: changes the status of a feature, a task, a step or a Hotfix entry — its document, the index of the store with its event, and the ledger together; steps take `done` and `todo`. Returns the exit code. */
export function status({ args = [], cwd, stdout, env = process.env }) {
  const { words, options } = parseArguments(args, { count: 2, flags: ['force'], values: ['reason', 'req'], command: 'status' });
  const workspace = openWorkspace({ cwd });
  try {
    const identity = identityFrom(env, workspace.lang);
    const result = setStatusOf(workspace, { code: words[0], word: words[1], req: options.req, force: options.force === true, reason: options.reason, ...identity });
    stdout.write(`${result.line}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/**
 * What the tool captured of a step: how many assertions the step states
 * and the conclusion of the latest record the tool captured — `null` when
 * there is none. A step whose document cannot be read states no assertions.
 */
function toolRecordsOf(workspace, item) {
  let text;
  try {
    text = readFileSync(documentPathOf(workspace, item), 'utf8');
  } catch {
    return { assertions: 0, latest: null };
  }
  const document = parseDocument(text);
  const firstLine = text.slice(0, text.length - document.body.length).split(/\r\n|\n|\r/).length - 1;
  const { steps } = parseSteps(document.body, { owner: parentCode(item.code), path: item.path, firstLine });
  const step = steps.find((found) => found.code === item.code);
  if (step === undefined) return { assertions: 0, latest: null };
  const captured = step.records.filter((record) => record.operator === 'tool');
  return { assertions: step.assertions.length, latest: captured.at(-1)?.conclusion ?? null };
}

/** `hours confirm <code> [--human <hours>] [--req REQnnn]`: gives the human hours estimated for an entry and records the number a person confirms — the estimate, or the one the person corrects it to — as the actual human hours. Only a person confirms: the command line has to declare a person. */
export function hoursConfirm({ args = [], cwd, stdout, env = process.env }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['human', 'req'], command: 'hours confirm' });
  const workspace = openWorkspace({ cwd });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    return withWorkspaceLock(workspace.paths, () => {
      const identity = identityFrom(env, lang);
      if (identity.actor !== 'human') throw new CommandError(text.humanOnly('hours confirm'));
      const item = resolveEntry(db, words[0], { req: options.req });
      const estimate = humanHoursOf(db, item);
      const hours = options.human === undefined ? (estimate.from === 'estimate' ? estimate.hours : null) : checkedHours(options.human, 'the human hours');
      if (hours === null) throw new CommandError(text.nothingToConfirm(item.code));
      const at = clock();
      confirmHumanHours(db, item, hours, { at, who: identity.who });
      touchActivity(db, item, { at });
      recordEvent(db, { entry: item, kind: 'estimate', at, actor: identity.actor, source: identity.source, sessionId: identity.sessionId, who: identity.who, reason: `human hours confirmed: ${hours}` });
      writeLedger(workspace.paths, db);
      stdout.write(`${text.hoursConfirmed(item.code, estimate.hours, hours)}\n`);
      return 0;
    }, { lang });
  } finally {
    workspace.close();
  }
}

/** The work sessions of the workspace, the latest first, each with the code of its item and its length in milliseconds up to `at`; only the ones that are open with `open`, only those of the requirement named with `req`. */
export function listSessions(db, { open = false, req, at = clock() } = {}) {
  return db
    .prepare('SELECT work_log.* FROM work_log ORDER BY work_log.started_at DESC, work_log.rowid DESC')
    .all()
    .filter((session) => !open || session.ended_at === null)
    .filter((session) => req === undefined || session.req_code === req)
    .map((session) => ({ ...session, ms: Math.max(0, new Date(session.ended_at ?? at).getTime() - new Date(session.started_at).getTime()) }));
}

/** `work start <code> [--note "<text>"]`: opens a work session of an entry by hand. */
export const workStart = (options) => work({ ...options, action: 'start' });

/** `work stop <code>`: closes the work sessions of an entry that are open. */
export const workStop = (options) => work({ ...options, action: 'stop' });

/** `work list [--open]`: lists the work sessions of the workspace, the latest first — only the open ones with `--open`. */
export const workList = (options) => work({ ...options, action: 'list' });

/** The moment `--at` names, as the store states time; a moment that cannot be read or that lies after `now` is refused. */
function momentOf(value, now, text) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms > Date.parse(now)) throw new CommandError(text.badMoment(value));
  return new Date(ms).toISOString();
}

/** The three commands of the work sessions; the command line names the action. */
function work({ action, args = [], cwd, stdout, env = process.env }) {
  const rest = args;
  const workspace = openWorkspace({ cwd });
  const { db, lang, paths } = workspace;
  const text = TEXT[lang];
  // A person who starts a timer by hand declares themselves; the session then counts as human hours.
  const identity = identityFrom(env, lang);
  try {
    if (action === 'start' || action === 'stop') {
      const { words, options } = parseArguments(rest, { count: 1, values: ['note', 'req', 'at'], command: `work ${action}` });
      const item = resolveEntry(db, words[0], { req: options.req });
      // The session opens or closes now, or at the moment `--at` names — a work session recorded after the fact, as one for a task implemented together with another (Plan decision 115); the moment cannot lie in the future.
      const now = clock();
      const at = options.at === undefined ? now : momentOf(options.at, now, text);
      const open = openSessions(db, item);
      if (action === 'start') {
        if (open.length > 0) throw new CommandError(text.openAlready(item.code, displayTime(open[0].started_at)));
        const note = options.note ?? '';
        openWork(db, item, { at, note, actor: identity.actor, source: identity.source, sessionId: identity.sessionId, who: identity.who });
        touchActivity(db, item, { at });
        recordEvent(db, { entry: item, kind: 'work', at, actor: identity.actor, source: identity.source, sessionId: identity.sessionId, who: identity.who, reason: note === '' ? null : note });
        writeLedger(paths, db);
        stdout.write(`${text.started(item.code, displayTime(at))}\n`);
        return 0;
      }
      if (open.length === 0) {
        stdout.write(`${text.nothingToStop(item.code)}\n`);
        return 0;
      }
      const ms = open.reduce((sum, session) => sum + Math.max(0, new Date(at).getTime() - new Date(session.started_at).getTime()), 0);
      closeWork(db, item, { at });
      touchActivity(db, item, { at });
      recordEvent(db, { entry: item, kind: 'work', at, actor: identity.actor, source: identity.source, sessionId: identity.sessionId, who: identity.who, reason: options.note ?? null });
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
