// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES, WaitTimeoutError } from '../scripts/lib/core/errors.mjs';
import { waitFor } from '../scripts/lib/core/polling.mjs';

test('waitFor resolves with the first result that satisfies the condition', async () => {
  const states = ['queued', 'inProgress', 'completed'];
  const result = await waitFor({
    probe: async () => states.shift(),
    isDone: (state) => state === 'completed',
    intervalMs: 0,
    sleep: async () => {},
  });
  assert.equal(result, 'completed');
});

test('waitFor rejects with a WaitTimeoutError when the condition is never met', async () => {
  let clock = 0;
  const error = await waitFor({
    probe: async () => 'inProgress',
    isDone: () => false,
    intervalMs: 1000,
    timeoutMs: 5000,
    now: () => (clock += 1000),
    sleep: async () => {},
  }).then(
    () => undefined,
    (caught) => caught,
  );
  assert.ok(error instanceof WaitTimeoutError);
  assert.equal(error.exitCode, EXIT_CODES.waitTimedOut);
});

test('waitFor waits between probes for the given interval', async () => {
  const delays = [];
  const states = ['queued', 'completed'];
  await waitFor({
    probe: async () => states.shift(),
    isDone: (state) => state === 'completed',
    intervalMs: 250,
    sleep: async (ms) => { delays.push(ms); },
  });
  assert.deepEqual(delays, [250]);
});
