// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { configurationApplies, describePolicy } from '../../scripts/lib/ops/policies.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo } from '../helpers/fake-ado.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const BUILD = '0609b952-1397-4640-95ec-e00a01b2c241';
const REVIEWERS = 'fa4e907d-c982-46e0-93d7-4c4a17cfb7c6';
const scope = (refName, repositoryId = 'r1') => [{ repositoryId, refName, matchKind: 'Exact' }];
const configurations = [
  { id: 11, type: { id: BUILD, displayName: 'Build validation' }, isBlocking: true, isEnabled: true, settings: { buildDefinitionId: 3, scope: scope('refs/heads/main') } },
  { id: 12, type: { id: REVIEWERS, displayName: 'Minimum number of reviewers' }, isBlocking: false, isEnabled: false, settings: { minimumApproverCount: 2, scope: scope('refs/heads/release', null) } },
  { id: 13, type: { id: BUILD, displayName: 'Build validation' }, isBlocking: true, isEnabled: true, settings: { buildDefinitionId: 4, scope: [{ repositoryId: 'r1', refName: 'refs/heads/feature/', matchKind: 'Prefix' }] } },
];

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo([['GET', /^\/One\/_apis\/git\/repositories\/App\?/, { id: 'r1', name: 'App' }], ...routes]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('policy list reports every policy of the project, and --type keeps a type by name, ID or display name', async () => {
  await withServer([['GET', /^\/One\/_apis\/policy\/configurations\?/, { value: configurations }]], async (server) => {
    const all = await ado(server, ['policy', 'list', '--project', 'One']);
    assert.equal(all.code, 0);
    assert.deepEqual(all.json().map((policy) => policy.id), [11, 12, 13]);
    assert.deepEqual(all.json()[0], { id: 11, type: 'Build validation', typeId: BUILD, isBlocking: true, isEnabled: true, settings: configurations[0].settings });
    const byName = await ado(server, ['policy', 'list', '--project', 'One', '--type', 'build']);
    assert.deepEqual(byName.json().map((policy) => policy.id), [11, 13]);
    const byId = await ado(server, ['policy', 'list', '--project', 'One', '--type', REVIEWERS]);
    assert.deepEqual(byId.json().map((policy) => policy.id), [12]);
    const byDisplayName = await ado(server, ['policy', 'list', '--project', 'One', '--type', 'minimum number of reviewers']);
    assert.deepEqual(byDisplayName.json().map((policy) => policy.id), [12]);
    assert.equal(apiRequests(server)[0].url, '/One/_apis/policy/configurations?api-version=7.1');
  });
});

test('policy list --repo and --branch keep the policies of a repository and a branch, including those of the whole project', async () => {
  await withServer([['GET', /^\/One\/_apis\/policy\/configurations\?/, { value: configurations }]], async (server) => {
    const ofRepository = await ado(server, ['policy', 'list', '--project', 'One', '--repo', 'App']);
    assert.deepEqual(ofRepository.json().map((policy) => policy.id), [11, 12, 13]);
    const ofBranch = await ado(server, ['policy', 'list', '--project', 'One', '--repo', 'App', '--branch', 'main']);
    assert.deepEqual(ofBranch.json().map((policy) => policy.id), [11]);
    const ofRelease = await ado(server, ['policy', 'list', '--project', 'One', '--repo', 'App', '--branch', 'release']);
    assert.deepEqual(ofRelease.json().map((policy) => policy.id), [12]);
    const ofFeature = await ado(server, ['policy', 'list', '--project', 'One', '--repo', 'App', '--branch', 'feature/numbers']);
    assert.deepEqual(ofFeature.json().map((policy) => policy.id), [13]);
    const narrow = await ado(server, ['policy', 'list', '--project', 'One', '--repo', 'App', '--branch', 'main', '--type', 'build']);
    assert.deepEqual(narrow.json().map((policy) => policy.id), [11]);
    assert.equal(apiRequests(server)[1].url, '/One/_apis/git/repositories/App?api-version=7.1');
  });
});

test('policy show reads one configuration and policy types lists what the server offers', async () => {
  await withServer([
    ['GET', /^\/One\/_apis\/policy\/configurations\/11\?/, configurations[0]],
    ['GET', /^\/One\/_apis\/policy\/types\?/, { value: [{ id: BUILD, displayName: 'Build validation', description: 'Run a pipeline' }, { id: REVIEWERS, displayName: 'Minimum number of reviewers', description: null }] }],
  ], async (server) => {
    const one = await ado(server, ['policy', 'show', '--project', 'One', '--id', '11']);
    assert.equal(one.code, 0);
    assert.equal(one.json().isBlocking, true);
    const types = await ado(server, ['policy', 'types', '--project', 'One']);
    assert.deepEqual(types.json(), [
      { id: BUILD, displayName: 'Build validation', description: 'Run a pipeline' },
      { id: REVIEWERS, displayName: 'Minimum number of reviewers', description: '' },
    ]);
    const missing = await ado(server, ['policy', 'show', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
    assert.equal(describePolicy({ id: 1 }).isEnabled, null);
  });
});

test('a policy applies to a branch by exact reference or by prefix, and project-wide policies apply everywhere', () => {
  const exact = { settings: { scope: scope('refs/heads/main') } };
  const prefix = { settings: { scope: [{ repositoryId: 'r1', refName: 'refs/heads/release/', matchKind: 'Prefix' }] } };
  const everywhere = { settings: { scope: [{ repositoryId: null, refName: null, matchKind: 'Exact' }] } };
  assert.equal(configurationApplies(exact, { repositoryId: 'r1', ref: 'refs/heads/main' }), true);
  assert.equal(configurationApplies(exact, { repositoryId: 'r1', ref: 'refs/heads/main2' }), false);
  assert.equal(configurationApplies(exact, { repositoryId: 'r2', ref: 'refs/heads/main' }), false);
  assert.equal(configurationApplies(prefix, { ref: 'refs/heads/release/1.0' }), true);
  assert.equal(configurationApplies(prefix, { ref: 'refs/heads/main' }), false);
  assert.equal(configurationApplies(everywhere, { repositoryId: 'r9', ref: 'refs/heads/anything' }), true);
  assert.equal(configurationApplies({ settings: {} }, { repositoryId: 'r1', ref: 'refs/heads/main' }), false);
});
