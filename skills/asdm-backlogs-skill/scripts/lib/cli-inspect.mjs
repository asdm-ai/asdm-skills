// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that read alone: check, which reports the problems of a workspace without changing anything, and list, which lists the entries with their status.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { assignBacklog, createBacklog, listBacklogs } from './backlogs.mjs';
import { isReservation, requirementByCode, slugOfReservation } from './cli-create.mjs';
import { childItem, ISSUE_LINES, missingOf } from './cli-sync.mjs';
import { compareItems, formatCode, kindOfCode, mustParseCode } from './codes.mjs';
import { expectedFiles } from './files.mjs';
import { scanLegacySuite, statusFromWords } from './docs.mjs';
import { CommandError, parseOptions, usage } from './options.mjs';
import { storePath } from './paths.mjs';
import { planStatus, writeProgress } from './progress.mjs';
import { parseLedger } from './ledger.mjs';
import { decideSync, symbolOf, TODO_SYMBOL, wordsOf } from './status.mjs';
import { displayTime, OPEN_SESSION_LIMIT_MS, parseArguments } from './tracking.mjs';
import { openWorkspace } from './workspace.mjs';

export const STATUS_KEYS = Object.freeze(['todo', 'doing', 'done', 'blocked', 'cancelled']);

// The texts of the reports in the working languages.
const TEXT = {
  'zh-CN': {
    list: '、',
    conflicts: '状态冲突',
    codes: '编号冲突',
    missing: '文件缺失',
    issues: '文档问题',
    openSessions: '未关闭的工作时段',
    openSession: (code, at) => `${code}：开始于 ${at}，已经超过 24 小时没有结束；用 asdm-backlogs work stop ${code} 结束它`,
    clean: '没有发现问题。',
    pending: (status, plans, deleted, ledger) => `待同步（运行 sync 处理）：状态 ${status} 处、进度概要 ${plans} 份、删除标记 ${deleted} 个、账本记录 ${ledger} 条`,
    deleted: '（已删除）',
    conflict: (item, document, store) => `${item.code}：文档里是 ${document}，跟踪库里是 ${store}`,
    missingLine: (item) => `${item.path}：${item.codes.join('、')}（共 ${item.codes.length} 个条目${item.reason === 'entry' ? '，文档里已经没有' : ''}）`,
    reserved: (slug) => `（预留给 ${slug}）`,
    inPlan: (name) => `  （${name}）`,
    noDocument: '（文档缺失）',
    total: (counts) => `共 ${counts.req + counts.ft + counts.task + counts.step + counts.hotfix} 个条目：需求 ${counts.req}、特性 ${counts.ft}、任务 ${counts.task}、步骤 ${counts.step}${counts.hotfix > 0 ? `、Hotfix ${counts.hotfix}` : ''}。`,
    unknownStatus: '状态可以是 todo、doing、done、blocked、cancelled，或工作语言里的状态文字',
    unknownRequirement: (code) => `${code} is not registered in the tracking store; run \`asdm-backlogs sync\` first`,
    usageUnread: '用量读取失败（只是提示，不算问题；记录文件还在的，下次运行 sync 会重试）',
    usageUnreadLine: (file, reason) => `${file}：${reason}`,
  },
  'en-US': {
    list: ', ',
    conflicts: 'Status conflicts',
    codes: 'Code conflicts',
    missing: 'Missing files',
    issues: 'Document issues',
    openSessions: 'Work sessions still open',
    openSession: (code, at) => `${code}: open since ${at} for more than 24 hours; close it with asdm-backlogs work stop ${code}`,
    clean: 'No problems were found.',
    pending: (status, plans, deleted, ledger) => `Waiting for a run of sync: ${status} statuses, ${plans} progress summaries, ${deleted} entries to be marked as deleted, ${ledger} records of the ledger`,
    deleted: ' (deleted)',
    conflict: (item, document, store) => `${item.code}: the document says ${document}, the store says ${store}`,
    missingLine: (item) => `${item.path}: ${item.codes.join(', ')} (${item.codes.length} entries${item.reason === 'entry' ? ' that are no longer in the document' : ''})`,
    reserved: (slug) => ` (reserved for ${slug})`,
    inPlan: (name) => `  (${name})`,
    noDocument: ' (document missing)',
    total: (counts) => `${counts.req + counts.ft + counts.task + counts.step + counts.hotfix} entries: ${counts.req} requirements, ${counts.ft} features, ${counts.task} tasks, ${counts.step} steps${counts.hotfix > 0 ? `, ${counts.hotfix} Hotfix entries` : ''}.`,
    unknownStatus: 'a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language',
    unknownRequirement: (code) => `${code} is not registered in the tracking store; run \`asdm-backlogs sync\` first`,
    usageUnread: 'Usage that could not be read (a notice, not a problem; the next run of sync reads a record file that is still there again)',
    usageUnreadLine: (file, reason) => `${file}: ${reason}`,
  },
};

