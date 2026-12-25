// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { copyToClipboard, resume } from '../scripts/lib/cli-resume.mjs';
import { handoverOf } from '../scripts/lib/handover.mjs';
import { call, collector, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

const FEATURE_PATH = '.asdm/workspace/backlogs/REQ001/REQ001-FT01-demo.md';
const PLAN_PATH = '.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md';

/** A task of two steps that is appended to the feature document, with its titles in the working language. */
const taskText = (lang) =>
  lang === 'zh-CN'
    ? '\n### TASK1.1: 演示任务\n\n**状态：⬜ 待开始**\n\n- [ ] **STEP1.1.1**（静态·准备）：准备。\n  - 验证动作：`echo ready`\n  - 期望输出：`ready`\n- [ ] **STEP1.1.2**（静态·检查）：检查。\n  - 验证动作：`echo checked`\n  - 期望输出：`checked`\n'
    : '\n### TASK1.1: Demo task\n\n**状态：⬜ 待开始**\n\n- [ ] **STEP1.1.1**（static·Prepare）：Prepare.\n  - 验证动作：`echo ready`\n  - 期望输出：`ready`\n- [ ] **STEP1.1.2**（static·Check）：Check.\n  - 验证动作：`echo checked`\n  - 期望输出：`checked`\n';

/**
 * A workspace with REQ001, its feature FT01 and a task of two steps appended
 * to the feature document, after a run of sync; a way to run the command line
 * there and to read the documents of the requirement.
 */
async function makeResumable(t, lang = 'zh-CN') {
  const made = makeWorkspace();
  t.after(made.remove);
  const run = (argv) => call(made.root, argv);
  assert.equal((await run(['init', '--lang', lang])).code, 0);
  assert.equal((await run(['req', 'create', '--slug', 'demo', '--title', lang === 'zh-CN' ? '演示' : 'Demo'])).code, 0);
  assert.equal((await run(['ft', 'create', '--req', 'REQ001', '--slug', 'demo', '--title', lang === 'zh-CN' ? '演示特性' : 'Demo feature'])).code, 0);
  appendFileSync(join(made.root, FEATURE_PATH), taskText(lang));
  assert.equal((await run(['sync'])).code, 0);
  return { ...made, run, lang };
}

/** The bytes of every file under the management area and of AGENTS.md, by their path — the store, the ledger, the settings and the documents —, without the files SQLite keeps beside the store while it is open. */
function snapshot(root) {
  const files = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (!/\.(db-wal|db-shm)$/.test(entry.name) && !entry.name.endsWith('.lock')) files[path] = readFileSync(path);
    }
  };
  walk(join(root, '.asdm'));
  files[join(root, 'AGENTS.md')] = readFileSync(join(root, 'AGENTS.md'));
  return files;
}

