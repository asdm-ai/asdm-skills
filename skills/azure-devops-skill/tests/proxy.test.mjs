// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createServer as createNetServer } from 'node:net';
import { agentFor, openTunnel, parseProxyUrl, shouldBypassProxy } from '../scripts/lib/core/proxy.mjs';
import { send } from '../scripts/lib/core/http.mjs';
import { resolveTarget } from '../scripts/lib/core/target.mjs';
import { fakeTarget } from './helpers/fixtures.mjs';
import { startMockServer } from './helpers/mock-server.mjs';
import { startHttpProxy, startSocks5Proxy } from './helpers/mock-proxy.mjs';

function caught(promise) {
  return promise.then(
    () => undefined,
    (error) => error,
  );
}

async function withSetup(options, run) {
  const server = await startMockServer(() => ({ body: { via: 'mock-server' } }));
  const httpProxy = options.http ? await startHttpProxy(options.http) : null;
  const socksProxy = options.socks ? await startSocks5Proxy(options.socks) : null;
  try {
    await run({ server, httpProxy, socksProxy });
  } finally {
    await server.close();
    if (httpProxy) await httpProxy.close();
    if (socksProxy) await socksProxy.close();
  }
}

test('a proxy URL is parsed into protocol, host, port and credentials', () => {
  assert.deepEqual(parseProxyUrl('socks5://user:pass@proxy.example.invalid:1080/'), {
    protocol: 'socks5:',
    hostname: 'proxy.example.invalid',
    port: 1080,
    username: 'user',
    password: 'pass',
  });
  assert.equal(parseProxyUrl('http://proxy.example.invalid').port, 80);
  assert.throws(() => parseProxyUrl('ftp://proxy.example.invalid'), /unsupported proxy scheme/);
});

test('an HTTP proxy is asked for a CONNECT tunnel to the target and relays the data', async () => {
  await withSetup({ http: {} }, async ({ server, httpProxy }) => {
    const socket = await openTunnel(parseProxyUrl(httpProxy.url), { host: '127.0.0.1', port: server.port });
    try {
      assert.equal(httpProxy.tunnels[0].target, `127.0.0.1:${server.port}`);
      socket.write(`GET /tunnel HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\nConnection: close\r\n\r\n`);
      const [data] = await once(socket, 'data');
      assert.match(data.toString(), /^HTTP\/1\.1 200/);
      assert.equal(server.requests[0].url, '/tunnel');
    } finally {
      socket.destroy();
    }
  });
});

test('proxy credentials are sent when the HTTP proxy requires them', async () => {
  await withSetup({ http: { credentials: 'proxy-user:proxy-pass' } }, async ({ server, httpProxy }) => {
    const expected = `Basic ${Buffer.from('proxy-user:proxy-pass').toString('base64')}`;
    const host = new URL(httpProxy.url).hostname;
    const port = new URL(httpProxy.url).port;
    const socket = await openTunnel(parseProxyUrl(`http://proxy-user:proxy-pass@${host}:${port}`), { host: '127.0.0.1', port: server.port });
    socket.destroy();
    const recorded = httpProxy.tunnels.at(-1);
    assert.equal(recorded.authorization, expected);
    const error = await caught(openTunnel(parseProxyUrl(`http://proxy-user:wrong@${host}:${port}`), { host: '127.0.0.1', port: server.port }));
    assert.match(error.message, /refused the tunnel/);
  });
});

test('a plain-http request is forwarded through an HTTP proxy as an absolute request', async () => {
  await withSetup({ http: {} }, async ({ server, httpProxy }) => {
    const target = fakeTarget(server, { proxy: httpProxy.url });
    const response = await send(target, { url: server.url('/forwarded') });
    assert.deepEqual(response.body, { via: 'mock-server' });
    assert.equal(httpProxy.forwarded[0].url, server.url('/forwarded'));
    assert.equal(httpProxy.tunnels.length, 0);
  });
});

test('a SOCKS5 proxy connects to the target and relays the request', async () => {
  await withSetup({ socks: {} }, async ({ server, socksProxy }) => {
    const target = fakeTarget(server, { proxy: socksProxy.url });
    const response = await send(target, { url: server.url('/via-socks') });
    assert.deepEqual(response.body, { via: 'mock-server' });
    assert.equal(socksProxy.connections[0].target, `127.0.0.1:${server.port}`);
    assert.equal(server.requests[0].url, '/via-socks');
  });
});

