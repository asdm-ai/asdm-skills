// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ACTIVITY_STATES,
  ASSIGNEES,
  DECISION_FIELDS,
  DOCUMENT_KINDS,
  DOCUMENT_TYPES,
  ENVIRONMENT_FIELDS,
  EVENT_KINDS,
  FIELD_ORDER,
  FIELD_SEGMENTS,
  FILE_ROLES,
  FILE_TYPES,
  FOUND_IN,
  LINK_SOURCES,
  LINK_TYPES,
  MAINLINE_KINDS,
  NOT_APPLICABLE,
  OPERATORS,
  OPTIONAL,
  PLAN_STATUSES,
  PRODUCTION,
  REPORTERS,
  REQUIRED,
  REVIEWS,
  REVIEWERS,
  ROW_TYPES,
  SOURCES,
  STATUSES,
  STEP_CATEGORIES,
  STEP_PARTS,
  STEP_STATUSES,
  TEST_DATA,
  TEXT_GROUPS,
  fieldRule,
  fieldsOutOfOrder,
  validateFrontmatter,
} from '../scripts/lib/dictionary.mjs';

// A frontmatter of every kind of document that follows the data dictionary.
const SAMPLES = {
  requirement: { schema: 1, kind: 'requirement', code: 'REQ001', title: '登录', status: 'doing', review: 'confirmed', reviewed_at: '2026-12-01', reviewed_by: 'user', owner: 'Lei Xu', estimate_agent_hours: 10, estimate_human_hours: 4, files: ['assets/a.png'] },
  solution: { schema: 1, kind: 'solution', code: 'REQ001', title: '方案', review: 'pending' },
  draft: { schema: 1, kind: 'draft', code: 'REQ001', title: '草稿', review: 'draft' },
  feature: {
    schema: 1,
    kind: 'feature',
    code: 'FT04G',
    title: '超级文档',
    status: 'doing',
    review: 'confirmed',
    reviewed_at: '2026-12-25T10:30:00+08:00',
    review_note: '第十一轮',
    reviewed_by: 'user',
    decision: 'DECISION64',
    reviewed_commit: 'aef7e35',
    reviewed_revision: 'a'.repeat(64),
    depends_on: ['FT04C', 'FT04D'],
    owner: 'Lei Xu',
    assignee: 'agent',
    summary: '文档即数据',
    deliverables: [{ file: 'FT04G/artifacts/TASK4G.1/TASK4G.1-baseline.txt', summary: '改动前的测试通过数' }],
    baseline: { repo: 'asdm-skills', ref: 'main', commit: '3817dc8' },
    branch: 'feat/leixu/req000-ft04g-superdoc',
    env: { node: '22.23.1', 'playwright-cli': '0.1.17' },
    env_min: { node: '22.13' },
    env_checked_on: '2026-12-21',
    ports: { board: 5279 },
    test_data: 'temporary',
    external: ['github', 'npm'],
    production: 'none',
  },
  task: { schema: 1, kind: 'task', code: 'TASK4G.1', title: 'frontmatter 的读写与数据字典', status: 'doing', review: 'pending', feature: 'FT04G', estimate_hours: 12, estimate_agent_hours: 12, estimate_human_hours: 2, planned_start: '2026-12-23', planned_end: '2026-12-24', depends_on: [], files: ['FT04G/artifacts/TASK4G.1/TASK4G.1-baseline.txt'] },
  hotfix: { schema: 1, kind: 'hotfix', code: 'HOTFIX34', title: '文本的行数不对', status: 'todo', review: 'draft', date: '2026-12-23', found_in: 'execution', reported_by: 'agent', relates_to: ['FT04D'], depends_on: ['HOTFIX33'] },
  document: { schema: 1, kind: 'document', code: 'REQ001', title: '参考资料', type: 'reference' },
};

