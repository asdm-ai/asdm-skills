#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// An optional live verification of the skill: every write operation, run by the
// real commands in one sandbox project, with objects that carry one prefix and
// are deleted again. Run it by hand against a sandbox project only; continuous
// integration never does.
//
//   node skills/azure-devops-skill/tests/integration/sandbox-matrix.mjs \
//     --target cloud --project <sandbox> --queue "Azure Pipelines" --report report.json
//
//   --dry-run lists the operations without sending a request.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCliArgs } from '../../scripts/lib/cli/args.mjs';
import { run } from '../../scripts/lib/cli/main.mjs';
import { EXIT_CODES, AdoError, invalidArguments } from '../../scripts/lib/core/errors.mjs';
import { formatError } from '../../scripts/lib/core/errors.mjs';

export const DEFAULT_REPO_PREFIX = 'ado-rest-probe';
export const CLEANUP = '清理';
export const VERIFY = '核对基数';
export const DRY_RUN_NOTICE = '演练模式：没有发送任何请求';

const OPTIONS = {
  'repo-prefix': { type: 'string', help: `prefix of the temporary objects; default ${DEFAULT_REPO_PREFIX}` },
  report: { type: 'string', help: 'file to write the JSON report to' },
  queue: { type: 'string', required: true, help: 'name of the agent queue the pipeline uses' },
};

/** The YAML of the temporary pipeline: bash steps for the Linux agents of both sandbox projects, a published build artifact, and a sleep that makes cancelling possible. */
export function pipelineYaml(queue) {
  return [
    'trigger: none',
    'pr: none',
    'pool:',
    `  name: ${queue}`,
    'parameters:',
    '  - name: greeting',
    '    type: string',
    '    default: hello',
    '  - name: sleepSeconds',
    '    type: number',
    '    default: 0',
    'steps:',
    '  - bash: |',
    '      echo "greeting: ${{ parameters.greeting }}"',
    '      echo "MATRIX_OVERRIDE=$MATRIX_OVERRIDE"',
    '      mkdir -p drop && echo "artifact of the sandbox matrix" > drop/result.txt',
    '      sleep ${{ parameters.sleepSeconds }}',
    '    displayName: Probe',
    // A server does not support the pipeline artifact task; the build artifact task runs on both targets.
    '  - task: PublishBuildArtifacts@1',
    '    inputs:',
    '      PathtoPublish: drop',
    '      ArtifactName: drop',
    '',
  ].join('\n');
}

/** Parses the options of the script; `--target` and `--project` are required and name the sandbox. */
export function parseMatrixArgs(argv) {
  const { values } = parseCliArgs(argv, { options: OPTIONS });
  if (values.target === undefined || values.project === undefined) {
    throw invalidArguments('--target and --project are required', 'Name the sandbox project and its target.');
  }
  if (values.queue === undefined) {
    throw invalidArguments('--queue is required', 'Name the agent queue the pipeline uses, such as Azure Pipelines or Default.');
  }
  return { ...values, 'repo-prefix': values['repo-prefix'] ?? DEFAULT_REPO_PREFIX };
}

/** The final line of a run: PASS only when every operation passed and the cleanup removed everything. */
export function summaryLine({ passed, total, cleanup }) {
  const ok = passed === total && cleanup === 'ok';
  return `sandbox-matrix: ${ok ? 'PASS' : 'FAIL'} (${passed}/${total}, cleanup ${cleanup})`;
}

function sink() {
  return {
    text: '',
    write(chunk) {
      this.text += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      return true;
    },
  };
}

/** What a failed command said on stderr, without its banner line; the last line alone is often only a hint. */
const problem = (text) => text.trim().split('\n').filter((line) => !line.startsWith('asdm-ado: target ')).join(' ') || undefined;

/** Runs one function below `directory`, then returns to the working directory. */
async function below(directory, fn) {
  const previous = process.cwd();
  process.chdir(directory);
  try {
    return await fn();
  } finally {
    process.chdir(previous);
  }
}

