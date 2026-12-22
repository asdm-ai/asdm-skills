// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The agent command line as a process of the board: starting it with its arguments and a clean environment, the handshake, one turn of a conversation with its timeouts and its cancellation, ending the tree of processes and making sure it is gone, and the check of the command line when the board starts.
import { execFile, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { AGENT_DEFAULTS } from './workspace.mjs';

/** Why a turn ended as far as the board decides it; the other reasons are the ones of the protocol, `end_turn` and `cancelled`. */
export const STOP_REASON = Object.freeze({ END: 'end_turn', CANCELLED: 'cancelled', TIMEOUT: 'timeout' });

/** Which timeout of the board ended a turn: nothing came that counts as progress for a while, or the turn as a whole took too long. */
export const TIMEOUT = Object.freeze({ NO_PROGRESS: 'no-progress', TURN: 'turn' });

/** How long the handshake may take before the process is ended. */
export const HANDSHAKE_TIMEOUT_MS = 30000;

/**
 * The updates of the agent that count as progress. The command line sends
 * notifications of its own while a turn runs — `available_commands_update`,
 * for one — that say nothing about the turn; they do not keep it alive. While
 * a command runs the command line sends nothing at all for many seconds, so
 * the timeout without progress runs from the last update that counted.
 */
const PROGRESS_UPDATES = new Set(['agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update', 'session_info_update']);

/** How much of the output of a command is kept at the end of the turn. */
const OUTPUT_TAIL = 2000;

/** How long the output of the command line is that an error quotes at most. */
const ERROR_TAIL = 500;

/** The variables of the environment that belong to an agent the IDE started itself: the process the board starts must not see them, or it takes itself for a part of the IDE. */
const IDE_VARIABLES = new Set(['CODEBUDDY_IDE_SESSION', 'CODEBUDDY_NODE_BIN', 'CODEBUDDY_NODE_RUN_AS_NODE', 'CODEBUDDY_CLI_CAPABILITIES']);
const IDE_PREFIX = 'AGENT_HARNESS_';
/** The variables of the environment that name a session or who brings a change about: those of the session of the IDE the board itself may run in, which an agent the board starts must not record; the board states the session of an execution itself with `sessionId`. */
const SESSION_VARIABLES = new Set(['CODEBUDDY_SESSION_ID', 'ASDM_ACTOR', 'ASDM_SOURCE']);

/** An error of the agent command line; `code` names the kind — `E_SETTINGS` when the settings do not state a command line, `ENOENT` when the command was not found, `E_HANDSHAKE` when it did not answer the handshake, `E_ENDED` when something was asked of a process that ended, `E_AGENT_END` when a process could not be ended. */
export class AgentError extends Error {
  constructor(message, { code = 'E_AGENT', ...details } = {}) {
    super(message);
    this.name = 'AgentError';
    this.code = code;
    Object.assign(this, details);
  }
}

/**
 * The environment for the agent command line: the one of the board without
 * the variables that belong to an agent of the IDE and without those that
 * name a session. With `sessionId` — for an agent that executes — the three
 * variables are stated through which every command the agent runs itself
 * records the session of the board: the identifier of the session, the agent
 * as the actor and the page as the source.
 */
export function agentEnvironment(env = process.env, { sessionId = null } = {}) {
  const clean = {};
  for (const [name, value] of Object.entries(env)) {
    if (IDE_VARIABLES.has(name) || name.startsWith(IDE_PREFIX) || SESSION_VARIABLES.has(name)) continue;
    clean[name] = value;
  }
  if (sessionId !== null) Object.assign(clean, { CODEBUDDY_SESSION_ID: sessionId, ASDM_ACTOR: 'agent', ASDM_SOURCE: 'ui-agent' });
  return clean;
}

/**
 * The arguments the agent command line is started with: the ones the settings
 * state, then the ones the board adds. Every agent runs with the permissions
 * bypassed; an agent that only reads — one that evaluates a status or drafts a
 * proposal — gets only the tools that read and find documents; a session is
 * kept on the disk only when its usage is to be read.
 */
export function agentArgs(settings, { readOnly = false, keepSession = false } = {}) {
  if (!Array.isArray(settings.args) || settings.args.some((arg) => typeof arg !== 'string')) throw new AgentError('the arguments of the agent command line are an array of strings', { code: 'E_SETTINGS' });
  const args = [...settings.args, '--acp', '--permission-mode', 'bypassPermissions'];
  if (typeof settings.model === 'string' && settings.model !== '') args.push('--model', settings.model);
  if (readOnly) args.push('--tools', 'Read,Glob,Grep');
  if (!keepSession) args.push('--no-session-persistence');
  return args;
}

/** The last lines of what the command line wrote to its error output. */
function tailOf(text) {
  const trimmed = (text ?? '').trim();
  return trimmed.length > ERROR_TAIL ? `…${trimmed.slice(-ERROR_TAIL)}` : trimmed;
}

/** The tools that only read — a document, or a search for one — named as the command line names them; a command line that states no kind of a tool is asked by name. */
const READING_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead']);

/** Whether a tool call only reads — one that reads a document or searches for one: it changes nothing and is not a step of the work. `kind` decides when the command line states one; otherwise the name of the tool does. */
export const isReading = (kind, title = null) => kind === 'read' || kind === 'search' || ((kind === null || kind === 'other') && READING_TOOLS.has(String(title).split(/[ (:]/)[0]));

/**
 * What a notification of the command line says about the progress of a turn,
 * for a caller that follows the turn while it runs — the board shows what an
 * agent that executes does as it does it: a tool call that started — with
 * its identifier, its title, its kind and its input —, an update of a tool
 * call — its status and the output it produced so far — or a phase of the
 * agent; `null` for every other message. The keys the command line keeps for
 * itself are looked for as `Turn.receive` looks for them.
 */
export function noticeOf(message) {
  const { update } = message?.params ?? {};
  if (message?.method !== 'session/update' || update === null || typeof update !== 'object') return null;
  const meta = ownKeys(message, update);
  if (update.sessionUpdate === 'tool_call') {
    // The command line announces a tool call first — its name alone, with no kind and no input —, and states the call in full once the arguments streamed in: the title, the kind, the input, and `complete`.
    return { type: 'tool_call', toolCall: { toolCallId: update.toolCallId, title: update.title ?? null, kind: update.kind ?? null, status: update.status ?? null, input: update.rawInput ?? null, name: meta['codebuddy.ai/toolName'] ?? null, complete: meta['codebuddy.ai/toolArgumentsComplete'] === true } };
  }
  if (update.sessionUpdate === 'tool_call_update') {
    // While the arguments stream in, the content of an update is a piece of the arguments, not what the tool produced; the output comes with the update that ends the call — as text content, or as the raw response the command line keeps for itself (the standard output and the exit code of a command, for example).
    const ended = update.status === 'completed' || update.status === 'failed';
    let output = '';
    for (const content of update.content ?? []) if (content?.content?.type === 'text') output += content.content.text ?? '';
    return { type: 'tool_call_update', toolCallId: update.toolCallId, status: update.status ?? null, input: update.rawInput ?? null, output: ended ? output : '', response: ended ? (meta['codebuddy.ai/rawResponse'] ?? null) : null };
  }
  if (update.sessionUpdate === 'session_info_update') {
    const phase = meta['codebuddy.ai/agentPhase']?.phase;
    return phase === undefined ? null : { type: 'phase', phase };
  }
  return null;
}

/**
 * The keys the command line keeps for itself — the model of the turn, its
 * phase, the name of a tool — as they came in a message: in the `_meta` of
 * the message, of its parameters and of the parts named. The command line
 * states them in the `_meta` of the update; the protocol allows them anywhere.
 */
function ownKeys(message, ...parts) {
  return { ...(message?._meta ?? {}), ...(message?.params?._meta ?? {}), ...Object.assign({}, ...parts.map((part) => part?._meta ?? {})) };
}

/** What a command line that did not run says, for an error of the board: whether it was not found, did not answer in time, or ended with a code — with what it wrote. */
function commandFailure({ code, killed, stderr }, command) {
  if (code === 'ENOENT') return `the agent command line "${command}" was not found`;
  if (killed) return `the agent command line "${command}" did not answer in time and was ended`;
  const said = tailOf(stderr);
  return said === '' ? `the agent command line "${command}" ended with ${code}` : `the agent command line "${command}" ended with ${code}: ${said}`;
}

/** Runs a command and returns what it wrote; a command that does not answer in time is ended. */
function runCommand(command, args, { cwd, env, timeoutMs }) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd, env, timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(Object.assign(error, { stderr }));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

/** A promise that rejects after `ms` when `promise` did not settle before; the clock stops when the wait ended another way. */
function withTimeout(promise, ms, message) {
  let clock;
  const guard = new Promise((resolve, reject) => {
    clock = setTimeout(() => reject(new AgentError(message, { code: 'E_HANDSHAKE' })), ms);
    clock.unref?.();
  });
  return Promise.race([promise, guard]).finally(() => clearTimeout(clock));
}

/** Whether a process still exists; one the user may not signal exists as well. */
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

/** Ends a process with a signal; one that is gone already is left alone. */
function signal(pid, name) {
  try {
    process.kill(pid, name);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

/** Ends every process of the group a process leads; a group that is gone already is left alone. */
function signalGroup(pid, name) {
  try {
    process.kill(-pid, name);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Waits until none of the processes is alive any more, or until `ms` ran out; returns the ones that are still alive. */
async function goneOrOutlive(pids, ms) {
  const until = Date.now() + ms;
  let alive = pids.filter(isAlive);
  while (alive.length > 0 && Date.now() < until) {
    await sleep(25);
    alive = alive.filter(isAlive);
  }
  return alive;
}

/**
 * The processes the agent command line started, from one look at every
 * process: the ones below it in the tree of processes — the deepest first,
 * so that no process is left without its parent before it is ended itself —
 * and the ones that run in its group without being below it. When the list
 * cannot be read, the process is still ended on its own.
 */
async function processesAround(pid) {
  let rows;
  try {
    ({ stdout: rows } = await runCommand('ps', ['-axo', 'pid=,ppid=,pgid='], { cwd: '/', env: agentEnvironment(), timeoutMs: 5000 }));
  } catch {
    return { below: [], group: [] };
  }
  const parents = new Map();
  const group = [];
  for (const line of rows.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)$/);
    if (match === null) continue;
    const [process, parent, processGroup] = match.slice(1).map(Number);
    if (process !== pid && processGroup === pid) group.push(process);
    parents.set(process, parent);
  }
  const below = [];
  const walk = (parent) => {
    for (const [process, of] of parents) {
      if (of !== parent || process === pid) continue;
      walk(process);
      below.push(process);
    }
  };
  walk(pid);
  return { below, group: group.filter((process) => !below.includes(process)) };
}

/**
 * Ends the agent command line and every process it started: the processes
 * below it first, then the process itself, each asked to end and ended for
 * certain when it does not within a second — a process that is stuck ignores
 * the request. Closing the standard input is not the way: the command line
 * takes 12 to 40 seconds to end after that, or does not end. A process the
 * command line starts at the last moment is not in the first look at the
 * tree; it runs in the group of the process still, so the group is ended
 * as well. Waits until every process number it found is gone and returns
 * them, the process itself first; a process that stays is an error that
 * names the numbers.
 */
export async function endProcessTree(pid, { termWaitMs = 1000, killWaitMs = 2000 } = {}) {
  const first = await processesAround(pid);
  const reported = new Set([pid, ...first.below, ...first.group]);
  // The processes below first — the deepest first —, then the process itself.
  for (const process of [...first.below, ...first.group, pid]) signal(process, 'SIGTERM');
  let alive = await goneOrOutlive([...reported], termWaitMs);
  // A second look: what ignored the request is still there, and so is a process the command line started at the last moment — it runs in the group of the process still.
  const later = await processesAround(pid);
  for (const process of later.below) reported.add(process);
  for (const process of later.group) reported.add(process);
  alive = [...new Set([...alive, ...later.below, ...later.group])].filter(isAlive);
  if (alive.length > 0) {
    signalGroup(pid, 'SIGKILL');
    for (const process of alive) signal(process, 'SIGKILL');
    alive = await goneOrOutlive(alive, killWaitMs);
  }
  if (alive.length > 0) throw new AgentError(`the agent process ${pid} could not be ended: ${alive.join(', ')} still run`, { code: 'E_AGENT_END', pids: [...reported], remaining: alive });
  return [...reported];
}

/**
 * The connection to one agent command line: JSON-RPC over the standard
 * input and output of the process, one message per line. A request waits for
 * the answer with its identifier; a request of the agent — for permission,
 * for one — is handed to `onRequest`; a notification to `onNotification`.
 * When the process ends, the requests that wait are rejected with what the
 * command line said.
 */
class Connection {
  constructor(child) {
    this.child = child;
    this.pending = new Map();
    this.nextId = 1;
    this.stderr = '';
    this.onRequest = null;
    this.onNotification = null;
    this.lines = createInterface({ input: child.stdout });
    this.lines.on('line', (line) => this.receive(line));
    child.stderr.on('data', (chunk) => {
      this.stderr = `${this.stderr}${chunk}`.slice(-ERROR_TAIL * 2);
    });
    // A write to a process that ended fails on its own; the requests that wait are rejected when the process ends.
    child.stdin.on('error', () => {});
    child.on('exit', (code, signal) => this.fail(new AgentError(commandFailure({ code: code ?? signal, stderr: this.stderr }, child.spawnfile), { code: 'E_ENDED' })));
    child.on('error', (error) => this.fail(new AgentError(error.message, { code: 'E_ENDED' })));
  }

  receive(line) {
    if (line.trim() === '') return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.method !== undefined && message.id !== undefined) {
      this.answer(message);
      return;
    }
    if (message.method !== undefined) {
      this.onNotification?.(message);
      return;
    }
    const waiting = this.pending.get(message.id);
    if (waiting === undefined) return;
    this.pending.delete(message.id);
    if (message.error !== undefined) waiting.reject(new AgentError(`${waiting.method} failed: ${message.error.message ?? 'error'}`, { code: 'E_AGENT', data: message.error.data }));
    else waiting.resolve(message.result);
  }

  /** Answers a request the agent sent with what `onRequest` returns, or with an error when it throws. */
  answer(message) {
    const reply = (response) => this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, ...response })}\n`);
    try {
      reply({ result: this.onRequest?.(message) });
    } catch (error) {
      reply({ error: { code: -32601, message: error.message } });
    }
  }

  request(method, params) {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return Promise.reject(new AgentError(`the agent process has ended, so ${method} was not sent`, { code: 'E_ENDED' }));
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, resolve, reject });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  notify(method, params) {
    if (this.child.exitCode !== null || this.child.signalCode !== null || this.child.stdin.destroyed) return;
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  fail(error) {
    for (const waiting of this.pending.values()) waiting.reject(error);
    this.pending.clear();
  }

  close() {
    this.lines.close();
    this.child.stdin.destroy();
    this.child.stdout.destroy();
    this.child.stderr.destroy();
  }
}

/** One turn of a conversation: what the agent said and did while the turn ran, collected from its notifications. */
class Turn {
  constructor(sessionId) {
    this.sessionId = sessionId;
    this.text = '';
    this.toolCalls = new Map();
    this.commands = new Map();
    this.phases = [];
    this.model = null;
    this.startedAt = Date.now();
    this.endedAt = null;
    this.lastProgressAt = this.startedAt;
    this.lastPhase = null;
    /** Called whenever the turn made progress, so that the timeout without progress starts again. */
    this.onProgress = null;
  }

  /** How long ago the last update that counted as progress came. */
  get sinceLastProgressMs() {
    return Date.now() - this.lastProgressAt;
  }

  /**
   * A notification of the turn as it came from the command line. The keys
   * the command line keeps for itself — the model of the turn, its phase —
   * are looked for in the `_meta` of the update, of the parameters and of
   * the message: the command line states them in the update, the protocol
   * allows them anywhere.
   */
  receive(message) {
    const { update } = message?.params ?? {};
    const meta = ownKeys(message, update);
    const model = {
      requestModelId: meta['codebuddy.ai/requestModelId'] ?? null,
      requestModelName: meta['codebuddy.ai/requestModelName'] ?? null,
      responseModelId: meta['codebuddy.ai/responseModelId'] ?? null,
    };
    if (model.requestModelId !== null || model.responseModelId !== null) this.model = model;
    const type = update?.sessionUpdate;
    if (!PROGRESS_UPDATES.has(type)) return;
    this.lastProgressAt = Date.now();
    this.onProgress?.();
    if (type === 'agent_message_chunk') {
      if (update.content?.type === 'text') this.text += update.content.text ?? '';
      return;
    }
    if (type === 'tool_call') {
      const call = { toolCallId: update.toolCallId, title: update.title ?? null, kind: update.kind ?? null, status: update.status ?? null, input: update.rawInput ?? null };
      this.toolCalls.set(update.toolCallId, call);
      // A command is a tool call that executes; its output comes with the updates of the call.
      if (call.kind === 'execute') this.commands.set(update.toolCallId, { toolCallId: update.toolCallId, title: call.title, input: call.input, output: '', permission: false });
      return;
    }
    if (type === 'tool_call_update') {
      const call = this.toolCalls.get(update.toolCallId);
      if (call !== undefined && update.status !== undefined) call.status = update.status;
      const command = this.commands.get(update.toolCallId);
      // What a tool produced comes with the update that ends its call; the content of an update before that is a piece of its arguments.
      if (command !== undefined && (update.status === 'completed' || update.status === 'failed')) {
        for (const content of update.content ?? []) {
          if (content?.content?.type === 'text') command.output += content.content.text ?? '';
        }
      }
      return;
    }
    if (type === 'session_info_update') {
      const phase = meta['codebuddy.ai/agentPhase']?.phase;
      if (phase !== undefined && phase !== this.lastPhase) {
        this.lastPhase = phase;
        this.phases.push({ phase, at: new Date(this.lastProgressAt).toISOString() });
      }
    }
  }

  /**
   * A request of permission the agent sent is a command of the turn as well:
   * under bypassed permissions the command line still asks before a command
   * of high risk. The request carries no title — it stands in the tool call of
   * the same identifier that came before, or else in the name of the tool,
   * which the command line states in the `_meta` of the request.
   * Returns the answer that allows the command this one time.
   */
  permission(message) {
    const { toolCall, options } = message?.params ?? {};
    const call = this.toolCalls.get(toolCall.toolCallId);
    const title = call?.title ?? ownKeys(message, toolCall)['codebuddy.ai/toolName'] ?? 'unknown tool';
    const entry = this.commands.get(toolCall.toolCallId) ?? { toolCallId: toolCall.toolCallId, title, input: toolCall.rawInput ?? null, output: '', permission: false };
    entry.permission = true;
    this.commands.set(toolCall.toolCallId, entry);
    const option = options?.find((item) => item.optionId === 'allow')?.optionId;
    if (option === undefined) throw new AgentError(`the request of permission for ${title} has no option that allows it`);
    return { outcome: { outcome: 'selected', optionId: option } };
  }

  /** The result of the turn: why it ended, what was said and done, and the identifiers the usage of the turn is read by. The times run to the moment the turn ended — the answer or the timeout —, not to the end of the process. */
  result(response, { timeout = null } = {}) {
    const endedAt = this.endedAt ?? Date.now();
    return {
      stopReason: timeout === null ? (response?.stopReason ?? null) : STOP_REASON.TIMEOUT,
      timeout,
      text: this.text,
      toolCalls: [...this.toolCalls.values()],
      commands: [...this.commands.values()].map((command) => ({ ...command, output: command.output.length > OUTPUT_TAIL ? command.output.slice(-OUTPUT_TAIL) : command.output })),
      phases: this.phases,
      model: this.model,
      requestId: response?._meta?.['codebuddy.ai/conversationRequestId'] ?? null,
      durationMs: endedAt - this.startedAt,
      sinceLastProgressMs: endedAt - this.lastProgressAt,
    };
  }
}

/**
 * Starts the agent command line in the directory `cwd` — its real path —
 * with the settings of the workspace, and returns the process as the board
 * talks to it: the handshake is `initialize()`, a conversation starts with
 * `newSession()`, a turn is asked with `prompt()`, and `end()` ends the
 * process with everything it started. A command that does not exist is an
 * error that says so. `handshakeTimeoutMs` is how long the handshake may
 * take; the board takes the default of half a minute. `onUpdate` is told
 * of every notification the command line sends, as it came — for a caller
 * that looks at what the command line sends. `sessionId` names the session
 * of the board an agent that executes belongs to: the process gets it in its
 * environment, so that the commands it runs itself record the session.
 */
export async function startAgent({ cwd, settings, readOnly = false, keepSession = false, sessionId = null, handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS, env = process.env, onUpdate = null } = {}) {
  const merged = { ...AGENT_DEFAULTS, ...settings };
  if (typeof merged.command !== 'string' || merged.command === '') throw new AgentError('the agent command line is named by the setting "command"', { code: 'E_SETTINGS' });
  let dir;
  try {
    dir = realpathSync(cwd);
  } catch {
    throw new AgentError(`the directory of the agent command line does not exist: ${cwd}`, { code: 'ENOENT' });
  }
  const args = agentArgs(merged, { readOnly, keepSession });
  const command = merged.command;
  // The process leads a group of its own, so that everything it starts can be ended as a group.
  const child = spawn(command, args, { cwd: dir, env: agentEnvironment(env, { sessionId }), stdio: ['pipe', 'pipe', 'pipe'], detached: true });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', () => reject(new AgentError(`the agent command line "${command}" was not found`, { code: 'ENOENT' })));
  });
  const connection = new Connection(child);
  let active = null;
  let queue = Promise.resolve();
  let ending = null;
  connection.onRequest = (message) => {
    if (message.method !== 'session/request_permission') throw new AgentError(`the agent asked for ${message.method}, which the board does not answer`);
    // Under bypassed permissions the command line still asks before a command of high risk: the board allows it and keeps the command in the record of the turn.
    return active === null ? { outcome: { outcome: 'selected', optionId: 'allow' } } : active.permission(message);
  };
  connection.onNotification = (message) => {
    // Every update is told as it came, for a caller that looks at what the command line sends.
    onUpdate?.(message);
    const params = message.params;
    if (message.method !== 'session/update' || active === null || (params?.sessionId !== undefined && params.sessionId !== active.sessionId)) return;
    active.receive(message);
  };
  const agent = {
    pid: child.pid,
    command,
    args,
    cwd: dir,
    settings: merged,
    /** The handshake: the protocol version and the capabilities of the agent. A command line that ends before it answers is reported with what it said — the sign that nobody is logged in, for one —; one that does not answer in time is ended. */
    async initialize() {
      const seconds = Math.round(handshakeTimeoutMs / 100) / 10;
      try {
        return await withTimeout(connection.request('initialize', { protocolVersion: 1, clientCapabilities: {} }), handshakeTimeoutMs, `the agent command line "${command}" did not answer the handshake within ${seconds} seconds`);
      } catch (error) {
        await agent.end().catch(() => {});
        if (error.code === 'E_HANDSHAKE') throw error;
        const said = tailOf(connection.stderr);
        throw new AgentError(said === '' ? error.message : `${error.message}: ${said}`, { code: 'E_HANDSHAKE', cause: error });
      }
    },
    /** A new conversation in the directory of the process; a process carries one conversation at a time. */
    newSession() {
      return connection.request('session/new', { cwd: dir, mcpServers: [] });
    },
    /**
     * Asks one turn of a conversation. A turn is sent only after the answer
     * of the one before came back — a process answers one turn at a time and
     * loses its way when two are asked at once —, so a turn that is asked
     * meanwhile waits. Two timeouts run from the start of the turn: one
     * without anything that counts as progress, one for the turn as a whole.
     * When one runs out, the turn is cancelled and the process is ended; the
     * turn is not asked again on that process. The result states why the turn
     * ended, what was said and done, and the identifiers of the turn.
     */
    prompt(sessionId, text, { turnTimeoutMs = merged.turnTimeoutMs, noProgressTimeoutMs = merged.noProgressTimeoutMs } = {}) {
      const run = () => ask(sessionId, text, { turnTimeoutMs, noProgressTimeoutMs });
      const next = queue.then(run, run);
      queue = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
    /** Cancels the turn that runs: a notification that needs no answer; the turn then ends as cancelled. */
    cancel(sessionId) {
      connection.notify('session/cancel', { sessionId });
    },
    /** Ends the process with everything it started and returns the process numbers it ended, once they are gone. Asking twice ends it once. */
    end() {
      ending ??= (async () => {
        active = null;
        const pids = await endProcessTree(child.pid);
        connection.fail(new AgentError('the agent process has ended', { code: 'E_ENDED' }));
        connection.close();
        return pids;
      })();
      return ending;
    },
  };

  async function ask(sessionId, text, { turnTimeoutMs, noProgressTimeoutMs }) {
    if (ending !== null) throw new AgentError('the agent process has ended, so the turn was not asked', { code: 'E_ENDED' });
    const turn = new Turn(sessionId);
    active = turn;
    let timedOut = null;
    try {
      return await new Promise((resolve, reject) => {
        let done = false;
        const timers = new Set();
        /** Arms a timeout of the board and keeps its clock, so that every clock stops when the turn ended. */
        const arm = (ms, runOut) => {
          const clock = setTimeout(runOut, Math.max(0, ms));
          clock.unref?.();
          timers.add(clock);
          return clock;
        };
        const disarm = (clock) => {
          clearTimeout(clock);
          timers.delete(clock);
        };
        const finish = (work) => {
          if (done) return;
          done = true;
          if (turn.endedAt === null) turn.endedAt = Date.now();
          for (const clock of timers) clearTimeout(clock);
          timers.clear();
          work();
        };
        const runOut = (timeout) => {
          turn.endedAt = Date.now();
          timedOut = timeout;
          connection.notify('session/cancel', { sessionId });
          // The process is ended — it may be stuck — and the turn is not asked again on it.
          agent
            .end()
            .catch(() => {})
            .finally(() => finish(() => resolve(turn.result(null, { timeout }))));
        };
        // The timeout without progress starts again whenever the turn makes progress; the one of the turn runs from its start.
        let progress = arm(noProgressTimeoutMs, () => runOut(TIMEOUT.NO_PROGRESS));
        arm(turnTimeoutMs, () => runOut(TIMEOUT.TURN));
        turn.onProgress = () => {
          if (done || timedOut !== null) return;
          disarm(progress);
          progress = arm(noProgressTimeoutMs - turn.sinceLastProgressMs, () => runOut(TIMEOUT.NO_PROGRESS));
        };
        connection.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] }).then(
          (response) => {
            // The answer that comes after a timeout ran out — the command line answers the cancellation — does not change why the turn ended: the timeout ends it.
            if (timedOut !== null) return;
            finish(() => resolve(turn.result(response)));
          },
          (error) => {
            // A turn that ran out ends by its timeout, not by the end of the process that follows.
            if (timedOut !== null) return;
            finish(() => reject(error));
          },
        );
      });
    } finally {
      if (active === turn) active = null;
    }
  }

  return agent;
}

/**
 * The state of the agent command line for the interface after its first
 * handshake failed: it is not available, perhaps because nobody is logged in
 * — the command line has no way to tell —, and the error is stated as the
 * command line stated it.
 */
export function unavailableByHandshake(error) {
  return { available: false, version: null, reason: 'handshake', detail: error?.message ?? String(error) };
}

/**
 * Checks the agent command line when the board starts: `--version` ending
 * with the code 0 means it is there. Whether anybody is logged in cannot be
 * asked — the command line has no command for it —; the first handshake
 * reports it, with the error of the command line as it stated it
 * (`unavailableByHandshake`).
 */
export async function checkAgent(settings, { cwd = process.cwd(), timeoutMs = 10000 } = {}) {
  const merged = { ...AGENT_DEFAULTS, ...settings };
  if (typeof merged.command !== 'string' || merged.command === '' || !Array.isArray(merged.args)) return { available: false, version: null, reason: 'command', detail: 'the agent command line is not named in the settings' };
  try {
    const { stdout } = await runCommand(merged.command, [...merged.args, '--version'], { cwd, env: agentEnvironment(), timeoutMs });
    return { available: true, version: stdout.trim().split('\n')[0] || null, reason: null, detail: null };
  } catch (error) {
    return { available: false, version: null, reason: 'command', detail: commandFailure(error, merged.command) };
  }
}
