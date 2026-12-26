// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The task create command: the document of a task of a feature with its frontmatter; a task inserted after another one takes the next letter, and so do its steps.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parseDocument } from '../scripts/lib/frontmatter.mjs';
import { scanSuite } from '../scripts/lib/docs.mjs';
import { call, makeSuite, NEEDS_SQLITE } from './helpers.mjs';

test('task create：makes the document of a task of a feature with its frontmatter, and a task inserted after another one takes the next letter', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const made = await call(suite.root, ['task', 'create', '--feature', 'FT01', '--slug', 'closing', '--title', '收尾', '--assignee', 'both', '--agent', '3', '--human', '1']);
  assert.equal(made.code, 0, made.stderr);
  assert.equal(made.stdout.trim(), '已创建 TASK1.3：.asdm/workspace/backlogs/REQ001/FT01/TASK1.3-closing.md');
  const data = parseDocument(readFileSync(join(suite.suite, 'FT01', 'TASK1.3-closing.md'), 'utf8')).data;
  assert.deepEqual([data.kind, data.code, data.title, data.status, data.review, data.feature, data.assignee, data.estimate_agent_hours, data.estimate_human_hours], ['task', 'TASK1.3', '收尾', 'todo', 'draft', 'FT01', 'both', 3, 1]);
  // The sample states no owner: the entry names the one the settings state, or a placeholder.
  assert.equal(typeof data.owner, 'string');
  // The steps of the template carry the number of the task.
  const text = readFileSync(join(suite.suite, 'FT01', 'TASK1.3-closing.md'), 'utf8');
  assert.ok(text.includes('**STEP1.3.1**'));
  // Inserted after TASK1.1: the next letter after its number.
  const inserted = await call(suite.root, ['task', 'create', '--feature', 'FT01', '--slug', 'late', '--title', '补做', '--after', 'TASK1.1']);
  assert.equal(inserted.stdout.trim(), '已创建 TASK1.1A：.asdm/workspace/backlogs/REQ001/FT01/TASK1.1A-late.md');
  const late = readFileSync(join(suite.suite, 'FT01', 'TASK1.1A-late.md'), 'utf8');
  assert.ok(late.includes('**STEP1.1A.1**'));
  // The index holds the tasks in the order of their codes, and the documents follow the dictionary.
  const synced = await call(suite.root, ['sync']);
  assert.equal(synced.stdout.includes('文档问题'), false, synced.stdout);
  assert.match(synced.stdout, /^索引：需求 1、特性 1、任务 4、步骤 6、Hotfix 条目 1$/m);
  const codes = scanSuite(suite.suite).tasks.map((task) => task.code);
  assert.deepEqual(codes, ['TASK1.1', 'TASK1.1A', 'TASK1.2', 'TASK1.3']);
  // A number that was allocated is not handed out twice: the next task is 1.4.
  const next = await call(suite.root, ['task', 'create', '--feature', 'FT01', '--slug', 'more', '--title', '再补']);
  assert.ok(next.stdout.startsWith('已创建 TASK1.4：'), next.stdout);
});

test('task create：a feature that is not in the index, an assignee that is not known and a task to insert after that is not there are refused', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const missing = await call(suite.root, ['task', 'create', '--feature', 'FT09', '--slug', 'x', '--title', 'x']);
  assert.equal(missing.code, 1);
  assert.ok(missing.stderr.includes('FT09 is not in the index of the tracking store; run `asdm-backlogs sync` first'), missing.stderr);
  const assignee = await call(suite.root, ['task', 'create', '--feature', 'FT01', '--slug', 'x', '--title', 'x', '--assignee', 'robot']);
  assert.equal(assignee.code, 2);
  assert.equal((await call(suite.root, ['task', 'create', '--feature', 'FT01', '--title', 'x'])).code, 2);
  assert.equal((await call(suite.root, ['task', 'create', '--feature', 'FT01', '--slug', 'x', '--title', 'x', '--after', 'TASK1.9'])).code, 1);
});
