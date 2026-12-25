// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { expectedFiles } from '../scripts/lib/files.mjs';
import { archiveOf } from '../scripts/lib/paths.mjs';
import { addItem, makeSuite, NEEDS_SQLITE, openStore } from './helpers.mjs';

const SUITE = '.asdm/workspace/backlogs/REQ001';
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Writes a file of the suite, making the directories it needs, and returns its path as the store writes it. */
function put(suite, relative, text = 'line\n') {
  const file = join(suite.suite, relative);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return `${SUITE}/${relative}`;
}

/** The rows of `item_file` for a code — by the source of the link, every source with `undefined` —, sorted by path. */
function linksOf(suite, code, source = 'convention') {
  const id = suite.item(code).id;
  return suite.rows('item_file').filter((row) => row.item_id === id && (source === undefined || row.source === source)).map((row) => ({ path: row.path, type: row.type, role: row.role, source: row.source, referrer: row.referrer, deleted_at: row.deleted_at, rev: row.rev })).sort((a, b) => byText(a.path, b.path));
}

/** What the rows state, with the directory of the suite left out of the paths. */
const inside = (rows) => rows.map((row) => [row.path.slice(SUITE.length + 1), row.role, row.type]);

test('关联：the files of a suite are linked to the entries they belong to by the convention of the directories, with a type by their extension; a file that disappears is marked and comes back', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  put(suite, 'artifacts/FT01/TASK1.1/TASK1.1-evidence.txt', 'first\nsecond\n');
  put(suite, 'artifacts/FT01/TASK1.1/TASK1.1-shot.png');
  put(suite, 'artifacts/FT01/TASK1.1/notes.log');
  put(suite, 'artifacts/FT01/TASK1.2-extra.md', '# extra\n');
  put(suite, 'artifacts/FT01/test-report-20260101-0000.md', '# report\n');
  put(suite, 'artifacts/FT01/screenshots.md', '# shots\n');
  put(suite, 'artifacts/FT01/other.txt');
  put(suite, 'artifacts/hotfix1/HOTFIX1.1-shot.png');
  put(suite, 'artifacts/hotfix1/notes.txt');
  // A file named for a verification step the record does not hold any more belongs to the entry itself.
  put(suite, 'artifacts/hotfix1/HOTFIX1.9-note.txt');
  put(suite, 'assets/images/arch.svg');
  put(suite, 'assets/images/logo.png');
  put(suite, 'REQ001-Draft-later.md', '# draft\n');
  const result = await suite.run(['sync']);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /^关联文件：新增 13、恢复 0、更新 0、标记删除 0\n/m);
  // The documents of the requirement, a draft and its assets.
  assert.deepEqual(inside(linksOf(suite, 'REQ001')), [
    ['REQ001-Draft-later.md', 'document', 'doc'],
    ['REQ001-Hotfix-demo.md', 'hotfix', 'doc'],
    ['REQ001-Plan-demo.md', 'plan', 'doc'],
    ['REQ001-Solution-demo.md', 'solution', 'doc'],
    ['assets/images/arch.svg', 'asset', 'image'],
    ['assets/images/logo.png', 'asset', 'image'],
    ['review-log.md', 'review-log', 'doc'],
  ]);
  // The document of the feature, and what lies at the top of the directory of its artifacts.
  assert.deepEqual(inside(linksOf(suite, 'FT01')), [
    ['REQ001-FT01-login.md', 'feature', 'doc'],
    ['artifacts/FT01/other.txt', 'evidence', 'evidence'],
    ['artifacts/FT01/screenshots.md', 'screenshots', 'report'],
    ['artifacts/FT01/test-report-20260101-0000.md', 'test-report', 'report'],
  ]);
  // The files of a task's directory belong to the task, and a file named for a task at the top of the feature belongs to that task.
  assert.deepEqual(inside(linksOf(suite, 'TASK1.1')), [
    ['artifacts/FT01/TASK1.1/TASK1.1-evidence.txt', 'evidence', 'evidence'],
    ['artifacts/FT01/TASK1.1/TASK1.1-shot.png', 'evidence', 'image'],
    ['artifacts/FT01/TASK1.1/notes.log', 'evidence', 'evidence'],
  ]);
  assert.deepEqual(inside(linksOf(suite, 'TASK1.2')), [['artifacts/FT01/TASK1.2-extra.md', 'evidence', 'report']]);
  // The files of the directory of a Hotfix entry belong to it, and a file named for one of its verification steps to that step.
  assert.deepEqual(inside(linksOf(suite, 'HOTFIX1')), [
    ['artifacts/hotfix1/HOTFIX1.9-note.txt', 'evidence', 'evidence'],
    ['artifacts/hotfix1/notes.txt', 'evidence', 'evidence'],
  ]);
  assert.deepEqual(inside(linksOf(suite, 'HOTFIX1.1')), [['artifacts/hotfix1/HOTFIX1.1-shot.png', 'evidence', 'image']]);
  // A file the convention covers is linked once, by the convention alone, and nothing else is linked yet.
  const conventions = suite.rows('item_file').filter((row) => row.source === 'convention');
  assert.equal(conventions.length, 18);
  assert.ok(conventions.every((row) => row.referrer === '' && row.deleted_at === null && row.rev === 1));
  // The documents the templates made link to each other already: the Plan to the feature document and to the Hotfix record.
  assert.ok(suite.rows('item_file').filter((row) => row.source === 'link').every((row) => row.deleted_at === null));
  // A file that disappears gets its time of deletion and comes back with the same record.
  const before = linksOf(suite, 'TASK1.1').find((row) => row.path.endsWith('notes.log'));
  rmSync(join(suite.suite, 'artifacts/FT01/TASK1.1/notes.log'));
  const gone = await suite.run(['sync']);
  assert.match(gone.stdout, /^关联文件：新增 0、恢复 0、更新 0、标记删除 1\n/m);
  assert.equal(linksOf(suite, 'TASK1.1').filter((row) => row.deleted_at === null).length, 2);
  put(suite, 'artifacts/FT01/TASK1.1/notes.log');
  const back = await suite.run(['sync']);
  assert.match(back.stdout, /^关联文件：新增 0、恢复 1、更新 0、标记删除 0\n/m);
  const after = linksOf(suite, 'TASK1.1');
  assert.equal(after.length, 3);
  assert.equal(after.find((row) => row.path.endsWith('notes.log')).rev, before.rev + 2);
  // The files are listed by their type.
  const listed = await suite.run(['files', 'TASK1.1']);
  assert.equal(listed.stdout, `证据：\n- ${SUITE}/artifacts/FT01/TASK1.1/TASK1.1-evidence.txt（证据；按目录约定）\n- ${SUITE}/artifacts/FT01/TASK1.1/notes.log（证据；按目录约定）\n图片：\n- ${SUITE}/artifacts/FT01/TASK1.1/TASK1.1-shot.png（证据；按目录约定）\n`);
});

