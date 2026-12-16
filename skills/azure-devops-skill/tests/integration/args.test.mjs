// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT_CODES } from '../../scripts/lib/core/errors.mjs';
import { isolatedEnv, removeDir, tempDir } from '../helpers/fixtures.mjs';
import { CLEANUP, DEFAULT_REPO_PREFIX, DRY_RUN_NOTICE, VERIFY, createMatrix, main, parseMatrixArgs, pipelineYaml, summaryLine } from './sandbox-matrix.mjs';

function caught(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

test('the options are parsed and the repository prefix defaults to ado-rest-probe', () => {
  assert.deepEqual(parseMatrixArgs(['--target', 'server', '--project', 'Sandbox', '--queue', 'Default', '--report', 'out/report.json']), {
    target: 'server',
    project: 'Sandbox',
    queue: 'Default',
    report: 'out/report.json',
    'repo-prefix': DEFAULT_REPO_PREFIX,
  });
  assert.equal(parseMatrixArgs(['--target', 'cloud', '--project', 'Sandbox', '--queue', 'Azure Pipelines', '--repo-prefix', 'probe'])['repo-prefix'], 'probe');
  assert.equal(DEFAULT_REPO_PREFIX, 'ado-rest-probe');
});

test('the target, the project and the queue are required, and unknown options are rejected', () => {
  for (const argv of [
    ['--target', 'cloud', '--project', 'Sandbox'],
    ['--target', 'cloud', '--queue', 'Azure Pipelines'],
    ['--project', 'Sandbox', '--queue', 'Azure Pipelines'],
    ['--target', 'cloud', '--project', 'Sandbox', '--queue', 'Azure Pipelines', '--keep'],
  ]) {
    const error = caught(() => parseMatrixArgs(argv));
    assert.equal(error?.exitCode, EXIT_CODES.invalidArguments, argv.join(' '));
  }
});

test('a dry run lists every operation in order and sends no request', async () => {
  // No credential anywhere: a dry run must not need one.
  const previous = { ADO_SERVER_PAT: process.env.ADO_SERVER_PAT, ADO_SERVER_URL: process.env.ADO_SERVER_URL };
  delete process.env.ADO_SERVER_PAT;
  delete process.env.ADO_SERVER_URL;
  let text = '';
  try {
    const code = await main(['--target', 'server', '--project', 'example', '--queue', 'Default', '--dry-run'], { stdout: { write: (chunk) => { text += chunk; return true; } }, stderr: { write: () => true } });
    assert.equal(code, EXIT_CODES.ok);
  } finally {
    for (const [name, value] of Object.entries(previous)) if (value !== undefined) process.env[name] = value;
  }
  const lines = text.trim().split('\n');
  assert.equal(lines[0], 'sandbox-matrix: target server, project example, queue Default, repository prefix ado-rest-probe');
  assert.deepEqual(lines.slice(-3), [CLEANUP, VERIFY, DRY_RUN_NOTICE]);
  assert.equal(lines[1], '记录项目里各类对象的基数');
  assert.deepEqual(lines.slice(1, -1), createMatrix(parseMatrixArgs(['--target', 'server', '--project', 'example', '--queue', 'Default']), '.').operations.map((operation) => operation.title));
});

test('the operations follow the flow of the verification and end with the cleanup and the count', () => {
  const { operations } = createMatrix(parseMatrixArgs(['--target', 'cloud', '--project', 'example', '--queue', 'Azure Pipelines']), '.');
  const titles = operations.map((operation) => operation.title);
  assert.equal(titles.length, 16);
  assert.deepEqual(titles.slice(0, 4), ['记录项目里各类对象的基数', '创建临时仓库并推送流水线文件', '创建分支', '创建流水线并授权']);
  assert.deepEqual(titles.slice(-2), [CLEANUP, VERIFY]);
  for (const needed of ['完成合并', '触发另一次运行并取消', '按原提交重新排队', '创建、修改、删除工作项', '创建、删除服务连接']) assert.ok(titles.includes(needed), needed);
  const names = [createMatrix(parseMatrixArgs(['--target', 'cloud', '--project', 'p', '--queue', 'q']), '.').state.repository, operations.length];
  assert.match(names[0], /^ado-rest-probe-[0-9a-z]+$/);
});

test('the pipeline runs bash steps, declares its parameters and publishes the artifact', () => {
  const yaml = pipelineYaml('Default');
  assert.match(yaml, /name: Default/);
  assert.match(yaml, /- bash: \|/);
  assert.equal(yaml.includes('pwsh') || yaml.includes('powershell'), false);
  assert.match(yaml, /sleep \$\{\{ parameters\.sleepSeconds \}\}/);
  assert.match(yaml, /\$\{\{ parameters\.greeting \}\}/);
  assert.match(yaml, /- task: PublishBuildArtifacts@1/);
  assert.match(yaml, /ArtifactName: drop/);
  // The pipeline artifact task is not available on a server.
  assert.equal(yaml.includes('- publish:'), false);
  assert.match(yaml, /trigger: none/);
});

test('the summary line is PASS only when every operation passed and the cleanup removed everything', () => {
  assert.equal(summaryLine({ passed: 16, total: 16, cleanup: 'ok' }), 'sandbox-matrix: PASS (16/16, cleanup ok)');
  assert.equal(summaryLine({ passed: 15, total: 16, cleanup: 'ok' }), 'sandbox-matrix: FAIL (15/16, cleanup ok)');
  assert.equal(summaryLine({ passed: 16, total: 16, cleanup: 'failed' }), 'sandbox-matrix: FAIL (16/16, cleanup failed)');
});

test('the script run as a process stops with code 2 when the sandbox is not named', () => {
  const script = fileURLToPath(new URL('./sandbox-matrix.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '--target', 'cloud', '--project', 'Sandbox'], { encoding: 'utf8', env: isolatedEnv() });
  assert.equal(result.status, EXIT_CODES.invalidArguments);
  assert.match(result.stderr, /--queue is required/);
});

test('the report is written when the target cannot be reached', () => {
  // Nothing is reachable on the discard port: the first operation fails, and the report must still be there.
  const script = fileURLToPath(new URL('./sandbox-matrix.mjs', import.meta.url));
  const dir = tempDir();
  const report = join(dir, 'report.json');
  try {
    const result = spawnSync(process.execPath, [script, '--target', 'cloud', '--project', 'Sandbox', '--queue', 'Azure Pipelines', '--report', report], {
      encoding: 'utf8',
      timeout: 60_000,
      env: isolatedEnv({ ADO_CLOUD_PAT: 'not-a-real-token', ADO_CLOUD_ORG_URL: 'http://127.0.0.1:9', ADO_MAX_RETRIES: '1', ADO_REQUEST_TIMEOUT: '5' }),
    });
    assert.equal(result.status, EXIT_CODES.operationFailed);
    assert.equal(result.stderr.includes('resolve is not defined'), false);
    const written = JSON.parse(readFileSync(report, 'utf8'));
    assert.equal(written.target, 'cloud');
    // The baseline is a count: a target that cannot be counted is not a project without objects.
    assert.equal(written.passed, 0);
    assert.equal(written.cleanup, 'failed');
    assert.deepEqual(written.results.map((entry) => entry.title), ['记录项目里各类对象的基数', '清理']);
    assert.equal(`${result.stdout}${result.stderr}`.includes('not-a-real-token'), false);
  } finally {
    removeDir(dir);
  }
});
