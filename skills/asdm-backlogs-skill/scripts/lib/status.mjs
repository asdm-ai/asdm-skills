// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The status values of an item, how a document writes them, and the comparison that keeps a document and the tracking store in step.
import { featureCode, kindOfCode } from './codes.mjs';
import { findEntry, parseFeatureDoc, parseHotfixRecord, parseStatusLine, HOTFIX_WORDS, STATUS_SYMBOLS, STATUS_WORDS, STATUSES, TODO_SYMBOL } from './docs.mjs';

export { STATUSES, STATUS_SYMBOLS, STATUS_WORDS, TODO_SYMBOL };
export { parseStatusLine, statusFromSymbol } from './docs.mjs';

/** The statuses a step takes; its checkbox tells them apart. */
export const STEP_STATUSES = ['todo', 'done'];

/** The four results of a comparison between a document and the tracking store. */
export const DECISIONS = ['use-document', 'write-document', 'none', 'conflict'];

/** The label of a status line in the working languages of a suite. */
const LABELS = { 'zh-CN': '状态', 'en-US': 'Status' };

// The bold span of a status inside a line of a document.
const STATUS_SPAN = /\*\*\s*(?:状态|Status)\s*[:：]\s*[^*]*?\*\*/;
// The status is the last field of the line of dates of a Hotfix entry.
const HOTFIX_STATUS_SPAN = /(\*\*(?:状态|Status)\*\*\s*[:：]\s*).*$/;
const CHECKBOX = /^(\s*[-*]\s+)\[( |x|X)\]/;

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

/** A status line as a document writes it, for example `**状态：🔶 进行中**` or `**Status: ✅ Done**`. */
export function formatStatusLine(status, { lang = 'zh-CN', todoSymbol } = {}) {
  const label = LABELS[lang];
  if (label === undefined) throw new RangeError(`unknown language: ${lang}`);
  const colon = lang === 'zh-CN' ? '：' : ': ';
  return `**${label}${colon}${symbolOf(status, { todoSymbol })} ${wordsOf(status, lang)}**`;
}

/** The checkbox of a step: `[ ]` when it is `todo`, `[x]` when it is `done`. */
export function checkboxOf(status) {
  if (status === 'todo') return '[ ]';
  if (status === 'done') return '[x]';
  throw new RangeError(`a step is either todo or done, not ${status}`);
}

/**
 * Replaces line `number` (counted from 1) of a text with what `replace`
 * returns for it. Every other byte of the text stays as it is, the line
 * endings included.
 */
export function replaceLine(text, number, replace) {
  // The capturing group keeps every line ending as an element of its own.
  const parts = text.split(/(\r?\n)/);
  const index = (number - 1) * 2;
  if (!Number.isInteger(number) || number < 1 || index >= parts.length) throw new RangeError(`the document has no line ${number}`);
  parts[index] = replace(parts[index]);
  return parts.join('');
}

function assertStatus(value, name) {
  if (value !== undefined && value !== null && !STATUSES.includes(value)) throw new RangeError(`${name} is not a status: ${value}`);
}

/**
 * Compares the status of an entry in the document with the one in the
 * tracking store, each against the status the document had when they were
 * last in step (the baseline):
 *
 * - only the document changed: `use-document` — the store takes the document's status;
 * - only the store changed: `write-document` — the document takes the store's status;
 * - neither changed: `none`;
 * - both changed and they disagree: `conflict` — nothing is changed until the user decides.
 *
 * Both changed and they agree: `none`. Without a baseline the document
 * decides, as it is where the content lives. When the document's status is
 * unknown, the result is a conflict: nothing can be compared.
 */
export function decideSync(document, baseline, store) {
  for (const [name, value] of [['document', document], ['baseline', baseline], ['store', store]]) assertStatus(value, name);
  if (document === undefined || document === null) return 'conflict';
  if (baseline === undefined || baseline === null) return document === store ? 'none' : 'use-document';
  const documentChanged = document !== baseline;
  const storeChanged = store !== baseline;
  if (!documentChanged && !storeChanged) return 'none';
  if (documentChanged && !storeChanged) return 'use-document';
  if (!documentChanged && storeChanged) return 'write-document';
  return document === store ? 'none' : 'conflict';
}

