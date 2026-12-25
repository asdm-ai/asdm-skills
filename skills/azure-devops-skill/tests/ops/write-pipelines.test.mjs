// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const definition = {
  id: 1,
  name: 'CI',
  path: '\\',
  queueName: 'Default',
  revision: 4,
  repository: { id: 'r1', name: 'App', type: 'TfsGit' },
  process: { type: 2, yamlFilename: '/azure-pipelines.yml' },
  variables: {
    BuildConfiguration: { value: 'release', isSecret: false, allowOverride: true },
    Token: { value: null, isSecret: true },
    Old: { value: 'kept' },
  },
};

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/One\/_apis\/git\/repositories\/App\?/, { id: 'r1', name: 'App', defaultBranch: 'refs/heads/main' }],
    // The queues API needs a project.
    ['GET', /^\/One\/_apis\/distributedtask\/queues\?/, { value: [{ id: 9, name: 'Default', pool: { id: 5, name: 'Default' } }] }],
    ['GET', /^\/_apis\/distributedtask\/queues\?/, { status: 400, body: { message: 'The guid specified for parameter ProjectId must not be Guid.Empty.\r\nParameter name: ProjectId', typeName: 'System.ArgumentException, mscorlib' } }],
    ['GET', /^\/One\/_apis\/build\/definitions\?/, { value: [definition, { id: 2, name: 'Docs' }] }],
    ['GET', /^\/One\/_apis\/build\/definitions\/1\?/, definition],
    ['POST', /^\/One\/_apis\/build\/definitions\?/, (received) => ({ body: { ...received.body, id: 7 } })],
    ['PUT', /^\/One\/_apis\/build\/definitions\/1\?/, (received) => ({ body: received.body })],
    ['DELETE', /^\/One\/_apis\/build\/definitions\/1\?/, {}],
    ['PATCH', /^\/One\/_apis\/build\/authorizedresources\?/, {}],
    // The authorization API is asked for the kind of a resource, never for "definition".
    ['GET', /^\/One\/_apis\/build\/authorizedresources\?/, (received) => (queryOf(received.url).type === 'queue'
      ? { body: { value: [{ id: 5, name: 'Default', type: 'queue', authorized: true }] } }
      : { status: 400, body: { message: 'Invalid resource type name "definition".\r\nParameter name: type\r\nActual value was definition.', typeName: 'System.ArgumentOutOfRangeException, mscorlib' } })],
    // The pipelines API starts the run; the build API reports it.
    ['POST', /^\/One\/_apis\/pipelines\/7\/runs\?/, () => ({ body: { id: 55, _links: { web: { href: 'https://example.invalid/One/_build/results?buildId=55' } } } })],
    ['GET', /^\/One\/_apis\/build\/builds\/55\?/, { id: 55, status: 'notStarted', result: null, definition: { id: 7, name: 'Deploy' }, _links: { web: { href: 'https://example.invalid/One/_build/results?buildId=55' } } }],
  ]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

const writes = (server) => apiRequests(server).filter((request) => request.method !== 'GET');
const creates = (server) => apiRequests(server).filter((request) => request.method === 'POST' && request.url.startsWith('/One/_apis/build/definitions'));

test('pipeline create sends a YAML definition with no branch filter of its own', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'create', '--project', 'One', '--name', 'Deploy', '--repo', 'App', '--yaml-path', '/azure-pipelines.yml', '--queue', 'Default', '--skip-first-run']);
    assert.equal(result.code, 0);
    assert.equal(result.json().id, 7);
    assert.equal(result.json().yamlPath, '/azure-pipelines.yml');
    const body = writes(server)[0].body;
    // The queue goes into the definition as its ID.
    assert.deepEqual(body, {
      name: 'Deploy',
      type: 2,
      queue: { id: 9 },
      process: { type: 2, yamlFilename: '/azure-pipelines.yml' },
      repository: { id: 'r1', type: 'TfsGit' },
    });
    assert.equal(Object.hasOwn(body, 'triggers'), false);
    const queueLookup = apiRequests(server).find((request) => request.url.includes('distributedtask/queues')).url;
    assert.equal(queueLookup, '/One/_apis/distributedtask/queues?queueName=Default&api-version=7.1');
  });
});

