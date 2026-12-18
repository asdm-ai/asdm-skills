// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { renderTemplate } from '../scripts/lib/cli-create.mjs';
import { parseFeatureDoc, scanSuite } from '../scripts/lib/docs.mjs';
import { workspacePaths } from '../scripts/lib/paths.mjs';
import { listRows, openDatabase } from '../scripts/lib/schema.mjs';
import { call, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

/** A workspace prepared by `init`, with its root, its paths and a way to read the store. */
async function ready(t, lang = 'zh-CN') {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const result = await call(root, ['init', '--lang', lang]);
  assert.equal(result.code, 0, result.stderr);
  const paths = workspacePaths(root);
  return {
    root,
    paths,
    suite: (code) => join(paths.backlogs, code),
    items: () => {
      const db = openDatabase(paths.store, { readOnly: true });
      try {
        return listRows(db, 'item');
      } finally {
        db.close();
      }
    },
  };
}

test('模板：every placeholder is replaced in the documents of both languages', { skip: NEEDS_SQLITE }, async (t) => {
  const now = new Date();
  const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const expected = {
    'zh-CN': {
      solution: /^# REQ001 Solution：A Demo\n\n> \*\*状态：⏳ 待开始\*\*\n\n> 创建日期：\d{4}-\d{2}-\d{2}；工作语言：zh-CN。\n/,
      feature: '# REQ001 特性 1：The First\n',
      reviewLog: '# REQ001 评审记录\n',
    },
    'en-US': {
      solution: /^# REQ001 Solution: A Demo\n\n> \*\*Status: ⏳ Not started\*\*\n\n> Created on \d{4}-\d{2}-\d{2}; working language: en-US\./,
      feature: '# REQ001 Feature 1: The First\n',
      reviewLog: '# REQ001 Review log\n',
    },
  };
  for (const lang of ['zh-CN', 'en-US']) {
    const workspace = await ready(t, lang);
    const requirement = await call(workspace.root, ['req', 'create', '--slug', 'demo', '--title', 'A Demo']);
    assert.equal(requirement.code, 0, requirement.stderr);
    const feature = await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'first', '--title', 'The First']);
    assert.equal(feature.code, 0, feature.stderr);
    const dir = workspace.suite('REQ001');
    const files = readdirSync(dir);
    assert.deepEqual(files.sort(), ['REQ001-FT01-first.md', 'REQ001-Plan-demo.md', 'REQ001-Solution-demo.md', 'review-log.md']);
    for (const file of files) assert.equal((readFileSync(join(dir, file), 'utf8').match(/\{\{/g) ?? []).length, 0, `${lang} ${file}`);
    const solution = readFileSync(join(dir, 'REQ001-Solution-demo.md'), 'utf8');
    assert.match(solution, expected[lang].solution);
    assert.ok(solution.includes(today), `${lang} states today's date`);
    assert.match(solution, /\[REQ001-Plan-demo\.md\]\(\.\/REQ001-Plan-demo\.md\)/);
    const featureDoc = readFileSync(join(dir, 'REQ001-FT01-first.md'), 'utf8');
    assert.ok(featureDoc.startsWith(expected[lang].feature), `${lang} ${JSON.stringify(featureDoc.slice(0, 40))}`);
    assert.match(featureDoc, /`\.asdm\/workspace\/backlogs\/REQ001\/artifacts\/FT01`/);
    assert.equal(readFileSync(join(dir, 'review-log.md'), 'utf8').startsWith(expected[lang].reviewLog), true);
  }
});

test('模板：a feature document has the sections the review requires and its codes belong to the feature', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  assert.equal((await call(workspace.root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  assert.equal((await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'one', '--title', '一'])).code, 0);
  assert.equal((await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'two', '--title', '二'])).code, 0);
  assert.equal((await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'three', '--title', '三'])).code, 0);
  for (const [code, task] of [['FT01', 'TASK1.1'], ['FT02', 'TASK2.1'], ['FT03', 'TASK3.1']]) {
    const text = readFileSync(join(workspace.suite('REQ001'), readdirSync(workspace.suite('REQ001')).find((file) => file.startsWith(`REQ001-${code}-`))), 'utf8');
    for (const section of ['前置条件', '背景与动机', '总体设计', '任务分解', '端到端验证清单', '风险与缓解', '工时预估']) assert.match(text, new RegExp(`^## ${section}$`, 'm'), `${code} has ${section}`);
    const doc = parseFeatureDoc(text, { code });
    assert.equal(doc.title, code === 'FT01' ? '一' : code === 'FT02' ? '二' : '三');
    assert.equal(doc.status, 'todo');
    assert.deepEqual(doc.tasks.map((entry) => [entry.code, entry.status]), [[task, 'todo']]);
    assert.deepEqual(doc.tasks[0].steps.map((step) => [step.code, step.status]), [[`STEP${task.slice(4)}.1`, 'todo'], [`STEP${task.slice(4)}.2`, 'todo']]);
    assert.deepEqual(doc.issues, []);
  }
});

