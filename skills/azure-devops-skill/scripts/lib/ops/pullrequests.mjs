// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The pull request commands: `pr show`, `pr list`, `pr policy list`, `pr reviewer list`, `pr thread list`,
// and the write commands `pr create`, `pr update`, `pr policy queue`, `pr policy wait`,
// `pr reviewer add`, `pr reviewer remove` and `pr vote`.
import { command, required } from '../core/client.mjs';
import { EXIT_CODES, invalidArguments } from '../core/errors.mjs';
import { evaluationsSettled, pullRequestIn, waitFor } from '../core/polling.mjs';
import { encodeSegment, pullRequestWebUrl } from '../core/urls.mjs';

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
    configurationId: evaluation.configuration?.id ?? null,
    type: evaluation.configuration?.type?.displayName ?? null,
    status: evaluation.status,
    blocking: evaluation.configuration?.isBlocking ?? null,
    buildId: evaluation.context?.buildId ?? null,
    pipelineId: evaluation.configuration?.settings?.buildDefinitionId ?? null,
    completedDate: evaluation.completedDate ?? null,
  };
}

/**
 * The artifact the policy evaluations of a pull request belong to. The policy
 * API names a pull request by the ID of its project and its own ID; the project
 * ID is read from the pull request, through the project-level address.
 */
async function evaluationArtifact(client, id) {
  const result = await client.api({ project: client.project(), path: `_apis/git/pullRequests/${encodeURIComponent(String(id))}` });
  const projectId = result.body.repository?.project?.id;
  if (!projectId) throw invalidArguments('the pull request has no project ID; its policies cannot be addressed');
  return `vstfs:///CodeReview/CodeReviewId/${projectId}/${id}`;
}

/** Lists the policy evaluations of a pull request (see `evaluationArtifact`). */
async function listEvaluations(client, id) {
  const artifactId = await evaluationArtifact(client, id);
  return client.list({ project: client.project(), path: '_apis/policy/evaluations', version: client.dialect.evaluationVersion, query: { artifactId } });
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
    client.print((await listEvaluations(client, client.values.id)).map(describeEvaluation));
  },
});

/** A reviewer as the commands report it. */
function describeReviewer(reviewer) {
  return {
    id: reviewer.id,
    displayName: reviewer.displayName ?? null,
    vote: reviewer.vote ?? 0,
    isRequired: reviewer.isRequired === true,
    hasDeclined: reviewer.hasDeclined === true,
  };
}

