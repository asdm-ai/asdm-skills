// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The check command on the layout of feature 4G: the documents against the data dictionary and the rules of the layout — problems stop nothing but are reported, notices are pointed out only, and a workspace with notices alone still reads as having no problem.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { updateDocument } from '../scripts/lib/frontmatter.mjs';
import { call, makeSuite, NEEDS_SQLITE, reconfirm } from './helpers.mjs';

/** The lines of a report of `check` that start with `- `. */
const bullets = (stdout) => stdout.split('\n').filter((line) => line.startsWith('- ')).map((line) => line.slice(2));

/** The documents of the sample confirmed by a person with a fingerprint, so that the sample itself raises no problem: the estimates are stated as well. */
async function settled(t) {
  const suite = await makeSuite(t);
  const edit = (path, change) => writeFileSync(path, change(readFileSync(path, 'utf8')));
  // The sample states a confirmation of a person without a fingerprint; here the review is the conclusion of an agent, and the estimates are stated.
  for (const path of [suite.plan, suite.feature, suite.task1, suite.task2, suite.hotfix]) edit(path, (text) => text.replace('reviewed_by: "user"', 'reviewed_by: "agent"'));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  for (const code of ['REQ001', 'FT01', 'TASK1.1', 'TASK1.2']) assert.equal((await call(suite.root, ['estimate', code, '--agent', '1', '--human', '1'])).code, 0);
  return suite;
}

test('check：a document that claims the confirmation of a person without a fingerprint is reported as changed after its review; a workspace with notices alone still reads as having no problem', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // The five documents of the sample state a confirmation of a person; the fingerprint `makeSuite` wrote with it is taken away.
  for (const path of [suite.plan, suite.feature, suite.task1, suite.task2, suite.hotfix]) writeFileSync(path, readFileSync(path, 'utf8').replace(/^reviewed_revision: .*\n/m, ''));
  const raw = await call(suite.root, ['check']);
  assert.equal(raw.code, 1);
  assert.equal(bullets(raw.stdout).filter((line) => line.includes('评审通过后被改动（评审通过时的提交 未知）')).length, 5);
  // With the review as the conclusion of an agent there is no problem; the missing estimates are a notice, listed before the line that says there is no problem.
  for (const path of [suite.plan, suite.feature, suite.task1, suite.task2, suite.hotfix]) writeFileSync(path, readFileSync(path, 'utf8').replace('reviewed_by: "user"', 'reviewed_by: "agent"'));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const notices = await call(suite.root, ['check']);
  assert.equal(notices.code, 0, notices.stderr);
  const lines = notices.stdout.trimEnd().split('\n');
  // Four notices for the estimates, one for the feature that is being executed without the confirmation of a person.
  assert.equal(lines[0], '提示（5）');
  assert.deepEqual(lines.slice(1, 5).map((line) => line.slice(2, line.indexOf(' 没有写'))), ['REQ001', 'FT01', 'TASK1.1', 'TASK1.2']);
  assert.ok(lines[5].includes('FT01 已开始执行，但评审状态不是「已确认」或评审通过者不是人'), lines[5]);
  assert.equal(lines[6], '没有发现问题。');
});

