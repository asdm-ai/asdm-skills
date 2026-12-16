// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { basename } from 'node:path';
import test from 'node:test';
import { DEFAULTS, getValue, LAYER, loadEnvironment } from '../scripts/lib/core/env.mjs';
import { isolatedEnv, tempDir } from './helpers/fixtures.mjs';

function load({ env = {}, files = {}, ...rest } = {}) {
  const root = tempDir();
  const readFile = (path) => {
    for (const [name, content] of Object.entries(files)) {
      if (basename(path) === name) return new Map(Object.entries(content));
    }
    return new Map();
  };
  return loadEnvironment({ env: isolatedEnv(env), workspaceRoot: root, userFile: '/ado-test/user.env', readFile, ...rest });
}

test('the process environment beats a workspace file', () => {
  const loaded = load({ env: { ADO_OUTPUT: 'tsv' }, files: { '.env': { ADO_OUTPUT: 'table' } } });
  assert.equal(getValue(loaded, 'ADO_OUTPUT'), 'tsv');
  assert.equal(loaded.get('ADO_OUTPUT').layer, LAYER.environment);
});

test('.env.local beats .env', () => {
  const loaded = load({ files: { '.env': { ADO_VERBOSE: 'true' }, '.env.local': { ADO_VERBOSE: 'false' } } });
  assert.equal(getValue(loaded, 'ADO_VERBOSE'), 'false');
  assert.equal(loaded.get('ADO_VERBOSE').layer, LAYER['workspace-local']);
});

test('a workspace file beats the user file', () => {
  const loaded = load({
    files: { 'user.env': { ADO_TARGET: 'cloud' }, '.env': { ADO_TARGET: 'server' } },
  });
  assert.equal(getValue(loaded, 'ADO_TARGET'), 'server');
  assert.equal(loaded.get('ADO_TARGET').layer, LAYER.workspace);
});

test('built-in defaults are the lowest layer', () => {
  const loaded = load();
  for (const [name, value] of Object.entries(DEFAULTS)) {
    assert.equal(getValue(loaded, name), value);
    assert.equal(loaded.get(name).layer, LAYER.default);
  }
});

test('the user file beats the defaults', () => {
  const loaded = load({ files: { 'user.env': { ADO_OUTPUT: 'table' } } });
  assert.equal(getValue(loaded, 'ADO_OUTPUT'), 'table');
  assert.equal(loaded.get('ADO_OUTPUT').layer, LAYER.user);
});

test('--env-file replaces the two workspace files', () => {
  const loaded = load({
    files: { '.env': { ADO_TARGET: 'cloud' }, 'given.env': { ADO_TARGET: 'server' } },
    envFile: '/ado-test/given.env',
  });
  assert.equal(getValue(loaded, 'ADO_TARGET'), 'server');
  assert.equal(loaded.get('ADO_TARGET').layer, LAYER.file);
});

test('every variable records the layer it came from', () => {
  const loaded = load({ env: { ADO_TARGET: 'cloud' }, files: { '.env.local': { ADO_OUTPUT: 'tsv' } } });
  assert.equal(loaded.get('ADO_TARGET').layer, LAYER.environment);
  assert.equal(loaded.get('ADO_OUTPUT').layer, LAYER['workspace-local']);
  assert.equal(loaded.get('ADO_MAX_RETRIES').layer, LAYER.default);
});

test('process variables that do not start with ADO_ are ignored', () => {
  const loaded = load({ env: { PATH: '/bin', SOMETHING_ELSE: 'x' } });
  assert.equal(loaded.has('PATH'), false);
  assert.equal(loaded.has('SOMETHING_ELSE'), false);
});

test('missing files are not an error', () => {
  const loaded = load();
  assert.equal(getValue(loaded, 'ADO_TARGET'), undefined);
});
