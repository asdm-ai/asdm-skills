// The sub-status of an entry: the field `substatus` of a document, the tables of the sub-statuses of the vocabulary, the index that states what the document states, the check that reports a sub-status defined nowhere or under another status, and `vocab remove` that refuses a sub-status a document states (REQ000 TASK4J.35, Plan decisions 92 and 93).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { updateDocument } from '../scripts/lib/frontmatter.mjs';
import { call, makeSuite, NEEDS_SQLITE } from './helpers.mjs';

/** The lines of a report of `check` that start with `- `. */
const bullets = (stdout) => stdout.split('\n').filter((line) => line.startsWith('- ')).map((line) => line.slice(2));

/** Writes the frontmatter of the document at `path` with `change` applied to it. */
const edit = (path, change) => writeFileSync(path, updateDocument(readFileSync(path, 'utf8'), change));

test('子状态：a sub-status is defined with vocab add, stated in the document of an entry after its status, and written into the index by sync — and leaves it when the document no longer states it', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // No table of the sub-statuses holds a value: `vocab list` states none of them.
  assert.doesNotMatch((await call(suite.root, ['vocab', 'list'])).stdout, /req\.todo/);
  const added = await call(suite.root, ['vocab', 'add', 'req.todo', 'planning', '--zh', '规划中', '--en', 'Planning']);
  assert.equal(added.code, 0, added.stderr);
  assert.match(added.stdout, /已把 planning 加进取值表 req\.todo/);
  const list = await call(suite.root, ['vocab', 'list']);
  assert.match(list.stdout, /req\.todo：planning（工作区）/);
  // Only the table that holds a value is stated.
  assert.doesNotMatch(list.stdout, /req\.doing/);
  // The document of the requirement states the sub-status right after its status.
  edit(suite.plan, (data) => ({ ...data, substatus: 'planning' }));
  assert.match(readFileSync(suite.plan, 'utf8'), /^status: "todo"\nsubstatus: "planning"$/m);
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  assert.deepEqual(suite.rows('item').filter((row) => row.kind === 'req').map((row) => [row.code, row.status, row.substatus]), [['REQ001', 'todo', 'planning']]);
  // Another sub-status on another entry: the feature is in progress, and its sub-status is one of that status.
  assert.equal((await call(suite.root, ['vocab', 'add', 'ft.doing', 'building', '--zh', '构建中', '--en', 'Building'])).code, 0);
  edit(suite.feature, (data) => ({ ...data, substatus: 'building' }));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  assert.equal(suite.rows('item').find((row) => row.code === 'FT01').substatus, 'building');
  // A sub-status that is not defined is written all the same: the documents are the one source, and `check` reports it.
  edit(suite.task1, (data) => ({ ...data, substatus: 'mystery' }));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  assert.equal(suite.rows('item').find((row) => row.code === 'TASK1.1').substatus, 'mystery');
  // The documents no longer state the sub-statuses: the index does not either.
  for (const path of [suite.plan, suite.feature, suite.task1]) edit(path, ({ substatus, ...data }) => data);
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  assert.deepEqual(suite.rows('item').filter((row) => row.substatus !== null), []);
});

test('子状态：check reports a sub-status that is defined nowhere, one that is defined under another status than the one of its entry, and one that is not a code', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await call(suite.root, ['vocab', 'add', 'req.doing', 'fixing', '--zh', '修复中', '--en', 'Fixing'])).code, 0);
  // Defined nowhere.
  edit(suite.plan, (data) => ({ ...data, substatus: 'planning' }));
  let report = await call(suite.root, ['check']);
  assert.equal(report.code, 1);
  assert.ok(bullets(report.stdout).includes('.asdm/workspace/backlogs/REQ001：REQ001 的子状态 planning 不在取值表里'), report.stdout);
  // Defined under another status of the same kind.
  edit(suite.plan, (data) => ({ ...data, substatus: 'fixing' }));
  report = await call(suite.root, ['check']);
  assert.equal(report.code, 1);
  assert.ok(bullets(report.stdout).includes('.asdm/workspace/backlogs/REQ001：REQ001 的子状态 fixing 定义在「进行中」之下，而条目的状态是「待开始」'), report.stdout);
  // Defined under the status of the entry: no problem.
  assert.equal((await call(suite.root, ['vocab', 'add', 'req.todo', 'planning', '--zh', '规划中', '--en', 'Planning'])).code, 0);
  edit(suite.plan, (data) => ({ ...data, substatus: 'planning' }));
  // Defined under the status of the entry: no problem about the sub-status. The sub-status is an execution field: a Plan whose sub-status was written after its review passed is not reported as changed (Plan decision 93).
  report = await call(suite.root, ['check']);
  assert.equal(report.code, 0, report.stdout);
  assert.ok(bullets(report.stdout).every((line) => !line.includes('子状态') && !line.includes('评审通过后被改动')), report.stdout);
  // Not the code of a sub-status: the data dictionary refuses it.
  edit(suite.plan, (data) => ({ ...data, substatus: 'Planning' }));
  report = await call(suite.root, ['check']);
  assert.ok(bullets(report.stdout).some((line) => line.includes('REQ001 的 frontmatter 里 substatus 不符合数据字典')), report.stdout);
});

