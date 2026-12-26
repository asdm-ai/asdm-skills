// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that record what a document states about an entry — its two estimates, its planned period, its review and the verification before the implementation — and `show`, which states all the tracking holds about an entry. Every command writes the frontmatter of the document of the entry and builds the index again; nothing is written into the body of a document.
import { readFileSync } from 'node:fs';
import { compareCodes } from './codes.mjs';
import { identityFrom, statusLabel } from './cli-status.mjs';
import { CommandError } from './options.mjs';
import { updateDocument } from './frontmatter.mjs';
import { planRevisionOf } from './revision.mjs';
import { checkedDay, checkedHours, committedStateOf, decisionOf, displayTime, documentPathOf, eventsOf, frontmatterOf, hoursTotalOf, parseArguments, plannedOf, recordEvent, resolveEntry, reviewTime, today, touchActivity, writeFrontmatter } from './tracking.mjs';
import { syncWorkspace } from './cli-sync.mjs';
import { openWorkspace } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';


// The texts of the commands in the working languages.
const TEXT = {
  'zh-CN': {
    colon: '：',
    list: '、',
    dash: '—',
    estimate: (code, agent, human) => `${code}：预估 agent ${agent} 小时、人工 ${human} 小时`,
    estimateNeeds: 'estimate names the two estimates with --agent <hours> and --human <hours>',
    verified: (code, day) => `${code}：实现前验证完成（${day}）`,
    scheduled: (code, start, end) => `${code}：计划时间 ${start} 至 ${end}`,
    scheduleStart: (code, start) => `${code}：计划从 ${start} 开始`,
    scheduleEnd: (code, end) => `${code}：计划在 ${end} 之前完成`,
    scheduleCleared: (code) => `${code}：已清除计划时间`,
    scheduleNamed: 'name a day with --start or --end, written as YYYY-MM-DD, or clear the period with --clear',
    scheduleOrder: 'the planned period cannot end before it begins',
    reviewed: (code, at, by) => `${code}：评审通过（${at}，${by === 'user' ? 'agent 代记人的确认' : 'agent 的结论'}）`,
    recorded: (code, at, decision, commit, revision) => `${code}：评审通过（${at}，agent 代记人的确认：${decision}；提交 ${commit}；指纹 ${revision.slice(0, 12)}）`,
    decisionNeedsQuote: '--decision comes with --quote "<the words of the person>"',
    quoteNeedsDecision: '--quote is given with --decision <decision>',
    noDecision: (reference) => `${reference} is not a decision the workspace records`,
    quoteDiffers: (reference) => `the words given are not the words of the decision ${reference}`,
    notCommitted: (code) => `the document of ${code} has to be committed before the confirmation of a person is recorded: commit it in the repository of the management area first`,
    confirmedByAgent: (reference) => `recorded for the person by an agent: ${reference}`,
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
    kinds: { created: '创建', status: '状态', review: '评审通过', schedule: '计划时间', estimate: '预估', work: '工作时段', deleted: '删除', restored: '恢复', verify: '工具验证' },
    reviewedBy: '评审通过者：',
    decision: '依据的决策：',
    agentHours: 'agent 工时：',
    humanHours: '人工时：',
    hoursLine: (estimate, actual) => `预估 ${estimate ?? '—'} 小时，实际 ${actual ?? '—'} 小时`,
    actors: { agent: 'agent', human: '人', unknown: '未知' },
    sources: { cli: '命令行', board: '看板界面', 'ui-agent': '界面触发的 agent', document: '文档', ledger: '账本', migration: '迁移' },
    event: (at, kind, detail, actor, source, reason) => `- ${at}  ${kind}${detail ? ` ${detail}` : ''}（${actor}，${source}）${reason ? `：${reason}` : ''}`,
  },
  'en-US': {
    colon: ': ',
    list: ', ',
    dash: '—',
    estimate: (code, agent, human) => `${code}: estimate ${agent} hour(s) for the agent, ${human} hour(s) for a person`,
    estimateNeeds: 'estimate names the two estimates with --agent <hours> and --human <hours>',
    verified: (code, day) => `${code}: verified before the implementation (${day})`,
    scheduled: (code, start, end) => `${code}: planned from ${start} to ${end}`,
    scheduleStart: (code, start) => `${code}: planned to start on ${start}`,
    scheduleEnd: (code, end) => `${code}: planned to be completed by ${end}`,
    scheduleCleared: (code) => `${code}: the planned period was cleared`,
    scheduleNamed: 'name a day with --start or --end, written as YYYY-MM-DD, or clear the period with --clear',
    scheduleOrder: 'the planned period cannot end before it begins',
    reviewed: (code, at, by) => `${code}: review passed (${at}, ${by === 'user' ? 'recorded for the person by an agent' : 'the conclusion of an agent'})`,
    recorded: (code, at, decision, commit, revision) => `${code}: review passed (${at}, recorded for the person by an agent: ${decision}; commit ${commit}; fingerprint ${revision.slice(0, 12)})`,
    decisionNeedsQuote: '--decision comes with --quote "<the words of the person>"',
    quoteNeedsDecision: '--quote is given with --decision <decision>',
    noDecision: (reference) => `${reference} is not a decision the workspace records`,
    quoteDiffers: (reference) => `the words given are not the words of the decision ${reference}`,
    notCommitted: (code) => `the document of ${code} has to be committed before the confirmation of a person is recorded: commit it in the repository of the management area first`,
    confirmedByAgent: (reference) => `recorded for the person by an agent: ${reference}`,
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
    kinds: { created: 'created', status: 'status', review: 'review passed', schedule: 'scheduled', estimate: 'estimate', work: 'work session', deleted: 'deleted', restored: 'restored', verify: 'tool verification' },
    reviewedBy: 'Confirmed by: ',
    decision: 'Decision: ',
    agentHours: 'Agent hours: ',
    humanHours: 'Human hours: ',
    hoursLine: (estimate, actual) => `estimate ${estimate ?? '—'} hour(s), actual ${actual ?? '—'} hour(s)`,
    actors: { agent: 'agent', human: 'person', unknown: 'unknown' },
    sources: { cli: 'command line', board: 'board', 'ui-agent': 'agent set to work from the page', document: 'document', ledger: 'ledger', migration: 'migration' },
    event: (at, kind, detail, actor, source, reason) => `- ${at}  ${kind}${detail ? ` ${detail}` : ''} (${actor}, ${source})${reason ? `: ${reason}` : ''}`,
  },
};

