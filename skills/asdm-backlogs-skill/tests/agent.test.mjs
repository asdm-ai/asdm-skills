// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AgentError, checkAgent, startAgent } from '../scripts/lib/agent.mjs';
import { AGENT_DEFAULTS, agentSettings, openWorkspace, writeSettings } from '../scripts/lib/workspace.mjs';
import { call, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

const FAKE = fileURLToPath(new URL('./fake-agent.mjs', import.meta.url));
/** The variables an agent of the IDE sees and an agent of the board must not. */
const IDE = { CODEBUDDY_IDE_SESSION: 'ide', CODEBUDDY_NODE_BIN: '/ide/node', CODEBUDDY_NODE_RUN_AS_NODE: '1', CODEBUDDY_CLI_CAPABILITIES: 'caps', AGENT_HARNESS_HOST_NODE_EXECUTABLE: '/ide/host', AGENT_HARNESS_HOST_NODE_RUN_AS_NODE: '1' };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether a process is still there. */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

/**
 * What a test starts the fake agent with: a directory in the temporary
 * directory that holds the directory of the agent and the report the fake
 * agent writes; the settings of the command line, the scripts of the turns and
 * the environment of the process.
 */
function fake(t, { turns = [], env = {}, ...settings } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-agent-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'ws');
  mkdirSync(cwd);
  const report = join(dir, 'report.json');
  return {
    dir,
    cwd,
    settings: { command: process.execPath, args: [FAKE], ...settings },
    env: { ...process.env, ...IDE, FAKE_TURNS: JSON.stringify(turns), FAKE_REPORT: report, ...env },
    /** What the fake agent wrote, once it is there — and once `until` holds for it, for a process it had not started yet, for one. */
    async report(until = () => true) {
      let parsed;
      for (let tried = 0; tried < 200; tried += 1) {
        // A file that is there but empty — caught before its first complete write — counts as not there yet.
        if (exists(report) && statSync(report).size > 0) {
          parsed = JSON.parse(readFileSync(report, 'utf8'));
          if (until(parsed)) return parsed;
        }
        await sleep(25);
      }
      return parsed;
    },
  };
}

function exists(file) {
  try {
    readFileSync(file);
    return true;
  } catch {
    return false;
  }
}

/** Starts the fake agent for a test and ends it when the test ends, whatever happened meanwhile. */
async function start(t, options) {
  const agent = await startAgent({ cwd: options.cwd, settings: options.settings, env: options.env, readOnly: options.readOnly, keepSession: options.keepSession, handshakeTimeoutMs: options.handshakeTimeoutMs });
  t.after(() => agent.end());
  return agent;
}

test('启动：the agent is started with the arguments the settings state and the board adds, in the real path of its directory, without the variables of the IDE', async (t) => {
  const made = fake(t, { model: 'glm-5.4', env: { ...IDE, AGENT_HARNESS_SOMETHING_ELSE: 'x', FAKE_MARKER: 'kept' } });
  const agent = await start(t, made);
  const report = await made.report();
  // The script of the fake agent is the first argument; what the process saw after it is what the board added.
  assert.deepEqual(report.argv, ['--acp', '--permission-mode', 'bypassPermissions', '--model', 'glm-5.4', '--no-session-persistence']);
  assert.deepEqual(report.argv, agent.args.slice(1));
  assert.equal(report.cwd, realpathSync(made.cwd));
  assert.equal(report.cwd, agent.cwd);
  assert.equal(report.pid, agent.pid);
  assert.equal(report.env.FAKE_MARKER, 'kept');
  for (const [name, value] of Object.entries(report.env)) {
    if (name !== 'FAKE_MARKER') assert.equal(value, null, name);
  }
});

test('启动：a read-only agent gets only the tools that read and find, and a session is kept on the disk only when its usage is to be read', async (t) => {
  const reading = await start(t, { ...fake(t), readOnly: true });
  assert.deepEqual(reading.args, [FAKE, '--acp', '--permission-mode', 'bypassPermissions', '--model', 'glm-5.4', '--tools', 'Read,Glob,Grep', '--no-session-persistence']);
  const kept = await start(t, { ...fake(t), readOnly: true, keepSession: true });
  assert.equal(kept.args.includes('--no-session-persistence'), false);
  const writing = await start(t, fake(t));
  assert.equal(writing.args.includes('--tools'), false);
  assert.equal((await writing.initialize()).protocolVersion, 1);
});

test('握手：initialize answers the protocol version 1 and the capabilities', async (t) => {
  const agent = await start(t, fake(t));
  const result = await agent.initialize();
  assert.equal(result.protocolVersion, 1);
  assert.equal(typeof result.agentCapabilities, 'object');
  const session = await agent.newSession();
  assert.equal(typeof session.sessionId, 'string');
});

