// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Turns the loaded environment into the description of the target the commands operate on.
import { getValue } from './env.mjs';
import { invalidArguments, missingEnvironment } from './errors.mjs';

export const TARGET_NAMES = Object.freeze(['cloud', 'server']);

const REQUIRED_VARIABLES = Object.freeze({
  cloud: ['ADO_CLOUD_PAT', 'ADO_CLOUD_ORG_URL'],
  server: ['ADO_SERVER_PAT', 'ADO_SERVER_URL'],
});

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function isTrue(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function withoutTrailingSlashes(value) {
  return String(value).trim().replace(/\/+$/, '');
}

/** The proxy for a target: its own setting first, then the common one. */
export function pickProxy(entries, targetName) {
  return getValue(entries, `ADO_${targetName.toUpperCase()}_PROXY`) || getValue(entries, 'ADO_PROXY') || undefined;
}

/**
 * Resolves the target the commands operate on. `target` and `project`
 * (from the command line) take precedence over the environment.
 * Throws when the target is not stated or a required variable is missing.
 */
export function resolveTarget(entries, { target, project } = {}) {
  const name = (target ?? getValue(entries, 'ADO_TARGET') ?? '').trim();
  if (name === '') {
    throw missingEnvironment('ADO_TARGET', 'Set ADO_TARGET to "cloud" or "server", or pass --target.');
  }
  if (!TARGET_NAMES.includes(name)) {
    throw invalidArguments(`unknown target "${name}"`, 'Expected "cloud" or "server".');
  }

  const required = REQUIRED_VARIABLES[name];
  const missing = required.filter((variable) => (getValue(entries, variable) ?? '').trim() === '');
  if (missing.length > 0) {
    throw missingEnvironment(missing, `The "${name}" target needs ${required.join(' and ')}.`);
  }

  const prefix = name === 'cloud' ? 'CLOUD' : 'SERVER';
  const defaultProject = (getValue(entries, `ADO_${prefix}_PROJECT`) ?? '').trim();
  return {
    name,
    apiBase: withoutTrailingSlashes(getValue(entries, name === 'cloud' ? 'ADO_CLOUD_ORG_URL' : 'ADO_SERVER_URL')),
    project: (project ?? '').trim() || defaultProject || undefined,
    pat: (getValue(entries, name === 'cloud' ? 'ADO_CLOUD_PAT' : 'ADO_SERVER_PAT') ?? '').trim(),
    proxy: pickProxy(entries, name) || undefined,
    noProxy: (getValue(entries, 'ADO_NO_PROXY') ?? '').trim() || undefined,
    settings: {
      output: (getValue(entries, 'ADO_OUTPUT') ?? 'json').trim(),
      requestTimeoutSeconds: positiveNumber(getValue(entries, 'ADO_REQUEST_TIMEOUT'), 60),
      pollIntervalSeconds: positiveNumber(getValue(entries, 'ADO_POLL_INTERVAL'), 5),
      pollTimeoutSeconds: positiveNumber(getValue(entries, 'ADO_POLL_TIMEOUT'), 900),
      maxRetries: positiveNumber(getValue(entries, 'ADO_MAX_RETRIES'), 3),
      verbose: isTrue(getValue(entries, 'ADO_VERBOSE')),
    },
  };
}

/** A printable description of a target; it never contains the credential. */
export function describeTarget(target) {
  return {
    target: target.name,
    apiBase: target.apiBase,
    project: target.project ?? null,
    proxy: target.proxy ? 'configured' : 'none',
  };
}
