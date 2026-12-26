// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { compileAgentsMd, DATA_IGNORE_RULES, ensureDataIgnored, MANIFEST_KIND, missingDataRules, readManifest } from '../scripts/lib/manifest.mjs';
import { findWorkspaceRoot, storePath, workspacePaths } from '../scripts/lib/paths.mjs';
import { listRows, openDatabase, setMeta } from '../scripts/lib/schema.mjs';
import { openWorkspace, workspaceOf } from '../scripts/lib/workspace.mjs';
import { call, makeBareDirectory, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

const DATA_FILES = ['backlogs.db', 'backlogs.jsonl', 'settings.json'];

/** Whether Git is there; a test that needs it is skipped when it is not. */
const NEEDS_GIT = spawnSync('git', ['--version']).error ? 'git is not available' : false;

/** Makes the management area of a workspace a Git repository with one commit. */
function gitArea(root) {
  const area = join(root, '.asdm');
  execFileSync('git', ['-C', area, 'init', '-q']);
  return area;
}

/** The `meta` table of the store of a workspace, read only and closed again. */
function metaOf(root) {
  const db = openDatabase(workspacePaths(root).store, { readOnly: true });
  try {
    return Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((row) => [row.key, row.value]));
  } finally {
    db.close();
  }
}

test('定位：the root of a workspace is found from a directory below it', (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  mkdirSync(join(root, 'repos', 'demo'), { recursive: true });
  assert.equal(findWorkspaceRoot(join(root, 'repos', 'demo', 'src', 'deep')), root);
  assert.equal(findWorkspaceRoot(root), root);
});

test('定位：there is no workspace root without a management area', (t) => {
  const { dir, remove } = makeBareDirectory();
  t.after(remove);
  assert.equal(findWorkspaceRoot(dir), null);
});

test('定位：a path under the root is named relative to it with forward slashes', (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  assert.equal(storePath(root, join(root, '.asdm', 'workspace', 'backlogs', 'REQ001')), '.asdm/workspace/backlogs/REQ001');
  assert.equal(storePath(root, root), '.');
  assert.equal(storePath(root, workspacePaths(root).store), '.asdm/workspace/.data/backlogs.db');
});

test('补齐：missing directories, memory files and the manifest are completed', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const result = await call(join(root, 'repos'), ['init', '--lang', 'zh-CN']);
  assert.equal(result.code, 0, result.stderr);
  for (const entry of ['artifacts', 'services', 'repos', 'worktrees', '.asdm/workspace/backlogs', '.asdm/memory/project.md', '.asdm/memory/conventions.md', '.asdm/memory/lessons.md', '.asdm/config.json', ...DATA_FILES.map((file) => `.asdm/workspace/.data/${file}`)]) {
    assert.ok(existsSync(join(root, entry)), entry);
  }
  // The line of what was completed names the two directories of the workspace root as well.
  assert.match(result.stdout, /^补齐：artifacts、services、repos、worktrees、\.asdm\/workspace、/m);
  const manifest = readManifest(join(root, '.asdm', 'config.json'));
  assert.equal(manifest.kind, MANIFEST_KIND);
  assert.deepEqual(manifest.repos, []);
  assert.match(readFileSync(join(root, '.asdm', 'memory', 'lessons.md'), 'utf8'), /^# Lessons\n\n/);
  assert.match(result.stdout, /工作语言：zh-CN；模式：个人模式/);
});

test('没有 .asdm：init stops with a hint and creates nothing', async (t) => {
  const { dir, remove } = makeBareDirectory();
  t.after(remove);
  const result = await call(dir, ['init', '--lang', 'zh-CN']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /no \.asdm directory in or above/);
  // The hint names the two ways of getting a management area.
  assert.match(result.stderr, /git clone <remote-url> \.asdm/);
  assert.match(result.stderr, /asdm-backlogs init --init-git/);
  assert.deepEqual(readdirSync(dir), []);
});