test('关联：a link in a document registers the file it reaches, with the document that refers to it; what reaches no file is not registered and is reported', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const evidence = put(suite, 'artifacts/FT01/TASK1.1/TASK1.1-evidence.txt', 'evidence\n');
  const shot = put(suite, 'artifacts/FT01/TASK1.1/TASK1.1-shot.png');
  const log = put(suite, 'artifacts/FT01/TASK1.1/notes.log');
  put(suite, 'assets/images/logo.png');
  // A relative link in the feature document, a link that climbs up in the report, an image in the Plan, and what is not a link: code, another site and a directory.
  const feature = `${SUITE}/REQ001-FT01-login.md`;
  const planPath = `${SUITE}/REQ001-Plan-demo.md`;
  const report = put(suite, 'artifacts/FT01/test-report-20260101-0000.md', `# Report\n\n![the shot](TASK1.1/TASK1.1-shot.png)\n\n[the plan](../../REQ001-Plan-demo.md)\n\n[ref]: TASK1.1/notes.log\n`);
  writeFileSync(suite.feature, `${suite.read(suite.feature)}\nSee [the evidence](artifacts/FT01/TASK1.1/TASK1.1-evidence.txt) and [the shots directory](artifacts/FT01/).\n\n\`\`\`md\n[fenced](${log})\n\`\`\`\n\nThe syntax \`[inline](${log})\` and [the site](https://asdm.ai/x) and [a missing file](artifacts/FT01/nope.txt) and [the plan](./REQ001-Plan-demo.md).\n`);
  writeFileSync(join(suite.suite, 'REQ001-Plan-demo.md'), `${suite.read(join(suite.suite, 'REQ001-Plan-demo.md'))}\n![logo](assets/images/logo.png)\n`);
  assert.equal((await suite.run(['sync'])).code, 0);
  // The feature and the report refer to files: each link is recorded with the entry of the document and the document as the referrer.
  const byRow = (a, b) => byText(a.join('|'), b.join('|'));
  assert.deepEqual(linksOf(suite, 'FT01', 'link').map((row) => [row.referrer, row.path, row.role]).sort(byRow), [
    // In the order of the paths.
    [feature, planPath, 'plan'],
    [feature, evidence, 'evidence'],
    [report, planPath, 'plan'],
    [report, shot, 'evidence'],
    [report, log, 'evidence'],
  ].sort(byRow));
  // The image of the Plan is referred to by the requirement itself.
  assert.deepEqual(linksOf(suite, 'REQ001', 'link').filter((row) => row.path.endsWith('logo.png')).map((row) => [row.path, row.role, row.referrer]), [[`${SUITE}/assets/images/logo.png`, 'asset', planPath]]);
  // What lies in code is not a link, a directory is no file, and a missing file is not registered.
  assert.equal(linksOf(suite, 'FT01', 'link').some((row) => row.path === log && row.referrer === feature), false);
  assert.equal(suite.rows('item_file').some((row) => row.path.endsWith('/nope.txt')), false);
  // The link that reaches no file is reported, with the document that holds it.
  const check = await suite.run(['check']);
  assert.equal(check.code, 1);
  assert.equal(check.stdout.split('\n').filter((line) => line.startsWith('- ')).length, 1);
  assert.ok(check.stdout.includes(`- ${feature}：指向 artifacts/FT01/nope.txt 的链接没有可以打开的文件\n`));
  // The files of the feature state the documents that refer to them.
  const files = await suite.run(['files', 'FT01']);
  assert.ok(files.stdout.includes(`- ${shot}（证据；文档里的链接；引用它的文档：${report}）\n`));
  assert.ok(files.stdout.includes(`- ${evidence}（证据；文档里的链接；引用它的文档：${feature}）\n`));
  // When the report loses its links the links are marked as deleted.
  writeFileSync(join(suite.root, report), '# Report\n');
  const again = await suite.run(['sync']);
  assert.match(again.stdout, /^关联文件：新增 0、恢复 0、更新 0、标记删除 3\n/m);
});

