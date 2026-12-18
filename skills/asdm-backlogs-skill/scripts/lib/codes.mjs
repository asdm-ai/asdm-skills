// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The four kinds of codes of a requirement suite: parsing, formatting and allocation.
import { transaction } from './schema.mjs';

/** The kinds of an item, from the top level down. */
export const KINDS = ['req', 'ft', 'task', 'step'];

/** The number of the requirement suite that describes this mechanism; it is never allocated. */
export const RESERVED_REQ_NO = 0;

/** The prefix of each kind; the digits follow it. */
const PREFIX = { req: 'REQ', ft: 'FT', task: 'TASK', step: 'STEP' };

// Every number is at least 1 and has no leading zero, except the reserved `0`
// of the requirement suite `REQ000`. A feature is written with two digits, so
// its number is at most 99; inside the code of a task or of a step the feature
// is named without padding (`TASK2.1` belongs to `FT02`). The sequence of a task
// or of a step is written without padding.
//
// A feature that was inserted after another one carries a capital letter after
// its number — `FT04A` follows `FT04` — and so do its tasks and steps
// (`TASK4A.1`, `STEP4A.1.1`). One letter at most, so at most 26 features can be
// inserted at one place.
const SEQUENCE = '([1-9]\\d*)';
const FEATURE = '(?:0[1-9]|[1-9]\\d)';
const FEATURE_INSIDE = '[1-9]\\d?';
const LETTER = '([A-Z]?)';

// How each kind of code is read: the pattern, with the numbers in order, and the group of the letter when there is one.
const PATTERNS = {
  req: { pattern: /^REQ(\d{3})$/, numbers: [1] },
  ft: { pattern: new RegExp(`^FT(${FEATURE})${LETTER}$`), numbers: [1], letter: 2 },
  task: { pattern: new RegExp(`^TASK(${FEATURE_INSIDE})${LETTER}\\.${SEQUENCE}$`), numbers: [1, 3], letter: 2 },
  step: { pattern: new RegExp(`^STEP(${FEATURE_INSIDE})${LETTER}\\.${SEQUENCE}\\.${SEQUENCE}$`), numbers: [1, 3, 4], letter: 2 },
};

/** How many numbers each kind takes. */
const COUNT = { req: 1, ft: 1, task: 2, step: 3 };

function isPositiveInteger(value) {
  return Number.isInteger(value) && value >= 1;
}

/**
 * Parses a code into its kind and its numbers — and, for the code of an
 * inserted feature or of one of its tasks or steps, the letter that follows
 * the number of the feature — or `null` when the text is not a well-formed
 * code. `REQ000` is well formed: it is the suite itself, and its number is
 * reserved.
 */
export function parseCode(text) {
  if (typeof text !== 'string') return null;
  for (const kind of KINDS) {
    const { pattern, numbers, letter } = PATTERNS[kind];
    const match = pattern.exec(text);
    if (!match) continue;
    const code = { kind, numbers: numbers.map((group) => Number(match[group])) };
    if (match[letter] !== undefined && letter !== undefined) code.letter = match[letter] || undefined;
    if (code.letter === undefined) delete code.letter;
    return code;
  }
  return null;
}

/** The kind of a code, or `null` when the text is not a well-formed code. */
export function kindOfCode(text) {
  return parseCode(text)?.kind ?? null;
}

/** Parses a code and throws when the text is not a well-formed code. */
export function mustParseCode(text) {
  const code = parseCode(text);
  if (!code) throw new TypeError(`not a code: ${String(text)}`);
  return code;
}

/**
 * Formats a code from its kind and its numbers: a requirement takes one
 * number, a feature one, a task two and a step three. The numbers are
 * positive integers, except the reserved `0` of a requirement. The code of an
 * inserted feature, or of one of its tasks or steps, takes the letter as well.
 */
