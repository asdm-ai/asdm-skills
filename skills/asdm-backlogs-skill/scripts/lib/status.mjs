// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The status values of an entry and the words and symbols the page and the reports state them with. A status lives in the frontmatter of the document of its entry — or, for a step, in its checkbox —; the commands that change it are in `cli-status.mjs`.
import { STATUS_WORDS, STATUSES, STATUS_SYMBOLS, STEP_MARKS, TODO_SYMBOL, stepMarkOf, stepStatusOfMark } from './docs.mjs';

export { STATUSES, STATUS_SYMBOLS, STATUS_WORDS, STEP_MARKS, TODO_SYMBOL, stepMarkOf, stepStatusOfMark };

/** The statuses a step takes — the five every entry takes (Plan decision 92); a step states them with the character in the brackets of its line. */
export const STEP_STATUSES = STATUSES;

/**
 * The word of a status in a working language, `zh-CN` by default — the same
 * for every entry since Plan decision 92; `kind` is taken for callers that
 * still pass it.
 */
export function wordsOf(status, lang = 'zh-CN') {
  const words = STATUS_WORDS[lang];
  const word = words?.[status];
  if (word === undefined) throw new RangeError(`no word for the status ${status} in ${lang}`);
  return word;
}

/**
 * The symbol of a status. `todo` has two: `⬜` for a task and `⏳` for a
 * feature that has not started; `todoSymbol` names the one to use and
 * defaults to `⬜`.
 */
/**
 * The label of a status as the commands, the reports and the progress
 * summary of a Plan state it: the symbol of the status and its word; with a
 * sub-status, the word of the status, a middle dot and the text of the
 * sub-status (Plan decisions 92 and 93). Not started is ⬜ for every entry.
 */
export function statusLabelOf(status, lang = 'zh-CN', { substatus = null, substatusText = null } = {}) {
  const word = wordsOf(status, lang);
  return `${symbolOf(status)} ${substatus ? `${word} · ${substatusText ?? substatus}` : word}`;
}

export function symbolOf(status, { todoSymbol } = {}) {
  if (status === 'todo') return todoSymbol === TODO_SYMBOL ? TODO_SYMBOL : '⬜';
  const symbol = STATUS_SYMBOLS[status];
  if (symbol === undefined) throw new RangeError(`unknown status: ${status}`);
  return symbol;
}
