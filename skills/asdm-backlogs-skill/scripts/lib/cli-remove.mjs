// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `remove` command, which takes an entry out of its document — a requirement out of its directory — and marks it as deleted, and the `restore` command, which takes the mark away.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isReservation } from './cli-create.mjs';
import { problemLines, syncWorkspace } from './cli-sync.mjs';
import { featureCode } from './codes.mjs';
import { findEntry, parseFeatureDoc, parseHotfixRecord } from './docs.mjs';
import { CommandError } from './options.mjs';
import { changeRow, getRow, transaction } from './schema.mjs';
import { markDeleted, parseArguments, recordEvent, resolveEntry } from './tracking.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the commands in the working languages.
const TEXT = {
  'zh-CN': {
    colon: '：',
    confirm: (code) => `${code} will be taken out of its documents and marked as deleted; run the command again with --yes to carry it out`,
    reserved: 'a reserved number is kept; it is handed out to the requirement it was reserved for',
    removed: (code, count) => `${code}：已删除${count > 1 ? `（连同它下面的 ${count - 1} 个条目）` : ''}`,
    restored: (code) => `${code}：已恢复`,
    notDeleted: (code) => `${code} 没有被标记为删除`,
  },
  'en-US': {
    colon: ': ',
    confirm: (code) => `${code} will be taken out of its documents and marked as deleted; run the command again with --yes to carry it out`,
    reserved: 'a reserved number is kept; it is handed out to the requirement it was reserved for',
    removed: (code, count) => `${code}: removed${count > 1 ? ` (with the ${count - 1} entries under it)` : ''}`,
    restored: (code) => `${code}: restored`,
    notDeleted: (code) => `${code} is not marked as deleted`,
  },
};

/** The lines of a text from `first` to `last` — counted from 1 — taken out; every other byte stays as it is. */
function removeLines(text, first, last) {
  const parts = text.split(/(\r?\n)/);
  parts.splice((first - 1) * 2, (last - first + 1) * 2);
  return parts.join('');
}

/** The last line of the section that starts at `first`: the line before the next heading of `levels`, or the last line of the text. */
function sectionEnd(lines, first, levels) {
  const heading = new RegExp(`^#{${levels}}\\s`);
  for (let index = first; index < lines.length; index += 1) if (heading.test(lines[index])) return index;
  return lines.length;
}

/**
 * Takes an entry out of its document: a requirement out of its directory, a
 * feature out of its document file, a task or a Hotfix entry with its
 * section, a step with its line. What lies under the entry goes with it.
 */
function takeOutOfDocument(workspace, item) {
  const { root } = workspace;
  const file = join(root, item.path);
  if (item.kind === 'req') {
    if (!existsSync(file)) return;
    rmSync(file, { recursive: true, force: true });
    return;
  }
  if (item.kind === 'ft') {
    if (existsSync(file)) rmSync(file);
    return;
  }
  if (!existsSync(file)) throw new CommandError(`the document at ${item.path} is missing; run \`asdm-backlogs sync\` first`);
  const text = readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  let written;
  if (item.kind === 'hotfix' || (item.kind === 'step' && item.code.startsWith('HOTFIX'))) {
    const entry = findEntry(parseHotfixRecord(text), item.code);
    if (!entry) throw new CommandError(`${item.code} is not in the Hotfix record`);
    // An entry goes with its verification steps, up to the next heading of the first two levels; a step is one line.
    written = entry.kind === 'hotfix' ? removeLines(text, entry.line, sectionEnd(lines, entry.line, '1,2')) : removeLines(text, entry.line, entry.line);
  } else {
    const entry = findEntry(parseFeatureDoc(text, { code: featureCode(item.code) }), item.code);
    if (!entry) throw new CommandError(`${item.code} is not in the document`);
    // A task goes with its steps, up to the next heading of the first three levels; a step is one line.
    written = entry.kind === 'task' ? removeLines(text, entry.line, sectionEnd(lines, entry.line, '1,3')) : removeLines(text, entry.line, entry.line);
  }
  writeFileSync(file, written);
}

/** `remove <code> --yes`: takes an entry out of its document, marks it and the entries under it as deleted, and keeps everything in step. Without `--yes` nothing changes. */
export function remove({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, flags: ['yes'], values: ['req'], command: 'remove' });
  const workspace = openWorkspace({ cwd });
  try {
    return withWorkspaceLock(workspace.paths, () => removeEntry(workspace, words, options, stdout), { lang: workspace.lang });
  } finally {
    workspace.close();
  }
}

/** What `remove` does while it holds the lock of the workspace. */
function removeEntry(workspace, words, options, stdout) {
  const { db, lang } = workspace;
  const item = resolveEntry(db, words[0], { req: options.req });
  if (options.yes !== true) throw new CommandError(TEXT[lang].confirm(item.code));
  if (isReservation(item)) throw new CommandError(TEXT[lang].reserved);
  // The document loses the entry first; the store marks it by the command line.
  takeOutOfDocument(workspace, item);
  const codes = markDeleted(db, item, { actor: 'agent', source: 'cli' });
  const report = syncWorkspace(workspace);
  stdout.write(`${[TEXT[lang].removed(item.code, codes.length), ...problemLines(report, lang)].join('\n')}\n`);
  return 0;
}

/** `restore <code>`: takes the mark of deletion away from an entry and from the entries under it. What the documents lost is not brought back by it: an entry that no document holds is marked again by the next `sync`. */
export function restore({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['req'], command: 'restore' });
  const workspace = openWorkspace({ cwd });
  try {
    return withWorkspaceLock(workspace.paths, () => restoreEntry(workspace, words, options, stdout), { lang: workspace.lang });
  } finally {
    workspace.close();
  }
}

/** What `restore` does while it holds the lock of the workspace. */
function restoreEntry(workspace, words, options, stdout) {
  const { db, lang, paths } = workspace;
  const item = resolveEntry(db, words[0], { req: options.req, deleted: true });
  transaction(db, () => {
    const restoreItem = (entry) => {
      changeRow(db, 'item', entry.id, { deleted_at: null });
      recordEvent(db, { itemId: entry.id, kind: 'restored', toStatus: entry.status });
      for (const child of db.prepare('SELECT * FROM item WHERE parent_id = ? AND deleted_at IS NOT NULL').all(entry.id)) restoreItem(getRow(db, 'item', child.id));
    };
    restoreItem(item);
  });
  writeLedger(paths, db);
  stdout.write(`${TEXT[lang].restored(item.code)}\n`);
  return 0;
}
