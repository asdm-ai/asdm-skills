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

// The commands of the skill. A module is loaded when its command runs, so that
// `--version` and `--help` do not load node:sqlite.
const COMMANDS = {
  init: { usage: 'init [--lang zh-CN | en-US]', description: 'Prepare the workspace for tracking and create its data directory', load: () => import('./lib/cli-init.mjs').then((module) => module.init) },
};

const HELP_WIDTH = Math.max(...Object.values(COMMANDS).map((command) => command.usage.length), '--version, -v'.length) + 3;

/** The help text: one line per command and for the two options. */
const USAGE = `Usage: asdm-backlogs <command> [options]

Commands:
${Object.values(COMMANDS).map((command) => `  ${command.usage.padEnd(HELP_WIDTH)}${command.description}`).join('\n')}
  ${'--version, -v'.padEnd(HELP_WIDTH)}Print the version of the skill
  ${'--help, -h'.padEnd(HELP_WIDTH)}Print this help`;

/**
 * Runs the command line with the given arguments, streams and working
 * directory and returns the exit code: 0 when the command was carried out,
 * 1 when it could not be, and 2 for a command line that is not well formed.
 */
export async function run(argv, { stdout = process.stdout, stderr = process.stderr, stdin = process.stdin, cwd = process.cwd() } = {}) {
  const [name, ...args] = argv;
  try {
    if (args.length === 0 && (name === '--version' || name === '-v')) {
      stdout.write(`asdm-backlogs ${skillVersion()}\n`);
      return 0;
    }
    if (args.length === 0 && (name === '--help' || name === '-h')) {
      stdout.write(`${USAGE}\n`);
      return 0;
    }
    const command = name === undefined ? undefined : COMMANDS[name];
    if (!command) throw usage(`unknown command or option: ${name ?? ''}`);
    return await (await command.load())({ args, cwd, stdin, stdout, stderr });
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