/** The lines of one group of a report: its title with the count and one line per entry; nothing when the group is empty. */
function group(title, entries) {
  return entries.length === 0 ? [] : [`${title}（${entries.length}）`, ...entries.map((entry) => `- ${entry}`)];
}

/**
 * The status of an entry as a line of a report states it. A requirement and
 * a feature that has not started are marked `⏳`, as their documents mark
 * them; a status that cannot be read is shown as a dash.
 */
function statusLabel(status, lang, kind = 'task') {
  if (status === undefined || status === null) return '—';
  return `${symbolOf(status, { todoSymbol: kind === 'req' || kind === 'ft' ? TODO_SYMBOL : '⬜' })} ${wordsOf(status, lang, { kind })}`;
}

/** The requirement directories under `backlogs/` with the suite each one holds; anything else there is reported. */
export function suitesOf(paths, root, issues) {
  let entries = [];
  try {
    entries = readdirSync(paths.backlogs, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const suites = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(paths.backlogs, entry.name);
    if (entry.isDirectory() && kindOfCode(entry.name) === 'req') suites.push(scanLegacySuite(path));
    else issues.push({ type: 'unrecognized', path: storePath(root, path) });
  }
  return suites;
}

/** The status a filter names: one of the five, or its word in the working language. */
function statusOf(value, lang) {
  const status = STATUS_KEYS.includes(value) ? value : statusFromWords(value);
  if (status === undefined) throw usage(`${TEXT[lang].unknownStatus}: ${value}`);
  return status;
}

/**
 * `check`: reports, without changing anything, the problems of the
 * workspace — issues of the documents, entries that could not be read in
 * the documents of their requirement, codes that appear twice or that the
 * ledger holds for another record, work sessions open for more than a day,
 * files and directories that no convention covers, links in documents that
 * reach no file, Git LFS objects that were not downloaded and statuses that
 * changed on both sides. The usage of turns that could not be read from
 * the record files of the command line is stated as a notice apart — it
 * makes no problem. What a run of `sync` would settle
 * — including the entries it would mark as deleted — is counted apart.
 * Returns the exit code 1 when there is a problem.
 */
export function check({ args = [], cwd, stdout }) {
  parseOptions(args, [], 'check');
  const workspace = openWorkspace({ cwd, readOnly: true });
  const { db, root, paths, lang } = workspace;
  const text = TEXT[lang];
  const report = { missing: [], codes: [], conflicts: [], issues: [], sessions: [], usage: [], stale: 0, pending: 0, deleted: 0, ledger: 0 };
  const seen = new Set();
  try {
    // The ledger against the store.
    if (existsSync(paths.ledger)) {
      let records;
      try {
        records = parseLedger(readFileSync(paths.ledger, 'utf8')).records;
      } catch (error) {
        report.issues.push({ type: 'ledger-unreadable', message: error.message });
      }
      for (const record of records ?? []) {
        if (record.table === 'item' && record.data.kind === 'req') {
          const holder = requirementByCode(db, record.data.code);
          if (holder && holder.id !== record.data.id) {
            report.codes.push({ type: 'code-taken', code: record.data.code, id: record.data.id });
            continue;
          }
        }
        if (record.table === 'item' && !db.prepare('SELECT id FROM item WHERE id = ?').get(record.data.id)) report.ledger += 1;
      }
    }
    // The documents against the store.
    const compare = (item, document) => {
      const decision = decideSync(document, item.doc_status, item.status);
      if (decision === 'conflict') report.conflicts.push({ code: item.code, document, store: item.status });
      else if (decision !== 'none') report.pending += 1;
    };
    const suites = suitesOf(paths, root, report.issues);
    for (const suite of suites) {
      // The files of the suite: what no convention covers, the links that reach no file and the Git LFS objects that were not downloaded.
      const owner = requirementByCode(db, suite.code);
      if (owner && !isReservation(owner)) {
        const scanned = expectedFiles(db, root, storePath(root, suite.path));
        for (const path of scanned.unattributed) report.issues.push({ type: 'file-unattributed', path });
        for (const broken of scanned.broken) report.issues.push({ type: 'link-broken', document: broken.path, target: broken.target });
        for (const path of scanned.pointers) report.issues.push({ type: 'lfs-pointer', path });
      }
      for (const issue of suite.issues) {
        if (issue.type === 'duplicate-feature') report.codes.push({ type: 'code-duplicate', path: storePath(root, issue.path), code: issue.code });
        else report.issues.push({ ...issue, path: storePath(root, issue.path ?? suite.path) });
      }
      const requirement = requirementByCode(db, suite.code);
      if (!requirement || isReservation(requirement)) continue;
      seen.add(requirement.id);
      const plan = suite.files.plan === null ? undefined : readFileSync(join(suite.path, suite.files.plan), 'utf8');
      if (plan !== undefined) compare(requirement, planStatus(plan).status);
      const unreadable = new Set(suite.issues.filter((issue) => issue.type === 'unknown-status').map((issue) => issue.code));
      const duplicated = new Set(suite.issues.filter((issue) => issue.type === 'duplicate-feature').map((issue) => issue.path));
      const duplicatedCodes = new Set(suite.issues.filter((issue) => issue.type === 'duplicate-feature').map((issue) => issue.code));
      const visit = (code, status, path) => {
        const item = childItem(db, requirement.id, code);
        if (!item) return;
        seen.add(item.id);
        compare(item, unreadable.has(code) ? undefined : status);
        // A code that appears twice is a conflict of its own; which document holds it is not a change waiting for sync.
        if (path !== undefined && !duplicatedCodes.has(code) && item.path !== storePath(root, path)) report.pending += 1;
        return item;
      };
      for (const feature of suite.features) {
        // A feature document whose code appears twice is a conflict of its own; its entries are not a change waiting for sync.
        if (duplicated.has(feature.path)) continue;
        const disputed = duplicatedCodes.has(feature.code);
        if (!visit(feature.code, feature.status, disputed ? undefined : feature.path)) continue;
        for (const task of feature.tasks) {
          if (!visit(task.code, task.status, disputed ? undefined : feature.path)) continue;
          for (const step of task.steps) visit(step.code, step.status, disputed ? undefined : feature.path);
        }
      }
      // The Hotfix record of the requirement against the store.
      for (const entry of suite.hotfix?.entries ?? []) {
        if (!visit(entry.code, entry.status, entry.path)) continue;
        for (const step of entry.steps) visit(step.code, step.status, step.path);
      }
      // The progress summary against the feature documents and the Hotfix record.
      if (plan !== undefined) {
        const features = suite.features.filter((feature) => !duplicated.has(feature.path)).map((feature) => ({ ...feature, lines: readFileSync(feature.path, 'utf8').split(/\r?\n/) }));
        const updated = writeProgress(plan, features, { lang, hotfix: suite.hotfix === null ? null : { file: suite.files.hotfix, entries: suite.hotfix.entries } });
        if (updated === null) report.issues.push({ type: 'no-markers', path: storePath(root, join(suite.path, suite.files.plan)) });
        else if (updated !== plan) report.stale += 1;
      }
    }
    // What the documents hold no longer is not a problem: a run of sync marks it as deleted. What could not be read is reported.
    const gone = missingOf({ db, root, seen, suites });
    report.missing.push(...gone.reported);
    report.deleted = gone.markable.length;
    // A work session that has been open for more than a day was left behind — the agent that worked on it may have been interrupted.
    const now = Date.now();
    report.sessions.push(...db.prepare('SELECT work_log.started_at, item.code FROM work_log JOIN item ON item.id = work_log.item_id WHERE work_log.ended_at IS NULL AND item.deleted_at IS NULL ORDER BY work_log.started_at').all().filter((session) => now - new Date(session.started_at).getTime() > OPEN_SESSION_LIMIT_MS));
    // The usage of a turn that could not be read was skipped and is stated here: it is a notice, not a problem — the rest of the workspace is not held up by it, and the check of a session the board verified does not fail for it.
    report.usage = db.prepare('SELECT agent_session_id, file, failed FROM usage_progress WHERE failed IS NOT NULL ORDER BY read_at, agent_session_id').all();

    const problems = report.conflicts.length + report.codes.length + report.missing.length + report.issues.length + report.sessions.length;
    const lines = [
      ...group(text.conflicts, report.conflicts.map((item) => text.conflict(item, statusLabel(item.document, lang), statusLabel(item.store, lang)))),
      ...group(text.codes, report.codes.map((item) => ISSUE_LINES[lang][item.type](item))),
      ...group(text.missing, report.missing.map((item) => text.missingLine(item))),
      ...group(text.issues, report.issues.map((item) => ISSUE_LINES[lang][item.type](item))),
      ...group(text.openSessions, report.sessions.map((item) => text.openSession(item.code, displayTime(item.started_at)))),
    ];
    if (lines.length === 0) lines.push(text.clean);
    if (report.usage.length > 0) lines.push(...group(text.usageUnread, report.usage.map((item) => text.usageUnreadLine(item.file ?? item.agent_session_id, item.failed))));
    lines.push(text.pending(report.pending, report.stale, report.deleted, report.ledger));
    stdout.write(`${lines.join('\n')}\n`);
    return problems > 0 ? 1 : 0;
  } finally {
    workspace.close();
  }
}

/**
 * The titles of the entries from the documents — the store holds none — by
 * the path of the document and the code, as `list` and the board look them up.
 */
export function titlesOf(paths, root) {
  const titles = new Map();
  for (const suite of suitesOf(paths, root, [])) {
    titles.set(`${storePath(root, suite.path)}|${suite.code}`, suite.title);
    for (const feature of suite.features) {
      titles.set(`${storePath(root, feature.path)}|${feature.code}`, feature.title);
      for (const task of feature.tasks) {
        titles.set(`${storePath(root, feature.path)}|${task.code}`, task.title);
        for (const step of task.steps) titles.set(`${storePath(root, feature.path)}|${step.code}`, step.title);
      }
    }
    for (const entry of suite.hotfix?.entries ?? []) {
      titles.set(`${storePath(root, entry.path)}|${entry.code}`, entry.title);
      for (const step of entry.steps) titles.set(`${storePath(root, step.path)}|${step.code}`, step.title);
    }
  }
  return titles;
}

/**
 * `list [--req REQnnn] [--status <status>]`: lists the entries of the
 * tracking store by level with their status and the title from their
 * document; a requirement that is reserved is listed with its slug, and one
 * that is in a plan with the name of the plan in brackets. With `--req` only
 * the entries of that requirement are listed; with `--status` only the
 * entries in that status; with `--deleted` the entries that were marked as
 * deleted are listed as well, each marked as such. The last line states the
 * counts.
 */
export function list({ args = [], cwd, stdout }) {
  const { options } = parseArguments(args, { count: 0, flags: ['deleted'], values: ['req', 'status'], command: 'list' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  const { db, root, paths, lang } = workspace;
  const text = TEXT[lang];
  try {
    let requirement;
    if (options.req !== undefined) {
      const code = mustParseCode(options.req);
      if (code.kind !== 'req') throw usage('--req takes the code of a requirement, for example REQ001');
      requirement = requirementByCode(db, formatCode('req', code.numbers));
      if (!requirement) throw new CommandError(TEXT[lang].unknownRequirement(formatCode('req', code.numbers)));
    }
    const status = options.status === undefined ? undefined : statusOf(options.status.trim(), lang);

    // The titles come from the documents: the store holds none. The plan a requirement is in is held by the store.
    const titles = titlesOf(paths, root);
    const planOf = new Map();
    for (const plan of listBacklogs(db)) for (const code of plan.items) planOf.set(code, plan.name);

    // The entries that were marked as deleted are left out unless they are asked for.
    const items = options.deleted === true ? db.prepare('SELECT * FROM item').all() : db.prepare('SELECT * FROM item WHERE deleted_at IS NULL').all();
    const children = new Map();
    for (const item of items) {
      if (!children.has(item.parent_id)) children.set(item.parent_id, []);
      children.get(item.parent_id).push(item);
    }
    // The features of a requirement come first, then its Hotfix entries; inside each group by their code, whatever sequence number they were registered with.
    for (const group of children.values()) group.sort((a, b) => (a.kind === 'hotfix') - (b.kind === 'hotfix') || compareItems(a, b));
    const counts = { req: 0, ft: 0, task: 0, step: 0, hotfix: 0 };
    const lines = [];
    const walk = (item, depth) => {
      const wanted = (requirement === undefined || item.root_id === requirement.id) && (status === undefined || item.status === status);
      if (wanted) {
        counts[item.kind] += 1;
        const title = isReservation(item) ? text.reserved(slugOfReservation(item)) : titles.get(`${item.path}|${item.code}`) ?? text.noDocument;
        const plan = item.kind === 'req' && !isReservation(item) ? planOf.get(item.code) : undefined;
        lines.push(`${'  '.repeat(depth)}${item.code}  ${title}  ${statusLabel(item.status, lang, item.kind)}${plan === undefined ? '' : text.inPlan(plan)}${item.deleted_at === null ? '' : text.deleted}`);
      }
      for (const child of children.get(item.id) ?? []) walk(child, depth + 1);
    };
    for (const item of children.get(null) ?? []) walk(item, 0);
    lines.push(text.total(counts));
    stdout.write(`${lines.join('\n')}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}
