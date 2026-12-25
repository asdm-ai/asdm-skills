// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../scripts/lib/core/errors.mjs';
import { authorizationHeader, errorMessage, listAll, send } from '../scripts/lib/core/http.mjs';
import { startMockServer } from './helpers/mock-server.mjs';
import { fakeTarget, SENTINEL } from './helpers/fixtures.mjs';

async function withServer(handler, run) {
  const server = await startMockServer(handler);
  try {
    await run(server, fakeTarget(server));
  } finally {
    await server.close();
  }
}

function caught(promise) {
  return promise.then(
    () => undefined,
    (error) => error,
  );
}

test('the token is sent as basic authentication with an empty user name', async () => {
  assert.equal(authorizationHeader('abc'), `Basic ${Buffer.from(':abc').toString('base64')}`);
  await withServer(() => ({ body: { ok: true } }), async (server, target) => {
    await send(target, { url: server.url('/x') });
    assert.equal(server.requests[0].headers.authorization, authorizationHeader(SENTINEL));
    assert.equal(server.requests[0].headers.host, `127.0.0.1:${server.port}`);
  });
});

test('a JSON response is parsed and its status and headers are returned', async () => {
  await withServer(() => ({ body: { count: 1, value: [7] }, headers: { 'x-test': 'yes' } }), async (server, target) => {
    const response = await send(target, { url: server.url('/items') });
    assert.equal(response.status, 200);
    assert.equal(response.headers['x-test'], 'yes');
    assert.deepEqual(response.body, { count: 1, value: [7] });
  });
});

test('a JSON request body is sent with a JSON content type', async () => {
  await withServer(() => ({ status: 201, body: { created: true } }), async (server, target) => {
    const response = await send(target, { method: 'POST', url: server.url('/items'), body: { name: 'example' } });
    assert.equal(response.status, 201);
    assert.equal(server.requests[0].method, 'POST');
    assert.equal(server.requests[0].headers['content-type'], 'application/json');
    assert.deepEqual(server.requests[0].body, { name: 'example' });
  });
});

test('a request that exceeds its time limit fails without being retried', async () => {
  await withServer(() => ({ delayMs: 300, body: {} }), async (server, target) => {
    const error = await caught(send(target, { url: server.url('/slow'), timeoutMs: 50, maxRetries: 0 }));
    assert.equal(error.exitCode, EXIT_CODES.operationFailed);
    assert.match(error.message, /timed out/);
    assert.equal(server.requests.length, 1);
  });
});

test('a read request is retried when the server fails temporarily', async () => {
  let delays = 0;
  await withServer((_request, index) => (index === 0 ? { status: 503, body: { message: 'busy' } } : { body: { ok: true } }), async (server, target) => {
    const response = await send(target, { url: server.url('/retry'), sleep: async () => { delays += 1; } });
    assert.deepEqual(response.body, { ok: true });
    assert.equal(server.requests.length, 2);
    assert.equal(delays, 1);
  });
});

test('the Retry-After header of a 429 response decides the delay before the retry', async () => {
  const delays = [];
  await withServer((_request, index) => (index === 0 ? { status: 429, headers: { 'retry-after': '0' }, body: {} } : { body: { ok: true } }), async (server, target) => {
    await send(target, { url: server.url('/limited'), retryDelayMs: 9000, sleep: async (ms) => { delays.push(ms); } });
    assert.deepEqual(delays, [0]);
  });
});

test('a write request that fails in the network is not sent again and reports an unknown outcome', async () => {
  await withServer(() => ({ close: true }), async (server, target) => {
    const error = await caught(send(target, { method: 'POST', url: server.url('/write'), body: { a: 1 }, maxRetries: 3 }));
    assert.equal(error.exitCode, EXIT_CODES.outcomeUnknown);
    assert.equal(error.name, 'OutcomeUnknownError');
    assert.equal(server.requests.length, 1);
  });
});

test('a write request that cannot even connect is not reported as an unknown outcome', async () => {
  const server = await startMockServer(() => ({ body: {} }));
  await server.close();
  const error = await caught(send(fakeTarget(server), { method: 'POST', url: server.url('/never'), maxRetries: 0 }));
  assert.equal(error.exitCode, EXIT_CODES.operationFailed);
  assert.notEqual(error.name, 'OutcomeUnknownError');
});

