// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The definitions of the actions a person triggers on the board, the parsing of the structured conclusion an agent returns, and the kinds and the texts of the refusals of the hard rules.

/** The three groups of actions: a status action changes the status of an entry; a proposal action has an agent propose what a person confirms before the server writes it; an execution action has the agent write itself. */
export const ACTION_GROUPS = ['status', 'proposal', 'execution'];

/** The four checks of the validation layer that follow a commit, in their order: the status is the one expected, the document and the tracking store agree, `check` reports no problem, and the files that changed are within the expected range. */
export const CHECKS = ['status', 'store', 'check', 'files'];

/** The values of the conclusion of an agent: the action can be executed; it is not executed, with a reason and a suggestion; a person has to decide. */
export const CONCLUSIONS = ['execute', 'do_not_execute', 'needs_human'];

/** The three kinds of refusal of the hard rules: an entry it depends on is not completed; an entry under it is not completed; the entry is in progress with a work session that has not ended. */
export const REFUSAL_KINDS = ['upstream', 'incomplete', 'claimed'];

/** A change brought about by a person on the page, where the board executes an action directly — the fast lane. */
const FROM_PAGE = { actor: 'human', source: 'board' };

/** A change an agent assessed — the conclusion is `execute` — and the server of the board writes; the session is recorded with the event. */
const FROM_ASSESSED = { actor: 'human', source: 'ui-agent' };

/**
 * The definitions of the actions of the "list of actions", by name:
 *
 * - `group`: one of `ACTION_GROUPS`;
 * - `title`: the name of the action in the two working languages;
 * - `inputs`: what the action takes — `code` is the entry, `note` a remark, `reason` the reason a person states, `children` whether the entries under it are cancelled too, `proposal` what an agent proposed and a person confirms; `required` names the ones that have to be given;
 * - `direct`: the case the board executes directly without an agent — `when` names the case, `detail` states it in the two languages — and `writes` what is written: the status, whether the reason of the input is recorded with the event, who brings the change about and where it comes from; `null` when the action is never executed directly;
 * - `agent`: the case handed to an agent, with what it writes — `null` when the agent writes nothing and the action is never handed to an agent;
 * - `verify`: the checks of `CHECKS` that follow.
 */
