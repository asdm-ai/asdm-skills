// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo } from '../helpers/fake-ado.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const hosted = { id: 1, name: 'Azure Pipelines', isHosted: true, isInternal: false, size: 0, poolType: 1 };
const local = { id: 5, name: 'Default', isHosted: false, size: 2 };

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/_apis\/distributedtask\/pools\?/, { value: [hosted, local] }],
    ['GET', /^\/_apis\/distributedtask\/pools\/5\?/, local],
    ['GET', /^\/_apis\/distributedtask\/pools\/5\/agents\?/, { value: [
      { id: 11, name: 'agent-linux-1', enabled: true, status: 'online', systemCapabilities: { 'Agent.OS': 'Linux', 'Agent.OSArchitecture': 'x64' }, version: '4.250.1' },
      { id: 12, name: 'agent-off', enabled: false, status: 'offline' },
    ] }],
    // The queues API needs a project: below no project it answers 400.
    ['GET', /^\/One\/_apis\/distributedtask\/queues\?/, { value: [{ id: 3, name: 'Default', pool: { id: 5, name: 'Default' } }, { id: 4, name: 'Azure Pipelines', pool: { id: 1, isHosted: true } }] }],
    ['GET', /^\/_apis\/distributedtask\/queues\?/, { status: 400, body: { $id: '1', innerException: null, message: 'The guid specified for parameter ProjectId must not be Guid.Empty.\r\nParameter name: ProjectId', typeName: 'System.ArgumentException, mscorlib' } }],
  ]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('pool list reports the pools of the organization or collection, below no project', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pool', 'list']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { id: 1, name: 'Azure Pipelines', isHosted: true, isInternal: false, size: 0, poolType: 1 },
      { id: 5, name: 'Default', isHosted: false, isInternal: null, size: 2, poolType: null },
    ]);
    assert.equal(apiRequests(server)[0].url, '/_apis/distributedtask/pools?api-version=7.1');
  });
});

test('pool show reads one pool by its ID, or finds it by a unique name', async () => {
  await withServer([], async (server) => {
    const byId = await ado(server, ['pool', 'show', '--id', '5']);
    assert.equal(byId.code, 0);
    assert.deepEqual(byId.json(), { id: 5, name: 'Default', isHosted: false, isInternal: null, size: 2, poolType: null });
    assert.equal(apiRequests(server)[0].url, '/_apis/distributedtask/pools/5?api-version=7.1');
    const byName = await ado(server, ['pool', 'show', '--name', 'default']);
    assert.equal(byName.code, 0);
    assert.equal(byName.json().id, 5);
    const both = await ado(server, ['pool', 'show', '--id', '5', '--name', 'Default']);
    assert.equal(both.code, EXIT_CODES.invalidArguments);
    const unknown = await ado(server, ['pool', 'show', '--name', 'Nothing']);
    assert.equal(unknown.code, EXIT_CODES.operationFailed);
    assert.match(unknown.stderr, /0 pools are named "Nothing"/);
  });
});

test('agent list lists the agents of a pool given by name or by ID, with their operating system', async () => {
  await withServer([], async (server) => {
    const byName = await ado(server, ['agent', 'list', '--pool', 'Default']);
    assert.equal(byName.code, 0);
    assert.deepEqual(byName.json(), [
      { id: 11, name: 'agent-linux-1', enabled: true, status: 'online', os: 'Linux', version: '4.250.1' },
      { id: 12, name: 'agent-off', enabled: false, status: 'offline', os: null, version: null },
    ]);
    assert.deepEqual(apiRequests(server).map((request) => request.url), ['/_apis/distributedtask/pools?api-version=7.1', '/_apis/distributedtask/pools/5/agents?api-version=7.1']);
    const byId = await ado(server, ['agent', 'list', '--pool', '5']);
    assert.equal(byId.code, 0);
    assert.equal(apiRequests(server).length, 4);
    const missing = await ado(server, ['agent', 'list']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});

test('queue list reports the queues of the project with the pool each one uses', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['queue', 'list', '--project', 'One']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { id: 3, name: 'Default', poolId: 5, pool: 'Default' },
      { id: 4, name: 'Azure Pipelines', poolId: 1, pool: null },
    ]);
    assert.equal(apiRequests(server)[0].url, '/One/_apis/distributedtask/queues?api-version=7.1');
    const withoutProject = await ado(server, ['queue', 'list']);
    assert.equal(withoutProject.code, EXIT_CODES.invalidArguments);
  });
});