test('关联：a file no convention covers is linked by a command and unlinked again; check reports what cannot be attributed and Git LFS pointers', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  // A file outside the conventions of the suite, and a directory and a file inside it that no convention covers.
  mkdirSync(join(suite.root, 'docs'), { recursive: true });
  writeFileSync(join(suite.root, 'docs', 'notes.md'), '# notes\n');
  put(suite, 'stray.txt');
  put(suite, 'artifacts/FT01/unknown/x.txt');
  put(suite, 'artifacts/FT01/TASK1.1/TASK1.1-pointer.png', 'version https://git-lfs.github.com/spec/v1\noid sha256:1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef\nsize 123\n');
  const check = await suite.run(['check']);
  assert.equal(check.code, 1);
  assert.match(check.stdout, /^文档问题（3）\n/);
  for (const line of [
    '- .asdm/workspace/backlogs/REQ001/stray.txt：无法归属的文件或目录，不在目录约定覆盖的范围内；用 asdm-backlogs attach 登记',
    '- .asdm/workspace/backlogs/REQ001/artifacts/FT01/unknown：无法归属的文件或目录，不在目录约定覆盖的范围内；用 asdm-backlogs attach 登记',
    '- .asdm/workspace/backlogs/REQ001/artifacts/FT01/TASK1.1/TASK1.1-pointer.png：Git LFS 对象还没有下载，文件是指针文本',
  ]) {
    assert.ok(check.stdout.includes(`${line}\n`), line);
  }
  // A file no convention covers is linked to an entry by a command.
  const attached = await suite.run(['attach', 'TASK1.2', 'docs/notes.md', '--role', 'evidence']);
  assert.equal(attached.code, 0, attached.stderr);
  assert.equal(attached.stdout, 'TASK1.2：登记 docs/notes.md\n');
  assert.deepEqual(linksOf(suite, 'TASK1.2', 'explicit').map((row) => [row.path, row.role, row.type, row.referrer]), [['docs/notes.md', 'evidence', 'doc', '']]);
  // The link of a command stays through a run of sync, and is listed and shown.
  assert.equal((await suite.run(['sync'])).code, 0);
  assert.equal(linksOf(suite, 'TASK1.2', 'explicit').length, 1);
  assert.equal((await suite.run(['files', 'TASK1.2'])).stdout, '文档：\n- docs/notes.md（证据；命令登记）\n');
  assert.match((await suite.run(['show', 'TASK1.2'])).stdout, /^关联文件：\n文档：\n- docs\/notes\.md（证据；命令登记）\n变迁：\n/m);
  assert.equal((await suite.run(['attach', 'TASK1.2', 'docs/none.md'])).code, 1);
  assert.equal((await suite.run(['attach', 'TASK1.2', 'docs/notes.md', '--role', 'proof'])).code, 2);
  // What a command linked is unlinked by a command.
  const detached = await suite.run(['detach', 'TASK1.2', 'docs/notes.md']);
  assert.equal(detached.stdout, 'TASK1.2：取消登记 docs/notes.md\n');
  assert.equal(linksOf(suite, 'TASK1.2', 'explicit')[0].deleted_at !== null, true);
  assert.equal((await suite.run(['detach', 'TASK1.2', 'docs/notes.md'])).code, 1);
  assert.equal((await suite.run(['files', 'TASK1.2'])).stdout, 'TASK1.2：没有关联的文件\n');
  // Linking the file again restores its record.
  await suite.run(['attach', 'TASK1.2', 'docs/notes.md']);
  assert.equal(linksOf(suite, 'TASK1.2', 'explicit').length, 1);
  assert.equal(linksOf(suite, 'TASK1.2', 'explicit')[0].deleted_at, null);
});

