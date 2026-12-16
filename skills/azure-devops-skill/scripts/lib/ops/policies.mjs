// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The branch policy commands: `policy list`, `policy show`, `policy types`,
// and the write commands `policy build create`, `policy reviewers create`, `policy update`, `policy delete` and `policy create`.
import { readFileSync } from 'node:fs';
import { command, required } from '../core/client.mjs';
import { invalidArguments } from '../core/errors.mjs';
import { POLICY_TYPE_IDS } from '../core/dialect.mjs';
import { encodeSegment } from '../core/urls.mjs';
import { pipelineId } from './pipelines.mjs';

/** A policy configuration as the commands report it. */
export function describePolicy(configuration) {
  return {
    id: configuration.id,
    type: configuration.type?.displayName ?? null,
    typeId: configuration.type?.id ?? null,
    isBlocking: configuration.isBlocking ?? null,
    isEnabled: configuration.isEnabled ?? null,
    settings: configuration.settings ?? {},
  };
}

/** The ID behind a policy type named on the command line: a well-known name or the ID itself. */
function typeIdByName(type) {
  return Object.entries(POLICY_TYPE_IDS).find(([name]) => name.toLowerCase() === String(type).toLowerCase())?.[1] ?? type;
}

/** Whether a configuration applies to `repositoryId` and/or the branch `ref`. */
export function configurationApplies(configuration, { repositoryId, ref }) {
  const scope = configuration.settings?.scope ?? [];
  if (repositoryId !== undefined && !scope.some((entry) => !entry.repositoryId || entry.repositoryId === repositoryId)) return false;
  if (ref === undefined) return true;
  return scope.some((entry) => {
    if (!entry.refName) return true;
    if (entry.matchKind === 'Prefix') return ref.startsWith(entry.refName);
    return entry.refName === ref;
  });
}

export const policyListCommand = command({
  name: 'policy list',
  description: 'Lists the branch policies of the project. --repo and --branch keep the ones that apply to a repository or a branch; --type selects by name (build, minimumReviewerCount) or by ID.',
  options: {
    repo: { type: 'string', help: 'name or ID of a repository' },
    branch: { type: 'string', help: 'a branch the policies apply to' },
    type: { type: 'string', help: 'build, minimumReviewerCount or an ID' },
  },
  async run(client) {
    const { repo, branch, type } = client.values;
    const project = client.project();
    const configurations = await client.list({ project, path: '_apis/policy/configurations' });
    const wantedType = type === undefined ? undefined : typeIdByName(type);
    const repositoryId = repo === undefined
      ? undefined
      : (await client.api({ project, path: `_apis/git/repositories/${encodeSegment(repo)}` })).body.id;
    const ref = branch === undefined ? undefined : `refs/heads/${branch}`;
    client.print(configurations
      .filter((configuration) => wantedType === undefined || configuration.type?.id === wantedType || configuration.type?.displayName?.toLowerCase() === String(type).toLowerCase())
      .filter((configuration) => (repositoryId === undefined && ref === undefined) || configurationApplies(configuration, { repositoryId, ref }))
      .map(describePolicy));
  },
});

export const policyShowCommand = command({
  name: 'policy show',
  description: 'Shows one policy configuration.',
  options: { id: { type: 'string', required: true, help: 'ID of the policy configuration' } },
  async run(client) {
    required(client.values, 'id');
    const result = await client.api({ project: client.project(), path: `_apis/policy/configurations/${client.numericId(client.values.id)}` });
    client.print(describePolicy(result.body));
  },
});

export const policyTypesCommand = command({
  name: 'policy types',
  description: 'Lists the policy types the server offers.',
  async run(client) {
    const types = await client.list({ project: client.project(), path: '_apis/policy/types' });
    client.print(types.map((type) => ({ id: type.id, displayName: type.displayName ?? null, description: type.description ?? '' })));
  },
});

// ---- write commands ----

const REPO = { type: 'string', required: true, help: 'name or ID of the repository the policy applies to' };
const BRANCH = { type: 'string', required: true, help: 'the branch the policy applies to' };
const BLOCKING = { type: 'string', help: 'true (default) or false' };
const ENABLED = { type: 'string', help: 'true (default) or false' };

/** Reads a true/false option; anything else is an argument error. */
function onOff(value, name) {
  if (value === undefined) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw invalidArguments(`--${name} must be true or false, not "${value}"`);
}

/** A non-negative integer option, defaulting to 0. */
function minutes(value, name) {
  if (value === undefined) return 0;
  if (!/^\d+$/.test(String(value))) throw invalidArguments(`--${name} must be a number of minutes, not "${value}"`);
  return Number(value);
}

/** The scope of a policy: one repository and one branch. */
async function policyScope(client, repository, branch) {
  const project = client.project();
  const { id } = (await client.api({ project, path: `_apis/git/repositories/${encodeSegment(repository)}` })).body;
  return [{ repositoryId: id, refName: client.refName(branch), matchKind: 'Exact' }];
}

/** Sends a new policy configuration and reports it. */
async function createPolicy(client, typeId, settings, { blocking, enabled }) {
  const result = await client.api({
    project: client.project(),
    path: '_apis/policy/configurations',
    method: 'POST',
    body: { isEnabled: onOff(enabled, 'enabled') ?? true, isBlocking: onOff(blocking, 'blocking') ?? true, type: { id: typeId }, settings },
  });
  if (!result.dryRun) client.print(describePolicy(result.body));
}

/** Reads a JSON file of settings; it must be an object. */
function settingsFrom(file) {
  let settings;
  try {
    settings = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw invalidArguments(`cannot read the settings file "${file}": ${error.message}`);
  }
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
    throw invalidArguments(`the settings file "${file}" must hold a JSON object`);
  }
  return settings;
}

