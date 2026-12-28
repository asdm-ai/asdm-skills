// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The data dictionary of the documents of a requirement suite: the fields every kind of document takes, the values the tool fixes, the default values of the two tables a workspace configures, and the check of a frontmatter against all of it.
import { featureCode, kindOfCode } from './codes.mjs';

/** Whether a field is required, optional or does not apply in a kind of document. */
export const REQUIRED = 'required';
export const OPTIONAL = 'optional';
export const NOT_APPLICABLE = 'not-applicable';

/** The kinds of documents that carry a frontmatter: the six main-line documents — the Plan of a requirement, its Solution, a draft, the overview of a feature, a task and a Hotfix entry — and every other document, which is `document`. */
export const DOCUMENT_KINDS = ['requirement', 'solution', 'draft', 'feature', 'task', 'hotfix', 'document'];

/** The main-line documents: every kind but `document`. */
export const MAINLINE_KINDS = DOCUMENT_KINDS.filter((kind) => kind !== 'document');

// The kind of an item — as `codes.mjs` reads it — that the code of each kind of document is. A document carries the code of its requirement, or of the feature, the task or the Hotfix entry it belongs to.
const CODE_LEVEL = { requirement: ['req'], solution: ['req'], draft: ['req'], feature: ['ft'], task: ['task'], hotfix: ['hotfix'], document: ['req', 'ft', 'task', 'hotfix'] };

// Work statuses. A step takes `todo` and `done` only; its checkbox tells them apart.
/** The work statuses of an entry. */
export const STATUSES = ['todo', 'doing', 'done', 'blocked', 'cancelled'];

/** The work statuses a step takes: the five every entry takes (Plan decision 92). */
export const STEP_STATUSES = STATUSES;

/** The review statuses of a document; they are a dimension of their own, apart from the work status. */
export const REVIEWS = ['draft', 'pending', 'confirmed'];

/** Who confirmed a review that passed; only a confirmation by `user` lets the execution start. */
export const REVIEWERS = ['user', 'agent'];

/** Who reported a Hotfix entry. */
export const REPORTERS = ['user', 'agent'];

/** Whom an entry is assigned to: who is planned to do it. */
export const ASSIGNEES = ['agent', 'user', 'both'];

/** The types of a document of the kind `document`. */
export const DOCUMENT_TYPES = ['reference', 'design', 'review-log', 'test-report', 'screenshots', 'closing', 'record', 'decision'];

/** The types of the rows of the progress summary of a Plan; they are not written into a document. */
export const ROW_TYPES = ['feature', 'task', 'hotfix', 'deliverable'];

/** The statuses of a plan; the tracking store holds them. */
export const PLAN_STATUSES = ['planning', 'active', 'closed'];

/** The kinds of the events of an entry; the tracking store holds them. */
export const EVENT_KINDS = ['created', 'status', 'review', 'schedule', 'estimate', 'work', 'deleted', 'restored', 'verify'];

/** Who made a change; the tracking store holds it. */
export const OPERATORS = ['agent', 'human', 'unknown'];

/** Where a change came from; the tracking store holds it. */
export const SOURCES = ['cli', 'board', 'ui-agent', 'document', 'ledger', 'migration'];

/** The types of a link between two entries; the tracking store holds them. */
export const LINK_TYPES = ['depends_on', 'relates_to'];

/** The types of a file of a requirement suite; the tracking store holds them. */
export const FILE_TYPES = ['doc', 'report', 'evidence', 'image', 'other'];

/** The roles a file takes for the entry it is linked to; the tracking store holds them. */
export const FILE_ROLES = ['solution', 'plan', 'feature', 'hotfix', 'review-log', 'document', 'evidence', 'test-report', 'screenshots', 'asset'];

/** How a file came to be linked to an entry; the tracking store holds it. */
export const LINK_SOURCES = ['convention', 'link', 'explicit'];

/** The states of the activity of an entry as the board shows them; they are worked out when the board reads, not stored. */
export const ACTIVITY_STATES = ['idle', 'working', 'active', 'stale'];

/**
 * The default categories of a step. A workspace can add, remove or rename
 * them; the defaults are never renamed or removed once published.
 */
