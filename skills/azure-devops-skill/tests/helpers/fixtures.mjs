// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Helpers shared by the tests: temporary directories and an isolated environment.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** A value that stands in for a credential; tests assert it never appears in output. */
export const SENTINEL = 'SENTINEL-0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function tempDir() {
  return mkdtempSync(join(tmpdir(), 'ado-test-'));
}

/** Writes `{ relativePath: content }` below `root`, creating directories as needed. */
export function writeFiles(root, files) {
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(root, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}

export function removeDir(root) {
  rmSync(root, { recursive: true, force: true });
}

/** A directory that stands in for the home directory of a child process; it holds no per-user file. */
const emptyHome = join(tmpdir(), 'ado-test-empty-home');

/**
 * A copy of the process environment without any ADO_* variable, plus `extra`.
 * The home directory is replaced as well: the per-user file of whoever runs the tests may hold real values.
 */
export function isolatedEnv(extra = {}) {
  const base = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('ADO_')));
  return { ...base, HOME: emptyHome, USERPROFILE: emptyHome, ...extra };
}

/** A target that points at a local test server, with short time limits. */
export function fakeTarget(server, overrides = {}) {
  return {
    name: 'cloud',
    apiBase: server.origin,
    project: undefined,
    pat: SENTINEL,
    proxy: undefined,
    noProxy: undefined,
    settings: { requestTimeoutSeconds: 1, pollIntervalSeconds: 0.01, pollTimeoutSeconds: 1, maxRetries: 2, verbose: false },
    ...overrides,
  };
}