test('模板：a Plan holds the progress summary between its two markers and the chapters the review requires', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  assert.equal((await call(workspace.root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  const plan = readFileSync(join(workspace.suite('REQ001'), 'REQ001-Plan-demo.md'), 'utf8');
  assert.match(plan, /^# REQ001 Plan：演示\n\n> \*\*状态：⏳ 待开始\*\*/m);
  for (const section of ['接续执行', '引用文档', '背景与动机', '目标', '进度概要', '产物归档规范', '里程碑门禁', '测试账号与数据台账', '风险与缓解', '设计决策记录', '待裁决清单', '待补充内容（由用户办理的事项）', '工时预估']) {
    assert.match(plan, new RegExp(`^## ${section}$`, 'm'), section);
  }
  const start = plan.indexOf('<!-- backlogs:progress:start -->');
  const end = plan.indexOf('<!-- backlogs:progress:end -->');
  assert.ok(start > 0 && end > start);
  assert.match(plan.slice(start, end), /\| 特性 \| 任务 \| 状态 \| 交付物 \|/);
  assert.match(plan, /\| 1 \| 分支策略/);
});

test('模板：a template that asks for a value that is not given is an error', () => {
  const template = readFileSync(new URL('../assets/templates/zh-CN/review-log.md', import.meta.url), 'utf8');
  assert.equal(renderTemplate('zh-CN', 'review-log', { REQ_CODE: 'REQ001', DATE: '2026-12-18' }), template.replaceAll('{{REQ_CODE}}', 'REQ001').replaceAll('{{DATE}}', '2026-12-18'));
  assert.throws(() => renderTemplate('zh-CN', 'plan', { REQ_CODE: 'REQ001', TITLE: '演示' }), /uses \{\{(SLUG|DATE|LANG)\}\}, for which there is no value/);
  assert.throws(() => renderTemplate('zh-CN', 'no-such-template', {}), /there is no template no-such-template/);
});

test('取号：the first requirement gets REQ001 and the second REQ002', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  const first = await call(workspace.root, ['req', 'create', '--slug', 'first', '--title', '第一']);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /^已创建 REQ001：\.asdm\/workspace\/backlogs\/REQ001\n- REQ001-Solution-first\.md\n- REQ001-Plan-first\.md\n- review-log\.md\n$/);
  const second = await call(workspace.root, ['req', 'create', '--slug', 'second', '--title', '第二']);
  assert.equal(second.code, 0, second.stderr);
  assert.match(second.stdout, /^已创建 REQ002：/);
  assert.deepEqual(workspace.items().map((item) => [item.kind, item.code, item.path, item.seq, item.status, item.doc_status]), [
    ['req', 'REQ001', '.asdm/workspace/backlogs/REQ001', 1, 'todo', 'todo'],
    ['req', 'REQ002', '.asdm/workspace/backlogs/REQ002', 2, 'todo', 'todo'],
  ]);
  assert.equal(workspace.items().filter((item) => item.id === item.root_id).length, 2);
  // The ledger holds one line per record.
  assert.equal(readFileSync(workspace.paths.ledger, 'utf8').trim().split('\n').length, 2);
});

test('取号：a reserved number is skipped and used by the requirement whose slug matches', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  const reserved = await call(workspace.root, ['req', 'reserve', '001', 'alink-entry']);
  assert.equal(reserved.code, 0, reserved.stderr);
  assert.match(reserved.stdout, /^REQ001 已预留给 alink-entry。\n$/);
  const other = await call(workspace.root, ['req', 'create', '--slug', 'other', '--title', '别的']);
  assert.match(other.stdout, /^已创建 REQ002：/);
  const matching = await call(workspace.root, ['req', 'create', '--slug', 'alink-entry', '--title', '入口']);
  assert.equal(matching.code, 0, matching.stderr);
  assert.match(matching.stdout, /^已创建 REQ001：\.asdm\/workspace\/backlogs\/REQ001（用上预留的编号）/);
  assert.ok(existsSync(join(workspace.suite('REQ001'), 'REQ001-Plan-alink-entry.md')));
  const items = workspace.items();
  assert.deepEqual(items.map((item) => [item.code, item.path]).sort(), [
    ['REQ001', '.asdm/workspace/backlogs/REQ001'],
    ['REQ002', '.asdm/workspace/backlogs/REQ002'],
  ]);
  // The reservation became the requirement: it is the same record with a higher revision.
  assert.ok(items.every((item) => item.path.startsWith('.asdm/')));
  const third = await call(workspace.root, ['req', 'create', '--slug', 'third', '--title', '第三']);
  assert.match(third.stdout, /^已创建 REQ003：/);
});