test('resume --req：the prompt names the seven parts and the point to resume from is the first step that is not checked', { skip: NEEDS_SQLITE }, async (t) => {
  const { run } = await makeResumable(t);
  const result = await run(['resume', '--req', 'REQ001']);
  assert.equal(result.code, 0, result.stderr);
  const titles = ['目标', '先读的文档', '接续点', '工作分支与工作目录', '当前基线', '必须停下的关口', '第一步', '交接指令'];
  for (const title of titles) assert.match(result.stdout, new RegExp(`^## ${title}$`, 'm'), title);
  assert.equal((result.stdout.match(/^## /gm) ?? []).length, titles.length);
  // The documents to read first, by their path relative to the root of the workspace.
  assert.match(result.stdout, new RegExp(`^- \`${PLAN_PATH}\`——需求的 Plan 文档，先读其中「接续执行」与「执行约定」两节。$`, 'm'));
  assert.match(result.stdout, new RegExp(`^- \`${FEATURE_PATH}\`——接续点所在的特性文档，按它的「执行和验收步骤」从接续点继续。$`, 'm'));
  assert.match(result.stdout, /^- `\.asdm\/memory\/conventions\.md`——工作区的约定文档。$/m);
  assert.match(result.stdout, /^- `.*asdm-backlogs-skill\/SKILL\.md`——asdm-backlogs skill 的说明。$/m);
  // The point to resume from: the feature, the task and the first step that is not checked.
  assert.match(result.stdout, /^- 特性：FT01「演示特性」（⏳ 待开始）；文档：`\.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT01-demo\.md`$/m);
  assert.match(result.stdout, /^- 任务：TASK1\.1「演示任务」（⬜ 待开始）；文档：同上$/m);
  assert.match(result.stdout, /^- 接续点的步骤：STEP1\.1\.1「准备」（未勾选）；从这一步继续。$/m);
  assert.doesNotMatch(result.stdout, /STEP1\.1\.2（/);
  // The branch is not stated in the document of the tests; the baseline names the version of the skill and the structure of the store.
  assert.match(result.stdout, /^- 特性文档的「环境汇总表」里没有写明/m);
  assert.match(result.stdout, /^- 已安装的 asdm-backlogs skill 版本：\d+\.\d+\.\d+/m);
  assert.match(result.stdout, /^- 跟踪库的表结构版本：6$/m);
  assert.match(result.stdout, /^- 合并、发布、安装、推送之前先停下，等用户确认之后再继续。$/m);
  assert.match(result.stdout, /^- 不用会升级跟踪库表结构的代码打开真实工作区。$/m);
  // The first step claims the task of the point; the handover is the one of the board for the step.
  assert.match(result.stdout, /^- 运行 `asdm-backlogs sync` 与 `asdm-backlogs next`。$/m);
  assert.match(result.stdout, /^- 用 `asdm-backlogs status TASK1\.1 doing` 认领接续点所在的条目。$/m);
  assert.ok(result.stdout.includes(handoverOf('zh-CN', { code: 'STEP1.1.1', title: '准备', path: FEATURE_PATH })));
});

test('resume --req：the point moves on to the next step once the first one is done', { skip: NEEDS_SQLITE }, async (t) => {
  const { run } = await makeResumable(t);
  assert.equal((await run(['status', 'STEP1.1.1', 'done'])).code, 0);
  const result = await run(['resume', '--req', 'REQ001']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^- 接续点的步骤：STEP1\.1\.2「检查」（未勾选）；从这一步继续。$/m);
  assert.doesNotMatch(result.stdout, /STEP1\.1\.1（/);
  assert.ok(result.stdout.includes(handoverOf('zh-CN', { code: 'STEP1.1.2', title: '检查', path: FEATURE_PATH })));
});

test('resume --code：the point is inside the entry that is named, and the handover is the one of the board for it', { skip: NEEDS_SQLITE }, async (t) => {
  const { run } = await makeResumable(t);
  const step = await run(['resume', '--code', 'STEP1.1.1']);
  assert.equal(step.code, 0, step.stderr);
  assert.ok(step.stdout.includes(handoverOf('zh-CN', { code: 'STEP1.1.1', title: '准备', path: FEATURE_PATH })));
  assert.match(step.stdout, /^- 接续点的步骤：STEP1\.1\.1「准备」（未勾选）/m);
  // A task and a feature lead to the same point: their first step that is not checked.
  for (const code of ['TASK1.1', 'FT01']) {
    const result = await run(['resume', '--code', code]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /^- 接续点的步骤：STEP1\.1\.1「准备」（未勾选）/m);
    assert.ok(result.stdout.includes(handoverOf('zh-CN', { code: 'STEP1.1.1', title: '准备', path: FEATURE_PATH })));
  }
  // Once the steps of the entry are done the point says so.
  assert.equal((await run(['status', 'STEP1.1.1', 'done'])).code, 0);
  assert.equal((await run(['status', 'STEP1.1.2', 'done'])).code, 0);
  const done = await run(['resume', '--code', 'TASK1.1']);
  assert.equal(done.code, 0, done.stderr);
  assert.match(done.stdout, /^- 这个条目的步骤都已完成$/m);
});

test('resume：both options or neither is a usage error and no prompt is written', { skip: NEEDS_SQLITE }, async (t) => {
  const { run } = await makeResumable(t);
  const both = await run(['resume', '--req', 'REQ001', '--code', 'STEP1.1.1']);
  assert.equal(both.code, 2);
  assert.match(both.stderr, /^asdm-backlogs: asdm-backlogs resume: give one of --req REQnnn or --code <code>$/m);
  assert.equal(both.stdout, '');
  const neither = await run(['resume']);
  assert.equal(neither.code, 2);
  assert.equal(neither.stdout, '');
});

test('resume：a code that is not registered ends the command with exit code 1', { skip: NEEDS_SQLITE }, async (t) => {
  const { run } = await makeResumable(t);
  const result = await run(['resume', '--code', 'STEP9.9.9']);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, 'asdm-backlogs: STEP9.9.9 is not registered in the tracking store; run `asdm-backlogs sync` first\n');
  assert.equal(result.stdout, '');
  const requirement = await run(['resume', '--req', 'REQ999']);
  assert.equal(requirement.code, 1);
  assert.match(requirement.stderr, /REQ999 is not registered/);
  assert.equal(requirement.stdout, '');
});

test('resume：the prompt is in English in a workspace of that language', { skip: NEEDS_SQLITE }, async (t) => {
  const { run } = await makeResumable(t, 'en-US');
  const result = await run(['resume', '--req', 'REQ001']);
  assert.equal(result.code, 0, result.stderr);
  for (const title of ['Goal', 'Documents to read first', 'Point to resume from', 'Working branch and directory', 'Current baseline', 'Gates at which to stop', 'First step', 'Handover']) {
    assert.match(result.stdout, new RegExp(`^## ${title}$`, 'm'), title);
  }
  assert.match(result.stdout, /^Take up the execution of the requirement REQ001 "Demo" in this workspace\.$/m);
  assert.match(result.stdout, /^- Step to resume from: STEP1\.1\.1 "Prepare" \(unchecked\); go on from this step\.$/m);
  assert.match(result.stdout, /^- Feature: FT01 "Demo feature" \(⏳ Not started\); Document: `\.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT01-demo\.md`$/m);
  assert.match(result.stdout, /^- Task: TASK1\.1 "Demo task" \(⬜ Not started\); Document: the same$/m);
  assert.match(result.stdout, /^- Version of the asdm-backlogs skill that is installed: \d+\.\d+\.\d+/m);
  assert.ok(result.stdout.includes(handoverOf('en-US', { code: 'STEP1.1.1', title: 'Prepare', path: FEATURE_PATH })));
});

test('resume：nothing is written to the tracking store or to the documents', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, run } = await makeResumable(t);
  const before = snapshot(root);
  for (const argv of [['resume', '--req', 'REQ001'], ['resume', '--code', 'TASK1.1'], ['resume', '--code', 'STEP1.1.2'], ['resume', '--req', 'REQ001', '--code', 'STEP1.1.1']]) {
    await run(argv);
  }
  assert.deepEqual(snapshot(root), before);
});

