// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { extractZip, readZip, zipEntries } from '../../scripts/lib/core/zip.mjs';
import { ado, apiRequests } from '../helpers/ado-cli.mjs';
import { fakeAdo, queryOf } from '../helpers/fake-ado.mjs';
import { removeDir, tempDir } from '../helpers/fixtures.mjs';
import { makeZip } from '../helpers/zip-fixture.mjs';
import { startMockServer } from '../helpers/mock-server.mjs';

// A finished run as the build API reports it: the template parameters as an object, the queue-time variables as plain values.
const original = {
  id: 55,
  buildNumber: '20260116.1',
  status: 'completed',
  result: 'succeeded',
  definition: { id: 1, name: 'CI' },
  sourceBranch: 'refs/heads/feature/x',
  sourceVersion: 'c9',
  templateParameters: { p: '1' },
  parameters: '{"V":"2"}',
};

async function withServer(run) {
  const state = { reads: {}, archive: Buffer.alloc(0), downloadUrl: '' };
  const runOf = (id, status, result) => ({ id, status, result, definition: { id: 1, name: 'CI' }, _links: { web: { href: `https://example.invalid/One/_build/results?buildId=${id}` } } });
  const server = await startMockServer(fakeAdo([
    ['GET', /^\/One\/_apis\/build\/builds\/60\?/, () => {
      state.reads[60] = (state.reads[60] ?? 0) + 1;
      return { body: runOf(60, state.reads[60] === 1 ? 'inProgress' : 'completed', state.reads[60] === 1 ? null : 'succeeded') };
    }],
    ['GET', /^\/One\/_apis\/build\/builds\/61\?/, runOf(61, 'inProgress', null)],
    ['GET', /^\/One\/_apis\/build\/builds\/62\?/, runOf(62, 'completed', 'failed')],
    ['GET', /^\/One\/_apis\/build\/builds\/55\?/, original],
    ['PATCH', /^\/One\/_apis\/build\/builds\/55\?/, (received) => ({ body: { ...original, ...received.body } })],
    // The pipelines API starts a run and names its ID; the build API reports it.
    ['POST', /^\/One\/_apis\/pipelines\/1\/runs\?/, () => ({ body: { id: 60, state: 'notStarted', _links: { web: { href: 'https://example.invalid/One/_build/results?buildId=60' } } } })],
    ['POST', /^\/One\/_apis\/build\/builds\?/, { status: 400, body: { message: 'TF400898: An Internal Error Occurred.', typeName: 'System.ArgumentException, mscorlib' } }],
    // The zip is asked for by the name; the service answers with a redirect to the content, or streams it itself.
    ['GET', /^\/One\/_apis\/build\/builds\/55\/artifacts\?/, (received) => {
      if (queryOf(received.url).artifactName === undefined) return { body: { value: [{ id: 1, name: 'drop', resource: { type: 'PipelineArtifact', downloadUrl: `${server.origin}/raw-content` } }] } };
      if (state.inline) return { headers: { 'Content-Type': 'application/octet-stream' }, body: state.archive };
      return { status: 302, headers: { Location: state.downloadUrl }, body: '' };
    }],
    ['GET', /^\/drop\.zip$/, () => ({ headers: { 'Content-Type': 'application/octet-stream' }, body: state.archive })],
    ['GET', /^\/One\/_apis\/git\/repositories\/r1\?/, { id: 'r1', name: 'App', defaultBranch: 'refs/heads/main' }],
    ['GET', /^\/One\/_apis\/build\/definitions\?/, { value: [{ id: 1, name: 'CI' }] }],
    ['GET', /^\/One\/_apis\/build\/definitions\/1\?/, { id: 1, name: 'CI', repository: { id: 'r1', name: 'App' } }],
  ]));
  try {
    return await run({ server, state });
  } finally {
    await server.close();
  }
}

const writes = (server) => apiRequests(server).filter((request) => request.method !== 'GET');
const polls = { env: { ADO_POLL_INTERVAL: '0.01' } };

