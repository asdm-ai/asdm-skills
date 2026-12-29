// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The local service of the personal board. It keeps the workspace in step as `sync` does before it reads and after it writes, carries out the operations of the board through the library of the skill, serves the page of the board and tells it when the files of the workspace changed. It listens on this machine only, and it has no access token: the page opens at the address of this machine, and the interface answers a request only under the name of this machine — a write only from the page of the board.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, isAbsolute, join, sep } from 'node:path';
import { assignRequirement, backlogOf, checkedName, createPlanOn, entryOrder, listBacklogs, orderEntriesOn, orderPlansOn, orderRequirementsOn, removePlanOn, updatePlanOn } from '../backlogs.mjs';
import { checkedSlug, checkedTitle, createRequirement, isReservation, requirementByCode, slugOfReservation } from '../cli-create.mjs';
import { hasProblems, problemLines, syncWorkspace } from '../cli-sync.mjs';
import { compareCodes, compareItems, kindOfCode, parentCode } from '../codes.mjs';
import { scanSuite } from '../docs.mjs';
import { activityOf, documentPathOf, frontmatterOf, hoursOf, hoursTotalOf, workedMs } from '../tracking.mjs';
import { drift } from '../revision.mjs';
import { handoverOf } from '../handover.mjs';
import { ensureDataIgnored } from '../manifest.mjs';
import { CommandError, parseOptions, usage } from '../options.mjs';
import { storePath } from '../paths.mjs';
import { changeRow, getMeta, getRow, listRows, transaction } from '../schema.mjs';
import { STATUSES, symbolOf, TODO_SYMBOL, wordsOf } from '../status.mjs';
import { LANGS, readVocab, substatusOptions, substatusText } from '../vocab.mjs';
import { statusNamed } from '../cli-status.mjs';
import { citesDecision, HOUR_MS, openSessions, plannedOf, resolveEntry } from '../tracking.mjs';
import { isReady, waitingFor, WORK_KINDS } from '../ready.mjs';
import { filesOf, isLfsPointer, typeOfFile } from '../files.mjs';
import { readyEntries } from '../ready.mjs';
import { OPEN_SESSION_LIMIT_MS } from '../tracking.mjs';
import { titlesOf as titlesOfDocuments } from '../cli-inspect.mjs';
import { commitStatus, createSessions, executionWork, interruptSessions, SessionError, sessionView, sessionsOf, statusWork } from '../sessions.mjs';
import { openWorkspace, agentSettings, updateWorkspace, workspaceOf } from '../workspace.mjs';
import { checkAgent, unavailableByHandshake } from '../agent.mjs';
import { addTotals, recordDirOf, sessionUsage, usageReader, usageTotals } from '../usage.mjs';
import { watchWorkspace } from './watch.mjs';

/** The port of the board when neither `--port` nor the environment variable `ASDM_BOARD_PORT` names one; it is the port the conventions of a workspace name by default. */
export const BOARD_PORT = 5279;

/** The environment variable that names the port of the board when `--port` is not given. */
export const BOARD_PORT_VARIABLE = 'ASDM_BOARD_PORT';

/** The address the board listens on: this machine only. */
export const BOARD_HOST = '127.0.0.1';

// The page of the board, served as it lies in the directory `board/` of the skill; it is not built. The texts of the page lie in a file per language under `board/locales/`, with the list of the languages; the page reads them itself.
const PAGE_DIR = new URL('../../../board/', import.meta.url);
const PAGES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/activity.js', ['activity.js', 'text/javascript; charset=utf-8']],
  ['/markdown.js', ['markdown.js', 'text/javascript; charset=utf-8']],
  ['/asdm-logo.svg', ['asdm-logo.svg', 'image/svg+xml']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/locales/languages.json', ['locales/languages.json', 'application/json; charset=utf-8']],
  ['/locales/zh-CN.json', ['locales/zh-CN.json', 'application/json; charset=utf-8']],
  ['/locales/en-US.json', ['locales/en-US.json', 'application/json; charset=utf-8']],
]);

const MAX_BODY = 64 * 1024;

// The files the page shows as text, by the end of their names: documents, logs, data and sources. HTML is one of them — it is shown as text, never rendered by the page.
const TEXT_TYPES = new Set(['.md', '.txt', '.log', '.json', '.csv', '.tsv', '.html', '.htm', '.xml', '.yml', '.yaml', '.toml', '.ini', '.cfg', '.conf', '.sh', '.js', '.mjs', '.css', '.svg', '.properties', '.env']);

// How much of a text file the page shows: beyond this it is cut off and the page says so, for the whole of it is to be opened with the system application.
const TEXT_LIMIT_BYTES = 256 * 1024;
const TEXT_LIMIT_LINES = 2000;

/** How a file is shown on the page: a Markdown document, a text, an image, a PDF, or a file of another kind that is only named. */
function kindOf(relative) {
  const extension = extname(relative).toLowerCase();
  if (extension === '.md') return 'markdown';
  if (TEXT_TYPES.has(extension)) return 'text';
  if (extension === '.pdf') return 'pdf';
  if (IMAGE_TYPES[extension]) return 'image';
  return 'other';
}

// How often a word is written to every open channel of the page, so that a connection that died is noticed by both sides.
const HEARTBEAT_MS = 25_000;

// The kinds of images a document may hold, by the end of their file names.
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  // The images of a document are shown from addresses the page makes itself.
  // A PDF is shown from an address of the page itself, which read the file; the images are shown the same way.
  'content-security-policy': "default-src 'self'; img-src 'self' blob:; frame-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

// The texts of the command in the working languages.
const TEXT = {
  'zh-CN': {
    board: '看板',
    workspace: '工作区',
    listens: (address) => `只监听本机（${address}）；按 Ctrl+C 停止。`,
    ignored: (file, count) => `${file}：补上 ${count} 条忽略规则（跟踪库的本地文件不入库）。\n`,
    portTaken: (port, free) => `端口 ${port} 已被占用：这个工作区的看板可能已经在运行，先停掉它再启动${free === null ? '。' : `；本机可用的端口有 ${free}，确认后用 asdm-backlogs board --port ${free} 启动。`}`,
    portInvalid: {
      option: (value) => `--port 的值「${value}」不是一个端口：端口是 1 至 65535 的整数。`,
      environment: (value) => `环境变量 ${BOARD_PORT_VARIABLE} 的值「${value}」不是一个端口：端口是 1 至 65535 的整数。`,
    },
    agentThere: (agent) => `agent 命令行：可用（${agent.version ?? '版本未知'}）`,
    agentMissing: (agent) => `agent 命令行：不可用——${agent.detail}`,
  },
  'en-US': {
    board: 'Board',
    workspace: 'Workspace',
    listens: (address) => `It listens on this machine only (${address}); stop it with Ctrl+C.`,
    ignored: (file, count) => `${file}: ${count} ignore rule(s) added (the local files of the tracking store stay out of Git).\n`,
    portTaken: (port, free) => `Port ${port} is taken: the board of this workspace may be running already; stop it before starting it again${free === null ? '.' : `; port ${free} is free on this machine — confirm it and start with asdm-backlogs board --port ${free}.`}`,
    portInvalid: {
      option: (value) => `The value of --port, "${value}", is not a port: a port is a whole number from 1 to 65535.`,
      environment: (value) => `The value of the environment variable ${BOARD_PORT_VARIABLE}, "${value}", is not a port: a port is a whole number from 1 to 65535.`,
    },
    agentThere: (agent) => `Agent command line: there (${agent.version ?? 'version unknown'})`,
    agentMissing: (agent) => `Agent command line: not there — ${agent.detail}`,
  },
};

/** An error that ends a call of the interface with a status and a message. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const badRequest = (message) => new HttpError(400, message);
const notFound = (message) => new HttpError(404, message);

/** The version of the skill as SKILL.md states it, for the foot of the page; `null` when it cannot be read. */
export function skillVersion() {
  try {
    return /^\s*version:\s*"([^"]+)"/m.exec(readFileSync(new URL('../../../SKILL.md', import.meta.url), 'utf8'))?.[1] ?? null;
  } catch {
    return null;
  }
}

/** The status and the message a failed call answers with: the error of the interface as it is, a request about a session or an entry that is not there (404), a command error as a request that is not well formed (400) or that cannot be carried out (409), anything else as a failure of the service (500). */
function failure(error) {
  if (error instanceof HttpError) return { status: error.status, message: error.message };
  if (error instanceof SessionError && ['E_NO_SESSION', 'E_NO_ENTRY'].includes(error.code)) return { status: 404, message: error.message };
  if (error instanceof CommandError) return { status: error.exitCode === 2 ? 400 : 409, message: error.message };
  return { status: 500, message: error?.message ?? String(error) };
}

