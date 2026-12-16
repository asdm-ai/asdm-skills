// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Parser for .env files: one "NAME=value" per line, quotes and comments allowed,
// no variable expansion.
import { existsSync, readFileSync } from 'node:fs';

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function parseValue(raw) {
  const value = raw.trim();
  const quote = value[0];
  if ((quote === '"' || quote === "'") && value.length >= 2) {
    let end = -1;
    for (let i = 1; i < value.length; i += 1) {
      if (quote === '"' && value[i] === '\\') {
        i += 1;
        continue;
      }
      if (value[i] === quote) {
        end = i;
        break;
      }
    }
    if (end !== -1) {
      const inner = value.slice(1, end);
      return quote === '"'
        ? inner.replace(/\\(["\\nt])/g, (match, char) => ({ n: '\n', t: '\t' }[char] ?? char))
        : inner;
    }
  }
  const comment = value.search(/\s#/);
  return (comment === -1 ? value : value.slice(0, comment)).trim();
}

/**
 * Parses the text of a .env file into a Map of name → value.
 * Blank lines, comment lines and lines without a valid name are ignored;
 * a later assignment of the same name wins.
 */
export function parseDotenv(text) {
  const result = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trim();
    const equals = line.indexOf('=');
    if (equals < 1) continue;
    const name = line.slice(0, equals).trim();
    if (!NAME.test(name)) continue;
    result.set(name, parseValue(line.slice(equals + 1)));
  }
  return result;
}

/** Reads a .env file; a missing file yields an empty Map. */
export function readDotenv(path) {
  if (!existsSync(path)) return new Map();
  return parseDotenv(readFileSync(path, 'utf8'));
}