test('启动：a command that does not exist is an error that names the command', async () => {
  const command = join(tmpdir(), 'no-such-agent-command');
  await assert.rejects(startAgent({ cwd: tmpdir(), settings: { command } }), (error) => error instanceof AgentError && error.code === 'ENOENT' && error.message.includes('no-such-agent-command'));
});

test('握手：a command line that ends before it answers is reported with what it wrote, and its process is gone', async (t) => {
  const agent = await start(t, fake(t, { env: { FAKE_HANDSHAKE: 'exit' } }));
  await assert.rejects(agent.initialize(), (error) => error instanceof AgentError && error.code === 'E_HANDSHAKE' && error.message.includes('ended with 1') && error.message.includes('Not logged in. Run `codebuddy` to sign in.'));
  assert.equal(alive(agent.pid), false);
});

test('握手：a command line that does not answer in time is ended, and the handshake is an error that says how long it waited', async (t) => {
  const agent = await start(t, { ...fake(t, { env: { FAKE_HANDSHAKE: 'hang' } }), handshakeTimeoutMs: 300 });
  await assert.rejects(agent.initialize(), (error) => error.code === 'E_HANDSHAKE' && error.message.includes('within 0.3 seconds'));
  assert.equal(alive(agent.pid), false);
});

test('设置：the settings of the agent command line are the defaults under what the settings file states in its group', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  t.after(made.remove);
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  let workspace = openWorkspace({ cwd: made.root });
  assert.deepEqual(agentSettings(workspace), AGENT_DEFAULTS);
  workspace.close();
  writeSettings(workspace.paths.settings, { ...workspace.settings, agent: { model: 'another-model', idleProcesses: 4, command: 'node' } });
  workspace = openWorkspace({ cwd: made.root });
  t.after(() => workspace.close());
  assert.deepEqual(agentSettings(workspace), { ...AGENT_DEFAULTS, command: 'node', model: 'another-model', idleProcesses: 4 });
  const made2 = fake(t, { model: 'another-model', command: process.execPath, args: [FAKE, '--flag', 'of-the-settings'] });
  const agent = await start(t, made2);
  assert.deepEqual(agent.args.slice(0, 4), [FAKE, '--flag', 'of-the-settings', '--acp']);
  assert.deepEqual((await made2.report()).argv, agent.args.slice(1));
});

// ---- One turn: the answer, the timeouts and the cancellation

/** An agent with its handshake done and one conversation, ready for a turn. */
async function ready(t, options) {
  const agent = await start(t, options);
  await agent.initialize();
  const { sessionId } = await agent.newSession();
  return { agent, sessionId };
}

test('一轮：a turn that ends by itself states why it ended, what was said and done, and the identifiers of the turn', async (t) => {
  const { agent, sessionId } = await ready(
    t,
    fake(t, {
      turns: [
        {
          text: 'The status is fine.',
          toolCalls: [
            { toolCallId: 'call-1', title: 'Bash: ls', kind: 'execute', input: { command: 'ls' }, output: 'a.md\nb.md' },
            { toolCallId: 'call-2', title: 'Read', kind: 'read', input: { path: 'a.md' } },
          ],
        },
      ],
    }),
  );
  const result = await agent.prompt(sessionId, 'Check the status.');
  assert.equal(result.stopReason, 'end_turn');
  assert.equal(result.timeout, null);
  assert.equal(result.text, 'The status is fine.');
  assert.deepEqual(
    result.toolCalls.map((call) => [call.toolCallId, call.title, call.kind, call.input]),
    [
      ['call-1', 'Bash: ls', 'execute', { command: 'ls' }],
      ['call-2', 'Read', 'read', { path: 'a.md' }],
    ],
  );
  assert.deepEqual(result.commands, [{ toolCallId: 'call-1', title: 'Bash: ls', input: { command: 'ls' }, output: 'a.md\nb.md', permission: false }]);
  assert.deepEqual(
    result.phases.map((entry) => entry.phase),
    ['model_requesting', 'model_streaming', 'model_done', 'idle'],
  );
  assert.ok(result.phases.every((entry) => !Number.isNaN(Date.parse(entry.at))));
  assert.equal(result.requestId, 'fake-request-1');
  assert.deepEqual(result.model, { requestModelId: 'fake-request-model', requestModelName: 'Fake Request Model', responseModelId: 'fake-response-model' });
  assert.ok(result.durationMs >= 0 && result.sinceLastProgressMs >= 0);
});

test('一轮：a turn that is asked while one runs waits for the answer of that one', async (t) => {
  const made = fake(t, { turns: [{ text: 'first', chunks: 4, chunkDelayMs: 80 }, { text: 'second' }] });
  const { agent, sessionId } = await ready(t, made);
  const results = await Promise.all([agent.prompt(sessionId, 'one'), agent.prompt(sessionId, 'two')]);
  assert.deepEqual(
    results.map((result) => result.text),
    ['first', 'second'],
  );
  // Both answers came; the report states both turns — it is written before each answer is sent, and the reader waits for the second turn in any case.
  const { turns } = await made.report((parsed) => parsed.turns.length === 2);
  assert.equal(turns.length, 2);
  assert.ok(turns[1].startedAt >= turns[0].answeredAt);
});

