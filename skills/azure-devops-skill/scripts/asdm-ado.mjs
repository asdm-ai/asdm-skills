#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Command-line entry point of azure-devops-skill.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { run } from './lib/cli/main.mjs';

// Links are resolved before the comparison: a symbolic link to this file (the bin of the npm
// package is one) or a linked directory on the way must count as a direct call.
function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    // Windows states the drive letter in either case.
    return realpathSync(process.argv[1]).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  // A reader such as `head` may close the pipe before all of the output is written; that is not a failure.
  process.stdout.on('error', (error) => {
    if (error.code === 'EPIPE') process.exit(0);
    throw error;
  });
  const streams = { stdout: process.stdout, stderr: process.stderr };
  Promise.resolve(run(process.argv.slice(2), streams)).then((code) => {
    process.exitCode = code;
  });
}
