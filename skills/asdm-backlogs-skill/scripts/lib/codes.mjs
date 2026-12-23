// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The four kinds of codes of a requirement suite: parsing, formatting and allocation.
import { transaction } from './schema.mjs';

/** The kinds of an item, from the top level down. */
export const KINDS = ['req', 'ft', 'task', 'step', 'hotfix'];

/** The number of the requirement suite that describes this mechanism; it is never allocated. */
export const RESERVED_REQ_NO = 0;

/** The prefix of each kind; the digits follow it. */
const PREFIX = { req: 'REQ', ft: 'FT', task: 'TASK', step: 'STEP', hotfix: 'HOTFIX' };

// Every number is at least 1 and has no leading zero, except the reserved `0`
// of the requirement suite `REQ000`. A feature is written with two digits, so
// its number is at most 99; inside the code of a task or of a step the feature
// is named without padding (`TASK2.1` belongs to `FT02`). The sequence of a task
// or of a step is written without padding.
//
// A feature that was inserted after another one carries a capital letter after
// its number — `FT04A` follows `FT04` — and so do its tasks and steps
// (`TASK4A.1`, `STEP4A.1.1`). A task that was inserted after another one carries
// a capital letter after its own number — `TASK4D.5A` follows `TASK4D.5` and
// precedes `TASK4D.6` — and so do its steps (`STEP4D.5A.1`). One letter at most
// in each place, so at most 26 features, and at most 26 tasks of one feature,
// can be inserted at one place.
const SEQUENCE = '([1-9]\\d*)';
const FEATURE = '(?:0[1-9]|[1-9]\\d)';
const FEATURE_INSIDE = '[1-9]\\d?';
const LETTER = '([A-Z]?)';

// How each kind of code is read: for every way to write it, the pattern with
// the numbers in order and the group of the letter when there is one. A step
// is written `STEP1.1.1` in the document of its task, or `HOTFIX1.1` as the
// verification step of a Hotfix entry; an entry itself is `HOTFIX1`. The group
// of the letter of an inserted task follows the letter of its feature.
const PATTERNS = {
  req: [{ pattern: /^REQ(\d{3})$/, numbers: [1] }],
  ft: [{ pattern: new RegExp(`^FT(${FEATURE})${LETTER}$`), numbers: [1], letter: 2 }],
  task: [{ pattern: new RegExp(`^TASK(${FEATURE_INSIDE})${LETTER}\\.${SEQUENCE}([A-Z]?)$`), numbers: [1, 3], letter: 2, taskLetter: 4 }],
  step: [
    { pattern: new RegExp(`^STEP(${FEATURE_INSIDE})${LETTER}\\.${SEQUENCE}([A-Z]?)\\.${SEQUENCE}$`), numbers: [1, 3, 5], letter: 2, taskLetter: 4 },
    { pattern: /^HOTFIX([1-9]\d*)\.([1-9]\d*)$/, numbers: [1, 2], hotfix: true },
  ],
  hotfix: [{ pattern: /^HOTFIX([1-9]\d*)$/, numbers: [1] }],
};

/** How many numbers each kind takes; the verification step of a Hotfix entry takes two. */
const COUNT = { req: 1, ft: 1, task: 2, step: 3, hotfix: 1, 'hotfix-step': 2 };

function isPositiveInteger(value) {
  return Number.isInteger(value) && value >= 1;
}

/**
 * Parses a code into its kind and its numbers — for the code of an inserted
 * feature or of one of its tasks or steps, with the letter that follows the
 * number of the feature (`letter`), and for the code of an inserted task or of
 * one of its steps, with the letter that follows the number of the task
 * (`taskLetter`) — or `null` when the text is not a well-formed code. `REQ000`
 * is well formed: it is the suite itself, and its number is reserved.
 */