/** The value of a text field of the body of a call; a field that is required and missing, or not text, is a request that is not well formed. */
function textOf(body, name, { required = true } = {}) {
  const value = body[name];
  if (value === undefined || value === null || value === '') {
    if (required) throw badRequest(`${name} is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw badRequest(`${name} must be text`);
  return value;
}

/** Reads the body of a request as text; a body that is too large ends the call. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'the body of the request is too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** The body of a call as an object; an empty body is an empty object, anything else that is not a JSON object is a request that is not well formed. */
function parseJson(text) {
  if (text.trim() === '') return {};
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw badRequest('the body of the request is not JSON');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw badRequest('the body of the request must be a JSON object');
  return data;
}

function send(res, status, data, headers) {
  if (res.headersSent) return;
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(data);
}

const sendJson = (res, status, value) => send(res, status, JSON.stringify(value), { 'content-type': 'application/json; charset=utf-8' });

/** What happened to an entry last: the kind of the event, the statuses before and after, when, who brought it about, where it came from and the session it belongs to; `null` when nothing was recorded. */
/** The entry a code names in a requirement, as the index holds it. */
function childOf(db, reqCode, code) {
  return db.prepare('SELECT * FROM item WHERE req_code = ? AND code = ?').get(reqCode, code);
}

/** The Plan of a requirement: its path as the store writes it, or `null` when its directory holds none. */
function planPathOf(root, requirement) {
  let names;
  try {
    names = readdirSync(join(root, requirement.path));
  } catch {
    return null;
  }
  const found = names.find((name) => new RegExp(`^${requirement.code}-Plan-[a-z0-9-]+\\.md$`).test(name));
  return found === undefined ? null : `${requirement.path}/${found}`;
}

/** The documents of an entry as the page and the handover name them: the document of the entry itself, and for a task the overview of its feature, which is read first. */
function documentsOf(db, root, item) {
  const own = item.kind === 'req' ? planPathOf(root, item) : item.path;
  const holder = item.kind === 'task' ? item : item.kind === 'step' ? getRow(db, 'item', item.parent_id) : null;
  const overview = holder !== null ? getRow(db, 'item', holder.parent_id)?.path ?? null : null;
  return { own, overview };
}

function lastEventOf(db, item) {
  const event = db.prepare('SELECT kind, from_status, to_status, at, actor, source, session_id FROM event WHERE req_code = ? AND code = ? ORDER BY at DESC, rowid DESC LIMIT 1').get(item.req_code ?? item.code, item.code);
  return event === undefined ? null : { kind: event.kind, fromStatus: event.from_status, toStatus: event.to_status, at: event.at, actor: event.actor, source: event.source, sessionId: event.session_id };
}

/** A work session that is open as the interface states it: when it began and how long it has been open, whether it is open for too long, who works, where the session came from, the session of the board or of an agent it belongs to, and what happened to the entry last. */
function workView(db, session, at = Date.now()) {
  const ms = at - new Date(session.started_at).getTime();
  // The history names the entry by its codes; the identifier in the index is only what callers still read.
  return { startedAt: session.started_at, hours: ms / HOUR_MS, overdue: ms > OPEN_SESSION_LIMIT_MS, actor: session.actor, source: session.source, sessionId: session.session_id, lastActivityAt: session.last_activity_at ?? null, lastEvent: lastEventOf(db, { req_code: session.req_code, code: session.code }) };
}

/** The day of a time in the timezone of this machine, written `YYYY-MM-DD`. */
function dayOf(value) {
  const date = new Date(value);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** How long the usage of the conversations that ran outside the page may stay as it was read last, when nothing else changed. */
const USAGE_REFRESH_MS = 10_000;

/**
 * The state of the files of the workspace the board reads, as a text that
 * changes when one of them changes: every file below `backlogs/` — the
 * documents and the evidence —, the ledger and the settings. The tracking
 * store is left out: the commands write it and the ledger together.
 */
function fingerprintOf(paths) {
  const parts = [];
  const walk = (directory) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((one, other) => (one.name < other.name ? -1 : 1))) {
      const file = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(file);
        continue;
      }
      try {
        const stats = statSync(file);
        parts.push(`${file}:${stats.size}:${stats.mtimeMs}`);
      } catch {
        // A file that went away while it was read is not there to be read.
      }
    }
  };
  walk(paths.backlogs);
  for (const file of [paths.ledger, paths.settings]) {
    if (!existsSync(file)) continue;
    const stats = statSync(file);
    parts.push(`${file}:${stats.size}:${stats.mtimeMs}`);
  }
  return parts.join('\n');
}

/**
 * Keeps the workspace in step as `sync` does — before a read and after a
 * write —, but runs the sync only when something changed since the last
 * one: a file of the documents or of the evidence, the ledger or the
 * settings; the usage of the conversations that ran outside the page is
 * read again at the latest after `USAGE_REFRESH_MS`, for their record files
 * are not watched. A sync builds the index of every requirement again and
 * takes the better part of a second on a workspace of this size, while the
 * page reads more than once for one click. Returns the report of the last
 * sync.
 */
function keepInStep(ctx) {
  const now = Date.now();
  const fresh = ctx.fresh;
  const documents = fingerprintOf(ctx.workspace.paths);
  if (fresh !== undefined && fresh.documents === documents) {
    // The record files of the conversations are the only thing that may have changed: their usage is read again at the latest after `USAGE_REFRESH_MS`, and only when one of them changed.
    if (now - fresh.at < USAGE_REFRESH_MS || fresh.records === recordsStateOf(ctx.workspace)) return fresh.report;
  }
  const report = syncWorkspace(ctx.workspace);
  ctx.syncs = (ctx.syncs ?? 0) + 1;
  // The sync writes the ledger when its content changed: the state is taken after it.
  ctx.fresh = { documents: fingerprintOf(ctx.workspace.paths), records: recordsStateOf(ctx.workspace), at: now, report };
  return report;
}

/** The state of the record files of the conversations of the workspace — their size and their time of modification —, as a text that changes when one of them grows; an empty text when there are none. */
function recordsStateOf(workspace) {
  const directory = recordDirOf(workspace.root, { home: workspace.usageHome ?? homedir() });
  if (directory === null || !existsSync(directory)) return '';
  const parts = [];
  for (const name of readdirSync(directory).filter((entry) => entry.endsWith('.jsonl')).sort()) {
    try {
      const stats = statSync(join(directory, name));
      parts.push(`${name}:${stats.size}:${stats.mtimeMs}`);
    } catch {
      // A record file that went away while it was read holds nothing to read.
    }
  }
  return parts.join('\n');
}

/**
 * What the tree of the entries and the entries under one of them are made
 * from, after the workspace was kept in step: the entries of the index by
 * the entry above them, every document of the workspace read once, and the
 * way an entry is stated for the page — `view` —, with what it holds under
 * it summed from the leaves up: the usage, the hours and the progress (Plan
 * decision 116). `tree` and `children` share it.
 */
function treeSource(ctx) {
  const { db, root, paths, lang } = ctx.workspace;
  const report = keepInStep(ctx);
  const plans = new Map();
  for (const requirement of db.prepare("SELECT * FROM item WHERE kind = 'req'").all()) {
    const plan = planPathOf(root, requirement);
    if (plan !== null) plans.set(requirement.code, plan);
  }
  // Whether a session of the board is executing an entry now, by the identifier of the entry in the index.
  const executing = new Set(db.prepare("SELECT item_id FROM session WHERE status = 'running' AND stage = 'executing'").all().map((row) => row.item_id));
  // The documents of the workspace are read once for the tree: out of one reading of each requirement suite come the title of every entry — by the path of its document and its code —, the frontmatter of every entry — by its requirement and its code —, and the records of every step — the time, the operator, the conclusion and the text of each.
  const titles = new Map();
  const frontmatters = new Map();
  const recorded = new Map();
  // The line of a step in the document of the entry that holds it: the page opens the document at the step.
  const lines = new Map();
  let directories = [];
  try {
    directories = readdirSync(paths.backlogs, { withFileTypes: true }).filter((found) => found.isDirectory() && kindOfCode(found.name) === 'req').map((found) => found.name);
  } catch {
    directories = [];
  }
  for (const name of directories) {
    const suite = scanSuite(join(paths.backlogs, name));
    const take = (entry, requirement) => {
      if (entry.path) titles.set(`${storePath(root, entry.path)}|${entry.code}`, entry.data?.title ?? entry.title ?? entry.description ?? null);
      frontmatters.set(`${requirement}|${entry.code}`, entry.data ?? null);
    };
    take({ ...suite, data: suite.data, title: suite.title }, name);
    const stepsOf = (holder) => {
      for (const step of holder.steps) {
        take(step, name);
        recorded.set(`${name}|${holder.code}|${step.code}`, step.records ?? []);
        lines.set(`${name}|${step.code}`, step.line ?? null);
      }
    };
    for (const feature of suite.features) {
      take(feature, name);
      for (const task of feature.tasks) {
        take(task, name);
        stepsOf(task);
      }
    }
    for (const entry of suite.hotfixes) {
      take(entry, name);
      stepsOf(entry);
    }
  }
  const recordsOf = (holder, step) => recorded.get(`${holder.req_code}|${holder.code}|${step.code}`) ?? [];
  const propertiesOf = (item) => frontmatters.get(`${item.req_code}|${item.code}`) ?? null;
  const workspace = ctx.workspace;
  const changedOf = (item, data) => (data !== null && data.review === 'confirmed' && data.reviewed_by === 'user' ? drift(documentPathOf(workspace, item)) !== null : false);
  const children = new Map();
  for (const item of listRows(db, 'item')) {
    if (item.deleted_at !== null) continue;
    if (!children.has(item.parent_id)) children.set(item.parent_id, []);
    children.get(item.parent_id).push(item);
  }
  // The entries under a requirement come by their code, whatever sequence number they were registered with.
  for (const group of children.values()) group.sort(compareItems);
  const kids = (id) => children.get(id) ?? [];
  // The files linked to an entry, with their type and their size.
  const filesView = (item) => filesOf(db, root, item.id).map((file) => ({ path: file.path, type: typeOfFile(file.path), size: file.size }));
  // What the tracking holds about an entry: its estimate and the time worked on it, the times that follow its status, the entries it waits for, whether it can be started, the files linked to it, and the usage — the tokens and the time the model calls took — of the entry and of the entries under it, as the time worked is stated for them.
  const usage = usageTotals(db);
  const usageMemo = new Map();
  const usageOf = (item) => {
    if (usageMemo.has(item.id)) return usageMemo.get(item.id);
    // A requirement counts the usage that was attributed to no entry of it as well: it counts for the requirement alone.
    const sum = addTotals(usage.byEntry.get(`${item.req_code}|${item.code}`), ...(item.kind === 'req' ? [usage.byRequirement.get(item.code)] : []), ...kids(item.id).map(usageOf));
    usageMemo.set(item.id, sum);
    return sum;
  };
  // The hours, the time worked and the estimate of an entry are its own and those of the entries under it. The page asks them of every entry, so they are summed once from the leaves up instead of once for every entry over its whole tree; the period of the plan is read once for a requirement.
  const totals = new Map();
  const totalsOf = (item) => {
    if (totals.has(item.id)) return totals.get(item.id);
    const own = hoursOf(db, item);
    const under = kids(item.id).map(totalsOf);
    const sum = (part) => {
      let total = part(own);
      for (const entry of under) {
        const value = part(entry.hours);
        if (value !== null) total = (total ?? 0) + value;
      }
      return total;
    };
    const hours = { agent: { estimate: sum((hours) => hours.agent.estimate), actual: sum((hours) => hours.agent.actual) }, human: { estimate: sum((hours) => hours.human.estimate), actual: sum((hours) => hours.human.actual) } };
    const estimate = item.estimate_agent_hours !== null || item.estimate_human_hours !== null ? (item.estimate_agent_hours ?? 0) + (item.estimate_human_hours ?? 0) : item.estimate_hours !== null && item.estimate_hours !== undefined ? item.estimate_hours : under.reduce((total, entry) => total + entry.estimate, 0);
    const value = { hours, estimate, workedMs: workedMs(db, item) + under.reduce((total, entry) => total + entry.workedMs, 0) };
    totals.set(item.id, value);
    return value;
  };
  const periods = new Map();
  const periodOf = (item) => {
    if (item.planned_start_at !== null || item.planned_end_at !== null) return plannedOf(db, item);
    if (!periods.has(item.req_code)) periods.set(item.req_code, plannedOf(db, item));
    return periods.get(item.req_code);
  };
  const tracking = (item) => {
    const files = filesView(item);
    const waiting = waitingFor(db, item).filter((other) => other.status !== 'done' && other.status !== 'cancelled');
    const open = openSessions(db, item);
    const planned = periodOf(item);
    return {
      estimate: totalsOf(item).estimate,
      worked: totalsOf(item).workedMs / HOUR_MS,
      // The usage of the entry and of the entries under it: the turns, the model calls, the tokens and the time the calls took; the time worked is the other way of counting the hours of an agent.
      usage: usageOf(item),
      startedAt: item.started_at,
      doneAt: item.done_at,
      planned: { start: planned.start, end: planned.end, from: planned.from },
      waiting: waiting.map((other) => other.code),
      ready: WORK_KINDS.includes(item.kind) ? isReady(db, item) : false,
      // The work session that is open began then; the page counts the time from it.
      workStartedAt: open.length === 0 ? null : open.map((session) => session.started_at).sort()[0],
      // The work session that is open — the one that began first when there are several —, with who works, where the session came from, the session it belongs to and what happened to the entry last.
      work: open.length === 0 ? null : workView(db, open[0]),
      files,
      fileCount: files.length,
    };
  };
  // The sub-statuses of the workspace; the word of a status with a sub-status is followed by a middle dot and the text of the sub-status (Plan decisions 92 and 93).
  const vocab = readVocab(paths.settings);
  const statusWordOf = (item) => (item.substatus ? `${wordsOf(item.status, lang)} · ${substatusText(vocab, item.kind, item.status, item.substatus, lang)}` : wordsOf(item.status, lang));
  // What an entry holds under it, summed from the leaves up as the hours are (Plan decision 116): the progress — the tasks under the features and the steps under the tasks, without the entries that were cancelled (Plan decision 122); the steps of a Hotfix entry are no part of it —, the entries directly under it by their status, and when the first task or Hotfix entry under it began. The page reads these where it holds no entry under the one it draws, for the entries under an entry come by a call of their own (`children`).
  const summaries = new Map();
  const summaryOf = (item) => {
    if (summaries.has(item.id)) return summaries.get(item.id);
    const under = kids(item.id);
    const parts = under.map(summaryOf);
    const add = (key) => parts.reduce((sum, part) => sum + part.progress[key], 0);
    const steps = item.kind === 'task' ? under.filter((child) => child.kind === 'step') : [];
    const summary = {
      progress: {
        // An entry that was cancelled is no part of the progress (Plan decision 122): the progress is what was done out of what was not cancelled.
        tasks: (item.kind === 'task' && item.status !== 'cancelled' ? 1 : 0) + add('tasks'),
        tasksDone: (item.kind === 'task' && item.status === 'done' ? 1 : 0) + add('tasksDone'),
        steps: steps.filter((step) => step.status !== 'cancelled').length + add('steps'),
        stepsDone: steps.filter((step) => step.status === 'done').length + add('stepsDone'),
      },
      byStatus: Object.fromEntries(STATUSES.map((status) => [status, under.filter((child) => child.status === status).length])),
      // The duration of a requirement counts from the start of its first task, as the page states it: a feature or a step that began is not looked at.
      firstStartedAt: [WORK_KINDS.includes(item.kind) ? item.started_at : null, ...parts.map((part) => part.firstStartedAt)].filter((at) => at !== null && at !== undefined).sort()[0] ?? null,
    };
    summaries.set(item.id, summary);
    return summary;
  };
  const view = (item) => {
    const data = propertiesOf(item);
    return {
      id: item.id,
      code: item.code,
      status: item.status,
      symbol: symbolOf(item.status),
      word: statusWordOf(item),
      substatus: item.substatus ?? null,
      // The text of the sub-status in every language of the board: the page states the status in its own language.
      substatusTexts: item.substatus ? Object.fromEntries(LANGS.map((code) => [code, substatusText(vocab, item.kind, item.status, item.substatus, code)])) : null,
      // The sub-statuses defined under the status of an entry of this kind: what the page offers in the menu of the row.
      substatuses: substatusOptions(vocab, item.kind, item.status, lang),
      title: titles.get(`${item.path}|${item.code}`) ?? null,
      path: item.path,
      // The document of an entry opens at the entry itself; a step has no document of its own and opens the document of the entry that holds it at its line.
      line: item.kind === 'step' ? lines.get(`${item.req_code}|${item.code}`) ?? null : null,
      // The review as the frontmatter states it — whether it passed, who passed it, when, on what decision, and whether the document changed after the review passed (Plan decision 69) —, who owns the entry and who executes it (Plan decision 70), the two kinds of hours, and the activity as the index and the work sessions state it.
      review: data?.review ?? null,
      reviewedAt: data?.reviewed_at ?? null,
      reviewedBy: data?.reviewed_by ?? null,
      decision: data?.decision ?? null,
      changed: changedOf(item, data),
      owner: data?.owner ?? null,
      assignee: data?.assignee ?? null,
      activity: activityOf(db, item, { running: executing.has(item.id) }),
      hours: totalsOf(item).hours,
      ...tracking(item),
      ...summaryOf(item),
    };
  };
  return { db, kids, view, recordsOf, usage, usageOf, plans, lang, report };
}

/**
 * `GET /api/tree`: the requirements with their features and Hotfix entries,
 * the plan each requirement is in and what it holds under it summed, after
 * the workspace was kept in step; the problems the run found go along. The
 * tasks and the steps are left out — the page takes them under an entry when
 * it opens it (`children`) — unless the call asks for the whole tree with
 * `?full=1` (Plan decision 116).
 */
function tree(ctx, full = false) {
  const { db, kids, view, recordsOf, usage, usageOf, plans, lang, report } = treeSource(ctx);
  const stepsOf = (holder) => kids(holder.id).filter((child) => child.kind === 'step').map((step) => ({ ...view(step), records: recordsOf(holder, step) }));
  const tasksOf = (feature) => kids(feature.id).filter((child) => child.kind === 'task').map((task) => ({ ...view(task), ...(full ? { steps: stepsOf(task) } : {}) }));
  const requirements = kids(null)
    .filter((item) => item.kind === 'req')
    .map((item) => {
      const plan = backlogOf(db, item.id);
      const reserved = isReservation(item);
      const features = kids(item.id)
        .filter((child) => child.kind === 'ft')
        .map((feature) => ({ ...view(feature), ...(full ? { tasks: tasksOf(feature) } : {}) }));
      // The order the user gave the entries at the top of the tree — its features and its Hotfix entries —, as the board states it; an entry it does not name follows them by its code.
      const given = entryOrder(db, item.code) ?? [];
      const rank = (entry) => (given.includes(entry.code) ? given.indexOf(entry.code) : given.length);
      const byOrder = (a, b) => rank(a) - rank(b) || compareCodes(a.code, b.code);
      features.sort(byOrder);
      const hotfixes = kids(item.id)
        .filter((child) => child.kind === 'hotfix')
        .map((entry) => ({ ...view(entry), ...(full ? { steps: stepsOf(entry) } : {}) }))
        .sort(byOrder);
      const stated = view(item);
      return {
        ...stated,
        title: reserved ? null : stated.title,
        reserved,
        slug: reserved ? slugOfReservation(item) : null,
        backlog: plan ? { id: plan.id, name: plan.name, status: plan.status } : null,
        // The Plan of the requirement, which states its status; `null` when there is none.
        plan: plans.get(item.code) ?? null,
        // The entries at the top of the tree in the order the page lists them: the ones the user ordered first, in that order, then the others by their code.
        entryOrder: [...given.filter((code) => features.some((feature) => feature.code === code) || hotfixes.some((entry) => entry.code === code)), ...[...features, ...hotfixes].map((entry) => entry.code).filter((code) => !given.includes(code))],
        features,
        // The Hotfix entries of the requirement with their verification steps.
        hotfixes,
      };
    });
  // The usage of the whole workspace counts what was attributed to no requirement as well.
  return { lang, mode: getMeta(db, 'mode') ?? 'personal', requirements, usage: addTotals(usage.loose, ...requirements.filter((item) => !isReservation(item)).map(usageOf)), ...nextOf(ctx.workspace), problems: problemLines(report, lang), inConflict: hasProblems(report) };
}

/**
 * `GET /api/tree/children?req=<code>&parents=<code>,…` and `…&path=<code or id>`:
 * the entries under the entries of a requirement named by the call — the
 * tasks under a feature, the steps under a task or a Hotfix entry with their
 * records —, stated as the tree states them, for the page that reads the
 * tree down to the features and the Hotfix entries alone and takes what
 * stands under an entry when it opens it (Plan decision 116). `parents`
 * names the entries whose entries are asked for; `path` names one entry and
 * asks for the entries under every entry above it, down to the requirement —
 * the page takes them to show an entry it does not hold yet. A path may be
 * read with no requirement named: the entry is named by its identifier in
 * the index then, and the answer names the requirement it belongs to. An
 * entry that is not there is left out of the answer; a requirement that is
 * not there is refused.
 */
function children(ctx, url) {
  const req = url.searchParams.get('req');
  const path = url.searchParams.get('path');
  if ((req === null || req === '') && (path === null || path === '')) throw badRequest('req is required');
  const { db, kids, view, recordsOf } = treeSource(ctx);
  // The requirement is the one the call names; when the call names a path alone, it is the one the entry of the path belongs to — the entry is named by its identifier in the index then, for a code is unique inside its requirement alone.
  let requirement = req === null || req === '' ? undefined : db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NULL").get(req);
  if (requirement === undefined && path !== null && path !== '') {
    let above = db.prepare('SELECT * FROM item WHERE id = ? AND deleted_at IS NULL').get(path);
    while (above !== undefined && above.kind !== 'req') above = db.prepare('SELECT * FROM item WHERE id = ?').get(above.parent_id);
    requirement = above;
  }
  if (requirement === undefined) throw notFound(`there is no requirement ${req}`);
  const itemOf = (code) => db.prepare('SELECT * FROM item WHERE req_code = ? AND code = ? AND deleted_at IS NULL').get(requirement.code, code);
  // The entries under an entry as the tree states them: a feature holds tasks — without the steps under them —, a task or a Hotfix entry holds steps with their records.
  const under = (parent) => (parent === undefined ? undefined : parent.kind === 'ft' ? kids(parent.id).filter((child) => child.kind === 'task').map((task) => view(task)) : WORK_KINDS.includes(parent.kind) ? kids(parent.id).filter((child) => child.kind === 'step').map((step) => ({ ...view(step), records: recordsOf(parent, step) })) : []);
  const answer = new Map();
  for (const code of (url.searchParams.get('parents') ?? '').split(',').map((code) => code.trim()).filter((code) => code !== '')) {
    const found = under(itemOf(code));
    if (found !== undefined) answer.set(code, found);
  }
  if (path !== null && path !== '') {
    let entry = db.prepare('SELECT * FROM item WHERE req_code = ? AND (code = ? OR id = ?) AND deleted_at IS NULL').get(requirement.code, path, path);
    while (entry !== undefined && entry.parent_id !== null && entry.parent_id !== requirement.id) {
      entry = db.prepare('SELECT * FROM item WHERE id = ?').get(entry.parent_id);
      if (entry === undefined || entry.id === requirement.id) break;
      const found = under(entry);
      if (found !== undefined) answer.set(entry.code, found);
    }
  }
  return { req: requirement.code, children: Object.fromEntries(answer) };
}

/** The entries that can be started now — as the `next` command lists them — and the work sessions that are open, for the page. */
function nextOf(workspace) {
  const { db, root, paths } = workspace;
  const plans = listBacklogs(db);
  return {
    next: readyEntries(db, { plans, titles: titlesOfDocuments(paths, root) }).map((entry) => ({ code: entry.code, title: entry.title, plan: entry.plan?.name ?? null, estimate: entry.estimate, depends: entry.depends.map((other) => other.code) })),
    // A session that is open, with the time it began, the hours since then, who works, where it came from, the session it belongs to and what happened to the entry last; a session open for more than a day is pointed out.
    work: db
      .prepare("SELECT work_log.*, item.code, item.req_code FROM work_log JOIN item ON item.req_code = work_log.req_code AND item.code = work_log.code WHERE work_log.ended_at IS NULL ORDER BY work_log.started_at")
      .all()
      .map((session) => ({ code: session.code, ...workView(db, session) })),
  };
}

/** `GET /api/next`: the entries that can be started now, in the order of the `next` command, after the workspace was kept in step. */
function nextEntries(ctx) {
  keepInStep(ctx);
  return { next: nextOf(ctx.workspace).next };
}

/** `GET /api/work`: the work sessions that are open, after the workspace was kept in step. */
function workSessions(ctx) {
  keepInStep(ctx);
  return { work: nextOf(ctx.workspace).work };
}

/** The sessions of the activity center in its three groups: those that wait in the queue, those that run, and those that ended on the day `day` names. */
function groupsOf(db, day) {
  const all = sessionsOf(db).map((session) => sessionView(db, session));
  return {
    all,
    queued: all.filter((session) => session.status === 'queued'),
    running: all.filter((session) => session.status === 'running'),
    ended: all.filter((session) => session.status === 'ended' && dayOf(session.endedAt) === day),
  };
}

/**
 * `GET /api/sessions[?date=YYYY-MM-DD]`: the sessions of the activity center
 * in three groups — the ones that wait in the queue, the ones that run and
 * the ones that ended on the day `date` names, today by default —, with the
 * count of each group, how many sessions need a person whatever the day, how
 * many sessions run at each stage with the limits they run under, the day
 * the group of the ended ones states, and the days that hold sessions that
 * ended, the latest first. The sessions are read from the store alone: the
 * documents have no part in them.
 */
function sessionsList(ctx, url) {
  const db = ctx.workspace.db;
  const given = url.searchParams.get('date');
  // A day is written YYYY-MM-DD and is a day of the calendar.
  if (given !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(given) || Number.isNaN(new Date(`${given}T00:00:00`).getTime()) || dayOf(new Date(`${given}T00:00:00`)) !== given)) throw badRequest('date is a day, written as YYYY-MM-DD');
  const day = given ?? dayOf(Date.now());
  const { all, queued, running, ended } = groupsOf(db, day);
  const at = (stage) => running.filter((session) => session.stage === stage).length;
  // What the work of a session noted since its last change of stage — the commands an agent that executes ran, the step it is at — stands in memory alone; the page reads it with the sessions. The usage of every turn of a session is read from the store with them.
  const live = ctx.sessions.live?.() ?? new Map();
  const withProgress = (session) => {
    const usage = sessionUsage(db, session.id, session.agentSessionId);
    return { ...session, usage, ...(live.has(session.id) ? { detail: { ...session.detail, ...live.get(session.id) } } : {}) };
  };
  return {
    groups: { queued: queued.map(withProgress), running: running.map(withProgress), ended: ended.map(withProgress) },
    counts: { queued: queued.length, running: running.length, ended: ended.length },
    // What needs a person, whatever the day shown: a session that waits for a confirmation, one that was refused, one whose verification did not pass.
    attention: all.filter((session) => session.attention).length,
    concurrency: { evaluating: at('evaluating'), confirming: at('confirming'), committing: at('committing') + at('verifying'), executing: at('executing') },
    limits: ctx.sessions.limits,
    date: day,
    days: [...new Set(all.filter((session) => session.status === 'ended').map((session) => dayOf(session.endedAt)))].sort().reverse(),
  };
}

/**
 * `POST /api/actions` `{ action, code, note?, reason?, batch?, req? }`: carries
 * a status action out at once — the fast lane, when the entry is one the
 * board can act on without an agent: an entry of the next ones for `start`,
 * one whose entries are all completed for `complete`, any entry for `pause`,
 * `block` and `cancel` —, or starts a session for it, or leads to the session
 * that is there for the entry already — the entry is locked while a session
 * about it waits or runs. `analyze` asks an agent to look at an entry that
 * cannot be started: it is the action `start` handed to an agent, never the
 * fast lane. `analyze-deps` is the proposal action
 * `analyze-dependencies` — an agent reads the document of the feature and
 * proposes dependencies, which a person confirms in the activity center
 * before the server writes them. The answer of the fast lane is `{ direct,
 * session: null, existing: null }` with what the command layer wrote and its
 * verification; otherwise it is the session and `existing`. A request that is
 * not well formed ends with 400, one that names no entry with 404, one that
 * finds the queue full with 409, and one the rules of the command refuse
 * with 409 and nothing changed. `req` names the requirement when a code is
 * held by entries of several requirements.
 */
// How the page names an action is not always how the list of actions names it: `analyze` asks an agent to look at an entry that cannot be started — the action `start` handed to an agent —, `analyze-deps` is the proposal action `analyze-dependencies`, and `align` is the proposal action `align-progress`.
const NAMED_ON_PAGE = { analyze: 'start', 'analyze-deps': 'analyze-dependencies', align: 'align-progress' };

function triggerAction(ctx, body) {
  // The workspace is kept in step first, as before every other write: an entry a document holds since the last read is found.
  keepInStep(ctx);
  const optional = (name) => (body[name] === undefined || body[name] === null ? null : textOf(body, name, { required: false }) ?? null);
  const asked = textOf(body, 'action');
  const action = NAMED_ON_PAGE[asked] ?? asked;
  // The fast lane: the write of the command layer with who brings a direct change about, and the verification of the validation layer.
  const direct = (item, definition) => {
    const writes = definition.direct.writes;
    const written = commitStatus(ctx.workspace, { code: item.code, req: optional('req') ?? undefined, word: writes.status, reason: writes.reason === 'input' ? (optional('reason') ?? optional('note')) ?? undefined : undefined, actor: writes.actor, source: writes.source });
    return { code: item.code, action, status: writes.status, changed: written.changed, line: written.line, verification: written.verification };
  };
  const found = ctx.sessions.trigger({ action, code: textOf(body, 'code'), req: optional('req') ?? undefined, note: optional('note'), reason: optional('reason'), batch: optional('batch'), via: asked === 'analyze' ? 'analyze' : null, direct });
  return found.direct !== undefined && found.session === null ? { direct: found.direct, session: null, existing: null } : found;
}

/**
 * `POST /api/sessions/force` `{ id, reason }`: carries a session that ended
 * as rejected through after all — the person states the reason, which the
 * event of the change records; the same session goes on to the commit and the
 * verification. `POST /api/sessions/drop` `{ id }` leaves it rejected.
 * `POST /api/sessions/complete-upstream` `{ id, batch? }` starts a session of
 * the action `complete` for every entry the entry waits for.
 */
function wayOut(way) {
  return (ctx, body) => {
    const id = textOf(body, 'id');
    // A rule is carried through only with a reason that cites a decision (Plan decision 69); one that does not is a request that is not well formed.
    if (way === 'force') {
      const reason = textOf(body, 'reason');
      if (!citesDecision(reason)) throw badRequest('the reason must cite a decision: DECISION<number>, or #<number> for one ruled before the documents were converted');
      return { session: ctx.sessions.force(id, { reason }) };
    }
    if (way === 'drop') return { session: ctx.sessions.drop(id) };
    return ctx.sessions.completeUpstream(id, { batch: body.batch === undefined || body.batch === null ? null : textOf(body, 'batch') });
  };
}

/** `POST /api/sessions/cancel` `{ id }` or `{ batch }`: cancels one session, or every session that waits or runs in a batch; one that is being committed is left alone and named in `kept`. */
function cancelSessions(ctx, body) {
  const one = body.id !== undefined && body.id !== null;
  const many = body.batch !== undefined && body.batch !== null;
  if (one === many) throw badRequest('name one session with id, or a batch with batch');
  return one ? { session: ctx.sessions.cancel(textOf(body, 'id')) } : ctx.sessions.cancelBatch(textOf(body, 'batch'));
}

/** `POST /api/sessions/confirm` `{ id, decision, items?, reason? }`: answers a session that waits for a person — `execute` has the server carry it out, `drop` ends it as cancelled; `items` names the parts of a proposal the person selected. */
function confirmSession(ctx, body) {
  const items = body.items ?? null;
  if (items !== null && (!Array.isArray(items) || !items.every((item) => Number.isInteger(item) && item >= 0))) throw badRequest('items names the parts of a proposal by their number');
  return { session: ctx.sessions.confirm(textOf(body, 'id'), { decision: textOf(body, 'decision'), items, reason: textOf(body, 'reason', { required: false }) ?? null }) };
}

/**
 * `GET /api/outside`: the entries that are in progress by a work session
 * that came from the command line — started outside the board, by a person at
 * a terminal or by the agent of an IDE —, grouped by the session the work
 * session names; the work sessions that name none form the last group. Each
 * entry states when the work began, who works, what happened to it last and
 * its title. The group is read only and is not counted among the sessions of
 * the activity center.
 */
function outsideEntries(ctx) {
  const { db, root, paths } = ctx.workspace;
  const titles = titlesOfDocuments(paths, root);
  const sessions = db
    // Every work session that is open came from the command line; the entry it belongs to is in the index by its codes.
    .prepare("SELECT work_log.*, item.code, item.req_code, item.kind, item.path, item.status FROM work_log JOIN item ON item.req_code = work_log.req_code AND item.code = work_log.code WHERE work_log.ended_at IS NULL AND work_log.source = 'cli' AND item.status = 'doing' AND item.deleted_at IS NULL ORDER BY work_log.started_at, work_log.rowid")
    .all();
  const groups = new Map();
  for (const session of sessions) {
    if (!groups.has(session.session_id)) groups.set(session.session_id, { sessionId: session.session_id, entries: [] });
    groups.get(session.session_id).entries.push({ code: session.code, kind: session.kind, title: titles.get(`${session.path}|${session.code}`) ?? null, ...workView(db, session) });
  }
  const ordered = [...groups.values()];
  return { groups: [...ordered.filter((group) => group.sessionId !== null), ...ordered.filter((group) => group.sessionId === null)], count: sessions.length };
}

/**
 * `GET /api/handover?code=<code>`: the handover of an entry — the whole
 * prompt a person gives to their own agent to work on the entry, in the
 * working language of the workspace —, with the code, the title and the
 * document of the entry. Nothing is written: the command of the claim is
 * part of the text, and the agent of the person runs it.
 */
function handover(ctx, url) {
  const { db, root, paths, lang } = ctx.workspace;
  const code = url.searchParams.get('code');
  const req = url.searchParams.get('req') ?? undefined;
  if (typeof code !== 'string' || code === '') throw badRequest('code names the entry to hand over');
  keepInStep(ctx);
  let item;
  try {
    item = resolveEntry(db, code, { req });
  } catch (error) {
    if (error.exitCode === 2) throw badRequest(error.message);
    throw notFound(error.message);
  }
  const title = titlesOfDocuments(paths, root).get(`${item.path}|${item.code}`) ?? null;
  const { own, overview } = documentsOf(db, root, item);
  // A step is claimed itself: a step takes the five statuses as every entry does (Plan decision 92). A task is handed over with the overview of its feature, which is read first.
  const claim = item.code;
  return { code: item.code, title, path: own, overview, text: handoverOf(lang, { code: item.code, title, path: own, overview, claim }) };
}

/**
 * `GET /api/properties?code=<code>`: what the document of an entry states
 * about it — its frontmatter — and what is worked out when it is read: the
 * status, the review with who confirmed it and the decision it rests on,
 * whether it was changed after its review passed, the estimates and the
 * actual hours of the agent and of a person (the entry's own, and with the
 * entries under it for a feature or a requirement), the entries it depends
 * on, the planned period, the environment information, and how many entries
 * under it are done out of how many.
 */
function properties(ctx, url) {
  const { db, root, paths, lang } = ctx.workspace;
  const code = url.searchParams.get('code');
  if (typeof code !== 'string' || code === '') throw badRequest('code names the entry');
  keepInStep(ctx);
  let item;
  try {
    item = resolveEntry(db, code, { req: url.searchParams.get('req') ?? undefined });
  } catch (error) {
    throw notFound(error.message);
  }
  const data = frontmatterOf(ctx.workspace, item);
  const file = item.kind === 'req' ? planPathOf(root, item) : item.path;
  const changed = data.review === 'confirmed' && data.reviewed_by === 'user' ? drift(documentPathOf(ctx.workspace, item)) !== null : false;
  const kids = db.prepare('SELECT * FROM item WHERE parent_id = ?').all(item.id);
  const reviewTexts = { 'zh-CN': { draft: '草稿', pending: '待评审', confirmed: '已确认' }, 'en-US': { draft: 'Draft', pending: 'Pending review', confirmed: 'Confirmed' } }[lang] ?? {};
  return {
    code: item.code,
    kind: item.kind,
    path: file,
    frontmatter: data,
    status: item.status,
    // The status with its word in the working language — a Hotfix entry states its status with its own words.
    statusText: `${symbolOf(item.status)} ${item.substatus ? `${wordsOf(item.status, lang)} · ${substatusText(readVocab(paths.settings), item.kind, item.status, item.substatus, lang)}` : wordsOf(item.status, lang)}`,
    substatus: item.substatus ?? null,
    review: data.review ?? null,
    reviewText: reviewTexts[data.review] ?? data.review ?? null,
    reviewedAt: data.reviewed_at ?? null,
    reviewedBy: data.reviewed_by ?? null,
    decision: data.decision ?? null,
    changed,
    reviewNote: data.review_note ?? null,
    owner: data.owner ?? null,
    assignee: data.assignee ?? null,
    summary: data.summary ?? null,
    depends: db.prepare("SELECT item.code FROM link JOIN item ON item.id = link.to_id WHERE link.from_id = ? AND link.type = 'depends_on'").all(item.id).map((row) => row.code),
    relatesTo: db.prepare("SELECT item.code FROM link JOIN item ON item.id = link.to_id WHERE link.from_id = ? AND link.type = 'relates_to'").all(item.id).map((row) => row.code),
    planned: plannedOf(db, item),
    environment: { baseline: data.baseline ?? null, branch: data.branch ?? null, env: data.env ?? null, env_min: data.env_min ?? null, env_checked_on: data.env_checked_on ?? null, ports: data.ports ?? null, test_data: data.test_data ?? null, external: data.external ?? null, production: data.production ?? null },
    hours: hoursTotalOf(db, item),
    children: { total: kids.length, done: kids.filter((kid) => kid.status === 'done').length },
  };
}

/** The requirement a call names, after the workspace was kept in step; one that is not registered cannot be addressed. */
function requirementOf(ctx, req) {
  if (kindOfCode(req) !== 'req') throw badRequest('req must be the code of a requirement, for example REQ001');
  keepInStep(ctx);
  const requirement = requirementByCode(ctx.workspace.db, req);
  if (!requirement) throw notFound(`${req} is not registered in the tracking store`);
  return requirement;
}

/**
 * `POST /api/status` `{ code, status, req?, reason?, force? }`: changes the
 * status of a feature, a task, a step or a Hotfix entry through the command
 * layer — `setStatusOf`, the function the command line `status` calls — with
 * the person on the page as the one who brings the change about and the page
 * as where it comes from; the document is written by the command layer, the
 * baseline of the document follows, and the lock of the workspace and the
 * rules of the command hold. What a rule refuses ends with 409 — the message
 * is in the working language and names the rule — and nothing changes, unless
 * `force` comes with a `reason`; blocking needs a `reason` as well, and a
 * reason is recorded with the event. What was written is verified — the four
 * checks of the validation layer — and the result comes with the answer. A
 * status a document was changed to by hand was taken over by the run of
 * `sync` that precedes the write, as before every write.
 */
function setStatus(ctx, body) {
  const { db, lang } = ctx.workspace;
  keepInStep(ctx);
  const req = textOf(body, 'req', { required: false }) ?? undefined;
  const code = textOf(body, 'code');
  // An empty status takes the sub-status of the entry away: the status of the entry is written again without a sub-status.
  const asked = textOf(body, 'status', { required: false });
  // A status is named — a status word, a sub-status, or an empty text that takes the sub-status away; a call without it is not well formed.
  if (asked === undefined) throw badRequest('status is todo, doing, done, blocked or cancelled, or a sub-status of the entry');
  const kind = kindOfCode(code);
  if (!kind) throw badRequest('code must be the code of a feature, a task, a step or a Hotfix entry, for example TASK1.1 or HOTFIX1');
  if (req !== undefined) requirementOf(ctx, req);
  let item;
  try {
    item = resolveEntry(db, code, { req });
  } catch (error) {
    if (error.exitCode === 2) throw badRequest(error.message);
    throw notFound(error.message);
  }
  // An empty status takes the sub-status of the entry away: the status of the entry is written again without a sub-status.
  // Nothing to take away: an entry without a sub-status is left as it is.
  if (asked === '' && item.substatus === null) return { code, status: item.status, changed: false, line: null, path: item.path, verification: undefined };
  const status = asked === '' ? item.status : asked;
  // A status word, or a sub-status of the entries of the kind (Plan decisions 92 and 93); any other word is refused. A requirement takes a status like every entry.
  if (statusNamed(status, lang, { vocab: readVocab(ctx.workspace.paths.settings), kind }) === undefined) throw badRequest('status is todo, doing, done, blocked or cancelled, or a sub-status of the entry');
  const reason = textOf(body, 'reason', { required: false }) ?? undefined;
  const force = body.force === true;
  if (force && (reason === undefined || reason.trim() === '')) throw badRequest('force takes a reason');
  if (status === 'blocked' && (reason === undefined || reason.trim() === '')) throw badRequest('a reason is required to block an entry');
  const written = commitStatus(ctx.workspace, { code, req, word: status, force, reason });
  return { code, status, changed: written.changed, line: written.line, path: item.path, verification: written.verification };
}

// The plan as the interface states it.
const planOf = (plan) => ({ id: plan.id, name: plan.name, description: plan.description, startsOn: plan.starts_on, endsOn: plan.ends_on, status: plan.status });

/** The changes to a plan that the body of a call names: a field the call does not name stays as it is; a field it names is checked. */
function planChanges(body, plan) {
  const changes = {};
  if (body.name !== undefined) changes.name = checkedName(textOf(body, 'name'));
  if (body.description !== undefined) changes.description = textOf(body, 'description', { required: false }) ?? '';
  if (body.startsOn !== undefined || body.endsOn !== undefined) {
    changes.startsOn = body.startsOn === undefined ? plan.starts_on : body.startsOn ?? null;
    changes.endsOn = body.endsOn === undefined ? plan.ends_on : body.endsOn ?? null;
  }
  if (body.status !== undefined) changes.status = textOf(body, 'status');
  return changes;
}

/** `POST /api/backlogs` `{ name, description?, startsOn?, endsOn?, status? }`: creates a plan and exports the ledger. */
function createPlan(ctx, body) {
  const { db, lang } = ctx.workspace;
  const name = checkedName(textOf(body, 'name'));
  const description = textOf(body, 'description', { required: false }) ?? '';
  const startsOn = textOf(body, 'startsOn', { required: false }) ?? null;
  const endsOn = textOf(body, 'endsOn', { required: false }) ?? null;
  const status = textOf(body, 'status', { required: false }) ?? 'planning';
  // The same operation the command line `plan create` carries out.
  const backlog = createPlanOn(ctx.workspace, { name, description, startsOn, endsOn, status });
  const report = keepInStep(ctx);
  return { backlog: planOf(backlog), problems: problemLines(report, lang) };
}

/** `POST /api/backlog` `{ id, name?, description?, startsOn?, endsOn?, status? }`: changes a plan — its name, its description, its period or its status — and exports the ledger. */
function changePlan(ctx, body) {
  const { db, lang } = ctx.workspace;
  const id = textOf(body, 'id');
  const plan = getRow(db, 'backlog', id);
  if (plan === undefined || plan.deleted_at !== null) throw notFound(`there is no plan with the identifier ${id}`);
  const backlog = updatePlanOn(ctx.workspace, id, planChanges(body, plan));
  const report = keepInStep(ctx);
  return { backlog: planOf(backlog), problems: problemLines(report, lang) };
}

/** `POST /api/backlog/delete` `{ id }`: removes a plan; the requirements it held are not scheduled from then on. The ledger is exported. */
function deletePlan(ctx, body) {
  const { db, lang } = ctx.workspace;
  const id = textOf(body, 'id');
  const plan = getRow(db, 'backlog', id);
  if (plan === undefined || plan.deleted_at !== null) throw notFound(`there is no plan with the identifier ${id}`);
  const requirements = removePlanOn(ctx.workspace, id);
  const report = keepInStep(ctx);
  return { removed: { id: plan.id, name: plan.name }, requirements, problems: problemLines(report, lang) };
}

/** `POST /api/workspace` `{ name, description }`: changes the name and the description of the workspace in its settings. */
function changeWorkspace(ctx, body) {
  return { workspace: updateWorkspace(ctx.workspace, { name: textOf(body, 'name'), description: textOf(body, 'description', { required: false }) ?? '' }) };
}

/** `POST /api/assign` `{ req, backlog }`: puts a requirement into the plan `backlog` names by its identifier, or — with `null` — takes it out of the plan it is in; the ledger is exported. */
function assign(ctx, body) {
  const { db, lang } = ctx.workspace;
  const req = textOf(body, 'req');
  const backlogId = body.backlog ?? null;
  if (backlogId !== null && typeof backlogId !== 'string') throw badRequest('backlog is the identifier of a plan, or null to leave every plan');
  const requirement = requirementOf(ctx, req);
  const plan = assignRequirement(ctx.workspace, { itemId: requirement.id, backlogId });
  const report = keepInStep(ctx);
  return { req, backlog: plan ? { id: plan.id, name: plan.name } : null, problems: problemLines(report, lang) };
}

/** `POST /api/order` `{ reqs }`: sets the order of the requirements — the priority of the moment — to the order the codes name, in the tracking store; the ledger is exported. */
function order(ctx, body) {
  const { db, lang } = ctx.workspace;
  const reqs = body.reqs;
  if (!Array.isArray(reqs) || !reqs.every((code) => typeof code === 'string')) throw badRequest('reqs must be the codes of the requirements, in their order');
  keepInStep(ctx);
  const result = orderRequirementsOn(ctx.workspace, reqs);
  const report = keepInStep(ctx);
  return { order: result, problems: problemLines(report, lang) };
}

/** `POST /api/plan-order` `{ status, ids }`: sets the order of the plans of the status `status` — planning, active or closed — to the order the identifiers name, as the user dragged them on the board (Plan decision 111); the ledger is exported. */
function planOrderWrite(ctx, body) {
  const { lang } = ctx.workspace;
  const status = textOf(body, 'status');
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw badRequest('ids must be the identifiers of the plans of the status, in their order');
  keepInStep(ctx);
  const order = orderPlansOn(ctx.workspace, status, ids);
  const report = keepInStep(ctx);
  return { order, problems: problemLines(report, lang) };
}

/** `POST /api/entry-order` `{ req, entries }`: sets the order of the entries at the top of the tree of the requirement `req` — its features and its Hotfix entries — to the order the codes name, as the priority of the moment on this workspace; the ledger is exported. */
function entryOrderWrite(ctx, body) {
  const { lang } = ctx.workspace;
  const req = textOf(body, 'req');
  keepInStep(ctx);
  const order = orderEntriesOn(ctx.workspace, req, body.entries);
  const report = keepInStep(ctx);
  return { order, problems: problemLines(report, lang) };
}

/** `POST /api/requirements` `{ slug, title }`: creates a requirement with its documents as `req create` does; the ledger is exported. */
function createReq(ctx, body) {
  const { root, lang } = ctx.workspace;
  const slug = checkedSlug(textOf(body, 'slug'));
  const title = checkedTitle(textOf(body, 'title'));
  keepInStep(ctx);
  const created = createRequirement(ctx.workspace, { slug, title });
  const report = keepInStep(ctx);
  return { code: created.code, path: storePath(root, created.dir), reservation: created.reservation, problems: problemLines(report, lang) };
}

/**
 * `POST /api/open` `{ req, code? }` or `{ path }`: opens a document of the
 * requirement suites with the application the system opens files of its
 * kind with — the Plan of a requirement, the feature document of a
 * feature, a task or a step, or any file of the suites by its path: an
 * evidence, a report or a picture.
 */
async function openDocument(ctx, body) {
  const { db, root, paths } = ctx.workspace;
  let relative;
  if (body.path !== undefined) {
    // Only a file inside the requirement suites is opened, whatever the call says.
    relative = documentFile(ctx, new URL(`http://board.internal/?path=${encodeURIComponent(textOf(body, 'path'))}`)).relative;
  } else {
    const req = textOf(body, 'req');
    const code = textOf(body, 'code', { required: false });
    if (code !== undefined && !kindOfCode(code)) throw badRequest('code must be a code, for example FT01 or TASK1.1');
    const requirement = requirementOf(ctx, req);
    if (isReservation(requirement)) throw notFound(`${req} is reserved and has no documents yet`);
    if (code === undefined) {
      const plan = planPathOf(root, requirement);
      if (plan === null) throw notFound(`${req} has no Plan`);
      relative = plan;
    } else {
      const item = childOf(db, req, code);
      if (!item) throw notFound(`there is no entry ${code} in ${req}`);
      relative = item.kind === 'req' ? planPathOf(root, item) ?? requirement.path : item.path;
    }
  }
  // Only a document of the requirement suites is opened, whatever the store says.
  const file = join(root, relative);
  if (!file.startsWith(`${paths.backlogs}${sep}`) || !existsSync(file)) throw notFound(`the document is missing: ${relative}`);
  return { path: relative, opened: await ctx.openDocument(file) };
}

/**
 * A file of the requirement suites that `path` names relative to the root of
 * the workspace: its absolute path and its path as the store writes it. Only
 * a file inside `backlogs/` is served — a path that climbs out, a file of
 * another kind of place or a file that is not there is refused.
 */
function documentFile(ctx, url) {
  const { root, paths } = ctx.workspace;
  const relative = url.searchParams.get('path');
  if (typeof relative !== 'string' || relative === '' || relative.includes('..') || isAbsolute(relative)) throw badRequest('path must name a file of the requirement suites');
  const file = join(root, relative);
  if (!file.startsWith(`${paths.backlogs}${sep}`)) throw badRequest('path must name a file of the requirement suites');
  if (!existsSync(file) || !statSync(file).isFile()) throw notFound(`there is no file at ${relative}`);
  return { file, relative: storePath(root, file) };
}

/** A file of the requirement suites, with what is known of the file itself. */
function fileOf(ctx, url) {
  const { file, relative } = documentFile(ctx, url);
  return { file, relative, stats: statSync(file) };
}

/**
 * `GET /api/doc?path=<path>`: a file of the requirement suites as the
 * page shows it. A Markdown document comes as its text; a text comes as
 * its text, cut off beyond 256 KB or 2000 lines — the answer then says so
 * and states the whole number of lines —; an image, a PDF or a file of
 * another kind is only named: the page fetches an image from
 * `/api/doc-image`, and a PDF is read as the file itself. A Git LFS
 * pointer whose object was not downloaded is said to be one. HTML is a
 * text: the page never renders it.
 */
function documentOf(ctx, url) {
  // A call that names an entry opens the document of the entry; one that names a path opens the file.
  const code = url.searchParams.get('code');
  if (typeof code === 'string' && code !== '') {
    const { db, root } = ctx.workspace;
    keepInStep(ctx);
    let item;
    try {
      item = resolveEntry(db, code, { req: url.searchParams.get('req') ?? undefined });
    } catch (error) {
      throw notFound(error.message);
    }
    const own = item.kind === 'req' ? planPathOf(root, item) : item.path;
    if (own === null) throw notFound(`${code} has no document`);
    const opened = new URL(url);
    opened.searchParams.delete('code');
    opened.searchParams.set('path', own);
    return documentOf(ctx, opened);
  }
  const { file, relative, stats } = fileOf(ctx, url);
  const kind = kindOf(relative);
  if (isLfsPointer(file)) return { path: relative, kind: 'lfs', size: stats.size };
  if (kind !== 'markdown' && kind !== 'text') return { path: relative, kind, size: stats.size };
  let bytes = readFileSync(file);
  const whole = bytes.toString('utf8');
  const total = whole.split(/\r?\n/).length;
  const truncated = bytes.length > TEXT_LIMIT_BYTES || total > TEXT_LIMIT_LINES;
  if (bytes.length > TEXT_LIMIT_BYTES) bytes = bytes.subarray(0, TEXT_LIMIT_BYTES);
  let text = bytes.toString('utf8');
  const lines = text.split(/\r?\n/);
  if (lines.length > TEXT_LIMIT_LINES) text = lines.slice(0, TEXT_LIMIT_LINES).join('\n');
  return { path: relative, kind, text, truncated, lines: truncated ? lines.slice(0, TEXT_LIMIT_LINES).length : total, total, size: stats.size };
}

/** A directory of the requirement suites that a call names — the directory of the requirement suites itself when none is named —, with its absolute path and its path as the store writes it; only a directory inside `backlogs/` is listed. */
function directoryOf(ctx, url) {
  const { root, paths } = ctx.workspace;
  const given = url.searchParams.get('path') ?? storePath(root, paths.backlogs);
  if (typeof given !== 'string' || given === '' || given.includes('..') || isAbsolute(given)) throw badRequest('path must name a directory of the requirement suites');
  const dir = join(root, given);
  if (dir !== paths.backlogs && !dir.startsWith(`${paths.backlogs}${sep}`)) throw badRequest('path must name a directory of the requirement suites');
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw notFound(`there is no directory at ${given}`);
  return { dir, relative: storePath(root, dir) };
}

/**
 * `GET /api/files?path=<path>`: the files and the directories a
 * directory of the requirement suites holds, without the ones whose name
 * starts with a dot — each with its kind, its type and its size. The files
 * of the directory come first, then its directories, each by the code
 * points of its name.
 */
function filesIn(ctx, url) {
  const { dir, relative } = directoryOf(ctx, url);
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .map((entry) => {
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) return { name: entry.name, path, directory: true };
      if (!entry.isFile()) return null;
      return { name: entry.name, path, directory: false, kind: kindOf(path), type: typeOfFile(path), size: statSync(join(dir, entry.name)).size };
    })
    .filter(Boolean);
  const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return { path: relative, entries: [...entries.filter((entry) => !entry.directory).sort(byName), ...entries.filter((entry) => entry.directory).sort(byName)] };
}

