// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `vocab` commands: the two tables of the values a workspace configures — the categories of a step and the places a Hotfix entry is found in. `list` states them, `suggest` looks at the documents and proposes values that are used but not in a table, `add` and `remove` write a value into the settings after a person confirmed it, and note the change in the operation record.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { kindOfCode } from './codes.mjs';
import { scanSuite } from './docs.mjs';
import { CommandError } from './options.mjs';
import { addValue, codesOf, isSubstatusTable, mergeVocab, readVocab, removeValue, VOCAB_TABLES, writeVocab } from './vocab.mjs';
import { parseArguments } from './tracking.mjs';
import { openWorkspace } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the commands in the working languages.
const TEXT = {
  'zh-CN': {
    list: (name, values) => `${name}：${values.length === 0 ? '无' : values.map((value) => `${value.code}${value.origin === 'workspace' ? '（工作区）' : ''}`).join('、')}`,
    suggest: (found) => `${found.code}  取值表 ${found.table}  依据：${found.evidence.join('、')}`,
    noSuggestion: '没有需要建议的取值',
    added: (table, code) => `已把 ${code} 加进取值表 ${table}`,
    removed: (table, code) => `已把 ${code} 从取值表 ${table} 里去掉`,
    unknownTable: (name) => `unknown table: ${name}; choose step_category or found_in, or <kind>.<status> for the sub-statuses of an entry`,
    inUse: (table, code, entries) => `${code} 不能从取值表 ${table} 里去掉：${entries.join('、')} 正在使用它`,
    notThere: (table, code) => `${code} is not a value of the table ${table}`,
    alreadyThere: (table, code) => `${code} is a value of the table ${table} already`,
    notWellFormed: 'vocab list, vocab suggest, vocab add <table> <code> --zh <text> --en <text> or vocab remove <table> <code>',
  },
  'en-US': {
    list: (name, values) => `${name}: ${values.length === 0 ? 'none' : values.map((value) => `${value.code}${value.origin === 'workspace' ? ' (workspace)' : ''}`).join(', ')}`,
    suggest: (found) => `${found.code}  table ${found.table}  evidence: ${found.evidence.join(', ')}`,
    noSuggestion: 'no value to suggest',
    added: (table, code) => `${code} was added to the table ${table}`,
    removed: (table, code) => `${code} was removed from the table ${table}`,
    unknownTable: (name) => `unknown table: ${name}; choose step_category or found_in, or <kind>.<status> for the sub-statuses of an entry`,
    inUse: (table, code, entries) => `${code} cannot be taken out of the table ${table}: ${entries.join(', ')} use it`,
    notThere: (table, code) => `${code} is not a value of the table ${table}`,
    alreadyThere: (table, code) => `${code} is a value of the table ${table} already`,
    notWellFormed: 'vocab list, vocab suggest, vocab add <table> <code> --zh <text> --en <text> or vocab remove <table> <code>',
  },
};

/** The requirement directories of the workspace with their documents read. */
function suitesOf(workspace) {
  const suites = [];
  let names;
  try {
    names = readdirSync(workspace.paths.backlogs, { withFileTypes: true }).filter((found) => found.isDirectory() && kindOfCode(found.name) === 'req').map((found) => found.name);
  } catch {
    names = [];
  }
  for (const name of names) suites.push(scanSuite(join(workspace.paths.backlogs, name)));
  return suites;
}

/** The values the documents use that no table holds: the category of a step and the place a Hotfix entry was found in, each with the entries that use it. */
export function suggestionsOf(workspace) {
  const merged = readVocab(workspace.paths.settings);
  const tables = Object.fromEntries(VOCAB_TABLES.map((name) => [name, new Set(codesOf(merged, name))]));
  const found = new Map();
  const note = (table, code, entry) => {
    const key = `${table}|${code}`;
    if (!found.has(key)) found.set(key, { table, code, evidence: [] });
    if (!found.get(key).evidence.includes(entry)) found.get(key).evidence.push(entry);
  };
  for (const suite of suitesOf(workspace)) {
    for (const task of suite.tasks) {
      // The evidence of a category is the task whose step uses it.
      for (const step of task.steps) if (step.category !== null && !tables.step_category.has(step.category)) note('step_category', step.category, task.code);
    }
    for (const entry of suite.hotfixes) {
      if (typeof entry.data?.found_in === 'string' && !tables.found_in.has(entry.data.found_in)) note('found_in', entry.data.found_in, entry.code);
    }
  }
  return [...found.values()];
}

