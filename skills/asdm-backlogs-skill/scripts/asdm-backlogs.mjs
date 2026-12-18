#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Command-line entry point of asdm-backlogs-skill.
import { realpathSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

const USAGE = 'Usage: asdm-backlogs --version';

/**
 * Runs the command line with the given arguments and output streams and
 * returns the exit code. Version 0.1.0 answers `--version` only.
 */
export function run(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  const [first] = argv;
  if (argv.length === 1 && (first === '--version' || first === '-v')) {
    stdout.write(`asdm-backlogs ${skillVersion()}\n`);
    return 0;
  }
  if (argv.length === 1 && (first === '--help' || first === '-h')) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }
  stderr.write(`asdm-backlogs: unknown option: ${first ?? ''}\n${USAGE}\n`);
  return 2;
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
  process.exitCode = run(process.argv.slice(2));
}