/** A PDF is sent as the file itself, for the page to show it in its own viewer; a pointer whose object was not downloaded is not a PDF. */
function sendPdf(ctx, res, url) {
  const { file, relative } = fileOf(ctx, url);
  if (kindOf(relative) !== 'pdf' || isLfsPointer(file)) throw notFound(`the file at ${relative} is not a PDF that was downloaded`);
  send(res, 200, readFileSync(file), { 'content-type': 'application/pdf' });
}

/** `GET /api/doc-image?path=<path>`: an image a document refers to, with its type; the page fetches it and shows it from a local address. */
function sendImage(ctx, res, url) {
  const { file, relative } = documentFile(ctx, url);
  const type = IMAGE_TYPES[extname(relative).toLowerCase()];
  if (!type) throw notFound(`the file at ${relative} is not an image`);
  send(res, 200, readFileSync(file), { 'content-type': type });
}

/** Answers a call of the interface: the reads, then the writes with the body of the request. */
async function route(ctx, req, url) {
  const key = `${req.method} ${url.pathname}`;
  if (key === 'GET /api/tree') return tree(ctx, url.searchParams.get('full') === '1');
  // The entries under the entries of a requirement, taken by the page as it opens them (Plan decision 116).
  if (key === 'GET /api/tree/children') return children(ctx, url);
  // The plans as the interface states them everywhere, each with the codes of the requirements it holds.
  if (key === 'GET /api/backlogs') return { backlogs: listBacklogs(ctx.workspace.db).map((plan) => ({ ...planOf(plan), items: plan.items })) };
  // The agent command line with its settings and whether it is there — the check made when the board started, or the failure of a handshake since.
  if (key === 'GET /api/settings') return { lang: ctx.workspace.lang, mode: getMeta(ctx.workspace.db, 'mode') ?? 'personal', workspace: workspaceOf(ctx.workspace), version: skillVersion(), agent: ctx.agent };
  if (key === 'GET /api/doc') return documentOf(ctx, url);
  if (key === 'GET /api/properties') return properties(ctx, url);
  if (key === 'GET /api/files') return filesIn(ctx, url);
  if (key === 'GET /api/next') return nextEntries(ctx);
  if (key === 'GET /api/work') return workSessions(ctx);
  // The activity center: the sessions of the board, and the entries that are in progress from outside the board.
  if (key === 'GET /api/sessions') return sessionsList(ctx, url);
  if (key === 'GET /api/outside') return outsideEntries(ctx);
  if (key === 'GET /api/handover') return handover(ctx, url);
  const writes = {
    'POST /api/status': setStatus,
    'POST /api/actions': triggerAction,
    'POST /api/sessions/cancel': cancelSessions,
    'POST /api/sessions/confirm': confirmSession,
    'POST /api/sessions/force': wayOut('force'),
    'POST /api/sessions/drop': wayOut('drop'),
    'POST /api/sessions/complete-upstream': wayOut('complete-upstream'),
    'POST /api/backlogs': createPlan,
    'POST /api/backlog': changePlan,
    'POST /api/backlog/delete': deletePlan,
    'POST /api/workspace': changeWorkspace,
    'POST /api/assign': assign,
    'POST /api/order': order,
    'POST /api/entry-order': entryOrderWrite,
    'POST /api/plan-order': planOrderWrite,
    'POST /api/requirements': createReq,
    'POST /api/open': openDocument,
  };
  if (!(key in writes)) throw notFound('there is no such call of the interface');
  return writes[key](ctx, parseJson(await readBody(req)));
}

