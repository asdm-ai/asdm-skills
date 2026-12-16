// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { removeDir, tempDir, writeFiles } from '../helpers/fixtures.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const repository = { id: 'r1', name: 'App', defaultBranch: 'refs/heads/main', project: { name: 'One' } };
const refs = { value: [{ name: 'refs/heads/main', objectId: '111' }, { name: 'refs/heads/main-2', objectId: '333' }, { name: 'refs/heads/feature/x', objectId: '222' }] };
// What the real APIs answer to a request of the wrong shape.
const REF_UPDATES_MISSING = { $id: '1', innerException: null, message: 'Value cannot be null.\r\nParameter name: refUpdates', typeName: 'System.ArgumentNullException, mscorlib' };
const REQUEST_INVALID = { count: 1, value: { Message: 'The request is invalid.' } };

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/One\/_apis\/git\/repositories\/App\?/, repository],
    ['GET', /^\/One\/_apis\/git\/repositories\/App\/refs\?/, refs],
    ['POST', /^\/One\/_apis\/git\/repositories\?/, (received) => ({ body: { id: 'r9', name: received.body.name, defaultBranch: null, project: { name: 'One' } } })],
    // A repository is deleted by its ID; "update refs" takes the list of updates as the body itself.
    ['DELETE', /^\/One\/_apis\/git\/repositories\/r1\?/, { status: 204 }],
    ['DELETE', /^\/One\/_apis\/git\/repositories\/App\?/, { status: 400, body: REQUEST_INVALID }],
    ['POST', /^\/One\/_apis\/git\/repositories\/App\/refs\?/, (received) => (Array.isArray(received.body)
      ? { body: received.body.map((update) => ({ ...update, repositoryId: 'r1', success: true, updateStatus: 'succeeded' })) }
      : { status: 400, body: REF_UPDATES_MISSING })],
    ['POST', /^\/One\/_apis\/git\/repositories\/App\/pushes\?/, () => ({ body: { commits: [{ commitId: 'c99', remoteUrl: 'https://example.invalid/One/_git/App/commit/c99' }] } })],
  ]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

const writes = (server) => apiRequests(server).filter((request) => request.method !== 'GET');

test('repo create sends the name below the project and reports the new repository', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['repo', 'create', '--project', 'One', '--name', 'New']);
    assert.equal(result.code, 0);
    assert.equal(result.json().id, 'r9');
    assert.equal(result.json().name, 'New');
    const [request] = apiRequests(server);
    assert.equal(request.url, '/One/_apis/git/repositories?api-version=7.1');
    assert.equal(request.method, 'POST');
    assert.deepEqual(request.body, { name: 'New' });
    const missing = await ado(server, ['repo', 'create', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});

test('repo delete finds the ID of the repository, the only form the API deletes by', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['repo', 'delete', '--project', 'One', '--repo', 'App']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { repository: 'App', deleted: true });
    assert.deepEqual(apiRequests(server).map((request) => `${request.method} ${request.url}`), [
      'GET /One/_apis/git/repositories/App?api-version=7.1',
      'DELETE /One/_apis/git/repositories/r1?api-version=7.1',
    ]);
  });
});

test('branch create starts a new branch at the tip of another one, by default the default branch', async () => {
  await withServer([], async (server) => {
    const byDefault = await ado(server, ['branch', 'create', '--project', 'One', '--repo', 'App', '--name', 'release/1.0']);
    assert.equal(byDefault.code, 0);
    assert.deepEqual(byDefault.json(), { repository: 'App', name: 'release/1.0', objectId: '111', created: true });
    const [request] = writes(server);
    assert.equal(request.url, '/One/_apis/git/repositories/App/refs?api-version=7.1');
    // The list of updates is the body itself.
    assert.deepEqual(request.body, [{ name: 'refs/heads/release/1.0', oldObjectId: '0'.repeat(40), newObjectId: '111' }]);
    const fromFeature = await ado(server, ['branch', 'create', '--project', 'One', '--repo', 'App', '--name', 'copy', '--from', 'feature/x']);
    assert.equal(fromFeature.json().objectId, '222');
    const missing = await ado(server, ['branch', 'create', '--project', 'One', '--repo', 'App', '--name', 'copy', '--from', 'nowhere']);
    assert.equal(missing.code, EXIT_CODES.operationFailed);
    assert.equal(writes(server).length, 2);
  });
});

test('an update the API could not make is reported, although it answers 200', async () => {
  await withServer([['POST', /^\/One\/_apis\/git\/repositories\/App\/refs\?/, () => ({ body: [{ name: 'refs/heads/feature/x', success: false, updateStatus: 'failureReason', failureMessage: 'stale old object ID' }] })]], async (server) => {
    const result = await ado(server, ['branch', 'delete', '--project', 'One', '--repo', 'App', '--name', 'feature/x']);
    assert.equal(result.code, EXIT_CODES.operationFailed);
    assert.match(result.stderr, /was not updated \(failureReason\)/);
  });
});