function lineAt(text, number) {
  return text.split(/\r?\n/)[number - 1];
}

/**
 * Replaces the status span of a line with the status line of `status`; the
 * rest of the line stays. A line that holds no status span is returned as it is.
 */
export function setStatusInLine(line, status, { lang = 'zh-CN', todoSymbol } = {}) {
  if (!STATUSES.includes(status)) throw new RangeError(`unknown status: ${status}`);
  return line.replace(STATUS_SPAN, formatStatusLine(status, { lang, todoSymbol }));
}

/**
 * Writes a status back into a feature document: the status line of a feature
 * or of a task, or the checkbox of a step. Only the target line changes; when
 * the entry already has the status, the text is returned as it is. The
 * document must have the line: a task or a feature without a status line
 * cannot be written to.
 */
export function writeStatus(text, code, status, { lang = 'zh-CN' } = {}) {
  const kind = kindOfCode(code);
  // A Hotfix entry and its verification steps are written into the Hotfix record of the requirement.
  if (kind === 'hotfix' || (kind === 'step' && code.startsWith('HOTFIX'))) return writeHotfixStatus(text, code, status, { lang });
  if (kind !== 'ft' && kind !== 'task' && kind !== 'step') throw new RangeError(`${code} is not the code of a feature, a task or a step`);
  const doc = parseFeatureDoc(text, { code: featureCode(code) });
  const entry = findEntry(doc, code);
  if (!entry) throw new Error(`${code} is not in the document`);
  if (kind === 'step') {
    if (!STEP_STATUSES.includes(status)) throw new RangeError(`a step is either todo or done, not ${status}`);
    if (entry.status === status) return text;
    return replaceLine(text, entry.line, (line) => line.replace(CHECKBOX, `$1${checkboxOf(status)}`));
  }
  if (!STATUSES.includes(status)) throw new RangeError(`unknown status: ${status}`);
  if (entry.statusLine === null) throw new Error(`${code} has no status line in the document`);
  if (entry.status === status) return text;
  const current = parseStatusLine(lineAt(text, entry.statusLine));
  // A feature that has not started is marked `⏳`; any other entry keeps the symbol of `todo` its line has.
  const todoSymbol = kind === 'ft' || current?.symbol === TODO_SYMBOL ? TODO_SYMBOL : '⬜';
  return replaceLine(text, entry.statusLine, (line) => setStatusInLine(line, status, { lang, todoSymbol }));
}

/**
 * Writes a status back into the Hotfix record of a requirement: the status
 * words at the end of the line of dates of an entry, or the checkbox of a
 * verification step. Only the target line changes; when the entry already
 * has the status, the text is returned as it is. An entry without the line
 * that states its status cannot be written to.
 */
function writeHotfixStatus(text, code, status, { lang }) {
  const record = parseHotfixRecord(text);
  const entry = findEntry(record, code);
  if (!entry) throw new Error(`${code} is not in the Hotfix record`);
  if (entry.kind === 'step') {
    if (!STEP_STATUSES.includes(status)) throw new RangeError(`a step is either todo or done, not ${status}`);
    if (entry.status === status) return text;
    return replaceLine(text, entry.line, (line) => line.replace(CHECKBOX, `$1${checkboxOf(status)}`));
  }
  if (!STATUSES.includes(status)) throw new RangeError(`unknown status: ${status}`);
  if (entry.statusLine === null) throw new Error(`${code} has no line in the Hotfix record that states its status`);
  if (entry.status === status) return text;
  return replaceLine(text, entry.statusLine, (line) => line.replace(HOTFIX_STATUS_SPAN, `$1${symbolOf(status)} ${wordsOf(status, lang, { kind: 'hotfix' })}`));
}
