// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The frontmatter of a document of a requirement suite: a mapping written in a restricted YAML between two lines `---`. The skill reads it and writes it itself; no third-party parser is involved.
import { isDeepStrictEqual } from 'node:util';
import { FIELD_ORDER } from './dictionary.mjs';

/**
 * The highest version of the frontmatter structure this skill reads and
 * writes. A document whose `schema` is higher was written by a newer skill;
 * this skill reads it but does not write it.
 */
export const SUPPORTED_SCHEMA = 1;

/**
 * A frontmatter that is not in the subset this skill reads, or that this
 * skill does not write. `code` names the rule; `line` is the line of the
 * document the problem is on, or `null` when it is not on one line.
 */
export class FrontmatterError extends Error {
  constructor(code, message, line = null) {
    super(line === null ? message : `${message} (line ${line})`);
    this.name = 'FrontmatterError';
    this.code = code;
    this.line = line;
  }
}

// The subset: a block mapping of `key: value` lines, a block list with one
// item on a line, and scalars — strings in double or single quotes, or plain.
// A mapping or a list can stand below a key, and a mapping or a list can be
// an item of a list. `[]` and `{}` alone write an empty list and an empty
// mapping, which have no form with one item on a line.
//
// What is refused, with the line it is on: anchors, aliases, tags, block
// scalars and every value that spans several lines, collections in brackets
// and braces, comments, a tab in the indentation and a key that appears
// twice.
//
// A plain scalar is `true`, `false` or `null`, a number — only when its text
// is the way this skill writes numbers, so that `1.10` stays `1.10` — or a
// string.

/** A key is written without quotes: letters, digits, underscores and hyphens. */
const KEY = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** A line of a mapping: the key, a colon, and the value when it stands on the line. */
const KEY_LINE = /^([A-Za-z_][A-Za-z0-9_-]*):(?:\s+(.*))?$/;

const INTEGER = /^-?(0|[1-9]\d*)$/;
const DECIMAL = /^-?(0|[1-9]\d*)\.\d+$/;

/** The escapes of a double-quoted string that stand for one character. */
const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', '0': '\0' };

/** The characters this skill writes as a short escape. */
const SHORT_ESCAPES = { '\b': '\\b', '\t': '\\t', '\n': '\\n', '\f': '\\f', '\r': '\\r' };

/** The line endings of a document: that of its first line. */
function lineEnding(text) {
  const first = /\r\n|\n/.exec(text);
  return first !== null && first[0] === '\r\n' ? '\r\n' : '\n';
}

/** Whether the content of a line starts a list item. */
function isDash(content) {
  return content === '-' || /^-\s/.test(content);
}

