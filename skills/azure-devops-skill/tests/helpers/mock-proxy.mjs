// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Local proxies for tests: an HTTP proxy (CONNECT and forwarded requests)
// and a SOCKS5 proxy (RFC 1928), both relaying to the real target.
import { createServer, request as httpRequest } from 'node:http';
import { connect as netConnect, createServer as createNetServer } from 'node:net';

/**
 * Starts a mock HTTP proxy. It records every CONNECT request and tunnels the
 * connection; plain-HTTP requests are forwarded. With `credentials` set to
 * "user:password" it answers 407 unless the matching Proxy-Authorization is sent.
 * `preamble` is sent in the same segment as the CONNECT response, the way bytes
 * that follow a handshake would arrive.
 * Resolves with { url, tunnels, forwarded, close }.
 */
export async function startHttpProxy({ credentials, preamble = '' } = {}) {
  const tunnels = [];
  const forwarded = [];
  const expected = credentials ? `Basic ${Buffer.from(credentials).toString('base64')}` : undefined;
  const server = createServer((request, response) => {
    forwarded.push({ method: request.method, url: request.url, authorization: request.headers['proxy-authorization'] });
    if (expected && request.headers['proxy-authorization'] !== expected) {
      response.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="mock"' });
      response.end();
      return;
    }
    const target = new URL(request.url);
    const upstream = httpRequest(
      { hostname: target.hostname, port: target.port, path: target.pathname + target.search, method: request.method, headers: request.headers },
      (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
        upstreamResponse.pipe(response);
      },
    );
    upstream.on('error', () => {
      response.writeHead(502);
      response.end();
    });
    request.pipe(upstream);
  });
  server.on('connect', (request, clientSocket, head) => {
    tunnels.push({ target: request.url, authorization: request.headers['proxy-authorization'] });
    if (expected && request.headers['proxy-authorization'] !== expected) {
      clientSocket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
      return;
    }
    const separator = request.url.lastIndexOf(':');
    const upstreamSocket = netConnect({ host: request.url.slice(0, separator), port: Number(request.url.slice(separator + 1)) }, () => {
      clientSocket.write(`HTTP/1.1 200 Connection Established\r\n\r\n${preamble}`);
      if (head.length > 0) upstreamSocket.write(head);
      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    });
    upstreamSocket.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => upstreamSocket.destroy());
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    tunnels,
    forwarded,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/**
 * Starts a mock SOCKS5 proxy. It records every CONNECT target, optionally
 * requires the username/password credentials `credentials` ("user:password")
 * and relays the data in both directions.
 * Resolves with { url, connections, close }.
 */
export async function startSocks5Proxy({ credentials } = {}) {
  const connections = [];
  const server = createNetServer((client) => {
    const record = { target: null, authenticated: null };
    connections.push(record);
    const state = { stage: 'greeting', buffer: Buffer.alloc(0), upstream: null };
    const openUpstream = (host, port) => {
      const upstream = netConnect({ host, port }, () => {
        client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        if (state.buffer.length > 0) upstream.write(state.buffer);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      state.upstream = upstream;
      upstream.on('error', () => client.destroy());
    };
    client.on('close', () => state.upstream?.destroy());
    client.on('error', () => state.upstream?.destroy());
    client.on('data', (chunk) => {
      state.buffer = Buffer.concat([state.buffer, chunk]);
      for (;;) {
        if (state.stage === 'greeting') {
          if (state.buffer.length < 2 || state.buffer.length < 2 + state.buffer[1]) return;
          const methods = state.buffer.subarray(2, 2 + state.buffer[1]);
          state.buffer = state.buffer.subarray(2 + state.buffer[1]);
          if (!credentials) {
            client.write(Buffer.from([0x05, 0x00]));
            state.stage = 'request';
          } else if (methods.includes(0x02)) {
            client.write(Buffer.from([0x05, 0x02]));
            state.stage = 'credentials';
          } else {
            client.end(Buffer.from([0x05, 0xff]));
            return;
          }
        } else if (state.stage === 'credentials') {
          if (state.buffer.length < 2) return;
          const userLength = state.buffer[1];
          if (state.buffer.length < 2 + userLength + 1) return;
          const passwordLength = state.buffer[2 + userLength];
          if (state.buffer.length < 3 + userLength + passwordLength) return;
          const user = state.buffer.subarray(2, 2 + userLength).toString();
          const password = state.buffer.subarray(3 + userLength, 3 + userLength + passwordLength).toString();
          state.buffer = state.buffer.subarray(3 + userLength + passwordLength);
          const [expectedUser, expectedPassword] = credentials.split(':');
          record.authenticated = user === expectedUser && password === expectedPassword;
          client.write(Buffer.from([0x01, record.authenticated ? 0x00 : 0x01]));
          if (!record.authenticated) {
            client.end();
            return;
          }
          state.stage = 'request';
        } else if (state.stage === 'request') {
          if (state.buffer.length < 5) return;
          let host;
          let offset;
          if (state.buffer[3] === 0x03) {
            const length = state.buffer[4];
            if (state.buffer.length < 5 + length + 2) return;
            host = state.buffer.subarray(5, 5 + length).toString();
            offset = 5 + length;
          } else if (state.buffer[3] === 0x01) {
            if (state.buffer.length < 10) return;
            host = [...state.buffer.subarray(4, 8)].join('.');
            offset = 8;
          } else {
            client.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
            return;
          }
          const port = (state.buffer[offset] << 8) | state.buffer[offset + 1];
          state.buffer = state.buffer.subarray(offset + 2);
          record.target = `${host}:${port}`;
          state.stage = 'stream';
          openUpstream(host, port);
          return;
        } else {
          return;
        }
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `socks5://127.0.0.1:${port}`,
    connections,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
