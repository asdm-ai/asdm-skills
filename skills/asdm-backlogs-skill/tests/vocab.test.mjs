// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { FOUND_IN, STEP_CATEGORIES, validateFrontmatter } from '../scripts/lib/dictionary.mjs';
import { addValue, codesOf, LANGS, mergeVocab, readVocab, removeValue, renameValue, substatusText, substatusVocab, VALUE_TABLES, vocabOf, VOCAB_TABLES, SUBSTATUS_TABLES, writeVocab } from '../scripts/lib/vocab.mjs';

const PRODUCTION = { code: 'production', meaning: 'A step that works on the production server', texts: { 'zh-CN': '生产', 'en-US': 'Production' } };

/** A settings file in a temporary directory with the sections `settings`; returns its path. The directory goes away when the test ends. */
function settingsFile(t, settings) {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-vocab-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'settings.json');
  if (settings !== undefined) writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  return file;
}

test('取值表：there are two tables of values, each starting with the defaults of the tool, and 25 tables of the sub-statuses that start empty', () => {
  assert.deepEqual(VALUE_TABLES, ['step_category', 'found_in']);
  assert.deepEqual(VOCAB_TABLES, [...VALUE_TABLES, ...SUBSTATUS_TABLES]);
  assert.equal(SUBSTATUS_TABLES.length, 25);
  assert.ok(SUBSTATUS_TABLES.includes('req.todo') && SUBSTATUS_TABLES.includes('hotfix.cancelled') && SUBSTATUS_TABLES.includes('step.blocked'));
  assert.deepEqual(codesOf(mergeVocab(), 'req.todo'), []);
  assert.deepEqual(LANGS, ['zh-CN', 'en-US']);
  const merged = mergeVocab();
  assert.deepEqual(codesOf(merged, 'step_category'), STEP_CATEGORIES.map((entry) => entry.code));
  assert.deepEqual(codesOf(merged, 'found_in'), FOUND_IN.map((entry) => entry.code));
  // A default tells where it comes from, what it means and how it is displayed in every language.
  assert.deepEqual(merged.step_category[0], { code: 'static', meaning: 'Changing files, creating directories, writing documents, or running unit tests in a temporary directory', origin: 'default', texts: { 'zh-CN': '静态', 'en-US': 'Static' } });
  assert.equal(merged.found_in.at(-1).texts['en-US'], 'While using the tool');
});

test('取值表：a settings file that is not there, or one without the section, gives the defaults', (t) => {
  assert.deepEqual(codesOf(readVocab(settingsFile(t)), 'step_category'), STEP_CATEGORIES.map((entry) => entry.code));
  const withOthers = settingsFile(t, { lang: 'en-US', workspace: { name: 'Demo' } });
  assert.deepEqual(codesOf(readVocab(withOthers), 'found_in'), FOUND_IN.map((entry) => entry.code));
});

test('取值表：a value the workspace adds comes after the defaults, with its meaning and its texts', () => {
  const config = addValue(undefined, 'step_category', PRODUCTION);
  const merged = mergeVocab(config);
  const added = merged.step_category.at(-1);
  assert.deepEqual(added, { ...PRODUCTION, origin: 'workspace' });
  assert.equal(merged.step_category.length, STEP_CATEGORIES.length + 1);
  // The other table is not touched, and the defaults do not change.
  assert.deepEqual(codesOf(merged, 'found_in'), FOUND_IN.map((entry) => entry.code));
  assert.ok(merged.step_category.slice(0, -1).every((value) => value.origin === 'default'));
  assert.deepEqual(config, { step_category: { added: [PRODUCTION], removed: [], renamed: {} } });
});

test('取值表：a value the workspace added is written with its texts in every language, and a text that is blank is refused', () => {
  const config = addValue(undefined, 'found_in', { code: 'on_the_phone', texts: { 'zh-CN': ' 电话里 ', 'en-US': ' On the phone ' } });
  assert.deepEqual(config.found_in.added, [{ code: 'on_the_phone', meaning: null, texts: { 'zh-CN': '电话里', 'en-US': 'On the phone' } }]);
  for (const texts of [undefined, { 'zh-CN': '电话里' }, { 'zh-CN': '电话里', 'en-US': '  ' }]) {
    assert.throws(() => addValue(undefined, 'found_in', { code: 'on_the_phone', texts }), /the text of on_the_phone is missing/);
  }
});