function isMapping(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

/**
 * Reads a scalar: a quoted string, or a plain scalar. `line` is the line the
 * scalar is on, for the error; it is left out when a number is checked as it
 * is written.
 */
function readScalar(text, line) {
  const first = text[0];
  if (first === '"' || first === "'") return readQuoted(text, line);
  const refused = { '&': 'an anchor', '*': 'an alias', '!': 'a tag', '|': 'a block scalar', '>': 'a block scalar' }[first];
  if (refused !== undefined) throw new FrontmatterError('outside_subset', `${refused} is not supported: the frontmatter holds scalars, mappings and lists only`, line);
  if (first === '[' || first === '{') {
    if (text === '[]' || text === '{}') return first === '[' ? [] : {};
    throw new FrontmatterError('outside_subset', 'a list or a mapping in brackets is not supported: write one item on a line', line);
  }
  if ('%@`,]}'.includes(first) || text.startsWith('? ') || text.startsWith(': ')) throw new FrontmatterError('outside_subset', `a plain scalar cannot start with ${JSON.stringify(first)}`, line);
  if (/:\s/.test(text) || text.endsWith(':')) throw new FrontmatterError('syntax', 'a plain scalar cannot contain ": " or end with a colon: put the value in quotes', line);
  if (text.includes(' #')) throw new FrontmatterError('outside_subset', 'comments are not supported in the frontmatter', line);
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (text === 'null') return null;
  if (INTEGER.test(text)) return Number(text);
  if (DECIMAL.test(text)) {
    const number = Number(text);
    return String(number) === text ? number : text;
  }
  return text;
}

/** Reads a string in double or single quotes; it ends on the line it starts on. */
function readQuoted(text, line) {
  const quote = text[0];
  let value = '';
  for (let index = 1; index < text.length; index += 1) {
    const char = text[index];
    if (char === quote) {
      // A single quote inside a string in single quotes is written twice.
      if (quote === "'" && text[index + 1] === "'") {
        value += quote;
        index += 1;
        continue;
      }
      if (text.slice(index + 1).trim() !== '') throw new FrontmatterError('syntax', 'text follows the closing quote', line);
      return value;
    }
    // Inside single quotes a backslash is a character.
    if (char !== '\\' || quote === "'") {
      value += char;
      continue;
    }
    const next = text[index + 1];
    if (Object.hasOwn(ESCAPES, next)) {
      value += ESCAPES[next];
      index += 1;
      continue;
    }
    const width = next === 'x' ? 2 : next === 'u' ? 4 : next === 'U' ? 8 : 0;
    const digits = width === 0 ? '' : text.slice(index + 2, index + 2 + width);
    const point = width === 0 ? NaN : Number.parseInt(digits, 16);
    if (width === 0 || !/^[0-9a-fA-F]+$/.test(digits) || point > 0x10ffff) throw new FrontmatterError('syntax', `the escape \\${next ?? ''} is not supported`, line);
    value += String.fromCodePoint(point);
    index += 1 + width;
  }
  throw new FrontmatterError('multiline', 'the closing quote is missing: a string does not span several lines', line);
}

/** Writes a string in double quotes; the characters that cannot stand as they are become escapes. */
function quote(value) {
  let text = '"';
  for (const char of value) {
    const point = char.codePointAt(0);
    if (char === '"') text += '\\"';
    else if (char === '\\') text += '\\\\';
    else if (SHORT_ESCAPES[char] !== undefined) text += SHORT_ESCAPES[char];
    else if (point < 0x20 || (point >= 0x7f && point <= 0x9f) || point === 0x2028 || point === 0x2029 || (point >= 0xd800 && point <= 0xdfff)) text += `\\u${point.toString(16).padStart(4, '0')}`;
    else text += char;
  }
  return `${text}"`;
}

/** The text of a scalar as this skill writes it; a value that cannot be written is an error. */
function scalarText(value) {
  if (value === null || value === true || value === false) return String(value);
  if (typeof value === 'number') {
    const text = String(value);
    // What is written reads back as the same number, or it is not written.
    if (!Number.isFinite(value) || readScalar(text, null) !== value) throw new TypeError(`the number ${text} cannot be written in the frontmatter`);
    return text;
  }
  if (typeof value === 'string') return quote(value);
  throw new TypeError(`a value of type ${value === undefined ? 'undefined' : typeof value} cannot be written in the frontmatter`);
}

/** One line of the block between the fences. */
class Line {
  constructor(text, index, number) {
    this.index = index;
    this.number = number;
    this.indent = 0;
    while (this.indent < text.length && text[this.indent] === ' ') this.indent += 1;
    if (text[this.indent] === '\t') throw new FrontmatterError('tab', 'the indentation is made of spaces, not of tabs', number);
    this.text = text.trimEnd();
    this.content = text.slice(this.indent).trimEnd();
    this.blank = this.content === '';
  }
}

/** Reads the lines of the block between the fences into mappings, lists and scalars. */
class Reader {
  constructor(lines) {
    this.lines = lines;
    this.index = 0;
    this.onStart = null;
  }

  /** The next line that is not blank — the blank lines before it are passed — or `null` at the end. */
  peek() {
    while (this.index < this.lines.length && this.lines[this.index].blank) this.index += 1;
    return this.lines[this.index] ?? null;
  }

  /** The mapping or the list whose lines are indented by `indent`; the current line is its first. */
  readBlock(indent) {
    const line = this.peek();
    if (line.content.startsWith('#')) throw new FrontmatterError('outside_subset', 'comments are not supported in the frontmatter', line.number);
    if (!isDash(line.content) && !KEY_LINE.test(line.content)) throw new FrontmatterError('multiline', 'a value on the line below its key is not supported: write it after the colon', line.number);
    return isDash(line.content) ? this.readSequence(indent) : this.readMapping(indent);
  }

  /** The block below a key or a dash that has no value on its own line; `null` when no line is indented more than `parent`. */
  readBelow(parent) {
    const line = this.peek();
    if (line === null || line.indent <= parent) return null;
    return this.readBlock(line.indent);
  }

  readMapping(indent) {
    const mapping = {};
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent < indent) return mapping;
      if (line.indent > indent) throw new FrontmatterError('indentation', 'this line is indented more than the entries it follows', line.number);
      if (isDash(line.content)) throw new FrontmatterError('syntax', 'an item of a list cannot stand in a mapping: write the list below the key', line.number);
      if (line.content.startsWith('#')) throw new FrontmatterError('outside_subset', 'comments are not supported in the frontmatter', line.number);
      const match = KEY_LINE.exec(line.content);
      if (!match) throw new FrontmatterError('syntax', 'expected `key: value`', line.number);
      const [, key, inline] = match;
      if (key === '__proto__') throw new FrontmatterError('syntax', 'the key `__proto__` is not allowed', line.number);
      if (Object.hasOwn(mapping, key)) throw new FrontmatterError('duplicate_key', `the key "${key}" appears twice`, line.number);
      if (indent === 0 && this.onStart !== null) this.onStart(key, line);
      this.index += 1;
      if (inline === undefined) {
        mapping[key] = this.readBelow(indent);
        continue;
      }
      mapping[key] = readScalar(inline, line.number);
      const below = this.peek();
      if (below !== null && below.indent > indent) throw new FrontmatterError('multiline', 'a value does not span several lines', below.number);
    }
  }

  readSequence(indent) {
    const sequence = [];
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent < indent) return sequence;
      if (line.indent > indent) throw new FrontmatterError('indentation', 'this line is indented more than the items it follows', line.number);
      if (!isDash(line.content)) throw new FrontmatterError('syntax', 'expected an item of a list, which starts with `- `', line.number);
      // What follows the dash stands in the column `column`; a mapping or a list that starts there goes on in the lines below, indented by as much.
      const after = line.content.slice(1);
      const content = after.trimStart();
      const column = indent + 1 + (after.length - content.length);
      this.index += 1;
      if (content === '') {
        sequence.push(this.readBelow(indent));
        continue;
      }
      if (isDash(content) || KEY_LINE.test(content)) {
        line.indent = column;
        line.content = content;
        this.index -= 1;
        sequence.push(this.readBlock(column));
        continue;
      }
      sequence.push(readScalar(content, line.number));
      const below = this.peek();
      if (below !== null && below.indent > indent) throw new FrontmatterError('multiline', 'an item of a list does not span several lines', below.number);
    }
  }
}

