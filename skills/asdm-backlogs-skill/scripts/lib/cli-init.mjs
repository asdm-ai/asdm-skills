// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The init command: locating the workspace, completing its standard skeleton, checking whether the management area is a Git repository of its own, choosing the working language and creating the data directory of the personal mode.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { compileAgentsMd, ensureDataIgnored, ensureManifest } from './manifest.mjs';
import { CommandError, usage } from './options.mjs';
import { MEMORY_FILES, storePath, workspacePaths } from './paths.mjs';
import { getMeta, newGuid, openDatabase, setMeta } from './schema.mjs';
import { importLedger, parseLedger } from './ledger.mjs';
import { parseArguments } from './tracking.mjs';
import { defaultWorkspaceName, isLang, LANGS, readSettings, requireWorkspaceRoot, writeSettings } from './workspace.mjs';

// The question for the working language is bilingual: the language is not known yet.
const PROMPT = '工作语言 / Working language（zh-CN 或 en-US）：';
const RETRY = '没有这个语言；输入 zh-CN 或 en-US。 / There is no such language; enter zh-CN or en-US.';
const CANNOT_ASK = 'the working language could not be asked; give it with --lang zh-CN or --lang en-US';

// The texts of the command and the files it creates when they are missing.
const TEXT = {
  'zh-CN': {
    colon: '：',
    list: '、',
    semicolon: '；',
    workspace: '工作区',
    completed: '补齐',
    nothing: '无',
    data: '数据目录',
    language: '工作语言',
    mode: '模式',
    personal: '个人模式',
    imported: '导入账本',
    inserted: '新增',
    updated: '更新',
    both: '两边都保留',
    ignored: '补上忽略规则',
    compiled: '重新生成',
    repository: 'Git 仓库',
    initialized: '已在 .asdm 初始化；没有提交，也没有设置远端',
    notRepo: '提示：.asdm 本身不是 Git 仓库，跟踪数据与文档只保存在本机；运行 asdm-backlogs init --init-git 把它初始化成仓库，或者按工作区的做法接入远端的管理区仓库。',
    noGit: '提示：没有找到 git 命令，无法检查 .asdm 是不是 Git 仓库，按不是仓库处理：跟踪数据与文档只保存在本机。安装 git 之后运行 asdm-backlogs init --init-git 把它初始化成仓库，或者按工作区的做法接入远端的管理区仓库。',
    memory: {
      'project.md': '# Project\n\n（这里记项目的共享记忆：产品与站点、仓库、管理区的概况。）\n',
      'conventions.md': '# Conventions\n\n（这里记工作区的执行约定：工具与路径、命令行写法、提交与拉取请求的做法。）\n',
      'lessons.md': '# Lessons\n\n执行过程中确认的经验记在这里：一条一个问题，写明现象、原因和以后的做法。\n',
    },
  },
  'en-US': {
    colon: ': ',
    list: ', ',
    semicolon: '; ',
    workspace: 'Workspace',
    completed: 'Completed',
    nothing: 'nothing',
    data: 'Data directory',
    language: 'Working language',
    mode: 'Mode',
    personal: 'personal mode',
    imported: 'Ledger imported',
    inserted: 'inserted',
    updated: 'updated',
    both: 'kept from both sides',
    ignored: 'Ignore rules added',
    compiled: 'compiled again',
    repository: 'Git repository',
    initialized: 'initialized in .asdm; nothing is committed and no remote is set',
    notRepo: 'Note: .asdm is not a Git repository of its own; the tracking data and the documents are kept on this machine only. Run asdm-backlogs init --init-git to make it a repository, or connect it to the remote management-area repository as the workspace does.',
    noGit: 'Note: the git command was not found, so .asdm is taken for a directory that is not a Git repository: the tracking data and the documents are kept on this machine only. Install Git and run asdm-backlogs init --init-git to make it a repository, or connect it to the remote management-area repository as the workspace does.',
    memory: {
      'project.md': '# Project\n\n(The shared memory of the project goes here: the products and sites, the repositories and the management area.)\n',
      'conventions.md': '# Conventions\n\n(The conventions of the workspace go here: tools and paths, the command line, commits and pull requests.)\n',
      'lessons.md': '# Lessons\n\nRecord here what an execution confirmed: one lesson per entry, stating what happened, why, and what to do from now on.\n',
    },
  },
};

