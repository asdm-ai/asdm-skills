// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The plans of a workspace on the tracking store: creating one, changing it, removing it, putting a requirement into one and taking it out again, and the order of the requirements. What a plan is for is stated in its name and its description; a plan has no kind.
import { CommandError } from './options.mjs';
import { BACKLOG_STATUSES, changeRow, getMeta, getRow, insertRow, listRows, newGuid, nowIso, setMeta, transaction } from './schema.mjs';
// The operations below export the ledger once they changed the store; the module of the workspace reads the description check of this one.
import { writeLedger } from './workspace.mjs';

/** How long the description of a plan or of the workspace may be. */
export const MAX_DESCRIPTION = 2000;

/** The name of a plan as every caller accepts it — one line of 1 to 80 characters without leading or trailing blanks — or a usage error. */
export function checkedName(name) {
  const value = String(name ?? '').trim();
  if (value === '' || value.length > 80 || /[\r\n]/.test(value)) throw new CommandError('the name of a plan is one line of 1 to 80 characters', 2);
  return value;
}

/** The description of a plan or of the workspace: any text of at most `MAX_DESCRIPTION` characters, `''` when none is given; longer text is a usage error. */
export function checkedDescription(text, what = 'the description of a plan') {
  const value = text === undefined || text === null ? '' : String(text);
  if (value.length > MAX_DESCRIPTION) throw new CommandError(`${what} is at most ${MAX_DESCRIPTION} characters`, 2);
  return value.trim();
}

/** One day of a period as the store holds it — `YYYY-MM-DD`, or `null` when none is given — or a usage error. */
function checkedDay(value, what) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (date === null || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) throw new CommandError(`${what} is a day, written as YYYY-MM-DD`, 2);
  return text;
}

/**
 * The period of a plan — the days it starts and ends on, `null` when a side
 * is not set — or a usage error when a day is not a day or when the period
 * ends before it begins.
 */
export function checkedPeriod(startsOn, endsOn) {
  const starts_on = checkedDay(startsOn, 'the start of the period of a plan');
  const ends_on = checkedDay(endsOn, 'the end of the period of a plan');
  if (starts_on !== null && ends_on !== null && ends_on < starts_on) throw new CommandError('the period of a plan cannot end before it begins', 2);
  return { starts_on, ends_on };
}

/** The status of a plan — planning, in progress or completed — or a usage error. */
export function checkedStatus(status) {
  const value = String(status ?? '');
  if (!BACKLOG_STATUSES.includes(value)) throw new CommandError(`the status of a plan is one of ${BACKLOG_STATUSES.join(', ')}: ${value}`, 2);
  return value;
}

/** Throws when a plan of that name exists already, as the name tells the plans apart; `except` names a plan that is left out of the search. */
function assertNameIsFree(db, name, except = null) {
  const row = db.prepare('SELECT id FROM backlog WHERE name = ?').get(name);
  if (row !== undefined && row.id !== except) throw new CommandError(`a plan named "${name}" exists already`);
}

/**
 * Creates a plan with its name, its description, its period and its status —
 * `planning` when none is given — and returns its record.
 */
export function createBacklog(db, { name, description = '', startsOn = undefined, endsOn = undefined, status = 'planning' }) {
  return transaction(db, () => {
    assertNameIsFree(db, name);
    return insertRow(db, 'backlog', { id: newGuid(), name, description: checkedDescription(description), ...checkedPeriod(startsOn, endsOn), status: checkedStatus(status) });
  });
}

/** The plan `id` names, when it is not deleted; an error when there is no such plan. */
function liveBacklog(db, id) {
  const plan = getRow(db, 'backlog', id);
  if (plan === undefined || plan.deleted_at !== null) throw new CommandError(`there is no plan with the identifier ${id}`);
  return plan;
}

/**
 * Changes a plan: the name, the description, the period and the status that
 * `changes` names — a field that is not named stays as it is — and returns its
 * record. The plan keeps its revision history: the revision number goes up.
 */
export function updateBacklog(db, id, changes = {}) {
  return transaction(db, () => {
    const plan = liveBacklog(db, id);
    const data = {};
    if (changes.name !== undefined) data.name = checkedName(changes.name);
    if (changes.description !== undefined) data.description = checkedDescription(changes.description);
    // A side of the period that is not named stays as it is; one that is named as null is cleared.
    if (changes.startsOn !== undefined || changes.endsOn !== undefined) Object.assign(data, checkedPeriod(changes.startsOn === undefined ? plan.starts_on : changes.startsOn, changes.endsOn === undefined ? plan.ends_on : changes.endsOn));
    if (changes.status !== undefined) data.status = checkedStatus(changes.status);
    if (data.name !== undefined) assertNameIsFree(db, data.name, id);
    return Object.keys(data).length === 0 ? plan : changeRow(db, 'backlog', id, data);
  });
}

