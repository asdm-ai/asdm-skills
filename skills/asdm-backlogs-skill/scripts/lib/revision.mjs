// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The fingerprint of the plan content of a document (Plan decision 69). A document holds two kinds of content: the plan content — what was reviewed and confirmed: the description of the steps, their verification, their assertions, their expected output, and the fields of the frontmatter that do not change while it is executed — and the execution content that is written while it is executed: the status, the checkboxes, the recorded results, the deliverables, the estimates and the planned dates. `review passed` records the fingerprint of the plan content with the commit; every time a document is opened the fingerprint is worked out again, and a document whose fingerprint differs — or has none although its review is confirmed — was changed after its review passed.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FIELD_ORDER, MAINLINE_KINDS } from './dictionary.mjs';
import { formatFrontmatter, parseDocument } from './frontmatter.mjs';

/**
 * The fields of a frontmatter that change while a document is executed, or
 * that say how its review went. They are left out of the plan content, so
 * that setting a status, recording a review or registering a deliverable does
 * not change the fingerprint.
 */
export const EXECUTION_FIELDS = Object.freeze(['status', 'review', 'reviewed_at', 'review_note', 'reviewed_by', 'decision', 'reviewed_commit', 'reviewed_revision', 'verified_at', 'estimate_hours', 'estimate_agent_hours', 'estimate_human_hours', 'planned_start', 'planned_end', 'files', 'summary', 'deliverables']);

/** The opening fence of a block of code, with the marker that closes it. */
const FENCE_MARK = /^(`{3,}|~{3,})/;

// The item that starts a part of a step labelled `record`, and one that starts any other part.
const RECORD_ITEM = /^\s+[-*]\s+record\s*(?:[（(][^（）()]*[）)])?\s*(?:[:：]|$)/;
const OTHER_PART_ITEM = /^\s+[-*]\s+(?:verify|expect|assert)\s*(?:[（(][^（）()]*[）)])?\s*(?:[:：]|$)/;
const CHECKED_BOX = /^(\s*[-*+]\s+)\[[xX]]/;

/**
 * The body of a document as plan content: every checkbox as one that is not
 * ticked, the parts labelled `record` left out with the lines that continue
 * them, the line endings and the trailing whitespace made the same, and the
 * blank lines at both ends left out; the blank lines inside stay, so that a
 * recorded result taken away leaves what was around it. A block of fenced
 * code outside every part is kept as it is.
 */
export function planBody(body) {
  const kept = [];
  // A block of fenced code outside every part is kept; one that began inside a recorded result goes with it.
  let keptFence = null;
  let recordFence = null;
  let inRecord = false;
  for (const line of body.split(/\r\n|\n|\r/)) {
    const text = line.replace(/\s+$/, '');
    const trimmed = text.trim();
    if (recordFence !== null) {
      if (trimmed.startsWith(recordFence)) recordFence = null;
      continue;
    }
    if (keptFence !== null) {
      kept.push(text);
      if (FENCE_MARK.test(trimmed)) keptFence = null;
      continue;
    }
    const fence = FENCE_MARK.exec(trimmed);
    if (inRecord && /^\s+\S/.test(line) && fence !== null) {
      recordFence = fence[1];
      continue;
    }
    if (fence !== null) {
      keptFence = fence[1];
      kept.push(text);
      continue;
    }
    if (RECORD_ITEM.test(line)) {
      inRecord = true;
      continue;
    }
    // A line indented under a step continues the part above it: it goes with a recorded result, and stays with any other part.
    if (/^\s+\S/.test(line)) {
      if (!inRecord) kept.push(text.replace(CHECKED_BOX, '$1[ ]'));
      else if (OTHER_PART_ITEM.test(line)) {
        inRecord = false;
        kept.push(text);
      }
      continue;
    }
    // A line that is not indented ends the part above it. A blank line stays: taking a recorded result away leaves the blank lines that were around it.
    if (trimmed !== '') inRecord = false;
    kept.push(text.replace(CHECKED_BOX, '$1[ ]'));
  }
  return kept.join('\n').trim();
}

/**
 * The plan content of a document: its frontmatter without the fields that
 * change while it is executed, written in the fixed form and in the order of
 * the data dictionary, and its body as `planBody` writes it. A document
 * without a frontmatter has none; a frontmatter outside the subset is an error.
 */
export function planContent(text) {
  const document = parseDocument(text);
  if (document.data === null) return planBody(document.body);
  const plan = {};
  for (const [field, value] of Object.entries(document.data)) if (!EXECUTION_FIELDS.includes(field)) plan[field] = value;
  return `${formatFrontmatter(plan, { order: FIELD_ORDER })}\n${planBody(document.body)}`;
}

/** The fingerprint of the plan content of the document `text`: the SHA-256 of its plan content, in hexadecimal. */
export function planRevisionOf(text) {
  return createHash('sha256').update(planContent(text), 'utf8').digest('hex');
}

/** The fingerprint of the plan content of the document at `path`. */
export function planRevision(path) {
  return planRevisionOf(readFileSync(path, 'utf8'));
}

/**
 * Whether the document at `path` was changed after its review passed (Plan
 * decision 69): `null` when it was not, and otherwise an object that says
 * why — `mismatch` when the fingerprint it records is not the one its plan
 * content has now, `missing` when its review is confirmed and it records no
 * fingerprint — with the fingerprint of the plan content, the one it records
 * and the commit it was approved in.
 */
export function drift(path) {
  const text = readFileSync(path, 'utf8');
  const { data } = parseDocument(text);
  if (data === null) return null;
  const recorded = typeof data.reviewed_revision === 'string' && data.reviewed_revision !== '' ? data.reviewed_revision : null;
  const confirmed = data.review === 'confirmed';
  if (recorded === null && !confirmed) return null;
  const revision = planRevisionOf(text);
  if (recorded === null) return { code: 'changed-after-review', why: 'missing', revision, reviewedRevision: null, reviewedCommit: data.reviewed_commit ?? null };
  if (recorded === revision) return null;
  return { code: 'changed-after-review', why: 'mismatch', revision, reviewedRevision: recorded, reviewedCommit: data.reviewed_commit ?? null };
}

/** Whether the kind of a document is one that records a review, and so can be changed after its review passed. */
export function isReviewedKind(kind) {
  return MAINLINE_KINDS.includes(kind);
}