test('branch delete sends the commit the branch points to as its old end; a missing branch is reported', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['branch', 'delete', '--project', 'One', '--repo', 'App', '--name', 'feature/x']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { repository: 'App', name: 'feature/x', deleted: true });
    assert.deepEqual(writes(server)[0].body, [{ name: 'refs/heads/feature/x', oldObjectId: '222', newObjectId: '0'.repeat(40) }]);
    const missing = await ado(server, ['branch', 'delete', '--project', 'One', '--repo', 'App', '--name', 'nowhere']);
    assert.equal(missing.code, EXIT_CODES.operationFailed);
    assert.equal(writes(server).length, 1);
  });
});

test('file push adds and edits local files in one commit, with their path below the working directory; binary files travel as base64', async () => {
  const dir = tempDir();
  const cwd = process.cwd();
  try {
    writeFiles(dir, { 'deploy/app.js': 'console.log(1);\n', 'binary.dat': Buffer.from([0, 1, 2, 3]), 'notes.md': '# notes\n' });
    process.chdir(dir);
    await withServer([], async (server) => {
      const result = await ado(server, [
        'file', 'push', '--project', 'One', '--repo', 'App', '--branch', 'feature/x', '--message', 'Deploy app',
        '--add', 'deploy/app.js', '--add', join(dir, 'binary.dat'), '--edit', './notes.md',
      ]);
      assert.equal(result.code, 0);
      assert.deepEqual(result.json(), { repository: 'App', branch: 'feature/x', commitId: 'c99', webUrl: 'https://example.invalid/One/_git/App/commit/c99', files: 3 });
      const [request] = writes(server);
      assert.equal(request.url, '/One/_apis/git/repositories/App/pushes?api-version=7.1');
      assert.deepEqual(request.body, {
        refUpdates: [{ name: 'refs/heads/feature/x', oldObjectId: '222' }],
        commits: [{
          comment: 'Deploy app',
          changes: [
            { changeType: 'add', item: { path: '/deploy/app.js' }, newContent: { content: 'console.log(1);\n', contentType: 'rawtext' } },
            { changeType: 'add', item: { path: '/binary.dat' }, newContent: { content: Buffer.from([0, 1, 2, 3]).toString('base64'), contentType: 'base64encoded' } },
            { changeType: 'edit', item: { path: '/notes.md' }, newContent: { content: '# notes\n', contentType: 'rawtext' } },
          ],
        }],
      });
    });
  } finally {
    process.chdir(cwd);
    removeDir(dir);
  }
});

test('a new branch is created by a push when it does not exist yet, and a push without files is an argument error', async () => {
  const dir = tempDir();
  const cwd = process.cwd();
  try {
    writeFiles(dir, { 'azure-pipelines.yml': 'steps:\n- bash: echo hi\n' });
    process.chdir(dir);
    await withServer([['GET', /^\/One\/_apis\/git\/repositories\/App\/refs\?/, { value: [] }]], async (server) => {
      const result = await ado(server, ['file', 'push', '--project', 'One', '--repo', 'App', '--branch', 'main', '--message', 'Add pipeline', '--add', 'azure-pipelines.yml']);
      assert.equal(result.code, 0);
      assert.deepEqual(writes(server)[0].body.refUpdates, [{ name: 'refs/heads/main', oldObjectId: '0'.repeat(40) }]);
      assert.deepEqual(writes(server)[0].body.commits[0].changes, [{ changeType: 'add', item: { path: '/azure-pipelines.yml' }, newContent: { content: 'steps:\n- bash: echo hi\n', contentType: 'rawtext' } }]);
    });
  } finally {
    process.chdir(cwd);
    removeDir(dir);
  }
  await withServer([], async (server) => {
    const empty = await ado(server, ['file', 'push', '--project', 'One', '--repo', 'App', '--branch', 'main', '--message', 'nothing']);
    assert.equal(empty.code, EXIT_CODES.invalidArguments);
    assert.equal(writes(server).length, 0);
  });
});

test('--dry-run shows each request without sending it', async () => {
  await withServer([], async (server) => {
    const create = await ado(server, ['repo', 'create', '--project', 'One', '--name', 'New', '--dry-run']);
    assert.equal(create.code, 0);
    assert.deepEqual(create.json(), { method: 'POST', url: `${server.origin}/One/_apis/git/repositories?api-version=7.1`, body: { name: 'New' } });
    const branch = await ado(server, ['branch', 'delete', '--project', 'One', '--repo', 'App', '--name', 'feature/x', '--dry-run']);
    assert.equal(branch.code, 0);
    assert.equal(branch.json().body[0].newObjectId, '0'.repeat(40));
    assert.equal(writes(server).length, 0);
    assert.ok(apiRequests(server).length > 0);
  });
});
