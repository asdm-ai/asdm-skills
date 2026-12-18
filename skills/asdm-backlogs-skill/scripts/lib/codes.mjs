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
const SEQUENCE = '[1-9]\\d*';
const FEATURE = '(?:0[1-9]|[1-9]\\d)';
const FEATURE_INSIDE = '[1-9]\\d?';
const PATTERN = {
  req: /^REQ(\d{3})$/,
  ft: new RegExp(`^FT(${FEATURE})$`),
  task: new RegExp(`^TASK(${FEATURE_INSIDE})\\.(${SEQUENCE})$`),
  step: new RegExp(`^STEP(${FEATURE_INSIDE})\\.(${SEQUENCE})\\.(${SEQUENCE})$`),
};

/** How many numbers each kind takes. */
const COUNT = { req: 1, ft: 1, task: 2, step: 3 };

function isPositiveInteger(value) {
  return Number.isInteger(value) && value >= 1;
}

/**
 * Parses a code into its kind and its numbers, or `null` when the text is not
 * a well-formed code. `REQ000` is well formed: it is the suite itself, and its
 * number is reserved.
 */
export function parseCode(text) {
  if (typeof text !== 'string') return null;
  for (const kind of KINDS) {
    const match = PATTERN[kind].exec(text);
    if (match) return { kind, numbers: match.slice(1).map(Number) };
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
 * positive integers, except the reserved `0` of a requirement.
 */
export function formatCode(kind, numbers) {
  if (!KINDS.includes(kind)) throw new RangeError(`unknown kind: ${kind}`);
  if (!Array.isArray(numbers) || numbers.length !== COUNT[kind]) throw new RangeError(`a ${kind} code takes ${COUNT[kind]} number(s)`);
  const reserved = kind === 'req' && numbers[0] === RESERVED_REQ_NO;
  if (!reserved && !numbers.every(isPositiveInteger)) throw new RangeError(`the numbers of a code are positive integers: ${numbers.join('.')}`);
  const width = kind === 'req' ? 3 : kind === 'ft' ? 2 : 0;
  const digits = numbers.map((number) => String(number).padStart(width, '0'));
  const leading = Math.max(width, 2);
  if (digits[0].length > leading) throw new RangeError(`the first number of a ${kind} code has ${leading} digits at most: ${numbers[0]}`);
  return PREFIX[kind] + digits.join('.');
}

/** The code of the feature document that holds a feature, a task or a step; `null` for a requirement. */
export function featureCode(text) {
  const code = parseCode(text);
  if (!code || code.kind === 'req') return null;
  return formatCode('ft', [code.numbers[0]]);
}

/**
 * The code of the level above inside a document: the task of a step, the
 * feature of a task. `null` for a feature (its requirement is the directory)
 * and for a requirement.
 */
export function parentCode(text) {
  const code = parseCode(text);
  if (!code || code.kind === 'req' || code.kind === 'ft') return null;
  return formatCode(code.kind === 'step' ? 'task' : 'ft', code.numbers.slice(0, -1));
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
