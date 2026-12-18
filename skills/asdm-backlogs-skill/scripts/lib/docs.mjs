// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Reading a requirement suite out of its documents and locating an entry by document path and code.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { compareCodes, kindOfCode } from './codes.mjs';

/** The five statuses of an item; a step only takes `todo` and `done`. */
export const STATUSES = ['todo', 'doing', 'done', 'blocked', 'cancelled'];

/** The symbol a document uses for each status. */
export const STATUS_SYMBOLS = Object.freeze({ todo: '⬜', doing: '🔶', done: '✅', blocked: '⛔', cancelled: '⊘' });

/** The second symbol that means `todo`: the legend of a Plan uses it for a feature that has not started. */
export const TODO_SYMBOL = '⏳';

/** Every symbol a document uses for a status. */
export const STATUS_MARKS = Object.freeze([...Object.values(STATUS_SYMBOLS), TODO_SYMBOL]);

/** The words of the five statuses in the working languages of a suite. */
export const STATUS_WORDS = Object.freeze({
  'zh-CN': { todo: '待开始', doing: '进行中', done: '已完成', blocked: '阻塞', cancelled: '已取消' },
  'en-US': { todo: 'Not started', doing: 'In progress', done: 'Done', blocked: 'Blocked', cancelled: 'Cancelled' },
});

// Other words that the documents of a suite use for the same status: the legend
// of a Plan calls a task that has not started `待执行` and a feature in
// progress `执行中`.
const FURTHER_WORDS = { 待执行: 'todo', 执行中: 'doing' };

// A status line is a bold span at the start of a line (after `>` when the line
// is a quotation) that starts with `状态` or `Status`.
const STATUS_LINE = /^\s*(?:>\s*)?\*\*\s*(?:状态|Status)\s*[:：]\s*([^*]*?)\s*\*\*/;
// A feature that was inserted after another one carries a letter after its number, and so do its tasks and steps.
const TASK_HEADING = /^###\s+(TASK\d+[A-Z]?\.\d+)\s*[:：]\s*(.*)$/;
const STEP_ITEM = /^[-*]\s+\[( |x|X)\]\s+\*\*(STEP\d+[A-Z]?\.\d+\.\d+)\*\*(.*)$/;
// A heading of the first three levels ends the task above it; the fourth level belongs to a task.
const HEADING_ABOVE_TASK = /^#{1,3}\s/;
const TITLE = /^#\s+(.*)$/;

/** The first character of a text, or `undefined` for an empty one. */
function firstCharacter(text) {
  const [first] = Array.from(text);
  return first;
}

/** The status a symbol stands for, or `undefined` for any other character. */
export function statusFromSymbol(symbol) {
  if (symbol === TODO_SYMBOL) return 'todo';
  return STATUSES.find((status) => STATUS_SYMBOLS[status] === symbol);
}

/** The status a status line states with its words, or `undefined` when the words are not known. */
export function statusFromWords(words) {
  const text = words.trim();
  const startsWith = (word) => text === word || text.startsWith(`${word}（`) || text.startsWith(`${word} (`);
  for (const lang of Object.keys(STATUS_WORDS)) {
    for (const [status, word] of Object.entries(STATUS_WORDS[lang])) {
      if (startsWith(word)) return status;
    }
  }
  for (const [word, status] of Object.entries(FURTHER_WORDS)) {
    if (startsWith(word)) return status;
  }
  return undefined;
}

/**
 * Reads a status line such as `**状态：⬜ 待开始**`, `> **Status: 🔶 In progress**`
 * or `**状态：✅ 已完成（2026-12-18）**`. The symbol decides; the words are
 * read when the line has none. `null` for any other line.
 */
export function parseStatusLine(line) {
  const match = STATUS_LINE.exec(line);
  if (!match) return null;
  const words = match[1].trim();
  const first = firstCharacter(words);
  const symbol = STATUS_MARKS.includes(first) ? first : undefined;
  return { status: symbol === undefined ? statusFromWords(words) : statusFromSymbol(symbol), symbol, words };
}