test('取值表：a value is added once; a code that is taken, or not written as a code, is refused', () => {
  const config = addValue(undefined, 'step_category', PRODUCTION);
  assert.throws(() => addValue(config, 'step_category', PRODUCTION), /step_category already has the value production/);
  assert.throws(() => addValue(undefined, 'step_category', { ...PRODUCTION, code: 'ui' }), /already has the value ui/);
  for (const code of ['Production', '2fast', 'with space', '中文', '', undefined]) {
    assert.throws(() => addValue(undefined, 'step_category', { ...PRODUCTION, code }), /written in lower-case letters/);
  }
});

test('取值表：a default the workspace takes away is left out, and comes back when the change is undone', () => {
  const removed = removeValue(undefined, 'step_category', 'ui');
  assert.deepEqual(removed, { step_category: { added: [], removed: ['ui'], renamed: {} } });
  assert.deepEqual(codesOf(mergeVocab(removed), 'step_category'), ['static', 'build', 'process', 'ui_exempt']);
  // A default that is gone can be added back as a value of the workspace.
  const back = addValue(removed, 'step_category', { code: 'ui', meaning: 'The step takes a screenshot', texts: { 'zh-CN': '界面', 'en-US': 'UI' } });
  assert.deepEqual(codesOf(mergeVocab(back), 'step_category'), ['static', 'build', 'process', 'ui_exempt', 'ui']);
  assert.equal(mergeVocab(back).step_category.at(-1).origin, 'workspace');
});

test('取值表：a value the workspace added is taken away by dropping it, a default by recording it, and what is not there is refused', () => {
  const config = addValue(undefined, 'step_category', PRODUCTION);
  const dropped = removeValue(config, 'step_category', 'production');
  assert.deepEqual(dropped, { step_category: { added: [], removed: [], renamed: {} } });
  assert.throws(() => removeValue(dropped, 'step_category', 'production'), /step_category has no value production/);
  // A change does not alter the section it starts from.
  assert.equal(config.step_category.added.length, 1);
  assert.throws(() => removeValue(undefined, 'step_category', 'nowhere'), /has no value nowhere/);
  const once = removeValue(undefined, 'found_in', 'review');
  assert.throws(() => removeValue(once, 'found_in', 'review'), /found_in has no value review/);
});

test('取值表：the text a value displays as is changed for every language, for a default and for a value of the workspace alike; the other languages of a value keep theirs when only some are given', () => {
  const config = renameValue(undefined, 'step_category', 'static', { 'zh-CN': '文档', 'en-US': 'Documents' });
  assert.deepEqual(config, { step_category: { added: [], removed: [], renamed: { static: { texts: { 'zh-CN': '文档', 'en-US': 'Documents' } } } } });
  const merged = mergeVocab(config);
  assert.deepEqual(merged.step_category[0].texts, { 'zh-CN': '文档', 'en-US': 'Documents' });
  // The meaning and the origin stay.
  assert.deepEqual([merged.step_category[0].origin, merged.step_category[0].meaning], ['default', STEP_CATEGORIES[0].meaning]);
  const added = renameValue(addValue(undefined, 'step_category', PRODUCTION), 'step_category', 'production', { 'zh-CN': '生产服务器', 'en-US': 'Production server' });
  assert.deepEqual(mergeVocab(added).step_category.at(-1).texts, { 'zh-CN': '生产服务器', 'en-US': 'Production server' });
  assert.throws(() => renameValue(undefined, 'step_category', 'nowhere', { 'zh-CN': '甲', 'en-US': 'A' }), /step_category has no value nowhere/);
  assert.throws(() => renameValue(undefined, 'step_category', 'static', { 'en-US': 'Documents' }), /the text of static is missing for zh-CN/);
});

test('取值表：a value whose text was changed and that is taken away loses its changed text', () => {
  const config = removeValue(renameValue(undefined, 'found_in', 'review', { 'zh-CN': '评审', 'en-US': 'Review' }), 'found_in', 'review');
  assert.deepEqual(config.found_in.renamed, {});
});

