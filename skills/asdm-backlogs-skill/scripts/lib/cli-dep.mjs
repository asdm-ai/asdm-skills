// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `dep` command: the dependencies between entries — adding one, which refuses a circle and writes the line of dependencies of the feature document again; removing one; listing them; and importing the dependencies that the lines of dependencies of the existing documents name.
import { parseDocument } from './frontmatter.mjs';
import { CommandError } from './options.mjs';
import { upstreamOf } from './ready.mjs';
import { identityFrom } from './cli-status.mjs';
import { parseArguments, recordEvent, resolveEntry, writeFrontmatter } from './tracking.mjs';
import { syncWorkspace } from './cli-sync.mjs';
import { openWorkspace } from './workspace.mjs';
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
    unknown: (path, text) => `${path}：「前置依赖」里有识别不了的内容：${text}`,
    missing: (path, code) => `${path}：「前置依赖」里的 ${code} 没有登记在跟踪库里`,
    own: (path, code) => `${path}：「前置依赖」里的 ${code} 是本特性文档自己的条目，不登记为依赖`,
    notWellFormed: 'dep add <code> depends_on <other>, dep remove <code> depends_on <other>, dep list [code]',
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
    unknown: (path, text) => `${path}: the line of dependencies holds what cannot be read: ${text}`,
    missing: (path, code) => `${path}: ${code} of the line of dependencies is not registered in the tracking store`,
    own: (path, code) => `${path}: ${code} of the line of dependencies is an entry of this feature document itself; it is not a dependency`,
    notWellFormed: 'dep add <code> depends_on <other>, dep remove <code> depends_on <other>, dep list [code]',
  },
};


/** Whether `code` is the code of an entry a dependency can name: a feature, a task or a Hotfix entry. */
const DEPENDABLE = /^(?:FT\d{2}[A-Z]?|TASK\d+[A-Z]?\.\d+[A-Z]?|HOTFIX\d+)$/;

/**
 * Changes the dependencies of an entry in the frontmatter of its document,
 * records the event, builds the index again and states the result in the
 * line `line` returns.
 */
function change(workspace, item, dependsOn, line, identity) {
  withWorkspaceLock(workspace.paths, () => {
    writeFrontmatter(workspace, item, { depends_on: dependsOn });
    recordEvent(workspace.db, { entry: item, kind: 'schedule', ...identity, reason: 'dependencies changed' });
    syncWorkspace(workspace);
    return 0;
  }, { lang: workspace.lang });
  return line;
}

/** The entry a dependency names: it has to be in the index, and not a step or a requirement. */
function dependencyOf(db, other, req) {
  if (!DEPENDABLE.test(other)) throw new CommandError(`${other} is not the code of a feature, a task or a Hotfix entry`);
  const target = resolveEntry(db, other, { req });
  if (target.req_code === undefined) throw new CommandError(`${other} is not in the index of the tracking store; run \`asdm-backlogs sync\` first`);
  return target;
}

