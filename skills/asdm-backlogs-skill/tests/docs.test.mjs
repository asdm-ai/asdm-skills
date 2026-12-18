// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { classifyFile, findSuiteEntry, locate, parseFeatureDoc, parseHotfixRecord, parseStatusLine, scanSuite } from '../scripts/lib/docs.mjs';

const PLAN = '# REQ001 Plan：演示需求——计划\n\n> **状态：⏳ 待开始**\n\n## 进度概要\n\n| 特性 | 任务 | 状态 |\n|---|---|---|\n| **[FT01](./REQ001-FT01-first.md)** | **第一特性** | ✅ 已完成 |\n| | TASK1.1: 先做 | ✅ 已完成 |\n';

const SOLUTION = '# REQ001 Solution：演示需求——总体方案\n\n> **状态：⏳ 待开始**\n';

const FIRST = `# REQ001 特性 1：第一特性

> **状态：✅ 已完成（2026-12-18）**

> **前置依赖**：无。

### TASK1.1: 先做

**状态：✅ 已完成**

- [x] **STEP1.1.1**（静态·准备）：做准备工作。
  - 实测记录（2026-12-18）：全部通过。
- [x] **STEP1.1.2**（编译门槛·测试）：跑测试。

### TASK1.2: 后做

**状态：🔶 执行中**

- [ ] **STEP1.2.1**（静态·收尾）：收尾。
- [x] **STEP1.2.2**（界面·断言）：看板。

### TASK1.3: 没有状态行的任务

- [ ] **STEP1.3.1**（静态·检查）：检查。

#### 改动详情

- [ ] A checkbox without a code is not a step.
`;

const SECOND = `# REQ001 特性 2：第二特性

> **状态：⬜ 待开始**

### TASK2.1: 唯一的任务

**状态：⬜ 待执行**

- [ ] **STEP2.1.1**（静态·某步）：某步。
`;

const DRAFT = `# REQ001 草案：以后再说

### TASK1.1: 草案里的任务

**状态：⬜ 待执行**

- [ ] **STEP1.1.1**（静态·某步）：草案里的步骤。
`;

const HOTFIX = `# REQ001 Hotfix 记录

> 本需求套件里的特性合入之后发现的缺陷与调整。

## 条目模板

\`\`\`markdown
## HOTFIX<n>：<标题>（YYYY-MM-DD 立档 · <状态>）

**日期**：YYYY-MM-DD　**发现环节**：<发现它的地方>　**状态**：待排查

### 问题
\`\`\`

## 当前条目

## HOTFIX1：看板的列太窄（2026-12-19 立档 · 修复中）

**日期**：2026-12-19　**发现环节**：看板的计划视图　**状态**：🔶 修复中

### 问题

列太窄。

### 验证

- [ ] **HOTFIX1.1**（界面·计划视图）：打开看板 → 每一列不窄于 260 像素。
- [x] **HOTFIX1.2**（静态·样式）：样式文件里有列宽。

## HOTFIX2：列表命令不显示计划（2026-12-19 立档 · 待排查）

**日期**：2026-12-19　**发现环节**：list 命令　**状态**：待排查

### 问题

### 根因

### 修复

### 影响范围

### 验证

- [ ] **HOTFIX2.1**（静态·检查）：检查。

### 与特性的关系

与特性 3 的 \`list\` 有关。
`;

const FILES = {
  'REQ001-Plan-demo.md': PLAN,
  'REQ001-Solution-demo.md': SOLUTION,
  'REQ001-FT01-first.md': FIRST,
  'REQ001-FT02-second.md': SECOND,
  'REQ001-Draft-later.md': DRAFT,
  'review-log.md': '# 评审记录\n',
};

