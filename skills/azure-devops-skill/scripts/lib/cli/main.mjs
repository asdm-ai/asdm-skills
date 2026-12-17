// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Command dispatch of the azure-devops-skill command line.
import { loadEnvironment } from '../core/env.mjs';
import { AdoError, EXIT_CODES, formatError } from '../core/errors.mjs';
import { skillVersion } from '../core/skill-meta.mjs';
import { resolveTarget } from '../core/target.mjs';
import { parseCommonArgs } from './args.mjs';
import { endpointCreateCommand, endpointDeleteCommand, endpointListCommand, endpointShowCommand } from '../ops/endpoints.mjs';
import { envCommand } from '../ops/env.mjs';
import { doctorCommand, whoamiCommand } from '../ops/identity.mjs';
import { projectListCommand, projectShowCommand, restCommand } from '../ops/generic.mjs';
import { pipelineAuthorizeCommand, pipelineCreateCommand, pipelineDeleteCommand, pipelineListCommand, pipelineResourceListCommand, pipelineShowCommand, pipelineUpdateCommand, pipelineVariableDeleteCommand, pipelineVariableListCommand, pipelineVariableSetCommand } from '../ops/pipelines.mjs';
import { policyBuildCreateCommand, policyCreateCommand, policyDeleteCommand, policyListCommand, policyReviewersCreateCommand, policyShowCommand, policyTypesCommand, policyUpdateCommand } from '../ops/policies.mjs';
import { agentListCommand, poolCreateCommand, poolDeleteCommand, poolListCommand, poolShowCommand, queueListCommand } from '../ops/pools.mjs';
import { prCreateCommand, prListCommand, prPolicyListCommand, prPolicyQueueCommand, prPolicyWaitCommand, prReviewerAddCommand, prReviewerListCommand, prReviewerRemoveCommand, prShowCommand, prThreadListCommand, prUpdateCommand, prVoteCommand } from '../ops/pullrequests.mjs';
import { branchCreateCommand, branchDeleteCommand, branchListCommand, commitListCommand, filePushCommand, itemGetCommand, repoCreateCommand, repoDeleteCommand, repoListCommand, repoShowCommand } from '../ops/repos.mjs';
import { pipelineArtifactDownloadCommand, pipelineArtifactsCommand, pipelineCancelCommand, pipelineLogsGetCommand, pipelineLogsListCommand, pipelineRerunCommand, pipelineRunCommand, pipelineRunsListCommand, pipelineRunsShowCommand, pipelineTestSummaryCommand, pipelineTimelineCommand, pipelineWaitCommand } from '../ops/runs.mjs';
import { boardsQueryCommand, workitemCreateCommand, workitemDeleteCommand, workitemShowCommand, workitemTypesCommand, workitemUpdateCommand } from '../ops/workitems.mjs';

