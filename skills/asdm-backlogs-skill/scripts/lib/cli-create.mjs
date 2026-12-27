// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands that allocate a number and create documents from the templates on the layout of feature 4G: req create, req reserve, ft create, task create and hotfix create.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { kindOfCode, nextLetter, parseCode } from './codes.mjs';
import { CommandError, parseOptions, required, usage } from './options.mjs';
import { storePath } from './paths.mjs';
import { deleteRow, getRow, insertRow, listRows, transaction } from './schema.mjs';
import { checkedHours, parseArguments, recordEvent, resolveEntry } from './tracking.mjs';
import { syncWorkspace } from './cli-sync.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';


/** The templates of the documents, one directory per working language. */
const TEMPLATES = new URL('../../assets/templates/', import.meta.url);

/** The text a reservation holds in the place of the document path, followed by the slug it is made for. */
export const RESERVED = 'reserved:';

/** A slug: lower-case letters, digits and single hyphens, starting and ending with a letter or a digit. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// The texts of the messages in the working languages.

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


/** Whether an entry of the index is a reservation: its record names no documents. */
export function isReservation(item) {
  return typeof item?.path === 'string' && item.path.startsWith(RESERVED);
}

/** The requirement a code names in the index; `undefined` when the index holds none. */
export function requirementByCode(db, code) {
  return db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ?").get(code);
}

/** The slug a reservation of the index was made for. */
export function slugOfReservation(item) {
  return String(item.path).slice(RESERVED.length);
}

/** The number reserved for a slug, as the table of the reserved numbers states it; `undefined` when there is none. */
function reservationFor(db, slug) {
  const row = db.prepare('SELECT req_code FROM reservation WHERE slug = ?').get(slug);
  return row === undefined ? undefined : parseCode(row.req_code).numbers[0];
}

/**
 * The numbers a kind of entry took in a requirement — a requirement alone
 * for `req`: what the index states, what the events of the history state
 * was created or deleted, and what the table of the reserved numbers keeps.
 * A number in the index or in the history was allocated and is not handed
 * out twice; a reserved one is kept for what is to come and is passed over.
 */
function numbersTaken(db, kind, { reqCode, feature = null }) {
  const [level, position] = { req: ['req', 0], ft: ['ft', 0], hotfix: ['hotfix', 0], task: ['task', 1] }[kind];
  // A feature is told by its number and, for one that was inserted, by its letter: `FT04J` is not `FT04`.
  const featureCode = feature === null ? null : parseCode(feature);
  const of = (row) => {
    if (kindOfCode(row.code) !== level) return null;
    const parsed = parseCode(row.code);
    // A task is counted in its feature alone.
    if (kind === 'task' && (parsed.numbers[0] !== featureCode.numbers[0] || (parsed.letter ?? '') !== (featureCode.letter ?? ''))) return null;
    return parsed.numbers[position];
  };
  const items = kind === 'req' ? db.prepare("SELECT code FROM item WHERE kind = 'req'").all() : db.prepare('SELECT code FROM item WHERE kind = ? AND req_code = ?').all(level, reqCode);
  const events = kind === 'req' ? db.prepare("SELECT code FROM event WHERE kind IN ('created', 'deleted')").all() : db.prepare("SELECT code FROM event WHERE req_code = ? AND kind IN ('created', 'deleted')").all(reqCode);
  const reserved = kind === 'req' ? db.prepare('SELECT req_code AS code FROM reservation').all() : [];
  return new Set([...items, ...events, ...reserved].map(of).filter((number) => number !== null));
}

/** The next free number of a kind of entry: the smallest positive number that was not allocated and is not reserved. */
export function nextNumber(db, kind, scope) {
  const taken = numbersTaken(db, kind, scope);
  let number = 1;
  while (taken.has(number)) number += 1;
  return number;
}

