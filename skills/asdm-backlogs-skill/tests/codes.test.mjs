// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { changeRow, transaction } from '../scripts/lib/schema.mjs';
import { compareCodes, compareItems, featureCode, formatCode, kindOfCode, mustParseCode, nextFtNo, nextLetter, nextReqNo, parentCode, parseCode } from '../scripts/lib/codes.mjs';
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

test('插入：the code of an inserted feature carries a capital letter, and so do its tasks and steps', () => {
  for (const [text, kind, numbers, letter] of [
    ['FT04A', 'ft', [4], 'A'],
    ['FT12B', 'ft', [12], 'B'],
    ['TASK4A.1', 'task', [4, 1], 'A'],
    ['STEP4A.1.1', 'step', [4, 1, 1], 'A'],
  ]) {
    const code = parseCode(text);
    assert.equal(code.kind, kind);
    assert.deepEqual(code.numbers, numbers);
    assert.equal(code.letter, letter);
    assert.equal(formatCode(kind, numbers, { letter }), text);
  }
  // A code without a letter has no letter at all.
  assert.equal('letter' in parseCode('FT04'), false);
  assert.equal(formatCode('ft', [4]), 'FT04');
  assert.equal(formatCode('task', [4, 1]), 'TASK4.1');
  for (const text of ['FT4A', 'FT04AA', 'FT04a', 'TASK4A', 'TASK4AA.1', 'TASK4A.A', 'STEP4A.1', 'FT04A1']) assert.equal(parseCode(text), null, text);
  assert.throws(() => formatCode('ft', [4], { letter: 'AB' }), /one capital letter/);
  assert.throws(() => formatCode('ft', [4], { letter: 'a' }), /one capital letter/);
  assert.throws(() => formatCode('req', [1], { letter: 'A' }), /only a feature, a task or a step has one/);
  // The feature and the parent of a code with a letter are named with the letter.
  assert.equal(featureCode('TASK4A.1'), 'FT04A');
  assert.equal(featureCode('STEP4A.1.1'), 'FT04A');
  assert.equal(featureCode('FT04A'), 'FT04A');
  assert.equal(parentCode('STEP4A.1.1'), 'TASK4A.1');
  assert.equal(parentCode('TASK4A.1'), 'FT04A');
  assert.equal(parentCode('FT04A'), null);
});

test('插入：an inserted feature sorts after the feature it follows and before the next one', () => {
  assert.deepEqual(['FT05', 'FT04B', 'FT04', 'FT04A', 'FT03'].sort(compareCodes), ['FT03', 'FT04', 'FT04A', 'FT04B', 'FT05']);
  assert.deepEqual(['STEP4A.1.2', 'TASK4.2', 'STEP4A.1.1', 'TASK4A.1', 'TASK4.1'].sort(compareCodes), ['TASK4.1', 'TASK4.2', 'TASK4A.1', 'STEP4A.1.1', 'STEP4A.1.2']);
  assert.equal(compareCodes('FT04A', 'FT04A'), 0);
  // Codes that are not well formed sort by their text.
  assert.equal(compareCodes('no code', 'FT01') !== 0, true);
});

test('排序：entries of a requirement are compared by their code, a requirement by its sequence number', () => {
  const entry = (kind, code, seq) => ({ kind, code, seq });
  // An inserted feature was registered with the sequence number of the feature it follows; the code decides.
  assert.deepEqual(['FT05', 'FT04B', 'FT04A', 'FT04'].map((code) => entry('ft', code, 4)).sort(compareItems).map((item) => item.code), ['FT04', 'FT04A', 'FT04B', 'FT05']);
  assert.deepEqual([entry('task', 'TASK5.1', 5), entry('task', 'TASK4A.1', 5), entry('task', 'TASK4.1', 4)].sort(compareItems).map((item) => item.code), ['TASK4.1', 'TASK4A.1', 'TASK5.1']);
  assert.deepEqual([entry('step', 'STEP4A.1.2', 2), entry('step', 'STEP4.1.1', 1), entry('step', 'STEP4A.1.1', 1)].sort(compareItems).map((item) => item.code), ['STEP4.1.1', 'STEP4A.1.1', 'STEP4A.1.2']);
  assert.deepEqual([entry('hotfix', 'HOTFIX10', 10), entry('hotfix', 'HOTFIX2', 2)].sort(compareItems).map((item) => item.code), ['HOTFIX2', 'HOTFIX10']);
  // A requirement comes by the sequence number `order` sets — the priority of the moment — and by its code when the numbers are equal or missing.
  assert.deepEqual([entry('req', 'REQ001', 2), entry('req', 'REQ002', 1)].sort(compareItems).map((item) => item.code), ['REQ002', 'REQ001']);
  // A requirement without a sequence number sorts as 0, before the numbered ones, and by its code among its likes.
  assert.deepEqual([entry('req', 'REQ003', null), entry('req', 'REQ002', null), entry('req', 'REQ001', 1)].sort(compareItems).map((item) => item.code), ['REQ002', 'REQ003', 'REQ001']);
  assert.equal(compareItems(entry('req', 'REQ001', undefined), entry('req', 'REQ001', null)), 0);
});

