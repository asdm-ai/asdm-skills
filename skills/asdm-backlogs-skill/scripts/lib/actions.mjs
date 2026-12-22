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
 * What the board says to an agent that carries an execution action out, in
 * the working languages: the entry and its document, the way of working —
 * from the first step that is not completed, recording what every step
 * output, using `next` and `status` as the skill asks, stopping to ask when
 * something needs a decision —, how the commands of the skill are run, and
 * how the agent ends its turn. A draft is asked for by what it drafts: a
 * Hotfix entry — by its six sections, as the Hotfix record asks — or the
 * tasks and steps of a feature.
 */
const EXECUTED = {
  'zh-CN': {
    execute: {
      title: '你在执行看板上的一次「交给 agent 执行」。看板已经认领了这个条目：你从第一个未完成的步骤继续做，自己写文件、自己运行命令。',
      rules: [
        '按文档的「执行和验收步骤」从第一个未完成的步骤继续：每一步都执行它的验证动作，并把实测输出写进文档里这一步的下面。',
        '按 asdm-backlogs skill 的规则使用 next 与 status：步骤做完后用 {command} status <步骤编号> done 勾选；不要手工修改状态行或勾选框。',
        '这些命令会自动带上本次会话的标识、操作者与来源，不需要另外设置。条目的「完成」由看板在结束之后核对并写入，你不需要运行 status <条目编号> done。',
        '遇到需要裁决的事先停下询问，不要自行决定。',
        '全部步骤做完，或者需要裁决时，只回复文字说明，不要再调用工具。',
      ],
      go: '请开始。',
    },
    draft: {
      title: '你在执行看板上的一次「起草文档」。你读取文档并直接修改，产出是文档的改动，由人在 IDE 里审阅。',
      hotfix: '要做的事：为这个需求的 Hotfix 记录起草条目。',
      feature: '要做的事：为这个特性细化任务与步骤。',
      rules: {
        hotfix: [
          '读取需求的 Plan、特性文档与评审记录，找出其中写明的、还没有立档的缺陷与调整；有说明时按说明起草。',
          '每个条目先用 {command} hotfix create --req {code} --title "<标题>" 追加（编号由命令分配），再按六节填写：问题、根因、修复、影响范围、验证、与特性的关系；「验证」一节写成可以执行的步骤，每一步写明验证动作与期望输出。',
          '遵守 Hotfix 记录的格式：标题行、日期、发现环节与状态行都按已有条目的写法；不要改动已有的条目。',
          '没有可以起草的条目时，不写入任何内容，只回复说明。',
        ],
        feature: [
          '读取特性的目标与验收标准，以及需求的 Plan，在「任务分解」一节里写出任务，每个任务下写出「执行和验收步骤」，每一步写明验证动作与期望输出；编号接着已有的任务与步骤。',
          '不要改动特性的状态行，不要手工修改勾选框。',
        ],
      },
      after: '最后运行 {command} sync。',
      go: '做完之后只回复文字说明改了什么，不要再调用工具。',
    },
    entry: '要做的条目',
    requirement: '需求',
    document: '所在的文档（相对工作区根目录）',
    noRecord: 'Hotfix 记录还没有建出：先运行 {command} hotfix create --req {code}',
    note: '说明',
    none: '（无）',
    answer: '人对上一次询问的答复',
    how: '工作方式：',
    continue: '请继续：从第一个未完成的步骤继续做。如果没有未完成的步骤，或者需要人裁决，只回复文字说明，不要调用工具。',
    notReached: { timeout: 'agent 在限定时间内没有进展', cancelled: 'agent 的这一轮被取消', other: 'agent 没有完成这一轮' },
  },
  'en-US': {
    execute: {
      title: 'You are carrying out "Have the agent execute", an action a person triggered on the board. The board has claimed the entry: go on from the first step that is not completed, writing files and running commands yourself.',
      rules: [
        'Go on from the first step that is not completed in "Steps of execution and acceptance" of the document: carry out the verification action of every step and record what it actually output under that step in the document.',
        'Use next and status as the asdm-backlogs skill asks: once a step is done check it with {command} status <step code> done; never change a status line or a checkbox by hand.',
        'These commands carry the identifier, the actor and the source of this session on their own; nothing has to be set. The board checks whether the entry can be completed once you are done and writes it: you do not run status <entry code> done.',
        'When something needs a decision, stop and ask; do not decide on your own.',
        'When every step is done, or when you need a decision, answer with text alone and call no tool.',
      ],
      go: 'Begin.',
    },
    draft: {
      title: 'You are carrying out "Draft documents", an action a person triggered on the board. You read documents and change them yourself; the result is a change of documents that a person reviews in the IDE.',
      hotfix: 'What to do: draft entries for the Hotfix record of this requirement.',
      feature: 'What to do: work out the tasks and the steps of this feature.',
      rules: {
        hotfix: [
          'Read the Plan of the requirement, the documents of its features and its review log, and find the defects and the adjustments they state that have no entry yet; when there is a note, draft what it asks for.',
          'Add each entry with {command} hotfix create --req {code} --title "<title>" first — the command gives its number —, then fill in its six sections: problem, root cause, fix, scope, verification and relation to the features; write "Verification" as steps that can be carried out, each with its verification action and its expected output.',
          'Keep to the format of the Hotfix record: the heading, the date, where it was found and the status line are written as those of the entries that are there; do not change an entry that is there.',
          'When there is nothing to draft, write nothing and answer with what you found.',
        ],
        feature: [
          'Read what the feature is for and how it is accepted, and the Plan of the requirement; write the tasks under "Task breakdown", and under every task its "Steps of execution and acceptance", each step with its verification action and its expected output; number them after the tasks and the steps that are there.',
          'Do not change the status line of the feature and never change a checkbox by hand.',
        ],
      },
      after: 'Then run {command} sync.',
      go: 'When you are done, answer with text alone saying what you changed, and call no tool.',
    },
    entry: 'Entry',
    requirement: 'Requirement',
    document: 'Document (relative to the root of the workspace)',
    noRecord: 'The Hotfix record does not exist yet: run {command} hotfix create --req {code} first',
    note: 'Note',
    none: '(none)',
    answer: 'What a person answered the last question',
    how: 'How to work:',
    continue: 'Go on: continue from the first step that is not completed. When no step is left, or when a person has to decide, answer with text alone and call no tool.',
    notReached: { timeout: 'the agent made no progress in time', cancelled: 'the turn of the agent was cancelled', other: 'the agent did not finish its turn' },
  },
};

