// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The run commands: `pipeline runs list`, `pipeline runs show`, `pipeline timeline`,
// `pipeline logs list`, `pipeline logs get`, `pipeline artifacts` and `pipeline test-summary`.
import { command, required } from '../core/client.mjs';
import { invalidArguments } from '../core/errors.mjs';
import { apiUrl } from '../core/urls.mjs';

const RUN_ID = { type: 'string', required: true, help: 'ID of the run' };
const ORDERS = new Set(['startTimeDescending', 'startTimeAscending', 'queueTimeDescending', 'queueTimeAscending', 'finishTimeDescending', 'finishTimeAscending']);

/** A run as the commands report it. */
export function describeBuild(build) {
  return {
    id: build.id,
    buildNumber: build.buildNumber ?? null,
    status: build.status,
    result: build.result ?? null,
    reason: build.reason ?? null,
    pipeline: build.definition?.name ?? null,
    definitionId: build.definition?.id ?? null,
    sourceBranch: build.sourceBranch ?? null,
    sourceVersion: build.sourceVersion ?? null,
    queuedTime: build.queueTime ?? null,
    startTime: build.startTime ?? null,
    finishTime: build.finishTime ?? null,
    requestedFor: build.requestedFor?.displayName ?? null,
    webUrl: build._links?.web?.href ?? null,
  };
}

/** Reads one run. */
export async function readBuild(client, id) {
  const result = await client.api({ project: client.project(), path: `_apis/build/builds/${client.numericId(id)}` });
  return result.body;
}

/** The task records of a run's timeline. */
async function taskRecords(client, id) {
  const result = await client.api({ project: client.project(), path: `_apis/build/builds/${client.numericId(id)}/timeline` });
  return (result.body?.records ?? []).filter((record) => record.type === 'Task');
}

export const pipelineRunsListCommand = command({
  name: 'pipeline runs list',
  description: 'Lists the runs of pipelines, newest first.',
  options: {
    id: { type: 'string', help: 'ID of a pipeline definition' },
    branch: { type: 'string', help: 'source branch' },
    commit: { type: 'string', help: 'commit the run was built from' },
    status: { type: 'string', help: 'inProgress, completed, notStarted, postponed, cancelling or deferred' },
    result: { type: 'string', help: 'succeeded, partiallySucceeded, failed or canceled' },
    top: { type: 'string', help: 'number of runs to return' },
    order: { type: 'string', help: 'startTimeDescending (default), queueTimeDescending, finishTimeDescending, or the ascending variants' },
  },
  async run(client) {
    const { id, branch, commit, status, result, order } = client.values;
    if (order !== undefined && !ORDERS.has(order)) throw invalidArguments(`unknown order "${order}"`, `Use one of: ${[...ORDERS].join(', ')}.`);
    const runs = await client.list({
      project: client.project(),
      path: '_apis/build/builds',
      query: {
        definitions: id === undefined ? undefined : client.numericId(id),
        branchName: branch === undefined ? undefined : client.refName(branch),
        commitId: commit,
        statusFilter: status,
        resultFilter: result,
        $top: client.count(client.values.top, 'top'),
        queryOrder: order,
      },
    });
    client.print(runs.map(describeBuild));
  },
});

export const pipelineRunsShowCommand = command({
  name: 'pipeline runs show',
  description: 'Shows one run.',
  options: { id: RUN_ID },
  async run(client) {
    required(client.values, 'id');
    client.print(describeBuild(await readBuild(client, client.values.id)));
  },
});

export const pipelineTimelineCommand = command({
  name: 'pipeline timeline',
  description: 'Lists the tasks of a run with their state and result; --task keeps one task.',
  options: {
    id: RUN_ID,
    task: { type: 'string', help: 'name of one task' },
  },
  async run(client) {
    required(client.values, 'id');
    const { task } = client.values;
    const records = (await taskRecords(client, client.values.id))
      .filter((record) => task === undefined || String(record.name ?? '').toLowerCase() === task.toLowerCase());
    client.print(records.map((record) => ({
      name: record.name ?? null,
      state: record.state ?? null,
      result: record.result ?? null,
      startTime: record.startTime ?? null,
      finishTime: record.finishTime ?? null,
      logId: record.logId?.id ?? null,
      issues: Array.isArray(record.issues) ? record.issues.length : 0,
    })));
  },
});