test('超时：a turn without anything that counts as progress ends by the timeout without progress, its process is ended and the turn is not asked again on it', async (t) => {
  const { agent, sessionId } = await ready(t, fake(t, { turns: [{ silent: true, delayMs: 3000 }] }));
  const result = await agent.prompt(sessionId, 'go', { noProgressTimeoutMs: 200, turnTimeoutMs: 5000 });
  assert.equal(result.stopReason, 'timeout');
  assert.equal(result.timeout, 'no-progress');
  assert.ok(result.sinceLastProgressMs >= 200 && result.sinceLastProgressMs < 600, `since last progress: ${result.sinceLastProgressMs}`);
  assert.equal(alive(agent.pid), false);
  await assert.rejects(agent.prompt(sessionId, 'again'), (error) => error.code === 'E_ENDED');
});

test('超时：the notifications the command line sends on its own do not count as progress', async (t) => {
  const { agent, sessionId } = await ready(t, fake(t, { turns: [{ silent: true, heartbeatMs: 20, delayMs: 3000 }] }));
  const result = await agent.prompt(sessionId, 'go', { noProgressTimeoutMs: 250, turnTimeoutMs: 5000 });
  assert.equal(result.timeout, 'no-progress');
  assert.ok(result.sinceLastProgressMs < 1000);
});

test('超时：the timeout without progress starts again at every bit of progress, and the one of the whole turn ends a turn that keeps making progress', async (t) => {
  const { agent, sessionId } = await ready(t, fake(t, { turns: [{ text: 'slow but steady', chunks: 6, chunkDelayMs: 100 }, { text: 'endless', chunks: 400, chunkDelayMs: 20 }] }));
  const steady = await agent.prompt(sessionId, 'go', { noProgressTimeoutMs: 300, turnTimeoutMs: 5000 });
  assert.equal(steady.stopReason, 'end_turn');
  assert.equal(steady.text, 'slow but steady');
  const endless = await agent.prompt(sessionId, 'go on', { noProgressTimeoutMs: 300, turnTimeoutMs: 250 });
  assert.equal(endless.stopReason, 'timeout');
  assert.equal(endless.timeout, 'turn');
  assert.equal(alive(agent.pid), false);
});

test('取消：a cancelled turn ends as cancelled, by a notification that needs no answer', async (t) => {
  const { agent, sessionId } = await ready(t, fake(t, { turns: [{ text: 'x'.repeat(200), chunks: 200, chunkDelayMs: 50 }] }));
  const turn = agent.prompt(sessionId, 'go', { turnTimeoutMs: 20000, noProgressTimeoutMs: 20000 });
  await sleep(200);
  agent.cancel(sessionId);
  const result = await turn;
  assert.equal(result.stopReason, 'cancelled');
  assert.ok(result.durationMs < 1500, `duration: ${result.durationMs}`);
  // The process stays: only a turn that ran out ends it.
  assert.equal(alive(agent.pid), true);
});

// ---- The requests of permission that stay under bypassed permissions

test('权限：a request of permission is answered with the permission for this one time, and the command is in the record of the turn', async (t) => {
  const made = fake(t, { turns: [{ text: 'Removed.', permission: { toolCallId: 'call-9', title: 'Bash: rm -rf build', rawInput: { command: 'rm -rf build' }, toolName: 'Bash' } }] });
  const { agent, sessionId } = await ready(t, made);
  const result = await agent.prompt(sessionId, 'Clean the build.');
  assert.equal(result.stopReason, 'end_turn');
  assert.equal(result.text, 'Removed.');
  // The answer the process received: the option that allows the command once.
  assert.deepEqual((await made.report()).permissions, [{ id: 1, outcome: { outcome: 'selected', optionId: 'allow' } }]);
  // The title is the one of the tool call that came before the request.
  assert.deepEqual(result.commands, [{ toolCallId: 'call-9', title: 'Bash: rm -rf build', input: { command: 'rm -rf build' }, output: '', permission: true }]);
});

test('权限：a request without a tool call before it is recorded with the name of the tool', async (t) => {
  const made = fake(t, { turns: [{ text: 'Listed.', permission: { toolCallId: 'call-8', rawInput: { command: 'ls -la' }, toolName: 'Shell' } }] });
  const { agent, sessionId } = await ready(t, made);
  const result = await agent.prompt(sessionId, 'List.');
  assert.equal(result.stopReason, 'end_turn');
  assert.deepEqual(result.commands.map((command) => [command.toolCallId, command.title, command.permission]), [['call-8', 'Shell', true]]);
});

