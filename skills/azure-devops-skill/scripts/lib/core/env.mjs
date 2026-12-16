// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Layered loading of the ADO_* environment variables.
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { readDotenv } from './dotenv.mjs';
import { findWorkspaceRoot } from './workspace.mjs';

/** Sources of a value, from the lowest to the highest priority. */
export const LAYER = Object.freeze({
  default: 'default',
  user: 'user',
  workspace: 'workspace',
  'workspace-local': 'workspace-local',
  file: 'file',
  environment: 'environment',
});

export const ENVIRONMENT_PREFIX = 'ADO_';

export const DEFAULTS = Object.freeze({
  ADO_OUTPUT: 'json',
  ADO_REQUEST_TIMEOUT: '60',
  ADO_POLL_INTERVAL: '5',
  ADO_POLL_TIMEOUT: '900',
  ADO_MAX_RETRIES: '3',
  ADO_VERBOSE: 'false',
});

/** Every variable the skill reads, in the order the `env` command lists them. */
export const KNOWN_VARIABLES = Object.freeze([
  'ADO_TARGET',
  'ADO_CLOUD_PAT',
  'ADO_CLOUD_ORG_URL',
  'ADO_CLOUD_PROJECT',
  'ADO_SERVER_PAT',
  'ADO_SERVER_URL',
  'ADO_SERVER_PROJECT',
  'ADO_SERVER_USERNAME',
  'ADO_SERVER_PASSWORD',
  'ADO_CLOUD_PROXY',
  'ADO_SERVER_PROXY',
  'ADO_PROXY',
  'ADO_PROXY_USERNAME',
  'ADO_PROXY_PASSWORD',
  'ADO_NO_PROXY',
  'ADO_OUTPUT',
  'ADO_REQUEST_TIMEOUT',
  'ADO_POLL_INTERVAL',
  'ADO_POLL_TIMEOUT',
  'ADO_MAX_RETRIES',
  'ADO_VERBOSE',
]);

/** The per-user file that applies to every workspace. */
export function userEnvFile(home = homedir()) {
  return join(home, '.asdm', 'azure-devops.env');
}

/**
 * Loads every ADO_* variable and records where each value came from.
 * Priority from low to high: built-in defaults, the user file, the
 * workspace `.env`, the workspace `.env.local`, the process environment.
 * When `envFile` is given it replaces the two workspace files.
 *
 * The result is a Map of variable name → { value, layer }.
 */
export function loadEnvironment({
  cwd = process.cwd(),
  env = process.env,
  envFile,
  workspaceRoot = findWorkspaceRoot(cwd),
  userFile = userEnvFile(),
  readFile = readDotenv,
} = {}) {
  const entries = new Map();
  const put = (name, value, layer) => entries.set(name, { value, layer });

  for (const [name, value] of Object.entries(DEFAULTS)) put(name, value, LAYER.default);

  const files = [[LAYER.user, userFile]];
  if (envFile) {
    files.push([LAYER.file, resolve(envFile)]);
  } else {
    files.push([LAYER.workspace, join(workspaceRoot, '.env')], [LAYER['workspace-local'], join(workspaceRoot, '.env.local')]);
  }
  for (const [layer, path] of files) {
    for (const [name, value] of readFile(path)) put(name, value, layer);
  }

  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith(ENVIRONMENT_PREFIX) && value !== undefined) put(name, value, LAYER.environment);
  }
  return entries;
}

export function getValue(entries, name) {
  return entries.get(name)?.value;
}