export const ACTIONS = {
  start: {
    group: 'status',
    title: { 'zh-CN': '开始', 'en-US': 'Start' },
    inputs: ['code', 'note'],
    required: ['code'],
    direct: {
      when: 'ready',
      detail: { 'zh-CN': '条目在「下一步」里：上游已完成、未被阻塞、未被认领。写入进行中并开始计时，从「下一步」消失', 'en-US': 'the entry is in Next — its upstream entries are completed, it is neither blocked nor claimed; it is written in progress, the clock starts and it leaves Next' },
      writes: { status: 'doing', reason: null, ...FROM_PAGE },
    },
    agent: {
      when: 'not-ready',
      detail: { 'zh-CN': '条目还不可开始：agent 说明原因，给出「处理上游」等建议，不写入', 'en-US': 'the entry cannot be started yet: the agent states why and suggests what to do — to deal with an upstream entry —; nothing is written' },
      writes: null,
    },
    verify: [...CHECKS],
  },
  complete: {
    group: 'status',
    title: { 'zh-CN': '完成', 'en-US': 'Complete' },
    inputs: ['code', 'note'],
    required: ['code'],
    direct: {
      when: 'children-done',
      detail: { 'zh-CN': '下级都已完成或已取消。写入已完成，计时结束，下游条目变为可以开始；下级任务没有证据文件时，在界面上请人确认', 'en-US': 'every entry under it is completed or cancelled; it is written completed, the clock stops and the entries that depend on it can be started — a task under it without a file of evidence is put to a person on the page' },
      writes: { status: 'done', reason: null, ...FROM_PAGE },
    },
    agent: {
      when: 'children-open',
      detail: { 'zh-CN': '下级未完成：agent 找出有通过的实测记录却没勾选的步骤，请人确认后勾选，再完成；其余情况说明缺什么', 'en-US': 'an entry under it is not completed: the agent finds the steps whose recorded results passed while they are not checked, a person confirms and they are checked, then the entry is completed; otherwise the agent states what is missing' },
      writes: { status: 'done', reason: null, ...FROM_ASSESSED },
    },
    verify: [...CHECKS],
  },
  pause: {
    group: 'status',
    title: { 'zh-CN': '暂停', 'en-US': 'Pause' },
    inputs: ['code', 'note'],
    required: ['code'],
    direct: {
      when: 'always',
      detail: { 'zh-CN': '写入待开始：计时结束，条目回到「下一步」，已完成的步骤保留', 'en-US': 'it is written not started: the clock stops, the entry is back in Next and its completed steps stay' },
      writes: { status: 'todo', reason: null, ...FROM_PAGE },
    },
    agent: null,
    verify: [...CHECKS],
  },
  block: {
    group: 'status',
    title: { 'zh-CN': '阻塞', 'en-US': 'Block' },
    inputs: ['code', 'reason'],
    required: ['code', 'reason'],
    direct: {
      when: 'always',
      detail: { 'zh-CN': '人填写原因后写入阻塞，原因记入变迁；条目及其下级显示为不可开始', 'en-US': 'a person states the reason and the entry is written blocked, the reason is recorded with the event; the entry and the entries under it are shown as not startable' },
      writes: { status: 'blocked', reason: 'input', ...FROM_PAGE },
    },
    agent: null,
    verify: [...CHECKS],
  },
  cancel: {
    group: 'status',
    title: { 'zh-CN': '取消', 'en-US': 'Cancel' },
    inputs: ['code', 'children', 'note'],
    required: ['code'],
    direct: {
      when: 'always',
      detail: { 'zh-CN': '界面上列出依赖它的下游条目，并由人选择下级是否一并取消；确认后写入已取消。历史保留，等待它的条目解除等待', 'en-US': 'the page lists the entries that depend on it and a person chooses whether the entries under it are cancelled too; once confirmed the entry is written cancelled. The history stays and the entries waiting for it stop waiting' },
      writes: { status: 'cancelled', reason: null, ...FROM_PAGE },
    },
    agent: null,
    verify: [...CHECKS],
  },
  review: {
    group: 'status',
    title: { 'zh-CN': '复核', 'en-US': 'Review' },
    inputs: ['code', 'note'],
    required: ['code'],
    direct: null,
    agent: {
      when: 'always',
      detail: { 'zh-CN': '只读：核对文档里的记录是否支持当前状态、证据是否齐全、工时是否偏差，给出报告与修正建议，不写入', 'en-US': 'read only: the agent checks whether the records in the documents support the status, whether the evidence is complete and whether the hours are off, gives a report with suggestions and writes nothing' },
      writes: null,
    },
    verify: ['files'],
  },
  'analyze-dependencies': {
    group: 'proposal',
    title: { 'zh-CN': '分析依赖', 'en-US': 'Analyze dependencies' },
    inputs: ['code', 'proposal'],
    required: ['code'],
    direct: null,
    agent: {
      when: 'always',
      detail: { 'zh-CN': '读特性文档的「前置依赖」与「前置条件」，提出依赖表；人在活动中心里确认之后，服务端用 dep add 逐条登记，「等待」标记与 next 随之变化', 'en-US': 'the agent reads "Prerequisites" and "Preconditions" of the feature document and proposes a table of dependencies; once a person confirms it in the activity center, the server registers each with dep add, and the waiting marks and next change' },
      writes: { command: 'dep add', reason: null, ...FROM_ASSESSED },
    },
    verify: ['store', 'check', 'files'],
  },
  'align-progress': {
    group: 'proposal',
    title: { 'zh-CN': '对齐进度', 'en-US': 'Align progress' },
    inputs: ['code', 'proposal'],
    required: ['code'],
    direct: null,
    agent: {
      when: 'always',
      detail: { 'zh-CN': '找出步骤都完成、任务却没标完成这类不一致；人在活动中心里确认之后，服务端批量完成上级条目，Plan 的进度概要一致', 'en-US': 'the agent finds what is out of step — steps completed while their task is not marked so; once a person confirms it in the activity center, the server completes the entries above them and the progress of the Plan agrees' },
      writes: { command: 'status', status: 'done', reason: null, ...FROM_ASSESSED },
    },
    verify: [...CHECKS],
  },
  execute: {
    group: 'execution',
    title: { 'zh-CN': '交给 agent 执行', 'en-US': 'Have the agent execute' },
    inputs: ['code', 'note'],
    required: ['code'],
    direct: null,
    agent: {
      when: 'always',
      detail: { 'zh-CN': '认领后从第一个未完成的步骤继续做，进度显示在活动中心，结束后自动走「完成」的核对；agent 自己写文件，写到了哪里由校验层列出', 'en-US': 'the entry is claimed and the agent goes on from the first step that is not completed; the progress is shown in the activity center and the checks of "complete" follow once it ends. The agent writes files itself and the validation layer lists where' },
      writes: { status: 'doing', reason: null, ...FROM_ASSESSED, by: 'agent' },
    },
    verify: [...CHECKS],
  },
  draft: {
    group: 'execution',
    title: { 'zh-CN': '起草文档', 'en-US': 'Draft documents' },
    inputs: ['code', 'note'],
    required: ['code'],
    direct: null,
    agent: {
      when: 'always',
      detail: { 'zh-CN': '按六节起草 Hotfix 条目、为草稿特性细化任务与步骤；产出是文档改动，由人在 IDE 里审阅', 'en-US': 'the agent drafts a Hotfix entry by its six sections, or refines the tasks and steps of a feature in draft; the result is a change of documents that a person reviews in the IDE' },
      writes: { by: 'agent', reason: null },
    },
    verify: ['store', 'check', 'files'],
  },
};