function writeSuite(files = FILES) {
  const root = mkdtempSync(join(tmpdir(), 'asdm-backlogs-docs-'));
  const dir = join(root, 'REQ001');
  mkdirSync(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

function remove(dir) {
  rmSync(dir, { recursive: true, force: true });
}

test('文件：the names of the files of a suite are classified', () => {
  assert.deepEqual(classifyFile('REQ001-Plan-demo.md'), { type: 'plan', req: 'REQ001', code: null });
  assert.deepEqual(classifyFile('REQ001-Solution-demo.md'), { type: 'solution', req: 'REQ001', code: null });
  assert.deepEqual(classifyFile('REQ001-FT02-backlogs-model.md'), { type: 'feature', req: 'REQ001', code: 'FT02' });
  assert.deepEqual(classifyFile('REQ001-Draft-later.md'), { type: 'draft', req: 'REQ001', code: null });
  for (const name of ['review-log.md', 'REQ001-FT2-short.md', 'REQ001-plan-lower.md', 'REQ01-Plan-two-digits.md', 'backlogs.db']) {
    assert.deepEqual(classifyFile(name), { type: 'other', req: null, code: null }, name);
  }
});

test('文件：a suite directory holds one requirement and two feature documents, and a Draft is not one', () => {
  const dir = writeSuite();
  try {
    const suite = scanSuite(dir);
    assert.equal(suite.kind, 'req');
    assert.equal(suite.code, 'REQ001');
    assert.equal(suite.title, '演示需求——总体方案');
    assert.deepEqual(suite.features.map((feature) => feature.code), ['FT01', 'FT02']);
    assert.equal(suite.tasks.length, 4);
    assert.equal(suite.steps.length, 6);
    assert.equal(suite.files.plan, 'REQ001-Plan-demo.md');
    assert.equal(suite.files.solution, 'REQ001-Solution-demo.md');
    assert.deepEqual(suite.files.features, ['REQ001-FT01-first.md', 'REQ001-FT02-second.md']);
    assert.deepEqual(suite.files.drafts, ['REQ001-Draft-later.md']);
    assert.deepEqual(suite.files.other, ['review-log.md']);
    assert.deepEqual(suite.issues, []);
  } finally {
    remove(dir);
  }
});

test('文件：the documents are listed in the order of their numbers, and a duplicate number is reported', () => {
  const dir = writeSuite({
    'REQ001-FT10-tenth.md': SECOND.replace(/特性 2/g, '特性 10').replace(/TASK2\.1/g, 'TASK10.1').replace(/STEP2\.1\.1/g, 'STEP10.1.1'),
    'REQ001-FT02-second.md': SECOND,
    'REQ001-FT02-again.md': SECOND,
  });
  try {
    const suite = scanSuite(dir);
    assert.deepEqual(suite.features.map((feature) => feature.code), ['FT02', 'FT02', 'FT10']);
    assert.deepEqual(suite.issues.map((issue) => issue.type), ['duplicate-feature']);
  } finally {
    remove(dir);
  }
});

test('插入：a feature with a letter after its number is read like any feature and sorts after the one it follows', () => {
  const LATE = `# REQ001 特性 2A：后插入的特性

> **状态：⏳ 待开始**

### TASK2A.1: 补做

**状态：⬜ 待开始**

- [ ] **STEP2A.1.1**（静态·准备）：准备。
`;
  const THIRD = SECOND.replace(/特性 2/g, '特性 3').replace(/TASK2\.1/g, 'TASK3.1').replace(/STEP2\.1\.1/g, 'STEP3.1.1');
  const dir = writeSuite({ ...FILES, 'REQ001-FT03-third.md': THIRD, 'REQ001-FT02A-late.md': LATE });
  try {
    assert.deepEqual(classifyFile('REQ001-FT02A-late.md'), { type: 'feature', req: 'REQ001', code: 'FT02A' });
    assert.deepEqual(classifyFile('REQ001-FT2A-short.md'), { type: 'other', req: null, code: null });
    assert.deepEqual(classifyFile('REQ001-FT02AA-two.md'), { type: 'other', req: null, code: null });
    const suite = scanSuite(dir);
    assert.deepEqual(suite.features.map((feature) => feature.code), ['FT01', 'FT02', 'FT02A', 'FT03']);
    assert.deepEqual(suite.features[2].tasks.map((task) => [task.code, task.steps.map((step) => step.code)]), [['TASK2A.1', ['STEP2A.1.1']]]);
    assert.deepEqual(suite.issues, []);
    assert.equal(findSuiteEntry(suite, 'STEP2A.1.1').title, '准备');
    assert.equal(findSuiteEntry(suite, 'TASK2A.1').status, 'todo');
  } finally {
    remove(dir);
  }
});

test('the title and the status line of a task are read', () => {
  const doc = parseFeatureDoc(FIRST, { code: 'FT01' });
  assert.equal(doc.title, '第一特性');
  assert.deepEqual(doc.tasks.map((task) => [task.code, task.title, task.status, task.statusLine, task.line]), [
    ['TASK1.1', '先做', 'done', 9, 7],
    ['TASK1.2', '后做', 'doing', 17, 15],
    ['TASK1.3', '没有状态行的任务', 'todo', null, 22],
  ]);
  assert.deepEqual(doc.issues, []);
});

test('the checkbox of a step gives its status, label and line', () => {
  const [first, second, third] = parseFeatureDoc(FIRST).tasks;
  assert.deepEqual(first.steps.map((step) => [step.code, step.status, step.line, step.category, step.title, step.description]), [
    ['STEP1.1.1', 'done', 11, '静态', '准备', '做准备工作。'],
    ['STEP1.1.2', 'done', 13, '编译门槛', '测试', '跑测试。'],
  ]);
  assert.deepEqual(second.steps.map((step) => [step.code, step.status]), [
    ['STEP1.2.1', 'todo'],
    ['STEP1.2.2', 'done'],
  ]);
  assert.equal(third.steps.length, 1);
});

test('a task without a status line is treated as not started', () => {
  const third = parseFeatureDoc(FIRST).tasks[2];
  assert.equal(third.status, 'todo');
  assert.equal(third.statusLine, null);
});

test('a status line is read from its symbol first and from its words otherwise', () => {
  assert.deepEqual(parseStatusLine('**状态：⬜ 待执行**'), { status: 'todo', symbol: '⬜', words: '⬜ 待执行' });
  assert.deepEqual(parseStatusLine('> **状态：⏳ 待开始**'), { status: 'todo', symbol: '⏳', words: '⏳ 待开始' });
  assert.equal(parseStatusLine('**状态：🔶 执行中**').status, 'doing');
  assert.equal(parseStatusLine('**状态：✅ 已完成（2026-12-18）**').status, 'done');
  assert.equal(parseStatusLine('**状态：⛔ 阻塞**').status, 'blocked');
  assert.equal(parseStatusLine('**状态：⊘ 已取消**').status, 'cancelled');
  assert.equal(parseStatusLine('> **Status: 🔶 In progress**').status, 'doing');
  assert.equal(parseStatusLine('**Status: ✅ Done**').status, 'done');
  assert.deepEqual(parseStatusLine('**状态：待执行**'), { status: 'todo', symbol: undefined, words: '待执行' });
  assert.equal(parseStatusLine('**状态：进行中（复核）**').status, 'doing');
  assert.equal(parseStatusLine('**状态：某种状态**').status, undefined);
  assert.equal(parseStatusLine('一行没有状态的话。'), null);
});

test('a feature states its own status', () => {
  const doc = parseFeatureDoc(FIRST, { code: 'FT01' });
  assert.equal(doc.status, 'done');
  assert.equal(doc.statusLine, 3);
  assert.equal(parseFeatureDoc(SECOND).status, 'todo');
});

test('documents with CRLF line endings are read the same way', () => {
  const crlf = parseFeatureDoc(FIRST.replace(/\n/g, '\r\n'), { code: 'FT01' });
  const lf = parseFeatureDoc(FIRST, { code: 'FT01' });
  assert.deepEqual(crlf, lf);
});

test('a step that does not belong to the task above it is reported', () => {
  const doc = parseFeatureDoc(`${FIRST}\n## 端到端验证\n\n- [ ] **STEP9.9.9**（静态·孤立的步骤）：没有任务。\n`);
  assert.deepEqual(doc.issues, [{ type: 'step-outside-task', line: FIRST.split('\n').length + 3, code: 'STEP9.9.9', task: null }]);
  const wrong = parseFeatureDoc('### TASK1.1: 先做\n\n- [ ] **STEP1.2.1**（静态·编号不对）：步骤的编号属于别的任务。\n');
  assert.deepEqual(wrong.issues, [{ type: 'step-outside-task', line: 3, code: 'STEP1.2.1', task: 'TASK1.1' }]);
  assert.equal(wrong.tasks[0].steps.length, 0);
});

test('定位：a task and a step are located by the path of the feature document and their code', () => {
  const dir = writeSuite();
  try {
    const suite = scanSuite(dir);
    const document = join(dir, 'REQ001-FT01-first.md');
    assert.deepEqual(locate(suite.features[0]), { code: 'FT01', path: document });
    assert.deepEqual(locate(suite.tasks[0]), { code: 'TASK1.1', path: document });
    assert.deepEqual(locate(suite.tasks[0].steps[1]), { code: 'STEP1.1.2', path: document });
    assert.deepEqual(locate(findSuiteEntry(suite, 'STEP2.1.1')), { code: 'STEP2.1.1', path: join(dir, 'REQ001-FT02-second.md') });
    assert.equal(findSuiteEntry(suite, 'TASK1.2').code, 'TASK1.2');
    assert.equal(findSuiteEntry(suite, 'FT02').kind, 'ft');
    assert.equal(findSuiteEntry(suite, 'TASK9.9'), undefined);
    assert.throws(() => locate({ code: 'TASK1.1' }), /code and a path/);
  } finally {
    remove(dir);
  }
});

test('定位：a requirement is located by its directory', () => {
  const dir = writeSuite();
  try {
    const suite = scanSuite(dir);
    assert.deepEqual(locate(suite), { code: 'REQ001', path: dir });
    assert.equal(findSuiteEntry(suite, 'REQ001'), suite);
  } finally {
    remove(dir);
  }
});

test('Hotfix：the Hotfix record of a requirement is read: its entries, the line that states their status and their verification steps', () => {
  assert.deepEqual(classifyFile('REQ001-Hotfix-asdm-backlogs.md'), { type: 'hotfix', req: 'REQ001', code: null });
  assert.deepEqual(classifyFile('REQ001-hotfix-lower.md'), { type: 'other', req: null, code: null });
  const record = parseHotfixRecord(HOTFIX, { path: 'REQ001-Hotfix-demo.md', code: 'REQ001' });
  // The first entry lacks four of its six sections; the template inside the code fence is not read.
  assert.deepEqual(record.issues.map((issue) => [issue.type, issue.code, issue.missing]), [['hotfix-sections', 'HOTFIX1', ['根因', '修复', '影响范围', '与特性的关系']]]);
  assert.equal(record.entries.length, 2);
  const [first, second] = record.entries;
  assert.equal(first.kind, 'hotfix');
  assert.equal(first.code, 'HOTFIX1');
  assert.equal(first.title, '看板的列太窄');
  assert.equal(first.status, 'doing');
  assert.equal(first.statusLine, HOTFIX.split('\n').findIndex((line) => line.includes('**状态**：🔶 修复中')) + 1);
  assert.equal(first.seq, 1);
  assert.equal(first.path, 'REQ001-Hotfix-demo.md');
  assert.deepEqual(
    first.steps.map((step) => [step.code, step.status, step.title, step.category, step.seq]),
    [
      ['HOTFIX1.1', 'todo', '计划视图', '界面', 1],
      ['HOTFIX1.2', 'done', '样式', '静态', 2],
    ],
  );
  assert.equal(second.title, '列表命令不显示计划');
  assert.equal(second.status, 'todo');
  assert.deepEqual(second.steps.map((step) => step.code), ['HOTFIX2.1']);
  assert.equal(second.seq, 2);
  // A verification step outside every entry, or naming another entry than the one it lies in, is reported.
  const stray = parseHotfixRecord('- [ ] **HOTFIX1.1**（静态·检查）：检查。\n\n## HOTFIX1：甲\n\n**日期**：2026-12-19　**状态**：待排查\n\n- [ ] **HOTFIX2.1**（静态·检查）：检查。\n');
  assert.deepEqual(
    stray.issues.filter((issue) => issue.type === 'step-outside-hotfix').map((issue) => [issue.line, issue.code, issue.hotfix]),
    [
      [1, 'HOTFIX1.1', null],
      [7, 'HOTFIX2.1', 'HOTFIX1'],
    ],
  );
  // A status that cannot be read is reported and stays unreadable; an entry without the line counts as not started. The words of both languages are read, and symbols first.
  const unknown = parseHotfixRecord('## HOTFIX1：甲\n\n**日期**：2026-12-19　**状态**：稍后处理\n');
  assert.equal(unknown.entries[0].status, undefined);
  assert.equal(parseHotfixRecord('## HOTFIX1：甲\n').entries[0].status, 'todo');
  assert.deepEqual(unknown.issues.map((issue) => [issue.type, issue.line]), [['unknown-status', 3], ['hotfix-sections', 1]]);
  assert.deepEqual(parseHotfixRecord('## HOTFIX1: A\n\n**Date**: 2026-12-19 **Status**: Landed\n### Problem\n### Root cause\n### Fix\n### Scope\n### Verification\n### Relation to the features\n').issues, []);
  assert.equal(parseHotfixRecord('## HOTFIX1: A\n\n**Date**: 2026-12-19 **Status**: Landed\n').entries[0].status, 'done');
});

test('Hotfix：a suite directory holds at most one Hotfix record, which is read with the suite', () => {
  const dir = writeSuite({ ...FILES, 'REQ001-Hotfix-demo.md': HOTFIX });
  try {
    const suite = scanSuite(dir);
    assert.equal(suite.files.hotfix, 'REQ001-Hotfix-demo.md');
    assert.equal(suite.hotfix.entries.length, 2);
    assert.deepEqual(suite.issues.map((issue) => issue.type), ['hotfix-sections']);
    assert.equal(findSuiteEntry(suite, 'HOTFIX1').title, '看板的列太窄');
    assert.equal(findSuiteEntry(suite, 'HOTFIX1.2').status, 'done');
    assert.equal(findSuiteEntry(suite, 'HOTFIX9'), undefined);
  } finally {
    remove(dir);
  }
  const twice = writeSuite({ ...FILES, 'REQ001-Hotfix-one.md': HOTFIX, 'REQ001-Hotfix-two.md': HOTFIX });
  try {
    const suite = scanSuite(twice);
    assert.deepEqual(
      suite.issues.filter((issue) => issue.type === 'duplicate-file').map((issue) => [issue.kind, issue.path.endsWith('REQ001-Hotfix-two.md')]),
      [['hotfix', true]],
    );
    assert.equal(suite.files.hotfix, 'REQ001-Hotfix-one.md');
  } finally {
    remove(twice);
  }
});
