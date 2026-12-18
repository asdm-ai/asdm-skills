// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Opening the workspace for a command: its root, the manifest, the tracking store and the working language.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readManifest } from './manifest.mjs';
import { CommandError } from './options.mjs';
import { findWorkspaceRoot, MANAGER, workspacePaths } from './paths.mjs';
import { exportLedger } from './ledger.mjs';
import { getMeta, openDatabase } from './schema.mjs';

/** The working languages of a workspace: the language of the documents the skill generates and of the words it writes into them. */
export const LANGS = Object.freeze(['zh-CN', 'en-US']);

/** The mode of a workspace; in the personal mode the tracking data lives in the local store and in the ledger. */
export const MODES = Object.freeze(['personal']);

/** Whether a value is a working language. */
export function isLang(value) {
  return LANGS.includes(value);
}

/** The settings of the data directory, `.data/settings.json`; an empty object when there is none. */
export function readSettings(file) {
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new CommandError(`${file} is not JSON: ${error.message}`);
  }
}

/** Writes the settings of the data directory. */
export function writeSettings(file, settings) {
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}

/**
 * The root of the workspace a command runs in: the directory `cwd` or the
 * nearest one above it that holds the management area `.asdm`. A command
 * stops with a hint when there is none.
 */
export function requireWorkspaceRoot(cwd = process.cwd()) {
  const root = findWorkspaceRoot(cwd);
  if (root !== null) return root;
  throw new CommandError(`no workspace root was found: there is no ${MANAGER} directory in or above ${resolve(cwd)}. Create the <product>-asdm repository and clone it as ${MANAGER} first.`);
}

/**
 * Opens the workspace for a command: its root, its paths, the manifest, the
 * tracking store and the working language. The store has to exist — `init`
 * creates it — and is opened for reading only with `readOnly`.
 */
export function openWorkspace({ cwd, readOnly = false } = {}) {
  const root = requireWorkspaceRoot(cwd);
  const paths = workspacePaths(root);
  const manifest = readManifest(paths.config);
  if (!existsSync(paths.store)) throw new CommandError(`the tracking store is missing at ${paths.store}; run \`asdm-backlogs init\` first`);
  let db;
  try {
    db = openDatabase(paths.store, { readOnly });
  } catch (error) {
    throw new CommandError(error.message);
  }
  const settings = readSettings(paths.settings);
  const lang = getMeta(db, 'lang') ?? settings.lang;
  return { root, paths, manifest, db, settings, lang: isLang(lang) ? lang : 'zh-CN', close() { db.close(); } };
}

/**
 * Writes the ledger of the workspace out of the store. A file that already
 * holds the ledger is left as it is; returns whether the file was written.
 */
export function writeLedger(paths, db) {
  const text = exportLedger(db);
  if (existsSync(paths.ledger) && readFileSync(paths.ledger, 'utf8') === text) return false;
  writeFileSync(paths.ledger, text);
  return true;
}
