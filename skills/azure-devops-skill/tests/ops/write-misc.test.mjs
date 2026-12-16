// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { dialectFor } from '../../scripts/lib/core/dialect.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const types = { value: [{ name: '任务', referenceName: 'Microsoft.VSTS.WorkItemTypes.Task' }, { name: 'Bug', referenceName: 'Microsoft.VSTS.WorkItemTypes.Bug' }] };
const fieldsOf = (patch, base = {}) => ({ id: 100, rev: 1, fields: { ...base, ...Object.fromEntries(patch.map((operation) => [operation.path.replace(/^\/fields\//, ''), operation.value])) } });

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/One\/_apis\/wit\/workitemtypes\?/, types],
    // The type follows the dollar sign directly, below the project; both the slash between them and the
    // address without a project are what the real API answers 404.
    ['POST', /^\/One\/_apis\/wit\/workitems\/\$[^/][^?]*\?/, (received) => ({ body: fieldsOf(received.body, { 'System.WorkItemType': '任务' }) })],
    ['POST', /^\/(?:One\/)?_apis\/wit\/workitems\/\$\/[^?]+\?/, { status: 404, body: { message: 'The controller for path was not found or does not implement IController.' } }],
    ['POST', /^\/_apis\/wit\/workitems\/\$[^/][^?]*\?/, { status: 404, body: '<html><head><title>404 - Page not found</title></head></html>' }],
    ['PATCH', /^\/_apis\/wit\/workitems\/100\?/, (received) => ({ body: { ...fieldsOf(received.body, { 'System.Title': 'Fix it' }), rev: 2 } })],
    ['DELETE', /^\/_apis\/wit\/workitems\/100\?/, {}],
    ['GET', /^\/_apis\/projects\/One\?/, { id: 'p1', name: 'One' }],
    // The real API refuses a connection without an authorization, and an authorization without a single parameter.
    ['POST', /^\/One\/_apis\/serviceendpoint\/endpoints\?/, (received) => {
      if (received.body.authorization === undefined) return { status: 400, body: { message: 'Service Connection Authorization cannot be null.', typeName: 'Microsoft.VisualStudio.Services.Common.VssPropertyValidationException, Microsoft.VisualStudio.Services.Common' } };
      if (Object.keys(received.body.authorization.parameters ?? {}).length === 0) return { status: 400, body: { message: 'The collection must contain at least one element.\r\nParameter name: endpoint.Authorization.Parameters', typeName: 'System.ArgumentException, mscorlib' } };
      return { body: { ...received.body, id: 'e9' } };
    }],
    ['DELETE', /^\/One\/_apis\/serviceendpoint\/endpoints\/e9\?/, {}],
    ['POST', /^\/_apis\/distributedtask\/pools\?/, (received) => ({ body: { ...received.body, id: 12, isHosted: false, poolType: 1 } })],
    ['GET', /^\/_apis\/distributedtask\/pools\/12\?/, { id: 12, name: 'Probe' }],
    ['GET', /^\/_apis\/distributedtask\/pools\?/, { value: [{ id: 12, name: 'Probe' }] }],
    ['DELETE', /^\/_apis\/distributedtask\/pools\/12\?/, {}],
  ]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

const writes = (server) => apiRequests(server).filter((request) => request.method !== 'GET');

test('workitem create matches the type against the types of the project and sends a JSON Patch of the fields', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['workitem', 'create', '--project', 'One', '--type', 'Task', '--title', 'Write the docs', '--field', 'System.State=Active', '--field', 'System.Tags=docs']);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.json().id, 100);
    assert.equal(result.json().title, 'Write the docs');
    const [request] = writes(server);
    assert.equal(request.url, '/One/_apis/wit/workitems/$Microsoft.VSTS.WorkItemTypes.Task?api-version=7.1');
    assert.equal(request.headers['content-type'], 'application/json-patch+json');
    assert.deepEqual(request.body, [
      { op: 'add', path: '/fields/System.Title', value: 'Write the docs' },
      { op: 'add', path: '/fields/System.State', value: 'Active' },
      { op: 'add', path: '/fields/System.Tags', value: 'docs' },
    ]);
  });
});

test('workitem create accepts the reference name and ignores case; an unknown type is an argument error', async () => {
  await withServer([], async (server) => {
    const byReference = await ado(server, ['workitem', 'create', '--project', 'One', '--type', 'bug', '--title', 'Crash']);
    assert.equal(byReference.code, 0, byReference.stderr);
    assert.match(writes(server)[0].url, /^\/One\/_apis\/wit\/workitems\/\$Microsoft\.VSTS\.WorkItemTypes\.Bug\?api-version=7\.1$/);
    const unknown = await ado(server, ['workitem', 'create', '--project', 'One', '--type', 'Epic', '--title', 'No such type']);
    assert.equal(unknown.code, EXIT_CODES.invalidArguments);
    assert.match(unknown.stderr, /no work item type named "Epic"/);
  });
});