test('check：what is wrong with the documents is reported with the entry and the field — the dictionary, the names of the files, the codes a document names, the parts of a step, the categories, the deliverables, the order of the fields and the files no convention covers', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const edit = (path, change) => writeFileSync(path, change(readFileSync(path, 'utf8')));
  // The frontmatter against the dictionary, and the order of the fields.
  edit(suite.task1, (text) => text.replace('estimate_hours: 4', 'estimate_hours: -1').replace('status: "todo"\n', '').replace('review: "confirmed"', 'review: "confirmed"\nstatus: "todo"'));
  // A code no document states, and a deliverable that is not there.
  edit(suite.task2, (text) => text.replace('feature: "FT01"', 'feature: "FT01"\ndepends_on:\n  - "TASK9.9"\ndeliverables:\n  - file: "FT01/artifacts/none.md"\n    summary: "不在"'));
  // A step without its expected output, with a category no table holds, and a record the tool captured whose evidence file is not there.
  edit(suite.task2, (text) => text.replace(/^  - expect:\n      - 不少于 `1`\n/m, '').replace('(static · 检查)', '(mystery · 检查)').replace(/^(- \[[ x]\] \*\*STEP1\.2\.1\*\*[^\n]*\n)/m, '$1  - record:\n      - 2026-12-25 12:00+08:00 · tool · 通过 · 断言 1/1；证据 TASK1.2-verify-STEP1.2.1-20261225-1200.log；提交 0f825b2；工作区 干净\n'));
  // A file no convention covers.
  mkdirSync(join(suite.suite, 'notes'), { recursive: true });
  writeFileSync(join(suite.suite, 'notes', 'x.txt'), 'x\n');
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const result = await call(suite.root, ['check']);
  assert.equal(result.code, 1);
  const lines = bullets(result.stdout);
  const has = (fragment) => assert.ok(lines.some((line) => line.includes(fragment)), `${fragment} not in:\n${lines.join('\n')}`);
  has('.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md：TASK1.1 的 frontmatter 里 estimate_hours 不符合数据字典：estimate_hours is a number from 0 on — not -1');
  has('TASK1.1 的 frontmatter 字段顺序不对：status 应排在 review 之前');
  has('.asdm/workspace/backlogs/REQ001/FT01/TASK1.2-integrate.md：TASK1.2 的 depends_on 引用了 TASK9.9，文档里没有这个条目');
  has('TASK1.2 的交付物 FT01/artifacts/none.md 不存在');
  has('STEP1.2.1 没有期望输出（expect）');
  has('STEP1.2.1 的类别 mystery 不在取值表 step_category 里');
  has('STEP1.2.1 引用的证据文件 TASK1.2-verify-STEP1.2.1-20261225-1200.log 不存在');
  has('.asdm/workspace/backlogs/REQ001/notes：无法归属的文件或目录');
  // The report names the count of the problems.
  assert.match(result.stdout, /^问题（\d+）$/m);
  // A document named after another code than the one it states is reported with its name.
  const renamed = join(suite.suite, 'FT01', 'TASK1.9-bad.md');
  writeFileSync(renamed, readFileSync(suite.task1, 'utf8'));
  const mixed = await call(suite.root, ['sync']);
  assert.ok(mixed.stdout.includes('文档问题') && mixed.stdout.includes('TASK1.9-bad.md'), mixed.stdout);
});

test('check：a document changed after its review passed is reported with the commit it was approved in, and the execution carried through is listed as a notice', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await settled(t);
  // The conclusion of an agent is no confirmation of a person: nothing is reported for it; a step that states assertions without a record of the tool is pointed out.
  const agent = await call(suite.root, ['check']);
  assert.equal(agent.stdout.includes('评审通过后被改动'), false, agent.stdout);
  // The sample holds a record the tool captured for its step with assertions: nothing is pointed out for it.
  assert.equal(agent.stdout.includes('带断言'), false, agent.stdout);
  // An execution carried through with a reason that cites a decision is listed.
  const carried = await call(suite.root, ['status', 'TASK1.1', 'doing', '--force', '--reason', '按 DECISION1 放行']);
  assert.equal(carried.code, 0, carried.stderr);
  const listed = await call(suite.root, ['check']);
  assert.ok(listed.stdout.includes('TASK1.1：') && listed.stdout.includes('放行执行，理由「按 DECISION1 放行」'), listed.stdout);
});

