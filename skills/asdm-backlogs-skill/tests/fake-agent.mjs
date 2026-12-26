// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The fake agent of the tests: a process that speaks ACP over its standard input and output as the real command line does, and answers every turn as its script says. The scripts are in the environment variable FAKE_TURNS — a JSON array with one object per turn: the text of the answer, tool calls, a request of permission, a delay, whether nothing is answered. A tool call may carry `write` — a file and a text, appended with `append` —, which is really written when the call runs, as an agent that executes writes documents. What the process was started with — its arguments, its working directory and a few variables of its environment — is written to the file FAKE_REPORT names, together with what happened afterwards: the permission responses it received and the process numbers of the children it started.
import { spawn } from 'node:child_process';
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

// The variables of the environment the report states: those of an agent of the IDE — which an agent of the board must not see —, a marker of the test, and the three through which the board hands an agent that executes the session its commands are to record.
const ENVIRONMENT_REPORTED = ['CODEBUDDY_IDE_SESSION', 'CODEBUDDY_NODE_BIN', 'CODEBUDDY_NODE_RUN_AS_NODE', 'CODEBUDDY_CLI_CAPABILITIES', 'AGENT_HARNESS_HOST_NODE_EXECUTABLE', 'AGENT_HARNESS_HOST_NODE_RUN_AS_NODE', 'FAKE_MARKER', 'CODEBUDDY_SESSION_ID', 'ASDM_ACTOR', 'ASDM_SOURCE'];

const report = {
  argv: process.argv.slice(2),
  cwd: process.cwd(),
  pid: process.pid,
  env: Object.fromEntries(ENVIRONMENT_REPORTED.map((name) => [name, process.env[name] ?? null])),
  children: [],
  permissions: [],
  turns: [],
};

function save() {
  const file = process.env.FAKE_REPORT;
  if (!file) return;
  // The report is replaced as a whole: a test that reads the file while it is being written would see it empty otherwise, which is what the Linux runners of the continuous integration met.
  // The partial file is named after the process: two agents that write one report at the same time do not take each other's partial file away.
  const partial = `${file}.${process.pid}.partial`;
  writeFileSync(partial, JSON.stringify(report, null, 2));
  renameSync(partial, file);
}

save();

// `--version` answers as the check at the start of the board expects; FAKE_VERSION_EXIT makes it fail.
if (process.argv.includes('--version')) {
  process.stdout.write(`fake-agent 0.0.1${process.env.FAKE_EXTRA_VERSION ? ` ${process.env.FAKE_EXTRA_VERSION}` : ''}\n`);
  process.exit(Number(process.env.FAKE_VERSION_EXIT ?? 0));
}

const turns = JSON.parse(process.env.FAKE_TURNS ?? '[]');
const MODEL = {
  'codebuddy.ai/requestModelId': 'fake-request-model',
  'codebuddy.ai/requestModelName': 'Fake Request Model',
  'codebuddy.ai/responseModelId': 'fake-response-model',
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let nextRequest = 1;
let nextSession = 1;
let nextTurn = 0;
/** The turn that runs: its session, the request to answer, whether it was cancelled and whether it answers at all. */
let current = null;
/** The requests of permission the process sent, by identifier, with what ends their wait. */
const permissions = new Map();

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

// An update as the real command line sends it: its own keys — the model, the phase — in the `_meta` of the update, and a timestamp in the `_meta` of the parameters.
function update(sessionId, update, meta = {}) {
  send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { ...update, _meta: { ...MODEL, ...meta } }, _meta: { timestamp: new Date().toISOString() } } });
}

function phase(sessionId, phase) {
  update(sessionId, { sessionUpdate: 'session_info_update', title: 'fake' }, { 'codebuddy.ai/agentPhase': { phase } });
}

/** Waits `ms`, or less when the turn that runs is cancelled meanwhile. */
function wait(ms, turn) {
  return Promise.race([sleep(ms), new Promise((resolve) => turn.interrupted.push(resolve))]);
}

