// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Command dispatch of the azure-devops-skill command line.
import { loadEnvironment } from '../core/env.mjs';
import { AdoError, EXIT_CODES, formatError } from '../core/errors.mjs';
import { skillVersion } from '../core/skill-meta.mjs';
import { resolveTarget } from '../core/target.mjs';
import { parseCommonArgs } from './args.mjs';
import { envCommand } from '../ops/env.mjs';

/** Commands below the `env` group; `null` marks a command that is known but not implemented yet. */
export const ENV_COMMANDS = {
  whoami: null,
  doctor: null,
};

/** Commands without a group; `null` marks a command that is known but not implemented yet. */
export const TOP_LEVEL_COMMANDS = {
  ...ENV_COMMANDS,
  rest: null,
};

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

  const located = locate(args);
  return invoke(located.handler, located.argv, io, located.targetOptional);
}

/**
 * Splits the command line into the handler and the arguments it receives.
 * `handler` is `null` for a command that is known but not implemented yet and
 * `undefined` for anything else; both stop after the target has been resolved.
 */
function locate(args) {
  const [first, second, ...rest] = args;
  if (first === 'env' && (second === undefined || second.startsWith('-'))) {
    return { handler: envCommand, argv: args.slice(1), targetOptional: true };
  }
  if (first === 'env' && Object.hasOwn(ENV_COMMANDS, second)) {
    return { handler: ENV_COMMANDS[second], argv: rest, targetOptional: false };
  }
  if (Object.hasOwn(TOP_LEVEL_COMMANDS, first)) {
    return { handler: TOP_LEVEL_COMMANDS[first], argv: args.slice(1), targetOptional: false };
  }
  return { handler: undefined, argv: args, targetOptional: false };
}

/**
 * Prepares the context every command receives — the loaded environment and,
 * for every command except `env`, the resolved target — then runs the handler.
 * The target is resolved before the command runs, so a missing target stops
 * the command with exit code 3 whatever the command would do.
 */
function invoke(handler, argv, io, targetOptional) {
  let context;
  try {
    const values = parseCommonArgs(argv);
    const loaded = loadEnvironment({ envFile: values['env-file'] });
    const target = targetOptional ? undefined : resolveTarget(loaded, { target: values.target, project: values.project });
    context = { loaded, target };
  } catch (error) {
    return reportError(error, io);
  }
  if (typeof handler !== 'function') {
    io.stderr.write('ado: this command is not available in this version. Run \'ado --help\' to list the command groups.\n');
    return 2;
  }
  try {
    return handler(argv, io, context);
  } catch (error) {
    return reportError(error, io);
  }
}

function reportError(error, io) {
  io.stderr.write(formatError(error));
  return error instanceof AdoError ? error.exitCode : EXIT_CODES.operationFailed;
}