// A document that records a decision, with every fixed item.
const DECISION = {
  schema: 1,
  kind: 'document',
  code: 'REQ001',
  title: '决策 69',
  type: 'decision',
  ruled_by: 'user',
  quote: '全部按建议',
  ruled_at: '2026-12-25',
  decides: '评审通过绑定提交与计划内容的指纹',
  proposal: 'REQ000-Design-superdoc.md',
  approves: [{ file: 'REQ000-Design-superdoc.md', commit: '8447a2b' }],
  review_ref: 'review-log.md',
  date: '2026-12-25',
};

test('the values the tool fixes are those of the data dictionary', () => {
  assert.deepEqual(DOCUMENT_KINDS, ['requirement', 'solution', 'draft', 'feature', 'task', 'hotfix', 'document']);
  assert.deepEqual(MAINLINE_KINDS, ['requirement', 'solution', 'draft', 'feature', 'task', 'hotfix']);
  assert.deepEqual(STATUSES, ['todo', 'doing', 'done', 'blocked', 'cancelled']);
  assert.deepEqual(STEP_STATUSES, ['todo', 'doing', 'done', 'blocked', 'cancelled']);
  assert.deepEqual(REVIEWS, ['draft', 'pending', 'confirmed']);
  assert.deepEqual(REVIEWERS, ['user', 'agent']);
  assert.deepEqual(REPORTERS, ['user', 'agent']);
  assert.deepEqual(ASSIGNEES, ['agent', 'user', 'both']);
  assert.deepEqual(DOCUMENT_TYPES, ['reference', 'design', 'review-log', 'test-report', 'screenshots', 'closing', 'record', 'decision']);
  assert.deepEqual(ROW_TYPES, ['feature', 'task', 'hotfix', 'deliverable']);
  assert.deepEqual(PLAN_STATUSES, ['planning', 'active', 'closed']);
  assert.deepEqual(EVENT_KINDS, ['created', 'status', 'review', 'schedule', 'estimate', 'work', 'deleted', 'restored', 'verify']);
  assert.deepEqual(OPERATORS, ['agent', 'human', 'unknown']);
  assert.deepEqual(SOURCES, ['cli', 'board', 'ui-agent', 'document', 'ledger', 'migration']);
  assert.deepEqual(LINK_TYPES, ['depends_on', 'relates_to']);
  assert.deepEqual(FILE_TYPES, ['doc', 'report', 'evidence', 'image', 'other']);
  assert.deepEqual(FILE_ROLES, ['solution', 'plan', 'feature', 'hotfix', 'review-log', 'document', 'evidence', 'test-report', 'screenshots', 'asset']);
  assert.deepEqual(LINK_SOURCES, ['convention', 'link', 'explicit']);
  assert.deepEqual(ACTIVITY_STATES, ['idle', 'working', 'active', 'stale']);
  assert.deepEqual(TEST_DATA, ['temporary', 'real', 'none']);
  assert.deepEqual(PRODUCTION, ['none', 'read-only', 'write']);
  assert.deepEqual(STEP_PARTS, ['verify', 'expect', 'assert', 'record']);
  assert.deepEqual(DECISION_FIELDS, ['ruled_by', 'quote', 'ruled_at', 'decides', 'proposal', 'approves', 'review_ref']);
});

test('the two tables a workspace configures have their default values, each with a meaning', () => {
  assert.deepEqual(STEP_CATEGORIES.map((entry) => entry.code), ['static', 'build', 'process', 'ui', 'ui_exempt']);
  assert.deepEqual(FOUND_IN.map((entry) => entry.code), ['review', 'execution', 'verification', 'after-release', 'in-tool']);
  for (const entry of [...STEP_CATEGORIES, ...FOUND_IN]) {
    assert.match(entry.code, /^[a-z][a-z0-9_-]*$/);
    assert.equal(typeof entry.meaning, 'string');
    assert.notEqual(entry.meaning.trim(), '');
  }
});