/** The part of a heading after the first colon, which is the title: `REQ000 特性 2：标题` gives `标题`. */
export function titleOfHeading(text) {
  const cut = /^[^:：]*[:：]\s*(.*)$/.exec(text);
  return (cut ? cut[1] : text).trim() || null;
}

// The text of a step is a label in brackets followed by its description:
// `（静态·建分支与工作目录）：mkdir …` gives the category `静态`, the title
// `建分支与工作目录` and the description. Without a label the text before the
// first colon is the title.
function labelOf(text) {
  const labelled = /^[（(]([^（）()]*)[）)](?:\s*[:：]\s*(.*))?$/.exec(text);
  if (labelled) {
    const [category, ...rest] = labelled[1].split('·');
    return { category: category.trim() || null, title: rest.join('·').trim() || null, description: labelled[2]?.trim() || null };
  }
  const cut = /^([^:：]*?)[:：]\s*(.*)$/.exec(text);
  return { category: null, title: (cut ? cut[1] : text).trim() || null, description: cut ? cut[2].trim() || null : null };
}

/**
 * Reads one feature document. The document holds its own status line, the
 * tasks under level-three headings (`### TASK1.1: title`) and, inside a task,
 * its status line and the steps as checkbox items (`- [ ] **STEP1.1.1** …`).
 * A task without a status line is `todo`. Anything the parser cannot read is
 * listed in `issues`.
 */
export function parseFeatureDoc(text, { path = null, code = null } = {}) {
  const doc = { kind: 'ft', code, path, title: null, status: undefined, statusLine: null, tasks: [], issues: [] };
  let task = null;
  text.split(/\r?\n/).forEach((line, index) => {
    const number = index + 1;
    const heading = TASK_HEADING.exec(line);
    if (heading) {
      // A task without a status line is `todo`.
      task = { kind: 'task', code: heading[1], path, line: number, statusLine: null, status: 'todo', title: heading[2].trim() || null, seq: doc.tasks.length + 1, steps: [] };
      doc.tasks.push(task);
      return;
    }
    if (HEADING_ABOVE_TASK.test(line)) task = null;
    if (doc.title === null && TITLE.test(line)) doc.title = titleOfHeading(TITLE.exec(line)[1]);
    const step = STEP_ITEM.exec(line);
    if (step) {
      const inside = task !== null && step[2].startsWith(`STEP${task.code.slice(4)}.`);
      if (!inside) {
        doc.issues.push({ type: 'step-outside-task', line: number, code: step[2], task: task?.code ?? null });
        return;
      }
      task.steps.push({ kind: 'step', code: step[2], path, line: number, status: step[1] === ' ' ? 'todo' : 'done', ...labelOf(step[3].trim()), seq: task.steps.length + 1 });
      return;
    }
    if (!STATUS_LINE.test(line)) return;
    const { status } = parseStatusLine(line);
    if (task && task.statusLine === null) {
      task.status = status ?? 'todo';
      task.statusLine = number;
      if (status === undefined) doc.issues.push({ type: 'unknown-status', line: number, code: task.code });
    } else if (!task && doc.statusLine === null) {
      doc.status = status;
      doc.statusLine = number;
      if (status === undefined) doc.issues.push({ type: 'unknown-status', line: number, code });
    }
  });
  return doc;
}

// The kinds of files of a suite and how their names are built.
const FILE_NAMES = [
  ['plan', /^(REQ\d{3})-Plan-[a-z0-9-]+\.md$/],
  ['solution', /^(REQ\d{3})-Solution-[a-z0-9-]+\.md$/],
  ['feature', /^(REQ\d{3})-(FT\d{2}[A-Z]?)-[a-z0-9-]+\.md$/],
  ['draft', /^(REQ\d{3})-Draft-[a-z0-9-]+\.md$/],
];

