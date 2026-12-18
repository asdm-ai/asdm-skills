// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { changeRow, transaction } from '../scripts/lib/schema.mjs';
import { featureCode, formatCode, kindOfCode, mustParseCode, nextFtNo, nextReqNo, parentCode, parseCode } from '../scripts/lib/codes.mjs';
import { addItem, NEEDS_SQLITE, openStore } from './helpers.mjs';

test('parsing and formatting are inverse operations', () => {
  const codes = ['REQ001', 'REQ010', 'REQ999', 'FT01', 'FT99', 'TASK1.1', 'TASK12.34', 'STEP1.1.1', 'STEP12.7.100'];
  for (const text of codes) {
    const { kind, numbers } = parseCode(text);
    assert.equal(formatCode(kind, numbers), text, text);
  }
  assert.deepEqual(parseCode('TASK12.34'), { kind: 'task', numbers: [12, 34] });
  assert.deepEqual(parseCode('STEP12.7.100'), { kind: 'step', numbers: [12, 7, 100] });
  assert.deepEqual(['REQ001', 'FT01', 'TASK1.1', 'STEP1.1.1'].map(kindOfCode), ['req', 'ft', 'task', 'step']);
});

test('invalid codes are rejected: the number of digits is wrong', () => {
  for (const text of ['REQ01', 'REQ0001', 'REQ1234', 'FT1', 'FT001', 'FT123', 'TASK01.1', 'TASK1.01', 'TASK100.1', 'STEP001.1.1']) {
    assert.equal(parseCode(text), null, text);
  }
  assert.throws(() => formatCode('ft', [100]), /at most/);
  assert.throws(() => formatCode('req', [1000]), /at most/);
  assert.throws(() => formatCode('task', [1]), /takes 2/);
});

test('invalid codes are rejected: a hyphen or a lower-case prefix', () => {
  for (const text of ['REQ-001', 'FT-01', 'TASK1-1', 'STEP1-1-1', 'req001', 'ft01', 'task1.1', 'REQ001 ', ' REQ001', 'REQO01', '']) {
    assert.equal(parseCode(text), null, JSON.stringify(text));
  }
  assert.equal(parseCode(undefined), null);
  assert.throws(() => mustParseCode('REQ-001'), /not a code: REQ-001/);
});

test('invalid codes are rejected: a number starts from zero', () => {
  for (const text of ['FT00', 'TASK0.1', 'TASK1.0', 'STEP0.1.1', 'STEP1.0.1', 'STEP1.1.0']) {
    assert.equal(parseCode(text), null, text);
  }
  assert.throws(() => formatCode('ft', [0]), /positive/);
  assert.throws(() => formatCode('step', [1, 1, 0]), /positive/);
});

test('REQ000 is the reserved code of the suite itself and is never allocated', { skip: NEEDS_SQLITE }, () => {
  assert.deepEqual(parseCode('REQ000'), { kind: 'req', numbers: [0] });
  assert.equal(formatCode('req', [0]), 'REQ000');
  const db = openStore();
  addItem(db, { code: 'REQ000' });
  assert.equal(nextReqNo(db), 1);
});

test('the next requirement number is 1 without records', { skip: NEEDS_SQLITE }, () => {
  assert.equal(nextReqNo(openStore()), 1);
});

test('the next requirement number is 3 after two records', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  addItem(db, { code: 'REQ001' });
  addItem(db, { code: 'REQ002' });
  assert.equal(nextReqNo(db), 3);
});

test('a number that was allocated is not handed out again', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const req = addItem(db, { code: formatCode('req', [nextReqNo(db)]) });
  changeRow(db, 'item', req.id, { deleted_at: '2026-12-31T00:00:00.000Z' });
  assert.equal(nextReqNo(db), 2);
});

test('an allocation joins the transaction of its caller', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const second = transaction(db, () => {
    addItem(db, { code: formatCode('req', [nextReqNo(db)]) });
    return nextReqNo(db);
  });
  assert.equal(second, 2);
});

test('the next feature number restarts inside every requirement', { skip: NEEDS_SQLITE }, () => {
  const db = openStore();
  const first = addItem(db, { code: 'REQ001' });
  const second = addItem(db, { code: 'REQ002' });
  assert.equal(nextFtNo(db, first.id), 1);
  addItem(db, { kind: 'ft', code: 'FT01', rootId: first.id, parentId: first.id });
  assert.equal(formatCode('ft', [nextFtNo(db, first.id)]), 'FT02');
  assert.equal(nextFtNo(db, second.id), 1);
});

test('the feature and the parent of a code are named', () => {
  assert.equal(featureCode('TASK2.1'), 'FT02');
  assert.equal(featureCode('STEP2.1.1'), 'FT02');
  assert.equal(featureCode('FT02'), 'FT02');
  assert.equal(featureCode('REQ001'), null);
  assert.equal(parentCode('STEP2.1.1'), 'TASK2.1');
  assert.equal(parentCode('TASK2.1'), 'FT02');
  assert.equal(parentCode('FT02'), null);
  assert.equal(parentCode('REQ001'), null);
});