test('关联：check leaves out a file or a directory of the suite that no convention covers once a command linked it, and reports it again once the link is taken away', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const stray = put(suite, 'stray.txt');
  // A directory no convention covers is reported as a whole, not entered.
  put(suite, 'artifacts/FT01/unknown/x.txt');
  const unknownDir = `${SUITE}/artifacts/FT01/unknown`;
  const word = '无法归属的文件或目录，不在目录约定覆盖的范围内；用 asdm-backlogs attach 登记';
  const reported = (out) => out.split("\n").filter((line) => line.includes(word)).map((line) => line.slice(2, -word.length - 1)).sort(byText);
  const both = [stray, unknownDir].sort(byText);
  // What no convention covers is reported until a command links it.
  const before = await suite.run(['check']);
  assert.equal(before.code, 1);
  assert.deepEqual(reported(before.stdout), both);
  for (const path of [stray, unknownDir]) assert.equal((await suite.run(['attach', 'REQ001', path])).code, 0);
  const after = await suite.run(['check']);
  assert.equal(after.code, 0, after.stdout);
  assert.deepEqual(reported(after.stdout), []);
  // A run of sync leaves the links of a command alone, and the report stays clear.
  assert.equal((await suite.run(['sync'])).code, 0);
  assert.deepEqual(reported((await suite.run(['check'])).stdout), []);
  const files = await suite.run(['files', 'REQ001']);
  for (const path of [stray, unknownDir]) assert.ok(files.stdout.includes(`- ${path}（`), path);
  // What a command linked is unlinked by a command: the report names it again.
  for (const path of [stray, unknownDir]) assert.equal((await suite.run(['detach', 'REQ001', path])).code, 0);
  const again = await suite.run(['check']);
  assert.equal(again.code, 1);
  assert.deepEqual(reported(again.stdout), both);
});

const SAMPLE = fileURLToPath(new URL('./fixtures/suite-zh/REQ001/', import.meta.url));

/**
 * A store that holds the entries of the sample suite on the layout of feature
 * 4G — read by `scanSuite` — and a workspace in a temporary directory whose
 * suite is a copy of the sample. `put` writes a file of the suite and returns
 * its path as the store writes it.
 */