/** Classifies a file by its name: `plan`, `solution`, `feature`, `draft` or `other`, with the requirement and the feature codes it names. */
export function classifyFile(name) {
  for (const [type, pattern] of FILE_NAMES) {
    const match = pattern.exec(name);
    if (match) return { type, req: match[1], code: type === 'feature' ? match[2] : null };
  }
  return { type: 'other', req: null, code: null };
}

/**
 * Reads the requirement suite in the directory `dir`: its files by kind, the
 * feature documents in the order of their numbers with their tasks and steps,
 * and everything that could not be read in `issues`. Paths are built from
 * `dir` as it is given.
 */
export function scanSuite(dir) {
  const name = basename(dir);
  const code = kindOfCode(name) === 'req' ? name : null;
  const suite = { kind: 'req', code, path: dir, title: null, files: { plan: null, solution: null, features: [], drafts: [], other: [] }, features: [], tasks: [], steps: [], issues: [] };
  if (!code) suite.issues.push({ type: 'directory-is-not-a-requirement', path: dir });
  let names;
  try {
    names = readdirSync(dir).filter((entry) => !statSync(join(dir, entry)).isDirectory()).sort();
  } catch (error) {
    suite.issues.push({ type: 'directory-unreadable', path: dir, message: error.message });
    return suite;
  }
  const solutions = [];
  for (const file of names) {
    const kind = classifyFile(file);
    const path = join(dir, file);
    if (kind.type === 'other') {
      suite.files.other.push(file);
      continue;
    }
    if (code && kind.req !== code) suite.issues.push({ type: 'file-of-another-requirement', path, expected: code, found: kind.req });
    if (kind.type === 'feature') {
      const feature = parseFeatureDoc(readFileSync(path, 'utf8'), { path, code: kind.code });
      if (suite.features.some((other) => other.code === kind.code)) suite.issues.push({ type: 'duplicate-feature', path, code: kind.code });
      suite.files.features.push(file);
      suite.features.push(feature);
      for (const issue of feature.issues) suite.issues.push({ ...issue, path });
    } else if (kind.type === 'draft') {
      suite.files.drafts.push(file);
    } else {
      if (suite.files[kind.type] !== null) suite.issues.push({ type: 'duplicate-file', path, kind: kind.type });
      else suite.files[kind.type] = file;
      if (kind.type === 'solution' && solutions.length === 0) solutions.push(readFileSync(path, 'utf8'));
    }
  }
  // By the number of the features, an inserted feature (`FT04A`) after the one it follows (`FT04`) and before the next (`FT05`).
  suite.features.sort((a, b) => compareCodes(a.code, b.code));
  for (const feature of suite.features) {
    suite.tasks.push(...feature.tasks);
    suite.steps.push(...feature.tasks.flatMap((task) => task.steps));
  }
  const title = solutions.length === 0 ? undefined : solutions[0].split(/\r?\n/).find((line) => TITLE.test(line));
  if (title !== undefined) suite.title = titleOfHeading(TITLE.exec(title)[1]);
  return suite;
}

/** The entry of a feature document or of a task that a code names; `undefined` when there is none. */
export function findEntry(tree, code) {
  if (!tree || !code) return undefined;
  if (tree.code === code) return tree;
  for (const task of tree.tasks ?? []) {
    if (task.code === code) return task;
    const step = task.steps.find((candidate) => candidate.code === code);
    if (step) return step;
  }
  return undefined;
}

/** The entry of a suite that a code names — the requirement, a feature, a task or a step; `undefined` when there is none. */
export function findSuiteEntry(suite, code) {
  if (suite.code === code) return suite;
  for (const feature of suite.features) {
    const entry = findEntry(feature, code);
    if (entry) return entry;
  }
  return undefined;
}

/**
 * Locates an entry by document path and code: a feature, a task and a step
 * are located by the path of their feature document and their code, a
 * requirement by its directory.
 */
export function locate(entry) {
  if (!entry || !entry.code || !entry.path) throw new TypeError('an entry with a code and a path is required');
  return { code: entry.code, path: entry.path };
}