test('pipeline run queues a run of a pipeline and reports its ID and web address', async () => {
  await withServer(async ({ server }) => {
    const result = await ado(server, ['pipeline', 'run', '--project', 'One', '--id', '1', '--branch', 'feature/x']);
    assert.equal(result.code, 0);
    assert.equal(result.json().id, 60);
    assert.equal(result.json().webUrl, 'https://example.invalid/One/_build/results?buildId=60');
    assert.deepEqual(writes(server)[0].body, { resources: { repositories: { self: { refName: 'refs/heads/feature/x' } } } });
    assert.equal(writes(server)[0].url, '/One/_apis/pipelines/1/runs?api-version=7.1');
  });
});

test('pipeline run starts from the default branch of the repository when none is stated, and takes a commit', async () => {
  await withServer(async ({ server }) => {
    const result = await ado(server, ['pipeline', 'run', '--project', 'One', '--name', 'ci', '--commit', 'abc123']);
    assert.equal(result.code, 0);
    assert.deepEqual(writes(server)[0].body, { resources: { repositories: { self: { refName: 'refs/heads/main', version: 'abc123' } } } });
    const neither = await ado(server, ['pipeline', 'run', '--project', 'One']);
    assert.equal(neither.code, EXIT_CODES.invalidArguments);
  });
});

test('template parameters and queue-time variables are fields of their own in the request; a value may come from the environment', async () => {
  process.env.RUN_TOKEN = 'from-the-environment';
  try {
    await withServer(async ({ server }) => {
      const result = await ado(server, ['pipeline', 'run', '--project', 'One', '--id', '1', '--branch', 'main', '--parameter', 'env=prod', '--parameter', 'replicas=2', '--variable', 'foo=bar', '--variable', 'token=@env:RUN_TOKEN']);
      assert.equal(result.code, 0);
      assert.equal(`${result.stdout}${result.stderr}`.includes('from-the-environment'), false);
      assert.deepEqual(writes(server)[0].body, {
        resources: { repositories: { self: { refName: 'refs/heads/main' } } },
        templateParameters: { env: 'prod', replicas: '2' },
        variables: { foo: { value: 'bar' }, token: { value: 'from-the-environment' } },
      });
      const malformed = await ado(server, ['pipeline', 'run', '--project', 'One', '--id', '1', '--parameter', 'env']);
      assert.equal(malformed.code, EXIT_CODES.invalidArguments);
    });
  } finally {
    delete process.env.RUN_TOKEN;
  }
});

test('pipeline run --wait reads until the run completes and exits with 0 when it succeeds', async () => {
  await withServer(async ({ server, state }) => {
    const result = await ado(server, ['pipeline', 'run', '--project', 'One', '--id', '1', '--branch', 'main', '--wait'], polls);
    assert.equal(result.code, 0);
    assert.equal(result.json().id, 60);
    assert.equal(result.json().status, 'completed');
    assert.equal(result.json().result, 'succeeded');
    assert.equal(state.reads[60], 2);
  });
});

