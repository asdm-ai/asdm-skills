// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that allocate a number and create documents from the templates: req create, req reserve and ft create.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatCode, mustParseCode, nextFtNo, nextLetter, nextReqNo, parseCode } from './codes.mjs';
import { classifyFile } from './docs.mjs';
import { CommandError, parseOptions, required, usage } from './options.mjs';
import { isDirectory, storePath } from './paths.mjs';
import { changeRow, insertRow, newGuid, transaction } from './schema.mjs';
import { recordEvent } from './tracking.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

/** The templates of the documents, one directory per working language. */
const TEMPLATES = new URL('../../assets/templates/', import.meta.url);

/** The text a reservation holds in the place of the document path, followed by the slug it is made for. */
export const RESERVED = 'reserved:';

/** A slug: lower-case letters, digits and single hyphens, starting and ending with a letter or a digit. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// The texts of the messages in the working languages.
const TEXT = {
  'zh-CN': {
    colon: '：',
    period: '。',
    created: '已创建',
    usedReservation: '（用上预留的编号）',
    reservedFor: '已预留给',
    alreadyReserved: '此前已预留给',
    planUpdated: 'Plan 的进度概要已随之更新。',
  },
  'en-US': {
    colon: ': ',
    period: '.',
    created: 'Created',
    usedReservation: ' (the reserved number was used)',
    reservedFor: 'is reserved for',
    alreadyReserved: 'was already reserved for',
    planUpdated: 'The progress summary of the Plan was updated with it.',
  },
};

/**
 * Renders the template `name` of a working language: every placeholder
 * `{{NAME}}` is replaced by its value; a placeholder without a value is an error.
 */
export function renderTemplate(lang, name, values) {
  const file = new URL(`${lang}/${name}.md`, TEMPLATES);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new CommandError(`there is no template ${name} for ${lang}`);
    throw error;
  }
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (placeholder, key) => {
    if (!(key in values)) throw new CommandError(`the template ${lang}/${name}.md uses ${placeholder}, for which there is no value`);
    return values[key];
  });
}

// The name of the command line in a usage message; the board passes none.
function prefix(command) {
  return command === undefined ? '' : `asdm-backlogs ${command}: `;
}

/**
 * A slug as every command and the board accept it — lower-case letters,
 * digits and single hyphens, at most 64 characters long — or a usage error;
 * `command` names the command line in the message and `field` what the value
 * is to it: `--slug` by default, or the name of a repository `repo register`
 * takes, which follows the same rule.
 */
export function checkedSlug(slug, command, field = '--slug') {
  if (!SLUG.test(slug) || slug.length > 64) {
    throw usage(`${prefix(command)}${field} must be lower-case letters, digits and single hyphens, and at most 64 characters long: ${slug}`);
  }
  return slug;
}

/** A title as every command and the board accept it — one line of at most 200 characters, without leading or trailing blanks — or a usage error. */
export function checkedTitle(title, command) {
  const value = String(title).trim();
  if (/[\r\n]/.test(value) || value.length > 200) throw usage(`${prefix(command)}--title must be one line of text of at most 200 characters`);
  return value;
}

function slugFrom(options, command) {
  return checkedSlug(required(options, 'slug', command), command);
}

function titleFrom(options, command) {
  return checkedTitle(required(options, 'title', command), command);
}

/** Today's date in the working directory's time zone, as the documents write it. */
function today() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

/** The requirement that a reservation made for a slug; `undefined` when there is none. */
export function reservationFor(db, slug) {
  return db.prepare("SELECT * FROM item WHERE kind = 'req' AND deleted_at IS NULL AND path = ?").get(`${RESERVED}${slug}`);
}

/** The requirement registered under a code; `undefined` when there is none that was not deleted. */
export function requirementByCode(db, code) {
  return db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NULL").get(code);
}

