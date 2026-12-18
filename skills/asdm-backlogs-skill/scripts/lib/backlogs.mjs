// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The plans of a workspace — a sprint, an iteration or a version — on the tracking store: creating one, putting a requirement into one and taking it out again.
import { CommandError } from './options.mjs';
import { BACKLOG_KINDS, changeRow, getRow, insertRow, newGuid, nowIso, transaction } from './schema.mjs';

/** The name of a plan as every caller accepts it — one line of 1 to 80 characters without leading or trailing blanks — or a usage error. */
export function checkedName(name) {
  const value = String(name ?? '').trim();
  if (value === '' || value.length > 80 || /[\r\n]/.test(value)) throw new CommandError('the name of a plan is one line of 1 to 80 characters', 2);
  return value;
}

/** The kind of a plan — one of the three the store holds, `sprint` when none is given — or a usage error. */
export function checkedKind(kind) {
  const value = kind === undefined || kind === null || kind === '' ? 'sprint' : String(kind);
  if (!BACKLOG_KINDS.includes(value)) throw new CommandError(`the kind of a plan is one of ${BACKLOG_KINDS.join(', ')}: ${value}`, 2);
  return value;
}

/**
 * Creates a plan with its name and its kind, in the status `planning`, and
 * returns its record. A plan of that name exists already: an error, as the
 * name tells the plans apart.
 */
export function createBacklog(db, { name, kind = 'sprint' }) {
  return transaction(db, () => {
    if (db.prepare('SELECT id FROM backlog WHERE name = ?').get(name)) throw new CommandError(`a plan named "${name}" exists already`);
    return insertRow(db, 'backlog', { id: newGuid(), name, kind, status: 'planning' });
  });
}

/** The plan a requirement is in now — a requirement is in at most one — or `undefined` when it is not scheduled. */
export function backlogOf(db, itemId) {
  return db
    .prepare('SELECT backlog.* FROM backlog_item JOIN backlog ON backlog.id = backlog_item.backlog_id WHERE backlog_item.item_id = ? AND backlog_item.removed_at IS NULL AND backlog.deleted_at IS NULL')
    .get(itemId);
}

/**
 * Puts a requirement into the plan `backlogId`, or — with `null` — takes it
 * out of the plan it is in. The record of the membership it leaves gets its
 * time of removal, so the history stays; a requirement that is in the plan
 * already is left as it is. Returns the record of the plan, or `null` when
 * the requirement is not scheduled afterwards.
 */
export function assignBacklog(db, { itemId, backlogId = null }) {
  return transaction(db, () => {
    const plan = backlogId === null ? undefined : getRow(db, 'backlog', backlogId);
    if (backlogId !== null && (plan === undefined || plan.deleted_at !== null)) throw new CommandError(`there is no plan with the identifier ${backlogId}`);
    const open = db.prepare('SELECT * FROM backlog_item WHERE item_id = ? AND removed_at IS NULL ORDER BY added_at').all(itemId);
    if (open.some((record) => record.backlog_id === backlogId)) return plan ?? null;
    const now = nowIso();
    for (const record of open) changeRow(db, 'backlog_item', record.id, { removed_at: now });
    if (backlogId === null) return null;
    insertRow(db, 'backlog_item', { id: newGuid(), backlog_id: backlogId, item_id: itemId, added_at: now });
    return plan;
  });
}

/**
 * The plans that are not deleted, in the order they were created, each with
 * the codes of the requirements it holds now in the order they entered it.
 */
export function listBacklogs(db) {
  const backlogs = db.prepare('SELECT * FROM backlog WHERE deleted_at IS NULL ORDER BY created_at, name').all();
  const members = new Map();
  const rows = db
    .prepare("SELECT backlog_item.backlog_id, item.code FROM backlog_item JOIN item ON item.id = backlog_item.item_id WHERE backlog_item.removed_at IS NULL AND item.kind = 'req' AND item.deleted_at IS NULL ORDER BY backlog_item.added_at, item.seq")
    .all();
  for (const row of rows) {
    if (!members.has(row.backlog_id)) members.set(row.backlog_id, []);
    members.get(row.backlog_id).push(row.code);
  }
  return backlogs.map((backlog) => ({ ...backlog, items: members.get(backlog.id) ?? [] }));
}
