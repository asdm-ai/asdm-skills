// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The options of a command line and the error a command ends with.

/**
 * An error that ends a command with a message and an exit code; the entry
 * point prints the message. The exit code is 1 for a command that cannot be
 * carried out and 2 for a command line that is not well formed.
 */
export class CommandError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

/** The usage error of a command line: it ends the command with exit code 2. */
export function usage(message) {
  return new CommandError(message, 2);
}

/** The name of the command in a usage message. */
function commandName(command) {
  return command === undefined ? '' : `asdm-backlogs ${command}: `;
}

/**
 * Reads the options of a command out of `arguments`. Every option takes one
 * value, written as `--name value` or `--name=value`. An argument that is not
 * an option, an option that is not among `names`, an option without its value
 * and an option given twice are usage errors; `command` names the command in
 * these messages. Returns the options by name; the ones that are not given are left out.
 */
export function parseOptions(args, names, command) {
  const options = {};
  const fail = (message) => {
    throw usage(`${commandName(command)}${message}`);
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith('--') || arg === '--') fail(`unexpected argument: ${arg}`);
    const cut = arg.indexOf('=');
    const name = cut === -1 ? arg.slice(2) : arg.slice(2, cut);
    if (!names.includes(name)) fail(`unknown option: ${arg}`);
    if (name in options) fail(`option --${name} is given twice`);
    let value;
    if (cut === -1) {
      value = args[index + 1];
      index += 1;
    } else {
      value = arg.slice(cut + 1);
    }
    if (value === undefined || value.length === 0) fail(`option --${name} needs a value`);
    options[name] = value;
  }
  return options;
}

/** The value of an option that every call has to give; a missing one is a usage error. */
export function required(options, name, command) {
  const value = options[name];
  if (value === undefined || value.trim() === '') throw usage(`${commandName(command)}option --${name} is required`);
  return value;
}
