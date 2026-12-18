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

/** The words of the five statuses of a Hotfix entry in the working languages of a suite. */
export const HOTFIX_WORDS = Object.freeze({
  'zh-CN': { todo: '待排查', doing: '修复中', done: '已落位', blocked: '阻塞', cancelled: '已取消' },
  'en-US': { todo: 'To triage', doing: 'Being fixed', done: 'Landed', blocked: 'Blocked', cancelled: 'Cancelled' },
});

/** The six sections of a Hotfix entry, in their order, in the working languages of a suite. */
export const HOTFIX_SECTIONS = Object.freeze({
  'zh-CN': ['问题', '根因', '修复', '影响范围', '验证', '与特性的关系'],
  'en-US': ['Problem', 'Root cause', 'Fix', 'Scope', 'Verification', 'Relation to the features'],
});

// Other words that the documents of a suite use for the same status: the legend
// of a Plan calls a task that has not started `待执行` and a feature in
// progress `执行中`; a Hotfix entry states its status with its own words.
const FURTHER_WORDS = { 待执行: 'todo', 执行中: 'doing', 待排查: 'todo', 修复中: 'doing', 已落位: 'done', 'To triage': 'todo', 'Being fixed': 'doing', Landed: 'done' };

// A status line is a bold span at the start of a line (after `>` when the line
// is a quotation) that starts with `状态` or `Status`.
const STATUS_LINE = /^\s*(?:>\s*)?\*\*\s*(?:状态|Status)\s*[:：]\s*([^*]*?)\s*\*\*/;
// A feature that was inserted after another one carries a letter after its number, and so do its tasks and steps.
const TASK_HEADING = /^###\s+(TASK\d+[A-Z]?\.\d+)\s*[:：]\s*(.*)$/;
const STEP_ITEM = /^[-*]\s+\[( |x|X)\]\s+\*\*(STEP\d+[A-Z]?\.\d+\.\d+)\*\*(.*)$/;
// A heading of the first three levels ends the task above it; the fourth level belongs to a task.
const HEADING_ABOVE_TASK = /^#{1,3}\s/;
const TITLE = /^#\s+(.*)$/;
// A Hotfix record holds its entries under level-two headings; the line of dates of an entry states its status last; its verification steps are checkbox items.
const HOTFIX_HEADING = /^##\s+HOTFIX([1-9]\d*)\s*[:：]\s*(.*)$/;
const HEADING_ABOVE_HOTFIX = /^#{1,2}\s/;
const SECTION_HEADING = /^###\s+(.*)$/;
const HOTFIX_STATUS = /^\*\*(?:日期|Date)\*\*[^\n]*?\*\*(?:状态|Status)\*\*\s*[:：]\s*(.*?)\s*$/;
const HOTFIX_STEP = /^[-*]\s+\[( |x|X)\]\s+\*\*(HOTFIX\d+\.\d+)\*\*(.*)$/;
const FENCE = /^\s*(```|~~~)/;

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
  ['hotfix', /^(REQ\d{3})-Hotfix-[a-z0-9-]+\.md$/],
];

/** Classifies a file by its name: `plan`, `solution`, `feature`, `draft`, `hotfix` or `other`, with the requirement and the feature codes it names. */
export function classifyFile(name) {
  for (const [type, pattern] of FILE_NAMES) {
    const match = pattern.exec(name);
    if (match) return { type, req: match[1], code: type === 'feature' ? match[2] : null };
  }
  return { type: 'other', req: null, code: null };
}

/**
 * Reads the Hotfix record of a requirement: the entries under their level-two
 * headings (`## HOTFIX1: title (date · status)`), the line of each entry that
 * states its date, where it was found and its status, and the verification
 * steps as checkbox items (`- [ ] **HOTFIX1.1** …`). The status is read from
 * its symbol first and from its words otherwise; an entry without the line is
 * `todo`, one whose status cannot be read has none. A verification step that lies outside every entry, or that names
 * another entry than the one it lies in, and an entry that lacks one of its
 * six sections are listed in `issues`. Fenced code — the template of an entry
 * — is not read.
 */
export function parseHotfixRecord(text, { path = null, code = null } = {}) {
  const record = { kind: 'hotfix', code, path, entries: [], issues: [] };
  let entry = null;
  let fenced = false;
  text.split(/\r?\n/).forEach((line, index) => {
    const number = index + 1;
    if (FENCE.test(line)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return;
    const heading = HOTFIX_HEADING.exec(line);
    if (heading) {
      // The title is the heading without the bracket at its end, which states the date and the status.
      const title = heading[2].replace(/[（(][^（）()]*[）)]\s*$/, '').trim();
      entry = { kind: 'hotfix', code: `HOTFIX${Number(heading[1])}`, path, line: number, title: title || null, statusLine: null, status: 'todo', seq: record.entries.length + 1, sections: [], steps: [] };
      record.entries.push(entry);
      return;
    }
    if (HEADING_ABOVE_HOTFIX.test(line)) entry = null;
    const step = HOTFIX_STEP.exec(line);
    if (step) {
      if (!entry || !step[2].startsWith(`${entry.code}.`)) {
        record.issues.push({ type: 'step-outside-hotfix', line: number, code: step[2], hotfix: entry?.code ?? null, path });
        return;
      }
      entry.steps.push({ kind: 'step', code: step[2], path, line: number, status: step[1] === ' ' ? 'todo' : 'done', ...labelOf(step[3].trim()), seq: entry.steps.length + 1 });
      return;
    }
    if (!entry) return;
    const section = SECTION_HEADING.exec(line);
    if (section) entry.sections.push(section[1].trim());
    if (HOTFIX_STATUS.test(line) && entry.statusLine === null) {
      entry.statusLine = number;
      const words = HOTFIX_STATUS.exec(line)[1];
      const first = firstCharacter(words);
      entry.status = STATUS_MARKS.includes(first) ? statusFromSymbol(first) : statusFromWords(words);
      if (entry.status === undefined) record.issues.push({ type: 'unknown-status', line: number, code: entry.code, path });
    }
  });
  const labels = Object.values(HOTFIX_SECTIONS).flat();
  for (const item of record.entries) {
    const missing = HOTFIX_SECTIONS['zh-CN'].filter((_, position) => !item.sections.some((title) => labels.some((label, index) => index % 6 === position && (title === label || title.startsWith(`${label}：`) || title.startsWith(`${label}:`)))));
    if (missing.length > 0) record.issues.push({ type: 'hotfix-sections', line: item.line, code: item.code, missing, path });
  }
  return record;
}

/**
 * Reads the requirement suite in the directory `dir`: its files by kind, the
 * feature documents in the order of their numbers with their tasks and steps,
 * the Hotfix record with its entries, and everything that could not be read
 * in `issues`. Paths are built from `dir` as it is given.
 */
export function scanSuite(dir) {
  const name = basename(dir);
  const code = kindOfCode(name) === 'req' ? name : null;
  const suite = { kind: 'req', code, path: dir, title: null, files: { plan: null, solution: null, features: [], drafts: [], hotfix: null, other: [] }, features: [], tasks: [], steps: [], hotfix: null, issues: [] };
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
      // The first Hotfix record is read; a second one is reported above.
      if (kind.type === 'hotfix' && suite.hotfix === null) {
        suite.hotfix = parseHotfixRecord(readFileSync(path, 'utf8'), { path, code });
        suite.issues.push(...suite.hotfix.issues);
      }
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

/** The entry of a feature document, of a task, of a Hotfix record or of a Hotfix entry that a code names; `undefined` when there is none. */
export function findEntry(tree, code) {
  if (!tree || !code) return undefined;
  if (tree.code === code) return tree;
  for (const group of [...(tree.tasks ?? []), ...(tree.entries ?? [])]) {
    if (group.code === code) return group;
    const step = group.steps.find((candidate) => candidate.code === code);
    if (step) return step;
  }
  return undefined;
}

/** The entry of a suite that a code names — the requirement, a feature, a task, a step, a Hotfix entry or one of its verification steps; `undefined` when there is none. */
export function findSuiteEntry(suite, code) {
  if (suite.code === code) return suite;
  for (const tree of [...suite.features, ...(suite.hotfix ? [suite.hotfix] : [])]) {
    const entry = findEntry(tree, code);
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