test('workitem update sends a patch of the changed fields; an update without changes is an argument error', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['workitem', 'update', '--project', 'One', '--id', '100', '--title', 'Write the docs well', '--field', 'System.State=Closed']);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.json().rev, 2);
    assert.equal(result.json().title, 'Write the docs well');
    assert.equal(writes(server)[0].url, '/_apis/wit/workitems/100?api-version=7.1');
    assert.equal(writes(server)[0].headers['content-type'], 'application/json-patch+json');
    assert.deepEqual(writes(server)[0].body, [
      { op: 'add', path: '/fields/System.Title', value: 'Write the docs well' },
      { op: 'add', path: '/fields/System.State', value: 'Closed' },
    ]);
    const empty = await ado(server, ['workitem', 'update', '--project', 'One', '--id', '100']);
    assert.equal(empty.code, EXIT_CODES.invalidArguments);
  });
});

test('workitem delete moves the item to the recycle bin; --destroy is for the cloud only', async () => {
  await withServer([], async (server) => {
    const cloud = await ado(server, ['workitem', 'delete', '--project', 'One', '--id', '100', '--destroy']);
    assert.equal(cloud.code, 0, cloud.stderr);
    assert.deepEqual(cloud.json(), { id: 100, deleted: true, destroyed: true });
    assert.equal(queryOf(writes(server)[0].url).destroy, 'true');
    const serverTarget = await ado(server, ['workitem', 'delete', '--project', 'One', '--id', '100', '--destroy'], { target: 'server' });
    assert.equal(serverTarget.code, EXIT_CODES.invalidArguments);
    assert.match(serverTarget.stderr, /not available on this server/);
    assert.equal(writes(server).length, 1);
    const recycleBin = await ado(server, ['workitem', 'delete', '--project', 'One', '--id', '100'], { target: 'server' });
    assert.equal(recycleBin.code, 0);
    assert.equal(queryOf(writes(server)[1].url).destroy, undefined);
  });
});

test('endpoint create sends the connection with the project reference and its authorization parameters; secrets come from @env:', async () => {
  process.env.ENDPOINT_PASSWORD = 'a-password-from-the-environment';
  try {
    await withServer([], async (server) => {
      const result = await ado(server, ['endpoint', 'create', '--project', 'One', '--name', 'GitHub', '--type', 'github', '--url', 'https://api.github.com', '--auth-scheme', 'Token', '--param', 'org=fabrikam', '--secret-param', 'password=@env:ENDPOINT_PASSWORD']);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(result.json().id, 'e9');
      assert.deepEqual(result.json().project, ['One']);
      assert.equal(`${result.stdout}${result.stderr}`.includes('a-password-from-the-environment'), false);
      assert.deepEqual(writes(server)[0].body, {
        name: 'GitHub',
        type: 'github',
        url: 'https://api.github.com',
        authorization: { scheme: 'Token', parameters: { org: 'fabrikam', password: 'a-password-from-the-environment' } },
        data: {},
        serviceEndpointProjectReferences: [{ name: 'GitHub', projectReference: { id: 'p1', name: 'One' } }],
      });
      // A connection that needs no authentication still needs an authorization with a parameter.
      const plain = await ado(server, ['endpoint', 'create', '--project', 'One', '--name', 'Anything', '--type', 'generic', '--url', 'https://example.invalid', '--auth-scheme', 'None']);
      assert.equal(plain.code, 0, plain.stderr);
      assert.deepEqual(writes(server)[1].body.authorization, { scheme: 'None', parameters: { authentication: 'none' } });
    });
  } finally {
    delete process.env.ENDPOINT_PASSWORD;
  }
});

test('endpoint create stops with code 3 when the environment variable behind @env: is not set; endpoint delete uses the version both targets accept', async () => {
  await withServer([], async (server) => {
    const missing = await ado(server, ['endpoint', 'create', '--project', 'One', '--name', 'X', '--type', 'generic', '--url', 'https://example.invalid', '--secret-param', 'password=@env:NOT_SET_EVER']);
    assert.equal(missing.code, EXIT_CODES.missingEnvironment);
    assert.equal(writes(server).length, 0);
    const removed = await ado(server, ['endpoint', 'delete', '--project', 'One', '--id', 'e9']);
    assert.equal(removed.code, 0, removed.stderr);
    assert.deepEqual(removed.json(), { id: 'e9', deleted: true });
    assert.equal(writes(server)[0].url, '/One/_apis/serviceendpoint/endpoints/e9?api-version=5.0');
  });
});

