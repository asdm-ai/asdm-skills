// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `remove` command, which deletes the documents of an entry — the document of a task or of a Hotfix entry, the directory of a feature or of a requirement, the lines of a step in the document of its task — and records what was deleted, and the `restore` command, which takes the documents back from the history of Git.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { isReservation } from './cli-create.mjs';
import { problemLines, syncWorkspace } from './cli-sync.mjs';
import { classifyFile } from './docs.mjs';
import { kindOfCode, parentCode } from './codes.mjs';
import { CommandError } from './options.mjs';
import { parseArguments, recordDeleted, recordEvent, resolveEntry } from './tracking.mjs';
import { openWorkspace } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the commands in the working languages.
const TEXT = {
  'zh-CN': {
    what: { req: '需求目录', ft: '特性目录', task: '任务文档', hotfix: 'Hotfix 条目的文档', step: '步骤（它所在的文档里属于它的那几行）' },
    confirm: (code, what) => `${code} 的${what}将被删除，之后可以用 asdm-backlogs restore ${code} --from <提交> 从 Git 历史取回；加 --yes 再运行一次才会执行`,
    reserved: 'a reserved number is kept; it is handed out to the requirement it was reserved for',
    removed: (code, count) => `${code}：已删除${count > 1 ? `（连同它下面的 ${count - 1} 个条目）` : ''}`,
    needsFrom: 'restore names the commit to take the document from: --from <commit>',
    notRepo: 'the management area .asdm is not a Git repository of its own: a document that was deleted cannot be taken back from a history there is none of',
    unknownCommit: (commit) => `${commit} is not a commit of the repository of the management area`,
    noDocument: (code, commit) => `${code} has no document in the commit ${commit}`,
    restored: (code, commit, count) => `${code}：已恢复（${count} 个文件，取自提交 ${commit}）`,
  },
  'en-US': {
    what: { req: 'directory of the requirement', ft: 'directory of the feature', task: 'document of the task', hotfix: 'document of the Hotfix entry', step: 'step (the lines of it in the document that holds it)' },
    confirm: (code, what) => `the ${what} of ${code} will be deleted; it can be taken back with asdm-backlogs restore ${code} --from <commit> afterwards. Run the command again with --yes to carry it out`,
    reserved: 'a reserved number is kept; it is handed out to the requirement it was reserved for',
    removed: (code, count) => `${code}: deleted${count > 1 ? ` (with the ${count - 1} entries under it)` : ''}`,
    needsFrom: 'restore names the commit to take the document from: --from <commit>',
    notRepo: 'the management area .asdm is not a Git repository of its own: a document that was deleted cannot be taken back from a history there is none of',
    unknownCommit: (commit) => `${commit} is not a commit of the repository of the management area`,
    noDocument: (code, commit) => `${code} has no document in the commit ${commit}`,
    restored: (code, commit, count) => `${code}: restored (${count} file(s) taken from the commit ${commit})`,
  },
};

/** The line of a step in the body of a document: a checkbox item that names the code. */
const stepLineOf = (code) => new RegExp(`^[-*]\\s+\\[( |x|X)\\]\\s+\\*\\*${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\*\\*`);

/**
 * Deletes what the entry has in the documents: the directory of a
 * requirement or of a feature, the document of a task or of a Hotfix entry,
 * or — for a step — the lines of the step in the document that holds it: the
 * line of the step and the lines indented under it, which are its parts.
 */
function deleteDocuments(workspace, item) {
  const { root } = workspace;
  const file = join(root, item.path);
  if (item.kind === 'req' || item.kind === 'ft') {
    rmSync(item.kind === 'req' ? file : dirname(file), { recursive: true, force: true });
    return;
  }
  if (item.kind === 'step') {
    if (!readFileSync(file, 'utf8').includes(`**${item.code}**`)) throw new CommandError(`${item.code} is not in the document ${item.path}; run \`asdm-backlogs sync\` first`);
    const lines = readFileSync(file, 'utf8').split(/(\r?\n)/);
    const start = lines.findIndex((line) => stepLineOf(item.code).test(line));
    let end = start + 2;
    // The parts of the step follow indented; a line that is not indented ends it.
    while (end < lines.length && (/^\s+\S/.test(lines[end]) || lines[end] === '' && end + 2 < lines.length && /^\s+\S/.test(lines[end + 2]))) end += 2;
    lines.splice(start, end - start);
    writeFileSync(file, lines.join(''));
    return;
  }
  rmSync(file, { force: true });
}

