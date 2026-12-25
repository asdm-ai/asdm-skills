// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The files that belong to the entries of a requirement suite — the documents, the reports, the evidence, the screenshots and the assets —: how a file is typed, which entry it belongs to by the convention of the directories, which links the documents hold, and how the store keeps the links between entries and files.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { openSync, readSync, closeSync } from 'node:fs';
import { isAbsolute, join, posix, relative } from 'node:path';
import { classifyFile } from './docs.mjs';
import { kindOfCode } from './codes.mjs';
import { storePath } from './paths.mjs';
import { changeRow, getRow, insertRow, newGuid, nowIso } from './schema.mjs';

/** The extensions of the images, of the evidence and of the documents by the type of a file. */
const IMAGES = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
const EVIDENCE = new Set(['.log', '.txt', '.json', '.csv']);

/** How the store reads a path: relative to the root of the workspace, with forward slashes. */
function stored(root, path) {
  return storePath(root, path);
}

/**
 * The type of a file by its extension and by where it lies: Markdown is a
 * document in the directory of a requirement and a report under
 * `artifacts/`; logs and data are evidence; pictures are images; anything
 * else is of another type.
 */
export function typeOfFile(path) {
  const extension = posix.extname(path).toLowerCase();
  if (extension === '.md') return path.includes('/artifacts/') ? 'report' : 'doc';
  if (EVIDENCE.has(extension)) return 'evidence';
  if (IMAGES.has(extension)) return 'image';
  return 'other';
}

// The directories of the artifacts of a requirement. On the layout of feature
// 4G a feature is a directory named by its code that holds its own `artifacts/`,
// and the artifacts of a Hotfix entry lie under `hotfix/artifacts/`. The
// directories `artifacts/FT01/` and `artifacts/hotfix1/` belong to the layout
// from before feature 4G, which the callers not rewritten yet still read.
const FEATURE_DIR = /^FT\d{2}[A-Z]?$/;
const HOTFIX_DIR = /^hotfix([1-9]\d*)$/;
const TASK_DIR = /^TASK\d+[A-Z]?\.\d+[A-Z]?$/;
const HOTFIX_DIR_NEW = /^HOTFIX([1-9]\d*)$/;
// The name of the document of a Hotfix entry.
const HOTFIX_FILE = /^(HOTFIX[1-9]\d*)-[a-z0-9-]+\.md$/;
// The prefix of a file name that names the entry the file belongs to.
const TASK_PREFIX = /^(TASK\d+[A-Z]?\.\d+[A-Z]?)-/;
const HOTFIX_PREFIX = /^(HOTFIX[1-9]\d*(?:\.\d+)?)-/;

/**
 * The entry a file of a requirement suite belongs to by the convention of
 * the directories, with the role it takes for that entry — or `null` when
 * no convention covers the file. `suitePath` is the path of the directory
 * of the requirement and `path` the path of the file, both as the store
 * writes them.
 *
 * - the Plan, the Solution, the Hotfix record, the review log and any other
 *   document in the directory of the requirement belong to the requirement;
 *   a feature document belongs to its feature;
 * - what lies under `assets/` belongs to the requirement;
 * - under `artifacts/`, a directory named for a feature holds its files: the
 *   test report and the screenshots belong to the feature, the files of a
 *   task's directory belong to the task, and a file named for a task
 *   belongs to that task;
 * - a directory named for a Hotfix entry holds the files of that entry, or
 *   of one of its verification steps when the file is named for it.
 *
 * On the layout of feature 4G:
 * - in the directory of a feature, the overview belongs to the feature and
 *   the document of a task to that task; its `artifacts/` holds the files as
 *   above;
 * - under `hotfix/`, the document of an entry belongs to it and any other
 *   document to the requirement; `hotfix/artifacts/HOTFIX<n>/` holds the files
 *   of the entry as above;
 * - what lies under `artifacts/runtime/` belongs to the requirement;
 * - the documents under `decisions/` — the decisions that were ruled — belong to
 *   the requirement.
 */