/** The next number of a task in a feature; a task inserted after another one takes that task's number with the next letter after it. */
function nextTaskNo(db, reqCode, ftCode, after = null) {
  if (after === null) return { number: nextNumber(db, 'task', { reqCode, feature: ftCode }), letter: undefined };
  const given = parseCode(after);
  const letters = db.prepare("SELECT code FROM item WHERE kind = 'task' AND req_code = ? AND code LIKE ?").all(reqCode, `TASK${given.numbers[0]}.${given.numbers[1]}%`).map((row) => row.code);
  return { number: given.numbers[1], letter: nextLetter(letters.map((code) => /\.(\d+)([A-Z]?)$/.exec(code)?.[2]).filter((letter) => letter !== undefined && letter !== '')) };
}

/** The name of the person who owns the workspace — the entries a command makes name them as their owner — as the settings state it; `null` when they do not. */
export function ownerOf(workspace) {
  const owner = workspace.settings.owner;
  return typeof owner === 'string' && owner.trim() !== '' ? owner.trim() : null;
}

/** The two estimates as a command states them: numbers of hours of 0 or more, 0 when the command names none. */
function estimatesOf(options, command) {
  const hours = (value, what) => (value === undefined ? 0 : checkedHours(value, what));
  const text = { 'zh-CN': { agent: 'agent 工时的预估', human: '人工时的预估' }, 'en-US': { agent: 'the estimate of the agent hours', human: 'the estimate of the human hours' } };
  return { agent: hours(options.agent, text[command.lang]?.agent ?? 'the estimate of the agent hours'), human: hours(options.human, text[command.lang]?.human ?? 'the estimate of the human hours') };
}

/** The common values of the templates of a workspace. */
function valuesOf(workspace, extra) {
  return { DATE: today(), LANG: workspace.lang, OWNER: ownerOf(workspace) ?? 'TODO', ...extra };
}

/** Runs a command that creates something inside the lock of the workspace, keeps the workspace in step and writes the ledger. */
function created(workspace, fn) {
  return withWorkspaceLock(workspace.paths, () => {
    const result = transaction(workspace.db, fn);
    syncWorkspace(workspace);
    writeLedger(workspace.paths, workspace.db);
    return result;
  }, { lang: workspace.lang });
}

/**
 * Creates a requirement on an open workspace: it allocates the next number
 * and creates its directory with the Plan, the Solution and the review log
 * from the templates, each with its frontmatter. A number that was reserved
 * for the slug is used. Returns the code, the directory and the files.
 */
export function createRequirement(workspace, options) {
  const { slug, title } = options;
  const lang = workspace.lang;
  const estimates = estimatesOf({ ...options, lang }, `req create`);
  return created(workspace, () => {
    const { paths, db, root } = workspace;
    const reserved = reservationFor(db, slug);
    const number = reserved ?? nextNumber(db, 'req', {});
    const code = `REQ${String(number).padStart(3, '0')}`;
    const dir = join(paths.backlogs, code);
    if (existsSync(dir)) throw new CommandError(`${dir} already exists`);
    const values = valuesOf(workspace, { REQ_CODE: code, SLUG: slug, TITLE: title, AGENT_HOURS: estimates.agent, HUMAN_HOURS: estimates.human });
    const files = [
      [`${code}-Plan-${slug}.md`, 'plan'],
      [`${code}-Solution-${slug}.md`, 'solution'],
      ['review-log.md', 'review-log'],
    ];
    mkdirSync(dir);
    try {
      for (const [file, template] of files) writeFileSync(join(dir, file), renderTemplate(lang, template, values));
      if (reserved !== undefined) deleteRow(db, 'reservation', `REQ${String(number).padStart(3, '0')}`);
      // The requirement is created now, by the command line; the index takes it when it is built again.
      recordEvent(db, { entry: { reqCode: code, code }, kind: 'created', toStatus: 'todo', actor: 'agent', source: 'cli', reason: reserved !== undefined ? 'the reserved number was used' : null });
      return { code, dir, files: files.map(([file]) => file), reservation: reserved !== undefined };
    } catch (error) {
      rmSync(dir, { recursive: true, force: true });
      throw error;
    }
  });
}

