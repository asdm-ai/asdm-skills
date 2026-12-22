// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The command that exports the usage: the tokens and the two kinds of agent hours of every entry, as CSV for whoever evaluates how work is done.
import { exportUsage } from './usage.mjs';
import { parseArguments } from './tracking.mjs';
import { openWorkspace } from './workspace.mjs';

/**
 * `usage export [--req REQnnn]`: writes the usage of every entry as CSV to
 * the output — every requirement with its features, tasks and steps and its
 * Hotfix entries, each on one line, or those of one requirement with `--req`.
 * The store is read alone. Returns 0; a requirement that is not registered
 * is an error.
 */
export function usageExport({ args = [], cwd, stdout }) {
  const { options } = parseArguments(args, { count: 0, values: ['req'], command: 'usage export' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  try {
    stdout.write(exportUsage(workspace, { req: options.req ?? null }));
    return 0;
  } finally {
    workspace.close();
  }
}