test('every group of values that has a text to display names a key of the files of texts and its values', () => {
  const groups = Object.keys(TEXT_GROUPS);
  for (const key of ['kinds', 'words', 'reviews', 'reviewers', 'reporters', 'assignees', 'documentTypes', 'rowTypes', 'activity', 'stepCategories', 'stepParts', 'foundIn', 'planStatuses', 'eventKinds', 'operators', 'sources', 'linkTypes', 'fileTypes', 'fileRoles', 'linkSources', 'testData', 'production']) assert.ok(groups.includes(key), key);
  assert.deepEqual(TEXT_GROUPS.words, STATUSES);
  assert.deepEqual(TEXT_GROUPS.kinds, DOCUMENT_KINDS);
  assert.deepEqual(TEXT_GROUPS.reviewers, REVIEWERS);
  assert.deepEqual(TEXT_GROUPS.assignees, ASSIGNEES);
  assert.deepEqual(TEXT_GROUPS.documentTypes, DOCUMENT_TYPES);
  assert.deepEqual(TEXT_GROUPS.rowTypes, ROW_TYPES);
  assert.deepEqual(TEXT_GROUPS.stepCategories, STEP_CATEGORIES.map((entry) => entry.code));
  assert.deepEqual(TEXT_GROUPS.stepParts, STEP_PARTS);
  assert.deepEqual(TEXT_GROUPS.foundIn, FOUND_IN.map((entry) => entry.code));
  // Every fixed value is in a group, so that it gets a text.
  const displayed = new Set(Object.values(TEXT_GROUPS).flat());
  for (const value of [...STATUSES, ...REVIEWS, ...REVIEWERS, ...REPORTERS, ...ASSIGNEES, ...DOCUMENT_TYPES, ...ROW_TYPES, ...PLAN_STATUSES, ...EVENT_KINDS, ...OPERATORS, ...SOURCES, ...LINK_TYPES, ...FILE_TYPES, ...FILE_ROLES, ...LINK_SOURCES, ...ACTIVITY_STATES, ...TEST_DATA, ...PRODUCTION, ...DOCUMENT_KINDS, ...STEP_PARTS]) assert.ok(displayed.has(value), value);
});

// The texts of the board: a file per language under `board/locales/`, and the list of the languages.
const LOCALES = new URL('../board/locales/', import.meta.url);
const TEXTS = Object.fromEntries(JSON.parse(readFileSync(new URL('languages.json', LOCALES), 'utf8')).map(({ code }) => [code, JSON.parse(readFileSync(new URL(`${code}.json`, LOCALES), 'utf8'))]));

test('every value of the data dictionary has a text to display in every language of the board', () => {
  for (const [lang, texts] of Object.entries(TEXTS)) {
    for (const [group, values] of Object.entries(TEXT_GROUPS)) {
      assert.equal(typeof texts[group], 'object', `${lang} has no group ${group}`);
      for (const value of values) {
        const text = texts[group][value];
        assert.equal(typeof text, 'string', `${lang} has no text for ${group}.${value}`);
        assert.notEqual(text.trim(), '', `${lang}: the text of ${group}.${value} is empty`);
      }
    }
  }
  // Every entry shows the work statuses with the same words — five in each language; in English every word is written in capitals (Plan decisions 92 and 93).
  for (const lang of ['zh-CN', 'en-US']) assert.deepEqual(Object.keys(TEXTS[lang].words), STATUSES);
  assert.deepEqual(Object.values(TEXTS['en-US'].words), ['NOT STARTED', 'IN PROGRESS', 'DONE', 'BLOCKED', 'CANCELLED']);
  // Every language has the same groups of texts.
  const groups = Object.keys(TEXTS['zh-CN']).sort();
  for (const texts of Object.values(TEXTS)) assert.deepEqual(Object.keys(texts).sort(), groups);
});

