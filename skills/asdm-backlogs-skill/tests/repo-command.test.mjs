// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { MANIFEST_KIND, readManifest } from '../scripts/lib/manifest.mjs';
import { call, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

const FIRST = 'git@example.com:first.git';
const DEMO = 'git@example.com:demo.git';

/** A workspace whose manifest holds one repository and keys of its own, so that a registration can be seen to leave the rest as it is. */
async function workspaceWithManifest(t, lang = 'zh-CN') {
  const made = makeWorkspace();
  t.after(made.remove);
  writeFileSync(join(made.root, '.asdm', 'config.json'), `${JSON.stringify({ version: 1, kind: MANIFEST_KIND, structure: ['docs'], repos: [{ name: 'first', url: FIRST }], note: 'kept' }, null, 2)}\n`);
  assert.equal((await call(made.root, ['init', '--lang', lang])).code, 0);
  return { ...made, config: join(made.root, '.asdm', 'config.json'), agents: join(made.root, 'AGENTS.md') };
}

test('repo register：a repository is written into the manifest, AGENTS.md is compiled again and the next step is named', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, config, agents } = await workspaceWithManifest(t);
  const result = await call(root, ['repo', 'register', 'demo', DEMO]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, `已登记 demo\n尚未克隆：运行 asdm-backlogs repo clone demo\n`);
  // The repository was appended; everything else in the file stays as it was, written with an indentation of two spaces.
  const manifest = readManifest(config);
  assert.deepEqual(manifest.repos, [{ name: 'first', url: FIRST }, { name: 'demo', url: DEMO }]);
  assert.equal(manifest.note, 'kept');
  assert.deepEqual(manifest.structure, ['docs']);
  assert.match(readFileSync(config, 'utf8'), /\n    \{\n      "name": "demo",\n      "url": "git@example\.com:demo\.git"\n    \}/);
  const compiled = readFileSync(agents, 'utf8');
  assert.match(compiled, /^- `demo` ← git@example\.com:demo\.git$/m);
  assert.match(compiled, /^- `first` ← git@example\.com:first\.git$/m);
  // A repository whose directory under repos/ is there does not get the hint.
  mkdirSync(join(root, 'repos', 'second'), { recursive: true });
  const cloned = await call(root, ['repo', 'register', 'second', 'git@example.com:second.git']);
  assert.equal(cloned.code, 0, cloned.stderr);
  assert.equal(cloned.stdout, '已登记 second\n');
  assert.equal(readManifest(config).repos.length, 3);
  // The texts are in English in a workspace of that language, and the url is taken without its surrounding blanks.
  const english = await workspaceWithManifest(t, 'en-US');
  const result2 = await call(english.root, ['repo', 'register', 'demo', `  ${DEMO}  `]);
  assert.equal(result2.code, 0, result2.stderr);
  assert.equal(result2.stdout, `Registered demo\nNot cloned yet: run asdm-backlogs repo clone demo\n`);
  assert.equal(readManifest(english.config).repos[1].url, DEMO);
});

test('repo register：a name that does not follow the rule of a slug is a usage error', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, config, agents } = await workspaceWithManifest(t);
  const before = readFileSync(config, 'utf8');
  const compiled = readFileSync(agents, 'utf8');
  for (const name of ['Demo', '-demo', 'a'.repeat(65), 'de mo']) {
    const result = await call(root, ['repo', 'register', name, DEMO]);
    assert.equal(result.code, 2, name);
    // The message names the command and says that it is the name of the repository; the entry point prints it after its own name.
    const shown = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(result.stderr, new RegExp(`^asdm-backlogs: asdm-backlogs repo register: the name must be lower-case letters, digits and single hyphens, and at most 64 characters long: ${shown}$`, 'm'));
    assert.equal(result.stdout, '');
  }
  assert.equal(readFileSync(config, 'utf8'), before);
  assert.equal(readFileSync(agents, 'utf8'), compiled);
});

test('repo register：an empty url is a usage error and nothing is written', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, config } = await workspaceWithManifest(t);
  const before = readFileSync(config, 'utf8');
  for (const url of ['', '   ', 'one\ntwo']) {
    const result = await call(root, ['repo', 'register', 'demo', url]);
    assert.equal(result.code, 2, JSON.stringify(url));
    assert.match(result.stderr, /^asdm-backlogs: asdm-backlogs repo register: the url must be one line of text$/m);
  }
  assert.equal(readFileSync(config, 'utf8'), before);
});

