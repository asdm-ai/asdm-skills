// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that allocate a number and create documents from the templates on the layout of feature 4G: req create, req reserve and ft create.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parseDocument } from '../scripts/lib/frontmatter.mjs';
import { renderTemplate } from '../scripts/lib/cli-create.mjs';
import { validateFrontmatter } from '../scripts/lib/dictionary.mjs';
import { call, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

/** A workspace initialized in the language `lang` with the owner stated in its settings; `run` is its command line. */
async function empty(t, { lang = 'zh-CN', owner = 'Lei Xu' } = {}) {
  const made = makeWorkspace();
  t.after(made.remove);
  const run = (argv) => call(made.root, argv);
  assert.equal((await run(['init', '--lang', lang])).code, 0);
  const settings = join(made.root, '.asdm', 'workspace', '.data', 'settings.json');
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, 'utf8')), owner }));
  return { root: made.root, run, backlogs: join(made.root, '.asdm', 'workspace', 'backlogs') };
}

test('模板：every template of both languages renders with its placeholders and carries a frontmatter that follows the data dictionary', () => {
  const values = { REQ_CODE: 'REQ001', SLUG: 'demo', TITLE: '演示', DATE: '2026-12-26', LANG: 'zh-CN', OWNER: 'Lei Xu', FT_NO: '1', FT_CODE: 'FT01', TASK_CODE: 'TASK1.1', STEP_PREFIX: '1.1', HF_NO: '1', AGENT_HOURS: 2, HUMAN_HOURS: 1, ASSIGNEE: 'agent' };
  const kinds = { plan: 'requirement', solution: 'solution', reviewlog: 'document', feature: 'feature', task: 'task', hotfix: 'hotfix' };
  for (const lang of ['zh-CN', 'en-US']) {
    for (const [name, kind] of Object.entries(kinds)) {
      const file = name === 'reviewlog' ? 'review-log' : name;
      const text = renderTemplate(lang, file, values);
      assert.equal(/\{\{[A-Z_]+\}\}/.test(text), false, `${lang}/${file} leaves a placeholder`);
      const { data, hasFrontmatter } = parseDocument(text);
      assert.equal(hasFrontmatter, true, `${lang}/${file} has no frontmatter`);
      assert.equal(data.kind, kind, `${lang}/${file}`);
      assert.equal(validateFrontmatter(kind, data).map((problem) => problem.message).join('\n'), '', `${lang}/${file}`);
    }
  }
});

test('req create：makes the directory of a requirement with its Plan, its Solution and the review log — each with a frontmatter — and uses a reserved number', { skip: NEEDS_SQLITE }, async (t) => {
  const { run, backlogs, root } = await empty(t);
  const reserved = await run(['req', 'reserve', '002', 'second']);
  assert.equal(reserved.code, 0, reserved.stderr);
  assert.equal(reserved.stdout.trim(), '已预留给 REQ002：second');
  const created = await run(['req', 'create', '--slug', 'demo', '--title', '演示', '--agent', '4', '--human', '2']);
  assert.equal(created.code, 0, created.stderr);
  assert.equal(created.stdout, '已创建 REQ001：.asdm/workspace/backlogs/REQ001\n- REQ001-Plan-demo.md\n- REQ001-Solution-demo.md\n- review-log.md\n');
  const dir = join(backlogs, 'REQ001');
  assert.deepEqual(['REQ001-Plan-demo.md', 'REQ001-Solution-demo.md', 'review-log.md'].every((file) => existsSync(join(dir, file))), true);
  const plan = parseDocument(readFileSync(join(dir, 'REQ001-Plan-demo.md'), 'utf8')).data;
  assert.deepEqual([plan.kind, plan.code, plan.title, plan.status, plan.review, plan.owner, plan.estimate_agent_hours, plan.estimate_human_hours], ['requirement', 'REQ001', '演示', 'todo', 'draft', 'Lei Xu', 4, 2]);
  const review = parseDocument(readFileSync(join(dir, 'review-log.md'), 'utf8')).data;
  assert.deepEqual([review.kind, review.type, review.code], ['document', 'review-log', 'REQ001']);
  // The next requirement takes the reserved number.
  const second = await run(['req', 'create', '--slug', 'second', '--title', '第二个']);
  assert.equal(second.code, 0, second.stderr);
  assert.equal(second.stdout.split('\n')[0], '已创建 REQ002：.asdm/workspace/backlogs/REQ002（使用了预留的编号）');
  assert.equal(existsSync(join(backlogs, 'REQ002', 'REQ002-Plan-second.md')), true);
  // A number that was allocated is not handed out twice: the next one is 3.
  assert.equal((await run(['req', 'create', '--slug', 'third', '--title', '第三个'])).stdout.split('\n')[0], '已创建 REQ003：.asdm/workspace/backlogs/REQ003');
  // The index holds the requirements after a sync, with no problem of the dictionary.
  const synced = await run(['sync']);
  assert.equal(synced.code, 0, synced.stderr);
  assert.equal(synced.stdout.includes('文档问题'), false, synced.stdout);
  assert.match(synced.stdout, /^索引：需求 3、特性 0、任务 0、步骤 0、Hotfix 条目 0$/m);
  assert.equal(root.length > 0, true);
});

