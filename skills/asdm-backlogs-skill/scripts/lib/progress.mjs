// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The progress summary of a Plan and the status line of a Plan: the table between the two markers, generated from the feature documents of a requirement.
import { basename } from 'node:path';
import { parseStatusLine } from './docs.mjs';
import { replaceLine, setStatusInLine, STATUSES, symbolOf, TODO_SYMBOL, wordsOf } from './status.mjs';

/** The markers between which the progress summary of a Plan stands. */
export const PROGRESS_START = '<!-- backlogs:progress:start -->';
export const PROGRESS_END = '<!-- backlogs:progress:end -->';

// The progress summary of a Plan: the line ending after the first marker, the
// content between the markers and, when it ends with a line ending, that ending.
const BLOCK = /<!-- backlogs:progress:start -->(\r?\n)([\s\S]*?)(\r?\n)?<!-- backlogs:progress:end -->/;

// The headings of the three columns the summary generates; any further column of the Plan is the Plan's own.
const HEADINGS = { 'zh-CN': ['特性', '任务', '状态'], 'en-US': ['Feature', 'Task', 'Status'] };

/**
 * The status line of a Plan: the first status line of the document, which is
 * the status of the requirement. `status` is `undefined` and `line` is `null`
 * when the Plan has none or states a status that cannot be read.
 */
export function planStatus(text) {
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((line) => parseStatusLine(line) !== null);
  if (index === -1) return { status: undefined, line: null };
  return { status: parseStatusLine(lines[index]).status, line: index + 1 };
}

/** The Plan with the status line of its requirement set to `status`; every other byte stays. */
export function writePlanStatus(text, status, { lang = 'zh-CN' } = {}) {
  const { line } = planStatus(text);
  if (line === null) throw new Error('the Plan has no status line');
  if (!STATUSES.includes(status)) throw new RangeError(`unknown status: ${status}`);
  return replaceLine(text, line, (current) => setStatusInLine(current, status, { lang, todoSymbol: TODO_SYMBOL }));
}

function cellsOf(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

/** The code a row of the progress summary belongs to: the feature in the first column, or the task in the second. */
function keyOf(cells) {
  const feature = /\bFT\d{2}[A-Z]?\b/.exec(cells[0] ?? '');
  if (feature) return feature[0];
  const task = /\bTASK\d+[A-Z]?\.\d+\b/.exec(cells[1] ?? '');
  return task ? task[0] : null;
}

/**
 * What the Plan already holds in its progress summary: the headings of the
 * columns beyond the third, and per feature or task code the cells of these
 * columns. A summary that is not a table gives nothing.
 */
export function existingProgress(text) {
  const block = BLOCK.exec(text);
  const extra = [];
  const carried = new Map();
  if (!block) return { extra, carried };
  const rows = block[2]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|'))
    .map(cellsOf);
  if (rows.length < 2 || !rows[1].every((cell) => /^:?-+:?$/.test(cell))) return { extra, carried };
  for (const row of rows.slice(2)) {
    const key = keyOf(row);
    if (key && row.length > 3) carried.set(key, row.slice(3));
  }
  return { extra: rows[0].slice(3), carried };
}

/** The text a cell takes: a pipe inside it is escaped. */
function cell(text) {
  return String(text).replace(/\|/g, '\\|');
}

/** The status cell of a feature or a task: the status as its document writes it — the symbol and the words of its status line; the words of the language when the document has no status line for it. */
function statusCell(entry, lines, kind, lang) {
  const written = entry.statusLine === null ? undefined : parseStatusLine(lines[entry.statusLine - 1])?.words;
  if (written) return cell(written);
  // An entry whose document states no status that can be read shows a dash.
  if (entry.status === undefined || entry.status === null) return '—';
  return cell(`${symbolOf(entry.status, { todoSymbol: kind === 'ft' ? TODO_SYMBOL : '⬜' })} ${wordsOf(entry.status, lang, { kind })}`);
}

/** A row of the table: every cell between single spaces; an empty cell takes the single space of its own. */
function row(cells) {
  return `|${cells.map((value) => (value === '' ? ' ' : ` ${value} `)).join('|')}|`;
}

/**
 * The progress summary of a requirement as a table: a row per feature with
 * the link to its document, its title and its status, then a row per task
 * with its code, title and status, then a row per Hotfix entry of the
 * requirement with the link to the record that holds it. The columns beyond
 * the third keep the headings and the cells the Plan already holds for that
 * feature or task (`existing`, from `existingProgress`); a task the Plan does
 * not know yet gets empty cells.
 */
export function progressTable(features, { lang = 'zh-CN', existing = { extra: [], carried: new Map() }, hotfix = null } = {}) {
  if (!HEADINGS[lang]) throw new RangeError(`unknown language: ${lang}`);
  const { extra } = existing;
  const carried = (key) => extra.map((_, index) => existing.carried.get(key)?.[index] ?? '');
  const heading = [...HEADINGS[lang], ...extra];
  const lines = [row(heading), `|${heading.map(() => '---').join('|')}|`];
  for (const feature of features) {
    lines.push(row([`**[${feature.code}](${cell(`./${basename(feature.path)}`)})**`, feature.title ? `**${cell(feature.title)}**` : '', statusCell(feature, feature.lines, 'ft', lang), ...carried(feature.code)]));
    for (const task of feature.tasks) {
      lines.push(row(['', `${task.code}: ${cell(task.title ?? '')}`, statusCell(task, feature.lines, 'task', lang), ...carried(task.code)]));
    }
  }
  for (const entry of hotfix?.entries ?? []) {
    lines.push(row([`**[${entry.code}](${cell(`./${hotfix.file}`)})**`, `**${cell(entry.title ?? '')}**`, statusCell(entry, [], 'hotfix', lang)]));
  }
  return lines.join('\n');
}

/**
 * The Plan with its progress summary generated from the feature documents of
 * the requirement (`features`, each with the `lines` of its document) and from
 * its Hotfix record (`hotfix`: the file of the record and its entries). Only
 * the table between the two markers changes. `null` when the Plan has no
 * such markers.
 */
export function writeProgress(text, features, { lang = 'zh-CN', hotfix = null } = {}) {
  const block = BLOCK.exec(text);
  if (!block) return null;
  const eol = block[1];
  const table = progressTable(features, { lang, existing: existingProgress(text), hotfix });
  return `${text.slice(0, block.index)}${PROGRESS_START}${eol}${table}${eol}${eol}${PROGRESS_END}${text.slice(block.index + block[0].length)}`;
}

/** Whether a Plan holds the two markers of the progress summary. */
export function hasProgressMarkers(text) {
  return BLOCK.test(text);
}
