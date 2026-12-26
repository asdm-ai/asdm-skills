// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The vocab commands: list states the two tables, suggest looks at the documents and proposes values that are used but not in a table — writing nothing —, add and remove write a value into the settings and note the change.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { call, makeSuite, NEEDS_SQLITE } from './helpers.mjs';

const settingsOf = (suite) => JSON.parse(readFileSync(join(suite.root, '.asdm', 'workspace', '.data', 'settings.json'), 'utf8'));

test('vocab list：states the values of the two tables — the defaults, and what the workspace added', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const listed = await call(suite.root, ['vocab', 'list']);
  assert.equal(listed.code, 0, listed.stderr);
  assert.equal(listed.stdout, 'step_category：static、build、process、ui、ui_exempt\nfound_in：review、execution、verification、after-release、in-tool\n');
  await call(suite.root, ['vocab', 'add', 'step_category', 'production', '--zh', '生产', '--en', 'Production']);
  assert.equal((await call(suite.root, ['vocab', 'list'])).stdout.split('\n')[0], 'step_category：static、build、process、ui、ui_exempt、production（工作区）');
});

test('vocab suggest：states the categories and the places the documents use that no table holds, with the entries that use them; nothing is written', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // The sample uses known values only.
  const none = await call(suite.root, ['vocab', 'suggest']);
  assert.equal(none.stdout.trim(), '没有需要建议的取值');
  // A step of a category the table does not hold, and a Hotfix entry found in a place it does not hold.
  writeFileSync(suite.task1, readFileSync(suite.task1, 'utf8').replace('**STEP1.1.1** (build · 建页)', '**STEP1.1.1** (runtime · 建页)').replace('**STEP1.1.2** (process · 启动)', '**STEP1.1.2** (runtime · 启动)'));
  writeFileSync(suite.hotfix, readFileSync(suite.hotfix, 'utf8').replace('found_in: "execution"', 'found_in: "on_the_phone"'));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const before = readFileSync(join(suite.root, '.asdm', 'workspace', '.data', 'settings.json'), 'utf8');
  const suggested = await call(suite.root, ['vocab', 'suggest']);
  assert.equal(suggested.code, 0, suggested.stderr);
  assert.equal(suggested.stdout, 'runtime  取值表 step_category  依据：TASK1.1\non_the_phone  取值表 found_in  依据：HOTFIX1\n');
  assert.equal(readFileSync(join(suite.root, '.asdm', 'workspace', '.data', 'settings.json'), 'utf8'), before);
  // Once the value is added the suggestion is gone, and the documents pass the check of the frontmatter.
  assert.equal((await call(suite.root, ['vocab', 'add', 'step_category', 'runtime', '--zh', '运行时', '--en', 'Runtime'])).stdout.trim(), '已把 runtime 加进取值表 step_category');
  assert.equal((await call(suite.root, ['vocab', 'suggest'])).stdout, 'on_the_phone  取值表 found_in  依据：HOTFIX1\n');
  // The value is in the table of the workspace from then on.
  assert.ok((await call(suite.root, ['vocab', 'list'])).stdout.includes('runtime（工作区）'));
});

test('vocab add 与 remove：a value is written into the settings with its texts, noted in the operation record, and taken out again; what is not well formed is refused', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const added = await call(suite.root, ['vocab', 'add', 'found_in', 'production', '--zh', '生产', '--en', 'Production']);
  assert.equal(added.code, 0, added.stderr);
  assert.equal(added.stdout.trim(), '已把 production 加进取值表 found_in');
  const settings = settingsOf(suite);
  assert.deepEqual(settings.vocab.found_in.added, [{ code: 'production', meaning: null, texts: { 'zh-CN': '生产', 'en-US': 'Production' } }]);
  assert.deepEqual(settings.vocab.log.map((entry) => [entry.action, entry.table, entry.code]), [['add', 'found_in', 'production']]);
  // The same value twice is refused, and so is a table that is not known or a text that is missing.
  assert.equal((await call(suite.root, ['vocab', 'add', 'found_in', 'production', '--zh', '生产', '--en', 'Production'])).code, 1);
  assert.equal((await call(suite.root, ['vocab', 'add', 'colour', 'red', '--zh', '红', '--en', 'Red'])).code, 2);
  assert.equal((await call(suite.root, ['vocab', 'add', 'found_in', 'by_mail', '--zh', '邮件'])).code, 2);
  // Taking a default away is recorded as well; a value that is not there is an error.
  assert.equal((await call(suite.root, ['vocab', 'remove', 'found_in', 'after-release'])).stdout.trim(), '已把 after-release 从取值表 found_in 里去掉');
  assert.deepEqual(settingsOf(suite).vocab.found_in.removed, ['after-release']);
  assert.equal((await call(suite.root, ['vocab', 'remove', 'found_in', 'nowhere'])).code, 1);
  assert.equal(settingsOf(suite).vocab.log.length, 2);
});