// ---- The channel that tells the page of a change of the workspace

/** One message of the channel, in the form of server-sent events; `false` when the connection is gone. */
function writeEvent(res, name, data) {
  if (res.writableEnded || res.destroyed) return false;
  return res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
}

/**
 * `GET /api/events`: the channel through which the service tells the page
 * that the files of the workspace changed, or that a session of the board
 * changed. It is a connection that stays open and carries messages one way —
 * from the service to the page — in the form of server-sent events. The page
 * reads it with `fetch`. The first message says that the channel is open,
 * with how many changes of each kind came so far; a comment follows now and
 * then, so that a connection that died is noticed.
 */
function openEvents(ctx, res) {
  const stream = { res };
  ctx.streams.add(stream);
  res.on('close', () => ctx.streams.delete(stream));
  res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'text/event-stream; charset=utf-8', 'x-accel-buffering': 'no' });
  writeEvent(res, 'ready', { changes: ctx.changes, sessions: ctx.sessionChanges, activities: ctx.activities });
  // The page that opens its channel learns the activity as it is now.
  const activity = activitiesOf(ctx);
  if (activity.length > 0 && JSON.stringify(activity) !== JSON.stringify(ctx.activity)) {
    ctx.activity = activity;
    ctx.activities += 1;
    writeEvent(res, 'activity', { activities: ctx.activities, entries: activity });
  }
}

