// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The branch policy commands: `policy list`, `policy show` and `policy types`.
import { command, required } from '../core/client.mjs';
import { POLICY_TYPE_IDS } from '../core/dialect.mjs';
import { encodeSegment } from '../core/urls.mjs';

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
