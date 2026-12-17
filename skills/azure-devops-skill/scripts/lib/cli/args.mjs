// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Command-line argument parsing on top of node:util.
import { parseArgs as nodeParseArgs } from 'node:util';
import { invalidArguments, missingEnvironment } from '../core/errors.mjs';

/** Options every command accepts. */
export const COMMON_OPTIONS = Object.freeze({
  help: { type: 'boolean', short: 'h' },
  target: { type: 'string' },
  project: { type: 'string' },
  output: { type: 'string', short: 'o' },
  query: { type: 'string' },
  verbose: { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  'env-file': { type: 'string' },
});

/**
 * Parses `argv` with the common options plus the command's own `options`.
 * At most `positionals` positional arguments are accepted.
 */
export function parseCliArgs(argv, { options = {}, positionals = 0 } = {}) {
  let parsed;
  try {
    parsed = nodeParseArgs({
      args: argv,
      options: { ...COMMON_OPTIONS, ...options },
      allowPositionals: positionals > 0,
      strict: true,
    });
  } catch (error) {
    throw invalidArguments(String(error.message).replace(/^error:\s*/, ''), 'Run "asdm-ado --help" to see the command groups.');
  }
  if (parsed.positionals.length > positionals) {
    throw invalidArguments(`unexpected argument "${parsed.positionals[positionals]}"`, 'Check the order of options and arguments.');
  }
  return { values: parsed.values, positionals: parsed.positionals };
}

/**
 * Reads only the common options and ignores everything else — positional
 * arguments and options that belong to a command. Used before a command runs.
 */
export function parseCommonArgs(argv) {
  const { values } = nodeParseArgs({ args: argv, options: { ...COMMON_OPTIONS }, strict: false });
  return values;
}

/**
 * Resolves a secret option: "@env:NAME" reads the value from the variable
 * NAME of the process environment; any other text is the value itself.
 */
export function resolveSecret(value, optionName, env = process.env) {
  if (value === undefined || value === null) return undefined;
  if (!value.startsWith('@env:')) return value;
  const variable = value.slice('@env:'.length);
  const resolved = env[variable];
  if (resolved === undefined || resolved === '') {
    throw missingEnvironment(variable, `Pass --${optionName} @env:NAME and set NAME in the environment.`);
  }
  return resolved;
}