/**
 * The request the board makes of an agent that carries an execution action
 * out, in the working language: what is to be done — the entry with its
 * title and its document for `execute`; for `draft` the requirement whose
 * Hotfix record is drafted — `facts.path` is `null` when there is none yet —
 * or the feature whose tasks and steps are worked out —, the note of the
 * person, what a person answered when the session was carried through after
 * a question, the way of working and how the turn ends. `command` is how the
 * commands of the skill are run.
 */
export function executionRequestOf(lang, { action, facts, note = null, answer = null, command = 'asdm-backlogs' }) {
  const text = EXECUTED[lang] ?? EXECUTED['zh-CN'];
  const asked = text[action];
  const line = (label, value) => `${label}${lang === 'en-US' ? ': ' : '：'}${value}`;
  const fill = (rule) => rule.replaceAll('{command}', command).replaceAll('{code}', facts.code);
  const name = `${facts.code}${facts.title ? ` ${facts.title}` : ''}`;
  // A draft is asked for by what it drafts: the Hotfix record of a requirement, or the tasks and steps of a feature.
  const drafting = facts.kind === 'req' ? 'hotfix' : 'feature';
  const lines = [asked.title, ''];
  if (action === 'draft') lines.push(asked[drafting]);
  if (action === 'draft' && drafting === 'hotfix') lines.push(line(text.requirement, name), line(text.document, facts.path ?? fill(text.noRecord)));
  else lines.push(line(text.entry, `${name}${lang === 'en-US' ? `(${facts.kindWord ?? facts.kind})` : `（${facts.kindWord ?? facts.kind}）`}`), line(text.document, facts.path));
  lines.push(line(text.note, note ?? text.none));
  if (answer !== null) lines.push(line(text.answer, answer));
  lines.push('', text.how, ...(Array.isArray(asked.rules) ? asked.rules : asked.rules[drafting]).map((rule) => `- ${fill(rule)}`));
  if (action === 'draft') lines.push(`- ${fill(asked.after)}`);
  return [...lines, '', asked.go].join('\n');
}

/** What the board says to an agent that ended a turn of an execution with work left: to go on, and how to end when there is nothing left or a person has to decide. */
export function continuationOf(lang) {
  return (EXECUTED[lang] ?? EXECUTED['zh-CN']).continue;
}

/** Why a turn of an execution did not end as the agent's answer, in the working language. */
export function notReachedOf(lang, why) {
  return (EXECUTED[lang] ?? EXECUTED['zh-CN']).notReached[why] ?? why;
}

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
