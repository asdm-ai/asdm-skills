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

const run = {
  id: 55,
  buildNumber: '20260116.1',
  status: 'completed',
  result: 'succeeded',
  reason: 'IndividualCI',
  definition: { id: 1, name: 'CI' },
  sourceBranch: 'refs/heads/main',
  sourceVersion: 'c9',
  queueTime: '2026-01-16T01:00:00Z',
  startTime: '2026-01-16T01:00:05Z',
  finishTime: '2026-01-16T01:02:00Z',
  requestedFor: { displayName: 'Ada Lovelace' },
  _links: { web: { href: 'https://example.invalid/One/_build/results?buildId=55' } },
};
// The records of a real timeline name their log under "log" and their parent under "parentId":
// a task hangs below a job, the job below a phase, the phase below a stage.
const tasks = [
  { type: 'Stage', id: 's1', name: 'Build', state: 'completed', result: 'succeeded', startTime: '2026-01-16T01:00:05Z', finishTime: '2026-01-16T01:02:00Z', order: 1 },
  { type: 'Stage', id: 's2', name: 'Publish', state: 'completed', result: 'skipped', order: 2 },
  { type: 'Phase', id: 'p1', name: 'run', parentId: 's1', state: 'completed', result: 'succeeded' },
  { type: 'Job', id: 'j1', name: 'run', parentId: 'p1', state: 'completed', result: 'succeeded' },
  { type: 'Task', id: 't1', name: 'Checkout', parentId: 'j1', state: 'completed', result: 'succeeded', startTime: '2026-01-16T01:00:06Z', finishTime: '2026-01-16T01:00:08Z', log: { id: 2, type: 'Container' }, issues: [] },
  { type: 'Task', id: 't2', name: 'Test', parentId: 'j1', state: 'completed', result: 'failed', log: { id: 3, type: 'Container' }, issues: [{ message: 'x' }, { message: 'y' }] },
];

async function withServer(routes, run_) {
  const server = await startMockServer(fakeAdo([
    ...routes,
    ['GET', /^\/One\/_apis\/build\/builds\?/, { value: [run, { ...run, id: 56, result: 'failed' }] }],
    ['GET', /^\/One\/_apis\/build\/builds\/55\?/, run],
    ['GET', /^\/One\/_apis\/build\/builds\/55\/timeline\?/, { records: tasks }],
    ['GET', /^\/One\/_apis\/build\/builds\/55\/logs\?/, { value: [{ id: 2, lineCount: 10, createdOn: '2026-01-16T01:00:08Z' }, { id: 3, lineCount: 4 }] }],
    ['GET', /^\/One\/_apis\/build\/builds\/55\/logs\/3\?/, () => ({ body: 'line one\nline two\n', headers: { 'Content-Type': 'text/plain' } })],
    ['GET', /^\/One\/_apis\/build\/builds\/55\/artifacts\?/, { value: [
      { id: 1, name: 'drop', resource: { type: 'PipelineArtifact', downloadUrl: 'https://blob.example.invalid/drop.zip', properties: { size: 123 } } },
      { id: 2, name: 'logs', resource: { type: 'PipelineArtifact', downloadUrl: 'https://blob.example.invalid/logs.zip' } },
    ] }],
    ['GET', /^\/One\/_apis\/test\/ResultSummaryByBuild\?/, { aggregatedResultsAnalysis: { totalTests: 10, passedTests: 8, failedTests: 1, skippedTests: 1, duration: '00:00:05.12' } }],
  ]));
  try {
    return await run_(server);
  } finally {
    await server.close();
  }
}

test('pipeline runs list sends every filter and reports the fields of the runs', async () => {
  // The listing answers in pages, as the builds of a pipeline do; --top is the number wanted in all.
  const pages = (received) => new URL(received.url, 'http://ado.invalid').searchParams.has('continuationToken')
    ? { body: { value: [{ ...run, id: 57 }] } }
    : { headers: { 'x-ms-continuationtoken': 'page-2' }, body: { value: [run, { ...run, id: 56, result: 'failed' }] } };
  await withServer([['GET', /^\/One\/_apis\/build\/builds\?/, pages]], async (server) => {
    const result = await ado(server, ['pipeline', 'runs', 'list', '--project', 'One', '--id', '1', '--branch', 'main', '--commit', 'c9', '--status', 'completed', '--result', 'succeeded', '--top', '2', '--order', 'queueTimeDescending']);
    assert.equal(result.code, 0);
    assert.equal(result.json().length, 2);
    assert.equal(apiRequests(server).filter((request) => /^\/One\/_apis\/build\/builds\?/.test(request.url)).length, 1);
    assert.deepEqual(queryOf(apiRequests(server)[0].url), {
      definitions: '1',
      branchName: 'refs/heads/main',
      commitId: 'c9',
      statusFilter: 'completed',
      resultFilter: 'succeeded',
      $top: '2',
      queryOrder: 'queueTimeDescending',
      'api-version': '7.1',
    });
    assert.deepEqual(result.json()[0], {
      id: 55,
      buildNumber: '20260116.1',
      status: 'completed',
      result: 'succeeded',
      reason: 'IndividualCI',
      pipeline: 'CI',
      definitionId: 1,
      sourceBranch: 'refs/heads/main',
      sourceVersion: 'c9',
      queuedTime: '2026-01-16T01:00:00Z',
      startTime: '2026-01-16T01:00:05Z',
      finishTime: '2026-01-16T01:02:00Z',
      requestedFor: 'Ada Lovelace',
      webUrl: 'https://example.invalid/One/_build/results?buildId=55',
    });
    assert.equal(result.json()[1].result, 'failed');
  });
});