test('子状态：vocab remove refuses a sub-status that a document states, naming the entries, and takes it away once no document states it', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await call(suite.root, ['vocab', 'add', 'req.todo', 'planning', '--zh', '规划中', '--en', 'Planning'])).code, 0);
  // Stated on an entry of another kind than the table: it is not what the table is about.
  edit(suite.task1, (data) => ({ ...data, substatus: 'planning' }));
  assert.equal((await call(suite.root, ['vocab', 'remove', 'req.todo', 'planning'])).code, 0);
  assert.equal((await call(suite.root, ['vocab', 'add', 'req.todo', 'planning', '--zh', '规划中', '--en', 'Planning'])).code, 0);
  edit(suite.plan, (data) => ({ ...data, substatus: 'planning' }));
  const refused = await call(suite.root, ['vocab', 'remove', 'req.todo', 'planning']);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /planning 不能从取值表 req\.todo 里去掉：REQ001 正在使用它/);
  assert.match((await call(suite.root, ['vocab', 'list'])).stdout, /req\.todo：planning/);
  edit(suite.plan, ({ substatus, ...data }) => data);
  const removed = await call(suite.root, ['vocab', 'remove', 'req.todo', 'planning']);
  assert.equal(removed.code, 0, removed.stderr);
  assert.match(removed.stdout, /已把 planning 从取值表 req\.todo 里去掉/);
  assert.doesNotMatch((await call(suite.root, ['vocab', 'list'])).stdout, /req\.todo/);
  // A table that is no table at all.
  const unknown = await call(suite.root, ['vocab', 'add', 'req.started', 'planning', '--zh', '规划中', '--en', 'Planning']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /unknown table: req\.started; choose step_category or found_in, or <kind>\.<status> for the sub-statuses of an entry/);
});

test('子状态：status takes the word of a sub-status — under the status the entry has it changes nothing else and is recorded; a status written without a sub-status clears it; a sub-status of another status moves the entry to that status', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  assert.equal((await call(suite.root, ['vocab', 'add', 'req.todo', 'planning', '--zh', '规划中', '--en', 'Planning'])).code, 0);
  assert.equal((await call(suite.root, ['vocab', 'add', 'req.doing', 'fixing', '--zh', '修复中', '--en', 'Fixing'])).code, 0);
  const events = () => suite.rows('event').filter((event) => event.code === 'REQ001' && event.kind === 'status').map((event) => [event.from_status, event.to_status, event.from_substatus, event.to_substatus]);
  // Under the status the entry has: no rule, no work session.
  const set = await call(suite.root, ['status', 'REQ001', '规划中']);
  assert.equal(set.code, 0, set.stderr);
  assert.equal(set.stdout.trim(), 'REQ001：⬜ 待开始 → ⬜ 待开始 · 规划中');
  assert.match(readFileSync(suite.plan, 'utf8'), /^status: "todo"\nsubstatus: "planning"$/m);
  assert.deepEqual([suite.item('REQ001').status, suite.item('REQ001').substatus], ['todo', 'planning']);
  assert.deepEqual(suite.rows('work_log').filter((work) => work.code === 'REQ001'), []);
  assert.deepEqual(events(), [['todo', 'todo', null, 'planning']]);
  // A status written without a sub-status clears the sub-status.
  const cleared = await call(suite.root, ['status', 'REQ001', 'todo']);
  assert.equal(cleared.stdout.trim(), 'REQ001：⬜ 待开始 · 规划中 → ⬜ 待开始');
  assert.doesNotMatch(readFileSync(suite.plan, 'utf8'), /^substatus:/m);
  assert.deepEqual(events().at(-1), ['todo', 'todo', 'planning', null]);
  // A sub-status of another status moves the entry to that status, by the rules of that change; a work session opens.
  const moved = await call(suite.root, ['status', 'REQ001', '修复中']);
  assert.equal(moved.code, 0, moved.stderr);
  assert.equal(moved.stdout.trim(), 'REQ001：⬜ 待开始 → 🔶 进行中 · 修复中');
  assert.deepEqual([suite.item('REQ001').status, suite.item('REQ001').substatus], ['doing', 'fixing']);
  assert.deepEqual(events().at(-1), ['todo', 'doing', null, 'fixing']);
  assert.equal(suite.rows('work_log').filter((work) => work.code === 'REQ001' && work.ended_at === null).length, 1);
  // The code of a sub-status names it as well as its text.
  assert.equal((await call(suite.root, ['status', 'REQ001', 'todo'])).code, 0);
  assert.equal((await call(suite.root, ['status', 'REQ001', 'planning'])).stdout.trim(), 'REQ001：⬜ 待开始 → ⬜ 待开始 · 规划中');
  // A sub-status of another kind of entry names no sub-status of a requirement, and an unknown word is refused before anything changes.
  const unknown = await call(suite.root, ['status', 'REQ001', 'mystery']);
  assert.equal(unknown.code, 2);
  assert.equal(suite.item('REQ001').substatus, 'planning');
});
