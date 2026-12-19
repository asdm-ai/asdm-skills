// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkboxOf, decideSync, formatStatusLine, parseStatusLine, replaceLine, statusFromSymbol, symbolOf, wordsOf, writeStatus } from '../scripts/lib/status.mjs';

const DOC = `# REQ001 特性 1：第一特性

> **状态：⏳ 待开始**

### TASK1.1: 先做

**状态：⬜ 待执行**

- [ ] **STEP1.1.1**（静态·准备）：做准备工作。
  - 实测记录（2026-12-18）：全部通过。
- [x] **STEP1.1.2**（编译门槛·测试）：跑测试。

### TASK1.2: 没有状态行的任务

- [ ] **STEP1.2.1**（静态·检查）：检查。
`;

/** Asserts that exactly line `number` changed between two texts. */
function onlyLineChanged(before, after, number) {
  const old = before.split('\n');
  const current = after.split('\n');
  assert.equal(current.length, old.length);
  old.forEach((line, index) => {
    if (index !== number - 1) assert.equal(current[index], line, `line ${index + 1}`);
  });
  assert.notEqual(current[number - 1], old[number - 1], `line ${number}`);
}

test('映射：the five symbols are read as their statuses', () => {
  assert.equal(statusFromSymbol('⬜'), 'todo');
  assert.equal(statusFromSymbol('🔶'), 'doing');
  assert.equal(statusFromSymbol('✅'), 'done');
  assert.equal(statusFromSymbol('⛔'), 'blocked');
  assert.equal(statusFromSymbol('⊘'), 'cancelled');
  assert.equal(statusFromSymbol('x'), undefined);
});

test('映射：⬜ and ⏳ both mean todo', () => {
  assert.equal(statusFromSymbol('⏳'), 'todo');
  assert.equal(parseStatusLine('**状态：⏳ 待开始**').status, 'todo');
  assert.equal(parseStatusLine('**状态：⬜ 待执行**').status, 'todo');
});

test('映射：the words and the symbols of a status are written in both languages', () => {
  assert.equal(formatStatusLine('doing'), '**状态：🔶 进行中**');
  assert.equal(formatStatusLine('done', { lang: 'en-US' }), '**Status: ✅ Done**');
  assert.equal(formatStatusLine('todo', { todoSymbol: '⏳' }), '**状态：⏳ 待开始**');
  assert.equal(symbolOf('todo'), '⬜');
  assert.equal(symbolOf('todo', { todoSymbol: '⏳' }), '⏳');
  assert.throws(() => symbolOf('open'), /unknown status/);
  for (const lang of ['zh-CN', 'en-US']) {
    for (const status of ['todo', 'doing', 'done', 'blocked', 'cancelled']) {
      assert.equal(parseStatusLine(formatStatusLine(status, { lang })).status, status, `${lang} ${status}`);
    }
  }
});

test('映射：the checkbox of a step is converted between todo and done', () => {
  assert.equal(checkboxOf('todo'), '[ ]');
  assert.equal(checkboxOf('done'), '[x]');
  assert.throws(() => checkboxOf('doing'), /todo or done/);
});

test('比较：only the document changed, so the store takes the document', () => {
  assert.equal(decideSync('doing', 'todo', 'todo'), 'use-document');
});

test('比较：only the store changed, so the document takes the store', () => {
  assert.equal(decideSync('todo', 'todo', 'done'), 'write-document');
});

test('比较：nothing changed', () => {
  assert.equal(decideSync('todo', 'todo', 'todo'), 'none');
  assert.equal(decideSync('done', 'done', 'done'), 'none');
});

test('比较：both changed and disagree', () => {
  assert.equal(decideSync('doing', 'todo', 'done'), 'conflict');
});

test('both changed to the same status: there is nothing to do', () => {
  assert.equal(decideSync('done', 'todo', 'done'), 'none');
});

test('without a baseline the document decides', () => {
  assert.equal(decideSync('doing', null, 'todo'), 'use-document');
  assert.equal(decideSync('todo', undefined, 'todo'), 'none');
});

test('an unknown status in the document is a conflict, and an unknown value is rejected', () => {
  assert.equal(decideSync(undefined, 'todo', 'doing'), 'conflict');
  assert.throws(() => decideSync('open', 'todo', 'todo'), /not a status/);
  assert.throws(() => decideSync('todo', 'todo', 'later'), /not a status/);
});

test('写回：the status line of a task is replaced and every other byte stays', () => {
  const after = writeStatus(DOC, 'TASK1.1', 'doing');
  assert.equal(after.split('\n')[6], '**状态：🔶 进行中**');
  onlyLineChanged(DOC, after, 7);
  assert.ok(after.endsWith('检查。\n'));
});

