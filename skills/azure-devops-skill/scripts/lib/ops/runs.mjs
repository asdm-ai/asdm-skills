// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The run commands: `pipeline runs list`, `pipeline runs show`, `pipeline timeline`,
// `pipeline logs list`, `pipeline logs get`, `pipeline artifacts`, `pipeline test-summary`,
// and the write commands `pipeline run`, `pipeline wait`, `pipeline cancel`, `pipeline rerun` and `pipeline artifact download`.
import { resolve } from 'node:path';
import { command, required } from '../core/client.mjs';
import { AdoError, EXIT_CODES, invalidArguments } from '../core/errors.mjs';
import { buildFinished, waitFor } from '../core/polling.mjs';
import { apiUrl } from '../core/urls.mjs';
import { extractZip } from '../core/zip.mjs';
import { defaultBranch, pipelineId, queueRun, readPipeline } from './pipelines.mjs';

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

/** All the records of a run's timeline: stages, phases, jobs, checkpoints and tasks. */
async function timelineRecords(client, id) {
  const result = await client.api({ project: client.project(), path: `_apis/build/builds/${client.numericId(id)}/timeline` });
  return result.body?.records ?? [];
}

/** The task records of a run's timeline. */
async function taskRecords(client, id) {
  return (await timelineRecords(client, id)).filter((record) => record.type === 'Task');
}