/**
 * Changes the frontmatter of the document of an entry, brings the index
 * into step with the documents again and records the event of its kind; the
 * command line states the result in the line `line` returns.
 */
function record(workspace, item, kind, changes, line, identity) {
  withWorkspaceLock(workspace.paths, () => {
    writeFrontmatter(workspace, item, changes);
    recordEvent(workspace.db, { entry: item, kind, ...identity });
    // An estimate or a planned period is a command that touches the entry.
    if (kind !== 'review') touchActivity(workspace.db, item);
    syncWorkspace(workspace);
    return 0;
  }, { lang: workspace.lang });
  return line;
}

/** `estimate <code> --agent <hours> --human <hours> [--req REQnnn]`: records the two estimates of a requirement, a feature or a task in its document — the hours of the agent and the hours of a person. */
export function estimate({ args = [], cwd, stdout, env = process.env }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['agent', 'human', 'req'], command: 'estimate' });
  const workspace = openWorkspace({ cwd });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    const item = resolveEntry(db, words[0], { req: options.req });
    if (options.agent === undefined || options.human === undefined) throw new CommandError(text.estimateNeeds, 2);
    const agent = checkedHours(options.agent, 'the estimate of the agent hours');
    const human = checkedHours(options.human, 'the estimate of the human hours');
    const line = record(workspace, item, 'estimate', { estimate_agent_hours: agent, estimate_human_hours: human }, text.estimate(item.code, agent, human), identityFrom(env, lang));
    stdout.write(`${line}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `schedule <code> [--start <day>] [--end <day>] [--clear] [--req REQnnn]`: records the planned period of a feature or a task in its document; `--clear` takes it away. */
export function schedule({ args = [], cwd, stdout, env = process.env }) {
  const { words, options } = parseArguments(args, { count: 1, flags: ['clear'], values: ['start', 'end', 'req'], command: 'schedule' });
  const workspace = openWorkspace({ cwd });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    const item = resolveEntry(db, words[0], { req: options.req });
    if (!['ft', 'task'].includes(item.kind)) throw new CommandError(`${item.code} takes no planned period: a feature or a task does`);
    const identity = identityFrom(env, lang);
    if (options.clear === true) {
      const line = record(workspace, item, 'schedule', (data) => { delete data.planned_start; delete data.planned_end; }, text.scheduleCleared(item.code), identity);
      stdout.write(`${line}\n`);
      return 0;
    }
    const start = options.start === undefined ? null : checkedDay(options.start, '--start');
    const end = options.end === undefined ? null : checkedDay(options.end, '--end');
    if (start === null && end === null) throw new CommandError(text.scheduleNamed, 2);
    if (start !== null && end !== null && end < start) throw new CommandError(text.scheduleOrder, 2);
    const changes = {};
    if (start !== null) changes.planned_start = start;
    if (end !== null) changes.planned_end = end;
    const line = record(workspace, item, 'schedule', changes, start !== null && end !== null ? text.scheduled(item.code, start, end) : start !== null ? text.scheduleStart(item.code, start) : text.scheduleEnd(item.code, end), identity);
    stdout.write(`${line}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/**
 * `review passed <code> [--decision <decision> --quote "<words>"] [--req REQnnn]`:
 * records that the review of a document passed — for a feature, a task, a
 * Hotfix entry or the Plan of a requirement. Without `--decision` it is the
 * conclusion of an agent: the review is confirmed by the agent, and the
 * execution does not start on it. With `--decision` and the `--quote` of the
 * person who ruled it, an agent records the confirmation of a person: the
 * decision has to be one the workspace records, the words have to be its
 * words, and the document has to be committed; the commit and the
 * fingerprint of the plan content are written with it (Plan decision 69).
 */
export function reviewPassed({ args = [], cwd, stdout, env = process.env }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['decision', 'quote', 'req'], command: 'review passed' });
  const workspace = openWorkspace({ cwd });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    const item = resolveEntry(db, words[0], { req: options.req });
    if (!['ft', 'task', 'hotfix', 'req'].includes(item.kind)) throw new CommandError(`${item.code} is not a document that is reviewed: a feature, a task, a Hotfix entry or the Plan of a requirement is`);
    if ((options.decision === undefined) !== (options.quote === undefined)) throw new CommandError(options.decision === undefined ? text.quoteNeedsDecision : text.decisionNeedsQuote, 2);
    const identity = identityFrom(env, lang);
    const at = reviewTime();
    const byPerson = options.decision !== undefined;
    if (byPerson) {
      const decision = decisionOf(workspace, item, options.decision);
      if (decision === null) throw new CommandError(text.noDecision(options.decision));
      if (decision.quote !== null && decision.quote !== options.quote) throw new CommandError(text.quoteDiffers(options.decision));
      const commit = committedStateOf(workspace, documentPathOf(workspace, item));
      if (commit === null) throw new CommandError(text.notCommitted(item.code));
      // The fingerprint of the plan content as it is once the fields of the review are written: they are not part of the plan content.
      const written = updateDocument(readFileSync(documentPathOf(workspace, item), 'utf8'), { review: 'confirmed', reviewed_at: at, reviewed_by: 'user', decision: options.decision });
      withWorkspaceLock(workspace.paths, () => {
        writeFrontmatter(workspace, item, { review: 'confirmed', reviewed_at: at, reviewed_by: 'user', decision: options.decision, reviewed_commit: commit, reviewed_revision: planRevisionOf(written) });
        recordEvent(db, { entry: item, kind: 'review', at, actor: identity.actor, source: identity.source, sessionId: identity.sessionId, who: identity.who, reason: text.confirmedByAgent(options.decision) });
        syncWorkspace(workspace);
        return 0;
      }, { lang });
      stdout.write(`${text.recorded(item.code, at, options.decision, commit, planRevisionOf(written))}\n`);
      return 0;
    }
    withWorkspaceLock(workspace.paths, () => {
      writeFrontmatter(workspace, item, (data) => {
        data.review = 'confirmed';
        data.reviewed_at = at;
        data.reviewed_by = 'agent';
        delete data.decision;
        delete data.reviewed_commit;
        delete data.reviewed_revision;
      });
      recordEvent(db, { entry: item, kind: 'review', at, ...identity });
      syncWorkspace(workspace);
      return 0;
    }, { lang });
    stdout.write(`${text.reviewed(item.code, at, 'agent')}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `verify passed <code> [--req REQnnn]`: records that the verification before the implementation of a feature was completed — the day, in the document of the feature. */
export function verifyPassed({ args = [], cwd, stdout, env = process.env }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['req'], command: 'verify passed' });
  const workspace = openWorkspace({ cwd });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    const item = resolveEntry(db, words[0], { req: options.req });
    if (item.kind !== 'ft') throw new CommandError(`${item.code} is not a feature: the verification before the implementation belongs to a feature`);
    const day = today();
    const line = record(workspace, item, 'review', { verified_at: day }, text.verified(item.code, day), identityFrom(env, lang));
    stdout.write(`${line}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `show <code>`: states all the tracking holds about an entry — its status, the times, the review, the two kinds of hours, the entries it depends on and those that depend on it, and its events from the first to the last. */
export function show({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['req'], command: 'show' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    const item = resolveEntry(db, words[0], { req: options.req });
    const data = frontmatterOf(workspace, item) ?? {};
    const orDash = (value) => value ?? text.dash;
    const planned = plannedOf(db, item);
    const plannedText = planned.start === null && planned.end === null ? text.dash : planned.from === 'plan' ? text.plannedFrom(orDash(planned.start), orDash(planned.end), planned.plan.name) : text.between(orDash(planned.start), orDash(planned.end));
    const hours = hoursTotalOf(db, item);
    const depends = dependenciesOf(db, item);
    const dependency = (other) => `${other.code}（${statusLabel(other.status, lang, other.kind)}）`;
    const lines = [
      text.title(item.code, data.title ?? text.dash),
      `${text.status}${statusLabel(item.status, lang, item.kind)}`,
      `${text.created}${orDash(displayTime(item.created_at))}`,
      `${text.review}${data.review ?? text.dash}${data.reviewed_at ? ` ${displayTime(data.reviewed_at)}` : ''}`,
      `${text.reviewedBy}${orDash(data.reviewed_by)}`,
      `${text.decision}${orDash(data.decision)}`,
      `${text.planned}${plannedText}`,
      `${text.started}${orDash(displayTime(item.started_at))}`,
      `${text.done}${orDash(displayTime(item.done_at))}`,
      `${text.agentHours}${text.hoursLine(hours.agent.estimate, hours.agent.actual)}`,
      `${text.humanHours}${text.hoursLine(hours.human.estimate, hours.human.actual)}`,
      `${text.upstream}${depends.upstream.length === 0 ? text.dash : depends.upstream.map(dependency).join(text.list)}`,
      `${text.downstream}${depends.downstream.length === 0 ? text.dash : depends.downstream.map(dependency).join(text.list)}`,
      text.events,
      ...eventsOf(db, item).map((event) => text.event(displayTime(event.at), text.kinds[event.kind] ?? event.kind, event.kind === 'status' ? `${statusLabel(event.from_status, lang, item.kind)} → ${statusLabel(event.to_status, lang, item.kind)}` : '', text.actors[event.actor] ?? event.actor, text.sources[event.source] ?? event.source, event.reason)),
    ];
    stdout.write(`${lines.join('\n')}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** The entries an entry depends on and those that depend on it, as the index holds the links the documents state. */
function dependenciesOf(db, item) {
  const upstream = db.prepare("SELECT item.* FROM link JOIN item ON item.id = link.to_id WHERE link.from_id = ? AND link.type = 'depends_on'").all(item.id);
  const downstream = db.prepare("SELECT item.* FROM link JOIN item ON item.id = link.from_id WHERE link.to_id = ? AND link.type = 'depends_on'").all(item.id);
  const byCode = (a, b) => compareCodes(a.code, b.code);
  return { upstream: upstream.sort(byCode), downstream: downstream.sort(byCode) };
}
