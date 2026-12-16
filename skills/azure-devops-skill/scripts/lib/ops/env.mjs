// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `env` command: shows where each variable comes from without printing any value
// other than the built-in defaults.
import { getValue, KNOWN_VARIABLES } from '../core/env.mjs';
import { parseCliArgs } from '../cli/args.mjs';

function pad(text, width) {
  return String(text).padEnd(width);
}

export function formatEnvironment(entries, { target, project } = {}) {
  const effectiveTarget = (target ?? getValue(entries, 'ADO_TARGET') ?? '').trim();
  const effectiveProject = (project ?? '').trim();
  const lines = [
    `target: ${effectiveTarget || 'not set'}`,
    `project: ${effectiveProject || '(the default project of the target)'}`,
    '',
    `${pad('variable', 26)}${pad('status', 10)}source`,
  ];
  for (const name of KNOWN_VARIABLES) {
    const entry = entries.get(name);
    const isSet = Boolean(entry) && entry.value !== '';
    const source = entry ? entry.layer : '-';
    const defaultValue = entry && entry.layer === 'default' ? ` (= ${entry.value})` : '';
    lines.push(`${pad(name, 26)}${pad(isSet ? 'set' : 'not set', 10)}${source}${defaultValue}`);
  }
  return `${lines.join('\n')}\n`;
}

export function envCommand(argv, io, context) {
  const { values } = parseCliArgs(argv);
  io.stdout.write(formatEnvironment(context.loaded, { target: values.target, project: values.project }));
  return 0;
}
