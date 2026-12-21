// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The lock of the workspace that every command takes while it writes a document or the ledger: several processes — the command line beside the board, an agent beside a person — then write one after the other instead of writing over what another one wrote.

import { closeSync, fstatSync, mkdirSync, openSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CommandError } from './options.mjs';

/** The name of the lock file, in the data directory of the workspace. */
export const LOCK_FILE = 'backlogs.lock';

/** How long a command waits for the lock before it gives up, retrying every `LOCK_RETRY_MS`. */
export const LOCK_WAIT_MS = 10 * 1000;
export const LOCK_RETRY_MS = 50;

/** A lock file older than this was left behind by a process that exited while it held the lock; it is taken away. */
export const LOCK_STALE_MS = 30 * 1000;

// The messages in the working languages.
const TEXT = {
  'zh-CN': { busy: (seconds) => `另一个进程正在写入工作区，等待 ${seconds} 秒后仍没有完成；稍后再试` },
  'en-US': { busy: (seconds) => `another process is writing the workspace and did not finish within ${seconds} second(s); try again later` },
};

// How many locked sections this process is in, and the lock it holds. Nothing awaits inside a locked section, so the count is back to zero before any other part of this process runs.
let depth = 0;

/** The path of the lock file of a workspace. */
export const lockFile = (paths) => join(paths.data, LOCK_FILE);

/**
 * Runs `fn` while this process holds the lock of the workspace: the lock
 * file — `.asdm/workspace/.data/backlogs.lock` — is created exclusively;
 * while another process holds it, the call retries every `retryMs` up to
 * `waitMs` and then ends with exit code 1, saying that another process is
 * writing. A lock file older than `staleMs` was left behind by a process that
 * exited: it is taken away. A call from inside a locked section — the ledger
 * is exported inside a command that holds the lock — runs `fn` as it is.
 * `fn` must not await: the lock is released when it returns.
 */
export function withWorkspaceLock(paths, fn, { lang = 'zh-CN', waitMs = LOCK_WAIT_MS, retryMs = LOCK_RETRY_MS, staleMs = LOCK_STALE_MS } = {}) {
  if (depth > 0) return fn();
  const file = lockFile(paths);
  const deadline = Date.now() + waitMs;
  let fd = tryLock(file);
  while (fd === null) {
    if (Date.now() >= deadline) throw new CommandError(TEXT[lang].busy(Math.round(waitMs / 1000)), 1);
    takeStale(file, staleMs);
    sleep(retryMs);
    fd = tryLock(file);
  }
  depth = 1;
  try {
    return fn();
  } finally {
    depth = 0;
    release(file, fd);
  }
}

/** Creates the lock file exclusively and returns its descriptor, or `null` when another process holds it; the number of this process is written into it. */
function tryLock(file) {
  try {
    const fd = openSync(file, 'wx');
    try {
      writeSync(fd, `${process.pid}\n`);
    } catch {
      // The lock is held even when its number cannot be written.
    }
    return fd;
  } catch (error) {
    if (error.code === 'EEXIST') return null;
    if (error.code === 'ENOENT') {
      // The data directory is created with the store; this is for a workspace whose store is not there yet.
      mkdirSync(dirname(file), { recursive: true });
      return tryLock(file);
    }
    throw error;
  }
}

/** Takes a lock file away that is older than `staleMs`; a younger one is left to the process that holds it. */
function takeStale(file, staleMs) {
  let age;
  try {
    age = Date.now() - statSync(file).mtimeMs;
  } catch {
    // The holder released it in the meantime.
    return;
  }
  if (age <= staleMs) return;
  // Renaming is atomic: of several processes that find the same lock file stale, one takes it away and the others find nothing to rename.
  const aside = `${file}.stale-${process.pid}`;
  try {
    renameSync(file, aside);
  } catch {
    return;
  }
  try {
    unlinkSync(aside);
  } catch {
    // Another process that found the file stale took it away first.
  }
}

/** Closes the lock file and removes it — only when it is still the file this process created: a lock another process took after finding this one stale stays. */
function release(file, fd) {
  const mine = fstatSync(fd).ino;
  closeSync(fd);
  try {
    if (statSync(file).ino === mine) unlinkSync(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

/** Waits `ms` milliseconds without leaving the thread to other work of this process. */
function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