/** Tells every open channel that the files of the workspace changed; a channel that cannot be written to any more is dropped. */
function notify(ctx) {
  ctx.changes += 1;
  for (const stream of ctx.streams) {
    if (!writeEvent(stream.res, 'change', { changes: ctx.changes })) ctx.streams.delete(stream);
  }
  notifyActivity(ctx);
}

/** Tells every open channel that a session of the board changed — its stage or its end —; the page reads the sessions anew. A channel that cannot be written to any more is dropped. */
function notifySession(ctx, session) {
  ctx.sessionChanges += 1;
  for (const stream of ctx.streams) {
    if (!writeEvent(stream.res, 'session', { sessions: ctx.sessionChanges, id: session.id, status: session.status, stage: session.stage })) ctx.streams.delete(stream);
  }
  notifyActivity(ctx);
}

/**
 * The activity of every entry that is in progress by a work session — or that
 * a session of the board executes now —, by its code: what the page shows as
 * the four states of an entry in progress (Plan decision 64 ①). An entry
 * with no open work session is idle and is not listed: the page shows it by
 * its status alone.
 */
function activitiesOf(ctx) {
  const { db } = ctx.workspace;
  const executing = new Set(db.prepare("SELECT item_id FROM session WHERE status = 'running' AND stage = 'executing'").all().map((row) => row.item_id));
  const items = new Map();
  for (const row of db.prepare("SELECT item.* FROM work_log JOIN item ON item.req_code = work_log.req_code AND item.code = work_log.code WHERE work_log.ended_at IS NULL AND item.deleted_at IS NULL").all()) items.set(row.id, row);
  for (const id of executing) {
    const item = db.prepare('SELECT * FROM item WHERE id = ?').get(id);
    if (item !== undefined && item.deleted_at === null) items.set(id, item);
  }
  return [...items.values()].sort((one, other) => compareCodes(one.code, other.code)).map((item) => ({ code: item.code, ...activityOf(db, item, { running: executing.has(item.id) }) }));
}

