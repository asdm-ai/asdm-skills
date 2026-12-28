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

test('映射：the words of a status are read back in both languages, with the words of a Hotfix entry', () => {
  for (const lang of ['zh-CN', 'en-US']) {
    for (const status of STATUSES) {
      assert.equal(statusFromWords(wordsOf(status, lang)), status, `${lang} ${status}`);
      assert.equal(statusFromWords(wordsOf(status, lang, { kind: 'hotfix' })), status, `hotfix ${lang} ${status}`);
    }
  }
  // A Hotfix entry states its status with its own words.
  assert.equal(wordsOf('doing', 'zh-CN', { kind: 'hotfix' }), '修复中');
  assert.equal(wordsOf('done', 'en-US', { kind: 'hotfix' }), 'Landed');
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