test('check：a task completed but never in progress is pointed out — the usage of the work on it could not be counted for it —; a task that was in progress before it was completed is not', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await settled(t);
  const carry = ['--force', '--reason', '按 DECISION1 放行'];
  // TASK1.2 is completed without ever being in progress: its steps are ticked, then the task is completed.
  for (const code of ['STEP1.2.1', 'STEP1.2.2', 'TASK1.2']) assert.equal((await call(suite.root, ['status', code, 'done', ...carry])).code, 0);
  // TASK1.1 is set in progress first, then completed the same way.
  assert.equal((await call(suite.root, ['status', 'TASK1.1', 'doing', ...carry])).code, 0);
  for (const code of ['STEP1.1.1', 'STEP1.1.2', 'TASK1.1']) assert.equal((await call(suite.root, ['status', code, 'done', ...carry])).code, 0);
  const report = await call(suite.root, ['check']);
  assert.ok(report.stdout.includes('TASK1.2 已完成，但从未处于进行中'), report.stdout);
  assert.equal(report.stdout.includes('TASK1.1 已完成，但从未处于进行中'), false, report.stdout);
  // It is a notice: a workspace with notices alone has no problem.
  assert.equal(report.code, 0, report.stdout);
});

test('check：the file the tool captured for a record of a step has to be in the directory of artifacts of its entry; the paths written in the parts of a step are not read as references to evidence — a command, an expected output and a record may name files under artifacts/ of another workspace, a temporary copy where the command creates them', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await settled(t);
  const edit = (path, change) => writeFileSync(path, change(readFileSync(path, 'utf8')));
  const step = /^(- \[[ x]\] \*\*STEP1\.2\.1\*\*[^\n]*\n)/m;
  // A command creates a file under artifacts/ of a temporary copy of the workspace, the expected output and a record tell of it; the file is not in this suite.
  edit(suite.task2, (text) => text.replace(step, '$1  - verify:\n      printf "x" > FT01/artifacts/TASK1.2/created-elsewhere.txt\n  - expect:\n      - 路径以 FT01/artifacts/TASK1.2/created-elsewhere.txt 结尾\n  - record:\n      - 2026-12-26 10:00+08:00 · agent · 通过 · 在临时副本里建出 FT01/artifacts/TASK1.2/created-elsewhere.txt\n'));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const elsewhere = await call(suite.root, ['check']);
  assert.equal(elsewhere.stdout.includes('created-elsewhere.txt'), false, elsewhere.stdout);
  // The record the tool captured names the file it kept in the directory of artifacts of the task: the file has to be there.
  edit(suite.task2, (text) => text.replace(step, '$1  - record:\n      - 2026-12-26 10:05+08:00 · tool · 通过 · 断言 1/1；证据 TASK1.2-STEP1.2.1-20261226-1005.txt；提交 none；工作区 干净\n'));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const captured = await call(suite.root, ['check']);
  assert.ok(captured.stdout.includes('STEP1.2.1 引用的证据文件 TASK1.2-STEP1.2.1-20261226-1005.txt 不存在'), captured.stdout);
  mkdirSync(join(suite.suite, 'FT01', 'artifacts', 'TASK1.2'), { recursive: true });
  writeFileSync(join(suite.suite, 'FT01', 'artifacts', 'TASK1.2', 'TASK1.2-STEP1.2.1-20261226-1005.txt'), 'evidence\n');
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const kept = await call(suite.root, ['check']);
  assert.equal(kept.stdout.includes('引用的证据文件'), false, kept.stdout);
});

test('check：a label of a part that states nothing — no text on its line and no content below — is no part: the step is reported as lacking the part', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await settled(t);
  // The label of the expected output of the first step stands alone, its lines below taken out: a conversion that kept the labels and lost the text would write this.
  writeFileSync(suite.task2, readFileSync(suite.task2, 'utf8').replace(/^  - expect:\n(?:      [^\n]*\n)+/m, '  - expect:\n'));
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const result = await call(suite.root, ['check']);
  assert.ok(result.stdout.includes('STEP1.2.1 没有期望输出（expect）'), result.stdout);
});

