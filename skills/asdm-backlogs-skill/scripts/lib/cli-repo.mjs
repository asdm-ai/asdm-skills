// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that keep the repositories of a workspace in its manifest: `repo register` writes a repository into the manifest and compiles AGENTS.md again, `repo list` names the registered repositories and whether each is cloned, and `repo clone` clones them under `repos/` by what the manifest states.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkedSlug } from './cli-create.mjs';
import { compileAgentsMd, writeManifest } from './manifest.mjs';
import { CommandError, usage } from './options.mjs';
import { parseArguments } from './tracking.mjs';
import { openWorkspace } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the commands in the working languages; the messages of usage errors are English, as they are everywhere.
const TEXT = {
  'zh-CN': {
    registered: (name) => `已登记 ${name}`,
    notCloned: (name) => `尚未克隆：运行 asdm-backlogs repo clone ${name}`,
    already: (name) => `${name} 已经登记过，没有改动任何文件`,
    cloned: '已克隆',
    notYet: (name) => `未克隆（运行 asdm-backlogs repo clone ${name}）`,
    none: '还没有登记仓库',
    done: (name) => `已克隆 ${name}`,
    skipped: (name) => `跳过 ${name}：目录已存在`,
    failed: (name, reason) => `失败 ${name}：${reason}`,
    failedList: (names) => `克隆失败的仓库：${names.join('、')}`,
    unknown: (name) => `没有登记名为 ${name} 的仓库；运行 asdm-backlogs repo list 查看已登记的仓库`,
  },
  'en-US': {
    registered: (name) => `Registered ${name}`,
    notCloned: (name) => `Not cloned yet: run asdm-backlogs repo clone ${name}`,
    already: (name) => `${name} is registered already; nothing was changed`,
    cloned: 'cloned',
    notYet: (name) => `not cloned (run asdm-backlogs repo clone ${name})`,
    none: 'No repository is registered yet',
    done: (name) => `Cloned ${name}`,
    skipped: (name) => `Skipped ${name}: the directory exists`,
    failed: (name, reason) => `Failed ${name}: ${reason}`,
    failedList: (names) => `Repositories that could not be cloned: ${names.join(', ')}`,
    unknown: (name) => `No repository named ${name} is registered; run asdm-backlogs repo list for the registered ones`,
  },
};

/** The url of a repository as `repo register` takes it — one line of text, without leading or trailing blanks — or a usage error. */
function checkedUrl(url, command) {
  const value = String(url).trim();
  if (value === '' || /[\r\n]/.test(value)) throw usage(`asdm-backlogs ${command}: the url must be one line of text`);
  return value;
}

/**
 * `repo register <name> <url>`: writes a repository into the `repos` of the
 * manifest of the management area — everything else in the file stays as it
 * is — and compiles `AGENTS.md` again, so that the repository stands in its
 * list. Nothing is cloned: when `repos/<name>` is not there, the next step is
 * named. A name that is registered already ends the command without changing
 * anything.
 */
export function repoRegister({ args = [], cwd, stdout }) {
  const { words } = parseArguments(args, { count: 2, command: 'repo register' });
  const name = checkedSlug(words[0], 'repo register', 'the name');
  const url = checkedUrl(words[1], 'repo register');
  const workspace = openWorkspace({ cwd });
  try {
    const { root, paths, manifest, lang } = workspace;
    const repos = manifest.repos ?? [];
    if (repos.some((repo) => repo.name === name)) throw new CommandError(TEXT[lang].already(name));
    const next = { ...manifest, repos: [...repos, { name, url }] };
    withWorkspaceLock(paths, () => {
      writeManifest(paths.config, next);
      writeFileSync(paths.agents, compileAgentsMd(paths.memory, next, lang));
    });
    stdout.write(`${TEXT[lang].registered(name)}\n`);
    if (!existsSync(join(root, 'repos', name))) stdout.write(`${TEXT[lang].notCloned(name)}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/**
 * `repo list`: one line per registered repository — its name, its url and
 * whether it is cloned, which is whether `repos/<name>` is there —; the line
 * of one that is not ends with the command that clones it. A workspace
 * without a registered repository says so in one line.
 */
export function repoList({ args = [], cwd, stdout }) {
  parseArguments(args, { count: 0, command: 'repo list' });
  const workspace = openWorkspace({ cwd });
  try {
    const { root, lang, manifest } = workspace;
    const text = TEXT[lang];
    const repos = manifest.repos ?? [];
    if (repos.length === 0) {
      stdout.write(`${text.none}\n`);
      return 0;
    }
    const lines = repos.map((repo) => {
      const cloned = existsSync(join(root, 'repos', repo.name));
      return [repo.name, repo.url, cloned ? text.cloned : text.notYet(repo.name)].filter((part) => part !== undefined && part !== '').join('  ');
    });
    stdout.write(`${lines.join('\n')}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/**
 * Clones `url` into `target` with `git clone`: `null` when it was cloned,
 * else the reason it was not — the first line Git marked `fatal:` or
 * `error:`, or its last line —, or that the entry states no url or Git could
 * not be started.
 */
function cloneInto(url, target) {
  if (url === undefined || url === null || String(url).trim() === '') return 'the entry states no url';
  const run = spawnSync('git', ['clone', String(url), target], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (run.error) return `git could not be started: ${run.error.message}`;
  if (run.status === 0) return null;
  const lines = run.stderr.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  return lines.find((line) => /^(fatal|error):/.test(line)) ?? lines.at(-1) ?? `git clone ended with exit code ${run.status}`;
}

/**
 * `repo clone [<name>]`: clones the registered repository `name` — or every
 * registered repository that is not cloned yet when no name is given — with
 * `git clone <url> repos/<name>`. A directory that is there is skipped and not
 * written over. A repository that cannot be cloned does not stop the others;
 * the command ends by naming the ones that failed, with exit code 1.
 */
export function repoClone({ args = [], cwd, stdout }) {
  const [name, ...rest] = args;
  if (rest.length > 0 || name?.startsWith('--')) throw usage('asdm-backlogs repo clone: name one registered repository, or none to clone every one that is not cloned yet');
  const workspace = openWorkspace({ cwd });
  try {
    const { root, lang, manifest } = workspace;
    const text = TEXT[lang];
    const repos = manifest.repos ?? [];
    const wanted = name === undefined ? repos : repos.filter((repo) => repo.name === name);
    if (name !== undefined && wanted.length === 0) throw new CommandError(text.unknown(name));
    const reposDir = join(root, 'repos');
    if (!existsSync(reposDir)) mkdirSync(reposDir, { recursive: true });
    const lines = [];
    const failed = [];
    for (const repo of wanted) {
      const target = join(reposDir, repo.name);
      if (existsSync(target)) {
        lines.push(text.skipped(repo.name));
        continue;
      }
      const reason = cloneInto(repo.url, target);
      if (reason === null) lines.push(text.done(repo.name));
      else {
        failed.push(repo.name);
        lines.push(text.failed(repo.name, reason));
      }
    }
    if (failed.length > 0) lines.push(text.failedList(failed));
    if (lines.length > 0) stdout.write(`${lines.join('\n')}\n`);
    return failed.length === 0 ? 0 : 1;
  } finally {
    workspace.close();
  }
}