export const policyBuildCreateCommand = command({
  name: 'policy build create',
  description: 'Adds a build validation policy: the pipeline has to pass before a pull request can be completed.',
  options: {
    repo: REPO,
    branch: BRANCH,
    pipeline: { type: 'string', required: true, help: 'ID or name of the pipeline that validates the change' },
    blocking: BLOCKING,
    enabled: ENABLED,
    'valid-duration': { type: 'string', help: 'minutes a passing run stays valid; default 0, until the source branch changes' },
    'filename-pattern': { type: 'string', multiple: true, help: 'path patterns the policy is limited to; repeat the option for several' },
  },
  async run(client) {
    required(client.values, 'repo', 'branch', 'pipeline');
    const { repo, branch, pipeline } = client.values;
    const definitionId = await pipelineId(client, /^\d+$/.test(pipeline) ? { id: pipeline } : { name: pipeline });
    await createPolicy(client, POLICY_TYPE_IDS.build, {
      buildDefinitionId: definitionId,
      scope: await policyScope(client, repo, branch),
      queueOnLatestUpdate: false,
      manualQueueOnly: false,
      displayName: null,
      validDuration: minutes(client.values['valid-duration'], 'valid-duration'),
      // The patterns are a list of paths.
      filenamePatterns: client.values['filename-pattern'] ?? [],
    }, client.values);
  },
});

export const policyReviewersCreateCommand = command({
  name: 'policy reviewers create',
  description: 'Adds a policy that requires a minimum number of reviewers.',
  options: {
    repo: REPO,
    branch: BRANCH,
    count: { type: 'string', required: true, help: 'number of reviewers that have to approve' },
    'submitter-can-vote': { type: 'boolean', help: 'let the author count as a reviewer' },
    blocking: BLOCKING,
    enabled: ENABLED,
  },
  async run(client) {
    required(client.values, 'repo', 'branch', 'count');
    const { repo, branch } = client.values;
    await createPolicy(client, POLICY_TYPE_IDS.minimumReviewerCount, {
      minimumApproverCount: client.count(client.values.count, 'count'),
      scope: await policyScope(client, repo, branch),
      submitterCanVote: client.values['submitter-can-vote'] === true,
      lastPusherCannotVote: false,
      allowDownvotes: false,
      message: null,
      requireVoteOnLastIteration: false,
    }, client.values);
  },
});

export const policyUpdateCommand = command({
  name: 'policy update',
  description: 'Enables, disables, blocks or unblocks a policy, or merges settings from a JSON file into it. The whole configuration is sent back.',
  options: {
    id: { type: 'string', required: true, help: 'ID of the policy configuration' },
    enabled: ENABLED,
    blocking: BLOCKING,
    'settings-file': { type: 'string', help: 'JSON file with settings to merge into the policy' },
  },
  async run(client) {
    required(client.values, 'id');
    const { enabled, blocking } = client.values;
    const file = client.values['settings-file'];
    if (enabled === undefined && blocking === undefined && file === undefined) throw invalidArguments('nothing to update', 'Pass --enabled, --blocking or --settings-file.');
    const project = client.project();
    const path = `_apis/policy/configurations/${client.numericId(client.values.id)}`;
    // The server insists on the whole configuration, so read it, change it and send it back.
    const configuration = { ...(await client.api({ project, path })).body };
    const state = onOff(enabled, 'enabled');
    const stops = onOff(blocking, 'blocking');
    if (state !== undefined) configuration.isEnabled = state;
    if (stops !== undefined) configuration.isBlocking = stops;
    if (file !== undefined) configuration.settings = { ...configuration.settings, ...settingsFrom(file) };
    const saved = await client.api({ project, path, method: 'PUT', body: configuration });
    if (!saved.dryRun) client.print(describePolicy(saved.body));
  },
});

export const policyDeleteCommand = command({
  name: 'policy delete',
  description: 'Deletes a policy configuration.',
  options: { id: { type: 'string', required: true, help: 'ID of the policy configuration' } },
  async run(client) {
    required(client.values, 'id');
    const id = client.numericId(client.values.id);
    const result = await client.api({ project: client.project(), path: `_apis/policy/configurations/${id}`, method: 'DELETE' });
    if (!result.dryRun) client.print({ id, deleted: true });
  },
});

export const policyCreateCommand = command({
  name: 'policy create',
  description: 'Creates a policy of any type from a JSON file: { "type": "build", "isBlocking": true, "isEnabled": true, "settings": { ... } }. The type is a name (build, minimumReviewerCount) or an ID.',
  options: { 'config-file': { type: 'string', required: true, help: 'JSON file with the policy configuration' } },
  async run(client) {
    required(client.values, 'config-file');
    const file = client.values['config-file'];
    let config;
    try {
      config = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      throw invalidArguments(`cannot read the configuration file "${file}": ${error.message}`);
    }
    const type = typeof config?.type === 'string' ? { id: typeIdByName(config.type) } : config?.type;
    if (!type?.id || !config.settings || typeof config.settings !== 'object') {
      throw invalidArguments(`the configuration file "${file}" must hold an object with type and settings`);
    }
    const result = await client.api({
      project: client.project(),
      path: '_apis/policy/configurations',
      method: 'POST',
      body: { isEnabled: config.isEnabled ?? true, isBlocking: config.isBlocking ?? true, type: { id: type.id }, settings: config.settings },
    });
    if (!result.dryRun) client.print(describePolicy(result.body));
  },
});
