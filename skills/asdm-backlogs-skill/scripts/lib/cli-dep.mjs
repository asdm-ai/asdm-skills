// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `dep` command: the dependencies between entries — adding one, which refuses a circle and writes the line of dependencies of the feature document again; removing one; listing them; and importing the dependencies that the lines of dependencies of the existing documents name.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { suitesOf } from './cli-inspect.mjs';
import { compareCodes, parseCode } from './codes.mjs';
import { CommandError } from './options.mjs';
import { storePath } from './paths.mjs';
import { downstreamOf, upstreamOf } from './ready.mjs';
import { deleteRow, getRow, insertRow, listRows } from './schema.mjs';
import { parseArguments, resolveEntry } from './tracking.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the command in the working languages.
const TEXT = {
  'zh-CN': {
    list: '、',
    colon: '：',
    label: '前置依赖',
    none: '无',
    dependsOn: (code, other) => `${code} 依赖 ${other}`,
    already: (code, other) => `${code} 已经依赖 ${other}`,
    noDependency: (code, other) => `${code} does not depend on ${other}`,
    removed: (code, other) => `${code} 不再依赖 ${other}`,
    circle: (code, other) => `${other} 已经（直接或间接）依赖 ${code}，${code} 再依赖 ${other} 就会成环，没有添加`,
    total: (count) => `共 ${count} 条依赖`,
    imported: (added, unknown, missing) => `导入依赖 ${added} 条；识别不了 ${unknown} 处，没有登记 ${missing} 个`,
    unknown: (path, text) => `${path}：「前置依赖」里有识别不了的内容：${text}`,
    missing: (path, code) => `${path}：「前置依赖」里的 ${code} 没有登记在跟踪库里`,
    own: (path, code) => `${path}：「前置依赖」里的 ${code} 是本特性文档自己的条目，不登记为依赖`,
    notWellFormed: 'dep add <code> depends_on <other>, dep remove <code> depends_on <other>, dep list [code] or dep import',
  },
  'en-US': {
    list: ', ',
    colon: ': ',
    label: 'Depends on',
    none: 'none',
    dependsOn: (code, other) => `${code} depends on ${other}`,
    already: (code, other) => `${code} depends on ${other} already`,
    noDependency: (code, other) => `${code} does not depend on ${other}`,
    removed: (code, other) => `${code} no longer depends on ${other}`,
    circle: (code, other) => `${other} depends on ${code} already, directly or through others; ${code} cannot depend on ${other} as well — the dependencies would form a circle, so nothing was added`,
    total: (count) => `${count} dependenc(y/ies)`,
    imported: (added, unknown, missing) => `${added} dependenc(y/ies) imported; ${unknown} line(s) hold what cannot be read, ${missing} code(s) are not registered`,
    unknown: (path, text) => `${path}: the line of dependencies holds what cannot be read: ${text}`,
    missing: (path, code) => `${path}: ${code} of the line of dependencies is not registered in the tracking store`,
    own: (path, code) => `${path}: ${code} of the line of dependencies is an entry of this feature document itself; it is not a dependency`,
    notWellFormed: 'dep add <code> depends_on <other>, dep remove <code> depends_on <other>, dep list [code] or dep import',
  },
};

// The line of a feature document that states what the feature depends on: a bold label in either working language, in a quotation or not.
const DEPENDS_LINE = /^(\s*(?:>\s*)?\*\*(?:前置依赖|Depends on)\*\*\s*[:：]\s*)(.*)$/;

// A code as a document names it.
const CODE = /\b(?:REQ\d{3}|FT\d{2}[A-Z]?|HOTFIX\d+(?:\.\d+)?|TASK\d+[A-Z]?\.\d+|STEP\d+[A-Z]?\.\d+\.\d+)\b/g;

/** The codes a text names, each once, in the order of the text. */
export function codesIn(text) {
  return [...new Set(String(text ?? '').match(CODE) ?? [])].filter((code) => parseCode(code) !== null);
}

/**
 * The line of dependencies of a feature document: its number — counted from
 * 1 — and what it states after the label; `null` when the document has no
 * such line.
 */
