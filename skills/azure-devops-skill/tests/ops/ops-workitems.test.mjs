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

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/One\/_apis\/wit\/workitemtypes\?/, { value: [
      { name: '任务', referenceName: 'Microsoft.VSTS.WorkItemTypes.Task', description: 'Tracks work' },
      { name: 'Bug', referenceName: 'Microsoft.VSTS.WorkItemTypes.Bug', description: null, disabled: true },
    ] }],
    ['GET', /^\/_apis\/wit\/workitems\/42\?/, { id: 42, rev: 3, fields: {
      'System.Title': 'Fix the login',
      'System.WorkItemType': 'Bug',
      'System.State': 'Active',
      'System.AssignedTo': { displayName: 'Ada Lovelace', id: 'u1' },
      'System.CreatedDate': '2026-01-05T00:00:00Z',
      'Microsoft.VSTS.Common.Priority': 1,
    } }],
    ['POST', /^\/One\/_apis\/wit\/wiql\?/, { workItems: [{ id: 1, url: 'https://example.invalid/_apis/wit/workItems/1' }, { id: 2 }], other: [] }],
  ]));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('workitem types lists the types of the project in whatever language they are named', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['workitem', 'types', '--project', 'One']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { name: '任务', referenceName: 'Microsoft.VSTS.WorkItemTypes.Task', description: 'Tracks work', disabled: false },
      { name: 'Bug', referenceName: 'Microsoft.VSTS.WorkItemTypes.Bug', description: '', disabled: true },
    ]);
    assert.equal(apiRequests(server)[0].url, '/One/_apis/wit/workitemtypes?api-version=7.1');
  });
});

test('workitem show reports a work item with every field; identities become their display names', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['workitem', 'show', '--project', 'One', '--id', '42']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), {
      id: 42,
      rev: 3,
      type: 'Bug',
      title: 'Fix the login',
      state: 'Active',
      assignedTo: 'Ada Lovelace',
      fields: {
        'System.Title': 'Fix the login',
        'System.WorkItemType': 'Bug',
        'System.State': 'Active',
        'System.AssignedTo': 'Ada Lovelace',
        'System.CreatedDate': '2026-01-05T00:00:00Z',
        'Microsoft.VSTS.Common.Priority': 1,
      },
    });
    assert.equal(apiRequests(server)[0].url, '/_apis/wit/workitems/42?$expand=all&api-version=7.1');
    const missing = await ado(server, ['workitem', 'show', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});

test('boards query posts the WIQL text, from the option or from a file, and limits the number of items', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['boards', 'query', '--project', 'One', '--wiql', "SELECT [System.Id] FROM WorkItems WHERE [System.State] = 'Active'", '--top', '5']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [{ id: 1, url: 'https://example.invalid/_apis/wit/workItems/1' }, { id: 2, url: null }]);
    const [request] = apiRequests(server);
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/One/_apis/wit/wiql?$top=5&api-version=7.1');
    assert.equal(request.headers['content-type'], 'application/json');
    assert.deepEqual(request.body, { query: "SELECT [System.Id] FROM WorkItems WHERE [System.State] = 'Active'" });

    const dir = tempDir();
    try {
      writeFiles(dir, { 'query.wiql': 'SELECT [System.Id] FROM WorkItems' });
      const fromFile = await ado(server, ['boards', 'query', '--project', 'One', '--query-file', join(dir, 'query.wiql')]);
      assert.equal(fromFile.code, 0);
      assert.deepEqual(apiRequests(server)[1].body, { query: 'SELECT [System.Id] FROM WorkItems' });
      assert.equal(apiRequests(server)[1].url, '/One/_apis/wit/wiql?api-version=7.1');
    } finally {
      removeDir(dir);
    }
    for (const extra of [[], ['--wiql', 'x', '--query-file', 'y']]) {
      const invalid = await ado(server, ['boards', 'query', '--project', 'One', ...extra]);
      assert.equal(invalid.code, EXIT_CODES.invalidArguments);
    }
  });
});