test('req create：what is not well formed is refused — a slug or a title that does not fit, a missing option, a number of hours that is not one', { skip: NEEDS_SQLITE }, async (t) => {
  const { run } = await empty(t);
  for (const args of [['req', 'create', '--slug', 'Demo', '--title', 'x'], ['req', 'create', '--slug', 'demo'], ['req', 'create', '--slug', 'demo', '--title', 'x', '--agent', '-1'], ['req', 'reserve', '0', 'demo'], ['req', 'reserve', '001', 'Demo']]) {
    const result = await run(args);
    assert.equal(result.code, 2, args.join(' '));
  }
  // A number reserved twice is refused.
  assert.equal((await run(['req', 'reserve', '005', 'fifth'])).code, 0);
  const twice = await run(['req', 'reserve', '005', 'again']);
  assert.equal(twice.code, 1);
  assert.ok(twice.stderr.includes('REQ005 was already reserved for fifth'), twice.stderr);
});

test('ft create：makes the directory of a feature with its overview; a feature inserted after another one takes the next letter', { skip: NEEDS_SQLITE }, async (t) => {
  const { run, backlogs } = await empty(t);
  assert.equal((await run(['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  const first = await run(['ft', 'create', '--req', 'REQ001', '--slug', 'login', '--title', '登录', '--agent', '6', '--human', '3']);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(first.stdout.trim(), '已创建 FT01：.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md');
  const overview = parseDocument(readFileSync(join(backlogs, 'REQ001', 'FT01', 'REQ001-FT01-login.md'), 'utf8')).data;
  assert.deepEqual([overview.kind, overview.code, overview.owner, overview.assignee, overview.estimate_agent_hours, overview.estimate_human_hours, overview.baseline.repo], ['feature', 'FT01', 'Lei Xu', 'agent', 6, 3, 'TODO']);
  const second = await run(['ft', 'create', '--req', 'REQ001', '--slug', 'board', '--title', '看板']);
  assert.equal(second.stdout.split('\n')[0], '已创建 FT02：.asdm/workspace/backlogs/REQ001/FT02/REQ001-FT02-board.md');
  // Inserted after FT01: the next letter, between FT01 and FT02.
  const inserted = await run(['ft', 'create', '--req', 'REQ001', '--slug', 'extra', '--title', '补充', '--after', 'FT01']);
  assert.equal(inserted.stdout.split('\n')[0], '已创建 FT01A：.asdm/workspace/backlogs/REQ001/FT01A/REQ001-FT01A-extra.md');
  const synced = await run(['sync']);
  assert.match(synced.stdout, /^索引：需求 1、特性 3、任务 0、步骤 0、Hotfix 条目 0$/m);
  assert.equal(synced.stdout.includes('文档问题'), false, synced.stdout);
  // A requirement that is not in the index is named.
  const missing = await run(['ft', 'create', '--req', 'REQ009', '--slug', 'x', '--title', 'x']);
  assert.equal(missing.code, 1);
  assert.ok(missing.stderr.includes('REQ009 is not in the index of the tracking store; run `asdm-backlogs sync` first'), missing.stderr);
});

test('task create：a task of a feature that was inserted takes the letter of its feature — TASK1A.1 for FT01A — and its number counts the tasks of that feature alone', { skip: NEEDS_SQLITE }, async (t) => {
  const { run, backlogs } = await empty(t);
  assert.equal((await run(['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  assert.equal((await run(['ft', 'create', '--req', 'REQ001', '--slug', 'login', '--title', '登录'])).code, 0);
  assert.equal((await run(['ft', 'create', '--req', 'REQ001', '--slug', 'board', '--title', '看板'])).code, 0);
  assert.equal((await run(['ft', 'create', '--req', 'REQ001', '--slug', 'extra', '--title', '补充', '--after', 'FT01'])).code, 0);
  // Two tasks of FT01: their numbers are 1 and 2.
  assert.equal((await run(['task', 'create', '--feature', 'FT01', '--slug', 'first', '--title', '第一'])).code, 0);
  assert.equal((await run(['task', 'create', '--feature', 'FT01', '--slug', 'second', '--title', '第二'])).code, 0);
  // The first task of the inserted feature FT01A names the feature with its letter, and counts from 1 — not after the tasks of FT01.
  const inserted = await run(['task', 'create', '--feature', 'FT01A', '--slug', 'layout', '--title', '布局']);
  assert.equal(inserted.code, 0, inserted.stderr);
  assert.equal(inserted.stdout.split('\n')[0], '已创建 TASK1A.1：.asdm/workspace/backlogs/REQ001/FT01A/TASK1A.1-layout.md');
  const document = readFileSync(join(backlogs, 'REQ001', 'FT01A', 'TASK1A.1-layout.md'), 'utf8');
  assert.equal(parseDocument(document).data.feature, 'FT01A');
  // The steps the template lays out name the task with the letter as well.
  assert.match(document, /STEP1A\.1\.1/);
  const again = await run(['task', 'create', '--feature', 'FT01A', '--slug', 'colours', '--title', '配色']);
  assert.equal(again.stdout.split('\n')[0], '已创建 TASK1A.2：.asdm/workspace/backlogs/REQ001/FT01A/TASK1A.2-colours.md');
  // The tasks of FT01 go on counting in FT01 alone.
  const third = await run(['task', 'create', '--feature', 'FT01', '--slug', 'third', '--title', '第三']);
  assert.equal(third.stdout.split('\n')[0], '已创建 TASK1.3：.asdm/workspace/backlogs/REQ001/FT01/TASK1.3-third.md');
  const synced = await run(['sync']);
  // Every task document the template lays out holds one step.
  assert.match(synced.stdout, /^索引：需求 1、特性 3、任务 5、步骤 5、Hotfix 条目 0$/m);
  assert.equal(synced.stdout.includes('文档问题'), false, synced.stdout);
});