/** `req create --slug <slug> --title <title> [--agent <hours>] [--human <hours>]`: allocates the next number of a requirement and creates its directory with the Plan, the Solution and the review log. */
export function reqCreate({ args = [], cwd, stdout }) {
  const options = parseOptions(args, ['slug', 'title', 'agent', 'human'], 'req create');
  const slug = slugFrom(options, 'req create');
  const title = titleFrom(options, 'req create');
  const workspace = openWorkspace({ cwd });
  try {
    const made = createRequirement(workspace, { slug, title, agent: options.agent, human: options.human });
    const text = TEXT[workspace.lang];
    stdout.write(`${text.created} ${made.code}${text.colon}${storePath(workspace.root, made.dir)}${made.reservation ? text.usedReservation : ''}\n`);
    for (const file of made.files) stdout.write(`- ${file}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `req reserve <number> <slug>`: keeps a requirement number for a requirement that is to come. */
export function reqReserve({ args = [], cwd, stdout }) {
  const { words } = parseArguments(args, { count: 2, command: 'req reserve' });
  const slug = checkedSlug(words[1], 'req reserve');
  const number = Number(words[0]);
  if (!Number.isInteger(number) || number < 1 || number > 999) throw usage('asdm-backlogs req reserve: the number is a whole number from 1 to 999');
  const code = `REQ${String(number).padStart(3, '0')}`;
  const workspace = openWorkspace({ cwd });
  const text = TEXT[workspace.lang];
  try {
    return withWorkspaceLock(workspace.paths, () => {
      const { db } = workspace;
      if (getRow(db, 'reservation', code) !== undefined) throw new CommandError(text.alreadyReserved(code, slugOfReservation({ path: `${RESERVED}${getRow(db, 'reservation', code).slug}` })));
      if (requirementByCode(db, code) !== undefined) throw new CommandError(`${code} is a requirement of the workspace already`);
      insertRow(db, 'reservation', { req_code: code, slug });
      writeLedger(workspace.paths, db);
      stdout.write(`${text.reservedFor} ${code}${text.colon}${slug}\n`);
      return 0;
    }, { lang: workspace.lang });
  } finally {
    workspace.close();
  }
}

/**
 * Creates the overview of a feature in the directory of the feature — named
 * by its code — with its frontmatter; the feature follows the one named
 * with `after` when one is named, taking the next letter.
 */
export function createFeature(workspace, { req, slug, title, after = null, agent, human }) {
  const lang = workspace.lang;
  const estimates = estimatesOf({ agent, human, lang }, 'ft create');
  return created(workspace, () => {
    const { paths, db, root } = workspace;
    const requirement = resolveEntry(db, req);
    const number = after === null ? nextNumber(db, 'ft', { reqCode: req }) : parseCode(after).numbers[0];
    const letter = after === null ? '' : nextLetter(db.prepare("SELECT code FROM item WHERE kind = 'ft' AND req_code = ? AND code LIKE ?").all(req, `FT${String(number).padStart(2, '0')}%`).map((row) => /\.?\d+([A-Z]?)$/.exec(row.code)?.[1] ?? '').filter((found) => found !== ''));
    const code = `FT${String(number).padStart(2, '0')}${letter}`;
    const dir = join(paths.backlogs, req, code);
    if (existsSync(dir)) throw new CommandError(`${dir} already exists`);
    const values = valuesOf(workspace, { REQ_CODE: req, FT_NO: String(number), FT_CODE: code, TITLE: title, AGENT_HOURS: estimates.agent, HUMAN_HOURS: estimates.human, ASSIGNEE: 'agent' });
    mkdirSync(dir, { recursive: true });
    const file = `${req}-${code}-${slug}.md`;
    writeFileSync(join(dir, file), renderTemplate(lang, 'feature', values));
    recordEvent(db, { entry: { reqCode: req, code }, kind: 'created', toStatus: 'todo', actor: 'agent', source: 'cli' });
    return { code, dir, files: [file] };
  });
}

/** `ft create --req REQnnn --slug <slug> --title <title> [--after FTnn] [--agent <hours>] [--human <hours>]`: allocates the next feature number of a requirement — or the next letter after a feature — and creates its overview. */
export function ftCreate({ args = [], cwd, stdout }) {
  const options = parseOptions(args, ['req', 'slug', 'title', 'after', 'agent', 'human'], 'ft create');
  const req = required(options, 'req', 'ft create');
  const slug = slugFrom(options, 'ft create');
  const title = titleFrom(options, 'ft create');
  const workspace = openWorkspace({ cwd });
  try {
    const made = createFeature(workspace, { req, slug, title, after: options.after ?? null, agent: options.agent, human: options.human });
    const text = TEXT[workspace.lang];
    stdout.write(`${text.created} ${made.code}${text.colon}${storePath(workspace.root, join(made.dir, made.files[0]))}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/**
 * Creates the document of a task in the directory of its feature with its
 * frontmatter; a task inserted after another one takes the next letter
 * after that task's number, and so do its steps.
 */
export function createTask(workspace, { feature, slug, title, after = null, assignee = 'agent', agent, human, req }) {
  const lang = workspace.lang;
  const estimates = estimatesOf({ agent, human, lang }, 'task create');
  return created(workspace, () => {
    const { paths, db, root } = workspace;
    const parent = resolveEntry(db, feature, { req });
    const reqCode = parent.req_code;
    if (after !== null && resolveEntry(db, after, { req: reqCode }) === undefined) throw new CommandError(`${after} is not in the index of the tracking store; run \`asdm-backlogs sync\` first`);
    const next = nextTaskNo(db, reqCode, feature, after);
    // The code of a task names its feature with its number and, for a feature that was inserted, its letter — `TASK4J.1` belongs to `FT04J` —, and so does the prefix of the steps the template lays out.
    const featureNo = `${parseCode(feature).numbers[0]}${parseCode(feature).letter ?? ''}`;
    const code = `TASK${featureNo}.${next.number}${next.letter ?? ''}`;
    const dir = join(paths.backlogs, reqCode, feature);
    const file = `${code}-${slug}.md`;
    if (existsSync(join(dir, file))) throw new CommandError(`${join(dir, file)} already exists`);
    const values = valuesOf(workspace, { REQ_CODE: reqCode, FT_CODE: feature, TASK_CODE: code, STEP_PREFIX: `${featureNo}.${next.number}${next.letter ?? ''}`, TITLE: title, AGENT_HOURS: estimates.agent, HUMAN_HOURS: estimates.human, ASSIGNEE: assignee });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, file), renderTemplate(lang, 'task', values));
    recordEvent(db, { entry: { reqCode: reqCode, code }, kind: 'created', toStatus: 'todo', actor: 'agent', source: 'cli' });
    return { code, dir, files: [file] };
  });
}

/** `task create --feature <code> --slug <slug> --title <title> [--after <task>] [--assignee <agent|user|both>] [--agent <hours>] [--human <hours>]`: creates the document of a task of a feature. */
export function taskCreate({ args = [], cwd, stdout }) {
  const options = parseOptions(args, ['feature', 'slug', 'title', 'after', 'assignee', 'agent', 'human', 'req'], 'task create');
  const feature = required(options, 'feature', 'task create');
  const slug = slugFrom(options, 'task create');
  const title = titleFrom(options, 'task create');
  const assignee = options.assignee ?? 'agent';
  if (!['agent', 'user', 'both'].includes(assignee)) throw usage('asdm-backlogs task create: --assignee is agent, user or both');
  const workspace = openWorkspace({ cwd });
  try {
    const made = createTask(workspace, { feature, slug, title, after: options.after ?? null, assignee, agent: options.agent, human: options.human, req: options.req });
    const text = TEXT[workspace.lang];
    stdout.write(`${text.created} ${made.code}${text.colon}${storePath(workspace.root, join(made.dir, made.files[0]))}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

// The texts of the commands in the working languages.
const TEXT = {
  'zh-CN': {
    colon: '：',
    created: '已创建',
    usedReservation: '（使用了预留的编号）',
    reservedFor: '已预留给',
    alreadyReserved: (code, slug) => `${code} was already reserved for ${slug}`,
  },
  'en-US': {
    colon: ': ',
    created: 'Created',
    usedReservation: ' (the reserved number was used)',
    reservedFor: 'is reserved for',
    alreadyReserved: (code, slug) => `${code} was already reserved for ${slug}`,
  },
};