/**
 * Reads the block between the fences of a frontmatter. Returns `data` — the
 * mapping — and `raw`: for every key at the top level, its lines as they were
 * written. `firstLine` is the number of the first line of the block in the
 * document, for the errors.
 */
export function parseFrontmatter(source, { firstLine = 1 } = {}) {
  const lines = source.split(/\r\n|\n|\r/).map((text, index) => new Line(text, index, firstLine + index));
  const reader = new Reader(lines);
  const starts = [];
  reader.onStart = (key, line) => starts.push([key, line.index]);
  const first = reader.peek();
  if (first === null) return { data: {}, raw: new Map() };
  if (first.indent !== 0) throw new FrontmatterError('indentation', 'the entries of the frontmatter are not indented', first.number);
  if (isDash(first.content)) throw new FrontmatterError('syntax', 'the frontmatter is a mapping, not a list', first.number);
  const data = reader.readMapping(0);
  const raw = new Map(starts.map(([key, start], position) => {
    const end = starts[position + 1]?.[1] ?? lines.length;
    // The lines as they were written: the reader may have changed the line an item of a list starts on.
    return [key, lines.slice(start, end).filter((line) => !line.blank).map((line) => line.text).join('\n')];
  }));
  return { data, raw };
}

/**
 * Splits a document into its frontmatter and its body. `data` is the mapping
 * of the frontmatter, or `null` when the document has none; `body` is
 * everything after it, byte for byte; `eol` is the line ending the document
 * writes. A frontmatter outside the subset is an error.
 */