test('the matrix states every field of every kind of document as the design does', () => {
  // `r` required, `o` optional, `-` the field does not apply — for a requirement, a solution, a draft, a feature, a task, a Hotfix entry and a document.
  const expected = {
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
  for (const field of ENVIRONMENT_FIELDS) expected[field] = '---o---';
  assert.deepEqual([...FIELD_ORDER].sort(), Object.keys(expected).sort());
  const rule = { r: REQUIRED, o: OPTIONAL, '-': NOT_APPLICABLE };
  for (const [field, row] of Object.entries(expected)) {
    assert.equal(row.length, DOCUMENT_KINDS.length, `${field}: a rule for every kind of document`);
    DOCUMENT_KINDS.forEach((kind, column) => assert.equal(fieldRule(kind, field), rule[row[column]], `${kind}: ${field}`));
  }
  // A field the dictionary does not know has no rule.
  assert.equal(fieldRule('task', 'future'), null);
  assert.throws(() => fieldRule('step', 'status'), RangeError);
});

test('the fields are written in four segments: identity, status and review, ownership and plan, environment and dates', () => {
  assert.deepEqual(Object.keys(FIELD_SEGMENTS), ['identity', 'review', 'plan', 'environment']);
  assert.deepEqual(FIELD_ORDER, Object.values(FIELD_SEGMENTS).flat());
  assert.equal(new Set(FIELD_ORDER).size, FIELD_ORDER.length);
  assert.deepEqual(FIELD_SEGMENTS.identity, ['schema', 'kind', 'code', 'title']);
  assert.deepEqual(FIELD_SEGMENTS.review, ['status', 'substatus', 'review', 'reviewed_at', 'review_note', 'reviewed_by', 'decision', 'reviewed_commit', 'reviewed_revision', 'verified_at']);
  assert.deepEqual(FIELD_SEGMENTS.plan.slice(0, 8), ['feature', 'depends_on', 'relates_to', 'owner', 'assignee', 'summary', 'deliverables', 'estimate_agent_hours']);
  assert.equal(FIELD_SEGMENTS.plan.at(-1), 'files');
  assert.equal(FIELD_SEGMENTS.environment[0], 'baseline');
  assert.equal(FIELD_SEGMENTS.environment.indexOf('type'), 2 + ENVIRONMENT_FIELDS.length);
  assert.deepEqual(FIELD_SEGMENTS.environment.slice(-3), ['date', 'found_in', 'reported_by']);
  // The keys of a frontmatter out of their order are named with the field they should stand before; a key the dictionary does not know is not judged.
  assert.deepEqual(fieldsOutOfOrder(FIELD_ORDER), []);
  assert.deepEqual(fieldsOutOfOrder(['schema', 'title', 'code', 'kind', 'future', 'status']), [{ field: 'code', after: 'title' }, { field: 'kind', after: 'title' }]);
  assert.deepEqual(fieldsOutOfOrder(['title', 'code', 'status', 'kind']), [{ field: 'code', after: 'title' }, { field: 'kind', after: 'status' }]);
  assert.deepEqual(fieldsOutOfOrder(['code', 'title', 'status', 'summary', 'depends_on']), [{ field: 'depends_on', after: 'summary' }]);
  assert.deepEqual(fieldsOutOfOrder([]), []);
  assert.deepEqual(fieldsOutOfOrder(['future', 'another']), []);
});

test('a frontmatter of every kind of document that follows the dictionary has no problem', () => {
  for (const [kind, data] of Object.entries(SAMPLES)) assert.deepEqual(validateFrontmatter(kind, data), [], kind);
  assert.deepEqual(validateFrontmatter('document', DECISION), []);
  // A document can carry the code of the requirement, or of the feature, the task or the Hotfix entry it belongs to.
  for (const code of ['REQ001', 'FT04G', 'TASK4G.1', 'HOTFIX34']) assert.deepEqual(validateFrontmatter('document', { ...SAMPLES.document, code }), [], code);
});

test('a required field that is missing is named, and only the fields that are required', () => {
  for (const [kind, sample] of Object.entries(SAMPLES)) {
    for (const field of FIELD_ORDER) {
      if (fieldRule(kind, field) !== REQUIRED) continue;
      const { [field]: dropped, ...data } = sample;
      const problems = validateFrontmatter(kind, data);
      assert.deepEqual(problems.map((problem) => [problem.field, problem.code]), [[field, 'missing']], `${kind}: ${field}`);
      // A field that is left empty counts as missing.
      assert.deepEqual(validateFrontmatter(kind, { ...sample, [field]: null }).map((problem) => problem.field), [field], `${kind}: ${field}`);
    }
    // An optional field can be left out, and a document without a frontmatter names every required field.
    const required = FIELD_ORDER.filter((field) => fieldRule(kind, field) === REQUIRED);
    assert.deepEqual(validateFrontmatter(kind, null).map((problem) => problem.field), required);
  }
  // A document that records a decision states every fixed item but the review it rests on.
  for (const field of DECISION_FIELDS.filter((field) => field !== 'review_ref')) {
    const { [field]: dropped, ...data } = DECISION;
    assert.deepEqual(validateFrontmatter('document', data).map((problem) => [problem.field, problem.code]), [[field, 'missing']], field);
  }
  assert.deepEqual(validateFrontmatter('document', { ...DECISION, review_ref: null }), []);
  // A document of another type does not need them.
  const { type, ...untyped } = DECISION;
  assert.deepEqual(validateFrontmatter('document', { ...untyped, type: 'reference' }), []);
});

test('a field that does not apply to the kind of document is named', () => {
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, baseline: SAMPLES.feature.baseline, date: '2026-12-23' }).map((problem) => [problem.field, problem.code]), [['baseline', 'not_applicable'], ['date', 'not_applicable']]);
  assert.deepEqual(validateFrontmatter('solution', { ...SAMPLES.solution, status: 'todo' }).map((problem) => [problem.field, problem.code]), [['status', 'not_applicable']]);
  // The fields of the review and of the estimates do not apply to a document, and the fields of a document do not apply to an entry.
  assert.deepEqual(validateFrontmatter('document', { ...SAMPLES.document, status: 'todo', review: 'draft', owner: 'Lei Xu', summary: '说明' }).map((problem) => [problem.field, problem.code]), [['status', 'not_applicable'], ['review', 'not_applicable'], ['owner', 'not_applicable'], ['summary', 'not_applicable']]);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, type: 'record', quote: '全部按建议' }).map((problem) => [problem.field, problem.code]), [['type', 'not_applicable'], ['quote', 'not_applicable']]);
  // A Solution and a draft do not carry an owner, and a Hotfix entry does not carry an assignee.
  assert.deepEqual(validateFrontmatter('solution', { ...SAMPLES.solution, owner: 'Lei Xu' }).map((problem) => problem.field), ['owner']);
  assert.deepEqual(validateFrontmatter('hotfix', { ...SAMPLES.hotfix, assignee: 'agent' }).map((problem) => problem.field), ['assignee']);
  // A field that does not apply is not a problem when it is left empty.
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, date: null }), []);
  // A field the dictionary does not know is not a problem.
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, future: { anything: [1, 2] } }), []);
});