export function conventionOf(db, suitePath, path) {
  if (!path.startsWith(`${suitePath}/`)) return null;
  const requirement = db.prepare("SELECT * FROM item WHERE kind = 'req' AND path = ? AND deleted_at IS NULL").get(suitePath);
  if (!requirement) return null;
  const parts = path.slice(suitePath.length + 1).split('/');
  const entry = (code) => db.prepare('SELECT * FROM item WHERE root_id = ? AND code = ? AND deleted_at IS NULL').get(requirement.id, code);
  const of = (item, role) => (item ? { itemId: item.id, role, type: typeOfFile(path) } : null);
  const [top, second, third] = parts;
  if (parts.length === 1) {
    const kind = classifyFile(top);
    if (kind.req === requirement.code) {
      if (kind.type === 'plan') return of(requirement, 'plan');
      if (kind.type === 'solution') return of(requirement, 'solution');
      if (kind.type === 'hotfix') return of(requirement, 'hotfix');
      if (kind.type === 'feature') return of(entry(kind.code), 'feature');
    }
    if (top === 'review-log.md') return of(requirement, 'review-log');
    // A draft or any other document of the requirement.
    if (top.endsWith('.md')) return of(requirement, 'document');
    return null;
  }
  if (top === 'assets') return of(requirement, 'asset');
  if (top === 'decisions') return of(requirement, 'document');
  if (top === 'artifacts' && parts.length >= 2) {
    if (second === 'runtime') return of(requirement, 'evidence');
    // The layout from before feature 4G.
    if (HOTFIX_DIR.test(second)) return ofHotfixArtifacts(`HOTFIX${Number(HOTFIX_DIR.exec(second)[1])}`, parts.slice(2));
    if (isFeature(second)) return ofFeatureArtifacts(second, parts.slice(2));
  }
  // The directory of a feature: its overview, the documents of its tasks and its artifacts.
  if (isFeature(top)) {
    if (parts.length === 2) {
      const kind = classifyFile(second);
      if (kind.type === 'feature' && kind.code === top) return of(entry(top), 'feature');
      if (kind.type === 'task') return of(entry(kind.code), 'document');
      return second.endsWith('.md') ? of(entry(top), 'document') : null;
    }
    if (second === 'artifacts' && parts.length >= 3) return ofFeatureArtifacts(top, parts.slice(2));
    return null;
  }
  // `hotfix/`: the documents of the Hotfix entries and their artifacts.
  if (top === 'hotfix') {
    if (parts.length === 2) {
      const found = HOTFIX_FILE.exec(second);
      if (found) return of(entry(found[1]), 'hotfix');
      return second.endsWith('.md') ? of(requirement, 'document') : null;
    }
    if (second === 'artifacts' && parts.length >= 3 && HOTFIX_DIR_NEW.test(third)) return ofHotfixArtifacts(`HOTFIX${HOTFIX_DIR_NEW.exec(third)[1]}`, parts.slice(3));
    return null;
  }
  return null;

  /** Whether a directory is named by the code of a feature. */
  function isFeature(name) {
    return FEATURE_DIR.test(name) && kindOfCode(name) === 'ft';
  }

  /** The files in the directory of artifacts of the Hotfix entry `code`; `inside` is what stands below that directory in the path. A file named for one of its verification steps belongs to that step when the store knows the step. */
  function ofHotfixArtifacts(code, inside) {
    const prefix = HOTFIX_PREFIX.exec(inside.at(-1));
    const step = prefix && prefix[1].split('.')[0] === code ? entry(prefix[1]) : undefined;
    return of(step ?? entry(code), 'evidence');
  }

  /** The files in the directory of artifacts of the feature `code`; `inside` is what stands below that directory in the path. At its top, a file named for a task belongs to that task, the test report and the screenshots to the feature; a file in the directory of a task belongs to the task. */
  function ofFeatureArtifacts(code, inside) {
    const feature = entry(code);
    const name = inside[0];
    if (inside.length === 1) {
      const prefix = TASK_PREFIX.exec(name);
      if (prefix && entry(prefix[1])?.parent_id === feature?.id) return of(entry(prefix[1]), 'evidence');
      if (name.startsWith('test-report-')) return of(feature, 'test-report');
      if (name === 'screenshots.md') return of(feature, 'screenshots');
      return of(feature, 'evidence');
    }
    if (inside.length === 2 && TASK_DIR.test(name)) return of(entry(name), 'evidence');
    return null;
  }
  return null;
}