test('取号：a reservation is registered once, and a number that is taken cannot be reserved', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  assert.equal((await call(workspace.root, ['req', 'reserve', 'REQ001', 'alink-entry'])).code, 0);
  const again = await call(workspace.root, ['req', 'reserve', '1', 'alink-entry']);
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /此前已预留给 alink-entry/);
  const otherSlug = await call(workspace.root, ['req', 'reserve', '001', 'something-else']);
  assert.equal(otherSlug.code, 1);
  assert.match(otherSlug.stderr, /REQ001 is taken by a requirement or is reserved for another slug/);
  assert.equal(workspace.items().length, 1);
  // A requirement that was created holds its number against a reservation as well.
  assert.equal((await call(workspace.root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  const taken = await call(workspace.root, ['req', 'reserve', '2', 'demo']);
  assert.equal(taken.code, 1);
  assert.match(taken.stderr, /REQ002 is taken/);
});

test('建文档：the directory and the files are named as the rules ask, and the ledger follows the store', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  const created = await call(workspace.root, ['req', 'create', '--slug', 'demo-app', '--title', '演示应用']);
  assert.equal(created.code, 0, created.stderr);
  const dir = workspace.suite('REQ001');
  assert.deepEqual(readdirSync(dir).sort(), ['REQ001-Plan-demo-app.md', 'REQ001-Solution-demo-app.md', 'review-log.md']);
  // The suite reads back as one requirement with the slug in its file names.
  const suite = scanSuite(dir);
  assert.equal(suite.code, 'REQ001');
  assert.equal(suite.title, '演示应用');
  assert.equal(suite.files.plan, 'REQ001-Plan-demo-app.md');
  assert.equal(suite.files.solution, 'REQ001-Solution-demo-app.md');
  assert.deepEqual(suite.issues, []);
});

