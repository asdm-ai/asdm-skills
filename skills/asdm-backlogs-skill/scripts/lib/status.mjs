// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The status values of an entry and the words and symbols the page and the reports state them with. A status lives in the frontmatter of the document of its entry — or, for a step, in its checkbox —; the commands that change it are in `cli-status.mjs`.
import { HOTFIX_WORDS, STATUS_WORDS, STATUSES, STATUS_SYMBOLS, STEP_MARKS, TODO_SYMBOL, stepMarkOf, stepStatusOfMark } from './docs.mjs';

export { STATUSES, STATUS_SYMBOLS, STATUS_WORDS, STEP_MARKS, TODO_SYMBOL, stepMarkOf, stepStatusOfMark };

/** The statuses a step takes — the five every entry takes (Plan decision 92); a step states them with the character in the brackets of its line. */
export const STEP_STATUSES = STATUSES;

/** The word of a status in a working language, `zh-CN` by default; a Hotfix entry (`kind`) states the status with its own words — 待排查, 修复中, 已落位. */
export function wordsOf(status, lang = 'zh-CN', { kind } = {}) {
  const words = kind === 'hotfix' ? HOTFIX_WORDS[lang] : STATUS_WORDS[lang];
  const word = words?.[status];
  if (word === undefined) throw new RangeError(`no word for the status ${status} in ${lang}`);
  return word;
}

/**
 * The symbol of a status. `todo` has two: `⬜` for a task and `⏳` for a
 * feature that has not started; `todoSymbol` names the one to use and
 * defaults to `⬜`.
 */
export function symbolOf(status, { todoSymbol } = {}) {
  if (status === 'todo') return todoSymbol === TODO_SYMBOL ? TODO_SYMBOL : '⬜';
  const symbol = STATUS_SYMBOLS[status];
  if (symbol === undefined) throw new RangeError(`unknown status: ${status}`);
  return symbol;
}