test('pipeline create authorizes the new pipeline for its agent queue right after the definition, then starts the first run', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'create', '--project', 'One', '--name', 'Deploy', '--repo', 'App', '--yaml-path', 'azure-pipelines.yml', '--queue', 'Default']);
    assert.equal(result.code, 0);
    assert.equal(result.json().authorized, true);
    assert.deepEqual(result.json().run, { id: 55, webUrl: 'https://example.invalid/One/_build/results?buildId=55' });
    const requests = writes(server);
    assert.deepEqual(requests.map((request) => `${request.method} ${request.url}`), [
      'POST /One/_apis/build/definitions?api-version=7.1',
      `PATCH /One/_apis/build/authorizedresources?api-version=5.1-preview.1`,
      'POST /One/_apis/pipelines/7/runs?api-version=7.1',
    ]);
    assert.deepEqual(requests[1].body, { allPipelines: false, pipelines: [{ id: 7 }], resource: { id: 5, type: 'queue' }, authorized: true });
    assert.deepEqual(queryOf(apiRequests(server).find((request) => request.method === 'GET' && request.url.includes('authorizedresources')).url), { type: 'queue', id: '7', 'api-version': '5.1-preview.1' });
    assert.deepEqual(requests[2].body, { resources: { repositories: { self: { refName: 'refs/heads/main' } } } });
  });
});

test('pipeline create --branch names the branch of the first run, and the required options are enforced', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'create', '--project', 'One', '--name', 'Deploy', '--repo', 'App', '--yaml-path', '/azure-pipelines.yml', '--queue', 'Default', '--branch', 'feature/x']);
    assert.equal(writes(server).at(-1).body.resources.repositories.self.refName, 'refs/heads/feature/x');
    // The branch of the first run is the default branch of the definition as well.
    assert.equal(creates(server)[0].body.repository.defaultBranch, 'refs/heads/feature/x');
    const missing = await ado(server, ['pipeline', 'create', '--project', 'One', '--name', 'Deploy', '--repo', 'App']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
    assert.equal(writes(server).length, 3);
  });
});

test('pipeline create --branch is the default branch of the definition even when no first run is started', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'create', '--project', 'One', '--name', 'Deploy', '--repo', 'App', '--yaml-path', '/azure-pipelines.yml', '--queue', 'Default', '--branch', 'feature/x', '--skip-first-run']);
    assert.equal(result.code, 0);
    assert.equal(creates(server)[0].body.repository.defaultBranch, 'refs/heads/feature/x');
    assert.equal(apiRequests(server).some((request) => request.url.includes('/_apis/pipelines/')), false);
  });
});

test('pipeline create puts the definition into --folder, and into no folder of its own otherwise', async () => {
  await withServer([], async (server) => {
    await ado(server, ['pipeline', 'create', '--project', 'One', '--name', 'Deploy', '--repo', 'App', '--yaml-path', '/azure-pipelines.yml', '--queue', 'Default', '--skip-first-run', '--folder', '\\Release']);
    assert.equal(creates(server)[0].body.path, '\\Release');
    await ado(server, ['pipeline', 'create', '--project', 'One', '--name', 'Deploy', '--repo', 'App', '--yaml-path', '/azure-pipelines.yml', '--queue', 'Default', '--skip-first-run']);
    assert.equal(Object.hasOwn(creates(server)[1].body, 'path'), false);
  });
});

test('pipeline update --branch changes the default branch of the definition and keeps everything else', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'update', '--project', 'One', '--id', '1', '--branch', 'feature/y']);
    assert.equal(result.code, 0);
    assert.equal(result.json().defaultBranch, 'refs/heads/feature/y');
    const body = writes(server)[0].body;
    assert.deepEqual(body.repository, { id: 'r1', name: 'App', type: 'TfsGit', defaultBranch: 'refs/heads/feature/y' });
    assert.equal(body.name, 'CI');
    assert.equal(body.path, '\\');
    assert.deepEqual(body.variables, { BuildConfiguration: definition.variables.BuildConfiguration, Old: definition.variables.Old, Token: { isSecret: true } });
  });
});

test('pipeline update changes the YAML file by sending the definition back, without the values of hidden secrets', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'update', '--project', 'One', '--id', '1', '--yaml-path', '/pipelines/build.yml']);
    assert.equal(result.code, 0);
    assert.equal(result.json().yamlPath, '/pipelines/build.yml');
    const body = writes(server)[0].body;
    assert.equal(body.process.yamlFilename, '/pipelines/build.yml');
    assert.equal(body.process.type, 2);
    assert.deepEqual(body.variables, { BuildConfiguration: definition.variables.BuildConfiguration, Old: definition.variables.Old, Token: { isSecret: true } });
    assert.equal(body.name, 'CI');
  });
});

test('pipeline update changes the name, the queue and the folder; an update without changes is an argument error', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'update', '--project', 'One', '--id', '1', '--name', 'CI v2', '--queue', 'Azure Pipelines', '--folder', '\\Release']);
    assert.equal(result.code, 0);
    assert.equal(writes(server)[0].body.name, 'CI v2');
    assert.deepEqual(writes(server)[0].body.queue, { id: 9 });
    assert.equal(writes(server)[0].body.path, '\\Release');
    const empty = await ado(server, ['pipeline', 'update', '--project', 'One', '--id', '1']);
    assert.equal(empty.code, EXIT_CODES.invalidArguments);
  });
});

