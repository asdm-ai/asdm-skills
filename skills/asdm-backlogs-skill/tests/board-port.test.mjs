// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The port of the board: the one --port names, the one the environment variable ASDM_BOARD_PORT names, the fixed one, what comes of a value that is not a port, and the port that is found and named when the one wanted is taken.
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import test from 'node:test';
import { CommandError, parseOptions } from '../scripts/lib/options.mjs';
import { BOARD_PORT, BOARD_PORT_VARIABLE, board, boardPort, freePortFrom, startBoard } from '../scripts/lib/board/server.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
import { AGENT_OF_TESTS, call, collector, makeWorkspace, NEEDS_SQLITE } from './helpers.mjs';

/** The options of a command line of the board, as the command reads them. */
const optionsOf = (args) => parseOptions(args, ['port'], 'board');

/** What `boardPort` ends with — the usage error of a value that is not a port —, or `undefined` when it returns a port. */
function refusal(options) {
  try {
    boardPort(options);
  } catch (error) {
    return error;
  }
  return undefined;
}

// A value that is not a port, each for another reason: below 1, above 65535, not a number, negative, not whole.
const NOT_PORTS = ['0', '65536', 'abc', '-1', '80.5'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `predicate` holds, for as long as `limit`; a wait that runs out fails the test. */
async function until(predicate, what, limit = 5000) {
  const end = Date.now() + limit;
  while (!predicate()) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

/** A free port: one is listened on for a moment and let go of again. */
async function freePort() {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** The page at `url` as a browser opens it. */
function pageAt(url) {
  return new Promise((resolve, reject) => {
    request(url, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject).end();
  });
}

test('端口：the board takes the port that --port names', { skip: NEEDS_SQLITE }, () => {
  assert.equal(boardPort({ options: optionsOf(['--port', '5282']), env: {} }), 5282);
  // The spaces at the ends of the value are not part of it.
  assert.equal(boardPort({ options: optionsOf(['--port', ' 5282 ']), env: {} }), 5282);
});

test('端口：--port=5282 names the port as well as --port 5282', { skip: NEEDS_SQLITE }, () => {
  assert.equal(boardPort({ options: optionsOf(['--port=5282']), env: {} }), 5282);
});

test('端口：the environment variable ASDM_BOARD_PORT names the port when --port is not given', { skip: NEEDS_SQLITE }, () => {
  assert.equal(boardPort({ options: {}, env: { [BOARD_PORT_VARIABLE]: '5283' } }), 5283);
  // The spaces at the ends of the value are not part of it here either.
  assert.equal(boardPort({ options: {}, env: { [BOARD_PORT_VARIABLE]: ' 5283\t' } }), 5283);
});

test('端口：--port comes before the environment variable when both name a port', { skip: NEEDS_SQLITE }, () => {
  assert.equal(boardPort({ options: optionsOf(['--port', '5282']), env: { [BOARD_PORT_VARIABLE]: '5283' } }), 5282);
});

test('端口：the board listens on the fixed port 5279 when neither --port nor the environment variable names a port', { skip: NEEDS_SQLITE }, () => {
  assert.equal(BOARD_PORT, 5279);
  assert.equal(boardPort({ options: {}, env: {} }), 5279);
  assert.equal(boardPort({ options: {}, env: { ANOTHER_VARIABLE: '5283' } }), 5279);
});

test('端口：the environment variable is as good as not set when nothing but spaces is left of it', { skip: NEEDS_SQLITE }, () => {
  for (const value of ['', '   ', '\t\n ']) {
    assert.equal(boardPort({ options: {}, env: { [BOARD_PORT_VARIABLE]: value } }), 5279, JSON.stringify(value));
  }
});

test('端口：a value of --port that is not a port is a usage error that names the value and the option, in the working language', { skip: NEEDS_SQLITE }, () => {
  for (const value of NOT_PORTS) {
    const error = refusal({ options: optionsOf(['--port', value]), env: {}, lang: 'zh-CN' });
    assert.ok(error instanceof CommandError, value);
    assert.equal(error.exitCode, 2, value);
    assert.equal(error.message, `--port 的值「${value}」不是一个端口：端口是 1 至 65535 的整数。`);
    const english = refusal({ options: optionsOf(['--port', value]), env: {}, lang: 'en-US' });
    assert.equal(english.exitCode, 2, value);
    assert.equal(english.message, `The value of --port, "${value}", is not a port: a port is a whole number from 1 to 65535.`);
  }
});

test('端口：a value of the environment variable that is not a port is a usage error that names the value and the variable, in the working language', { skip: NEEDS_SQLITE }, () => {
  for (const value of NOT_PORTS) {
    const error = refusal({ options: {}, env: { [BOARD_PORT_VARIABLE]: value }, lang: 'zh-CN' });
    assert.ok(error instanceof CommandError, value);
    assert.equal(error.exitCode, 2, value);
    assert.equal(error.message, `环境变量 ASDM_BOARD_PORT 的值「${value}」不是一个端口：端口是 1 至 65535 的整数。`);
    const english = refusal({ options: {}, env: { [BOARD_PORT_VARIABLE]: value }, lang: 'en-US' });
    assert.equal(english.exitCode, 2, value);
    assert.equal(english.message, `The value of the environment variable ASDM_BOARD_PORT, "${value}", is not a port: a port is a whole number from 1 to 65535.`);
  }
});

test('端口：on the command line, --port without a value or with nothing but spaces, given twice, an unknown option and a value that is not a port each end the command with exit code 2 before a board starts', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  t.after(made.remove);
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  const lines = [
    [['--port'], 'asdm-backlogs: asdm-backlogs board: option --port needs a value'],
    [['--port', '   '], 'asdm-backlogs: asdm-backlogs board: option --port needs a value'],
    [['--port', '5282', '--port', '5283'], 'asdm-backlogs: asdm-backlogs board: option --port is given twice'],
    [['--no-such-option'], 'asdm-backlogs: asdm-backlogs board: unknown option: --no-such-option'],
    [['--port', 'abc'], 'asdm-backlogs: --port 的值「abc」不是一个端口：端口是 1 至 65535 的整数。'],
  ];
  for (const [args, line] of lines) {
    const { code, stdout, stderr } = await call(made.root, ['board', ...args]);
    assert.equal(code, 2, args.join(' '));
    assert.equal(stderr.split('\n')[0], line, args.join(' '));
    assert.equal(stdout, '', args.join(' '));
  }
});

test('board 命令：the command starts the board on the port that --port names, prints the address with that port, serves the page there and ends with 0 after a stop signal', { skip: NEEDS_SQLITE }, async (t) => {
  const made = makeWorkspace();
  // A stop signal ends the command once it runs — also when a check before it failed; a signal that no listener waits for does nothing.
  t.after(() => {
    process.emit('SIGTERM');
    made.remove();
  });
  assert.equal((await call(made.root, ['init', '--lang', 'zh-CN'])).code, 0);
  const port = await freePort();
  const out = collector();
  const running = board({ cwd: made.root, args: ['--port', String(port)], stdout: out, env: {}, agentCheck: AGENT_OF_TESTS });
  await until(() => out.text.includes('agent 命令行：可用（test-agent 0）'), 'the command to state the agent command line');
  const lines = out.text.split('\n');
  assert.equal(lines[0], `看板：http://localhost:${port}/`);
  assert.equal(lines[2], `只监听本机（127.0.0.1:${port}）；按 Ctrl+C 停止。`);
  // The page opens at the address the command printed, as a browser opens it.
  const page = await pageAt(`http://localhost:${port}/`);
  assert.equal(page.status, 200);
  assert.match(page.text, /<script type="module" src="\/app.js"><\/script>/);
  process.emit('SIGTERM');
  assert.equal(await running, 0);
});

/** A server that listens on `port` — 0 for a free one — until it is closed; returns the port it took. */
async function holdPort(port) {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  return { port: server.address().port, close: () => new Promise((resolve) => server.close(resolve)) };
}

test('端口：the port found from a given one is a port this machine lets a server listen on', { skip: NEEDS_SQLITE }, async (t) => {
  const start = await freePort();
  // Nothing listens on the port the search starts from, so that is the one found.
  const found = await freePortFrom(start);
  assert.equal(found, start);
  // A server listens on the port that was found: the search let go of it.
  const server = await holdPort(found);
  t.after(server.close);
  assert.equal(server.port, found);
  // Beyond the last port there is none.
  assert.equal(await freePortFrom(65536), null);
});

test('端口：a port that is taken is left out — the next one that is free is found', { skip: NEEDS_SQLITE }, async (t) => {
  const first = await holdPort(0);
  t.after(first.close);
  const found = await freePortFrom(first.port);
  assert.ok(found > first.port);
  // With the port that was found taken as well, the search goes on to the one after it.
  const second = await holdPort(found);
  t.after(second.close);
  assert.ok((await freePortFrom(first.port)) > found);
});

/**
 * The command run for the port another board of the workspace holds: it
 * ends with exit code 1 — no second board starts —, and the message of the
 * working language names the port and the first port after it that is free
 * on this machine, with the command that starts the board on that one.
 */
async function takenIsRefused(t, lang, message) {
  const made = makeWorkspace();
  t.after(() => {
    process.emit('SIGTERM');
    made.remove();
  });
  assert.equal((await call(made.root, ['init', '--lang', lang])).code, 0);
  const other = openWorkspace({ cwd: made.root });
  const holder = await startBoard(other, { port: 0, agentCheck: AGENT_OF_TESTS });
  t.after(async () => {
    await holder.close();
    other.close();
  });
  await assert.rejects(board({ cwd: made.root, args: ['--port', String(holder.port)], stdout: collector(), env: {}, agentCheck: AGENT_OF_TESTS }), (error) => {
    assert.equal(error.exitCode, 1);
    const match = message(holder.port).exec(error.message);
    assert.ok(match, error.message);
    assert.ok(Number(match[1]) > holder.port, error.message);
    return true;
  });
}

test('board 命令：in a workspace in Chinese, a port that is taken ends the command with exit code 1, and the message names the port and the free port after it with the command for it', { skip: NEEDS_SQLITE }, async (t) => {
  await takenIsRefused(t, 'zh-CN', (port) => new RegExp(`^端口 ${port} 已被占用：这个工作区的看板可能已经在运行，先停掉它再启动；本机可用的端口有 (\\d+)，确认后用 asdm-backlogs board --port \\1 启动。$`));
});

test('board 命令：in a workspace in English, a port that is taken ends the command with exit code 1, and the message names the port and the free port after it with the command for it', { skip: NEEDS_SQLITE }, async (t) => {
  await takenIsRefused(t, 'en-US', (port) => new RegExp(`^Port ${port} is taken: the board of this workspace may be running already; stop it before starting it again; port (\\d+) is free on this machine — confirm it and start with asdm-backlogs board --port \\1.$`));
});
