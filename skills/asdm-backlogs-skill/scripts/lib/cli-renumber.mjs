// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The renumber command: a requirement whose number is in conflict gets the next number; its directory and its files are renamed and the tracking store follows.
import { basename, dirname, join } from 'node:path';
import { parseDocument, updateDocument } from './frontmatter.mjs';
import { syncWorkspace } from './cli-sync.mjs';
import { nextNumber } from './cli-create.mjs';
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { requirementByCode } from './cli-create.mjs';
import { formatCode, mustParseCode } from './codes.mjs';
import { classifyFile } from './docs.mjs';
import { CommandError, usage } from './options.mjs';
import { isDirectory, storePath } from './paths.mjs';
import { getRow, transaction } from './schema.mjs';
import { recordEvent } from './tracking.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the report in the working languages.
const TEXT = {
  'zh-CN': {
    renamed: (oldCode, code, files) => `${oldCode} 已改为 ${code}：目录与 ${files} 个文件已改名，跟踪库随之更新，关联关系保持不变`,
    references: (oldCode, count) => `文档内容里还有 ${count} 处写着 ${oldCode}（标题与链接），需要手工修改`,
    noReferences: (oldCode) => `文档内容里没有写着 ${oldCode} 的地方`,
  },
  'en-US': {
    renamed: (oldCode, code, files) => `${oldCode} was renumbered to ${code}: the directory and ${files} files were renamed, the tracking store follows and the links are unchanged`,
    references: (oldCode, count) => `${count} places in the documents still say ${oldCode} (titles and links) and have to be corrected by hand`,
    noReferences: (oldCode) => `no place in the documents says ${oldCode} any more`,
  },
};

/**
 * `renumber REQnnn`: gives the requirement the next number that was never
 * allocated, renames its directory and the files that carry the old code
 * with it, writes the new code into the frontmatter of the documents of the
 * requirement and builds the index again. The links between entries are
 * what the documents state and stay as they are. The text inside the
 * documents is not changed beyond the frontmatter; the places that still
 * name the old code are counted and reported. A directory that holds the files of more
 * than one requirement is refused: such files cannot be told apart.
 */
export function renumber({ args = [], cwd, stdout }) {
  const [given, ...rest] = args;
  if (given === undefined || rest.length > 0) throw usage('renumber takes the code of a requirement: renumber REQ003');
  let code;
  try {
    code = mustParseCode(given);
  } catch {
    code = null;
  }
  if (!code || code.kind !== 'req') throw usage(`renumber takes the code of a requirement, for example REQ003: ${given}`);
  const oldCode = formatCode('req', code.numbers);
  const workspace = openWorkspace({ cwd });
  try {
    return withWorkspaceLock(workspace.paths, () => renumberLocked(workspace, oldCode, stdout), { lang: workspace.lang });
  } finally {
    workspace.close();
  }
}

/** Every file below a directory, by its path, one below another. */
function filesUnder(dir, base = dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((one, other) => (one.name < other.name ? -1 : 1))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) filesUnder(path, base, found);
    else found.push(path);
  }
  return found;
}

