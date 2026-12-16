// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { removeDir, tempDir } from '../helpers/fixtures.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const repository = { id: 'r1', name: 'App', defaultBranch: 'refs/heads/main', remoteUrl: 'https://example.invalid/One/_git/App', project: { name: 'One' } };
const other = { id: 'r2', name: 'Docs', project: { name: 'One' } };

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo(routes));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('repo list reports the repositories of the project with the fields the commands use', async () => {
  await withServer([['GET', /^\/One\/_apis\/git\/repositories\?/, { value: [repository, other] }]], async (server) => {
    const result = await ado(server, ['repo', 'list', '--project', 'One']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { id: 'r1', name: 'App', defaultBranch: 'refs/heads/main', isFork: false, remoteUrl: 'https://example.invalid/One/_git/App', sshUrl: null, size: 0, project: 'One' },
      { id: 'r2', name: 'Docs', defaultBranch: null, isFork: false, remoteUrl: null, sshUrl: null, size: 0, project: 'One' },
    ]);
    assert.equal(apiRequests(server)[0].url, '/One/_apis/git/repositories?api-version=7.1');
  });
});

test('repo show reads one repository, and needs the project and the repository', async () => {
  await withServer([['GET', /^\/One\/_apis\/git\/repositories\/App\?/, repository]], async (server) => {
    const result = await ado(server, ['repo', 'show', '--project', 'One', '--repo', 'App']);
    assert.equal(result.code, 0);
    assert.equal(result.json().defaultBranch, 'refs/heads/main');
    const missing = await ado(server, ['repo', 'show', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
    assert.match(missing.stderr, /--repo is required/);
    const noProject = await ado(server, ['repo', 'show', '--repo', 'App']);
    assert.equal(noProject.code, EXIT_CODES.invalidArguments);
    assert.match(noProject.stderr, /no project stated/);
    assert.equal(apiRequests(server).length, 1);
  });
});

test('branch list asks for the heads and reports branch names without their prefix', async () => {
  await withServer([['GET', /^\/One\/_apis\/git\/repositories\/App\/refs\?/, { value: [{ name: 'refs/heads/main', objectId: '111' }, { name: 'refs/heads/feature/x', objectId: '222' }] }]], async (server) => {
    const result = await ado(server, ['branch', 'list', '--project', 'One', '--repo', 'App']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [{ name: 'main', objectId: '111' }, { name: 'feature/x', objectId: '222' }]);
    assert.equal(queryOf(apiRequests(server)[0].url).filter, 'heads/');
  });
});

test('item get reads the raw file, writes it to --out, or prints it', async () => {
  const content = '# App\n\nNumbers: 1 2 3\n';
  await withServer([['GET', /^\/One\/_apis\/git\/repositories\/App\/items\?/, () => ({ body: content, headers: { 'Content-Type': 'application/octet-stream' } })]], async (server) => {
    const printed = await ado(server, ['item', 'get', '--project', 'One', '--repo', 'App', '--path', 'README.md', '--branch', 'feature/x']);
    assert.equal(printed.code, 0);
    assert.equal(printed.stdout, content);
    const query = queryOf(apiRequests(server)[0].url);
    assert.deepEqual(query, { path: '/README.md', 'versionDescriptor.version': 'feature/x', 'versionDescriptor.versionType': 'branch', 'api-version': '7.1' });
    assert.equal(apiRequests(server)[0].headers.accept, 'application/octet-stream');

    const dir = tempDir();
    try {
      const out = join(dir, 'download', 'README.md');
      const saved = await ado(server, ['item', 'get', '--project', 'One', '--repo', 'App', '--path', '/README.md', '--out', out]);
      assert.equal(saved.code, 0);
      assert.equal(readFileSync(out, 'utf8'), content);
      assert.deepEqual(saved.json(), { saved: out, description: 'App:/README.md', bytes: Buffer.byteLength(content) });
      assert.equal(queryOf(apiRequests(server)[1].url)['versionDescriptor.version'], undefined);
    } finally {
      removeDir(dir);
    }
  });
});

test('commit list sends the search criteria of the branch and validates --top', async () => {
  await withServer([['GET', /^\/One\/_apis\/git\/repositories\/App\/commits\?/, [
    { commitId: 'c1', comment: 'First', author: { name: 'Ada', date: '2026-01-01T00:00:00Z' } },
    { commitId: 'c2', comment: null },
  ]]], async (server) => {
    const result = await ado(server, ['commit', 'list', '--project', 'One', '--repo', 'App', '--branch', 'main', '--top', '5']);
    assert.equal(result.code, 0);
    assert.deepEqual(queryOf(apiRequests(server)[0].url), {
      'searchCriteria.itemVersion.version': 'main',
      'searchCriteria.itemVersion.versionType': 'branch',
      'searchCriteria.$top': '5',
      'api-version': '7.1',
    });
    assert.deepEqual(result.json(), [
      { commitId: 'c1', comment: 'First', author: 'Ada', date: '2026-01-01T00:00:00Z' },
      { commitId: 'c2', comment: '', author: null, date: null },
    ]);
    const invalid = await ado(server, ['commit', 'list', '--project', 'One', '--repo', 'App', '--branch', 'main', '--top', 'many']);
    assert.equal(invalid.code, EXIT_CODES.invalidArguments);
    assert.equal(apiRequests(server).length, 1);
  });
});
