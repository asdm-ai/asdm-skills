// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Reading a requirement suite out of its documents and locating an entry by document path and code. Every document that is an entry carries a frontmatter; the steps are read from the body of the document of their task or of their Hotfix entry. The reading of the layout from before feature 4G — status lines, a feature document that holds its tasks, one Hotfix record — is kept at the end of this file for the callers that are not rewritten yet.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { compareCodes, kindOfCode, parentCode } from './codes.mjs';
import { parseDocument } from './frontmatter.mjs';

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
 * Reads one feature document of the layout from before feature 4G. The document holds its own status line, the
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

// The kinds of files of a suite and how their names are built. The files of
// the layout from before feature 4G — the feature document at the top of the
// suite and the Hotfix record — are classified by their names as well; the
// suite reports them where they meet the new layout.
const FILE_NAMES = [
  ['plan', /^(REQ\d{3})-Plan-[a-z0-9-]+\.md$/],
  ['solution', /^(REQ\d{3})-Solution-[a-z0-9-]+\.md$/],
  ['feature', /^(REQ\d{3})-(FT\d{2}[A-Z]?)-[a-z0-9-]+\.md$/],
  ['draft', /^(REQ\d{3})-Draft-[a-z0-9-]+\.md$/],
  ['task', /^(TASK\d+[A-Z]?\.\d+[A-Z]?)-[a-z0-9-]+\.md$/],
  ['hotfix', /^(REQ\d{3})-Hotfix-[a-z0-9-]+\.md$/],
  ['hotfix-entry', /^(HOTFIX[1-9]\d*)-[a-z0-9-]+\.md$/],
];

/**
 * Classifies a file by its name: `plan`, `solution`, `feature` (the overview
 * of a feature), `draft`, `task`, `hotfix-entry` or `other`, with the
 * requirement and the entry codes it names. `hotfix` is the Hotfix record of
 * the layout from before feature 4G.
 */
export function classifyFile(name) {
  for (const [type, pattern] of FILE_NAMES) {
    const match = pattern.exec(name);
    if (match) return { type, req: type === 'task' || type === 'hotfix-entry' ? null : match[1], code: type === 'feature' ? match[2] : type === 'task' || type === 'hotfix-entry' ? match[1] : null };
  }
  return { type: 'other', req: null, code: null };
}

/**
 * Reads the Hotfix record of a requirement in the layout from before feature 4G: the entries under their level-two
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

// ─── The reading of the layout from before feature 4G ───
// What follows reads a feature document that holds its tasks under headings,
// the status lines of the documents and the one Hotfix record of a suite. It
// serves the callers that are not rewritten on the new layout yet — `status`,
// `sync`, `hotfix`, `remove`, `renumber`, the board and the sessions — and
// goes away with them.

/**
 * Reads a requirement suite in the layout from before feature 4G: its files
 * by kind, the feature documents in the order of their numbers with their
 * tasks and steps, the Hotfix record with its entries, and everything that
 * could not be read in `issues`. Paths are built from `dir` as it is given.
 */
