// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Polling helper for operations that complete asynchronously.
import { setTimeout as delay } from 'node:timers/promises';
import { WaitTimeoutError } from './errors.mjs';

/**
 * Calls `probe` every `intervalMs` until `isDone(result)` returns true and
 * resolves with that result; rejects with a WaitTimeoutError after `timeoutMs`.
 */
export async function waitFor({ probe, isDone, intervalMs = 5000, timeoutMs = 900000, now = Date.now, sleep = delay, label = 'operation' }) {
  const deadline = now() + timeoutMs;
  for (;;) {
    const result = await probe();
    if (isDone(result)) return result;
    if (now() >= deadline) {
      throw new WaitTimeoutError(`gave up waiting for the ${label} after ${Math.round(timeoutMs / 1000)} seconds`);
    }
    await sleep(intervalMs);
  }
}
