// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The activity center of the page, read as text and run against a page that answers anything: what it draws for the sessions the service states — the overview, the three groups, the rows, the filters and the search, the detail of a session and the entries from outside the board —, the way to it at the top of every page, and that every word it shows is in the files of its two languages. The page runs in a browser; these checks need none.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../board/activity.js', import.meta.url), 'utf8');
const page = readFileSync(new URL('../board/app.js', import.meta.url), 'utf8');

/** A declaration of a script as text: from `start` to the first line after it that is `end` on its own. */
function partOf(text, start, end) {
  const from = text.indexOf(start);
  assert.notEqual(from, -1, `the script has no ${start}`);
  const to = text.indexOf(`\n${end}\n`, from);
  assert.notEqual(to, -1, `the part that starts with ${start} does not end with ${end}`);
  return text.slice(from, to + 1 + end.length);
}

/** A part of the page as a function, with what it reads given to it. */
const part = (start, end, given) => vm.runInNewContext(`(${partOf(page, start, end)})`, given);

/** The texts of the page as it reads them: a text of a language out of its file, with its parameters filled — the functions of `app.js` that do it. */
const LOCALES = new URL('../board/locales/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, LOCALES), 'utf8'));
const tables = new Map(['zh-CN', 'en-US'].map((code) => [code, readJson(`${code}.json`)]));
const message = part('function message(tables, lang, key, args) {', '}', { lookup: part('function lookup(table, key) {', '}', {}), fill: part('function fill(text, args = {}) {', '}', {}) });
const text = (lang) => (key, args) => message(tables, lang, key, args);
const levelIcon = part('function levelIcon(code) {', '}', {});

/** The activity center as a module in a realm of its own: what it exports, with what a browser gives a module. */
const activity = vm.runInNewContext(`${source.replace(/^export /gm, '')}\n({ GROUPS, OUTCOMES, dayText, readFilters, filtersQuery, visibleSessions, emptyData, createActivity })`, { URLSearchParams });

/** What comes out of the other realm is compared as plain data. */
const plain = (value) => JSON.parse(JSON.stringify(value));

test('活动页：the script of the activity center is whole — Node reads it to its end without a complaint', () => {
  const checked = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: source, encoding: 'utf8' });
  assert.equal(checked.status, 0, checked.stderr);
});

