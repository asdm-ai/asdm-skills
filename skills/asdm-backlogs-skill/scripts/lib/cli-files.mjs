// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands of the files linked to an entry: `files`, which lists them, and `attach` and `detach`, which link a file no convention covers to an entry or take the link away.
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { CommandError } from './options.mjs';
import { FILE_ROLES, FILE_TYPES } from './schema.mjs';
import { attachFile, filesOf } from './files.mjs';
import { parseArguments, resolveEntry } from './tracking.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';

// The texts of the commands in the working languages.
const TEXT = {
  'zh-CN': {
    colon: '：',
    none: (code) => `${code}：没有关联的文件`,
    linked: (code, path) => `${code}：登记 ${path}`,
    unlinked: (code, path) => `${code}：取消登记 ${path}`,
    notLinked: (code, path) => `${code} does not have ${path} linked by a command`,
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

/** Links a file to an entry by a command, or takes the link away; the command line states the result. */
function link({ args, cwd, stdout }, detach) {
  const { words, options } = parseArguments(args, { count: 2, values: ['req', 'role', 'type'], command: detach ? 'detach' : 'attach' });
  if (options.role !== undefined && !FILE_ROLES.includes(options.role)) throw new CommandError(TEXT['en-US'].unknownRole, 2);
  if (options.type !== undefined && !FILE_TYPES.includes(options.type)) throw new CommandError(TEXT['en-US'].unknownType, 2);
  const workspace = openWorkspace({ cwd });
  try {
    const { db, root, lang, paths } = workspace;
    const item = resolveEntry(db, words[0], { req: options.req });
    const file = isAbsolute(words[1]) ? words[1] : join(root, words[1]);
    if (!detach && !existsSync(file)) throw new CommandError(TEXT[lang].missingFile(words[1]));
    if (detach) {
      const count = attachFile(db, root, item, words[1], { detach: true });
      if (count === 0) throw new CommandError(TEXT[lang].notLinked(item.code, words[1]));
      writeLedger(paths, db);
      stdout.write(`${TEXT[lang].unlinked(item.code, words[1])}\n`);
      return 0;
    }
    const path = words[1];
    attachFile(db, root, item, path, { role: options.role, type: options.type });
    writeLedger(paths, db);
    stdout.write(`${TEXT[lang].linked(item.code, path)}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `attach <code> <path> [--role <role>] [--type <type>]`: links a file no convention covers to an entry; the path is relative to the root of the workspace. */
export const attach = (options) => link(options, false);

/** `detach <code> <path>`: takes a link away that a command made. */
export const detach = (options) => link(options, true);
