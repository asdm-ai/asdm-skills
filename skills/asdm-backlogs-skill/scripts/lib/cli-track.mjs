// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that record the plan of an entry and show all the tracking holds about it: `estimate` and `schedule`, which write the estimate in hours and the planned period, `review passed`, which records when the review passed, and `show`, which states the status, the times, the hours, the dependencies and the events of an entry.
import { compareCodes } from './codes.mjs';
import { titlesOf } from './cli-inspect.mjs';
import { statusLabel } from './cli-status.mjs';
import { filesOf } from './files.mjs';
import { fileLines } from './cli-files.mjs';
import { CommandError } from './options.mjs';
import { changeRow, transaction } from './schema.mjs';
import { checkedDay, checkedHours, clock, displayHours, displayTime, durationLabel, estimateOf, eventsOf, HOUR_MS, parseArguments, plannedOf, recordEvent, resolveEntry, workedTotalMs } from './tracking.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';

// The texts of the commands in the working languages.
const TEXT = {
  'zh-CN': {
    colon: '：',
    list: '、',
    dash: '—',
    estimate: (code, hours) => `${code}：预估 ${hours} 小时`,
    rolledUp: (code) => `${code} 的预估是它下面各条目的预估之和；按任务记录预估`,
    scheduled: (code, start, end) => `${code}：计划时间 ${start} 至 ${end}`,
    scheduleStart: (code, start) => `${code}：计划从 ${start} 开始`,
    scheduleEnd: (code, end) => `${code}：计划在 ${end} 之前完成`,
    scheduleCleared: (code) => `${code}：已清除计划时间`,
    scheduleNamed: 'name a day with --start or --end, written as YYYY-MM-DD, or clear the period with --clear',
    scheduleOrder: 'the planned period cannot end before it begins',
    reviewed: (code, at) => `${code}：评审通过（${at}）`,
    title: (code, title) => `${code}  ${title}`,
    status: '状态：',
    created: '创建时间：',
    review: '评审通过时间：',
    planned: '计划时间：',
    plannedFrom: (start, end, plan) => `${start} 至 ${end}（取自计划「${plan}」）`,
    started: '实际开始时间：',
    done: '实际完成时间：',
    estimateLabel: '预估工时：',
    total: '（合计）',
    hours: (hours) => `${hours} 小时`,
    worked: '实际工作时长：',
    upstream: '上游依赖：',
    downstream: '下游依赖：',
    files: '关联文件：',
    noFiles: '—',
    events: '变迁：',
    pending: (codes) => codes.join('、'),
    none: '—',
    between: (start, end) => `${start} 至 ${end}`,
    kinds: { created: '创建', status: '状态', review: '评审通过', schedule: '计划时间', estimate: '预估', work: '工作时段', deleted: '删除', restored: '恢复' },
    actors: { agent: 'agent', human: '人', unknown: '未知' },
    sources: { cli: '命令行', board: '看板界面', 'ui-agent': '界面触发的 agent', document: '文档', ledger: '账本', migration: '迁移' },
    event: (at, kind, detail, actor, source, reason) => `- ${at}  ${kind}${detail ? ` ${detail}` : ''}（${actor}，${source}）${reason ? `：${reason}` : ''}`,
  },
  'en-US': {
    colon: ': ',
    list: ', ',
    dash: '—',
    estimate: (code, hours) => `${code}: estimate ${hours} hour(s)`,
    rolledUp: (code) => `the estimate of ${code} is the sum of the estimates of the entries under it; record the estimate on a task`,
    scheduled: (code, start, end) => `${code}: planned from ${start} to ${end}`,
    scheduleStart: (code, start) => `${code}: planned to start on ${start}`,
    scheduleEnd: (code, end) => `${code}: planned to be completed by ${end}`,
    scheduleCleared: (code) => `${code}: the planned period was cleared`,
    scheduleNamed: 'name a day with --start or --end, written as YYYY-MM-DD, or clear the period with --clear',
    scheduleOrder: 'the planned period cannot end before it begins',
    reviewed: (code, at) => `${code}: review passed (${at})`,
    title: (code, title) => `${code}  ${title}`,
    status: 'Status: ',
    created: 'Created: ',
    review: 'Review passed: ',
    planned: 'Planned: ',
    plannedFrom: (start, end, plan) => `${start} to ${end} (from the plan "${plan}")`,
    started: 'Started: ',
    done: 'Completed: ',
    estimateLabel: 'Estimate: ',
    total: ' (total)',
    hours: (hours) => `${hours} hour(s)`,
    worked: 'Worked: ',
    upstream: 'Depends on: ',
    downstream: 'Needed by: ',
    files: 'Files linked: ',
    noFiles: '—',
    events: 'Events:',
    pending: (codes) => codes.join(', '),
    none: '—',
    between: (start, end) => `${start} to ${end}`,
    kinds: { created: 'created', status: 'status', review: 'review passed', schedule: 'scheduled', estimate: 'estimate', work: 'work session', deleted: 'deleted', restored: 'restored' },
    actors: { agent: 'agent', human: 'person', unknown: 'unknown' },
    sources: { cli: 'command line', board: 'board', 'ui-agent': 'agent set to work from the page', document: 'document', ledger: 'ledger', migration: 'migration' },
    event: (at, kind, detail, actor, source, reason) => `- ${at}  ${kind}${detail ? ` ${detail}` : ''} (${actor}, ${source})${reason ? `: ${reason}` : ''}`,
  },
};