test('插入：the next letter is the one after the largest letter in use', () => {
  assert.equal(nextLetter(new Set()), 'A');
  assert.equal(nextLetter(new Set(['A'])), 'B');
  assert.equal(nextLetter(new Set(['A', 'C'])), 'D');
  const all = new Set(Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index)));
  assert.throws(() => nextLetter(all), /A to Z/);
});

test('插入：the code of a task that was inserted after another one carries a capital letter after its own number, and so do its steps', () => {
  for (const [text, kind, numbers, letter, taskLetter] of [
    ['FT04D', 'ft', [4], 'D', undefined],
    ['TASK4D.5A', 'task', [4, 5], 'D', 'A'],
    ['STEP4D.5A.1', 'step', [4, 5, 1], 'D', 'A'],
    ['TASK12.34B', 'task', [12, 34], undefined, 'B'],
  ]) {
    const code = parseCode(text);
    assert.equal(code.kind, kind);
    assert.deepEqual(code.numbers, numbers);
    assert.equal(code.letter, letter);
    assert.equal(code.taskLetter, taskLetter);
    assert.equal(formatCode(kind, numbers, { letter, taskLetter }), text);
  }
  // A code without a letter of a task has none at all.
  assert.equal('taskLetter' in parseCode('TASK4D.5'), false);
  assert.equal(formatCode('task', [4, 5], { letter: 'D' }), 'TASK4D.5');
  assert.equal(formatCode('step', [4, 5, 1]), 'STEP4.5.1');
  for (const text of ['TASK4D.5AA', 'TASK4D.5a', 'TASK4D.A.5', 'STEP4D.5A', 'STEP4D.5.1A', 'STEP4D.5A.A', 'TASK4D.5A.1']) assert.equal(parseCode(text), null, text);
  assert.throws(() => formatCode('task', [4, 5], { taskLetter: 'AB' }), /one capital letter/);
  assert.throws(() => formatCode('task', [4, 5], { taskLetter: 'a' }), /one capital letter/);
  assert.throws(() => formatCode('ft', [4], { taskLetter: 'A' }), /only a task or a step/);
  assert.throws(() => formatCode('step', [1, 1, 1], { hotfix: true, taskLetter: 'A' }), /only a task or a step/);
  // The task of one of its steps, and the feature of the task, are named with the letters.
  assert.equal(parentCode('STEP4D.5A.1'), 'TASK4D.5A');
  assert.equal(parentCode('TASK4D.5A'), 'FT04D');
  assert.equal(featureCode('STEP4D.5A.1'), 'FT04D');
});

test('插入：a task that was inserted after another one sorts after it and before the next one, with its steps', () => {
  assert.deepEqual(['TASK4D.5A', 'TASK4D.5', 'TASK4D.6', 'TASK4D.5A.1', 'TASK4D.5.1', 'TASK4D.5B'].sort(compareCodes), ['TASK4D.5', 'TASK4D.5.1', 'TASK4D.5A', 'TASK4D.5A.1', 'TASK4D.5B', 'TASK4D.6']);
  // The letter of the feature comes first: every task of `FT04` sorts before every task of `FT04A`.
  assert.deepEqual(['TASK4DA.1', 'TASK4D.5B', 'STEP4D.5B.1', 'TASK4.5A'].sort(compareCodes), ['TASK4.5A', 'TASK4D.5B', 'STEP4D.5B.1', 'TASK4DA.1']);
  assert.equal(compareCodes('TASK4D.5A', 'TASK4D.5A'), 0);
  // A verification step of a Hotfix entry has no letter of a task.
  assert.deepEqual(['HOTFIX1.1', 'TASK1.1A'].sort(compareCodes), ['HOTFIX1.1', 'TASK1.1A']);
  const entry = (kind, code) => ({ kind, code });
  assert.deepEqual([entry('step', 'STEP4D.5A.1'), entry('task', 'TASK4D.6'), entry('task', 'TASK4D.5'), entry('task', 'TASK4D.5A')].sort(compareItems).map((item) => item.code), ['TASK4D.5', 'TASK4D.5A', 'STEP4D.5A.1', 'TASK4D.6']);
});