export function readDependsLine(text) {
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((line) => DEPENDS_LINE.test(line));
  return index === -1 ? null : { line: index + 1, text: DEPENDS_LINE.exec(lines[index])[2].trim() };
}

// The heading of the preconditions of a feature document: a heading of any level, or a bold label, in either working language.
const PRECONDITIONS = /^\s*(?:>\s*)?(?:#{1,6}\s+.*(?:前置条件|[Pp]reconditions?)|\*\*(?:前置条件|[Pp]reconditions?)\*\*)/;

/**
 * The heading of the preconditions of a document: its number — counted from 1
 * — and the heading as it stands; `null` when the document has no such
 * heading.
 */
export function readPreconditionsHeading(text) {
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((line) => PRECONDITIONS.test(line));
  return index === -1 ? null : { line: index + 1, text: lines[index].trim() };
}

/**
 * What the line of dependencies of the document of a feature states: every
 * dependency of the feature and of the entries of its document, each written
 * as the entry that depends and what it depends on — the feature alone names
 * what it depends on alone —, in a fixed form. What lies outside the
 * requirement suite is not written: the line is made by the commands.
 */
function dependsText(db, feature, lang) {
  const text = TEXT[lang];
  const entries = [feature, ...listRows(db, 'item').filter((item) => item.path === feature.path && item.id !== feature.id && item.deleted_at === null)];
  const pairs = [];
  for (const entry of entries) {
    for (const other of upstreamOf(db, entry.id)) pairs.push({ entry, other, written: entry.id === feature.id ? other.code : `${entry.code} ← ${other.code}` });
  }
  if (pairs.length === 0) return text.none;
  return pairs.sort((a, b) => compareCodes(a.entry.code, b.entry.code) || compareCodes(a.other.code, b.other.code)).map((pair) => pair.written).join(text.list);
}

/**
 * The document of a feature with its line of dependencies stating `depends`:
 * the line is replaced where it is; a document that has none gets one after
 * its status line, as a quotation when that line is one. Every other byte
 * stays as it is.
 */
export function writeDependsLine(document, depends, { lang = 'zh-CN' } = {}) {
  const text = TEXT[lang];
  const parts = document.split(/(\r?\n)/);
  const index = parts.findIndex((part) => DEPENDS_LINE.test(part));
  if (index !== -1) {
    parts[index] = parts[index].replace(DEPENDS_LINE, `$1${depends}`);
    return parts.join('');
  }
  const statusAt = parts.findIndex((part) => /^\s*(?:>\s*)?\*\*(?:状态|Status)\s*[:：]/.test(part));
  if (statusAt === -1) throw new CommandError('the document has neither a status line nor a line of dependencies; a line of dependencies follows the status line');
  const ending = parts[statusAt + 1] ?? '\n';
  parts.splice(statusAt + 1, 0, ending, `${/^\s*>/.test(parts[statusAt]) ? '> ' : ''}**${text.label}**${text.colon}${depends}`);
  return parts.join('');
}

/** The feature whose document an entry lies in: the entry itself when it is a feature, else the feature above a task or a step. */
function featureOf(db, item) {
  let current = item;
  while (current.kind !== 'ft') current = getRow(db, 'item', current.parent_id);
  return current;
}

/** Whether a dependency of `item` on `other` would form a circle: when `item` can be reached from `other` through the dependencies that exist. */
export function wouldCircle(db, item, other) {
  const seen = new Set([other.id]);
  const visit = (entry) => {
    if (entry.id === item.id) return true;
    for (const next of upstreamOf(db, entry.id)) {
      if (seen.has(next.id)) continue;
      seen.add(next.id);
      if (visit(next)) return true;
    }
    return false;
  };
  return visit(other);
}

const hasDependency = (db, item, other) => listRows(db, 'link').some((link) => link.from_id === item.id && link.to_id === other.id && link.type === 'depends_on');

/** Writes the line of dependencies of the document an entry lies in — nothing for a Hotfix entry, whose record has no such line. */
function writeDocument(workspace, item) {
  const { db, root, lang } = workspace;
  if (item.kind === 'hotfix' || (item.kind === 'step' && item.code.startsWith('HOTFIX'))) return;
  const file = join(root, item.path);
  if (!existsSync(file)) return;
  writeFileSync(file, writeDependsLine(readFileSync(file, 'utf8'), dependsText(db, featureOf(db, item), lang), { lang }));
}

/**
 * Makes the entry `code` depend on the entry `dependsOn` of an open workspace
 * — what `dep add` does, as the command line and the server of the board call
 * it alike: a dependency that would form a circle is refused, the line of
 * dependencies of the feature document is written again and the ledger is
 * exported, all inside the lock of the workspace. Returns the two entries,
 * whether anything changed — an entry that depends on the other already
 * changes nothing — and the line of the result. `req` names the requirement
 * when a code is held by entries of several requirements.
 */
export function addDependency(workspace, { code, dependsOn, req }) {
  return withWorkspaceLock(workspace.paths, () => addWithin(workspace, { code, dependsOn, req }), { lang: workspace.lang });
}

/** What `addDependency` does while it holds the lock of the workspace. */
function addWithin(workspace, { code, dependsOn, req }) {
  const { db, lang } = workspace;
  const text = TEXT[lang];
  const item = resolveEntry(db, code, { req });
  const other = resolveEntry(db, dependsOn, { req });
  if (item.id === other.id || wouldCircle(db, item, other)) throw new CommandError(text.circle(item.code, other.code));
  if (hasDependency(db, item, other)) return { item, other, changed: false, line: text.already(item.code, other.code) };
  insertRow(db, 'link', { from_id: item.id, to_id: other.id, type: 'depends_on' });
  writeDocument(workspace, item);
  writeLedger(workspace.paths, db);
  return { item, other, changed: true, line: text.dependsOn(item.code, other.code) };
}

/** `dep remove <code> depends_on <other>`: takes the dependency away and writes the line of dependencies again. */
function remove(workspace, words, options) {
  const { db, lang } = workspace;
  const text = TEXT[lang];
  if (words[1] !== 'depends_on') throw new CommandError(text.notWellFormed, 2);
  const item = resolveEntry(db, words[0], { req: options.req });
  const other = resolveEntry(db, words[2], { req: options.req });
  if (!hasDependency(db, item, other)) throw new CommandError(text.noDependency(item.code, other.code));
  deleteRow(db, 'link', { from_id: item.id, to_id: other.id, type: 'depends_on' });
  writeDocument(workspace, item);
  writeLedger(workspace.paths, db);
  return text.removed(item.code, other.code);
}

/** What `dep list [<code>]` states on an open workspace: what the entry `code` depends on and what depends on it, or — for no code — every dependency of the workspace, in the order of the documents, with the count. `req` names the requirement when a code is held by entries of several requirements. */
export function listDependencies(workspace, { code = undefined, req } = {}) {
  const { db, lang } = workspace;
  const text = TEXT[lang];
  if (code !== undefined) {
    const item = resolveEntry(db, code, { req });
    const byCode = (a, b) => compareCodes(a.code, b.code);
    return [
      ...upstreamOf(db, item.id).sort(byCode).map((other) => text.dependsOn(item.code, other.code)),
      ...downstreamOf(db, item.id).sort(byCode).map((other) => text.dependsOn(other.code, item.code)),
    ];
  }
  // The dependencies come in the order of the documents: the features before the tasks, each by its code.
  const level = ['req', 'ft', 'hotfix', 'task', 'step'];
  const links = db
    .prepare("SELECT from_id, to_id FROM link WHERE type = 'depends_on'")
    .all()
    .map((link) => ({ code: getRow(db, 'item', link.from_id)?.code ?? '', level: level.indexOf(getRow(db, 'item', link.from_id)?.kind), other: getRow(db, 'item', link.to_id)?.code ?? '' }));
  return [...links.sort((a, b) => a.level - b.level || compareCodes(a.code, b.code) || compareCodes(a.other, b.other)).map((link) => text.dependsOn(link.code, link.other)), text.total(links.length)];
}

/**
 * `dep import`: reads the line of dependencies of every feature document and
 * turns the codes it names into dependencies of the feature — a code that is
 * registered and is not an entry of the document itself. What cannot be
 * read, and what is not registered, is listed; the documents are not changed.
 */
function importDependencies(workspace, options) {
  const { db, root, paths, lang } = workspace;
  const text = TEXT[lang];
  const issues = [];
  let added = 0;
  let unknown = 0;
  let missing = 0;
  for (const suite of suitesOf(paths, root, [])) {
    if (options.req !== undefined && suite.code !== options.req) continue;
    const requirement = db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NULL").get(suite.code);
    for (const feature of suite.features) {
      const path = storePath(root, feature.path);
      const line = readDependsLine(readFileSync(feature.path, 'utf8'));
      if (line === null || line.text === text.none || line.text === '无' || line.text === 'none') continue;
      const codes = codesIn(line.text);
      // What is left of the line once the codes are gone: a condition that lies outside the suite, or a word.
      const rest = line.text.replace(CODE, '').replace(/[\s,，、;；.。:：()（）[\]【】\-—–/]+/g, '').trim();
      if (rest !== '') {
        unknown += 1;
        issues.push(text.unknown(path, rest));
      }
      const item = requirement ? db.prepare("SELECT * FROM item WHERE kind = 'ft' AND code = ? AND root_id = ? AND deleted_at IS NULL").get(feature.code, requirement.id) : undefined;
      if (!item) {
        missing += codes.length;
        continue;
      }
      const own = new Set([feature.code, ...feature.tasks.map((task) => task.code), ...feature.tasks.flatMap((task) => task.steps.map((step) => step.code))]);
      for (const code of codes) {
        if (own.has(code)) {
          issues.push(text.own(path, code));
          continue;
        }
        let other;
        try {
          other = resolveEntry(db, code, { req: options.req });
        } catch {
          missing += 1;
          issues.push(text.missing(path, code));
          continue;
        }
        if (hasDependency(db, item, other)) continue;
        if (wouldCircle(db, item, other)) {
          issues.push(text.circle(item.code, other.code));
          continue;
        }
        insertRow(db, 'link', { from_id: item.id, to_id: other.id, type: 'depends_on' });
        added += 1;
      }
    }
  }
  writeLedger(paths, db);
  return [...issues, text.imported(added, unknown, missing)];
}

/** The `dep` command; the command line names the action. */
export function dep({ action, args = [], cwd, stdout }) {
  const workspace = openWorkspace({ cwd, readOnly: action === 'list' });
  try {
    // What writes — the line of dependencies of a document, the store and the ledger — does so inside the lock of the workspace.
    const locked = (fn) => withWorkspaceLock(workspace.paths, fn, { lang: workspace.lang });
    let lines;
    if (action === 'add') {
      const { words, options } = parseArguments(args, { count: 3, values: ['req'], command: 'dep add' });
      if (words[1] !== 'depends_on') throw new CommandError(TEXT[workspace.lang].notWellFormed, 2);
      // The write takes the lock of the workspace itself, as the server of the board takes it when it writes a dependency a person confirmed.
      lines = [addDependency(workspace, { code: words[0], dependsOn: words[2], req: options.req }).line];
    } else if (action === 'remove') {
      const { words, options } = parseArguments(args, { count: 3, values: ['req'], command: 'dep remove' });
      lines = [locked(() => remove(workspace, words, options))];
    } else if (action === 'list') {
      const code = args[0] !== undefined && !args[0].startsWith('--') ? args[0] : undefined;
      const { options } = parseArguments(code === undefined ? args : args.slice(1), { count: 0, values: ['req'], command: 'dep list' });
      lines = listDependencies(workspace, { code, req: options.req });
    } else {
      const { options } = parseArguments(args, { count: 0, values: ['req'], command: 'dep import' });
      lines = locked(() => importDependencies(workspace, options));
    }
    stdout.write(`${lines.join('\n')}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

export const depAdd = (options) => dep({ ...options, action: 'add' });
export const depRemove = (options) => dep({ ...options, action: 'remove' });
export const depList = (options) => dep({ ...options, action: 'list' });
export const depImport = (options) => dep({ ...options, action: 'import' });
