// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Which entries can be started now: the dependencies of an entry, what it waits for, and the order in which the ready entries come — the `next` command and the board are built on it.
import { compareCodes } from './codes.mjs';
import { getRow } from './schema.mjs';
import { estimateOf } from './tracking.mjs';

/** The kinds of the entries an agent works on as a unit: a task, and a Hotfix entry. The levels above them hold entries; the steps belong to a task. */
export const WORK_KINDS = ['task', 'hotfix'];

/** The entries an entry depends on directly — not deleted. */
export function upstreamOf(db, itemId) {
  return db.prepare("SELECT item.* FROM link JOIN item ON item.id = link.to_id WHERE link.from_id = ? AND link.type = 'depends_on' AND item.deleted_at IS NULL").all(itemId);
}

/** The entries that depend on an entry directly — not deleted. */
export function downstreamOf(db, itemId) {
  return db.prepare("SELECT item.* FROM link JOIN item ON item.id = link.from_id WHERE link.to_id = ? AND link.type = 'depends_on' AND item.deleted_at IS NULL").all(itemId);
}

/** The parent of an entry, or `undefined` for a requirement. */
export const parentOf = (db, item) => (item.parent_id === null ? undefined : getRow(db, 'item', item.parent_id));

/** The entry itself and its ancestors up to the requirement. */
export function ancestorsOf(db, item) {
  const chain = [item];
  for (let current = item; current.parent_id !== null; ) {
    current = getRow(db, 'item', current.parent_id);
    if (!current) break;
    chain.push(current);
  }
  return chain;
}

/** Whether an entry is blocked itself or through an ancestor that is blocked: what lies under a blocked entry cannot start. */
export function isBlocked(db, item) {
  return ancestorsOf(db, item).some((entry) => entry.status === 'blocked');
}

/** What an entry depends on: its own upstream entries and those of its ancestors — a task waits for what its feature waits for. */
export function dependsOn(db, item) {
  const seen = new Set();
  const found = [];
  for (const entry of ancestorsOf(db, item)) {
    for (const other of upstreamOf(db, entry.id)) {
      if (seen.has(other.id)) continue;
      seen.add(other.id);
      found.push(other);
    }
  }
  return found;
}

/**
 * The upstream entries an entry waits for, from the nearest ones up the
 * chain: the entries it depends on that are neither completed nor cancelled,
 * then what those wait for themselves — the whole chain, each entry once.
 */
export function waitingFor(db, item) {
  const chain = [];
  const seen = new Set([item.id]);
  const visit = (entry) => {
    for (const other of upstreamOf(db, entry.id)) {
      if (seen.has(other.id)) continue;
      seen.add(other.id);
      chain.push(other);
      if (other.status !== 'done' && other.status !== 'cancelled') visit(other);
    }
  };
  for (const ancestor of ancestorsOf(db, item)) visit(ancestor);
  return chain;
}

/**
 * Whether an entry can be started now: it has not started, it is not blocked
 * — nor is any entry above it —, and every entry it depends on is completed or
 * cancelled. A cycle cannot be built by `dep add`, and it is tolerated here:
 * an entry that is part of one is never ready.
 */
export function isReady(db, item) {
  if (item.status !== 'todo' || isBlocked(db, item)) return false;
  return dependsOn(db, item).every((other) => other.status === 'done' || other.status === 'cancelled');
}

/** How many entries an entry depends on, directly or through the chain: among the ready entries of a requirement, one that others depend on comes first. */
function depthOf(db, item) {
  const seen = new Set([item.id]);
  const visit = (entry) => {
    for (const other of upstreamOf(db, entry.id)) {
      if (seen.has(other.id)) continue;
      seen.add(other.id);
      visit(other);
    }
  };
  visit(item);
  return seen.size - 1;
}

// The rank of the plan an entry's requirement is in: the active plans come first, then the planning ones, then the closed ones, and a requirement that is not scheduled comes last.
const PLAN_RANK = { active: 0, planning: 1, closed: 2 };

/**
 * The order in which the ready entries come: by the plan their requirement
 * is in — active plans first, in the order the plans were made —, by the
 * place of the requirement in that plan, by the dependency order — an entry
 * that others depend on comes first —, and by the order of the documents.
 */
export function compareReady(db, plans) {
  const placeOf = new Map();
  plans.forEach((plan, order) => plan.items.forEach((code, index) => placeOf.set(code, [PLAN_RANK[plan.status] ?? 3, plan.created_at, order, index])));
  const keyOf = (item) => {
    const requirement = getRow(db, 'item', item.root_id);
    const [rank, created, planOrder, position] = placeOf.get(requirement.code) ?? [3, '', 0, requirement.seq ?? 0];
    return { rank, created, planOrder, position, depth: depthOf(db, item), requirement: requirement.code, code: item.code };
  };
  const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return (a, b) => {
    const left = keyOf(a);
    const right = keyOf(b);
    return (
      left.rank - right.rank ||
      byText(left.created, right.created) ||
      left.planOrder - right.planOrder ||
      left.position - right.position ||
      left.depth - right.depth ||
      compareCodes(left.requirement, right.requirement) ||
      compareCodes(left.code, right.code)
    );
  };
}

/**
 * The entries that can be started now — the tasks and the Hotfix entries of
 * the workspace that are not deleted — in the order `compareReady` sets.
 * Each comes with its title, its requirement, the plan that requirement is
 * in or `null`, its estimate in hours and the entries it depends on.
 */
export function readyEntries(db, { plans, titles = new Map() } = {}) {
  return db
    .prepare("SELECT * FROM item WHERE kind IN ('task', 'hotfix') AND deleted_at IS NULL")
    .all()
    .filter((item) => isReady(db, item))
    .sort(compareReady(db, plans))
    .map((item) => {
      const requirement = getRow(db, 'item', item.root_id);
      const plan = plans.find((candidate) => candidate.items.includes(requirement.code)) ?? null;
      return { ...item, title: titles.get(`${item.path}|${item.code}`) ?? null, requirement, plan, estimate: estimateOf(db, item), depends: dependsOn(db, item) };
    });
}
