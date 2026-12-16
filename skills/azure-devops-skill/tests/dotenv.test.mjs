// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { parseDotenv, readDotenv } from '../scripts/lib/core/dotenv.mjs';
import { removeDir, tempDir, writeFiles } from './helpers/fixtures.mjs';

test('a plain assignment keeps the value after the equals sign', () => {
  assert.deepEqual([...parseDotenv('NAME=value\n')], [['NAME', 'value']]);
});

test('double quotes are removed and their escape sequences are decoded', () => {
  const parsed = parseDotenv('A="hello world"\nB="line\\nbreak"\nC="quote \\" and slash \\\\"\n');
  assert.equal(parsed.get('A'), 'hello world');
  assert.equal(parsed.get('B'), 'line\nbreak');
  assert.equal(parsed.get('C'), 'quote " and slash \\');
});

test('single quotes keep the content literally', () => {
  assert.equal(parseDotenv("A='keep $HOME and \\n'\n").get('A'), 'keep $HOME and \\n');
});

test('comment lines are ignored', () => {
  assert.deepEqual([...parseDotenv('# A=1\n  # indented comment\nB=2\n')], [['B', '2']]);
});

test('an inline comment is removed from an unquoted value and from a quoted one', () => {
  assert.equal(parseDotenv('A=value # comment\nB="value # inside" # comment\n').get('A'), 'value');
  assert.equal(parseDotenv('A=value # comment\nB="value # inside" # comment\n').get('B'), 'value # inside');
});

test('a hash inside an unquoted value is kept when no space precedes it', () => {
  assert.equal(parseDotenv('A=abc#def\n').get('A'), 'abc#def');
});

test('blank lines and surrounding whitespace are ignored', () => {
  assert.deepEqual([...parseDotenv('\n\n   NAME   =   value   \n\n')], [['NAME', 'value']]);
});

test('an export prefix is accepted', () => {
  assert.equal(parseDotenv('export NAME=value\n').get('NAME'), 'value');
});

test('a value may contain an equals sign', () => {
  assert.equal(parseDotenv('URL=https://example.invalid/a?b=c&d=e\n').get('URL'), 'https://example.invalid/a?b=c&d=e');
});

test('values are not expanded', () => {
  assert.equal(parseDotenv('HOME=/tmp/ado\nPATH_TO=$HOME/x\n').get('PATH_TO'), '$HOME/x');
});

test('Windows line endings are accepted', () => {
  assert.deepEqual([...parseDotenv('A=1\r\nB=2\r\n')], [['A', '1'], ['B', '2']]);
});

test('lines without a valid name are ignored', () => {
  assert.deepEqual([...parseDotenv('just text\n=empty name\n1BAD=value\nA-1=value\nGOOD=value\n')], [['GOOD', 'value']]);
});

test('a later assignment of the same name wins', () => {
  assert.equal(parseDotenv('A=first\nA=second\n').get('A'), 'second');
});

test('reading a missing file yields no variables', () => {
  assert.equal(readDotenv(join(tempDir(), 'missing.env')).size, 0);
});

test('reading a file returns its assignments', () => {
  const root = tempDir();
  try {
    writeFiles(root, { '.env': 'A=1\n' });
    assert.deepEqual([...readDotenv(join(root, '.env'))], [['A', '1']]);
  } finally {
    removeDir(root);
  }
});
