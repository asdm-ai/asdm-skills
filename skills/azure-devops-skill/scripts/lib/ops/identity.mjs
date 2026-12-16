// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// `whoami` and `doctor`: the identity behind the credentials and checks of the target.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { command } from '../core/client.mjs';
import { EXIT_CODES } from '../core/errors.mjs';
import { encodeSegment } from '../core/urls.mjs';
import { findWorkspaceRoot } from '../core/workspace.mjs';

export const whoamiCommand = command({
  name: 'whoami',
  description: 'Shows the identity that the credentials of the target belong to.',
  banner: false,
  async run(client) {
    client.print(await client.identity());
  },
});

const ENV_FILES = ['.env', '.env.local'];

/**
 * Whether the `.env` files of the workspace root exist and are kept out of git.
 * `root` is determined by the rules of the environment layer.
 */
export function envFileStatus(root = findWorkspaceRoot(process.cwd())) {
  const present = ENV_FILES.filter((name) => existsSync(join(root, name)));
  if (present.length === 0) return { check: 'env-files', status: 'ok', detail: 'no .env or .env.local in the workspace root' };
  let patterns = [];
  try {
    patterns = readFileSync(join(root, '.gitignore'), 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#') && !line.startsWith('!'));
  } catch {
    patterns = [];
  }
  const ignored = (name) => patterns.some((pattern) => pattern === name || pattern === `/${name}` || pattern === '.env*' || pattern === '*.env');
  const exposed = present.filter((name) => !ignored(name));
  return exposed.length === 0
    ? { check: 'env-files', status: 'ok', detail: `${present.join(', ')} ignored by .gitignore` }
    : { check: 'env-files', status: 'warning', detail: `${exposed.join(', ')} exist but are not ignored by .gitignore` };
}

/** Runs every check; resolves with { checks, failure }, `failure` being the error of the first failed check. */
async function doctorChecks(client) {
  const checks = [];
  let failure;
  try {
    const who = await client.identity();
    checks.push(
      { check: 'connectivity', status: 'ok', detail: client.base },
      { check: 'identity', status: 'ok', detail: who.displayName },
    );
  } catch (error) {
    failure = error;
    checks.push(
      { check: 'connectivity', status: 'failed', detail: error.message },
      { check: 'identity', status: 'failed', detail: 'not checked' },
    );
  }
  const project = client.target.project;
  if (failure) {
    checks.push({ check: 'project', status: 'failed', detail: 'not checked' });
  } else if (!project) {
    checks.push({ check: 'project', status: 'ok', detail: 'no project stated; none was checked' });
  } else {
    try {
      await client.api({ path: `_apis/projects/${encodeSegment(project)}` });
      checks.push({ check: 'project', status: 'ok', detail: project });
    } catch (error) {
      failure = error;
      checks.push({ check: 'project', status: 'failed', detail: error.message });
    }
  }
  checks.push(envFileStatus());
  return { checks, failure };
}

export const doctorCommand = command({
  name: 'doctor',
  description: 'Checks the target: connectivity, identity, access to the project, and whether .env files are ignored by git. Exits with the code of the first failed check.',
  banner: false,
  async run(client) {
    const { checks, failure } = await doctorChecks(client);
    client.print(checks);
    return failure ? (failure.exitCode ?? EXIT_CODES.operationFailed) : EXIT_CODES.ok;
  },
});
