// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const definition = { id: 1, name: 'CI', path: '\\', queueName: 'Azure Pipelines', revision: 4, repository: { id: 'r1', name: 'App', type: 'TfsGit' }, url: 'https://example.invalid/One/_apis/build/definitions/1' };
const other = { id: 2, name: 'Docs', path: '\\' };
// What the listing of the real APIs carries: no repository, so only the server can filter.
const listing = [{ id: definition.id, name: definition.name, path: definition.path, queueName: definition.queueName, revision: definition.revision, url: definition.url }, other];
const detail = {
  ...definition,
  process: { type: 2, yamlFilename: '/azure-pipelines.yml' },
  variables: { BuildConfiguration: { value: 'release', isSecret: false, allowOverride: true }, Token: { value: null, isSecret: true } },
};

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/One\/_apis\/git\/repositories\/App\?/, { id: 'r1', name: 'App' }],
    ['GET', /^\/One\/_apis\/build\/definitions\?/, (received) => {
      const { repositoryId, repositoryType } = queryOf(received.url);
      if (repositoryId === undefined && repositoryType === undefined) return { body: { value: listing } };
      if (repositoryId !== 'r1' || repositoryType !== 'TfsGit') return { status: 400, body: { message: 'Repository type is missing/invalid. (WebApi)' } };
      return { body: { value: [listing[0]] } };
    }],
    ['GET', /^\/One\/_apis\/build\/definitions\/1\?/, detail],
  ]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('pipeline list reports the definitions of the project; --repo keeps the ones of a repository', async () => {
  await withServer([], async (server) => {
    const all = await ado(server, ['pipeline', 'list', '--project', 'One']);
    assert.equal(all.code, 0);
    // The listing carries no repository, so the entries report none; `pipeline show` has it.
    assert.deepEqual(all.json(), [
      { id: 1, name: 'CI', queueName: 'Azure Pipelines', folder: '\\', revision: 4, repository: null, defaultBranch: null, url: 'https://example.invalid/One/_apis/build/definitions/1' },
      { id: 2, name: 'Docs', queueName: null, folder: '\\', revision: null, repository: null, defaultBranch: null, url: null },
    ]);
    assert.equal(Object.hasOwn(all.json()[0], 'yamlPath'), false);
    const ofRepository = await ado(server, ['pipeline', 'list', '--project', 'One', '--repo', 'App']);
    assert.equal(ofRepository.code, 0);
    assert.deepEqual(ofRepository.json().map((pipeline) => pipeline.name), ['CI']);
    assert.deepEqual(apiRequests(server).map((request) => request.url), [
      '/One/_apis/build/definitions?api-version=7.1',
      '/One/_apis/git/repositories/App?api-version=7.1',
      '/One/_apis/build/definitions?repositoryId=r1&repositoryType=TfsGit&api-version=7.1',
    ]);
  });
});

test('pipeline list passes a repository the server can not filter by as an error', async () => {
  await withServer([['GET', /^\/One\/_apis\/build\/definitions\?/, () => ({ status: 400, body: { message: 'Repository type is missing/invalid. (WebApi)' } })]], async (server) => {
    const result = await ado(server, ['pipeline', 'list', '--project', 'One', '--repo', 'App']);
    assert.equal(result.code, EXIT_CODES.operationFailed);
    assert.match(result.stderr, /HTTP 400/);
  });
});

test('pipeline show reads one definition with the path of its YAML file, by ID or by a unique name', async () => {
  await withServer([], async (server) => {
    const byId = await ado(server, ['pipeline', 'show', '--project', 'One', '--id', '1']);
    assert.equal(byId.code, 0);
    assert.equal(byId.json().yamlPath, '/azure-pipelines.yml');
    assert.equal(byId.json().repository.id, 'r1');
    const byName = await ado(server, ['pipeline', 'show', '--project', 'One', '--name', 'ci']);
    assert.equal(byName.code, 0);
    assert.equal(byName.json().id, 1);
    assert.equal(apiRequests(server).at(-1).url, '/One/_apis/build/definitions/1?api-version=7.1');
    const neither = await ado(server, ['pipeline', 'show', '--project', 'One']);
    assert.equal(neither.code, EXIT_CODES.invalidArguments);
    const unknown = await ado(server, ['pipeline', 'show', '--project', 'One', '--name', 'Nope']);
    assert.equal(unknown.code, EXIT_CODES.operationFailed);
    assert.match(unknown.stderr, /0 pipelines are named "Nope"/);
  });
});