test('pipeline runs list rejects an unknown order and a count that is not a number', async () => {
  await withServer([], async (server) => {
    const order = await ado(server, ['pipeline', 'runs', 'list', '--project', 'One', '--order', 'newest']);
    assert.equal(order.code, EXIT_CODES.invalidArguments);
    const top = await ado(server, ['pipeline', 'runs', 'list', '--project', 'One', '--top', '0']);
    assert.equal(top.code, EXIT_CODES.invalidArguments);
    assert.equal(apiRequests(server).length, 0);
  });
});

test('pipeline runs show reads one run', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'runs', 'show', '--project', 'One', '--id', '55']);
    assert.equal(result.code, 0);
    assert.equal(result.json().id, 55);
    assert.equal(apiRequests(server)[0].url, '/One/_apis/build/builds/55?api-version=7.1');
    const missing = await ado(server, ['pipeline', 'runs', 'show', '--project', 'One']);
    assert.equal(missing.code, EXIT_CODES.invalidArguments);
  });
});

test('pipeline timeline lists the tasks with their stage, job and result; --task keeps one', async () => {
  await withServer([], async (server) => {
    const all = await ado(server, ['pipeline', 'timeline', '--project', 'One', '--id', '55']);
    assert.equal(all.code, 0);
    assert.deepEqual(all.json(), [
      { name: 'Checkout', stage: 'Build', job: 'run', state: 'completed', result: 'succeeded', startTime: '2026-01-16T01:00:06Z', finishTime: '2026-01-16T01:00:08Z', logId: 2, issues: 0 },
      { name: 'Test', stage: 'Build', job: 'run', state: 'completed', result: 'failed', startTime: null, finishTime: null, logId: 3, issues: 2 },
    ]);
    const one = await ado(server, ['pipeline', 'timeline', '--project', 'One', '--id', '55', '--task', 'test']);
    assert.deepEqual(one.json().map((task) => task.name), ['Test']);
  });
});

test('pipeline timeline --stages lists the stages in the order of the timeline, with their result', async () => {
  await withServer([], async (server) => {
    const result = await ado(server, ['pipeline', 'timeline', '--project', 'One', '--id', '55', '--stages']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), [
      { name: 'Build', state: 'completed', result: 'succeeded', startTime: '2026-01-16T01:00:05Z', finishTime: '2026-01-16T01:02:00Z' },
      { name: 'Publish', state: 'completed', result: 'skipped', startTime: null, finishTime: null },
    ]);
  });
});

test('pipeline timeline reports no stage and no job for a task whose parent record is missing', async () => {
  await withServer([['GET', /^\/One\/_apis\/build\/builds\/55\/timeline\?/, { records: [...tasks, { type: 'Task', id: 't3', name: 'Orphan', parentId: 'no-longer-there', state: 'completed', result: 'succeeded', log: { id: 4, type: 'Container' }, issues: [] }] }]], async (server) => {
    const result = await ado(server, ['pipeline', 'timeline', '--project', 'One', '--id', '55', '--task', 'orphan']);
    assert.deepEqual(result.json(), [{ name: 'Orphan', stage: null, job: null, state: 'completed', result: 'succeeded', startTime: null, finishTime: null, logId: 4, issues: 0 }]);
  });
});