test('语言：the language is written to the store and to the settings', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const first = await call(root, ['init', '--lang', 'en-US']);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /Working language: en-US; Mode: personal mode/);
  const meta = metaOf(root);
  assert.equal(meta.lang, 'en-US');
  assert.equal(meta.mode, 'personal');
  assert.match(meta.backlogs_id, /^[0-9a-f-]{36}$/);
  assert.equal(meta.schema_version, '6');
  assert.deepEqual(JSON.parse(readFileSync(join(root, '.asdm', 'workspace', '.data', 'settings.json'), 'utf8')), { lang: 'en-US', workspace: { name: basename(root), description: '' } });
  // The directory the skill is initialized in is recorded in the local store, and the workspace is shown with the name saved for it and that directory.
  assert.equal(meta.workspace_root, resolve(root));
  const workspace = openWorkspace({ cwd: root });
  try {
    assert.deepEqual(workspaceOf(workspace), { name: basename(root), description: '', root: resolve(root) });
  } finally {
    workspace.close();
  }
  // The language is changed when it is given again.
  const second = await call(root, ['init', '--lang', 'zh-CN']);
  assert.equal(second.code, 0, second.stderr);
  assert.equal(metaOf(root).lang, 'zh-CN');
  assert.equal(metaOf(root).backlogs_id, meta.backlogs_id);
});

test('语言：an unknown language is a usage error and nothing is created', async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const result = await call(root, ['init', '--lang', 'fr']);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /unknown language: fr/);
  assert.equal(existsSync(join(root, '.asdm', 'workspace')), false);
});

test('询问：the language is asked for when the workspace states none', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const stdin = new PassThrough();
  const pending = call(root, ['init'], { stdin });
  stdin.end('fr\nen-US\n');
  const result = await pending;
  assert.equal(result.code, 0, result.stderr);
  assert.equal(metaOf(root).lang, 'en-US');
  // The question was printed twice: once before the unknown answer and once again.
  assert.equal((result.stdout.match(/Working language（/g) ?? []).length, 2);
  assert.equal((result.stdout.match(/There is no such language/g) ?? []).length, 1);
  assert.match(result.stdout, /Working language: en-US/);
  // A workspace that states its language is not asked again.
  const again = await call(root, ['init']);
  assert.equal(again.code, 0, again.stderr);
  assert.equal((again.stdout.match(/Working language（/g) ?? []).length, 0);
});

test('忽略规则：the rules of the data files are added once', (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const file = join(root, '.asdm', '.gitignore');
  assert.deepEqual(ensureDataIgnored(file), [...DATA_IGNORE_RULES]);
  assert.deepEqual(ensureDataIgnored(file), []);
  assert.equal((readFileSync(file, 'utf8').match(/workspace\/\.data\/\*\.db/g) ?? []).length, 1);
  // A file that holds the rules in another wording and order is left as it is.
  const present = '.DS_Store\n\n# comment\n*.db-wal\nworkspace/.data/*.db\nworkspace/.data/backlogs.lock\n*.db-shm\n';
  writeFileSync(file, present);
  assert.deepEqual(missingDataRules(present), []);
  assert.deepEqual(ensureDataIgnored(file), []);
  assert.equal(readFileSync(file, 'utf8'), present);
  // The file of a workspace made before REQ000 HOTFIX35 still names the file of the access token the board had: the rule stays and nothing is added.
  const earlier = '# asdm-backlogs 个人模式的本地数据：SQLite 跟踪库、写入时的锁文件与看板的访问令牌不入库，文本账本入库\nworkspace/.data/*.db\n*.db-wal\n*.db-shm\nworkspace/.data/board-token\nworkspace/.data/backlogs.lock\n';
  writeFileSync(file, earlier);
  assert.deepEqual(ensureDataIgnored(file), []);
  assert.equal(readFileSync(file, 'utf8'), earlier);
  // A file without a final newline gets one before the block.
  writeFileSync(file, '.DS_Store');
  ensureDataIgnored(file);
  assert.match(readFileSync(file, 'utf8'), /^\.DS_Store\n\n# /);
});

test('重复运行：a second init keeps the identifier, the files that exist and the rules', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  assert.equal((await call(root, ['init', '--lang', 'zh-CN'])).code, 0);
  const before = metaOf(root);
  const conventions = join(root, '.asdm', 'memory', 'conventions.md');
  writeFileSync(conventions, '# Conventions\n\nMy conventions.\n');
  // The two directories of the workspace root are there; what was put into them stays.
  mkdirSync(join(root, 'repos', 'demo'));
  writeFileSync(join(root, 'worktrees', 'keep.txt'), 'kept\n');
  const gitignore = readFileSync(join(root, '.asdm', '.gitignore'), 'utf8');
  const second = await call(root, ['init']);
  assert.equal(second.code, 0, second.stderr);
  assert.match(second.stdout, /补齐：无/);
  assert.deepEqual(metaOf(root), before);
  assert.equal(readFileSync(conventions, 'utf8'), '# Conventions\n\nMy conventions.\n');
  assert.ok(existsSync(join(root, 'repos', 'demo')));
  assert.equal(readFileSync(join(root, 'worktrees', 'keep.txt'), 'utf8'), 'kept\n');
  assert.equal(readFileSync(join(root, '.asdm', '.gitignore'), 'utf8'), gitignore);
});

