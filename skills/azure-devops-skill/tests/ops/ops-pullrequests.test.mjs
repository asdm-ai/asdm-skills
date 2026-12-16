// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const repository = { id: 'r1', name: 'App', project: { id: 'p1' } };
const pullRequest = {
  pullRequestId: 7,
  status: 'active',
  createdBy: { displayName: 'Ada Lovelace' },
  creationDate: '2026-01-02T03:04:05Z',
  title: 'Add numbers',
  description: 'Adds numbers.',
  sourceRefName: 'refs/heads/feature/numbers',
  targetRefName: 'refs/heads/main',
  mergeStatus: 'succeeded',
  lastMergeSourceCommit: { commitId: 'c7', url: 'https://example.invalid/commit/c7' },
  repository,
  _links: { web: { href: 'https://example.invalid/One/_git/App/pullrequest/7' } },
};

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo(routes));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('pr list sends the status and both branches, and reports the fields of the pull requests', async () => {
  await withServer([['GET', /^\/One\/_apis\/git\/repositories\/App\/pullRequests\?/, { value: [pullRequest, { ...pullRequest, pullRequestId: 8, description: undefined }] }]], async (server) => {
    const result = await ado(server, ['pr', 'list', '--project', 'One', '--repo', 'App', '--status', 'completed', '--source', 'feature/x', '--target-branch', 'release']);
    assert.equal(result.code, 0);
    assert.deepEqual(queryOf(apiRequests(server)[0].url), {
      'searchCriteria.status': 'completed',
      'searchCriteria.sourceRefName': 'refs/heads/feature/x',
      'searchCriteria.targetRefName': 'refs/heads/release',
      'api-version': '7.1',
    });
    assert.deepEqual(result.json()[0], {
      pullRequestId: 7,
      status: 'active',
      createdBy: 'Ada Lovelace',
      creationDate: '2026-01-02T03:04:05Z',
      title: 'Add numbers',
      description: 'Adds numbers.',
      sourceRefName: 'refs/heads/feature/numbers',
      targetRefName: 'refs/heads/main',
      mergeStatus: 'succeeded',
      lastMergeSourceCommit: { commitId: 'c7', url: 'https://example.invalid/commit/c7' },
      webUrl: 'https://example.invalid/One/_git/App/pullrequest/7',
    });
    assert.equal(result.json()[1].description, '');
    const active = await ado(server, ['pr', 'list', '--project', 'One', '--repo', 'App']);
    assert.equal(active.code, 0);
    assert.equal(queryOf(apiRequests(server)[1].url)['searchCriteria.status'], 'active');
  });
});

test('pr list rejects an unknown status and needs the repository', async () => {
  await withServer([], async (server) => {
    const status = await ado(server, ['pr', 'list', '--project', 'One', '--repo', 'App', '--status', 'merged']);
    assert.equal(status.code, EXIT_CODES.invalidArguments);
    const repositoryMissing = await ado(server, ['pr', 'list', '--project', 'One']);
    assert.equal(repositoryMissing.code, EXIT_CODES.invalidArguments);
    assert.equal(apiRequests(server).length, 0);
  });
});