test('建文档：a feature takes the next number inside its requirement, starting at 01', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  await call(workspace.root, ['req', 'create', '--slug', 'one', '--title', '一']);
  await call(workspace.root, ['req', 'create', '--slug', 'two', '--title', '二']);
  const first = await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'login', '--title', '登录']);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /^已创建 FT01：\.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT01-login\.md\n/);
  const second = await call(workspace.root, ['ft', 'create', '--req', 'REQ002', '--slug', 'export', '--title', '导出']);
  assert.match(second.stdout, /^已创建 FT01：\.asdm\/workspace\/backlogs\/REQ002\/REQ002-FT01-export\.md/);
  const third = await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'profile', '--title', '个人资料']);
  assert.match(third.stdout, /^已创建 FT02：/);
  assert.deepEqual(
    workspace.items().filter((item) => item.kind === 'ft').map((item) => [item.code, item.path, item.seq, item.parent_id === item.root_id]),
    [
      ['FT01', '.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md', 1, true],
      ['FT02', '.asdm/workspace/backlogs/REQ001/REQ001-FT02-profile.md', 2, true],
      ['FT01', '.asdm/workspace/backlogs/REQ002/REQ002-FT01-export.md', 1, true],
    ].sort(),
  );
  // A feature document the store does not know yet is taken into account.
  writeFileSync(join(workspace.suite('REQ001'), 'REQ001-FT07-hand-written.md'), '# REQ001 特性 7：手写的\n');
  const afterHandWritten = await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'next', '--title', '下一个']);
  assert.match(afterHandWritten.stdout, /^已创建 FT08：/);
});

test('插入：ft create --after gives an inserted feature the next letter after the feature it follows', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  const root = workspace.root;
  const create = (...args) => call(root, ['ft', 'create', '--req', 'REQ001', ...args]);
  assert.equal((await call(root, ['req', 'create', '--slug', 'one', '--title', '一'])).code, 0);
  assert.equal((await create('--slug', 'first', '--title', '第一')).code, 0);
  assert.equal((await create('--slug', 'second', '--title', '第二')).code, 0);
  const a = await create('--slug', 'late', '--title', '补上', '--after', 'FT01');
  assert.equal(a.code, 0, a.stderr);
  assert.match(a.stdout, /^已创建 FT01A：\.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT01A-late\.md\n/);
  const b = await create('--slug', 'more', '--title', '再补', '--after', 'FT01');
  assert.match(b.stdout, /^已创建 FT01B：/);
  // After an inserted feature itself.
  const c = await create('--slug', 'last', '--title', '最后', '--after', 'FT01B');
  assert.match(c.stdout, /^已创建 FT01C：/);
  // A feature document the store does not know yet is taken into account.
  writeFileSync(join(workspace.suite('REQ001'), 'REQ001-FT01D-hand-written.md'), '# REQ001 特性 1D：手写的\n');
  const d = await create('--slug', 'after-hand', '--title', '手写之后', '--after', 'FT01');
  assert.match(d.stdout, /^已创建 FT01E：/);
  // The document of an inserted feature carries the letter in its title and in the codes of its tasks and steps.
  const document = readFileSync(join(workspace.suite('REQ001'), 'REQ001-FT01A-late.md'), 'utf8');
  assert.match(document, /^# REQ001 特性 1A：补上\n/);
  assert.match(document, /^### TASK1A\.1:/m);
  assert.match(document, /\*\*STEP1A\.1\.1\*\*/);
  // A feature that is not inserted still takes the next number.
  const next = await create('--slug', 'third', '--title', '第三');
  assert.match(next.stdout, /^已创建 FT03：/);
  // The inserted features are registered.
  assert.deepEqual(
    workspace
      .items()
      .filter((item) => item.kind === 'ft')
      .map((item) => [item.code, item.seq])
      .sort(),
    [
      ['FT01', 1],
      ['FT01A', 1],
      ['FT01B', 1],
      ['FT01C', 1],
      ['FT01E', 1],
      ['FT02', 2],
      ['FT03', 3],
    ],
  );
  // A feature that does not exist, or a code that is not a feature, is refused and nothing is written.
  const missing = await create('--slug', 'x', '--title', 'x', '--after', 'FT09');
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /there is no feature FT09 in REQ001 to insert after/);
  assert.equal((await create('--slug', 'x', '--title', 'x', '--after', 'TASK1.1')).code, 2);
  assert.equal(existsSync(join(workspace.suite('REQ001'), 'REQ001-FT01F-x.md')), false);
});

