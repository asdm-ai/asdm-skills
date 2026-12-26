// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { expectedFiles } from '../scripts/lib/files.mjs';
import { openDatabase } from '../scripts/lib/schema.mjs';
import { archiveOf } from '../scripts/lib/paths.mjs';
import { addItem, call, makeSuite, NEEDS_SQLITE, openStore } from './helpers.mjs';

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

test('关联（新布局）：the files of a suite are linked to the entries they belong to by the convention of the directories, with a type by their extension; a file that disappears is marked and comes back', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const linked = (code, source) => suite.rows('item_file').filter((row) => row.item_id === suite.item(code).id && (source === undefined || row.source === source)).map((row) => [row.path.slice(SUITE.length + 1), row.role, row.type, row.source]).sort(byText);
  // The overview of the feature, the documents of the tasks, the Hotfix entry, the documents of the requirement and the files under the directories of artifacts.
  assert.deepEqual(linked('FT01'), [['FT01/REQ001-FT01-login.md', 'feature', 'doc', 'convention']]);
  assert.deepEqual(linked('TASK1.1'), [
    ['FT01/TASK1.1-build-page.md', 'document', 'doc', 'convention'],
    ['FT01/artifacts/TASK1.1/TASK1.1-report.md', 'evidence', 'report', 'convention'],
  ]);
  assert.deepEqual(linked('HOTFIX1'), [['hotfix/HOTFIX1-narrow-columns.md', 'hotfix', 'doc', 'convention']]);
  // The Plan, the Solution, the reference document and the decision belong to the requirement; a document that links to another links it as well.
  const ofRequirement = linked('REQ001').map((row) => [row[0], row[3]]);
  assert.deepEqual(ofRequirement.filter((row) => row[1] === 'convention'), [
    ['REQ001-Plan-demo.md', 'convention'],
    ['REQ001-Solution-demo.md', 'convention'],
    ['REQ001-reference.md', 'convention'],
    ['decisions/DECISION1-confirm-sample.md', 'convention'],
  ]);
  // A file of evidence appears, is linked, disappears and is marked; it comes back and is restored.
  const evidence = join(suite.suite, 'FT01', 'artifacts', 'TASK1.2', 'TASK1.2-notes.txt');
  mkdirSync(dirname(evidence), { recursive: true });
  writeFileSync(evidence, 'notes\n');
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  assert.ok(linked('TASK1.2').some((row) => row[0] === 'FT01/artifacts/TASK1.2/TASK1.2-notes.txt'));
  const id = suite.rows('item_file').find((row) => row.path.endsWith('TASK1.2-notes.txt')).id;
  rmSync(evidence);
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  assert.notEqual(suite.rows('item_file').find((row) => row.id === id).deleted_at, null);
  writeFileSync(evidence, 'notes\n');
  assert.equal((await call(suite.root, ['sync'])).code, 0);
  assert.equal(suite.rows('item_file').find((row) => row.id === id).deleted_at, null);
});

/** What no convention of the directories covers, as `check` reports it. */
function unattributedOf(suite) {
  const db = openDatabase(suite.store, { readOnly: true });
  try {
    return expectedFiles(db, suite.root, SUITE).unattributed;
  } finally {
    db.close();
  }
}

