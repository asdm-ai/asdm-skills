// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands of the files linked to an entry: `files`, which lists them, and `attach` and `detach`, which link a file no convention covers to an entry or take the link away.
import { existsSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { storePath } from './paths.mjs';
import { CommandError } from './options.mjs';
import { FILE_ROLES, FILE_TYPES } from './schema.mjs';
import { filesOf } from './files.mjs';
import { frontmatterOf, documentPathOf, parseArguments, resolveEntry, writeFrontmatter } from './tracking.mjs';
import { archiveOf } from './paths.mjs';
import { getRow } from './schema.mjs';
import { syncWorkspace } from './cli-sync.mjs';
import { openWorkspace } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the commands in the working languages.
const TEXT = {
  'zh-CN': {
    colon: '：',
    none: (code) => `${code}：没有关联的文件`,
    linked: (code, path) => `${code}：登记 ${path}`,
    linkedAlready: (code, path) => `${code} 已经登记了 ${path}`,
    outsideSuite: (path, code) => `${path} 不在需求 ${code} 的目录里：登记的文件路径相对于工作区根目录，并且要在需求的目录下`,
    byConvention: (code, path) => `${code} 已经按目录约定关联了 ${path}，不需要登记`,
    unlinked: (code, path) => `${code}：取消登记 ${path}`,
    notLinked: (code, path) => `${code} 没有登记 ${path}`,
    missingFile: (path) => `there is no file at ${path}`,
    unknownRole: `the role of a file is one of ${FILE_ROLES.join(', ')}`,
    unknownType: `the type of a file is one of ${FILE_TYPES.join(', ')}`,
    referrers: (referrers) => `引用它的文档：${referrers.join('、')}`,
    types: { doc: '文档', report: '报告', evidence: '证据', image: '图片', other: '其他' },
    roles: { solution: '方案', plan: '计划', feature: '特性文档', hotfix: 'Hotfix 记录', 'review-log': '评审记录', document: '文档', evidence: '证据', 'test-report': '测试报告', screenshots: '截图集', asset: '素材' },
    sources: { convention: '按目录约定', link: '文档里的链接', explicit: '命令登记' },
  },
  'en-US': {
    colon: ': ',
    none: (code) => `${code} has no file linked to it`,
    linked: (code, path) => `${code}: ${path} linked`,
    linkedAlready: (code, path) => `${code} has ${path} linked already`,
    outsideSuite: (path, code) => `${path} does not lie in the directory of the requirement ${code}: the path of a file is relative to the root of the workspace and has to lie below the directory of the requirement`,
    byConvention: (code, path) => `${code} has ${path} linked by the convention of the directories already; it needs no registration`,
    unlinked: (code, path) => `${code}: ${path} no longer linked`,
    notLinked: (code, path) => `${code} does not have ${path} linked by a command`,
    missingFile: (path) => `there is no file at ${path}`,
    unknownRole: `the role of a file is one of ${FILE_ROLES.join(', ')}`,
    unknownType: `the type of a file is one of ${FILE_TYPES.join(', ')}`,
    referrers: (referrers) => `referred to by: ${referrers.join(', ')}`,
    types: { doc: 'Documents', report: 'Reports', evidence: 'Evidence', image: 'Images', other: 'Other files' },
    roles: { solution: 'solution', plan: 'Plan', feature: 'feature document', hotfix: 'Hotfix record', 'review-log': 'review log', document: 'document', evidence: 'evidence', 'test-report': 'test report', screenshots: 'screenshots', asset: 'asset' },
    sources: { convention: 'by the convention of the directories', link: 'a link in a document', explicit: 'a command' },
  },
};

const ORDER = ['doc', 'report', 'evidence', 'image', 'other'];

/** The lines that list the files linked to an entry, by their type; `files` comes from `filesOf`. */
export function fileLines(files, lang) {
  const text = TEXT[lang];
  const lines = [];
  for (const type of ORDER) {
    const ofType = files.filter((file) => file.type === type);
    if (ofType.length === 0) continue;
    lines.push(`${text.types[type]}${text.colon}`);
    for (const file of ofType) {
      const sources = file.sources.map((source) => text.sources[source]).join(lang === 'zh-CN' ? '、' : ', ');
      lines.push(`- ${file.path}（${file.roles.map((role) => text.roles[role]).join(lang === 'zh-CN' ? '、' : ', ')}；${sources}${file.referrers.length > 0 ? `；${text.referrers(file.referrers)}` : ''}）`);
    }
  }
  return lines;
}

/** `files <code> [--req REQnnn]`: lists the files linked to an entry by their type — documents, reports, evidence, images —, with the role of each, how it was linked and the documents that refer to it. */
export function files({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['req'], command: 'files' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  try {
    const { db, root, lang } = workspace;
    const item = resolveEntry(db, words[0], { req: options.req });
    const list = filesOf(db, root, item.id);
    const lines = list.length === 0 ? [TEXT[lang].none(item.code)] : fileLines(list, lang);
    stdout.write(`${lines.join('\n')}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/**
 * Links a file to an entry by a command, or takes the link away: the file
 * is registered in — or removed from — the `files` of the frontmatter of the
 * entry, as a path relative to the directory of its requirement; the index
 * follows. The command line states the result.
 */
function link({ args, cwd, stdout }, detach) {
  const { words, options } = parseArguments(args, { count: 2, values: ['req'], command: detach ? 'detach' : 'attach' });
  const workspace = openWorkspace({ cwd });
  try {
    const { db, root, lang } = workspace;
    const item = resolveEntry(db, words[0], { req: options.req });
    // The path as the document states it: relative to the directory of the requirement, with forward slashes.
    const given = isAbsolute(words[1]) ? storePath(root, words[1]) : words[1];
    const directory = storePath(root, join(root, '.asdm', 'workspace', 'backlogs', item.req_code));
    if (!given.startsWith(`${directory}/`)) throw new CommandError(TEXT[lang].outsideSuite(words[1], item.req_code));
    const file = given.slice(directory.length + 1);
    if (!detach && !existsSync(join(root, given))) throw new CommandError(TEXT[lang].missingFile(words[1]));
    const data = frontmatterOf(workspace, item) ?? {};
    const files = Array.isArray(data.files) ? data.files : [];
    if (detach) {
      if (!files.includes(file)) throw new CommandError(TEXT[lang].notLinked(item.code, words[1]));
      withWorkspaceLock(workspace.paths, () => {
        writeFrontmatter(workspace, item, { files: files.filter((entry) => entry !== file) });
        syncWorkspace(workspace);
        return 0;
      }, { lang });
      stdout.write(`${TEXT[lang].unlinked(item.code, words[1])}\n`);
      return 0;
    }
    if (files.includes(file)) throw new CommandError(TEXT[lang].linkedAlready(item.code, words[1]));
    // A file the convention of the directories links to the entry already needs no registration.
    if (filesOf(db, root, item.id).some((linked) => linked.path === given && linked.sources.includes('convention'))) throw new CommandError(TEXT[lang].byConvention(item.code, words[1]));
    withWorkspaceLock(workspace.paths, () => {
      writeFrontmatter(workspace, item, { files: [...files, file].sort() });
      syncWorkspace(workspace);
      return 0;
    }, { lang });
    stdout.write(`${TEXT[lang].linked(item.code, words[1])}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `attach <code> <path> [--req REQnnn]`: registers a file no convention covers with the entry — in the `files` of its frontmatter; the path is relative to the root of the workspace and has to lie in the directory of the requirement. */
export const attach = (options) => link(options, false);

/** `detach <code> <path> [--req REQnnn]`: takes such a registration away. */
export const detach = (options) => link(options, true);

/** `paths <code> [--req REQnnn]`: states where the documents and the artifacts of an entry are — two lines, `DOC=` with the document of the entry and `ARCHIVE=` with the directory of its artifacts, both relative to the root of the workspace. A step names the document and the directory of the task that holds it; a requirement names its Plan and its directory. */
export function paths({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['req'], command: 'paths' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  try {
    const item = resolveEntry(workspace.db, words[0], { req: options.req });
    // The document of a requirement is its Plan; a step lies in the document of the entry that holds it.
    const holder = item.kind === 'step' ? getRow(workspace.db, 'item', item.parent_id) : item;
    const doc = item.kind === 'req' ? relative(workspace.root, documentPathOf(workspace, item)) : item.path;
    const archive = archiveOf(holder.code);
    const suite = item.kind === 'req' ? item.path : storePath(workspace.root, join(workspace.root, item.path.split('/').slice(0, 4).join('/')));
    stdout.write(`DOC=${doc}\nARCHIVE=${archive === null ? suite : `${suite}/${archive}`}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}
