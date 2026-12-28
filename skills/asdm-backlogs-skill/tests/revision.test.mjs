// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The fingerprint of the plan content of a document (Plan decision 69): what changes it and what does not.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { EXECUTION_FIELDS, drift, planBody, planContent, planRevision, planRevisionOf } from '../scripts/lib/revision.mjs';

const TASK = `---
schema: 1
kind: "task"
code: "TASK1.2"
title: "联调"
status: "doing"
review: "confirmed"
reviewed_at: "2026-12-25T10:30:00+08:00"
review_note: "第十一轮"
reviewed_by: "user"
decision: "DECISION1"
reviewed_commit: "0f825b2"
reviewed_revision: "${'a'.repeat(64)}"
feature: "FT01"
depends_on:
  - "TASK1.1"
summary: "联调并截图"
deliverables:
  - file: "FT01/artifacts/TASK1.2/TASK1.2-shot.png"
    summary: "截图"
estimate_hours: 6
estimate_agent_hours: 4
estimate_human_hours: 2
planned_start: "2026-12-25"
planned_end: "2026-12-26"
files:
  - "FT01/artifacts/TASK1.2/notes.txt"
---

# TASK1.2: 联调

#### 执行和验收步骤

- [ ] **STEP1.2.1** (static · 检查)：检查页面上的文字。
  - verify:
      \`\`\`sh
      grep -c '登录' src/pages/Login.tsx
      \`\`\`
  - expect:
      - 不少于 \`1\`
  - assert:
      - test -f src/pages/Login.tsx
  - record:
      - 2026-12-25 10:30+08:00 · agent · 通过 · 按上面的命令执行，输出 \`1\`
- [x] **STEP1.2.2** (ui · 截图)：打开页面并截图。
  - verify: playwright-cli screenshot --filename TASK1.2-shot.png
  - expect: 截图 \`TASK1.2-shot.png\` 在位
  - record（2026-12-25）：截图在位。
    - 另记：窗口宽 1280 像素。

示例的代码块保持原样：

\`\`\`markdown
- [x] **STEP9.9.9** (static · 示例)：示例里的勾选框与实测记录不改写。
  - record: 示例
\`\`\`
`;

/** The document with one line replaced; the test fails when the line is not there. */
function changed(from, to) {
  assert.ok(TASK.includes(from), from);
  return TASK.replace(from, to);
}

test('the plan content leaves out what changes while a document is executed', () => {
  assert.deepEqual([...EXECUTION_FIELDS], ['status', 'substatus', 'review', 'reviewed_at', 'review_note', 'reviewed_by', 'decision', 'reviewed_commit', 'reviewed_revision', 'verified_at', 'estimate_hours', 'estimate_agent_hours', 'estimate_human_hours', 'planned_start', 'planned_end', 'files', 'summary', 'deliverables']);
  const content = planContent(TASK);
  // The frontmatter is written in the fixed form with the fields that stay; the body has every box unticked and no recorded result.
  assert.ok(content.startsWith('---\nschema: 1\nkind: "task"\ncode: "TASK1.2"\ntitle: "联调"\nfeature: "FT01"\ndepends_on:\n  - "TASK1.1"\n---\n'), content);
  assert.ok(!content.includes('status:'), content);
  assert.ok(!content.includes('deliverables'), content);
  assert.ok(content.includes('- [ ] **STEP1.2.2** (ui · 截图)：打开页面并截图。'), content);
  assert.ok(!content.includes('2026-12-25 10:30+08:00'), content);
  assert.ok(!content.includes('另记：窗口宽'), content);
  // What is not a recorded result stays: the verification, the expected output, the assertions, and a block of code outside every part.
  assert.ok(content.includes("      grep -c '登录' src/pages/Login.tsx"), content);
  assert.ok(content.includes('      - 不少于 `1`'), content);
  assert.ok(content.includes('      - test -f src/pages/Login.tsx'), content);
  assert.ok(content.includes('- [x] **STEP9.9.9** (static · 示例)：示例里的勾选框与实测记录不改写。\n  - record: 示例'), content);
  // The output is the same when it is written again.
  assert.equal(planContent(`${content}\n`), content);
  // A document without a frontmatter has none in its plan content.
  assert.equal(planContent('# 标题\n\n- [x] **STEP1.1.1** (static · 检查)：检查。\n'), '# 标题\n\n- [ ] **STEP1.1.1** (static · 检查)：检查。');
});