test('登记：a file no convention covers is registered with an entry by attach — in the `files` of its frontmatter —, listed by files, and taken away by detach; what no convention covers is reported until it is registered', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  const file = join(suite.suite, 'notes', 'x.txt');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, 'x\n');
  const relative = `${SUITE}/notes/x.txt`;
  // The file cannot be attributed until a command registers it.
  assert.ok(unattributedOf(suite).includes(`${SUITE}/notes`));
  // A file has to lie in the directory of the requirement.
  const outside = await call(suite.root, ['attach', 'REQ001', 'README.md']);
  assert.equal(outside.code, 1);
  assert.ok(outside.stderr.includes('README.md 不在需求 REQ001 的目录里'), outside.stderr);
  const missing = await call(suite.root, ['attach', 'REQ001', `${SUITE}/notes/none.txt`]);
  assert.equal(missing.code, 1);
  // The registration is written into the frontmatter of the requirement — its Plan.
  const attached = await call(suite.root, ['attach', 'REQ001', relative]);
  assert.equal(attached.code, 0, attached.stderr);
  assert.equal(attached.stdout.trim(), `REQ001：登记 ${relative}`);
  assert.match(readFileSync(suite.plan, 'utf8'), /files:\n  - "notes\/x\.txt"\n/);
  const again = await call(suite.root, ['attach', 'REQ001', relative]);
  assert.equal(again.code, 1);
  assert.ok(again.stderr.includes(`REQ001 已经登记了 ${relative}`), again.stderr);
  // A file the convention links already needs no registration.
  const plan = await call(suite.root, ['attach', 'REQ001', `${SUITE}/REQ001-Plan-demo.md`]);
  assert.equal(plan.code, 1);
  assert.ok(plan.stderr.includes('REQ001 已经按目录约定关联了'), plan.stderr);
  // The file is linked to the entry as a command registered it, and no longer reported as unattributed.
  const explicit = suite.rows('item_file').filter((row) => row.item_id === suite.item('REQ001').id && row.source === 'explicit');
  assert.deepEqual(explicit.map((row) => row.path), [relative]);
  const listed = await call(suite.root, ['files', 'REQ001']);
  assert.ok(listed.stdout.includes(`${relative}（证据；命令登记）`), listed.stdout);
  assert.equal(unattributedOf(suite).includes(`${SUITE}/notes`), false);
  // Taking the registration away takes the link with it and the file is reported again.
  const detached = await call(suite.root, ['detach', 'REQ001', relative]);
  assert.equal(detached.code, 0, detached.stderr);
  assert.equal(detached.stdout.trim(), `REQ001：取消登记 ${relative}`);
  assert.equal(readFileSync(suite.plan, 'utf8').includes('notes/x.txt'), false);
  assert.deepEqual(suite.rows('item_file').filter((row) => row.source === 'explicit'), []);
  assert.ok(unattributedOf(suite).includes(`${SUITE}/notes`));
  const none = await call(suite.root, ['detach', 'REQ001', relative]);
  assert.equal(none.code, 1);
  assert.ok(none.stderr.includes(`REQ001 没有登记 ${relative}`), none.stderr);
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
    // The evidence the tool captured for the record of its step, as the sample states it.
    ['FT01/artifacts/TASK1.2/TASK1.2-verify-STEP1.2.1-20261225-1120.log', 'evidence', 'evidence'],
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

test('paths：states the document and the directory of artifacts of an entry — a requirement by its Plan and its directory, a feature, a task and a Hotfix entry', { skip: NEEDS_SQLITE }, async (t) => {
  const suite = await makeSuite(t);
  for (const [code, doc, archive] of [
    ['REQ001', `${SUITE}/REQ001-Plan-demo.md`, SUITE],
    ['FT01', `${SUITE}/FT01/REQ001-FT01-login.md`, `${SUITE}/FT01/artifacts`],
    ['TASK1.1', `${SUITE}/FT01/TASK1.1-build-page.md`, `${SUITE}/FT01/artifacts/TASK1.1`],
    ['STEP1.1.1', `${SUITE}/FT01/TASK1.1-build-page.md`, `${SUITE}/FT01/artifacts/TASK1.1`],
    ['HOTFIX1', `${SUITE}/hotfix/HOTFIX1-narrow-columns.md`, `${SUITE}/hotfix/artifacts/HOTFIX1`],
  ]) {
    const result = await call(suite.root, ['paths', code]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, `DOC=${doc}\nARCHIVE=${archive}\n`, code);
  }
  assert.equal((await call(suite.root, ['paths', 'TASK9.9'])).code, 1);
  assert.equal((await call(suite.root, ['paths'])).code, 2);
});