test('pipeline wait times out with code 5 while a run keeps going, and exits with 1 for a run that failed', async () => {
  await withServer(async ({ server }) => {
    const running = await ado(server, ['pipeline', 'wait', '--project', 'One', '--id', '61'], { env: { ADO_POLL_INTERVAL: '0.01', ADO_POLL_TIMEOUT: '1' } });
    assert.equal(running.code, EXIT_CODES.waitTimedOut);
    assert.match(running.stderr, /gave up waiting for the run 61/);
    const failed = await ado(server, ['pipeline', 'wait', '--project', 'One', '--id', '62']);
    assert.equal(failed.code, EXIT_CODES.operationFailed);
    assert.equal(failed.json().result, 'failed');
    const missing = await ado(server, ['pipeline', 'wait', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});

test('pipeline cancel asks the server to cancel and, with --wait, reads until the run has stopped', async () => {
  await withServer(async ({ server }) => {
    const result = await ado(server, ['pipeline', 'cancel', '--project', 'One', '--id', '55']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), { id: 55, status: 'cancelling' });
    assert.deepEqual(writes(server)[0].body, { status: 'cancelling' });
    assert.equal(writes(server)[0].url, '/One/_apis/build/builds/55?api-version=7.1');
    const waited = await ado(server, ['pipeline', 'cancel', '--project', 'One', '--id', '55', '--wait'], polls);
    assert.equal(waited.code, 0);
    assert.equal(waited.json().status, 'completed');
  });
});

test('pipeline rerun triggers a new run on the branch and the commit of the old one, with its parameters', async () => {
  await withServer(async ({ server }) => {
    const result = await ado(server, ['pipeline', 'rerun', '--project', 'One', '--id', '55']);
    assert.equal(result.code, 0);
    assert.equal(result.json().rerunOf, 55);
    assert.deepEqual(writes(server)[0].body, {
      resources: { repositories: { self: { refName: 'refs/heads/feature/x', version: 'c9' } } },
      templateParameters: { p: '1' },
      variables: { V: { value: '2' } },
    });
    const waited = await ado(server, ['pipeline', 'rerun', '--project', 'One', '--id', '55', '--wait'], polls);
    assert.equal(waited.code, 0);
  });
});

test('--dry-run shows the queued run without sending it', async () => {
  await withServer(async ({ server }) => {
    const result = await ado(server, ['pipeline', 'run', '--project', 'One', '--id', '1', '--branch', 'main', '--dry-run']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json().body, { resources: { repositories: { self: { refName: 'refs/heads/main' } } } });
    assert.equal(writes(server).length, 0);
  });
});

test('pipeline artifact download fetches the artifact without the credential when its address is outside the target, and extracts it', async () => {
  const dir = tempDir();
  try {
    await withServer(async ({ server, state }) => {
      state.downloadUrl = `http://localhost:${server.port}/drop.zip`;
      state.archive = makeZip([
        { name: 'reports/', data: Buffer.alloc(0) },
        { name: 'reports/summary.txt', data: Buffer.from('all good\n') },
        { name: 'bin/app.bin', data: Buffer.from([0, 1, 2, 3, 0, 255]), deflate: true },
      ]);
      const result = await ado(server, ['pipeline', 'artifact', 'download', '--project', 'One', '--id', '55', '--name', 'drop', '--path', join(dir, 'out')]);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(result.json().artifact, 'drop');
      assert.deepEqual(result.json().files, [{ name: 'reports/summary.txt', bytes: 9 }, { name: 'bin/app.bin', bytes: 6 }]);
      assert.equal(readFileSync(join(dir, 'out', 'reports', 'summary.txt'), 'utf8'), 'all good\n');
      assert.deepEqual([...readFileSync(join(dir, 'out', 'bin', 'app.bin'))], [0, 1, 2, 3, 0, 255]);
      const download = apiRequests(server).find((request) => request.url === '/drop.zip');
      assert.equal(download.headers.authorization, undefined);
      assert.equal(download.headers.accept, 'application/octet-stream');
      assert.deepEqual(apiRequests(server).slice(0, 2).map((request) => request.url), [
        '/One/_apis/build/builds/55/artifacts?api-version=7.1',
        '/One/_apis/build/builds/55/artifacts?artifactName=drop&$format=zip&api-version=7.1',
      ]);
      assert.match(apiRequests(server)[1].headers.authorization, /^Basic /);
    });
  } finally {
    removeDir(dir);
  }
});

test('the credential goes with the download when the target itself serves it; a missing artifact is reported', async () => {
  const dir = tempDir();
  try {
    await withServer(async ({ server, state }) => {
      state.downloadUrl = `${server.origin}/drop.zip`;
      state.archive = makeZip([{ name: 'a.txt', data: Buffer.from('a') }]);
      const result = await ado(server, ['pipeline', 'artifact', 'download', '--project', 'One', '--id', '55', '--name', 'drop', '--path', join(dir, 'same')]);
      assert.equal(result.code, 0);
      const download = apiRequests(server).find((request) => request.url === '/drop.zip');
      assert.match(download.headers.authorization, /^Basic /);
      // A service that streams the zip itself needs no second request.
      state.inline = true;
      const streamed = await ado(server, ['pipeline', 'artifact', 'download', '--project', 'One', '--id', '55', '--name', 'drop', '--path', join(dir, 'streamed')]);
      assert.equal(streamed.code, 0);
      assert.deepEqual(streamed.json().files, [{ name: 'a.txt', bytes: 1 }]);
      const missing = await ado(server, ['pipeline', 'artifact', 'download', '--project', 'One', '--id', '55', '--name', 'nothing', '--path', join(dir, 'none')]);
      assert.equal(missing.code, EXIT_CODES.operationFailed);
      assert.match(missing.stderr, /no artifact named "nothing"/);
    });
  } finally {
    removeDir(dir);
  }
});

test('the zip reader reads stored and deflated entries and rejects what is damaged or unsupported', () => {
  const archive = makeZip([
    { name: 'stored.txt', data: Buffer.from('plain') },
    { name: 'packed.txt', data: Buffer.from('packed text'.repeat(20)), deflate: true },
    { name: '目录/', data: Buffer.alloc(0) },
  ]);
  assert.deepEqual(zipEntries(archive).map(({ name, directory }) => [name, directory]), [['stored.txt', false], ['packed.txt', false], ['目录/', true]]);
  assert.deepEqual(readZip(archive).map(({ name, data }) => [name, data.toString()]), [['stored.txt', 'plain'], ['packed.txt', 'packed text'.repeat(20)]]);
  assert.throws(() => readZip(Buffer.from('not a zip at all')), /not a zip archive/);
  // The first file's content starts right after its local header (30 bytes) and its name (10 bytes).
  const damaged = Buffer.from(archive);
  damaged[40] = damaged[40] ^ 0xff;
  assert.throws(() => readZip(damaged), /is damaged/);
});

test('extractZip writes the files below the directory and refuses entries that would leave it', () => {
  const dir = tempDir();
  try {
    const files = extractZip(makeZip([{ name: 'top.txt', data: Buffer.from('top') }, { name: 'deep/nested/file.txt', data: Buffer.from('deep', 'utf8'), deflate: true }]), join(dir, 'out'));
    assert.deepEqual(files.map((file) => file.name), ['top.txt', 'deep/nested/file.txt']);
    assert.equal(readFileSync(join(dir, 'out', 'deep', 'nested', 'file.txt'), 'utf8'), 'deep');
    assert.throws(() => extractZip(makeZip([{ name: '../outside.txt', data: Buffer.from('x') }]), join(dir, 'out')), /leaves the target directory/);
  } finally {
    removeDir(dir);
  }
});

test('extractZip handles the folders of the build artifacts of a server', () => {
  // A server names its folder with a trailing slash but leaves the folder mark out.
  const archive = makeZip([{ name: 'drop/', data: Buffer.alloc(0) }, { name: 'drop/result.txt', data: Buffer.from('result\n') }, { name: 'empty.txt', data: Buffer.alloc(0) }]);
  const central = archive.readUInt32LE(archive.length - 6);
  archive.writeUInt8(0, central + 38);
  const dir = tempDir();
  try {
    const files = extractZip(archive, join(dir, 'out'));
    assert.deepEqual(files.map((file) => [file.name, file.bytes]), [['drop/result.txt', 7], ['empty.txt', 0]]);
    assert.equal(readFileSync(join(dir, 'out', 'drop', 'result.txt'), 'utf8'), 'result\n');
    // A folder that is an empty entry without any slash is the folder of the other entries as well.
    const unmarked = makeZip([{ name: 'drop', data: Buffer.alloc(0) }, { name: 'drop/result.txt', data: Buffer.from('result\n') }]);
    assert.deepEqual(extractZip(unmarked, join(dir, 'other')).map((file) => file.name), ['drop/result.txt']);
  } finally {
    removeDir(dir);
  }
});
