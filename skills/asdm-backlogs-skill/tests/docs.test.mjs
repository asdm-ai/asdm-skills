// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Reading a requirement suite on the layout of feature 4G — a frontmatter on every document, a directory per feature, a document per task and per Hotfix entry — on two sample suites: one written in Chinese and one in English.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { classifyFile, documentOf, documentsOf, findSuiteEntry, locate, parseSteps, readRecord, scanSuite, stepLineOf, stepMarkOf, stepStatusIn, stepStatusOfMark } from '../scripts/lib/docs.mjs';

const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));

/** The sample suite written in the language `lang`, as it is in the repository. */
const sample = (lang) => join(FIXTURES, lang === 'zh-CN' ? 'suite-zh' : 'suite-en', 'REQ001');

/** A copy of the sample suite in a temporary directory; `edit(pathParts…, change)` rewrites one of its files — or writes one that is not there yet — with the text `change` returns for the text it had. The copy goes away when the test ends. */
function copy(t, lang = 'zh-CN') {
  // Only the Chinese sample is copied: the texts the tests look for are written in Chinese.
  const dir = join(mkdtempSync(join(tmpdir(), 'asdm-backlogs-docs-')), 'REQ001');
  cpSync(sample(lang), dir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return {
    dir,
    file: (...parts) => join(dir, ...parts),
    edit: (...parts) => {
      const change = parts.pop();
      const file = join(dir, ...parts);
      mkdirSync(dirname(file), { recursive: true });
      // A file that is not there yet starts out empty.
      const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
      writeFileSync(file, change(before));
      return file;
    },
  };
}

const TYPES = [
  ['REQ001-Plan-demo.md', 'plan'],
  ['REQ001-Solution-demo.md', 'solution'],
  ['REQ001-FT01-login.md', 'feature'],
  ['REQ001-FT04D-ui-agent-actions.md', 'feature'],
  ['TASK1.1-build-page.md', 'task'],
  ['TASK4D.5A-late.md', 'task'],
  ['HOTFIX34-narrow-columns.md', 'hotfix-entry'],
  ['review-log.md', 'other'],
  ['hotfix/README.md', 'other'],
  ['TASK1.1.md', 'other'],
  ['HOTFIX0-none.md', 'other'],
  ['backlogs.db', 'other'],
];

test('文件：the name of a file tells its kind and the code it names', () => {
  for (const [name, type] of TYPES) assert.equal(classifyFile(name).type, type, name);
  assert.deepEqual(classifyFile('REQ001-Plan-demo.md'), { type: 'plan', req: 'REQ001', code: null });
  assert.deepEqual(classifyFile('REQ001-FT01-login.md'), { type: 'feature', req: 'REQ001', code: 'FT01' });
  assert.deepEqual(classifyFile('TASK4D.5A-late.md'), { type: 'task', req: null, code: 'TASK4D.5A' });
  assert.deepEqual(classifyFile('HOTFIX34-narrow-columns.md'), { type: 'hotfix-entry', req: null, code: 'HOTFIX34' });
  assert.deepEqual(classifyFile('REQ001-FT2-short.md'), { type: 'other', req: null, code: null });
  assert.deepEqual(classifyFile('TASK4D..5-broken.md'), { type: 'other', req: null, code: null });
});

for (const lang of ['zh-CN', 'en-US']) {
  const zh = lang === 'zh-CN';

  test(`布局（${lang}）：a suite holds its Plan and Solution, a feature per directory with its tasks and steps, and the Hotfix entries under hotfix/`, () => {
    const suite = scanSuite(sample(lang));
    assert.equal(suite.kind, 'req');
    assert.equal(suite.code, 'REQ001');
    assert.equal(suite.path, sample(lang));
    // The title and the status of the requirement are those of its Plan.
    assert.equal(suite.title, zh ? '演示需求' : 'Demo');
    assert.equal(suite.status, 'todo');
    assert.equal(suite.data.kind, 'requirement');
    assert.equal(suite.data.review, 'confirmed');
    assert.equal(suite.files.plan, 'REQ001-Plan-demo.md');
    assert.equal(suite.files.solution, 'REQ001-Solution-demo.md');
    assert.deepEqual(suite.issues, []);
  });

  test(`布局（${lang}）：the feature comes from its directory, its tasks are the documents inside, in the order of their codes`, () => {
    const suite = scanSuite(sample(lang));
    assert.deepEqual(suite.features.map((feature) => feature.code), ['FT01']);
    const [feature] = suite.features;
    assert.equal(feature.path, join(sample(lang), 'FT01', 'REQ001-FT01-login.md'));
    assert.equal(feature.title, zh ? '登录' : 'Login');
    assert.equal(feature.status, 'doing');
    assert.equal(feature.kind, 'ft');
    assert.equal(feature.data.kind, 'feature');
    assert.equal(feature.data.review, 'confirmed');
    assert.equal(feature.data.reviewed_at, '2026-12-18');
    assert.equal(feature.data.verified_at, '2026-12-18');
    assert.equal(feature.data.reviewed_by, 'user');
    assert.equal(feature.data.decision, 'DECISION1');
    assert.equal(feature.data.summary, zh ? '做出登录页，并在开发服务器上核对' : 'Build the login page and verify it on the development server');
    assert.deepEqual(feature.data.deliverables, [{ file: 'FT01/artifacts/TASK1.1/TASK1.1-report.md', summary: zh ? '建页的测试记录' : 'The test record of building the page' }]);
    assert.deepEqual(feature.data.baseline, { repo: 'asdm-account-2026', ref: 'main', commit: '0f825b2' });
    assert.equal(feature.data.branch, 'feat/login');
    assert.deepEqual(feature.data.ports, { board: 5279 });
    assert.equal(feature.data.production, 'none');
    assert.deepEqual(suite.tasks.map((task) => [task.code, task.status, task.steps.length, task.seq]), [
      ['TASK1.1', 'todo', 2, 1],
      ['TASK1.2', 'doing', 2, 2],
    ]);
    assert.equal(suite.steps.length, 4);
  });

  test(`布局（${lang}）：a task is a document of its own, with its feature and its estimate in the frontmatter`, () => {
    const suite = scanSuite(sample(lang));
    const task = suite.tasks[0];
    assert.equal(task.path, join(sample(lang), 'FT01', 'TASK1.1-build-page.md'));
    assert.equal(task.kind, 'task');
    assert.equal(task.title, zh ? '建页' : 'Build the page');
    assert.equal(task.data.kind, 'task');
    assert.equal(task.data.feature, 'FT01');
    assert.equal(task.data.estimate_hours, 4);
    assert.equal(task.feature, 'FT01');
    assert.deepEqual([task.data.review, task.data.reviewed_at, task.data.reviewed_by, task.data.decision], ['confirmed', '2026-12-18', 'user', 'DECISION1']);
    assert.deepEqual(task.issues, []);
  });

  test(`布局（${lang}）：a Hotfix entry is a document under hotfix/, with its verification steps`, () => {
    const suite = scanSuite(sample(lang));
    assert.equal(suite.hotfixes.length, 1);
    const [entry] = suite.hotfixes;
    assert.equal(entry.kind, 'hotfix');
    assert.equal(entry.code, 'HOTFIX1');
    assert.equal(entry.path, join(sample(lang), 'hotfix', 'HOTFIX1-narrow-columns.md'));
    assert.equal(entry.title, zh ? '看板的列太窄' : 'The columns of the board are too narrow');
    assert.equal(entry.status, 'doing');
    assert.equal(entry.data.date, '2026-12-19');
    assert.equal(entry.data.found_in, 'execution');
    assert.equal(entry.data.reported_by, 'agent');
    assert.deepEqual(entry.data.relates_to, ['FT01']);
    assert.deepEqual(entry.steps.map((step) => [step.code, step.status]), [
      ['HOTFIX1.1', 'todo'],
      ['HOTFIX1.2', 'done'],
    ]);
  });

  test(`布局（${lang}）：the sample suite reads without a problem`, () => {
    assert.deepEqual(scanSuite(sample(lang)).issues, []);
  });
}

test('步骤：the checkbox of a step gives its status, the label after its code the category and the title, and the items under it its parts', () => {
  const suite = scanSuite(sample('zh-CN'));
  const [first, second] = suite.tasks[0].steps;
  assert.deepEqual([first.code, first.status, first.category, first.title, first.description, first.seq], ['STEP1.1.1', 'todo', 'build', '建页', '建出登录页。', 1]);
  // The line is the one of the document, the frontmatter included.
  assert.equal(first.line, 19);
  assert.deepEqual(first.parts.verify, [{ label: 'verify', note: null, text: 'ls src/pages/Login.tsx', line: 20, items: null }]);
  assert.deepEqual(first.parts.expect, [{ label: 'expect', note: null, text: '列出 `src/pages/Login.tsx`', line: 21, items: null }]);
  assert.deepEqual(first.parts.record, []);
  assert.deepEqual([first.assertions, first.records], [[], []]);
  assert.deepEqual([second.category, second.title], ['process', '启动']);
});

test('步骤：a label without a title gives the category only, and the text without a label is a title or a description', () => {
  const { steps } = parseSteps('- [x] **STEP1.1.1** (build)：跑测试。\n- [ ] **STEP1.1.2**：没有类别的步骤。\n- [ ] **STEP1.1.3** 没有冒号的标题\n', { owner: 'TASK1.1' });
  assert.deepEqual(steps.map((step) => [step.code, step.status, step.category, step.title, step.description]), [
    ['STEP1.1.1', 'done', 'build', null, '跑测试。'],
    ['STEP1.1.2', 'todo', null, null, '没有类别的步骤。'],
    ['STEP1.1.3', 'todo', null, '没有冒号的标题', null],
  ]);
});

test('步骤：a part takes a note in brackets, a line indented under a part continues it, and a line that is not indented ends the step', () => {
  const body = [
    '- [ ] **STEP1.1.1** (static · 检查)：检查。',
    '  - verify: node --test \\',
    '    tests/one.test.mjs',
    '  - expect: `# pass 3`',
    '  - record（2026-12-19）：全部通过。',
    '  - 另一个子项：不是三个子项之一，接在上一个子项后面。',
    '后面的一行不属于步骤。',
  ].join('\n');
  const { steps } = parseSteps(body, { owner: 'TASK1.1', firstLine: 10 });
  const [step] = steps;
  assert.equal(step.line, 11);
  assert.deepEqual(step.parts.verify.map((part) => part.text), ['node --test \\\ntests/one.test.mjs']);
  // An item under the step that is not one of the three parts continues the part above it.
  assert.deepEqual(step.parts.record, [{ label: 'record', note: '2026-12-19', text: '全部通过。\n- 另一个子项：不是三个子项之一，接在上一个子项后面。', line: 15, items: ['另一个子项：不是三个子项之一，接在上一个子项后面。'] }]);
  assert.deepEqual(step.parts.expect, [{ label: 'expect', note: null, text: '`# pass 3`', line: 14, items: null }]);
});

test('步骤：what stands in fenced code is not a step', () => {
  const body = '```markdown\n- [ ] **STEP9.9.9** (static · 示例)：文档里的示例。\n  - verify: none\n```\n\n- [ ] **STEP1.1.1** (static · 检查)：检查。\n';
  const { steps, issues } = parseSteps(body, { owner: 'TASK1.1' });
  assert.deepEqual(steps.map((step) => step.code), ['STEP1.1.1']);
  assert.deepEqual(issues, []);
});

test('步骤：a step whose code names another task, or a verification step inside the document of a task, is reported and left out', () => {
  const { steps, issues } = parseSteps('- [ ] **STEP1.2.1** (static · 检查)：编号属于别的任务。\n- [ ] **HOTFIX1.1**：Hotfix 的验证步骤。\n- [ ] **STEP1.1.1** (static · 检查)：检查。\n', { owner: 'TASK1.1' });
  assert.deepEqual(steps.map((step) => step.code), ['STEP1.1.1']);
  assert.deepEqual(issues.map((issue) => [issue.type, issue.line, issue.code, issue.task]), [
    ['step-outside-task', 1, 'STEP1.2.1', 'TASK1.1'],
    ['step-outside-task', 2, 'HOTFIX1.1', 'TASK1.1'],
  ]);
  const entry = parseSteps('- [ ] **STEP1.1.1** (static · 检查)：任务的步骤。\n- [ ] **HOTFIX2.1**：别的条目的验证步骤。\n', { owner: 'HOTFIX1', hotfix: true });
  assert.deepEqual(entry.steps, []);
  assert.deepEqual(entry.issues.map((issue) => [issue.type, issue.line, issue.code, issue.hotfix]), [
    ['step-outside-hotfix', 1, 'STEP1.1.1', 'HOTFIX1'],
    ['step-outside-hotfix', 2, 'HOTFIX2.1', 'HOTFIX1'],
  ]);
});

test('步骤：the step of a task states its category and the verification step of a Hotfix entry states none', () => {
  assert.deepEqual(parseSteps('- [ ] **STEP1.1.1**：没有类别。\n', { owner: 'TASK1.1' }).issues.map((issue) => [issue.type, issue.code]), [['step-without-category', 'STEP1.1.1']]);
  assert.deepEqual(parseSteps('- [ ] **HOTFIX1.1** (static · 检查)：带了类别。\n', { owner: 'HOTFIX1', hotfix: true }).issues.map((issue) => [issue.type, issue.code]), [['hotfix-step-with-category', 'HOTFIX1.1']]);
});

test('步骤：the steps of a task that was inserted after another one carry its letter', (t) => {
  const made = copy(t);
  made.edit('FT01', 'TASK1.1A-late.md', () => '---\nschema: 1\nkind: "task"\ncode: "TASK1.1A"\ntitle: "补做"\nstatus: "todo"\nfeature: "FT01"\n---\n\n# TASK1.1A: 补做\n\n- [ ] **STEP1.1A.1** (static · 准备)：准备。\n  - verify: none\n  - expect: none\n');
  const suite = scanSuite(made.dir);
  // The inserted task follows the one it was inserted after and precedes the next one.
  assert.deepEqual(suite.tasks.map((task) => [task.code, task.steps.map((step) => step.code)]), [
    ['TASK1.1', ['STEP1.1.1', 'STEP1.1.2']],
    ['TASK1.1A', ['STEP1.1A.1']],
    ['TASK1.2', ['STEP1.2.1', 'STEP1.2.2']],
  ]);
  assert.equal(suite.tasks[1].data.feature, 'FT01');
  assert.deepEqual(suite.issues, []);
});

test('问题：a document without a frontmatter, or with one that is not written in the subset, is reported with its path', (t) => {
  const made = copy(t);
  const plain = made.edit('FT01', 'TASK1.2-integrate.md', (text) => text.replace(/^---\n[\s\S]*?\n---\n/, ''));
  const broken = made.edit('FT01', 'TASK1.1-build-page.md', (text) => text.replace('status: "todo"', 'status: [todo, doing]'));
  const suite = scanSuite(made.dir);
  const byCode = (a, b) => a[1].localeCompare(b[1]);
  assert.deepEqual(
    suite.issues.map((issue) => [issue.type, issue.code, issue.path === plain]).sort(byCode),
    [
      ['document-unreadable', 'TASK1.1', false],
      ['frontmatter-missing', 'TASK1.2', true],
    ].sort(byCode),
  );
  // The message of the frontmatter names the line of the document the value is on.
  assert.match(suite.issues.find((issue) => issue.type === 'document-unreadable').message, /a list or a mapping in brackets is not supported: write one item on a line \(line 6\)/);
  // The task is still there, by its file name, without a status.
  assert.deepEqual(suite.tasks.map((task) => [task.code, task.status]), [
    ['TASK1.1', undefined],
    ['TASK1.2', undefined],
  ]);
});

test('问题：the frontmatter that names another kind or another code than the place of its document is reported', (t) => {
  const made = copy(t);
  const wrongKind = made.edit('FT01', 'TASK1.1-build-page.md', (text) => text.replace('kind: "task"', 'kind: "feature"'));
  const wrongCode = made.edit('FT01', 'TASK1.2-integrate.md', (text) => text.replace('code: "TASK1.2"', 'code: "TASK1.3"'));
  const overview = made.edit('FT01', 'REQ001-FT01-login.md', (text) => text.replace('code: "FT01"', 'code: "FT02"'));
  const suite = scanSuite(made.dir);
  const rows = (issues) => issues.map((issue) => [issue.type, issue.path, issue.expected, issue.found]).sort();
  assert.deepEqual(
    rows(suite.issues),
    rows([
      { type: 'code-mismatch', path: overview, expected: 'FT01', found: 'FT02' },
      { type: 'kind-mismatch', path: wrongKind, expected: 'task', found: 'feature' },
      { type: 'code-mismatch', path: wrongCode, expected: 'TASK1.2', found: 'TASK1.3' },
    ]),
  );
  // The entries stay where their files are.
  assert.deepEqual(suite.tasks.map((task) => task.code), ['TASK1.1', 'TASK1.2']);
  assert.equal(suite.features[0].code, 'FT01');
});

test('问题：the documents that the earlier layout put at the top of the suite are reported, not read', (t) => {
  const made = copy(t);
  made.edit('REQ001-FT01-login.md', () => '# REQ001 特性 1：登录\n');
  made.edit('REQ001-Hotfix-demo.md', () => '# REQ001 Hotfix 记录\n');
  made.edit('TASK1.3-stray.md', () => '---\nschema: 1\nkind: "task"\ncode: "TASK1.3"\ntitle: "放错了地方"\nstatus: "todo"\nfeature: "FT01"\n---\n\n# TASK1.3: 放错了地方\n');
  const suite = scanSuite(made.dir);
  assert.deepEqual(
    suite.issues.map((issue) => [issue.type, issue.path.slice(made.dir.length + 1), issue.kind ?? null, issue.code ?? null]),
    [
      ['old-layout', 'REQ001-FT01-login.md', 'feature', null],
      ['old-layout', 'REQ001-Hotfix-demo.md', 'hotfix', null],
      ['misplaced-file', 'TASK1.3-stray.md', 'task', 'TASK1.3'],
    ],
  );
  // The feature and its tasks are read from the directory of the feature all the same.
  assert.deepEqual(suite.tasks.map((task) => task.code), ['TASK1.1', 'TASK1.2']);
});

test('问题：a task document that belongs to another feature, and two documents of one task, are reported', (t) => {
  const made = copy(t);
  made.edit('FT01', 'TASK2.1-elsewhere.md', () => '---\nschema: 1\nkind: "task"\ncode: "TASK2.1"\ntitle: "别的特性的任务"\nstatus: "todo"\nfeature: "FT02"\n---\n\n# TASK2.1: 别的特性的任务\n');
  made.edit('FT01', 'TASK1.1-zz-again.md', () => '---\nschema: 1\nkind: "task"\ncode: "TASK1.1"\ntitle: "重复的任务"\nstatus: "todo"\nfeature: "FT01"\n---\n\n# TASK1.1: 重复的任务\n');
  const suite = scanSuite(made.dir);
  assert.deepEqual(
    suite.issues.map((issue) => [issue.type, issue.path.slice(made.dir.length + 1), issue.expected ?? issue.code, issue.found ?? issue.kind]).sort(),
    [
      ['duplicate-file', 'FT01/TASK1.1-zz-again.md', 'TASK1.1', 'task'],
      ['task-of-another-feature', 'FT01/TASK2.1-elsewhere.md', 'FT01', 'FT02'],
    ].sort(),
  );
  assert.deepEqual(suite.tasks.map((task) => task.code), ['TASK1.1', 'TASK1.2', 'TASK2.1']);
});

test('问题：two documents of one Hotfix entry are reported and the first one is read', (t) => {
  const made = copy(t);
  made.edit('hotfix', 'HOTFIX1-zz-again.md', () => '---\nschema: 1\nkind: "hotfix"\ncode: "HOTFIX1"\ntitle: "重复的条目"\nstatus: "todo"\nrelates_to: []\ndate: "2026-12-19"\nfound_in: "review"\nreported_by: "user"\n---\n\n# HOTFIX1：重复的条目\n');
  const suite = scanSuite(made.dir);
  assert.deepEqual(suite.issues.map((issue) => [issue.type, issue.path.slice(made.dir.length + 1), issue.code]), [['duplicate-file', 'hotfix/HOTFIX1-zz-again.md', 'HOTFIX1']]);
  assert.deepEqual(suite.hotfixes.map((entry) => entry.title), ['看板的列太窄']);
});

test('问题：the files and directories no convention of the layout covers are listed, not read; a Markdown document among them is reported', (t) => {
  const made = copy(t);
  made.edit('notes', 'x.txt', () => 'x\n');
  made.edit('hotfix', 'notes.txt', () => 'notes\n');
  const suite = scanSuite(made.dir);
  assert.deepEqual(suite.files.other, ['hotfix/notes.txt', 'notes/']);
  // `assets/` and `artifacts/` hold files that are not documents.
  made.edit('assets', 'images', 'logo.png', () => 'png\n');
  made.edit('artifacts', 'runtime', 'big.log', () => 'log\n');
  assert.deepEqual(scanSuite(made.dir).files.other, ['hotfix/notes.txt', 'notes/']);
  // A Markdown document there without a frontmatter is reported by its path.
  const plain = made.edit('review-log.md', () => '# 评审记录\n');
  const readme = made.edit('hotfix', 'README.md', () => '# Hotfix 记录的说明\n');
  const without = scanSuite(made.dir);
  assert.deepEqual(without.files.other, ['hotfix/notes.txt', 'notes/']);
  assert.deepEqual(without.issues.map((issue) => [issue.type, issue.path]).sort(), [['document-without-frontmatter', plain], ['document-without-frontmatter', readme]].sort());
});

test('问题：a suite directory that is not named by a requirement code is reported', (t) => {
  const made = copy(t);
  const dir = join(made.dir, '..', 'not-a-requirement');
  cpSync(made.dir, dir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const suite = scanSuite(dir);
  assert.equal(suite.code, null);
  assert.deepEqual(suite.issues.map((issue) => issue.type), ['directory-is-not-a-requirement']);
  // Its documents are read all the same.
  assert.deepEqual(suite.tasks.map((task) => task.code), ['TASK1.1', 'TASK1.2']);
});

test('问题：a directory that cannot be read is reported', () => {
  const suite = scanSuite(join(FIXTURES, 'suite-zh', 'REQ009'));
  assert.deepEqual(suite.issues.map((issue) => issue.type), ['directory-unreadable']);
});

test('定位：a feature, a task, a step and a Hotfix entry are located by the path of their own document', () => {
  const suite = scanSuite(sample('zh-CN'));
  const base = sample('zh-CN');
  assert.deepEqual(locate(suite.features[0]), { code: 'FT01', path: join(base, 'FT01', 'REQ001-FT01-login.md') });
  assert.deepEqual(locate(suite.tasks[0]), { code: 'TASK1.1', path: join(base, 'FT01', 'TASK1.1-build-page.md') });
  // A step lies in the document of its task.
  assert.deepEqual(locate(suite.steps[0]), { code: 'STEP1.1.1', path: join(base, 'FT01', 'TASK1.1-build-page.md') });
  assert.deepEqual(locate(suite.hotfixes[0]), { code: 'HOTFIX1', path: join(base, 'hotfix', 'HOTFIX1-narrow-columns.md') });
  assert.deepEqual(locate(findSuiteEntry(suite, 'HOTFIX1.1')), { code: 'HOTFIX1.1', path: join(base, 'hotfix', 'HOTFIX1-narrow-columns.md') });
  assert.throws(() => locate({ code: 'TASK1.1' }), /code and a path/);
});

test('定位：the entry a code names is found in the suite, and a requirement is located by its directory', () => {
  const suite = scanSuite(sample('zh-CN'));
  assert.equal(findSuiteEntry(suite, 'REQ001'), suite);
  assert.equal(findSuiteEntry(suite, 'FT01'), suite.features[0]);
  assert.equal(findSuiteEntry(suite, 'TASK1.2'), suite.tasks[1]);
  assert.equal(findSuiteEntry(suite, 'STEP1.2.2'), suite.tasks[1].steps[1]);
  assert.equal(findSuiteEntry(suite, 'HOTFIX1'), suite.hotfixes[0]);
  assert.equal(findSuiteEntry(suite, 'HOTFIX1.2').status, 'done');
  assert.equal(findSuiteEntry(suite, 'TASK9.9'), undefined);
  assert.equal(findSuiteEntry(suite, 'STEP1.1.3'), undefined);
  assert.equal(findSuiteEntry(undefined, 'REQ001'), undefined);
  assert.deepEqual(locate(suite), { code: 'REQ001', path: sample('zh-CN') });
});

test('换行：documents with CRLF line endings are read the same way', (t) => {
  const made = copy(t);
  for (const file of ['REQ001-Plan-demo.md', join('FT01', 'TASK1.1-build-page.md')]) made.edit(...file.split('/'), (text) => text.replace(/\n/g, '\r\n'));
  const suite = scanSuite(made.dir);
  const expected = scanSuite(sample('zh-CN'));
  assert.equal(suite.title, expected.title);
  assert.deepEqual(suite.tasks[0].steps.map((step) => [step.code, step.category, step.parts.verify[0].text]), expected.tasks[0].steps.map((step) => [step.code, step.category, step.parts.verify[0].text]));
  assert.deepEqual(suite.issues, []);
});

test('定位：the document of an entry is named for its code — the overview of a feature, the document of a task, the document of the task of a step, the document of a Hotfix entry', () => {
  const suite = scanSuite(sample('zh-CN'));
  const base = sample('zh-CN');
  // A requirement is located by its directory.
  assert.equal(documentOf(suite, 'REQ001'), suite.path);
  assert.equal(documentOf(suite, 'FT01'), join(base, 'FT01', 'REQ001-FT01-login.md'));
  assert.equal(documentOf(suite, 'TASK1.2'), join(base, 'FT01', 'TASK1.2-integrate.md'));
  assert.equal(documentOf(suite, 'STEP1.2.1'), join(base, 'FT01', 'TASK1.2-integrate.md'));
  assert.equal(documentOf(suite, 'HOTFIX1'), join(base, 'hotfix', 'HOTFIX1-narrow-columns.md'));
  assert.equal(documentOf(suite, 'HOTFIX1.2'), join(base, 'hotfix', 'HOTFIX1-narrow-columns.md'));
  assert.equal(documentOf(suite, 'TASK9.9'), null);
});

test('文档：every Markdown document that is not an entry is a document that carries the code of the requirement or of the entry it belongs to', (t) => {
  for (const lang of ['zh-CN', 'en-US']) {
    const suite = scanSuite(sample(lang));
    const base = sample(lang);
    // At the top of the suite, under a feature, under its `artifacts/`, and under `decisions/`.
    assert.deepEqual(
      suite.documents.map((document) => [document.path.slice(base.length + 1), document.kind, document.code, document.type, document.title]),
      [
        ['FT01/artifacts/TASK1.1/TASK1.1-report.md', 'document', 'TASK1.1', 'record', lang === 'zh-CN' ? 'TASK1.1 测试记录' : 'The test record of TASK1.1'],
        ['REQ001-reference.md', 'document', 'REQ001', 'reference', lang === 'zh-CN' ? '参考资料' : 'Reference'],
        ['decisions/DECISION1-confirm-sample.md', 'document', 'REQ001', 'decision', lang === 'zh-CN' ? '决策 1：确认样例' : 'Decision 1: the sample is confirmed'],
      ],
    );
    assert.deepEqual(suite.issues, []);
    // The documents of an entry are found by its code; a document's data is its frontmatter.
    assert.deepEqual(documentsOf(suite, 'TASK1.1').map((document) => document.type), ['record']);
    assert.equal(documentsOf(suite, 'REQ001').length, 2);
    assert.equal(documentsOf(suite, 'TASK1.2').length, 0);
    assert.equal(documentsOf(suite, 'HOTFIX1').length, 0);
    assert.equal(documentsOf(undefined, 'REQ001').length, 0);
  }
  const decision = scanSuite(sample('zh-CN')).documents.find((document) => document.type === 'decision').data;
  assert.deepEqual([decision.ruled_by, decision.quote, decision.ruled_at, decision.decides, decision.proposal, decision.approves], ['user', '确认样例', '2026-12-18', '特性 1 的计划内容评审通过，可以执行', 'REQ001-Solution-demo.md', [
    { file: 'FT01/REQ001-FT01-login.md', commit: '0f825b2' },
    { file: 'FT01/TASK1.1-build-page.md', commit: '0f825b2' },
    { file: 'FT01/TASK1.2-integrate.md', commit: '0f825b2' },
  ]]);
});

test('文档：documents are read below one another under assets/, artifacts/ and the artifacts of a Hotfix entry, by their paths', (t) => {
  const made = copy(t);
  const frontmatter = (code, type, title) => `---\nschema: 1\nkind: "document"\ncode: "${code}"\ntitle: "${title}"\ntype: "${type}"\n---\n\n# ${title}\n`;
  made.edit('assets', 'docs', 'guide.md', () => frontmatter('REQ001', 'reference', '指南'));
  made.edit('artifacts', 'runtime', 'README.md', () => frontmatter('REQ001', 'record', '运行记录'));
  made.edit('hotfix', 'artifacts', 'HOTFIX1', 'HOTFIX1-shots.md', () => frontmatter('HOTFIX1', 'screenshots', '截图集'));
  made.edit('FT01', 'artifacts', 'TASK1.2', 'TASK1.2-notes.md', () => frontmatter('TASK1.2', 'record', '联调记录'));
  // A file that is not Markdown stays where the conventions put it.
  made.edit('FT01', 'artifacts', 'TASK1.2', 'shot.png', () => 'png\n');
  made.edit('assets', 'images', 'logo.png', () => 'png\n');
  const suite = scanSuite(made.dir);
  assert.deepEqual(suite.documents.map((document) => [document.path.slice(made.dir.length + 1), document.code]), [
    ['FT01/artifacts/TASK1.1/TASK1.1-report.md', 'TASK1.1'],
    ['FT01/artifacts/TASK1.2/TASK1.2-notes.md', 'TASK1.2'],
    ['REQ001-reference.md', 'REQ001'],
    ['artifacts/runtime/README.md', 'REQ001'],
    ['assets/docs/guide.md', 'REQ001'],
    ['decisions/DECISION1-confirm-sample.md', 'REQ001'],
    ['hotfix/artifacts/HOTFIX1/HOTFIX1-shots.md', 'HOTFIX1'],
  ]);
  assert.deepEqual(suite.issues, []);
  assert.deepEqual(suite.files.other, []);
});

test('文档：a document whose kind, code or type is not what its place calls for is reported as document-kind', (t) => {
  const made = copy(t);
  const asTask = made.edit('REQ001-reference.md', (text) => text.replace('kind: "document"', 'kind: "task"'));
  const noCode = made.edit('review-log.md', () => '---\nschema: 1\nkind: "document"\ntitle: "评审记录"\ntype: "review-log"\n---\n\n# 评审记录\n');
  const strayCode = made.edit('FT01', 'notes.md', () => '---\nschema: 1\nkind: "document"\ncode: "STEP1.1.1"\ntitle: "笔记"\n---\n\n# 笔记\n');
  const notDecision = made.edit('decisions', 'DECISION2-not-a-decision.md', () => '---\nschema: 1\nkind: "document"\ncode: "REQ001"\ntitle: "不是决策"\ntype: "reference"\n---\n\n# 不是决策\n');
  const unreadable = made.edit('hotfix', 'README.md', () => '---\nschema: 1\nkind: [document, task]\n---\n\n# 说明\n');
  const suite = scanSuite(made.dir);
  assert.deepEqual(
    suite.issues.map((issue) => [issue.type, issue.path.slice(made.dir.length + 1), issue.expected ?? null, issue.found ?? null]).sort(),
    [
      ['document-kind', asTask.slice(made.dir.length + 1), 'document', 'task'],
      ['document-kind', noCode.slice(made.dir.length + 1), 'the code of the requirement or of an entry', null],
      ['document-kind', strayCode.slice(made.dir.length + 1), 'the code of the requirement or of an entry', 'STEP1.1.1'],
      ['document-kind', notDecision.slice(made.dir.length + 1), 'decision', 'reference'],
      ['document-unreadable', unreadable.slice(made.dir.length + 1), null, null],
    ].sort(),
  );
  // A document is still listed, with what its frontmatter states.
  assert.equal(suite.documents.find((document) => document.path === asTask).code, 'REQ001');
  // The documents that are right are read all the same.
  assert.equal(documentsOf(suite, 'TASK1.1').length, 1);
});

test('文档：a document of another requirement is reported, and a decisions directory holds documents only', (t) => {
  const made = copy(t);
  made.edit('REQ001-reference.md', (text) => text.replace('code: "REQ001"', 'code: "REQ002"'));
  // `REQ002` is the code of a requirement: the document is read, and whether that requirement exists is for `check` to say.
  assert.deepEqual(scanSuite(made.dir).issues, []);
  made.edit('decisions', 'notes.txt', () => 'x\n');
  assert.deepEqual(scanSuite(made.dir).files.other, ['decisions/notes.txt']);
});

test('步骤：the parts of a step are written with the label on a line of its own and the content below it — lists, folded text and code blocks', () => {
  const body = [
    '- [ ] **STEP1.2.1** (static · 检查)：检查页面上的文字。',
    '  - verify:',
    '      ```sh',
    "      grep -c '登录' src/pages/Login.tsx",
    '      ```',
    '  - expect:',
    '      - 不少于 `1`',
    '      - 没有报错',
    '  - assert:',
    '      - test -f src/pages/Login.tsx',
    "      - grep -c '登录' src/pages/Login.tsx | grep -q -E '^[1-9][0-9]*$'",
    '  - record:',
    '      - 2026-12-25 10:30+08:00 · agent · 通过 · 按上面的命令执行，输出 `1`',
    '      - 2026-12-25 11:05+08:00 · agent · 重跑 · 结果相同',
    '      - 这一行不是日志的格式，保留为文字。',
    '  - verify（第二次）:',
    '      cd "$TB/ws" \\',
    '        && ab sync',
    '',
    '后面的一行不属于步骤。',
  ].join('\n');
  const { steps, issues } = parseSteps(body, { owner: 'TASK1.2', firstLine: 10 });
  assert.deepEqual(issues, []);
  const [step] = steps;
  // A block of code in a part is its content: the fences are not part of the text, and the indentation the lines have in common is taken off.
  assert.deepEqual(step.parts.verify, [
    { label: 'verify', note: null, text: "grep -c '登录' src/pages/Login.tsx", line: 12, items: null },
    { label: 'verify', note: '第二次', text: 'cd "$TB/ws" \\\n  && ab sync', line: 26, items: null },
  ]);
  assert.deepEqual(step.parts.expect, [{ label: 'expect', note: null, text: '- 不少于 `1`\n- 没有报错', line: 16, items: ['不少于 `1`', '没有报错'] }]);
  // The assertions are the lines of the parts labelled `assert`, in their order.
  assert.deepEqual(step.assertions, ['test -f src/pages/Login.tsx', "grep -c '登录' src/pages/Login.tsx | grep -q -E '^[1-9][0-9]*$'"]);
  assert.equal(step.parts.assert.length, 1);
  // The records: every item of the parts labelled `record`, read as a line of a log when it has that form and kept as text otherwise.
  assert.deepEqual(step.records.map((record) => [record.operator ?? null, record.conclusion ?? null, record.text ?? record.raw]), [
    ['agent', '通过', '按上面的命令执行，输出 `1`'],
    ['agent', '重跑', '结果相同'],
    [null, null, '这一行不是日志的格式，保留为文字。'],
  ]);
});

test('步骤：a fenced block outside every part is not read, and one inside a part is — even when it holds what looks like a step or a part', () => {
  const body = [
    '```markdown',
    '- [ ] **STEP9.9.9** (static · 示例)：文档里的示例。',
    '  - verify: none',
    '```',
    '',
    '- [ ] **STEP1.1.1** (static · 检查)：检查。',
    '  - verify:',
    '      ```sh',
    '      echo "- [ ] **STEP8.8.8** (static · 不是步骤)"',
    '      - expect: 不是子项',
    '      ```',
    '  - expect: `ok`',
    '',
    '```',
    '- [ ] **STEP7.7.7** (static · 也不是步骤)：代码块在子项之外。',
    '```',
  ].join('\n');
  const { steps, issues } = parseSteps(body, { owner: 'TASK1.1' });
  assert.deepEqual(issues, []);
  assert.deepEqual(steps.map((step) => step.code), ['STEP1.1.1']);
  assert.deepEqual(steps[0].parts.verify.map((part) => part.text), ['echo "- [ ] **STEP8.8.8** (static · 不是步骤)"\n- expect: 不是子项']);
  assert.deepEqual(steps[0].parts.expect.map((part) => part.text), ['`ok`']);
});

test('步骤：a record that has the form of a line of a log is read into its time, operator, conclusion and text; one captured by the tool also into its assertions, evidence and commit', () => {
  assert.deepEqual(readRecord('2026-12-25 10:30+08:00 · agent · 通过 · 按上面的命令执行'), { raw: '2026-12-25 10:30+08:00 · agent · 通过 · 按上面的命令执行', time: '2026-12-25 10:30+08:00', operator: 'agent', conclusion: '通过', text: '按上面的命令执行' });
  assert.deepEqual(readRecord('  2026-12-25T10:30:00Z · user · 确认 · 可以合并  '), { raw: '2026-12-25T10:30:00Z · user · 确认 · 可以合并', time: '2026-12-25T10:30:00Z', operator: 'user', conclusion: '确认', text: '可以合并' });
  // The separator and the content can hold a middle dot of their own; a conclusion can be empty.
  assert.deepEqual(readRecord('2026-12-25 02:30:00.500+00:00 · agent · · 只有内容'), { raw: '2026-12-25 02:30:00.500+00:00 · agent · · 只有内容', time: '2026-12-25 02:30:00.500+00:00', operator: 'agent', conclusion: '', text: '只有内容' });
  // What the tool captured: the assertions, the file of the evidence, the commit and whether the working tree was clean.
  assert.deepEqual(readRecord('2026-12-25 11:20+08:00 · tool · 未通过 · 断言 1/3；证据 TASK1.2-verify-STEP1.2.1-20261225-1120.log；提交 0f825b2；工作区 有未提交的改动'), {
    raw: '2026-12-25 11:20+08:00 · tool · 未通过 · 断言 1/3；证据 TASK1.2-verify-STEP1.2.1-20261225-1120.log；提交 0f825b2；工作区 有未提交的改动',
    time: '2026-12-25 11:20+08:00',
    operator: 'tool',
    conclusion: '未通过',
    text: '断言 1/3；证据 TASK1.2-verify-STEP1.2.1-20261225-1120.log；提交 0f825b2；工作区 有未提交的改动',
    passed: 1,
    total: 3,
    evidence: 'TASK1.2-verify-STEP1.2.1-20261225-1120.log',
    commit: '0f825b2',
    clean: false,
  });
  // A record of the tool without assertions states their number as none out of none.
  const unasserted = readRecord('2026-12-25 11:20+08:00 · tool · 未断言 · 断言 0/0；证据 TASK1.1-verify-STEP1.1.1-20261225-1120.log；提交 0f825b2；工作区 干净');
  assert.deepEqual([unasserted.conclusion, unasserted.passed, unasserted.total, unasserted.evidence], ['未断言', 0, 0, 'TASK1.1-verify-STEP1.1.1-20261225-1120.log']);
  // A management area that is no Git repository gives the record no commit: the tool writes `none`, and the record is read as one the tool captured all the same.
  const uncommitted = readRecord('2026-12-26 10:05+08:00 · tool · 通过 · 断言 1/1；证据 TASK1.2-verify-STEP1.2.1-20261226-1005.txt；提交 none；工作区 干净');
  assert.deepEqual([uncommitted.evidence, uncommitted.commit, uncommitted.clean], ['TASK1.2-verify-STEP1.2.1-20261226-1005.txt', 'none', true]);
  // A line of any other form is kept as it is: a day without a time, a time without its zone, an operator that is not known, no middle dots.
  for (const raw of ['2026-12-25 · agent · 通过 · 只有日期', '2026-12-25 10:30 · agent · 通过 · 没有时区', '2026-12-25 10:30+08:00 · robot · 通过 · 操作者不认识', '全部通过。', '2026-12-25 10:30+08:00 · agent · 通过']) assert.deepEqual(readRecord(raw), { raw }, raw);
  assert.deepEqual(readRecord(''), { raw: '' });
});

test('步骤：the first step of the second task of the sample is written in the block form and the second in the form on one line', () => {
  const suite = scanSuite(sample('zh-CN'));
  const [block, line] = suite.tasks[1].steps;
  assert.deepEqual([block.code, block.status, block.category, block.title, block.description], ['STEP1.2.1', 'todo', 'static', '检查', '检查页面上的文字。']);
  assert.equal(block.parts.verify[0].text, "grep -c '登录' src/pages/Login.tsx");
  assert.deepEqual(block.parts.expect[0].items, ['不少于 `1`']);
  assert.equal(block.assertions.length, 2);
  assert.deepEqual(block.records.map((record) => record.operator), ['agent', 'agent', 'tool']);
  assert.deepEqual([block.records[2].passed, block.records[2].total, block.records[2].evidence, block.records[2].commit, block.records[2].clean], [2, 2, 'TASK1.2-verify-STEP1.2.1-20261225-1120.log', '0f825b2', true]);
  assert.deepEqual(line.parts.verify, [{ label: 'verify', note: null, text: 'playwright-cli screenshot --filename TASK1.2-shot.png', line: 34, items: null }]);
  assert.deepEqual([line.assertions, line.records], [[], []]);
});

test('步骤：the character in the brackets states the status of a step — not started, in progress, done, blocked or cancelled — for the steps of a task and the verification steps of a Hotfix entry alike', () => {
  const line = (mark, code) => `- [${mark}] **${code}** (static · 检查)：检查。\n`;
  const marks = [' ', '>', 'x', 'X', '!', '-'];
  const statuses = ['todo', 'doing', 'done', 'done', 'blocked', 'cancelled'];
  assert.deepEqual(parseSteps(marks.map((mark, index) => line(mark, `STEP1.1.${index + 1}`)).join(''), { owner: 'TASK1.1' }).steps.map((step) => step.status), statuses);
  assert.deepEqual(parseSteps(marks.slice(0, 5).map((mark, index) => line(mark, `HOTFIX1.${index + 1}`)).join(''), { owner: 'HOTFIX1', hotfix: true }).steps.map((step) => step.status), ['todo', 'doing', 'done', 'done', 'blocked']);
  assert.equal(stepStatusOfMark('*'), undefined);
  assert.deepEqual(statuses.slice(0, 1).concat(statuses.slice(1, 2)).concat(statuses.slice(2, 3)).concat(statuses.slice(4)), ['todo', 'doing', 'done', 'blocked', 'cancelled'].map((status) => status));
  assert.deepEqual(['todo', 'doing', 'done', 'blocked', 'cancelled'].map((status) => stepMarkOf(status)), [' ', '>', 'x', '!', '-']);
  // The line of a step is found whatever its brackets state, and the status is read from them.
  const body = '- [ ] **STEP1.1.2**：别的步骤。\n- [>] **STEP1.1.1**：进行中的步骤。\n';
  assert.equal(stepStatusIn(body, 'STEP1.1.1'), 'doing');
  assert.equal(stepStatusIn(body, 'STEP1.1.2'), 'todo');
  assert.equal(stepStatusIn(body, 'STEP1.1.3'), null);
  assert.deepEqual(stepLineOf('STEP1.1.1').exec(body).slice(1), ['- [', '>', '] **STEP1.1.1**']);
});
