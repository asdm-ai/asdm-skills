// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The renumber command: a requirement whose number is in conflict gets the next number; its directory and its files are renamed and the tracking store follows.
import { existsSync, readFileSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { isReservation, requirementByCode } from './cli-create.mjs';
import { formatCode, mustParseCode, nextReqNo } from './codes.mjs';
import { classifyFile } from './docs.mjs';
import { CommandError, usage } from './options.mjs';
import { isDirectory, storePath } from './paths.mjs';
import { changeRow, listRows, transaction } from './schema.mjs';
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
 * with it, and changes the code and the paths in the tracking store. The
 * links between entries name identifiers and stay as they are. The text
 * inside the documents is not changed; the places that still name the old
 * code are counted and reported. A directory that holds the files of more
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

/** What `renumber` does while it holds the lock of the workspace. */
function renumberLocked(workspace, oldCode, stdout) {
  const { db, root, paths, lang } = workspace;
  const result = transaction(db, () => {
      const requirement = requirementByCode(db, oldCode);
      if (!requirement) throw new CommandError(`${oldCode} is not registered in the tracking store; run \`asdm-backlogs sync\` first`);
      if (isReservation(requirement)) throw new CommandError(`${oldCode} is a reserved number without documents; there is nothing to renumber`);
      const dir = join(root, requirement.path);
      if (!isDirectory(dir)) throw new CommandError(`the directory of ${oldCode} is missing: ${requirement.path}`);
      const files = readdirSync(dir).sort();
      const kinds = files.map((file) => classifyFile(file));
      const plans = kinds.filter((kind) => kind.type === 'plan').length;
      const solutions = kinds.filter((kind) => kind.type === 'solution').length;
      if (plans !== 1 || solutions !== 1) {
        throw new CommandError(`the directory of ${oldCode} holds ${plans} Plan(s) and ${solutions} Solution(s): it holds the files of more than one requirement, which cannot be told apart; move one set of files out of it by hand before renumbering`);
      }
      const foreign = files.filter((_, index) => kinds[index].type !== 'other' && kinds[index].req !== oldCode);
      if (foreign.length > 0) throw new CommandError(`files in the directory of ${oldCode} carry the code of another requirement: ${foreign.join(', ')}`);

      const newCode = formatCode('req', [nextReqNo(db)]);
      const newDir = join(paths.backlogs, newCode);
      if (existsSync(newDir)) throw new CommandError(`${newDir} already exists`);
      // The files first, inside the directory; then the directory itself.
      const renamed = files.filter((file) => file.startsWith(`${oldCode}-`));
      for (const file of renamed) renameSync(join(dir, file), join(dir, `${newCode}${file.slice(oldCode.length)}`));
      renameSync(dir, newDir);
      const path = storePath(root, newDir);
      try {
        changeRow(db, 'item', requirement.id, { code: newCode, path, seq: parseNumberOf(newCode) });
        for (const child of listRows(db, 'item')) {
          if (child.root_id !== requirement.id || child.id === requirement.id) continue;
          changeRow(db, 'item', child.id, { path: child.path.replace(`${requirement.path}/${oldCode}-`, `${path}/${newCode}-`) });
        }
      } catch (error) {
        // Nothing is left half renamed: the names go back when the store cannot follow.
        renameSync(newDir, dir);
        for (const file of renamed) renameSync(join(dir, `${newCode}${file.slice(oldCode.length)}`), join(dir, file));
        throw error;
      }
      return { newCode, path, renamed: renamed.length + 1 };
    });
    writeLedger(paths, db);
    let references = 0;
    for (const file of readdirSync(join(root, result.path))) {
      if (!file.endsWith('.md')) continue;
      references += readFileSync(join(root, result.path, file), 'utf8').split(oldCode).length - 1;
    }
    const text = TEXT[lang];
    stdout.write(`${text.renamed(oldCode, result.newCode, result.renamed)}\n`);
    stdout.write(`${references === 0 ? text.noReferences(oldCode) : text.references(oldCode, references)}\n`);
    return 0;
}

/** The number inside the code of a requirement. */
function parseNumberOf(code) {
  return mustParseCode(code).numbers[0];
}