export function scanLegacySuite(dir) {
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

/** The entry of a feature, of a task, of a Hotfix entry — or of the tree of the old layout — that a code names, with the steps it holds; `undefined` when there is none. */
export function findEntry(tree, code) {
  if (!tree || !code) return undefined;
  if (tree.code === code) return tree;
  for (const group of [...(tree.tasks ?? []), ...(tree.entries ?? [])]) {
    const found = findEntry(group, code);
    if (found) return found;
  }
  return (tree.steps ?? []).find((candidate) => candidate.code === code);
}

/** The entry of a suite that a code names — the requirement, a feature, a task, a step, a Hotfix entry or one of its verification steps; `undefined` when there is none. A suite read with `scanLegacySuite` is read as well. */
export function findSuiteEntry(suite, code) {
  if (!suite || suite.code === code) return suite;
  for (const tree of [...suite.features, ...(suite.hotfixes ?? []), ...(suite.hotfix ? [suite.hotfix] : [])]) {
    const entry = findEntry(tree, code);
    if (entry) return entry;
  }
  return undefined;
}

/**
 * The path of the document that holds the entry a code names, for a suite
 * read with `scanSuite`: a feature is held by its overview, a task by its own
 * document, a step by the document of its task, a Hotfix entry and one of its
 * verification steps by the document of the entry. `null` when the suite does
 * not hold the entry.
 */
export function documentOf(suite, code) {
  return findSuiteEntry(suite, code)?.path ?? null;
}

/**
 * Locates an entry by document path and code: a feature, a task and a step
 * are located by the path of the document that holds them and their code, a
 * requirement by its directory. On the layout of feature 4G the document of a
 * task is its own, so a step is located by it.
 */
export function locate(entry) {
  if (!entry || !entry.code || !entry.path) throw new TypeError('an entry with a code and a path is required');
  return { code: entry.code, path: entry.path };
}

// ─── The layout of feature 4G: a frontmatter on every document ───
// A feature is a directory named by its code. It holds the overview of the
// feature and one document per task. A Hotfix entry is a document under
// `hotfix/`. Every other Markdown document — at the top of the suite, under
// `assets/`, `decisions/`, `hotfix/` or a feature, and under `artifacts/` — is
// a document of the kind `document`; it carries the code of the requirement
// or of the entry it belongs to, and a document under `decisions/` records a
// decision. The code, the title and the status of an entry are in the
// frontmatter of its document; the steps are in the body of the document of
// their task, or of their Hotfix entry, as checkbox items:
//
//   - [ ] **STEP4D.2.1** (static · 建目录)：描述
//     - verify:
//         mkdir -p "$TB/ws/.asdm" && cd "$TB/ws"
//     - expect:
//         - `exit=0`
//         - 目录已建出
//     - assert:
//         - test -d "$TB/ws/.asdm"
//     - record:
//         - 2026-12-25 10:30+08:00 · agent · 通过 · 按上面的命令执行，目录已建出
//
// The category in brackets is a code that does not depend on the language; a
// step of a task must state one. The verification step of a Hotfix entry
// (`**HOTFIX34.1**`) states none. The four parts are labelled by their codes.
// A part is written either with its text on the line of its label, or with
// the label on a line of its own and the content on the lines below, indented
// deeper; a fenced code block inside a part is read as its content, a fenced
// block outside every part is not read. Each item of a `record` that has the
// form of a line of a log — the time, the operator, the conclusion and the
// text — is read as such.

/** The directory of a feature is named by its code. */
const FEATURE_DIR = /^FT\d{2}[A-Z]?$/;

const ITEM_STEP = /^[-*]\s+\[( |x|X)\]\s+\*\*((?:STEP|HOTFIX)[0-9A-Z.]+)\*\*(.*)$/;
// The label that follows the code: the category in brackets, then — after a middle dot — a title; the description follows the colon.
const ITEM_LABEL = /^[（(]\s*([a-z][a-z0-9_-]*)(?:\s*[·|]\s*([^（）()]*?))?\s*[）)]\s*(?:[:：]\s*(.*))?$/;
// The labels of the four parts of a step.
const PART_LABELS = ['verify', 'expect', 'assert', 'record'];
const ASSERT = 'assert';
const RECORD = 'record';
// A part of a step: an item indented under the step with one of the four labels and an optional note in brackets; its text follows the colon, or it stands on the lines below.
const ITEM_PART = new RegExp(String.raw`^\s+[-*]\s+(${PART_LABELS.join('|')})\s*(?:[（(]([^（）()]*)[）)])?\s*(?:[:：]\s*(.*))?$`);
// The opening fence of a block of code, with the marker that closes it.
const FENCE_MARK = /^\s*(`{3,}|~{3,})/;
const LIST_ITEM = /^\s*[-*]\s+/;
// A record in the form of a line of a log: the date and the time with its zone, the operator, the conclusion and the text, separated by middle dots.
const RECORD_LINE = /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))\s*·\s*(agent|user|tool)\s*·\s*([^·]*?)\s*·\s*(.*)$/;
// What the record the tool captured states after its conclusion: the assertions that passed out of their number, the file of the evidence, the commit and whether the working tree was clean.
const TOOL_RECORD = /^断言\s*(\d+)\s*\/\s*(\d+)；证据\s*(.+?)；提交\s*([0-9a-f]{7,40})；工作区\s*(干净|有未提交的改动)$/;

/** The number of columns a line is indented by. */
function indentOf(line) {
  return line.length - line.trimStart().length;
}

/** The lines without the indentation they have in common; blank lines are left out. */
function dedent(lines) {
  const kept = lines.filter((line) => line.trim() !== '');
  const common = kept.length === 0 ? 0 : Math.min(...kept.map(indentOf));
  return kept.map((line) => line.slice(common));
}

/**
 * Reads one item of a `record`: a line of a log gives the time, the operator
 * — `agent`, `user` or `tool` — the conclusion and the text; the record the
 * tool captured also gives the assertions, the file of the evidence, the
 * commit and whether the working tree was clean. An item of any other form
 * is kept as it was written, in `raw`.
 */
export function readRecord(item) {
  const raw = item.trim();
  const match = RECORD_LINE.exec(raw);
  if (!match) return { raw };
  const [, time, operator, conclusion, text] = match;
  const record = { raw, time, operator, conclusion, text };
  const captured = operator === 'tool' ? TOOL_RECORD.exec(text) : null;
  if (captured) {
    record.passed = Number(captured[1]);
    record.total = Number(captured[2]);
    record.evidence = captured[3].trim();
    record.commit = captured[4];
    record.clean = captured[5] === '干净';
  }
  return record;
}

/** The text of a step after its code: the category, the title and the description. */
function readStepLabel(text, step) {
  const labelled = ITEM_LABEL.exec(text.trim());
  if (labelled) {
    step.category = labelled[1];
    step.title = labelled[2]?.trim() || null;
    step.description = labelled[3]?.trim() || null;
    return;
  }
  const cut = /^([^:：]*?)[:：]\s*(.*)$/.exec(text.trim());
  step.category = null;
  step.title = (cut ? cut[1] : text).trim() || null;
  step.description = cut ? cut[2].trim() || null : null;
}

/** Reads the parts of `step` once its lines are known: the text of each part, and its items when the content is a list. */
function readParts(step) {
  for (const part of [...step.parts.verify, ...step.parts.expect, ...step.parts.assert, ...step.parts.record]) {
    // The content below the label loses the indentation it has in common; the fences of a block of code are not content.
    const content = dedent(part.lines).filter((line) => !FENCE_MARK.test(line));
    part.text = [part.first, ...content].filter((text) => text !== '').join('\n');
    part.items = content.length > 0 && content.every((line) => LIST_ITEM.test(line)) ? content.map((line) => line.replace(LIST_ITEM, '').trim()) : null;
    delete part.first;
    delete part.lines;
  }
  const lines = (part) => (part.items ?? part.text.split('\n')).filter((text) => text.trim() !== '');
  // The assertions of a step are the lines of its parts labelled `assert`; its records are the items of its parts labelled `record`.
  step.assertions = step.parts[ASSERT].flatMap(lines);
  step.records = step.parts[RECORD].flatMap((part) => lines(part).map(readRecord));
}

/**
 * Reads the steps in the body of the document of `owner` — a task or a Hotfix
 * entry — with the parts written under each, the assertions and the records
 * of every step. `firstLine` is the number of lines that stand above `body`
 * in the document, so that a step names the line it is on in the document.
 * Fenced code outside every part is not read. A step that does not belong to
 * `owner`, a step of a task without its category and a verification step of
 * a Hotfix entry with one are listed in `issues`.
 */
export function parseSteps(body, { owner, path = null, hotfix = false, firstLine = 0 }) {
  const steps = [];
  const issues = [];
  let step = null;
  let lastPart = null;
  // A block of fenced code outside every part is passed over; one that began inside a part is its content until the fence that closes it.
  let outsideFence = false;
  let partFence = null;
  body.split(/\r?\n/).forEach((line, index) => {
    // The number of the line in the document: `firstLine` lines stand above the body.
    const number = firstLine + index + 1;
    const trimmed = line.trim();
    if (partFence !== null) {
      lastPart.lines.push(line);
      if (trimmed.startsWith(partFence)) partFence = null;
      return;
    }
    if (outsideFence) {
      if (FENCE_MARK.test(line)) outsideFence = false;
      return;
    }
    // A fence indented under a step that has a part begins a block of code inside that part.
    const mark = FENCE_MARK.exec(line);
    if (mark !== null) {
      if (step !== null && lastPart !== null && indentOf(line) > step.indent) {
        partFence = mark[1];
        lastPart.lines.push(line);
      } else outsideFence = true;
      return;
    }
    const item = ITEM_STEP.exec(line);
    if (item) {
      // A line that is not indented ends the step above it, whether it is a step or not.
      step = null;
      lastPart = null;
      const found = { kind: 'step', code: item[2], path, line: number, status: item[1] === ' ' ? 'todo' : 'done', category: null, title: null, description: null, parts: { verify: [], expect: [], assert: [], record: [] }, assertions: [], records: [], seq: 0, indent: indentOf(line) };
      readStepLabel(item[3], found);
      // The step of a task is written `STEP…`, the verification step of a Hotfix entry `HOTFIX<n>.<k>`; it belongs to `owner` when the code above it is the code of `owner`.
      const outside = { type: hotfix ? 'step-outside-hotfix' : 'step-outside-task', line: number, code: item[2], path, ...(hotfix ? { hotfix: owner } : { task: owner }) };
      if (item[2].startsWith('HOTFIX') !== hotfix || parentCode(item[2]) !== owner) {
        issues.push(outside);
        return;
      }
      if (hotfix ? found.category !== null : found.category === null) issues.push({ type: hotfix ? 'hotfix-step-with-category' : 'step-without-category', line: number, code: item[2], path });
      found.seq = steps.length + 1;
      steps.push(step = found);
      return;
    }
    if (step === null) return;
    const part = ITEM_PART.exec(line);
    if (part) {
      // The text on the line of the label, when there is one, is the first line of the part; the lines indented below it follow.
      lastPart = { label: part[1], note: part[2]?.trim() || null, first: part[3]?.trim() || '', lines: [], line: number };
      step.parts[part[1]].push(lastPart);
      return;
    }
    // A line indented under a step continues its last part.
    if (indentOf(line) > 0 && trimmed !== '' && lastPart !== null) lastPart.lines.push(line);
  });
  for (const found of steps) readParts(found);
  return { steps, issues };
}

/** The kind of an item — as `codes.mjs` reads it — that the code of each kind of document is. */
const LEVEL_OF = { requirement: 'req', solution: 'req', draft: 'req', feature: 'ft', task: 'task', hotfix: 'hotfix' };

/**
 * Reads a document that is an entry of the kind `kind` at `path`: its
 * frontmatter as `data`, the title and the status out of it — the title is
 * the first heading of the body when the frontmatter states none — and the
 * body. A document without a frontmatter, or one whose frontmatter names
 * another kind or another code than its place calls for, is listed in `issues`.
 */
function readEntry(path, kind, code) {
  const entry = { kind: LEVEL_OF[kind], code, path, title: null, status: undefined, data: null, issues: [] };
  let document;
  let text;
  try {
    text = readFileSync(path, 'utf8');
    document = parseDocument(text);
  } catch (error) {
    entry.issues.push({ type: 'document-unreadable', path, code, message: error.message });
    return { entry, body: '', firstLine: 0 };
  }
  // The lines the frontmatter takes; the body starts below them.
  const firstLine = text.slice(0, text.length - document.body.length).split(/\r\n|\n|\r/).length - 1;
  const heading = document.body.split(/\r?\n/).find((line) => TITLE.test(line));
  entry.title = heading === undefined ? null : titleOfHeading(TITLE.exec(heading)[1]);
  if (!document.hasFrontmatter) {
    entry.issues.push({ type: 'frontmatter-missing', path, code });
    return { entry, body: document.body, firstLine };
  }
  entry.data = document.data;
  entry.title = document.data.title ?? entry.title;
  entry.status = document.data.status;
  if (document.data.kind !== kind) entry.issues.push({ type: 'kind-mismatch', path, code, expected: kind, found: document.data.kind ?? null });
  if (document.data.code !== code) entry.issues.push({ type: 'code-mismatch', path, expected: code, found: document.data.code ?? null });
  return { entry, body: document.body, firstLine };
}

// The kinds of code a document can carry: the requirement, or the feature, the task or the Hotfix entry it belongs to.
const DOCUMENT_CODE_LEVELS = ['req', 'ft', 'task', 'hotfix'];

/**
 * Reads a Markdown document that is not an entry. It must carry a frontmatter
 * whose kind is `document` and whose code is that of the requirement or of an
 * entry; a document under `decisions/` must record a decision, that is its
 * `type` must be `decision`. A document without a frontmatter is reported as
 * `document-without-frontmatter`, one whose kind, code or type is not what
 * its place calls for as `document-kind`.
 */
function readDocument(path, { decision = false } = {}) {
  const document = { kind: 'document', code: null, path, title: null, type: null, data: null, issues: [] };
  let parsed;
  try {
    parsed = parseDocument(readFileSync(path, 'utf8'));
  } catch (error) {
    document.issues.push({ type: 'document-unreadable', path, message: error.message });
    return document;
  }
  if (!parsed.hasFrontmatter) {
    document.issues.push({ type: 'document-without-frontmatter', path });
    return document;
  }
  const { data } = parsed;
  document.data = data;
  document.code = data.code ?? null;
  document.title = data.title ?? null;
  document.type = data.type ?? null;
  if (data.kind !== 'document') document.issues.push({ type: 'document-kind', path, expected: 'document', found: data.kind ?? null });
  else if (!DOCUMENT_CODE_LEVELS.includes(kindOfCode(data.code))) document.issues.push({ type: 'document-kind', path, expected: 'the code of the requirement or of an entry', found: data.code ?? null });
  else if (decision && data.type !== 'decision') document.issues.push({ type: 'document-kind', path, expected: 'decision', found: data.type ?? null });
  return document;
}

/** The files under `dir`, one below another, by their paths; names that start with a dot are passed over. */
function filesUnder(dir) {
  const found = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (entry.name.startsWith('.')) continue;
    const file = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...filesUnder(file));
    else found.push(file);
  }
  return found;
}

/** The Markdown documents under `dir`, one below another, by their paths. */
function markdownUnder(dir) {
  return filesUnder(dir).filter((file) => file.endsWith('.md'));
}

/** Reads the directory of the feature `code`: its overview, the documents of its tasks in the order of their codes with their steps, and the other Markdown documents in it and under its `artifacts/`. */
function scanFeature(dir, path, code, reqCode) {
  const feature = { kind: 'ft', code, path: null, dir, title: null, status: undefined, data: null, tasks: [], documents: [], issues: [], files: { other: [] } };
  const names = readdirSync(dir).filter((name) => !name.startsWith('.')).sort();
  for (const name of names) {
    const file = join(dir, name);
    if (statSync(file).isDirectory()) {
      if (name !== 'artifacts') feature.issues.push({ type: 'unexpected-directory', path: file, code });
      else feature.documents.push(...markdownUnder(file).map((path) => readDocument(path)));
      continue;
    }
    const kind = classifyFile(name);
    if (kind.type === 'feature') {
      if (kind.code !== code || (reqCode !== null && kind.req !== reqCode)) {
        feature.issues.push({ type: 'file-of-another-feature', path: file, expected: code, found: kind.code });
      } else if (feature.path !== null) {
        feature.issues.push({ type: 'duplicate-file', path: file, kind: 'feature' });
      } else {
        const { entry, body } = readEntry(file, 'feature', code);
        ({ title: feature.title, status: feature.status, data: feature.data } = entry);
        feature.path = file;
        feature.issues.push(...entry.issues);
        feature.body = body;
      }
    } else if (kind.type === 'task') {
      if (feature.tasks.some((task) => task.code === kind.code)) {
        feature.issues.push({ type: 'duplicate-file', path: file, kind: 'task', code: kind.code });
        continue;
      }
      const { entry, body, firstLine } = readEntry(file, 'task', kind.code);
      const task = { ...entry, dir, feature: code, steps: [] };
      if (parentCode(kind.code) !== code) task.issues.push({ type: 'task-of-another-feature', path: file, expected: code, found: parentCode(kind.code) });
      const read = parseSteps(body, { owner: kind.code, path: file, firstLine });
      task.steps = read.steps;
      task.issues.push(...read.issues);
      feature.issues.push(...task.issues);
      feature.tasks.push(task);
    } else if (name.endsWith('.md')) feature.documents.push(readDocument(file));
    else feature.files.other.push(name);
  }
  feature.tasks.sort((a, b) => compareCodes(a.code, b.code) || (a.path < b.path ? -1 : 1));
  for (const task of feature.tasks) task.seq = feature.tasks.indexOf(task) + 1;
  return feature;
}

/** Reads `hotfix/`: one document per Hotfix entry in the order of their numbers with their verification steps; the other Markdown documents there, and those under `hotfix/artifacts/`, belong to the requirement. */
function scanHotfix(dir, path) {
  const result = { entries: [], documents: [], issues: [], others: [] };
  const names = readdirSync(dir).filter((name) => !name.startsWith('.')).sort();
  for (const name of names) {
    const file = join(dir, name);
    if (statSync(file).isDirectory()) {
      if (name !== 'artifacts') result.issues.push({ type: 'unexpected-directory', path: file });
      else result.documents.push(...markdownUnder(file).map((path) => readDocument(path)));
      continue;
    }
    const kind = classifyFile(name);
    if (kind.type !== 'hotfix-entry') {
      if (name.endsWith('.md')) result.documents.push(readDocument(file));
      else result.others.push(name);
      continue;
    }
    if (result.entries.some((entry) => entry.code === kind.code)) {
      result.issues.push({ type: 'duplicate-file', path: file, kind: 'hotfix', code: kind.code });
      continue;
    }
    const { entry, body, firstLine } = readEntry(file, 'hotfix', kind.code);
    const read = parseSteps(body, { owner: kind.code, path: file, hotfix: true, firstLine });
    entry.steps = read.steps;
    entry.seq = result.entries.length + 1;
    entry.issues.push(...read.issues);
    result.issues.push(...entry.issues);
    result.entries.push(entry);
  }
  result.entries.sort((a, b) => compareCodes(a.code, b.code));
  return result;
}

/**
 * Reads the requirement suite in the directory `dir` on the layout of feature
 * 4G: its Plan, Solution and drafts by their names, a feature per directory
 * named by its code — its overview, its tasks with their steps —, one entry
 * per document under `hotfix/` with its verification steps, every other
 * Markdown document as a document of the kind `document`, and everything that
 * could not be read in `issues`. The title and the status of the requirement
 * are those of its Plan. Paths are built from `dir` as it is given. `tasks`
 * and `steps` hold every task of the suite and every step of a task; the
 * verification steps of a Hotfix entry are held by the entry. `documents`
 * holds the documents that are not entries, by their paths, each with the
 * code of the requirement or of the entry it belongs to.
 */
export function scanSuite(dir) {
  const name = basename(dir);
  const code = kindOfCode(name) === 'req' ? name : null;
  const suite = { kind: 'req', code, path: dir, title: null, status: undefined, data: null, body: null, files: { plan: null, solution: null, drafts: [], other: [] }, features: [], tasks: [], steps: [], hotfixes: [], documents: [], issues: [] };
  if (!code) suite.issues.push({ type: 'directory-is-not-a-requirement', path: dir });
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  } catch (error) {
    suite.issues.push({ type: 'directory-unreadable', path: dir, message: error.message });
    return suite;
  }
  const documents = (paths, options) => {
    for (const path of paths) suite.documents.push(readDocument(path, options));
  };
  for (const found of entries) {
    if (found.name.startsWith('.')) continue;
    const path = join(dir, found.name);
    if (found.isDirectory()) {
      if (FEATURE_DIR.test(found.name)) {
        const feature = scanFeature(path, path, found.name, code);
        suite.features.push(feature);
        suite.issues.push(...feature.issues);
        suite.documents.push(...feature.documents);
      } else if (found.name === 'hotfix') {
        const read = scanHotfix(path, path);
        suite.hotfixes.push(...read.entries);
        suite.issues.push(...read.issues);
        suite.documents.push(...read.documents);
        suite.files.other.push(...read.others.map((other) => `hotfix/${other}`));
      } else if (found.name === 'decisions') {
        // Every Markdown document under `decisions/` records a decision; anything else there is listed.
        documents(markdownUnder(path), { decision: true });
        suite.files.other.push(...filesUnder(path).filter((file) => !file.endsWith('.md')).map((file) => `decisions/${file.slice(path.length + 1)}`));
      }
      else if (found.name === 'assets' || found.name === 'artifacts') documents(markdownUnder(path));
      else suite.files.other.push(`${found.name}/`);
      continue;
    }
    const kind = classifyFile(found.name);
    if (kind.type === 'other') {
      // Every Markdown document that is not an entry is a document of the kind `document`.
      if (found.name.endsWith('.md')) suite.documents.push(readDocument(path));
      else suite.files.other.push(found.name);
      continue;
    }
    if (code && kind.req !== null && kind.req !== code) suite.issues.push({ type: 'file-of-another-requirement', path, expected: code, found: kind.req });
    if (kind.type === 'plan' || kind.type === 'solution') {
      if (suite.files[kind.type] !== null) suite.issues.push({ type: 'duplicate-file', path, kind: kind.type });
      else {
        suite.files[kind.type] = found.name;
        // A directory that is not named by a requirement code takes the code its documents name.
        const { entry, body } = readEntry(path, kind.type === 'plan' ? 'requirement' : 'solution', code ?? kind.req);
        suite.issues.push(...entry.issues);
        if (kind.type === 'plan') {
          suite.title = entry.title;
          suite.status = entry.status;
          suite.data = entry.data;
          suite.body = body;
        }
      }
    } else if (kind.type === 'draft') suite.files.drafts.push(found.name);
    else if (kind.type === 'feature' || kind.type === 'hotfix') suite.issues.push({ type: 'old-layout', path, kind: kind.type });
    else suite.issues.push({ type: 'misplaced-file', path, kind: kind.type, code: kind.code });
  }
  suite.features.sort((a, b) => compareCodes(a.code, b.code));
  for (const feature of suite.features) {
    suite.tasks.push(...feature.tasks);
    suite.steps.push(...feature.tasks.flatMap((task) => task.steps));
  }
  suite.documents.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const document of suite.documents) suite.issues.push(...document.issues);
  return suite;
}

/** The documents of a suite that carry the code of the entry `code` names, by their paths; the requirement itself is an entry. */
export function documentsOf(suite, code) {
  return (suite?.documents ?? []).filter((document) => document.code === code);
}
