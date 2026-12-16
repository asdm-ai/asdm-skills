// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Reads the frontmatter of this skill's SKILL.md.
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute path of the skill directory (the one that contains SKILL.md). */
export const skillDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function unquote(value) {
  return value.trim().replace(/^"(.*)"$/, '$1');
}

/**
 * Parses the YAML frontmatter of SKILL.md. It supports the two levels the
 * specification uses: top-level scalars and one level of nested mappings.
 */
export function readSkillMeta() {
  const text = readFileSync(join(skillDir, 'SKILL.md'), 'utf8');
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!frontmatter) throw new Error('SKILL.md has no frontmatter');
  const meta = {};
  let current;
  for (const line of frontmatter[1].split(/\r?\n/)) {
    const top = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (top) {
      current = top[1];
      meta[current] = unquote(top[2]);
      continue;
    }
    const nested = /^\s+([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (nested && current) {
      if (typeof meta[current] !== 'object' || meta[current] === null) meta[current] = {};
      meta[current][nested[1]] = unquote(nested[2]);
    }
  }
  return meta;
}

export function skillName() {
  return readSkillMeta().name;
}

export function skillDirName() {
  return basename(skillDir);
}

export function skillVersion() {
  return readSkillMeta().metadata?.version ?? '0.0.0';
}