test('SOCKS5 credentials are checked by the proxy', async () => {
  await withSetup({ socks: { credentials: 'socks-user:socks-pass' } }, async ({ server, socksProxy }) => {
    const accepted = fakeTarget(server, { proxy: `${socksProxy.url.replace('://', '://socks-user:socks-pass@')}` });
    await send(accepted, { url: server.url('/ok') });
    assert.equal(socksProxy.connections[0].authenticated, true);
    const rejected = fakeTarget(server, { proxy: `${socksProxy.url.replace('://', '://socks-user:wrong@')}` });
    const error = await caught(send(rejected, { url: server.url('/bad'), maxRetries: 0 }));
    assert.ok(error instanceof Error);
    assert.equal(socksProxy.connections[1].authenticated, false);
  });
});

test('addresses listed in the no-proxy list connect directly', async () => {
  await withSetup({ socks: {}, http: {} }, async ({ server, socksProxy, httpProxy }) => {
    const tunnelled = fakeTarget(server, { proxy: socksProxy.url, noProxy: 'example.invalid, 127.0.0.1' });
    await send(tunnelled, { url: server.url('/direct') });
    assert.equal(socksProxy.connections.length, 0);
    assert.equal(server.requests.length, 1);
    const forwarded = fakeTarget(server, { proxy: httpProxy.url, noProxy: 'example.invalid, 127.0.0.1' });
    await send(forwarded, { url: server.url('/direct-too') });
    assert.equal(httpProxy.forwarded.length, 0);
    assert.equal(server.requests[1].url, '/direct-too');
    assert.equal(shouldBypassProxy('api.example.invalid', '.example.invalid'), true);
    assert.equal(shouldBypassProxy('other.invalid', '.example.invalid'), false);
  });
});

test('the proxy of the target is used in preference to the common proxy', async () => {
  await withSetup({ socks: {}, http: {} }, async ({ server, socksProxy, httpProxy }) => {
    const values = {
      ADO_TARGET: 'server',
      ADO_SERVER_PAT: 'personal-access-token',
      ADO_SERVER_URL: server.origin,
      ADO_PROXY: socksProxy.url,
      ADO_SERVER_PROXY: httpProxy.url,
    };
    const entries = new Map(Object.entries(values).map(([name, value]) => [name, { value, layer: 'environment' }]));
    await send(resolveTarget(entries), { url: server.url('/own-proxy') });
    assert.equal(httpProxy.forwarded[0].url, server.url('/own-proxy'));
    assert.equal(socksProxy.connections.length, 0);
    entries.delete('ADO_SERVER_PROXY');
    await send(resolveTarget(entries), { url: server.url('/common-proxy') });
    assert.equal(socksProxy.connections.length, 1);
    assert.equal(httpProxy.forwarded.length, 1);
  });
});

test('bytes that arrive right after the CONNECT response are handed to the caller', async () => {
  await withSetup({ http: { preamble: 'early bytes' } }, async ({ server, httpProxy }) => {
    const socket = await openTunnel(parseProxyUrl(httpProxy.url), { host: '127.0.0.1', port: server.port });
    try {
      const [first] = await once(socket, 'data');
      assert.equal(first.toString(), 'early bytes');
    } finally {
      socket.destroy();
    }
  });
});

test('a proxy that closes the connection during the handshake fails the tunnel', async () => {
  const closing = createNetServer((socket) => {
    socket.on('error', () => {});
    socket.resume();
    socket.end();
  });
  await new Promise((resolve) => closing.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = closing.address();
    const error = await caught(openTunnel(parseProxyUrl(`socks5://127.0.0.1:${port}`), { host: '127.0.0.1', port: 80 }));
    assert.match(error.message, /closed the connection during the handshake/);
  } finally {
    await new Promise((resolve) => closing.close(resolve));
  }
});

test('without a proxy the connection is direct', async () => {
  await withSetup({}, async ({ server }) => {
    assert.equal(agentFor(fakeTarget(server), server.url('/')), undefined);
  });
});
