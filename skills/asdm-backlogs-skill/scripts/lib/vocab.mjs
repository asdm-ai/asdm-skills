// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The values a workspace configures: the two tables of the values a step or a Hotfix entry takes — the categories of a step and the places a Hotfix entry is found in —, each with a default the tool ships, and the tables of the sub-statuses of the entries of every kind under every status (Plan decisions 92 and 93), which start empty. A workspace adds values, takes defaults away or changes the text a value displays as. What the workspace changed is kept in the `vocab` section of the settings of its data directory, which travels with the documents; a table is the defaults and these changes merged.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FOUND_IN, STEP_CATEGORIES } from './dictionary.mjs';
import { STATUSES } from './docs.mjs';
import { CommandError } from './options.mjs';
import { readSettings, writeSettings } from './workspace.mjs';

/** The two tables of the values a step or a Hotfix entry takes: the categories of a step and the places a Hotfix entry is found in. */
export const VALUE_TABLES = Object.freeze(['step_category', 'found_in']);

/** The kinds of an entry a sub-status can be defined for (Plan decisions 92 and 93). */
export const SUBSTATUS_KINDS = Object.freeze(['req', 'ft', 'task', 'step', 'hotfix']);

/** The name of the table of the sub-statuses of the entries of `kind` under the status `status`: `req.todo` and so on. */
export function substatusTable(kind, status) {
  return `${kind}.${status}`;
}

/** The tables of the sub-statuses, each the sub-statuses of one kind of entry under one status; all of them start empty. */
export const SUBSTATUS_TABLES = Object.freeze(SUBSTATUS_KINDS.flatMap((kind) => STATUSES.map((status) => substatusTable(kind, status))));

/** Whether a table is one of the sub-statuses. */
export const isSubstatusTable = (name) => SUBSTATUS_TABLES.includes(name);

/** The names of all the tables, as the commands and the settings write them. */
export const VOCAB_TABLES = Object.freeze([...VALUE_TABLES, ...SUBSTATUS_TABLES]);

// What each table holds by default, and the key of the texts of its values in every file of the locales of the board. A table of the sub-statuses holds no default and has no texts of its own: the workspace adds a sub-status with its texts.
const TABLES = {
  step_category: { defaults: STEP_CATEGORIES, group: 'stepCategories' },
  found_in: { defaults: FOUND_IN, group: 'foundIn' },
  ...Object.fromEntries(SUBSTATUS_TABLES.map((name) => [name, { defaults: [], group: null }])),
};

const LOCALES = fileURLToPath(new URL('../../board/locales/', import.meta.url));

/** The languages the board ships, by their code, read from its list of languages. */
export const LANGS = Object.freeze(JSON.parse(readFileSync(join(LOCALES, 'languages.json'), 'utf8')).map((language) => language.code));

/** The texts of the board for a language. */
function textsOf(lang) {
  return JSON.parse(readFileSync(join(LOCALES, `${lang}.json`), 'utf8'));
}

const TEXTS = Object.fromEntries(LANGS.map((lang) => [lang, textsOf(lang)]));

// A code of a value is written like a key of the frontmatter: lower-case letters, digits, underscores and hyphens.
const CODE = /^[a-z][a-z0-9_-]*$/;