test('取值表：the name of a table is checked', () => {
  for (const name of ['statuses', 'STEP_CATEGORY', '', undefined]) {
    assert.throws(() => codesOf(mergeVocab(), name), /unknown table/);
    assert.throws(() => addValue(undefined, name, PRODUCTION), /unknown table/);
    assert.throws(() => removeValue(undefined, name, 'ui'), /unknown table/);
  }
});

test('取值表：the section is written into the settings file next to its other sections and reads back the same', (t) => {
  const file = settingsFile(t, { lang: 'zh-CN', workspace: { name: '演示' } });
  const config = removeValue(addValue(undefined, 'step_category', PRODUCTION), 'step_category', 'ui_exempt');
  writeVocab(file, config);
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(saved).sort(), ['lang', 'vocab', 'workspace']);
  assert.equal(saved.workspace.name, '演示');
  assert.deepEqual(saved.vocab, config);
  assert.deepEqual(readVocab(file), mergeVocab(config));
  assert.deepEqual(codesOf(readVocab(file), 'step_category'), ['static', 'build', 'process', 'ui', 'production']);
  // A section that is not a mapping, or whose parts are not lists, reads as the defaults.
  writeVocab(file, 'nothing');
  assert.deepEqual(codesOf(readVocab(file), 'step_category'), STEP_CATEGORIES.map((entry) => entry.code));
});

test('取值表：the codes of each table are given to the check of a document by the name of the table', () => {
  const config = addValue(undefined, 'step_category', PRODUCTION);
  const vocab = vocabOf(config);
  assert.deepEqual(Object.keys(vocab).sort(), ['found_in', 'step_category']);
  assert.deepEqual(vocab.step_category, [...STEP_CATEGORIES.map((entry) => entry.code), 'production']);
  assert.deepEqual(vocab.found_in, FOUND_IN.map((entry) => entry.code));
  // The validator of the frontmatter takes it as it is: a Hotfix entry found in a value of the workspace passes with it and is reported without it.
  const entry = { schema: 1, kind: 'hotfix', code: 'HOTFIX1', title: 'A', status: 'todo', review: 'draft', relates_to: [], date: '2026-12-23', found_in: 'on_the_phone', reported_by: 'user' };
  const added = vocabOf(addValue(undefined, 'found_in', { code: 'on_the_phone', texts: { 'zh-CN': '电话里', 'en-US': 'On the phone' } }));
  assert.deepEqual(validateFrontmatter('hotfix', entry, { vocab: added }), []);
  assert.deepEqual(validateFrontmatter('hotfix', entry, { vocab }).map((problem) => problem.field), ['found_in']);
});

test('子状态：the sub-statuses of a workspace are stated by the table of the kind and the status they are defined under, with the text each displays as', () => {
  assert.equal(substatusVocab().size, 0);
  let config = addValue(undefined, 'req.todo', { code: 'planning', texts: { 'zh-CN': '规划中', 'en-US': 'Planning' } });
  config = addValue(config, 'req.todo', { code: 'reviewing', texts: { 'zh-CN': '评审中', 'en-US': 'In review' } });
  assert.deepEqual([...substatusVocab(config)].map(([table, codes]) => [table, [...codes]]), [['req.todo', ['planning', 'reviewing']]]);
  // The order is the order of adding.
  assert.deepEqual(codesOf(mergeVocab(config), 'req.todo'), ['planning', 'reviewing']);
  assert.equal(substatusText(mergeVocab(config), 'req', 'todo', 'planning', 'en-US'), 'Planning');
  assert.equal(substatusText(mergeVocab(config), 'req', 'todo', 'planning', 'zh-CN'), '规划中');
  // A sub-status states its text under the status it is defined for only; one that is not defined displays as its code.
  assert.equal(substatusText(mergeVocab(config), 'req', 'doing', 'planning', 'en-US'), 'planning');
  config = removeValue(config, 'req.todo', 'planning');
  assert.deepEqual([...substatusVocab(config)].map(([table, codes]) => [table, [...codes]]), [['req.todo', ['reviewing']]]);
});