test('a value outside the dictionary is named with its field', () => {
  const problems = validateFrontmatter('task', {
    ...SAMPLES.task,
    schema: '1',
    title: ' ',
    status: 'paused',
    depends_on: ['FT04C', 'STEP4G.1.1', 'REQ001'],
    estimate_hours: -1,
    planned_start: '2026-02-30',
    planned_end: '20261224',
    files: ['/abs/path', 'a\\b'],
  });
  assert.deepEqual(problems.map((problem) => [problem.field, problem.code]), [
    ['schema', 'value'],
    ['title', 'type'],
    ['status', 'value'],
    ['depends_on', 'value'],
    ['estimate_hours', 'value'],
    ['planned_start', 'format'],
    ['planned_end', 'format'],
    ['files', 'value'],
  ]);
  assert.equal(problems[2].message, 'status is one of todo, doing, done, blocked, cancelled — not "paused"');
  assert.equal(problems[1].message, 'title is a text that is not empty — not " "');
  assert.equal(problems[4].message, 'estimate_hours is a number from 0 on — not -1');
  // The field of a value inside a mapping names the key after a dot.
  const feature = validateFrontmatter('feature', { ...SAMPLES.feature, env: { node: 22 }, ports: { board: 99999 }, baseline: { repo: 'asdm-skills', commit: 7 } });
  assert.deepEqual(feature.map((problem) => [problem.field, problem.code]), [['baseline.ref', 'missing'], ['baseline.commit', 'value'], ['env.node', 'value'], ['ports.board', 'value']]);
  // Every list takes a list.
  assert.deepEqual(validateFrontmatter('hotfix', { ...SAMPLES.hotfix, relates_to: 'FT04D', found_in: 'review ' }).map((problem) => [problem.field, problem.code]), [['relates_to', 'type'], ['found_in', 'value']]);
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, depends_on: 'FT04C', external: ['github', 1], test_data: 'some', production: true }).map((problem) => [problem.field, problem.code]), [['depends_on', 'type'], ['test_data', 'value'], ['external', 'value'], ['production', 'value']]);
});