/**
 * Whether a directory of the suite is one the convention knows: the
 * directory itself, `assets/`, `artifacts/`, a directory of a feature or of
 * a Hotfix entry under `artifacts/`, and the directory of a task under a
 * feature. `false` for anything else — what lies under it cannot be
 * attributed and is reported as a whole.
 */
function knownDirectory(suitePath, path) {
  if (path === suitePath) return true;
  const parts = path.slice(suitePath.length + 1).split('/');
  const [top, second, third] = parts;
  const feature = (name) => FEATURE_DIR.test(name) && kindOfCode(name) === 'ft';
  // What lies under `assets/` belongs to the requirement, at any depth.
  if (top === 'assets' || top === 'decisions') return true;
  if (parts.length === 1) return top === 'artifacts' || top === 'decisions' || top === 'hotfix' || feature(top);
  // The layout from before feature 4G: the artifacts of a feature and of a Hotfix entry under `artifacts/`.
  if (top === 'artifacts' && parts.length === 2) return second === 'runtime' || feature(second) || HOTFIX_DIR.test(second);
  if (top === 'artifacts' && parts.length === 3 && feature(second)) return TASK_DIR.test(third);
  // The layout of feature 4G: the artifacts inside the directory of a feature and inside `hotfix/`.
  if (feature(top) && parts.length === 2) return second === 'artifacts';
  if (feature(top) && parts.length === 3 && second === 'artifacts') return TASK_DIR.test(third);
  if (top === 'hotfix' && parts.length === 2) return second === 'artifacts';
  if (top === 'hotfix' && parts.length === 3 && second === 'artifacts') return HOTFIX_DIR_NEW.test(third);
  return false;
}

/** Every file under a directory, as the store writes the paths, without the files and the directories whose name starts with a dot; a directory the convention does not know is reported in `unknown` and not entered. */
function filesUnder(root, dir, suitePath, out, unknown) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!knownDirectory(suitePath, stored(root, full))) unknown.push(stored(root, full));
      else filesUnder(root, full, suitePath, out, unknown);
    } else if (entry.isFile()) out.push(stored(root, full));
  }
}

/** Whether a file is the pointer that Git LFS writes in place of an object that was not downloaded. */
export function isLfsPointer(file) {
  let fd;
  try {
    if (statSync(file).size > 1024) return false;
    fd = openSync(file, 'r');
    const buffer = Buffer.alloc(200);
    const read = readSync(fd, buffer, 0, 200, 0);
    return /^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\n/.test(buffer.subarray(0, read).toString('utf8'));
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// A link in a Markdown document: an image or a link in brackets, or the definition of a reference — the destination follows the colon. What stands in angle brackets is not a link to a file of the suite: the templates write their parameters that way.
const LINK = /(?:!?\[[^\]]*\]\(|^\s*\[([^\]]+)\]:\s*)([^\s)]+)(?:\s+"[^"]*")?(?:\)|$)/gm;