/** The slug a reservation was made for. */
export function slugOfReservation(item) {
  return item.path.slice(RESERVED.length);
}

/** Whether a requirement record is a reservation: its number is allocated and its documents are not created yet. */
export function isReservation(item) {
  return item?.kind === 'req' && typeof item.path === 'string' && item.path.startsWith(RESERVED);
}

/**
 * Creates a requirement on an open workspace: it allocates the next number
 * and creates its directory with the Solution, the Plan and the review log
 * from the templates, all in one transaction with the record of the tracking
 * store. A number that was reserved for the slug is used. Returns the code,
 * the directory, the files and whether a reservation was used; the ledger is
 * not written here.
 */
export function createRequirement(workspace, options) {
  return withWorkspaceLock(workspace.paths, () => createRequirementLocked(workspace, options), { lang: workspace.lang });
}

/** What `createRequirement` does while it holds the lock of the workspace. */
function createRequirementLocked(workspace, { slug, title }) {
  const { root, paths, db, lang } = workspace;
  return transaction(db, () => {
    const reservation = reservationFor(db, slug);
    const number = reservation ? parseCode(reservation.code).numbers[0] : nextReqNo(db);
    const code = formatCode('req', [number]);
    const dir = join(paths.backlogs, code);
    if (existsSync(dir)) throw new CommandError(`${dir} already exists`);
    const values = { REQ_CODE: code, SLUG: slug, TITLE: title, DATE: today(), LANG: lang };
    const files = [
      [`${code}-Solution-${slug}.md`, 'solution'],
      [`${code}-Plan-${slug}.md`, 'plan'],
      ['review-log.md', 'review-log'],
    ];
    mkdirSync(dir);
    try {
      for (const [file, template] of files) writeFileSync(join(dir, file), renderTemplate(lang, template, values));
      const path = storePath(root, dir);
      if (reservation) {
        changeRow(db, 'item', reservation.id, { path, seq: number, status: 'todo', doc_status: 'todo' });
      } else {
        const id = newGuid();
        insertRow(db, 'item', { id, kind: 'req', parent_id: null, root_id: id, code, path, seq: number, status: 'todo', doc_status: 'todo' });
      }
      // The requirement is created now, by the command line.
      recordEvent(db, { itemId: db.prepare('SELECT id FROM item WHERE kind = ? AND code = ? AND deleted_at IS NULL').get('req', code).id, kind: 'created', toStatus: 'todo' });
      return { code, dir, files: files.map(([file]) => file), reservation: reservation !== undefined };
    } catch (error) {
      // Nothing of a requirement stays behind when its documents could not be written.
      rmSync(dir, { recursive: true, force: true });
      throw error;
    }
  });
}

/**
 * `req create --slug <slug> --title <title>`: allocates the next number of a
 * requirement and creates its directory with the Solution, the Plan and the
 * review log from the templates, all in one transaction with the record of
 * the tracking store. A number that was reserved for the slug is used.
 */