test('list responses are followed across their continuation-token pages', async () => {
  await withServer((request) => {
    const page = new URL(request.url, 'http://x').searchParams.get('continuationToken');
    if (!page) return { headers: { 'x-ms-continuationtoken': 'page-2' }, body: { value: [1, 2] } };
    return { body: { value: [3] } };
  }, async (server, target) => {
    assert.deepEqual(await listAll(target, { url: server.url('/list') }), [1, 2, 3]);
    assert.equal(server.requests.length, 2);
    assert.match(server.requests[1].url, /continuationToken=page-2/);
  });
});

// `$top` in the address is the number wanted in all: a list that answers in pages stops there.
test('a list stops at $top when the first page already holds enough items', async () => {
  await withServer((request) => new URL(request.url, 'http://x').searchParams.has('continuationToken')
    ? { body: { value: [3] } }
    : { headers: { 'x-ms-continuationtoken': 'page-2' }, body: { value: [1, 2] } }, async (server, target) => {
    assert.deepEqual(await listAll(target, { url: server.url('/list?$top=2') }), [1, 2]);
    assert.equal(server.requests.length, 1);
  });
});

test('a list reads on until it holds $top items, and keeps no more', async () => {
  await withServer((request) => {
    const page = new URL(request.url, 'http://x').searchParams.get('continuationToken');
    if (!page) return { headers: { 'x-ms-continuationtoken': 'page-2' }, body: { value: [1, 2] } };
    return { body: { value: [3, 4] } };
  }, async (server, target) => {
    assert.deepEqual(await listAll(target, { url: server.url('/list?$top=3') }), [1, 2, 3]);
    assert.equal(server.requests.length, 2);
  });
});

test('the message of a JSON error is extracted with its type', () => {
  assert.equal(errorMessage(400, { message: 'Something is wrong.', typeName: 'Microsoft.TeamFoundation.Build.WebApi.BuildRequestValidationFailedException' }), 'HTTP 400: Something is wrong. (BuildRequestValidationFailedException)');
});

test('a rejected request without a message of its own is readable', () => {
  // The validation error of a DELETE the API does not accept.
  assert.equal(errorMessage(400, { count: 1, value: { Message: 'The request is invalid.' } }), 'HTTP 400: The request is invalid.');
  assert.equal(errorMessage(400, { value: { message: 'TF401019: no such repository' } }), 'HTTP 400: TF401019: no such repository');
  assert.equal(errorMessage(400, { $id: '1', innerException: null }), 'HTTP 400: {"$id":"1","innerException":null}');
  assert.equal(errorMessage(400, {}), 'HTTP 400: {}');
});

test('an HTML error page is reduced to its title', () => {
  assert.equal(errorMessage(404, '<html><head><title>Page Not Found</title></head><body>…</body></html>'), 'HTTP 404: Page Not Found');
  assert.equal(errorMessage(502, ''), 'HTTP 502');
});

test('the validation details of a rejected request are included', () => {
  const message = errorMessage(400, { message: 'Cannot queue.', customProperties: { ValidationResults: [{ result: 'error', message: 'No pool specified.' }, { result: 'ok', message: '' }] } });
  assert.equal(message, 'HTTP 400: Cannot queue.\n  - No pool specified.');
});

test('a server error for a write request carries the status and exits with code 1', async () => {
  await withServer(() => ({ status: 500, body: { message: 'Internal error' } }), async (server, target) => {
    const error = await caught(send(target, { method: 'PATCH', url: server.url('/x') }));
    assert.equal(error.name, 'HttpError');
    assert.equal(error.status, 500);
    assert.equal(error.exitCode, EXIT_CODES.operationFailed);
    assert.match(error.message, /HTTP 500: Internal error/);
    assert.equal(server.requests.length, 1);
  });
});

test('an authentication failure exits with code 4', async () => {
  await withServer(() => ({ status: 401, body: { message: 'Access denied' } }), async (server, target) => {
    const error = await caught(send(target, { url: server.url('/private') }));
    assert.equal(error.exitCode, EXIT_CODES.authFailed);
  });
});

test('an error message never contains the token', async () => {
  await withServer((request) => ({ status: 400, body: { message: `the token ${Buffer.from(request.headers.authorization.slice(6), 'base64').toString().slice(1)} is rejected` } }), async (server, target) => {
    const error = await caught(send(target, { url: server.url('/echo') }));
    assert.equal(error.message.includes(SENTINEL), false);
    assert.match(error.message, /\[redacted\]/);
  });
});