/** The destinations the Markdown document `text` links to, each once: not the addresses of other sites, not the places in a document, and none inside code. */
export function linksIn(text) {
  const targets = [];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    // What is written in code is an example, not a link.
    const plain = line.replace(/`[^`]*`/g, '');
    for (const match of plain.matchAll(LINK)) {
      const target = match[2];
      // The definition of a footnote names no file.
      if (match[1] !== undefined && match[1].startsWith('^')) continue;
      // What follows the colon of a definition is a destination only when it looks like a path.
      if (match[1] !== undefined && !/[/.]/.test(target)) continue;
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target)) continue;
      targets.push(target);
    }
  }
  return [...new Set(targets)];
}

/** The file a link of a document names, as the store writes the path — `null` when it lies outside the requirement suites or names no file. */
function targetOf(root, document, target) {
  let decoded;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    decoded = target;
  }
  const withoutPlace = decoded.split('#')[0].split('?')[0];
  if (withoutPlace === '') return null;
  const resolved = posix.normalize(posix.join(posix.dirname(document), withoutPlace));
  if (resolved.startsWith('..') || posix.isAbsolute(resolved)) return null;
  const file = join(root, resolved);
  // Only a file inside `backlogs/` is linked. What is inside is told by the relative path — it does not climb out —, for the separator of the system is not the same everywhere.
  const suites = relative(join(root, '.asdm', 'workspace', 'backlogs'), file);
  if (suites.startsWith('..') || isAbsolute(suites)) return null;
  if (!existsSync(file)) return { missing: true };
  // A directory is listed where it is opened; it is no file to link.
  if (!statSync(file).isFile()) return null;
  return { path: stored(root, file) };
}

/**
 * Scans the files of a requirement suite: which files belong to which entry
 * by the convention of the directories; which directories and files no
 * convention covers; which links its Markdown documents hold and whether
 * they reach a file; and which files are Git LFS pointers.
 */
export function scanSuiteFiles(root, suitePath) {
  const dir = join(root, suitePath);
  const files = [];
  const unknown = [];
  if (existsSync(dir)) filesUnder(root, dir, suitePath, files, unknown);
  return { files, unknown };
}

/**
 * The rows of `item_file` a requirement suite calls for: one per file the
 * convention covers, and one per link in a Markdown document that reaches a
 * file of the requirement suites. What no convention covers is told apart:
 * it is attributed once a command linked it — `attach` is the way `check`
 * names —, and is unattributed otherwise. `requirement` is the item of the
 * requirement; `itemByPath` tells the entry a document belongs to.
 */
export function expectedFiles(db, root, suitePath) {
  const { files, unknown } = scanSuiteFiles(root, suitePath);
  const rows = [];
  const unattributed = [...unknown];
  const broken = [];
  const pointers = [];
  const documents = new Map();
  for (const path of files) {
    const file = join(root, path);
    if (isLfsPointer(file)) pointers.push(path);
    const convention = conventionOf(db, suitePath, path);
    if (convention) {
      rows.push({ path, source: 'convention', referrer: '', ...convention });
      if (convention.type === 'doc' || convention.type === 'report') documents.set(path, convention.itemId);
    } else unattributed.push(path);
  }
  // A file or a directory no convention covers belongs to an entry once a command linked it; the report leaves it out from then on.
  const linked = new Set(db.prepare("SELECT path FROM item_file WHERE source = 'explicit' AND deleted_at IS NULL").all().map((row) => row.path));
  // The links of the documents: the entry of the document depends on the file that is linked.
  for (const [document, itemId] of documents) {
    let text;
    try {
      text = readFileSync(join(root, document), 'utf8');
    } catch {
      continue;
    }
    for (const target of linksIn(text)) {
      const reached = targetOf(root, document, target);
      if (reached === null) continue;
      if (reached.missing) {
        broken.push({ path: document, target });
        continue;
      }
      const path = reached.path;
      // A document does not link to itself.
      if (path === document) continue;
      const convention = conventionOf(db, suitePath, path);
      rows.push({ path, source: 'link', referrer: document, itemId, role: convention?.role ?? 'evidence', type: typeOfFile(path) });
    }
  }
  return { rows, unattributed: unattributed.filter((path) => !linked.has(path)), broken, pointers };
}

/**
 * Brings the files of a requirement suite into the store: a file that
 * belongs to an entry is linked to it; one that was linked and is gone gets
 * its time of deletion, and comes back when it is there again; a link that
 * changed follows the change. The files that were linked by a command are
 * left as they are. Returns how many links were added, restored, changed
 * and marked as deleted.
 */
export function syncFiles(db, root, suitePath) {
  const { rows } = expectedFiles(db, root, suitePath);
  const existing = db.prepare("SELECT * FROM item_file WHERE (source = 'convention' AND path LIKE ?) OR (source = 'link' AND referrer LIKE ?)").all(`${suitePath}/%`, `${suitePath}/%`);
  const keyOf = (row) => `${row.source}|${row.path}|${row.referrer}`;
  const wanted = new Map(rows.map((row) => [keyOf(row), row]));
  const result = { added: 0, restored: 0, changed: 0, deleted: 0 };
  for (const row of rows) {
    const found = existing.find((other) => keyOf(other) === keyOf(row));
    if (!found) {
      insertRow(db, 'item_file', { id: newGuid(), item_id: row.itemId, path: row.path, type: row.type, role: row.role, source: row.source, referrer: row.referrer });
      result.added += 1;
    } else if (found.deleted_at !== null) {
      changeRow(db, 'item_file', found.id, { deleted_at: null, item_id: row.itemId, type: row.type, role: row.role });
      result.restored += 1;
    } else if (found.item_id !== row.itemId || found.type !== row.type || found.role !== row.role) {
      changeRow(db, 'item_file', found.id, { item_id: row.itemId, type: row.type, role: row.role });
      result.changed += 1;
    }
  }
  for (const found of existing) {
    if (found.deleted_at === null && !wanted.has(keyOf(found))) {
      changeRow(db, 'item_file', found.id, { deleted_at: nowIso() });
      result.deleted += 1;
    }
  }
  return result;
}

/** The files linked to an entry — not deleted — each path once: the roles and the sources it takes, the documents that refer to it, and the size of the file. */
export function filesOf(db, root, itemId) {
  const byPath = new Map();
  for (const row of db.prepare('SELECT * FROM item_file WHERE item_id = ? AND deleted_at IS NULL ORDER BY rowid').all(itemId)) {
    const found = byPath.get(row.path) ?? { path: row.path, roles: [], sources: [], referrers: [] };
    if (!found.roles.includes(row.role)) found.roles.push(row.role);
    if (!found.sources.includes(row.source)) found.sources.push(row.source);
    if (row.referrer !== '' && !found.referrers.includes(row.referrer)) found.referrers.push(row.referrer);
    byPath.set(row.path, found);
  }
  const files = [...byPath.values()].map((file) => {
    const full = join(root, file.path);
    return { ...file, type: typeOfFile(file.path), size: existsSync(full) ? statSync(full).size : null };
  });
  // By the code points of the path, so that the order is the same everywhere.
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The entries that hold a file through a link in one of their documents — who refers to the file. */
export function referrersOf(db, path) {
  return db.prepare("SELECT item_file.referrer, item.code FROM item_file JOIN item ON item.id = item_file.item_id WHERE item_file.path = ? AND item_file.source = 'link' AND item_file.deleted_at IS NULL ORDER BY item_file.referrer").all(path);
}

/** Links or unlinks a file to an entry by a command. `path` is relative to the root of the workspace, or absolute inside it; `role` and `type` default to what the file is. */
export function attachFile(db, root, item, path, { role, type, detach = false } = {}) {
  const stored = storePath(root, path);
  const rows = db.prepare("SELECT * FROM item_file WHERE item_id = ? AND path = ? AND source = 'explicit'").all(item.id, stored);
  if (detach) {
    for (const row of rows) if (row.deleted_at === null) changeRow(db, 'item_file', row.id, { deleted_at: nowIso() });
    return rows.filter((row) => row.deleted_at === null).length;
  }
  const kind = type ?? typeOfFile(stored);
  // Without a role of its own the file takes the one the convention gives it, else it is evidence.
  const requirement = getRow(db, 'item', item.kind === 'req' ? item.id : item.root_id);
  const part = role ?? (requirement ? conventionOf(db, requirement.path, stored)?.role : undefined) ?? 'evidence';
  const live = rows.find((row) => row.deleted_at === null);
  if (live) {
    if (live.role !== part || live.type !== kind) changeRow(db, 'item_file', live.id, { role: part, type: kind });
    return live;
  }
  const gone = rows.find((row) => row.deleted_at !== null);
  if (gone) return changeRow(db, 'item_file', gone.id, { deleted_at: null, role: part, type: kind });
  return insertRow(db, 'item_file', { id: newGuid(), item_id: item.id, path: stored, type: kind, role: part, source: 'explicit', referrer: '' });
}
