// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The repository commands: `repo list`, `repo show`, `branch list`, `item get`, `commit list`,
// and the write commands `repo create`, `repo delete`, `branch create`, `branch delete` and `file push`.
import { readFileSync, realpathSync } from 'node:fs';
import { relative } from 'node:path';
import { command, required } from '../core/client.mjs';
import { AdoError, invalidArguments } from '../core/errors.mjs';
import { encodeSegment } from '../core/urls.mjs';

/** A repository as the commands report it. */
export function describeRepository(repository) {
  return {
    id: repository.id,
    name: repository.name,
    defaultBranch: repository.defaultBranch ?? null,
    isFork: repository.isFork ?? false,
    remoteUrl: repository.remoteUrl ?? null,
    sshUrl: repository.sshUrl ?? null,
    size: repository.size ?? 0,
    project: repository.project?.name ?? null,
  };
}

const REPO = { type: 'string', required: true, help: 'name or ID of the repository' };

/** The path of a repository API below the project. */
export function repositoryPath(repository, suffix) {
  return `_apis/git/repositories/${encodeSegment(repository)}${suffix}`;
}

export const repoListCommand = command({
  name: 'repo list',
  description: 'Lists the repositories of the project.',
  async run(client) {
    const repositories = await client.list({ project: client.project(), path: '_apis/git/repositories' });
    client.print(repositories.map(describeRepository));
  },
});

export const repoShowCommand = command({
  name: 'repo show',
  description: 'Shows one repository.',
  options: { repo: REPO },
  async run(client) {
    required(client.values, 'repo');
    const result = await client.api({ project: client.project(), path: repositoryPath(client.values.repo, '') });
    client.print(describeRepository(result.body));
  },
});