test('pipeline show reports the default branch of the definition', async () => {
  await withServer([['GET', /^\/One\/_apis\/build\/definitions\/1\?/, { ...detail, repository: { ...definition.repository, defaultBranch: 'refs/heads/main' } }]], async (server) => {
    const result = await ado(server, ['pipeline', 'show', '--project', 'One', '--id', '1']);
    assert.equal(result.code, 0);
    assert.equal(result.json().defaultBranch, 'refs/heads/main');
    assert.equal(result.json().queueName, 'Azure Pipelines');
  });
});

test('pipeline show and pipeline list name the queue from the queue object when the definition carries no queueName', async () => {
  const queue = { id: 9, name: 'Default' };
  await withServer([
    ['GET', /^\/One\/_apis\/build\/definitions\/1\?/, { ...detail, queueName: undefined, queue }],
    ['GET', /^\/One\/_apis\/build\/definitions\?/, { value: [{ ...listing[0], queueName: undefined, queue }] }],
  ], async (server) => {
    const shown = await ado(server, ['pipeline', 'show', '--project', 'One', '--id', '1']);
    assert.equal(shown.json().queueName, 'Default');
    const listed = await ado(server, ['pipeline', 'list', '--project', 'One']);
    assert.equal(listed.json()[0].queueName, 'Default');
  });
});

test('a name shared by several pipelines is rejected', async () => {
  await withServer([['GET', /^\/One\/_apis\/build\/definitions\?/, { value: [definition, { ...definition, id: 3 }] }]], async (server) => {
    const result = await ado(server, ['pipeline', 'show', '--project', 'One', '--name', 'CI']);
    assert.equal(result.code, EXIT_CODES.operationFailed);
    assert.match(result.stderr, /2 pipelines are named "CI"/);
  });
});

test('pipeline variable list reports the variables; the values of secrets are hidden by the server', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'variable', 'list', '--project', 'One', '--id', '1']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { name: 'BuildConfiguration', value: 'release', isSecret: false, allowOverride: true },
      { name: 'Token', value: null, isSecret: true, allowOverride: false },
    ]);
    const missing = await ado(server, ['pipeline', 'variable', 'list', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});

test('pipeline resource list asks for each kind of resource of the preview authorization API and reports what is authorized', async () => {
  await withServer([['GET', /^\/One\/_apis\/build\/authorizedresources\?/, (received) => {
    const { type } = queryOf(received.url);
    // The type is the kind of the resource; "definition" is refused by the real API.
    if (type === 'definition') return { status: 400, body: { message: 'Invalid resource type name "definition".\r\nParameter name: type\r\nActual value was definition.', typeName: 'System.ArgumentOutOfRangeException, mscorlib' } };
    const resource = { queue: { id: 5, name: 'Azure Pipelines', type: 'queue', authorized: true }, endpoint: { id: 9, name: 'registry', type: 'endpoint', authorized: false }, variablegroup: { id: 4, name: 'release', type: 'variablegroup', authorized: true } };
    return { body: { value: [resource[type]] } };
  }]], async (server) => {
    const result = await ado(server, ['pipeline', 'resource', 'list', '--project', 'One', '--id', '1']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { id: 5, name: 'Azure Pipelines', type: 'queue', authorized: true },
      { id: 9, name: 'registry', type: 'endpoint', authorized: false },
      { id: 4, name: 'release', type: 'variablegroup', authorized: true },
    ]);
    assert.deepEqual(apiRequests(server).map((request) => request.url), [
      '/One/_apis/build/authorizedresources?type=queue&id=1&api-version=5.1-preview.1',
      '/One/_apis/build/authorizedresources?type=endpoint&id=1&api-version=5.1-preview.1',
      '/One/_apis/build/authorizedresources?type=variablegroup&id=1&api-version=5.1-preview.1',
    ]);
  });
});