/**
 * Tells every open channel that the activity of the entries changed — a work
 * session opened, was touched or ended, or a session of the board began or
 * ended executing an entry —; the page updates the entry tree at once and
 * needs no polling. Nothing is told when the activity is what it was.
 */
function notifyActivity(ctx) {
  const now = activitiesOf(ctx);
  // Nothing in progress is what the page starts from: it is not told until something was.
  if (now.length === 0 && ctx.activity === null) return;
  if (JSON.stringify(now) === JSON.stringify(ctx.activity)) return;
  ctx.activity = now;
  ctx.activities += 1;
  for (const stream of ctx.streams) {
    if (!writeEvent(stream.res, 'activity', { activities: ctx.activities, entries: now })) ctx.streams.delete(stream);
  }
}

/**
 * Whether a path is a route of the pages of the board, where the board serves
 * its page: the activity center — `/activity`, with or without a slash at the
 * end, its filters in the parameters of the address —; the list page of a
 * requirement — `/requirements/REQnnn`, with or without a slash at the end —;
 * or the page of an entry of a requirement — a feature, a task or a Hotfix
 * entry, as `/requirements/REQnnn/TASKn.n`; a step has no page of its own.
 * The page opens what the route names. Only codes of these kinds make such a
 * route; other paths lead nowhere.
 */
