// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The handover a person copies from the board for their own agent: the prompt in both working languages — the entry, the command that claims it, the way of working and the commands that end the work — and the call of the interface of the board that gives it.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { startBoard } from '../scripts/lib/board/server.mjs';
import { handoverOf } from '../scripts/lib/handover.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
import { AGENT_OF_TESTS, call, LEGACY_FEATURE, LEGACY_HOTFIX, makeWorkspace, NEEDS_SQLITE, writeHotfixRecord, writeFeatureDoc } from './helpers.mjs';

const ENTRY = { code: 'TASK1.1', title: '建页', path: '.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md' };

test('交接指令：the handover names the entry, the command that claims it before the work, the way of working and the commands that end the work — in Chinese and in English', () => {
  for (const [lang, words] of [
    ['zh-CN', ['请完成条目 TASK1.1「建页」', '所在的文档：.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md', '开始之前，先认领这个条目', '工作方式：', '从第一个未完成的步骤继续', '使用 next 与 status', '遇到需要裁决的事先停下询问', '结束的时候执行']],
    ['en-US', ['Please carry out the entry TASK1.1 "建页"', 'document .asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md', 'claim the entry', 'How to work:', 'the first step that is not completed', 'Use next and status', 'stop and ask', 'When the work is done']],
  ]) {
    const text = handoverOf(lang, ENTRY);
    for (const word of words) assert.ok(text.includes(word), `${lang}: the handover does not say ${word}`);
    // The claim comes before the work and the completion after it; the sync is the last command.
    const claim = text.indexOf('asdm-backlogs status TASK1.1 doing');
    const done = text.indexOf('asdm-backlogs status TASK1.1 done');
    const sync = text.indexOf('asdm-backlogs sync');
    assert.deepEqual([claim > 0, done > claim, sync > done], [true, true, true], lang);
    assert.equal(/\{\w+\}/.test(text), false, `${lang}: a placeholder is left`);
  }
  assert.notEqual(handoverOf('zh-CN', ENTRY), handoverOf('en-US', ENTRY));
  // An entry without a title is named by its code alone; a language that is not known gives the Chinese handover.
  const bare = { code: 'HOTFIX1', title: null, path: '.asdm/workspace/backlogs/REQ001/REQ001-Hotfix-demo.md' };
  assert.match(handoverOf('zh-CN', bare), /^请完成条目 HOTFIX1。/);
  assert.equal(handoverOf('en-US', bare).includes('""'), false);
  assert.equal(handoverOf('fr-FR', ENTRY), handoverOf('zh-CN', ENTRY));
  // A step is claimed itself — it takes the five statuses as every entry does (Plan decision 92): the claim names the step, the completion the step.
  const step = handoverOf('zh-CN', { ...ENTRY, code: 'STEP1.1.1', path: '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md' });
  assert.match(step, /开始之前，先认领这个条目：\n\n```sh\nasdm-backlogs status STEP1\.1\.1 doing\n```/);
  assert.equal(step.includes('两种状态'), false);
  assert.match(step, /asdm-backlogs status STEP1\.1\.1 done/);
  const verification = handoverOf('en-US', { code: 'HOTFIX1.1', path: '.asdm/workspace/backlogs/REQ001/hotfix/HOTFIX1-narrow-columns.md' });
  assert.match(verification, /Before you begin, claim the entry:\n\n```sh\nasdm-backlogs status HOTFIX1\.1 doing\n```/);
  assert.match(verification, /asdm-backlogs status HOTFIX1\.1 done/);
  // Without a claim of its own the entry is claimed itself, whatever its code.
  assert.match(handoverOf('zh-CN', { ...ENTRY, code: 'STEP1.1.1' }), /asdm-backlogs status STEP1\.1\.1 doing/);
});

test('交接指令：GET /api/handover gives the handover of an entry in the working language of the workspace, with its title and its document; an entry that is not there is 404 and a call without a code is 400', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  let workspace;
  let board;
  t.after(async () => {
    await board?.close();
    workspace?.close();
    made.remove();
  });
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal((await call(made.root, ['req', 'create', '--slug', 'demo', '--title', '演示'])).code, 0);
  const suite = join(made.root, '.asdm', 'workspace', 'backlogs', 'REQ001');
  writeFeatureDoc(join(suite, 'REQ001-FT01-login.md'), LEGACY_FEATURE);
  writeHotfixRecord(join(suite, 'REQ001-Hotfix-demo.md'), LEGACY_HOTFIX);
  workspace = openWorkspace({ cwd: made.root });
  board = await startBoard(workspace, { port: 0, openDocument: async () => true, agentCheck: AGENT_OF_TESTS });
  const read = (query) => fetch(`http://127.0.0.1:${board.port}/api/handover${query}`).then(async (response) => ({ status: response.status, json: await response.json() }));
  const result = await read('?code=TASK1.1');
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.deepEqual([result.json.code, result.json.title, result.json.path, result.json.text === handoverOf('zh-CN', { code: 'TASK1.1', title: '建页', path: '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md', overview: '.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md' })], ['TASK1.1', '建页', '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md', true]);
  // A Hotfix entry lies in the Hotfix record; a step is handed over by the task above it by the page, and can be asked for all the same.
  const hotfix = await read('?code=HOTFIX1');
  assert.deepEqual([hotfix.status, hotfix.json.title, hotfix.json.path], [200, '看板的列太窄', '.asdm/workspace/backlogs/REQ001/hotfix/HOTFIX1-narrow-columns.md']);
  assert.equal((await read('?code=TASK9.9')).status, 404);
  // A requirement is handed over like every entry: it takes the five statuses since Plan decision 92.
  const requirement = await read('?code=REQ001');
  assert.equal(requirement.status, 200);
  assert.match(requirement.json.text, /asdm-backlogs status REQ001 doing/);
  assert.equal((await read('')).status, 400);
});
