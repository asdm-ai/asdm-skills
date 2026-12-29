#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Command-line entry point of asdm-backlogs-skill.
import { realpathSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CommandError, usage } from './lib/options.mjs';

/** Absolute path of the skill directory (the one that contains SKILL.md). */
export const skillDir = join(dirname(fileURLToPath(import.meta.url)), '..');

function unquote(value) {
  return value.trim().replace(/^"(.*)"$/, '$1');
}

/**
 * Parses the frontmatter of SKILL.md. It supports the two levels the
 * specification uses: top-level scalars and one level of nested mappings.
 */
export function readSkillMeta() {
  const text = readFileSync(join(skillDir, 'SKILL.md'), 'utf8');
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!frontmatter) throw new Error('SKILL.md has no frontmatter');
  const meta = {};
  let current;
  for (const line of frontmatter[1].split(/\r?\n/)) {
    const top = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (top) {
      current = top[1];
      meta[current] = unquote(top[2]);
      continue;
    }
    const nested = /^\s+([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (nested && current) {
      if (typeof meta[current] !== 'object' || meta[current] === null) meta[current] = {};
      meta[current][nested[1]] = unquote(nested[2]);
    }
  }
  return meta;
}

/** The version stated in SKILL.md. */
export function skillVersion() {
  return readSkillMeta().metadata?.version ?? '0.0.0';
}

// The commands of the skill by the words that name them. A module is loaded
// when its command runs, so that `--version` and `--help` do not load node:sqlite.
const COMMANDS = [
  { words: ['init'], usage: 'init [--lang zh-CN | en-US] [--init-git]', description: 'Prepare the workspace for tracking and create its data directory', load: () => import('./lib/cli-init.mjs').then((module) => module.init) },
  { words: ['req', 'create'], usage: 'req create --slug <slug> --title <title> [--agent <hours>] [--human <hours>]', description: 'Allocate the next requirement number and create its documents', load: () => import('./lib/cli-create.mjs').then((module) => module.reqCreate) },
  { words: ['task', 'create'], usage: 'task create --feature <code> --slug <slug> --title <title> [--after <task>] [--assignee <agent|user|both>] [--agent <hours>] [--human <hours>] [--req REQnnn]', description: 'Create the document of a task of a feature with its frontmatter', load: () => import('./lib/cli-create.mjs').then((module) => module.taskCreate) },
  { words: ['req', 'reserve'], usage: 'req reserve <number> <slug>', description: 'Reserve a requirement number for a requirement that is to come', load: () => import('./lib/cli-create.mjs').then((module) => module.reqReserve) },
  { words: ['ft', 'create'], usage: 'ft create --req REQnnn --slug <slug> --title <title> [--after FTnn] [--agent <hours>] [--human <hours>]', description: 'Allocate the next feature number of a requirement, or the next letter after a feature, and create its document', load: () => import('./lib/cli-create.mjs').then((module) => module.ftCreate) },
  { words: ['hotfix', 'create'], usage: 'hotfix create --req REQnnn --title <title> [--slug <slug>]', description: 'Create the Hotfix record of a requirement and append an entry with the next number', load: () => import('./lib/cli-hotfix.mjs').then((module) => module.hotfixCreate) },
  { words: ['sync'], usage: 'sync', description: 'Import the ledger, register the documents, align the statuses and export the ledger', load: () => import('./lib/cli-sync.mjs').then((module) => module.sync) },
  { words: ['check'], usage: 'check', description: 'Report the problems of the workspace without changing anything', load: () => import('./lib/cli-inspect.mjs').then((module) => module.check) },
  { words: ['list'], usage: 'list [--req REQnnn] [--status <status>]', description: 'List the entries with their status', load: () => import('./lib/cli-inspect.mjs').then((module) => module.list) },
  { words: ['usage', 'export'], usage: 'usage export [--req REQnnn]', description: 'Export the token usage and the agent hours of every entry as CSV', load: () => import('./lib/cli-usage.mjs').then((module) => module.usageExport) },
  { words: ['usage', 'reattribute'], usage: 'usage reattribute', description: 'Read every record again and attribute the usage by the work sessions as they are now', load: () => import('./lib/cli-usage.mjs').then((module) => module.usageReattribute) },
  { words: ['renumber'], usage: 'renumber REQnnn', description: 'Give a requirement a new number and rename its directory and files', load: () => import('./lib/cli-renumber.mjs').then((module) => module.renumber) },
  { words: ['status'], usage: 'status <code> <status> [--force --reason "<why>"]', description: 'Change the status of an entry in the tracking store, its document and the ledger together', load: () => import('./lib/cli-status.mjs').then((module) => module.status) },
  { words: ['work', 'start'], usage: 'work start <code> [--note "<text>"] [--at <time>]', description: 'Open a work session of an entry by hand', load: () => import('./lib/cli-status.mjs').then((module) => module.workStart) },
  { words: ['work', 'stop'], usage: 'work stop <code> [--note "<text>"] [--at <time>]', description: 'Close the work session of an entry by hand', load: () => import('./lib/cli-status.mjs').then((module) => module.workStop) },
  { words: ['work', 'list'], usage: 'work list [--open]', description: 'List the work sessions, or only the open ones', load: () => import('./lib/cli-status.mjs').then((module) => module.workList) },
  { words: ['estimate'], usage: 'estimate <code> --agent <hours> --human <hours>', description: 'Record the estimate of the agent hours and of the human hours of an entry', load: () => import('./lib/cli-track.mjs').then((module) => module.estimate) },
  { words: ['schedule'], usage: 'schedule <code> [--start <day>] [--end <day>]', description: 'Record the period an entry is planned for', load: () => import('./lib/cli-track.mjs').then((module) => module.schedule) },
  { words: ['review', 'passed'], usage: 'review passed <code> [--decision <decision> --quote "<words>"]', description: 'Record that the review of a document passed — the conclusion of an agent, or the confirmation of a person', load: () => import('./lib/cli-track.mjs').then((module) => module.reviewPassed) },
  { words: ['hours', 'confirm'], usage: 'hours confirm <code> [--human <hours>] [--req REQnnn]', description: 'Give the estimated human hours of an entry and record the number a person confirms', load: () => import('./lib/cli-status.mjs').then((module) => module.hoursConfirm) },
  { words: ['verify'], usage: 'verify <step> [--req REQnnn]', description: 'Run the verification and the assertions of a step, keep the evidence and append the record the tool captured', load: () => import('./lib/cli-verify.mjs').then((module) => module.verify) },
  { words: ['verify', 'passed'], usage: 'verify passed <code> [--req REQnnn]', description: 'Record that the verification before the implementation of a feature is completed', load: () => import('./lib/cli-track.mjs').then((module) => module.verifyPassed) },
  { words: ['show'], usage: 'show <code>', description: 'Show the status, the times, the hours, the dependencies and the events of an entry', load: () => import('./lib/cli-track.mjs').then((module) => module.show) },
  { words: ['dep', 'add'], usage: 'dep add <code> depends_on <other>', description: 'Make an entry depend on another one; a circle is refused', load: () => import('./lib/cli-dep.mjs').then((module) => module.depAdd) },
  { words: ['dep', 'remove'], usage: 'dep remove <code> depends_on <other>', description: 'Take a dependency away', load: () => import('./lib/cli-dep.mjs').then((module) => module.depRemove) },
  { words: ['dep', 'list'], usage: 'dep list [<code>]', description: 'List the dependencies, or those of one entry', load: () => import('./lib/cli-dep.mjs').then((module) => module.depList) },
  { words: ['next'], usage: 'next [--req REQnnn]', description: 'List the entries that can be started now, in their order', load: () => import('./lib/cli-next.mjs').then((module) => module.next) },
  { words: ['vocab', 'list'], usage: 'vocab list', description: 'State the values of the two tables a workspace configures', load: () => import('./lib/cli-vocab.mjs').then((module) => module.vocabList) },
  { words: ['vocab', 'suggest'], usage: 'vocab suggest', description: 'Look at the documents and suggest the values they use that no table holds; write nothing', load: () => import('./lib/cli-vocab.mjs').then((module) => module.vocabSuggest) },
  { words: ['vocab', 'add'], usage: 'vocab add <table> <code> --zh <text> --en <text>', description: 'Add a value to a table of the workspace', load: () => import('./lib/cli-vocab.mjs').then((module) => module.vocabAdd) },
  { words: ['vocab', 'remove'], usage: 'vocab remove <table> <code>', description: 'Take a value out of a table of the workspace', load: () => import('./lib/cli-vocab.mjs').then((module) => module.vocabRemove) },
  { words: ['paths'], usage: 'paths <code> [--req REQnnn]', description: 'State the document and the directory of artifacts of an entry', load: () => import('./lib/cli-files.mjs').then((module) => module.paths) },
  { words: ['files'], usage: 'files <code> [--req REQnnn]', description: 'List the files linked to an entry', load: () => import('./lib/cli-files.mjs').then((module) => module.files) },
  { words: ['attach'], usage: 'attach <code> <path>', description: 'Link a file no convention covers to an entry', load: () => import('./lib/cli-files.mjs').then((module) => module.attach) },
  { words: ['detach'], usage: 'detach <code> <path>', description: 'Take the link away that a command made', load: () => import('./lib/cli-files.mjs').then((module) => module.detach) },
  { words: ['remove'], usage: 'remove <code> --yes', description: 'Delete the documents of an entry and record it', load: () => import('./lib/cli-remove.mjs').then((module) => module.remove) },
  { words: ['restore'], usage: 'restore <code> --from <commit>', description: 'Take the documents of a deleted entry back from the history of Git', load: () => import('./lib/cli-remove.mjs').then((module) => module.restore) },
  { words: ['plan', 'create'], usage: 'plan create --name <name> [--start <day>] [--end <day>]', description: 'Create a plan', load: () => import('./lib/cli-plan.mjs').then((module) => module.planCreate) },
  { words: ['plan', 'update'], usage: 'plan update <plan> [--name <name>] [--description <text>]', description: 'Change a plan', load: () => import('./lib/cli-plan.mjs').then((module) => module.planUpdate) },
  { words: ['plan', 'remove'], usage: 'plan remove <plan>', description: 'Remove a plan', load: () => import('./lib/cli-plan.mjs').then((module) => module.planRemove) },
  { words: ['assign'], usage: 'assign REQnnn [--to <plan>] [--none]', description: 'Put a requirement into a plan, or out of every plan', load: () => import('./lib/cli-plan.mjs').then((module) => module.assign) },
  { words: ['order'], usage: 'order REQnnn REQnnn …', description: 'Set the order of the requirements', load: () => import('./lib/cli-plan.mjs').then((module) => module.order) },
  { words: ['workspace', 'set'], usage: 'workspace set --name <name> [--description <text>]', description: 'Change the name and the description of the workspace', load: () => import('./lib/cli-plan.mjs').then((module) => module.workspaceSet) },
  { words: ['repo', 'register'], usage: 'repo register <name> <url>', description: 'Register a repository in the manifest of the workspace and compile AGENTS.md again', load: () => import('./lib/cli-repo.mjs').then((module) => module.repoRegister) },
  { words: ['repo', 'list'], usage: 'repo list', description: 'List the registered repositories and whether each is cloned', load: () => import('./lib/cli-repo.mjs').then((module) => module.repoList) },
  { words: ['repo', 'clone'], usage: 'repo clone [<name>]', description: 'Clone a registered repository under repos/, or every one that is not cloned yet', load: () => import('./lib/cli-repo.mjs').then((module) => module.repoClone) },
  { words: ['board'], usage: 'board [--port <port>]', description: 'Start the local board of the personal mode and print its address', load: () => import('./lib/board/server.mjs').then((module) => module.board) },
  { words: ['resume'], usage: 'resume (--req REQnnn | --code <code>) [--copy]', description: 'Write the prompt a new session takes up the execution of a requirement from', load: () => import('./lib/cli-resume.mjs').then((module) => module.resume) },
];

const HELP_WIDTH = Math.max(...COMMANDS.map((command) => command.usage.length), '--version, -v'.length) + 3;

/** The help text: one line per command and for the two options. */
const USAGE = `Usage: asdm-backlogs <command> [options]

Commands:
${COMMANDS.map((command) => `  ${command.usage.padEnd(HELP_WIDTH)}${command.description}`).join('\n')}
  ${'--version, -v'.padEnd(HELP_WIDTH)}Print the version of the skill
  ${'--help, -h'.padEnd(HELP_WIDTH)}Print this help`;

/** The command a command line names: the one whose words start the arguments, with the arguments that follow them. */
function resolve(argv) {
  const ordered = [...COMMANDS].sort((a, b) => b.words.length - a.words.length);
  for (const command of ordered) {
    if (command.words.every((word, index) => argv[index] === word)) return { command, args: argv.slice(command.words.length) };
  }
  return undefined;
}

/**
 * Runs the command line with the given arguments, streams and working
 * directory and returns the exit code: 0 when the command was carried out,
 * 1 when it could not be, and 2 for a command line that is not well formed.
 */
export async function run(argv, { stdout = process.stdout, stderr = process.stderr, stdin = process.stdin, cwd = process.cwd(), env = process.env } = {}) {
  try {
    if (argv.length === 1 && (argv[0] === '--version' || argv[0] === '-v')) {
      stdout.write(`asdm-backlogs ${skillVersion()}\n`);
      return 0;
    }
    if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
      stdout.write(`${USAGE}\n`);
      return 0;
    }
    const resolved = resolve(argv);
    if (!resolved) throw usage(`unknown command or option: ${argv.join(' ')}`);
    return await (await resolved.command.load())({ args: resolved.args, cwd, stdin, stdout, stderr, env });
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    stderr.write(`asdm-backlogs: ${error.message}\n${error.exitCode === 2 ? `${USAGE}\n` : ''}`);
    return error.exitCode;
  }
}

// Links are resolved before the comparison: a symbolic link to this file (the bin of the npm
// package is one) or a linked directory on the way must count as a direct call.
function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    // Windows states the drive letter in either case.
    return realpathSync(process.argv[1]).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  // A reader such as `head` may close the pipe before all of the output is written; that is not a failure.
  process.stdout.on('error', (error) => {
    if (error.code === 'EPIPE') process.exit(0);
    throw error;
  });
  run(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      process.stderr.write(`asdm-backlogs: ${error.stack ?? error}\n`);
      process.exitCode = 1;
    },
  );
}