/**
 * The operations in their order, built around the options `values` and a
 * working `directory`. Each command of the skill runs in-process with its
 * output captured; an operation throws when a command does not do what it should.
 */
export function createMatrix(values, directory) {
  const common = ['--target', values.target, '--project', values.project];
  const prefix = values['repo-prefix'];
  const stamp = Date.now().toString(36);
  const state = {
    repository: `${prefix}-${stamp}`,
    pipeline: `${prefix}-${stamp}`,
    endpoint: `${prefix}-${stamp}`,
    repositoryId: undefined,
    baseline: {},
    // Policies and work items carry no prefix: they are tracked by ID for the cleanup.
    tracked: { policies: [], workItems: [] },
    cleanupErrors: [],
  };

  const ado = async (args) => {
    const io = { stdout: sink(), stderr: sink() };
    // A process receives words only: an ID read from a JSON result is a number here.
    const code = await run([...args, ...common].map(String), io, {});
    return { code, stdout: io.stdout.text, stderr: io.stderr.text };
  };
  // A command that must succeed; resolves with its JSON result.
  const expect = async (args) => {
    const { code, stdout, stderr } = await ado(args);
    if (code !== EXIT_CODES.ok) throw new Error(problem(stderr) || `exit code ${code}`);
    return stdout.trim() ? JSON.parse(stdout) : undefined;
  };
  // The number of items a list command returns; a command that fails is an error, not an empty project.
  const count = async (args) => {
    const listed = await expect(args);
    if (!Array.isArray(listed)) throw new Error(`${args.join(' ')} did not return a list`);
    return listed.length;
  };
  const own = `[?starts_with(name, '${prefix}')].id | []`;

  const operations = [
    { title: '记录项目里各类对象的基数', run: async () => {
      state.baseline = {
        repositories: await count(['repo', 'list']),
        pipelines: await count(['pipeline', 'list']),
        policies: await count(['policy', 'list']),
        endpoints: await count(['endpoint', 'list']),
      };
    } },
    { title: '创建临时仓库并推送流水线文件', run: async () => {
      await expect(['repo', 'create', '--name', state.repository]);
      state.repositoryId = (await expect(['repo', 'show', '--repo', state.repository])).id;
      writeFileSync(join(directory, 'azure-pipelines.yml'), pipelineYaml(values.queue));
      await below(directory, () => expect(['file', 'push', '--repo', state.repository, '--branch', 'main', '--message', 'Add the pipeline', '--add', 'azure-pipelines.yml']));
    } },
    { title: '创建分支', run: () => expect(['branch', 'create', '--repo', state.repository, '--name', 'feature/probe']) },
    { title: '创建流水线并授权', run: async () => {
      const created = await expect(['pipeline', 'create', '--name', state.pipeline, '--repo', state.repository, '--yaml-path', '/azure-pipelines.yml', '--queue', values.queue, '--skip-first-run']);
      if (created.authorized !== true) throw new Error('the pipeline was not authorized for its queue');
      state.pipelineId = created.id;
      const ofRepository = await expect(['pipeline', 'list', '--repo', state.repository]);
      if (!ofRepository.some((pipeline) => pipeline.id === created.id)) throw new Error('the pipeline was not listed under its repository');
    } },
    { title: '写入变量', run: async () => {
      await expect(['pipeline', 'variable', 'set', '--id', state.pipelineId, '--name', 'MATRIX_TEXT', '--value', 'temporary']);
      await expect(['pipeline', 'variable', 'set', '--id', state.pipelineId, '--name', 'MATRIX_SECRET', '--value', 'temporary-secret', '--secret']);
      await expect(['pipeline', 'variable', 'set', '--id', state.pipelineId, '--name', 'MATRIX_OVERRIDE', '--value', '1', '--allow-override']);
      const variables = await expect(['pipeline', 'variable', 'list', '--id', state.pipelineId]);
      const secret = variables.find((variable) => variable.name === 'MATRIX_SECRET');
      if (variables.length !== 3 || secret?.isSecret !== true || secret.value !== null) throw new Error('the variables were not stored as expected');
      await expect(['pipeline', 'variable', 'delete', '--id', state.pipelineId, '--name', 'MATRIX_TEXT']);
    } },
    { title: '触发运行并等待', run: async () => {
      const first = await expect(['pipeline', 'run', '--id', state.pipelineId, '--branch', 'main', '--parameter', 'greeting=bonjour', '--variable', 'MATRIX_OVERRIDE=2', '--wait']);
      if (first.result !== 'succeeded') throw new Error(`the run finished with ${first.result}`);
      state.firstRun = first.id;
    } },
    { title: '读取时间线、日志、制品与测试汇总', run: async () => {
      await expect(['pipeline', 'runs', 'show', '--id', state.firstRun]);
      const timeline = await expect(['pipeline', 'timeline', '--id', state.firstRun]);
      if (timeline.find((task) => task.name === 'Probe')?.result !== 'succeeded') throw new Error('the Probe task did not succeed');
      await expect(['pipeline', 'logs', 'list', '--id', state.firstRun]);
      const log = await ado(['pipeline', 'logs', 'get', '--id', state.firstRun, '--task', 'Probe']);
      if (log.code !== EXIT_CODES.ok || !log.stdout.includes('greeting: bonjour') || !log.stdout.includes('MATRIX_OVERRIDE=2')) throw new Error('the log does not show the parameter and the queue-time variable');
      const artifacts = await expect(['pipeline', 'artifacts', '--id', state.firstRun]);
      if (!artifacts.some((artifact) => artifact.name === 'drop')) throw new Error('the artifact was not published');
      const downloaded = await expect(['pipeline', 'artifact', 'download', '--id', state.firstRun, '--name', 'drop', '--path', join(directory, 'download')]);
      // A build artifact holds the contents of the folder; a pipeline artifact keeps the folder itself.
      if (!downloaded.files.some((file) => file.name === 'result.txt' || file.name === 'drop/result.txt')) throw new Error('the artifact was not extracted');
      const summary = await ado(['pipeline', 'test-summary', '--id', state.firstRun]);
      // A run without tests may have no summary at all; the server then answers 404.
      if (summary.code !== EXIT_CODES.ok && !summary.stderr.includes('HTTP 404')) throw new Error(problem(summary.stderr));
    } },
    { title: '创建拉取请求', run: async () => {
      writeFileSync(join(directory, 'notes.txt'), 'from the sandbox matrix\n');
      await below(directory, () => expect(['file', 'push', '--repo', state.repository, '--branch', 'feature/probe', '--message', 'Add notes', '--add', 'notes.txt']));
      const pullRequest = await expect(['pr', 'create', '--repo', state.repository, '--source', 'feature/probe', '--target-branch', 'main', '--title', 'Sandbox matrix probe']);
      if (!pullRequest.webUrl) throw new Error('the pull request has no web address');
      state.pullRequest = pullRequest.pullRequestId;
    } },
    { title: '创建生成验证策略并等待评估', run: async () => {
      const policy = await expect(['policy', 'build', 'create', '--repo', state.repository, '--branch', 'main', '--pipeline', state.pipelineId]);
      state.tracked.policies.push(policy.id);
      // A policy added after the pull request was opened is evaluated on the next change of its source branch.
      writeFileSync(join(directory, 'notes.txt'), 'from the sandbox matrix, after the policy\n');
      await below(directory, () => expect(['file', 'push', '--repo', state.repository, '--branch', 'feature/probe', '--message', 'Trigger the policy', '--edit', 'notes.txt']));
      await expect(['pr', 'policy', 'wait', '--id', state.pullRequest]);
      const evaluations = await expect(['pr', 'policy', 'list', '--id', state.pullRequest]);
      const validation = evaluations.find((evaluation) => evaluation.pipelineId === state.pipelineId);
      if (validation?.status !== 'approved' || !validation.buildId) throw new Error('the build validation did not approve with a run');
      await expect(['pipeline', 'runs', 'show', '--id', validation.buildId]);
    } },
    { title: '完成合并', run: async () => {
      const completed = await expect(['pr', 'update', '--id', state.pullRequest, '--status', 'completed', '--delete-source-branch', '--wait']);
      if (completed.status !== 'completed') throw new Error(`the pull request is ${completed.status}`);
    } },
    { title: '触发另一次运行并取消', run: async () => {
      const long = await expect(['pipeline', 'run', '--id', state.pipelineId, '--branch', 'main', '--parameter', 'sleepSeconds=180']);
      state.cancelled = long.id;
      const cancelled = await ado(['pipeline', 'cancel', '--id', long.id, '--wait']);
      // A cancelled run is not a success, so the waiting cancel exits with 1; what matters is the state it reached.
      if (!cancelled.stdout.includes('"result": "canceled"')) throw new Error(problem(cancelled.stderr) || 'the run was not cancelled');
    } },
    { title: '按原提交重新排队', run: async () => {
      const rerun = await expect(['pipeline', 'rerun', '--id', state.firstRun, '--wait']);
      if (rerun.rerunOf !== state.firstRun || rerun.result !== 'succeeded') throw new Error(`the new run finished with ${rerun.result}`);
    } },
    { title: '创建、修改、删除工作项', run: async () => {
      const types = await expect(['workitem', 'types']);
      const type = types.find((entry) => entry.name === 'Task' || entry.referenceName?.endsWith('.Task')) ?? types[0];
      if (!type) throw new Error('the project has no work item type');
      const created = await expect(['workitem', 'create', '--type', type.name, '--title', 'Sandbox matrix work item']);
      state.tracked.workItems.push(created.id);
      await expect(['workitem', 'update', '--id', created.id, '--title', 'Sandbox matrix work item, updated']);
      await expect(['workitem', 'delete', '--id', created.id]);
      state.tracked.workItems = [];
    } },
    { title: '创建、删除服务连接', run: async () => {
      const created = await expect(['endpoint', 'create', '--name', state.endpoint, '--type', 'generic', '--url', 'https://example.invalid', '--auth-scheme', 'None']);
      const listed = await expect(['endpoint', 'list', '--query', own]);
      if (!listed.includes(created.id)) throw new Error('the service connection was not listed');
      await expect(['endpoint', 'delete', '--id', created.id]);
    } },
    {
      title: CLEANUP,
      // Runs whatever happened before it; every failure is collected and reported with the cleanup.
      run: async () => {
        const bestEffort = async (args) => {
          try {
            await expect(args);
          } catch (error) {
            state.cleanupErrors.push(error.message);
          }
        };
        // A list that fails is a cleanup failure too, but the other kinds are still removed.
        const listed = async (args) => {
          try {
            return await expect(args);
          } catch (error) {
            state.cleanupErrors.push(error.message);
            return [];
          }
        };
        if (state.repositoryId !== undefined) {
          const policies = await listed(['policy', 'list', '--query', '[].{id:id,scope:settings.scope} | []']);
          for (const policy of policies.filter((entry) => (entry.scope ?? []).some((scope) => scope.repositoryId === state.repositoryId))) {
            await bestEffort(['policy', 'delete', '--id', policy.id]);
          }
        }
        // Pipelines and service connections are found by their prefix: a command that failed halfway
        // may have created one without reporting its ID.
        for (const id of await listed(['pipeline', 'list', '--query', own])) await bestEffort(['pipeline', 'delete', '--id', id]);
        for (const id of await listed(['endpoint', 'list', '--query', own])) await bestEffort(['endpoint', 'delete', '--id', id]);
        for (const id of state.tracked.workItems) await bestEffort(['workitem', 'delete', '--id', id]);
        if (state.repositoryId !== undefined) await bestEffort(['repo', 'delete', '--repo', state.repository]);
        rmSync(directory, { recursive: true, force: true });
        if (state.cleanupErrors.length > 0) throw new Error(`${state.cleanupErrors.length} step(s) of the cleanup failed`);
      },
    },
    {
      title: VERIFY,
      run: async () => {
        const counts = async () => ({
          repositories: await count(['repo', 'list']),
          pipelines: await count(['pipeline', 'list']),
          policies: await count(['policy', 'list']),
          endpoints: await count(['endpoint', 'list']),
        });
        // A deletion settles a moment later on the service: look again for a short while before calling it left behind.
        for (let attempt = 0; ; attempt += 1) {
          const after = await counts();
          const changed = Object.keys(after).filter((kind) => after[kind] !== state.baseline[kind]);
          if (changed.length === 0) return;
          if (attempt === 10) throw new Error(`left behind: ${changed.map((kind) => `${kind} ${state.baseline[kind]} -> ${after[kind]}`).join(', ')}`);
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      },
    },
  ];
  return { state, operations };
}

/** Runs the matrix: the operations in order, the cleanup whatever happened, then the count; writes the report and prints the summary. */
export async function main(argv, io = { stdout: process.stdout, stderr: process.stderr }) {
  const values = parseMatrixArgs(argv);
  const titles = createMatrix(values, '.').operations.map((operation) => operation.title);
  if (values['dry-run']) {
    io.stdout.write([`sandbox-matrix: target ${values.target}, project ${values.project}, queue ${values.queue}, repository prefix ${values['repo-prefix']}`, ...titles, DRY_RUN_NOTICE].join('\n') + '\n');
    return EXIT_CODES.ok;
  }
  const directory = mkdtempSync(join(tmpdir(), `${values['repo-prefix']}-`));
  const { state, operations } = createMatrix(values, directory);
  const cleanupAt = operations.findIndex((operation) => operation.title === CLEANUP);
  const results = [];
  const record = async (operation, run) => {
    try {
      await run();
      results.push({ title: operation.title, ok: true });
      io.stdout.write(`ok    ${operation.title}\n`);
      return true;
    } catch (error) {
      results.push({ title: operation.title, ok: false, message: error.message });
      io.stdout.write(`FAIL  ${operation.title}: ${error.message}\n`);
      return false;
    }
  };
  let failure;
  try {
    // Stop at the first failed operation; the cleanup below still runs.
    for (const operation of operations.slice(0, cleanupAt)) {
      if (!(await record(operation, operation.run))) {
        failure = results.at(-1).message;
        break;
      }
    }
  } finally {
    const cleaned = await record(operations[cleanupAt], operations[cleanupAt].run);
    const cleanup = cleaned && state.cleanupErrors.length === 0 ? 'ok' : 'failed';
    for (const message of state.cleanupErrors) io.stdout.write(`FAIL  ${CLEANUP}: ${message}\n`);
    const verified = !failure && cleanup === 'ok' ? await record(operations.at(-1), operations.at(-1).run) : false;
    const passed = results.filter((result) => result.ok).length;
    const report = { target: values.target, passed, total: operations.length, cleanup, results, failure };
    if (values.report) {
      mkdirSync(dirname(resolve(values.report)), { recursive: true });
      writeFileSync(values.report, `${JSON.stringify(report, null, 2)}\n`);
    }
    io.stdout.write(`${summaryLine(report)}\n`);
    return passed === operations.length && cleanup === 'ok' && verified ? EXIT_CODES.ok : EXIT_CODES.operationFailed;
  }
}

const invokedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  Promise.resolve()
    .then(() => main(process.argv.slice(2)))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      process.stderr.write(formatError(error));
      process.exitCode = error instanceof AdoError ? error.exitCode : EXIT_CODES.operationFailed;
    });
}
