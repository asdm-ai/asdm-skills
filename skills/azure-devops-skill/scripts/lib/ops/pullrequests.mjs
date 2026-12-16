// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The pull request commands: `pr show`, `pr list`, `pr policy list`, `pr reviewer list` and `pr thread list`.
import { command, required } from '../core/client.mjs';
import { invalidArguments } from '../core/errors.mjs';
import { encodeSegment } from '../core/urls.mjs';

const ID = { type: 'string', required: true, help: 'ID of the pull request' };
const REPO = { type: 'string', help: 'repository of the pull request; found from the pull request when omitted' };
const STATUSES = new Set(['active', 'all', 'completed', 'abandoned']);

/** A pull request as the commands report it. */
export function describePullRequest(pullRequest) {
  return {
    pullRequestId: pullRequest.pullRequestId,
    status: pullRequest.status,
    createdBy: pullRequest.createdBy?.displayName ?? null,
    creationDate: pullRequest.creationDate ?? null,
    title: pullRequest.title,
    description: pullRequest.description ?? '',
    sourceRefName: pullRequest.sourceRefName ?? null,
    targetRefName: pullRequest.targetRefName ?? null,
    mergeStatus: pullRequest.mergeStatus ?? null,
    lastMergeSourceCommit: pullRequest.lastMergeSourceCommit ?? null,
    webUrl: pullRequest._links?.web?.href ?? null,
  };
}

/** The path of the pull request APIs below a repository; `repository` is a repository ID or name. */
function pullRequestPath(repository, id, suffix = '') {
  return `_apis/git/repositories/${encodeSegment(repository)}/pullRequests/${encodeURIComponent(String(id))}${suffix}`;
}

/**
 * The repository to address a pull request by: the option, or the repository
 * the pull request belongs to (read through the project-level address).
 */
export async function pullRequestRepository(client, id, repository) {
  if (repository !== undefined) return repository;
  const result = await client.api({ project: client.project(), path: `_apis/git/pullRequests/${encodeURIComponent(String(id))}` });
  const own = result.body.repository;
  if (!own?.id && !own?.name) throw invalidArguments('the pull request has no repository; pass --repo');
  return own.id ?? own.name;
}

/** Reads a pull request: below its repository when `repository` is given, otherwise through the project. */
async function getPullRequest(client, id, repository) {
  if (repository !== undefined) {
    const result = await client.api({ project: client.project(), path: pullRequestPath(repository, id) });
    return result.body;
  }
  const result = await client.api({ project: client.project(), path: `_apis/git/pullRequests/${encodeURIComponent(String(id))}` });
  return result.body;
}

/** A policy evaluation as the commands report it: its status and the run it launched. */
export function describeEvaluation(evaluation) {
  return {
    evaluationId: evaluation.evaluationId,
    configurationId: evaluation.configurationId ?? null,
    type: evaluation.configuration?.type?.displayName ?? null,
    status: evaluation.status,
    blocking: evaluation.configuration?.isBlocking ?? null,
    buildId: evaluation.context?.buildId ?? null,
    pipelineId: evaluation.settings?.buildDefinitionId ?? null,
    completedDate: evaluation.completedDate ?? null,
  };
}

export const prShowCommand = command({
  name: 'pr show',
  description: 'Shows one pull request.',
  options: { id: ID, repo: REPO },
  async run(client) {
    required(client.values, 'id');
    client.print(describePullRequest(await getPullRequest(client, client.values.id, client.values.repo)));
  },
});

export const prListCommand = command({
  name: 'pr list',
  description: 'Lists the pull requests of a repository.',
  options: {
    repo: { type: 'string', required: true, help: 'name or ID of the repository' },
    status: { type: 'string', help: 'active, all, completed or abandoned; default: active' },
    source: { type: 'string', help: 'source branch' },
    'target-branch': { type: 'string', help: 'target branch' },
  },
  async run(client) {
    required(client.values, 'repo');
    const { status = 'active', source } = client.values;
    const target = client.values['target-branch'];
    if (!STATUSES.has(status)) throw invalidArguments(`unknown status "${status}"`, 'Use active, all, completed or abandoned.');
    const pullRequests = await client.list({
      project: client.project(),
      path: `_apis/git/repositories/${encodeSegment(client.values.repo)}/pullRequests`,
      query: {
        'searchCriteria.status': status,
        'searchCriteria.sourceRefName': source === undefined ? undefined : client.refName(source),
        'searchCriteria.targetRefName': target === undefined ? undefined : client.refName(target),
      },
    });
    client.print(pullRequests.map(describePullRequest));
  },
});

export const prPolicyListCommand = command({
  name: 'pr policy list',
  description: 'Lists the policy evaluations of a pull request with their status and the run each one launched.',
  options: { id: ID, repo: REPO },
  async run(client) {
    required(client.values, 'id');
    const { id } = client.values;
    const repository = await pullRequestRepository(client, id, client.values.repo);
    const evaluations = await client.list({
      project: client.project(),
      path: pullRequestPath(repository, id, '/policyEvaluations'),
      version: client.dialect.versions.policyEvaluations,
    });
    client.print(evaluations.map(describeEvaluation));
  },
});

export const prReviewerListCommand = command({
  name: 'pr reviewer list',
  description: 'Lists the reviewers of a pull request with their votes.',
  options: { id: ID, repo: REPO },
  async run(client) {
    required(client.values, 'id');
    const { id } = client.values;
    const repository = await pullRequestRepository(client, id, client.values.repo);
    const result = await client.api({ project: client.project(), path: pullRequestPath(repository, id, '/reviewers') });
    client.print((result.body?.value ?? []).map((reviewer) => ({
      id: reviewer.id,
      displayName: reviewer.displayName ?? null,
      vote: reviewer.vote ?? 0,
      isRequired: reviewer.isRequired === true,
      hasDeclined: reviewer.hasDeclined === true,
    })));
  },
});

export const prThreadListCommand = command({
  name: 'pr thread list',
  description: 'Lists the comment threads of a pull request.',
  options: { id: ID, repo: REPO },
  async run(client) {
    required(client.values, 'id');
    const { id } = client.values;
    const repository = await pullRequestRepository(client, id, client.values.repo);
    const result = await client.api({ project: client.project(), path: pullRequestPath(repository, id, '/threads') });
    client.print((result.body?.value ?? []).map((thread) => ({
      id: thread.id,
      status: thread.isExpired ? 'expired' : 'active',
      file: thread.threadContext?.filePath ?? null,
      line: thread.threadContext?.rightFileStart?.line ?? null,
      comments: (thread.comments ?? []).map((comment) => ({
        id: comment.id,
        author: comment.author?.displayName ?? null,
        content: comment.content ?? '',
        publishedDate: comment.publishedDate ?? null,
      })),
    })));
  },
});