/** The name of the nearest ancestor of `record` of the given type; null when the chain of parents does not reach one. */
function ancestorName(records, record, type) {
  const byId = new Map(records.map((entry) => [entry.id, entry]));
  for (let current = record; current?.parentId; ) {
    current = byId.get(current.parentId);
    if (current?.type === type) return current.name ?? null;
  }
  return null;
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
  description: 'Lists the tasks of a run with their stage, job, state and result; --task keeps one task; --stages lists the stages only.',
  options: {
    id: RUN_ID,
    task: { type: 'string', help: 'name of one task' },
    stages: { type: 'boolean', help: 'list the stages of the run instead of its tasks' },
  },
  async run(client) {
    required(client.values, 'id');
    const { task, stages } = client.values;
    const records = await timelineRecords(client, client.values.id);
    if (stages) {
      // The stages in the order of the timeline; a stage that was skipped has no tasks to show it by.
      const ordered = records.filter((record) => record.type === 'Stage')
        .sort((first, second) => (first.order ?? 0) - (second.order ?? 0) || String(first.name ?? '').localeCompare(String(second.name ?? '')));
      client.print(ordered.map((record) => ({
        name: record.name ?? null,
        state: record.state ?? null,
        result: record.result ?? null,
        startTime: record.startTime ?? null,
        finishTime: record.finishTime ?? null,
      })));
      return;
    }
    client.print(records
      .filter((record) => record.type === 'Task' && (task === undefined || String(record.name ?? '').toLowerCase() === task.toLowerCase()))
      .map((record) => ({
        name: record.name ?? null,
        stage: ancestorName(records, record, 'Stage'),
        job: ancestorName(records, record, 'Job'),
        state: record.state ?? null,
        result: record.result ?? null,
        startTime: record.startTime ?? null,
        finishTime: record.finishTime ?? null,
        logId: record.log?.id ?? null,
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
      // A task record names its log under "log".
      if (record?.log?.id === undefined) throw invalidArguments(`no log found for the task "${task}"`);
      number = record.log.id;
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

/** The outcome behind each count of the summary; skipped and not executed are both "notExecuted". */
const COUNTED_OUTCOMES = { passedTests: 'passed', failedTests: 'failed', abortedTests: 'aborted', skippedTests: 'notExecuted', notExecutedTests: 'notExecuted' };

/**
 * The test counts of a run. A target reports the counts by outcome (the cloud does), the
 * flat counts, or both: a flat count is kept when there is one, and a missing one is read
 * from the outcome it stands for. What is counted in none of them — errors, timeouts and
 * the like — is `otherTests`, so that the counts always add up to the total.
 */
function testCounts(analysis) {
  const byOutcome = Object.entries(analysis.resultsByOutcome ?? {});
  const ofOutcome = (outcome) => byOutcome.find(([name, entry]) => (entry?.outcome ?? name) === outcome)?.[1]?.count ?? 0;
  const counts = {};
  for (const [field, outcome] of Object.entries(COUNTED_OUTCOMES)) counts[field] = analysis[field] ?? ofOutcome(outcome);
  const counted = counts.passedTests + counts.failedTests + counts.abortedTests + counts.skippedTests;
  return { totalTests: analysis.totalTests ?? 0, ...counts, otherTests: Math.max(0, (analysis.totalTests ?? 0) - counted) };
}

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
    client.print({ ...testCounts(analysis), duration: analysis.duration ?? null });
  },
});

// ---- write commands ----

/** Parses a JSON string; anything that is not one resolves with `fallback`. */
function safeJson(text, fallback = undefined) {
  if (typeof text !== 'string') return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

const WAIT = { type: 'boolean', help: 'read until the run completes; exits with code 1 unless the run succeeds' };

function waitSettings(client) {
  const { pollIntervalSeconds, pollTimeoutSeconds } = client.target.settings;
  return { intervalMs: pollIntervalSeconds * 1000, timeoutMs: pollTimeoutSeconds * 1000 };
}

/** Prints a finished run with any extra fields and exits with 0 only when it succeeded. */
function finish(client, build, extra = {}) {
  client.print({ ...describeBuild(build), ...extra });
  if (build.result === 'succeeded') return EXIT_CODES.ok;
  client.io.stderr.write(`asdm-ado: run ${build.id} finished with ${build.result ?? build.status}\n`);
  return EXIT_CODES.operationFailed;
}

export const pipelineRunCommand = command({
  name: 'pipeline run',
  description: 'Starts a run of a pipeline and reports its ID and web address.',
  options: {
    id: { type: 'string', help: 'ID of the pipeline' },
    name: { type: 'string', help: 'name of the pipeline' },
    branch: { type: 'string', help: 'source branch; default: the default branch of the repository' },
    commit: { type: 'string', help: 'commit to build; default: the tip of the branch' },
    parameter: { type: 'string', multiple: true, help: 'template parameter as name=value; repeat the option for several' },
    variable: { type: 'string', multiple: true, help: 'queue-time variable as name=value, or name=@env:NAME; repeat the option for several' },
    wait: WAIT,
  },
  async run(client) {
    const definitionId = await pipelineId(client, { id: client.values.id, name: client.values.name });
    const templateParameters = client.pairs(client.values.parameter, 'parameter');
    const variables = Object.fromEntries(Object.entries(client.pairs(client.values.variable, 'variable')).map(([key, value]) => [key, { value }]));
    const branch = client.values.branch ?? await defaultBranch(client, await readPipeline(client, definitionId));
    const queued = await queueRun(client, { definitionId, branch, commit: client.values.commit, templateParameters, variables });
    if (queued.dryRun) return;
    // The run is reported as the build it is, in the shape every run is reported in.
    const build = await readBuild(client, queued.body.id);
    if (!client.values.wait) {
      client.print(describeBuild(build));
      return EXIT_CODES.ok;
    }
    return finish(client, await waitFor({ probe: () => readBuild(client, build.id), isDone: buildFinished, label: `run ${build.id}`, ...waitSettings(client) }));
  },
});

export const pipelineWaitCommand = command({
  name: 'pipeline wait',
  description: 'Waits until a run completes, then reports it. Exits with code 5 when the run is not finished in time.',
  options: { id: RUN_ID, timeout: { type: 'string', help: 'seconds to wait; default: ADO_POLL_TIMEOUT (900)' } },
  async run(client) {
    required(client.values, 'id');
    const id = client.numericId(client.values.id);
    const build = await waitFor({ probe: () => readBuild(client, id), isDone: buildFinished, label: `run ${id}`, ...waitSettings(client), timeoutMs: (client.count(client.values.timeout, 'timeout') ?? client.target.settings.pollTimeoutSeconds) * 1000 });
    return finish(client, build);
  },
});

export const pipelineCancelCommand = command({
  name: 'pipeline cancel',
  description: 'Cancels a run.',
  options: { id: RUN_ID, wait: { ...WAIT, help: 'read until the run has stopped' } },
  async run(client) {
    required(client.values, 'id');
    const id = client.numericId(client.values.id);
    const result = await client.api({ project: client.project(), path: `_apis/build/builds/${id}`, method: 'PATCH', body: { status: 'cancelling' } });
    if (result.dryRun) return;
    if (client.values.wait) return finish(client, await waitFor({ probe: () => readBuild(client, id), isDone: buildFinished, label: `run ${id}`, ...waitSettings(client) }));
    client.print({ id, status: 'cancelling' });
    return EXIT_CODES.ok;
  },
});

export const pipelineRerunCommand = command({
  name: 'pipeline rerun',
  description: 'Triggers a new run of the same pipeline on the branch and the commit of a previous run. Re-queueing the old run itself is not supported by either target.',
  options: { id: RUN_ID, wait: WAIT },
  async run(client) {
    required(client.values, 'id');
    const id = client.numericId(client.values.id);
    const original = await readBuild(client, id);
    // The queue-time variables of the old run are stored as plain values.
    const stored = safeJson(original.parameters) ?? {};
    const variables = Object.fromEntries(Object.entries(stored.variables ?? stored).map(([key, value]) => [key, { value: value?.value ?? value }]));
    const queued = await queueRun(client, {
      definitionId: original.definition?.id,
      branch: original.sourceBranch,
      commit: original.sourceVersion,
      templateParameters: original.templateParameters,
      variables,
    });
    if (queued.dryRun) return;
    const build = await readBuild(client, queued.body.id);
    if (!client.values.wait) {
      client.print({ ...describeBuild(build), rerunOf: id });
      return EXIT_CODES.ok;
    }
    return finish(client, await waitFor({ probe: () => readBuild(client, build.id), isDone: buildFinished, label: `run ${build.id}`, ...waitSettings(client) }), { rerunOf: id });
  },
});

export const pipelineArtifactDownloadCommand = command({
  name: 'pipeline artifact download',
  description: 'Downloads a published artifact and extracts it into a directory.',
  options: {
    id: RUN_ID,
    name: { type: 'string', required: true, help: 'name of the artifact' },
    path: { type: 'string', required: true, help: 'directory to extract the artifact into' },
  },
  async run(client) {
    required(client.values, 'id', 'name', 'path');
    const id = client.numericId(client.values.id);
    const artifacts = await client.list({ project: client.project(), path: `_apis/build/builds/${id}/artifacts` });
    const artifact = artifacts.find((entry) => entry.name === client.values.name);
    if (!artifact) throw new AdoError(`run ${id} has no artifact named "${client.values.name}"`, { hint: 'List the artifacts with "asdm-ado pipeline artifacts".' });
    // The zip is asked for by the name of the artifact: the download address a published artifact carries is its raw content.
    const endpoint = apiUrl({ base: client.base, project: client.project(), path: `_apis/build/builds/${id}/artifacts`, version: client.version, query: { artifactName: artifact.name, $format: 'zip' } });
    const headers = { Accept: 'application/octet-stream' };
    // The service answers with redirects; the credential follows only to the hosts the target trusts.
    let address = endpoint;
    let response;
    for (let hop = 0; ; hop += 1) {
      response = await client.request({ url: address, headers, auth: client.dialect.trustsAddress(address, client.base) });
      const location = response.headers.location;
      if (response.status < 300 || response.status >= 400 || !location || hop === 3) break;
      address = new URL(location, address).toString();
    }
    const files = extractZip(response.buffer, client.values.path);
    client.print({ artifact: artifact.name, directory: resolve(client.values.path), files: files.map((file) => ({ name: file.name, bytes: file.bytes })) });
  },
});