/** The implemented commands by path. */
export const COMMANDS = new Map(Object.entries({
  whoami: whoamiCommand,
  doctor: doctorCommand,
  rest: restCommand,
  'project list': projectListCommand,
  'project show': projectShowCommand,
  'repo list': repoListCommand,
  'repo show': repoShowCommand,
  'repo create': repoCreateCommand,
  'repo delete': repoDeleteCommand,
  'branch list': branchListCommand,
  'branch create': branchCreateCommand,
  'branch delete': branchDeleteCommand,
  'file push': filePushCommand,
  'item get': itemGetCommand,
  'commit list': commitListCommand,
  'pr show': prShowCommand,
  'pr list': prListCommand,
  'pr create': prCreateCommand,
  'pr update': prUpdateCommand,
  'pr policy list': prPolicyListCommand,
  'pr policy queue': prPolicyQueueCommand,
  'pr policy wait': prPolicyWaitCommand,
  'pr reviewer list': prReviewerListCommand,
  'pr reviewer add': prReviewerAddCommand,
  'pr reviewer remove': prReviewerRemoveCommand,
  'pr vote': prVoteCommand,
  'pr thread list': prThreadListCommand,
  'policy list': policyListCommand,
  'policy show': policyShowCommand,
  'policy types': policyTypesCommand,
  'policy build create': policyBuildCreateCommand,
  'policy reviewers create': policyReviewersCreateCommand,
  'policy update': policyUpdateCommand,
  'policy delete': policyDeleteCommand,
  'policy create': policyCreateCommand,
  'pipeline list': pipelineListCommand,
  'pipeline show': pipelineShowCommand,
  'pipeline variable list': pipelineVariableListCommand,
  'pipeline resource list': pipelineResourceListCommand,
  'pipeline runs list': pipelineRunsListCommand,
  'pipeline runs show': pipelineRunsShowCommand,
  'pipeline timeline': pipelineTimelineCommand,
  'pipeline logs list': pipelineLogsListCommand,
  'pipeline logs get': pipelineLogsGetCommand,
  'pipeline artifacts': pipelineArtifactsCommand,
  'pipeline test-summary': pipelineTestSummaryCommand,
  'pool list': poolListCommand,
  'pool show': poolShowCommand,
  'agent list': agentListCommand,
  'queue list': queueListCommand,
  'workitem types': workitemTypesCommand,
  'workitem show': workitemShowCommand,
  'boards query': boardsQueryCommand,
  'endpoint list': endpointListCommand,
  'endpoint show': endpointShowCommand,
  'endpoint create': endpointCreateCommand,
  'endpoint delete': endpointDeleteCommand,
  'pool create': poolCreateCommand,
  'pool delete': poolDeleteCommand,
  'workitem create': workitemCreateCommand,
  'workitem update': workitemUpdateCommand,
  'workitem delete': workitemDeleteCommand,
  'pipeline create': pipelineCreateCommand,
  'pipeline update': pipelineUpdateCommand,
  'pipeline delete': pipelineDeleteCommand,
  'pipeline authorize': pipelineAuthorizeCommand,
  'pipeline variable set': pipelineVariableSetCommand,
  'pipeline variable delete': pipelineVariableDeleteCommand,
  'pipeline run': pipelineRunCommand,
  'pipeline wait': pipelineWaitCommand,
  'pipeline cancel': pipelineCancelCommand,
  'pipeline rerun': pipelineRerunCommand,
  'pipeline artifact download': pipelineArtifactDownloadCommand,
}));

/** The commands of the complete skill that this version does not implement yet. */
export const PLANNED_COMMANDS = new Set([
]);

/** Command groups and the command names they contain. */
export const COMMAND_GROUPS = [
  ['env', 'env, whoami, doctor'],
  ['rest, project', 'rest METHOD PATH; project list, project show'],
  ['repo, branch', 'list, show, create, delete'],
  ['file, item, commit', 'file push; item get; commit list'],
  ['pr', 'create, show, list, update, policy list|queue|wait, reviewer add|remove|list, vote, thread list'],
  ['policy', 'list, show, types, build create, reviewers create, update, delete, create'],
  ['pipeline', 'list, show, create, update, delete, authorize, resource list, variable list|set|delete, run, runs list|show, wait, cancel, rerun, timeline, logs list|get, artifacts, artifact download, test-summary'],
  ['pool, agent, queue', 'pool list|show|create|delete; agent list; queue list'],
  ['workitem, boards', 'workitem types|show|create|update|delete; boards query'],
  ['endpoint', 'list, show, create, delete'],
];

/** The longest command path, in words. */
const MAX_DEPTH = 3;

export function usage() {
  const groups = COMMAND_GROUPS.map(([name, commands]) => `  ${name.padEnd(22)}${commands}`).join('\n');
  return [
    `asdm-ado ${skillVersion()}`,
    '',
    'Usage: asdm-ado <group> <command> [options]',
    '',
    'Common options: --target cloud|server  --project NAME  --output json|tsv|table  --query JMESPATH  --verbose  --dry-run',
    'Run "asdm-ado <group> <command> --help" for the options of one command.',
    '',
    'Command groups:',
    groups,
    '',
  ].join('\n');
}