export function reqCreate({ args, cwd, stdout }) {
  const command = 'req create';
  const options = parseOptions(args, ['slug', 'title'], command);
  const slug = slugFrom(options, command);
  const title = titleFrom(options, command);
  const workspace = openWorkspace({ cwd });
  try {
    const { root, paths, db, lang } = workspace;
    // The documents and the store are created and the ledger exported inside the lock of the workspace.
    const created = withWorkspaceLock(
      paths,
      () => {
        const made = createRequirement(workspace, { slug, title });
        writeLedger(paths, db);
        return made;
      },
      { lang },
    );
    const text = TEXT[lang];
    stdout.write(`${text.created} ${created.code}${text.colon}${storePath(root, created.dir)}${created.reservation ? text.usedReservation : ''}\n`);
    for (const file of created.files) stdout.write(`- ${file}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/**
 * `req reserve <number> <slug>`: registers a number as reserved for the
 * requirement whose slug is given. Allocating a number skips the reserved
 * ones; a requirement created with the slug takes the number reserved for it.
 */
export function reqReserve({ args, cwd, stdout }) {
  const command = 'req reserve';
  if (args.length !== 2) throw usage('req reserve takes a number and a slug: req reserve 001 alink-entry');
  const [given, slug] = args;
  const match = /^(?:REQ)?(\d{1,3})$/.exec(given);
  if (!match || Number(match[1]) < 1) throw usage(`the number of a requirement is 1 or more, written as 001 or REQ001: ${given}`);
  if (!SLUG.test(slug) || slug.length > 64) throw usage(`the slug must be lower-case letters, digits and single hyphens: ${slug}`);
  const code = formatCode('req', [Number(match[1])]);
  const workspace = openWorkspace({ cwd });
  try {
    const { db, lang } = workspace;
    // The reservation is written into the store and the ledger exported inside the lock of the workspace.
    const held = withWorkspaceLock(
      workspace.paths,
      () => {
        const outcome = transaction(db, () => {
          const holder = requirementByCode(db, code);
          if (holder) {
            if (isReservation(holder) && slugOfReservation(holder) === slug) return 'same';
            throw new CommandError(`${code} is taken by a requirement or is reserved for another slug: ${holder.path}`);
          }
          const id = newGuid();
          insertRow(db, 'item', { id, kind: 'req', parent_id: null, root_id: id, code, path: `${RESERVED}${slug}`, seq: Number(match[1]), status: 'todo', doc_status: 'todo' });
          return 'new';
        });
        writeLedger(workspace.paths, db);
        return outcome;
      },
      { lang },
    );
    const text = TEXT[lang];
    stdout.write(`${code} ${held === 'same' ? text.alreadyReserved : text.reservedFor} ${slug}${text.period}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** The largest feature number among the requirement's feature documents that the tracking store may not know yet. */
function largestFeatureNumber(dir, reqCode) {
  return readdirSync(dir)
    .map((file) => classifyFile(file))
    .filter((kind) => kind.type === 'feature' && kind.req === reqCode)
    .reduce((largest, kind) => Math.max(largest, parseCode(kind.code).numbers[0]), 0);
}

/** The feature codes of a requirement that the store holds or that lie in its directory, with the letters of the features of one number. */
function featuresKnown(db, rootId, dir, reqCode) {
  const codes = [
    ...db.prepare("SELECT code FROM item WHERE kind = 'ft' AND root_id = ? AND deleted_at IS NULL").all(rootId).map((row) => row.code),
    ...readdirSync(dir)
      .map((file) => classifyFile(file))
      .filter((kind) => kind.type === 'feature' && kind.req === reqCode)
      .map((kind) => kind.code),
  ];
  return { codes, lettersOf: (number) => new Set(codes.map((code) => parseCode(code)).filter((code) => code && code.numbers[0] === number && code.letter).map((code) => code.letter)) };
}

/**
 * Creates a feature document of a requirement on an open workspace: it
 * allocates the next feature number inside the requirement — or, with `after`,
 * a letter after the number of the feature it is inserted after — and writes
 * the document from the template, in one transaction with the record of the
 * tracking store; a feature document the store does not know yet is taken
 * into account. Returns the code and the path; the ledger is not written here.
 */
export function createFeature(workspace, options) {
  return withWorkspaceLock(workspace.paths, () => createFeatureLocked(workspace, options), { lang: workspace.lang });
}

/** What `createFeature` does while it holds the lock of the workspace. */
function createFeatureLocked(workspace, { req, slug, title, after = null }) {
  const { root, paths, db, lang } = workspace;
  return transaction(db, () => {
    const requirement = requirementByCode(db, req);
    if (!requirement) throw new CommandError(`${req} is not registered in the tracking store; run \`asdm-backlogs sync\` first`);
    if (isReservation(requirement)) throw new CommandError(`${req} is reserved for "${slugOfReservation(requirement)}" and has no documents yet; create it with: req create --slug ${slugOfReservation(requirement)} --title <title>`);
    const dir = join(root, requirement.path);
    if (!isDirectory(dir)) throw new CommandError(`the directory of ${req} is missing: ${requirement.path}`);
    let number;
    let letter;
    if (after === null) {
      number = Math.max(nextFtNo(db, requirement.id), largestFeatureNumber(dir, req) + 1);
    } else {
      // An inserted feature does not change the numbers of the features around it: it takes the next letter after the feature it follows.
      const known = featuresKnown(db, requirement.id, dir, req);
      if (!known.codes.includes(after)) throw new CommandError(`there is no feature ${after} in ${req} to insert after`);
      number = parseCode(after).numbers[0];
      letter = nextLetter(known.lettersOf(number));
    }
    const ftCode = formatCode('ft', [number], { letter });
    const file = `${req}-${ftCode}-${slug}.md`;
    const path = join(dir, file);
    if (existsSync(path)) throw new CommandError(`${path} already exists`);
    // The number of the feature without padding, with the letter of an inserted feature.
    const values = { REQ_CODE: req, FT_CODE: ftCode, FT_NO: `${number}${letter ?? ''}`, SLUG: slug, TITLE: title, DATE: today(), LANG: lang };
    writeFileSync(path, renderTemplate(lang, 'feature', values));
    insertRow(db, 'item', { id: newGuid(), kind: 'ft', parent_id: requirement.id, root_id: requirement.id, code: ftCode, path: storePath(root, path), seq: number, status: 'todo', doc_status: 'todo' });
    return { code: ftCode, path };
  });
}

/**
 * `ft create --req REQnnn --slug <slug> --title <title> [--after FTnn]`:
 * allocates the next feature number inside the requirement — or, with
 * `--after`, the next letter after the feature it is inserted after
 * (`FT04A` follows `FT04`) — and creates its feature document from the
 * template, in one transaction with the record of the tracking store. A
 * feature document that is not registered yet is taken into account.
 */
export async function ftCreate({ args, cwd, stdout }) {
  const command = 'ft create';
  const options = parseOptions(args, ['req', 'slug', 'title', 'after'], command);
  const code = mustParseCode(required(options, 'req', command));
  if (code.kind !== 'req') throw usage('--req takes the code of a requirement, for example REQ001');
  const reqCode = formatCode('req', code.numbers);
  let after = null;
  if (options.after !== undefined) {
    const feature = mustParseCode(options.after.trim());
    if (feature.kind !== 'ft') throw usage('--after takes the code of a feature, for example FT04');
    after = formatCode('ft', feature.numbers, { letter: feature.letter });
  }
  const slug = slugFrom(options, command);
  const title = titleFrom(options, command);
  // The run of sync that follows registers the new document, places its rows in the progress summary of the Plan — an inserted feature between the one it follows and the next one — and exports the ledger. It is loaded here so that the two modules do not depend on each other at load time, and before the lock of the workspace is taken: nothing awaits inside a locked section.
  const { hasProblems, problemLines, syncWorkspace } = await import('./cli-sync.mjs');
  const workspace = openWorkspace({ cwd });
  try {
    const { root, paths, db, lang } = workspace;
    // The document and its record are created, and the sync that follows runs, inside the lock of the workspace.
    const { created, report } = withWorkspaceLock(
      paths,
      () => {
        const made = createFeature(workspace, { req: reqCode, slug, title, after });
        return { created: made, report: syncWorkspace(workspace) };
      },
      { lang },
    );
    const text = TEXT[lang];
    stdout.write([`${text.created} ${created.code}${text.colon}${storePath(root, created.path)}`, text.planUpdated, ...problemLines(report, lang)].join('\n') + '\n');
    return hasProblems(report) ? 1 : 0;
  } finally {
    workspace.close();
  }
}