test('the summary, the deliverables, the estimates, the owner and the assignee take what the dictionary says', () => {
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, summary: ' ', deliverables: 'a.md' }).map((problem) => [problem.field, problem.code]), [['summary', 'type'], ['deliverables', 'type']]);
  // Every deliverable is a file relative to the requirement and a summary that is not empty.
  const deliverables = validateFrontmatter('feature', { ...SAMPLES.feature, deliverables: [{ file: '/abs/a.md', summary: '说明' }, { file: 'a\\b.md', summary: '说明' }, { file: 'FT04G/a.md', summary: '' }, { file: 'FT04G/a.md' }, 'a.md'] });
  assert.deepEqual(deliverables.map((problem) => [problem.field, problem.code]), [
    ['deliverables[0].file', 'value'],
    ['deliverables[1].file', 'value'],
    ['deliverables[2].summary', 'type'],
    ['deliverables[3].summary', 'type'],
    ['deliverables[4]', 'type'],
  ]);
  assert.equal(deliverables[4].message, 'deliverables[4] is a mapping with a file and its summary — not "a.md"');
  // The two estimates are numbers from 0 on; the undifferentiated estimate stays what it was.
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, estimate_agent_hours: '12', estimate_human_hours: -0.5 }).map((problem) => [problem.field, problem.code]), [['estimate_agent_hours', 'value'], ['estimate_human_hours', 'value']]);
  assert.deepEqual(validateFrontmatter('hotfix', { ...SAMPLES.hotfix, estimate_human_hours: 1 }).map((problem) => [problem.field, problem.code]), [['estimate_human_hours', 'not_applicable']]);
  // The owner is a name, and the assignee one of three values.
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, owner: '', assignee: 'robot' }).map((problem) => [problem.field, problem.code]), [['owner', 'type'], ['assignee', 'value']]);
  for (const assignee of ASSIGNEES) assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, owner: 'Lei Xu', assignee }), []);
});