/**
 * The conclusion an agent returns as a structured result, or `null` when it
 * cannot be taken — the caller records a failure and writes nothing. The
 * output is one JSON object; when a code block or other text surrounds it,
 * the first object is taken. `conclusion` is one of `CONCLUSIONS`; `reason`
 * and `suggestion` are strings, empty when they are missing. What cannot be
 * parsed, a value that is not known and an additional field that is not a
 * string give `null`.
 */
export function parseConclusion(text) {
  if (typeof text !== 'string' || text.trim() === '') return null;
  const source = text.trim();
  let value;
  try {
    value = JSON.parse(source);
  } catch {
    const object = firstObject(source);
    if (object === null) return null;
    try {
      value = JSON.parse(object);
    } catch {
      return null;
    }
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  if (!CONCLUSIONS.includes(value.conclusion)) return null;
  const { reason, suggestion } = value;
  if ((reason !== undefined && typeof reason !== 'string') || (suggestion !== undefined && typeof suggestion !== 'string')) return null;
  return { conclusion: value.conclusion, reason: reason ?? '', suggestion: suggestion ?? '' };
}

/** The first object of a text — from its opening brace to the brace that closes it —, or `null` when there is none; braces inside strings do not count. */
function firstObject(text) {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let quoted = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '\\') index += 1;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return null;
}

/** The JSON object of an output — the whole of it, or the first one in it —, or `null` when there is none that can be read. */
function objectOf(text) {
  if (typeof text !== 'string' || text.trim() === '') return null;
  const source = text.trim();
  try {
    return JSON.parse(source);
  } catch {
    const object = firstObject(source);
    if (object === null) return null;
    try {
      return JSON.parse(object);
    } catch {
      return null;
    }
  }
}

/** The fields of a part of a proposal by the action it belongs to: a dependency an entry depends on another one for `analyze-dependencies`; a status for the status actions and for `align-progress`. */
const PARTS = { 'analyze-dependencies': ['code', 'dependsOn'], 'align-progress': ['code', 'status'] };

/**
 * The proposal an agent returns with its conclusion — what the server is to
 * write once a person confirms it —, or `null` when the output holds no
 * proposal that can be read. A proposal is a list of parts: `{ code, status }`
 * — an entry and the status it is to take — for the status actions and for
 * `align-progress`; `{ code, dependsOn }` — an entry and the entry it is to
 * depend on — for `analyze-dependencies`. A proposal that is not a list, and
 * a part whose two fields are not text, give `null`.
 */
export function proposalOf(text, action = null) {
  const value = objectOf(text);
  const proposal = value?.proposal;
  if (proposal === undefined || proposal === null) return null;
  if (!Array.isArray(proposal)) return null;
  const fields = PARTS[action] ?? PARTS['align-progress'];
  const parts = proposal.map((part) => (part !== null && typeof part === 'object' && fields.every((field) => typeof part[field] === 'string') ? Object.fromEntries(fields.map((field) => [field, part[field]])) : null));
  return parts.includes(null) ? null : parts;
}

/**
 * The texts of the three kinds of refusal in the two working languages; a
 * text that names the entries takes their names — already stated with their
 * status where they are — as `listed`.
 */
const REFUSALS = {
  upstream: {
    'zh-CN': (listed) => `它的上游依赖还没有完成：${listed.join('、')}`,
    'en-US': (listed) => `the entries it depends on are not all completed: ${listed.join(', ')}`,
  },
  incomplete: {
    'zh-CN': (listed) => `它下面的条目还没有全部完成：${listed.join('、')}`,
    'en-US': (listed) => `its entries are not all completed: ${listed.join(', ')}`,
  },
  claimed: {
    'zh-CN': '它已是「进行中」，且有一个没有结束的工作时段——已被认领',
    'en-US': 'it is in progress already and a work session is open — it is claimed',
  },
};

/** The text of a kind of refusal in a working language; `listed` names the entries the refusal is about. */
export function refusalText(kind, lang, listed = []) {
  const texts = REFUSALS[kind];
  if (texts === undefined) throw new RangeError(`unknown refusal: ${kind}`);
  const text = texts[lang];
  if (text === undefined) throw new RangeError(`unknown language: ${lang}`);
  return typeof text === 'function' ? text(listed) : text;
}
