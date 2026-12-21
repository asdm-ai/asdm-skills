// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The manifest of a standard workspace (.asdm/config.json) and the files derived from the management area: AGENTS.md and the rules that keep the tracking store out of Git.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MEMORY_FILES } from './paths.mjs';
import { CommandError } from './options.mjs';

/** The `kind` of the manifest of a workspace built by hand. It differs from the kind aLink writes, so that aLink does not take the workspace for one it manages. */
export const MANIFEST_KIND = 'asdm-standard-workspace';

/** The rules of the `.gitignore` of the management area that keep the files of the tracking store, the lock file of a write and the access token of the board out of Git. The text ledger is committed. */
export const DATA_IGNORE_RULES = Object.freeze(['workspace/.data/*.db', '*.db-wal', '*.db-shm', 'workspace/.data/board-token', 'workspace/.data/backlogs.lock']);

// The texts of the compiled AGENTS.md and of the comment above the ignore rules.
const TEXT = {
  'zh-CN': {
    intro: '本工作根是标准化工作区：各仓库位于 `repos/` 下，登记在管理区 `.asdm/config.json`；管理区 `.asdm/` 放共享的文档、工具集与记忆，工作区根目录本身不是 git 仓库。',
    list: '仓库清单：',
    memory: '以下是项目共享记忆汇编（源：`.asdm/memory/`）：',
    ignore: '# asdm-backlogs 个人模式的本地数据：SQLite 跟踪库、写入时的锁文件与看板的访问令牌不入库，文本账本入库',
  },
  'en-US': {
    intro: 'This working root is a standard workspace: the repositories are under `repos/` and registered in the manifest of the management area, `.asdm/config.json`; the management area `.asdm/` holds the shared documents, toolsets and memory, and the root of the workspace is not a Git repository itself.',
    list: 'Repositories:',
    memory: 'The shared memory of the project follows (source: `.asdm/memory/`):',
    ignore: '# Local data of the personal mode of asdm-backlogs: the SQLite tracking store, the lock file of a write and the access token of the board stay out of Git, the text ledger is committed',
  },
};

function textOf(lang) {
  const text = TEXT[lang];
  if (text === undefined) throw new RangeError(`unknown language: ${lang}`);
  return text;
}

/** A manifest for a workspace that has none yet: no repository and no further structure entry. */
export function newManifest() {
  return { version: 1, kind: MANIFEST_KIND, structure: [], repos: [] };
}

/** Reads the manifest at `file`; `null` when there is none. A file that is not JSON or does not describe a standard workspace is an error. */
export function readManifest(file) {
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (error) {
    throw new CommandError(`${file} is not JSON: ${error.message}`);
  }
  if (manifest === null || typeof manifest !== 'object' || manifest.kind !== MANIFEST_KIND) {
    throw new CommandError(`${file} does not describe a standard workspace: its kind is ${JSON.stringify(manifest?.kind)}, not "${MANIFEST_KIND}"`);
  }
  return manifest;
}

/** Writes the manifest with an indentation of two spaces and a final newline. */
export function writeManifest(file, manifest) {
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * Reads the manifest at `file` and writes a new one when there is none.
 * Returns the manifest and whether it was created.
 */
export function ensureManifest(file) {
  const present = readManifest(file);
  if (present !== null) return { manifest: present, created: false };
  const manifest = newManifest();
  writeManifest(file, manifest);
  return { manifest, created: true };
}

// The text of a file of the shared memory without its first-level heading,
// ending with one newline; an empty text for a file that is missing or blank.
function memoryBody(file) {
  if (!existsSync(file)) return '';
  let lines = readFileSync(file, 'utf8').split(/\r?\n/);
  if (/^#\s/.test(lines[0])) lines = lines.slice(1);
  const body = lines.join('\n').trimEnd();
  return body === '' ? '' : `${body}\n`;
}

/**
 * The `AGENTS.md` of the workspace root, compiled as aLink compiles it: the
 * heading and an introduction, the list of the repositories of the manifest,
 * then the three files of the shared memory under their headings, each
 * without its own first-level heading.
 */
export function compileAgentsMd(memoryDir, manifest, lang = 'zh-CN') {
  const text = textOf(lang);
  const parts = ['# Environment Workspace\n', `\n${text.intro}\n${text.list}\n`];
  for (const repo of manifest.repos ?? []) parts.push(`- \`${repo.name}\`${repo.url ? ` ← ${repo.url}` : ''}\n`);
  const sections = [];
  for (const [heading, file] of MEMORY_FILES) sections.push(`## ${heading}\n${memoryBody(join(memoryDir, file)) || '\n'}`);
  parts.push(`\n${text.memory}\n\n`, sections.join('\n'));
  return parts.join('');
}

/** The ignore rules of the data files that `text` does not hold yet. */
export function missingDataRules(text) {
  const present = new Set(String(text ?? '').split(/\r?\n/).map((line) => line.trim()));
  return DATA_IGNORE_RULES.filter((rule) => !present.has(rule));
}

/**
 * Makes sure the `.gitignore` at `file` holds the rules that keep the files
 * of the tracking store out of Git. The rules that are missing are appended
 * under a comment; returns them.
 */
export function ensureDataIgnored(file, lang = 'zh-CN') {
  const present = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const missing = missingDataRules(present);
  if (missing.length === 0) return [];
  const endsWithNewline = present === '' || present.endsWith('\n');
  const blank = present.trim() === '' ? '' : '\n';
  writeFileSync(file, `${present}${endsWithNewline ? '' : '\n'}${blank}${textOf(lang).ignore}\n${missing.join('\n')}\n`);
  return missing;
}