/** What `renumber` does while it holds the lock of the workspace. */
function renumberLocked(workspace, oldCode, stdout) {
  const { db, root, paths, lang } = workspace;
  const result = transaction(db, () => {
    // A number kept for a requirement that is to come is history, not an entry: there are no documents to renumber.
    const requirement = requirementByCode(db, oldCode);
    const reserved = getRow(db, 'reservation', oldCode);
    if (!requirement && reserved === undefined) throw new CommandError(`${oldCode} is not registered in the tracking store; run \`asdm-backlogs sync\` first`);
    if (reserved !== undefined) throw new CommandError(`${oldCode} is a reserved number without documents; there is nothing to renumber`);
    const dir = join(root, requirement.path);
    if (!isDirectory(dir)) throw new CommandError(`the directory of ${oldCode} is missing: ${requirement.path}`);
    // Every document of the suite, at any depth: the Plan and the Solution at its top, the overview of a feature in the directory of the feature, the documents of the tasks beside it.
    const files = filesUnder(dir);
    const kinds = files.map((file) => classifyFile(basename(file)));
    const plans = kinds.filter((kind) => kind.type === 'plan').length;
    const solutions = kinds.filter((kind) => kind.type === 'solution').length;
    if (plans !== 1 || solutions !== 1) {
      throw new CommandError(`the directory of ${oldCode} holds ${plans} Plan(s) and ${solutions} Solution(s): it holds the files of more than one requirement, which cannot be told apart; move one set of documents out first`);
    }
    const foreign = files.filter((_, index) => kinds[index].type !== 'other' && kinds[index].req !== null && kinds[index].req !== oldCode);
    if (foreign.length > 0) throw new CommandError(`files in the directory of ${oldCode} carry the code of another requirement: ${foreign.map((file) => basename(file)).join(', ')}`);

    const newCode = formatCode('req', [nextNumber(db, 'req', {})]);
    const newDir = join(paths.backlogs, newCode);
    if (existsSync(newDir)) throw new CommandError(`${newDir} already exists`);
    // The files first, inside the directory — every file named after the requirement, at any depth —; then the directory itself.
    const renamed = files.filter((file) => basename(file).startsWith(`${oldCode}-`));
    for (const file of renamed) renameSync(file, join(dirname(file), `${newCode}${basename(file).slice(oldCode.length)}`));
    renameSync(dir, newDir);
    const path = storePath(root, newDir);
    // The frontmatter of the documents of the requirement states the new code; the index follows the documents when it is built again.
    try {
      for (const file of filesUnder(newDir)) {
        if (!file.endsWith('.md')) continue;
        const text = readFileSync(file, 'utf8');
        const { data } = parseDocument(text);
        if (data === null || data.code !== oldCode) continue;
        writeFileSync(file, updateDocument(text, { code: newCode }));
      }
    } catch (error) {
      // Nothing is left half renamed: the names go back when a document cannot be rewritten.
      renameSync(newDir, dir);
      for (const file of renamed) renameSync(join(dirname(file), `${newCode}${basename(file).slice(oldCode.length)}`), file);
      throw error;
    }
    return { newCode, path, renamed: renamed.length + 1, status: requirement.status };
  });
  // The index is built again out of the renamed documents: the requirement and its entries take the new code.
  syncWorkspace(workspace);
  // The history names the entries by the code of their requirement and their own: it follows the requirement, and is pointed at the entries of the index again. The membership of a plan follows as well.
  transaction(db, () => {
    const rootId = requirementByCode(db, result.newCode)?.id ?? null;
    for (const table of ['event', 'work_log', 'usage', 'session']) {
      db.prepare(`UPDATE ${table} SET req_code = ?, code = CASE WHEN code = ? THEN ? ELSE code END WHERE req_code = ?`).run(result.newCode, oldCode, result.newCode, oldCode);
      if (rootId !== null) db.prepare(`UPDATE ${table} SET item_id = (SELECT id FROM item WHERE root_id = ? AND code = ${table}.code) WHERE item_id IS NULL AND req_code = ?`).run(rootId, result.newCode);
    }
    if (rootId !== null) {
      db.prepare('UPDATE usage SET root_id = ? WHERE root_id IS NULL AND req_code = ?').run(rootId, result.newCode);
      db.prepare('UPDATE backlog_item SET req_code = ?, item_id = ? WHERE req_code = ?').run(result.newCode, rootId, oldCode);
    }
    // The number that was given up was allocated: it is recorded as given up, so that it is not handed out again.
    recordEvent(db, { entry: { reqCode: oldCode, code: oldCode }, kind: 'deleted', fromStatus: result.status, toStatus: null, reason: `renumbered to ${result.newCode}` });
  });
  writeLedger(paths, db);
  let references = 0;
  for (const file of filesUnder(join(root, result.path))) {
    if (!file.endsWith('.md')) continue;
    references += readFileSync(file, 'utf8').split(oldCode).length - 1;
  }
  const text = TEXT[lang];
  stdout.write(`${text.renamed(oldCode, result.newCode, result.renamed)}\n`);
  stdout.write(`${references === 0 ? text.noReferences(oldCode) : text.references(oldCode, references)}\n`);
  return 0;
}
