// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { STATUSES, statusFromSymbol, statusFromWords } from '../scripts/lib/docs.mjs';
import { STEP_STATUSES, STATUSES as VALUES, symbolOf, wordsOf } from '../scripts/lib/status.mjs';

test('映射：the five symbols are read as their statuses, and ⬜ and ⏳ both mean todo', () => {
  assert.equal(statusFromSymbol('⬜'), 'todo');
  assert.equal(statusFromSymbol('⏳'), 'todo');
  assert.equal(statusFromSymbol('🔶'), 'doing');
  assert.equal(statusFromSymbol('✅'), 'done');
  assert.equal(statusFromSymbol('⛔'), 'blocked');
  assert.equal(statusFromSymbol('⊘'), 'cancelled');
  assert.equal(statusFromSymbol('x'), undefined);
  assert.deepEqual([...STATUSES], ['todo', 'doing', 'done', 'blocked', 'cancelled']);
  assert.equal(VALUES, STATUSES);
});

test('映射：the words of a status are read back in both languages — the same for every kind of entry, in capitals in English, whatever the case they are written in', () => {
  for (const lang of ['zh-CN', 'en-US']) {
    for (const status of STATUSES) {
      assert.equal(statusFromWords(wordsOf(status, lang)), status, `${lang} ${status}`);
      assert.equal(wordsOf(status, lang, { kind: 'hotfix' }), wordsOf(status, lang), `hotfix ${lang} ${status}`);
    }
  }
  // In English every word of a status is written in capitals (Plan decision 93); a word written in lower-case letters names the status all the same.
  assert.deepEqual(STATUSES.map((status) => wordsOf(status, 'en-US')), ['NOT STARTED', 'IN PROGRESS', 'DONE', 'BLOCKED', 'CANCELLED']);
  assert.equal(statusFromWords('in progress'), 'doing');
  assert.equal(statusFromWords('not started (planned)'), 'todo');
  // The words a Hotfix entry used before Plan decision 92 are still read.
  assert.equal(statusFromWords('待排查'), 'todo');
  assert.equal(statusFromWords('Landed'), 'done');
  assert.throws(() => wordsOf('open'), /no word for the status/);
  assert.throws(() => wordsOf('todo', 'fr-FR'), /no word for the status/);
});

test('映射：the symbol of a status, with the second symbol of todo for a feature that has not started', () => {
  assert.equal(symbolOf('todo'), '⬜');
  assert.equal(symbolOf('todo', { todoSymbol: '⏳' }), '⏳');
  assert.equal(symbolOf('doing'), '🔶');
  assert.equal(symbolOf('done'), '✅');
  assert.equal(symbolOf('blocked'), '⛔');
  assert.equal(symbolOf('cancelled'), '⊘');
  assert.throws(() => symbolOf('open'), /unknown status/);
  // A step takes two statuses alone.
  assert.deepEqual([...STEP_STATUSES], ['todo', 'doing', 'done', 'blocked', 'cancelled']);
});