test('Git 仓库：a management area that is not a repository is pointed out and the rest is completed', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const result = await call(root, ['init', '--lang', 'zh-CN']);
  assert.equal(result.code, 0, result.stderr);
  // The note is the last line of the report and names the two ways of getting a repository.
  const lines = result.stdout.trimEnd().split('\n');
  assert.match(lines.at(-1), /^提示：\.asdm 本身不是 Git 仓库，跟踪数据与文档只保存在本机；.*asdm-backlogs init --init-git.*接入远端的管理区仓库。$/);
  assert.equal(existsSync(join(root, '.asdm', '.git')), false);
  // The rest of the command was carried out as before.
  for (const entry of ['.asdm/workspace/.data/backlogs.db', '.asdm/workspace/.data/settings.json', '.asdm/workspace/.data/backlogs.jsonl', 'AGENTS.md']) {
    assert.ok(existsSync(join(root, entry)), entry);
  }
  assert.match(result.stdout, /AGENTS\.md：重新生成/);
  // The note is in English in a workspace of that language.
  const english = await call(root, ['init', '--lang', 'en-US']);
  assert.match(english.stdout, /^Note: \.asdm is not a Git repository of its own;.*asdm-backlogs init --init-git/m);
});

test('Git 仓库：a management area that is a repository of its own gets no note', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  gitArea(root);
  const result = await call(root, ['init', '--lang', 'zh-CN']);
  assert.equal(result.code, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /本身不是 Git 仓库|^提示：/m);
  assert.match(result.stdout, /AGENTS\.md：重新生成\n$/);
});

test('Git 仓库：an area inside the repository of a project above it still gets the note', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  execFileSync('git', ['-C', root, 'init', '-q']);
  const result = await call(root, ['init', '--lang', 'zh-CN']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /本身不是 Git 仓库/);
  assert.equal(existsSync(join(root, '.asdm', '.git')), false);
  assert.ok(existsSync(join(root, '.git')));
});