function pageRoute(pathname) {
  if (pathname === '/activity' || pathname === '/activity/') return true;
  const match = /^\/requirements\/([^/]+)(?:\/([^/]+))?\/?$/.exec(pathname);
  return match !== null && kindOfCode(match[1]) === 'req' && (match[2] === undefined || ['ft', 'task', 'hotfix'].includes(kindOfCode(match[2])));
}

/**
 * Answers one request: the page and the interface alike, and nothing to any
 * address but this machine. The interface has no access token. What keeps a
 * page of another site out: the service listens on this machine only; it
 * answers a request only under a name of this machine — a page that reaches
 * it under the name of another site, as after the rebinding of its address,
 * is refused —; it takes a write only from the page of the board, as the
 * `Origin` of the request states; and it names no origin that may read an
 * answer, so a page of another site cannot read one.
 */
async function handle(ctx, req, res) {
  try {
    let url;
    try {
      url = new URL(req.url, 'http://board.internal');
    } catch {
      throw badRequest('the request has no address the service can read');
    }
    // The host names this machine: a page that reached the service under another name is refused.
    if (typeof req.headers.host !== 'string' || !ctx.hosts.has(req.headers.host.toLowerCase())) throw new HttpError(403, 'the board is not served at this address');
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      // A write comes from a page of the board, never from another site.
      if (req.method !== 'GET') {
        const origin = req.headers.origin;
        if (origin !== undefined && !ctx.origins.has(origin)) throw new HttpError(403, 'the call does not come from the board');
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        openEvents(ctx, res);
        return;
      }
      if (url.pathname === '/api/doc-image') {
        sendImage(ctx, res, url);
        return;
      }
      // A PDF is read as the file itself, for the page to show it.
      if (url.pathname === '/api/doc' && /\.pdf$/i.test(url.searchParams.get('path') ?? '')) {
        sendPdf(ctx, res, url);
        return;
      }
      sendJson(res, 200, await route(ctx, req, url));
      return;
    }
    // The board has no icon; an empty answer keeps the browser from reporting a missing file.
    if (url.pathname === '/favicon.ico') {
      send(res, 204, '');
      return;
    }
    // The page of a requirement, and the page of an entry of a requirement, is the page of the board itself, at the route of that page: the page opens what the route names there, so that a refresh stays on the page.
    const page = PAGES.get(url.pathname) ?? (pageRoute(url.pathname) ? PAGES.get('/') : undefined);
    if (!page || req.method !== 'GET') throw notFound('there is nothing at this address');
    const file = new URL(page[0], PAGE_DIR);
    if (!existsSync(file)) throw notFound('the page of the board is not installed');
    send(res, 200, readFileSync(file), { 'content-type': page[1] });
  } catch (error) {
    const { status, message } = failure(error);
    if (status === 500) process.stderr.write(`asdm-backlogs: board: ${message}\n`);
    sendJson(res, status, { error: message });
  }
}

/** How a document is opened on a system: the application that opens files of its kind; `false` when the system has no such command or it did not start. */
function openWithSystem(file) {
  const openers = { darwin: ['open', [file]], win32: ['rundll32', ['url.dll,FileProtocolHandler', file]], linux: ['xdg-open', [file]] };
  const opener = openers[process.platform];
  return new Promise((resolve) => {
    if (!opener) {
      resolve(false);
      return;
    }
    let settled = false;
    const settle = (opened) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(opened);
    };
    const child = spawn(opener[0], opener[1], { stdio: 'ignore' });
    // A command that starts and does not end at once did its work: some openers wait for the application.
    const timer = setTimeout(() => settle(true), 3000);
    child.once('error', () => settle(false));
    child.once('exit', (code) => settle(code === 0));
  });
}