test('the fingerprint does not change when only the status, a checkbox, a recorded result or a deliverable changes', () => {
  const revision = planRevisionOf(TASK);
  assert.match(revision, /^[0-9a-f]{64}$/);
  // The status, the review, the time it passed, the estimates, the planned dates and the files.
  for (const [from, to] of [
    ['status: "doing"', 'status: "done"'],
    ['review: "confirmed"', 'review: "pending"'],
    ['reviewed_at: "2026-12-25T10:30:00+08:00"', 'reviewed_at: "2026-12-26T09:00:00+08:00"'],
    ['review_note: "第十一轮"\n', ''],
    ['reviewed_commit: "0f825b2"', 'reviewed_commit: "aef7e35"'],
    ['estimate_hours: 6', 'estimate_hours: 8'],
    ['estimate_human_hours: 2', 'estimate_human_hours: 3'],
    ['planned_end: "2026-12-26"', 'planned_end: "2026-12-27"'],
    ['  - "FT01/artifacts/TASK1.2/notes.txt"', '  - "FT01/artifacts/TASK1.2/other.txt"'],
  ]) {
    assert.equal(planRevisionOf(changed(from, to)), revision, to);
  }
  // A box that is ticked, a recorded result that is added, a deliverable that is registered.
  assert.equal(planRevisionOf(changed('- [ ] **STEP1.2.1** (static · 检查)：检查页面上的文字。', '- [x] **STEP1.2.1** (static · 检查)：检查页面上的文字。')), revision);
  assert.equal(planRevisionOf(changed('      - 2026-12-25 10:30+08:00 · agent · 通过 · 按上面的命令执行，输出 `1`\n', '      - 2026-12-25 10:30+08:00 · agent · 通过 · 按上面的命令执行，输出 `1`\n      - 2026-12-26 09:00+08:00 · tool · 通过 · 断言 1/1；证据 TASK1.2-verify-STEP1.2.1.log；提交 0f825b2；工作区 干净\n')), revision);
  assert.equal(planRevisionOf(changed('  - record（2026-12-25）：截图在位。\n    - 另记：窗口宽 1280 像素。\n', '')), revision);
  assert.equal(planRevisionOf(changed('    summary: "截图"\n', '    summary: "联调的截图"\n  - file: "FT01/artifacts/TASK1.2/report.md"\n    summary: "报告"\n')), revision);
  assert.equal(planRevisionOf(changed('summary: "联调并截图"', 'summary: "联调"')), revision);
  // The fingerprint itself is not part of the plan content.
  assert.equal(planRevisionOf(changed(`reviewed_revision: "${'a'.repeat(64)}"`, `reviewed_revision: "${'b'.repeat(64)}"`)), revision);
});

test('the fingerprint changes when the description, the verification, an assertion or the expected output of a step changes', () => {
  const revision = planRevisionOf(TASK);
  for (const [from, to] of [
    ['检查页面上的文字。', '检查页面上的文字（改）。'],
    ["      grep -c '登录' src/pages/Login.tsx", "      grep -c '登入' src/pages/Login.tsx"],
    ['      - test -f src/pages/Login.tsx\n', ''],
    ['      - 不少于 `1`', '      - 不少于 `2`'],
    ['  - verify: playwright-cli screenshot --filename TASK1.2-shot.png', '  - verify: playwright-cli screenshot --filename TASK1.2-page.png'],
    ['- [x] **STEP1.2.2** (ui · 截图)：打开页面并截图。', '- [x] **STEP1.2.2** (ui · 截图)：打开页面、等待三秒并截图。'],
    ['(static · 检查)：检查页面上的文字。', '(process · 检查)：检查页面上的文字。'],
    ['#### 执行和验收步骤', '#### 执行和验收的步骤'],
    ['# TASK1.2: 联调', '# TASK1.2: 页面联调'],
    ['title: "联调"', 'title: "页面联调"'],
    ['  - "TASK1.1"', '  - "TASK1.3"'],
  ]) {
    assert.notEqual(planRevisionOf(changed(from, to)), revision, to);
  }
  // A step that is added changes it, and so does a block of code outside every part.
  assert.notEqual(planRevisionOf(changed('示例的代码块保持原样：', '示例的代码块保持原样（改）：')), revision);
  assert.notEqual(planRevisionOf(`${TASK}- [ ] **STEP1.2.3** (static · 收尾)：收尾。\n  - verify: none\n  - expect: none\n`), revision);
});

test('the line endings and the trailing whitespace do not change the fingerprint', () => {
  const revision = planRevisionOf(TASK);
  assert.equal(planRevisionOf(TASK.replace(/\n/g, '\r\n')), revision);
  assert.equal(planRevisionOf(TASK.replace(/(检查页面上的文字。|截图在位。)$/gm, '$1   ')), revision);
  assert.equal(planRevisionOf(`${TASK}\n\n\n`), revision);
  // The indentation that means something does.
  assert.notEqual(planRevisionOf(changed('      - 不少于 `1`', '  - 不少于 `1`')), revision);
});

