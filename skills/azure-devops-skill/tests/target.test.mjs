// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { EXIT_CODES, missingEnvironment } from '../scripts/lib/core/errors.mjs';
import { describeTarget, pickProxy, resolveTarget } from '../scripts/lib/core/target.mjs';
import { SENTINEL } from './helpers/fixtures.mjs';

const CLOUD = { ADO_TARGET: 'cloud', ADO_CLOUD_PAT: SENTINEL, ADO_CLOUD_ORG_URL: 'https://example.invalid/' };
const SERVER = { ADO_TARGET: 'server', ADO_SERVER_PAT: SENTINEL, ADO_SERVER_URL: 'https://server.example.invalid/collection' };

function entries(values) {
  return new Map(Object.entries(values).map(([name, value]) => [name, { value, layer: 'environment' }]));
}

function exitCodeOf(fn) {
  try {
    fn();
  } catch (error) {
    return error.exitCode;
  }
  return undefined;
}

test('a cloud target is resolved from its two required variables', () => {
  const target = resolveTarget(entries(CLOUD));
  assert.equal(target.name, 'cloud');
  assert.equal(target.apiBase, 'https://example.invalid');
  assert.equal(target.pat, SENTINEL);
});

test('a server target is resolved from its two required variables', () => {
  const target = resolveTarget(entries(SERVER));
  assert.equal(target.name, 'server');
  assert.equal(target.apiBase, SERVER.ADO_SERVER_URL);
});

test('a missing required variable stops with exit code 3 and names the variable', () => {
  const error = (() => {
    try {
      resolveTarget(entries({ ADO_TARGET: 'cloud', ADO_CLOUD_ORG_URL: 'https://example.invalid' }));
    } catch (caught) {
      return caught;
    }
    return undefined;
  })();
  assert.equal(error.exitCode, EXIT_CODES.missingEnvironment);
  assert.match(error.message, /ADO_CLOUD_PAT/);
  assert.doesNotMatch(error.message, new RegExp(SENTINEL));
});

test('no stated target stops with exit code 3', () => {
  const cloud = entries(CLOUD);
  cloud.set('ADO_TARGET', { value: '', layer: 'environment' });
  assert.equal(exitCodeOf(() => resolveTarget(cloud)), EXIT_CODES.missingEnvironment);
  assert.equal(exitCodeOf(() => resolveTarget(new Map())), EXIT_CODES.missingEnvironment);
});

test('the target option overrides the environment', () => {
  const target = resolveTarget(entries({ ...CLOUD, ...SERVER, ADO_TARGET: 'cloud' }), { target: 'server' });
  assert.equal(target.name, 'server');
  assert.equal(target.apiBase, SERVER.ADO_SERVER_URL);
});

test('the project comes from the option, then from the default of the target, otherwise it is undefined', () => {
  const values = entries({ ...CLOUD, ADO_CLOUD_PROJECT: 'Default' });
  assert.equal(resolveTarget(values).project, 'Default');
  assert.equal(resolveTarget(values, { project: 'Other' }).project, 'Other');
  const withoutDefault = entries(CLOUD);
  assert.equal(resolveTarget(withoutDefault).project, undefined);
});

test('the proxy of the target wins over the common proxy, and both may be absent', () => {
  const both = entries({ ...CLOUD, ADO_PROXY: 'http://common.example.invalid:8080', ADO_CLOUD_PROXY: 'socks5://cloud.example.invalid:1080' });
  assert.equal(pickProxy(both, 'cloud'), 'socks5://cloud.example.invalid:1080');
  assert.equal(pickProxy(both, 'server'), 'http://common.example.invalid:8080');
  assert.equal(pickProxy(entries(CLOUD), 'cloud'), undefined);
  assert.equal(resolveTarget(both).proxy, 'socks5://cloud.example.invalid:1080');
});

test('an unknown target name stops with exit code 2', () => {
  assert.equal(exitCodeOf(() => resolveTarget(entries({ ...CLOUD, ADO_TARGET: ' elsewhere ' }))), EXIT_CODES.invalidArguments);
  assert.equal(exitCodeOf(() => resolveTarget(entries(CLOUD), { target: 'cloud ' })), undefined);
});

test('behaviour settings are numbers and fall back to their defaults when invalid', () => {
  const valid = resolveTarget(entries({ ...CLOUD, ADO_REQUEST_TIMEOUT: '5', ADO_MAX_RETRIES: '0', ADO_VERBOSE: 'YES', ADO_OUTPUT: ' table ' }));
  assert.equal(valid.settings.requestTimeoutSeconds, 5);
  assert.equal(valid.settings.maxRetries, 3);
  assert.equal(valid.settings.verbose, true);
  assert.equal(valid.settings.output, 'table');
  const invalid = resolveTarget(entries({ ...CLOUD, ADO_POLL_INTERVAL: 'soon' }));
  assert.equal(invalid.settings.pollIntervalSeconds, 5);
});

test('the printable description of a target never contains the credential', () => {
  const description = describeTarget(resolveTarget(entries(CLOUD)));
  assert.deepEqual(description, {
    target: 'cloud',
    apiBase: 'https://example.invalid',
    project: null,
    proxy: 'none',
  });
  assert.equal(JSON.stringify(description).includes(SENTINEL), false);
});

test('the missing-environment error lists every missing variable', () => {
  const error = missingEnvironment(['A', 'B']);
  assert.equal(error.exitCode, EXIT_CODES.missingEnvironment);
  assert.match(error.message, /A, B/);
});
