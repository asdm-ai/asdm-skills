// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Formats a command result as JSON, tab-separated values or a table, after `--query`.
import { createRequire } from 'node:module';
import { invalidArguments } from '../core/errors.mjs';

const require = createRequire(import.meta.url);
const jmespath = require('../vendor/jmespath.cjs');

const OUTPUT_FORMATS = new Set(['json', 'tsv', 'table']);

/** Applies a JMESPath expression; the syntax is the same as the `--query` of az. */
export function applyQuery(result, query) {
  if (query === undefined) return result;
  try {
    return jmespath.search(result, query);
  } catch (error) {
    throw invalidArguments(`invalid --query expression: ${error.message ?? error}`, 'The syntax is JMESPath, the same as the --query of az.');
  }
}

/** A value as one cell: null is empty, objects and arrays are JSON. */
function cell(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function formatJson(result) {
  return `${JSON.stringify(result, null, 2)}\n`;
}

/** Whether a value is an object with keys. An array is the row of a list projection, not such an object. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Tab-separated: the keys of the first object are the header line; the rows of a list projection stand alone. */
export function formatTsv(result) {
  const line = (value) => cell(value).replace(/[\t\r\n]+/g, ' ').trim();
  if (result === null || result === undefined) return '';
  if (!Array.isArray(result)) return `${line(result)}\n`;
  if (result.length === 0) return '';
  // A list projection (`[][a,b]`) has no keys to head its columns with: its rows go without a header.
  if (result.some(Array.isArray) && !result.some(isRecord)) {
    return `${result.map((item) => (Array.isArray(item) ? item.map(line).join('\t') : line(item))).join('\n')}\n`;
  }
  if (result.some(isRecord)) {
    const keys = Object.keys(result.find(isRecord) ?? {});
    const rows = result.map((item) => keys.map((key) => line(item?.[key])).join('\t'));
    return [keys.join('\t'), ...rows].join('\n') + '\n';
  }
  return `${result.map(line).join('\n')}\n`;
}

/** An aligned table: object keys are the columns, scalars go under one heading, the rows of a list projection stand alone. */
export function formatTable(result) {
  let heading;
  let rows;
  if (Array.isArray(result)) {
    // A list projection (`[][a,b]`) has no keys to head its columns with: its rows are aligned and go without a header.
    if (result.some(Array.isArray) && !result.some(isRecord)) {
      const projection = result.map((item) => (Array.isArray(item) ? item.map(cell) : [cell(item)]));
      const widths = projection[0].map((_, index) => Math.max(...projection.map((row) => row[index]?.length ?? 0)));
      return projection.map((row) => row.map((text, index) => text.padEnd(widths[index])).join('  ').trimEnd()).join('\n') + '\n';
    }
    if (result.some(isRecord)) {
      const objects = result.map((item) => (isRecord(item) ? item : { value: item }));
      heading = Object.keys(objects[0] ?? {});
      rows = objects.map((item) => heading.map((key) => cell(item[key])));
    } else {
      heading = ['Values'];
      rows = result.map((item) => [cell(item)]);
    }
  } else if (result !== null && typeof result === 'object') {
    heading = Object.keys(result);
    rows = [heading.map((key) => cell(result[key]))];
  } else {
    heading = ['Result'];
    rows = [[cell(result)]];
  }
  if (heading.length === 0) return '';
  const widths = heading.map((title, index) => Math.max(title.length, ...rows.map((row) => row[index].length)));
  const line = (cells) => cells.map((text, index) => text.padEnd(widths[index])).join('  ').trimEnd();
  return [line(heading), line(widths.map((width) => '-'.repeat(width))), ...rows.map(line)].join('\n') + '\n';
}

/** Renders `result` in `output` (json, tsv or table) after applying `query`. */
export function formatOutput(result, { output = 'json', query } = {}) {
  if (!OUTPUT_FORMATS.has(output)) {
    throw invalidArguments(`unknown output format "${output}"`, 'Use json, tsv or table.');
  }
  const selected = applyQuery(result, query);
  switch (output) {
    case 'tsv':
      return formatTsv(selected);
    case 'table':
      return formatTable(selected);
    default:
      return formatJson(selected);
  }
}