test('repo register：a name that is registered already ends the command and changes nothing', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, config, agents } = await workspaceWithManifest(t);
  const before = readFileSync(config, 'utf8');
  const compiled = readFileSync(agents, 'utf8');
  const result = await call(root, ['repo', 'register', 'first', DEMO]);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, 'asdm-backlogs: first 已经登记过，没有改动任何文件\n');
  assert.equal(result.stdout, '');
  assert.equal(readFileSync(config, 'utf8'), before);
  assert.equal(readFileSync(agents, 'utf8'), compiled);
});

test('repo register：the name and the url are both required', { skip: NEEDS_SQLITE }, async (t) => {
  const { root, config } = await workspaceWithManifest(t);
  const before = readFileSync(config, 'utf8');
  const one = await call(root, ['repo', 'register', 'demo']);
  assert.equal(one.code, 2);
  assert.match(one.stderr, /asdm-backlogs repo register: 1 argument\(s\) missing/);
  const none = await call(root, ['repo', 'register']);
  assert.equal(none.code, 2);
  assert.match(none.stderr, /asdm-backlogs repo register: 2 argument\(s\) missing/);
  const option = await call(root, ['repo', 'register', 'demo', DEMO, '--force']);
  assert.equal(option.code, 2);
  assert.match(option.stderr, /asdm-backlogs repo register: unknown option: --force/);
  assert.equal(readFileSync(config, 'utf8'), before);
});

test('repo list：each registered repository is one line that says whether it is cloned, and the command for one that is not', { skip: NEEDS_SQLITE }, async (t) => {
  const { root } = await workspaceWithManifest(t);
  assert.equal((await call(root, ['repo', 'register', 'demo', DEMO])).code, 0);
  // A repository is cloned when its directory under repos/ is there, whatever it holds.
  mkdirSync(join(root, 'repos', 'demo'), { recursive: true });
  const result = await call(root, ['repo', 'list']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, `first  ${FIRST}  未克隆（运行 asdm-backlogs repo clone first）\ndemo  ${DEMO}  已克隆\n`);
  // The same in English.
  const english = await workspaceWithManifest(t, 'en-US');
  assert.equal((await call(english.root, ['repo', 'register', 'demo', DEMO])).code, 0);
  const shown = await call(english.root, ['repo', 'list']);
  assert.equal(shown.stdout, `first  ${FIRST}  not cloned (run asdm-backlogs repo clone first)\ndemo  ${DEMO}  not cloned (run asdm-backlogs repo clone demo)\n`);
});

test('repo list：a workspace without a registered repository says so in one line', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  t.after(made.remove);
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  const result = await call(made.root, ['repo', 'list']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '还没有登记仓库\n');
});

/** A local bare repository `<dir>/<name>.git` with one commit, so that nothing depends on the network; a clone of it under `<dir>/<name>-seed` is where the commit is made. */
function makeOrigin(dir, name) {
  const bare = join(dir, `${name}.git`);
  const seed = join(dir, `${name}-seed`);
  execFileSync('git', ['init', '-q', '--bare', bare], { stdio: 'ignore' });
  execFileSync('git', ['clone', '-q', bare, seed], { stdio: 'ignore' });
  execFileSync('git', ['-C', seed, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'init'], { stdio: 'ignore' });
  execFileSync('git', ['-C', seed, 'push', '-q', 'origin', 'HEAD'], { stdio: 'ignore' });
  return bare;
}

