// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Shared helpers of the tests: whether node:sqlite is available, records for a store, a workspace in a temporary directory and a call of the command line.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../scripts/asdm-backlogs.mjs';
import { insertRow, newGuid, nowIso, openDatabase } from '../scripts/lib/schema.mjs';

/** Whether the Node.js that runs the tests ships `node:sqlite`. */
export const hasSqlite = await import('node:sqlite').then(() => true, () => false);

/** The option that skips a test when `node:sqlite` is missing (Node.js 20). */
export const NEEDS_SQLITE = hasSqlite ? false : 'node:sqlite is not available in this Node.js';

/** A tracking store in memory. */
export function openStore() {
  return openDatabase(':memory:');
}

/** Adds an item of any level and returns its row; a requirement is its own root. */
export function addItem(db, { kind = 'req', code, id = newGuid(), rootId = null, parentId = null, path = '.', status = 'todo', ...rest } = {}) {
  return insertRow(db, 'item', {
    id,
    kind,
    parent_id: parentId,
    root_id: kind === 'req' ? id : rootId,
    code,
    path,
    seq: 1,
    status,
    doc_status: null,
    ...rest,
  });
}

/** Adds a backlog, which is one plan, and returns its row. */
export function addBacklog(db, { id = newGuid(), name, kind = 'sprint', status = 'planning' } = {}) {
  return insertRow(db, 'backlog', { id, name, kind, status });
}

/** Puts a requirement into a backlog and returns the record of the relationship. */
export function assign(db, backlogId, itemId, { id = newGuid(), addedAt = nowIso(), removedAt = null } = {}) {
  return insertRow(db, 'backlog_item', { id, backlog_id: backlogId, item_id: itemId, added_at: addedAt, removed_at: removedAt });
}

/** Links two items and returns the row of the link. */
export function link(db, fromId, toId, { type = 'depends_on' } = {}) {
  return insertRow(db, 'link', { from_id: fromId, to_id: toId, type });
}

/**
 * A minimal workspace in a temporary directory: the management area `.asdm`
 * and nothing else. Returns its root directory and a function that removes it.
 */
export function makeWorkspace() {
  const root = mkdtempSync(join(tmpdir(), 'asdm-backlogs-'));
  mkdirSync(join(root, '.asdm'));
  return { root, remove: () => rmSync(root, { recursive: true, force: true }) };
}

/** A stream that collects what is written to it. */
export function collector() {
  const chunks = [];
  return {
    write(chunk) {
      chunks.push(String(chunk));
      return true;
    },
    get text() {
      return chunks.join('');
    },
  };
}

/**
 * Runs the command line in the directory `cwd` and returns its exit code
 * with the output; `stdin` replaces the standard input.
 */
export async function call(cwd, argv, { stdin } = {}) {
  const stdout = collector();
  const stderr = collector();
  const code = await run(argv, { cwd, stdin, stdout, stderr });
  return { code, stdout: stdout.text, stderr: stderr.text };
}

/** A temporary directory without a workspace; returns it and a function that removes it. */
export function makeBareDirectory() {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-bare-'));
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}