export function parseDocument(text) {
  if (typeof text !== 'string') throw new TypeError('a document is text');
  const document = { data: null, raw: null, body: text, eol: lineEnding(text), hasFrontmatter: false };
  if (!/^---\r?\n/.test(text)) return document;
  const block = /^---(\r?\n)([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!block) throw new FrontmatterError('unclosed', 'the frontmatter is not closed by a line `---`', 1);
  const { data, raw } = parseFrontmatter(block[2], { firstLine: 2 });
  return { data, raw, body: text.slice(block[0].length), eol: block[1] === '\r\n' ? '\r\n' : '\n', hasFrontmatter: true };
}

/** The keys of a mapping in the order they are written: those of `order` first, then the others as they come. */
function orderedKeys(mapping, order) {
  const keys = Object.keys(mapping);
  return [...order.filter((key) => Object.hasOwn(mapping, key)), ...keys.filter((key) => !order.includes(key))];
}

function assertKey(key) {
  if (typeof key !== 'string' || !KEY.test(key) || key === '__proto__') throw new TypeError(`the key ${JSON.stringify(key)} cannot be written in the frontmatter: a key is made of letters, digits, underscores and hyphens`);
}

/**
 * Writes the entries of a mapping with the indentation `indent`. At the top
 * level the keys come in the order `order` and then the others as they come;
 * a key that is not in `order` — one this skill does not know — is written as
 * it was read in `source` as long as its value did not change. The keys of a
 * nested mapping come in alphabetical order, so that the output does not
 * depend on the order they were read in.
 */
function writeMapping(lines, mapping, indent, order, source) {
  const pad = '  '.repeat(indent);
  for (const key of (indent === 0 ? orderedKeys(mapping, order) : Object.keys(mapping).sort())) {
    const value = mapping[key];
    if (value === undefined) continue;
    assertKey(key);
    if (indent === 0 && source !== null && !order.includes(key) && source.raw.has(key) && isDeepStrictEqual(value, source.data[key])) {
      lines.push(...source.raw.get(key).split('\n'));
      continue;
    }
    const head = `${pad}${key}:`;
    if (Array.isArray(value)) {
      if (value.length === 0) lines.push(`${head} []`);
      else {
        lines.push(head);
        writeItems(lines, value, indent + 1, source);
      }
    } else if (isMapping(value)) {
      if (!Object.keys(value).some((name) => value[name] !== undefined)) lines.push(`${head} {}`);
      else {
        lines.push(head);
        writeMapping(lines, value, indent + 1, [], source);
      }
    } else lines.push(`${head} ${scalarText(value)}`);
  }
}

/** Writes the items of a list with their dashes indented by `indent`. */
function writeItems(lines, items, indent, source) {
  const pad = '  '.repeat(indent);
  for (const item of items) {
    const nested = [];
    if (Array.isArray(item)) {
      if (item.length === 0) {
        lines.push(`${pad}- []`);
        continue;
      }
      writeItems(nested, item, indent + 1, source);
    } else if (isMapping(item)) {
      if (!Object.keys(item).some((name) => item[name] !== undefined)) {
        lines.push(`${pad}- {}`);
        continue;
      }
      writeMapping(nested, item, indent + 1, [], source);
    } else {
      lines.push(`${pad}- ${scalarText(item)}`);
      continue;
    }
    // The first line of a mapping or a list that is an item stands behind its dash.
    lines.push(`${pad}- ${nested[0].trimStart()}`, ...nested.slice(1));
  }
}

/**
 * Writes a mapping as a frontmatter — the two fences included, a line break
 * at the end — in the fixed form of this skill: the keys in the order `order`
 * and then the others, an indentation of two spaces, strings in double
 * quotes, one item of a list on a line.
 */
export function formatFrontmatter(data, { order = FIELD_ORDER, source = null } = {}) {
  if (!isMapping(data)) throw new TypeError('the frontmatter is a mapping');
  const lines = [];
  writeMapping(lines, data, 0, order, source);
  return lines.length === 0 ? '---\n---\n' : `---\n${lines.join('\n')}\n---\n`;
}

/**
 * The document with its frontmatter changed and nothing else: the body stays
 * as it was, byte for byte, and the frontmatter is written in the fixed form.
 * `changes` is a mapping that is merged into the frontmatter, or a function
 * that receives a copy of it and returns the next one — or changes the copy
 * and returns nothing. A document without a frontmatter gets one. A document
 * whose `schema` is higher than `SUPPORTED_SCHEMA` is not written.
 */
export function updateDocument(text, changes, { order = FIELD_ORDER } = {}) {
  const document = parseDocument(text);
  const schema = document.data?.schema;
  if (typeof schema === 'number' && schema > SUPPORTED_SCHEMA) throw new FrontmatterError('schema_too_new', `the document states schema ${schema}, and this skill writes schema ${SUPPORTED_SCHEMA} at most: the document is not written`, null);
  const next = structuredClone(document.data ?? {});
  const result = typeof changes === 'function' ? changes(next) : Object.assign(next, changes ?? {});
  const data = result === undefined ? next : result;
  const frontmatter = formatFrontmatter(data, { order, source: document.hasFrontmatter ? document : null });
  return frontmatter.replace(/\n/g, document.eol) + document.body;
}