export const branchListCommand = command({
  name: 'branch list',
  description: 'Lists the branches of a repository with the commit each one points to.',
  options: { repo: REPO },
  async run(client) {
    required(client.values, 'repo');
    const result = await client.api({ project: client.project(), path: repositoryPath(client.values.repo, '/refs'), query: { filter: 'heads/' } });
    const refs = result.body?.value ?? [];
    client.print(refs.map((ref) => ({ name: String(ref.name ?? '').replace(/^refs\/heads\//, ''), objectId: ref.objectId ?? null })));
  },
});

export const itemGetCommand = command({
  name: 'item get',
  description: 'Reads a file of a repository. Without --out the content is written to stdout.',
  options: {
    repo: REPO,
    path: { type: 'string', required: true, help: 'path of the file in the repository' },
    branch: { type: 'string', help: 'the branch to read from; default: the default branch' },
    out: { type: 'string', help: 'file to write the content to' },
  },
  async run(client) {
    required(client.values, 'repo', 'path');
    const { repo, path, branch } = client.values;
    const result = await client.api({
      project: client.project(),
      path: repositoryPath(repo, '/items'),
      query: {
        path: String(path).startsWith('/') ? path : `/${path}`,
        'versionDescriptor.version': branch,
        'versionDescriptor.versionType': branch === undefined ? undefined : 'branch',
      },
      headers: { Accept: 'application/octet-stream' },
    });
    client.save(result.buffer, client.values.out, `${repo}:${path}`);
  },
});

export const commitListCommand = command({
  name: 'commit list',
  description: 'Lists the commits of a branch, newest first.',
  options: {
    repo: REPO,
    branch: { type: 'string', required: true, help: 'the branch to list' },
    top: { type: 'string', help: 'number of commits to return' },
  },
  async run(client) {
    required(client.values, 'repo', 'branch');
    const { repo, branch } = client.values;
    const commits = await client.list({
      project: client.project(),
      path: repositoryPath(repo, '/commits'),
      query: {
        'searchCriteria.itemVersion.version': branch,
        'searchCriteria.itemVersion.versionType': 'branch',
        'searchCriteria.$top': client.count(client.values.top, 'top'),
      },
    });
    client.print(commits.map((commit) => ({
      commitId: commit.commitId,
      comment: commit.comment ?? '',
      author: commit.author?.name ?? null,
      date: commit.author?.date ?? null,
    })));
  },
});

// ---- write commands ----

/** The ID of a commit that does not exist: the old end of a new reference. */
export const NULL_COMMIT = '0'.repeat(40);

/** The commit a branch points to, and whether the branch exists. */
export async function branchObjectId(client, repository, branch) {
  const result = await client.api({ project: client.project(), path: repositoryPath(repository, '/refs'), query: { filter: `heads/${branch}` } });
  const ref = (result.body?.value ?? []).find((entry) => entry.name === `refs/heads/${branch}`);
  return { objectId: ref?.objectId ?? NULL_COMMIT, exists: Boolean(ref) };
}

export const repoCreateCommand = command({
  name: 'repo create',
  description: 'Creates an empty Git repository in the project.',
  options: { name: { type: 'string', required: true, help: 'name of the new repository' } },
  async run(client) {
    required(client.values, 'name');
    const result = await client.api({ project: client.project(), path: '_apis/git/repositories', method: 'POST', body: { name: client.values.name } });
    if (!result.dryRun) client.print(describeRepository(result.body));
  },
});

export const repoDeleteCommand = command({
  name: 'repo delete',
  description: 'Deletes a repository together with its history. It cannot be undone.',
  options: { repo: REPO },
  async run(client) {
    required(client.values, 'repo');
    // A repository is deleted by its ID: given by its name, the API answers 400.
    const repository = (await client.api({ project: client.project(), path: repositoryPath(client.values.repo, '') })).body;
    const result = await client.api({ project: client.project(), path: repositoryPath(repository.id, ''), method: 'DELETE' });
    if (!result.dryRun) client.print({ repository: client.values.repo, deleted: true });
  },
});

/**
 * Updates references through the "update refs" API. The body is the list of
 * updates itself; the API answers 400 when it is wrapped in an object.
 */
async function updateRefs(client, repository, refUpdates) {
  const result = await client.api({ project: client.project(), path: repositoryPath(repository, '/refs'), method: 'POST', body: refUpdates });
  const update = Array.isArray(result.body) ? result.body[0] : undefined;
  // The API answers 200 also for an update it could not make.
  if (!result.dryRun && update?.success === false) {
    throw new AdoError(`the reference "${refUpdates[0].name}" was not updated (${update.updateStatus ?? 'failure'})`, { hint: update.failureMessage ?? undefined });
  }
  return result;
}

export const branchCreateCommand = command({
  name: 'branch create',
  description: 'Creates a branch at the tip of another branch.',
  options: {
    repo: REPO,
    name: { type: 'string', required: true, help: 'name of the new branch' },
    from: { type: 'string', help: 'the branch to start from; default: the default branch of the repository' },
  },
  async run(client) {
    required(client.values, 'repo', 'name');
    const { repo, name } = client.values;
    const defaultBranch = (await client.api({ project: client.project(), path: repositoryPath(repo, '') })).body.defaultBranch;
    const from = String(client.values.from ?? defaultBranch ?? 'main').replace(/^refs\/heads\//, '');
    const { objectId, exists } = await branchObjectId(client, repo, from);
    if (!exists) throw new AdoError(`the branch "${from}" does not exist in the repository "${repo}"`);
    await updateRefs(client, repo, [{ name: `refs/heads/${name}`, oldObjectId: NULL_COMMIT, newObjectId: objectId }]);
    if (!client.dryRun) client.print({ repository: repo, name, objectId, created: true });
  },
});

export const branchDeleteCommand = command({
  name: 'branch delete',
  description: 'Deletes a branch.',
  options: { repo: REPO, name: { type: 'string', required: true, help: 'name of the branch' } },
  async run(client) {
    required(client.values, 'repo', 'name');
    const { repo, name } = client.values;
    const { objectId, exists } = await branchObjectId(client, repo, name);
    if (!exists) throw new AdoError(`the branch "${name}" does not exist in the repository "${repo}"`);
    await updateRefs(client, repo, [{ name: `refs/heads/${name}`, oldObjectId: objectId, newObjectId: NULL_COMMIT }]);
    if (!client.dryRun) client.print({ repository: repo, name, deleted: true });
  },
});

/** A local file as a change of a push. Its path in the repository is its real path below the working directory; binary files travel as base64. */
function fileChange(changeType, path) {
  let content;
  let below;
  try {
    content = readFileSync(path);
    below = relative(process.cwd(), realpathSync(path)).replaceAll('\\', '/');
  } catch (error) {
    throw new AdoError(`cannot read the file "${path}": ${error.message}`);
  }
  const binary = content.subarray(0, 8000).includes(0);
  return {
    changeType,
    item: { path: `/${below}` },
    newContent: binary
      ? { content: content.toString('base64'), contentType: 'base64encoded' }
      : { content: content.toString('utf8'), contentType: 'rawtext' },
  };
}

export const filePushCommand = command({
  name: 'file push',
  description: 'Commits local files to a branch in one push. --add creates a file or replaces it, --edit changes a file that exists on the branch.',
  options: {
    repo: REPO,
    branch: { type: 'string', required: true, help: 'the branch to push to; it is created when it does not exist' },
    message: { type: 'string', required: true, help: 'the commit message' },
    add: { type: 'string', multiple: true, help: 'local path of a file to add; repeat the option for several files' },
    edit: { type: 'string', multiple: true, help: 'local path of a file to change; repeat the option for several files' },
  },
  async run(client) {
    required(client.values, 'repo', 'branch', 'message');
    const { repo, branch, message } = client.values;
    const changes = [...(client.values.add ?? []).map((path) => fileChange('add', path)), ...(client.values.edit ?? []).map((path) => fileChange('edit', path))];
    if (changes.length === 0) throw invalidArguments('pass --add or --edit at least once');
    const { objectId } = await branchObjectId(client, repo, branch);
    const result = await client.api({
      project: client.project(),
      path: repositoryPath(repo, '/pushes'),
      method: 'POST',
      body: { refUpdates: [{ name: `refs/heads/${branch}`, oldObjectId: objectId }], commits: [{ comment: message, changes }] },
    });
    if (result.dryRun) return;
    const commit = (result.body?.commits ?? [])[0] ?? {};
    client.print({ repository: repo, branch, commitId: commit.commitId ?? null, webUrl: commit.remoteUrl ?? null, files: changes.length });
  },
});