async function runTurn(id, params) {
  const script = turns[nextTurn] ?? { text: 'OK' };
  nextTurn += 1;
  const sessionId = params.sessionId;
  const record = { startedAt: Date.now(), text: params.prompt.map((part) => part.text ?? '').join('') };
  const turn = { id, sessionId, cancelled: false, hanging: script.hang === true, interrupted: [] };
  current = turn;
  const answer = (stopReason) => {
    // The report states the turn before its answer is sent: a test that reads the report once it saw the answer finds the turn in it.
    record.answeredAt = Date.now();
    record.stopReason = stopReason;
    report.turns.push(record);
    save();
    send({ jsonrpc: '2.0', id, result: { stopReason, _meta: { 'codebuddy.ai/conversationRequestId': `fake-request-${nextTurn}` } } });
  };
  if (turn.hanging) {
    record.hanging = true;
    report.turns.push(record);
    save();
    return;
  }
  const heartbeat = script.heartbeatMs ? setInterval(() => update(sessionId, { sessionUpdate: 'available_commands_update', availableCommands: [] }), script.heartbeatMs) : undefined;
  try {
    if (!script.silent) {
      phase(sessionId, 'model_requesting');
      phase(sessionId, 'model_streaming');
    }
    const text = script.text ?? '';
    const chunks = script.chunks ?? (script.text === undefined ? 0 : 2);
    for (let index = 0; index < chunks && !turn.cancelled; index += 1) {
      await wait(script.chunkDelayMs ?? 0, turn);
      update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: text.slice((text.length * index) / chunks, (text.length * (index + 1)) / chunks) } });
    }
    for (const call of script.toolCalls ?? []) {
      if (turn.cancelled) break;
      update(sessionId, { sessionUpdate: 'tool_call', toolCallId: call.toolCallId, title: call.title, kind: call.kind ?? 'execute', status: 'in_progress', rawInput: call.input ?? {} });
      // A call that writes does what an agent that executes does: the file — named from the directory of the process unless it is absolute — is written as the call runs.
      if (call.write) writeFileSync(call.write.file.startsWith('/') ? call.write.file : join(process.cwd(), call.write.file), call.write.text, { flag: call.write.append === true ? 'a' : 'w' });
      if (call.delayMs) await wait(call.delayMs, turn);
      if (turn.cancelled) break;
      update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: call.toolCallId, status: 'completed', content: [{ type: 'content', content: { type: 'text', text: call.output ?? '' } }] });
    }
    if (script.permission && !turn.cancelled) {
      const request = script.permission;
      // A permission request carries no title: it stands in the tool call of the same identifier that came before, when there was one.
      if (request.title) update(sessionId, { sessionUpdate: 'tool_call', toolCallId: request.toolCallId, title: request.title, kind: request.kind ?? 'execute', status: 'pending', rawInput: request.rawInput ?? {} });
      if (!script.silent) phase(sessionId, 'waiting_for_permission');
      const requestId = nextRequest;
      nextRequest += 1;
      // The report states the request before it is sent, for the same reason as the answer of a turn.
      report.permissions.push({ id: requestId });
      save();
      send({ jsonrpc: '2.0', id: requestId, method: 'session/request_permission', params: { sessionId, toolCall: { toolCallId: request.toolCallId, kind: request.kind ?? 'execute', rawInput: request.rawInput ?? {} }, options: [{ optionId: 'allow_always', name: 'Always' }, { optionId: 'allow', name: 'Allow' }, { optionId: 'reject', name: 'Reject' }], _meta: { 'codebuddy.ai/toolName': request.toolName ?? 'Bash' } } });
      record.permission = await new Promise((resolve) => permissions.set(requestId, resolve));
    }
    if (!script.silent) phase(sessionId, 'model_done');
    if (script.delayMs) await wait(script.delayMs, turn);
    if (!script.silent) phase(sessionId, 'idle');
  } finally {
    clearInterval(heartbeat);
  }
  answer(turn.cancelled ? 'cancelled' : (script.stopReason ?? 'end_turn'));
}

const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
  if (line.trim() === '') return;
  const message = JSON.parse(line);
  if (message.method === 'initialize') {
    if (process.env.FAKE_HANDSHAKE === 'hang') return;
    if (process.env.FAKE_HANDSHAKE === 'exit') {
      process.stderr.write('Not logged in. Run `codebuddy` to sign in.\n');
      process.exit(1);
    }
    send({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: Number(process.env.FAKE_PROTOCOL ?? 1), agentCapabilities: { loadSession: false, promptCapabilities: { image: false, audio: false } }, authMethods: [] } });
    return;
  }
  if (message.method === 'session/new') {
    send({ jsonrpc: '2.0', id: message.id, result: { sessionId: `fake-session-${nextSession++}`, models: [], modes: [] } });
    return;
  }
  if (message.method === 'session/prompt') {
    runTurn(message.id, message.params).catch((error) => send({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: error.message } }));
    return;
  }
  if (message.method === 'session/cancel') {
    // A cancellation is a notification: the turn that runs answers the request with `cancelled`.
    if (current && !current.hanging) {
      current.cancelled = true;
      for (const resolve of current.interrupted) resolve();
    }
    return;
  }
  if (message.id === undefined) return;
  // A response to a request of permission the process sent.
  const waiting = permissions.get(message.id);
  if (waiting) {
    permissions.delete(message.id);
    const entry = report.permissions.find((item) => item.id === message.id);
    if (entry) Object.assign(entry, { outcome: message.result?.outcome ?? null, error: message.error ?? undefined });
    save();
    waiting(message.result?.outcome ?? null);
    return;
  }
  send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } });
});
// The real command line takes 12 to 40 seconds to end after its standard input closes; the fake ends at once so that no test hangs, unless FAKE_LINGER makes it stay.
lines.on('close', () => {
  if (process.env.FAKE_LINGER === '1') return;
  process.exit(0);
});

// A child the process starts, so that ending a tree of processes is checked: `sleep` is one process, `sh` a shell that keeps running while the process it started runs — a grandchild.
if (process.env.FAKE_CHILD) {
  const child = process.env.FAKE_CHILD === 'sh' ? spawn('sh', ['-c', 'sleep 30; :'], { stdio: 'ignore' }) : spawn('sleep', ['30'], { stdio: 'ignore' });
  child.once('spawn', () => {
    report.children.push(child.pid);
    save();
  });
}
// A process started at the last moment: when the process is asked to end, it starts one more before it goes.
if (process.env.FAKE_CHILD_ON_EXIT === '1') {
  process.on('SIGTERM', () => {
    const child = spawn('sleep', ['30'], { stdio: 'ignore' });
    report.children.push(child.pid);
    save();
    process.exit(0);
  });
}
