// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('the repository is licensed under Apache 2.0', () => {
  assert.equal(pkg.license, 'Apache-2.0');
  const license = readFileSync(new URL('../LICENSE', import.meta.url), 'utf8');
  assert.match(license, /Version 2\.0, January 2004/);
});

test('the package has the expected name and module type', () => {
  assert.equal(pkg.name, '@asdm-ai/asdm-skills');
  assert.equal(pkg.type, 'module');
});
