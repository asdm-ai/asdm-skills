// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Opening the workspace for a command: its root, the manifest, the tracking store, the working language and the workspace as a whole — its name and its description.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { checkedDescription } from './backlogs.mjs';
import { readManifest } from './manifest.mjs';
import { CommandError } from './options.mjs';
import { findWorkspaceRoot, MANAGER, workspacePaths } from './paths.mjs';
import { exportLedger } from './ledger.mjs';
import { getMeta, openDatabase, setMeta } from './schema.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

/** The working languages of a workspace: the language of the documents the skill generates and of the words it writes into them. */
export const LANGS = Object.freeze(['zh-CN', 'en-US']);

/** The mode of a workspace; in the personal mode the tracking data lives in the local store and in the ledger. */
export const MODES = Object.freeze(['personal']);

/**
 * The agent command line as the board starts it, under what the settings of
 * the data directory state in their `agent` group: the command and the
 * arguments that come before the ones the board adds; the model; how long a
 * turn may go on without anything that counts as progress, and how long a turn
 * may take as a whole; how many evaluations and how many executions may run
 * at once; how many requests may wait in the queue; how many processes that
 * are idle are kept for what comes next.
 */
export const AGENT_DEFAULTS = Object.freeze({
  command: 'codebuddy',
  args: [],
  model: 'glm-5.4',
  noProgressTimeoutMs: 120000,
  turnTimeoutMs: 60000,
  evalConcurrency: 3,
  runConcurrency: 2,
  queueLimit: 20,
  idleProcesses: 1,
});

/** The settings of the agent command line: the defaults under what the settings file states in its `agent` group. */
export function agentSettings(workspace) {
  const saved = workspace.settings.agent;
  const stated = saved !== null && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  return { ...AGENT_DEFAULTS, ...stated };
}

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
 * stops with a hint when there is none; the hint names the two ways of
 * getting a management area — a remote repository cloned as `.asdm`, or a
 * directory made a repository by `init --init-git`.
 */
export function requireWorkspaceRoot(cwd = process.cwd()) {
  const root = findWorkspaceRoot(cwd);
  if (root !== null) return root;
  throw new CommandError(`no workspace root was found: there is no ${MANAGER} directory in or above ${resolve(cwd)}. Two ways to get one: clone a remote management-area repository with git clone <remote-url> ${MANAGER} in the root of the workspace; or, when there is no such repository, create the ${MANAGER} directory there and run asdm-backlogs init --init-git to make it a Git repository.`);
}

/**
 * Opens the workspace for a command: its root, its paths, the manifest, the
 * tracking store and the working language. The store has to exist — `init`
 * creates it — and is opened for reading only with `readOnly`. With
 * `create` a store that is missing is made: the index of the store is built
 * again out of the documents on every run of `sync`, and the history comes
 * back from the ledger, so a store that was deleted is no loss — `sync` is
 * the command that opens the workspace this way.
 */
export function openWorkspace({ cwd, readOnly = false, create = false } = {}) {
  const root = requireWorkspaceRoot(cwd);
  const paths = workspacePaths(root);
  const manifest = readManifest(paths.config);
  if (!existsSync(paths.store) && !create) throw new CommandError(`the tracking store is missing at ${paths.store}; run \`asdm-backlogs init\` first`);
  let db;
  try {
    db = openDatabase(paths.store, { readOnly });
  } catch (error) {
    throw new CommandError(error.message);
  }
  const settings = readSettings(paths.settings);
  const lang = getMeta(db, 'lang') ?? settings.lang;
  // A store that was made now states the working language, as `init` makes it do.
  if (!readOnly && getMeta(db, 'lang') === undefined && isLang(lang)) setMeta(db, 'lang', lang);
  return { root, paths, manifest, db, settings, lang: isLang(lang) ? lang : 'zh-CN', close() { db.close(); } };
}

/**
 * Writes the ledger of the workspace out of the store, inside the lock of the
 * workspace: every command that writes a document holds the same lock while it
 * does, so that two processes never write the ledger at once. A file that
 * already holds the ledger is left as it is; returns whether the file was
 * written.
 */
export function writeLedger(paths, db, { lang = 'zh-CN' } = {}) {
  return withWorkspaceLock(
    paths,
    () => {
      const text = exportLedger(db);
      if (existsSync(paths.ledger) && readFileSync(paths.ledger, 'utf8') === text) return false;
      writeFileSync(paths.ledger, text);
      return true;
    },
    { lang },
  );
}

/** The name a workspace starts with: the name of the directory it lives in. */
export const defaultWorkspaceName = (root) => basename(root);

/** The name of the workspace as every caller accepts it — one line of 1 to 80 characters without leading or trailing blanks — or a usage error. */
export function checkedWorkspaceName(name) {
  const value = String(name ?? '').trim();
  if (value === '' || value.length > 80 || /[\r\n]/.test(value)) throw new CommandError('the name of the workspace is one line of 1 to 80 characters', 2);
  return value;
}

/**
 * The workspace as a whole, as the board shows it: its name — the one saved in
 * the settings, or else the name of the directory the workspace lives in —,
 * its description, and the directory the skill was initialized in: the one
 * `init` recorded in the store, or else the one the workspace is found in now.
 * The name and the description are saved in the settings, which travel with
 * the repository; the directory is the user's own and stays in the local store.
 */
export function workspaceOf(workspace) {
  const saved = workspace.settings.workspace ?? {};
  return {
    name: typeof saved.name === 'string' && saved.name.trim() !== '' ? saved.name : defaultWorkspaceName(workspace.root),
    description: typeof saved.description === 'string' ? saved.description : '',
    root: getMeta(workspace.db, 'workspace_root') ?? workspace.root,
  };
}

/** Changes the name and the description of the workspace in its settings and returns the workspace as it is shown afterwards. */
export function updateWorkspace(workspace, { name, description }) {
  const next = { name: checkedWorkspaceName(name), description: checkedDescription(description, 'the description of the workspace') };
  const settings = { ...workspace.settings, workspace: next };
  writeSettings(workspace.paths.settings, settings);
  workspace.settings = settings;
  return workspaceOf(workspace);
}