test('a review that passed states when it passed and who confirmed it; the time is a day or a day and a time with its zone', () => {
  const { reviewed_at, reviewed_by, ...UNPASSED } = SAMPLES.feature;
  assert.deepEqual(validateFrontmatter('feature', { ...UNPASSED, review: 'confirmed' }).map((problem) => [problem.field, problem.code]), [['reviewed_at', 'missing'], ['reviewed_by', 'missing']]);
  assert.deepEqual(validateFrontmatter('feature', { ...UNPASSED, review: 'confirmed', reviewed_at: '2026-12-22' }).map((problem) => [problem.field, problem.code]), [['reviewed_by', 'missing']]);
  assert.deepEqual(validateFrontmatter('feature', { ...UNPASSED, review: 'confirmed', reviewed_by: 'user' }).map((problem) => [problem.field, problem.code]), [['reviewed_at', 'missing']]);
  // A review that did not pass states neither, and the dictionary accepts a review confirmed by an agent — whether that lets the execution start is for the command to decide.
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, review: 'pending', reviewed_by: null }), []);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, review: 'confirmed', reviewed_by: 'agent', reviewed_at: '2026-12-22' }), []);
  assert.deepEqual(validateFrontmatter('feature', { ...UNPASSED, review: 'pending' }), []);
  // The time of a review and of a ruling: a day, or a day and a time with its zone as ISO 8601 — nothing else.
  for (const reviewed_at of ['2026-12-22', '2026-12-25T10:30:00+08:00', '2026-12-25T10:30+08:00', '2026-12-25T02:30:00Z', '2026-12-25T02:30:00.250Z']) {
    assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, reviewed_at }), [], reviewed_at);
    assert.deepEqual(validateFrontmatter('document', { ...DECISION, ruled_at: reviewed_at }), [], reviewed_at);
  }
  for (const reviewed_at of ['2026-12-25T10:30:00', '2026-12-25 10:30:00+08:00', '2026-12-25T24:30:00+08:00', '2026-12-25T10:30:00+08:60', '2026-02-30T10:30:00+08:00', '2026-12-25T10:30:00+24:00', '']) {
    assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, reviewed_at }).map((problem) => [problem.field, problem.code]), [['reviewed_at', 'format']], reviewed_at);
    assert.deepEqual(validateFrontmatter('document', { ...DECISION, ruled_at: reviewed_at }).map((problem) => [problem.field, problem.code]), [['ruled_at', 'format']], reviewed_at);
  }
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, reviewed_at: '2026-12-22', review_note: '第七轮' }), []);
});

test('the fields of the review and of the decision it rests on take what the dictionary says', () => {
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, reviewed_by: 'robot', decision: 'DECISION', reviewed_commit: 'HEAD', reviewed_revision: 'a'.repeat(63) }).map((problem) => [problem.field, problem.code]), [
    ['reviewed_by', 'value'],
    ['decision', 'value'],
    ['reviewed_commit', 'value'],
    ['reviewed_revision', 'value'],
  ]);
  // A decision is referred to by its number; a decision ruled before the documents were converted by its number in the Plan.
  for (const decision of ['DECISION69', 'DECISION1', '#66']) assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, decision }), [], decision);
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, reviewed_commit: '8447a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9', reviewed_revision: '0123456789abcdef'.repeat(4) }), []);
  // They are for the main-line documents only, and optional there.
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, decision: '#64' }), []);
});

test('a decision is ruled by the user, and what it approves is a file with its commit', () => {
  assert.deepEqual(validateFrontmatter('document', { ...DECISION, ruled_by: 'agent', quote: ' ', approves: 'REQ000-Design-superdoc.md' }).map((problem) => [problem.field, problem.code]), [['ruled_by', 'value'], ['quote', 'type'], ['approves', 'type']]);
  const approves = validateFrontmatter('document', { ...DECISION, approves: [{ file: '/abs/a.md', commit: '8447a2b' }, { file: 'a.md' }, { file: 'a.md', commit: '' }, 'a.md'] });
  assert.deepEqual(approves.map((problem) => [problem.field, problem.code]), [['approves[0].file', 'value'], ['approves[1].commit', 'type'], ['approves[2].commit', 'type'], ['approves[3]', 'type']]);
  // The type of a document is one of the types of the dictionary.
  assert.deepEqual(validateFrontmatter('document', { ...SAMPLES.document, type: 'note' }).map((problem) => [problem.field, problem.code]), [['type', 'value']]);
  for (const type of DOCUMENT_TYPES) assert.deepEqual(validateFrontmatter('document', { ...SAMPLES.document, type, ...DECISION_FIELDS.reduce((fields, field) => ({ ...fields, [field]: DECISION[field] }), {}) }), [], type);
});