export const STEP_CATEGORIES = [
  { code: 'static', meaning: 'Changing files, creating directories, writing documents, or running unit tests in a temporary directory' },
  { code: 'build', meaning: 'Compiling, running every test and every check' },
  { code: 'process', meaning: 'Starting or using a real process, service or port' },
  { code: 'ui', meaning: 'Verifying the interface in a browser and taking screenshots' },
  { code: 'ui_exempt', meaning: 'The task has no interface; the step points to the step that takes over its interface' },
];

/** The parts of a step, by the label they are written with: the verification, the expected output, the assertions — the executable form of the expected output — and the recorded results. */
export const STEP_PARTS = ['verify', 'expect', 'assert', 'record'];

/**
 * The default places a Hotfix entry is found in. A workspace can add, remove
 * or rename them; the defaults are never renamed or removed once published.
 */
export const FOUND_IN = [
  { code: 'review', meaning: 'Found while a plan or a document was reviewed' },
  { code: 'execution', meaning: 'Found while an agent executed a step' },
  { code: 'verification', meaning: 'Found while testing, verifying the interface or checking evidence' },
  { code: 'after-release', meaning: 'Found after going live or after the delivery' },
  { code: 'in-tool', meaning: 'Found on the board or on the command line' },
];

/** The kinds of test data a feature works with. */
export const TEST_DATA = ['temporary', 'real', 'none'];

/** Whether a feature touches production. */
export const PRODUCTION = ['none', 'read-only', 'write'];

/** The fields of the environment information of a feature overview. */
export const ENVIRONMENT_FIELDS = ['env', 'env_min', 'env_checked_on', 'ports', 'test_data', 'external', 'production'];

/** The fixed items of a document that records a decision: who ruled, the words of the user, when, what was ruled, where the proposal of the agent is, what the decision approves and — as the only item that can be left out — the review it rests on. */
export const DECISION_FIELDS = ['ruled_by', 'quote', 'ruled_at', 'decides', 'proposal', 'approves', 'review_ref'];

/**
 * The fields of a frontmatter in their four segments: the identity, which
 * every document has; the status and the review, which the main-line
 * documents have; the ownership, the description and the plan; and the
 * environment and the dates. A field that does not apply to a document is not
 * written; what is written comes in this order.
 */
export const FIELD_SEGMENTS = Object.freeze({
  identity: ['schema', 'kind', 'code', 'title'],
  review: ['status', 'substatus', 'review', 'reviewed_at', 'review_note', 'reviewed_by', 'decision', 'reviewed_commit', 'reviewed_revision', 'verified_at'],
  plan: ['feature', 'depends_on', 'relates_to', 'owner', 'assignee', 'summary', 'deliverables', 'estimate_agent_hours', 'estimate_human_hours', 'estimate_hours', 'planned_start', 'planned_end', 'files'],
  environment: ['baseline', 'branch', ...ENVIRONMENT_FIELDS, 'type', ...DECISION_FIELDS, 'date', 'found_in', 'reported_by'],
});

/** The fields of a frontmatter, in the order they are written. */
export const FIELD_ORDER = Object.values(FIELD_SEGMENTS).flat();

// What every field is in every kind of document, in the order of
// `DOCUMENT_KINDS`: `r` required, `o` optional, `-` the field does not apply.
const MATRIX = {
  schema: 'rrrrrrr',
  kind: 'rrrrrrr',
  code: 'rrrrrrr',
  title: 'rrrrrrr',
  status: 'r--rrr-',
  substatus: 'o--ooo-',
  review: 'orrrrr-',
  reviewed_at: 'oooooo-',
  review_note: 'oooooo-',
  reviewed_by: 'oooooo-',
  decision: 'oooooo-',
  reviewed_commit: 'oooooo-',
  reviewed_revision: 'oooooo-',
  verified_at: '---o---',
  feature: '----r--',
  depends_on: '---ooo-',
  relates_to: '-----ro',
  owner: 'o--ooo-',
  assignee: '---oo--',
  summary: '---ooo-',
  deliverables: '---ooo-',
  estimate_agent_hours: 'o--oo--',
  estimate_human_hours: 'o--oo--',
  estimate_hours: '----o--',
  planned_start: '---oo--',
  planned_end: '---oo--',
  files: 'o--ooo-',
  baseline: '---r---',
  branch: '---r---',
  env: '---o---',
  env_min: '---o---',
  env_checked_on: '---o---',
  ports: '---o---',
  test_data: '---o---',
  external: '---o---',
  production: '---o---',
  type: '------o',
  ruled_by: '------o',
  quote: '------o',
  ruled_at: '------o',
  decides: '------o',
  proposal: '------o',
  approves: '------o',
  review_ref: '------o',
  date: '-----ro',
  found_in: '-----r-',
  reported_by: '-----r-',
};

