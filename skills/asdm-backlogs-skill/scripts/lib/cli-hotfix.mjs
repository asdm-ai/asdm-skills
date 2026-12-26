// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `hotfix create` command: a Hotfix entry of a requirement is a document under `hotfix/` of the requirement, made from the template with the next number.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownerOf, renderTemplate } from './cli-create.mjs';
import { CommandError, parseOptions, required } from './options.mjs';
import { storePath } from './paths.mjs';
import { recordEvent, resolveEntry } from './tracking.mjs';
import { syncWorkspace } from './cli-sync.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

/** A slug for the document of a Hotfix entry: the one given, or `hotfix-<number>`. */
function slugOf(given, number) {
  if (given !== undefined) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(given) || given.length > 64) throw new CommandError('asdm-backlogs hotfix create: --slug must be lower-case letters, digits and single hyphens, and at most 64 characters long', 2);
    return given;
  }
  return `hotfix-${number}`;
}

/**
 * Creates the document of a Hotfix entry of a requirement under `hotfix/`
 * with the next number, from the template; the entry belongs to the
 * requirement like a feature does. Returns the code, the directory and the
 * file.
 */
export function createHotfix(workspace, { req, title, slug }) {
  const lang = workspace.lang;
  return withWorkspaceLock(workspace.paths, () => {
    const { paths, db, root } = workspace;
    const requirement = resolveEntry(db, req);
    if (requirement.kind !== 'req') throw new CommandError(`${req} is not the code of a requirement`);
    // The next number: the largest a document under hotfix/ or an event of the history states, plus one.
    const documents = db.prepare("SELECT code FROM item WHERE kind = 'hotfix' AND req_code = ?").all(req);
    const events = db.prepare("SELECT code FROM event WHERE req_code = ? AND kind IN ('created', 'deleted') AND code LIKE 'HOTFIX%'").all(req);
    const number = [...documents, ...events].reduce((largest, row) => Math.max(largest, Number(/^HOTFIX(\d+)$/.exec(row.code)?.[1] ?? 0)), 0) + 1;
    const code = `HOTFIX${number}`;
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const values = { REQ_CODE: req, HF_NO: String(number), TITLE: title, DATE: date, LANG: lang, OWNER: ownerOf(workspace) ?? 'TODO' };
    const dir = join(paths.backlogs, req, 'hotfix');
    mkdirSync(dir, { recursive: true });
    const file = `${code}-${slugOf(slug, number)}.md`;
    const path = join(dir, file);
    if (existsSync(path)) throw new CommandError(`${path} already exists`);
    writeFileSync(path, renderTemplate(lang, 'hotfix', values));
    recordEvent(db, { entry: { reqCode: req, code }, kind: 'created', toStatus: 'todo', actor: 'agent', source: 'cli' });
    syncWorkspace(workspace);
    writeLedger(workspace.paths, db);
    return { code, dir, file };
  }, { lang });
}

/** `hotfix create --req REQnnn --title <title> [--slug <slug>]`: creates the document of a Hotfix entry with the next number. */
export function hotfixCreate({ args = [], cwd, stdout }) {
  const options = parseOptions(args, ['req', 'title', 'slug'], 'hotfix create');
  const req = required(options, 'req', 'hotfix create');
  const title = required(options, 'title', 'hotfix create');
  const workspace = openWorkspace({ cwd });
  try {
    const made = createHotfix(workspace, { req, title, slug: options.slug });
    const text = workspace.lang === 'zh-CN' ? ['已创建', '：'] : ['Created', ': '];
    stdout.write(`${text[0]} ${made.code}${text[1]}${storePath(workspace.root, join(made.dir, made.file))}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}
