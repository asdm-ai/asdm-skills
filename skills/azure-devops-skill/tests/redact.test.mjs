// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { redact } from '../scripts/lib/core/redact.mjs';
import { SENTINEL } from './helpers/fixtures.mjs';

test('a secret is replaced wherever it appears', () => {
  assert.equal(redact(`token ${SENTINEL} and again ${SENTINEL}.`, [SENTINEL]), 'token [redacted] and again [redacted].');
});

test('credentials inside a URL are masked while the address stays readable', () => {
  assert.equal(redact('connect to https://user:p%40ss@proxy.example.invalid:8080/path'), 'connect to https://[redacted]@proxy.example.invalid:8080/path');
});

test('the value of an authorization header is masked', () => {
  assert.equal(redact('Authorization: Basic abcdef\nProxy-Authorization: Basic xyz\n'), 'Authorization: [redacted]\nProxy-Authorization: [redacted]\n');
});

test('text without credentials is returned unchanged and short values are not treated as secrets', () => {
  assert.equal(redact('nothing to hide', ['a']), 'nothing to hide');
  assert.equal(redact('value abcd', ['abcd']), 'value [redacted]');
});