test('the body of the plan content drops a recorded result with what continues it, and keeps every other part and the code outside the parts', () => {
  const body = [
    '- [ ] **STEP1.1.1** (static · 检查)：检查。',
    '  - verify: none',
    '  - record：第一次。',
    '    续行。',
    '    ```sh',
    '    echo "代码块"',
    '    ```',
    '',
    '    第二段。',
    '  - expect: `ok`',
    '  - assert:',
    '      - test -f a',
    '',
    '```',
    '- [x] **STEP9.9.9** (static · 示例)：示例。',
    '  - record: 示例',
    '```',
    '',
    '- [X] **STEP1.1.2** (static · 收尾)：收尾。',
  ].join('\n');
  assert.equal(
    planBody(body),
    ['- [ ] **STEP1.1.1** (static · 检查)：检查。', '  - verify: none', '', '  - expect: `ok`', '  - assert:', '      - test -f a', '', '```', '- [x] **STEP9.9.9** (static · 示例)：示例。', '  - record: 示例', '```', '', '- [ ] **STEP1.1.2** (static · 收尾)：收尾。'].join('\n'),
  );
});

test('drift says whether a document was changed after its review passed, and why', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-revision-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name, text) => {
    const path = join(dir, name);
    writeFileSync(path, text);
    return path;
  };
  const confirmed = planRevisionOf(TASK);
  const approved = file('approved.md', changed(`reviewed_revision: "${'a'.repeat(64)}"`, `reviewed_revision: "${confirmed}"`));
  // A document whose fingerprint is the one it records was not changed.
  assert.equal(drift(approved), null);
  assert.equal(planRevision(approved), confirmed);
  // One that differs was changed: the fingerprint of now, the one recorded and the commit are given.
  const edited = file('edited.md', changed('检查页面上的文字。', '检查页面上的文字（改）。').replace(`reviewed_revision: "${'a'.repeat(64)}"`, `reviewed_revision: "${confirmed}"`));
  assert.deepEqual(drift(edited), { code: 'changed-after-review', why: 'mismatch', revision: planRevision(edited), reviewedRevision: confirmed, reviewedCommit: '0f825b2' });
  // A confirmed review without a fingerprint counts as changed too; what only changes while the document is executed does not make a difference.
  const missing = file('missing.md', TASK.replace(`reviewed_revision: "${'a'.repeat(64)}"\n`, ''));
  assert.deepEqual(drift(missing), { code: 'changed-after-review', why: 'missing', revision: planRevision(missing), reviewedRevision: null, reviewedCommit: '0f825b2' });
  const executed = file('executed.md', changed('- [ ] **STEP1.2.1**', '- [x] **STEP1.2.1**').replace(`reviewed_revision: "${'a'.repeat(64)}"`, `reviewed_revision: "${confirmed}"`).replace('status: "doing"', 'status: "done"'));
  assert.equal(drift(executed), null);
  // A document whose review was not confirmed is judged by the fingerprint it records: none, nothing to say; one that differs, changed.
  assert.equal(drift(file('unrecorded.md', TASK.replace('review: "confirmed"', 'review: "pending"').replace(`reviewed_revision: "${'a'.repeat(64)}"\n`, ''))), null);
  assert.equal(drift(file('pending.md', TASK.replace('review: "confirmed"', 'review: "pending"').replace(`reviewed_revision: "${'a'.repeat(64)}"`, `reviewed_revision: "${confirmed}"`))), null);
  assert.equal(drift(file('stale.md', TASK.replace('review: "confirmed"', 'review: "pending"'))).why, 'mismatch');
  assert.equal(drift(file('plain.md', '# 没有评审的文档\n')), null);
});

test('计划内容：the box of a step is no plan content whatever it states — not started, in progress, done, blocked and cancelled all read the same', () => {
  const document = (mark) => `# 标题\n\n- [${mark}] **STEP1.1.1** (static · 检查)：检查。\n`;
  const revision = planRevisionOf(document(' '));
  for (const mark of ['>', 'x', '!', '-']) {
    assert.equal(planRevisionOf(document(mark)), revision, mark);
    assert.equal(planContent(document(mark)), '# 标题\n\n- [ ] **STEP1.1.1** (static · 检查)：检查。', mark);
  }
});

test('计划内容：the sub-status of an entry is an execution field — writing it does not change the plan content of its document', () => {
  const document = (substatus, title = 'TASK1.1') => `---\nkind: "task"\ncode: "${title}"\nstatus: "todo"\n${substatus}review: "confirmed"\n---\n\n# TASK1.1\n\n- [ ] **STEP1.1.1** (static · 检查)：检查。\n`;
  const before = planRevisionOf(document(''));
  assert.equal(planRevisionOf(document('substatus: "planning"\n')), before);
  // A change to the plan content itself does change the fingerprint.
  assert.notEqual(planRevisionOf(document('', 'TASK1.2')), before);
});
