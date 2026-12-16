// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo } from '../helpers/fake-ado.mjs';
import { removeDir, tempDir, writeFiles } from '../helpers/fixtures.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const BUILD = '0609b952-1397-4640-95ec-e00a01b2c241';
const REVIEWERS = 'fa4e907d-c982-46e0-93d7-4c4a17cfb7c6';
const mainScope = [{ repositoryId: 'r1', refName: 'refs/heads/main', matchKind: 'Exact' }];
const existing = {
  id: 11,
  type: { id: REVIEWERS, displayName: 'Minimum number of reviewers', description: 'Requires approval' },
  isBlocking: true,
  isEnabled: true,
  revision: 4,
  settings: { minimumApproverCount: 1, scope: mainScope, submitterCanVote: false, message: null },
  createdDate: '2026-01-01T00:00:00Z',
  createdBy: { displayName: 'Ada Lovelace' },
};

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/One\/_apis\/git\/repositories\/App\?/, { id: 'r1', name: 'App' }],
    ['GET', /^\/One\/_apis\/build\/definitions\?/, { value: [{ id: 3, name: 'CI' }, { id: 4, name: 'Nightly' }] }],
    // The file name patterns are a list; an object in their place is what the real API refuses.
    ['POST', /^\/One\/_apis\/policy\/configurations\?/, (received) => (received.body.settings?.filenamePatterns !== undefined && !Array.isArray(received.body.settings.filenamePatterns)
      ? { status: 400, body: { message: 'TF402457: The settings for this policy are not correctly formatted.', typeName: 'Microsoft.TeamFoundation.Policy.WebApi.PolicyValidationException, Microsoft.TeamFoundation.Policy.WebApi' } }
      : { body: { ...received.body, id: 21 } })],
    ['GET', /^\/One\/_apis\/policy\/configurations\/11\?/, existing],
    ['PUT', /^\/One\/_apis\/policy\/configurations\/11\?/, (received) => ({ body: { ...existing, ...received.body } })],
    ['DELETE', /^\/One\/_apis\/policy\/configurations\/11\?/, {}],
  ]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

const writes = (server) => apiRequests(server).filter((request) => request.method !== 'GET');

test('policy build create sends the build type, the scope of the branch and the pipeline, as blocking and enabled', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['policy', 'build', 'create', '--project', 'One', '--repo', 'App', '--branch', 'main', '--pipeline', '3']);
    assert.equal(result.code, 0);
    assert.equal(result.json().id, 21);
    assert.equal(result.json().isBlocking, true);
    assert.deepEqual(writes(server)[0].body, {
      isEnabled: true,
      isBlocking: true,
      type: { id: BUILD },
      settings: {
        buildDefinitionId: 3,
        scope: mainScope,
        queueOnLatestUpdate: false,
        manualQueueOnly: false,
        displayName: null,
        validDuration: 0,
        filenamePatterns: [],
      },
    });
    assert.equal(writes(server)[0].url, '/One/_apis/policy/configurations?api-version=7.1');
  });
});

test('policy build create resolves a pipeline given by name and honours the switches', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, [
      'policy', 'build', 'create', '--project', 'One', '--repo', 'App', '--branch', 'release', '--pipeline', 'Nightly',
      '--blocking', 'false', '--enabled', 'false', '--valid-duration', '720', '--filename-pattern', 'src/*', '--filename-pattern', '!docs/*',
    ]);
    assert.equal(result.code, 0);
    const { isEnabled, isBlocking, settings } = writes(server)[0].body;
    assert.deepEqual({ isEnabled, isBlocking, buildDefinitionId: settings.buildDefinitionId, validDuration: settings.validDuration, patterns: settings.filenamePatterns, scope: settings.scope }, {
      isEnabled: false,
      isBlocking: false,
      buildDefinitionId: 4,
      validDuration: 720,
      patterns: ['src/*', '!docs/*'],
      scope: [{ repositoryId: 'r1', refName: 'refs/heads/release', matchKind: 'Exact' }],
    });
    const wrong = await ado(server, ['policy', 'build', 'create', '--project', 'One', '--repo', 'App', '--branch', 'main', '--pipeline', 'Nope']);
    assert.equal(wrong.code, EXIT_CODES.operationFailed);
    const notAFlag = await ado(server, ['policy', 'build', 'create', '--project', 'One', '--repo', 'App', '--branch', 'main', '--pipeline', '3', '--blocking', 'maybe']);
    assert.equal(notAFlag.code, EXIT_CODES.invalidArguments);
    assert.equal(writes(server).length, 1);
  });
});

test('policy reviewers create sends the reviewer count, the scope and whether the author may count', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['policy', 'reviewers', 'create', '--project', 'One', '--repo', 'App', '--branch', 'main', '--count', '2', '--submitter-can-vote']);
    assert.equal(result.code, 0);
    assert.equal(writes(server)[0].body.type.id, REVIEWERS);
    assert.deepEqual(writes(server)[0].body.settings, {
      minimumApproverCount: 2,
      scope: mainScope,
      submitterCanVote: true,
      lastPusherCannotVote: false,
      allowDownvotes: false,
      message: null,
      requireVoteOnLastIteration: false,
    });
    const zero = await ado(server, ['policy', 'reviewers', 'create', '--project', 'One', '--repo', 'App', '--branch', 'main', '--count', '0']);
    assert.equal(zero.code, EXIT_CODES.invalidArguments);
  });
});

