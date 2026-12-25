// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { envFileStatus } from '../../scripts/lib/ops/identity.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { USER, fakeAdo } from '../helpers/fake-ado.mjs';
import { SENTINEL, removeDir, tempDir, writeFiles } from '../helpers/fixtures.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo(routes));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

// `doctor` looks for the environment files from the working directory of the process:
// a directory outside every workspace and repository keeps the real one out of the test,
// wherever this repository happens to be checked out.
async function outsideEveryWorkspace(run) {
  const cwd = process.cwd();
  const directory = tempDir();
  process.chdir(directory);
  try {
    return await run();
  } finally {
    process.chdir(cwd);
    removeDir(directory);
  }
}

test('whoami reads the display name from the connection data of the target', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['whoami']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { id: USER.id, displayName: USER.providerDisplayName });
    assert.match(server.requests[0].url, /^\/_apis\/connectionData\?api-version=5\.1-preview\.1$/);
    assert.equal(server.requests[0].headers.authorization, `Basic ${Buffer.from(`:${SENTINEL}`).toString('base64')}`);
  });
});

test('whoami reports the identity of the server target as well, and never prints the credential', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['whoami'], { target: 'server' });
    assert.equal(result.code, 0);
    assert.equal(result.json().displayName, USER.providerDisplayName);
    assert.equal(`${result.stdout}${result.stderr}`.includes(SENTINEL), false);
  });
});

test('doctor reports four passing checks and exits with 0 when everything is in place', async () => {
  await outsideEveryWorkspace(() => withServer([['GET', /^\/_apis\/projects\/Example\?/, { id: 'p1', name: 'Example' }]], async (server) => {
    const result = await ado(server, ['doctor', '--project', 'Example']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { check: 'connectivity', status: 'ok', detail: server.origin },
      { check: 'identity', status: 'ok', detail: USER.providerDisplayName },
      { check: 'project', status: 'ok', detail: 'Example' },
      { check: 'env-files', status: 'ok', detail: 'no .env or .env.local in the workspace root' },
    ]);
    assert.equal(apiRequests(server).length, 1);
    assert.equal(apiRequests(server)[0].url, '/_apis/projects/Example?api-version=7.1');
  }));
});

test('doctor without a project states that none was checked', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['doctor']);
    assert.equal(result.code, 0);
    assert.equal(result.json()[2].detail, 'no project stated; none was checked');
    assert.equal(server.requests.length, 1);
  });
});

test('doctor exits with the code of the failed check when the project cannot be read', async () => {
  await withServer([['GET', /^\/_apis\/projects\/Locked\?/, () => ({ status: 404, body: { message: 'Project Locked not found' } })]], async (server) => {
    const result = await ado(server, ['doctor', '--project', 'Locked']);
    assert.equal(result.code, 1);
    const [connectivity, identity, project] = result.json();
    assert.equal(connectivity.status, 'ok');
    assert.equal(identity.status, 'ok');
    assert.equal(project.status, 'failed');
    assert.match(project.detail, /Project Locked not found/);
  });
});

test('doctor exits with code 4 when the credentials are rejected, and marks what was not checked', async () => {
  await outsideEveryWorkspace(() => withServer([['GET', /^\/_apis\/connectionData/, () => ({ status: 401, body: { message: 'The token has expired' } })]], async (server) => {
    const result = await ado(server, ['doctor', '--project', 'Example']);
    assert.equal(result.code, 4);
    assert.deepEqual(result.json().map(({ check, status }) => [check, status]), [
      ['connectivity', 'failed'],
      ['identity', 'failed'],
      ['project', 'failed'],
      ['env-files', 'ok'],
    ]);
  }));
});

test('the .env check is ok without the files, warns when they are exposed, and passes when git ignores them', () => {
  const root = tempDir();
  try {
    assert.equal(envFileStatus(root).status, 'ok');
    writeFiles(root, { '.env': 'ADO_CLOUD_PAT=anything' });
    assert.equal(envFileStatus(root).status, 'warning');
    writeFiles(root, { '.gitignore': 'dist/\n# secrets\n.env*\n' });
    assert.equal(envFileStatus(root).status, 'ok');
    writeFiles(root, { '.gitignore': 'dist/\n.env\n' });
    writeFiles(root, { '.env.local': 'ADO_OUTPUT=table\n' });
    assert.match(envFileStatus(root).detail, /\.env\.local.*not ignored/);
  } finally {
    removeDir(root);
  }
});