export function formatCode(kind, numbers, { letter } = {}) {
  if (!KINDS.includes(kind)) throw new RangeError(`unknown kind: ${kind}`);
  if (letter !== undefined && (kind === 'req' || !/^[A-Z]$/.test(letter))) throw new RangeError('the letter of an inserted feature is one capital letter, and a requirement has none');
  if (!Array.isArray(numbers) || numbers.length !== COUNT[kind]) throw new RangeError(`a ${kind} code takes ${COUNT[kind]} number(s)`);
  const reserved = kind === 'req' && numbers[0] === RESERVED_REQ_NO;
  if (!reserved && !numbers.every(isPositiveInteger)) throw new RangeError(`the numbers of a code are positive integers: ${numbers.join('.')}`);
  const width = kind === 'req' ? 3 : kind === 'ft' ? 2 : 0;
  const digits = numbers.map((number) => String(number).padStart(width, '0'));
  const leading = Math.max(width, 2);
  if (digits[0].length > leading) throw new RangeError(`the first number of a ${kind} code has ${leading} digits at most: ${numbers[0]}`);
  return PREFIX[kind] + digits[0] + (letter ?? '') + digits.slice(1).map((digit) => `.${digit}`).join('');
}

/**
 * The code of the feature document that holds a feature, a task or a step —
 * with the letter of an inserted feature when there is one; `null` for a
 * requirement.
 */
export function featureCode(text) {
  const code = parseCode(text);
  if (!code || code.kind === 'req') return null;
  return formatCode('ft', [code.numbers[0]], { letter: code.letter });
}

/**
 * The code of the level above inside a document: the task of a step, the
 * feature of a task. `null` for a feature (its requirement is the directory)
 * and for a requirement.
 */
export function parentCode(text) {
  const code = parseCode(text);
  if (!code || code.kind === 'req' || code.kind === 'ft') return null;
  return formatCode(code.kind === 'step' ? 'task' : 'ft', code.numbers.slice(0, -1), { letter: code.letter });
}

/** Where a letter sorts among the features of one number: `A` comes after no letter and before `B`. */
function letterIndex(letter) {
  return letter ? letter.charCodeAt(0) - '@'.charCodeAt(0) : 0;
}

/**
 * Compares two codes by the order of their levels: by the first number, then
 * by the letter that marks an inserted feature, then by the numbers that
 * follow. `FT04` comes before `FT04A`, which comes before `FT04B` and before
 * `FT05`; the tasks of `FT04` come before those of `FT04A`. Codes that are
 * not well formed sort by their text.
 */
export function compareCodes(a, b) {
  const left = parseCode(a);
  const right = parseCode(b);
  if (!left || !right) return String(a).localeCompare(String(b));
  if (left.numbers[0] !== right.numbers[0]) return left.numbers[0] - right.numbers[0];
  const byLetter = letterIndex(left.letter) - letterIndex(right.letter);
  if (byLetter !== 0) return byLetter;
  const shorter = Math.min(left.numbers.length, right.numbers.length);
  for (let index = 1; index < shorter; index += 1) {
    if (left.numbers[index] !== right.numbers[index]) return left.numbers[index] - right.numbers[index];
  }
  return left.numbers.length - right.numbers.length;
}

/**
 * The letter for a feature that is inserted after the features of one number:
 * the one after the largest letter in `used`, `A` when there is none — a
 * letter is not handed out twice. An error when `Z` is taken.
 */
export function nextLetter(used) {
  const largest = [...used].reduce((size, letter) => Math.max(size, letterIndex(letter)), 0);
  if (largest >= 26) throw new RangeError('every letter from A to Z is taken by features inserted at this place');
  return String.fromCharCode('@'.charCodeAt(0) + largest + 1);
}

function largest(db, sql, parameters) {
  const row = db.prepare(sql).get(...parameters);
  return row?.largest ?? 0;
}

/**
 * The next requirement number: the largest number ever allocated plus one,
 * read inside a transaction that holds the write lock until it ends. A
 * number that was allocated is not handed out twice, not even after its
 * record was deleted.
 */
export function nextReqNo(db) {
  return transaction(db, () => largest(db, "SELECT MAX(CAST(SUBSTR(code, 4) AS INTEGER)) AS largest FROM item WHERE kind = 'req'", []) + 1);
}

/**
 * The next feature number inside the requirement `rootId`: the largest number
 * ever allocated there plus one, read inside a transaction that holds the
 * write lock until it ends.
 */
export function nextFtNo(db, rootId) {
  return transaction(db, () => largest(db, "SELECT MAX(CAST(SUBSTR(code, 3) AS INTEGER)) AS largest FROM item WHERE kind = 'ft' AND root_id = ?", [rootId]) + 1);
}
