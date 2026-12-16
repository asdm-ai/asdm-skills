// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The repository commands: `repo list`, `repo show`, `branch list`, `item get` and `commit list`.
import { command, required } from '../core/client.mjs';
import { invalidArguments } from '../core/errors.mjs';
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
