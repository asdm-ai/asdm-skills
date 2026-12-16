// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// `whoami` and `doctor`: the identity behind the credentials and checks of the target.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { command } from '../core/client.mjs';
import { AdoError, EXIT_CODES, invalidArguments } from '../core/errors.mjs';
import { encodeSegment } from '../core/urls.mjs';
import { findWorkspaceRoot } from '../core/workspace.mjs';
import { NULL_COMMIT, repositoryPath } from './repos.mjs';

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
  if (client.values.probe === true) {
    const probe = await probePermissions(client);
    checks.push(...probe.checks);
    failure ??= probe.failure;
  }
  return { checks, failure };
}

/**
 * The permission probe: create a branch in the stated repository and delete it
 * again. It changes the repository, so it runs only when --probe is asked for.
 * Resolves with { checks, failure }, the failure being the error of the first step that went wrong.
 */
async function probePermissions(client) {
  const repository = client.values.repo;
  if (repository === undefined) throw invalidArguments('--probe needs --repo with a sandbox repository', 'The probe creates and deletes a branch in that repository.');
  const project = client.project();
  const path = repositoryPath(repository, '/refs');
  const branch = client.values.branch ?? 'main';
  const tip = (await client.api({ project, path, query: { filter: `heads/${branch}` } })).body?.value?.find((ref) => ref.name === `refs/heads/${branch}`);
  if (!tip) throw new AdoError(`the branch "${branch}" does not exist in the repository "${repository}"`);
  const probe = `refs/heads/ado-probe-${Date.now()}`;
  // The body of "update refs" is the list of updates itself.
  const update = (refUpdates) => client.api({ project, path, method: 'POST', body: refUpdates });
  try {
    await update([{ name: probe, oldObjectId: NULL_COMMIT, newObjectId: tip.objectId }]);
  } catch (error) {
    return { checks: [{ check: 'probe', status: 'failed', detail: `could not create a branch in "${repository}": ${error.message}` }], failure: error };
  }
  try {
    await update([{ name: probe, oldObjectId: tip.objectId, newObjectId: NULL_COMMIT }]);
  } catch (error) {
    return { checks: [{ check: 'probe', status: 'failed', detail: `created the branch ${probe} in "${repository}" but could not delete it: ${error.message}` }], failure: error };
  }
  return { checks: [{ check: 'probe', status: 'ok', detail: `created the branch ${probe} in "${repository}" and deleted it again` }], failure: undefined };
}

export const doctorCommand = command({
  name: 'doctor',
  description: 'Checks the target: connectivity, identity, access to the project, and whether .env files are ignored by git. Exits with the code of the first failed check. --probe creates and deletes a branch in a sandbox repository (--repo) to show whether the credentials may write.',
  banner: false,
  options: {
    probe: { type: 'boolean', help: 'create and delete a branch in the repository given with --repo' },
    repo: { type: 'string', help: 'name or ID of a repository of the project' },
    branch: { type: 'string', help: 'branch to start the probe branch from; default: main' },
  },
  async run(client) {
    const { checks, failure } = await doctorChecks(client);
    client.print(checks);
    return failure ? (failure.exitCode ?? EXIT_CODES.operationFailed) : EXIT_CODES.ok;
  },
});