export function parseCode(text) {
  if (typeof text !== 'string') return null;
  for (const kind of KINDS) {
    for (const { pattern, numbers, letter, taskLetter, hotfix } of PATTERNS[kind]) {
      const match = pattern.exec(text);
      if (!match) continue;
      const code = { kind, numbers: numbers.map((group) => Number(match[group])) };
      if (hotfix) code.hotfix = true;
      else if (match[letter]) code.letter = match[letter];
      if (!hotfix && match[taskLetter]) code.taskLetter = match[taskLetter];
      return code;
    }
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
 * inserted feature, or of one of its tasks or steps, takes the letter of the
 * feature; the code of an inserted task, or of one of its steps, takes the
 * letter of the task as well.
 */
export function formatCode(kind, numbers, { letter, taskLetter, hotfix = false } = {}) {
  const shape = hotfix && kind === 'step' ? 'hotfix-step' : kind;
  if (!KINDS.includes(kind)) throw new RangeError(`unknown kind: ${kind}`);
  if (hotfix && kind !== 'step') throw new RangeError('only a step can be the verification step of a Hotfix entry');
  if (letter !== undefined && (kind !== 'ft' && kind !== 'task' && kind !== 'step' || !/^[A-Z]$/.test(letter))) throw new RangeError('the letter of an inserted feature is one capital letter, and only a feature, a task or a step has one');
  if (taskLetter !== undefined && (hotfix || (kind !== 'task' && kind !== 'step') || !/^[A-Z]$/.test(taskLetter))) throw new RangeError('the letter of an inserted task is one capital letter, and only a task or a step has one');
  if (!Array.isArray(numbers) || numbers.length !== COUNT[shape]) throw new RangeError(`a ${shape} code takes ${COUNT[shape]} number(s)`);
  const reserved = kind === 'req' && numbers[0] === RESERVED_REQ_NO;
  if (!reserved && !numbers.every(isPositiveInteger)) throw new RangeError(`the numbers of a code are positive integers: ${numbers.join('.')}`);
  const prefix = hotfix ? PREFIX.hotfix : PREFIX[kind];
  const width = kind === 'req' ? 3 : kind === 'ft' ? 2 : 0;
  const digits = numbers.map((number) => String(number).padStart(width, '0'));
  const leading = Math.max(width, 2);
  if (!hotfix && digits[0].length > leading) throw new RangeError(`the first number of a ${kind} code has ${leading} digits at most: ${numbers[0]}`);
  const rest = digits.slice(1).map((digit) => `.${digit}`);
  if (taskLetter !== undefined) rest[0] += taskLetter;
  return prefix + digits[0] + (letter ?? '') + rest.join('');
}

/**
 * The code of the feature a feature, a task or a step belongs to — with the
 * letter of an inserted feature when there is one; `null` for a requirement.
 */
export function featureCode(text) {
  const code = parseCode(text);
  // A Hotfix entry and its verification steps are held by the Hotfix record, not by a feature document.
  if (!code || code.kind === 'req' || code.kind === 'hotfix' || code.hotfix) return null;
  return formatCode('ft', [code.numbers[0]], { letter: code.letter });
}

/**
 * The code of the level above inside a document: the task of a step, the
 * feature of a task, the Hotfix entry of its verification step. `null` for a
 * feature, for a Hotfix entry (its requirement is the directory) and for a
 * requirement. The step of an inserted task names that task with its letter.
 */
export function parentCode(text) {
  const code = parseCode(text);
  if (!code || code.kind === 'req' || code.kind === 'ft' || code.kind === 'hotfix') return null;
  if (code.hotfix) return formatCode('hotfix', code.numbers.slice(0, -1));
  return formatCode(code.kind === 'step' ? 'task' : 'ft', code.numbers.slice(0, -1), { letter: code.letter, taskLetter: code.kind === 'step' ? code.taskLetter : undefined });
}

/** Where a letter sorts among the features — or the tasks — of one number: `A` comes after no letter and before `B`. */
function letterIndex(letter) {
  return letter ? letter.charCodeAt(0) - '@'.charCodeAt(0) : 0;
}

/**
 * Compares two codes by the order of their levels: by the first number, then
 * by the letter that marks an inserted feature, then by the numbers that
 * follow — and, after the number of a task, by the letter that marks an
 * inserted task. `FT04` comes before `FT04A`, which comes before `FT04B` and
 * before `FT05`; the tasks of `FT04` come before those of `FT04A`; `TASK4D.5`
 * comes before `TASK4D.5A`, which comes before `TASK4D.5B` and before
 * `TASK4D.6`. Codes that are not well formed sort by their text.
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
    // The letter of an inserted task sorts after the number of the task and before the number of a step.
    if (index === 1 && !left.hotfix && !right.hotfix) {
      const byTaskLetter = letterIndex(left.taskLetter) - letterIndex(right.taskLetter);
      if (byTaskLetter !== 0) return byTaskLetter;
    }
  }
  return left.numbers.length - right.numbers.length;
}

/**
 * Compares two entries of the tracking store — rows that carry a kind, a
 * code and a sequence number — in the order the board and `list` show them.
 * A requirement comes by its sequence number, which `order` sets as the
 * priority of the moment, and by its code when the numbers are equal or
 * missing. Every other entry comes by `compareCodes`, whatever sequence
 * number it was registered with: a feature that was inserted after another
 * one (`FT04A`) then follows that feature and precedes the next one, as do
 * its tasks and steps.
 */
export function compareItems(a, b) {
  if (a.kind === 'req' && b.kind === 'req') return (a.seq ?? 0) - (b.seq ?? 0) || compareCodes(a.code, b.code);
  return compareCodes(a.code, b.code);
}

/**
 * The letter for a feature, or for a task, that is inserted after the ones of
 * one number: the one after the largest letter in `used`, `A` when there is
 * none — a letter is not handed out twice. An error when `Z` is taken.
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
