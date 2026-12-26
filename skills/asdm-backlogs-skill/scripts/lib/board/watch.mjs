// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Watching the files of a workspace for the board of the personal mode. The documents under `backlogs/` are watched — the directory itself, every directory of a requirement suite in it, every directory of a feature in a suite and its `hotfix/` directory — and so are the ledger and the settings in the data directory. Saves that follow each other closely are told as one change, and a save that renames a temporary file over the document is seen as well: a directory is watched, never the file.
import { existsSync, readdirSync, watch as fsWatch } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import { isDirectory } from '../paths.mjs';

/** How long the files have to stay quiet after a change before it is told. */
export const QUIET_MS = 150;

/** How long a run of changes may last before it is told anyway, however quiet the files are from one moment to the next. */
export const MAX_WAIT_MS = 1000;

// At most this much time lies between two looks for directories that appeared.
const SCAN_MS = 100;

// The directories inside a requirement suite that hold documents the board reads: a feature — named by its code — and the Hotfix entries. The other directories there hold decisions, assets or evidence; a document that changes in them is told by the next change anywhere in the suite.
const SUITE_DIRECTORIES = /^(?:FT\d{2}[A-Z]?|hotfix)$/;

// The files of the data directory that the board reads. The other files there — the tracking store and its journal — are written by the board itself and would tell of its own work.
const DATA_FILES = new Set(['backlogs.jsonl', 'settings.json']);

/**
 * Watches the files of the workspace whose directories are `backlogs` (the
 * requirement suites) and `data` (the data directory), and calls `onChange`
 * once for every run of changes — once the files have stayed quiet for a
 * moment, and at the latest a second after the run began. Only the ledger and
 * the settings count in the data directory. The directory of the suites may
 * not exist yet; it is watched from the moment it appears. `watch` is the
 * function that watches a directory, `fs.watch` unless a test puts its own in
 * its place. Returns a function that stops the watching.
 */
export function watchWorkspace({ backlogs, data }, onChange, { watch = fsWatch } = {}) {
  const watchers = new Map();
  const parent = dirname(backlogs);
  const rootName = basename(backlogs);
  let timer = null;
  let maxTimer = null;
  let scanTimer = null;
  let lastScan = 0;
  let closed = false;

  const inside = (dir) => dir === backlogs || dir.startsWith(`${backlogs}${sep}`);

  /** Whether a change in the directory `dir` concerns the board; a file whose name starts with a dot does not. */
  const relevant = (dir, filename) => {
    const name = filename === null ? null : basename(filename);
    if (dir === data) return name !== null && DATA_FILES.has(name);
    // Until the directory of the suites exists, only its own appearance counts in the directory above it.
    if (dir === parent) return name === rootName;
    return inside(dir) && (name === null || !name.startsWith('.'));
  };

  /** Stops watching the directory `dir`. */
  const unwatch = (dir) => {
    const watcher = watchers.get(dir);
    if (watcher === undefined) return;
    watchers.delete(dir);
    watcher.close();
  };

  /** Watches one directory, unless it is watched already; a directory that went away before it could be watched is left to the next look. */
  const watchDirectory = (dir) => {
    if (closed || watchers.has(dir)) return;
    let watcher;
    try {
      watcher = watch(dir, (eventType, filename) => {
        // A directory that appears does so as a rename in the directory above it.
        if (eventType === 'rename') lookSoon();
        // Windows tells of a change inside a directory as a change of the directory itself, in the directory above it. That is not counted: the directories that matter are watched by themselves, and the ones below them are left out on purpose.
        if (eventType === 'change' && filename !== null && isDirectory(join(dir, basename(filename)))) return;
        if (relevant(dir, filename)) changed();
      });
    } catch {
      return;
    }
    // A directory that was renamed or removed while it was watched is reported as an error on some systems.
    watcher.on('error', () => unwatch(dir));
    watchers.set(dir, watcher);
  };

  /** Watches the directory of the suites, every directory of a requirement suite in it, and — inside each suite — the directory of every feature and the `hotfix/` directory: the documents lie in these levels. The directories below them hold evidence the board does not read, and a directory that is watched cannot be created again under the same name on Windows until the watching ends. */
  const look = () => {
    lastScan = Date.now();
    if (closed) return;
    watchDirectory(data);
    if (!existsSync(backlogs)) {
      watchDirectory(parent);
      return;
    }
    unwatch(parent);
    let entries;
    try {
      entries = readdirSync(backlogs, { withFileTypes: true });
    } catch {
      return;
    }
    const suites = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => join(backlogs, entry.name));
    const insideSuites = suites.flatMap((suite) => {
      try {
        return readdirSync(suite, { withFileTypes: true }).filter((entry) => entry.isDirectory() && SUITE_DIRECTORIES.test(entry.name)).map((entry) => join(suite, entry.name));
      } catch {
        return [];
      }
    });
    for (const dir of [backlogs, ...suites, ...insideSuites]) watchDirectory(dir);
    for (const dir of [...watchers.keys()]) {
      if (dir !== data && !isDirectory(dir)) unwatch(dir);
    }
  };

  /** Looks for directories that appeared, at most ten times a second while renames keep coming. */
  const lookSoon = () => {
    const wait = Math.max(0, SCAN_MS - (Date.now() - lastScan));
    if (wait === 0) {
      look();
      return;
    }
    scanTimer ??= setTimeout(look, wait);
  };

  const clearTimer = (id) => {
    if (id !== null) clearTimeout(id);
    return null;
  };

  /** Tells of the run of changes that is over; by now every directory of the run exists, so all of them are watched for the changes to come. */
  const flush = () => {
    timer = clearTimer(timer);
    maxTimer = clearTimer(maxTimer);
    look();
    onChange();
  };

  const changed = () => {
    if (closed) return;
    maxTimer ??= setTimeout(flush, MAX_WAIT_MS);
    timer = clearTimer(timer);
    timer = setTimeout(flush, QUIET_MS);
  };

  look();

  return function close() {
    if (closed) return;
    closed = true;
    timer = clearTimer(timer);
    maxTimer = clearTimer(maxTimer);
    scanTimer = clearTimer(scanTimer);
    for (const dir of [...watchers.keys()]) unwatch(dir);
  };
}