function isMapping(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

/** The texts of a value of a table as the board displays them by default. */
function defaultTexts(table, code) {
  return Object.fromEntries(LANGS.map((lang) => [lang, TEXTS[lang][TABLES[table].group]?.[code] ?? code]));
}

/** Whether `texts` names a text that is not empty for every language the board ships; returns the languages it lacks. */
function missingLanguages(texts) {
  return LANGS.filter((lang) => typeof texts?.[lang] !== 'string' || texts[lang].trim() === '');
}

function unknownTable(name) {
  if (!VOCAB_TABLES.includes(name)) throw new CommandError(`unknown table: ${name}; choose step_category or found_in, or <kind>.<status> for the sub-statuses of an entry`, 2);
}

/**
 * The values of a table with what the workspace changed, merged: each value
 * is `{ code, meaning, origin, texts }` — `origin` is `default` or
 * `workspace`, `texts` the text it displays as in every language. A default
 * that the workspace took away is left out; a default whose text the
 * workspace changed shows the changed text. `config` is the `vocab` section
 * of the settings, or nothing for the defaults alone.
 */
export function mergeVocab(config = {}) {
  const merged = {};
  for (const name of VOCAB_TABLES) {
    const changed = isMapping(config) && isMapping(config[name]) ? config[name] : {};
    const added = Array.isArray(changed.added) ? changed.added : [];
    const removed = Array.isArray(changed.removed) ? changed.removed : [];
    const renamed = isMapping(changed.renamed) ? changed.renamed : {};
    const values = TABLES[name].defaults.filter((entry) => !removed.includes(entry.code)).map((entry) => ({ code: entry.code, meaning: entry.meaning, origin: 'default', texts: defaultTexts(name, entry.code) }));
    for (const entry of added) {
      if (values.some((value) => value.code === entry.code)) continue;
      values.push({ code: entry.code, meaning: entry.meaning ?? null, origin: 'workspace', texts: { ...defaultTexts(name, entry.code), ...entry.texts } });
    }
    for (const value of values) {
      if (isMapping(renamed[value.code]?.texts)) value.texts = { ...value.texts, ...renamed[value.code].texts };
    }
    merged[name] = values;
  }
  return merged;
}

/** The codes of the values of the table `name` as the workspace configures it. */
export function codesOf(merged, name) {
  unknownTable(name);
  return merged[name].map((value) => value.code);
}

/**
 * Reads the `vocab` section of the settings file `file` and merges it with
 * the defaults. A file that is not there, or one without the section, gives
 * the defaults.
 */
export function readVocab(file) {
  return mergeVocab(readSettings(file).vocab);
}

/** Writes the `vocab` section into the settings file `file`, leaving its other sections as they are. */
export function writeVocab(file, config) {
  writeSettings(file, { ...readSettings(file), vocab: config });
}

function sectionOf(config, name) {
  unknownTable(name);
  const changed = isMapping(config) && isMapping(config[name]) ? config[name] : {};
  return {
    added: Array.isArray(changed.added) ? changed.added.map((entry) => ({ ...entry })) : [],
    removed: Array.isArray(changed.removed) ? [...changed.removed] : [],
    renamed: isMapping(changed.renamed) ? structuredClone(changed.renamed) : {},
  };
}

/** The next `vocab` section: `config` with the section `name` replaced by `next`. */
function withSection(config, name, next) {
  return { ...(isMapping(config) ? config : {}), [name]: next };
}

/**
 * The `vocab` section that adds the value `{ code, meaning, texts }` to the
 * table `name`: the code is new, and the text is given for every language the
 * board ships. `config` is the section as it is, or nothing yet.
 */
export function addValue(config, name, { code, meaning = null, texts }) {
  const next = sectionOf(config, name);
  if (typeof code !== 'string' || !CODE.test(code)) throw new CommandError(`a value is written in lower-case letters, digits, underscores and hyphens, and starts with a letter — not ${JSON.stringify(code)}`, 2);
  if (codesOf(mergeVocab(config), name).includes(code)) throw new CommandError(`${name} already has the value ${code}`);
  const lacking = missingLanguages(texts);
  if (lacking.length > 0) throw new CommandError(`the text of ${code} is missing for ${lacking.join(', ')}`, 2);
  next.added.push({ code, meaning, texts: Object.fromEntries(LANGS.map((lang) => [lang, texts[lang].trim()])) });
  return withSection(config, name, next);
}

/**
 * The `vocab` section that takes the value `code` away from the table
 * `name`: a default is recorded as taken away, a value the workspace added
 * is dropped. A value that is not there is an error.
 */
export function removeValue(config, name, code) {
  const next = sectionOf(config, name);
  const added = next.added.findIndex((entry) => entry.code === code);
  if (added !== -1) next.added.splice(added, 1);
  else if (TABLES[name].defaults.some((entry) => entry.code === code) && !next.removed.includes(code)) next.removed.push(code);
  else throw new CommandError(`${name} has no value ${code}`);
  // The changed text of a value that is gone is of no use any more.
  delete next.renamed[code];
  return withSection(config, name, next);
}

/**
 * The `vocab` section with the value `code` of the table `name` displaying
 * `texts` from now on. The text is given for every language the board ships.
 * A value that is not there is an error.
 */
export function renameValue(config, name, code, texts) {
  if (!codesOf(mergeVocab(config), name).includes(code)) throw new CommandError(`${name} has no value ${code}`);
  const lacking = missingLanguages(texts);
  if (lacking.length > 0) throw new CommandError(`the text of ${code} is missing for ${lacking.join(', ')}`, 2);
  const next = sectionOf(config, name);
  next.renamed[code] = { texts: Object.fromEntries(LANGS.map((lang) => [lang, texts[lang].trim()])) };
  return withSection(config, name, next);
}

/**
 * The vocabulary as the commands that check a document need it: the codes
 * each table takes, by the name of the table. `vocab` is a `vocab` section,
 * or nothing for the defaults.
 */
export function vocabOf(vocab) {
  const merged = mergeVocab(vocab);
  return Object.fromEntries(VALUE_TABLES.map((name) => [name, codesOf(merged, name)]));
}

/**
 * The sub-statuses the merged tables hold, by the table they are defined in:
 * a `Map` of the name of the table — `req.todo` — to the codes of its
 * sub-statuses; a table that holds none is left out. `merged` is what
 * `mergeVocab` returns.
 */
export function substatusTablesOf(merged) {
  return new Map(SUBSTATUS_TABLES.filter((name) => merged[name].length > 0).map((name) => [name, new Set(codesOf(merged, name))]));
}

/** The same for the `vocab` section of the settings as it is (`config`), or for the defaults alone. */
export function substatusVocab(config = {}) {
  return substatusTablesOf(mergeVocab(config));
}

/** The sub-statuses defined under the status of the entries of a kind, as `{ code, text }` in a working language; empty when none is. `merged` is what `mergeVocab` returns. */
export function substatusOptions(merged, kind, status, lang) {
  return (merged[substatusTable(kind, status)] ?? []).map((value) => ({ code: value.code, text: value.texts?.[lang] ?? value.code }));
}

/** The text a sub-status displays as in a working language, or its code when the workspace states none. `merged` is what `mergeVocab` returns. */
export function substatusText(merged, kind, status, code, lang) {
  const value = merged[substatusTable(kind, status)]?.find((entry) => entry.code === code);
  return value?.texts?.[lang] ?? code;
}

/**
 * The sub-status a word names for the entries of a kind: `{ status,
 * substatus }` with the status the sub-status is defined under. A word is
 * the code of a sub-status or its text in a working language, whatever the
 * case of its letters; `undefined` when no sub-status of the kind is named.
 * `merged` is what `mergeVocab` returns.
 */
export function substatusNamed(merged, kind, word) {
  const wanted = String(word).trim().toLowerCase();
  for (const name of SUBSTATUS_TABLES.filter((table) => table.startsWith(`${kind}.`))) {
    for (const value of merged[name]) {
      if ([value.code, ...Object.values(value.texts ?? {})].some((text) => String(text).trim().toLowerCase() === wanted)) return { status: name.slice(kind.length + 1), substatus: value.code };
    }
  }
  return undefined;
}
