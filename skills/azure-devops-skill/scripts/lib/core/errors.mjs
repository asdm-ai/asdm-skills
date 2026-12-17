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

/** The server answered with an error status. `status` 401 and 403 exit with code 4. */
export class HttpError extends AdoError {
  constructor(message, { status, details } = {}) {
    const denied = status === 401 || status === 403;
    super(message, {
      code: denied ? EXIT_CODES.authFailed : EXIT_CODES.operationFailed,
      hint: denied ? 'Check the personal access token, its expiry and the permissions of the account.' : undefined,
    });
    this.name = 'HttpError';
    this.status = status;
    this.details = details ?? [];
  }
}

/** A write request failed in the network after it was sent; the server may or may not have applied it. */
export class OutcomeUnknownError extends AdoError {
  constructor(message, { cause } = {}) {
    super(message, {
      code: EXIT_CODES.outcomeUnknown,
      hint: 'Read the current state before sending the request again.',
    });
    this.name = 'OutcomeUnknownError';
    this.cause = cause;
  }
}

/** A wait did not finish within its time limit. */
export class WaitTimeoutError extends AdoError {
  constructor(message) {
    super(message, { code: EXIT_CODES.waitTimedOut });
    this.name = 'WaitTimeoutError';
  }
}

/** Renders an error for stderr. Never includes anything but its message and hint. */
export function formatError(error) {
  const lines = [`asdm-ado: ${error.message}`];
  if (error.hint) lines.push(`hint: ${error.hint}`);
  return `${lines.join('\n')}\n`;
}