export const prReviewerListCommand = command({
  name: 'pr reviewer list',
  description: 'Lists the reviewers of a pull request with their votes.',
  options: { id: ID, repo: REPO },
  async run(client) {
    required(client.values, 'id');
    const { id } = client.values;
    const repository = await pullRequestRepository(client, id, client.values.repo);
    const result = await client.api({ project: client.project(), path: pullRequestPath(repository, id, '/reviewers') });
    client.print((result.body?.value ?? []).map(describeReviewer));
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

// ---- write commands ----

const UPDATE_STATUSES = new Set(['active', 'abandoned', 'completed']);
const VOTES = { approve: 10, 'approve-with-suggestions': 5, 'wait-for-author': -5, reject: -10, reset: 0 };

export const prCreateCommand = command({
  name: 'pr create',
  description: 'Opens a pull request from one branch to another.',
  options: {
    repo: { type: 'string', required: true, help: 'name or ID of the repository' },
    source: { type: 'string', required: true, help: 'the branch with the changes' },
    'target-branch': { type: 'string', required: true, help: 'the branch to merge into' },
    title: { type: 'string', required: true, help: 'title of the pull request' },
    description: { type: 'string', help: 'description of the pull request' },
  },
  async run(client) {
    required(client.values, 'repo', 'source', 'target-branch', 'title');
    const { repo, source, title } = client.values;
    const result = await client.api({
      project: client.project(),
      path: `_apis/git/repositories/${encodeSegment(repo)}/pullRequests`,
      method: 'POST',
      body: {
        sourceRefName: client.refName(source),
        targetRefName: client.refName(client.values['target-branch']),
        title,
        ...(client.values.description === undefined ? {} : { description: client.values.description }),
      },
    });
    if (result.dryRun) return;
    const pullRequest = result.body;
    client.print({
      ...describePullRequest(pullRequest),
      webUrl: pullRequest._links?.web?.href ?? pullRequestWebUrl(client.target, client.project(), repo, pullRequest.pullRequestId),
    });
  },
});

export const prUpdateCommand = command({
  name: 'pr update',
  description: 'Changes the title or the description of a pull request, abandons it, or completes it. Completing merges the pull request and is only done when --status completed is stated.',
  options: {
    id: ID,
    repo: REPO,
    title: { type: 'string', help: 'new title' },
    description: { type: 'string', help: 'new description' },
    status: { type: 'string', help: 'active, abandoned or completed' },
    'delete-source-branch': { type: 'boolean', help: 'when completing: delete the source branch' },
    wait: { type: 'boolean', help: 'after abandoning or completing: read until the pull request has reached the status' },
  },
  async run(client) {
    required(client.values, 'id');
    const { id, title, description, status } = client.values;
    if (status !== undefined && !UPDATE_STATUSES.has(status)) throw invalidArguments(`unknown status "${status}"`, 'Use active, abandoned or completed.');
    if (title === undefined && description === undefined && status === undefined) throw invalidArguments('nothing to update', 'Pass --title, --description or --status.');
    if (client.values.wait && status === undefined) throw invalidArguments('--wait needs --status');
    const project = client.project();
    const pullRequest = await getPullRequest(client, id, client.values.repo);
    const path = pullRequestPath(pullRequest.repository?.id ?? client.values.repo, id);
    const patch = (body) => client.api({ project, path, method: 'PATCH', body });
    const fields = { ...(title === undefined ? {} : { title }), ...(description === undefined ? {} : { description }) };
    if (status === 'completed') {
      // Completion sends only what the rule allows; the other fields go in a request of their own.
      if (Object.keys(fields).length > 0) await patch(fields);
      await patch(client.dialect.completePullRequest(pullRequest, { deleteSourceBranch: client.values['delete-source-branch'] === true }));
    } else {
      await patch({ ...fields, ...(status === undefined ? {} : { status }) });
    }
    if (client.dryRun) return;
    const { pollIntervalSeconds, pollTimeoutSeconds } = client.target.settings;
    const read = () => getPullRequest(client, id, client.values.repo);
    const final = client.values.wait
      ? await waitFor({ probe: read, isDone: pullRequestIn(status), intervalMs: pollIntervalSeconds * 1000, timeoutMs: pollTimeoutSeconds * 1000, label: `pull request ${id} to become ${status}` })
      : await read();
    client.print(describePullRequest(final));
  },
});

export const prPolicyQueueCommand = command({
  name: 'pr policy queue',
  description: 'Runs one policy evaluation of a pull request again.',
  options: {
    id: ID,
    repo: REPO,
    evaluation: { type: 'string', required: true, help: 'ID of the evaluation, as listed by pr policy list' },
  },
  async run(client) {
    required(client.values, 'id', 'evaluation');
    const { id, evaluation } = client.values;
    // The evaluation is updated in place to run again; the policy API answers 405 to POST.
    const result = await client.api({
      project: client.project(),
      path: `_apis/policy/evaluations/${encodeURIComponent(evaluation)}`,
      version: client.dialect.evaluationVersion,
      query: { artifactId: await evaluationArtifact(client, id) },
      method: 'PATCH',
    });
    if (!result.dryRun) client.print(describeEvaluation(result.body));
  },
});

export const prPolicyWaitCommand = command({
  name: 'pr policy wait',
  description: 'Waits until every policy evaluation of a pull request has a result, then lists them. Exits with code 5 when they do not settle in time, and with code 1 when one of them is not approved.',
  options: { id: ID, repo: REPO, timeout: { type: 'string', help: 'seconds to wait; default: ADO_POLL_TIMEOUT (900)' } },
  async run(client) {
    required(client.values, 'id');
    const { id } = client.values;
    const { pollIntervalSeconds, pollTimeoutSeconds } = client.target.settings;
    const evaluations = await waitFor({
      // The pull request is read first for its project ID; every later poll lists the evaluations.
      probe: () => listEvaluations(client, id),
      isDone: evaluationsSettled,
      intervalMs: pollIntervalSeconds * 1000,
      timeoutMs: (client.count(client.values.timeout, 'timeout') ?? pollTimeoutSeconds) * 1000,
      label: `policy evaluations of pull request ${id}`,
    });
    const listed = evaluations.map(describeEvaluation);
    client.print(listed);
    const failed = listed.filter((evaluation) => evaluation.status !== 'approved');
    if (failed.length === 0) return EXIT_CODES.ok;
    client.io.stderr.write(`asdm-ado: ${failed.length} of the evaluations are not approved: ${failed.map((evaluation) => `${evaluation.type ?? evaluation.evaluationId} ${evaluation.status}`).join(', ')}\n`);
    return EXIT_CODES.operationFailed;
  },
});

export const prReviewerAddCommand = command({
  name: 'pr reviewer add',
  description: 'Adds a reviewer to a pull request.',
  options: {
    id: ID,
    repo: REPO,
    user: { type: 'string', required: true, help: 'display name or account of the reviewer' },
    required: { type: 'boolean', help: 'make the reviewer required' },
  },
  async run(client) {
    required(client.values, 'id', 'user');
    const { id } = client.values;
    const repository = await pullRequestRepository(client, id, client.values.repo);
    const identity = await client.findIdentity(client.values.user);
    const result = await client.api({
      project: client.project(),
      path: `${pullRequestPath(repository, id)}/reviewers`,
      method: 'PUT',
      body: [{ id: identity.id, isRequired: client.values.required === true }],
    });
    if (!result.dryRun) client.print((result.body?.value ?? []).map(describeReviewer));
  },
});

export const prReviewerRemoveCommand = command({
  name: 'pr reviewer remove',
  description: 'Removes a reviewer from a pull request.',
  options: { id: ID, repo: REPO, user: { type: 'string', required: true, help: 'display name or account of the reviewer' } },
  async run(client) {
    required(client.values, 'id', 'user');
    const { id } = client.values;
    const repository = await pullRequestRepository(client, id, client.values.repo);
    const identity = await client.findIdentity(client.values.user);
    const result = await client.api({ project: client.project(), path: `${pullRequestPath(repository, id)}/reviewers/${encodeURIComponent(identity.id)}`, method: 'DELETE' });
    if (!result.dryRun) client.print({ pullRequestId: id, reviewer: identity.displayName, removed: true });
  },
});

export const prVoteCommand = command({
  name: 'pr vote',
  description: 'Votes on a pull request as the signed-in identity, or as the reviewer stated with --user.',
  options: {
    id: ID,
    repo: REPO,
    vote: { type: 'string', required: true, help: 'approve, approve-with-suggestions, wait-for-author, reject or reset' },
    user: { type: 'string', help: 'the reviewer who votes; default: the signed-in identity' },
  },
  async run(client) {
    required(client.values, 'id', 'vote');
    const { id } = client.values;
    const vote = VOTES[client.values.vote];
    if (vote === undefined) throw invalidArguments(`unknown vote "${client.values.vote}"`, `Use one of: ${Object.keys(VOTES).join(', ')}.`);
    const repository = await pullRequestRepository(client, id, client.values.repo);
    const identity = client.values.user === undefined ? await client.identity() : await client.findIdentity(client.values.user);
    const result = await client.api({
      project: client.project(),
      path: `${pullRequestPath(repository, id)}/reviewers/${encodeURIComponent(identity.id)}`,
      method: 'PATCH',
      body: { vote },
    });
    if (!result.dryRun) client.print(describeReviewer(result.body));
  },
});
