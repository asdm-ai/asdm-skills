#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Command-line entry point of azure-devops-skill.
import { pathToFileURL } from 'node:url';
import { run } from './lib/cli/main.mjs';

const invokedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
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