test('pipeline delete deletes the definition', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'delete', '--project', 'One', '--id', '1']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { id: 1, deleted: true });
    assert.equal(writes(server)[0].url, '/One/_apis/build/definitions/1?api-version=7.1');
    const missing = await ado(server, ['pipeline', 'delete', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});

test('pipeline authorize authorizes a pipeline on its own, and fails when the server still reports it as unauthorized', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'authorize', '--project', 'One', '--id', '1', '--queue', 'Default']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { pipeline: 1, queue: 'Default', authorized: true });
    assert.deepEqual(writes(server)[0].body, { allPipelines: false, pipelines: [{ id: 1 }], resource: { id: 5, type: 'queue' }, authorized: true });
  });
  await withServer([['GET', /^\/One\/_apis\/build\/authorizedresources\?/, { value: [{ id: 5, name: 'Default', type: 'queue', authorized: false }] }]], async (server) => {
    const result = await ado(server, ['pipeline', 'authorize', '--project', 'One', '--id', '1', '--queue', 'Default']);
    assert.equal(result.code, EXIT_CODES.operationFailed);
    assert.match(result.stderr, /still not authorized/);
  });
});

test('pipeline variable set writes a normal, a secret and an overridable variable, keeping the others', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'variable', 'set', '--project', 'One', '--id', '1', '--name', 'Token2', '--value', 'a-new-secret', '--secret', '--allow-override']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { name: 'Token2', value: null, isSecret: true, allowOverride: true });
    assert.equal(result.stdout.includes('a-new-secret'), false);
    assert.deepEqual(writes(server)[0].body.variables, {
      BuildConfiguration: definition.variables.BuildConfiguration,
      Token: { isSecret: true },
      Old: definition.variables.Old,
      Token2: { value: 'a-new-secret', isSecret: true, allowOverride: true },
    });
    const plain = await ado(server, ['pipeline', 'variable', 'set', '--project', 'One', '--id', '1', '--name', 'Old', '--value', 'changed']);
    assert.deepEqual(writes(server)[1].body.variables.Old, { value: 'changed', isSecret: false, allowOverride: false });
    assert.equal(writes(server)[1].url, '/One/_apis/build/definitions/1?api-version=7.1');
  });
});

test('pipeline variable set reads the value from the environment behind @env:, masks it in a dry run, and stops with code 3 when it is not set', async () => {
  process.env.PIPELINE_TOKEN = 'from-the-environment';
  try {
    await withServer([], async (server) => {
      const result = await ado(server, ['pipeline', 'variable', 'set', '--project', 'One', '--id', '1', '--name', 'Token', '--value', '@env:PIPELINE_TOKEN', '--secret']);
      assert.equal(result.code, 0);
      assert.deepEqual(writes(server)[0].body.variables.Token, { value: 'from-the-environment', isSecret: true, allowOverride: false });
      assert.equal(`${result.stdout}${result.stderr}`.includes('from-the-environment'), false);
      // A dry run prints the request it would send; a value that came from the environment is masked there.
      const preview = await ado(server, ['pipeline', 'variable', 'set', '--project', 'One', '--id', '1', '--name', 'Token', '--value', '@env:PIPELINE_TOKEN', '--secret', '--dry-run']);
      assert.equal(preview.code, 0);
      assert.equal(preview.json().body.variables.Token.value, '[redacted]');
      assert.equal(preview.stdout.includes('from-the-environment'), false);
      const missing = await ado(server, ['pipeline', 'variable', 'set', '--project', 'One', '--id', '1', '--name', 'Token', '--value', '@env:NOT_SET_ANYWHERE']);
      assert.equal(missing.code, EXIT_CODES.missingEnvironment);
      assert.match(missing.stderr, /NOT_SET_ANYWHERE/);
      assert.equal(writes(server).length, 1);
    });
  } finally {
    delete process.env.PIPELINE_TOKEN;
  }
});

test('pipeline variable delete removes one variable and keeps the others; an unknown variable is reported', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'variable', 'delete', '--project', 'One', '--id', '1', '--name', 'Old']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { pipeline: 1, name: 'Old', deleted: true });
    assert.deepEqual(writes(server)[0].body.variables, { BuildConfiguration: definition.variables.BuildConfiguration, Token: { isSecret: true } });
    const unknown = await ado(server, ['pipeline', 'variable', 'delete', '--project', 'One', '--id', '1', '--name', 'Nope']);
    assert.equal(unknown.code, EXIT_CODES.operationFailed);
    assert.equal(writes(server).length, 1);
  });
});