/** The service around an open workspace: the addresses it answers at are set once it listens, and the channels of the pages that are open are kept until they close. The agent command line is checked when the service starts — `agentCheck` is the check, the one of the board by default —; `agentChecked` is settled once the check ended. The sessions the board starts are made with the work of the status actions — an agent assesses, the command layer writes and the validation layer verifies; `sessionHooks` lets a test put its own in the place of any of them —, and every change of a session is told to the pages. */
function createBoard(workspace, { openDocument, agentCheck = checkAgent, sessionHooks = {} }) {
  const settings = agentSettings(workspace);
  const ctx = { workspace, openDocument, hosts: new Set(), origins: new Set(), streams: new Set(), changes: 0, sessionChanges: 0, activities: 0, activity: null, agent: { ...settings, available: null, version: null, reason: 'checking', detail: null } };
  // The sessions of the board: their work is that of the status actions — an agent assesses, the command layer writes, the validation layer verifies — unless a test puts its own in its place; every change of one is told to the pages that are open.
  // The usage of every turn is read from the record of the conversation and written to the usage table; a turn whose usage cannot be read is skipped and noted.
  const usage = usageReader(workspace);
  ctx.sessions = createSessions(workspace, { ...statusWork(workspace, { usage }), ...executionWork(workspace, { usage }), ...sessionHooks, onChange: (session) => notifySession(ctx, session), onProgress: (session) => notifySession(ctx, session) });
  // Whether the command line is there is told to the interface once it is known; the board listens meanwhile. The promise settles with that state, so that the command `board` can state it too.
  const agentChecked = Promise.resolve()
    .then(() => agentCheck(settings))
    .then(
      (result) => (ctx.agent = { ...settings, ...result }),
      (error) => (ctx.agent = { ...settings, available: false, version: null, reason: 'command', detail: error.message }),
    );
  return {
    agentChecked,
    /** The sessions of the board — what `POST /api/actions` starts and the page reads with `GET /api/sessions`. */
    sessions: ctx.sessions,
    /** States that the agent command line is not available after its handshake failed: perhaps nobody is logged in — the error is the one the command line gave. */
    agentUnavailable(error) {
      ctx.agent = { ...agentSettings(ctx.workspace), ...unavailableByHandshake(error) };
    },
    /** The host headers and the origins the service answers to: this machine under its three names, at the port it listens on. */
    setPort(port) {
      ctx.hosts = new Set(['localhost', '127.0.0.1', '[::1]'].map((name) => `${name}:${port}`));
      ctx.origins = new Set(['localhost', '127.0.0.1', '[::1]'].map((name) => `http://${name}:${port}`));
    },
    handle: (req, res) => handle(ctx, req, res),
    /** Tells the pages that are open of a change of the files of the workspace. */
    notify: () => {
      // The sync of the board writes the ledger when its content changed, and the watcher tells of that write as of a change: the files are compared with the state after the last sync, and the pages are told only when something else changed.
      if (ctx.fresh !== undefined && fingerprintOf(ctx.workspace.paths) === ctx.fresh.documents) return;
      notify(ctx);
    },
    /** Keeps the workspace in step as a read of the page does — the board runs it once before it answers the first read. */
    sync: () => keepInStep(ctx),
    /** How many times the board synced the workspace since it started. */
    syncs: () => ctx.syncs ?? 0,
    /** How many channels of the page are open. */
    connections: () => ctx.streams.size,
    /** Ends every open channel of the page. */
    endChannels: () => {
      for (const stream of ctx.streams) stream.res.end();
    },
    /** Writes a word to every open channel of the page; one that cannot be written to any more is dropped. */
    ping: () => {
      for (const stream of ctx.streams) {
        if (!writeEvent(stream.res, ': ping\n\n')) ctx.streams.delete(stream);
      }
    },
  };
}

/**
 * Starts the board of an open workspace and returns when it listens: its
 * address — `http://localhost:<port>/`, at which the page opens without an
 * access token —, the port, how many channels of the page are open and a
 * function that stops it. `port` 0 takes a free port; `openDocument` opens a
 * document for `POST /api/open`. While the board runs, the files of the
 * workspace are watched and a change is told to the pages that are open
 * (`GET /api/events`); stopping the board ends those channels. The agent
 * command line is checked as the board starts — with `agentCheck`, the check
 * of the board unless a test puts its own in its place —; `agentChecked` is
 * settled once the check ended, and `agentUnavailable` states that a
 * handshake failed since. `sessionHooks` is what a test puts in the place
 * of the work of the sessions the board starts — the assessment by an agent,
 * the commit through the command layer or the verification —; an action
 * this version of the board does not connect to an agent yet ends as failed.
 * Stopping the board stops the work of every session that runs before
 * anything else; the sessions stay as the store holds them.
 */
export async function startBoard(workspace, { port = BOARD_PORT, host = BOARD_HOST, openDocument = openWithSystem, agentCheck = checkAgent, sessionHooks = {} } = {}) {
  // What a board that stopped left behind ends here: no session is carried on over a start.
  interruptSessions(workspace);
  const board = createBoard(workspace, { openDocument, agentCheck, sessionHooks });
  const server = createServer((req, res) => {
    board.handle(req, res).catch(() => sendJson(res, 500, { error: 'the call could not be carried out' }));
  });
  await new Promise((resolve, reject) => {
    const failed = (error) => {
      server.off('listening', ready);
      reject(error);
    };
    const ready = () => {
      server.off('error', failed);
      resolve();
    };
    server.once('error', failed);
    server.once('listening', ready);
    server.listen(port, host);
  });
  const address = server.address();
  const base = `http://${BOARD_HOST}:${address.port}`;
  let stopWatching;
  let heartbeat;
  try {
    board.setPort(address.port);
    // The files of the workspace are watched once the board listens, so that a board that could not start watches nothing.
    stopWatching = watchWorkspace({ backlogs: workspace.paths.backlogs, data: workspace.paths.data }, board.notify);
    // A word now and then on every open channel, so that one that died is noticed and dropped.
    heartbeat = setInterval(board.ping, HEARTBEAT_MS);
  } catch (error) {
    // What was set up after the board began to listen is taken down again: a start that failed leaves no board behind.
    server.close();
    server.closeAllConnections();
    throw error;
  }
  let closing;
  return {
    url: `http://localhost:${address.port}/`,
    base,
    port: address.port,
    host: address.address,
    connections: board.connections,
    /** How many times the board synced the workspace since it started. */
    syncs: board.syncs,
    /** Keeps the workspace in step as a read of the page does. */
    sync: board.sync,
    /** Settled once the check of the agent command line ended. */
    agentChecked: board.agentChecked,
    /** States that the agent command line is not available after its handshake failed. */
    agentUnavailable: board.agentUnavailable,
    /** The sessions of the board. */
    sessions: board.sessions,
    close() {
      closing ??= (async () => {
        // The work of the sessions stops first: nothing writes to the store after the board stopped.
        board.sessions.stop();
        clearInterval(heartbeat);
        stopWatching();
        board.endChannels();
        await new Promise((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
      })();
      return closing;
    },
  };
}

// The signals that stop the board.
const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/**
 * The port the board is to listen on. The port a test passes in `port`
 * comes first — the tests of the board pass 0 for a free port. Otherwise
 * the value of `--port` is taken — `options` is what `parseOptions`
 * returned —, else the value of the environment variable
 * `ASDM_BOARD_PORT`, else the fixed port. A value that was given is
 * checked before it is used: without the spaces at its ends it must be a
 * decimal whole number from 1 to 65535, or else the command ends with a
 * usage error whose message states — in the working language `lang` —
 * whether the value came from `--port` or from the environment variable.
 * The environment variable is as good as not set when nothing but spaces
 * is left of it; `--port` with nothing but spaces is as good as `--port`
 * without a value.
 */
export function boardPort({ options = {}, env = process.env, lang = 'zh-CN', port } = {}) {
  if (port !== undefined) return port;
  const checked = (value, source) => {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed) && Number(trimmed) >= 1 && Number(trimmed) <= 65535) return Number(trimmed);
    throw usage(TEXT[lang].portInvalid[source](trimmed));
  };
  const given = options.port;
  if (given !== undefined) {
    if (given.trim() === '') throw usage('asdm-backlogs board: option --port needs a value');
    return checked(given, 'option');
  }
  const variable = env[BOARD_PORT_VARIABLE];
  if (variable !== undefined && variable.trim() !== '') return checked(variable, 'environment');
  return BOARD_PORT;
}

/**
 * The first port from `from` on that is free on this machine: each port in
 * turn is listened on — on this machine only — and let go of at once, up
 * to 65535; `null` when none is. The port is free at the moment of the
 * check only, and the ports the workspaces agreed to keep for themselves
 * are not known here: a person confirms the port before the board starts
 * on it — the command does not start on it by itself.
 */
export async function freePortFrom(from) {
  for (let port = from; port <= 65535; port += 1) {
    if (await listens(port)) return port;
  }
  return null;
}

/** Whether this machine lets a server listen on `port` at the moment: a probe listens and lets go of the port at once. */
function listens(port) {
  return new Promise((resolve) => {
    const probe = createServer();
    const failed = () => {
      probe.off('listening', ready);
      resolve(false);
    };
    const ready = () => {
      probe.off('error', failed);
      probe.close(() => resolve(true));
    };
    probe.once('error', failed);
    probe.once('listening', ready);
    probe.listen(port, BOARD_HOST);
  });
}

/**
 * `board [--port <port>]`: starts the board of the workspace on the port
 * that `--port` names, else the one the environment variable
 * `ASDM_BOARD_PORT` names, else the fixed port — unless `port` names
 * another, as a test does —, prints its address — `http://localhost:5279/`
 * by default, at which the page opens without an access token — and runs
 * until it is stopped. Returns 0 after a clean stop, and 1 when the port
 * is taken: the board does not start then, and the message names the first
 * port after it that is free on this machine — for a person to confirm
 * before the command starts on it. `agentCheck` is the one of the board
 * unless a test puts its own in its place; `env` is the environment the
 * variable is read from.
 */
export async function board({ args = [], cwd, stdout, port, env = process.env, agentCheck = checkAgent } = {}) {
  const options = parseOptions(args, ['port'], 'board');
  const workspace = openWorkspace({ cwd });
  let running;
  try {
    const { root, paths, db, lang } = workspace;
    const text = TEXT[lang];
    const chosen = boardPort({ options, env, lang, port });
    // Another process — a command of the skill — may write to the store while the board runs.
    db.exec('PRAGMA busy_timeout = 5000');
    const ignored = ensureDataIgnored(paths.gitignore, lang);
    try {
      running = await startBoard(workspace, { port: chosen, agentCheck });
    } catch (error) {
      // A port that is taken ends the command — no board starts on another port by itself; the message names the first port after it that is free on this machine, for a person to confirm.
      if (error?.code === 'EADDRINUSE') throw new CommandError(text.portTaken(chosen, await freePortFrom(chosen + 1)));
      throw error;
    }
    // The workspace is kept in step before the first read — the run goes through the board, so that the first read finds the workspace in step and does not sync again —, and what the run found is stated with the address.
    let lines = [];
    // A run that fails does not keep the board from starting: the failure is stated, and the first read runs the sync again.
    try {
      lines = problemLines(running.sync(), lang);
    } catch (error) {
      lines = [error.message];
    }
    stdout.write(`${text.board}：${running.url}\n${text.workspace}：${root}\n${text.listens(`${BOARD_HOST}:${running.port}`)}\n`);
    if (ignored.length > 0) stdout.write(text.ignored(storePath(root, paths.gitignore), ignored.length));
    if (lines.length > 0) stdout.write(`${lines.join('\n')}\n`);
    // Whether the agent command line is there: a word once the check ended.
    const agent = await running.agentChecked;
    stdout.write(`${agent.available === true ? text.agentThere(agent) : text.agentMissing(agent)}\n`);
    await new Promise((resolve) => {
      const stop = () => {
        for (const signal of STOP_SIGNALS) process.off(signal, stop);
        resolve();
      };
      for (const signal of STOP_SIGNALS) process.once(signal, stop);
    });
    await running.close();
    return 0;
  } catch (error) {
    // A start that failed after the board began to listen ends the board before the workspace closes below: a board that keeps answering over a closed store is worse than none.
    if (running !== undefined) await running.close().catch(() => {});
    throw error;
  } finally {
    workspace.close();
  }
}