test('pipeline logs list and get read the logs of a run by number or by task name', async () => {
  await withServer([], async (server) => {
    const list = await ado(server, ['pipeline', 'logs', 'list', '--project', 'One', '--id', '55']);
    assert.equal(list.code, 0);
    assert.deepEqual(list.json(), [{ id: 2, lineCount: 10, createdOn: '2026-01-16T01:00:08Z', url: null }, { id: 3, lineCount: 4, createdOn: null, url: null }]);
    const printed = await ado(server, ['pipeline', 'logs', 'get', '--project', 'One', '--id', '55', '--task', 'Test']);
    assert.equal(printed.code, 0);
    assert.equal(printed.stdout, 'line one\nline two\n');
    assert.equal(apiRequests(server).at(-1).url, '/One/_apis/build/builds/55/logs/3?api-version=7.1');
    assert.equal(apiRequests(server).at(-1).headers.accept, 'text/plain');

    const dir = tempDir();
    try {
      const out = join(dir, 'logs', '3.txt');
      const saved = await ado(server, ['pipeline', 'logs', 'get', '--project', 'One', '--id', '55', '--log', '3', '--out', out]);
      assert.equal(saved.code, 0);
      assert.equal(readFileSync(out, 'utf8'), 'line one\nline two\n');
      assert.deepEqual(saved.json(), { saved: out, description: 'log 3 of run 55', bytes: 18 });
    } finally {
      removeDir(dir);
    }
    for (const extra of [[], ['--log', '3', '--task', 'Test']]) {
      const invalid = await ado(server, ['pipeline', 'logs', 'get', '--project', 'One', '--id', '55', ...extra]);
      assert.equal(invalid.code, EXIT_CODES.invalidArguments);
    }
  });
});

test('pipeline artifacts lists the published artifacts; --name keeps one', async () => {
  await withServer([], async (server) => {
    const all = await ado(server, ['pipeline', 'artifacts', '--project', 'One', '--id', '55']);
    assert.equal(all.code, 0);
    assert.deepEqual(all.json(), [
      { id: 1, name: 'drop', type: 'PipelineArtifact', downloadUrl: 'https://blob.example.invalid/drop.zip', size: 123 },
      { id: 2, name: 'logs', type: 'PipelineArtifact', downloadUrl: 'https://blob.example.invalid/logs.zip', size: null },
    ]);
    const one = await ado(server, ['pipeline', 'artifacts', '--project', 'One', '--id', '55', '--name', 'drop']);
    assert.deepEqual(one.json().map((artifact) => artifact.name), ['drop']);
  });
});

test('pipeline test-summary uses the preview version and reports the counts of the run', async () => {
  await withServer([['GET', /^\/One\/_apis\/test\/ResultSummaryByBuild\?/, (received) => {
    assert.deepEqual(queryOf(received.url), { buildId: '55', 'api-version': '7.1-preview' });
    return { body: { aggregatedResultsAnalysis: { totalTests: 10, passedTests: 8, failedTests: 1, skippedTests: 1, duration: '00:00:05.12' } } };
  }]], async (server) => {
    const result = await ado(server, ['pipeline', 'test-summary', '--project', 'One', '--id', '55']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), {
      totalTests: 10,
      passedTests: 8,
      failedTests: 1,
      abortedTests: 0,
      skippedTests: 1,
      notExecutedTests: 0,
      otherTests: 0,
      duration: '00:00:05.12',
    });
  });
});

// The counts by outcome alone: the shape the cloud answers with.
const byOutcome = { Passed: { outcome: 'passed', count: 21 }, Failed: { outcome: 'failed', count: 2 }, NotExecuted: { outcome: 'notExecuted', count: 1 } };

test('pipeline test-summary reads the counts from resultsByOutcome when the flat counts are absent', async () => {
  await withServer([['GET', /^\/One\/_apis\/test\/ResultSummaryByBuild\?/, { aggregatedResultsAnalysis: { totalTests: 24, duration: '00:00:10', resultsByOutcome: byOutcome } }]], async (server) => {
    const result = await ado(server, ['pipeline', 'test-summary', '--project', 'One', '--id', '55']);
    assert.equal(result.code, 0);
    assert.deepEqual(result.json(), {
      totalTests: 24,
      passedTests: 21,
      failedTests: 2,
      abortedTests: 0,
      skippedTests: 1,
      notExecutedTests: 1,
      otherTests: 0,
      duration: '00:00:10',
    });
  });
});

test('pipeline test-summary keeps the flat counts when a target reports both shapes', async () => {
  await withServer([['GET', /^\/One\/_apis\/test\/ResultSummaryByBuild\?/, { aggregatedResultsAnalysis: { totalTests: 24, passedTests: 20, resultsByOutcome: byOutcome } }]], async (server) => {
    const result = await ado(server, ['pipeline', 'test-summary', '--project', 'One', '--id', '55']);
    assert.equal(result.json().passedTests, 20);
    assert.equal(result.json().otherTests, 1);
  });
});

test('pipeline test-summary counts every other outcome as otherTests', async () => {
  await withServer([['GET', /^\/One\/_apis\/test\/ResultSummaryByBuild\?/, { aggregatedResultsAnalysis: { totalTests: 24, resultsByOutcome: { Passed: { outcome: 'passed', count: 21 }, Error: { outcome: 'error', count: 3 } } } }]], async (server) => {
    const result = await ado(server, ['pipeline', 'test-summary', '--project', 'One', '--id', '55']);
    assert.equal(result.json().passedTests, 21);
    assert.equal(result.json().otherTests, 3);
  });
});