/**
 * Runs one invocation. `io` is an object with `stdout` and `stderr` streams.
 * `options` lets tests provide the environment (`env`), the user file and the
 * workspace root in place of the real ones. The return value is the exit code.
 */
export function run(args, io, options = {}) {
  const [first] = args;
  if (first === '--version' || first === '-v') {
    io.stdout.write(`${skillVersion()}\n`);
    return EXIT_CODES.ok;
  }
  if (first === '--help' || first === '-h') {
    io.stdout.write(usage());
    return EXIT_CODES.ok;
  }
  if (first === undefined) {
    io.stderr.write(usage());
    return EXIT_CODES.invalidArguments;
  }
  return invoke(locate(args), io, options);
}

/**
 * Splits the command line into the command and the arguments it receives.
 * `handler` is `null` for a command that is known but not implemented yet and
 * `undefined` for anything else; both stop after the target has been resolved.
 */
function locate(args) {
  const [first, second] = args;
  if (first === 'env') {
    if (second === undefined || second.startsWith('-')) {
      return { handler: envCommand, argv: args.slice(1), name: 'env', targetOptional: true };
    }
    const alias = COMMANDS.get(second);
    if (alias) return { handler: alias, argv: args.slice(2), name: second, targetOptional: false };
  }
  const words = [];
  for (const arg of args) {
    if (arg.startsWith('-')) break;
    words.push(arg);
  }
  for (let depth = Math.min(MAX_DEPTH, words.length); depth > 0; depth--) {
    const path = words.slice(0, depth).join(' ');
    if (COMMANDS.has(path)) return { handler: COMMANDS.get(path), argv: args.slice(depth), name: path, targetOptional: false };
    if (PLANNED_COMMANDS.has(path)) return { handler: null, argv: args.slice(depth), name: path, targetOptional: false };
  }
  return { handler: undefined, argv: args, name: words.join(' ') || '(none)', targetOptional: false };
}

/**
 * Prepares the context every command receives — the loaded environment and,
 * for every command except `env`, the resolved target — then runs the handler.
 * The target is resolved before the command runs, so a missing target stops
 * the command with exit code 3 whatever the command would do.
 */
function invoke({ handler, argv, name, targetOptional }, io, options) {
  try {
    const values = parseCommonArgs(argv);
    const loaded = loadEnvironment({
      envFile: values['env-file'],
      env: options.env,
      userFile: options.userFile,
      workspaceRoot: options.workspaceRoot,
      cwd: options.cwd,
    });
    // Help needs no target: it is answered before the target is resolved.
    if (values.help) {
      if (handler === envCommand) {
        io.stdout.write(usage());
        return EXIT_CODES.ok;
      }
      if (typeof handler === 'function') return finish(handler(argv, io, { loaded, target: undefined }), io);
    }
    const target = targetOptional ? undefined : resolveTarget(loaded, { target: values.target, project: values.project });
    if (typeof handler !== 'function') {
      io.stderr.write(handler === null
        ? `asdm-ado: "${name}" is not available in this version. Run 'asdm-ado --help' to list the command groups.\n`
        : `asdm-ado: unknown command "${name}". Run 'asdm-ado --help' to list the command groups.\n`);
      return EXIT_CODES.invalidArguments;
    }
    return finish(handler(argv, io, { loaded, target, dialect: options.dialect }), io);
  } catch (error) {
    return reportError(error, io);
  }
}

/** Reports an error whether the command returned a value or a promise; resolves with the exit code. */
function finish(result, io) {
  return isThenable(result) ? result.catch((error) => reportError(error, io)) : result;
}

function isThenable(value) {
  return Boolean(value) && typeof value.then === 'function';
}

function reportError(error, io) {
  io.stderr.write(formatError(error));
  return error instanceof AdoError ? error.exitCode : EXIT_CODES.operationFailed;
}
