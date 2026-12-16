// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Error types and process exit codes shared by every command.
export const EXIT_CODES = Object.freeze({
  ok: 0,
  operationFailed: 1,
  invalidArguments: 2,
  missingEnvironment: 3,
  authFailed: 4,
  waitTimedOut: 5,
  outcomeUnknown: 6,
});

/** Base class of every error the command line reports to the user. */
export class AdoError extends Error {
  constructor(message, { code = EXIT_CODES.operationFailed, hint } = {}) {
    super(message);
    this.name = 'AdoError';
    this.exitCode = code;
    this.hint = hint;
  }
}

export function missingEnvironment(names, hint) {
  const list = (Array.isArray(names) ? names : [names]).filter(Boolean);
  const plural = list.length === 1 ? 'variable' : 'variables';
  return new AdoError(`missing required environment ${plural}: ${list.join(', ')}`, {
    code: EXIT_CODES.missingEnvironment,
    hint,
  });
}

export function invalidArguments(message, hint) {
  return new AdoError(message, { code: EXIT_CODES.invalidArguments, hint });
}

/** Renders an error for stderr. Never includes anything but its message and hint. */
export function formatError(error) {
  const lines = [`ado: ${error.message}`];
  if (error.hint) lines.push(`hint: ${error.hint}`);
  return `${lines.join('\n')}\n`;
}