test('check：a verification step of a Hotfix entry that states no part tells what passed in its description and is no problem; a dead link inside evidence is not reported, one in a document of an entry is', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // The way the Hotfix records were written before the documents took a frontmatter: the action and the expected result in one line, no part under it.
  writeFileSync(suite.hotfix, `${readFileSync(suite.hotfix, 'utf8').trimEnd()}\n- [ ] **HOTFIX1.3**：打开看板 → 每一列不窄于 260 像素。\n`);
  assert.equal(await reconfirm(suite, 'REQ001', 'HOTFIX1'), 1);
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const described = await call(suite.root, ['check']);
  assert.equal(described.code, 0, described.stdout);
  // A step that states a part states its expected output as well.
  writeFileSync(suite.hotfix, `${readFileSync(suite.hotfix, 'utf8').trimEnd()}\n- [ ] **HOTFIX1.4**：再看一次。\n  - verify: echo demo\n`);
  assert.equal(await reconfirm(suite, 'REQ001', 'HOTFIX1'), 1);
  const partless = await call(suite.root, ['check']);
  assert.equal(partless.code, 1, partless.stdout);
  assert.match(partless.stdout, /^问题（1）\n- [^\n]*HOTFIX1\.4 没有期望输出（expect）\n$/m);
  // A dead link in a record of a past run is kept as it was written and is not reported; the same link in the document of an entry is.
  const report = join(suite.suite, 'FT01', 'artifacts', 'TASK1.1', 'TASK1.1-report.md');
  writeFileSync(report, `${readFileSync(report, 'utf8').trimEnd()}\n\n[打不开](../../REQ001-none.md)\n`);
  assert.equal((await call(suite.root, ['check'])).stdout.includes('打不开'), false);
  writeFileSync(suite.task1, `${readFileSync(suite.task1, 'utf8').trimEnd()}\n\n[打不开](../REQ001-none.md)\n`);
  assert.equal(await reconfirm(suite, 'REQ001', 'TASK1.1'), 1);
  const linked = await call(suite.root, ['check']);
  assert.ok(linked.stdout.includes('TASK1.1-build-page.md：指向 ../REQ001-none.md 的链接没有可以打开的文件'), linked.stdout);
  assert.equal(linked.stdout.includes('TASK1.1-report.md：指向'), false);
});

test('check：the sub-status of an entry is reported when it is defined nowhere, and when it is defined under another status than the one of the entry', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await settled(t);
  assert.equal((await call(suite.root, ['vocab', 'add', 'req.doing', 'fixing', '--zh', '修复中', '--en', 'Fixing'])).code, 0);
  const edit = (substatus) => writeFileSync(suite.plan, updateDocument(readFileSync(suite.plan, 'utf8'), (data) => ({ ...data, substatus })));
  edit('planning');
  assert.ok(bullets((await call(suite.root, ['check'])).stdout).includes('.asdm/workspace/backlogs/REQ001：REQ001 的子状态 planning 不在取值表里'));
  edit('fixing');
  assert.ok(bullets((await call(suite.root, ['check'])).stdout).includes('.asdm/workspace/backlogs/REQ001：REQ001 的子状态 fixing 定义在「进行中」之下，而条目的状态是「待开始」'));
  // A sub-status that fits the status of its entry raises no problem.
  assert.equal((await call(suite.root, ['vocab', 'add', 'req.todo', 'planning', '--zh', '规划中', '--en', 'Planning'])).code, 0);
  edit('planning');
  assert.equal((await call(suite.root, ['check'])).code, 0);
});

test('check：a step that states assertions and has no record the tool captured is pointed out as long as it is open — a cancelled step is never run, and is not pointed out', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await settled(t);
  writeFileSync(suite.task1, `${readFileSync(suite.task1, 'utf8').trimEnd()}\n- [ ] **STEP1.1.9**（static · 带断言）：示例。\n  - verify: true\n  - expect: 无输出\n  - assert:\n      - test -f README.md\n`);
  assert.equal(await reconfirm(suite, 'REQ001', 'TASK1.1'), 1);
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  const open = await call(suite.root, ['check']);
  assert.ok(bullets(open.stdout).includes('STEP1.1.9 带断言，还没有工具捕获的实测记录：运行 asdm-backlogs verify STEP1.1.9'), open.stdout);
  assert.equal((await call(suite.root, ['status', 'STEP1.1.9', 'cancelled', '--reason', '不再需要'])).code, 0);
  const cancelled = await call(suite.root, ['check']);
  assert.equal(bullets(cancelled.stdout).some((line) => line.includes('STEP1.1.9')), false, cancelled.stdout);
});