const RULE_OF = { r: REQUIRED, o: OPTIONAL, '-': NOT_APPLICABLE };

/**
 * Whether a field is required, optional or does not apply in a kind of
 * document; `null` for a field that is not in the data dictionary.
 */
export function fieldRule(kind, field) {
  if (!DOCUMENT_KINDS.includes(kind)) throw new RangeError(`unknown kind of document: ${kind}`);
  const row = MATRIX[field];
  return row === undefined ? null : RULE_OF[row[DOCUMENT_KINDS.indexOf(kind)]];
}

/**
 * The keys of a frontmatter that do not follow `FIELD_ORDER`, in the order
 * they come: each is `{ field, after }` — the field stands after a field that
 * should follow it. A key the dictionary does not know is not judged: it is
 * kept as it is, and what this skill writes puts it last.
 */
export function fieldsOutOfOrder(keys) {
  const out = [];
  let latest = -1;
  let after = null;
  for (const key of keys) {
    const index = FIELD_ORDER.indexOf(key);
    if (index === -1) continue;
    if (index < latest) out.push({ field: key, after });
    else {
      latest = index;
      after = key;
    }
  }
  return out;
}

/**
 * The groups of values that have a text to display, each by the key it has in
 * every file of the texts of the board — the text of a value is the entry of
 * its code under that key. A value of a group that a workspace configures is
 * added to its file by the command that adds the value.
 */
export const TEXT_GROUPS = {
  kinds: DOCUMENT_KINDS,
  words: STATUSES,
  hotfixWords: STATUSES,
  reviews: REVIEWS,
  reviewers: REVIEWERS,
  reporters: REPORTERS,
  assignees: ASSIGNEES,
  documentTypes: DOCUMENT_TYPES,
  rowTypes: ROW_TYPES,
  activity: ACTIVITY_STATES,
  stepCategories: STEP_CATEGORIES.map((entry) => entry.code),
  stepParts: STEP_PARTS,
  foundIn: FOUND_IN.map((entry) => entry.code),
  planStatuses: PLAN_STATUSES,
  eventKinds: EVENT_KINDS,
  operators: OPERATORS,
  sources: SOURCES,
  linkTypes: LINK_TYPES,
  fileTypes: FILE_TYPES,
  fileRoles: FILE_ROLES,
  linkSources: LINK_SOURCES,
  testData: TEST_DATA,
  production: PRODUCTION,
};

function isMapping(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function describe(value) {
  if (value === null) return 'null';
  if (value === undefined) return 'missing';
  if (Array.isArray(value)) return 'a list';
  if (isMapping(value)) return 'a mapping';
  return `a ${typeof value}`;
}

/** A value for a message: a text in quotes, a number or a flag as it is, anything else by what it is. */
function shown(value) {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return describe(value);
}

/** A problem of a frontmatter: `field` names the field — the key inside it follows a dot — and `code` names the rule. */
function issue(field, code, message) {
  return { field, code, message };
}

/** Whether a value is a day of the calendar written `YYYY-MM-DD`. */
function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Whether a value is a day and a time with its zone, written as ISO 8601: `2026-12-25T10:30:00+08:00`, `2026-12-25T10:30+08:00` or `2026-12-25T02:30:00Z`. */
function isDateTime(value) {
  const match = typeof value === 'string' ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(value) : null;
  if (match === null || !isDate(match[1])) return false;
  const [, , hour, minute, second, zone] = match;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second ?? 0) > 59) return false;
  return zone === 'Z' || (Number(zone.slice(1, 3)) <= 23 && Number(zone.slice(4)) <= 59);
}