test('权限：the request of permission for a command the turn ran is that command, marked as one the board allowed', async (t) => {
  const made = fake(t, {
    turns: [{ text: 'Waited.', toolCalls: [{ toolCallId: 'call-1', title: 'Bash: sleep 1', kind: 'execute', input: { command: 'sleep 1' }, output: '' }], permission: { toolCallId: 'call-1', rawInput: { command: 'sleep 1' }, toolName: 'Bash' } }],
  });
  const { agent, sessionId } = await ready(t, made);
  const result = await agent.prompt(sessionId, 'Wait.');
  assert.equal(result.stopReason, 'end_turn');
  assert.deepEqual(result.commands, [{ toolCallId: 'call-1', title: 'Bash: sleep 1', input: { command: 'sleep 1' }, output: '', permission: true }]);
  assert.deepEqual((await made.report()).permissions, [{ id: 1, outcome: { outcome: 'selected', optionId: 'allow' } }]);
});

// ---- Ending the process and making sure it is gone

test('结束：ending the agent ends the process with the child it started, children first, and returns the process numbers once they are gone', async (t) => {
  const made = fake(t, { env: { FAKE_CHILD: 'sleep' } });
  const agent = await start(t, made);
  const { children } = await made.report((report) => report.children.length === 1);
  assert.equal(children.length, 1);
  assert.equal(alive(children[0]), true);
  const pids = await agent.end();
  assert.equal(pids[0], agent.pid);
  assert.ok(pids.includes(children[0]));
  assert.deepEqual([alive(agent.pid), alive(children[0])], [false, false]);
  // Asking again ends nothing more.
  assert.deepEqual(await agent.end(), pids);
});

test('结束：a process that is stuck — it answers nothing and does not end when its input closes — is ended with what it started, and the turn that waited ends', async (t) => {
  // FAKE_LINGER keeps the process alive when its standard input closes, as the real command line stays for many seconds.
  const made = fake(t, { turns: [{ hang: true }], env: { FAKE_LINGER: '1', FAKE_CHILD: 'sh' } });
  const { agent, sessionId } = await ready(t, made);
  const turn = agent.prompt(sessionId, 'go', { turnTimeoutMs: 20000, noProgressTimeoutMs: 20000 });
  await sleep(300);
  const { children, turns } = await made.report((report) => report.children.length === 1 && report.turns.length === 1);
  assert.equal(turns[0].hanging, true);
  assert.equal(alive(agent.pid), true);
  const pids = await agent.end();
  // The process, the shell it started and the process the shell started: three.
  assert.ok(pids.includes(children[0]));
  assert.ok(pids.length >= 3, `process numbers: ${pids.join(', ')}`);
  assert.deepEqual(pids.filter(alive), []);
  await assert.rejects(turn, (error) => error.code === 'E_ENDED');
});

test('结束：a process the command line starts at the last moment — as it is asked to end — is ended with the group of the process', async (t) => {
  const made = fake(t, { env: { FAKE_CHILD_ON_EXIT: '1' } });
  const agent = await start(t, made);
  // The process is up and runs its script, so that it is asked to end once it can start one more.
  await made.report();
  const pids = await agent.end();
  const { children } = await made.report((report) => report.children.length === 1);
  assert.equal(children.length, 1);
  assert.ok(pids.includes(children[0]), `process numbers: ${pids.join(', ')}`);
  assert.equal(alive(children[0]), false);
  // Nothing runs in the group of the process any more.
  const groups = execFileSync('ps', ['-axo', 'pid=,pgid='], { encoding: 'utf8' });
  const left = groups.split('\n').filter((line) => line.trim().endsWith(` ${agent.pid}`));
  assert.deepEqual(left, []);
});

// ---- The check of the command line when the board starts

test('检查：a command line that ends with the code 0 on --version is there, with its version', async () => {
  const result = await checkAgent({ command: process.execPath, args: [FAKE] });
  assert.deepEqual(result, { available: true, version: 'fake-agent 0.0.1', reason: null, detail: null });
});

test('检查：a command line that is not there, or that fails on --version, is not there, with what it said', async () => {
  const missing = await checkAgent({ command: join(tmpdir(), 'no-such-agent-command') });
  assert.deepEqual(missing, { available: false, version: null, reason: 'command', detail: 'the agent command line "' + join(tmpdir(), 'no-such-agent-command') + '" was not found' });
  process.env.FAKE_VERSION_EXIT = '1';
  try {
    const failing = await checkAgent({ command: process.execPath, args: [FAKE] });
    assert.equal(failing.available, false);
    assert.match(failing.detail, /ended with 1/);
  } finally {
    delete process.env.FAKE_VERSION_EXIT;
  }
});