function newLayout(t) {
  const root = mkdtempSync(join(tmpdir(), 'asdm-backlogs-files-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(SAMPLE, join(root, SUITE), { recursive: true });
  const db = openStore();
  const byCode = new Map();
  const add = (kind, code, parentId) => {
    // A requirement is its own root.
    const row = addItem(db, { kind, code, path: SUITE, rootId: byCode.get('REQ001')?.id, parentId });
    byCode.set(code, row);
    return row;
  };
  const req = add('req', 'REQ001', null);
  const feature = add('ft', 'FT01', req.id);
  const task = (code) => add('task', code, feature.id);
  task('TASK1.1');
  task('TASK1.2');
  add('step', 'STEP1.1.1', byCode.get('TASK1.1').id);
  const hotfix = add('hotfix', 'HOTFIX1', req.id);
  add('step', 'HOTFIX1.1', hotfix.id);
  const put = (relative, text = 'line\n') => {
    const file = join(root, SUITE, relative);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    return `${SUITE}/${relative}`;
  };
  return { db, root, put, item: (code) => byCode.get(code) };
}

/** The rows of the convention for a code — the path without the directory of the suite, the role and the type —, sorted by path. */
function conventionOf(suite, code) {
  const id = suite.item(code).id;
  return expectedFiles(suite.db, suite.root, SUITE).rows.filter((row) => row.source === 'convention' && row.itemId === id).map((row) => [row.path.slice(SUITE.length + 1), row.role, row.type]).sort(byText);
}

test('约定（新布局）：in the directory of a feature the overview belongs to the feature and the document of a task to the task; its artifacts are attributed as before', { skip: NEEDS_SQLITE }, (t) => {
  const suite = newLayout(t);
  suite.put('FT01/artifacts/TASK1.1/TASK1.1-evidence.txt', 'first\nsecond\n');
  suite.put('FT01/artifacts/TASK1.1/TASK1.1-shot.png');
  suite.put('FT01/artifacts/TASK1.1/notes.log');
  suite.put('FT01/artifacts/TASK1.2-extra.md', '# extra\n');
  suite.put('FT01/artifacts/test-report-20260101-0000.md', '# report\n');
  suite.put('FT01/artifacts/screenshots.md', '# shots\n');
  suite.put('FT01/artifacts/other.txt');
  assert.deepEqual(conventionOf(suite, 'FT01'), [
    ['FT01/REQ001-FT01-login.md', 'feature', 'doc'],
    ['FT01/artifacts/other.txt', 'evidence', 'evidence'],
    ['FT01/artifacts/screenshots.md', 'screenshots', 'report'],
    ['FT01/artifacts/test-report-20260101-0000.md', 'test-report', 'report'],
  ]);
  // The document of a task belongs to the task; the files of the directory of a task and a file named for it belong to it too.
  assert.deepEqual(conventionOf(suite, 'TASK1.1'), [
    ['FT01/TASK1.1-build-page.md', 'document', 'doc'],
    ['FT01/artifacts/TASK1.1/TASK1.1-evidence.txt', 'evidence', 'evidence'],
    ['FT01/artifacts/TASK1.1/TASK1.1-report.md', 'evidence', 'report'],
    ['FT01/artifacts/TASK1.1/TASK1.1-shot.png', 'evidence', 'image'],
    ['FT01/artifacts/TASK1.1/notes.log', 'evidence', 'evidence'],
  ]);
  assert.deepEqual(conventionOf(suite, 'TASK1.2'), [
    ['FT01/TASK1.2-integrate.md', 'document', 'doc'],
    ['FT01/artifacts/TASK1.2-extra.md', 'evidence', 'report'],
  ]);
  // A step holds no file of its own: the files in the directory of its task belong to the task.
  assert.deepEqual(conventionOf(suite, 'STEP1.1.1'), []);
});

test('约定（新布局）：under hotfix/ the document of an entry belongs to it, any other document to the requirement, and the files in its directory of artifacts to the entry or to the step a file is named for', { skip: NEEDS_SQLITE }, (t) => {
  const suite = newLayout(t);
  suite.put('hotfix/README.md', '# Hotfix 记录的说明\n');
  suite.put('hotfix/artifacts/HOTFIX1/HOTFIX1.1-shot.png');
  suite.put('hotfix/artifacts/HOTFIX1/notes.txt');
  // A file named for a verification step the suite does not hold belongs to the entry itself.
  suite.put('hotfix/artifacts/HOTFIX1/HOTFIX1.9-note.txt');
  suite.put('artifacts/runtime/big.log');
  suite.put('assets/images/logo.png');
  assert.deepEqual(conventionOf(suite, 'HOTFIX1'), [
    ['hotfix/HOTFIX1-narrow-columns.md', 'hotfix', 'doc'],
    ['hotfix/artifacts/HOTFIX1/HOTFIX1.9-note.txt', 'evidence', 'evidence'],
    ['hotfix/artifacts/HOTFIX1/notes.txt', 'evidence', 'evidence'],
  ]);
  assert.deepEqual(conventionOf(suite, 'HOTFIX1.1'), [['hotfix/artifacts/HOTFIX1/HOTFIX1.1-shot.png', 'evidence', 'image']]);
  // The Plan, the Solution, the other documents under hotfix/, the assets and the runtime artifacts belong to the requirement.
  const requirement = conventionOf(suite, 'REQ001');
  for (const row of [
    ['REQ001-Plan-demo.md', 'plan', 'doc'],
    ['REQ001-Solution-demo.md', 'solution', 'doc'],
    ['hotfix/README.md', 'document', 'doc'],
    ['artifacts/runtime/big.log', 'evidence', 'evidence'],
    ['assets/images/logo.png', 'asset', 'image'],
  ]) {
    assert.ok(requirement.some((found) => found.join('|') === row.join('|')), row.join('|'));
  }
  assert.equal(requirement.some((row) => row[0].startsWith('hotfix/HOTFIX1-')), false);
});

test('约定（新布局）：a link in the document of a task reaches the file with the task as the one who refers to it; what no convention covers is reported', { skip: NEEDS_SQLITE }, (t) => {
  const suite = newLayout(t);
  const evidence = suite.put('FT01/artifacts/TASK1.1/TASK1.1-evidence.txt', 'evidence\n');
  const shot = suite.put('FT01/artifacts/TASK1.2/TASK1.2-shot.png');
  const task = `${SUITE}/FT01/TASK1.1-build-page.md`;
  const document = join(suite.root, task);
  writeFileSync(document, `${readFileSync(document, 'utf8')}\nSee [the evidence](artifacts/TASK1.1/TASK1.1-evidence.txt), [the shot](artifacts/TASK1.2/TASK1.2-shot.png) and [the overview](./REQ001-FT01-login.md).\n`);
  const result = expectedFiles(suite.db, suite.root, SUITE);
  const links = (code) => result.rows.filter((row) => row.source === 'link' && row.itemId === suite.item(code).id).map((row) => [row.referrer.slice(SUITE.length + 1), row.path.slice(SUITE.length + 1), row.role]).sort(byText);
  // The entry of the document that holds the link is the one who refers to the file, whichever entry the file belongs to; the role is the one the file takes for its own entry.
  assert.deepEqual(links('TASK1.1'), [
    [task.slice(SUITE.length + 1), 'FT01/REQ001-FT01-login.md', 'feature'],
    [task.slice(SUITE.length + 1), evidence.slice(SUITE.length + 1), 'evidence'],
    [task.slice(SUITE.length + 1), shot.slice(SUITE.length + 1), 'evidence'],
  ]);
  // The overview holds no link of its own.
  assert.deepEqual(links('FT01'), []);
  // Directories and files no convention covers are reported and not entered.
  suite.put('FT01/artifacts/unknown/x.txt');
  suite.put('hotfix/unknown/y.txt');
  suite.put('FT01/notes.txt');
  const unknown = expectedFiles(suite.db, suite.root, SUITE).unattributed.map((found) => found.slice(SUITE.length + 1)).sort(byText);
  assert.deepEqual(unknown, ['FT01/artifacts/unknown', 'FT01/notes.txt', 'hotfix/unknown']);
});

test('定位：the directory of artifacts of an entry is named by its code, relative to the directory of its requirement', () => {
  assert.equal(archiveOf('FT01'), 'FT01/artifacts');
  assert.equal(archiveOf('TASK1.1'), 'FT01/artifacts/TASK1.1');
  assert.equal(archiveOf('STEP1.1.2'), 'FT01/artifacts/TASK1.1');
  // An inserted feature and an inserted task keep their letters.
  assert.equal(archiveOf('FT04D'), 'FT04D/artifacts');
  assert.equal(archiveOf('TASK4D.5A'), 'FT04D/artifacts/TASK4D.5A');
  assert.equal(archiveOf('STEP4D.5A.1'), 'FT04D/artifacts/TASK4D.5A');
  assert.equal(archiveOf('HOTFIX34'), 'hotfix/artifacts/HOTFIX34');
  assert.equal(archiveOf('HOTFIX34.2'), 'hotfix/artifacts/HOTFIX34');
  assert.equal(archiveOf('REQ001'), null);
  assert.equal(archiveOf('not a code'), null);
});