test('写回：the checkbox of a step is replaced and every other byte stays', () => {
  const checked = writeStatus(DOC, 'STEP1.1.1', 'done');
  assert.equal(checked.split('\n')[8], '- [x] **STEP1.1.1**（静态·准备）：做准备工作。');
  onlyLineChanged(DOC, checked, 9);
  const unchecked = writeStatus(DOC, 'STEP1.1.2', 'todo');
  assert.equal(unchecked.split('\n')[10], '- [ ] **STEP1.1.2**（编译门槛·测试）：跑测试。');
  onlyLineChanged(DOC, unchecked, 11);
});

test('写回：a feature writes its own status line inside the quotation', () => {
  const after = writeStatus(DOC, 'FT01', 'doing');
  assert.equal(after.split('\n')[2], '> **状态：🔶 进行中**');
  onlyLineChanged(DOC, after, 3);
});

test('写回：a feature that has not started is marked with ⏳', () => {
  const started = DOC.replace('**状态：⏳ 待开始**', '**状态：🔶 进行中**');
  const after = writeStatus(started, 'FT01', 'todo');
  assert.equal(after.split('\n')[2], '> **状态：⏳ 待开始**');
  const task = writeStatus(DOC, 'TASK1.1', 'todo');
  assert.equal(task, DOC);
});

test('写回：a step only takes todo and done', () => {
  assert.throws(() => writeStatus(DOC, 'STEP1.1.1', 'doing'), /todo or done/);
});

test('写回：a task without a status line is reported and nothing is written', () => {
  assert.throws(() => writeStatus(DOC, 'TASK1.2', 'done'), /TASK1\.2 has no status line/);
});

test('写回：nothing changes when the entry already has the status', () => {
  assert.equal(writeStatus(DOC, 'TASK1.1', 'todo'), DOC);
  assert.equal(writeStatus(DOC, 'STEP1.1.1', 'todo'), DOC);
  assert.equal(writeStatus(DOC, 'FT01', 'todo'), DOC);
});

test('写回：an unknown code, status or language is rejected', () => {
  assert.throws(() => writeStatus(DOC, 'REQ001', 'done'), /not the code of a feature/);
  assert.throws(() => writeStatus(DOC, 'TASK9.9', 'done'), /not in the document/);
  assert.throws(() => writeStatus(DOC, 'TASK1.1', 'open'), /unknown status/);
  assert.throws(() => writeStatus(DOC, 'TASK1.1', 'done', { lang: 'fr' }), /unknown language/);
});

test('replaceLine keeps the line endings of a document with CRLF byte for byte', () => {
  const crlf = DOC.replace(/\n/g, '\r\n');
  const after = writeStatus(crlf, 'TASK1.1', 'done', { lang: 'en-US' });
  assert.equal(after.split('\r\n')[6], '**Status: ✅ Done**');
  assert.equal((after.match(/\r\n/g) ?? []).length, (crlf.match(/\r\n/g) ?? []).length);
  assert.equal(/(^|[^\r])\n/.test(after), false);
  assert.equal(replaceLine('a\nb\nc', 2, () => 'B'), 'a\nB\nc');
  assert.equal(replaceLine('a\r\nb\r\n', 1, () => 'A'), 'A\r\nb\r\n');
  assert.throws(() => replaceLine('a\nb', 9, () => ''), /no line 9/);
});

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

test('Hotfix：the status of an entry is written at the end of its line of dates and the checkbox of a verification step is ticked; every other byte stays', () => {
  assert.equal(writeStatus(HOTFIX, 'HOTFIX1', 'done', { lang: 'zh-CN' }), HOTFIX.replace('**状态**：🔶 修复中', '**状态**：✅ 已落位'));
  assert.equal(writeStatus(HOTFIX, 'HOTFIX1.1', 'done'), HOTFIX.replace('- [ ] **HOTFIX1.1**', '- [x] **HOTFIX1.1**'));
  // An entry or a step that has the status already is left as it is.
  assert.equal(writeStatus(HOTFIX, 'HOTFIX1.2', 'done'), HOTFIX);
  assert.equal(writeStatus(HOTFIX, 'HOTFIX2', 'todo'), HOTFIX);
  assert.throws(() => writeStatus(HOTFIX, 'HOTFIX1.1', 'doing'), /a step is either todo or done/);
  assert.throws(() => writeStatus(HOTFIX, 'HOTFIX9', 'done'), /HOTFIX9 is not in the Hotfix record/);
  assert.throws(() => writeStatus(HOTFIX, 'HOTFIX1', 'later'), /unknown status/);
  assert.throws(() => writeStatus('## HOTFIX1：甲\n\n### 问题\n', 'HOTFIX1', 'done'), /has no line in the Hotfix record that states its status/);
  // A Hotfix entry states the status with its own words.
  assert.equal(wordsOf('done', 'en-US', { kind: 'hotfix' }), 'Landed');
  assert.equal(wordsOf('doing', 'zh-CN', { kind: 'hotfix' }), '修复中');
  assert.equal(wordsOf('done', 'en-US'), 'Done');
  assert.equal(symbolOf('todo'), '⬜');
});