/** `remove <code> --yes`: deletes the documents of an entry and of the entries under it, records what was deleted, and builds the index again. Without `--yes` nothing changes. */
export function remove({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, flags: ['yes'], values: ['req'], command: 'remove' });
  const workspace = openWorkspace({ cwd });
  try {
    return withWorkspaceLock(workspace.paths, () => removeEntry(workspace, words, options, stdout), { lang: workspace.lang });
  } finally {
    workspace.close();
  }
}

/** What `remove` does while it holds the lock of the workspace. */
function removeEntry(workspace, words, options, stdout) {
  const { db, lang } = workspace;
  // A reserved number is no entry of the index: it names no documents, and it is kept.
  if (db.prepare('SELECT 1 FROM reservation WHERE req_code = ?').get(words[0]) !== undefined || db.prepare("SELECT 1 FROM item WHERE kind = 'req' AND code = ? AND path LIKE 'reserved:%'").get(words[0]) !== undefined) throw new CommandError(TEXT[lang].reserved);
  const item = resolveEntry(db, words[0], { req: options.req });
  if (options.yes !== true) throw new CommandError(TEXT[lang].confirm(item.code, TEXT[lang].what[item.kind]));
  // The documents lose the entry first; the deletion is recorded for the entry and for everything under it; the index follows when it is built again.
  deleteDocuments(workspace, item);
  const codes = recordDeleted(db, item, { actor: 'agent', source: 'cli' });
  const report = syncWorkspace(workspace);
  stdout.write(`${[TEXT[lang].removed(item.code, codes.length), ...problemLines(report, lang)].join('\n')}\n`);
  return 0;
}

/** Runs Git in the management area and returns what it printed; an error of the command is reported in the working language. */
function gitOf(asdm, lang, args, commit) {
  const run = spawnSync('git', ['-C', asdm, ...args], { encoding: 'utf8' });
  if (run.error || run.status !== 0) {
    if (run.stderr !== undefined && run.stderr !== '' && !/not a git repository/i.test(run.stderr)) throw new CommandError(TEXT[lang].unknownCommit(commit));
    throw new CommandError(TEXT[lang].notRepo);
  }
  return run.stdout;
}

/** The requirement a document of the backlogs belongs to — as Git names the document, below `workspace/backlogs/` of the management area: the name of its directory. */
function requirementOf(path) {
  const [, backlogs, requirement] = path.split('/');
  return backlogs === 'backlogs' && kindOfCode(requirement) === 'req' ? requirement : undefined;
}

/** `restore <code> --from <commit>`: takes the documents of an entry back from the history of Git — the commit names the version —, records it, and builds the index again. */
export function restore({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['from', 'req'], command: 'restore' });
  const workspace = openWorkspace({ cwd });
  try {
    return withWorkspaceLock(workspace.paths, () => restoreEntry(workspace, words, options, stdout), { lang: workspace.lang });
  } finally {
    workspace.close();
  }
}

/** What `restore` does while it holds the lock of the workspace. */
function restoreEntry(workspace, words, options, stdout) {
  const { db, lang, paths } = workspace;
  const code = words[0];
  if (options.from === undefined) throw new CommandError(TEXT[lang].needsFrom, 2);
  // The documents of the entry are found by their names in the tree of the commit: a requirement or a feature by its directory, a task or a Hotfix entry by the code in the name of its document, a step in the document of the entry that holds it.
  const listed = gitOf(paths.asdm, lang, ['ls-tree', '-r', '--name-only', options.from, '--', 'workspace/backlogs'], options.from).split('\n').filter((path) => path !== '');
  const holder = kindOfCode(code) === 'step' ? parentCode(code) : code;
  const wanted = (path) => {
    const parts = path.split('/');
    if (kindOfCode(code) === 'req' || kindOfCode(code) === 'ft') return parts.includes(code);
    return classifyFile(basename(path)).code === holder;
  };
  const files = listed.filter(wanted);
  if (files.length === 0) throw new CommandError(TEXT[lang].noDocument(code, options.from));
  for (const path of files) {
    const content = spawnSync('git', ['-C', paths.asdm, 'show', `${options.from}:${path}`], { encoding: 'buffer' });
    if (content.status !== 0) throw new CommandError(TEXT[lang].noDocument(code, options.from));
    // Git names the document below the root of the management area.
    const target = join(paths.asdm, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content.stdout);
  }
  // The requirement is the one the documents were taken from; the event is recorded by the codes of the entry.
  const reqCode = requirementOf(files[0]);
  if (reqCode !== undefined) recordEvent(db, { entry: { reqCode, code }, kind: 'restored', actor: 'agent', source: 'cli', reason: `from ${options.from}` });
  syncWorkspace(workspace);
  stdout.write(`${TEXT[lang].restored(code, options.from, files.length)}\n`);
  return 0;
}
