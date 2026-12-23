// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ACTIVITY_STATES,
  DOCUMENT_KINDS,
  ENVIRONMENT_FIELDS,
  EVENT_KINDS,
  FIELD_ORDER,
  FILE_ROLES,
  FILE_TYPES,
  FOUND_IN,
  LINK_SOURCES,
  LINK_TYPES,
  NOT_APPLICABLE,
  OPERATORS,
  OPTIONAL,
  PLAN_STATUSES,
  PRODUCTION,
  REPORTERS,
  REQUIRED,
  REVIEWS,
  SOURCES,
  STATUSES,
  STEP_CATEGORIES,
  STEP_PARTS,
  STEP_STATUSES,
  TEST_DATA,
  TEXT_GROUPS,
  fieldRule,
  validateFrontmatter,
} from '../scripts/lib/dictionary.mjs';

// A frontmatter of every kind of document that follows the data dictionary.
const SAMPLES = {
  requirement: { schema: 1, kind: 'requirement', code: 'REQ001', title: '登录', status: 'doing', review: 'confirmed', reviewed_at: '2026-12-01', files: ['assets/a.png'] },
  solution: { schema: 1, kind: 'solution', code: 'REQ001', title: '方案', review: 'pending' },
  draft: { schema: 1, kind: 'draft', code: 'REQ001', title: '草稿', review: 'draft' },
  feature: { schema: 1, kind: 'feature', code: 'FT04G', title: '超级文档', status: 'doing', depends_on: ['FT04C', 'FT04D'], baseline: { repo: 'asdm-skills', ref: 'main', commit: '3817dc8' }, branch: 'feat/leixu/req000-ft04g-superdoc', env: { node: '22.23.1', 'playwright-cli': '0.1.17' }, env_min: { node: '22.13' }, env_checked_on: '2026-12-21', ports: { board: 5279 }, test_data: 'temporary', external: ['github', 'npm'], production: 'none' },
  task: { schema: 1, kind: 'task', code: 'TASK4G.1', title: 'frontmatter 的读写与数据字典', status: 'doing', feature: 'FT04G', estimate_hours: 12, planned_start: '2026-12-23', planned_end: '2026-12-24', depends_on: [], files: ['FT04G/artifacts/TASK4G.1/TASK4G.1-baseline.txt'] },
  hotfix: { schema: 1, kind: 'hotfix', code: 'HOTFIX34', title: '文本的行数不对', status: 'todo', date: '2026-12-23', found_in: 'execution', reported_by: 'agent', relates_to: ['FT04D'], depends_on: ['HOTFIX33'] },
};

test('the values the tool fixes are those of the data dictionary', () => {
  assert.deepEqual(DOCUMENT_KINDS, ['requirement', 'solution', 'draft', 'feature', 'task', 'hotfix']);
  assert.deepEqual(STATUSES, ['todo', 'doing', 'done', 'blocked', 'cancelled']);
  assert.deepEqual(STEP_STATUSES, ['todo', 'done']);
  assert.deepEqual(REVIEWS, ['draft', 'pending', 'confirmed']);
  assert.deepEqual(REPORTERS, ['user', 'agent']);
  assert.deepEqual(PLAN_STATUSES, ['planning', 'active', 'closed']);
  assert.deepEqual(EVENT_KINDS, ['created', 'status', 'review', 'schedule', 'estimate', 'work', 'deleted', 'restored']);
  assert.deepEqual(OPERATORS, ['agent', 'human', 'unknown']);
  assert.deepEqual(SOURCES, ['cli', 'board', 'ui-agent', 'document', 'ledger', 'migration']);
  assert.deepEqual(LINK_TYPES, ['depends_on', 'relates_to']);
  assert.deepEqual(FILE_TYPES, ['doc', 'report', 'evidence', 'image', 'other']);
  assert.deepEqual(FILE_ROLES, ['solution', 'plan', 'feature', 'hotfix', 'review-log', 'document', 'evidence', 'test-report', 'screenshots', 'asset']);
  assert.deepEqual(LINK_SOURCES, ['convention', 'link', 'explicit']);
  assert.deepEqual(ACTIVITY_STATES, ['idle', 'working', 'active', 'stale']);
  assert.deepEqual(TEST_DATA, ['temporary', 'real', 'none']);
  assert.deepEqual(PRODUCTION, ['none', 'read-only', 'write']);
  assert.deepEqual(STEP_PARTS, ['verify', 'expect', 'record']);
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
  for (const key of ['kinds', 'words', 'hotfixWords', 'reviews', 'reporters', 'activity', 'stepCategories', 'stepParts', 'foundIn', 'planStatuses', 'eventKinds', 'operators', 'sources', 'linkTypes', 'fileTypes', 'fileRoles', 'linkSources', 'testData', 'production']) assert.ok(groups.includes(key), key);
  assert.deepEqual(TEXT_GROUPS.words, STATUSES);
  assert.deepEqual(TEXT_GROUPS.hotfixWords, STATUSES);
  assert.deepEqual(TEXT_GROUPS.kinds, DOCUMENT_KINDS);
  assert.deepEqual(TEXT_GROUPS.stepCategories, STEP_CATEGORIES.map((entry) => entry.code));
  assert.deepEqual(TEXT_GROUPS.foundIn, FOUND_IN.map((entry) => entry.code));
  // Every fixed value is in a group, so that it gets a text.
  const displayed = new Set(Object.values(TEXT_GROUPS).flat());
  for (const value of [...STATUSES, ...REVIEWS, ...REPORTERS, ...PLAN_STATUSES, ...EVENT_KINDS, ...OPERATORS, ...SOURCES, ...LINK_TYPES, ...FILE_TYPES, ...FILE_ROLES, ...LINK_SOURCES, ...ACTIVITY_STATES, ...TEST_DATA, ...PRODUCTION, ...DOCUMENT_KINDS, ...STEP_PARTS]) assert.ok(displayed.has(value), value);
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
  // A Hotfix entry shows the work statuses with words of its own — all five of them.
  assert.deepEqual(Object.keys(TEXTS['zh-CN'].hotfixWords), STATUSES);
  assert.deepEqual(Object.keys(TEXTS['en-US'].hotfixWords), STATUSES);
  // Every language has the same groups of texts.
  const groups = Object.keys(TEXTS['zh-CN']).sort();
  for (const texts of Object.values(TEXTS)) assert.deepEqual(Object.keys(texts).sort(), groups);
});

