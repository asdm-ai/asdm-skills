// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { makeSuite, NEEDS_SQLITE } from './helpers.mjs';

// A second feature document of REQ001 with two tasks of one step.
const OTHER = `# REQ001 特性 2：导出

> **状态：⏳ 待开始**

### TASK2.1: 建页

**状态：⬜ 待开始**

- [ ] **STEP2.1.1**（静态·准备）：准备。

### TASK2.2: 联调

**状态：⬜ 待开始**

- [ ] **STEP2.2.1**（静态·联调）：联调。
`;

/** A suite with the second feature document and its dependencies helper. */
async function setup(t) {
  const suite = await makeSuite(t);
  const other = join(suite.suite, 'REQ001-FT02-export.md');
  writeFileSync(other, OTHER);
  assert.equal((await suite.run(['sync'])).code, 0);
  return { ...suite, other };
}

const dependsLine = (text) => text.split('\n').find((line) => /^\s*(?:>\s*)?\*\*(?:前置依赖|Depends on)\*\*/.test(line));

test('dep：a dependency is added, listed and removed, and the line of dependencies of the feature document follows', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await setup(t);
  // The dependency of a task is written as the task and what it depends on; the document had no line of dependencies, so one follows its status line.
  const before = suite.read(suite.feature).split('\n');
  const added = await suite.run(['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1']);
  assert.equal(added.code, 0, added.stderr);
  assert.equal(added.stdout, 'TASK1.2 依赖 TASK1.1\n');
  assert.equal(dependsLine(suite.read(suite.feature)), '> **前置依赖**：TASK1.2 ← TASK1.1');
  assert.deepEqual(
    suite.read(suite.feature).split('\n').filter((line) => line !== '> **前置依赖**：TASK1.2 ← TASK1.1'),
    before,
  );
  assert.equal(suite.query((db) => db.prepare("SELECT COUNT(*) AS count FROM link WHERE type = 'depends_on'").get().count), 1);
  // A dependency of a feature is written with the feature alone; adding it twice changes nothing.
  const feature = await suite.run(['dep', 'add', 'FT02', 'depends_on', 'FT01']);
  assert.equal(feature.stdout, 'FT02 依赖 FT01\n');
  assert.equal(dependsLine(suite.read(suite.other)), '> **前置依赖**：FT01');
  assert.equal((await suite.run(['dep', 'add', 'FT02', 'depends_on', 'FT01'])).stdout, 'FT02 已经依赖 FT01\n');
  // The list states every dependency, or those of one entry.
  assert.equal((await suite.run(['dep', 'list'])).stdout, 'FT02 依赖 FT01\nTASK1.2 依赖 TASK1.1\n共 2 条依赖\n');
  assert.equal((await suite.run(['dep', 'list', 'TASK1.1'])).stdout, 'TASK1.2 依赖 TASK1.1\n');
  assert.equal((await suite.run(['dep', 'list', 'FT02'])).stdout, 'FT02 依赖 FT01\n');
  // Only the line of dependencies changes in a document that has one.
  const again = suite.read(suite.feature);
  await suite.run(['dep', 'add', 'TASK1.1', 'depends_on', 'STEP2.1.1']);
  assert.equal(dependsLine(suite.read(suite.feature)), '> **前置依赖**：TASK1.1 ← STEP2.1.1、TASK1.2 ← TASK1.1');
  assert.deepEqual(
    suite.read(suite.feature).split('\n').filter((line) => !line.includes('**前置依赖**')),
    again.split('\n').filter((line) => !line.includes('**前置依赖**')),
  );
  // Taking a dependency away writes the line again, down to "none".
  assert.equal((await suite.run(['dep', 'remove', 'TASK1.1', 'depends_on', 'STEP2.1.1'])).stdout, 'TASK1.1 不再依赖 STEP2.1.1\n');
  await suite.run(['dep', 'remove', 'TASK1.2', 'depends_on', 'TASK1.1']);
  assert.equal(dependsLine(suite.read(suite.feature)), '> **前置依赖**：无');
  assert.equal((await suite.run(['dep', 'remove', 'TASK1.2', 'depends_on', 'TASK1.1'])).code, 1);
  assert.equal((await suite.run(['dep', 'add', 'TASK1.2', 'needs', 'TASK1.1'])).code, 2);
  assert.equal((await suite.run(['dep', 'add', 'TASK1.2', 'depends_on', 'TASK9.9'])).code, 1);
});

test('dep：a circle is refused and nothing is added', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await setup(t);
  assert.equal((await suite.run(['dep', 'add', 'TASK1.2', 'depends_on', 'TASK1.1'])).code, 0);
  assert.equal((await suite.run(['dep', 'add', 'TASK2.1', 'depends_on', 'TASK1.2'])).code, 0);
  // TASK1.1 is reached from TASK2.1 through TASK1.2 already: the third dependency would close a circle.
  const circle = await suite.run(['dep', 'add', 'TASK1.1', 'depends_on', 'TASK2.1']);
  assert.equal(circle.code, 1);
  assert.match(circle.stderr, /TASK2\.1 已经（直接或间接）依赖 TASK1\.1，TASK1\.1 再依赖 TASK2\.1 就会成环，没有添加/);
  assert.equal(suite.query((db) => db.prepare("SELECT COUNT(*) AS count FROM link WHERE type = 'depends_on'").get().count), 2);
  assert.equal(dependsLine(suite.read(suite.feature)), '> **前置依赖**：TASK1.2 ← TASK1.1');
  // An entry does not depend on itself.
  assert.equal((await suite.run(['dep', 'add', 'TASK1.1', 'depends_on', 'TASK1.1'])).code, 1);
});

test('dep import：the codes the lines of dependencies name become dependencies; what cannot be read and what is not registered is listed', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await setup(t);
  // A line written by hand: a code, a condition outside the suite and a code that is not registered.
  const text = suite.read(suite.other);
  writeFileSync(suite.other, text.replace('> **状态：⏳ 待开始**', '> **状态：⏳ 待开始**\n\n> **前置依赖**：FT01（登录）已合入并安装；另外需要团队版服务端 FT09；本特性自己的 TASK2.1 不算。'));
  const before = suite.read(suite.other);
  const result = await suite.run(['dep', 'import']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(
    result.stdout,
    /^\.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT02-export\.md：「前置依赖」里有识别不了的内容：登录已合入并安装另外需要团队版服务端本特性自己的不算\n\.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT02-export\.md：「前置依赖」里的 FT09 没有登记在跟踪库里\n\.asdm\/workspace\/backlogs\/REQ001\/REQ001-FT02-export\.md：「前置依赖」里的 TASK2\.1 是本特性文档自己的条目，不登记为依赖\n导入依赖 1 条；识别不了 1 处，没有登记 1 个\n$/,
  );
  assert.equal((await suite.run(['dep', 'list', 'FT02'])).stdout, 'FT02 依赖 FT01\n');
  // The documents are not changed by the import.
  assert.equal(suite.read(suite.other), before);
  // Importing again adds nothing.
  const again = await suite.run(['dep', 'import', '--req', 'REQ001']);
  assert.match(again.stdout, /导入依赖 0 条；识别不了 1 处，没有登记 1 个\n$/);
});
