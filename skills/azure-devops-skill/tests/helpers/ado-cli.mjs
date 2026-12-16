// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Runs commands in-process against a mock server that stands in for a target.
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { run } from '../../scripts/lib/cli/main.mjs';
import { SENTINEL } from './fixtures.mjs';

// A path that does not exist: no user file and no workspace .env are read.
const nowhere = join(tmpdir(), 'ado-test-no-such-directory');

function capture() {
  return {
    text: '',
    write(chunk) {
      this.text += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      return true;
    },
  };
}

/**
 * Runs `args` against `server` as the target type `target` (cloud or server).
 * Resolves with { code, stdout, stderr, json }.
 */
export async function ado(server, args, { target = 'cloud', env = {} } = {}) {
  const credentials = target === 'cloud'
    ? { ADO_CLOUD_PAT: SENTINEL, ADO_CLOUD_ORG_URL: server.origin }
    : { ADO_SERVER_PAT: SENTINEL, ADO_SERVER_URL: server.origin };
  const io = { stdout: capture(), stderr: capture() };
  const code = await run([...args, '--target', target], io, { env: { ...credentials, ...env }, userFile: nowhere, workspaceRoot: nowhere });
  return { code, stdout: io.stdout.text, stderr: io.stderr.text, json: () => JSON.parse(io.stdout.text) };
}

/** The requests a command sent to the APIs: those of the identity banner are left out. */
export function apiRequests(server) {
  return server.requests.filter((request) => !request.url.startsWith('/_apis/connectionData'));
}

export { nowhere, SENTINEL };
