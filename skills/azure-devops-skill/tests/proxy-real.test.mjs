// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// A check against a real proxy. It runs only when ADO_TEST_REAL_PROXY points at
// a running proxy, so continuous integration never needs one: one request to a
// public address goes through that proxy the way the skill sends requests.
import assert from 'node:assert/strict';
import test from 'node:test';
import { send } from '../scripts/lib/core/http.mjs';
import { fakeTarget } from './helpers/fixtures.mjs';

const PROXY = process.env.ADO_TEST_REAL_PROXY;
const PUBLIC_URL = 'https://www.apache.org/licenses/LICENSE-2.0.txt';

test('a request to a public address goes through the real proxy', { skip: PROXY ? false : 'ADO_TEST_REAL_PROXY is not set' }, async () => {
  const target = fakeTarget({ origin: 'https://example.invalid' }, {
    proxy: PROXY,
    settings: { requestTimeoutSeconds: 60, pollIntervalSeconds: 0.01, pollTimeoutSeconds: 1, maxRetries: 1, verbose: false },
  });
  const response = await send(target, { url: PUBLIC_URL });
  assert.equal(response.status, 200);
  assert.match(response.text, /Apache License/);
});
