// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `check` command: it reads the workspace and reports what is wrong with the documents against the data dictionary and the rules of the layout, and what is only worth a notice; it changes nothing. And the `list` command, which lists the entries of the index.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ISSUE_LINES } from './cli-sync.mjs';
import { parentCode } from './codes.mjs';
import { STATUSES, scanSuite, statusFromWords } from './docs.mjs';
import { CommandError } from './options.mjs';
import { fieldsOutOfOrder, validateFrontmatter } from './dictionary.mjs';
import { parseDocument } from './frontmatter.mjs';
import { expectedFiles } from './files.mjs';
import { drift } from './revision.mjs';
import { SUPPORTED_SCHEMA } from './frontmatter.mjs';
import { kindOfCode } from './codes.mjs';
import { storePath } from './paths.mjs';
import { listRows } from './schema.mjs';
import { OPEN_SESSION_LIMIT_MS, clock, parseArguments as parse } from './tracking.mjs';
import { codesOf, readVocab, substatusTable, substatusTablesOf } from './vocab.mjs';
import { wordsOf } from './status.mjs';
import { parseLedger } from './ledger.mjs';
import { openWorkspace } from './workspace.mjs';

// The texts of the reports in the working languages.
const TEXT = {
  'zh-CN': {
    notices: (count) => `提示（${count}）`,
    problems: (count) => `问题（${count}）`,
    none: '没有发现问题。',
    frontmatter: (path, code, field, message) => `${path}：${code} 的 frontmatter 里 ${field} 不符合数据字典：${message}`,
    reference: (path, code, field, target) => `${path}：${code} 的 ${field} 引用了 ${target}，文档里没有这个条目`,
    stepPart: (path, line, code, part) => `${path} 第 ${line} 行：${code} 没有${part === 'expect' ? '期望输出（expect）' : '验证动作（verify）'}`,
    evidence: (path, line, code, file) => `${path} 第 ${line} 行：${code} 引用的证据文件 ${file} 不存在`,
    category: (path, line, code, category) => `${path} 第 ${line} 行：${code} 的类别 ${category} 不在取值表 step_category 里`,
    substatusUnknown: (path, code, substatus) => `${path}：${code} 的子状态 ${substatus} 不在取值表里`,
    substatusMismatch: (path, code, substatus, status, meta) => `${path}：${code} 的子状态 ${substatus} 定义在「${meta}」之下，而条目的状态是「${status}」`,
    gate: (code, why) => `${code} 已开始执行，但${why}`,
    notConfirmed: '评审状态不是「已确认」或评审通过者不是人',
    notVerified: '没有实现前验证的日期（verified_at）',
    schema: (path, version) => `${path}：schema ${version} 高于本 skill 支持的 ${SUPPORTED_SCHEMA}，文档只读不写`,
    deliverable: (path, code, file) => `${path}：${code} 的交付物 ${file} 不存在`,
    fieldOrder: (path, code, field, after) => `${path}：${code} 的 frontmatter 字段顺序不对：${field} 应排在 ${after} 之前`,
    record: (path, code, raw) => `${path}：${code} 的实测记录不是日志的格式，保留为文字：${raw}`,
    drift: (path, commit) => `${path}：评审通过后被改动（评审通过时的提交 ${commit ?? '未知'}）`,
    unverified: (code) => `${code} 带断言，还没有工具捕获的实测记录：运行 asdm-backlogs verify ${code}`,
    forced: (code, at, reason) => `${code}：${at} 放行执行，理由「${reason}」`,
    decision: (path, what) => `${path}：决策文档${what}`,
    noFixed: '缺固定各项', quoteEmpty: '的原话（quote）为空', notUser: '的 ruled_by 不是 user', approvesMissing: (file) => `批准的文件 ${file} 不存在`,
    estimate: (code) => `${code} 没有写 agent 工时与人工时的预估（estimate_agent_hours、estimate_human_hours）`,
    fileUnattributed: (path) => `${path}：无法归属的文件或目录，不在目录约定覆盖的范围内；用 asdm-backlogs attach 登记`,
    linkBroken: (document, target) => `${document}：指向 ${target} 的链接没有可以打开的文件`,
    lfs: (path) => `${path}：Git LFS 对象还没有下载，文件是指针文本`,
    openSession: (code, since) => `${code} 有一个未关闭的工作时段，开始于 ${since}`,
    usageFailed: (file, message) => `${file}：会话记录读取失败，下次运行 sync 会重试：${message}`,
    neverInProgress: (code) => `${code} 已完成，但从未处于进行中：它的工作期间的用量没有记到它上面（先建出任务并置为进行中，再动手——Plan 决策 77）`,
    ledgerUnreadable: (message) => `账本无法读取：${message}`,
    planWithoutMarkers: (path) => `${path}：没有进度概要的两个标记，进度概要没有生成`,
  },
  'en-US': {
    notices: (count) => `Notices (${count})`,
    problems: (count) => `Problems (${count})`,
    none: 'No problems found.',
    frontmatter: (path, code, field, message) => `${path}: the field ${field} of the frontmatter of ${code} does not follow the data dictionary: ${message}`,
    reference: (path, code, field, target) => `${path}: the ${field} of ${code} names ${target}, which no document states`,
    stepPart: (path, line, code, part) => `${path}, line ${line}: ${code} states no ${part === 'expect' ? 'expected output (expect)' : 'verification (verify)'}`,
    evidence: (path, line, code, file) => `${path}, line ${line}: the evidence ${file} that ${code} names does not exist`,
    category: (path, line, code, category) => `${path}, line ${line}: the category ${category} of ${code} is not in the table step_category`,
    substatusUnknown: (path, code, substatus) => `${path}: the sub-status ${substatus} of ${code} is not in the vocabulary`,
    substatusMismatch: (path, code, substatus, status, meta) => `${path}: the sub-status ${substatus} of ${code} is defined under "${meta}", while the entry is "${status}"`,
    gate: (code, why) => `${code} is being executed, but ${why}`,
    notConfirmed: 'its review is not confirmed by a person',
    notVerified: 'the date of the verification before the implementation is missing (verified_at)',
    schema: (path, version) => `${path}: schema ${version} is higher than ${SUPPORTED_SCHEMA}, which this skill supports; the document is read but not written`,
    deliverable: (path, code, file) => `${path}: the deliverable ${file} of ${code} does not exist`,
    fieldOrder: (path, code, field, after) => `${path}: the fields of the frontmatter of ${code} are out of order: ${field} belongs before ${after}`,
    record: (path, code, raw) => `${path}: a recorded result of ${code} is not in the form of a log and is kept as text: ${raw}`,
    drift: (path, commit) => `${path}: changed after its review passed (approved in commit ${commit ?? 'unknown'})`,
    unverified: (code) => `${code} states assertions and has no record the tool captured yet: run asdm-backlogs verify ${code}`,
    forced: (code, at, reason) => `${code}: carried through on ${at} with the reason "${reason}"`,
    decision: (path, what) => `${path}: the decision document ${what}`,
    noFixed: 'lacks its fixed items', quoteEmpty: 'has an empty quote', notUser: 'is not ruled by the user (ruled_by is not user)', approvesMissing: (file) => `approves a file that does not exist: ${file}`,
    estimate: (code) => `${code} states no estimate of the agent hours and of the human hours (estimate_agent_hours, estimate_human_hours)`,
    fileUnattributed: (path) => `${path}: a file or directory that no convention covers; link it with asdm-backlogs attach`,
    linkBroken: (document, target) => `${document}: the link to ${target} reaches no file`,
    lfs: (path) => `${path}: its Git LFS object was not downloaded; the file is the pointer`,
    openSession: (code, since) => `${code} has a work session open since ${since}`,
    usageFailed: (file, message) => `${file}: the record of the conversation could not be read; the next sync reads it again: ${message}`,
    neverInProgress: (code) => `${code} is completed but was never in progress: the usage of the work on it could not be counted for it (make the task and set it in progress before the work starts — Plan decision 77)`,
    ledgerUnreadable: (message) => `the ledger cannot be read: ${message}`,
    planWithoutMarkers: (path) => `${path}: it has no markers of the progress summary, so none was written`,
  },
};