/** Whether `target` is a clone of the bare repository `bare`: a Git repository with the one commit. */
function isCloneOf(bare, target) {
  if (!existsSync(join(target, '.git'))) return false;
  const remote = execFileSync('git', ['-C', target, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const log = execFileSync('git', ['-C', target, 'log', '--oneline', '-1'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  return remote === bare && log.endsWith(' init');
}

test('repo clone <name>：clones the registered repository under repos/<name>', { skip: NEEDS_SQLITE }, async (t) => {
  const { root } = await workspaceWithManifest(t);
  const bare = makeOrigin(join(root, 'origin'), 'demo');
  assert.equal((await call(root, ['repo', 'register', 'demo', bare])).code, 0);
  const result = await call(root, ['repo', 'clone', 'demo']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '已克隆 demo\n');
  assert.equal(isCloneOf(bare, join(root, 'repos', 'demo')), true);
  // Only the repository that was named was cloned; the one registered first is not.
  assert.equal(existsSync(join(root, 'repos', 'first')), false);
  // The list says it is cloned now.
  assert.equal((await call(root, ['repo', 'list'])).stdout, `first  ${FIRST}  未克隆（运行 asdm-backlogs repo clone first）\ndemo  ${bare}  已克隆\n`);
});

test('repo clone：without a name every registered repository that is not cloned yet is cloned', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  t.after(made.remove);
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  const origin = join(made.root, 'origin');
  const urls = [['first', makeOrigin(origin, 'first')], ['demo', makeOrigin(origin, 'demo')], ['other', makeOrigin(origin, 'other')]];
  for (const [name, url] of urls) assert.equal((await call(made.root, ['repo', 'register', name, url])).code, 0);
  // One of them is cloned by hand: it is skipped with a line, the other two are cloned.
  mkdirSync(join(made.root, 'repos', 'other'), { recursive: true });
  const result = await call(made.root, ['repo', 'clone']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '已克隆 first\n已克隆 demo\n跳过 other：目录已存在\n');
  assert.equal(isCloneOf(urls[0][1], join(made.root, 'repos', 'first')), true);
  assert.equal(isCloneOf(urls[1][1], join(made.root, 'repos', 'demo')), true);
  assert.equal(existsSync(join(made.root, 'repos', 'other', '.git')), false);
});

test('repo clone：a directory that exists is skipped and its contents are left as they are', { skip: NEEDS_SQLITE }, async (t) => {
  const { root } = await workspaceWithManifest(t);
  const bare = makeOrigin(join(root, 'origin'), 'demo');
  assert.equal((await call(root, ['repo', 'register', 'demo', bare])).code, 0);
  mkdirSync(join(root, 'repos', 'demo'), { recursive: true });
  writeFileSync(join(root, 'repos', 'demo', 'keep.txt'), 'kept\n');
  const result = await call(root, ['repo', 'clone', 'demo']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '跳过 demo：目录已存在\n');
  assert.equal(readFileSync(join(root, 'repos', 'demo', 'keep.txt'), 'utf8'), 'kept\n');
  assert.equal(existsSync(join(root, 'repos', 'demo', '.git')), false);
});

test('repo clone：a repository that cannot be cloned does not stop the others; the command names it and ends with exit code 1', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  t.after(made.remove);
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  const good = makeOrigin(join(made.root, 'origin'), 'good');
  // An address that leads nowhere on this machine; the clone of it fails at once.
  const nowhere = join(made.root, 'nowhere', 'bad.git');
  assert.equal((await call(made.root, ['repo', 'register', 'bad', nowhere])).code, 0);
  assert.equal((await call(made.root, ['repo', 'register', 'good', good])).code, 0);
  const result = await call(made.root, ['repo', 'clone']);
  assert.equal(result.code, 1);
  assert.equal(isCloneOf(good, join(made.root, 'repos', 'good')), true);
  assert.equal(existsSync(join(made.root, 'repos', 'bad')), false);
  const lines = result.stdout.trimEnd().split('\n');
  assert.match(lines[0], /^失败 bad：fatal: /);
  assert.equal(lines[1], '已克隆 good');
  assert.equal(lines[2], '克隆失败的仓库：bad');
  assert.equal(lines.length, 3);
  // The repository that is named alone ends the command the same way.
  const alone = await call(made.root, ['repo', 'clone', 'bad']);
  assert.equal(alone.code, 1);
  assert.deepEqual(alone.stdout.trimEnd().split('\n').map((line, index) => (index === 0 ? line.replace(/fatal: .*/, 'fatal: …') : line)), ['失败 bad：fatal: …', '克隆失败的仓库：bad']);
});

test('repo clone <name>：a name that is not registered ends the command with exit code 1', { skip: NEEDS_SQLITE }, async (t) => {
  const { root } = await workspaceWithManifest(t);
  const result = await call(root, ['repo', 'clone', 'nobody']);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, 'asdm-backlogs: 没有登记名为 nobody 的仓库；运行 asdm-backlogs repo list 查看已登记的仓库\n');
  assert.equal(result.stdout, '');
  assert.deepEqual(readdirSync(join(root, 'repos')), []);
  // An option is a usage error.
  const option = await call(root, ['repo', 'clone', '--force']);
  assert.equal(option.code, 2);
  assert.match(option.stderr, /asdm-backlogs repo clone: name one registered repository/);
});