test('resume --copy：the prompt is handed to the command that writes the clipboard over the standard input, and written out as usual', { skip: NEEDS_SQLITE }, async (t) => {
  const { root } = await makeResumable(t);
  const out = join(root, 'clipboard.txt');
  // A stand-in for the command of the clipboard: it writes what it reads on its standard input to a file.
  const standIn = [process.execPath, '-e', "require('node:fs').writeFileSync(process.argv[1], require('node:fs').readFileSync(0, 'utf8'))", '--', out];
  const stdout = collector();
  const stderr = collector();
  const code = await resume({ args: ['--req', 'REQ001', '--copy'], cwd: root, stdout, stderr, copy: (text) => copyToClipboard(text, { commands: [standIn] }) });
  assert.equal(code, 0);
  assert.equal(stderr.text, '');
  assert.match(stdout.text, /^## 目标$/m);
  assert.equal(readFileSync(out, 'utf8'), stdout.text);
  // Without --copy nothing is put on the clipboard, and the prompt is the same.
  rmSync(out);
  const plain = collector();
  assert.equal(await resume({ args: ['--req', 'REQ001'], cwd: root, stdout: plain, stderr, copy: () => assert.fail('the clipboard was written without --copy') }), 0);
  assert.equal(existsSync(out), false);
  assert.equal(plain.text, stdout.text);
});

test('resume --copy：without a command that writes the clipboard a note says so and the prompt is written out with exit code 0', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, run } = await makeResumable(t);
  const plain = await run(['resume', '--req', 'REQ001']);
  // A platform without a command, and a command that is not there: nothing is found, and the command that is not there is passed over.
  assert.deepEqual(copyToClipboard('x', { platform: 'sunos' }), { ok: false, reason: null });
  assert.deepEqual(copyToClipboard('x', { platform: 'linux', commands: [['no-such-command-of-the-clipping-board-xyz'], ['also-not-there-xyz']] }), { ok: false, reason: null });
  // A command that is there and fails: the reason is kept.
  assert.deepEqual(copyToClipboard('x', { commands: [[process.execPath, '-e', 'process.exit(3)']] }), { ok: false, reason: 'exit code 3' });
  const stdout = collector();
  const stderr = collector();
  const code = await resume({ args: ['--req', 'REQ001', '--copy'], cwd: root, stdout, stderr, copy: (text) => copyToClipboard(text, { platform: 'sunos' }) });
  assert.equal(code, 0);
  assert.equal(stderr.text, '没有找到可以写剪贴板的命令（macOS 用 pbcopy，Linux 用 xclip 或 xsel，Windows 用 clip）；提示词照常输出。\n');
  assert.equal(stdout.text, plain.stdout);
  // A command of the clipboard that fails: the note says why, in the language of the workspace.
  const failed = collector();
  assert.equal(await resume({ args: ['--req', 'REQ001', '--copy'], cwd: root, stdout, stderr: failed, copy: () => ({ ok: false, reason: 'exit code 3' }) }), 0);
  assert.equal(failed.text, '写入剪贴板没有成功（exit code 3）；提示词照常输出。\n');
});