/** Checks that the value of a field is right; it returns the problem of the value, the problems of the keys inside it, or `null` when the value is right. `context` carries the kind of the document, the whole frontmatter and the tables of the workspace. */
const text = (field) => (value) => (typeof value === 'string' && value.trim() !== '' ? null : issue(field, 'type', `${field} is a text that is not empty — not ${shown(value)}`));

const date = (field) => (value) => (isDate(value) ? null : issue(field, 'format', `${field} is a day written YYYY-MM-DD — not ${shown(value)}`));

const dayOrTime = (field) => (value) => (isDate(value) || isDateTime(value) ? null : issue(field, 'format', `${field} is a day written YYYY-MM-DD, or a day and a time with its zone written as ISO 8601 — not ${shown(value)}`));

const oneOf = (field, values) => (value) => (values.includes(value) ? null : issue(field, 'value', `${field} is one of ${values.join(', ')} — not ${shown(value)}`));

const matching = (field, pattern, what) => (value) => (typeof value === 'string' && pattern.test(value) ? null : issue(field, 'value', `${field} is ${what} — not ${shown(value)}`));

const nonNegative = (field) => (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? null : issue(field, 'value', `${field} is a number from 0 on — not ${shown(value)}`));

const stringList = (field, one, many) => (value) => {
  if (!Array.isArray(value)) return issue(field, 'type', `${field} is a list of ${many} — not ${describe(value)}`);
  const entry = value.find((item) => typeof item !== 'string' || item.trim() === '');
  return entry === undefined ? null : issue(field, 'value', `every entry of ${field} is ${one} — not ${shown(entry)}`);
};

const codeList = (field, levels, one, many) => (value) => {
  if (!Array.isArray(value)) return issue(field, 'type', `${field} is a list of ${many} — not ${describe(value)}`);
  const entry = value.find((item) => !levels.includes(kindOfCode(item)));
  return entry === undefined ? null : issue(field, 'value', `every entry of ${field} is ${one} — not ${shown(entry)}`);
};

const versions = (field) => (value) => {
  if (!isMapping(value)) return issue(field, 'type', `${field} is a mapping of a tool and its version — not ${describe(value)}`);
  return Object.entries(value)
    .filter(([, version]) => typeof version !== 'string' || version.trim() === '')
    .map(([tool, version]) => issue(`${field}.${tool}`, 'value', `the version of ${tool} is a text that is not empty — not ${shown(version)}`));
};

const ports = (field) => (value) => {
  if (!isMapping(value)) return issue(field, 'type', `${field} is a mapping of a process and its port — not ${describe(value)}`);
  return Object.entries(value)
    .filter(([, port]) => !Number.isInteger(port) || port < 1 || port > 65535)
    .map(([name, port]) => issue(`${field}.${name}`, 'value', `the port of ${name} is a whole number from 1 to 65535 — not ${shown(port)}`));
};

/** The problem of a path that is not relative to the directory of the requirement and written with forward slashes, or `null`. */
function pathProblem(field, value) {
  if (typeof value !== 'string' || value.trim() === '') return issue(field, 'type', `${field} is a path that is not empty — not ${shown(value)}`);
  if (value.startsWith('/') || value.includes('\\')) return issue(field, 'value', `${field} is a path relative to the directory of the requirement, written with forward slashes — not ${shown(value)}`);
  return null;
}

const paths = (field) => (value) => {
  const problem = stringList(field, 'a path', 'paths')(value);
  if (problem !== null) return problem;
  return value.map((item) => pathProblem(field, item)).find((problem) => problem !== null) ?? null;
};

const baseline = (field) => (value) => {
  if (!isMapping(value)) return issue(field, 'type', `${field} is a mapping with the repository, its branch or tag and its commit — not ${describe(value)}`);
  const problems = [];
  for (const key of ['repo', 'ref', 'commit']) {
    const part = value[key];
    if (part === undefined && key === 'commit') continue;
    if (typeof part !== 'string' || part.trim() === '') problems.push(issue(`${field}.${key}`, part === undefined ? 'missing' : 'value', `${field}.${key} is a text that is not empty — not ${shown(part)}`));
  }
  return problems;
};

