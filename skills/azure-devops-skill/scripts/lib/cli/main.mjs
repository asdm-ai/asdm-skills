// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Command dispatch of the azure-devops-skill command line.
import { skillVersion } from '../core/skill-meta.mjs';

/** Command groups and the command names they will contain when the skill is complete. */
export const COMMAND_GROUPS = [
  ['env', 'env, whoami, doctor'],
  ['rest, project', 'call any API; list, show'],
  ['repo, branch', 'list, show, create, delete'],
  ['file, item, commit', 'push, get, list'],
  ['pr', 'create, show, list, update, policy, reviewer, vote, thread'],
  ['policy', 'list, show, types, build, reviewers, update, delete, create'],
  ['pipeline', 'list, show, create, update, delete, authorize, resource, variable, run, runs, wait, cancel, rerun, timeline, logs, artifacts, artifact, test-summary'],
  ['pool, agent, queue', 'list, show, create, delete'],
  ['workitem, boards', 'types, show, create, update, delete, query'],
  ['endpoint', 'list, show, create, delete'],
];

export function usage() {
  const groups = COMMAND_GROUPS.map(([name, commands]) => `  ${name.padEnd(24)}${commands}`).join('\n');
  return [
    `ado ${skillVersion()}`,
    '',
    'Usage: ado <group> <command> [options]',
    '',
    'Common options: --target cloud|server  --project NAME  --output json|tsv|table  --query JMESPATH  --verbose',
    '',
    'Command groups:',
    groups,
    '',
  ].join('\n');
}

/**
 * Runs one invocation. `io` is an object with `stdout` and `stderr` streams;
 * the return value is the process exit code.
 */
export function run(args, io) {
  const [first] = args;
  if (first === '--version' || first === '-v') {
    io.stdout.write(`${skillVersion()}\n`);
    return 0;
  }
  if (first === '--help' || first === '-h') {
    io.stdout.write(usage());
    return 0;
  }
  if (first === undefined) {
    io.stderr.write(usage());
    return 2;
  }
  io.stderr.write(`ado: '${args.join(' ')}' is not available in this version. Run 'ado --help' to list the command groups.\n`);
  return 2;
}
