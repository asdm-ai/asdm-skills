// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `hotfix create` command: the Hotfix record of a requirement, created from the template when it is missing, and an entry with the next number.
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isReservation, requirementByCode, renderTemplate, slugOfReservation } from './cli-create.mjs';
import { classifyFile, parseHotfixRecord } from './docs.mjs';
import { formatCode, mustParseCode } from './codes.mjs';
import { CommandError, parseOptions, required, usage } from './options.mjs';
import { isDirectory, storePath } from './paths.mjs';
import { insertRow, newGuid, transaction } from './schema.mjs';
import { openWorkspace } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the command in the working languages, and the skeleton of an entry it appends.
const TEXT = {
  'zh-CN': {
    colon: '：',
    planUpdated: 'Plan 的进度概要已随之更新。',
    recordCreated: '已建出 Hotfix 记录',
    entryRegistered: '已登记',
    found: '（待补充）',
    entry: ({ code, title, date, found }) => `\n## ${code}：${title}（${date} 立档 · 待排查）\n\n**日期**：${date}　**发现环节**：${found}　**状态**：待排查\n\n### 问题\n\n### 根因\n\n### 修复\n\n### 影响范围\n\n### 验证\n\n### 与特性的关系\n\n`,
  },
  'en-US': {
    colon: ': ',
    planUpdated: 'The progress summary of the Plan was updated with it.',
    recordCreated: 'Hotfix record created',
    entryRegistered: 'Registered',
    found: '(to be stated)',
    entry: ({ code, title, date, found }) => `\n## ${code}: ${title} (${date} · To triage)\n\n**Date**: ${date} **Found in**: ${found} **Status**: To triage\n\n### Problem\n\n### Root cause\n\n### Fix\n\n### Scope\n\n### Verification\n\n### Relation to the features\n\n`,
  },
};

/** Today's date in the working directory's time zone, as the documents write it. */
function today() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

/** The slug of a requirement as the name of its Plan states it; `requirement` when there is no Plan. */
function slugOf(dir, reqCode) {
  for (const file of readdirSync(dir)) {
    const match = new RegExp(`^${reqCode}-Plan-([a-z0-9-]+)\\.md$`).exec(file);
    if (match) return match[1];
  }
  return 'requirement';
}

/** The Hotfix record of a requirement in its directory: the file, or `null` when there is none. */
function recordOf(dir, reqCode) {
  return readdirSync(dir).find((file) => classifyFile(file).type === 'hotfix' && classifyFile(file).req === reqCode) ?? null;
}

/**
 * Creates the Hotfix record of a requirement from the template when the
 * requirement has none, and — with a `title` — appends an entry with the next
 * number of the requirement, in the status "to triage", and registers it in
 * the tracking store in the same transaction. The next number is the largest
 * ever allocated plus one, read from the store and from the record. Returns
 * the path of the record, whether it was created, and the code of the entry;
 * the ledger is not written here.
 */
export function createHotfix(workspace, options) {
  return withWorkspaceLock(workspace.paths, () => createHotfixLocked(workspace, options), { lang: workspace.lang });
}

/** What `createHotfix` does while it holds the lock of the workspace. */
function createHotfixLocked(workspace, { req, title = null, found }) {
  const { root, db, lang } = workspace;
  return transaction(db, () => {
    const requirement = requirementByCode(db, req);
    if (!requirement) throw new CommandError(`${req} is not registered in the tracking store; run \`asdm-backlogs sync\` first`);
    if (isReservation(requirement)) throw new CommandError(`${req} is reserved for "${slugOfReservation(requirement)}" and has no documents yet`);
    const dir = join(root, requirement.path);
    if (!isDirectory(dir)) throw new CommandError(`the directory of ${req} is missing: ${requirement.path}`);
    const file = recordOf(dir, req);
    const path = join(dir, file ?? `${req}-Hotfix-${slugOf(dir, req)}.md`);
    const created = file === null;
    if (created) writeFileSync(path, renderTemplate(lang, 'hotfix', { REQ_CODE: req, SLUG: slugOf(dir, req) }));
    if (title === null) return { path, created, code: null };
    const text = readFileSync(path, 'utf8');
    const numbers = [
      ...db.prepare("SELECT code FROM item WHERE kind = 'hotfix' AND root_id = ?").all(requirement.id).map((row) => Number(row.code.slice(6))),
      ...parseHotfixRecord(text).entries.map((entry) => Number(entry.code.slice(6))),
    ];
    const code = formatCode('hotfix', [Math.max(0, ...numbers) + 1]);
    // The record ends with a line ending; the entry starts after a blank line and ends the same way.
    appendFileSync(path, `${text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n'}${TEXT[lang].entry({ code, title, date: today(), found: found ?? TEXT[lang].found })}`);
    insertRow(db, 'item', { id: newGuid(), kind: 'hotfix', parent_id: requirement.id, root_id: requirement.id, code, path: storePath(root, path), seq: Math.max(0, ...numbers) + 1, status: 'todo', doc_status: 'todo' });
    return { path, created, code };
  });
}

/**
 * `hotfix create --req REQnnn [--title <title>] [--found <where>]`: creates
 * the Hotfix record of a requirement from the template when it has none;
 * with a `title`, appends an entry with the next number and registers it,
 * then runs the sync that places its row in the progress summary of the Plan
 * and exports the ledger.
 */
export async function hotfixCreate({ args = [], cwd, stdout }) {
  const command = 'hotfix create';
  const options = parseOptions(args, ['req', 'title', 'found'], command);
  const code = mustParseCode(required(options, 'req', command));
  if (code.kind !== 'req') throw usage('--req takes the code of a requirement, for example REQ001');
  const title = options.title === undefined ? null : options.title.trim();
  if (title !== null && (title === '' || /[\r\n]/.test(title) || title.length > 200)) throw usage('--title must be one line of text of at most 200 characters');
  if (options.found !== undefined && /[\r\n]/.test(options.found)) throw usage('--found must be one line of text');
  // The run of sync that follows registers the entry's steps and places its row in the progress summary of the Plan. It is loaded here so that the modules do not depend on each other at load time, and before the lock of the workspace is taken: nothing awaits inside a locked section.
  const { hasProblems, problemLines, syncWorkspace } = await import('./cli-sync.mjs');
  const workspace = openWorkspace({ cwd });
  try {
    const { root, lang } = workspace;
    const text = TEXT[lang];
    // The record and its entry are written, and the sync that follows runs, inside the lock of the workspace.
    const { created, report } = withWorkspaceLock(
      workspace.paths,
      () => {
        const made = createHotfix(workspace, { req: formatCode('req', code.numbers), title, found: options.found?.trim() });
        return { created: made, report: made.code === null ? null : syncWorkspace(workspace) };
      },
      { lang },
    );
    if (created.code === null) {
      stdout.write(`${text.recordCreated}${text.colon}${storePath(root, created.path)}\n`);
      return 0;
    }
    stdout.write([`${text.entryRegistered} ${created.code}${text.colon}${storePath(root, created.path)}`, text.planUpdated, ...problemLines(report, lang)].join('\n') + '\n');
    return hasProblems(report) ? 1 : 0;
  } finally {
    workspace.close();
  }
}