/** `vocab list`: states the values of the two tables — the defaults and what the workspace added. */
export function vocabList({ args = [], cwd, stdout }) {
  parseArguments(args, { count: 0, command: 'vocab list' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  try {
    const text = TEXT[workspace.lang];
    const merged = readVocab(workspace.paths.settings);
    // The tables of the sub-statuses are stated only when the workspace defined one: all of them are empty until then.
    for (const name of VOCAB_TABLES) if (!isSubstatusTable(name) || merged[name].length > 0) stdout.write(`${text.list(name, merged[name])}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `vocab suggest`: looks at the documents of the workspace and states the values they use that no table holds, with the entries that use them; nothing is written. */
export function vocabSuggest({ args = [], cwd, stdout }) {
  parseArguments(args, { count: 0, command: 'vocab suggest' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  try {
    const text = TEXT[workspace.lang];
    const suggestions = suggestionsOf(workspace);
    if (suggestions.length === 0) stdout.write(`${text.noSuggestion}\n`);
    for (const found of suggestions) stdout.write(`${text.suggest(found)}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** The table a command names, or a usage error. */
function tableOf(name, lang) {
  if (!VOCAB_TABLES.includes(name)) throw new CommandError(TEXT[lang].unknownTable(name), 2);
  return name;
}

/** `vocab add <table> <code> --zh <text> --en <text>`: adds a value to a table of the workspace after a person confirmed it; the change is noted in the operation record of the settings. */
export function vocabAdd({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 2, values: ['zh', 'en'], command: 'vocab add' });
  if (options.zh === undefined || options.en === undefined) throw new CommandError(TEXT['en-US'].notWellFormed, 2);
  const workspace = openWorkspace({ cwd });
  const text = TEXT[workspace.lang];
  try {
    return withWorkspaceLock(workspace.paths, () => {
      const table = tableOf(words[0], workspace.lang);
      const config = readSettingsOf(workspace);
      if (codesOf(mergeVocab(config), table).includes(words[1])) throw new CommandError(text.alreadyThere(table, words[1]));
      const next = addValue(config, table, { code: words[1], texts: { 'zh-CN': options.zh, 'en-US': options.en } });
      writeVocab(workspace.paths.settings, withRecord(workspace, next, { action: 'add', table, code: words[1] }));
      stdout.write(`${text.added(table, words[1])}\n`);
      return 0;
    }, { lang: workspace.lang });
  } finally {
    workspace.close();
  }
}

/** `vocab remove <table> <code>`: takes a value out of a table of the workspace; the change is noted in the operation record of the settings. */
export function vocabRemove({ args = [], cwd, stdout }) {
  const { words } = parseArguments(args, { count: 2, command: 'vocab remove' });
  const workspace = openWorkspace({ cwd });
  const text = TEXT[workspace.lang];
  try {
    return withWorkspaceLock(workspace.paths, () => {
      const table = tableOf(words[0], workspace.lang);
      const config = readSettingsOf(workspace);
      if (!codesOf(mergeVocab(config), table).includes(words[1])) throw new CommandError(text.notThere(table, words[1]));
      // A sub-status that a document states is not taken away: the entry would state one that is defined nowhere. The documents are read for it, not the index, which a document changed by hand may run ahead of.
      if (isSubstatusTable(table)) {
        const kind = table.slice(0, table.indexOf('.'));
        const users = [];
        for (const suite of suitesOf(workspace)) {
          const entries = { req: [suite], ft: suite.features, task: suite.tasks, hotfix: suite.hotfixes }[kind] ?? [];
          for (const entry of entries) if (entry.data?.substatus === words[1]) users.push(entry.code);
        }
        if (users.length > 0) throw new CommandError(text.inUse(table, words[1], users));
      }
      const next = removeValue(config, table, words[1]);
      writeVocab(workspace.paths.settings, withRecord(workspace, next, { action: 'remove', table, code: words[1] }));
      stdout.write(`${text.removed(table, words[1])}\n`);
      return 0;
    }, { lang: workspace.lang });
  } finally {
    workspace.close();
  }
}

/** The `vocab` section of the settings as it is. */
function readSettingsOf(workspace) {
  return readVocab === null ? {} : workspace.settings.vocab ?? {};
}

/** The section with the change noted in its operation record. */
function withRecord(workspace, config, entry) {
  return { ...(config ?? {}), log: [...((config ?? {}).log ?? []), { at: new Date().toISOString(), ...entry }] };
}