/** The requirement suites of the workspace as the parser reads them, by the code of their requirement. */
export function suitesOf(paths, root) {
  const suites = new Map();
  let names;
  try {
    names = readdirSync(paths.backlogs, { withFileTypes: true }).filter((found) => found.isDirectory() && kindOfCode(found.name) === 'req').map((found) => found.name);
  } catch {
    names = [];
  }
  for (const name of names) suites.set(name, scanSuite(join(paths.backlogs, name)));
  return suites;
}

/** The titles of the entries of the documents of the workspace, by the path of their document and their code. */
export function titlesOf(paths, root) {
  const titles = new Map();
  for (const suite of suitesOf(paths, root).values()) {
    const titled = (entry) => {
      // A step that states no title of its own — the verification step of a Hotfix entry — is named by its description.
      if (entry.path) titles.set(`${storePath(root, entry.path)}|${entry.code}`, entry.data?.title ?? entry.title ?? entry.description ?? null);
    };
    titled({ ...suite, data: suite.data, title: suite.title });
    for (const feature of suite.features) {
      titled(feature);
      for (const task of feature.tasks) {
        titled(task);
        for (const step of task.steps) titled(step);
      }
    }
    for (const entry of suite.hotfixes) {
      titled(entry);
      for (const step of entry.steps) titled(step);
    }
  }
  return titles;
}