export const pipelineLogsListCommand = command({
  name: 'pipeline logs list',
  description: 'Lists the logs of a run.',
  options: { id: RUN_ID },
  async run(client) {
    required(client.values, 'id');
    const logs = await client.list({ project: client.project(), path: `_apis/build/builds/${client.numericId(client.values.id)}/logs` });
    client.print(logs.map((log) => ({ id: log.id, lineCount: log.lineCount ?? null, createdOn: log.createdOn ?? null, url: log.url ?? null })));
  },
});

export const pipelineLogsGetCommand = command({
  name: 'pipeline logs get',
  description: 'Reads one log of a run by its number (--log) or by the name of its task (--task). Without --out the log is written to stdout.',
  options: {
    id: RUN_ID,
    log: { type: 'string', help: 'number of the log' },
    task: { type: 'string', help: 'name of the task whose log to read' },
    out: { type: 'string', help: 'file to write the log to' },
  },
  async run(client) {
    required(client.values, 'id');
    const { id, log, task } = client.values;
    if ((log === undefined) === (task === undefined)) throw invalidArguments('pass either --log or --task');
    let number;
    if (log !== undefined) {
      number = client.numericId(log, '--log');
    } else {
      const record = (await taskRecords(client, id)).find((entry) => String(entry.name ?? '').toLowerCase() === task.toLowerCase());
      if (record?.logId?.id === undefined) throw invalidArguments(`no log found for the task "${task}"`);
      number = record.logId.id;
    }
    const result = await client.request({
      url: apiUrl({ base: client.base, project: client.project(), path: `_apis/build/builds/${client.numericId(id)}/logs/${number}`, version: client.version }),
      headers: { Accept: 'text/plain' },
    });
    client.save(result.buffer, client.values.out, `log ${number} of run ${id}`);
  },
});

export const pipelineArtifactsCommand = command({
  name: 'pipeline artifacts',
  description: 'Lists the published artifacts of a run.',
  options: {
    id: RUN_ID,
    name: { type: 'string', help: 'keep the artifact with this name' },
  },
  async run(client) {
    required(client.values, 'id');
    const artifacts = await client.list({ project: client.project(), path: `_apis/build/builds/${client.numericId(client.values.id)}/artifacts` });
    client.print(artifacts
      .filter((artifact) => client.values.name === undefined || artifact.name === client.values.name)
      .map((artifact) => ({
        id: artifact.id ?? null,
        name: artifact.name ?? null,
        type: artifact.resource?.type ?? null,
        downloadUrl: artifact.resource?.downloadUrl ?? null,
        size: artifact.resource?.properties?.size ?? null,
      })));
  },
});

export const pipelineTestSummaryCommand = command({
  name: 'pipeline test-summary',
  description: 'Summarizes the tests that ran in a pipeline run.',
  options: { id: RUN_ID },
  async run(client) {
    required(client.values, 'id');
    const result = await client.api({
      project: client.project(),
      path: '_apis/test/ResultSummaryByBuild',
      version: client.dialect.versions.testSummary,
      query: { buildId: client.numericId(client.values.id) },
    });
    const analysis = result.body?.aggregatedResultsAnalysis ?? {};
    client.print({
      totalTests: analysis.totalTests ?? 0,
      passedTests: analysis.passedTests ?? 0,
      failedTests: analysis.failedTests ?? 0,
      abortedTests: analysis.abortedTests ?? 0,
      skippedTests: analysis.skippedTests ?? 0,
      notExecutedTests: analysis.notExecutedTests ?? 0,
      duration: analysis.duration ?? null,
    });
  },
});
