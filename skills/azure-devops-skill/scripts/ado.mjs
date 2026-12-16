#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Command-line entry point of azure-devops-skill.
import { pathToFileURL } from 'node:url';
import { run } from './lib/cli/main.mjs';

const invokedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  process.exitCode = run(process.argv.slice(2), { stdout: process.stdout, stderr: process.stderr });
}
