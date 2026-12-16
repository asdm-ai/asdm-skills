// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const connection = {
  id: 'e1',
  name: 'Azure subscription',
  type: 'azurerm',
  url: 'https://management.example.invalid/',
  isReady: true,
  isShared: false,
  authorization: { scheme: 'OAuth', parameters: { token: 'a-secret-token-value' } },
  data: { subscriptionId: 'sub-1', subscriptionName: 'One' },
  serviceEndpointProjectReferences: [{ projectReference: { name: 'One', id: 'p1' } }],
  createdBy: { displayName: 'Ada Lovelace', id: 'u1' },
};
const git = { id: 'e2', name: 'GitHub', type: 'github', url: 'https://api.github.com', isReady: false, authorization: { scheme: 'Token', parameters: { password: 'another-secret' } } };

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/One\/_apis\/serviceendpoint\/endpoints\?/, (received) => ({ body: { value: queryOf(received.url).type === 'azurerm' ? [connection] : [connection, git] } })],
    ['GET', /^\/One\/_apis\/serviceendpoint\/endpoints\/e1\?/, connection],
  ]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('endpoint list reports the connections but never their authorization or data', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['endpoint', 'list', '--project', 'One']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { id: 'e1', name: 'Azure subscription', type: 'azurerm', url: 'https://management.example.invalid/', isReady: true, isShared: false, project: ['One'], createdBy: 'Ada Lovelace' },
      { id: 'e2', name: 'GitHub', type: 'github', url: 'https://api.github.com', isReady: false, isShared: false, project: [], createdBy: null },
    ]);
    assert.equal(result.stdout.includes('secret'), false);
    assert.equal(result.stdout.includes('sub-1'), false);
    assert.equal(apiRequests(server)[0].url, '/One/_apis/serviceendpoint/endpoints?api-version=7.1');
  });
});

test('endpoint list --type passes the type as a filter', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['endpoint', 'list', '--project', 'One', '--type', 'azurerm']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json().map((endpoint) => endpoint.id), ['e1']);
    assert.equal(apiRequests(server)[0].url, '/One/_apis/serviceendpoint/endpoints?type=azurerm&api-version=7.1');
  });
});

test('endpoint show reads one connection without its secrets, and needs the ID', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['endpoint', 'show', '--project', 'One', '--id', 'e1']);
    assert.equal(result.code, 0);
    assert.equal(result.json().name, 'Azure subscription');
    assert.equal(result.stdout.includes('a-secret-token-value'), false);
    assert.equal(apiRequests(server)[0].url, '/One/_apis/serviceendpoint/endpoints/e1?api-version=7.1');
    const missing = await ado(server, ['endpoint', 'show', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});