/** `dep add <code> depends_on <other> [--req REQnnn]`: makes an entry depend on another one; a circle is refused. The dependency is written into the frontmatter of the entry. */
export function depAdd({ args = [], cwd, stdout, env = process.env }) {
  const { words, options } = parseArguments(args, { count: 3, values: ['req'], command: 'dep add' });
  const workspace = openWorkspace({ cwd });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    if (words[1] !== 'depends_on') throw new CommandError(text.notWellFormed, 2);
    const item = resolveEntry(db, words[0], { req: options.req });
    if (!DEPENDABLE.test(item.code)) throw new CommandError(`${item.code} takes no dependency: a feature, a task or a Hotfix entry does`);
    const other = dependencyOf(db, words[2], options.req);
    if (other.code === item.code) throw new CommandError(text.circle(item.code, other.code));
    // A circle: the other entry depends on this one already, directly or through others.
    const reaches = (entry, wanted) => entry.code === wanted || upstreamOf(db, entry.id).some((above) => reaches(above, wanted));
    if (reaches(other, item.code)) throw new CommandError(text.circle(item.code, other.code));
    const dependsOn = db.prepare("SELECT to_id FROM link WHERE from_id = ? AND type = 'depends_on'").all(item.id).map((row) => db.prepare('SELECT code FROM item WHERE id = ?').get(row.to_id)?.code);
    if (dependsOn.includes(other.code)) throw new CommandError(text.already(item.code, other.code));
    dependsOn.push(other.code);
    const line = change(workspace, item, dependsOn.sort(), text.dependsOn(item.code, other.code), identityFrom(env, lang));
    stdout.write(`${line}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `dep remove <code> depends_on <other> [--req REQnnn]`: takes a dependency away from the frontmatter of the entry. */
export function depRemove({ args = [], cwd, stdout, env = process.env }) {
  const { words, options } = parseArguments(args, { count: 3, values: ['req'], command: 'dep remove' });
  const workspace = openWorkspace({ cwd });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    if (words[1] !== 'depends_on') throw new CommandError(text.notWellFormed, 2);
    const item = resolveEntry(db, words[0], { req: options.req });
    const dependsOn = db.prepare("SELECT to_id FROM link WHERE from_id = ? AND type = 'depends_on'").all(item.id).map((row) => db.prepare('SELECT code FROM item WHERE id = ?').get(row.to_id)?.code);
    if (!dependsOn.includes(words[2])) throw new CommandError(text.noDependency(item.code, words[2]));
    const line = change(workspace, item, dependsOn.filter((code) => code !== words[2]), text.removed(item.code, words[2]), identityFrom(env, lang));
    stdout.write(`${line}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `dep list [<code>] [--req REQnnn]`: lists the dependencies of one entry, or of every entry that has any, as the index holds them. */
export function depList({ args = [], cwd, stdout }) {
  // The code is optional: a word that is no option names the entry.
  const words = args.length > 0 && !args[0].startsWith('--') ? [args[0]] : [];
  const { options } = parseArguments(words.length === 0 ? args : args.slice(1), { count: 0, values: ['req'], command: 'dep list' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    const codeOf = (id) => db.prepare('SELECT code FROM item WHERE id = ?').get(id)?.code ?? '?';
    const items = words.length === 0 ? db.prepare("SELECT DISTINCT item.* FROM item JOIN link ON link.from_id = item.id WHERE link.type = 'depends_on' ORDER BY item.rowid").all().filter((item) => options.req === undefined || item.req_code === options.req) : [resolveEntry(db, words[0], { req: options.req })];
    const lines = [];
    let total = 0;
    for (const item of items) {
      const dependsOn = db.prepare("SELECT to_id FROM link WHERE from_id = ? AND type = 'depends_on' ORDER BY rowid").all(item.id).map((row) => codeOf(row.to_id));
      if (dependsOn.length === 0 && words.length !== 0) {
        lines.push(`${item.code}${text.colon}${text.label}${text.colon}${text.none}`);
        continue;
      }
      if (dependsOn.length === 0) continue;
      lines.push(`${item.code}${text.colon}${text.label}${text.colon}${dependsOn.join(text.list)}`);
      total += dependsOn.length;
    }
    if (words.length === 0) lines.push(text.total(total));
    stdout.write(lines.length === 0 ? `${text.total(0)}\n` : `${lines.join('\n')}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** Whether `other` depends on `entry` already, directly or through others — making the dependency of `entry` on `other` a circle. */
export function wouldCircle(db, entry, other) {
  const reaches = (item, wanted) => item.code === wanted || upstreamOf(db, item.id).some((above) => reaches(above, wanted));
  return reaches(other, entry.code);
}

/** The dependencies `entry` states as its document does, by their code; `dependencyOf` refuses a code that is no dependency. */
function dependsOnOf(db, item, req) {
  return db.prepare("SELECT to_id FROM link WHERE from_id = ? AND type = 'depends_on' ORDER BY rowid").all(item.id).map((row) => db.prepare('SELECT code FROM item WHERE id = ?').get(row.to_id)?.code).filter((code) => code !== undefined);
}

/**
 * Adds a dependency as the board does, with the lock of the workspace held:
 * `dep add` without the command line. Returns whether the document changed
 * and the line the command states.
 */
export function addDependency(workspace, { code, dependsOn, req }) {
  const text = TEXT[workspace.lang];
  const item = resolveEntry(workspace.db, code, { req });
  if (!DEPENDABLE.test(item.code)) throw new CommandError(`${item.code} takes no dependency: a feature, a task or a Hotfix entry does`);
  const other = dependencyOf(workspace.db, dependsOn, req);
  if (other.code === item.code || wouldCircle(workspace.db, item, other)) throw new CommandError(text.circle(item.code, other.code));
  const current = dependsOnOf(workspace.db, item, req);
  // A dependency that is registered already changes nothing: the proposal of an agent may name it, and the person who confirmed it is told so.
  if (current.includes(other.code)) return { changed: false, line: text.already(item.code, other.code) };
  const line = change(workspace, item, [...current, other.code].sort(), text.dependsOn(item.code, other.code), { actor: 'agent', source: 'board' });
  return { changed: true, line };
}

/** Takes a dependency away as the board does; `dep remove` without the command line. */
export function removeDependency(workspace, { code, dependsOn, req }) {
  const text = TEXT[workspace.lang];
  const item = resolveEntry(workspace.db, code, { req });
  const current = dependsOnOf(workspace.db, item, req);
  if (!current.includes(dependsOn)) throw new CommandError(text.noDependency(item.code, dependsOn));
  const line = change(workspace, item, current.filter((code) => code !== dependsOn), text.removed(item.code, dependsOn), { actor: 'agent', source: 'board' });
  return { changed: true, line };
}

/** The dependencies of one entry, or of every entry that has any, as lines of text for the verification of the board. */
export function listDependencies(workspace, { code, req } = {}) {
  const { db, lang } = workspace;
  const text = TEXT[lang];
  const codeOf = (id) => db.prepare('SELECT code FROM item WHERE id = ?').get(id)?.code ?? '?';
  const items = code === undefined ? db.prepare("SELECT DISTINCT item.* FROM item JOIN link ON link.from_id = item.id WHERE link.type = 'depends_on' ORDER BY item.rowid").all() : [resolveEntry(db, code, { req })];
  const lines = [];
  for (const item of items) {
    const dependsOn = dependsOnOf(db, item, req);
    if (dependsOn.length === 0) continue;
    lines.push(`${item.code}${text.colon}${text.label}${text.colon}${dependsOn.join(text.list)}`);
  }
  return lines;
}

/** What the document of an entry states as its dependencies — the `depends_on` of its frontmatter, by code — or `null` when it states none. */
export function readDependsLine(text) {
  const { data } = parseDocument(text);
  if (!Array.isArray(data?.depends_on)) return null;
  // The line of the frontmatter that states the dependencies, as it is written.
  const line = text.split(/\r?\n/).findIndex((found) => /^depends_on:/.test(found));
  return { line: line + 1, text: line === -1 ? `depends_on: ${JSON.stringify(data.depends_on)}` : text.split(/\r?\n/)[line] };
}

/** The heading of the preconditions of a feature overview — `## 前置条件` or `## Preconditions` — with the line it is on, or `null` when the document has no such section. */
export function readPreconditionsHeading(text) {
  const lines = text.split(/\r?\n/);
  const line = lines.findIndex((found) => /^## (前置条件|Preconditions)\s*$/.test(found));
  return line === -1 ? null : { line: line + 1, text: lines[line] };
}