/** Changes an entry in the store as one change, records the event of its kind and exports the ledger; the command line states the result in the line `line` returns. */
function record(workspace, item, kind, changes, line) {
  const { db, paths } = workspace;
  transaction(db, () => {
    changeRow(db, 'item', item.id, changes);
    recordEvent(db, { itemId: item.id, kind });
  });
  writeLedger(paths, db);
  return line;
}

/** `estimate <code> <hours>`: records the estimate of a task, a step or a Hotfix entry in hours — 0 or more; the estimate of a feature or of a requirement is the sum of the estimates under it and is not recorded. */
export function estimate({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 2, values: ['req'], command: 'estimate' });
  const hours = checkedHours(words[1]);
  const workspace = openWorkspace({ cwd });
  try {
    const { db, lang } = workspace;
    const item = resolveEntry(db, words[0], { req: options.req });
    if (item.kind === 'req' || item.kind === 'ft') throw new CommandError(TEXT[lang].rolledUp(item.code));
    const line = record(workspace, item, 'estimate', { estimate_hours: hours }, TEXT[lang].estimate(item.code, displayHours(hours * HOUR_MS)));
    stdout.write(`${line}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `schedule <code> [--start <day>] [--end <day>] [--clear]`: records the period an entry is planned for; a day that is not named stays as it is, `--clear` removes the period. Without a period of its own an entry takes the period of the plan its requirement is in. */
export function schedule({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, flags: ['clear'], values: ['start', 'end', 'req'], command: 'schedule' });
  const workspace = openWorkspace({ cwd });
  try {
    const { db, lang } = workspace;
    const text = TEXT[lang];
    const item = resolveEntry(db, words[0], { req: options.req });
    let changes;
    let line;
    if (options.clear === true) {
      if (options.start !== undefined || options.end !== undefined) throw new CommandError(text.scheduleNamed, 2);
      changes = { planned_start_at: null, planned_end_at: null };
      line = text.scheduleCleared(item.code);
    } else {
      if (options.start === undefined && options.end === undefined) throw new CommandError(text.scheduleNamed, 2);
      const start = options.start === undefined ? item.planned_start_at : checkedDay(options.start, 'the start of the planned period');
      const end = options.end === undefined ? item.planned_end_at : checkedDay(options.end, 'the end of the planned period');
      if (start !== null && end !== null && end < start) throw new CommandError(text.scheduleOrder, 2);
      changes = { planned_start_at: start, planned_end_at: end };
      line = start !== null && end !== null ? text.scheduled(item.code, start, end) : start !== null ? text.scheduleStart(item.code, start) : text.scheduleEnd(item.code, end);
    }
    record(workspace, item, 'schedule', changes, line);
    stdout.write(`${line}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `review passed <code>`: records that the review of an entry passed now. */
export function reviewPassed({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['req'], command: 'review passed' });
  const workspace = openWorkspace({ cwd });
  try {
    const { db, lang } = workspace;
    const item = resolveEntry(db, words[0], { req: options.req });
    const at = clock();
    stdout.write(`${record(workspace, item, 'review', { reviewed_at: at }, TEXT[lang].reviewed(item.code, displayTime(at)))}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** The entries an item depends on, and the entries that depend on it, each with the status it has now. */
function dependenciesOf(db, item) {
  const upstream = db.prepare("SELECT item.* FROM link JOIN item ON item.id = link.to_id WHERE link.from_id = ? AND link.type = 'depends_on' AND item.deleted_at IS NULL").all(item.id);
  const downstream = db.prepare("SELECT item.* FROM link JOIN item ON item.id = link.from_id WHERE link.to_id = ? AND link.type = 'depends_on' AND item.deleted_at IS NULL").all(item.id);
  const byCode = (a, b) => compareCodes(a.code, b.code);
  return { upstream: upstream.sort(byCode), downstream: downstream.sort(byCode) };
}

/** `show <code>`: states all the tracking holds about an entry — its status, the times, the estimate and the hours worked, the entries it depends on and those that depend on it, and its events from the first to the last. */
export function show({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['req'], command: 'show' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  const { db, root, paths, lang } = workspace;
  const text = TEXT[lang];
  try {
    const item = resolveEntry(db, words[0], { req: options.req });
    const title = titlesOf(paths, root).get(`${item.path}|${item.code}`) ?? null;
    const orDash = (value) => value ?? text.dash;
    const planned = plannedOf(db, item);
    const plannedText = planned.start === null && planned.end === null ? text.dash : planned.from === 'plan' ? text.plannedFrom(orDash(planned.start), orDash(planned.end), planned.plan.name) : text.between(orDash(planned.start), orDash(planned.end));
    const hours = (ms) => text.hours(displayHours(ms));
    // An estimate is stated in hours; the time worked may be a matter of minutes.
    const workedLabel = (ms) => (ms === 0 ? hours(ms) : durationLabel(ms, lang));
    const estimate = estimateOf(db, item);
    const depends = dependenciesOf(db, item);
    const linked = filesOf(db, root, item.id);
    const dependency = (other) => `${other.code}（${statusLabel(other.status, lang, other.kind)}）`;
    const lines = [
      text.title(item.code, title ?? text.dash),
      `${text.status}${statusLabel(item.status, lang, item.kind)}`,
      `${text.created}${orDash(displayTime(item.created_at))}`,
      `${text.review}${orDash(displayTime(item.reviewed_at))}`,
      `${text.planned}${plannedText}`,
      `${text.started}${orDash(displayTime(item.started_at))}`,
      `${text.done}${orDash(displayTime(item.done_at))}`,
      `${text.estimateLabel}${hours(estimate * HOUR_MS)}${estimate !== item.estimate_hours && estimate > 0 ? text.total : ''}`,
      `${text.worked}${workedLabel(workedTotalMs(db, item))}`,
      `${text.upstream}${depends.upstream.length === 0 ? text.dash : depends.upstream.map(dependency).join(text.list)}`,
      `${text.downstream}${depends.downstream.length === 0 ? text.dash : depends.downstream.map(dependency).join(text.list)}`,
      // The files linked to the entry, by their type; a line with a dash when there is none.
      ...(linked.length === 0 ? [`${text.files}${text.noFiles}`] : [text.files, ...fileLines(linked, lang)]),
      text.events,
      ...eventsOf(db, item.id).map((event) => text.event(displayTime(event.at), text.kinds[event.kind] ?? event.kind, event.kind === 'status' ? `${statusLabel(event.from_status, lang, item.kind)} → ${statusLabel(event.to_status, lang, item.kind)}` : '', text.actors[event.actor] ?? event.actor, text.sources[event.source] ?? event.source, event.reason)),
    ];
    stdout.write(`${lines.join('\n')}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}