test('the matrix states every field of every kind of document as the design does', () => {
  // `r` required, `o` optional, `-` the field does not apply — for a requirement, a solution, a draft, a feature, a task and a Hotfix entry.
  const expected = {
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
    date: '-----r',
    found_in: '-----r',
    reported_by: '-----r',
  };
  for (const field of ENVIRONMENT_FIELDS) expected[field] = '---o--';
  assert.deepEqual([...FIELD_ORDER].sort(), Object.keys(expected).sort());
  const rule = { r: REQUIRED, o: OPTIONAL, '-': NOT_APPLICABLE };
  for (const [field, row] of Object.entries(expected)) {
    DOCUMENT_KINDS.forEach((kind, column) => assert.equal(fieldRule(kind, field), rule[row[column]], `${kind}: ${field}`));
  }
  // A field the dictionary does not know has no rule.
  assert.equal(fieldRule('task', 'future'), null);
  assert.throws(() => fieldRule('step', 'status'), RangeError);
  // The fields are written in the order of the matrix.
  assert.deepEqual(FIELD_ORDER.slice(0, 5), ['schema', 'kind', 'code', 'title', 'status']);
});

test('a frontmatter of every kind of document that follows the dictionary has no problem', () => {
  for (const [kind, data] of Object.entries(SAMPLES)) assert.deepEqual(validateFrontmatter(kind, data), [], kind);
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
});

test('a field that does not apply to the kind of document is named', () => {
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, baseline: SAMPLES.feature.baseline, review: 'confirmed', reviewed_at: '2026-12-23', date: '2026-12-23' }).map((problem) => [problem.field, problem.code]), [['review', 'not_applicable'], ['reviewed_at', 'not_applicable'], ['baseline', 'not_applicable'], ['date', 'not_applicable']]);
  assert.deepEqual(validateFrontmatter('solution', { ...SAMPLES.solution, status: 'todo' }).map((problem) => [problem.field, problem.code]), [['status', 'not_applicable']]);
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

test('the code of a document matches its kind, its kind matches the document, and the feature of a task matches its code', () => {
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, code: 'TASK4G.1' }).map((problem) => [problem.field, problem.code]), [['code', 'value']]);
  assert.deepEqual(validateFrontmatter('solution', { ...SAMPLES.solution, code: 'FT04G' }).map((problem) => [problem.field, problem.code]), [['code', 'value']]);
  // A solution and a draft carry the code of their requirement.
  assert.deepEqual(validateFrontmatter('draft', { ...SAMPLES.draft, code: 'REQ001' }), []);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, kind: 'feature' }).map((problem) => [problem.field, problem.code]), [['kind', 'mismatch']]);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, kind: 'chore' }).map((problem) => [problem.field, problem.code]), [['kind', 'value']]);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, feature: 'FT04A' }).map((problem) => [problem.field, problem.code]), [['feature', 'mismatch']]);
  assert.deepEqual(validateFrontmatter('task', { ...SAMPLES.task, feature: 'TASK4G.1' }).map((problem) => [problem.field, problem.code]), [['feature', 'value']]);
  // A Hotfix entry relates to features only, and an entry depends on features, tasks and Hotfix entries — not on a requirement or a step.
  assert.deepEqual(validateFrontmatter('hotfix', { ...SAMPLES.hotfix, relates_to: ['TASK4G.1'] }).map((problem) => problem.field), ['relates_to']);
});

test('a review that passed has the day it passed on', () => {
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, review: 'confirmed' }).map((problem) => [problem.field, problem.code]), [['reviewed_at', 'missing']]);
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, review: 'confirmed', reviewed_at: null }).map((problem) => [problem.field, problem.code]), [['reviewed_at', 'missing']]);
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, review: 'pending' }), []);
  assert.deepEqual(validateFrontmatter('feature', { ...SAMPLES.feature, review: 'confirmed', reviewed_at: '2026-12-22', review_note: '第七轮' }), []);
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