/**
 * Removes a plan. The requirements it holds are not scheduled from then on:
 * the record of each membership gets its time of removal, so the history
 * stays. Returns the number of requirements that were in the plan.
 */
export function removeBacklog(db, id) {
  return transaction(db, () => {
    liveBacklog(db, id);
    const open = db.prepare('SELECT id FROM backlog_item WHERE backlog_id = ? AND removed_at IS NULL').all(id);
    const now = nowIso();
    for (const record of open) changeRow(db, 'backlog_item', record.id, { removed_at: now });
    changeRow(db, 'backlog', id, { deleted_at: now });
    return open.length;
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
 * Changes the order of the requirements of the workspace — their priority of
 * the moment. The requirements `codes` names take, in the order they are
 * named, the place of the group they form in the order of the workspace; the
 * requirements that are not named keep their places around it. The order is
 * kept in the tracking store alone, in the sequence number of each
 * requirement: `sync` sets it once, when it registers a requirement, and
 * does not touch it afterwards. Every requirement is numbered afresh from 1;
 * one whose number did not change is not written. A code that is not
 * registered, or that is named twice, is a usage error. Returns the codes of
 * the requirements of the workspace in their order from then on.
 */
export function orderRequirements(db, codes) {
  if (new Set(codes).size !== codes.length) throw new CommandError('a requirement is named twice in the order', 2);
  return transaction(db, () => {
    const items = listRows(db, 'item')
      .filter((item) => item.kind === 'req' && item.deleted_at === null)
      .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.code.localeCompare(b.code));
    const placeOf = new Map(items.map((item, index) => [item.code, index]));
    for (const code of codes) {
      if (!placeOf.has(code)) throw new CommandError(`${code} is not registered in the tracking store`);
    }
    if (codes.length === 0) return items.map((item) => item.code);
    // The group stands where its first member stood; the rest close ranks around it.
    const at = Math.min(...codes.map((code) => placeOf.get(code)));
    const rest = items.filter((item) => !codes.includes(item.code));
    const order = [...rest.slice(0, at), ...codes.map((code) => items[placeOf.get(code)]), ...rest.slice(at)];
    order.forEach((item, index) => {
      if (item.seq !== index + 1) changeRow(db, 'item', item.id, { seq: index + 1 });
    });
    return order.map((item) => item.code);
  });
}

/**
 * The plans that are not deleted, each with the codes of the requirements it
 * holds now in the order they entered it. Within a status the plans stand
 * in the order the user gave them on the board (Plan decision 111); a plan
 * the order does not name — one made since — follows in the order the plans
 * were created.
 */
export function listBacklogs(db) {
  const backlogs = db.prepare('SELECT * FROM backlog WHERE deleted_at IS NULL ORDER BY created_at, name').all();
  // The place of a plan in the order of its status; a plan the order does not name stands last.
  const place = (plan) => planOrder(db, plan.status)?.indexOf(plan.id) ?? -1;
  backlogs.sort((one, other) => (place(one) === -1 || place(other) === -1 ? (place(one) === -1 ? 1 : 0) - (place(other) === -1 ? 1 : 0) : place(one) - place(other)));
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

/** The plan of a workspace that `name` names — its name or its identifier — and that is not deleted; a command error when there is none. */
export function planNamed(db, name) {
  const plan = db.prepare('SELECT * FROM backlog WHERE (name = ? OR id = ?) AND deleted_at IS NULL').get(name, name);
  if (!plan) throw new CommandError(`there is no plan named "${name}"`);
  return plan;
}

// The operations on the plans and on the order of the requirements as every caller carries them out — the command line and the page of the board alike: what the caller names is checked, the store is changed and the ledger is exported.

/** Creates a plan on an open workspace and exports the ledger. */
export function createPlanOn(workspace, fields) {
  // The name is checked here, as every caller hands it over.
  const plan = createBacklog(workspace.db, { ...fields, name: checkedName(fields.name) });
  writeLedger(workspace.paths, workspace.db);
  return plan;
}

/** Changes a plan on an open workspace and exports the ledger. A plan dragged into a group of another status stands at the end of that group's order (Plan decision 111). */
export function updatePlanOn(workspace, id, changes = {}) {
  const before = getRow(workspace.db, 'backlog', id);
  const plan = transaction(workspace.db, () => {
    const changed = updateBacklog(workspace.db, id, changes);
    if (changes.status !== undefined && before !== undefined && before.status !== changes.status) appendPlanToOrder(workspace.db, id, changes.status);
    return changed;
  });
  writeLedger(workspace.paths, workspace.db);
  return plan;
}

/** Puts the plan `id` last in the order of the plans of the status `status`. */
function appendPlanToOrder(db, id, status) {
  const ids = listBacklogs(db).filter((plan) => plan.status === status && plan.id !== id).map((plan) => plan.id);
  setMeta(db, `${PLAN_ORDER}${status}`, JSON.stringify([...ids, id]));
}

/** Removes a plan on an open workspace and exports the ledger; returns how many requirements it held. */
export function removePlanOn(workspace, id) {
  const count = removeBacklog(workspace.db, id);
  writeLedger(workspace.paths, workspace.db);
  return count;
}

/** Puts a requirement into a plan on an open workspace, or out of every plan with `null`, and exports the ledger. */
export function assignRequirement(workspace, { itemId, backlogId = null }) {
  const plan = assignBacklog(workspace.db, { itemId, backlogId });
  writeLedger(workspace.paths, workspace.db);
  return plan;
}

// The order of the plans of a status — planning, active or closed — is kept in the table of settings, by the status: like the order of the entries of a requirement.
const PLAN_ORDER = 'plan-order:';

/**
 * The order of the plans of the status `status` as the user gave it on the
 * board: the identifiers of its plans, or `null` when none was given.
 */
export function planOrder(db, status) {
  const value = getMeta(db, `${PLAN_ORDER}${status}`);
  if (value === undefined) return null;
  try {
    const ids = JSON.parse(value);
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : null;
  } catch {
    return null;
  }
}

/**
 * Sets the order of the plans of the status `status` to the order `ids`
 * names (Plan decision 111). Every plan of that status has to be named once
 * and no plan of another status; a usage error otherwise.
 */
export function orderPlans(db, status, ids) {
  if (!BACKLOG_STATUSES.includes(status)) throw new CommandError(`${status} is not a status of a plan`, 2);
  if (new Set(ids).size !== ids.length) throw new CommandError('a plan is named twice in the order', 2);
  const plans = db.prepare('SELECT id FROM backlog WHERE status = ? AND deleted_at IS NULL').all(status).map((plan) => plan.id);
  const named = new Set(ids);
  if (plans.some((id) => !named.has(id)) || ids.some((id) => !plans.includes(id))) throw new CommandError('every plan of the status has to be named in the order, and no other', 2);
  setMeta(db, `${PLAN_ORDER}${status}`, JSON.stringify(ids));
  return ids;
}

/** Sets the order of the plans of the status `status` of an open workspace and exports the ledger; returns their identifiers in that order. */
export function orderPlansOn(workspace, status, ids) {
  const order = transaction(workspace.db, () => orderPlans(workspace.db, status, ids));
  writeLedger(workspace.paths, workspace.db);
  return order;
}

/** Sets the order of the requirements of an open workspace and exports the ledger; returns their codes in that order. */
export function orderRequirementsOn(workspace, codes) {
  const order = orderRequirements(workspace.db, codes);
  writeLedger(workspace.paths, workspace.db);
  return order;
}

// The order of the entries of a requirement — its features and its Hotfix entries, the entries at the top of its tree — is kept in the table of settings, by the code of the requirement: like the order of the requirements, it is the priority of the moment on this workspace, not a fact of the documents.
const ENTRY_ORDER = 'entry-order:';

/**
 * The order of the entries of the requirement `reqCode` as the user gave it:
 * the codes of its entries at the top of its tree, `null` when none was
 * given. Codes of entries that are gone are left out.
 */
export function entryOrder(db, reqCode) {
  const value = getMeta(db, `${ENTRY_ORDER}${reqCode}`);
  if (value === undefined) return null;
  try {
    const codes = JSON.parse(value);
    return Array.isArray(codes) ? codes.filter((code) => typeof code === 'string') : null;
  } catch {
    return null;
  }
}

/**
 * Sets the order of the entries at the top of the tree of the requirement
 * `reqCode` to the order `codes` names. Every entry of that requirement has
 * to be named once and no code of another entry; a usage error otherwise.
 */
export function orderEntries(db, reqCode, codes) {
  if (!Array.isArray(codes) || !codes.every((code) => typeof code === 'string')) throw new CommandError('the order of the entries is a list of their codes', 2);
  if (new Set(codes).size !== codes.length) throw new CommandError('an entry is named twice in the order', 2);
  return transaction(db, () => {
    const entries = listRows(db, 'item').filter((item) => item.req_code === reqCode && item.deleted_at === null && (item.kind === 'ft' || item.kind === 'hotfix'));
    const known = new Set(entries.map((item) => item.code));
    for (const code of codes) {
      if (!known.has(code)) throw new CommandError(`${code} is not an entry at the top of ${reqCode} in the tracking store; run \`asdm-backlogs sync\` first`);
    }
    for (const code of known) {
      if (!codes.includes(code)) throw new CommandError(`${code} is missing from the order: every entry at the top of ${reqCode} is named`);
    }
    setMeta(db, `${ENTRY_ORDER}${reqCode}`, JSON.stringify(codes));
    return codes;
  });
}

/** Sets the order of the entries of a requirement on an open workspace and exports the ledger; returns their codes in that order. */
export function orderEntriesOn(workspace, reqCode, codes) {
  const order = orderEntries(workspace.db, reqCode, codes);
  writeLedger(workspace.paths, workspace.db);
  return order;
}
