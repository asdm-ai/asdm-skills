// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { describeProject } from '../../scripts/lib/ops/generic.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { SENTINEL, removeDir, tempDir } from '../helpers/fixtures.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

const projects = [{ id: 'p1', name: 'One', state: 'wellFormed', visibility: 'private', url: 'https://example.invalid/One' }, { id: 'p2', name: 'Two' }];

async function withServer(routes, run) {
  const server = await startMockServer(fakeAdo(routes));
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('rest forwards the method and the path, adds the default version and prints the body', async () => {
  await withServer([['GET', /^\/_apis\/projects\?/, { value: [{ id: 'p1' }] }]], async (server) => {
    const result = await ado(server, ['rest', 'GET', '/_apis/projects']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { value: [{ id: 'p1' }] });
    const [request] = apiRequests(server);
    assert.equal(request.method, 'GET');
    assert.equal(request.url, '/_apis/projects?api-version=7.1');
    assert.equal(request.headers.authorization, `Basic ${Buffer.from(`:${SENTINEL}`).toString('base64')}`);
    assert.match(request.headers['user-agent'], /^azure-devops-skill\//);
  });
});

test('rest sends a JSON body with its content type and keeps a version stated in the path', async () => {
  await withServer([['POST', /^\/_apis\/x\?api-version=6\.0$/, { created: true }]], async (server) => {
    const result = await ado(server, ['rest', 'post', '/_apis/x?api-version=6.0', '--body', '{"a":1}']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { created: true });
    const [request] = apiRequests(server);
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/_apis/x?api-version=6.0');
    assert.equal(request.headers['content-type'], 'application/json');
    assert.deepEqual(request.body, { a: 1 });
  });
});

test('rest reads the body from a file and accepts another API version', async () => {
  const dir = tempDir();
  try {
    const file = join(dir, 'body.json');
    writeFileSync(file, '{"from":"file"}');
    await withServer([['PATCH', /^\/One\/_apis\/y\?/, (received) => ({ body: received.body })]], async (server) => {
      const result = await ado(server, ['rest', 'PATCH', '/One/_apis/y', '--body', `@${file}`, '--api-version', '7.2-preview.1']);
      assert.deepEqual(result.json(), { from: 'file' });
      assert.equal(apiRequests(server)[0].url, '/One/_apis/y?api-version=7.2-preview.1');
    });
  } finally {
    removeDir(dir);
  }
});

test('rest rejects an unknown method, a path without a slash and a body that is not JSON', async () => {
  await withServer([], async (server) => {
    for (const args of [['rest', 'FETCH', '/_apis/projects'], ['rest', 'GET', '_apis/projects'], ['rest', 'GET', '/_apis/projects', '--body', '{oops']]) {
      const result = await ado(server, args);
      assert.equal(result.code, EXIT_CODES.invalidArguments, args.join(' '));
      assert.equal(result.stdout, '');
    }
    assert.equal(apiRequests(server).length, 0);
  });
});

test('project list follows the continuation token and reports the fields of the projects', async () => {
  let page = 0;
  await withServer([['GET', /^\/_apis\/projects\?/, (received) => {
    const query = queryOf(received.url);
    page += 1;
    return page === 1 && !query.continuationToken
      ? { body: { value: [projects[0]] }, headers: { 'x-ms-continuationtoken': 'second-page' } }
      : { body: { value: query.continuationToken ? [projects[1]] : [] } };
  }]], async (server) => {
    const result = await ado(server, ['project', 'list']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json().map((project) => project.name), ['One', 'Two']);
    assert.deepEqual(result.json()[0], { id: 'p1', name: 'One', description: '', state: 'wellFormed', visibility: 'private', url: 'https://example.invalid/One', lastUpdateTime: null });
    assert.match(apiRequests(server)[1].url, /continuationToken=second-page/);
    assert.match(result.stderr, /^asdm-ado: target cloud, project \(none\), user /);
  });
});

test('project show reads one project by its name or its ID, and asks for exactly one of them', async () => {
  await withServer([['GET', /^\/_apis\/projects\/Project%20One\?/, projects[0]]], async (server) => {
    const result = await ado(server, ['project', 'show', '--name', 'Project One']);
    assert.equal(result.code, 0);
    assert.equal(result.json().name, 'One');
    assert.equal(apiRequests(server)[0].url, '/_apis/projects/Project%20One?api-version=7.1');
    const both = await ado(server, ['project', 'show', '--name', 'a', '--id', 'b']);
    assert.equal(both.code, EXIT_CODES.invalidArguments);
    const neither = await ado(server, ['project', 'show']);
    assert.equal(neither.code, EXIT_CODES.invalidArguments);
  });
});

test('--output and --query apply to every command', async () => {
  await withServer([['GET', /^\/_apis\/projects\?/, { value: projects }], ['GET', /^\/_apis\/projects\/One\?/, projects[0]]], async (server) => {
    const tsv = await ado(server, ['project', 'list', '--query', '[].name', '-o', 'tsv']);
    assert.equal(tsv.stdout, 'One\nTwo\n');
    const table = await ado(server, ['project', 'list', '--query', '[0].{n:name,s:state}', '--output', 'table']);
    assert.equal(table.stdout, 'n    s\n---  ----------\nOne  wellFormed\n');
    const selected = await ado(server, ['project', 'show', '--name', 'One', '--query', 'id']);
    assert.equal(selected.stdout, '"p1"\n');
    const invalid = await ado(server, ['project', 'list', '-o', 'csv']);
    assert.equal(invalid.code, EXIT_CODES.invalidArguments);
  });
});

test('a project that cannot be read is reported with exit code 1, and none of the output contains the credential', async () => {
  assert.deepEqual(describeProject(projects[1]), { id: 'p2', name: 'Two', description: '', state: undefined, visibility: undefined, url: undefined, lastUpdateTime: null });
  await withServer([['GET', /^\/_apis\/projects\/Missing\?/, () => ({ status: 404, body: { message: 'Project Missing does not exist' } })]], async (server) => {
    const result = await ado(server, ['project', 'show', '--name', 'Missing']);
    assert.equal(result.code, EXIT_CODES.operationFailed);
    assert.match(result.stderr, /Project Missing does not exist/);
    assert.equal(`${result.stdout}${result.stderr}`.includes(SENTINEL), false);
  });
});

test('--verbose logs every request on stderr without the credential', async () => {
  await withServer([['GET', /^\/_apis\/projects\/One\?/, projects[0]]], async (server) => {
    const result = await ado(server, ['project', 'show', '--name', 'One', '--verbose']);
    assert.equal(result.code, 0);
    assert.equal(result.stdout, `${JSON.stringify(describeProject(projects[0]), null, 2)}\n`);
    assert.match(result.stderr, new RegExp(`^asdm-ado: GET ${server.origin}/_apis/connectionData\\?api-version=5\\.1-preview\\.1 -> 200 \\(\\d+ ms\\)$`, 'm'));
    assert.match(result.stderr, new RegExp(`^asdm-ado: GET ${server.origin}/_apis/projects/One\\?api-version=7\\.1 -> 200 \\(\\d+ ms\\)$`, 'm'));
    assert.equal(result.stderr.includes(SENTINEL), false);
  });
});

test('--dry-run shows a write request without sending it; reads are still sent', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['rest', 'POST', '/_apis/x', '--body', '{"a":1}', '--dry-run']);
    assert.equal(result.code, 0);
    const request = { method: 'POST', url: `${server.origin}/_apis/x?api-version=7.1`, body: { a: 1 } };
    assert.equal(result.stdout, `${JSON.stringify(request, null, 2)}\n`);
    assert.deepEqual(result.json(), request);
    assert.equal(result.stdout.includes(SENTINEL), false);
    assert.deepEqual(apiRequests(server).map((request) => request.method), []);
    const read = await ado(server, ['rest', 'GET', '/_apis/x', '--dry-run']);
    assert.equal(read.code, EXIT_CODES.operationFailed);
    assert.equal(apiRequests(server).length, 1);
  });
});