test('the code of a document matches its kind, its kind matches the document, and the feature of a task matches its code', () => {
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, code: 'TASK4G.1' }).map((problem) => [problem.field, problem.code]), [['code', 'value']]);
  assert.deepEqual(validateFrontmatter('solution', { ...SAMPLES.solution, code: 'FT04G' }).map((problem) => [problem.field, problem.code]), [['code', 'value']]);
  // A solution and a draft carry the code of their requirement.
  assert.deepEqual(validateFrontmatter('draft', { ...SAMPLES.draft, code: 'REQ001' }), []);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, kind: 'feature' }).map((problem) => [problem.field, problem.code]), [['kind', 'mismatch']]);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, kind: 'chore' }).map((problem) => [problem.field, problem.code]), [['kind', 'value']]);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, feature: 'FT04A' }).map((problem) => [problem.field, problem.code]), [['feature', 'mismatch']]);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, feature: 'TASK4G.1' }).map((problem) => [problem.field, problem.code]), [['feature', 'value']]);
  // A Hotfix entry relates to features only, an entry depends on features, tasks and Hotfix entries — not on a requirement or a step — and a document relates to the requirement or to any entry.
  assert.deepEqual(validateFrontmatter('hotfix', { ...SAMPLES.hotfix, relates_to: ['TASK4G.1'] }).map((problem) => problem.field), ['relates_to']);
  assert.deepEqual(validateFrontmatter('document', { ...SAMPLES.document, relates_to: ['REQ001', 'FT04G', 'TASK4G.1', 'HOTFIX34', 'STEP4G.1.1'] }).map((problem) => [problem.field, problem.code]), [['relates_to', 'value']]);
  // The code of a document is not the code of a step.
  assert.deepEqual(validateFrontmatter('document', { ...SAMPLES.document, code: 'STEP4G.1.1' }).map((problem) => [problem.field, problem.code]), [['code', 'value']]);
});

test('the place a Hotfix entry is found in comes from the table of the workspace', () => {
  assert.deepEqual(validateFrontmatter('hotfix', { ...SAMPLES.hotfix, found_in: 'production' }).map((problem) => [problem.field, problem.code]), [['found_in', 'value']]);
  const vocab = { found_in: ['execution', 'verification', 'production'] };
  assert.deepEqual(validateFrontmatter('hotfix', { ...SAMPLES.hotfix, found_in: 'production' }, { vocab }), []);
  assert.deepEqual(validateFrontmatter('hotfix', { ...SAMPLES.hotfix, found_in: 'review' }, { vocab }).map((problem) => [problem.field, problem.code]), [['found_in', 'value']]);
});

test('an unknown kind of document is an error, and every problem names its field and its rule', () => {
  assert.throws(() => validateFrontmatter('step', {}), RangeError);
  const codes = ['missing', 'not_applicable', 'type', 'value', 'format', 'mismatch'];
  for (const kind of DOCUMENT_KINDS) {
    for (const value of ['', ' ', 0, -1, 1.5, true, [], {}, '2026-13-01', 'REQ999', null, undefined]) {
      for (const field of FIELD_ORDER) {
        for (const problem of validateFrontmatter(kind, { ...SAMPLES[kind], [field]: value })) {
          assert.equal(typeof problem.field, 'string');
          assert.ok(codes.includes(problem.code), `${kind}.${field}: ${problem.code}`);
          assert.equal(typeof problem.message, 'string');
          assert.ok(problem.message.includes(problem.field.split('.').at(-1)), problem.message);
        }
      }
    }
  }
});
