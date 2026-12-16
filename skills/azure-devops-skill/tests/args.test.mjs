// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES } from '../scripts/lib/core/errors.mjs';
import { parseCliArgs, resolveSecret } from '../scripts/lib/cli/args.mjs';

function failure(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

test('common options are accepted with a space or an equals sign', () => {
  const spaced = parseCliArgs(['--target', 'cloud', '--project', 'P', '--verbose']);
  assert.equal(spaced.values.target, 'cloud');
  assert.equal(spaced.values.project, 'P');
  assert.equal(spaced.values.verbose, true);
  const glued = parseCliArgs(['--target=server', '--dry-run']);
  assert.equal(glued.values.target, 'server');
  assert.equal(glued.values['dry-run'], true);
});

test('command-specific options and positional arguments are parsed', () => {
  const parsed = parseCliArgs(['GET', '/_apis/projects', '--name', 'x'], { options: { name: { type: 'string' } }, positionals: 2 });
  assert.deepEqual(parsed.positionals, ['GET', '/_apis/projects']);
  assert.equal(parsed.values.name, 'x');
});

test('an unknown option is rejected with exit code 2', () => {
  const error = failure(() => parseCliArgs(['--no-such-option']));
  assert.equal(error.exitCode, EXIT_CODES.invalidArguments);
  assert.match(error.message, /no-such-option/);
});

test('more positional arguments than allowed are rejected with exit code 2', () => {
  const error = failure(() => parseCliArgs(['a', 'b'], { positionals: 1 }));
  assert.equal(error.exitCode, EXIT_CODES.invalidArguments);
  assert.match(error.message, /unexpected argument "b"/);
});

test('a secret option is read from the environment when it starts with @env:', () => {
  const env = { MY_SECRET: 'from-the-environment' };
  assert.equal(resolveSecret('plain value', 'secret', env), 'plain value');
  assert.equal(resolveSecret('@env:MY_SECRET', 'secret', env), 'from-the-environment');
});

test('a missing variable behind @env: stops with exit code 3', () => {
  const error = failure(() => resolveSecret('@env:NOT_SET', 'secret', {}));
  assert.equal(error.exitCode, EXIT_CODES.missingEnvironment);
  assert.match(error.message, /NOT_SET/);
});
