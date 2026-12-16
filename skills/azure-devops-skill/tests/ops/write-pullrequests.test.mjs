// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const SOURCE = { refName: 'refs/heads/feature/x', commitId: 'c7', url: 'https://example.invalid/commit/c7' };
const ada = { id: 'guid-ada', providerDisplayName: 'Ada Lovelace', properties: { 'Mail$a': { Value: { $value: 'ada@example.invalid' } } } };
const evaluation = (evaluationId, status) => ({ evaluationId, configuration: { id: 9, type: { displayName: 'Build validation' }, isBlocking: true }, status });
const ARTIFACT = 'vstfs:///CodeReview/CodeReviewId/p1/7';

/**
 * A pull request 7 in the repository r1 whose state changes with the requests.
 * Completion is asynchronous: the status turns "completed" only at the third read after it.
 */
async function withPullRequest(routes, run) {
  const current = {
    pullRequestId: 7,
    status: 'active',
    createdBy: { displayName: 'Alan Turing' },
    title: 'Add numbers',
    description: 'Adds numbers.',
    sourceRefName: 'refs/heads/feature/x',
    targetRefName: 'refs/heads/main',
    lastMergeSourceCommit: SOURCE,
    repository: { id: 'r1', name: 'App', project: { id: 'p1' } },
  };
  const state = { patches: [], reads: 0, completing: false };
  const read = () => {
    state.reads += 1;
    if (state.completing && state.reads >= 3) current.status = 'completed';
    return { body: current };
  };
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/One\/_apis\/git\/pullRequests\/7\?/, read],
    ['GET', /^\/One\/_apis\/git\/repositories\/r1\/pullRequests\/7\?/, read],
    ['GET', /^\/One\/_apis\/git\/repositories\/App\/pullRequests\/7\?/, read],
    ['PATCH', /^\/One\/_apis\/git\/repositories\/r1\/pullRequests\/7\?/, (received) => {
      state.patches.push(received.body);
      if (received.body.status === 'completed') state.completing = true;
      else Object.assign(current, received.body);
      return { body: current };
    }],
    ['GET', /^\/_apis\/identities\?/, { value: [ada] }],
  ]));
  try {
    return await run({ server, state, current });
  } finally {
    await server.close();
  }
}

const writes = (server) => apiRequests(server).filter((request) => request.method !== 'GET');