test('活动页：the script of the activity center runs from its first line to its last, and gives the page what it needs to draw the activity center', () => {
  // The page imports the module; a module that cannot be read leaves the page blank.
  assert.match(page, /^import \{ createActivity, filtersQuery, readFilters \} from '\.\/activity\.js';$/m);
  for (const name of ['createActivity', 'readFilters', 'filtersQuery', 'visibleSessions', 'dayText', 'emptyData']) assert.equal(typeof activity[name], 'function', `${name} is not given`);
  assert.deepEqual(plain(activity.GROUPS), ['queued', 'running', 'ended']);
  assert.deepEqual(plain(activity.OUTCOMES), ['success', 'unnecessary', 'rejected', 'changed', 'failed', 'timeout', 'cancelled', 'interrupted']);
  // The page asks for the module at once, with its own script; the service hands the module out as it lies, as the script of the page.
  assert.match(readFileSync(new URL('../board/index.html', import.meta.url), 'utf8'), /<link rel="modulepreload" href="\/activity\.js">/);
  const server = readFileSync(new URL('../scripts/lib/board/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /\['\/activity\.js', \['activity\.js', 'text\/javascript; charset=utf-8'\]\]/);
  assert.match(server, /if \(pathname === '\/activity' \|\| pathname === '\/activity\/'\) return true;/);
});

/** A call of `h` for a test: what it was asked to make — the tag, its attributes and its children, as the maker of the page leaves out what is `null`, `undefined` and `false`. */
function fakeH(tag, attrs, ...children) {
  return { tag, attrs: Object.fromEntries(Object.entries(attrs ?? {}).filter(([, value]) => value !== null && value !== undefined && value !== false)), children: children.flat(Infinity).filter((child) => child !== null && child !== false && child !== undefined) };
}

/** The text a drawn element holds: the text of its children in their order. */
const textOf = (node) => (typeof node === 'object' && node !== null ? node.children.map(textOf).join('') : String(node));

/** A drawn element and every element under it, in the order of the document. */
function allOf(node) {
  if (typeof node !== 'object' || node === null) return [];
  return [node, ...node.children.flatMap(allOf)];
}

/** The drawn elements that carry a testid, in the order of the document. */
const byTestid = (node, testid) => allOf(node).filter((element) => element.attrs['data-testid'] === testid);

/** The options of a menu of the filters, as the page draws them: the value, whether it is chosen, and its text. */
const optionsOf = (node, testid) =>
  allOf(byTestid(node, testid)[0])
    .filter((element) => element.tag === 'option')
    .map((option) => [option.attrs.value, option.attrs.selected === true || option.attrs.selected === '' ? true : undefined, textOf(option)]);

// The sessions of the activity center as the service states them for a board with two sessions that run and two that ended today — the sessions STEP4D.4.5 puts in place —, the tree of the entries they are about, and the entries in progress from outside the board.
const NOW = new Date('2026-12-22T10:00:00').getTime();
const at = (ms) => new Date(ms).toISOString();
const minute = 60 * 1000;
const entry = {
  'i-task-1-1': { code: 'TASK1.1', kind: 'task', title: '任务甲一', work: { source: 'cli', sessionId: 'ide-1' } },
  'i-task-1-2': { code: 'TASK1.2', kind: 'task', title: '任务甲二', work: null },
  'i-task-2-1': { code: 'TASK2.1', kind: 'task', title: '任务乙一', work: null },
  'i-task-2-2': { code: 'TASK2.2', kind: 'task', title: '任务乙二', work: null },
  'i-step-1-1-1': { code: 'STEP1.1.1', kind: 'step', title: '步骤甲一一', work: null },
};
const lookup = Object.fromEntries(
  Object.entries(entry).map(([id, item]) => [id, { requirement: { code: 'REQ001', title: '演示需求', reserved: false }, entry: item, parent: null }]),
);
const session = (id, itemId, action, group, status, stage, outcome, extra) => ({ id, itemId, code: entry[itemId].code, kind: entry[itemId].kind, action, group, status, stage, outcome, batchId: null, agentSessionId: null, startedAt: at(NOW - 30 * minute), endedAt: status === 'ended' ? at(NOW - 20 * minute) : null, attention: false, detail: {}, ...extra });
const SESSIONS = {
  groups: {
    queued: [],
    running: [
      session('s-run', 'i-task-1-2', 'review', 'status', 'running', 'evaluating', null, { batchId: 'b-1', agentSessionId: 'agent-1', detail: { request: { action: 'review', code: 'TASK1.2', note: null, reason: null, batch: null }, stages: [{ stage: 'waiting', at: at(NOW - 30 * minute) }, { stage: 'evaluating', at: at(NOW - 29 * minute) }], outcome: null } }),
      session('s-confirm', 'i-task-1-1', 'align-progress', 'proposal', 'running', 'confirming', null, {
        batchId: 'b-1',
        attention: true,
        detail: { request: { action: 'align-progress', code: 'TASK1.1', note: null, reason: null, batch: 'b-1' }, stages: [{ stage: 'waiting', at: at(NOW - 30 * minute) }, { stage: 'evaluating', at: at(NOW - 28 * minute) }, { stage: 'confirming', at: at(NOW - 25 * minute) }], conclusion: { conclusion: 'needs_human', reason: 'STEP1.1.1 未勾选', suggestion: '先核对这一步', proposal: [{ code: 'STEP1.1.1', status: 'done' }] }, outcome: null },
      }),
    ],
    ended: [
      session('s-ok', 'i-task-2-1', 'complete', 'status', 'ended', null, 'success', {
        batchId: 'b-1',
        agentSessionId: 'agent-2',
        // The usage of its turns as the service reads it from the store: the turn that was read, and the one whose calls were not all read.
        usage: { turns: [{ turn: 1, startedAt: at(NOW - 29 * minute), endedAt: at(NOW - 27 * minute), model: 'glm-5.4', calls: 2, inputTokens: 1200, cacheHitTokens: 300, cacheMissTokens: 900, outputTokens: 240, thinkingTokens: 40, credit: 1.5, modelMs: 21000, complete: true }, { turn: 2, startedAt: at(NOW - 27 * minute), endedAt: at(NOW - 26 * minute), model: 'glm-5.4', calls: 1, inputTokens: 500, cacheHitTokens: 500, cacheMissTokens: 0, outputTokens: 10, thinkingTokens: 0, credit: null, modelMs: 2000, complete: false }], failure: null },
        detail: {
          request: { action: 'complete', code: 'TASK2.1', note: '请核对步骤', reason: null, batch: 'b-1' },
          stages: [{ stage: 'waiting', at: at(NOW - 30 * minute) }, { stage: 'evaluating', at: at(NOW - 29 * minute) }, { stage: 'committing', at: at(NOW - 27 * minute) }, { stage: 'verifying', at: at(NOW - 26 * minute) }],
          conclusion: { conclusion: 'execute', reason: '', suggestion: '' },
          commands: [{ command: 'git status --porcelain', output: '' }],
          diff: { files: ['.asdm/workspace/backlogs/REQ001/REQ001-FT01-alpha.md'] },
          verification: { ok: true, checks: { status: true, store: true, check: true, files: true } },
          outcome: 'success',
          reevaluations: 0,
        },
      }),
      session('s-rejected', 'i-task-2-2', 'start', 'status', 'ended', null, 'rejected', {
        attention: true,
        detail: { request: { action: 'start', code: 'TASK2.2', note: null, reason: null, batch: null }, stages: [{ stage: 'waiting', at: at(NOW - 30 * minute) }, { stage: 'evaluating', at: at(NOW - 29 * minute) }], conclusion: { conclusion: 'do_not_execute', reason: '上游未完成', suggestion: '先完成 TASK2.1' }, outcome: 'rejected' },
      }),
    ],
  },
  counts: { queued: 0, running: 2, ended: 2 },
  attention: 2,
  concurrency: { evaluating: 1, confirming: 1, committing: 0, executing: 0 },
  limits: { evaluate: 3, run: 2, queue: 20 },
  date: activity.dayText(NOW),
  days: [activity.dayText(NOW)],
};
const OUTSIDE = {
  groups: [
    { sessionId: 'ide-1', entries: [{ code: 'TASK1.1', kind: 'task', title: '任务甲一', actor: 'agent', source: 'cli', sessionId: 'ide-1', startedAt: at(NOW - 60 * minute), hours: 1, overdue: false, lastEvent: { kind: 'status', fromStatus: 'todo', toStatus: 'doing', at: at(NOW - 60 * minute), actor: 'agent', source: 'cli', sessionId: 'ide-1' } }] },
    { sessionId: null, entries: [{ code: 'HOTFIX1', kind: 'hotfix', title: '看板的列太窄', actor: 'agent', source: 'cli', sessionId: null, startedAt: at(NOW - 5 * minute), hours: 0.1, overdue: false, lastEvent: { kind: 'work', fromStatus: null, toStatus: null, at: at(NOW - 5 * minute), actor: 'agent', source: 'cli', sessionId: null } }] },
  ],
  count: 2,
};

/**
 * The activity center with what the page gives it: the sessions and the
 * entries from outside the board above, the filters given, the language
 * given, and a record of what it asks the page to do.
 */
function drawn({ filters = {}, lang = 'zh-CN', sessions = SESSIONS, outside = OUTSIDE, agent = { available: true, version: 'test-agent 0', reason: null, detail: null } } = {}) {
  const calls = [];
  const state = { lang, sessions, outside, agent, activity: { date: null, status: 'all', action: 'all', req: 'all', attention: false, search: '', session: null, ...filters } };
  const note = (name) => (...args) => calls.push([name, ...args]);
  const center = activity.createActivity({
    state,
    h: fakeH,
    t: text(lang),
    svgIcon: (shapes) => ({ tag: 'svg', attrs: { icon: typeof shapes === 'string' ? shapes : '' }, children: [] }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    levelIcon,
    durationText: (hours) => `${Math.round(hours * 60)} min`,
    entryOf: (itemId) => lookup[itemId],
    openEntry: note('openEntry'),
    openOutside: note('openOutside'),
    cancel: note('cancel'),
    cancelBatch: note('cancelBatch'),
    force: note('force'),
    drop: note('drop'),
    completeUpstream: note('completeUpstream'),
    confirmProposal: note('confirmProposal'),
    dropProposal: note('dropProposal'),
    redraw: note('redraw'),
    setFilters: note('setFilters'),
    search: note('search'),
    select: note('select'),
    updateTimers: note('updateTimers'),
    open: note('open'),
  });
  return { center, state, calls, view: center.view() };
}

test('活动页：the filters of the activity page are named by its address, and what the address names wrongly is at its default', () => {
  const { readFilters, filtersQuery, dayText } = activity;
  const defaults = { date: null, status: 'all', action: 'all', req: 'all', attention: false, search: '', session: null };
  // An address without parameters opens the page with every filter at its default.
  assert.deepEqual(plain(readFilters(new URLSearchParams(''))), defaults);
  // A day, a way of ending, an action, a requirement, what needs a person, a search and the session whose detail is open — each as the address names it.
  const filters = { date: '2026-12-20', status: 'ended:rejected', action: 'complete', req: 'REQ001', attention: true, search: 'TASK1.1', session: 's-ok' };
  assert.deepEqual(plain(readFilters(new URLSearchParams('date=2026-12-20&status=ended%3Arejected&action=complete&req=REQ001&attention=1&q=TASK1.1&session=s-ok'))), filters);
  // The address the page writes for filters names the ones that are not at their default, and nothing else.
  assert.equal(filtersQuery(filters).toString(), 'date=2026-12-20&status=ended%3Arejected&action=complete&req=REQ001&attention=1&q=TASK1.1&session=s-ok');
  assert.equal(filtersQuery(defaults).toString(), '');
  assert.equal(filtersQuery({ ...defaults, search: '任务 甲' }).toString(), 'q=%E4%BB%BB%E5%8A%A1+%E7%94%B2');
  // A day that is not a day of the calendar, a status that names nothing and an empty action are at their default.
  assert.deepEqual(plain(readFilters(new URLSearchParams('date=2026-02-30&status=ended%3Aflies&action=&req=&q=&session='))), { ...defaults, req: 'all' });
  assert.deepEqual(plain(readFilters(new URLSearchParams('date=yesterday&status=queued&attention=true'))), { ...defaults, status: 'queued' });
  assert.equal(readFilters(new URLSearchParams('status=ended:timeout')).status, 'ended:timeout');
  // A day is written as the service writes it, in the timezone of this machine.
  assert.equal(dayText(new Date(2026, 11, 22, 0, 5).getTime()), '2026-12-22');
  assert.equal(dayText(new Date(2026, 0, 2, 23, 55).getTime()), '2026-01-02');
});

test('活动页：the filters and the search narrow the sessions — by group or by how they ended, by action, by requirement, by what needs a person, and by the code or the title of the entry', () => {
  const every = [...SESSIONS.groups.running, ...SESSIONS.groups.ended];
  const ids = (filters) => plain(activity.visibleSessions(every, { date: null, status: 'all', action: 'all', req: 'all', attention: false, search: '', session: null, ...filters }, (itemId) => lookup[itemId]).map((session) => session.id));
  assert.deepEqual(ids({}), ['s-run', 's-confirm', 's-ok', 's-rejected']);
  // By group, and — for the sessions that ended — by how they ended.
  assert.deepEqual(ids({ status: 'running' }), ['s-run', 's-confirm']);
  assert.deepEqual(ids({ status: 'ended' }), ['s-ok', 's-rejected']);
  assert.deepEqual(ids({ status: 'ended:rejected' }), ['s-rejected']);
  assert.deepEqual(ids({ status: 'ended:timeout' }), []);
  // By action, by the requirement of the entry, and by what needs a person.
  assert.deepEqual(ids({ action: 'complete' }), ['s-ok']);
  assert.deepEqual(ids({ req: 'REQ001' }), ['s-run', 's-confirm', 's-ok', 's-rejected']);
  assert.deepEqual(ids({ req: 'REQ002' }), []);
  assert.deepEqual(ids({ attention: true }), ['s-confirm', 's-rejected']);
  // By the code or the title of the entry, as it is typed — in either case, and with blank space around it; a session whose entry the tree does not hold is found by its code alone.
  assert.deepEqual(ids({ search: 'task1.1' }), ['s-confirm']);
  assert.deepEqual(ids({ search: '任务' }), ['s-run', 's-confirm', 's-ok', 's-rejected']);
  assert.deepEqual(ids({ search: ' 乙一 ' }), ['s-ok']);
  assert.deepEqual(ids({ search: '甲一' }), ['s-confirm']);
  assert.deepEqual(plain(activity.visibleSessions([{ id: 's-x', itemId: 'i-gone', code: 'TASK9.9', action: 'review', status: 'running', outcome: null, attention: false }], { status: 'all', action: 'all', req: 'all', attention: false, search: '9.9' }).map((session) => session.id)), ['s-x']);
  assert.deepEqual(plain(activity.visibleSessions([{ id: 's-x', itemId: 'i-gone', code: 'TASK9.9', action: 'review', status: 'running', outcome: null, attention: false }], { status: 'all', action: 'all', req: 'REQ001', attention: false, search: '' })), []);
  // The filters combine.
  assert.deepEqual(ids({ status: 'ended', action: 'start', attention: true }), ['s-rejected']);
  assert.deepEqual(ids({ action: 'complete', search: 'TASK1.1' }), []);
});

test('活动页：the page shows the overview — how many sessions stand in each group, how many need a person, whether the agent command line is there and how many sessions run at each stage —, the filters, and the three groups with their rows', () => {
  const { view, state } = drawn();
  assert.equal(view.attrs['data-testid'], 'activity-view');
  // The overview: the numbers of the three groups, the number of what needs a person, the agent command line and the concurrency.
  assert.deepEqual(byTestid(view, 'activity-stat').map((stat) => [stat.attrs['data-group'], textOf(stat)]), [['queued', '0排队中'], ['running', '2执行中'], ['ended', '2已结束']]);
  assert.deepEqual([textOf(byTestid(view, 'attention-count')[0]), byTestid(view, 'attention')[0].attrs.class], ['2', 'activity-attention']);
  assert.deepEqual([byTestid(view, 'agent-state')[0].attrs['data-state'], textOf(byTestid(view, 'agent-state')[0])], ['available', 'agent 命令行可用']);
  assert.deepEqual(['evaluating', 'executing', 'committing'].map((name) => textOf(byTestid(view, `concurrency-${name}`)[0])), ['评估 1/3', '执行 0/2', '写入 0']);
  // The agent command line that is not there is said with its reason; one that is still being checked is said so.
  assert.equal(byTestid(drawn({ agent: { available: false, version: null, reason: 'command', detail: null } }).view, 'agent-state')[0].attrs['data-state'], 'unavailable');
  assert.equal(textOf(byTestid(drawn({ agent: { available: false, version: null, reason: 'command', detail: null } }).view, 'agent-state')[0]), 'agent 命令行不可用：command');
  assert.equal(byTestid(drawn({ agent: null }).view, 'agent-state')[0].attrs['data-state'], 'checking');
  assert.equal(textOf(byTestid(drawn({ agent: { available: null } }).view, 'agent-state')[0]), '正在检查 agent 命令行');
  // Nothing needs a person: the number is said in passing.
  assert.equal(byTestid(drawn({ sessions: { ...SESSIONS, attention: 0 } }).view, 'attention')[0].attrs.class, 'activity-attention is-clear');
  // The filters and the search: what needs a person, the status with the ways of ending, the action, the requirement, the day of the history, and the search.
  const toolbar = byTestid(view, 'activity-toolbar')[0];
  assert.deepEqual([byTestid(toolbar, 'attention-filter')[0].tag, byTestid(toolbar, 'attention-filter')[0].attrs.type, byTestid(toolbar, 'session-search')[0].attrs.placeholder], ['input', 'checkbox', '按编号或标题搜索']);
  const options = (testid) => optionsOf(toolbar, testid);
  // The status offers the groups, and the sessions that ended by how they ended — under their group.
  const status = byTestid(toolbar, 'session-status')[0];
  const group = status.children.find((child) => child.tag === 'optgroup');
  assert.equal(group.attrs.label, '已结束');
  assert.deepEqual(
    options('session-status'),
    [
      ['all', true, '全部'],
      ['queued', undefined, '排队中'],
      ['running', undefined, '执行中'],
      ...activity.OUTCOMES.map((outcome) => [`ended:${outcome}`, undefined, text('zh-CN')(`sessionStates.${outcome}`)]),
    ],
  );
  // The actions and the requirements that the sessions name, and the days of the history: today, yesterday, and the days the service states — each once.
  // The actions are offered in the order of their groups, and by their name within a group.
  assert.deepEqual(options('session-action'), [['all', true, '全部动作'], ['complete', undefined, '完成'], ['review', undefined, '复核'], ['start', undefined, '开始'], ['align-progress', undefined, '对齐进度']]);
  assert.deepEqual(options('session-req'), [['all', true, '全部需求'], ['REQ001', undefined, 'REQ001 演示需求']]);
  const today = activity.dayText(Date.now());
  const yesterday = activity.dayText(Date.now() - 24 * 60 * 60 * 1000);
  assert.deepEqual(options('session-date'), [['', true, '今天'], [yesterday, undefined, '昨天'], ...(today === '2026-12-22' || yesterday === '2026-12-22' ? [] : [['2026-12-22', undefined, '2026-12-22']])]);
  // A filter the address names that the sessions no longer offer stays chosen.
  const kept = drawn({ filters: { action: 'draft', req: 'REQ007', date: '2026-12-01' } }).view;
  assert.deepEqual(optionsOf(kept, 'session-action').slice(0, 2), [['all', undefined, '全部动作'], ['draft', true, '起草文档']]);
  assert.deepEqual(optionsOf(kept, 'session-req').slice(0, 2), [['all', undefined, '全部需求'], ['REQ007', true, 'REQ007']]);
  assert.deepEqual(optionsOf(kept, 'session-date').find(([, chosen]) => chosen), ['2026-12-01', true, '2026-12-01']);
  // The three groups, in their order, with the sessions each holds; a group that holds none says so.
  const groups = byTestid(view, 'session-group');
  assert.deepEqual(groups.map((group) => [group.attrs['data-group'], byTestid(group, 'session-row').length, textOf(byTestid(group, 'group-count')[0])]), [['queued', 0, '0'], ['running', 2, '2'], ['ended', 2, '2']]);
  assert.equal(textOf(groups[0].children.find((child) => child.tag === 'p')), '这一组里没有会话');
  // A row states the session, its entry, how it stands — by how it ended once it ended —, its action, its stage, and the batch it belongs to.
  assert.deepEqual(
    byTestid(view, 'session-row').map((row) => [row.attrs['data-session'], row.attrs['data-code'], row.attrs['data-status'], row.attrs['data-action'], row.attrs['data-stage'] ?? null, row.attrs['data-batch'] ?? null]),
    [['s-run', 'TASK1.2', 'running', 'review', 'evaluating', 'b-1'], ['s-confirm', 'TASK1.1', 'running', 'align-progress', 'confirming', 'b-1'], ['s-ok', 'TASK2.1', 'success', 'complete', null, 'b-1'], ['s-rejected', 'TASK2.2', 'rejected', 'start', null, null]],
  );
  const [run, confirm, ok, rejected] = byTestid(view, 'session-row');
  const cells = (row) => row.children[0].children;
  assert.deepEqual(cells(run).map((cell) => cell.attrs.class), ['session-state state-running', 'session-action', 'session-entry-link', 'session-time', 'session-elapsed', 'session-stage']);
  assert.deepEqual(cells(run).slice(0, 2).map(textOf), ['执行中', '复核']);
  assert.deepEqual([textOf(byTestid(run, 'session-entry')[0]), byTestid(run, 'session-entry')[0].attrs['data-code']], ['TASK1.2任务甲二', 'TASK1.2']);
  assert.deepEqual(cells(run).slice(3).map(textOf), [`发起于 ${new Date(at(NOW - 30 * minute)).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`, '', '评估中']);
  // A session that runs states the time it took so far with a timer the page draws again now and then.
  const timer = cells(run)[4].children[0];
  assert.deepEqual([timer.attrs['data-testid'], timer.attrs['data-started']], ['work-timer', at(NOW - 30 * minute)]);
  assert.equal(textOf(cells(ok)[4]), '用时 10 min');
  // A session that waits for a person carries the mark; one that ended states when it ended; one that waits in the queue states its place.
  assert.deepEqual([cells(confirm)[5].attrs.class, byTestid(run, 'work-timer').length], ['session-stage is-attention', 1]);
  assert.ok(textOf(cells(ok)[5]).startsWith('结束于 '));
  const queued = drawn({ sessions: { ...SESSIONS, groups: { ...SESSIONS.groups, queued: [session('s-q1', 'i-step-1-1-1', 'review', 'status', 'queued', 'waiting', null), session('s-q2', 'i-task-1-2', 'review', 'status', 'queued', 'waiting', null, { batchId: 'b-2' }), session('s-q3', 'i-task-1-2', 'review', 'status', 'queued', 'waiting', null, { batchId: 'b-2' })] } } }).view;
  assert.deepEqual(byTestid(queued, 'session-row').slice(0, 3).map((row) => textOf(row.children[0].children[5])), ['排队第 1 位', '排队第 2 位', '排队第 3 位']);
  // Nothing is selected: no detail is open.
  assert.deepEqual([byTestid(view, 'session-detail').length, byTestid(view, 'activity-body')[0].attrs.class], [0, 'activity-body']);
});

test('活动页：a click on a row opens its detail, the way to the entry opens the page of the entry, and a session or a batch is cancelled through the page — without a dialog', () => {
  const { view, calls } = drawn();
  const [run, confirm, ok, rejected] = byTestid(view, 'session-row');
  const click = (element) => element.attrs.onclick({ stopPropagation: () => {} });
  // A session that waits or runs can be cancelled; one that ended cannot, nor one that is being written or verified.
  assert.deepEqual(byTestid(view, 'cancel-session').map((button) => button.attrs['data-session']), ['s-run', 's-confirm']);
  click(byTestid(run, 'cancel-session')[0]);
  assert.deepEqual(calls.splice(0).map(([name, session]) => [name, session.id]), [['cancel', 's-run']]);
  // The sessions of a batch that have not ended are cancelled together — the button stands on each of their rows; a batch with one such session offers no button for the batch.
  assert.deepEqual(byTestid(view, 'cancel-batch').map((button) => [button.attrs['data-batch'], textOf(button)]), [['b-1', '整批取消'], ['b-1', '整批取消']]);
  click(byTestid(confirm, 'cancel-batch')[0]);
  assert.deepEqual(calls.splice(0), [['cancelBatch', 'b-1']]);
  const writing = drawn({ sessions: { ...SESSIONS, groups: { queued: [], running: [session('s-write', 'i-task-1-2', 'complete', 'status', 'running', 'committing', null), session('s-verify', 'i-task-1-1', 'complete', 'status', 'running', 'verifying', null)], ended: SESSIONS.groups.ended } } }).view;
  assert.deepEqual(byTestid(writing, 'cancel-session'), []);
  // The way to the entry of a session opens the page of that entry.
  click(byTestid(ok, 'session-entry')[0]);
  assert.deepEqual(calls.splice(0), [['openEntry', 'i-task-2-1']]);
  // A click on the row — on its line, or on its button — selects the session; the cancellation and the way to the entry do not.
  ok.attrs.onclick({ stopPropagation: () => {} });
  ok.children[0].attrs.onclick({ stopPropagation: () => {} });
  assert.deepEqual(calls.splice(0), [['select', 's-ok'], ['select', 's-ok']]);
  // Nothing in the activity center opens a dialog, writes a status, or calls the interface itself: the one write goes through the page.
  const code = source
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
  assert.doesNotMatch(code, /showModal|dialog|api\(|\/status|\/actions|\/sessions\/confirm/);
  assert.match(page, /api\('\/sessions\/cancel', \{ method: 'POST', body: \{ id: session\.id \} \}\)/);
  assert.match(page, /api\('\/sessions\/cancel', \{ method: 'POST', body: \{ batch \} \}\)/);
});

test('活动页：the detail of a session shows its whole record — the request, the time of each stage, the conclusion, what was run and what it changed, the verification, the usage, the identifiers and the end', () => {
  const { view, center, state, calls } = drawn({ filters: { session: 's-ok' } });
  const detail = byTestid(view, 'session-detail')[0];
  assert.equal(detail.attrs['data-session'], 's-ok');
  assert.equal(byTestid(view, 'activity-body')[0].attrs.class, 'activity-body has-detail');
  assert.equal(center.hasDetail(), true);
  // The row of the selected session is marked.
  assert.equal(byTestid(view, 'session-row').find((row) => row.attrs['data-session'] === 's-ok').attrs.class, 'session-row is-selected');
  // Each part of the record stands under its heading; the values of the record are all in the detail.
  const headings = allOf(detail)
    .filter((element) => element.tag === 'h3')
    .map(textOf);
  assert.deepEqual(headings, ['请求', '各阶段的时间', 'agent 的结论与理由', '执行过的命令与输出', '前后差异', '校验结果', '每一轮的用量', '标识', '结束', '记录的其余部分']);
  const shown = textOf(detail);
  for (const value of ['完成 · 状态动作', 'TASK2.1 任务乙一', '请核对步骤', 'b-1', '评估中', '写入中', '校验中', '可以执行', 'git status --porcelain', 'REQ001-FT01-alpha.md', '"ok": true', 's-ok', 'agent-2', '成功', '结束时间', '"reevaluations": 0']) assert.ok(shown.includes(value), `the detail does not show ${value}`);
  // The usage of every turn is a row of its own: the number of the turn, its tokens with the part of the input that came from the cache and the part that did not, its output with the part that was reasoning, how many calls it made and with which model, how long they took and its credit — or that the command line stated none. A turn whose calls were not all read is marked as incomplete.
  const turns = byTestid(detail, 'usage-turn');
  assert.deepEqual(turns.map((turn) => [String(turn.attrs['data-turn']), turn.attrs['data-complete'], textOf(turn)]), [
    ['1', 'true', '第 1 轮输入 1200（缓存命中 300、未命中 900） · 输出 240（思考 40）模型调用 2 次 · glm-5.4 · 耗时 21 秒 · 额度 1.5'],
    ['2', 'false', '第 2 轮输入 500（缓存命中 500、未命中 0） · 输出 10（思考 0）模型调用 1 次 · glm-5.4 · 耗时 2 秒 · 额度：命令行没有给出不完整：这一轮的模型调用没有全部读到'],
  ]);
  assert.equal(byTestid(detail, 'usage-failed').length, 0);
  // A conversation whose usage could not be read states why under the same heading; a session with no turn read states nothing of the usage.
  const unread = byTestid(drawn({ filters: { session: 's-ok' }, sessions: { ...SESSIONS, groups: { ...SESSIONS.groups, ended: SESSIONS.groups.ended.map((one) => (one.id === 's-ok' ? { ...one, usage: { turns: [], failure: '/records/agent-2.jsonl: line 3 is not JSON' } } : one)) } } }).view, 'session-detail')[0];
  assert.equal(textOf(byTestid(unread, 'usage-failed')[0]), '用量没有读到：/records/agent-2.jsonl: line 3 is not JSON');
  assert.equal(byTestid(unread, 'usage-turn').length, 0);
  const none = byTestid(drawn({ filters: { session: 's-rejected' }, sessions: { ...SESSIONS, groups: { ...SESSIONS.groups, ended: SESSIONS.groups.ended.map((one) => (one.id === 's-rejected' ? { ...one, usage: { turns: [], failure: null } } : one)) } } }).view, 'session-detail')[0];
  assert.equal(allOf(none).some((element) => element.tag === 'h3' && textOf(element) === '每一轮的用量'), false);
  // The words come from the files of both languages.
  const english = textOf(byTestid(drawn({ filters: { session: 's-ok' }, lang: 'en-US' }).view, 'session-detail')[0]);
  for (const value of ['Turn 1', 'Input 1200 (cache hits 300, misses 900)', 'Output 240 (reasoning 40)', '2 model call(s)', 'glm-5.4', 'Credit 1.5', 'Credit: none stated by the command line', 'Incomplete: not every model call of the turn was read']) assert.ok(english.includes(value), `the usage in English does not show ${value}`);
  // The stages state when each began, and the identifiers are named.
  const stages = allOf(detail).find((element) => element.attrs.class === 'session-stages');
  assert.deepEqual(stages.children.map((stage) => [textOf(stage.children[0]), stage.children[1].attrs.datetime]), [['等待名额', at(NOW - 30 * minute)], ['评估中', at(NOW - 29 * minute)], ['写入中', at(NOW - 27 * minute)], ['校验中', at(NOW - 26 * minute)]]);
  // A session that was refused states the reason and the suggestion of the agent; one that waits for a person states what it proposed.
  const refused = textOf(byTestid(drawn({ filters: { session: 's-rejected' } }).view, 'session-detail')[0]);
  for (const value of ['不建议执行', '上游未完成', '先完成 TASK2.1', '被拒绝', '结束方式']) assert.ok(refused.includes(value), `the detail of a refused session does not show ${value}`);
  const waiting = textOf(byTestid(drawn({ filters: { session: 's-confirm' } }).view, 'session-detail')[0]);
  for (const value of ['需要人来决定', 'STEP1.1.1 未勾选', '先核对这一步', '"code": "STEP1.1.1"']) assert.ok(waiting.includes(value), `the detail of a session that waits does not show ${value}`);
  // Closing the detail asks the page to select none.
  byTestid(detail, 'close-detail')[0].attrs.onclick();
  assert.deepEqual(calls.splice(0), [['select', null]]);
  // A session the address names that is not shown opens no detail.
  assert.equal(drawn({ filters: { session: 's-gone' } }).center.hasDetail(), false);
  // The part of the page that changes with the filters and the sessions is drawn on its own: the groups, the entries from outside the board, and the detail.
  const [groups, detailAgain] = center.body();
  assert.equal(groups.attrs['data-testid'], 'activity-list');
  assert.equal(detailAgain.attrs['data-testid'], 'session-detail');
  assert.equal(state.activity.session, 's-ok');
});

test('活动页：the detail of a session an agent executes shows the step it is at, every tool it called in a row of its own, what its work left — the files with their lines, what lies outside the documents, the entries added —, the check of completion, the conversation record it keeps and what the agent said; its row states the step beside the stage', () => {
  const stages = [{ stage: 'waiting', at: at(NOW - 30 * minute) }, { stage: 'executing', at: at(NOW - 29 * minute) }];
  const running = session('s-exec', 'i-task-1-1', 'execute', 'execution', 'running', 'executing', null, {
    agentSessionId: 'agent-9',
    detail: {
      request: { action: 'execute', code: 'TASK1.1', note: null, reason: null, batch: null },
      stages,
      outcome: null,
      claim: { refused: false, forced: false },
      commands: [
        { toolCallId: 'c-1', title: 'Write', kind: 'edit', input: { file_path: 'x.md', content: 'record' }, output: 'written', permission: false, turn: 1 },
        { toolCallId: 'c-2', title: 'Bash', kind: 'execute', input: { command: 'echo alpha-one' }, output: 'alpha-one', permission: true, turn: 1 },
      ],
      execution: { step: 2, turns: 1, phase: 'model_streaming', text: '', limited: false },
    },
  });
  const ended = session('s-drafted', 'i-task-1-2', 'draft', 'execution', 'ended', null, 'success', {
    agentSessionId: 'agent-10',
    detail: {
      request: { action: 'draft', code: 'TASK1.2', note: null, reason: null, batch: null },
      stages: [...stages, { stage: 'verifying', at: at(NOW - 26 * minute) }],
      outcome: 'success',
      execution: { step: 1, turns: 2, phase: 'idle', text: '追加了 HOTFIX2', limited: false },
      commands: [{ toolCallId: 'c-3', title: 'Write', kind: 'edit', input: { file_path: 'REQ001-Hotfix-demo.md' }, output: '', permission: false, turn: 1 }],
      completion: { by: 'children-done', line: 'TASK1.1：🔶 进行中 → ✅ 已完成', verification: { ok: true, checks: {} } },
      result: {
        changed: [
          { path: '.asdm/workspace/backlogs/REQ001/REQ001-Hotfix-demo.md', document: true, diff: { added: ['## HOTFIX2：列太窄', ''], removed: ['## 当前条目'] } },
          { path: 'src/board/x.js', document: false },
        ],
        outside: ['src/board/x.js'],
        ledger: true,
        entries: [{ code: 'HOTFIX2', kind: 'hotfix', path: '.asdm/workspace/backlogs/REQ001/REQ001-Hotfix-demo.md', title: '列太窄' }],
        check: { ok: true, lines: [] },
      },
      record: { kept: true, agentSessionId: 'agent-10', file: '/users/me/.codebuddy/projects/ws/agent-10.jsonl' },
    },
  });
  const data = { ...SESSIONS, groups: { queued: [], running: [running], ended: [ended] }, counts: { queued: 0, running: 1, ended: 1 } };
  const { view } = drawn({ filters: { session: 's-exec' }, sessions: data });
  // The row of the session that runs states the step beside its stage; the row of the one that ended states when.
  const rowOf = (id) => byTestid(view, 'session-row').find((row) => row.attrs['data-session'] === id);
  assert.equal(textOf(allOf(rowOf('s-exec')).find((element) => element.attrs.class === 'session-stage')), '执行中 · 进行到第 2 步');
  assert.match(textOf(allOf(rowOf('s-drafted')).find((element) => element.attrs.class === 'session-stage')), /^结束于 /);
  // While it runs: the step it is at, the turns, the phase, and every tool in a row of its own — its name, what it was given and what it produced.
  const detail = byTestid(view, 'session-detail')[0];
  assert.equal(textOf(byTestid(detail, 'executing-step')[0]), '进行到第 2 步');
  const rows = byTestid(detail, 'command-row');
  assert.deepEqual(rows.map((row) => row.attrs['data-tool']), ['Write', 'Bash']);
  assert.deepEqual(rows.map(textOf), ['Write{\n  "file_path": "x.md",\n  "content": "record"\n}written', 'Bash{\n  "command": "echo alpha-one"\n}alpha-one命令行请求过权限，已允许']);
  const shown = textOf(detail);
  for (const value of ['进度', '1 轮', '输出中', '执行过的命令与输出']) assert.ok(shown.includes(value), `the detail does not show ${value}`);
  for (const value of ['产出', '结束后的完成核对', '对话记录', '记录的其余部分']) assert.equal(shown.includes(value), false, `the detail of a session that runs shows ${value} before there is any`);
  // Once it ended: what the work left, the check of completion, the conversation record and what the agent said — and nothing of the record is left to "the rest".
  const done = byTestid(drawn({ filters: { session: 's-drafted' }, sessions: data }).view, 'session-detail')[0];
  assert.equal(textOf(byTestid(done, 'executing-step')[0]), '共做了 1 步');
  // The blank line the document gained is not shown.
  assert.deepEqual(byTestid(done, 'changed-file').map((file) => [file.attrs['data-document'], textOf(file)]), [['true', '.asdm/workspace/backlogs/REQ001/REQ001-Hotfix-demo.md+ ## HOTFIX2：列太窄− ## 当前条目'], ['false', 'src/board/x.js']]);
  assert.deepEqual(byTestid(done, 'outside-files').map(textOf), ['src/board/x.js']);
  assert.deepEqual(byTestid(done, 'added-entry').map((entry) => [entry.attrs['data-code'], textOf(entry)]), [['HOTFIX2', 'HOTFIX2 列太窄']]);
  assert.equal(textOf(byTestid(done, 'record-kept')[0]), '记录文件保留：/users/me/.codebuddy/projects/ws/agent-10.jsonl');
  const text = textOf(done);
  for (const value of ['产出', '新追加的条目', '文档之外的变化', '结束后的完成核对', '下级都已完成：看板直接写入完成', 'TASK1.1：🔶 进行中 → ✅ 已完成', '对话记录', 'agent 的说明', '追加了 HOTFIX2', 'agent-10']) assert.ok(text.includes(value), `the detail does not show ${value}`);
  assert.equal(text.includes('记录的其余部分'), false);
  // The words come from the files of both languages.
  const english = textOf(byTestid(drawn({ filters: { session: 's-exec' }, sessions: data, lang: 'en-US' }).view, 'session-detail')[0]);
  for (const value of ['At step 2', 'Progress', '1 turns', 'answering']) assert.ok(english.includes(value), `the detail in English does not show ${value}`);
});

test('活动页：the entries in progress from outside the board are a group of their own — read only, by the session the work session names, the ones that name none last — and are not counted among the sessions', () => {
  const { view, calls } = drawn();
  const group = byTestid(view, 'outside-group')[0];
  assert.ok(textOf(group.children[0]).includes('看板之外发起的条目'));
  // Each row names its entry; the groups are by the session, the one without an identifier comes last.
  assert.deepEqual(byTestid(group, 'outside-row').map((row) => row.attrs['data-code']), ['TASK1.1', 'HOTFIX1']);
  const sessions = allOf(group).filter((element) => element.attrs.class === 'outside-session');
  assert.deepEqual(sessions.map((session) => session.attrs['data-session'] ?? null), ['ide-1', null]);
  // A row states when the work began, what happened to the entry last, and the session — or that there is none.
  const [claimed, byHand] = byTestid(group, 'outside-row');
  const metas = (row) => row.children.filter((child) => child.attrs.class === 'outside-meta').map(textOf);
  assert.deepEqual(metas(claimed), [`开始于 ${new Date(at(NOW - 60 * minute)).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`, `状态变为 进行中 · ${new Date(at(NOW - 60 * minute)).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`, '会话标识 ide-1']);
  assert.deepEqual(metas(byHand), [`开始于 ${new Date(at(NOW - 5 * minute)).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`, `开始计时 · ${new Date(at(NOW - 5 * minute)).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`, '会话标识 没有会话标识']);
  assert.equal(textOf(sessions[1].children[0]), '没有会话标识');
  // The way to the entry opens its page by its code; the group offers no cancellation.
  byTestid(claimed, 'session-entry')[0].attrs.onclick({ stopPropagation: () => {} });
  assert.deepEqual(plain(calls.splice(0)), [['openOutside', { code: 'TASK1.1', title: '任务甲一' }]]);
  assert.deepEqual(byTestid(group, 'cancel-session'), []);
  // The rows from outside the board are not among the sessions, and the number of the group counts them apart.
  assert.deepEqual(byTestid(view, 'session-row').map((row) => row.attrs['data-code']), ['TASK1.2', 'TASK1.1', 'TASK2.1', 'TASK2.2']);
  assert.equal(byTestid(view, 'session-group').flatMap((group) => byTestid(group, 'group-count')).map(textOf).join(''), '022');
  // No entry from outside the board: the group says so.
  assert.equal(textOf(byTestid(drawn({ outside: { groups: [], count: 0 } }).view, 'outside-group')[0].children[1]), '没有在看板之外发起的条目');
});

test('活动页：the way to the activity center stands at the top of every page — the number of the sessions that have not ended, and the mark of what needs a person', () => {
  const { center, calls } = drawn();
  const away = center.link({ active: false, running: 3, attention: 2 });
  assert.deepEqual([away.tag, away.attrs.type, away.attrs['data-testid'], away.attrs['data-running'], away.attrs['data-attention'], textOf(away)], ['button', 'button', 'activity-link', '3', '2', '活动3']);
  assert.equal(textOf(byTestid(away, 'activity-count')[0]), '3');
  assert.equal(byTestid(away, 'activity-mark')[0].attrs.title, '有 2 件事需要你处理');
  away.attrs.onclick();
  assert.deepEqual(calls.splice(0), [['open']]);
  // On the activity page the way is the page that is open: no button, marked as the current page.
  const here = center.link({ active: true, running: 0, attention: 0 });
  assert.deepEqual([here.tag, here.attrs.type, here.attrs['aria-current'], here.attrs.class, byTestid(here, 'activity-count').length, byTestid(here, 'activity-mark').length], ['span', undefined, 'page', 'tab is-active', 0, 0]);
  // What the way states besides its name is drawn on its own as well, when the page is not drawn again.
  assert.deepEqual(plain(center.marks({ running: 2, attention: 1 }).map((mark) => mark?.attrs['data-testid'] ?? null)), ['activity-count', 'activity-mark']);
  // The page keeps the way and the title of the tab in step with the service — also when the page itself is not drawn again —, reads the sessions with the workspace, and goes to the activity page by its route.
  assert.match(page, /^const ACTIVITY_ROUTE = '\/activity';$/m);
  assert.match(page, /if \(event === 'change' \|\| event === 'session'\) refresh\(\);/);
  assert.match(page, /read\('sessions', \`\/sessions\$\{day\}\`\), read\('outside', '\/outside'\)/);
  assert.match(page, /function updateActivityMarks\(\) \{/);
  assert.match(page, /activity\.link\(\{ active: state\.view === 'activity', \.\.\.activityNumbers\(\) \}\)/);
  assert.match(page, /return `\$\{attention > 0 \? `\(\$\{attention\}\) ` : ''\}\$\{name === '' \? '' : `\$\{name\} · `\}\$\{t\('title'\)\}`;/);
  assert.match(page, /main\.replaceChildren\(state\.view === 'detail' \? detailView\(requirement\) : state\.view === 'activity' \? activity\.view\(\) : planView\(\)\);/);
  assert.match(page, /if \(isActivityRoute\(\)\) state\.activity = readFilters\(new URLSearchParams\(window\.location\.search\)\);/);
});

test('活动页：every word the activity center shows is in the files of its two languages, in the language of the page, and no word is written anywhere else', () => {
  // The keys of the texts the activity center names: a literal in a call of t(), and the keys a template names — a group, a state, a stage, an action, a group of actions, a conclusion, a decision or an event.
  const keysOf = (table, prefix = '') => Object.entries(table).flatMap(([key, value]) => (value !== null && typeof value === 'object' ? keysOf(value, `${prefix}${key}.`) : [`${prefix}${key}`])).sort();
  for (const [lang, table] of tables) {
    // The page drawn with the sessions above, in the language, with a session selected: no text is the key it was looked up by.
    for (const view of [drawn({ lang }).view, drawn({ lang, filters: { session: 's-ok' } }).view, drawn({ lang, agent: { available: false, version: null, reason: 'command', detail: null } }).view, drawn({ lang, agent: null }).view, drawn({ lang, outside: { groups: [], count: 0 } }).view]) {
      const shown = allOf(view).map(textOf);
      for (const key of keysOf(table)) assert.equal(shown.includes(key), false, `${lang}: the page shows the key ${key} instead of its text`);
      // A text that takes parameters was given them: no placeholder is left in what the page shows.
      assert.doesNotMatch(shown.join('\n'), /\{\w+\}/, `${lang}: the page shows a placeholder`);
    }
    const center = drawn({ lang }).center;
    for (const node of [center.link({ active: false, running: 1, attention: 1 }), center.link({ active: true, running: 0, attention: 0 })]) {
      for (const key of keysOf(table)) assert.equal(allOf(node).map(textOf).includes(key), false, `${lang}: the way to the activity center shows the key ${key} instead of its text`);
    }
  }
  // The texts of the activity center take the same parameters in every language.
  const [first, second] = [...tables.values()];
  assert.deepEqual(keysOf(second), keysOf(first));
  const placeholders = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  for (const key of keysOf(first)) {
    const at = (table) => key.split('.').reduce((value, part) => value[part], table);
    assert.deepEqual(placeholders(at(second)), placeholders(at(first)), `${key} does not take the same parameters in every language`);
  }
  // No word of the activity center is written into its script: no character of the Chinese writing outside its comments, and no label, tip or placeholder as a literal.
  const code = source
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
  assert.doesNotMatch(code, /\p{Script=Han}/u);
  assert.deepEqual([...code.matchAll(/\b(title|'aria-label'|placeholder|text): ('[^']*')/g)].map((match) => match[2]).filter((literal) => /[A-Za-z]/.test(literal)), []);
  // The page writes no style into an element of the activity center: the look is made with classes and attributes.
  assert.doesNotMatch(code, /[{,]\s*'?style'?\s*:/);
  assert.doesNotMatch(code, /setAttribute\('style'/);
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  const rules = new Set(style.split('\n').map((line) => line.trim()).filter((line) => line.endsWith(' {')).map((line) => line.slice(0, -2)));
  for (const selector of ['.detail-head.activity-head', '.activity-toolbar', '.activity-body.has-detail', '.session-row', '.state-success', '.state-confirming', '.activity-detail', '.outside-group', '.tab-mark']) assert.ok(rules.has(selector), `the style sheet has no rule for ${selector}`);
  // The numbers of the overview wrap onto another line on a window that is not wide enough for all of them: the head of the plan page, whose selector names the same two classes, states that it does not wrap, so the rule of the activity page names two classes as well.
  const rule = style.slice(style.indexOf('.detail-head.activity-head {'));
  assert.match(rule.slice(0, rule.indexOf('}')), /flex-wrap: wrap;/);
  assert.ok(!rules.has('.activity-head'), 'a rule for the head of the activity page with one class is covered by the head of the plan page');
});

test('活动页：the filters and the search tell the page what changed — what needs a person, the status, the action, the requirement and the day of the history as chosen, and the search as typed', () => {
  const { view, calls } = drawn();
  const toolbar = byTestid(view, 'activity-toolbar')[0];
  const change = (testid, value) => byTestid(toolbar, testid)[0].attrs.onchange({ target: { value, checked: value } });
  // The filter of what needs a person is a box that is ticked; the menus name the value chosen; the day of the history is named as a day, or by nothing for today.
  byTestid(toolbar, 'attention-filter')[0].attrs.onchange({ target: { checked: true } });
  change('session-status', 'ended:rejected');
  change('session-action', 'complete');
  change('session-req', 'REQ001');
  change('session-date', '2026-12-20');
  change('session-date', '');
  // The search tells the page every letter, as it is typed.
  byTestid(toolbar, 'session-search')[0].attrs.oninput({ target: { value: 'TASK' } });
  byTestid(toolbar, 'session-search')[0].attrs.oninput({ target: { value: 'TASK1.' } });
  assert.deepEqual(plain(calls.splice(0)), [
    ['setFilters', { attention: true }, 'attention-filter'],
    ['setFilters', { status: 'ended:rejected' }, 'session-status'],
    ['setFilters', { action: 'complete' }, 'session-action'],
    ['setFilters', { req: 'REQ001' }, 'session-req'],
    ['setFilters', { date: '2026-12-20' }, 'session-date'],
    ['setFilters', { date: null }, 'session-date'],
    ['search', 'TASK'],
    ['search', 'TASK1.'],
  ]);
  // The page draws the part that changes with the filters again on its own, and names the filters in the address, so that a refresh or another tab shows the same.
  assert.match(page, /function redrawActivityBody\(\) \{[\s\S]*?body\.replaceChildren\(\.\.\.activity\.body\(\)\);[\s\S]*?updateWorkTimers\(\);/);
  assert.match(page, /function searchSessions\(text\) \{\s*state\.activity\.search = text;\s*writeRoute\('replace'\);\s*redrawActivityBody\(\);/);
  assert.match(page, /async function setActivityFilters\(patch, testid\) \{[\s\S]*?Object\.assign\(state\.activity, patch\);[\s\S]*?render\(\);[\s\S]*?main\.querySelector\(`\[data-testid=\$\{testid\}\]`\)\?\.focus/);
});

test('活动页：only what needs a person is shown when the filter is on — the rows and the number at the top agree —, and the other filters and the search narrow the rows of the page the same way', () => {
  const rows = (view) => byTestid(view, 'session-row').map((row) => row.attrs['data-session']);
  // Two sessions need a person whatever the group they are in: the one that waits for a confirmation and the one that was refused.
  const needs = drawn({ filters: { attention: true } }).view;
  assert.deepEqual(rows(needs), ['s-confirm', 's-rejected']);
  assert.equal(textOf(byTestid(needs, 'attention-count')[0]), '2');
  assert.equal(byTestid(needs, 'attention-filter')[0].attrs.checked, true);
  // The groups still stand, each with the sessions it holds that pass the filter.
  assert.deepEqual(byTestid(needs, 'session-group').map((group) => byTestid(group, 'session-row').length), [0, 1, 1]);
  // The other filters narrow the rows of the page; nothing that passes says so in each group.
  assert.deepEqual(rows(drawn({ filters: { status: 'ended' } }).view), ['s-ok', 's-rejected']);
  assert.deepEqual(rows(drawn({ filters: { status: 'ended:success', action: 'complete' } }).view), ['s-ok']);
  assert.deepEqual(rows(drawn({ filters: { search: '乙二' } }).view), ['s-rejected']);
  const none = drawn({ filters: { action: 'draft' } }).view;
  assert.deepEqual(rows(none), []);
  assert.equal(byTestid(none, 'groupEmpty').length, 0);
  assert.deepEqual(byTestid(none, 'session-group').map((group) => textOf(group.children.find((child) => child.tag === 'p'))), ['这一组里没有会话', '这一组里没有会话', '这一组里没有会话']);
});

test('活动页：the history shows the sessions that ended today by default, and those of an earlier day when the address names it — a day without any shows an empty group, and the days that hold sessions are offered', () => {
  // An earlier day: the service states the sessions that ended on that day, and the day itself.
  const earlier = '2026-12-20';
  const thatDay = { ...SESSIONS, counts: { ...SESSIONS.counts, ended: 1 }, date: earlier, days: ['2026-12-22', earlier], groups: { ...SESSIONS.groups, ended: [session('s-old', 'i-task-2-1', 'review', 'status', 'ended', null, 'success', { endedAt: at(NOW - 2 * 24 * 60 * minute) })] } };
  const { view, center } = drawn({ filters: { date: earlier }, sessions: thatDay });
  const groups = byTestid(view, 'session-group');
  assert.deepEqual(groups.map((group) => [group.attrs['data-group'], byTestid(group, 'session-row').map((row) => row.attrs['data-session'])]), [['queued', []], ['running', ['s-run', 's-confirm']], ['ended', ['s-old']]]);
  assert.deepEqual([textOf(byTestid(view, 'activity-stat').find((stat) => stat.attrs['data-group'] === 'ended')), textOf(groups[2].children.find((child) => child.tag === 'h2'))], ['1已结束', '已结束 1']);
  // The day the address names is chosen among the days of the history, after today and yesterday; the other days that hold sessions are offered as well.
  // Today and yesterday are read from the clock: a day the fixture names may be one of them and is then offered once, not twice.
  const today = activity.dayText(Date.now());
  const yesterday = activity.dayText(Date.now() - 24 * 60 * 60 * 1000);
  const offered = optionsOf(view, 'session-date');
  assert.deepEqual(offered.find(([, chosen]) => chosen), [earlier, true, earlier]);
  assert.deepEqual(offered.map(([day]) => day), ['', yesterday, ...thatDay.days.filter((day) => day !== today && day !== yesterday)]);
  // A day without a session that ended shows the group empty; the sessions that run and wait are still there.
  const bare = drawn({ filters: { date: '2026-12-19' }, sessions: { ...thatDay, date: '2026-12-19', groups: { ...thatDay.groups, ended: [] } } }).view;
  assert.deepEqual(byTestid(bare, 'session-group').map((group) => byTestid(group, 'session-row').length), [0, 2, 0]);
  assert.equal(textOf(byTestid(bare, 'session-group')[2].children.find((child) => child.tag === 'p')), '这一组里没有会话');
  // The sessions that ended are kept whatever day is shown: what needs a person is counted whatever the day.
  assert.equal(textOf(byTestid(bare, 'attention-count')[0]), '2');
  assert.equal(center.hasDetail(), false);
});

test('活动页：the detail shows a decision of the person, a failure, an interruption, and the commands by the end of their output', () => {
  const long = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join('\n');
  const withDecision = session('s-decided', 'i-task-2-1', 'align-progress', 'proposal', 'ended', null, 'success', {
    detail: { request: { action: 'align-progress', code: 'TASK2.1' }, stages: [], decision: { decision: 'execute', items: [0, 2], reason: '第二项还不成立', at: at(NOW - 10 * minute) }, commands: [{ command: 'npm test', output: long, exitCode: 0 }, { command: 'echo done', output: 'done\n' }], outcome: 'success' },
  });
  const decided = textOf(byTestid(drawn({ filters: { session: 's-decided' }, sessions: { ...SESSIONS, groups: { ...SESSIONS.groups, ended: [...SESSIONS.groups.ended, withDecision] } } }).view, 'session-detail')[0]);
  // The decision: what was decided, which parts were selected, and why.
  for (const value of ['你的决定', '确认执行', '第二项还不成立']) assert.ok(decided.includes(value), `the detail does not show ${value}`);
  assert.match(decided, /\[\s*0,\s*2\s*\]/);  // A command with its exit code; an output of thirty lines is shown by its last twenty, and the detail says so.
  for (const value of ['npm test', '退出码 0', '输出共 30 行，只显示末尾 20 行', 'line 30']) assert.ok(decided.includes(value), `the detail does not show ${value}`);
  // The first ten lines are cut off; the eleventh is the first that is shown.
  assert.equal(decided.includes('line 10\n'), false);
  assert.ok(decided.includes('line 11\n'));
  assert.ok(decided.includes('echo done'));
  // A session that failed states why; one that was interrupted states the stage it was in and the verification of its entry.
  const failed = textOf(byTestid(drawn({ filters: { session: 's-failed' }, sessions: { ...SESSIONS, groups: { ...SESSIONS.groups, ended: [...SESSIONS.groups.ended, session('s-failed', 'i-task-2-1', 'complete', 'status', 'ended', null, 'failed', { attention: true, detail: { request: {}, stages: [], failure: { kind: 'verification', message: 'check reported a problem' }, outcome: 'failed' } })] } } }).view, 'session-detail')[0]);
  for (const value of ['失败的原因', '"kind": "verification"', 'check reported a problem', '失败', '结束方式']) assert.ok(failed.includes(value), `the detail of a failed session does not show ${value}`);
  const interrupted = textOf(byTestid(drawn({ filters: { session: 's-int' }, sessions: { ...SESSIONS, groups: { ...SESSIONS.groups, ended: [...SESSIONS.groups.ended, session('s-int', 'i-task-1-2', 'review', 'status', 'ended', null, 'interrupted', { detail: { request: {}, stages: [], interrupted: { at: at(NOW - minute), stage: 'evaluating', verification: { entry: { consistent: true }, check: { ok: true } } }, outcome: 'interrupted' } })] } } }).view, 'session-detail')[0]);
  for (const value of ['中断时的记录', '"stage": "evaluating"', '"ok": true', '已中断']) assert.ok(interrupted.includes(value), `the detail of an interrupted session does not show ${value}`);
});

test('活动页：the title of the tab leads with the number of what needs a person on every page, the way to the activity center counts the sessions that have not ended, the filters are named by the address of the activity page, and a change of a session that comes while the user works in a form is drawn once they are done', () => {
  const state = { view: 'plan', sessions: { attention: 2, counts: { queued: 1, running: 2, ended: 4 } }, activity: { date: null, status: 'all', action: 'complete', req: 'all', attention: true, search: 'TASK1.1', session: null } };
  const t = (key) => ({ title: 'ASDM backlogs 看板', activityView: '活动' })[key];
  const pageTitle = part('function pageTitle() {', '}', { state, t, codesOfPage: () => (state.view === 'detail' ? ['REQ001', 'TASK1.1'] : []) });
  assert.equal(pageTitle(), '(2) ASDM backlogs 看板');
  state.view = 'detail';
  assert.equal(pageTitle(), '(2) REQ001 TASK1.1 · ASDM backlogs 看板');
  state.view = 'activity';
  assert.equal(pageTitle(), '(2) 活动 · ASDM backlogs 看板');
  state.sessions.attention = 0;
  assert.equal(pageTitle(), '活动 · ASDM backlogs 看板');
  // The numbers the way to the activity center states: the sessions that have not ended — those that wait and those that run —, and what needs a person.
  const line = (prefix, given) => {
    const found = page.split('\n').find((text) => text.startsWith(prefix));
    assert.ok(found, `the page has no line that starts with ${prefix}`);
    return vm.runInNewContext(`(${found.slice(prefix.length).replace(/;\s*$/, '')})`, given);
  };
  const given = { state, ACTIVITY_ROUTE: '/activity', filtersQuery: activity.filtersQuery, window: { location: { pathname: '' } } };
  const numbers = line('const activityNumbers = ', given);
  state.sessions.attention = 1;
  assert.deepEqual(plain(numbers()), { running: 3, attention: 1 });
  // The address of the activity page names the filters that are not at their default; the route is known with and without a slash at the end.
  const address = vm.runInNewContext(`(${partOf(page, 'const activityAddress = ', '};').slice('const activityAddress = '.length).replace(/;\s*$/, '')})`, given);
  assert.equal(address(), '/activity?action=complete&attention=1&q=TASK1.1');
  const isRoute = line('const isActivityRoute = ', given);
  for (const [pathname, expected] of [['/activity', true], ['/activity/', true], ['/activity/REQ001', false], ['/', false]]) {
    given.window.location.pathname = pathname;
    assert.equal(isRoute(), expected, pathname);
  }
  // A session of the board that changes is told over the channel and reads everything anew; while the user works in a form nothing is drawn but the way to the activity center and the title of the tab, and the change is drawn once they are done.
  assert.match(page, /const event = eventOf\(message\);\s*if \(event === 'change' \|\| event === 'session'\) refresh\(\);/);
  assert.match(page, /if \(busy\(\)\) \{\s*state\.stale = true;\s*updateActivityMarks\(\);\s*return;\s*\}/);
  assert.match(page, /function updateActivityMarks\(\) \{\s*document\.title = pageTitle\(\);\s*const link = find\('\[data-testid=activity-link\]'\);\s*if \(link\) link\.replaceChildren\(svgIcon\(ICONS\.activity\), h\('span', \{\}, t\('activityView'\)\), \.\.\.activity\.marks\(activityNumbers\(\)\)\);/);
  // The page opens on the activity page with the filters its address names, before the sessions of that day are read.
  assert.match(page, /if \(isActivityRoute\(\)\) state\.activity = readFilters\(new URLSearchParams\(window\.location\.search\)\);\s*(?:\/\/[^\n]*\n\s*)*await loadTexts\(\)\.catch\(\(\) => \{\}\);\s*(?:\/\/[^\n]*\n\s*)*loadingDone\.add\('texts'\);\s*drawLoading\(\);\s*try \{\s*await load\(\);/);
});

test('活动页：the way to the activity center stands at the top of every page — the plan page, the page of a requirement, the page of an entry and the activity page —, the entries from outside the board are a read-only group that is not counted, and a click that writes is answered with a message, never a dialog', () => {
  const { center } = drawn();
  // The way at the top of the page is drawn by the page itself: the crumbs of the page that is open, then the way to the activity center.
  const state = { view: 'plan' };
  let entry = null;
  const nav = { attributes: {}, children: [], setAttribute(name, value) { this.attributes[name] = value; }, replaceChildren(...children) { this.children = children; } };
  const drawTrail = part('function drawTrail() {', '}', {
    find: () => nav,
    t: text('zh-CN'),
    state,
    selected: () => ({ code: 'REQ001' }),
    pageEntry: () => entry,
    parentOf: (_requirement, item) => (item.code === 'TASK1.1' ? { code: 'FT01' } : null),
    routeOf: (code) => `/requirements/${code}`,
    routeOfEntry: (requirement, code) => `/requirements/${requirement}/${code}`,
    levelIcon,
    navigate: () => {},
    svgIcon: (shapes) => ({ tag: 'svg', attrs: { icon: shapes }, children: [] }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    PLAN_ROUTE: '/',
    h: fakeH,
    activityNumbers: () => ({ running: 2, attention: 1 }),
    activity: center,
  });
  const shape = () => nav.children.map((child) => [child.tag, child.attrs['data-testid'], child.attrs['aria-current'] ?? child.attrs['data-code'] ?? child.attrs.class, child.attrs['data-running']]);
  // On the plan page the way stands after the plan; on the page of a requirement and of an entry after each of them; on the activity page it is the page that is open.
  drawTrail();
  assert.deepEqual(shape(), [['span', 'crumb', 'page', undefined], ['span', undefined, 'crumb-sep', undefined], ['button', 'activity-link', 'tab', '2']]);
  state.view = 'detail';
  drawTrail();
  assert.deepEqual(shape(), [['button', 'crumb', '', undefined], ['span', undefined, 'crumb-sep', undefined], ['span', 'crumb', 'page', undefined], ['span', undefined, 'crumb-sep', undefined], ['button', 'activity-link', 'tab', '2']]);
  entry = { code: 'TASK1.1' };
  drawTrail();
  assert.deepEqual(shape().map(([tag, testid]) => `${tag}:${testid}`), ['button:crumb', 'span:undefined', 'button:crumb', 'span:undefined', 'button:crumb', 'span:undefined', 'span:crumb', 'span:undefined', 'button:activity-link']);
  state.view = 'activity';
  drawTrail();
  assert.deepEqual(shape(), [['button', 'crumb', '', undefined], ['span', undefined, 'crumb-sep', undefined], ['span', 'activity-link', 'page', '2']]);
  // The entries from outside the board are read only: the page offers no write for them, and they are not among the sessions the service counts.
  const server = readFileSync(new URL('../scripts/lib/board/server.mjs', import.meta.url), 'utf8');
  assert.ok(server.includes("work_log.source = 'cli' AND item.status = 'doing'"));
  assert.ok(server.includes('return { groups: [...ordered.filter((group) => group.sessionId !== null), ...ordered.filter((group) => group.sessionId === null)], count: sessions.length };'));
  assert.ok(source.includes(`'data-testid': 'outside-group'`));
  assert.ok(source.includes(`'data-testid': 'outside-row', 'data-code': entry.code`));
  // A cancellation is answered with a message that says it was submitted — never with a dialog; the message comes from the files of both languages.
  assert.ok(page.includes(`const cancelSession = (session) => perform(() => api('/sessions/cancel', { method: 'POST', body: { id: session.id } }), () => t('cancelSubmitted', { code: session.code }));`));
  assert.ok(page.includes(`const cancelBatch = (batch) => perform(() => api('/sessions/cancel', { method: 'POST', body: { batch } }), () => t('cancelBatchSubmitted', { batch }));`));
  // A message carries the kind of its picture beside the old `failure` alone (Plan decision 112).
  assert.ok(page.includes('function toast(message, { failure = false, kind } = {}) {'));
  assert.equal(text('zh-CN')('cancelSubmitted', { code: 'TASK1.1' }), '已提交：取消 TASK1.1 的会话');
  assert.equal(text('en-US')('cancelSubmitted', { code: 'TASK1.1' }), 'Submitted: cancel the session on TASK1.1');
  assert.equal(text('zh-CN')('cancelBatchSubmitted', { batch: 'b-1' }), '已提交：整批取消批次 b-1');
  assert.doesNotMatch(source, /modal|showModal/);
});

test('活动页：a session that ended as refused offers its three ways out on its row — to deal with the entries it waits for first, to carry it through with a reason and to drop it — and each goes through the page; a form that is being filled in is no dialog', () => {
  const { center, calls } = drawn();
  const click = (element) => element.attrs.onclick({ stopPropagation: () => calls.push('stopped') });
  const asked = () => plain(calls.splice(0).map((call) => (typeof call === 'string' ? call : [call[0], ...(call[1] === undefined ? [] : [call[1]?.id ?? call[1]]), ...call.slice(2)])));
  const rejectedOf = (view) => byTestid(view, 'session-row').find((row) => row.attrs['data-status'] === 'rejected');
  // The refused session offers to carry it through and to drop it; it waits for no entry, so the way that deals with the upstream first is not offered. The other sessions offer no way out.
  const view = center.view();
  const refused = rejectedOf(view);
  assert.deepEqual([byTestid(refused, 'force-button').map((button) => [textOf(button), button.attrs['data-session'], button.attrs['aria-expanded']]), byTestid(refused, 'drop-button').map((button) => [textOf(button), button.attrs['data-session']]), byTestid(refused, 'complete-upstream').length, byTestid(view, 'force-button').length, byTestid(view, 'drop-button').length], [[['强制放行', 's-rejected', 'false']], [['放弃', 's-rejected']], 0, 1, 1]);
  // Dropping asks the page to drop that session; the click does not open the detail.
  click(byTestid(refused, 'drop-button')[0]);
  assert.deepEqual(asked(), ['stopped', ['drop', 's-rejected']]);
  // Carrying it through opens a small form for the reason: the page draws the part that changes again, the way to confirm waits until a reason is written, and nothing opens a dialog.
  click(byTestid(refused, 'force-button')[0]);
  assert.deepEqual(asked(), ['stopped', ['redraw']]);
  const opened = center.view();
  const form = rejectedOf(opened);
  const [input] = byTestid(form, 'force-reason');
  const [confirm] = byTestid(form, 'force-confirm');
  assert.deepEqual([input.attrs.type, input.attrs.placeholder, input.attrs['aria-label'], input.attrs.value, confirm.attrs.disabled, textOf(confirm), byTestid(form, 'force-button')[0].attrs['aria-expanded']], ['text', '放行的原因', '放行的原因', '', true, '确认放行', 'true']);
  // The reason is kept as it is typed; a reason of blanks keeps the way closed.
  const typed = { disabled: true };
  input.attrs.oninput({ target: { value: '   ', parentElement: { querySelector: () => typed } } });
  assert.equal(typed.disabled, true);
  input.attrs.oninput({ target: { value: '演示放行', parentElement: { querySelector: () => typed } } });
  assert.equal(typed.disabled, false);
  // Confirming asks the page to carry the session through with the reason; the form closes.
  confirm.attrs.onclick();
  assert.deepEqual(asked(), [['force', 's-rejected', '演示放行']]);
  assert.equal(byTestid(center.view(), 'force-reason').length, 0);
  // A refused session whose entry waits for another one offers the way that deals with the upstream first as well.
  lookup['i-task-2-2'].entry.waiting = ['TASK2.1'];
  try {
    const drawnWaiting = drawn({ filters: { session: 's-rejected' } });
    const row = rejectedOf(drawnWaiting.view);
    assert.deepEqual(byTestid(row, 'complete-upstream').map((button) => [textOf(button), button.attrs['data-session']]), [['先完成上游', 's-rejected']]);
    byTestid(row, 'complete-upstream')[0].attrs.onclick({ stopPropagation: () => drawnWaiting.calls.push('stopped') });
    assert.deepEqual(plain(drawnWaiting.calls.splice(0).map((call) => (typeof call === 'string' ? call : [call[0], call[1]?.id]))), ['stopped', ['completeUpstream', 's-rejected']]);
    // The detail of the session states the choice once it was made.
    const detail = textOf(byTestid(drawn({ filters: { session: 's-rejected' }, sessions: { ...SESSIONS, groups: { ...SESSIONS.groups, ended: SESSIONS.groups.ended.map((session) => (session.id === 's-rejected' ? { ...session, attention: false, detail: { ...session.detail, decision: { by: 'human', decision: 'complete-upstream', upstream: ['TASK2.1'], at: at(NOW - minute) } } } : session)) } } }).view, 'session-detail')[0]);
    for (const value of ['先完成上游', 'TASK2.1']) assert.ok(detail.includes(value), `the detail does not show ${value}`);
  } finally {
    delete lookup['i-task-2-2'].entry.waiting;
  }
  // A refused session whose way out was chosen offers none.
  const chosen = drawn({ sessions: { ...SESSIONS, groups: { ...SESSIONS.groups, ended: SESSIONS.groups.ended.map((session) => (session.id === 's-rejected' ? { ...session, attention: false } : session)) } } }).view;
  assert.deepEqual([byTestid(chosen, 'force-button').length, byTestid(chosen, 'drop-button').length], [0, 0]);
  // The page answers the three ways through the interface of the board, each with a message; the activity center calls none of it itself.
  assert.ok(page.includes(`const forceSession = (session, reason) => perform(() => api('/sessions/force', { method: 'POST', body: { id: session.id, reason } }), () => t('forceSubmitted', { code: session.code }));`));
  assert.ok(page.includes(`const dropSession = (session) => perform(() => api('/sessions/drop', { method: 'POST', body: { id: session.id } }), () => t('dropSubmitted', { code: session.code }));`));
  assert.ok(page.includes(`const completeUpstream = (session) => perform(() => api('/sessions/complete-upstream', { method: 'POST', body: { id: session.id } }), () => t('upstreamSubmitted', { code: session.code }));`));
  assert.ok(page.includes('force: forceSession, drop: dropSession, completeUpstream,'));
  assert.equal(text('zh-CN')('forceSubmitted', { code: 'TASK1.1' }), '已提交：强制放行 TASK1.1');
  assert.equal(text('en-US')('dropSubmitted', { code: 'TASK1.1' }), 'Dropped: the request on TASK1.1');
  const code = source
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
  assert.doesNotMatch(code, /showModal|dialog|api\(|\/sessions\//);
  // The look of the ways out and of the form is made with classes the style sheet knows.
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  for (const selector of ['.session-ways', '.session-ways .link', '.session-reason', '.session-reason input']) assert.ok(style.includes(`${selector} {`), `the style sheet has no rule for ${selector}`);
});

test('活动页：a session that waits for a person about a proposal shows it in the detail — every part with a box, ticked until the person unticks it — and the two ways to answer it go through the page', () => {
  // A proposal of dependencies waits for a person, beside the proposal of statuses of the sessions above.
  const deps = session('s-deps', 'i-task-2-1', 'analyze-dependencies', 'proposal', 'running', 'confirming', null, {
    attention: true,
    detail: { request: { action: 'analyze-dependencies', code: 'TASK2.1', note: null, reason: null, batch: null }, stages: [], conclusion: { conclusion: 'needs_human', reason: '文档写明的依赖', suggestion: '', proposal: [{ code: 'FT02', dependsOn: 'FT01' }, { code: 'TASK1.2', dependsOn: 'TASK1.1' }] }, outcome: null },
  });
  const sessions = { ...SESSIONS, groups: { ...SESSIONS.groups, running: [...SESSIONS.groups.running, deps] } };
  // One activity center draws the detail again as the page does; what a person ticked stays with the center.
  const { center, state, calls } = drawn({ filters: { session: 's-deps' }, sessions });
  const detailOfView = (view) => byTestid(view, 'session-detail')[0];
  const detail = detailOfView(center.view());
  const shown = allOf(detail)
    .filter((element) => element.tag === 'h3')
    .map(textOf);
  // The proposal stands under its own heading after the conclusion of the agent; a dependency and a status are each stated in words.
  assert.deepEqual(shown.slice(0, 4), ['请求', '各阶段的时间', 'agent 的结论与理由', '提议的方案']);
  const items = byTestid(detail, 'proposal-item');
  assert.deepEqual(items.map((item) => [item.attrs['data-code'], item.attrs['data-index'], textOf(item)]), [['FT02', 0, 'FT02 依赖 FT01'], ['TASK1.2', 1, 'TASK1.2 依赖 TASK1.1']]);
  assert.deepEqual(byTestid(detail, 'proposal-check').map((box) => box.attrs.checked), [true, true]);
  const [confirm, drop] = [byTestid(detail, 'confirm-proposal')[0], byTestid(detail, 'drop-proposal')[0]];
  assert.deepEqual([textOf(confirm), confirm.attrs.disabled === true, textOf(drop)], ['确认执行所选', false, '放弃']);
  // Unticking a part leaves the way to carry the selected parts out open while another is ticked; the boxes of another session are not touched.
  const button = { disabled: false };
  byTestid(detail, 'proposal-check')[0].attrs.onchange({ target: { checked: false, closest: () => ({ querySelector: () => button }) } });
  assert.equal(button.disabled, false);
  state.activity.session = 's-confirm';
  assert.deepEqual(byTestid(center.view(), 'proposal-check').map((box) => box.attrs.checked), [true]);
  state.activity.session = 's-deps';
  // Carrying the selected parts out asks the page with the numbers of the parts that are ticked; dropping asks the page to drop the proposal. Neither writes here.
  confirm.attrs.onclick();
  drop.attrs.onclick();
  assert.deepEqual(plain(calls.splice(0).map((call) => (call[0] === 'confirmProposal' ? [call[0], call[1].id, call[2]] : [call[0], call[1].id]))), [['confirmProposal', 's-deps', [1]], ['dropProposal', 's-deps']]);
  // Every box unticked closes the way until a box is ticked again — across the times the page draws the detail again; the ticks of a session go when it ended.
  byTestid(detail, 'proposal-check')[1].attrs.onchange({ target: { checked: false, closest: () => ({ querySelector: () => button }) } });
  assert.equal(button.disabled, true);
  const again = center.view();
  assert.equal(byTestid(again, 'confirm-proposal')[0].attrs.disabled, true);
  byTestid(again, 'proposal-check')[0].attrs.onchange({ target: { checked: true, closest: () => ({ querySelector: () => button }) } });
  assert.equal(button.disabled, false);
  const ended = drawn({ filters: { session: 's-deps' }, sessions: { ...sessions, groups: { ...sessions.groups, running: [], ended: [{ ...deps, status: 'ended', outcome: 'success', attention: false, detail: { ...deps.detail, outcome: 'success' } }] } } }).view;
  assert.equal(byTestid(ended, 'proposal-item').length, 0);
  // A session that is not waiting for a person shows no form.
  const open = drawn({ filters: { session: 's-run' } }).view;
  assert.deepEqual([byTestid(open, 'proposal-item').length, byTestid(open, 'confirm-proposal').length], [0, 0]);
  // The page answers both through the interface of the board with a message; the activity center calls none of it itself, and opens no dialog.
  assert.ok(page.includes(`const confirmProposal = (session, items) => perform(() => api('/sessions/confirm', { method: 'POST', body: { id: session.id, decision: 'execute', items } }), () => t('proposalSubmitted', { code: session.code }));`));
  assert.ok(page.includes(`const dropProposal = (session) => perform(() => api('/sessions/confirm', { method: 'POST', body: { id: session.id, decision: 'drop' } }), () => t('proposalDropped', { code: session.code }));`));
  assert.ok(page.includes('completeUpstream, confirmProposal, dropProposal, setFilters'));
  assert.equal(text('zh-CN')('proposalSubmitted', { code: 'TASK1.1' }), '已提交：确认执行 TASK1.1 的方案');
  assert.equal(text('en-US')('proposalDropped', { code: 'TASK1.1' }), 'Submitted: drop the proposal on TASK1.1');
  assert.equal(text('en-US')('proposalStatus', { code: 'TASK1.1', status: 'done' }), 'TASK1.1 becomes done');
  const code = source
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
  assert.doesNotMatch(code, /showModal|dialog|modal|api\(|\/sessions\//);
  // The look of the form is made with classes the style sheet knows.
  const styleSheet = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  for (const selector of ['.proposal-list', '.proposal-item', '.proposal-part', '.proposal-actions', '.diff-list', '.diff-item', '.diff-item.is-refused']) assert.ok(styleSheet.includes(`${selector} {`), `the style sheet has no rule for ${selector}`);
});

/** The activity center drawn for the sessions given, with the session `id` selected; the view to look at. */
function centerView(sessions, id) {
  return drawn({ filters: { session: id }, sessions }).view;
}

test('活动页：the difference of a commit is shown line by line — what was written —, and what the rule refused stands under a heading of its own; a record of another shape is shown as it is', () => {
  const aligned = session('s-aligned', 'i-task-1-1', 'align-progress', 'proposal', 'ended', null, 'success', {
    detail: { request: { action: 'align-progress', code: 'TASK1.1' }, stages: [], decision: { by: 'human', decision: 'execute', items: [0, 1], reason: null, at: at(NOW - 10 * minute) }, diff: { items: [{ code: 'TASK1.1', status: 'done', before: 'doing', after: 'done', line: 'TASK1.1：🔶 进行中 → ✅ 已完成', changed: true }], refused: [{ code: 'TASK1.2', status: 'done', message: 'TASK1.2 不能设为 ✅ 已完成：它下面的条目还没有全部完成：STEP1.2.1' }] }, commit: { written: [{ code: 'TASK1.1', status: 'done', changed: true }] }, outcome: 'success' },
  });
  const sessions = { ...SESSIONS, groups: { ...SESSIONS.groups, ended: [...SESSIONS.groups.ended, aligned] } };
  const detail = byTestid(centerView(sessions, 's-aligned'), 'session-detail')[0];
  // The row of the session ended as a success, and its detail states what changed in the words of the command layer, with the part the rule refused apart from what was written.
  const headings = allOf(detail)
    .filter((element) => element.tag === 'h3')
    .map(textOf);
  assert.ok(headings.includes('前后差异'));
  assert.deepEqual(byTestid(detail, 'diff-item').map((item) => [item.attrs['data-code'], textOf(item)]), [['TASK1.1', 'TASK1.1：🔶 进行中 → ✅ 已完成']]);
  assert.deepEqual(byTestid(detail, 'diff-refused').map((item) => [item.attrs['data-code'], textOf(item)]), [['TASK1.2', 'TASK1.2 TASK1.2 不能设为 ✅ 已完成：它下面的条目还没有全部完成：STEP1.2.1']]);
  assert.equal(textOf(byTestid(detail, 'diff-refused-title')[0]), '被硬规则拒绝的项');
  // Nothing refused: no heading of what was refused.
  const clean = { ...sessions, groups: { ...sessions.groups, ended: sessions.groups.ended.map((one) => (one.id === 's-aligned' ? { ...one, detail: { ...one.detail, diff: { ...one.detail.diff, refused: [] } } } : one)) } };
  assert.equal(byTestid(centerView(clean, 's-aligned'), 'diff-refused-title').length, 0);
  // A record of another shape — the files a session changed — is shown as it is.
  assert.ok(textOf(byTestid(centerView(SESSIONS, 's-ok'), 'session-detail')[0]).includes('"diff"') === false);
  assert.ok(textOf(byTestid(centerView(SESSIONS, 's-ok'), 'session-detail')[0]).includes('"files"'));
});