/**
 * What is wrong with the documents of the workspace and what is worth a
 * notice: `problems` stop nothing but have to be looked at, `notices` are
 * pointed out only. Nothing is changed.
 */
export function inspect(workspace) {
  const { db, root, paths, lang } = workspace;
  const text = TEXT[lang] ?? TEXT['en-US'];
  const problems = [];
  const notices = [];
  const problem = (type, line) => problems.push({ type, line });
  const notice = (type, line) => notices.push({ type, line });
  const vocab = readVocab(paths.settings);
  const categories = new Set(codesOf(vocab, 'step_category'));
  const tables = { found_in: codesOf(vocab, 'found_in'), step_category: codesOf(vocab, 'step_category') };
  // The sub-statuses the workspace defines, by the table of the kind and the status they are defined under.
  const substatusTables = substatusTablesOf(vocab);
  const shown = (path) => storePath(root, path);
  for (const suite of suitesOf(paths, root).values()) {
    // What the parser could not read.
    for (const issue of suite.issues) {
      const line = ISSUE_LINES[lang][issue.type];
      if (line) problem(issue.type, line({ ...issue, path: shown(issue.path ?? suite.path) }));
      else problem(issue.type, `${shown(issue.path ?? suite.path)}: ${issue.type}`);
    }
    const codes = new Set([suite.code, ...suite.features.map((feature) => feature.code), ...suite.tasks.map((task) => task.code), ...suite.hotfixes.map((entry) => entry.code)]);
    const entries = [suite, ...suite.features, ...suite.tasks, ...suite.hotfixes].filter((entry) => entry.data !== null && entry.data !== undefined);
    for (const entry of entries) {
      const path = shown(entry.path ?? suite.path);
      const data = entry.data;
      const kind = { req: 'requirement', ft: 'feature', task: 'task', hotfix: 'hotfix' }[entry.kind];
      // The frontmatter follows the data dictionary, field by field.
      if (kind !== undefined) for (const found of validateFrontmatter(kind, data, { vocab: tables })) problem('frontmatter', text.frontmatter(path, entry.code, found.field, found.message));
      // The sub-status is defined for the kind of the entry under the status of the entry — the table `req.todo` holds the sub-statuses of a requirement that is not started; one that is defined under another status of the same kind does not fit the status of the entry, and one that is defined nowhere is not in the vocabulary.
      if (kind !== undefined && typeof data.substatus === 'string') {
        const defined = substatusTables.get(substatusTable(entry.kind, data.status))?.has(data.substatus) === true;
        if (!defined) {
          const elsewhere = STATUSES.filter((status) => substatusTables.get(substatusTable(entry.kind, status))?.has(data.substatus)).map((status) => wordsOf(status, lang));
          problem(elsewhere.length > 0 ? 'substatus-mismatch' : 'substatus-unknown', elsewhere.length > 0 ? text.substatusMismatch(path, entry.code, data.substatus, wordsOf(data.status, lang), elsewhere.join(lang === 'zh-CN' ? '、' : ', ')) : text.substatusUnknown(path, entry.code, data.substatus));
        }
      }
      // The fields stand in the order of the four segments.
      for (const found of fieldsOutOfOrder(Object.keys(data))) problem('field-order', text.fieldOrder(path, entry.code, found.field, found.after));
      // Every code the frontmatter names is an entry of the documents.
      for (const field of ['depends_on', 'relates_to', 'feature']) {
        for (const target of Array.isArray(data[field]) ? data[field] : typeof data[field] === 'string' ? [data[field]] : []) if (!codes.has(target)) problem('reference', text.reference(path, entry.code, field, target));
      }
      // A document of a newer schema is read but not written.
      if (typeof data.schema === 'number' && data.schema > SUPPORTED_SCHEMA) notice('schema', text.schema(path, data.schema));
      // Every deliverable is a file of the requirement directory.
      for (const item of Array.isArray(data.deliverables) ? data.deliverables : []) if (typeof item?.file === 'string' && !existsSync(join(suite.path, item.file))) problem('deliverable', text.deliverable(path, entry.code, item.file));
      // Changed after the review passed.
      // The document of a requirement is its Plan.
      const file = entry.kind === 'req' ? (suite.files.plan === null ? null : join(suite.path, suite.files.plan)) : entry.path;
      if (kind !== undefined && data.review === 'confirmed' && data.reviewed_by === 'user' && file !== null) {
        const changed = drift(file);
        if (changed !== null) problem('drift', text.drift(path, changed.reviewedCommit));
      }
      // A requirement, a feature or a task states the two estimates.
      if (['req', 'ft', 'task'].includes(entry.kind) && (data.estimate_agent_hours === undefined || data.estimate_human_hours === undefined)) notice('estimate', text.estimate(entry.code));
    }
    for (const document of suite.documents) {
      const path = shown(document.path);
      if (document.data !== null && document.data !== undefined && document.data.type === 'decision') {
        const data = document.data;
        const lacking = ['ruled_by', 'quote', 'ruled_at', 'decides', 'proposal', 'approves'].filter((field) => data[field] === undefined || data[field] === null);
        if (lacking.length > 0) problem('decision', text.decision(path, text.noFixed));
        if (typeof data.quote === 'string' && data.quote.trim() === '') problem('decision', text.decision(path, text.quoteEmpty));
        if (data.ruled_by !== undefined && data.ruled_by !== 'user') problem('decision', text.decision(path, text.notUser));
        for (const item of Array.isArray(data.approves) ? data.approves : []) if (typeof item?.file === 'string' && !existsSync(join(suite.path, item.file))) problem('decision', text.decision(path, text.approvesMissing(item.file)));
      }
      // A document belongs to an entry that exists, unless it belongs to the requirement.
      if (document.data !== null && document.data !== undefined && document.code !== suite.code && !codes.has(document.code)) problem('reference', text.reference(path, document.code, 'code', document.code));
    }
    // The steps.
    const steps = [...suite.tasks.flatMap((task) => task.steps.map((step) => ({ step, path: shown(task.path), hotfix: false }))), ...suite.hotfixes.flatMap((entry) => entry.steps.map((step) => ({ step, path: shown(entry.path), hotfix: true })))];
    for (const { step, path, hotfix } of steps) {
      // Every step states what tells that it passed. A verification step of a Hotfix entry may state its verification in its description alone; one that states no part at all — the way the Hotfix records were written before the documents took a frontmatter, the expected result after an arrow in the description — states its expected output in its description as well.
      const described = hotfix && step.parts.verify.length === 0 && step.parts.expect.length === 0 && step.parts.assert.length === 0;
      if (step.parts.expect.length === 0 && !described) problem('step-part', text.stepPart(path, step.line, step.code, 'expect'));
      if (!hotfix && step.parts.verify.length === 0) problem('step-part', text.stepPart(path, step.line, step.code, 'verify'));
      if (step.category !== null && !categories.has(step.category)) problem('category', text.category(path, step.line, step.code, step.category));
      // The file the tool captured for a record of the step lies in the directory of artifacts of the entry that holds the step; it has to be there. The paths written in the parts of a step are not read as references to evidence: a verification command is code, and an expected output or a record is narrative — all of them may name files under `artifacts/` of another workspace, a temporary copy where a command creates them. What a document links to is checked with its links, and the deliverables of an entry with its frontmatter.
      const holder = parentCode(step.code);
      const artifacts = hotfix ? join('hotfix', 'artifacts', holder) : join(parentCode(holder), 'artifacts', holder);
      for (const record of step.records) {
        if (record.evidence === undefined) continue;
        if (!existsSync(join(suite.path, artifacts, record.evidence))) problem('evidence', text.evidence(path, step.line, step.code, record.evidence));
      }
      for (const record of step.records) if (record.operator === undefined) notice('record', text.record(path, step.code, record.raw));
      if (step.assertions.length > 0 && !step.records.some((record) => record.operator === 'tool')) notice('unverified', text.unverified(step.code));
    }
    // A feature that is being executed needs the confirmation of a person and the verification before the implementation.
    for (const feature of suite.features) {
      const started = feature.status === 'doing' || feature.tasks.some((task) => task.status === 'doing' || task.steps.some((step) => step.status === 'done'));
      if (!started || feature.data === null) continue;
      if (feature.data.review !== 'confirmed' || feature.data.reviewed_by !== 'user') notice('gate', text.gate(feature.code, text.notConfirmed));
      if (feature.data.verified_at === undefined) notice('gate', text.gate(feature.code, text.notVerified));
    }
    // The files of the suite.
    const files = expectedFiles(db, root, storePath(root, suite.path));
    for (const path of files.unattributed) problem('file-unattributed', text.fileUnattributed(shown(path)));
    for (const broken of files.broken) problem('link-broken', text.linkBroken(shown(broken.path), broken.target));
    for (const path of files.pointers) notice('lfs', text.lfs(shown(path)));
    if (suite.files.plan !== null && !readFileSync(join(suite.path, suite.files.plan), 'utf8').includes('<!-- backlogs:progress:start -->')) problem('no-markers', text.planWithoutMarkers(shown(join(suite.path, suite.files.plan))));
  }
  // The history: executions carried through, and work sessions open for more than a day.
  for (const event of listRows(db, 'event')) {
    if (event.kind === 'status' && event.reason !== null && event.reason !== '' && /(?:DECISION\d+|#\d+)/.test(event.reason)) notice('forced', text.forced(event.code, event.at, event.reason));
  }
  for (const session of listRows(db, 'work_log')) {
    if (session.ended_at !== null) continue;
    if (Date.parse(clock()) - Date.parse(session.started_at) > OPEN_SESSION_LIMIT_MS) notice('open-session', text.openSession(session.code, session.started_at));
  }
  for (const note of listRows(db, 'usage_progress')) if (note.failed !== null) notice('usage-failed', text.usageFailed(note.file ?? note.agent_session_id, note.failed));
  // A task that is completed but was never in progress: no work session was open while it was worked on, so the usage of that work could not be counted for it (Plan decision 77). What states human hours is no span of work.
  const worked = new Set(listRows(db, 'work_log').filter((session) => session.source !== 'estimate' && session.source !== 'confirm').map((session) => session.item_id));
  for (const item of listRows(db, 'item')) {
    if (item.kind !== 'task' || item.status !== 'done' || item.deleted_at !== null || worked.has(item.id)) continue;
    notice('never-in-progress', text.neverInProgress(item.code));
  }
  // The ledger.
  if (existsSync(paths.ledger)) {
    try {
      parseLedger(readFileSync(paths.ledger, 'utf8'));
    } catch (error) {
      problem('ledger-unreadable', text.ledgerUnreadable(error.message));
    }
  }
  return { problems, notices };
}

/** `check`: reports the problems of the workspace and what is worth a notice; nothing is changed. Returns 1 when there is a problem. */
export function check({ args = [], cwd, stdout }) {
  parse(args, { count: 0, command: 'check' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  try {
    const text = TEXT[workspace.lang] ?? TEXT['en-US'];
    const report = inspect(workspace);
    const lines = [];
    if (report.notices.length > 0) lines.push(text.notices(report.notices.length), ...report.notices.map((entry) => `- ${entry.line}`));
    lines.push(report.problems.length === 0 ? text.none : text.problems(report.problems.length));
    if (report.problems.length > 0) lines.push(...report.problems.map((entry) => `- ${entry.line}`));
    stdout.write(`${lines.join('\n')}\n`);
    return report.problems.length === 0 ? 0 : 1;
  } finally {
    workspace.close();
  }
}

/** `list [--req REQnnn] [--status <status>]`: lists the entries of the index by level — a requirement, its features with their tasks and steps, and its Hotfix entries with their verification steps — with their title and status; a number kept for a requirement that is to come stands where its requirement will; the last line states the counts. */
export function list({ args = [], cwd, stdout }) {
  const { options } = parse(args, { count: 0, values: ['req', 'status'], command: 'list' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  const { db, lang, paths, root } = workspace;
  try {
    // The filter by status takes a status or its word in the working language.
    const wanted = options.status === undefined ? undefined : statusFromWords(options.status) ?? (STATUSES.includes(options.status) ? options.status : undefined);
    if (options.status !== undefined && wanted === undefined) throw new CommandError(`${{ 'zh-CN': '状态可以是 todo、doing、done、blocked、cancelled，或工作语言里的说法', 'en-US': 'a status is todo, doing, done, blocked or cancelled, or the word of a status in the working language' }[lang] ?? ''}: ${options.status}`, 2);
    const words = { 'zh-CN': { req: '需求', ft: '特性', task: '任务', step: '步骤', hotfix: 'Hotfix' }, 'en-US': { req: 'requirements', ft: 'features', task: 'tasks', step: 'steps', hotfix: 'Hotfix entries' } }[lang] ?? {};
    const statuses = { 'zh-CN': { todo: '待开始', doing: '进行中', done: '已完成', blocked: '阻塞', cancelled: '已取消' }, 'en-US': { todo: 'Not started', doing: 'In progress', done: 'Done', blocked: 'Blocked', cancelled: 'Cancelled' } }[lang] ?? {};
    const symbols = { todo: '⬜', doing: '🔶', done: '✅', blocked: '⛔', cancelled: '⊘' };
    // The verification steps of a Hotfix entry stand directly below it; the steps of a task below the task.
    const depth = { req: 0, ft: 1, hotfix: 1, task: 2, step: 3 };
    const kinds = new Map(db.prepare('SELECT id, kind FROM item').all().map((row) => [row.id, row.kind]));
    const depthOf = (item) => (item.kind === 'step' && kinds.get(item.parent_id) === 'hotfix' ? 2 : depth[item.kind] ?? 0);
    const titles = titlesOf(paths, root);
    const rows = db.prepare('SELECT * FROM item ORDER BY rowid').all();
    if (options.req !== undefined && !rows.some((row) => row.req_code === options.req)) throw new CommandError(`${options.req} is not registered in the tracking store; run \`asdm-backlogs sync\` first`, 1);
    const inScope = (item) => item.req_code !== null && (options.req === undefined || item.req_code === options.req);
    const matches = (item) => wanted === undefined || item.status === wanted;
    const items = rows.filter((item) => inScope(item) && matches(item));
    // A number kept for a requirement that is to come is history, not an entry of the index; it is listed where its requirement will stand, as not started.
    const reserved = db.prepare('SELECT req_code, slug FROM reservation ORDER BY req_code').all().filter((row) => db.prepare("SELECT 1 FROM item WHERE kind = 'req' AND code = ?").get(row.req_code) === undefined && (options.req === undefined || options.req === row.req_code) && (wanted === undefined || wanted === 'todo'));
    const counts = {};
    const planOf = new Map(db.prepare('SELECT backlog_item.req_code, backlog.name FROM backlog_item JOIN backlog ON backlog.id = backlog_item.backlog_id WHERE backlog_item.removed_at IS NULL').all().map((row) => [row.req_code, row.name]));
    const entry = (item) => {
      const title = titles.get(`${item.path}|${item.code}`) ?? (lang === 'en-US' ? '(no document)' : '（文档缺失）');
      // A requirement or a feature that has not started shows the second symbol for todo, and a requirement the plan it is in.
      const symbol = (item.kind === 'req' || item.kind === 'ft') && item.status === 'todo' ? '⏳' : symbols[item.status] ?? '';
      const plan = item.kind === 'req' && planOf.has(item.code) ? (lang === 'en-US' ? `  (${planOf.get(item.code)})` : `  （${planOf.get(item.code)}）`) : '';
      stdout.write(`${'  '.repeat(depthOf(item))}${item.code}  ${title}  ${symbol} ${statuses[item.status] ?? item.status}${plan}\n`);
      counts[item.kind] = (counts[item.kind] ?? 0) + 1;
    };
    // Every requirement whose entries are in scope stands at the top whether or not the filter by status keeps it, so that its entries stay below it; the requirements and the numbers kept for ones to come are listed by their code, each followed by the entries below it.
    const kept = (row) => () => {
      stdout.write(`${row.req_code}  ${lang === 'en-US' ? `(reserved for ${row.slug})` : `（预留给 ${row.slug}）`}  ⏳ ${statuses.todo}\n`);
      counts.req = (counts.req ?? 0) + 1;
    };
    const byCode = (one, other) => (one.code < other.code ? -1 : one.code > other.code ? 1 : 0);
    const top = [...[...new Set(rows.filter(inScope).map((item) => item.req_code))].map((code) => ({ code, write: () => { const item = rows.find((row) => row.kind === 'req' && row.code === code); if (item !== undefined && matches(item)) entry(item); } })), ...reserved.map((row) => ({ code: row.req_code, write: kept(row) }))].sort(byCode);
    for (const row of top) {
      row.write();
      for (const item of items.filter((item) => item.kind !== 'req' && item.req_code === row.code)) entry(item);
    }
    const total = items.length + reserved.length;
    const counted = (kind) => (lang === 'en-US' ? `${counts[kind] ?? 0} ${words[kind]}` : `${words[kind]} ${counts[kind] ?? 0}`);
    stdout.write(`${lang === 'en-US' ? `${total} entries` : `共 ${total} 个条目`}${lang === 'en-US' ? ': ' : '：'}${Object.keys(words).map(counted).join(lang === 'en-US' ? ', ' : '、')}${lang === 'en-US' ? '.' : '。'}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}
