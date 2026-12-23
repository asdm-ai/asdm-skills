// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The data dictionary of the documents of a requirement suite: the fields every kind of document takes, the values the tool fixes, the default values of the two tables a workspace configures, and the check of a frontmatter against all of it.
import { featureCode, kindOfCode } from './codes.mjs';

/** Whether a field is required, optional or does not apply in a kind of document. */
export const REQUIRED = 'required';
export const OPTIONAL = 'optional';
export const NOT_APPLICABLE = 'not-applicable';

/** The kinds of documents that carry a frontmatter. */
export const DOCUMENT_KINDS = ['requirement', 'solution', 'draft', 'feature', 'task', 'hotfix'];

/** The kind of an item — as `codes.mjs` reads it — that the code of each kind of document is. */
const CODE_LEVEL = { requirement: 'req', solution: 'req', draft: 'req', feature: 'ft', task: 'task', hotfix: 'hotfix' };

// Work statuses. A step takes `todo` and `done` only; its checkbox tells them apart.
/** The work statuses of an entry. */
export const STATUSES = ['todo', 'doing', 'done', 'blocked', 'cancelled'];

/** The work statuses a step takes. */
export const STEP_STATUSES = ['todo', 'done'];

/** The review statuses of a document; they are a dimension of their own, apart from the work status. */
export const REVIEWS = ['draft', 'pending', 'confirmed'];

/** Who reported a Hotfix entry. */
export const REPORTERS = ['user', 'agent'];

/** The statuses of a plan; the tracking store holds them. */
export const PLAN_STATUSES = ['planning', 'active', 'closed'];

/** The kinds of the events of an entry; the tracking store holds them. */
export const EVENT_KINDS = ['created', 'status', 'review', 'schedule', 'estimate', 'work', 'deleted', 'restored'];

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

/** The parts of a step, by the label they are written with. */
export const STEP_PARTS = ['verify', 'expect', 'record'];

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

/** The fields of a frontmatter, in the order they are written. */
export const FIELD_ORDER = ['schema', 'kind', 'code', 'title', 'status', 'review', 'reviewed_at', 'review_note', 'verified_at', 'feature', 'depends_on', 'relates_to', 'estimate_hours', 'planned_start', 'planned_end', 'files', 'baseline', 'branch', ...ENVIRONMENT_FIELDS, 'date', 'found_in', 'reported_by'];

// What every field is in every kind of document, in the order of
// `DOCUMENT_KINDS`: `r` required, `o` optional, `-` the field does not apply.
const MATRIX = {
  schema: 'rrrrrr',
  kind: 'rrrrrr',
  code: 'rrrrrr',
  title: 'rrrrrr',
  status: 'r--rrr',
  review: 'orro--',
  reviewed_at: 'oooo--',
  review_note: 'oooo--',
  verified_at: '---o--',
  feature: '----r-',
  depends_on: '---ooo',
  relates_to: '-----r',
  estimate_hours: '----o-',
  planned_start: '---oo-',
  planned_end: '---oo-',
  files: 'o--ooo',
  baseline: '---r--',
  branch: '---r--',
  env: '---o--',
  env_min: '---o--',
  env_checked_on: '---o--',
  ports: '---o--',
  test_data: '---o--',
  external: '---o--',
  production: '---o--',
  date: '-----r',
  found_in: '-----r',
  reported_by: '-----r',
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
  reporters: REPORTERS,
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

/** Checks that the value of a field is right; it returns the problem of the value, the problems of the keys inside it, or `null` when the value is right. `context` carries the kind of the document, the whole frontmatter and the tables of the workspace. */
const text = (field) => (value) => (typeof value === 'string' && value.trim() !== '' ? null : issue(field, 'type', `${field} is a text that is not empty — not ${shown(value)}`));

const date = (field) => (value) => (isDate(value) ? null : issue(field, 'format', `${field} is a day written YYYY-MM-DD — not ${shown(value)}`));

const oneOf = (field, values) => (value) => (values.includes(value) ? null : issue(field, 'value', `${field} is one of ${values.join(', ')} — not ${shown(value)}`));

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

const paths = (field) => (value) => {
  const problem = stringList(field, 'a path', 'paths')(value);
  if (problem !== null) return problem;
  const entry = value.find((item) => item.startsWith('/') || item.includes('\\'));
  return entry === undefined ? null : issue(field, 'value', `every entry of ${field} is a path relative to the directory of the requirement, written with forward slashes — not ${shown(entry)}`);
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

/** What every field takes. */
const CHECKS = {
  schema: (value) => (Number.isInteger(value) && value >= 1 ? null : issue('schema', 'value', `schema is a whole number from 1 on — not ${shown(value)}`)),
  kind: oneOf('kind', DOCUMENT_KINDS),
  code: (value, { kind }) => (kindOfCode(value) === CODE_LEVEL[kind] ? null : issue('code', 'value', `code is the code of a ${kind} — not ${shown(value)}`)),
  title: text('title'),
  status: oneOf('status', STATUSES),
  review: oneOf('review', REVIEWS),
  reviewed_at: date('reviewed_at'),
  review_note: text('review_note'),
  verified_at: date('verified_at'),
  feature: (value) => (kindOfCode(value) === 'ft' ? null : issue('feature', 'value', `feature is the code of a feature — not ${shown(value)}`)),
  depends_on: codeList('depends_on', ['ft', 'task', 'hotfix'], 'the code of a feature, a task or a Hotfix entry', 'the codes of features, tasks and Hotfix entries'),
  relates_to: codeList('relates_to', ['ft'], 'the code of a feature', 'the codes of features'),
  estimate_hours: (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? null : issue('estimate_hours', 'value', `estimate_hours is a number from 0 on — not ${shown(value)}`)),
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
 * workspace configures them; without it the defaults are taken.
 */
export function validateFrontmatter(kind, data, { vocab = {} } = {}) {
  if (!DOCUMENT_KINDS.includes(kind)) throw new RangeError(`unknown kind of document: ${kind}`);
  const tables = { found_in: vocab.found_in ?? DEFAULT_VOCAB.found_in };
  const frontmatter = isMapping(data) ? data : {};
  const problems = [];
  for (const field of FIELD_ORDER) {
    const rule = fieldRule(kind, field);
    const value = frontmatter[field];
    if (value === undefined || value === null) {
      if (rule === REQUIRED) problems.push(issue(field, 'missing', `${field} is required in a ${kind}`));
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
  // A review that passed has the day it passed on.
  if (frontmatter.review === 'confirmed' && (frontmatter.reviewed_at === undefined || frontmatter.reviewed_at === null)) problems.push(issue('reviewed_at', 'missing', 'reviewed_at is required when review is confirmed'));
  return problems;
}
