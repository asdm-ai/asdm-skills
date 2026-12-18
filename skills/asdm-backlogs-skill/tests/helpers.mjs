// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Shared helpers of the tests: whether node:sqlite is available, and records for a store.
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