/**
 * Reads the lines of a stream one by one. A line that arrived before it was
 * asked for is kept for the next read; when the input ends, a read that is
 * waiting is rejected.
 */
function lineReader(stdin) {
  const lines = createInterface({ input: stdin, terminal: false });
  const arrived = [];
  const waiting = [];
  let ended = false;
  const rejectWaiting = () => {
    ended = true;
    for (const next of waiting.splice(0)) next.reject(new Error('closed'));
  };
  lines.on('line', (line) => {
    const next = waiting.shift();
    if (next) next.resolve(line);
    else arrived.push(line);
  });
  lines.once('close', rejectWaiting);
  lines.once('error', rejectWaiting);
  return {
    read() {
      if (arrived.length > 0) return Promise.resolve(arrived.shift());
      if (ended) return Promise.reject(new Error('closed'));
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    close() {
      lines.close();
    },
  };
}

/** The working language a workspace already states: the one in its settings, or the one in its store. */
function storedLanguage(paths) {
  const fromSettings = readSettings(paths.settings).lang;
  if (isLang(fromSettings)) return fromSettings;
  if (!existsSync(paths.store)) return undefined;
  const db = openDatabase(paths.store, { readOnly: true });
  try {
    return getMeta(db, 'lang');
  } finally {
    db.close();
  }
}

/**
 * The working language of the workspace: the one the command line gives,
 * then the one the workspace already states, and otherwise the answer to a
 * question. Without an answer the command stops and names the option to give.
 */
export async function chooseLanguage(asked, { paths, stdin = process.stdin, stdout = process.stdout }) {
  if (asked !== undefined) {
    if (!isLang(asked)) throw usage(`unknown language: ${asked}; choose ${LANGS.join(' or ')}`);
    return asked;
  }
  const stored = storedLanguage(paths);
  if (isLang(stored)) return stored;
  // A question needs a terminal; a caller that is not on one passes the language as an option.
  if (stdin === process.stdin && !stdin.isTTY) throw new CommandError(CANNOT_ASK);
  const reader = lineReader(stdin);
  try {
    for (;;) {
      stdout.write(PROMPT);
      const answer = (await reader.read()).trim();
      if (isLang(answer)) return answer;
      stdout.write(`${RETRY}\n`);
    }
  } catch (error) {
    if (error.message === 'closed') throw new CommandError(CANNOT_ASK);
    throw error;
  } finally {
    reader.close();
  }
}

/**
 * Whether the management area is a Git repository of its own — the root of
 * the repository is the `.asdm` directory itself, not a project above it that
 * holds it —, and whether Git is there at all. Without Git, or when Git
 * cannot tell, the area counts as not being one.
 */
export function managementAreaRepo(asdm) {
  const told = spawnSync('git', ['-C', asdm, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  if (told.error) return { git: false, repo: false };
  if (told.status !== 0) return { git: true, repo: false };
  // Git names the real path of the repository; the management area is compared with it the same way.
  return { git: true, repo: realpathSync(told.stdout.trim()) === realpathSync(asdm) };
}

/** Makes the management area a Git repository with `git init` — nothing is committed and no remote is set —, and returns whether it is one afterwards. */
export function initManagementAreaGit(asdm) {
  spawnSync('git', ['-C', asdm, 'init', '-q'], { stdio: 'ignore' });
  return managementAreaRepo(asdm).repo;
}

/**
 * Prepares the workspace for tracking: completes the standard skeleton,
 * chooses the working language, creates the data directory with the store,
 * the settings and the ledger of the personal mode, makes sure the store
 * stays out of Git and compiles `AGENTS.md`. A ledger that exists is
 * imported into the store. Running the command again keeps what exists.
 * The management area is checked for being a Git repository of its own: with
 * `--init-git` it is made one when it is not; otherwise the report points out
 * that the tracking data and the documents of an area that is not one are
 * kept on this machine only. A data directory that an earlier version of the
 * skill made is refused before anything is written: its store is of a table
 * structure this version does not read, and nothing of it is converted (Plan
 * decision 64).
 */

/**
 * Refuses a data directory whose store is of a table structure this version
 * does not read; nothing was changed at that point. The message names the two
 * ways to a data directory of this version. A store that cannot be read at
 * all is reported where it is opened for writing.
 */
function refuseOldData(paths) {
  // A ledger of a format this version does not read is refused as well, before anything is written.
  if (existsSync(paths.ledger)) {
    const ledger = readFileSync(paths.ledger, 'utf8');
    if (ledger.trim() !== '') {
      try {
        parseLedger(ledger);
      } catch (error) {
        throw new CommandError(error.message);
      }
    }
  }
  if (!existsSync(paths.store)) return;
  let db;
  try {
    db = openDatabase(paths.store, { readOnly: true });
  } catch (error) {
    if (/has table structure version \d+, and this version of the skill reads version \d+ only/.test(error.message)) throw new CommandError(error.message);
    return;
  } finally {
    db?.close();
  }
}
export async function init({ args = [], cwd = process.cwd(), stdin = process.stdin, stdout = process.stdout } = {}) {
  const { options } = parseArguments(args, { count: 0, flags: ['init-git'], values: ['lang'], command: 'init' });
  const root = requireWorkspaceRoot(cwd);
  const paths = workspacePaths(root);
  refuseOldData(paths);
  // The language comes first: the files of the skeleton are written in it.
  const lang = await chooseLanguage(options.lang, { paths, stdin, stdout });
  const text = TEXT[lang];
  const completed = [];

  // The management area as a Git repository of its own.
  const area = managementAreaRepo(paths.asdm);
  const initialized = options['init-git'] === true && !area.repo && initManagementAreaGit(paths.asdm);

  // The standard skeleton: the directories of the root of the workspace and those of the management area.
  for (const dir of [join(root, 'artifacts'), join(root, 'services'), join(root, 'repos'), join(root, 'worktrees'), paths.workspace, paths.backlogs, paths.memory]) {
    if (existsSync(dir)) continue;
    mkdirSync(dir, { recursive: true });
    completed.push(storePath(root, dir));
  }
  for (const [, file] of MEMORY_FILES) {
    const target = join(paths.memory, file);
    if (existsSync(target)) continue;
    writeFileSync(target, text.memory[file]);
    completed.push(storePath(root, target));
  }
  const { manifest, created } = ensureManifest(paths.config);
  if (created) completed.push(storePath(root, paths.config));

  // The data directory of the personal mode.
  mkdirSync(paths.data, { recursive: true });
  const db = openDatabase(paths.store);
  let imported;
  try {
    setMeta(db, 'lang', lang);
    setMeta(db, 'mode', 'personal');
    if (getMeta(db, 'backlogs_id') === undefined) setMeta(db, 'backlogs_id', newGuid());
    // The directory the skill is initialized in is the base of its work; it is the user's own and stays in the local store.
    setMeta(db, 'workspace_root', root);
    const settings = readSettings(paths.settings);
    writeSettings(paths.settings, { ...settings, lang, workspace: { name: settings.workspace?.name ?? defaultWorkspaceName(root), description: settings.workspace?.description ?? '' } });
    if (existsSync(paths.ledger)) imported = importLedger(db, readFileSync(paths.ledger, 'utf8'));
    else writeFileSync(paths.ledger, '');
  } finally {
    db.close();
  }

  const ignored = ensureDataIgnored(paths.gitignore, lang);
  writeFileSync(paths.agents, compileAgentsMd(paths.memory, manifest, lang));

  const report = [
    `${text.workspace}${text.colon}${root}`,
    `${text.completed}${text.colon}${completed.length === 0 ? text.nothing : completed.join(text.list)}`,
    `${text.data}${text.colon}${storePath(root, paths.data)}`,
    `${text.language}${text.colon}${lang}${text.semicolon}${text.mode}${text.colon}${text.personal}`,
  ];
  if (imported !== undefined) report.push(`${text.imported}${text.colon}${text.inserted} ${imported.inserted}${text.list}${text.updated} ${imported.updated}${text.list}${text.both} ${imported.both}`);
  if (ignored.length > 0) report.push(`${text.ignored}${text.colon}${ignored.length}`);
  report.push(`AGENTS.md${text.colon}${text.compiled}`);
  if (initialized) report.push(`${text.repository}${text.colon}${text.initialized}`);
  else if (!area.repo) report.push(area.git ? text.notRepo : text.noGit);
  stdout.write(`${report.join('\n')}\n`);
  return 0;
}
