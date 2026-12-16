// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// A local HTTP server for tests. It records every request and answers from a script.
import { createServer } from 'node:http';

/**
 * Starts a mock server.
 * `handler` is a function ({ method, url, headers, body }, index) that returns
 * { status?, headers?, body?, delayMs? } or undefined for a 404.
 * Resolves with { url, origin, requests, close }.
 */
export async function startMockServer(handler) {
  const requests = [];
  const server = createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let body = text;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        body = text;
      }
      const received = { method: request.method, url: request.url, headers: request.headers, body };
      requests.push(received);
      const reply = handler(received, requests.length - 1) ?? { status: 404 };
      if (reply.close) {
        request.socket.destroy();
        return;
      }
      const status = reply.status ?? 200;
      const payload = typeof reply.body === 'string' || Buffer.isBuffer(reply.body) ? reply.body : JSON.stringify(reply.body ?? {});
      const headers = { 'Content-Type': 'application/json', ...(reply.headers ?? {}) };
      if (!Buffer.isBuffer(payload)) headers['Content-Length'] = Buffer.byteLength(payload);
      const write = () => {
        response.writeHead(status, headers);
        response.end(payload);
      };
      if (reply.delayMs > 0) setTimeout(write, reply.delayMs);
      else write();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: (path = '/') => `http://127.0.0.1:${port}${path}`,
    origin: `http://127.0.0.1:${port}`,
    port,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