test('pr create sends both references and the title, and reports the web address of the pull request', async () => {
  const server = await startMockServer(fakeAdo([
    ['POST', /^\/One\/_apis\/git\/repositories\/App\/pullRequests\?/, (received) => ({ body: { ...received.body, pullRequestId: 9, status: 'active', _links: { web: { href: 'https://example.invalid/One/_git/App/pullrequest/9' } } } })],
  ]));
  try {
    const result = await ado(server, ['pr', 'create', '--project', 'One', '--repo', 'App', '--source', 'feature/x', '--target-branch', 'main', '--title', 'Add numbers', '--description', 'Adds numbers.']);
    assert.equal(result.code, 0);
    assert.equal(result.json().pullRequestId, 9);
    assert.equal(result.json().status, 'active');
    assert.equal(result.json().webUrl, 'https://example.invalid/One/_git/App/pullrequest/9');
    const [request] = apiRequests(server);
    assert.deepEqual(request.body, { sourceRefName: 'refs/heads/feature/x', targetRefName: 'refs/heads/main', title: 'Add numbers', description: 'Adds numbers.' });
    assert.equal(request.headers['content-type'], 'application/json');
    const missing = await ado(server, ['pr', 'create', '--project', 'One', '--repo', 'App', '--source', 'feature/x', '--title', 'No target']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  } finally {
    await server.close();
  }
});

test('pr update changes the title and the description with one request of only those fields, then reads the pull request', async () => {
  await withPullRequest([], async ({ server, state }) => {
    const result = await ado(server, ['pr', 'update', '--project', 'One', '--id', '7', '--title', 'New title', '--description', 'New text.']);
    assert.equal(result.code, 0);
    assert.deepEqual(state.patches, [{ title: 'New title', description: 'New text.' }]);
    assert.equal(result.json().title, 'New title');
    assert.equal(apiRequests(server).at(-1).url, '/One/_apis/git/pullRequests/7?api-version=7.1');
  });
});

test('pr update abandons a pull request; --wait reads until the status is reached', async () => {
  await withPullRequest([], async ({ server, state }) => {
    const result = await ado(server, ['pr', 'update', '--project', 'One', '--id', '7', '--repo', 'App', '--status', 'abandoned', '--wait']);
    assert.equal(result.code, 0);
    assert.deepEqual(state.patches, [{ status: 'abandoned' }]);
    assert.equal(result.json().status, 'abandoned');
    assert.equal(writes(server)[0].url, '/One/_apis/git/repositories/r1/pullRequests/7?api-version=7.1');
    assert.equal(apiRequests(server).at(-1).url, '/One/_apis/git/repositories/App/pullRequests/7?api-version=7.1');
  });
});

test('completing a pull request sends only the status and the commit to merge', async () => {
  await withPullRequest([], async ({ server, state }) => {
    const result = await ado(server, ['pr', 'update', '--project', 'One', '--id', '7', '--status', 'completed']);
    assert.equal(result.code, 0);
    assert.deepEqual(state.patches, [{ status: 'completed', lastMergeSourceCommit: { refName: 'refs/heads/feature/x', commitId: 'c7' } }]);
    assert.equal(Object.hasOwn(state.patches[0], 'lastMergeTargetCommit'), false);
  });
});

test('--delete-source-branch adds the completion option; a title given with the completion goes in a request of its own', async () => {
  await withPullRequest([], async ({ server, state }) => {
    const result = await ado(server, ['pr', 'update', '--project', 'One', '--id', '7', '--status', 'completed', '--delete-source-branch', '--title', 'Final']);
    assert.equal(result.code, 0);
    assert.deepEqual(state.patches, [
      { title: 'Final' },
      { status: 'completed', lastMergeSourceCommit: { refName: 'refs/heads/feature/x', commitId: 'c7' }, completionOptions: { deleteSourceBranch: true } },
    ]);
  });
});

test('--wait after completing reads until the status changes; without it the state right after the request is reported', async () => {
  await withPullRequest([], async ({ server, state }) => {
    const waited = await ado(server, ['pr', 'update', '--project', 'One', '--id', '7', '--status', 'completed', '--wait'], { env: { ADO_POLL_INTERVAL: '0.01' } });
    assert.equal(waited.code, 0);
    assert.equal(waited.json().status, 'completed');
    assert.ok(state.reads >= 3, `reads: ${state.reads}`);
  });
  await withPullRequest([], async ({ server }) => {
    const direct = await ado(server, ['pr', 'update', '--project', 'One', '--id', '7', '--status', 'completed']);
    assert.equal(direct.code, 0);
    assert.equal(direct.json().status, 'active');
  });
});

test('pr update rejects an unknown status, an empty update and --wait without --status', async () => {
  await withPullRequest([], async ({ server }) => {
    for (const extra of [['--status', 'merged'], [], ['--wait']]) {
      const result = await ado(server, ['pr', 'update', '--project', 'One', '--id', '7', ...extra]);
      assert.equal(result.code, EXIT_CODES.invalidArguments, extra.join(' ') || '(no option)');
    }
    assert.equal(writes(server).length, 0);
  });
});

test('--dry-run shows the requests of pr create and pr update without sending any', async () => {
  await withPullRequest([['POST', /^\/One\/_apis\/git\/repositories\/App\/pullRequests\?/, { pullRequestId: 9 }]], async ({ server }) => {
    const created = await ado(server, ['pr', 'create', '--project', 'One', '--repo', 'App', '--source', 'feature/x', '--target-branch', 'main', '--title', 'Add numbers', '--dry-run']);
    assert.equal(created.code, 0);
    assert.deepEqual(created.json(), { method: 'POST', url: `${server.origin}/One/_apis/git/repositories/App/pullRequests?api-version=7.1`, body: { sourceRefName: 'refs/heads/feature/x', targetRefName: 'refs/heads/main', title: 'Add numbers' } });
    const completed = await ado(server, ['pr', 'update', '--project', 'One', '--id', '7', '--status', 'completed', '--dry-run']);
    assert.deepEqual(completed.json().body, { status: 'completed', lastMergeSourceCommit: { refName: 'refs/heads/feature/x', commitId: 'c7' } });
    assert.equal(writes(server).length, 0);
  });
});

test('pr policy queue updates the evaluation through the preview policy API so that it runs again', async () => {
  await withPullRequest([
    // The policy API runs an evaluation again when it is updated; it answers 405 to POST.
    ['PATCH', /^\/One\/_apis\/policy\/evaluations\/e2\?/, () => ({ body: evaluation('e2', 'queued') })],
    ['POST', /^\/One\/_apis\/policy\/evaluations\?/, { status: 405, body: { message: 'The requested resource does not support http method POST.' } }],
  ], async ({ server }) => {
    const result = await ado(server, ['pr', 'policy', 'queue', '--project', 'One', '--id', '7', '--evaluation', 'e2']);
    assert.equal(result.code, 0);
    assert.equal(result.json().status, 'queued');
    assert.equal(result.json().type, 'Build validation');
    const [request] = writes(server);
    assert.equal(request.method, 'PATCH');
    assert.equal(request.url, '/One/_apis/policy/evaluations/e2?artifactId=vstfs%3A%2F%2F%2FCodeReview%2FCodeReviewId%2Fp1%2F7&api-version=7.1-preview.1');
    assert.equal(request.body, undefined);
  });
});

test('pr policy wait polls until every evaluation has a result and lists them', async () => {
  let polls = 0;
  await withPullRequest([
    ['GET', /^\/One\/_apis\/policy\/evaluations\?/, () => {
      polls += 1;
      return { body: { value: [evaluation('e1', 'approved'), evaluation('e2', polls >= 2 ? 'approved' : 'running')] } };
    }],
  ], async ({ server }) => {
    const result = await ado(server, ['pr', 'policy', 'wait', '--project', 'One', '--id', '7'], { env: { ADO_POLL_INTERVAL: '0.01' } });
    assert.equal(result.code, 0);
    assert.deepEqual(result.json().map((item) => [item.evaluationId, item.status]), [['e1', 'approved'], ['e2', 'approved']]);
    assert.equal(polls, 2);
    const polled = apiRequests(server).find((request) => request.url.includes('/_apis/policy/evaluations?'));
    assert.equal(queryOf(polled.url)['api-version'], '7.1-preview.1');
    assert.equal(queryOf(polled.url).artifactId, ARTIFACT);
  });
});

test('pr policy wait exits with code 5 when the evaluations do not settle in time', async () => {
  await withPullRequest([
    ['GET', /^\/One\/_apis\/policy\/evaluations\?/, { value: [evaluation('e1', 'approved'), evaluation('e2', 'running')] }],
  ], async ({ server }) => {
    const result = await ado(server, ['pr', 'policy', 'wait', '--project', 'One', '--id', '7'], { env: { ADO_POLL_INTERVAL: '0.01', ADO_POLL_TIMEOUT: '1' } });
    assert.equal(result.code, EXIT_CODES.waitTimedOut);
    assert.match(result.stderr, /gave up waiting for the policy evaluations of pull request 7/);
  });
});

test('pr policy wait exits with code 1 when an evaluation is not approved', async () => {
  await withPullRequest([
    ['GET', /^\/One\/_apis\/policy\/evaluations\?/, { value: [evaluation('e1', 'approved'), evaluation('e2', 'rejected')] }],
  ], async ({ server }) => {
    const result = await ado(server, ['pr', 'policy', 'wait', '--project', 'One', '--id', '7']);
    assert.equal(result.code, EXIT_CODES.operationFailed);
    assert.match(result.stderr, /1 of the evaluations are not approved: Build validation rejected/);
    assert.equal(result.json().length, 2);
  });
});

test('pr reviewer add resolves the identity GUID from the name and adds the reviewer, optionally as required', async () => {
  await withPullRequest([
    ['PUT', /^\/One\/_apis\/git\/repositories\/r1\/pullRequests\/7\/reviewers\?/, (received) => ({ body: { value: received.body.map((reviewer) => ({ id: reviewer.id, displayName: 'Ada Lovelace', isRequired: reviewer.isRequired, vote: 0 })) } })],
  ], async ({ server }) => {
    const result = await ado(server, ['pr', 'reviewer', 'add', '--project', 'One', '--id', '7', '--user', 'ada@example.invalid', '--required']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [{ id: 'guid-ada', displayName: 'Ada Lovelace', isRequired: true, hasDeclined: false, vote: 0 }]);
    assert.deepEqual(writes(server)[0].body, [{ id: 'guid-ada', isRequired: true }]);
    const lookup = apiRequests(server).find((request) => request.url.startsWith('/_apis/identities?'));
    assert.equal(queryOf(lookup.url).filterValue, 'ada@example.invalid');
  });
});

test('pr reviewer remove deletes the reviewer by the identity GUID', async () => {
  await withPullRequest([
    ['DELETE', /^\/One\/_apis\/git\/repositories\/r1\/pullRequests\/7\/reviewers\/guid-ada\?/, {}],
  ], async ({ server }) => {
    const result = await ado(server, ['pr', 'reviewer', 'remove', '--project', 'One', '--id', '7', '--user', 'Ada Lovelace']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { pullRequestId: '7', reviewer: 'Ada Lovelace', removed: true });
    assert.equal(writes(server)[0].url, '/One/_apis/git/repositories/r1/pullRequests/7/reviewers/guid-ada?api-version=7.1');
  });
});

test('pr vote sends the numeric vote as the signed-in identity, or as the reviewer stated', async () => {
  const votes = [];
  await withPullRequest([
    ['PATCH', /^\/One\/_apis\/git\/repositories\/r1\/pullRequests\/7\/reviewers\/[^/?]+\?/, (received) => {
      votes.push(received.body.vote);
      return { body: { id: 'guid-ada', displayName: 'Ada Lovelace', vote: received.body.vote, isRequired: false } };
    }],
  ], async ({ server }) => {
    const approved = await ado(server, ['pr', 'vote', '--project', 'One', '--id', '7', '--vote', 'approve']);
    assert.equal(approved.code, 0);
    assert.equal(approved.json().vote, 10);
    const rejected = await ado(server, ['pr', 'vote', '--project', 'One', '--id', '7', '--vote', 'reject', '--user', 'ada@example.invalid']);
    assert.equal(rejected.json().vote, -10);
    assert.deepEqual(votes, [10, -10]);
    assert.equal(writes(server)[0].url, '/One/_apis/git/repositories/r1/pullRequests/7/reviewers/user-0001?api-version=7.1');
    assert.equal(writes(server)[1].url, '/One/_apis/git/repositories/r1/pullRequests/7/reviewers/guid-ada?api-version=7.1');
    const unknown = await ado(server, ['pr', 'vote', '--project', 'One', '--id', '7', '--vote', 'yes']);
    assert.equal(unknown.code, EXIT_CODES.invalidArguments);
  });
});