test('pr show addresses the repository when it is given, and reads through the project otherwise', async () => {
  await withServer([['GET', /^\/One\/_apis\/git\/repositories\/App\/pullRequests\/7\?/, pullRequest], ['GET', /^\/One\/_apis\/git\/pullRequests\/7\?/, pullRequest]], async (server) => {
    const inRepository = await ado(server, ['pr', 'show', '--project', 'One', '--id', '7', '--repo', 'App']);
    assert.equal(inRepository.code, 0);
    assert.equal(inRepository.json().title, 'Add numbers');
    assert.equal(apiRequests(server)[0].url, '/One/_apis/git/repositories/App/pullRequests/7?api-version=7.1');
    const throughProject = await ado(server, ['pr', 'show', '--project', 'One', '--id', '7']);
    assert.equal(throughProject.code, 0);
    assert.equal(apiRequests(server)[1].url, '/One/_apis/git/pullRequests/7?api-version=7.1');
    const missing = await ado(server, ['pr', 'show', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});

test('pr policy list names the pull request by its project through the preview policy API and reports the status and the run of each evaluation', async () => {
  await withServer([
    // The record of the real API: the configuration carries its ID, its type and the pipeline.
    ['GET', /^\/One\/_apis\/policy\/evaluations\?/, { value: [
      { evaluationId: 'e1', configuration: { id: 5, type: { displayName: 'Minimum number of reviewers' }, isBlocking: true }, status: 'approved', completedDate: '2026-01-02T04:00:00Z' },
      { evaluationId: 'e2', configuration: { id: 9, type: { displayName: 'Build validation' }, isBlocking: true, settings: { buildDefinitionId: 3 } }, status: 'running', context: { buildId: 55 } },
    ] }],
    ['GET', /^\/One\/_apis\/git\/pullRequests\/7\?/, pullRequest],
    ['GET', /policyEvaluations/, { status: 404, body: { message: 'The controller for the path was not found.' } }],
  ], async (server) => {
    const result = await ado(server, ['pr', 'policy', 'list', '--project', 'One', '--id', '7']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { evaluationId: 'e1', configurationId: 5, type: 'Minimum number of reviewers', status: 'approved', blocking: true, buildId: null, pipelineId: null, completedDate: '2026-01-02T04:00:00Z' },
      { evaluationId: 'e2', configurationId: 9, type: 'Build validation', status: 'running', blocking: true, buildId: 55, pipelineId: 3, completedDate: null },
    ]);
    assert.match(apiRequests(server)[0].url, /^\/One\/_apis\/git\/pullRequests\/7\?api-version=7\.1$/);
    const listed = apiRequests(server)[1].url;
    assert.match(listed, /^\/One\/_apis\/policy\/evaluations\?/);
    assert.equal(queryOf(listed)['api-version'], '7.1-preview.1');
    assert.equal(queryOf(listed).artifactId, 'vstfs:///CodeReview/CodeReviewId/p1/7');
    // The repository is not needed: the pull request is named by its project and its ID.
    const withRepository = await ado(server, ['pr', 'policy', 'list', '--project', 'One', '--id', '7', '--repo', 'App']);
    assert.equal(withRepository.code, 0);
    assert.equal(apiRequests(server).length, 4);
    assert.equal(apiRequests(server).some((request) => request.url.includes('policyEvaluations')), false);
  });
});

test('pr reviewer list reports the votes, and pr thread list the comments with their file positions', async () => {
  await withServer([
    ['GET', /^\/One\/_apis\/git\/repositories\/App\/pullRequests\/7\/reviewers\?/, { value: [
      { id: 'u1', displayName: 'Ada Lovelace', vote: 10, isRequired: true, hasDeclined: false },
      { id: 'u2', displayName: 'Alan Turing', vote: -5, isRequired: false, hasDeclined: true },
    ] }],
    ['GET', /^\/One\/_apis\/git\/repositories\/App\/pullRequests\/7\/threads\?/, { value: [
      { id: 1, isExpired: false, threadContext: { filePath: '/src/app.js', rightFileStart: { line: 12 } }, comments: [{ id: 1, author: { displayName: 'Ada Lovelace' }, content: 'Please rename.', publishedDate: '2026-01-03T00:00:00Z' }] },
      { id: 2, isExpired: true, comments: [{ id: 2, author: { displayName: 'Ada Lovelace' }, content: null }] },
    ] }],
  ], async (server) => {
    const reviewers = await ado(server, ['pr', 'reviewer', 'list', '--project', 'One', '--id', '7', '--repo', 'App']);
    assert.equal(reviewers.code, 0);
    assert.deepEqual(reviewers.json(), [
      { id: 'u1', displayName: 'Ada Lovelace', vote: 10, isRequired: true, hasDeclined: false },
      { id: 'u2', displayName: 'Alan Turing', vote: -5, isRequired: false, hasDeclined: true },
    ]);
    const threads = await ado(server, ['pr', 'thread', 'list', '--project', 'One', '--id', '7', '--repo', 'App']);
    assert.equal(threads.code, 0);
    assert.deepEqual(threads.json(), [
      { id: 1, status: 'active', file: '/src/app.js', line: 12, comments: [{ id: 1, author: 'Ada Lovelace', content: 'Please rename.', publishedDate: '2026-01-03T00:00:00Z' }] },
      { id: 2, status: 'expired', file: null, line: null, comments: [{ id: 2, author: 'Ada Lovelace', content: '', publishedDate: null }] },
    ]);
    const missing = await ado(server, ['pr', 'thread', 'list', '--project', 'One', '--repo', 'App']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});