test('pool create sends the name and the two switches; pool delete deletes by ID or by name', async () => {
  await withServer([], async (server) => {
    const created = await ado(server, ['pool', 'create', '--name', 'Probe', '--auto-update']);
    assert.equal(created.code, 0, created.stderr);
    assert.equal(created.json().id, 12);
    assert.deepEqual(writes(server)[0].body, { name: 'Probe', autoProvision: false, autoUpdate: true });
    assert.equal(writes(server)[0].url, '/_apis/distributedtask/pools?api-version=7.1');
    const byId = await ado(server, ['pool', 'delete', '--id', '12']);
    assert.equal(byId.code, 0, byId.stderr);
    assert.deepEqual(byId.json(), { id: 12, name: 'Probe', deleted: true });
    const byName = await ado(server, ['pool', 'delete', '--name', 'Probe']);
    assert.equal(byName.code, 0, byName.stderr);
    assert.equal(writes(server)[1].url, '/_apis/distributedtask/pools/12?api-version=7.1');
    const neither = await ado(server, ['pool', 'delete']);
    assert.equal(neither.code, EXIT_CODES.invalidArguments);
  });
});

async function withRefs(refsRoutes, run) {
  const server = await startMockServer(fakeAdo([
    ...refsRoutes,
    ['GET', /^\/_apis\/projects\/Example\?/, { id: 'p1', name: 'Example' }],
    ['GET', /^\/Example\/_apis\/git\/repositories\/App\/refs\?/, { value: [{ name: 'refs/heads/main', objectId: '111' }] }],
    // "Update refs" takes the list of updates as the body itself.
    ['POST', /^\/Example\/_apis\/git\/repositories\/App\/refs\?/, (received) => (Array.isArray(received.body)
      ? { body: received.body.map((update) => ({ ...update, success: true, updateStatus: 'succeeded' })) }
      : { status: 400, body: { message: 'Value cannot be null.\r\nParameter name: refUpdates', typeName: 'System.ArgumentNullException, mscorlib' } })],
  ]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('doctor --probe creates and deletes a branch in the sandbox repository and reports it', async () => {
  await withRefs([], async (server) => {
    const result = await ado(server, ['doctor', '--project', 'Example', '--probe', '--repo', 'App']);
    assert.equal(result.code, 0, result.stderr);
    const probe = result.json().at(-1);
    assert.equal(probe.check, 'probe');
    assert.equal(probe.status, 'ok');
    assert.match(probe.detail, /created the branch refs\/heads\/ado-probe-\d+ in "App" and deleted it again/);
    const updates = writes(server).map((request) => request.body[0]);
    assert.equal(updates[0].name, updates[1].name);
    assert.match(updates[0].name, /^refs\/heads\/ado-probe-\d+$/);
    assert.equal(updates[0].oldObjectId, '0'.repeat(40));
    assert.equal(updates[0].newObjectId, '111');
    assert.equal(updates[1].oldObjectId, '111');
    assert.equal(updates[1].newObjectId, '0'.repeat(40));
    assert.equal(queryOf(apiRequests(server)[1].url).filter, 'heads/main');
  });
});

test('doctor --probe needs a repository, and reports a failed check when the branch cannot be created', async () => {
  await withRefs([], async (server) => {
    const missing = await ado(server, ['doctor', '--project', 'Example', '--probe']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
    assert.equal(writes(server).length, 0);
  });
  await withRefs([['POST', /^\/Example\/_apis\/git\/repositories\/App\/refs\?/, () => ({ status: 403, body: { message: 'You do not have permissions to push' } })]], async (server) => {
    const denied = await ado(server, ['doctor', '--project', 'Example', '--probe', '--repo', 'App']);
    assert.equal(denied.code, EXIT_CODES.authFailed, denied.stderr);
    const probe = denied.json().at(-1);
    assert.equal(probe.status, 'failed');
    assert.match(probe.detail, /could not create a branch in "App"/);
  });
});

test('the work item type rule of the dialect matches names of any language, by name or by reference name', () => {
  const dialect = dialectFor({ name: 'server', apiBase: 'https://server.example.invalid/Collection' });
  assert.equal(dialect.workItemType(types.value, '任务').referenceName, 'Microsoft.VSTS.WorkItemTypes.Task');
  assert.equal(dialect.workItemType(types.value, 'BUG').name, 'Bug');
  assert.equal(dialect.workItemType(types.value, 'Microsoft.VSTS.WorkItemTypes.Task').name, '任务');
  assert.equal(dialect.workItemType(types.value, 'Issue'), undefined);
  assert.equal(dialect.authorizeBeforeFirstRun, true);
  assert.equal(dialectFor({ name: 'cloud', apiBase: 'https://dev.azure.com/fabrikam' }).authorizeBeforeFirstRun, false);
});