/** The problems of a list whose every item is a mapping with the fields `fields` take: a `file` that is a path, and the other fields — each a text that is not empty. */
const fileAndText = (field, what, fields) => (value) => {
  if (!Array.isArray(value)) return issue(field, 'type', `${field} is a list of ${what} — not ${describe(value)}`);
  const problems = [];
  value.forEach((item, index) => {
    const name = `${field}[${index}]`;
    if (!isMapping(item)) {
      problems.push(issue(name, 'type', `${name} is a mapping with ${['a file', ...fields.map((name) => `its ${name}`)].join(' and ')} — not ${shown(item)}`));
      return;
    }
    const file = pathProblem(`${name}.file`, item.file);
    if (file !== null) problems.push(file);
    for (const key of fields) {
      const found = text(`${name}.${key}`)(item[key]);
      if (found !== null) problems.push(found);
    }
  });
  return problems;
};

/** What every field takes. */
const CHECKS = {
  schema: (value) => (Number.isInteger(value) && value >= 1 ? null : issue('schema', 'value', `schema is a whole number from 1 on — not ${shown(value)}`)),
  kind: oneOf('kind', DOCUMENT_KINDS),
  code: (value, { kind }) => (CODE_LEVEL[kind].includes(kindOfCode(value)) ? null : issue('code', 'value', `code is the code of a ${kind} — not ${shown(value)}`)),
  title: text('title'),
  status: oneOf('status', STATUSES),
  substatus: matching('substatus', /^[a-z][a-z0-9_-]*$/, 'the code of a sub-status: lower-case letters, digits, underscores and hyphens, starting with a letter'),
  review: oneOf('review', REVIEWS),
  reviewed_at: dayOrTime('reviewed_at'),
  review_note: text('review_note'),
  reviewed_by: oneOf('reviewed_by', REVIEWERS),
  decision: matching('decision', /^(DECISION\d+|#\d+)$/, 'the reference of a decision, written DECISION<number>, or #<number> for a decision that was ruled before the documents were converted'),
  reviewed_commit: matching('reviewed_commit', /^[0-9a-f]{7,40}$/, 'the short or full number of a commit'),
  reviewed_revision: matching('reviewed_revision', /^[0-9a-f]{64}$/, 'the fingerprint of the plan content: 64 hexadecimal digits'),
  verified_at: date('verified_at'),
  feature: (value) => (kindOfCode(value) === 'ft' ? null : issue('feature', 'value', `feature is the code of a feature — not ${shown(value)}`)),
  depends_on: codeList('depends_on', ['ft', 'task', 'hotfix'], 'the code of a feature, a task or a Hotfix entry', 'the codes of features, tasks and Hotfix entries'),
  // A Hotfix entry relates to features; a document can relate to the requirement or to any entry.
  relates_to: (value, { kind }) => codeList('relates_to', kind === 'hotfix' ? ['ft'] : ['req', 'ft', 'task', 'hotfix'], kind === 'hotfix' ? 'the code of a feature' : 'the code of the requirement, a feature, a task or a Hotfix entry', kind === 'hotfix' ? 'the codes of features' : 'the codes of the requirement and of its entries')(value),
  owner: text('owner'),
  assignee: oneOf('assignee', ASSIGNEES),
  summary: text('summary'),
  deliverables: fileAndText('deliverables', 'deliverables, each with its file and the summary of the file', ['summary']),
  estimate_agent_hours: nonNegative('estimate_agent_hours'),
  estimate_human_hours: nonNegative('estimate_human_hours'),
  estimate_hours: nonNegative('estimate_hours'),
  planned_start: date('planned_start'),
  planned_end: date('planned_end'),
  files: paths('files'),
  baseline: baseline('baseline'),
  branch: text('branch'),
  env: versions('env'),
  env_min: versions('env_min'),
  env_checked_on: date('env_checked_on'),
  ports: ports('ports'),
  test_data: oneOf('test_data', TEST_DATA),
  external: stringList('external', 'the name of an external service', 'the names of external services'),
  production: oneOf('production', PRODUCTION),
  type: oneOf('type', DOCUMENT_TYPES),
  ruled_by: (value) => (value === 'user' ? null : issue('ruled_by', 'value', `ruled_by is "user": a decision is ruled by the user — not ${shown(value)}`)),
  quote: text('quote'),
  ruled_at: dayOrTime('ruled_at'),
  decides: text('decides'),
  proposal: text('proposal'),
  approves: fileAndText('approves', 'the documents a decision approves, each with the commit it approves', ['commit']),
  review_ref: text('review_ref'),
  date: date('date'),
  found_in: (value, { vocab }) => (vocab.found_in.includes(value) ? null : issue('found_in', 'value', `found_in is one of ${vocab.found_in.join(', ')} — not ${shown(value)}`)),
  reported_by: oneOf('reported_by', REPORTERS),
};

/** The tables of the values a workspace configures, by default the ones the tool ships. */
const DEFAULT_VOCAB = { found_in: FOUND_IN.map((entry) => entry.code) };

/**
 * Checks the frontmatter `data` of a document of the kind `kind` against the
 * data dictionary and returns the problems: each names the field it is about.
 * A field the dictionary does not know is not a problem — it is kept as it
 * is. `vocab.found_in` names the places a Hotfix entry can be found in, as the
 * workspace configures them; without it the defaults are taken. Three rules
 * depend on the values: a review that is `confirmed` states when it passed
 * and who confirmed it; a document that records a decision states every fixed
 * item of a decision but `review_ref`; and the code of a document is the code
 * of its requirement or of the entry it belongs to.
 */
export function validateFrontmatter(kind, data, { vocab = {} } = {}) {
  if (!DOCUMENT_KINDS.includes(kind)) throw new RangeError(`unknown kind of document: ${kind}`);
  const tables = { found_in: vocab.found_in ?? DEFAULT_VOCAB.found_in };
  const frontmatter = isMapping(data) ? data : {};
  const absent = (field) => frontmatter[field] === undefined || frontmatter[field] === null;
  const missing = (field, why) => issue(field, 'missing', `${field} is required ${why}`);
  const problems = [];
  for (const field of FIELD_ORDER) {
    const rule = fieldRule(kind, field);
    const value = frontmatter[field];
    if (absent(field)) {
      if (rule === REQUIRED) problems.push(missing(field, `in a ${kind}`));
      continue;
    }
    if (rule === NOT_APPLICABLE) {
      problems.push(issue(field, 'not_applicable', `${field} does not apply to a ${kind}`));
      continue;
    }
    const found = CHECKS[field](value, { kind, data: frontmatter, vocab: tables });
    for (const problem of Array.isArray(found) ? found : [found]) if (problem !== null) problems.push(problem);
  }
  if (DOCUMENT_KINDS.includes(frontmatter.kind) && frontmatter.kind !== kind) problems.push(issue('kind', 'mismatch', `the document is a ${kind}, but its frontmatter says kind: "${frontmatter.kind}"`));
  // The feature a task names is the one its code belongs to.
  const feature = featureCode(frontmatter.code);
  if (kind === 'task' && feature !== null && kindOfCode(frontmatter.feature) === 'ft' && frontmatter.feature !== feature) problems.push(issue('feature', 'mismatch', `feature is "${frontmatter.feature}", but the code ${frontmatter.code} belongs to ${feature}`));
  // A review that passed states when it passed and who confirmed it.
  if (frontmatter.review === 'confirmed') {
    for (const field of ['reviewed_at', 'reviewed_by']) if (absent(field)) problems.push(missing(field, 'when review is confirmed'));
  }
  // A document that records a decision states every fixed item of a decision; the review it rests on can be left out.
  if (kind === 'document' && frontmatter.type === 'decision') {
    for (const field of DECISION_FIELDS) if (field !== 'review_ref' && absent(field)) problems.push(missing(field, 'in a document that records a decision'));
  }
  return problems;
}