test('建文档：a directory that is in the way stops the command, and nothing is written', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  assert.equal((await call(workspace.root, ['req', 'create', '--slug', 'first', '--title', '第一'])).code, 0);
  const before = readFileSync(workspace.paths.ledger, 'utf8');
  mkdirSync(join(workspace.paths.backlogs, 'REQ002'));
  writeFileSync(join(workspace.paths.backlogs, 'REQ002', 'keep.txt'), 'kept');
  const result = await call(workspace.root, ['req', 'create', '--slug', 'second', '--title', '第二']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /REQ002 already exists/);
  assert.deepEqual(readdirSync(join(workspace.paths.backlogs, 'REQ002')), ['keep.txt']);
  assert.equal(workspace.items().length, 1);
  assert.equal(readFileSync(workspace.paths.ledger, 'utf8'), before);
});

test('非法：an illegal slug or a missing title is a usage error and nothing is created', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  for (const slug of ['Demo', 'demo_app', 'a--b', '-demo', 'demo-', '演示']) {
    const result = await call(workspace.root, ['req', 'create', '--slug', slug, '--title', '标题']);
    assert.equal(result.code, 2, slug);
    assert.match(result.stderr, /--slug must be lower-case letters/);
  }
  const noTitle = await call(workspace.root, ['req', 'create', '--slug', 'demo']);
  assert.equal(noTitle.code, 2);
  assert.match(noTitle.stderr, /option --title is required/);
  const multiLine = await call(workspace.root, ['req', 'create', '--slug', 'demo', '--title', '两\n行']);
  assert.equal(multiLine.code, 2);
  const unknownOption = await call(workspace.root, ['req', 'create', '--slug', 'demo', '--title', '标题', '--color', 'red']);
  assert.equal(unknownOption.code, 2);
  assert.match(unknownOption.stderr, /unknown option: --color/);
  const twice = await call(workspace.root, ['req', 'create', '--slug', 'demo', '--slug', 'other', '--title', '标题']);
  assert.equal(twice.code, 2);
  assert.deepEqual(readdirSync(workspace.paths.backlogs), []);
  assert.equal(workspace.items().length, 0);
});

test('ft create stops when the requirement is unknown, reserved or not a requirement', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t);
  const unknown = await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'demo', '--title', '演示']);
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /REQ001 is not registered in the tracking store; run `asdm-backlogs sync` first/);
  await call(workspace.root, ['req', 'reserve', '001', 'alink-entry']);
  const reserved = await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'demo', '--title', '演示']);
  assert.equal(reserved.code, 1);
  assert.match(reserved.stderr, /REQ001 is reserved for "alink-entry" and has no documents yet/);
  const notARequirement = await call(workspace.root, ['ft', 'create', '--req', 'FT01', '--slug', 'demo', '--title', '演示']);
  assert.equal(notARequirement.code, 2);
  assert.match(notARequirement.stderr, /--req takes the code of a requirement/);
  const badNumber = await call(workspace.root, ['req', 'reserve', '000', 'nothing']);
  assert.equal(badNumber.code, 2);
  assert.equal(existsSync(join(workspace.paths.backlogs, 'REQ001')), false);
});

test('the messages of an English workspace are in English', { skip: NEEDS_SQLITE }, async (t) => {
  const workspace = await ready(t, 'en-US');
  const created = await call(workspace.root, ['req', 'create', '--slug', 'demo', '--title', 'A Demo']);
  assert.match(created.stdout, /^Created REQ001: \.asdm\/workspace\/backlogs\/REQ001\n/);
  const feature = await call(workspace.root, ['ft', 'create', '--req', 'REQ001', '--slug', 'first', '--title', 'The First']);
  assert.match(feature.stdout, /^Created FT01: \.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT01-first\.md\nThe progress summary of the Plan is updated by a run of asdm-backlogs sync\.\n$/);
  const reserved = await call(workspace.root, ['req', 'reserve', '2', 'later']);
  assert.equal(reserved.stdout, 'REQ002 is reserved for later.\n');
});