test('policy update disables and enables a policy by sending the whole configuration back', async () => {
  await withServer([], async (server) => {
    const disabled = await ado(server, ['policy', 'update', '--project', 'One', '--id', '11', '--enabled', 'false']);
    assert.equal(disabled.code, 0);
    assert.equal(disabled.json().isEnabled, false);
    assert.deepEqual(writes(server)[0].body, { ...existing, isEnabled: false });
    assert.equal(writes(server)[0].url, '/One/_apis/policy/configurations/11?api-version=7.1');
    const enabled = await ado(server, ['policy', 'update', '--project', 'One', '--id', '11', '--enabled', 'true']);
    assert.equal(enabled.json().isEnabled, true);
    assert.equal(apiRequests(server)[0].url, '/One/_apis/policy/configurations/11?api-version=7.1');
  });
});

test('policy update changes whether the policy blocks and merges settings from a file; a bad value or an empty update is rejected', async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { 'settings.json': '{"minimumApproverCount":3,"message":"Three please"}' });
    await withServer([], async (server) => {
      const unblocked = await ado(server, ['policy', 'update', '--project', 'One', '--id', '11', '--blocking', 'false', '--settings-file', join(dir, 'settings.json')]);
      assert.equal(unblocked.code, 0);
      const body = writes(server)[0].body;
      assert.equal(body.isBlocking, false);
      assert.deepEqual(body.settings, { ...existing.settings, minimumApproverCount: 3, message: 'Three please' });
      assert.equal(body.revision, 4);
      for (const extra of [[], ['--enabled', 'on'], ['--blocking', 'false', '--settings-file', join(dir, 'missing.json')]]) {
        const rejected = await ado(server, ['policy', 'update', '--project', 'One', '--id', '11', ...extra]);
        assert.equal(rejected.code, EXIT_CODES.invalidArguments, extra.join(' ') || '(no option)');
      }
      assert.equal(writes(server).length, 1);
    });
  } finally {
    removeDir(dir);
  }
});

test('policy create builds a policy of any type from a JSON file, with the type by name or by ID', async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, {
      'commenter.json': JSON.stringify({ type: 'commentRequirements', isBlocking: false, isEnabled: true, settings: { message: 'Keep comments polite', scope: mainScope } }),
      'by-id.json': JSON.stringify({ type: { id: BUILD }, settings: { buildDefinitionId: 3, scope: mainScope } }),
      'broken.json': JSON.stringify({ settings: {} }),
      'not-json.json': '{oops',
    });
    await withServer([], async (server) => {
      const named = await ado(server, ['policy', 'create', '--project', 'One', '--config-file', join(dir, 'commenter.json')]);
      assert.equal(named.code, 0);
      assert.deepEqual(writes(server)[0].body, { isEnabled: true, isBlocking: false, type: { id: 'commentRequirements' }, settings: { message: 'Keep comments polite', scope: mainScope } });
      const byId = await ado(server, ['policy', 'create', '--project', 'One', '--config-file', join(dir, 'by-id.json')]);
      assert.deepEqual(writes(server)[1].body, { isEnabled: true, isBlocking: true, type: { id: BUILD }, settings: { buildDefinitionId: 3, scope: mainScope } });
      const noType = await ado(server, ['policy', 'create', '--project', 'One', '--config-file', join(dir, 'broken.json')]);
      assert.equal(noType.code, EXIT_CODES.invalidArguments);
      const notJson = await ado(server, ['policy', 'create', '--project', 'One', '--config-file', join(dir, 'not-json.json')]);
      assert.equal(notJson.code, EXIT_CODES.invalidArguments);
      assert.equal(writes(server).length, 2);
    });
  } finally {
    removeDir(dir);
  }
});

test('policy delete deletes the configuration; --dry-run shows the requests without sending them', async () => {
  await withServer([], async (server) => {
    const removed = await ado(server, ['policy', 'delete', '--project', 'One', '--id', '11']);
    assert.equal(removed.code, 0);
    assert.deepEqual(removed.json(), { id: 11, deleted: true });
    assert.equal(writes(server)[0].url, '/One/_apis/policy/configurations/11?api-version=7.1');
  });
  await withServer([], async (server) => {
    const disabled = await ado(server, ['policy', 'update', '--project', 'One', '--id', '11', '--enabled', 'false', '--dry-run']);
    assert.equal(disabled.code, 0);
    assert.deepEqual(disabled.json().body, { ...existing, isEnabled: false });
    assert.equal(disabled.json().method, 'PUT');
    const created = await ado(server, ['policy', 'delete', '--project', 'One', '--id', '11', '--dry-run']);
    assert.equal(created.json().method, 'DELETE');
    assert.equal(writes(server).length, 0);
  });
});