test('Git 仓库：--init-git makes the area a repository, after which there is no note', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const area = join(root, '.asdm');
  assert.match((await call(root, ['init', '--lang', 'zh-CN'])).stdout, /本身不是 Git 仓库/);
  const result = await call(root, ['init', '--init-git']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(existsSync(join(area, '.git')), true);
  assert.match(result.stdout, /Git 仓库：已在 \.asdm 初始化；没有提交，也没有设置远端/);
  assert.doesNotMatch(result.stdout, /本身不是 Git 仓库/);
  // A run without the option says nothing about a repository any more, and nothing was committed and no remote was set.
  const again = await call(root, ['init']);
  assert.equal(again.code, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /本身不是 Git 仓库|Git 仓库：/);
  assert.equal(execFileSync('git', ['-C', area, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim(), realpathSync(area));
  assert.equal(execFileSync('git', ['-C', area, 'remote'], { encoding: 'utf8' }), '');
  assert.notEqual(spawnSync('git', ['-C', area, 'rev-parse', '--verify', 'HEAD'], { encoding: 'utf8' }).status, 0);
});

test('Git 仓库：--init-git leaves an area that is a repository already as it is', { skip: NEEDS_SQLITE || NEEDS_GIT }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const area = gitArea(root);
  execFileSync('git', ['-C', area, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'baseline']);
  const gitDir = join(area, '.git');
  const before = readdirSync(gitDir).sort();
  const config = readFileSync(join(gitDir, 'config'), 'utf8');
  const head = execFileSync('git', ['-C', area, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  const result = await call(root, ['init', '--lang', 'zh-CN', '--init-git']);
  assert.equal(result.code, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /本身不是 Git 仓库|Git 仓库：/);
  assert.deepEqual(readdirSync(gitDir).sort(), before);
  assert.equal(readFileSync(join(gitDir, 'config'), 'utf8'), config);
  assert.equal(execFileSync('git', ['-C', area, 'rev-parse', 'HEAD'], { encoding: 'utf8' }), head);
});

test('Git 仓库：an unknown option or a value given to --init-git ends with exit code 2', async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const unknown = await call(root, ['init', '--no-such-option']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /asdm-backlogs init: unknown option: --no-such-option/);
  assert.equal(existsSync(join(root, '.asdm', 'workspace')), false);
  const valued = await call(root, ['init', '--init-git=yes']);
  assert.equal(valued.code, 2);
  assert.match(valued.stderr, /asdm-backlogs init: option --init-git takes no value/);
  assert.equal(existsSync(join(root, '.asdm', 'workspace')), false);
});

test('Git 仓库：without Git the area is taken for not being a repository and the note says so', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  // Git is looked up along PATH only: an empty directory there leaves no Git to find.
  const saved = process.env.PATH;
  const empty = join(root, 'no-bin');
  mkdirSync(empty);
  process.env.PATH = empty;
  try {
    const result = await call(root, ['init', '--lang', 'zh-CN']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /^提示：没有找到 git 命令，.*asdm-backlogs init --init-git.*接入远端的管理区仓库。$/m);
    assert.doesNotMatch(result.stdout, /本身不是 Git 仓库/);
    assert.equal(existsSync(join(root, '.asdm', 'workspace')), true);
    // With --init-git there is nothing to make the area a repository with: the rest is completed and the note stays.
    const again = await call(root, ['init', '--init-git']);
    assert.equal(again.code, 0, again.stderr);
    assert.match(again.stdout, /没有找到 git 命令/);
    assert.doesNotMatch(again.stdout, /Git 仓库：/);
    assert.equal(existsSync(join(root, '.asdm', '.git')), false);
  } finally {
    process.env.PATH = saved;
  }
});

test('AGENTS.md：compiled from the memory files and the manifest', (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const memory = join(root, 'memory');
  mkdirSync(memory);
  writeFileSync(join(memory, 'project.md'), '# Project\n\nFirst line.\nSecond line.\n');
  writeFileSync(join(memory, 'conventions.md'), '# Conventions\n\n- One\n- Two\n\n');
  const manifest = { repos: [{ name: 'demo', url: 'git@example.com:demo.git' }, { name: 'no-url' }] };
  assert.equal(
    compileAgentsMd(memory, manifest, 'zh-CN'),
    [
      '# Environment Workspace',
      '',
      '本工作根是标准化工作区：各仓库位于 `repos/` 下，登记在管理区 `.asdm/config.json`；管理区 `.asdm/` 放共享的文档、工具集与记忆，工作区根目录本身不是 git 仓库。',
      '仓库清单：',
      '- `demo` ← git@example.com:demo.git',
      '- `no-url`',
      '',
      '以下是项目共享记忆汇编（源：`.asdm/memory/`）：',
      '',
      '## Project',
      '',
      'First line.',
      'Second line.',
      '',
      '## Conventions',
      '',
      '- One',
      '- Two',
      '',
      '## Lessons',
      '',
      '',
    ].join('\n'),
  );
  assert.match(compileAgentsMd(memory, manifest, 'en-US'), /^# Environment Workspace\n\nThis working root is a standard workspace/);
  assert.match(compileAgentsMd(memory, manifest, 'en-US'), /\n## Lessons\n\n$/);
  assert.throws(() => compileAgentsMd(memory, manifest, 'fr'), /unknown language/);
});

test('AGENTS.md：init compiles the file of the workspace root', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  mkdirSync(join(root, '.asdm', 'memory'), { recursive: true });
  writeFileSync(join(root, '.asdm', 'memory', 'project.md'), '# Project\n\nMy project.\n');
  const result = await call(root, ['init', '--lang', 'zh-CN']);
  assert.equal(result.code, 0, result.stderr);
  const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /^# Environment Workspace\n\n本工作根是标准化工作区/);
  assert.match(agents, /\n## Project\n\nMy project\.\n\n## Conventions\n\n（这里记工作区的执行约定/);
  assert.match(agents, /\n## Lessons\n\n执行过程中确认的经验记在这里/);
});

test('账本：a new ledger is empty and a ledger that exists is imported, not overwritten', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const paths = workspacePaths(root);
  assert.equal((await call(root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.equal(readFileSync(paths.ledger, 'utf8'), '');
  // Another clone wrote a requirement into the ledger; this clone has no store yet.
  // Another clone reserved a number; this clone has no store yet.
  const record = { format: 1, table: 'reservation', data: { req_code: 'REQ002', slug: 'demo', created_at: '2026-12-26T00:00:00.000Z' } };
  writeFileSync(paths.ledger, `${JSON.stringify(record)}\n`);
  rmSync(paths.store);
  const again = await call(root, ['init']);
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /导入账本：新增 1、更新 0、两边都保留 0/);
  const db = openDatabase(paths.store, { readOnly: true });
  try {
    assert.deepEqual(listRows(db, 'reservation').map((row) => [row.req_code, row.slug]), [['REQ002', 'demo']]);
  } finally {
    db.close();
  }
  assert.equal(readFileSync(paths.ledger, 'utf8'), `${JSON.stringify(record)}\n`);
});

test('旧数据：init refuses a data directory that an earlier version of the skill made, and changes nothing', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const paths = workspacePaths(root);
  assert.equal((await call(root, ['init', '--lang', 'zh-CN'])).code, 0);
  // The store as version 5 of the skill left it.
  const db = openDatabase(paths.store);
  setMeta(db, 'schema_version', '5');
  db.close();
  const before = Object.fromEntries(DATA_FILES.map((name) => [name, readFileSync(join(paths.data, name), 'utf8')]));
  const again = await call(root, ['init', '--lang', 'zh-CN']);
  assert.equal(again.code, 1);
  assert.match(again.stderr, /table structure version 5, and this version of the skill reads version 6 only; the data of an earlier version is not converted\. Create a new workspace, or delete the directory \.asdm\/workspace\/\.data\/ and run `asdm-backlogs init` again/);
  assert.equal(again.stdout, '');
  // Not a file of the data directory was written.
  for (const name of DATA_FILES) assert.equal(readFileSync(join(paths.data, name), 'utf8'), before[name], name);
  // A data directory that is not there yet is made.
  const fresh = makeWorkspace();
  t.after(fresh.remove);
  assert.equal((await call(fresh.root, ['init', '--lang', 'zh-CN'])).code, 0);
  assert.deepEqual(metaOf(fresh.root).schema_version, '6');
  // A ledger of the format from before the format was numbered is refused before anything is written, with the store gone or not.
  const oldLedger = makeWorkspace();
  t.after(oldLedger.remove);
  const oldPaths = workspacePaths(oldLedger.root);
  mkdirSync(oldPaths.data, { recursive: true });
  writeFileSync(oldPaths.ledger, `${JSON.stringify({ table: 'item', id: '11111111-1111-4111-8111-111111111111', rev: 1, data: { kind: 'req' } })}\n`);
  const refused = await call(oldLedger.root, ['init', '--lang', 'zh-CN']);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /ledger line 1: a record without the number of its format/);
  assert.equal(existsSync(oldPaths.store), false);
});

test('a store that cannot be read is reported, not created, when it is opened for reading only', { skip: NEEDS_SQLITE }, (t) => {
  const { root, remove } = makeWorkspace();
  t.after(remove);
  const paths = workspacePaths(root);
  mkdirSync(paths.data, { recursive: true });
  writeFileSync(paths.store, 'not a database');
  assert.throws(() => openDatabase(paths.store, { readOnly: true }), /cannot be opened|not a tracking store/);
  writeFileSync(paths.store, '');
  assert.throws(() => openDatabase(paths.store, { readOnly: true }), /no table structure/);
  rmSync(paths.store);
  assert.throws(() => openDatabase(paths.store, { readOnly: true }), /cannot be opened/);
  assert.equal(existsSync(paths.store), false);
});
