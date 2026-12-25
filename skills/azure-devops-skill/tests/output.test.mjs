// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { formatJson, formatOutput, formatTable, formatTsv } from '../scripts/lib/cli/output.mjs';
import { EXIT_CODES } from '../scripts/lib/core/errors.mjs';

const items = [{ id: 1, name: 'alpha', nested: { a: 1 } }, { id: 2, name: 'beta', nested: { a: 2 } }];

function caught(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

test('json is the default output and is printed with two spaces of indentation', () => {
  assert.equal(formatOutput({ b: 1, a: [1, 2] }), '{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}\n');
  assert.equal(formatOutput('plain'), '"plain"\n');
  assert.equal(formatJson(null), 'null\n');
});

test('tsv prints one value per line, or a header with the keys of the first object', () => {
  assert.equal(formatTsv(['x', 'y']), 'x\ny\n');
  assert.equal(formatTsv(items), 'id\tname\tnested\n1\talpha\t{"a":1}\n2\tbeta\t{"a":2}\n');
  assert.equal(formatTsv({ a: 1 }), '{"a":1}\n');
  assert.equal(formatTsv([{ a: 1 }, null]), 'a\n1\n\n');
  assert.equal(formatTsv(null), '');
  assert.equal(formatTsv([]), '');
  assert.equal(formatTsv(['tab\tand\nnewline']), 'tab and newline\n');
});

test('table aligns the columns; scalars go under one heading', () => {
  assert.equal(formatTable([{ id: 1, name: 'alpha' }, { id: 22, name: 'b' }]), 'id  name\n--  -----\n1   alpha\n22  b\n');
  assert.equal(formatTable(['one', 'two']), 'Values\n------\none\ntwo\n');
  assert.equal(formatTable({ a: 1, bb: 22 }), 'a  bb\n-  --\n1  22\n');
  assert.equal(formatTable(7), 'Result\n------\n7\n');
  assert.equal(formatTable([{ id: 1, nested: { a: 1 } }]), 'id  nested\n--  -------\n1   {"a":1}\n');
});

test('--query selects before formatting, with the syntax of az', () => {
  assert.equal(formatOutput(items, { output: 'tsv', query: '[].name' }), 'alpha\nbeta\n');
  assert.equal(formatOutput(items, { output: 'json', query: '[?id>`1`].{n:name}' }), '[\n  {\n    "n": "beta"\n  }\n]\n');
  assert.equal(formatOutput(items, { output: 'table', query: 'length(@)' }), 'Result\n------\n2\n');
  assert.equal(formatOutput(items, { output: 'tsv', query: '[].{id:id,n:name}' }), 'id\tn\n1\talpha\n2\tbeta\n');
});

// A list projection has no keys to head the columns with: its rows stand alone, with no line of indexes.
test('tsv prints a list of lists as rows without a header', () => {
  assert.equal(formatTsv([[1, 'a'], [2, 'b']]), '1\ta\n2\tb\n');
});

test('tsv prints the rows of a list projection without a header', () => {
  assert.equal(formatOutput(items, { output: 'tsv', query: '[].[id,name]' }), '1\talpha\n2\tbeta\n');
});

test('tsv prints an empty row for a null row of a list projection', () => {
  assert.equal(formatTsv([[1, 'a'], null]), '1\ta\n\n');
});

// The same holds for the table: the rows of a list projection stand alone, with no line of indexes.
test('table prints a list of lists as aligned rows without a header', () => {
  assert.equal(formatTable([[1, 'a'], [22, 'b']]), '1   a\n22  b\n');
});

test('table prints the rows of a list projection without a header', () => {
  assert.equal(formatOutput(items, { output: 'table', query: '[].[id,name]' }), '1  alpha\n2  beta\n');
});

test('table prints an empty row for a null row of a list projection', () => {
  assert.equal(formatTable([[1, 'a'], null]), '1  a\n\n');
});

test('an invalid query or output format is an argument error', () => {
  assert.equal(caught(() => formatOutput(items, { query: '[' })).exitCode, EXIT_CODES.invalidArguments);
  assert.equal(caught(() => formatOutput(items, { output: 'yaml' })).exitCode, EXIT_CODES.invalidArguments);
});
