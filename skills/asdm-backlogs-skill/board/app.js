// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The page of the board of ASDM backlogs. It talks to the local service of the personal mode through the interface under `/api` — the service listens on this machine only and asks for no access token —; the team version serves this page with an interface of the same shape. The plan page, the list page of a requirement and the page of an entry of a requirement have routes of their own — `/`, `/requirements/<code>` and `/requirements/<code>/<entry>` — so that a refresh stays on the page. The service tells the page of a change of the workspace through the channel `GET /api/events`, and the page then reads the workspace anew. Nothing here is built: the service hands out the files of this directory as they are. The texts of the page lie in a file per language under `locales/`; the page shows the language this browser remembers, else the working language of the workspace, else Chinese.

import { renderMarkdown } from './markdown.js';
import { createActivity, filtersQuery, readFilters } from './activity.js';

// How the page reaches its interface; a service that serves the page under other values states them in `window.ASDM_BOARD_CONFIG` before this script loads.
const CONFIG = {
  api: '/api',
  autoScrollKey: 'asdm-backlogs.board.autoScroll',
  // The widths the user gave the panes at the left — the tree of the reading view and the list of the plans — by dragging their dividers.
  paneWidthKeys: { tree: 'asdm-backlogs.board.treeWidth', plan: 'asdm-backlogs.board.planWidth' },
  // The plan the page opened last on this browser, whether the list of the plans is folded away, and the statuses of the requirements the list of a plan leaves out.
  planKey: 'asdm-backlogs.board.plan',
  planFoldKey: 'asdm-backlogs.board.planPaneFolded',
  planFilterKey: 'asdm-backlogs.board.planFilter',
  // The statuses of the entries and the states of the review the list of a requirement leaves out.
  treeFilterKey: 'asdm-backlogs.board.treeFilter',
  reviewFilterKey: 'asdm-backlogs.board.reviewFilter',
  // The language the user chose for the board on this browser, and where the texts of the page lie: a file per language and the list of the languages, served with the page.
  langKey: 'asdm-backlogs.board.lang',
  locales: '/locales',
  // Where the links at the top right of the page lead: the site of asdm.ai, the organization on GitHub, and the way to report back.
  links: { site: 'https://asdm.ai', github: 'https://github.com/asdm-ai', feedback: 'https://github.com/asdm-ai/asdm-skills/issues/new/choose' },
  ...window.ASDM_BOARD_CONFIG,
};

// The language the page shows when neither the browser nor the workspace names one that is offered.
const DEFAULT_LANG = 'zh-CN';

// The texts that were read: the list of the languages — each its code and its name in its own words — and, by language, its table of texts. A language is added by adding its file under `locales/` and one entry to the list; the code does not change.
const texts = { list: [], tables: new Map() };

const state = {
  // The language of the page — by the order of `chooseLang` — and the working language of the workspace, which comes with the settings.
  lang: null,
  workspaceLang: null,
  tree: null,
  backlogs: [],
  // The workspace as a whole: its name, its description and the directory the skill was initialized in.
  workspace: null,
  // The version of the skill the service runs, for the foot of the page.
  version: null,
  // The plan selected in the list of the plans, by its identifier; `null` for the requirements that are not scheduled. The page opens with the plan its address names, else the one it opened last on this browser — see `showRoute`.
  plan: null,
  // Whether the list of the plans is folded away to the left, as the user left it on this browser.
  planPaneFolded: readStoredFlag(CONFIG.planFoldKey, false),
  // The form of a plan that is open in the list of the plans: `null` when none is; otherwise the plan it changes, or `null` in `id` for a plan that is made.
  planForm: null,
  // The plan whose removal waits for a second look.
  confirmRemove: null,
  // The groups of the list of plans that are folded; the completed plans are folded when the page opens.
  planFold: new Set(['closed']),
  // Whether the form that changes the workspace is open.
  workspaceForm: false,
  view: 'plan',
  selected: null,
  form: null,
  // The sessions of the activity center as the service states them — in three groups, with what needs a person —, the entries that are in progress from outside the board, and whether the agent command line is there; `null` before they were read.
  sessions: null,
  outside: null,
  agent: null,
  // The filters of the activity page: the day of the history, the status, the action and the requirement chosen, whether only what needs a person is shown, the search, and the session whose detail is open. The address of the page names them, so that a refresh or another tab shows the same.
  activity: { date: null, status: 'all', action: 'all', req: 'all', attention: false, search: '', session: null },
  // The statuses of the requirements the list of a plan leaves out, and the statuses of the entries at the top of the tree of a requirement that the list of the requirement leaves out, as the user chose on this browser; the ones that are done are left out until the user asks for them.
  planHidden: readStoredList(CONFIG.planFilterKey, ['done']),
  treeHidden: readStoredList(CONFIG.treeFilterKey, ['done']),
  // The states of the review the list of a requirement leaves out, as the user chose on this browser; none by default.
  reviewHidden: readStoredList(CONFIG.reviewFilterKey, []),
  // The entries under which what the filters of their list left out is shown all the same, by their code — by the way "show" of the line that states how many were left out (Plan decision 114); kept while the page stands, until the filters change.
  revealed: new Set(),
  // Whether the list of the statuses to show hangs open below its button of the toolbar of a plan, and whether the lists of the statuses and of the states of the review hang open below their buttons of the toolbar of a requirement.
  filterOpen: false,
  treeFilterOpen: false,
  reviewFilterOpen: false,
  // Whether the list of the ways of folding hangs open below its button of the toolbar of a plan.
  foldOpen: false,
  // The entry whose menu of actions stands open at the right end of its row, by its code; `null` when none does.
  rowMenu: null,
  // How many batches of the list of the plan are drawn; the rest follows as the user scrolls (Plan decision 116).
  batches: 1,
  // The entries the user picked in the tree lists, by their code — with Ctrl+click on a row away from its link, or with the box of the row (Plan decision 90); kept while the page stands, not beyond.
  picked: new Set(),
  // The entries under an entry come from the service as the entry is opened (Plan decision 116): the entries asked for in the drawing that goes on, by the requirement they belong to; the entries that were asked for and not answered yet; the reason the entries under an entry could not be read, by entry; the paths of entries that were asked for already; whether a drawing waits for the end of a drag.
  children: { wanted: new Map(), loading: new Set(), failed: new Map(), asked: new Set(), pendingRender: false },
  // How the page is put after it is drawn: `top` puts it at its top when the view opens, `keep` leaves it where the user put it, `auto` — after every drawing — leaves it where it stood.
  scrollMode: 'auto',
  programmaticScroll: 0,
  programmaticTimer: undefined,
  // What the user chose for a node that can be folded: `true` to show its children, `false` to fold them away.
  overrides: new Map(),
  // How nodes without a choice are folded: `all` folds every node — the way the page of a requirement opens —, `done` folds the nodes that are done, `none` shows every node.
  foldMode: 'all',
  // The document shown at the right of the tree of the entries: its path, the entry it was opened for, the line to show first, and its text once it was read.
  doc: null,
  // The room the document took when the view was drawn last: a document whose text is still on its way takes as much, so that the page does not jump.
  docRoom: 0,
  // Whether the bar of the requirement is shown at the moment: it keeps its state when the page is drawn again.
  compactShown: false,
  // The properties of the entries whose documents were opened in the reading view, by code, as the service states them; read again when the workspace changes.
  properties: new Map(),
  // The entry whose page is open — a feature, a task or a Hotfix entry — by its code; `null` on the list page of a requirement and on the plan page.
  page: null,
  objectUrls: [],
  // How far the tree of the entries was scrolled when the page was drawn last.
  treeScroll: 0,
  // Whether the outline of the document is folded away to the right: it is shown when a document opens. How far it was scrolled when the page was drawn last, and the heading the page stood at then — the outline is scrolled to a heading only when the page comes to another one.
  outlineFolded: false,
  outlineScroll: 0,
  outlineAt: undefined,
  // The channel through which the service tells of a change of the workspace: `off` before it opens, `connecting`, `on`, `lost` while it is opened again, or `refused` when the service refused the call.
  live: { status: 'off', controller: null, delay: 0, timer: undefined, seen: 0 },
  // A change that was told while the page could not be drawn again — the user works in a form or drags a card — and waits; `refreshing` while the workspace is being read anew.
  stale: false,
  refreshing: false,
  // How many writes of the page are under way; the page is not drawn again for a change while one is.
  writing: 0,
  // What the page showed when it was drawn last, as against what the workspace holds now.
  drawn: null,
  // The entries whose linked files are shown under their line, and the entries whose chain of upstream entries is shown.
  filesOpen: new Set(),
  waitOpen: new Set(),
  // Whether the list of the entries that can be started now hangs open below the button of the toolbar, and the entries of that list the user ticked to start them together.
  nextOpen: false,
  nextSelected: new Set(),
  // The handover that was copied last — its entry and its text — shown on the page to be checked; `null` when none was.
  handover: null,
  // The widths of the panes at the left — the tree of the reading view and the list of the plans —, in pixels: the one the user gave each by dragging, else the width it starts with; read when the page starts.
  paneWidths: { tree: null, plan: null },
  // The file browser: whether it stands at the left of the document, the directories it shows open, and what the directories hold once it was read.
  browser: false,
  browserOpen: new Set(),
  browserCache: new Map(),
  browserLoading: new Set(),
  // The image that is enlarged over the page, with its address, and the images of its directory.
  zoom: null,
  zoomImages: null,
};

const main = document.getElementById('main');
const find = (selector) => document.querySelector(selector);

/** The value a table of texts holds for a key — `planStatuses.planning` names an entry of a nested table —, or `undefined` when it holds none. */
function lookup(table, key) {
  return key.split('.').reduce((value, part) => (value !== null && typeof value === 'object' ? value[part] : undefined), table);
}

/** A text with its placeholders — `{name}` — filled from `args` by name; a placeholder that was given no argument stays as it is, and an argument the text does not use changes nothing. */
function fill(text, args = {}) {
  return text.replace(/\{(\w+)\}/g, (placeholder, name) => (name in args ? String(args[name]) : placeholder));
}

/**
 * A text of the page in the language `lang` out of the tables that were
 * read: the one that language holds, else the one another language holds,
 * else the key — the page never shows a blank for a text a language lacks.
 * A text with parameters takes them by name; a nested table — the words of
 * the statuses — is returned as it is.
 */
function message(tables, lang, key, args) {
  for (const code of [lang, ...tables.keys()]) {
    const value = lookup(tables.get(code), key);
    if (typeof value === 'string') return fill(value, args);
    if (value !== undefined) return value;
  }
  return key;
}

/** A text of the page in its language; see `message`. */
const t = (key, args) => message(texts.tables, state.lang, key, args);

/** The language the user chose for the board on this browser, as the browser remembers it; `null` when none was chosen or the browser keeps nothing. */
function rememberedLang() {
  try {
    return localStorage.getItem(CONFIG.langKey);
  } catch {
    return null;
  }
}

/** Keeps the language the user chose for the board on this browser; the choice goes with the data of this site, and the page then returns to its default. */
function storeLang(code) {
  try {
    localStorage.setItem(CONFIG.langKey, code);
  } catch {
    // A browser that keeps nothing for the page shows the language until it is reloaded.
  }
}

/** The language of the page: the one this browser remembers when it is offered, else the working language of the workspace when it is offered, else Chinese. */
function chooseLang({ remembered, working, offered }) {
  for (const code of [remembered, working, DEFAULT_LANG]) if (offered.includes(code)) return code;
  return offered[0];
}

/** A file of the texts of the page — under `locales/`, served with the page itself — as an object. */
async function readLocale(name) {
  const response = await fetch(`${CONFIG.locales}/${name}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** Reads the list of the languages and the texts of a language when they were not read yet; what was read stays in the page. */
async function readTexts(code) {
  if (texts.list.length === 0) texts.list = await readLocale('languages.json');
  if (!texts.tables.has(code)) texts.tables.set(code, await readLocale(`${code}.json`));
}

/** The language the page is to show now, by the order of `chooseLang`. */
const languageNow = () => chooseLang({ remembered: rememberedLang(), working: state.workspaceLang, offered: texts.list.map(({ code }) => code) });

/**
 * Reads the texts of the language the page is to show and makes it the
 * language of the page. Returns whether the language changed or its texts
 * were not read before — which is when a page that was drawn is to be drawn
 * again.
 */
async function loadTexts() {
  // The list of the languages comes first: the page chooses among the languages it offers.
  if (texts.list.length === 0) texts.list = await readLocale('languages.json');
  const code = languageNow();
  const changed = code !== state.lang || !texts.tables.has(code);
  await readTexts(code);
  state.lang = code;
  document.documentElement.lang = code;
  return changed;
}

/**
 * Shows the page in another language and keeps the choice on this browser.
 * The page is drawn again where it stands — it is not loaded anew, so its
 * address and the place it was read at stay. When the texts of that language
 * cannot be read, the page says so and stays as it is.
 */
async function switchLang(code) {
  if (code === state.lang) return;
  try {
    await readTexts(code);
  } catch (error) {
    toast(t('loadFailed', { message: error.message }), { failure: true });
    return;
  }
  storeLang(code);
  state.lang = code;
  document.documentElement.lang = code;
  state.scrollMode = 'keep';
  render();
}
/** An element with its attributes and its children; a child that is not a node becomes a text node, and `null`, `undefined` and `false` are left out. */
function h(tag, attrs, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'class') element.className = value;
    else if (name === 'text') element.textContent = value;
    else if (name.startsWith('on') && typeof value === 'function') element.addEventListener(name.slice(2).toLowerCase(), value);
    else if (value === true) element.setAttribute(name, '');
    else element.setAttribute(name, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
}

/** A call of the interface; the answer as an object, or an error that carries the message of the service. */
async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${CONFIG.api}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data;
}

/** Reads the settings — with the workspace and whether the agent command line is there —, the tree of the entries, the plans, the sessions of the activity center — those that ended on the day of the history — and the entries in progress from outside the board anew. */
async function load() {
  const day = state.activity.date === null ? '' : `?date=${encodeURIComponent(state.activity.date)}`;
  // What changed in the workspace may have changed the properties of an entry: they are read again when a document is opened.
  state.properties.clear();
  // Every call tells the loading panel when it is done, so that the user sees what the page waits for.
  const read = async (step, path) => {
    try {
      return await api(path);
    } finally {
      loadingStep(step, 'done');
    }
  };
  const [settings, tree, backlogs, sessions, outside] = await Promise.all([read('settings', '/settings'), read('tree', '/tree'), read('backlogs', '/backlogs'), read('sessions', `/sessions${day}`), read('outside', '/outside')]);
  await keepChildren(state.tree, tree);
  state.workspaceLang = settings.lang ?? null;
  state.workspace = settings.workspace;
  state.version = settings.version ?? null;
  state.agent = settings.agent ?? null;
  state.tree = tree;
  state.backlogs = backlogs.backlogs;
  state.sessions = sessions;
  state.outside = outside;
}

/**
 * The entries read under an entry stay read when the workspace is read anew
 * (Plan decision 116): the tree the service gives holds the requirements,
 * their features and Hotfix entries alone, so what was read under an entry
 * of the tree that was is asked for again for the tree that comes — one call
 * per requirement — and put under the entries of the new tree, the tasks
 * under the features before the steps under the tasks that came with them.
 * When a call fails, what was read before stands under the entries of the
 * new tree as it was, until the next reading of the workspace.
 */
async function keepChildren(before, after) {
  if (!before || !after) return;
  const read = new Map();
  const note = (requirement, entry, key) => {
    const group = read.get(requirement) ?? new Map();
    group.set(entry.code, [key, entry[key]]);
    read.set(requirement, group);
  };
  for (const requirement of before.requirements ?? []) {
    for (const feature of requirement.features ?? []) {
      if (feature.tasks !== undefined) note(requirement.code, feature, 'tasks');
      for (const task of feature.tasks ?? []) if (task.steps !== undefined) note(requirement.code, task, 'steps');
    }
    for (const hotfix of requirement.hotfixes ?? []) if (hotfix.steps !== undefined) note(requirement.code, hotfix, 'steps');
  }
  for (const [requirement, group] of read) {
    let answer = null;
    try {
      answer = (await api(`/tree/children?req=${encodeURIComponent(requirement)}&parents=${[...group.keys()].map(encodeURIComponent).join(',')}`)).children ?? {};
    } catch {
      answer = null;
    }
    const put = (code) => {
      const parent = entryUnder(code, requirement, after);
      if (parent === undefined) return;
      const [key, was] = group.get(code);
      parent[key] = answer !== null && answer[code] !== undefined ? answer[code] : was;
    };
    for (const code of group.keys()) if (group.get(code)[0] === 'tasks') put(code);
    for (const code of group.keys()) if (group.get(code)[0] === 'steps') put(code);
  }
  indexedTree = null;
}

// ---- The loading panel: what the page does while it waits for its workspace

/**
 * The steps the page goes through before it is drawn, in the order the panel
 * names them, and how much of the bar each one takes: reading the tree of the
 * entries is what the page waits for — it is the one call that takes time —;
 * the other calls of the interface and the drawing take little. The calls of
 * the interface are made together, and each one tells the panel when it is done.
 */
const LOADING_STEPS = [['settings', 5], ['tree', 60], ['backlogs', 5], ['sessions', 5], ['outside', 5], ['texts', 5], ['draw', 15]];

/** The steps the panel knows to be done, by name. */
const loadingDone = new Set();

/**
 * Shows the loading panel in place of the page: its title, a spinner, a line
 * that names the step that goes on, and a bar that fills as the steps are
 * done. The panel speaks the language of the page, so the texts are read
 * before it is shown.
 */
function drawLoading() {
  main.replaceChildren(
    h(
      'section',
      { class: 'loading-panel', 'data-testid': 'loading-panel', role: 'status', 'aria-live': 'polite' },
      h('span', { class: 'spinner', 'aria-hidden': 'true' }),
      h('h1', { class: 'loading-title' }, t('loadingTitle')),
      h('p', { class: 'loading-what', 'data-testid': 'loading-what' }),
      h('div', { class: 'loading-bar', 'data-testid': 'loading-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('div', { class: 'loading-bar-fill' })),
    ),
  );
  refreshLoading();
}

/**
 * Notes that a step is done — or, with `active`, that the drawing began —
 * and puts the panel in step: the line names the step that goes on, and the
 * bar fills as far as the steps done take.
 */
function loadingStep(step, state = 'done') {
  if (state === 'done') loadingDone.add(step);
  refreshLoading(state === 'active' ? step : null);
}

/** Puts the loading panel in step, if it stands in the page: the line names `current` — or the first step not done — and the bar fills as far as the steps done take. */
function refreshLoading(current = null) {
  const what = main.querySelector('[data-testid=loading-what]');
  if (what === null) return;
  const going = current ?? LOADING_STEPS.find(([name]) => !loadingDone.has(name))?.[0] ?? null;
  what.textContent = going === null ? '' : t('loadingDoing', { step: t(`loadingSteps.${going}`) });
  const total = LOADING_STEPS.reduce((sum, [, weight]) => sum + weight, 0);
  const done = LOADING_STEPS.reduce((sum, [name, weight]) => sum + (loadingDone.has(name) ? weight : 0), 0);
  const bar = main.querySelector('[data-testid=loading-bar]');
  bar.setAttribute('aria-valuenow', String(Math.round((done / total) * 100)));
  bar.firstElementChild.style.width = `${(done / total) * 100}%`;
}

/** What the page shows of the workspace at this moment, as one text: it is compared with what was drawn, and only a difference is drawn. */
const shown = () => JSON.stringify([state.lang, state.workspace, state.tree, state.backlogs, state.sessions, state.outside, state.doc?.path ?? null, state.doc?.text ?? null, state.doc?.kind ?? null, state.browser]);

/** A message that shows for a moment; one about a failure stays longer. */
let toastTimer;
/**
 * The picture of a message by its kind (Plan decision 112): success — a
 * tick; failure — a circle with a cross; warning — a triangle with a mark;
 * tip — a lightbulb; info — a circle with an i.
 */
const TOAST_ICONS = { success: 'check', failure: 'error', warning: 'warning', tip: 'tip', info: 'info' };

/** Whether the page runs on a Mac, where the shortcut of the system is the Command key; `navigator.platform` is kept for the browsers that do not state the platform otherwise. */
const ON_MAC = /Mac|iPhone|iPad/.test(navigator.platform ?? '') || /mac/i.test(navigator.userAgentData?.platform ?? '');

/** The copy shortcut of the system the page runs on, as a line names it: ⌘C on a Mac, Ctrl+C elsewhere (Plan decision 112). */
const copyShortcut = () => (ON_MAC ? '⌘C' : 'Ctrl+C');

/**
 * States a message at the bottom right of the page for a moment, with the
 * picture of its kind: `kind` is one of `success`, `failure`, `warning`,
 * `tip` and `info`; a message that states `failure` alone is a failure,
 * and a message that states nothing is a success. A failure stays twice as
 * long. A message about a form that is open in the modal window is stated
 * there: the window covers the message of the page. While the hint of the
 * picked entries stands at the bottom right, the message stands above it.
 */
function toast(message, { failure = false, kind } = {}) {
  // A message about a form that is open in the modal window is stated there: the window covers the message of the page.
  if (modal.open) {
    const inModal = modal.querySelector('[data-testid=modal-message]');
    if (inModal) {
      inModal.replaceChildren(svgIcon(ICONS.warning), message);
      inModal.hidden = false;
    }
    return;
  }
  const element = find('[data-testid=toast]');
  const failureMessage = failure || kind === 'failure';
  element.replaceChildren(svgIcon(ICONS[TOAST_ICONS[kind ?? (failure ? 'failure' : 'success')]]), message);
  element.classList.toggle('is-failure', failureMessage);
  element.classList.toggle('is-raised', pickHintShown());
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    element.hidden = true;
  }, failureMessage ? 6000 : 2500);
}

/** Whether the hint of the picked entries stands at the bottom right now. */
const pickHintShown = () => state.picked.size > 0 && !modal.open;

/**
 * Shows the hint of the picked entries at the bottom right while entries
 * are picked, and hides it when none is (Plan decision 112): it says how
 * many are picked and by which shortcut of the system they are copied for a
 * spreadsheet. A message shown meanwhile stands above the hint.
 */
function updatePickHint() {
  const hint = find('[data-testid=pick-hint]');
  const shown = pickHintShown();
  hint.hidden = !shown;
  find('[data-testid=toast]').classList.toggle('is-raised', shown && !find('[data-testid=toast]').hidden);
  if (!shown) return;
  hint.replaceChildren(svgIcon(ICONS.copy), t('pickedHint', { count: state.picked.size, key: copyShortcut() }));
}

/**
 * Carries out a write, reads everything anew and draws the page again. The
 * message comes from the answer of the write; `focus` names the element
 * that gets the focus afterwards, `closeForm` closes the form that is
 * open and `done` is called with the answer once the write was carried
 * out, before the page is drawn again. A write that fails is stated and
 * changes nothing — a form that was open stays open with what was typed.
 */
async function perform(write, message, { focus, closeForm = false, done } = {}) {
  let result;
  state.writing += 1;
  try {
    result = await write();
    await load();
  } catch (error) {
    toast(t('failed', { message: error.message }), { failure: true });
    return undefined;
  } finally {
    state.writing -= 1;
  }
  if (closeForm) state.form = null;
  done?.(result);
  render();
  toast(message(result));
  if (focus) main.querySelector(focus)?.focus({ preventScroll: true });
  applyPending();
  return result;
}

const planName = (id) => state.backlogs.find((plan) => plan.id === id)?.name ?? t('unscheduled');
const selected = () => state.tree?.requirements.find((requirement) => requirement.code === state.selected) ?? null;

/** Moves a requirement into the plan `id`, or out of every plan with `null`. */
const moveTo = (code, id) =>
  perform(() => api('/assign', { method: 'POST', body: { req: code, backlog: id } }), () => (id === null ? t('leftPlan', { code }) : t('moved', { code, name: planName(id) })), { focus: `[data-move="${code}"]` });

/** The code of the entry whose row is being dragged — a requirement in the list of a plan, or an entry at the top of the tree of a requirement —, or `null` while none is. */
let draggedCode = null;

/**
 * A requirement of the plan that is selected, as one row of a list — in the
 * columns every level of the tree shares (Plan decision 83): its place in its
 * section, which states the priority of the moment among the requirements of
 * that status; its code, with the way to fold the entries under it before it;
 * its title; its status, which is not changed here; its tasks; the hours
 * worked on it; its tokens; its duration; and its ways. The row is dragged
 * onto a plan at the left, or onto another row of its own section — above or
 * below it — to change the order, once every requirement of the plan is
 * folded, for a requirement moves with everything under it; a row of another
 * section takes no drop, for the status of a requirement follows the entries
 * under it. It is opened with a click: the reading view of the requirement.
 */
function requirementRow(requirement, index, list) {
  const work = workOf(requirement);
  // Under the requirement stand its entries — the features and the Hotfix entries, and under them the tasks and the steps —. The row is drawn alone here: the rows under it are drawn by `drawPlanRows`, batch by batch as the user scrolls (Plan decision 116), only while the requirement stands open. The requirement folds as long as it holds entries, whether the filter leaves them in or leaves every one out: what it left out is stated by a line in their place, with the way to show it here (Plan decision 114).
  const top = topEntries(requirement);
  const foldable = !requirement.reserved && top.length > 0;
  const folded = foldable && isFolded(requirement);
  const children = [];
  // A click on the line of a requirement opens the reading view of the requirement at its Plan — the tree of the entries at the left, the document at the right; a requirement without a Plan opens its list.
  const open = () => {
    if (requirement.reserved) return;
    if (requirement.plan) openPlanOf(requirement);
    else navigate(routeOf(requirement.code));
  };
  // The order of the requirements changes only while every requirement of the plan is folded: a requirement moves with everything under it, and what moves is to be seen as a whole.
  const mayReorder = () => list.every((candidate) => !hasChildren(candidate) || isFolded(candidate));
  const picked = state.picked.has(requirement.code);
  return h(
    'li',
    {
      class: `item-row level-${'req'}${requirement.reserved ? ' is-reserved' : ''}${folded ? ' is-folded' : ''}${picked ? ' is-selected' : ''}`,
      'data-testid': 'req-row',
      'data-picked': String(picked),
      // The code of the requirement, as every row of an entry carries it.
      'data-code': requirement.code,
      // A click away from the links and the controls selects the requirement, or unselects it (Plan decision 99).
      onclick: (event) => rowClick(event, requirement.code),
      'data-activity': requirement.activity?.activity ?? 'idle',
      'data-req': requirement.code,
      'data-status': requirement.status,
      // A row is dragged from anywhere on it but its controls; with Ctrl or Command held, the press picks the requirement instead.
      onmousedown: (event) => {
        if (pickOnPress(event, requirement.code)) return;
        if (!event.target.closest('button, input, select, textarea, a, label')) event.currentTarget.draggable = true;
      },
      oncontextmenu: refuseMenuAfterPick,
      ondragstart: (event) => {
        // A drag that begins on an entry under the requirement is that entry's: its own handler decides.
        if (event.target !== event.currentTarget) return;
        if (!mayReorder()) {
          event.preventDefault();
          event.currentTarget.draggable = false;
          toast(t('reorderRequirementsFolded'), { failure: true });
          return;
        }
        event.dataTransfer.setData('text/plain', requirement.code);
        event.dataTransfer.effectAllowed = 'move';
        event.currentTarget.classList.add('is-dragging');
        // What is dragged is kept apart from the data of the drag, which a browser does not let be read while the drag is over a row.
        draggedCode = requirement.code;
      },
      ondragend: (event) => {
        event.currentTarget.classList.remove('is-dragging');
        event.currentTarget.draggable = false;
        draggedCode = null;
        // A change that was told while the row was dragged waits for the drag to be over; so does the loading of the list (Plan decision 116).
        applyPending();
        resumeListLoading();
      },
      // A requirement dragged over the row shows where it would land: above or below the row, by the place of the pointer. A row of another section takes no drop: the drag is left refused, so the pointer says that nothing can be dropped here.
      ondragover: (event) => {
        if (!event.dataTransfer.types.includes('text/plain')) return;
        const dragged = state.tree.requirements.find((candidate) => candidate.code === draggedCode);
        if (dragged && dragged.status !== requirement.status) {
          event.currentTarget.classList.remove('is-drop-before', 'is-drop-after');
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const { top, bottom } = event.currentTarget.getBoundingClientRect();
        const side = event.clientY < (top + bottom) / 2 ? 'is-drop-before' : 'is-drop-after';
        if (event.currentTarget.classList.contains(side)) return;
        event.currentTarget.classList.remove('is-drop-before', 'is-drop-after');
        event.currentTarget.classList.add(side);
      },
      ondragleave: (event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('is-drop-before', 'is-drop-after');
      },
      ondrop: (event) => {
        event.preventDefault();
        const above = event.currentTarget.classList.contains('is-drop-before');
        event.currentTarget.classList.remove('is-drop-before', 'is-drop-after');
        reorder(draggedRequirement(event), requirement, above);
      },
    },
    h(
      'div',
      { class: 'row-main tree-grid', 'data-depth': '0' },
      pickCell(requirement.code, picked),
      h('span', { class: 'cell cell-order', 'data-testid': 'req-order' }, String(index + 1)),
      h('span', { class: 'cell cell-type' }, typeLabel('req')),
      // The code stands in its column again; the title follows without it (Plan decision 98).
      requirement.reserved ? codeCell(requirement, null) : codeCell(requirement, routeOf(requirement.code), open),
      // A requirement that holds entries folds like a node; one that holds none — a number kept for a requirement to come — has no button. The way to fold comes before the words (Plan decisions 88 and 89).
      // The title is a link to the reading view of the requirement (Plan decision 90); a number kept for a requirement to come has no page, and states it as plain words. The ways of the requirement stand at the right end of its title (Plan decision 98).
      h(
        'span',
        { class: 'cell cell-title' },
        foldable ? foldButton(requirement, folded) : h('span', { class: 'fold-space', 'aria-hidden': 'true' }),
        requirement.reserved
          ? h('span', { class: 'entry-plain' }, h('span', { class: 'title' }, t('reserved', { slug: requirement.slug })))
          : h('a', { class: 'entry-link', 'data-testid': 'entry-link', href: routeOf(requirement.code), onclick: (event) => { event.preventDefault(); event.stopPropagation(); open(); } }, h('span', { class: 'title', title: requirement.title ?? undefined }, requirement.title ?? t('noTitle'))),
        requirement.reserved ? null : rowMenu(requirement, [...statusMenuItems(requirement), h('button', { type: 'button', class: 'with-icon stat-button action-button', 'data-action': 'open-doc', 'data-doc-of': requirement.code, onclick: () => open() }, svgIcon(ICONS.file), t('openDoc'))]),
      ),
      h('span', { class: 'cell cell-status' }, h('span', { class: `status status-${requirement.status}`, 'data-testid': 'req-status', title: `${requirement.symbol} ${statusWordOf(requirement)}` }, statusIcon(requirement.status, `${requirement.symbol} ${statusWordOf(requirement)}`), h('span', { class: 'status-word' }, statusWordOf(requirement)))),
      h('span', { class: 'cell cell-review' }, reviewMark(requirement)),
      h('span', { class: 'cell cell-tasks' }, taskCell(requirement, 'req')),
      // The hours the agents worked on the requirement; the number alone, for the column names the unit.
      h('span', { class: 'cell cell-hours', 'data-testid': 'req-hours', title: t('unitHours', { hours: hoursText(work.hours) }) }, hoursText(work.hours)),
      // The tokens of the requirement: its own usage and that of the entries under it, input and output together; a dash when none was counted.
      h('span', { class: 'cell cell-tokens', 'data-testid': 'req-tokens', title: t('statTokensTitle') }, tokensOf(requirement)),
      h('span', { class: 'cell cell-duration', 'data-testid': 'req-duration', title: t('statDuration') }, work.firstStartedAt === null ? '' : daysText(work.firstStartedAt)),
    ),
    // The list under the requirement's line, set in by one depth, while it is not folded: it is filled by `drawPlanRows`, batch by batch; a folded requirement builds no list at all (Plan decision 116).
    foldable && !folded ? h('ol', { class: 'children', 'data-testid': 'req-entries' }, children) : null,
  );
}


/** The tokens a requirement used — input and output together, in the units of the language — or a dash when no usage was counted for it. */
function tokensOf(requirement) {
  const usage = requirement.usage ?? { turns: 0, inputTokens: 0, outputTokens: 0 };
  return usage.turns > 0 ? tokensText(usage.inputTokens + usage.outputTokens) : '—';
}

/**
 * The work done on a requirement: the hours worked on it and on the entries
 * under it — the time of the agents —, and when its first task was started,
 * from which its duration counts; `null` when no task was started yet.
 */
function workOf(requirement) {
  // When the first task began is summed by the service as well (Plan decision 116), for the page may hold none of the tasks; a requirement the service summed nothing for is read from the tasks the page holds.
  const entries = [...requirement.features.flatMap((feature) => feature.tasks ?? []), ...(requirement.hotfixes ?? [])];
  const started = entries.map((entry) => entry.startedAt).filter((at) => typeof at === 'string' && at !== '').sort();
  return { hours: requirement.worked ?? 0, firstStartedAt: requirement.firstStartedAt !== undefined ? requirement.firstStartedAt : started[0] ?? null };
}

/** The days since a moment, as a line states them: up to one decimal. */
function daysText(since, { now = Date.now() } = {}) {
  return String(Math.max(0, Math.round(((now - new Date(since).getTime()) / DAY_MS) * 10) / 10));
}

/** The work done on the whole workspace: the hours worked on its requirements, and when the first task among them was started. */
function workOfWorkspace() {
  const requirements = state.tree.requirements.filter((requirement) => !requirement.reserved);
  const works = requirements.map(workOf);
  const started = works.map((work) => work.firstStartedAt).filter((at) => at !== null).sort();
  return { hours: works.reduce((sum, work) => sum + work.hours, 0), firstStartedAt: started[0] ?? null };
}

/**
 * Puts the requirement `dragged` above — or, with `above` false, below — the
 * requirement `target` among the requirements of the same status, and sends
 * the order of the whole list to the service. The list is drawn in sections
 * by status, and the status of a requirement follows the entries under it —
 * it is not changed here —, so a requirement is ordered within its section
 * alone: the places the requirements of that status take in the whole list
 * stay where they are, and only which of them takes each place changes. A
 * drag that carries no requirement, a requirement dropped on itself, a
 * target of another status, or a drop that leaves the order as it is
 * changes nothing.
 */
function reorder(dragged, target, above) {
  if (!dragged || dragged.status !== target.status || dragged.code === target.code) return;
  const list = inPlan(state.plan ?? null);
  const status = dragged.status;
  const same = list.filter((requirement) => requirement.status === status);
  const others = same.filter((requirement) => requirement.code !== dragged.code);
  const at = others.findIndex((requirement) => requirement.code === target.code) + (above ? 0 : 1);
  const ordered = [...others.slice(0, at), dragged, ...others.slice(at)];
  if (ordered.every((requirement, position) => requirement.code === same[position].code)) return;
  let next = 0;
  const order = list.map((requirement) => (requirement.status === status ? ordered[next++] : requirement));
  perform(() => api('/order', { method: 'POST', body: { reqs: order.map((requirement) => requirement.code) } }), () => t('reordered'));
}

/**
 * The head of the columns every level of the tree shares, over the place
 * each column takes in a row (Plan decision 83): the place in the section,
 * the code, the title, the status, the tasks, the hours worked, the tokens,
 * the duration, and the ways of the row.
 */
function treeHead(testid) {
  return h(
    'div',
    { class: 'list-head tree-grid tree-head', 'data-testid': testid },
    // The column of the boxes names nothing; while the pointer is over it, its box picks every row the list draws, or unpicks them all (Plan decision 91).
    pickAllCell(),
    h('span', { class: 'cell cell-order' }, '#'),
    h('span', { class: 'cell cell-type' }, t('columnType')),
    h('span', { class: 'cell cell-code' }, t('columnCode')),
    h('span', { class: 'cell cell-title' }, t('columnTitle')),
    h('span', { class: 'cell cell-status' }, t('columnStatus')),
    h('span', { class: 'cell cell-review' }, t('columnReview')),
    h('span', { class: 'cell cell-tasks' }, t('statTasks')),
    h('span', { class: 'cell cell-hours' }, t('columnHours')),
    h('span', { class: 'cell cell-tokens' }, 'Token'),
    h('span', { class: 'cell cell-duration' }, t('columnDuration')),
  );
}

/** The column of the codes: the code of an entry as a link to its document, as its title is (Plan decision 98). An entry without a page states its code as plain words. */
function codeCell(entry, href, open) {
  const code = h('span', { class: 'code' }, entry.code);
  if (!href) return h('span', { class: 'cell cell-code' }, h('span', { class: 'entry-plain' }, code));
  return h('span', { class: 'cell cell-code' }, h('a', { class: 'entry-link code-link', 'data-testid': 'code-link', href, onclick: (event) => { event.preventDefault(); event.stopPropagation(); open(); } }, code));
}

/** The head of the list of the requirements of a plan: the columns every level of the tree shares. */
const requirementsHead = () => treeHead('plan-req-head');

/** The head of the list of the entries of a requirement: the columns every level of the tree shares. */
const entryListHead = () => treeHead('entry-list-head');

// ---- The plan page: the workspace, the plans at the left and the requirements of the selected plan at the right

/** A flag the page kept on this browser, or `fallback` when it kept none or what it kept cannot be read. */
function readStoredFlag(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch {
    return fallback;
  }
}

/** Keeps a flag on this browser; a browser that keeps nothing for the page keeps it until it is reloaded. */
function storeFlag(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // A browser that keeps nothing for the page keeps the choice until it is reloaded.
  }
}

/** A list of words the browser kept under `key`, or `fallback` when it kept none or what it kept is not a list of words. */
function readStoredList(key, fallback) {
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? 'null');
    return new Set(Array.isArray(kept) ? kept.filter((item) => typeof item === 'string') : fallback);
  } catch {
    return new Set(fallback);
  }
}

/** Keeps a list of words under `key` on this browser. */
function storeList(key, items) {
  try {
    localStorage.setItem(key, JSON.stringify([...items]));
  } catch {
    // A browser that keeps nothing for the page keeps the choice until it is reloaded.
  }
}

/** The plan the page opened last on this browser, when the workspace still holds it; `null` otherwise. */
function rememberedPlan() {
  try {
    const id = localStorage.getItem(CONFIG.planKey);
    return id === null ? null : (state.backlogs.find((plan) => String(plan.id) === id)?.id ?? null);
  } catch {
    return null;
  }
}

/**
 * Goes to the plan page as its route does: with the plan the page opened
 * last on this browser when none is selected — the case of a requirement
 * reached by its address and left again (Plan decision 125) —, so that the
 * plan the user worked in stands there.
 */
function backToPlan() {
  if (state.plan === null) {
    state.plan = rememberedPlan();
    resetBatches();
  }
  showView('plan');
}

/** Keeps the plan the page opened last on this browser, so that the page opens there when its address names no plan. */
function rememberPlan(id) {
  try {
    if (id === null) localStorage.removeItem(CONFIG.planKey);
    else localStorage.setItem(CONFIG.planKey, String(id));
  } catch {
    // A browser that keeps nothing for the page keeps the plan until it is reloaded.
  }
}

/** The plan the address of the page names — `?plan=<identifier>` — when the workspace holds it; `undefined` when the address names none. */
function planParam() {
  const value = new URLSearchParams(window.location.search).get('plan');
  if (value === null) return undefined;
  return state.backlogs.find((plan) => String(plan.id) === value)?.id ?? null;
}

/** The requirements that are in the plan `id` now, or — with `null` — the ones that are not scheduled. */
const inPlan = (id) => state.tree.requirements.filter((requirement) => (requirement.backlog?.id ?? null) === id);

/** The plan selected at the left, whose requirements stand at the right; `null` for the requirements that are not scheduled, which is selected when the page opens. */
const selectedPlan = () => state.backlogs.find((plan) => plan.id === state.plan) ?? null;

/** The groups of the list of plans from the top down: the requirements that are not scheduled, the plans in progress, the plans in planning, the completed plans. The last is folded when the page opens. */
const PLAN_GROUPS = ['unscheduled', 'active', 'planning', 'closed'];

/** Whether a group of plans is folded, as the user left it; the completed plans are folded until the user opens them. */
function groupFolded(group) {
  return state.planFold.has(group);
}

/** Opens a plan at the left: its requirements stand at the right. */
function selectPlan(id) {
  state.plan = id;
  // Another plan has another list: it is drawn from its first batch (Plan decision 116).
  resetBatches();
  state.planForm = null;
  state.confirmRemove = null;
  state.scrollMode = 'auto';
  render();
}

/** How the period of a plan is stated: both days, the one that is set, or that no period is set. */
function periodText(plan) {
  if (plan.startsOn && plan.endsOn) return `${plan.startsOn} – ${plan.endsOn}`;
  if (plan.startsOn) return t('periodFrom', { day: plan.startsOn });
  if (plan.endsOn) return t('periodUntil', { day: plan.endsOn });
  return t('noPeriod');
}

/** The statistics of a group of plans: how many plans it holds and how many requirements are in them. */
function groupStats(group) {
  const plans = group === 'unscheduled' ? [] : state.backlogs.filter((plan) => plan.status === group);
  const requirements = plans.reduce((sum, plan) => sum + inPlan(plan.id).length, group === 'unscheduled' ? inPlan(null).length : 0);
  return { plans: plans.length, requirements };
}

/** The requirement a drag carries, or `null` when the drag carries none. */
function draggedRequirement(event) {
  return state.tree.requirements.find((candidate) => candidate.code === event.dataTransfer.getData('text/plain')) ?? null;
}

/** What every card that takes a requirement does while a requirement is dragged over it: it says so, and takes the drop. */
function dropTarget(attributes, id) {
  // A plan dragged over a card of its own group is told where it would land: above the card while the pointer is in its upper half, below it in its lower half (Plan decision 111).
  const planOver = (event) => {
    if (!event.dataTransfer.types.includes(PLAN_TYPE)) return false;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = event.currentTarget.getBoundingClientRect();
    const above = event.clientY < box.top + box.height / 2;
    event.currentTarget.classList.toggle('is-drop-before', above);
    event.currentTarget.classList.toggle('is-drop-after', !above);
    event.currentTarget.classList.remove('is-over');
    return true;
  };
  return {
    ...attributes,
    ondragover: (event) => {
      if (planOver(event)) return;
      if (!event.dataTransfer.types.includes('text/plain')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      event.currentTarget.classList.add('is-over');
    },
    ondragleave: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('is-over', 'is-drop-before', 'is-drop-after');
    },
    ondrop: (event) => {
      event.preventDefault();
      event.currentTarget.classList.remove('is-over', 'is-drop-before', 'is-drop-after');
      if (event.dataTransfer.types.includes(PLAN_TYPE)) {
        // The card takes a plan dropped on it; the group around it does not take it a second time.
        event.stopPropagation();
        const box = event.currentTarget.getBoundingClientRect();
        planDroppedOnCard(event.dataTransfer.getData(PLAN_TYPE), id, event.clientY < box.top + box.height / 2);
        return;
      }
      const requirement = draggedRequirement(event);
      if (requirement && (requirement.backlog?.id ?? null) !== id) moveTo(requirement.code, id);
    },
  };
}

/**
 * A plan dropped on the card of the plan `targetId`: in the group of its
 * own status it takes its place — above the card when `above`, below it
 * otherwise —, and the order of the group is kept; in a group of another
 * status the plan changes its status as a drop on the group does (Plan
 * decision 111).
 */
function planDroppedOnCard(id, targetId, above) {
  const plan = state.backlogs.find((candidate) => String(candidate.id) === id);
  const target = state.backlogs.find((candidate) => String(candidate.id) === String(targetId));
  if (!plan || !target || plan.id === target.id) return;
  if (plan.status !== target.status) {
    movePlanTo(id, target.status);
    return;
  }
  const group = state.backlogs.filter((candidate) => candidate.status === plan.status && candidate.id !== plan.id);
  const at = group.findIndex((candidate) => candidate.id === target.id) + (above ? 0 : 1);
  reorderPlan(plan, [...group.slice(0, at), plan, ...group.slice(at)]);
}

/** Puts the plan `id` at the end of the group of its own status — a plan dropped on the empty part of its group (Plan decision 111). */
function planDroppedOnGroup(id, status) {
  const plan = state.backlogs.find((candidate) => String(candidate.id) === id);
  if (!plan) return;
  if (plan.status !== status) {
    movePlanTo(id, status);
    return;
  }
  reorderPlan(plan, [...state.backlogs.filter((candidate) => candidate.status === status && candidate.id !== plan.id), plan]);
}

/** Keeps the order `order` of the plans of the status of the plan `plan` — every plan of the status, in the order the cards now stand. */
function reorderPlan(plan, order) {
  const current = state.backlogs.filter((candidate) => candidate.status === plan.status);
  if (order.length === current.length && order.every((candidate, at) => candidate.id === current[at].id)) return;
  perform(() => api('/plan-order', { method: 'POST', body: { status: plan.status, ids: order.map((candidate) => candidate.id) } }), () => t('planReordered'), { focus: `[data-plan="${plan.id}"]` });
}

// The type a drag of a plan carries its identifier under — not `text/plain`, which carries the code of a requirement —, so that no card takes a plan for a requirement.
const PLAN_TYPE = 'application/x-asdm-plan';

/** What the card of a plan does while the plan is dragged: the drag carries the plan's identifier, and the card is drawn as the one being dragged. */
function dragPlanSource(plan) {
  return {
    onmousedown: (event) => {
      event.currentTarget.draggable = true;
    },
    ondragstart: (event) => {
      event.dataTransfer.setData(PLAN_TYPE, String(plan.id));
      event.dataTransfer.effectAllowed = 'move';
      event.currentTarget.classList.add('is-dragging');
    },
    ondragend: (event) => {
      event.currentTarget.classList.remove('is-dragging');
      event.currentTarget.draggable = false;
      // A change that was told while the card was dragged waits for the drag to be over.
      applyPending();
    },
  };
}

/** What a group of plans does while a plan is dragged over it: it says so, and takes the drop — the plan then has the status of the group. A drag that carries no plan is left to the cards, which take requirements. */
function planDropTarget(status) {
  return {
    ondragover: (event) => {
      if (!event.dataTransfer.types.includes(PLAN_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      event.currentTarget.classList.add('is-plan-over');
    },
    ondragleave: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('is-plan-over');
    },
    ondrop: (event) => {
      if (!event.dataTransfer.types.includes(PLAN_TYPE)) return;
      event.preventDefault();
      event.currentTarget.classList.remove('is-plan-over');
      planDroppedOnGroup(event.dataTransfer.getData(PLAN_TYPE), status);
    },
  };
}

/** Changes the status of the plan `id` to `status` — the status of the group it was dropped on; the group it went to is opened, so that the plan is seen where it went. A plan dropped on its own group changes nothing. */
function movePlanTo(id, status) {
  const plan = state.backlogs.find((candidate) => String(candidate.id) === id);
  if (!plan || plan.status === status) return;
  perform(() => api('/backlog', { method: 'POST', body: { id: plan.id, status } }), () => t('planMoved', { name: plan.name, status: t('planStatuses')[status] }), {
    focus: `[data-plan="${plan.id}"]`,
    done: () => state.planFold.delete(status),
  });
}

// ---- Dialogs: the forms of the plan page open in a modal window

// The shapes of the icons of the page, drawn with lines that follow the colour of the button.
const ICONS = {
  home: [{ d: 'M2.5 7.5L8 2.5l5.5 5' }, { d: 'M4 7v6.5h8V7' }],
  req: [{ d: 'M8 2.5l6 3-6 3-6-3z' }, { d: 'M2 8.5l6 3 6-3' }, { d: 'M2 11.5l6 3 6-3' }],
  ft: [{ d: 'M8 2l1.9 4.1L14 8l-4.1 1.9L8 14l-1.9-4.1L2 8l4.1-1.9z' }],
  task: [{ d: 'M3 2.5h10v11H3z' }, { d: 'M5.5 8.2l1.8 1.8 3.4-3.8' }],
  hotfix: [{ d: 'M8.5 1.5l-5 7.5h4l-.5 5.5L12 7H8z' }],
  plan: [{ d: 'M2.5 3.5h11v10h-11z' }, { d: 'M2.5 6.5h11' }, { d: 'M5.5 1.5v3M10.5 1.5v3' }],
  plus: [{ d: 'M8 3v10' }, { d: 'M3 8h10' }],
  edit: [{ d: 'M11.3 1.9l2.3 2.3-8.2 8.2-3 .7.7-3z' }],
  trash: [{ d: 'M2.5 4.5h11' }, { d: 'M6 4.5V3h4v1.5' }, { d: 'M4 4.5l.6 9h6.8l.6-9' }, { d: 'M6.8 7v4M9.2 7v4' }],
  folder: [{ d: 'M1.5 4a1 1 0 0 1 1-1h3.8l1.4 1.5H13.5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z' }],
  globe: [{ d: 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0z' }, { d: 'M2 8h12' }, { d: 'M8 2c2.4 2 2.4 10 0 12-2.4-2-2.4-10 0-12z' }],
  code: [{ d: 'M5.5 4.5L2 8l3.5 3.5' }, { d: 'M10.5 4.5L14 8l-3.5 3.5' }],
  message: [{ d: 'M2.5 3h11v8H7l-3 2.5V11h-1.5z' }],
  file: [{ d: 'M3.5 1.5h5.5l3.5 3.5v9.5h-9z' }, { d: 'M9 1.5V5h3.5' }],
  external: [{ d: 'M9 2.5h4.5V7' }, { d: 'M13.5 2.5l-6 6' }, { d: 'M11.5 13.5h-9v-9' }],
  copy: [{ d: 'M5.5 5.5h8v8h-8z' }, { d: 'M2.5 10.5v-8h8' }],
  close: [{ d: 'M3.5 3.5l9 9' }, { d: 'M12.5 3.5l-9 9' }],
  list: [{ d: 'M5.5 4h8M5.5 8h8M5.5 12h8' }, { d: 'M2.5 4h.01M2.5 8h.01M2.5 12h.01' }],
  back: [{ d: 'M10 3L5 8l5 5' }],
  move: [{ d: 'M2.5 5h9.5M9.5 2.5L12 5 9.5 7.5' }, { d: 'M13.5 11H4M6.5 8.5L4 11l2.5 2.5' }],
  check: [{ d: 'M3 8.5l3 3 7-7.5' }],
  // A box that is not ticked and one that is: the status of a step.
  box: [{ d: 'M4.5 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z' }],
  boxChecked: [{ d: 'M4.5 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z' }, { d: 'M5.2 8.2l2 2 3.6-4' }],
  tag: [{ d: 'M2 2h6l6.5 6.5L9 13.5 2 6.5z' }, { d: 'M5.5 5.5h.01' }],
  text: [{ d: 'M2.5 3.5h11M2.5 7h11M2.5 10.5h7' }],
  flag: [{ d: 'M3.5 14V2' }, { d: 'M3.5 3h9l-2 3 2 3h-9' }],
  warning: [{ d: 'M8 2l6.5 11h-13z' }, { d: 'M8 6.5v3.5' }, { d: 'M8 12.5h.01' }],
  // A circle with a cross for a failure, a circle with an i for information, a lightbulb for a tip (Plan decision 112).
  error: [{ d: 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0z' }, { d: 'M5.8 5.8l4.4 4.4' }, { d: 'M10.2 5.8l-4.4 4.4' }],
  info: [{ d: 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0z' }, { d: 'M8 7.5v4' }, { d: 'M8 4.5h.01' }],
  tip: [{ d: 'M6 11.5h4' }, { d: 'M6.5 13.5h3' }, { d: 'M8 1.5a4.5 4.5 0 0 0-2.5 8.2v1.8h5V9.7A4.5 4.5 0 0 0 8 1.5z' }],
  grip: [{ d: 'M5.5 4.5h.01M10.5 4.5h.01M5.5 8h.01M10.5 8h.01M5.5 11.5h.01M10.5 11.5h.01' }],
  clock: [{ d: 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0z' }, { d: 'M8 4.5V8l2.5 1.5' }],
  workspace: [{ d: 'M2 2.5h12v11H2z' }, { d: 'M2 6.5h12' }, { d: 'M6.5 6.5v7' }],
  inbox: [{ d: 'M2 9.5l2-7h8l2 7v4H2z' }, { d: 'M2 9.5h4l1 2h2l1-2h4' }],
  // A funnel: the way to choose what a list shows.
  // Three dots one above the other: the way to everything else about a row.
  more: [{ d: 'M8 3h.01M8 8h.01M8 13h.01' }],
  filter: [{ d: 'M2 3h12l-4.5 5.5V13l-3 1.5V8.5z' }],
  // The activity center: a pulse, as a monitor of activity shows it.
  activity: [{ d: 'M1.5 8.5h3l2-5 3 9.5 2-4.5h3' }],
  // A stack of coins: the tokens a turn of a conversation used.
  coins: [{ d: 'M14 4.5c0 1.4-2.7 2.5-6 2.5S2 5.9 2 4.5 4.7 2 8 2s6 1.1 6 2.5z' }, { d: 'M2 4.5v3.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V4.5' }, { d: 'M2 8v3.5C2 12.9 4.7 14 8 14s6-1.1 6-2.5V8' }],
  // The outline of a document — lines of which the one in the middle is indented — and the two ways of its button: folding the outline away to the right, and showing it again.
  outline: [{ d: 'M2.5 3.5h11M5.5 8h8M2.5 12.5h11' }],
  'chevrons-right': [{ d: 'M3.5 4l4 4-4 4' }, { d: 'M8.5 4l4 4-4 4' }],
  'chevrons-left': [{ d: 'M12.5 4l-4 4 4 4' }, { d: 'M7.5 4l-4 4 4 4' }],
  // The mark of an entry that can be started now — a filled triangle —, and the type of a file that is an image.
  play: [{ d: 'M5.5 3l7 5-7 5z', fill: 'currentColor', stroke: 'none' }],
  image: [{ d: 'M2.5 2.5h11v11h-11z' }, { d: 'M2.5 10.5l3-3 2.5 2.5 2-2 3.5 3.5' }, { d: 'M10.5 5.5h.01' }],
};

/** The picture of a level, by the code of an entry: a plan, a requirement, a feature, a task or a Hotfix entry. */
function levelIcon(code) {
  if (/^HOTFIX/.test(code)) return 'hotfix';
  if (/^TASK/.test(code)) return 'task';
  if (/^FT/.test(code)) return 'ft';
  if (/^REQ/.test(code)) return 'req';
  return 'home';
}

/**
 * An icon as an inline picture of 16 pixels, drawn from the shapes of its
 * paths. A name of `ICONS` is taken as well: shapes that are a string are
 * not paths — a string that reaches this function is a name, and drawing
 * nothing of it would break the page in a browser that refuses an attribute
 * named `0`.
 */
function svgIcon(shapes) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  for (const [attribute, value] of Object.entries({ viewBox: '0 0 16 16', class: 'icon', 'aria-hidden': 'true' })) svg.setAttribute(attribute, value);
  for (const attributes of typeof shapes === 'string' ? ICONS[shapes] ?? [] : shapes) {
    const shape = document.createElementNS(namespace, 'path');
    for (const [attribute, value] of Object.entries({ fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...attributes })) shape.setAttribute(attribute, String(value));
    svg.append(shape);
  }
  return svg;
}

/** A label or an action shown as a picture and its words, side by side: the picture tells what it is before the words are read. */
function withIcon(name, ...children) {
  return h('span', { class: 'with-icon' }, svgIcon(ICONS[name]), ...children);
}

/** The name of a field in a form, with the picture of what the field asks. */
function fieldLabel(forId, name, label) {
  return h('label', { for: forId }, svgIcon(ICONS[name]), label);
}

/** A place that holds nothing yet: it says what it waits for, under a picture of it. */
function emptyNote(...children) {
  return h('p', { class: 'empty' }, svgIcon(ICONS.inbox), ...children);
}

/** The modal window of the page: every form — a plan, the workspace, a new requirement — opens in it, over the page. */
const modal = h('dialog', { class: 'modal', 'data-testid': 'modal' });
document.body.append(modal);

/** The form that is open, by a key that changes from one form to another; `null` when none is. */
function openFormKey() {
  if (state.planForm !== null) return `plan:${state.planForm.id ?? 'new'}`;
  if (state.workspaceForm) return 'workspace';
  if (state.form === 'req') return 'req';
  return null;
}

/**
 * Opens a form in the modal window by a move of the user on `opener`: `open` brings
 * the page into the state of that form, and the focus goes back to the
 * button that opened it when the window closes. The page is drawn again
 * while the window is open, and the button is a new element by then: the way
 * to it is kept, as a selector, not the element.
 */
function openFormFrom(opener, open) {
  const way = opener.dataset.planEdit !== undefined ? `[data-plan-edit="${opener.dataset.planEdit}"]` : opener.dataset.testid ? `[data-testid="${opener.dataset.testid}"]` : null;
  modal.opener = way;
  open();
  render();
}

/** Closes every form of the modal window. */
function closeForms() {
  state.planForm = null;
  state.workspaceForm = false;
  state.form = null;
  render();
}

// The modal window is dismissed with the Escape key or a click on the backdrop: the form that was open closes with it.
modal.addEventListener('close', () => {
  modal.dataset.form = '';
  if (openFormKey() !== null) closeForms();
  // The button that opened the window gets the focus back.
  (typeof modal.opener === 'string' ? document.querySelector(modal.opener) : modal.opener)?.focus?.({ preventScroll: true });
  modal.opener = null;
});
modal.addEventListener('click', (event) => {
  if (event.target === modal) modal.close();
});

/**
 * Brings the modal window in step with the page: the form that is open is
 * shown in it, and the window closes when no form is open. A form is built
 * once, when it opens — not at every drawing of the page — so that what was
 * typed into it stays.
 */
function syncModal() {
  const key = openFormKey();
  if (key === null) {
    if (modal.open) modal.close();
    return;
  }
  if (modal.dataset.form === key) return;
  const plan = state.planForm === null || state.planForm.id === null ? null : (state.backlogs.find((candidate) => candidate.id === state.planForm.id) ?? null);
  const form = state.planForm !== null ? planForm(plan) : state.workspaceForm ? workspaceForm() : requirementForm();
  modal.replaceChildren(
    h('p', { class: 'modal-message', 'data-testid': 'modal-message', role: 'alert', hidden: true }),
    h('div', { class: 'modal-head' }, withIcon(state.planForm !== null ? (plan ? 'edit' : 'plus') : state.workspaceForm ? 'workspace' : 'plus', form.dataset.title), h('button', { type: 'button', class: 'icon-button', 'data-testid': 'modal-close', title: t('close'), 'aria-label': t('close'), onclick: closeForms }, svgIcon(ICONS.close))),
    form,
  );
  modal.setAttribute('aria-label', form.dataset.title);
  modal.dataset.form = key;
  if (!modal.open) {
    // A form that opens by the page itself, not by a button, gives the focus back to the element that had it.
    modal.opener ??= document.activeElement;
    modal.showModal();
  }
  form.querySelector('input, select, textarea')?.focus();
}

/** The actions at the bottom of a form in the modal window: the way to carry it out and the way to close it without carrying it out. */
function formActions(submit, icon = 'check') {
  return h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn btn-primary' }, svgIcon(ICONS[icon]), submit), h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeForms }, svgIcon(ICONS.close), t('cancel')));
}

/** The form that creates a plan, or changes the plan `plan`: its name, its description, its period and its status. */
function planForm(plan) {
  const name = h('input', { id: 'plan-name', 'data-testid': 'plan-name', required: true, maxlength: '80', placeholder: t('planNamePlaceholder'), autocomplete: 'off', value: plan?.name ?? '' });
  const description = h('textarea', { id: 'plan-description', 'data-testid': 'plan-description', rows: '3', maxlength: '2000', placeholder: t('planDescriptionPlaceholder') }, plan?.description ?? '');
  const startsOn = h('input', { type: 'date', id: 'plan-start', 'data-testid': 'plan-start', value: plan?.startsOn ?? '' });
  const endsOn = h('input', { type: 'date', id: 'plan-end', 'data-testid': 'plan-end', value: plan?.endsOn ?? '' });
  const status = h('select', { id: 'plan-status', 'data-testid': 'plan-status' }, Object.entries(t('planStatuses')).map(([value, label]) => h('option', { value, selected: (plan?.status ?? 'planning') === value }, label)));
  return h(
    'form',
    {
      class: 'panel',
      'data-testid': 'plan-form',
      'data-title': plan ? t('editPlan') : t('newPlan'),
      onsubmit: (event) => {
        event.preventDefault();
        const body = { name: name.value, description: description.value, startsOn: startsOn.value || null, endsOn: endsOn.value || null, status: status.value };
        perform(() => api(plan ? '/backlog' : '/backlogs', { method: 'POST', body: plan ? { id: plan.id, ...body } : body }), (result) => (plan ? t('planUpdated', { name: result.backlog.name }) : t('planCreated', { name: result.backlog.name })), {
          focus: plan ? `[data-plan="${plan.id}"]` : '[data-testid="new-plan"]',
          // The form closes when the change was carried out; a plan that was made is selected at once, and the group of the plan is opened, so that it can be seen where it went.
          done: (result) => {
            state.planForm = null;
            if (!plan) state.plan = result.backlog.id;
            state.planFold.delete(result.backlog.status);
          },
        });
      },
    },
    fieldLabel('plan-name', 'tag', t('planName')),
    name,
    fieldLabel('plan-description', 'text', t('planDescription')),
    description,
    fieldLabel('plan-start', 'plan', t('planStart')),
    startsOn,
    fieldLabel('plan-end', 'plan', t('planEnd')),
    endsOn,
    fieldLabel('plan-status', 'flag', t('planStatus')),
    status,
    formActions(plan ? t('save') : t('create'), plan ? 'check' : 'plus'),
  );
}

/** The form that changes the workspace: its name and its description. */
function workspaceForm() {
  const name = h('input', { id: 'workspace-name', 'data-testid': 'workspace-name', required: true, maxlength: '80', autocomplete: 'off', value: state.workspace.name });
  const description = h('textarea', { id: 'workspace-description', 'data-testid': 'workspace-description', rows: '3', maxlength: '2000', placeholder: t('workspaceDescriptionPlaceholder') }, state.workspace.description);
  return h(
    'form',
    {
      class: 'panel',
      'data-testid': 'workspace-form',
      'data-title': t('editWorkspace'),
      onsubmit: (event) => {
        event.preventDefault();
        perform(() => api('/workspace', { method: 'POST', body: { name: name.value, description: description.value } }), () => t('workspaceSaved'), { focus: '[data-testid="edit-workspace"]', done: () => (state.workspaceForm = false) });
      },
    },
    fieldLabel('workspace-name', 'tag', t('workspaceName')),
    name,
    fieldLabel('workspace-description', 'text', t('workspaceDescription')),
    description,
    formActions(t('save')),
  );
}

/** The form that creates a requirement with its documents. */
function requirementForm() {
  const slug = h('input', { id: 'req-slug', 'data-testid': 'req-slug', required: true, maxlength: '64', placeholder: t('reqSlugPlaceholder'), autocomplete: 'off', spellcheck: 'false' });
  const title = h('input', { id: 'req-title', 'data-testid': 'req-title', required: true, maxlength: '200', placeholder: t('reqTitlePlaceholder'), autocomplete: 'off' });
  return h(
    'form',
    {
      class: 'panel',
      'data-testid': 'req-form',
      'data-title': t('newReq'),
      onsubmit: (event) => {
        event.preventDefault();
        perform(() => api('/requirements', { method: 'POST', body: { slug: slug.value, title: title.value } }), (result) => t('reqCreated', { code: result.code }), { focus: '[data-testid="new-req"]', done: () => (state.form = null) });
      },
    },
    fieldLabel('req-slug', 'tag', t('reqSlug')),
    slug,
    fieldLabel('req-title', 'text', t('reqTitle')),
    title,
    formActions(t('create'), 'plus'),
  );
}

/** A card in the list of the plans: a drop target for a requirement, and the way to the plan's page of requirements; a plan that is not the unscheduled one can be changed and removed here. */
function planCard({ id = null, name, status, description, requirements }) {
  const plan = id === null ? null : state.backlogs.find((candidate) => candidate.id === id);
  const current = (state.plan ?? null) === id;
  const removing = state.confirmRemove === id;
  const remove = () => {
    // Removing a plan asks for a second look: the requirements it holds are not scheduled from then on.
    if (!removing) {
      state.confirmRemove = id;
      render();
      return;
    }
    perform(() => api('/backlog/delete', { method: 'POST', body: { id } }), () => t('planRemoved', { name }), { done: () => {
      state.confirmRemove = null;
      if (state.plan === id) {
        state.plan = null;
        resetBatches();
      }
    } });
  };
  return h(
    'article',
    dropTarget(
      {
        class: `plan-card${current ? ' is-current' : ''}`,
        'data-testid': 'plan-card',
        'data-plan': id ?? '',
        tabindex: '0',
        'aria-label': name,
        'aria-current': current ? 'true' : undefined,
        // A plan is dragged to a group of another status, which changes its status; the card of the requirements that are not scheduled is not dragged.
        ...(plan ? dragPlanSource(plan) : {}),
        onclick: (event) => {
          if (event.target.closest('button')) return;
          selectPlan(id);
        },
        onkeydown: (event) => {
          if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          selectPlan(id);
        },
      },
      id,
    ),
    h(
      'div',
      { class: 'plan-card-head' },
      h('span', { class: 'plan-name', title: plan ? t('planDragHint') : undefined }, plan ? null : svgIcon(ICONS.inbox), name),
      status ? h('span', { class: `plan-status ${status}` }, statusIcon({ planning: 'todo', active: 'doing', closed: 'done' }[status], t('planStatuses')[status]), t('planStatuses')[status]) : null,
    ),
    description ? h('p', { class: 'plan-note', title: description }, description) : null,
    plan ? h('div', { class: 'plan-period' }, svgIcon(ICONS.plan), periodText(plan)) : null,
    h(
      'div',
      { class: 'plan-foot' },
      h('span', { class: 'plan-count' }, svgIcon(ICONS.req), t('columnCount', { count: requirements })),
      plan
        ? h(
            'span',
            { class: 'plan-actions' },
            h('button', { type: 'button', class: 'link', 'data-testid': 'edit-plan', 'data-plan-edit': id, onclick: (event) => openFormFrom(event.currentTarget, () => { state.planForm = { id }; state.confirmRemove = null; }) }, svgIcon(ICONS.edit), t('edit')),
            h('button', { type: 'button', class: `link${removing ? ' is-danger' : ''}`, 'data-testid': 'remove-plan', 'data-plan-remove': id, onclick: remove }, svgIcon(ICONS.trash), removing ? t('confirmRemove') : t('remove')),
          )
        : null,
    ),
  );
}

/** A group of the list of plans: the requirements that are not scheduled — one card at the top, which states its count —, or the plans of one status under a head with the statistics of the group. A group of plans is folded by a click on its head, and takes a plan dropped on it — from another group —, which then has the status of the group. */
function planGroup(group) {
  const plans = group === 'unscheduled' ? [] : state.backlogs.filter((plan) => plan.status === group);
  const { requirements } = groupStats(group);
  const label = t('planStatuses')[group];
  const stats = t('groupStats', { plans: plans.length, requirements });
  const head = { class: 'plan-group-head', 'data-testid': 'plan-group-head' };
  return h(
    'section',
    { class: 'plan-group', 'data-testid': 'plan-group', 'data-group': group, ...(group === 'unscheduled' ? {} : planDropTarget(group)) },
    // The requirements that are not scheduled are one card at the top; a group of plans has a head above its cards.
    group === 'unscheduled'
      ? null
      : h(
          'header',
          {
            ...head,
            role: 'button',
            tabindex: '0',
            'aria-expanded': String(!groupFolded(group)),
            onclick: () => toggleGroup(group),
            onkeydown: (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              toggleGroup(group);
            },
          },
          h('span', { class: 'fold', 'aria-hidden': 'true' }, groupFolded(group) ? '▸' : '▾'),
          h('span', { class: 'plan-group-title' }, label),
          h('span', { class: 'plan-group-count' }, stats),
        ),
    h(
      'div',
      { class: 'plan-group-body', hidden: group !== 'unscheduled' && groupFolded(group) },
      group === 'unscheduled'
        ? planCard({ id: null, name: t('unscheduled'), requirements })
        : plans.map((plan) => planCard({ id: plan.id, name: plan.name, status: plan.status, description: plan.description, requirements: inPlan(plan.id).length })),
    ),
  );
}

/** Folds a group of plans or opens it again. */
function toggleGroup(group) {
  if (state.planFold.has(group)) state.planFold.delete(group);
  else state.planFold.add(group);
  render();
}

/** The button that folds the list of the plans away or brings it back: on the toolbar of the plan list while the list stands, and on the toolbar of the requirements while it is folded (Plan decision 98). */
function planPaneToggle() {
  const folded = state.planPaneFolded;
  const label = t(folded ? 'planPaneShow' : 'planPaneFold');
  return h('button', { type: 'button', class: 'icon-button plan-pane-toggle', 'data-testid': folded ? 'plan-pane-show' : 'plan-pane-fold', title: label, 'aria-label': label, 'aria-expanded': folded ? 'false' : 'true', onclick: togglePlanPane }, svgIcon(ICONS[folded ? 'chevrons-right' : 'chevrons-left']));
}

/** The list of the plans at the left: a toolbar to add a plan, then the groups of plans from the top down; every card takes a requirement that is dropped on it. It stays in the page while the requirements at the right scroll. Its button folds it away to the left — nothing of it remains then, and the button stands on the toolbar of the requirements at the right, which take the whole width (Plan decision 98) —; the choice is kept on this browser. */
function planPane() {
  // Folded away, the list leaves no strip and no divider: the button that brings it back is drawn by the pane of the requirements.
  if (state.planPaneFolded) return null;
  return h(
    'aside',
    { class: 'tree-pane plan-pane', 'data-testid': 'plan-pane' },
    h('header', { class: 'tree-pane-head' }, withIcon('plan', t('plans')), h('div', { class: 'tree-pane-tools' }, h('button', { type: 'button', class: 'btn btn-ghost btn-add', 'data-testid': 'new-plan', onclick: (event) => openFormFrom(event.currentTarget, () => { state.planForm = { id: null }; state.confirmRemove = null; }) }, svgIcon(ICONS.plus), t('newPlan')), planPaneToggle())),
    h('nav', { class: 'tree-view plan-list', 'aria-label': t('plans') }, PLAN_GROUPS.map(planGroup)),
  );
}

/**
 * Folds the list of the plans away to the left, or shows it again; the
 * choice is kept on this browser. Shown again, the list takes the width it
 * had before it was folded — the width the divider gave it last (Plan
 * decision 107) —, or the width it starts with when that one is no wider
 * than its least.
 */
function togglePlanPane() {
  state.planPaneFolded = !state.planPaneFolded;
  storeFlag(CONFIG.planFoldKey, state.planPaneFolded);
  if (!state.planPaneFolded) {
    const kept = readPaneWidth('plan');
    const width = kept > PANE_WIDTH.min ? kept : PANE_WIDTH.start;
    if (width !== state.paneWidths.plan) storePaneWidth('plan', width);
    setPaneWidth('plan', width);
  }
  render();
}

/** The order of the sections of the list of a plan by the status of the requirements: the ones in progress, the ones not started, the ones done; a status that is not named here follows them. */
const SECTION_ORDER = ['doing', 'todo', 'done'];

/** The states of the review of a document, as the filter of the list of a requirement names them. */
const REVIEW_STATES = ['draft', 'pending', 'confirmed'];

/** Every status a requirement can have, in the order the list of the statuses names them. */
const REQUIREMENT_STATUSES = ['todo', 'doing', 'done', 'blocked', 'cancelled'];

/**
 * The requirements of the plan that is selected at the right, as a list of rows like the list of a requirement — in sections by status: the ones in progress, the ones not started, the ones done —, of the statuses the user did not leave out. A row is dragged onto a plan at the left, onto another row of the list to change the order, or opened; the head of the list names the columns. The head of the pane states how many of the requirements are done out of how many, holds the way to choose the statuses the list shows, and the way to make a requirement.
 */
function requirementsPane(plan) {
  const all = inPlan(state.plan ?? null);
  const shown = all.filter((requirement) => !state.planHidden.has(requirement.status));
  return h(
    'section',
    { class: 'doc-pane plan-requirements', 'data-testid': 'plan-requirements' },
    h(
      'header',
      { class: 'doc-head' },
      h(
        'div',
        { class: 'doc-title' },
        // While the list of the plans is folded away, its button stands here, at the left of the toolbar (Plan decision 98).
        state.planPaneFolded ? planPaneToggle() : null,
        h('span', { class: 'code' }, svgIcon(plan ? ICONS.plan : ICONS.inbox), plan?.name ?? t('unscheduled')),
        h('span', { class: 'visually-hidden' }, t('plans')),
        plan ? h('span', { class: `plan-status ${plan.status}` }, statusIcon({ planning: 'todo', active: 'doing', closed: 'done' }[plan.status], t('planStatuses')[plan.status]), t('planStatuses')[plan.status]) : null,
        plan ? h('span', { class: 'plan-period' }, svgIcon(ICONS.plan), periodText(plan)) : null,
      ),
      h(
        'span',
        { class: 'doc-tools' },
        foldControl(),
        statusFilter(all),
        // How many of the requirements are done out of how many the plan holds — whatever the list shows.
        exportControl(),
        h('span', { class: 'count head-count', 'data-testid': 'req-count', title: t('columnCount', { count: all.length }) }, svgIcon(ICONS.req), t('columnCountDone', { done: doneOf(all), total: all.length })),
        h('button', { type: 'button', class: 'btn btn-ghost btn-add', 'data-testid': 'new-req', onclick: (event) => openFormFrom(event.currentTarget, () => showForm('req')) }, svgIcon(ICONS.plus), t('newReq')),
      ),
    ),
    h(
      'div',
      { class: 'plan-requirements-body' },
      all.length === 0
        ? emptyNote(t('emptyPlan', { name: plan?.name ?? t('unscheduled') }))
        : shown.length === 0
          ? emptyNote(t('emptyFiltered'))
          : h('div', { class: 'tree tree-list', 'data-testid': 'plan-req-list' }, requirementsHead(), requirementList(shown)),
    ),
  );
}

/**
 * The list of the plan, drawn batch by batch as the user scrolls (Plan
 * decision 116). The rows of the list are computed as data first
 * (`planRowsOf`): the row of each requirement of the list in its order, and
 * under a requirement that stands open the rows of its entries as the filter
 * of the list leaves them in — at every level (Plan decision 110), with the
 * line that states what it left out under an entry (Plan decision 114). What
 * is drawn at first is the first `state.batches` batches; the rest follows
 * when the sentinel at the end of what is drawn comes into view
 * (`placeListSentinel`), row by row into the lists that are already drawn, so
 * that nothing else on the page is drawn again. Returns the list.
 */
function requirementList(shown) {
  // The whole list of the plan gives each row its place and tells whether the order may change; the rows drawn are the ones the filters leave in.
  const all = inPlan(state.plan ?? null);
  const statuses = [...SECTION_ORDER, ...REQUIREMENT_STATUSES.filter((status) => !SECTION_ORDER.includes(status))];
  const order = statuses.flatMap((status) => shown.filter((requirement) => requirement.status === status));
  const list = h('ol', { class: 'list-rows', 'data-testid': 'plan-req-rows' });
  planList = list;
  const data = planRowsOf(order, state.planHidden);
  // The entries under an entry that stands open and were not read yet are asked for here, where the whole list is known — not only the rows drawn first —, so that a way of folding that opens every row takes what it needs in a call or two (Plan decision 116).
  for (const item of data) if (item.kind === 'loading') ensureChildren(item.entry);
  drawPlanRows(order, 0, Math.min(state.batches * BATCH_SIZE, data.length));
  return list;
}

/**
 * Where a row of the list of the plan goes when it is drawn: into the list
 * under its parent — the list of the plan itself for the row of a
 * requirement —, by the path of the row; and, when the row stands open and
 * can be folded, the list under it that the rows after it go into, by the
 * codes of the path and of the row itself. A batch may be cut anywhere, even
 * between a row and the rows under it: each row finds its list by its path,
 * whatever batch it is drawn in.
 */
function placementOf(item) {
  return { into: item.path.join('/'), under: item.foldable && item.open ? [...item.path, item.code].join('/') : null };
}

/** Puts a child element at the end of its parent; the page appends to the DOM, a test may keep the elements as data. */
function appendTo(parent, child) {
  parent.append(child);
}

/** The list under a row that was drawn — `null` when the row has none. */
function childListOf(row) {
  return row.querySelector(':scope > ol.children');
}

/** The sentinel at the end of what is drawn of the list of the plan — `null` when none stands there. */
function sentinelOf(list) {
  return list.querySelector(':scope > [data-testid="list-sentinel"]');
}

/** Draws the first batch again: the next drawing of the page draws the list from its first batch (Plan decision 116). */
function resetBatches() {
  state.batches = 1;
}

/** Draws what waited for the end of a drag: the entries read under an entry while the drag went on, else the next batch when the sentinel is in view (Plan decision 116). */
function resumeListLoading() {
  if (state.children?.pendingRender) {
    state.children.pendingRender = false;
    state.scrollMode = 'keep';
    render();
    return;
  }
  const list = main.querySelector('[data-testid="plan-req-rows"]');
  const sentinel = list === null || list === undefined ? null : sentinelOf(list);
  if (sentinel !== null && sentinel !== undefined && sentinelInView(sentinel)) drawNextBatch();
}

/** Takes an element out of the page. */
function removeElement(element) {
  element.remove();
}

// The list of the plan as it was last drawn, and the lists under its rows that stand open, by the path of the rows that go into them — the list of the plan itself is named by an empty path; filled as the rows are drawn, from the first batch on.
let planList = null;
let planLists = new Map();

/**
 * Draws the rows of the list of the plan from the row at `from` to the row
 * before `to`, each into the list under its parent, which stands drawn
 * already — the rows come in the order of the page, so a parent is drawn
 * before the rows under it. The lists under the rows are kept in `planLists`
 * from the first batch on, so that a later batch finds them. A row whose
 * list is not there — its parent was folded since the rows were computed —
 * is not drawn; it comes with the next drawing of the page. Returns how many
 * rows were drawn.
 */
function drawPlanRows(order, from, to) {
  const data = planRowsOf(order, state.planHidden);
  if (from === 0) planLists = new Map([['', planList]]);
  let drawn = 0;
  for (const item of data.slice(from, to)) {
    const { into, under } = placementOf(item);
    const parent = planLists.get(into);
    if (parent === undefined) continue;
    const element = item.kind === 'req' ? requirementRow(item.entry, item.order, order) : item.kind === 'note' ? hiddenNote(item.leftOut, () => revealUnder(item.entry), item.depth) : item.kind === 'loading' ? pendingRowOf(item.entry, item.depth) : entryRowOf(item);
    appendTo(parent, element);
    drawn += 1;
    if (under === null) continue;
    // The list under the row is made by the row itself; the row of a requirement has it from its start (Plan decision 116).
    const list = childListOf(element);
    if (list !== null && list !== undefined) planLists.set(under, list);
  }
  return drawn;
}

/**
 * One row of an entry of the list of the plan, drawn alone — the rows under
 * it are drawn after it, batch by batch (`drawPlanRows`). `item` is the row
 * as `visibleRowsOf` states it: an entry at the top of its tree is numbered
 * and dragged, the ones under it are set in by their depth; the way to fold
 * states whether the entry holds entries whatever the filter leaves in.
 */
function entryRowOf(item) {
  const { entry, level } = item;
  const requirement = state.tree.requirements.find((candidate) => candidate.code === item.path[0]);
  const href = entryAddress(requirement, entry, level);
  const open = () => openEntryOf(requirement, entry, level);
  return item.depth === 0
    ? row(entry, level, [], { order: item.order, open, openFiles: () => { state.filesOpen.add(entry.code); state.browser = false; openEntryOf(requirement, entry, level); }, list: topEntries(requirement), depth: 0, href, expandable: item.foldable, req: requirement.code })
    : row(entry, level, [], { open, depth: item.depth, href, expandable: item.foldable });
}

/** The requirements of the list of the plan as the list draws them: the ones the filter leaves in, the requirements of one status next to one another in the order of `SECTION_ORDER`. */
function orderedRequirements() {
  const statuses = [...SECTION_ORDER, ...REQUIREMENT_STATUSES.filter((status) => !SECTION_ORDER.includes(status))];
  const shown = inPlan(state.plan ?? null).filter((requirement) => !state.planHidden.has(requirement.status));
  return statuses.flatMap((status) => shown.filter((requirement) => requirement.status === status));
}

// Watches the sentinel at the end of what is drawn of the list of the plan; `null` when nothing is watched.
let listObserver = null;

/**
 * Puts the sentinel at the end of what is drawn of the list of the plan when
 * rows of the list are left to draw (Plan decision 116): coming into view, it
 * has the next batch drawn. Nothing is drawn again elsewhere on the page.
 */
function placeListSentinel() {
  listObserver?.disconnect();
  listObserver = null;
  const list = main.querySelector('[data-testid="plan-req-rows"]');
  if (list === null || state.batches * BATCH_SIZE >= planRowsOf(orderedRequirements(), state.planHidden).length) return;
  const sentinel = h('li', { class: 'list-sentinel', 'data-testid': 'list-sentinel', 'aria-hidden': 'true' });
  appendTo(list, sentinel);
  // The sentinel is watched in the viewport: what clips it — the list lies in the pane of the plan — is taken into account as it is.
  listObserver = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) drawNextBatch(); });
  listObserver.observe(sentinel);
}

/**
 * Draws the next batch of the list of the plan into the lists that are
 * drawn already, and moves the sentinel after it; when the sentinel is still
 * in view after that — a batch did not fill the page — the next one follows
 * at once, until the list is drawn to its end and the sentinel is gone.
 */
function drawNextBatch() {
  const list = main.querySelector('[data-testid="plan-req-rows"]');
  const sentinel = list === null || list === undefined ? null : sentinelOf(list);
  if (sentinel === null || sentinel === undefined) return;
  // While a row is dragged the list does not grow: a change of the page would break the drag off. The loading goes on when the drag is over (`resumeListLoading`).
  if (draggedCode !== null) return;
  const total = planRowsOf(orderedRequirements(), state.planHidden).length;
  const from = state.batches * BATCH_SIZE;
  state.batches = Math.min(state.batches + 1, Math.ceil(total / BATCH_SIZE));
  drawPlanRows(orderedRequirements(), from, Math.min(state.batches * BATCH_SIZE, total));
  if (state.batches * BATCH_SIZE >= total) {
    removeElement(sentinel);
    listObserver?.disconnect();
    listObserver = null;
    return;
  }
  appendTo(list, sentinel);
  // A batch that left the sentinel in view goes on at once; the next one waits for the scroll.
  if (sentinelInView(sentinel)) drawNextBatch();
}

/** Whether the sentinel stands in the room the page scrolls in; a batch that left it there did not fill the page. */
function sentinelInView(sentinel) {
  const rect = sentinel.getBoundingClientRect();
  return rect.top < window.innerHeight && rect.bottom > 0;
}

/**
 * Opens the reading view of the requirement `requirement` at its Plan — the
 * tree of the entries at the left and the document at the right —, wherever
 * the click came from. The page of the requirement is the reading view alone
 * (Plan decision 125): its route opens the Plan. A requirement without a
 * Plan — the tool opens its directory with the application of the system
 * instead.
 */
function openPlanOf(requirement) {
  // A requirement without a Plan — the tool opens its directory with the application of the system instead.
  if (!requirement.plan) {
    openDocument(undefined);
    return;
  }
  navigate(routeOf(requirement.code));
}

/**
 * Puts the Plan of the requirement in the reading view, and reads it unless
 * it is shown already; a requirement without a Plan keeps the tree of its
 * entries at the left and has a note in place of the document (Plan decision
 * 125).
 */
function openPlanInReadingView(requirement) {
  if (!requirement.plan) {
    revokeImages();
    state.doc = null;
    return;
  }
  // The Plan is shown already: nothing is read again.
  if (state.doc?.path === requirement.plan) return;
  const known = putDocument({ path: requirement.plan, line: 1, code: requirement.code, title: 'Plan' });
  if (!known) loadDocument(state.doc);
}

/**
 * The address of the page of an entry of the requirement `requirement` in the
 * reading view — the tree of the entries at the left and the document of the
 * entry at the right —, for the link of its row. A step has no page of its
 * own: the page is the one of the entry that holds it.
 */
function entryAddress(requirement, entry, level) {
  const holder = level === 'step' ? parentOf(requirement, entry) : null;
  return routeOfEntry(requirement.code, (holder ?? entry).code);
}

/**
 * Opens the page of an entry of the requirement `requirement` in the reading
 * view — the tree of the entries at the left and the document of the entry at
 * the right —, wherever the click came from. A step has no page of its own:
 * the document of the entry that holds it opens at the step's line.
 */
function openEntryOf(requirement, entry, level) {
  if (!entry.path) return;
  if (level === 'step') {
    const holder = parentOf(requirement, entry);
    if (holder) navigate(routeOfEntry(requirement.code, holder.code), entry.line ?? undefined);
    return;
  }
  navigate(routeOfEntry(requirement.code, entry.code));
}

/**
 * The ways of folding the tree of a plan at once (Plan decision 83): every
 * requirement folded; the requirements open, so that their features show; the
 * features open too, so that the tasks show; everything open, the steps
 * included. What each way opens is written as the choice of the user for
 * every entry, so that the buttons of the rows go on from there.
 */
const FOLD_VIEWS = [
  ['all', 'foldViewAll', 0],
  ['features', 'foldViewFeatures', 1],
  ['tasks', 'foldViewTasks', 2],
  ['none', 'foldViewNone', Infinity],
];

/** Puts the tree of the selected plan in one of the ways of folding: a requirement opens when the way reaches the features, a feature when it reaches the tasks, a task when it reaches the steps. */
function setFoldView(view) {
  // The rows that are drawn change altogether: the list is drawn again from its first batch (Plan decision 116).
  resetBatches();
  const reach = FOLD_VIEWS.find(([name]) => name === view)?.[2] ?? 0;
  state.overrides.clear();
  state.foldMode = reach === Infinity ? 'none' : 'all';
  if (state.foldMode === 'all') {
    for (const requirement of inPlan(state.plan ?? null)) {
      if (hasChildren(requirement)) state.overrides.set(requirement.code, reach >= 1);
      for (const entry of topEntries(requirement)) {
        if (hasChildren(entry)) state.overrides.set(entry.code, reach >= 2);
        for (const task of entry.tasks ?? []) if (hasChildren(task)) state.overrides.set(task.code, reach >= 3);
      }
    }
  }
  state.rowMenu = null;
  state.scrollMode = 'keep';
  render();
}

/** The control of the toolbar of a plan that puts the tree in one of the ways of folding: a button that opens the list of the ways; the way that is drawn is marked. */
/**
 * The way of folding the page shows now, as one of `FOLD_VIEWS` names it, or
 * `null` when the rows are folded by hand in a way of their own (Plan
 * decision 103): every row open is `none`, every row folded is `all`, and
 * the ways between are told by how deep the open rows reach — features
 * open under folded nothing being `features`, tasks open under them
 * being `tasks`.
 */
function currentFoldView() {
  const requirement = selected();
  const roots = state.view === 'detail'
    ? (requirement === null ? [] : [...requirement.features, ...(requirement.hotfixes ?? [])])
    : inPlan(state.plan ?? null);
  let open = 0;
  let folded = 0;
  let reach = 0;
  const walk = (entry, depth) => {
    if (!hasChildren(entry)) return;
    if (isFolded(entry)) folded += 1;
    else {
      open += 1;
      reach = Math.max(reach, depth + 1);
      for (const child of [...(entry.features ?? []), ...(entry.tasks ?? []), ...(entry.steps ?? []), ...(entry.hotfixes ?? [])]) walk(child, depth + 1);
    }
  };
  for (const root of roots) walk(root, 0);
  if (open === 0 && folded === 0) return null;
  const named = FOLD_VIEWS.find(([view, , limit]) => (open === 0 ? limit === 0 : open > 0 && folded === 0 ? limit === Infinity : limit === reach));
  return named?.[0] ?? null;
}

/**
 * A line of a list that hangs from a button of the toolbar (Plan decision
 * 103): a whole line with no border, the words of the page and a picture
 * before them — or a tick when `ticked`, and the room of a tick when not, so
 * that the words of the lines line up —; a faint ground lies under it while
 * the pointer is over it.
 */
function menuItem(text, onclick, { icon = null, testid = null, ticked = null, ...data } = {}) {
  return h('button', { type: 'button', class: 'menu-item', role: 'menuitem', 'data-testid': testid, 'aria-checked': ticked === null ? null : String(ticked), ...data, onclick: (event) => { event.stopPropagation(); onclick(event); } }, ticked === null ? icon : h('span', { class: 'menu-tick', 'aria-hidden': 'true' }, ticked ? svgIcon(ICONS.check) : null), h('span', { class: 'menu-word' }, text));
}

function foldControl() {
  const label = t('foldControl');
  return h(
    'div',
    { class: 'filter-wrap', 'data-testid': 'fold-control' },
    h('button', { type: 'button', class: 'btn btn-ghost filter-button', 'data-testid': 'fold-control-button', 'aria-haspopup': 'true', 'aria-expanded': String(state.foldOpen ?? false), title: label, onclick: (event) => { event.stopPropagation(); state.foldOpen = !(state.foldOpen ?? false); state.filterOpen = false; state.treeFilterOpen = false; state.reviewFilterOpen = false; state.rowMenu = null; state.scrollMode = 'keep'; render(); } }, svgIcon(ICONS.list), label),
    state.foldOpen
      ? h(
          'div',
          { class: 'next-menu filter-menu', 'data-testid': 'fold-control-menu', role: 'menu', 'aria-label': label },
          FOLD_VIEWS.map(([view, key]) => menuItem(t(key), () => { state.foldOpen = false; setFoldView(view); }, { testid: 'fold-view', 'data-view': view, ticked: currentFoldView() === view })),
        )
      : null,
  );
}

// ---- The rows of the list of the plan as data, before anything is drawn (Plan decision 116)

/** How many rows one batch of a list holds; a list is drawn batch by batch as the user scrolls. */
const BATCH_SIZE = 100;

/**
 * The rows the list of the plan shows under the requirement `requirement` —
 * its features and Hotfix entries, and under them the tasks and the steps —,
 * in the order of the list, as the filter `hidden` and the folding the user
 * chose leave them in. Each row states what it is for the drawing to come:
 * `kind` — an entry, or the line that states what the filter left out under
 * an open entry (Plan decision 114) —, the code of its entry, its level, its
 * depth under the top of the tree, whether it can be folded, and `path`, the
 * codes of the entries from the requirement down to its parent, by which a
 * row drawn later finds its place. Nothing is drawn here: the rows are data
 * for `batchOf`.
 */
function visibleRowsOf(requirement, hidden = state.planHidden) {
  const rows = [];
  // The level follows the depth: a feature holds tasks and they hold steps; a Hotfix entry holds steps.
  const levelUnder = { ft: 'task', task: 'step', hotfix: 'step' };
  const walk = (entry, depth, path, level = entry.level, order = null) => {
    const own = ownOf(entry);
    // The entries under the entry that were not read yet are summed by the service: the row folds all the same, and a line stands under it while they are read (Plan decision 116).
    const pending = pendingCountOf(entry);
    rows.push({ kind: 'entry', code: entry.code, level, depth, path, foldable: own.length > 0 || pending > 0, open: !isFolded(entry), entry, order });
    if (isFolded(entry)) return;
    if (!childrenLoaded(entry)) {
      // The ask for them is made as the line is drawn (`requirementList`); nothing stands under the entry until they came.
      if (pending > 0) rows.push({ kind: 'loading', code: entry.code, level, depth: depth + 1, path: [...path, entry.code], foldable: false, open: false, entry });
      return;
    }
    // The entries under it are drawn as the filter leaves them in — all the same once the user asked to see what it left out under it (Plan decision 114).
    const shown = shownEntries(own, hiddenUnder(entry, hidden));
    if (shown.length === 0) {
      // Every one of them was left out: a line stands in their place while the entry is open.
      if (own.length > 0) rows.push({ kind: 'note', code: entry.code, level, depth: depth + 1, path: [...path, entry.code], foldable: false, open: false, leftOut: own, entry });
      return;
    }
    for (const child of shown) walk(child, depth + 1, [...path, entry.code], levelUnder[level] ?? 'step');
  };
  // The entries at the top of the tree are numbered from one, for they are ordered by hand within their section.
  for (const [at, entry] of shownEntries(topEntries(requirement), hidden).entries()) walk(entry, 0, [requirement.code], entry.level, at + 1);
  return rows;
}

/**
 * The rows of the list of the plan for the requirements `requirements` — in
 * the order the list draws them —: the row of a requirement, and under it,
 * while the requirement stands open, the rows of its entries. Returns the
 * whole sequence; which part of it is drawn is for `batchOf`.
 */
function planRowsOf(requirements, hidden = state.planHidden) {
  const rows = [];
  for (const [index, requirement] of requirements.entries()) {
    const holds = topEntries(requirement).length > 0;
    rows.push({ kind: 'req', code: requirement.code, level: 'req', depth: 0, path: [], foldable: holds, open: !isFolded(requirement), entry: requirement, order: index });
    if (!holds || isFolded(requirement)) continue;
    const under = visibleRowsOf(requirement, hidden);
    // Every entry at the top was left out by the filter: a line stands in their place while the requirement is open (Plan decision 114).
    rows.push(...(under.length > 0 ? under : [{ kind: 'note', code: requirement.code, level: 'req', depth: 1, path: [requirement.code], foldable: false, open: false, leftOut: topEntries(requirement), entry: requirement }]));
  }
  return rows;
}

/**
 * One batch of the rows of a list, from the row at `from` on: the rows of
 * the batch, where the next batch begins, and whether the list is drawn to
 * its end. A list is drawn batch by batch as the user scrolls down to the end
 * of what is drawn (Plan decision 116).
 */
function batchOf(rows, { from = 0, size = BATCH_SIZE } = {}) {
  const next = Math.min(rows.length, from + size);
  return { rows: rows.slice(from, next), next, done: next >= rows.length };
}

/**
 * How many batches it takes for the row at `position` — from 0 — to be
 * drawn: a list is drawn again to at least as many batches as the row the
 * user stands on needs, so that the view does not jump after a drawing
 * (Plan decision 116).
 */
const batchesFor = (position) => Math.max(1, Math.ceil((position + 1) / BATCH_SIZE));

/**
 * The way to choose the statuses a list shows — the requirements of a plan, or the entries at the top of the tree of a requirement: a button of the toolbar that opens a list of every status with a box before it and the number of entries of that status — a status whose box is not ticked is left out of the list. The requirements that are done are left out until they are ticked; the choice is kept on this browser.
 */
function statusFilter(items, { hidden = state.planHidden, open = state.filterOpen, openKey = 'filterOpen', testid = 'status-filter' } = {}) {
  const label = t('statusFilter');
  return h(
    'div',
    { class: 'filter-wrap', 'data-testid': testid },
    h('button', { type: 'button', class: 'btn btn-ghost filter-button', 'data-testid': `${testid}-button`, 'aria-haspopup': 'true', 'aria-expanded': String(open), 'aria-pressed': String(hidden.size > 0), 'data-filter': hidden.size === 1 && hidden.has('done') ? 'default' : 'custom', title: label, onclick: (event) => { event.stopPropagation(); toggleFilterMenu(openKey); } }, svgIcon(ICONS.filter), label),
    open
      ? h(
          'div',
          { class: 'next-menu filter-menu', 'data-testid': `${testid}-menu`, role: 'group', 'aria-label': label },
          REQUIREMENT_STATUSES.map((status) => {
            const word = t('words')[status];
            return h(
              'label',
              { class: 'filter-item', 'data-testid': 'status-filter-item', 'data-status': status },
              h('input', { type: 'checkbox', 'data-testid': 'status-filter-box', checked: !hidden.has(status), onchange: (event) => { event.stopPropagation(); toggleStatusFilter(status, event.target.checked, hidden); } }),
              statusIcon(status, word),
              h('span', { class: 'filter-word' }, word),
              h('span', { class: 'filter-count' }, String(items.filter((item) => item.status === status).length)),
            );
          }),
        )
      : null,
  );
}

/** Shows the entries of a status in a list, or leaves them out, and keeps the choice on this browser: the requirements of a plan, or the entries at the top of the tree of a requirement. A change of the filter ends the showing of what it left out under an entry (Plan decision 114). */
function toggleStatusFilter(status, shown, hidden = state.planHidden) {
  if (shown) hidden.delete(status);
  else hidden.add(status);
  state.revealed.clear();
  // The filter of the list of the plan changes what the list draws: it starts again at its first batch (Plan decision 116).
  if (hidden === state.planHidden) resetBatches();
  storeList(hidden === state.treeHidden ? CONFIG.treeFilterKey : CONFIG.planFilterKey, hidden);
  render();
}

/** One number of the statistics, over its name with the picture of what is counted; `attributes` are set on the element as well — the usage names its element, so that it is told apart. */
function stat(icon, label, value, attributes = {}) {
  return h('li', { class: 'stat', 'data-testid': 'stat', 'data-stat': label, ...attributes }, h('span', { class: 'stat-value' }, String(value)), h('span', { class: 'stat-label' }, svgIcon(ICONS[icon]), label));
}

/** The statistics of the workspace for the head of the plan page: how many plans, requirements, features and tasks it holds; a number that is only reserved is not a requirement; the tokens of every usage, with the requirement it counts for or without one. */
function workspaceStats() {
  const requirements = state.tree.requirements.filter((requirement) => !requirement.reserved);
  const features = requirements.reduce((sum, requirement) => sum + requirement.features.length, 0);
  // How many tasks the workspace holds: every task under every feature, the cancelled ones too, as the service counted them by status (Plan decision 122 keeps the cancelled entries out of the progress alone); a feature the service counted nothing for is counted from what the page holds.
  const tasks = requirements.reduce((sum, requirement) => sum + requirement.features.reduce((count, feature) => count + (feature.byStatus ? Object.values(feature.byStatus).reduce((total, number) => total + number, 0) : feature.tasks?.length ?? 0), 0), 0);
  const work = workOfWorkspace();
  const usage = state.tree.usage ?? { turns: 0, inputTokens: 0, outputTokens: 0 };
  return [
    ['plan', t('statPlans'), state.backlogs.length],
    ['req', t('statRequirements'), requirements.length],
    ['ft', t('statFeatures'), features],
    ['task', t('statTasks'), tasks],
    ['clock', t('statHours'), hoursText(work.hours)],
    ['coins', tokensStat(usage).label, tokensStat(usage).value, { 'data-testid': 'usage-summary', title: t('statTokensTitle') }],
    ['plan', t('statDuration'), work.firstStartedAt === null ? '—' : daysText(work.firstStartedAt)],
  ];
}

/** The statistics of a requirement: its tasks, the hours the agents worked on it, the tokens of its usage — its own and that of every entry under it —, and its duration; the steps are counted on the page of an entry. */
function requirementStats(requirement) {
  const work = workOf(requirement);
  const usage = requirement.usage ?? { turns: 0, inputTokens: 0, outputTokens: 0 };
  return [
    ['task', t('statTasks'), `${requirement.progress.tasksDone}/${requirement.progress.tasks}`],
    ['clock', t('statHours'), hoursText(work.hours)],
    ['coins', tokensStat(usage).label, tokensStat(usage).value, { 'data-testid': 'usage-summary', title: t('statTokensTitle') }],
    ['plan', t('statDuration'), work.firstStartedAt === null ? '—' : daysText(work.firstStartedAt)],
  ];
}

/** The head of the plan page: the name of the workspace with the directory it lives in below it — stated in passing — and what it is for; at the right the statistics of the workspace and, at the far right, the way to change the workspace, as an icon. */
function workspaceHead(workspace) {
  return h(
    'header',
    { class: 'detail-head workspace-head' },
    // The way to edit the workspace stands right after its name, not apart at the end of the head (Plan decision 108).
    h('div', { class: 'detail-title' }, h('h1', { class: 'workspace-title' }, withIcon('workspace', workspace.name), h('button', { type: 'button', class: 'icon-button workspace-edit', 'data-testid': 'edit-workspace', title: t('editWorkspace'), 'aria-label': t('editWorkspace'), onclick: (event) => openFormFrom(event.currentTarget, () => { state.workspaceForm = true; state.form = null; state.planForm = null; }) }, svgIcon(ICONS.edit))), h('div', { class: 'workspace-path', title: workspace.root }, svgIcon(ICONS.folder), workspace.root), workspace.description ? h('p', { class: 'workspace-note' }, workspace.description) : null),
    h('ul', { class: 'workspace-stats', 'data-testid': 'workspace-stats' }, workspaceStats().map(([icon, label, value, attributes]) => stat(icon, label, value, attributes))),
  );
}

/**
 * The plan page, drawn like the page of a requirement: the head names the
 * workspace with its statistics; below it the plans stand at the left and
 * the requirements of the plan that is selected at the right. The forms —
 * a plan, the workspace, a new requirement — open in the modal window. What
 * can be started now is not shown here: that list names the entries of the
 * whole workspace, whatever plan is selected, and stands on the page of a
 * requirement alone.
 */
function planView() {
  const workspace = state.workspace;
  // A plan that is gone — removed while it was selected — is replaced by the requirements that are not scheduled.
  if (state.plan !== null && !state.backlogs.some((plan) => plan.id === state.plan)) state.plan = null;
  return h('section', { class: 'detail plan', 'data-testid': 'board' }, workspaceHead(workspace), h('div', { class: `split is-plans${state.planPaneFolded ? ' is-plan-folded' : ''}`, 'data-testid': 'split' }, planPane(), paneResizer('plan'), requirementsPane(selectedPlan())));
}

/**
 * The status of a feature, of a task or of a Hotfix entry, as a label with its
 * picture: it states the status and does not change it. The board is for
 * watching the entries change while work goes on — a status is changed in
 * the document, not here.
 */
/** The word of the status of an entry in the language of the page — the server names it in the language of the workspace; with a sub-status, a middle dot and the text of the sub-status follow (Plan decisions 92 and 93). */
function statusWordOf(entry) {
  const meta = t('words')[entry.status] ?? entry.word;
  const text = entry.substatus ? entry.substatusTexts?.[state.lang] ?? entry.substatuses?.find((option) => option.code === entry.substatus)?.text ?? entry.substatus : null;
  return text === null ? meta : `${meta} · ${text}`;
}

function statusLabel(entry) {
  const word = statusWordOf(entry);
  return h(
    'span',
    { class: `status status-${entry.status}`, 'data-testid': 'status-label', 'data-status-of': entry.code, 'data-status': entry.status, title: `${entry.symbol} ${word}` },
    statusIcon(entry.status, `${entry.symbol} ${word}`),
    word,
  );
}

/** The status of a step as the status of every entry: the ring of its status and its word; it states the status and is not a control (Plan decisions 92 and 93). */
function stepState(step) {
  const word = statusWordOf(step);
  return h('span', { class: `status status-${step.status}`, 'data-testid': 'step-state', 'data-status-of': step.code, 'data-status': step.status, title: `${step.symbol ?? ''} ${word}` }, statusIcon(step.status, `${step.symbol ?? ''} ${word}`), word);
}

/** How many of the entries of a list are done. */
const doneOf = (entries) => entries.filter((entry) => entry.status === 'done').length;
// How many entries were not cancelled: an entry that was cancelled is no part of the progress (Plan decision 122).
const liveOf = (entries) => (entries ?? []).filter((entry) => entry.status !== 'cancelled').length;

/** Whether a node with children is folded: as the user chose for it, or — without a choice — the way the three buttons of the tree ask for; by default a node that is done is folded. */
function isFolded(entry) {
  if (state.overrides.has(entry.code)) return !state.overrides.get(entry.code);
  if (state.foldMode === 'all') return true;
  if (state.foldMode === 'none') return false;
  return entry.status === 'done';
}

/** Folds or shows the nodes the way one of the three buttons asks for; what the user chose for single nodes no longer counts. */
function setFoldMode(mode) {
  resetBatches();
  state.foldMode = mode;
  state.overrides.clear();
  state.scrollMode = 'keep';
  render();
}

// The shapes of the three buttons of the tree, drawn with lines that follow the colour of the button.
const BUTTON_ICONS = {
  'fold-all': [
    ['path', { d: 'M8 4L4 8l4 4' }],
    ['path', { d: 'M12.5 4L8.5 8l4 4' }],
  ],
  'expand-all': [
    ['path', { d: 'M3.5 4l4 4-4 4' }],
    ['path', { d: 'M8 4l4 4-4 4' }],
  ],
  'fold-done': [
    ['path', { d: 'M3 3.5h10v9H3z' }],
    ['path', { d: 'M5.5 8.2l1.8 1.8 3.4-3.8' }],
  ],
};

/** One of the icon buttons at the head of the tree: a picture of 16 pixels, the words of its doing as its tool tip, and the state of the way of folding it stands for. */
function foldButtonIcon(name, label, mode) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  for (const [attribute, value] of Object.entries({ viewBox: '0 0 16 16', 'aria-hidden': 'true' })) svg.setAttribute(attribute, value);
  for (const [tag, attributes] of BUTTON_ICONS[name]) {
    const shape = document.createElementNS(namespace, tag);
    for (const [attribute, value] of Object.entries({ fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...attributes })) shape.setAttribute(attribute, String(value));
    svg.append(shape);
  }
  return h('button', { type: 'button', class: 'icon-button', 'data-testid': name, title: t(label), 'aria-label': t(label), 'aria-pressed': String(state.foldMode === mode), onclick: () => setFoldMode(mode) }, svg);
}

/** The button that folds the children of a feature, a task or a Hotfix entry away and shows them again. */
function foldButton(entry, folded) {
  return h('button', {
    type: 'button',
    class: 'fold',
    'data-testid': 'fold',
    'data-fold': entry.code,
    'aria-expanded': String(!folded),
    'aria-label': `${folded ? t('expand') : t('collapse')} ${entry.code}`,
    onclick: (event) => {
      event.stopPropagation();
      state.overrides.set(entry.code, folded);
      state.scrollMode = 'keep';
      render();
    },
  });
}

/** That the entries under an entry are shown all the same, whatever the filters of its list: the user asked to see what they left out under the entry (Plan decision 114). */
const ALL_SHOWN = Symbol('all shown');

/**
 * How the entries under an entry are filtered: by the filter of its list, or
 * not at all once the user asked to see what it left out under this entry
 * (Plan decision 114) — the whole of what stands under it, at every depth.
 */
const hiddenUnder = (entry, hidden) => (state.revealed.has(entry.code) ? ALL_SHOWN : hidden);

/** Shows under the entry, all the same, what the filters of its list left out; the filters count again under it once they change (`toggleStatusFilter`, `toggleReviewFilter`). */
function revealUnder(entry) {
  state.revealed.add(entry.code);
  resetBatches();
  render();
}

/**
 * What the row of an entry is told about the entries the filters of its
 * list left out under it (Plan decision 114): every one of them, with the way
 * to show them, when none of what stands under the entry is shown — the row
 * folds all the same, and opens on the line that states it; nothing when
 * some are shown, for the row then shows those and states nothing about the
 * rest. `children` are the rows drawn under the entry.
 */
/** The entries standing under an entry of a list in the data: the tasks under a feature, the steps under a task or a Hotfix entry. */
const ownOf = (entry) => (entry.level === 'ft' ? entry.tasks : entry.steps) ?? [];

// ---- The entries under an entry, read as the entry is opened (Plan decision 116)

/** Whether the entries under an entry were read: the tree holds the tasks of a feature, or the steps of a task or of a Hotfix entry, from the moment they were read; until then the field is not there at all — an empty array means read, and there are none. */
const childrenLoaded = (entry) => (entry.level === 'ft' ? entry.tasks : entry.steps) !== undefined;

/** How many entries stand under an entry whose entries were not read yet, as the service summed them by status; `0` for an entry whose entries were read. */
const pendingCountOf = (entry) => (childrenLoaded(entry) ? 0 : Object.values(entry.byStatus ?? {}).reduce((sum, count) => sum + count, 0));

/** Whether an entry holds entries under it — read already, or summed by the service and not read yet. */
const expandableOf = (entry) => ownOf(entry).length > 0 || pendingCountOf(entry) > 0;

/** The requirement an entry of the tree belongs to, by the index of the tree; `null` when the tree does not hold the entry. */
function requirementCodeOf(entry) {
  return entryOf(entry.id)?.requirement.code ?? null;
}

/** The entry `code` names under the requirement `requirement` of the tree, at every level; `undefined` when the tree does not hold it. */
function entryUnder(code, requirement, tree = state.tree) {
  const found = tree?.requirements.find((candidate) => candidate.code === requirement);
  if (found === undefined) return undefined;
  const walk = (entry) => {
    if (entry.code === code) return entry;
    for (const key of ['features', 'tasks', 'steps', 'hotfixes']) {
      const hit = (entry[key] ?? []).map(walk).find(Boolean);
      if (hit) return hit;
    }
    return undefined;
  };
  return walk(found);
}

/** Where the entries under an entry of a requirement go in the tree: the tasks of a feature, the steps of a task or of a Hotfix entry. */
function underKeyOf(parent, requirement) {
  return state.tree?.requirements.find((candidate) => candidate.code === requirement)?.features.includes(parent) ? 'tasks' : 'steps';
}

/** Puts the entries the service read under the entries of a requirement into the tree: a feature takes its tasks, a task or a Hotfix entry its steps; what was asked again and answered is no longer failed. */
function attachChildren(requirement, children) {
  for (const [code, under] of Object.entries(children)) {
    const parent = entryUnder(code, requirement);
    if (parent === undefined) continue;
    parent[underKeyOf(parent, requirement)] = under;
    state.children.failed.delete(`${requirement}|${code}`);
  }
  // The index of the tree is built from what the tree holds: it is built again now that it holds more.
  indexedTree = null;
}

/**
 * Asks for the entries under an entry that stands open and holds entries
 * that were not read yet (Plan decision 116). The asks made during one
 * drawing are gathered by the requirement they belong to and sent together
 * when the drawing is done (`flushChildren`); an entry that was asked for
 * already is not asked for again.
 */
function ensureChildren(entry) {
  const requirement = requirementCodeOf(entry);
  if (requirement === null) return;
  // An entry whose entries could not be read is not asked for again until the user asks: the line under it states why and offers the way.
  const key = `${requirement}|${entry.code}`;
  if (childrenLoaded(entry) || state.children.loading.has(key) || state.children.failed.has(key)) return;
  const asked = state.children.wanted.get(requirement) ?? new Set();
  asked.add(entry.code);
  state.children.wanted.set(requirement, asked);
}

/**
 * Sends the asks for the entries under entries that the drawing made — one
 * call per requirement — and puts what came under the entries; the page is
 * drawn again then, so that the rows under the entries follow, unless a row
 * is being dragged: a drawing would break the drag off, so it waits for the
 * end of the drag (`resumeListLoading`). An entry whose entries could not be
 * read states why under it, with the way to ask again.
 */
async function flushChildren() {
  const asked = [...state.children.wanted.entries()];
  state.children.wanted = new Map();
  if (asked.length === 0) return;
  for (const [requirement, codes] of asked) {
    // An entry asked for is known by its requirement and its code, for a code is unique inside its requirement alone, and the page may draw the entry as a copy of what the tree holds.
    for (const code of codes) state.children.loading.add(`${requirement}|${code}`);
    let answer = null;
    try {
      answer = (await api(`/tree/children?req=${encodeURIComponent(requirement)}&parents=${[...codes].map(encodeURIComponent).join(',')}`)).children ?? {};
    } catch (error) {
      for (const code of codes) state.children.failed.set(`${requirement}|${code}`, error.message);
    } finally {
      for (const code of codes) state.children.loading.delete(`${requirement}|${code}`);
    }
    if (answer !== null) attachChildren(requirement, answer);
    // An entry the answer says nothing of holds nothing: it is read, and is not asked for again — the next reading of the workspace takes it away if it is gone.
    for (const code of codes) {
      if (answer === null || answer[code] !== undefined) continue;
      const parent = entryUnder(code, requirement);
      if (parent !== undefined) parent[underKeyOf(parent, requirement)] = [];
    }
  }
  if (draggedCode !== null) {
    state.children.pendingRender = true;
    return;
  }
  state.scrollMode = 'keep';
  render();
}

/** Asks again for the entries under an entry that could not be read, and draws the page so that the ask is sent. */
function retryChildren(entry) {
  state.children.failed.delete(`${requirementCodeOf(entry)}|${entry.code}`);
  ensureChildren(entry);
  render();
}

/** A node of the compact tree that stands under a node while the entries under it are read, or states why they could not be read with the way to ask again. */
function pendingNodeOf(entry) {
  const failed = state.children.failed.get(`${requirementCodeOf(entry)}|${entry.code}`);
  const pending = failed === undefined;
  return h(
    'li',
    { class: `tree-node tree-node-pending ${pending ? 'children-loading' : 'children-failed'}`, 'data-testid': pending ? 'children-loading' : 'children-failed', 'data-code': entry.code },
    h('div', { class: 'node-main' }, pending ? [h('span', { class: 'spinner', 'aria-hidden': 'true' }), t('childrenLoading')] : [t('childrenFailed', { message: failed }), h('button', { type: 'button', class: 'btn btn-ghost hidden-note-show', 'data-testid': 'retry-children', onclick: (event) => { event.stopPropagation(); retryChildren(entry); } }, t('retry'))]),
  );
}

/**
 * The line that stands under an entry while the entries under it are read —
 * a spinner and a word — or, when they could not be read, the reason and the
 * way to ask again. It is laid out like the rows it stands for, set in by
 * the depth of those rows.
 */
function pendingRowOf(entry, depth) {
  const failed = state.children.failed.get(`${requirementCodeOf(entry)}|${entry.code}`);
  const pending = failed === undefined;
  return h(
    'li',
    { class: `hidden-note ${pending ? 'children-loading' : 'children-failed'}`, 'data-testid': pending ? 'children-loading' : 'children-failed', 'data-code': entry.code },
    h(
      'div',
      { class: 'row-main tree-grid', 'data-depth': String(depth) },
      h('span', { class: 'cell cell-select' }),
      h('span', { class: 'cell cell-order' }),
      h('span', { class: 'cell cell-type' }),
      h('span', { class: 'cell cell-code' }),
      h(
        'span',
        { class: 'cell cell-title hidden-note-text' },
        // The place of the way to fold is kept, so that the words stand where the titles of the rows under the entry do.
        h('span', { class: 'fold-space', 'aria-hidden': 'true' }),
        pending ? [h('span', { class: 'spinner', 'aria-hidden': 'true' }), t('childrenLoading')] : [t('childrenFailed', { message: failed }), h('button', { type: 'button', class: 'btn btn-ghost hidden-note-show', 'data-testid': 'retry-children', onclick: (event) => { event.stopPropagation(); retryChildren(entry); } }, t('retry'))],
      ),
    ),
  );
}

function leftOutOf(entry, children) {
  const own = ownOf(entry);
  if (children.length > 0 || own.length === 0) return {};
  return { leftOut: own, reveal: () => revealUnder(entry) };
}

/**
 * What the row of an entry that holds entries is told about them (Plan
 * decision 116): the rows under it are built only while it stands open — a
 * folded row builds none and keeps its way to fold by `expandable`, which
 * states that the entry holds entries whatever the filter leaves in (Plan
 * decision 114) —, and the line that states what the filter left out stands
 * under an open row alone. `build` makes the rows of the entries the filter
 * leaves in; `rest` is passed on to the row as it is.
 */
function underOf(entry, build, rest = {}) {
  const expandable = expandableOf(entry);
  if (isFolded(entry)) return { children: [], options: { expandable, ...rest } };
  // The entries under the entry were not read yet: they are asked for as it opens, and a line stands under it until they came (Plan decision 116).
  if (!childrenLoaded(entry)) {
    ensureChildren(entry);
    return { children: expandable ? [pendingRowOf(entry, (rest.depth ?? 0) + 1)] : [], options: { expandable, ...rest } };
  }
  const children = build();
  return { children, options: { expandable, ...leftOutOf(entry, children), ...rest } };
}

/**
 * The line that stands in the place of the entries under an entry when the
 * filters of its list left every one of them out (Plan decision 114): it
 * states how many were left out — counted by status —, and its way shows
 * them under the entry all the same. It is laid out like the rows it stands
 * for, set in by their depth, so that its words stand where their titles do.
 */
function hiddenNote(leftOut, reveal, depth) {
  const words = t('words');
  // The statuses are counted in the order the list of the statuses names them, and only those that were left out.
  const byStatus = REQUIREMENT_STATUSES.filter((status) => leftOut.some((entry) => entry.status === status)).map((status) => `${words[status]} ${leftOut.filter((entry) => entry.status === status).length}`);
  return h(
    'li',
    { class: 'hidden-note', 'data-testid': 'hidden-children-note', 'data-count': String(leftOut.length) },
    h(
      'div',
      { class: 'row-main tree-grid', 'data-depth': String(depth) },
      h('span', { class: 'cell cell-select' }),
      h('span', { class: 'cell cell-order' }),
      h('span', { class: 'cell cell-type' }),
      h('span', { class: 'cell cell-code' }),
      h(
        'span',
        { class: 'cell cell-title hidden-note-text', 'data-testid': 'hidden-children-text' },
        // The place of the way to fold is kept, so that the words stand where the titles of the rows under the entry do.
        h('span', { class: 'fold-space', 'aria-hidden': 'true' }),
        t('hiddenChildren', { count: leftOut.length, byStatus: byStatus.join(t('listSeparator')) }),
        h('button', { type: 'button', class: 'btn btn-ghost hidden-note-show', 'data-testid': 'reveal-hidden', onclick: (event) => { event.stopPropagation(); reveal(); } }, t('showHidden')),
      ),
    ),
  );
}

/**
 * An entry of the requirement as one row of its list — a feature, a task,
 * a step or a Hotfix entry — in the columns every level of the tree shares
 * (Plan decision 83): its place in its section for an entry at the top of a
 * tree alone — the others are not ordered by hand —; its code, with the way
 * to fold what stands under it before it; its title, set in by its depth; its
 * status with the mark of its review and how it is being worked on; its
 * tasks; the hours worked on it; its tokens; its duration; and the way to
 * everything else about it (`entryMenu`). A row at the top of the tree is
 * dragged onto another row of its section — above or below it — to change
 * the order, once every entry at the top of its tree is folded; it is opened
 * with a click: its document.
 */
function row(entry, level, children = [], { order = null, list = null, open = null, openFiles = null, depth = 0, href = null, leftOut = [], reveal = null, expandable = null, req = null } = {}) {
  // The row folds when entries stand under it in the data, whether the filters of its list leave them in or leave every one out: what they left out is stated by a line in their place while the row stands open (Plan decision 114). `expandable` states it for a row whose entries are not built while it is folded (Plan decision 116).
  const foldable = expandable ?? (children.length > 0 || leftOut.length > 0);
  const folded = foldable && isFolded(entry);
  const picked = state.picked.has(entry.code);
  const parts = trackingOf(entry, level);
  // How an entry in progress is being worked on is a state of the entry, not a way to act on it: it stays before its title; everything else the tracking holds stands in the menu of the row.
  const stage = parts.filter((part) => part.classList?.contains('row-stage'));
  return h(
    'li',
    {
      class: `item-row level-${level}${folded ? ' is-folded' : ''}${picked ? ' is-selected' : ''}`,
      'data-testid': 'item-row',
      'data-code': entry.code,
      'data-level': level,
      'data-picked': String(picked),
      'data-status': entry.status,
      // How the entry is being worked on — idle, active, working or stale — as the service states it; the page draws the entry tree and the list of what is next by it.
      'data-activity': entry.activity?.activity ?? 'idle',
      // The review of the entry as its document states it: a draft, pending, or confirmed — and changed after the review passed.
      'data-review': entry.review ?? null,
      // Whether the entry can be started now: the list "What is next" offers it.
      'data-ready': String(entry.ready === true),
      // Only the rows at the top of the tree are dragged, to change the order within their section — and only while every row at the top of their tree is folded.
      ...(list === null ? {} : dragSource(entry, list, { allowed: () => list.every((candidate) => !hasChildren(candidate) || isFolded(candidate)), refused: t('reorderFeaturesFolded'), req })),
      // Its document opens from its link alone; a click on the line away from its links and its controls selects the entry, or unselects it (Plan decision 99), see `rowClick`. The pick is made on the press with Ctrl or Command held (Plan decision 90), see `pickOnPress`.
      onclick: (event) => rowClick(event, entry.code),
      oncontextmenu: refuseMenuAfterPick,
    },
    h(
      'div',
      { class: 'row-main tree-grid', 'data-depth': String(depth) },
      pickCell(entry.code, picked),
      h('span', { class: 'cell cell-order', 'data-testid': 'entry-order' }, order === null ? '' : String(order)),
      // The column of the type names the level of the entry (Plan decision 88); the code stands in its own column, as a link to the document (Plan decision 98).
      h('span', { class: 'cell cell-type' }, typeLabel(level)),
      codeCell(entry, href ?? (state.selected ? routeOfEntry(state.selected, entry.code) : null), open ?? (() => showDocument(entry))),
      // The way to fold what stands under the entry comes before its words (Plan decision 88); the title follows as a link, and the ways of the entry stand at the right end of the cell, shown while the pointer is over the row (Plan decision 98). A title too long for the column is cut off with an ellipsis; its whole text is the tip of the title.
      h(
        'span',
        { class: 'cell cell-title' },
        foldable ? foldButton(entry, folded) : h('span', { class: 'fold-space', 'aria-hidden': 'true' }),
        // The link opens the document of the entry; a click on it is not a pick, and does not reach the row.
        h(
          'a',
          { class: 'entry-link', 'data-testid': 'entry-link', href: href ?? (state.selected ? routeOfEntry(state.selected, entry.code) : null), onclick: (event) => { event.preventDefault(); event.stopPropagation(); (open ?? (() => showDocument(entry)))(); } },
          h('span', { class: 'title', title: entry.title ?? undefined }, entry.title ?? t('noTitle')),
        ),
        ...stage,
        entryMenu(entry, parts, open ?? (() => showDocument(entry)), openFiles ?? (() => openFilesOf(entry))),
      ),
      h('span', { class: 'cell cell-status' }, level === 'step' ? stepState(entry) : statusLabel(entry)),
      // The review of the entry's document stands in a column of its own, which stays whatever the width (Plan decision 84).
      h('span', { class: 'cell cell-review' }, level === 'step' ? null : reviewMark(entry)),
      h('span', { class: 'cell cell-tasks' }, taskCell(entry, level)),
      h('span', { class: 'cell cell-hours', 'data-testid': 'cell-hours', title: t('statHours') }, level === 'step' || !(entry.worked > 0) ? '' : hoursText(entry.worked)),
      h('span', { class: 'cell cell-tokens', 'data-testid': 'cell-tokens', title: t('statTokensTitle') }, tokensOf(entry)),
      h('span', { class: 'cell cell-duration', 'data-testid': 'cell-duration', title: t('statDuration') }, level === 'step' || !entry.startedAt ? '' : daysText(entry.startedAt)),
    ),
    // The rows under the entry stand below its line, set in by one depth, while it is not folded; when the filters of the list left every one of them out, the line that states so stands in their place — under an open row alone (Plan decision 116).
    // The list under the row is made while the row stands open and holds something, or can be folded — the rows under it are drawn batch by batch (`drawPlanRows`, Plan decision 116), so the list is there before anything stands in it —; when the filter left every one of them out, the line that states so stands in it. A folded row builds no list at all.
    children.length > 0 || (!folded && (leftOut.length > 0 || expandable === true)) ? h('ol', { class: 'children', hidden: folded }, children.length > 0 ? children : leftOut.length > 0 ? [hiddenNote(leftOut, reveal, depth + 1)] : []) : null,
  );
}

/**
 * What a click on a row of an entry does (Plan decision 99): a click away
 * from the links — the code and the title — and from the controls — the way
 * to fold, the box, the menu — selects the entry, and a second click takes
 * the selection away. A press with Ctrl or Command held picked the entry
 * already (`pickOnPress`): its click picks nothing twice. The rows of the
 * entries under an entry lie inside its row, and their clicks bubble up to
 * it: a click that did not land on the line of this very row is that of a
 * row under it, and selects nothing here (Plan decision 101).
 */
function rowClick(event, code) {
  if (pickedOnPress) {
    pickedOnPress = false;
    return;
  }
  if (!event.currentTarget.querySelector(':scope > .row-main')?.contains(event.target)) return;
  if (event.target.closest('a, button, input, select, textarea, label')) return;
  togglePick(code);
}

/** Whether the press that was just made on a row picked its entry; the menu that press would ask for is refused while it is set. */
let pickedOnPress = false;

/**
 * What a press on a row does before its click (Plan decision 90): with Ctrl
 * or Command held, away from the link and the controls, the entry is picked
 * or unpicked at once — on macOS Ctrl+click is the way to ask for a menu and
 * no click follows, so the pick cannot wait for the click. The menu that
 * press would ask for is refused for that press alone; a right click keeps
 * its menu. Returns whether the press was a pick.
 */
function pickOnPress(event, code) {
  pickedOnPress = false;
  if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;
  const line = event.currentTarget.querySelector(':scope > .row-main');
  if (!line?.contains(event.target) || event.target.closest('button, input, select, textarea, a, label')) return false;
  event.preventDefault();
  pickedOnPress = true;
  togglePick(code);
  return true;
}

/** Refuses the menu a pick's press would ask for, and nothing else. */
function refuseMenuAfterPick(event) {
  if (!pickedOnPress) return;
  event.preventDefault();
  pickedOnPress = false;
}

// ---- The entries picked, as a table to copy or to export (Plan decision 102)

/** The columns of the table of the entries picked, by the key of their name in the language of the page: the nine columns the rows of the lists show — the place in its section and the ways are left out. */
const PICKED_COLUMNS = ['type', 'code', 'title', 'status', 'review', 'tasks', 'hours', 'tokens', 'duration'];

/**
 * What a cell of the table of the entries picked states when the entry has
 * nothing for its column (Plan decision 113): no cell is left empty, so that
 * a spreadsheet keeps its columns and an agent reads the row whole. The
 * numbers are 0, the progress of tasks 0/0, and the review of a step —
 * which has no document of its own — a dash.
 */
const FILLED_CELLS = { hours: '0', tokens: '0', duration: '0', tasks: '0/0', review: '—' };

/**
 * Every entry of the trees of the page by its code, with its level: a
 * requirement, its features, the tasks under a feature, the steps under a
 * task or a Hotfix entry, and the Hotfix entries.
 */
function entriesOfPage() {
  const entries = new Map();
  for (const requirement of state.tree?.requirements ?? []) {
    entries.set(requirement.code, { entry: requirement, level: 'req' });
    for (const feature of requirement.features ?? []) {
      entries.set(feature.code, { entry: feature, level: 'ft' });
      for (const task of feature.tasks ?? []) {
        entries.set(task.code, { entry: task, level: 'task' });
        for (const step of task.steps ?? []) entries.set(step.code, { entry: step, level: 'step' });
      }
    }
    for (const hotfix of requirement.hotfixes ?? []) {
      entries.set(hotfix.code, { entry: hotfix, level: 'hotfix' });
      for (const step of hotfix.steps ?? []) entries.set(step.code, { entry: step, level: 'step' });
    }
  }
  return entries;
}

/** The state of the review of an entry as a word — draft, pending or confirmed —, with a note when it changed after its review passed; nothing for a step. */
function reviewWordOf(entry) {
  if (entry.review === undefined || entry.review === null) return '';
  const word = t(`reviewStates.${entry.review}`) ?? entry.review;
  return entry.changed ? `${word} (${t('changedAfterReview')})` : word;
}

/** The numbers the rows of the lists state in words (Plan decision 102): the hours worked, the tokens and the days of the duration as plain numbers, so that a spreadsheet reads them as numbers. */
function numbersOf(entry, level) {
  const plain = level !== 'step';
  return {
    tasks: level === 'req' || level === 'ft' ? `${entry.progress?.tasksDone ?? doneOf(entry.tasks ?? [])}/${entry.progress?.tasks ?? liveOf(entry.tasks)}` : '',
    hours: plain && entry.worked > 0 ? hoursText(entry.worked) : '',
    tokens: entry.usage?.turns > 0 ? String(entry.usage.inputTokens + entry.usage.outputTokens) : '',
    // The duration of a requirement counts from the start of its first task, as its row in the list of a plan states it; that of another entry from its own start.
    duration: plain ? ((level === 'req' ? workOf(entry).firstStartedAt : entry.startedAt) ? daysText(level === 'req' ? workOf(entry).firstStartedAt : entry.startedAt) : '0') : '0',
  };
}

/**
 * The entries picked as a table: the nine columns of the rows of the lists,
 * named in the language of the page, and a row for every entry picked — in
 * the order the page draws them, then the ones it does not draw now —, with
 * what its row states (Plan decision 102). Returns `null` when nothing is
 * picked or the page holds no entry that is.
 */
function pickedTable() {
  if (state.picked.size === 0) return null;
  const drawn = drawnCodes();
  const codes = [...drawn.filter((code) => state.picked.has(code)), ...state.picked].filter((code, index, all) => all.indexOf(code) === index);
  const entries = entriesOfPage();
  const rows = codes.flatMap((code) => {
    const found = entries.get(code);
    if (found === undefined) return [];
    const { entry, level } = found;
    const row = [t(`types.${level}`), entry.code, entry.title ?? '', statusWordOf(entry), reviewWordOf(entry), ...Object.values(numbersOf(entry, level))];
    // A cell that states nothing takes what stands for nothing in its column (Plan decision 113).
    return [row.map((cell, at) => (String(cell).trim() === '' ? FILLED_CELLS[PICKED_COLUMNS[at]] ?? '—' : cell))];
  });
  return rows.length === 0 ? null : { columns: PICKED_COLUMNS.map((key) => t(`pickedColumns.${key}`)), rows };
}

/** A cell as text for a line of a table: no tab, no line break. */
const cellText = (value) => String(value ?? '').replace(/[\t\r\n]+/g, ' ').trim();

/** The table as text with tabs between the cells: pasted into a spreadsheet it becomes a table (Plan decision 102). */
const toTsv = ({ columns, rows }) => [columns, ...rows].map((row) => row.map(cellText).join('\t')).join('\n');

const escapeHtml = (text) => String(text ?? '').replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]);

/** The table as a page of HTML with a table in it: pasted into a spreadsheet it keeps its cells, with its head apart (Plan decision 102). */
const toHtml = ({ columns, rows }) => `<table>${[columns, ...rows].map((row, index) => `<tr>${row.map((cell) => `<${index === 0 ? 'th' : 'td'}>${escapeHtml(cellText(cell))}</${index === 0 ? 'th' : 'td'}>`).join('')}</tr>`).join('')}</table>`;

/** Whether an element is a field a person writes in: the copy of what they wrote there stays theirs (Plan decision 102). */
const isField = (element) => element?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== undefined && element?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null;

/** A cell of a line of CSV: quoted when it holds a comma, a quote or a line break, its quotes doubled (RFC 4180). */
const csvCell = (value) => { const text = cellText(value); return /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };

/** The table as a file of CSV: a line per row, the cells apart by commas, the lines ended as Windows writes them; the byte order mark at the start lets a spreadsheet read the Chinese (Plan decision 102). */
const toCsv = ({ columns, rows }) => `\uFEFF${[columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;

/** A cell of a line of Markdown: a pipe is written as a pipe that is escaped. */
const mdCell = (value) => cellText(value).replace(/\|/g, '\\|');

/** The table as a table of Markdown: a line of the names of the columns, a line that parts them from the rows, and a line per row (Plan decision 102). */
const toMarkdown = ({ columns, rows }) => [columns, columns.map(() => '---'), ...rows].map((row) => `| ${row.map(mdCell).join(' | ')} |`).join('\n') + '\n';

/** The formats the entries picked can be exported or copied in: the key of the name of the format in the language of the page, the way the text is made, the end of the file and the type of the file. */
const EXPORT_FORMATS = [
  ['csv', () => [toCsv, 'csv', 'text/csv;charset=utf-8']],
  ['markdown', () => [toMarkdown, 'md', 'text/markdown;charset=utf-8']],
];

/** The name of the file of the entries picked: the requirement or the plan the page shows, the words for the entries picked, and the day. */
function exportFileName(extension) {
  const scope = selected()?.code ?? planName(state.plan);
  const day = new Date().toISOString().slice(0, 10);
  return `${scope.replace(/[\\/:*?"<>|]/g, '-')}-${t('pickedFileName')}-${day}.${extension}`;
}

/** Saves the entries picked as a file of the format: the page makes the file, no server is asked (Plan decision 102). */
function exportPicked(format) {
  const table = pickedTable();
  if (table === null) return;
  const [, extension, type] = (EXPORT_FORMATS.find(([key]) => key === format) ?? EXPORT_FORMATS[0])[1]();
  const text = format === 'markdown' ? toMarkdown(table) : toCsv(table);
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = h('a', { href: url, download: exportFileName(extension) });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  state.exportOpen = false;
  state.scrollMode = 'keep';
  render();
  toast(t('exported', { count: table.rows.length, name: exportFileName(extension) }));
}

/** Copies the entries picked as the text of the format to the clipboard (Plan decision 102). */
async function copyPickedAs(format) {
  const table = pickedTable();
  state.exportOpen = false;
  state.scrollMode = 'keep';
  render();
  if (table === null) return;
  const written = await writeClipboard(format === 'markdown' ? toMarkdown(table) : toCsv(table));
  toast(written ? t('pickedCopied', { count: table.rows.length }) : t('notCopied'), { failure: !written });
}

/**
 * The way to export or copy the entries picked (Plan decision 102): a button
 * of the toolbar, dimmed while nothing is picked and counting the entries
 * picked otherwise, that opens a list in which every format — CSV and
 * Markdown — has the way to save a file and the way to copy the text.
 */
function exportControl() {
  const count = state.picked.size;
  const open = state.exportOpen === true;
  const label = t('exportOrCopy');
  const toggle = h('button', { type: 'button', class: 'btn btn-ghost filter-button', 'data-testid': 'export-button', 'aria-haspopup': 'true', 'aria-expanded': String(open), title: label, disabled: count === 0, onclick: (event) => { event.stopPropagation(); state.exportOpen = !open; state.nextOpen = false; state.filterOpen = false; state.treeFilterOpen = false; state.reviewFilterOpen = false; state.rowMenu = null; state.foldOpen = false; state.scrollMode = 'keep'; render(); } }, svgIcon(ICONS.copy), label, count > 0 ? h('span', { class: 'count', 'data-testid': 'export-count' }, String(count)) : null);
  if (!open) return h('div', { class: 'filter-wrap export-wrap', 'data-testid': 'export-wrap' }, toggle);
  return h(
    'div',
    { class: 'filter-wrap export-wrap', 'data-testid': 'export-wrap' },
    toggle,
    h(
      'div',
      { class: 'next-menu filter-menu export-menu', 'data-testid': 'export-menu', role: 'menu', 'aria-label': label },
      EXPORT_FORMATS.flatMap(([format]) => [
        h('div', { class: 'menu-head', 'data-testid': 'export-format', 'data-format': format, role: 'presentation' }, t(`exportFormats.${format}`)),
        menuItem(t('exportFile'), () => exportPicked(format), { icon: svgIcon(ICONS.file), testid: 'export-download', 'data-format': format }),
        menuItem(t('copyButton'), () => copyPickedAs(format), { icon: svgIcon(ICONS.copy), testid: 'export-copy', 'data-format': format }),
      ]),
    ),
  );
}

/**
 * Writes text to the clipboard for the person at the page: the copy of the
 * system writes both a plain text and a page of HTML — a spreadsheet keeps
 * the cells of the latter —; when it cannot, the plain text alone is
 * written. Returns whether something was written. `echo` tells the page
 * what was written, in a toast.
 */
async function writeClipboard(plain, html) {
  try {
    if (html !== undefined && navigator.clipboard?.write !== undefined && typeof ClipboardItem === 'function') {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([plain], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
      return true;
    }
    await navigator.clipboard.writeText(plain);
    return true;
  } catch {
    // Without the clipboard of the browser: a field that holds the text is copied the old way.
    const field = h('textarea', { class: 'visually-hidden', readonly: true, 'aria-hidden': 'true' }, plain);
    document.body.append(field);
    field.select();
    let written = false;
    try { written = document.execCommand('copy'); } catch { written = false; }
    field.remove();
    return written;
  }
}

/**
 * Copies the entries picked when the copy shortcut of the system is pressed
 * (Plan decision 102) — Ctrl or Command with C, whichever the system takes:
 * the table of the entries picked goes to the clipboard, as text with tabs
 * and as a table of HTML. A browser copies nothing on its own while no text
 * is selected, so the page does it here. The copy in a field stays the copy
 * of the field, and so does the copy of a text a person selected in the
 * page; with nothing picked the shortcut does what it would.
 */
async function copyPickedOnKey(event) {
  if (String(event.key).toLowerCase() !== 'c' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
  if (state.picked.size === 0 || isField(event.target) || isField(document.activeElement)) return;
  const selection = window.getSelection();
  if (selection !== undefined && selection.toString() !== '') return;
  const table = pickedTable();
  if (table === null) return;
  // The shortcut copies the entries, not whatever the browser would copy.
  event.preventDefault();
  const written = await writeClipboard(toTsv(table), toHtml(table));
  toast(written ? t('pickedCopied', { count: table.rows.length }) : t('notCopied'), { failure: !written });
}

/**
 * The box of the head of the column of the boxes (Plan decision 91): it shows
 * while the pointer is over the column, as the boxes of the rows do. Nothing
 * picked: ticking it picks every row the list draws. Something picked:
 * ticking it unpicks everything — in this list and in the other. It states
 * a part picked as neither ticked nor clear, as a box of a group does.
 */
function pickAllCell() {
  const drawn = drawnCodes();
  const picked = drawn.filter((code) => state.picked.has(code)).length;
  const box = h('input', { type: 'checkbox', 'data-testid': 'pick-all', checked: picked > 0 && picked === drawn.length, 'aria-label': t('pickAll'), onclick: (event) => { event.stopPropagation(); togglePickAll(); } });
  // The state of a group that is partly picked is a property of the box, not an attribute.
  box.indeterminate = picked > 0 && picked < drawn.length;
  return h('span', { class: 'cell cell-select' }, box);
}

/** The codes of the rows the tree list draws now — the ones the filters and the folding leave in. */
function drawnCodes() {
  return [...main.querySelectorAll('.tree-list [data-picked]')].map((row) => row.dataset.code);
}

/** Picks every row the list draws when nothing is picked; unpicks everything otherwise (Plan decision 91). */
function togglePickAll() {
  if (state.picked.size > 0) state.picked.clear();
  else for (const code of drawnCodes()) state.picked.add(code);
  state.scrollMode = 'keep';
  render();
}

/**
 * The box of a row of the tree lists, in the first column (Plan decision 90): it
 * shows while the pointer is over its column, and from then on while the
 * entry is picked; a click on it picks the entry or unpicks it, and does not
 * reach the row.
 */
function pickCell(code, picked) {
  return h(
    'span',
    { class: 'cell cell-select' },
    h('input', { type: 'checkbox', 'data-testid': 'pick-box', checked: picked, 'aria-label': t('pickEntry', { code }), onclick: (event) => { event.stopPropagation(); togglePick(code); } }),
  );
}

/** Picks an entry of the tree lists or unpicks it, and draws the page where it stands. */
function togglePick(code) {
  if (state.picked.has(code)) state.picked.delete(code);
  else state.picked.add(code);
  state.scrollMode = 'keep';
  render();
}

/** The label of a type, placed before the function that draws the rows. */
function typeLabel(level) {
  return withIcon({ req: 'req', ft: 'ft', task: 'task', step: 'box', hotfix: 'hotfix' }[level], t(`types.${level}`));
}

/** Whether an entry holds entries under it — tasks under a feature, steps under a task or a Hotfix entry, features under a requirement —, read already or summed by the service and not read yet (Plan decision 116). */
const hasChildren = (entry) => ['tasks', 'steps', 'features', 'hotfixes'].some((key) => (entry[key]?.length ?? 0) > 0) || pendingCountOf(entry) > 0;

/**
 * What the column of the tasks states for an entry: for a requirement or a
 * feature, how many of its tasks are done out of how many — a bar beside the
 * numbers, which the style sheet takes away when the column has no room for
 * it —; nothing for the other levels.
 */
function taskCell(entry, level) {
  if (level !== 'req' && level !== 'ft') return '';
  // The progress of a requirement or of a feature as the service summed it (Plan decision 116), without the entries that were cancelled (Plan decision 122); a feature the service summed nothing for is counted from what the page holds, the same way.
  const { tasks, tasksDone } = level === 'req' ? entry.progress : entry.progress ?? { tasks: liveOf(entry.tasks), tasksDone: doneOf(entry.tasks ?? []) };
  return h('span', { class: 'task-cell', 'data-testid': 'cell-tasks', title: t('tasks', { done: tasksDone, total: tasks }) }, tasks > 0 ? h('progress', { class: 'progress-bar', 'data-testid': 'progress-bar', max: String(tasks), value: String(tasksDone) }) : null, h('span', { class: 'task-count' }, `${tasksDone}/${tasks}`));
}

/**
 * The way to everything else about an entry, at the right end of its row: a
 * button that opens a list of what the tracking holds about the entry — its
 * estimate, the time worked on it, what it waits for — and of what can be
 * asked of it, as it stood on the line before, with the number of its files,
 * which leads to where they are shown, and the way to open its document. One
 * menu stands open at a time; a click anywhere else or the Escape key closes it.
 */
/**
 * The ways of the menu of a row that change a status — offered to a step and
 * to a requirement as to every entry (Plan decisions 92 and 93): to pause
 * an entry that is in progress or blocked, to block one that is not
 * completed — the reason is asked for —, to cancel one that is not
 * completed, and to choose a sub-status under the status the entry has, or
 * to take the sub-status away.
 */
function statusMenuItems(entry) {
  const items = [];
  const button = (action, name, ...text) => h('button', { type: 'button', class: 'with-icon stat-button action-button', 'data-testid': 'row-menu-item', 'data-action': action, 'data-code': entry.code, onclick: (event) => { event.stopPropagation(); STATUS_WAYS[action](entry); } }, svgIcon(ICONS[name]), ...text);
  if (entry.status === 'doing' || entry.status === 'blocked') items.push(button('pause', 'clock', t('actions.pause')));
  if (entry.status !== 'done' && entry.status !== 'cancelled') {
    items.push(button('block', 'warning', t('actions.block')));
    items.push(button('cancel', 'close', t('actions.cancel')));
  }
  if (Array.isArray(entry.substatuses) && entry.substatuses.length > 0) {
    items.push(h('p', { class: 'row-menu-head', 'data-testid': 'substatus-heading' }, t('substatusHeading')));
    for (const substatus of [...entry.substatuses, { code: '', text: t('substatusNone') }]) {
      items.push(h('button', { type: 'button', class: 'with-icon stat-button action-button', 'data-testid': 'substatus-option', 'data-substatus': substatus.code, 'data-code': entry.code, onclick: (event) => { event.stopPropagation(); setSubstatus(entry, substatus.code); } }, substatus.text));
    }
  }
  return items;
}

/** Asks the board to set the sub-status of an entry — the empty code takes the sub-status away; the status of the entry stays. */
const setSubstatus = (entry, code) => perform(() => api('/status', { method: 'POST', body: { code: entry.code, status: code, ...entryScope() } }), () => t(code === '' ? 'substatusCleared' : 'substatusSet', { code: entry.code }));

/** Asks the board for a status action on an entry that goes by the command layer: pause, block or cancel. */
const statusAction = (action, entry, extra = {}) => perform(() => api('/actions', { method: 'POST', body: { action, code: entry.code, ...entryScope(), ...extra } }), () => t('actionDone', { action: t(`actions.${action}`), code: entry.code }));

/** What the items of the menu of a row do: to block, the reason is asked for first; to cancel, it is confirmed first. */
const STATUS_WAYS = {
  pause: (entry) => statusAction('pause', entry),
  block: (entry) => {
    const reason = typeof window.prompt === 'function' ? window.prompt(t('blockPrompt', { code: entry.code })) : null;
    if (reason === null || reason.trim() === '') return;
    statusAction('block', entry, { reason });
  },
  cancel: (entry) => {
    if (typeof window.confirm === 'function' && !window.confirm(t('confirmCancel', { code: entry.code }))) return;
    statusAction('cancel', entry);
  },
};

function entryMenu(entry, parts, openDocument, openFiles) {
  // The number of the files is a way of the menu: it leads to the reading view, where the files of the entry are shown.
  const items = parts.filter((part) => !part.classList?.contains('row-stage') && part.dataset?.testid !== 'file-count');
  if (entry.fileCount > 0) items.push(h('button', { type: 'button', class: 'with-icon stat-button action-button', 'data-testid': 'file-count', onclick: openFiles }, svgIcon(ICONS.file), t('files', { count: entry.fileCount })));
  if (entry.path) items.push(h('button', { type: 'button', class: 'with-icon stat-button action-button', 'data-action': 'open-doc', 'data-doc-of': entry.code, onclick: () => openDocument() }, svgIcon(ICONS.file), t('openDoc')));
  return rowMenu(entry, [...items, ...statusMenuItems(entry)]);
}

/**
 * Where the open menu of a row goes, by the place of its button in the
 * window (Plan decision 100): the menu hangs below the button, flush with
 * the right end of the button and kept away from the left edge of the
 * window; when the room below is short for it and the room above is
 * larger, it hangs above the button. Its height is at most the room there
 * is on that side, and never less than `least`, so that a window too small
 * still shows the beginning of the menu. `size` is what the menu measures:
 * its width and the height it would take with no limit.
 */
function rowMenuPlace(button, size, { margin = 8, gap = 6, least = 120 } = {}) {
  const width = Math.min(size.width, window.innerWidth - 2 * margin);
  const left = Math.max(margin, Math.min(button.right - width, window.innerWidth - margin - width));
  const below = window.innerHeight - margin - button.bottom - gap;
  const above = button.top - gap - margin;
  const upwards = below < size.height && above > below;
  const room = upwards ? above : below;
  return {
    left,
    maxHeight: Math.max(least, room),
    upwards,
    top: upwards ? null : button.bottom + gap,
    bottom: upwards ? window.innerHeight - button.top + gap : null,
  };
}

/**
 * Places the open menu of a row by its button, fixed to the window so that
 * no list around the row cuts it off (Plan decision 100): called after every
 * drawing, while the page or a list in it scrolls and when the window
 * changes size. It does nothing while no menu is open.
 */
function placeRowMenu() {
  const menu = main.querySelector('[data-testid="row-menu"]');
  if (menu === null) return;
  const button = menu.closest('.row-menu-wrap').querySelector('[data-testid="row-menu-button"]').getBoundingClientRect();
  const place = rowMenuPlace(button, { width: menu.offsetWidth, height: menu.scrollHeight });
  Object.assign(menu.style, { position: 'fixed', left: `${place.left}px`, right: 'auto', top: place.top === null ? 'auto' : `${place.top}px`, bottom: place.bottom === null ? 'auto' : `${place.bottom}px`, maxHeight: `${place.maxHeight}px` });
}

/** The button at the right end of the title of a row that opens the list of its ways, and the list that hangs below it while it is open; one list stands open at a time. The button shows while the pointer is over the row, while the row is selected, while it has the focus and while its list is open (Plan decisions 98 and 99). */
function rowMenu(entry, items) {
  const open = state.rowMenu === entry.code;
  const label = t('rowMenu');
  return h(
    'div',
    { class: `row-menu-wrap${open ? ' is-open' : ''}`, 'data-testid': 'row-menu-wrap' },
    h('button', { type: 'button', class: 'icon-button row-menu-button', 'data-testid': 'row-menu-button', 'aria-haspopup': 'true', 'aria-expanded': String(open), title: label, 'aria-label': `${label} ${entry.code}`, onclick: (event) => { event.stopPropagation(); state.rowMenu = open ? null : entry.code; state.nextOpen = false; state.filterOpen = false; state.treeFilterOpen = false; state.reviewFilterOpen = false; state.foldOpen = false; state.scrollMode = 'keep'; render(); } }, svgIcon(ICONS.more)),
    open ? h('div', { class: 'next-menu row-menu', 'data-testid': 'row-menu', role: 'menu', 'aria-label': `${label} ${entry.code}` }, h('ol', { class: 'row-menu-list' }, items.map((item) => h('li', { class: 'row-menu-item' }, item)))) : null,
  );
}

/**
 * What a row at the top of the tree of a requirement does while it is dragged
 * and while such a row is dragged over it: the drag carries the code of the
 * entry, and the row takes the drop — above or below it — when the entry
 * dragged is one of its own section. A row of another section takes no drop:
 * the order changes within a section alone, for the status of an entry
 * follows the entries under it.
 */
function dragSource(entry, list, { allowed, refused, req = null } = {}) {
  return {
    onmousedown: (event) => {
      if (pickOnPress(event, entry.code)) return;
      if (!event.target.closest('button, input, select, textarea, a, label')) event.currentTarget.draggable = true;
    },
    oncontextmenu: refuseMenuAfterPick,
    ondragstart: (event) => {
      // The order changes only when the list allows it — when every row at the top of the tree is folded, so that what moves is seen as a whole; otherwise the drag does not begin, and the reason is stated.
      if (allowed !== undefined && !allowed()) {
        event.preventDefault();
        event.currentTarget.draggable = false;
        toast(refused, { failure: true });
        return;
      }
      event.dataTransfer.setData('text/plain', entry.code);
      event.dataTransfer.effectAllowed = 'move';
      event.currentTarget.classList.add('is-dragging');
      draggedCode = entry.code;
    },
    ondragend: (event) => {
      event.currentTarget.classList.remove('is-dragging');
      event.currentTarget.draggable = false;
      draggedCode = null;
      // A change that was told while the row was dragged waits for the drag to be over; so does the loading of the list (Plan decision 116).
      applyPending();
      resumeListLoading();
    },
    ondragover: (event) => {
      if (!event.dataTransfer.types.includes('text/plain')) return;
      const dragged = list.find((candidate) => candidate.code === draggedCode);
      if (!dragged || dragged.status !== entry.status) {
        event.currentTarget.classList.remove('is-drop-before', 'is-drop-after');
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const { top, bottom } = event.currentTarget.getBoundingClientRect();
      const side = event.clientY < (top + bottom) / 2 ? 'is-drop-before' : 'is-drop-after';
      if (event.currentTarget.classList.contains(side)) return;
      event.currentTarget.classList.remove('is-drop-before', 'is-drop-after');
      event.currentTarget.classList.add(side);
    },
    ondragleave: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('is-drop-before', 'is-drop-after');
    },
    ondrop: (event) => {
      event.preventDefault();
      const above = event.currentTarget.classList.contains('is-drop-before');
      event.currentTarget.classList.remove('is-drop-before', 'is-drop-after');
      // The requirement the entries are ordered in is the one its row names — in the list of a plan —, else the requirement the page shows.
      reorderEntries(list.find((candidate) => candidate.code === event.dataTransfer.getData('text/plain')) ?? null, entry, above, list, req);
    },
  };
}

/**
 * Puts the entry `dragged` above — or, with `above` false, below — the entry
 * `target` among the entries of the same status at the top of the tree, and
 * sends the order of every entry at the top to the service: the places the
 * entries of that status take stay where they are, and only which of them
 * takes each place changes. A drag that carries no entry of the list, an
 * entry dropped on itself, a target of another status, or a drop that leaves
 * the order as it is changes nothing.
 */
function reorderEntries(dragged, target, above, list, req = state.selected) {
  if (!dragged || dragged.status !== target.status || dragged.code === target.code) return;
  const same = list.filter((entry) => entry.status === dragged.status);
  const others = same.filter((entry) => entry.code !== dragged.code);
  const at = others.findIndex((entry) => entry.code === target.code) + (above ? 0 : 1);
  const ordered = [...others.slice(0, at), dragged, ...others.slice(at)];
  if (ordered.every((entry, position) => entry.code === same[position].code)) return;
  let next = 0;
  const entries = list.map((entry) => (entry.status === dragged.status ? ordered[next++].code : entry.code));
  perform(() => api('/entry-order', { method: 'POST', body: { req, entries } }), () => t('entriesReordered'));
}

/** The entries at the top of the tree of a requirement — its features and its Hotfix entries — in the order the page lists them: the order the user gave, then the others by their code; each carries the level that draws its row. */
function topEntries(requirement) {
  const entries = [...requirement.features.map((feature) => ({ ...feature, level: 'ft' })), ...requirement.hotfixes.map((entry) => ({ ...entry, level: 'hotfix' }))];
  const order = requirement.entryOrder ?? [];
  const rank = (entry) => (order.includes(entry.code) ? order.indexOf(entry.code) : order.length);
  return entries.sort((a, b) => rank(a) - rank(b) || compareText(a.code, b.code));
}

/** How two codes or words are told apart when nothing else does: by their letters, the same way in every browser. */
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The entries `shown` at the top of the tree as the sections of the list of a
 * requirement: one section for each status, in the order of `SECTION_ORDER`,
 * with a head that names the status and counts its rows; a status none of the
 * entries has is not drawn. The rows are numbered from one in their section,
 * and the entries of a feature — its tasks, and under them their steps — stand
 * below its row, folded or not as the user chose.
 */
function entrySections(all, shown) {
  const requirement = selected();
  const statuses = [...SECTION_ORDER, ...REQUIREMENT_STATUSES.filter((status) => !SECTION_ORDER.includes(status))];
  return statuses.map((status) => {
    const rows = shown.filter((entry) => entry.status === status);
    if (rows.length === 0) return null;
    const word = t('words')[status];
    return h(
      'ol',
      { class: 'list-section', 'data-testid': 'entry-section', 'data-status': status, 'aria-label': word },
      h('li', { class: 'list-section-head', 'data-testid': 'entry-section-head', 'data-status': status }, statusIcon(status, word), h('span', { class: 'list-section-title' }, word), h('span', { class: 'list-section-count' }, String(rows.length))),
      // The tasks under a feature, and the steps under a task or a Hotfix entry, follow the filter of the list as the entries at the top do (Plan decision 110); what the filter left out is stated under the entry when it left out every one (Plan decision 114); the rows under an entry are built only while it stands open (Plan decision 116).
      rows.map((entry, at) => {
        const under = hiddenUnder(entry, state.treeHidden);
        const stepRow = (step, depth) => row(step, 'step', [], { depth, href: entryAddress(requirement, step, 'step') });
        const taskRow = (task) => {
          const built = underOf(task, () => shownEntries(task.steps, under).map((step) => stepRow(step, 2)), { depth: 1 });
          return row(task, 'task', built.children, built.options);
        };
        const built = underOf(entry, () => (entry.level === 'ft' ? shownEntries(entry.tasks, under).map(taskRow) : shownEntries(entry.steps, under).map((step) => stepRow(step, 1))), { order: at + 1, list: all, depth: 0, href: entryAddress(requirement, entry, entry.level) });
        return row(entry, entry.level, built.children, built.options);
      }),
    );
  });
}


/**
 * The mark of the review of an entry on its line: whether its document is a
 * draft, waits for a review or was confirmed — and, beside it, a warning
 * when the document changed after the review passed (Plan decision 69). The
 * word of the state is the tip of the mark.
 */
function reviewMark(entry) {
  if (entry.review === undefined || entry.review === null) return null;
  return h(
    'span',
    { class: `review-mark is-${entry.review}${entry.changed ? ' is-changed' : ''}`, 'data-testid': 'review-mark', 'data-review': entry.review, 'data-changed': String(entry.changed === true), role: 'img', 'aria-label': `${wordOf(`reviewStates.${entry.review}`, entry.review)}${entry.changed ? ` — ${t('changedAfterReview')}` : ''}`, title: `${wordOf(`reviewStates.${entry.review}`, entry.review)}${entry.changed ? ` — ${t('changedAfterReview')}` : ''}` },
    entry.review === 'confirmed' ? svgIcon(ICONS.check) : h('span', { class: 'review-dot', 'aria-hidden': 'true' }, entry.review === 'pending' ? t('reviewMark.pending') : t('reviewMark.draft')),
    entry.changed ? h('span', { class: 'review-warning', 'aria-hidden': 'true' }, svgIcon(ICONS.warning)) : null,
  );
}

/** Whether a conclusion of a recorded result is the word for a passed one in a language of the page — the tool writes it in the working language of the workspace. */
function passedWord(conclusion) {
  return [...texts.tables.values()].some((table) => lookup(table, 'recordConclusions.passed') === conclusion);
}

/**
 * The recorded results of a step as they were written under it — above the
 * document of the entry that holds the step when it is opened for the step —,
 * one line for each in the order of its time: when, by whom — an agent, a
 * person or the tool that captured it —, with what conclusion and what was
 * written.
 * The record the tool captured also states its assertions, its evidence,
 * its commit and whether the working tree was clean; a record in any other
 * form is shown as it was written.
 */
function recordsOf(step) {
  // The records stand in the document in the order in which they were written, which is the order of their time.
  const records = step.records;
  return h(
    'ol',
    { class: 'records', 'data-testid': 'records', 'data-records-of': step.code, 'aria-label': t('recordsTitle', { code: step.code }) },
    records.map((record) => {
      const line = record.operator === undefined ? [record.raw] : [h('span', { class: 'record-time' }, record.time), h('span', { class: 'record-operator' }, wordOf(`recordOperators.${record.operator}`, record.operator)), h('span', { class: `record-conclusion${passedWord(record.conclusion) ? ' is-passed' : ' is-other'}`, 'data-conclusion': record.conclusion }, record.conclusion), h('span', { class: 'record-text' }, record.text)];
      const captured = record.passed === undefined ? null : h('span', { class: 'record-captured', 'data-testid': 'record-captured' }, t('recordAssertions', { passed: record.passed, total: record.total }), h('span', { class: 'record-evidence' }, record.evidence), record.commit ? h('span', { class: 'record-commit' }, record.commit) : null, h('span', { class: record.clean ? 'record-clean' : 'record-dirty' }, record.clean ? t('recordClean') : t('recordDirty')));
      // A record takes one line, however long: what does not fit is cut off, the whole of it is the tip of the line, and a click unfolds it.
      return h('li', { class: `record${record.operator === undefined ? ' is-raw' : ''}`, 'data-testid': 'record', 'data-operator': record.operator ?? 'text', title: record.raw, onclick: (event) => event.currentTarget.classList.toggle('is-open') }, h('span', { class: 'record-line' }, ...line), captured);
    }),
  );
}

/**
 * How an entry in progress is being worked on (Plan decision 64 ①), from the
 * activity the service states: `active` — an agent session executes it now,
 * or a command touched it within the last fifteen minutes — a moving icon
 * with the stage of the session and the time used; `working` — the work
 * session is open and nothing happened for a while, less than two hours —
 * a still mark with the time used and who works; `stale` — nothing happened
 * for two hours or more — a still warning with the time of the last
 * activity. An entry with no open work session states nothing: the page
 * shows it by its status alone. The time used is drawn again now and then.
 */
function activityMark(entry) {
  const activity = entry.activity?.activity;
  if (activity === undefined || activity === 'idle') return null;
  const elapsed = (Date.now() - new Date(entry.activity.startedAt).getTime()) / HOUR_MS;
  const mark = sessionMarks().get(entry.code);
  const stage = entry.activity.running && mark?.stage ? stageWord(mark.stage) : null;
  const parts = [
    h('span', { class: 'activity-icon', 'aria-hidden': 'true' }, svgIcon(activity === 'active' ? ICONS.activity : activity === 'stale' ? ICONS.warning : ICONS.clock)),
    h('span', { class: 'activity-word' }, t(`activity.${activity}`)),
    stage,
    // The time used since the work session began, for an entry that is being worked on; the moment of the last activity, for one that was left alone.
    activity === 'stale'
      ? h('span', { class: 'with-icon', 'data-testid': 'last-activity', 'data-at': entry.activity.lastActivityAt ?? entry.activity.startedAt }, svgIcon(ICONS.clock), t('lastActivity', { time: momentText(entry.activity.lastActivityAt ?? entry.activity.startedAt) }))
      : h('span', { class: 'with-icon is-working', 'data-testid': 'work-timer', 'data-started': entry.activity.startedAt }),
    entry.activity.actor && activity !== 'active' ? h('span', { class: 'activity-actor', 'data-actor': entry.activity.actor }, t('activityActor', { actor: wordOf(`actors.${entry.activity.actor}`, entry.activity.actor) })) : null,
  ].filter(Boolean);
  return h('span', { class: `activity is-${activity}${entry.activity.running ? ' is-running' : ''}`, 'data-testid': 'activity', 'data-activity': activity, role: 'img', 'aria-label': `${t(`activity.${activity}`)}${stage ? ` — ${stage}` : ''}` }, ...parts);
}

/** The word the texts of the page have for a code — `reviewStates.confirmed`, `testData.temporary` —, in the language of the page or in that of another; the code as it is written when no language has one. */
function wordOf(key, code) {
  // The language of the page first, then any other: a code is never shown where a language has a word for it.
  for (const lang of [state.lang, ...texts.tables.keys()]) {
    const value = lookup(texts.tables.get(lang) ?? {}, key);
    if (typeof value === 'string') return value;
  }
  return String(code);
}

/** A moment as the page states it — its date and its time in the language of the page; a date alone (`2026-12-23`) is stated as it was written, for it names a day and not a moment; a text that is no moment is stated as it is. */
function momentText(iso) {
  if (iso === undefined || iso === null || iso === '') return '';
  if (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? String(iso) : date.toLocaleString(state.lang ?? undefined, { dateStyle: 'short', timeStyle: 'short' });
}

/** An entry of the tree by its code — in the entries below a requirement as well; `undefined` when the tree holds none. */
function entryByCode(code) {
  for (const requirement of state.tree?.requirements ?? []) {
    const found = findEntry(requirement, code);
    if (found) return found;
  }
  return undefined;
}

/**
 * Takes what the channel told of the activity of the entries: every entry
 * named states its activity as told, and every other entry of the tree is
 * idle. The page is drawn again at once — the tree needs no polling.
 */
function applyActivity(entries) {
  // What the channel told of an entry, by its code: its activity without the code the message names it by.
  const told = new Map((entries ?? []).map(({ code, ...activity }) => [code, activity]));
  const seen = new Set();
  const visit = (entry) => {
    if (!entry || typeof entry !== 'object' || seen.has(entry)) return;
    seen.add(entry);
    for (const value of Array.isArray(entry) ? entry : Object.values(entry)) if (value && typeof value === 'object') visit(value);
    if (!Array.isArray(entry) && typeof entry.code === 'string') entry.activity = told.get(entry.code) ?? { activity: 'idle', lastActivityAt: null, startedAt: null, actor: null, running: false };
  };
  visit(state.tree?.requirements);
  state.scrollMode = 'keep';
  render();
}

/** An hour, and a day, in milliseconds. */
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// How the service names a file that is the pointer of a Git LFS object which was not downloaded.
const LFS_POINTER = 'lfs';

/** A number of hours as a line states it: up to one decimal, without a decimal point for whole hours. */
const hoursText = (hours) => String(Math.round(hours * 10) / 10);

/** A length of time as a line states it: in hours once there is an hour, in minutes below. */
function durationText(hours) {
  return hours >= 1 ? t('unitHours', { hours: hoursText(hours) }) : t('unitMinutes', { minutes: Math.max(0, Math.round(hours * 60)) });
}

/** Adds a key to a set or takes it out. */
function toggleIn(set, key) {
  if (set.has(key)) set.delete(key);
  else set.add(key);
}

/** The work session of an entry that is open: the time since it began, drawn again now and then; a session open for more than a day is pointed out. */
function workTimer(entry) {
  return h('span', { class: 'with-icon is-working', 'data-testid': 'work-timer', 'data-started': entry.workStartedAt });
}

/** Draws again the work sessions that are shown: the time since each began. */
function updateWorkTimers() {
  for (const timer of main.querySelectorAll('[data-testid=work-timer]')) {
    const hours = (Date.now() - new Date(timer.dataset.started).getTime()) / HOUR_MS;
    // What is not drawn is left out: an empty node would be written as the word for it.
    timer.replaceChildren(...[svgIcon(ICONS.clock), t('workTimer', { time: durationText(hours) }), hours >= 24 ? h('span', { class: 'is-overdue' }, t('workOvertime')) : null].filter(Boolean));
  }
}

/** The code of an entry as a request names it, with the requirement the page shows when it shows one: the codes of the entries repeat from one requirement to the next — FT03 is the code of a feature of REQ000 and of a feature of REQ003 —, so a code alone may name several entries. */
const entryQuery = (code) => `code=${encodeURIComponent(code)}${state.selected ? `&req=${encodeURIComponent(state.selected)}` : ''}`;
/** The requirement the page shows, as a request that names an entry by its code states it. */
const entryScope = () => (state.selected ? { req: state.selected } : {});

/** Copies the handover of an entry to the clipboard, for the user to give it to their own agent; the text is shown on the page as well, to be checked or copied by hand when the tab may not write to the clipboard. */
async function copyHandover(entry) {
  let text;
  try {
    ({ text } = await api(`/handover?${entryQuery(entry.code)}`));
  } catch (error) {
    toast(t('failed', { message: error.message }), { failure: true });
    return;
  }
  state.handover = { code: entry.code, text };
  showHandover();
  try {
    await navigator.clipboard.writeText(text);
    toast(t('handoverCopied', { code: entry.code }));
  } catch {
    toast(t('handoverFailed', { code: entry.code }), { failure: true });
  }
}

/** The place on the page where the handover that was copied last lies as text; it is made once and stays until the page goes. */
function handoverPanel() {
  const panel = find('[data-testid=handover-preview]');
  if (panel) return panel;
  const made = h('section', { class: 'handover-preview', 'data-testid': 'handover-preview', 'aria-label': t('handoverTitle'), hidden: true }, h('header', { class: 'handover-head' }, h('h2', {}, t('handoverTitle')), h('button', { type: 'button', class: 'icon-button', 'data-testid': 'close-handover', title: t('closeHandover'), 'aria-label': t('closeHandover'), onclick: () => { state.handover = null; showHandover(); } }, svgIcon(ICONS.close))), h('pre', { class: 'handover-text', 'data-testid': 'handover-text' }));
  document.body.append(made);
  return made;
}

/** Shows the handover that was copied last, or hides the place when none was. */
function showHandover() {
  const panel = handoverPanel();
  const text = panel.querySelector('[data-testid=handover-text]');
  if (state.handover === null) {
    panel.hidden = true;
    text.textContent = '';
    return;
  }
  text.textContent = state.handover.text;
  panel.hidden = false;
}

/** What the user can ask for on the line of a row, in the style of the statistics of tasks and steps — an icon and a text —, as a button without a border. `name` names the icon. */
function statButton(attributes, name, ...text) {
  return h('button', { type: 'button', class: 'with-icon stat-button', ...attributes }, svgIcon(ICONS[name]), ...text);
}

/**
 * The units in which a number of tokens is shortened in the language of the
 * page, from the largest down — each the size of the unit and its sign. The
 * language states them in its text `tokenUnits` as a power of ten and the
 * sign: `3:k,6:M,9:B,12:T` in English, `4:万,7:千万,8:亿,11:千亿,12:万亿`
 * in Chinese. A language that states no units takes those of another; where
 * no language states any, the count stays whole.
 */
function tokenUnits() {
  return String(t('tokenUnits'))
    .split(',')
    .map((pair) => {
      const [power, sign] = pair.split(':');
      return [10 ** Number(power), sign];
    })
    .filter(([size, sign]) => Number.isInteger(size) && size > 0 && sign)
    .sort((a, b) => b[0] - a[0]);
}

/**
 * A number of tokens as a line states it in the language of the page: whole
 * below the smallest unit, above in the largest unit it reaches with one
 * decimal — `1.2M` in English, `1.3亿` in Chinese. A value that rounds up to
 * the next unit is stated in that unit: 9 999 600 tokens are `1千万`, not
 * `1000万`.
 */
/**
 * A number of tokens as a number apart from the unit it is counted in (Plan
 * decision 109): the unit is the one of the language of the page that fits
 * the count — k, M, B and T in English; 万, 千万, 亿, 千亿 and 万亿 in
 * Chinese —, and `unit` is empty below the least of them. The count is
 * divided by a tenth of the unit, not multiplied by ten: the quotient of a
 * whole count by a whole divisor is exact where it ends in `.5`, so the
 * value rounds up exactly there.
 */
function tokensParts(count) {
  const units = tokenUnits();
  let index = units.findIndex(([size]) => count >= size);
  if (index === -1) return { number: String(count), unit: '' };
  const tenths = () => Math.round(count / (units[index][0] / 10)) / 10;
  let value = tenths();
  if (index > 0 && value * units[index][0] >= units[index - 1][0]) {
    index -= 1;
    value = tenths();
  }
  return { number: String(value), unit: units[index][1] };
}

/** A number of tokens as a line of a row states it: the number and its unit together. */
function tokensText(count) {
  const { number, unit } = tokensParts(count);
  return `${number}${unit}`;
}

/**
 * The statistic of the tokens of a usage (Plan decision 109): the number
 * alone as the value, and the name of the statistic with its unit in the
 * label — as the hours and the duration carry theirs —; nothing counted
 * states a dash under the plain name.
 */
function tokensStat(usage) {
  if (!(usage.turns > 0)) return { label: t('statTokens'), value: '—' };
  const { number, unit } = tokensParts(usage.inputTokens + usage.outputTokens);
  return { label: unit ? t('statTokensUnit', { unit }) : t('statTokens'), value: number };
}

/** A length of time in the usage of a row as a line states it: in seconds while it is under a minute — a turn of a few calls is short —, then as every length of time on the page. */
function spanOf(ms) {
  return ms < 60 * 1000 ? t('unitSeconds', { seconds: Math.round(ms / 1000) }) : durationText(ms / HOUR_MS);
}

/**
 * The usage of an entry for the line of its row — its tokens with the two
 * ways of counting the hours of an agent, each named: the time of the work
 * sessions, and the time the model calls took. The tokens are stated as a
 * total; how much of the input came from the cache, how much of the output
 * was reasoning, and how many turns and calls there were, stand in the
 * description of the element.
 */
function usageCell(entry) {
  const usage = entry.usage;
  return h(
    'span',
    { class: 'with-icon usage-cell', 'data-testid': 'usage-cell', title: t('usageDetail', { turns: usage.turns, calls: usage.calls, input: usage.inputTokens, hit: usage.cacheHitTokens, miss: usage.cacheMissTokens, output: usage.outputTokens, thinking: usage.thinkingTokens }) },
    svgIcon(ICONS.coins),
    t('usageTokens', { tokens: tokensText(usage.inputTokens + usage.outputTokens) }),
    h('span', { class: 'usage-part' }, t('usageWorked', { time: spanOf(entry.worked * HOUR_MS) })),
    h('span', { class: 'usage-part' }, t('usageModel', { time: spanOf(usage.modelMs) })),
  );
}

/**
 * What the tracking holds about an entry, for the line of its row — in the
 * style of the statistics of tasks and steps, before them: the estimate
 * and the time worked on it — a feature or a requirement states the totals
 * and the difference —, the usage of tokens and of the model calls when
 * there is any, the work session that is open, the entries it waits for —
 * with their whole chain in place on request —, the mark of an entry that
 * can be started and the way to copy the command that claims it, and the
 * files linked to it, whose number leads to the reading view where they are
 * shown. Nothing for an entry none of this is known about.
 */
function trackingOf(entry, level) {
  const whole = level === 'ft' || level === 'req';
  const parts = [];
  if (entry.estimate > 0) parts.push(h('span', { class: 'with-icon', 'data-testid': 'estimate' }, svgIcon(ICONS.clock), whole ? t('estimateTotal', { time: durationText(entry.estimate) }) : t('estimate', { time: durationText(entry.estimate) })));
  // An entry with usage states the time of its work sessions in the usage, named as such; the time worked stands alone only when there is no usage.
  if (entry.usage?.turns > 0) parts.push(usageCell(entry));
  else if (entry.worked > 0) parts.push(h('span', { class: 'with-icon', 'data-testid': 'worked' }, svgIcon(ICONS.clock), t('worked', { time: durationText(entry.worked) })));
  if (whole && entry.estimate > 0 && entry.worked > 0) {
    const difference = entry.worked - entry.estimate;
    parts.push(h('span', { class: 'with-icon', 'data-testid': 'deviation' }, t('deviation', { time: `${difference >= 0 ? '+' : '-'}${durationText(Math.abs(difference))}` })));
  }
  // An entry in progress states how it is being worked on; the time used is drawn again now and then.
  const activity = activityMark(entry);
  if (activity) parts.push(activity);
  // What an entry waits for is stated for a task, a feature or a Hotfix entry; a step takes the state of its task and states nothing of its own.
  if (entry.waiting?.length > 0 && level !== 'step') {
    // The entry waits for the first of the chain; the whole chain takes the place of the first on request.
    const shown = state.waitOpen.has(entry.code);
    parts.push(
      statButton({ 'data-testid': 'wait-for', 'aria-expanded': String(shown), onclick: (event) => { event.stopPropagation(); toggleIn(state.waitOpen, entry.code); state.scrollMode = 'keep'; render(); } }, 'flag', shown ? h('span', { 'data-testid': 'wait-chain' }, t('waitFor', { code: entry.waiting.join(' ← ') })) : t('waitFor', { code: entry.waiting[0] })),
    );
  }
  if (entry.ready) {
    parts.push(readyMark(entry));
    parts.push(statButton({ 'data-testid': 'copy-handover', onclick: (event) => { event.stopPropagation(); copyHandover(entry); } }, 'copy', t('copyHandover')));
  } else if (activity) {
    // An entry that is being worked on can be handed over as well — to another agent, or to go on with it elsewhere.
    parts.push(statButton({ 'data-testid': 'copy-handover', onclick: (event) => { event.stopPropagation(); copyHandover(entry); } }, 'copy', t('copyHandover')));
  }
  parts.push(...actionsOf(entry, level));
  // The number of the files leads to the reading view, where the files of the entry are shown as child nodes of its node.
  if (entry.fileCount > 0) parts.push(statButton({ 'data-testid': 'file-count', onclick: (event) => { event.stopPropagation(); openFilesOf(entry); } }, 'file', t('files', { count: entry.fileCount })));
  return parts;
}

/**
 * What the sessions of the board mean for the entries of the tree, by code:
 * a session that waits or runs locks its entry, the entries above it and
 * the entries under it, and states the stage it is in; a session that ended
 * as refused and waits for the person to choose marks its entry as refused.
 * The marks are read from the sessions and the tree as they were read last,
 * and are made once for both.
 */
let markedWith = null;
let marks = new Map();
function sessionMarks() {
  if (markedWith === state.sessions && indexedTree === state.tree) return marks;
  markedWith = state.sessions;
  marks = new Map();
  const put = (code, mark) => {
    // A lock outranks a refusal: an entry that is locked states the stage of the session that locks it.
    if (!marks.has(code) || marks.get(code).locked === false) marks.set(code, mark);
  };
  const groups = state.sessions?.groups ?? { queued: [], running: [], ended: [] };
  for (const session of [...groups.queued, ...groups.running]) {
    const found = entryOf(session.itemId);
    if (!found) continue;
    const mark = { locked: true, stage: session.status === 'queued' ? 'waiting' : session.stage, sessionId: session.id };
    // The entry, the entries above it, and the entries under it.
    for (let above = found; above; above = entryOf(above.parent?.id)) put(above.entry.code, mark);
    for (const under of indexed.values()) {
      for (let node = under; node; node = entryOf(node.parent?.id)) {
        if (node.entry.id === found.entry.id) {
          put(under.entry.code, mark);
          break;
        }
      }
    }
  }
  for (const session of groups.ended) {
    if (session.outcome !== 'rejected' || !session.attention) continue;
    const found = entryOf(session.itemId);
    if (found) put(found.entry.code, { locked: false, stage: 'rejected', sessionId: session.id });
  }
  return marks;
}

/** The word for the stage of a session as a row states it: waiting for a place, being assessed, waiting for the person, being written, or refused. */
function stageWord(stage) {
  return stage === 'waiting' ? t('sessionStates.queued') : stage === 'rejected' ? t('sessionStates.rejected') : t(`stages.${stage}`);
}

/**
 * What a person can ask for on the line of a row, in the style of the
 * statistics of tasks and steps: to start an entry that can be started now,
 * to have an agent look at one that cannot, and to complete one that is not
 * completed — each a button of the interface, never a change written here.
 * An entry a session locks offers no action and states the stage of that
 * session instead; a refused one states that as well, beside its actions.
 */
function actionsOf(entry, level) {
  const mark = sessionMarks().get(entry.code);
  const parts = [];
  // An entry an agent is working on — a session that executes or drafts — states that; any other locked entry states the stage of the session that locks it.
  if (mark) parts.push(h('span', { class: 'with-icon row-stage', 'data-testid': 'session-stage', 'data-stage': mark.stage, 'data-session': mark.sessionId }, svgIcon(ICONS.clock), mark.stage === 'executing' ? t('agentWorking') : stageWord(mark.stage)));
  const button = (action, name, ...text) =>
    h('button', { type: 'button', class: 'with-icon stat-button action-button', 'data-testid': 'action-button', 'data-action': action, 'data-code': entry.code, disabled: mark?.locked === true, title: mark?.locked === true ? t('sessionLocks') : undefined, onclick: (event) => { event.stopPropagation(); triggerAction(action, entry); } }, svgIcon(ICONS[name]), ...text);
  // To start is offered for an entry of the list "What is next" alone; any other entry that is not completed can be looked at by an agent.
  if (entry.ready) parts.push(button('start', 'play', t('actions.start')));
  else if (entry.status === 'todo' || entry.status === 'blocked') parts.push(button('analyze', 'code', t('analyze')));
  // The proposal actions: the analysis of dependencies reads the document of a feature, so it stands on a feature that is not completed; the alignment of progress is for an entry in progress, whose steps may be ahead of its status.
  if (level === 'ft' && entry.status !== 'done' && entry.status !== 'cancelled') parts.push(button('analyze-deps', 'list', t('actions.analyze-dependencies')));
  if (entry.status === 'doing') parts.push(button('align', 'tag', t('actions.align-progress')));
  if (entry.status === 'todo' || entry.status === 'doing' || entry.status === 'blocked') parts.push(button('complete', 'check', t('actions.complete')));
  // The execution actions: an agent carries out a task or a feature that is not completed from its first step that is not completed; a feature whose tasks are not worked out yet has them drafted — the Hotfix record of a requirement is drafted from the toolbar of the requirement.
  const open = entry.status !== 'done' && entry.status !== 'cancelled';
  if (open && (level === 'task' || level === 'ft' || level === 'hotfix')) parts.push(button('execute', 'code', t('actions.execute')));
  if (open && level === 'ft' && (entry.progress ? entry.progress.tasks : entry.tasks?.length) === 0) parts.push(button('draft', 'file', t('actions.draft')));
  return parts;
}

/** Asks the board for a status action on an entry: one the board can carry out at once is done when the answer comes, any other starts a session an agent assesses. Either way a message says so, and the page is not covered by a dialog. */
const triggerAction = (action, entry) => perform(() => api('/actions', { method: 'POST', body: { action, code: entry.code, ...entryScope() } }), (answer) => (answer.direct ? t('actionDone', { action: actionName(action), code: entry.code }) : t('actionSubmitted', { action: actionName(action), code: entry.code })));

/** How the page names an action in a message: the actions of the list of actions by their name, and the two the page asks for under another name — the analysis an agent is asked for, and the analysis of dependencies. */
const NAMED = { analyze: 'analyze', 'analyze-deps': 'analyze-dependencies', align: 'align-progress' };

/** The name of an action as the page states it in a message: the analysis an agent is asked for, or the action of the list of actions. */
const actionName = (action) => (NAMED[action] === 'analyze' ? t('analyze') : t(`actions.${NAMED[action] ?? action}`));

/**
 * Starts the entries that were ticked in the list "What is next", one after
 * the other: each takes the fast lane of the board — the board carries it
 * out at once and no agent is asked —, and the requests name one batch, so
 * that an entry that needs an agent after all joins the same batch. The
 * ticked entries that could not be started stay ticked and are named.
 */
async function startSelected() {
  const codes = [...state.nextSelected];
  if (codes.length === 0) return;
  const batch = `batch-${Date.now().toString(36)}`;
  const notStarted = [];
  state.writing += 1;
  try {
    for (const code of codes) {
      try {
        await api('/actions', { method: 'POST', body: { action: 'start', code, batch, ...entryScope() } });
      } catch {
        notStarted.push(code);
      }
    }
    await load();
  } catch (error) {
    toast(t('failed', { message: error.message }), { failure: true });
    return;
  } finally {
    state.writing -= 1;
  }
  for (const code of codes) if (!notStarted.includes(code)) state.nextSelected.delete(code);
  render();
  toast(notStarted.length === 0 ? t('startedSelected', { count: codes.length }) : t('startedSome', { count: codes.length - notStarted.length, failed: notStarted.join(', ') }), { failure: notStarted.length > 0 });
  applyPending();
}

/** Opens the reading view on an entry with the files linked to it shown as child nodes of its node: the way from the number of the files in the list. */
function openFilesOf(entry) {
  state.filesOpen.add(entry.code);
  state.browser = false;
  showDocument(entry);
}

/** The mark of an entry that can be started now — one of the entries of the list "What is next": a small triangle, named for the page. */
function readyMark(entry) {
  return h('span', { class: 'with-icon ready-mark', 'data-testid': 'ready-mark', role: 'img', 'aria-label': t('readyMark'), title: t('readyMark'), 'data-code': entry.code }, svgIcon(ICONS.play));
}

/**
 * The entries that can be started now — as the `next` command lists them,
 * in the order of their priority — behind a button of the toolbar of the
 * requirement: the button counts them, and the list hangs open below it
 * while it is asked for, by feature. The list is that of the whole
 * workspace; it does not follow the requirement of the page nor the entry
 * selected. An entry in progress is not listed, so that two agents do not
 * claim the same entry.
 */
function nextControl(requirement) {
  const entries = state.tree?.next ?? [];
  return h(
    'div',
    { class: 'next-wrap', 'data-testid': 'next-wrap' },
    h('button', { type: 'button', class: 'btn next-button', 'data-testid': 'next-button', 'aria-haspopup': 'true', 'aria-expanded': String(state.nextOpen), title: t('nextTitle'), onclick: (event) => { event.stopPropagation(); state.nextOpen = !state.nextOpen; state.scrollMode = 'keep'; render(); } }, svgIcon(ICONS.flag), t('nextTitle'), h('span', { class: 'next-count', 'data-testid': 'next-count' }, String(entries.length))),
    state.nextOpen ? nextMenu(entries, requirement) : null,
  );
}

/**
 * The list of the entries that can be started now, as it hangs below the
 * button of the toolbar — by the feature the entries belong to, for the
 * list goes down to the features only: one line for each feature, with the
 * number of its tasks that can be started, the plan its requirement is in
 * — and that requirement when it is not the one of the page —, and what
 * those tasks depend on; a Hotfix entry, which has no feature above it,
 * stands for itself. A click opens the page of the feature, where its tasks
 * that can be started are marked. Under each feature stand its entries that
 * can be started, each with a box to tick it and the way to copy its
 * handover; the entries that are ticked are started together by the button
 * at the end of the list, each through the fast lane of the board.
 */
function nextMenu(entries, requirement) {
  if (entries.length === 0) return h('div', { class: 'next-menu', 'data-testid': 'next-menu', role: 'menu', 'aria-label': t('nextTitle') }, h('p', { class: 'next-empty' }, t('nextEmpty')));
  const groups = new Map();
  for (const entry of entries) {
    const owner = state.tree.requirements.find((candidate) => findEntry(candidate, entry.code)) ?? null;
    const feature = owner ? parentOf(owner, findEntry(owner, entry.code)) : null;
    const key = feature?.code ?? entry.code;
    const group = groups.get(key) ?? { code: key, title: feature?.title ?? entry.title, count: 0, plan: entry.plan, elsewhere: owner && owner.code !== requirement.code ? owner.code : null, estimate: 0, depends: [], entries: [] };
    group.count += 1;
    group.estimate += entry.estimate ?? 0;
    group.entries.push(entry);
    for (const code of entry.depends ?? []) if (!group.depends.includes(code)) group.depends.push(code);
    groups.set(key, group);
  }
  const selected = state.nextSelected.size;
  return h(
    'div',
    { class: 'next-menu', 'data-testid': 'next-menu', role: 'menu', 'aria-label': t('nextTitle') },
    h('p', { class: 'next-order' }, t('nextOrder')),
    h(
      'ol',
      { class: 'next-list' },
      [...groups.values()].map((group) =>
        h(
          'li',
          { class: 'next-item', 'data-testid': 'next-item', 'data-code': group.code },
          h('button', { type: 'button', class: 'link next-open', role: 'menuitem', onclick: () => { state.nextOpen = false; openNext(group.code); } }, h('span', { class: 'code' }, group.code), h('span', { class: 'title' }, group.title ?? t('noTitle'))),
          h('span', { class: 'next-meta' }, [group.count > 1 ? t('readyTasks', { count: group.count }) : null, group.elsewhere, group.plan ?? t('unscheduled'), group.estimate > 0 ? t('estimate', { time: durationText(group.estimate) }) : null, group.depends.length > 0 ? t('dependsOn', { codes: group.depends.join(', ') }) : null].filter(Boolean).map((part) => h('span', {}, part))),
          // The entries of the feature that can be started: a box to tick, the code and the title, and the way to copy the handover.
          h(
            'ul',
            { class: 'next-entries' },
            group.entries.map((entry) =>
              h(
                'li',
                { class: 'next-entry', 'data-testid': 'next-entry', 'data-code': entry.code, 'data-activity': entryByCode(entry.code)?.activity?.activity ?? 'idle' },
                h('input', { type: 'checkbox', class: 'next-select', 'data-testid': 'next-select', 'data-code': entry.code, 'aria-label': t('nextSelect', { code: entry.code }), checked: state.nextSelected.has(entry.code), onclick: (event) => event.stopPropagation(), onchange: (event) => toggleNext(entry.code, event.target.checked) }),
                h('span', { class: 'code' }, entry.code),
                h('span', { class: 'title' }, entry.title ?? t('noTitle')),
                // An entry of the list that is in progress states how it is being worked on, as the tree does.
                activityMark(entryByCode(entry.code) ?? {}),
                statButton({ 'data-testid': 'copy-handover', onclick: (event) => { event.stopPropagation(); copyHandover(entry); } }, 'copy', t('copyHandover')),
              ),
            ),
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'next-actions' },
      h('button', { type: 'button', class: 'btn next-start', 'data-testid': 'start-selected', disabled: selected === 0, onclick: (event) => { event.stopPropagation(); startSelected(); } }, svgIcon(ICONS.play), t('startSelected'), selected > 0 ? h('span', { class: 'next-count' }, String(selected)) : null),
    ),
  );
}

/** Ticks or unticks an entry of the list "What is next" for starting it together with the others; the list itself stays as it is. */
function toggleNext(code, ticked) {
  if (ticked) state.nextSelected.add(code);
  else state.nextSelected.delete(code);
  // Only the list is drawn again, so that the boxes the user ticked keep their place.
  const menu = main.querySelector('[data-testid=next-menu]');
  if (menu) menu.replaceWith(nextMenu(state.tree?.next ?? [], selected()));
  const start = main.querySelector('[data-testid=start-selected]');
  if (start) {
    start.disabled = state.nextSelected.size === 0;
    start.replaceChildren(svgIcon(ICONS.play), t('startSelected'), state.nextSelected.size > 0 ? h('span', { class: 'next-count' }, String(state.nextSelected.size)) : null);
  }
}

/** Opens the page of an entry that can be started, in the requirement it belongs to. */
function openNext(code) {
  for (const requirement of state.tree.requirements) {
    if (findEntry(requirement, code)) {
      navigate(routeOfEntry(requirement.code, code));
      return;
    }
  }
}

// ---- Scrolling of the view of a requirement

/** Scrolls the page without taking it for a move of the user: the scroll events this causes are expected. */
function scrollProgrammatically(change) {
  state.programmaticScroll += 1;
  change();
  clearTimeout(state.programmaticTimer);
  state.programmaticTimer = setTimeout(() => {
    state.programmaticScroll = 0;
  }, 250);
}

/**
 * How much of the top of the page is covered when the page stands at
 * `scrollTop`: the bar of one line that takes the place of the head of the
 * requirement, and below it the toolbar — which sticks below that bar and
 * stays in the page however far it scrolls. The bar takes the place of the
 * head from the moment the toolbar sticks, once what is left of the head is
 * as high as the bar, so that the two change places without a gap. What the
 * page scrolls to has to stay below both.
 */
function barHeight(scrollTop) {
  const head = main.querySelector('.detail-head');
  const bar = main.querySelector('[data-testid=compact-head]');
  const toolbar = main.querySelector('.req-toolbar');
  return head && bar && toolbar && scrollTop >= head.offsetHeight - bar.offsetHeight - 1 ? bar.offsetHeight + toolbar.offsetHeight : 0;
}

/** Shows the bar of the requirement from the moment the toolbar sticks below it, and hides it again at the top of the page; what sticks in the page follows both. */
function updateCompactHead() {
  // The plan page has no bar of one line: what sticks in the page stays at the top of it.
  if (main.querySelector('[data-testid=compact-head]') === null) {
    main.style.setProperty('--compact-top', '0px');
    main.style.removeProperty('--pane-room');
    state.compactShown = false;
    return;
  }
  state.compactShown = barHeight(main.scrollTop) > 0;
  const height = barHeight(main.scrollTop);
  main.querySelector('[data-testid=compact-head]')?.classList.toggle('is-shown', height > 0);
  main.style.setProperty('--compact-top', `${height}px`);
  // The tree at the left of a document ends above the foot of the page, with its foot in sight: how far its top is below the top of what is visible states how tall it may be.
  const pane = main.querySelector('.tree-pane:not(.plan-pane)');
  const top = pane ? Math.max(height, Math.round(pane.getBoundingClientRect().top - main.getBoundingClientRect().top)) : 0;
  if (pane) main.style.setProperty('--pane-room', `${Math.max(120, main.clientHeight - top)}px`);
  else main.style.removeProperty('--pane-room');
}

/** Where the page stands before it is drawn again: the row the user works on, or else the first row in view, with its distance from the top of the page. */
function captureAnchor() {
  const top = main.getBoundingClientRect().top;
  const rows = [...main.querySelectorAll('[data-testid=item-row]')].filter((row) => !row.closest('[hidden]'));
  const active = document.activeElement?.closest?.('[data-testid=item-row]');
  const row = rows.includes(active) ? active : rows.find((candidate) => candidate.getBoundingClientRect().bottom > top);
  return { code: row?.dataset.code ?? null, offset: row ? row.getBoundingClientRect().top - top : 0, scrollTop: main.scrollTop };
}

/** Puts the page back where it stood before it was drawn again, with the anchored row at the same distance from the top. */
function restoreAnchor(anchor) {
  const row = anchor.code === null ? null : [...main.querySelectorAll(`[data-testid=item-row][data-code="${anchor.code}"]`)].find((candidate) => !candidate.closest('[hidden]'));
  if (!row) {
    scrollProgrammatically(() => {
      main.scrollTop = anchor.scrollTop;
    });
    return;
  }
  const top = row.getBoundingClientRect().top - main.getBoundingClientRect().top;
  scrollProgrammatically(() => {
    main.scrollTop += top - anchor.offset;
  });
}

/** Opens the document of a requirement — its Plan — or of one of its entries with the application the system opens documents with; the path is stated either way. The page itself shows a document beside the tree of the entries (`showDocument`). */
async function openDocument(code) {
  try {
    const result = await api('/open', { method: 'POST', body: { req: state.selected, ...(code === undefined ? {} : { code }) } });
    toast(result.opened ? t('opened', { path: result.path }) : t('notOpened', { path: result.path }));
  } catch (error) {
    toast(t('failed', { message: error.message }), { failure: true });
  }
}

/** Opens a file of the requirement suites with the application the system opens files of its kind with; the path is stated either way. */
async function openPath(path) {
  try {
    const result = await api('/open', { method: 'POST', body: { path } });
    toast(result.opened ? t('opened', { path: result.path }) : t('notOpened', { path: result.path }));
  } catch (error) {
    toast(t('failed', { message: error.message }), { failure: true });;
  }
}

/** Copies the path of a document; a tab that may not write to the clipboard states the path instead. */
async function copyPath(path) {
  try {
    await navigator.clipboard.writeText(path);
    toast(t('copied', { path }));
  } catch {
    toast(t('notOpened', { path }));
  }
}

/**
 * The view of one requirement: its head — the code, the plan it is in, the
 * title with the status beside it, and the statistics of the requirement —,
 * the toolbar, and below them the reading view: the tree of its entries at
 * the left and its document at the right — the Plan when the requirement is
 * opened, the document of an entry once one is opened. The list of the entries
 * by sections, which stood in place of the reading view while no document was
 * open, is no more (Plan decision 125). Once the head has scrolled away, a bar
 * of one line takes its place that states the same.
 */
function detailView(requirement) {
  const stats = requirementStats(requirement);
  return h(
    'section',
    { class: 'detail', 'data-testid': 'detail', 'data-req': requirement.code },
    // Once the head has scrolled away, a bar of one line takes its place. It stands first, so that it is at the top of the page whenever it is shown; it keeps the statistics, so that they stay in sight.
    h(
      'div',
      { class: `compact-head${state.compactShown ? ' is-shown' : ''}`, 'data-testid': 'compact-head' },
      h('button', { type: 'button', class: 'btn btn-ghost', 'aria-label': t('back'), title: t('back'), onclick: () => backToPlan() }, svgIcon(ICONS.back)),
      h('span', { class: 'head-code' }, requirement.code),
      h('h2', {}, h('span', { class: 'title-text' }, requirement.title ?? t('noTitle')), statusBadge(requirement)),
      h('ul', { class: 'workspace-stats compact-stats', 'data-testid': 'compact-stats' }, stats.map(([icon, label, value, attributes]) => compactStat(icon, label, value, attributes))),
    ),
    h(
      'header',
      // The head of the requirement is drawn like the head of the plan page: the code and the plan it is in, the title with the status beside it, and at the right the statistics of the requirement.
      { class: 'detail-head workspace-head' },
      h('button', { type: 'button', class: 'btn btn-ghost', 'data-testid': 'back', onclick: () => backToPlan() }, svgIcon(ICONS.back), t('back')),
      h(
        'div',
        { class: 'detail-title' },
        h('div', { class: 'card-code' }, withIcon('req', requirement.code), h('span', { class: 'visually-hidden' }, '·'), withIcon('plan', `${t('inPlan')} ${requirement.backlog?.name ?? t('unscheduled')}`)),
        h('h1', {}, h('span', { class: 'title-text' }, requirement.title ?? t('noTitle')), statusBadge(requirement)),
      ),
      h('ul', { class: 'workspace-stats', 'data-testid': 'requirement-stats' }, stats.map(([icon, label, value, attributes]) => stat(icon, label, value, attributes))),
    ),
    // The tools of the requirement and the ways of folding stand in a toolbar of their own, below the head: the head keeps the title and the status only. The toolbar sticks below the bar of one line, so that the ways of folding stay at hand however far the page scrolls.
    requirementToolbar(requirement),
    readingView(requirement),
  );
}

/** The status of a requirement as a label beside its title, in the head and in the bar of one line: it states the status and does not change it. */
function statusBadge(requirement) {
  return h('span', { class: `req-status status-${requirement.status}`, 'data-testid': 'req-status' }, statusIcon(requirement.status, `${requirement.symbol} ${statusWordOf(requirement)}`), statusWordOf(requirement));
}

/** The entries at the top of the tree the list of a requirement shows: those whose status and whose state of review the user did not leave out. */
/**
 * The entries a list draws among `entries` (Plan decision 110): the ones
 * whose status is not left out by the filter of the list — `hidden` is the
 * statuses it leaves out: of the tree of a requirement, or of the list of a
 * plan —, and whose state of review is not left out either. It is applied to
 * the entries at the top of a tree and to those under them alike, as every
 * entry takes the same statuses (Plan decision 92).
 */
/** The entries of a list its filters leave in: those of a status left out, or of a state of the review left out, are not shown — unless everything under an entry is shown all the same (`ALL_SHOWN`, Plan decision 114). */
const shownEntries = (entries, hidden = state.treeHidden) => (hidden === ALL_SHOWN ? [...entries] : entries.filter((entry) => !hidden.has(entry.status) && !state.reviewHidden.has(entry.review ?? 'none')));

/** One statistic on one line, as the bar of one line states it: the name with the picture of what is counted, then the number. */
function compactStat(icon, label, value, attributes = {}) {
  return h('li', { class: 'stat', 'data-testid': 'stat', 'data-stat': label, ...attributes }, h('span', { class: 'stat-label' }, svgIcon(ICONS[icon]), label), h('span', { class: 'stat-value' }, String(value)));
}

/**
 * The Hotfix entries of a requirement as one node that folds like the
 * others: its name is the key of the choice the user makes for it, and it
 * counts as done — folded by the mode that folds what is done — when every
 * entry of it is.
 */
function hotfixGroupOf(requirement) {
  const group = { code: 'HOTFIX', status: requirement.hotfixes.length > 0 && requirement.hotfixes.every((entry) => entry.status === 'done') ? 'done' : 'todo' };
  return { ...group, folded: isFolded(group) };
}

// ---- The toolbar of the requirement and the reading view

/**
 * The toolbar below the head of the requirement, in the reading view: the
 * three ways of folding the tree of the entries at the left, the way to the
 * entries that can be started now, the way to have the Hotfix record drafted,
 * and the tools of the requirement at the right: its document, the way to
 * copy the path of that document and the way to browse its files. The filters
 * of the list that stood here — by status and by the state of the review —
 * went with the list (Plan decision 125); the entries are filtered in the
 * plan view. Its buttons look like the buttons of the toolbar of the list of
 * a plan.
 */
function requirementToolbar(requirement) {
  return h(
    'div',
    { class: 'req-toolbar', 'data-testid': 'req-toolbar', role: 'toolbar', 'aria-label': t('toolbar') },
    h('div', { class: 'icon-group', role: 'group', 'aria-label': t('folding') }, foldButtonIcon('fold-all', 'foldAll', 'all'), foldButtonIcon('expand-all', 'expandAll', 'none'), foldButtonIcon('fold-done', 'foldDone', 'done')),
    nextControl(requirement),
    // The Hotfix record of the requirement is drafted by an agent: its way stands here once, for the record is the requirement's and not an entry's.
    requirement.reserved ? null : h('button', { type: 'button', class: 'btn btn-ghost', 'data-testid': 'action-button', 'data-action': 'draft', 'data-code': requirement.code, title: t('draftTitle'), onclick: (event) => { event.stopPropagation(); triggerAction('draft', requirement); } }, svgIcon(ICONS.file), t('actions.draft')),
    h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'btn btn-ghost', 'data-testid': 'open-plan', onclick: () => openPlanOf(requirement) }, svgIcon(ICONS.file), t('openDoc')),
    h('button', { type: 'button', class: 'btn btn-ghost', 'data-testid': 'copy-plan-path', onclick: () => copyPath(requirement.path) }, svgIcon(ICONS.copy), t('copyPath')),
    exportControl(),
    h('button', { type: 'button', class: 'btn btn-ghost', 'data-testid': 'file-browser', 'aria-pressed': String(state.browser), onclick: (event) => (isEcho(event) ? undefined : toggleBrowser(requirement)) }, svgIcon(ICONS.folder), t('browseFiles')),
  );
}

/**
 * The way to choose the states of the review the list of a requirement shows:
 * a button of the toolbar that opens a list of every state with a box before
 * it — a state whose box is not ticked is left out of the list. Every state is
 * shown until the user leaves one out; the choice is kept on this browser.
 */
function reviewFilter(entries) {
  const label = t('reviewFilter');
  return h(
    'div',
    { class: 'filter-wrap', 'data-testid': 'review-filter' },
    h('button', { type: 'button', class: 'btn btn-ghost filter-button', 'data-testid': 'review-filter-button', 'aria-haspopup': 'true', 'aria-expanded': String(state.reviewFilterOpen), 'aria-pressed': String(state.reviewHidden.size > 0), 'data-filter': state.reviewHidden.size === 0 ? 'default' : 'custom', title: label, onclick: (event) => { event.stopPropagation(); toggleFilterMenu('reviewFilterOpen'); } }, svgIcon(ICONS.boxChecked), label),
    state.reviewFilterOpen
      ? h(
          'div',
          { class: 'next-menu filter-menu', 'data-testid': 'review-filter-menu', role: 'group', 'aria-label': label },
          REVIEW_STATES.map((review) => {
            const word = wordOf(`reviewStates.${review}`, review);
            return h(
              'label',
              { class: 'filter-item', 'data-testid': 'review-filter-item', 'data-review': review },
              h('input', { type: 'checkbox', 'data-testid': 'review-filter-box', checked: !state.reviewHidden.has(review), onchange: (event) => { event.stopPropagation(); toggleReviewFilter(review, event.target.checked); } }),
              h('span', { class: 'review-mark-mini', 'aria-hidden': 'true' }, review === 'confirmed' ? svgIcon(ICONS.check) : h('span', { class: 'review-dot' }, review === 'pending' ? t('reviewMark.pending') : t('reviewMark.draft'))),
              h('span', { class: 'filter-word' }, word),
              h('span', { class: 'filter-count' }, String(entries.filter((entry) => entry.review === review).length)),
            );
          }),
        )
      : null,
  );
}

/** Shows the entries whose document is in a state of the review in the list of a requirement, or leaves them out, and keeps the choice on this browser; a change ends the showing of what the filters left out under an entry (Plan decision 114). */
function toggleReviewFilter(review, shown) {
  if (shown) state.reviewHidden.delete(review);
  else state.reviewHidden.add(review);
  state.revealed.clear();
  storeList(CONFIG.reviewFilterKey, state.reviewHidden);
  render();
}

/** Opens one of the lists that hang below a button of a toolbar — the statuses of a plan, the statuses of the entries of a requirement or the states of their review — and closes the others; a second click closes it. */
function toggleFilterMenu(name) {
  for (const key of ['filterOpen', 'treeFilterOpen', 'reviewFilterOpen']) state[key] = key === name ? !state[key] : false;
  state.foldOpen = false;
  state.rowMenu = null;
  state.scrollMode = 'keep';
  render();
}

// ---- The reading view: the tree of the entries and the document

/**
 * The compact tree at the left of the reading view. It shows one of two
 * things, as the head lets the user choose: the entries of the requirement
 * — each on one line, which opens its document at the entry's place when it
 * is clicked —, or the files of the requirement as a tree of its directory.
 * The way "Browse the files" of the toolbar shows the second; the way back
 * to the list shows the first again. Its divider at the right is dragged to
 * change how wide it is.
 */
function treePane(requirement) {
  // The nodes under a node are built only while it stands open, or while it lies on the path of the entry whose document is shown — that entry has to be in the tree to be marked as the current one (Plan decision 116).
  const path = currentPath(requirement);
  const nodeOf = (entry, level) => {
    const read = (level === 'ft' ? entry.tasks : entry.steps) !== undefined;
    const own = read ? (level === 'ft' ? entry.tasks : entry.steps) : [];
    const opened = path.has(entry.code);
    // The entries under the node that were not read yet are summed by the service: the node folds all the same (Plan decision 116).
    const pending = read ? 0 : Object.values(entry.byStatus ?? {}).reduce((sum, count) => sum + count, 0);
    const shown = !isFolded(entry) || opened;
    // The entries are asked for as the node is shown open; a node that waits for them stands under it until they came.
    if (shown && !read && pending > 0) ensureChildren(entry);
    const children = !shown ? [] : !read ? (pending > 0 ? [pendingNodeOf(entry)] : []) : own.map((child) => nodeOf(child, level === 'ft' ? 'task' : 'step'));
    return treeNode(entry, level, children, { expandable: own.length > 0 || pending > 0, opened });
  };
  const nodes = requirement.features.map((feature) => nodeOf(feature, 'ft'));
  const hotfixes = requirement.hotfixes.map((entry) => nodeOf(entry, 'hotfix'));
  // The group of the Hotfix entries stands open when the entry shown lies under it, however it was folded.
  const hotfixGroup = { ...hotfixGroupOf(requirement), folded: hotfixGroupOf(requirement).folded && !requirement.hotfixes.some((entry) => path.has(entry.code)) };
  return h(
    'aside',
    { class: `tree-pane${state.browser ? ' is-files' : ''}`, 'data-testid': 'tree-pane', 'data-mode': state.browser ? 'files' : 'entries' },
    h(
      'header',
      { class: 'tree-pane-head' },
      // The two ways of the tree stand at the left of the head, where the name of the tree stood: the one that is shown is pressed.
      h('div', { class: 'tree-pane-modes', role: 'group', 'aria-label': t('treeMode'), 'data-testid': 'tree-mode' }, treeModeButton('entries'), treeModeButton('files')),
      h('div', { class: 'tree-pane-tools' }),
    ),
    state.browser
      ? h('nav', { class: 'tree-view file-browser', 'data-testid': 'file-browser', 'aria-label': t('browseFiles') }, browserTree())
      : h('nav', { class: 'tree-view', 'aria-label': t('entries') }, h('ol', { class: 'tree-view-list' }, requirement.plan ? treeNode({ code: requirement.code, path: requirement.plan, line: 1, title: 'Plan', status: requirement.status, symbol: requirement.symbol, word: requirement.word }, 'req') : null, ...nodes, hotfixes.length === 0 ? null : h('li', { class: `tree-group${hotfixGroup.folded ? ' is-folded' : ''}`, 'data-testid': 'tree-group' }, h('div', { class: 'tree-group-head' }, foldButton(hotfixGroup, hotfixGroup.folded), t('hotfix')), h('ol', { class: 'children', hidden: hotfixGroup.folded }, hotfixes)))),
  );
}

/** One of the two ways of the head of the tree: the entries of the requirement or its files — an icon and a word; the one that is shown is pressed. */
function treeModeButton(mode) {
  const files = mode === 'files';
  const pressed = files === state.browser;
  return h('button', { type: 'button', class: 'btn btn-ghost tree-mode', 'data-testid': `tree-mode-${mode}`, 'aria-pressed': String(pressed), title: files ? t('browseFiles') : t('entries'), onclick: () => { if (pressed) return; state.browser = files; state.scrollMode = 'keep'; render(); } }, svgIcon(files ? ICONS.folder : ICONS.list), files ? t('treeFiles') : t('entries'));
}

// ---- The widths of the panes at the left

// The pane of the plans and the tree of the reading view: how wide each may be, and how wide it is until the user drags its divider.
const PANE_WIDTH = { min: 200, max: 560, start: 300, step: 16 };
const PANE_LABELS = { tree: 'treeResize', plan: 'planResize' };

/** The width the user gave a pane on this browser, when it is one the pane can take; else the width it starts with. */
function readPaneWidth(pane) {
  try {
    const width = Number(localStorage.getItem(CONFIG.paneWidthKeys[pane]));
    return width >= PANE_WIDTH.min && width <= PANE_WIDTH.max ? width : PANE_WIDTH.start;
  } catch {
    return PANE_WIDTH.start;
  }
}

/** Keeps the width the user gave a pane on this browser. */
function storePaneWidth(pane, width) {
  try {
    localStorage.setItem(CONFIG.paneWidthKeys[pane], String(width));
  } catch {
    // A browser that keeps nothing for the page keeps the width until it is reloaded.
  }
}

/** Gives a pane its width, between the least and the most it can take. */
function setPaneWidth(pane, width) {
  state.paneWidths[pane] = Math.min(PANE_WIDTH.max, Math.max(PANE_WIDTH.min, Math.round(width)));
  main.style.setProperty(`--${pane}-width`, `${state.paneWidths[pane]}px`);
}

/**
 * The divider between a pane at the left and what stands beside it — the
 * tree of the reading view, or the list of the plans: it is dragged to
 * change how wide the pane is, and the arrow keys do the same for the
 * keyboard. The width is kept on this browser.
 */
function paneResizer(pane) {
  let drag = null;
  return h('div', {
    class: 'pane-resizer',
    'data-testid': `${pane}-resizer`,
    role: 'separator',
    'aria-orientation': 'vertical',
    'aria-label': t(PANE_LABELS[pane]),
    'aria-valuemin': String(PANE_WIDTH.min),
    'aria-valuemax': String(PANE_WIDTH.max),
    'aria-valuenow': String(state.paneWidths[pane]),
    tabindex: '0',
    title: t(PANE_LABELS[pane]),
    onpointerdown: (event) => {
      // The drag takes the pointer: the page does not select text nor scroll while it lasts.
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      drag = { x: event.clientX, width: state.paneWidths[pane] };
    },
    onpointermove: (event) => {
      if (drag === null) return;
      const width = drag.width + event.clientX - drag.x;
      // The list of the plans dragged to its least width folds away at once, and keeps the width it had (Plan decision 107).
      if (pane === 'plan' && width <= PANE_WIDTH.min) {
        drag = null;
        event.currentTarget.releasePointerCapture?.(event.pointerId);
        state.planPaneFolded = true;
        storeFlag(CONFIG.planFoldKey, true);
        state.scrollMode = 'keep';
        render();
        return;
      }
      setPaneWidth(pane, width);
    },
    onpointerup: (event) => {
      if (drag === null) return;
      drag = null;
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      storePaneWidth(pane, state.paneWidths[pane]);
    },
    onpointercancel: () => {
      drag = null;
    },
    onkeydown: (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      // The arrow that would make the list of the plans narrower than its least width folds it away (Plan decision 107).
      if (pane === 'plan' && event.key === 'ArrowLeft' && state.paneWidths[pane] - PANE_WIDTH.step < PANE_WIDTH.min) {
        state.planPaneFolded = true;
        storeFlag(CONFIG.planFoldKey, true);
        state.scrollMode = 'keep';
        render();
        return;
      }
      setPaneWidth(pane, state.paneWidths[pane] + (event.key === 'ArrowRight' ? PANE_WIDTH.step : -PANE_WIDTH.step));
      storePaneWidth(pane, state.paneWidths[pane]);
    },
  });
}

// The icon of every status, as the shapes it is drawn from: a shape of its own and a colour of its own, so that the status can be told apart without relying on the colour. `SURFACE` names the colour of the page, for the bar across the ring of a blocked entry.
const RING = ['circle', { cx: 8, cy: 8, r: 6, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 }];
const STATUS_ICONS = {
  todo: [RING],
  doing: [RING, ['path', { d: 'M8 2a6 6 0 0 1 0 12z', fill: 'currentColor' }]],
  done: [RING, ['path', { d: 'M5 8.2l2 2 4-4.4', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]],
  blocked: [
    ['circle', { cx: 8, cy: 8, r: 6.5, fill: 'currentColor' }],
    ['path', { d: 'M4.6 8h6.8', stroke: 'SURFACE', 'stroke-width': 1.8, 'stroke-linecap': 'round' }],
  ],
  cancelled: [RING, ['path', { d: 'M3.9 12.1l8.2-8.2', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round' }]],
};

/** The icon of a status as an inline picture: an empty ring for not started, a half-filled ring for in progress, a ring with a check for done, a filled ring with a bar for blocked, a ring with a slash for cancelled. */
function statusIcon(status, word) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  for (const [name, value] of Object.entries({ class: `status-icon status-${status}`, viewBox: '0 0 16 16', 'aria-hidden': 'true', title: word })) svg.setAttribute(name, value);
  for (const [tag, attributes] of STATUS_ICONS[status] ?? STATUS_ICONS.todo) {
    const shape = document.createElementNS(namespace, tag);
    for (const [name, value] of Object.entries(attributes)) {
      // A colour named in words is set as a style, so that it follows the page; everything else is an attribute of the shape.
      if (value === 'SURFACE') shape.style.stroke = 'var(--surface)';
      else shape.setAttribute(name, String(value));
    }
    svg.append(shape);
  }
  return svg;
}

/**
 * One node of the tree: a fold button for a node with children, the icon of
 * its status, its code, its title, the mark of an entry that can be started
 * now and — when files are linked to it — their number, which shows the
 * files as child nodes on a click. Below a node that is not folded, its
 * children — which are built only while the node stands open (Plan decision
 * 116): `expandable` then states that it holds children, and `opened` that it
 * stands open however it was folded, as one on the path of the entry whose
 * document is shown does.
 */
function treeNode(entry, level, children = [], { expandable = children.length > 0, opened = false } = {}) {
  const foldable = expandable;
  const folded = foldable && isFolded(entry) && !opened;
  // The document of the entry itself is not one of the files beside it: the node opens it.
  const files = linkedFiles(entry);
  const filesShown = state.filesOpen.has(entry.code) && files.length > 0;
  const open = () => showDocument(entry);
  return h(
    'li',
    { class: `tree-node level-${level}${folded ? ' is-folded' : ''}${state.doc?.code === entry.code ? ' is-current' : ''}`, 'data-testid': 'tree-node', 'data-code': entry.code },
    h(
      'div',
      {
        class: 'node-main',
        role: 'button',
        tabindex: '0',
        'aria-label': `${entry.code} ${entry.title ?? ''}`,
        onclick: (event) => {
          if (!event.target.closest('[data-fold]')) open();
        },
        onkeydown: (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          open();
        },
      },
      foldable ? foldButton(entry, folded) : h('span', { class: 'fold-space', 'aria-hidden': 'true' }),
      statusIcon(entry.status, `${entry.symbol} ${entry.word}`),
      h('span', { class: 'code' }, entry.code),
      h('span', { class: 'node-title' }, entry.title ?? t('noTitle')),
      h('span', { class: 'visually-hidden' }, `${entry.symbol} ${entry.word}`),
      // The mark of an entry that can be started and the files linked to it stand together at the right end of the node.
      entry.ready || files.length > 0
        ? h(
            'span',
            { class: 'node-end' },
            entry.ready ? readyMark(entry) : null,
            // The files linked to the entry: their number, which shows and hides them; the click does not open the document.
            files.length > 0 ? h('button', { type: 'button', class: 'node-files', 'data-testid': 'file-count', 'aria-label': t('files', { count: files.length }), 'aria-expanded': String(filesShown), onclick: (event) => { event.stopPropagation(); toggleIn(state.filesOpen, entry.code); state.scrollMode = 'keep'; render(); } }, svgIcon(ICONS.file), String(files.length)) : null,
          )
        : null,
    ),
    filesShown ? fileNodes(files) : null,
    // The list under the node is made only while the node stands open and holds children: a folded node builds no list at all (Plan decision 116).
    children.length > 0 ? h('ol', { class: 'children', hidden: folded }, children) : null,
  );
}

/** The files linked to an entry, leaving out the document of the entry itself — the node opens it, so it is not one of the files beside it. */
const linkedFiles = (entry) => (entry.files ?? []).filter((file) => file.path !== entry.path);

/**
 * The codes of the entries on the path from the top of the tree of the
 * requirement down to the entry whose document is shown, that entry included;
 * an empty set when no document is shown. The nodes on the path stand open
 * in the compact tree however they were folded (Plan decision 116).
 */
function currentPath(requirement) {
  const path = new Set();
  const code = state.doc?.code;
  if (code === undefined || code === null) return path;
  const walk = (entries) => entries.some((entry) => {
    if (entry.code === code) {
      path.add(entry.code);
      return true;
    }
    if (walk(entry.tasks ?? entry.steps ?? [])) {
      path.add(entry.code);
      return true;
    }
    return false;
  });
  walk(topEntries(requirement));
  return path;
}

/**
 * The files linked to an entry as child nodes of its node in the tree: one
 * line each, like the nodes of the entries — the icon and the word of the
 * type of the file, then its name. A click shows the file at the right, in
 * the place of the document; the node of the file shown is marked as the
 * current one.
 */
function fileNodes(files) {
  return h(
    'ol',
    { class: 'children file-nodes', 'data-testid': 'file-nodes' },
    files.map((file) => {
      const name = file.path.split('/').pop();
      const show = (event) => {
        event.stopPropagation();
        openFile(file.path);
      };
      return h(
        'li',
        { class: `tree-node file-node${state.doc?.path === file.path ? ' is-current' : ''}`, 'data-testid': 'file-node', 'data-path': file.path },
        h(
          'div',
          {
            class: 'node-main',
            role: 'button',
            tabindex: '0',
            'aria-label': `${t('fileTypes')[file.type]} ${name}`,
            onclick: show,
            onkeydown: (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              show(event);
            },
          },
          h('span', { class: 'fold-space', 'aria-hidden': 'true' }),
          svgIcon(file.type === 'image' ? ICONS.image : ICONS.file),
          h('span', { class: 'file-type' }, t('fileTypes')[file.type]),
          h('span', { class: 'node-title' }, name),
        ),
      );
    }),
  );
}

/** The type of a file for the page, by the end of its name: a document, a report, evidence, an image or a file of another kind. */
function fileTypeOf(path) {
  const end = path.slice(path.lastIndexOf('.')).toLowerCase();
  if (end === '.md') return /(^|\/)artifacts\//.test(path) ? 'report' : 'doc';
  if (['.log', '.txt', '.json', '.csv'].includes(end)) return 'evidence';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(end)) return 'image';
  return 'other';
}

/** The size of a file as a line states it: in bytes up to a kilobyte, then in kilobytes or megabytes. */
function sizeText(size) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${Math.round(size / (1024 * 1024))} MB`;
}

/** A text in the document: in a fixed-width font, every line with its number; a file that was cut off says so above its lines. */
function textBody(doc) {
  return h(
    'div',
    { class: 'doc-text-wrap' },
    doc.truncated ? h('p', { class: 'doc-note', 'data-testid': 'truncated' }, svgIcon(ICONS.warning), t('truncated', { lines: doc.lines, total: doc.total })) : null,
    h('pre', { class: 'doc-text' }, doc.text.split('\n').map((line, index) => h('span', { class: 'text-line' }, h('span', { class: 'line-number', 'aria-hidden': 'true' }, String(index + 1)), line === '' ? ' ' : line))),
  );
}

/** An image in the document: fetched by `loadImages` and shown from an address of the page; a click enlarges it. */
function imageBody(doc) {
  return h('div', { class: 'doc-image' }, h('img', { 'data-source': doc.path, 'data-path': doc.path, alt: doc.path.split('/').pop(), onclick: (event) => zoomImage(event.currentTarget) }), h('p', { class: 'doc-note' }, t('zoomIn')));
}

/**
 * A PDF in the document, read by the page and shown by the
 * viewer of the browser from an address of the page. Whether a browser can
 * show a PDF is its own: one that states it cannot shows the way to open
 * the file with the system application alone, and every other one shows the
 * way above the viewer — for a browser may have no viewer without saying
 * so, and then the page would be blank with nothing to do about it.
 */
function pdfBody(doc) {
  const way = h('p', { class: 'doc-note' }, h('button', { type: 'button', class: 'link', onclick: () => openPath(doc.path) }, svgIcon(ICONS.external), t('openWithSystem')));
  if (navigator.pdfViewerEnabled === false) return h('div', { class: 'doc-unsaid' }, emptyNote(t('pdfNotShown')), way);
  return doc.objectUrl ? h('div', { class: 'doc-pdf-wrap' }, way, h('iframe', { class: 'doc-pdf', 'data-testid': 'pdf-viewer', src: doc.objectUrl, type: 'application/pdf', title: doc.path.split('/').pop() })) : h('div', { class: 'doc-unsaid' }, emptyNote(t('loadingDoc')), way);
}

/** A file the page cannot show — of another kind, or a Git LFS pointer whose object was not downloaded —: what is known about it and the way to open it with the system application. */
function unsaidBody(doc, text) {
  return h('div', { class: 'doc-unsaid' }, emptyNote(text), h('p', { class: 'doc-note' }, h('button', { type: 'button', class: 'link', onclick: () => openPath(doc.path) }, svgIcon(ICONS.external), t('openWithSystem'))));
}

/** Reads a PDF for the document and keeps its address among the addresses that are released when the document goes; the page is drawn again once it is read. */
async function loadPdf(doc) {
  try {
    const response = await fetch(`${CONFIG.api}/doc?path=${encodeURIComponent(doc.path)}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const address = URL.createObjectURL(blob);
    state.objectUrls.push(address);
    if (state.doc !== doc) return;
    doc.objectUrl = address;
    doc.size = blob.size;
  } catch (error) {
    if (state.doc !== doc) return;
    doc.objectUrl = null;
  }
  render();
}

/**
 * A tool of the head of a document: its icon and its words. The words are
 * named to the page as well — as the name and the tip of the button —, for
 * when the document is narrow the style sheet shows the icon alone.
 */
function docTool(testid, icon, key, onclick) {
  const label = t(key);
  return h('button', { type: 'button', class: 'link', 'data-testid': testid, title: label, 'aria-label': label, onclick }, svgIcon(ICONS[icon]), h('span', { class: 'doc-tool-text' }, label));
}

/**
 * The text of a document as the page shows it: without its frontmatter —
 * the frontmatter of the document of an entry is stated as properties above
 * the document, and the frontmatter of any other document, evidence or a
 * reference, is metadata that nobody reads as text. The number of lines the
 * frontmatter took is told apart, for a line of the file to be found in the
 * text. A first block that is no frontmatter — no field in it, or a line of
 * prose — is shown as it was written.
 */
function shownText(doc) {
  const text = doc.text ?? '';
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return { text, offset: 0 };
  const end = lines.findIndex((line, index) => index > 0 && /^---[ \t]*$/.test(line));
  if (end === -1 || !isFrontmatter(lines.slice(1, end))) return { text, offset: 0 };
  return { text: lines.slice(end + 1).join('\n'), offset: end + 1 };
}

/** Whether the lines between two rules are a frontmatter: at least one names a field, and every line names a field, continues one indented, or is a line of a list. */
function isFrontmatter(lines) {
  const stated = lines.filter((line) => line.trim() !== '');
  return stated.some((line) => /^[A-Za-z_][\w-]*\s*:/.test(line)) && stated.every((line) => /^([A-Za-z_][\w-]*\s*:|-|\s)/.test(line));
}

/**
 * The document at the right of the tree: the name of the file, the ways to
 * open it elsewhere or to copy its path, the way back to the list, and the
 * document itself — a Markdown document as rendered text, a text in a
 * fixed-width font, an image or a PDF; a file of another kind is named and
 * the way to open it with the system application is given.
 */
function documentPane() {
  const doc = state.doc;
  const kind = doc.kind ?? 'markdown';
  let body;
  if (kind === 'markdown') {
    // The frontmatter of a document is left out of the text: for an entry the panel above states it as properties.
    const shown = shownText(doc);
    doc.offset = shown.offset;
    body = doc.text === undefined ? emptyNote(t('loadingDoc')) : doc.text === null ? emptyNote(t('failed', { message: doc.error ?? '' })) : renderMarkdown(shown.text);
  }
  else if (kind === 'text') body = doc.text === undefined ? emptyNote(t('loadingDoc')) : textBody(doc);
  else if (kind === 'image') body = imageBody(doc);
  else if (kind === 'pdf') body = pdfBody(doc);
  else body = unsaidBody(doc, t(kind === LFS_POINTER ? 'lfsPointer' : 'notShown'));
  // The picture of the entry whose document is shown — a feature, a task, a Hotfix entry; a document that is not the page of an entry has the picture of a file.
  const icon = levelIcon(doc.code);
  const article = h('article', { class: `doc-body is-${kind}`, 'data-testid': 'doc-body' }, body);
  // The document of an entry opens with the properties of the entry above it; while they are read, or for a document that is no entry's, nothing stands there.
  const properties = doc.code ? state.properties.get(doc.code) ?? null : null;
  return h(
    'section',
    // A document whose text is still on its way keeps the room of its predecessor (`--doc-room`), so that the page does not jump while it is read.
    { class: `doc-pane${doc.text === undefined && state.docRoom > 0 ? ' is-loading' : ''}`, 'data-testid': 'doc-pane', 'data-path': doc.path },
    h(
      'header',
      { class: 'doc-head' },
      h('div', { class: 'doc-title' }, h('span', { class: 'code' }, svgIcon(ICONS[icon === 'home' ? 'file' : icon]), doc.code), h('span', { class: 'doc-name' }, svgIcon(ICONS.file), h('span', { class: 'doc-name-text' }, doc.path.split('/').pop())), h('span', { class: 'visually-hidden' }, t('document'))),
      h(
        'div',
        { class: 'doc-tools' },
        docTool('open-with-system', 'external', 'openWithSystem', () => openPath(doc.path)),
        docTool('copy-path', 'copy', 'copyPath', () => copyPath(doc.path)),
        docTool('close-doc', 'close', 'closeDoc', (event) => (isEcho(event) ? undefined : backToPlan())),
      ),
    ),
    properties ? propertiesPanel(properties) : null,
    stepRecords(doc.code),
    article,
  );
}

/**
 * The recorded results of a step, above the document of the entry that
 * holds it, when that document is opened for the step: the list of a
 * requirement shows the title of a step alone — the results are read where
 * the step is.
 */
function stepRecords(code) {
  // The document is opened for a step in one of two ways: from the tree of the reading view, which names the step; or from the list of the requirement, which opens the document of the entry that holds the step at the line of the step.
  const step = stepOf(selected(), code) ?? stepAtLine(selected(), code, state.doc?.line);
  if (!step || !step.records || step.records.length === 0) return null;
  return h('section', { class: 'step-records', 'data-testid': 'step-records', 'data-step': step.code }, h('h3', { class: 'step-records-title' }, t('recordsTitle', { code: step.code })), recordsOf(step));
}

/** The step a code names in a requirement — under a task or under a Hotfix entry —, or `null` when it names no step of it. */
function stepOf(requirement, code) {
  if (!requirement || !code) return null;
  return holdersOf(requirement).flatMap((holder) => holder.steps ?? []).find((step) => step.code === code) ?? null;
}

/** The step that lies at a line of the document of the entry a code names — a task or a Hotfix entry —, or `null`: the document was opened at that line for the step. */
function stepAtLine(requirement, code, line) {
  if (!requirement || !code || line === undefined || line === null) return null;
  const holder = holdersOf(requirement).find((entry) => entry.code === code);
  return holder ? (holder.steps ?? []).find((step) => step.line === line) ?? null : null;
}

/** The entries of a requirement that hold steps: its tasks and its Hotfix entries. */
function holdersOf(requirement) {
  return [...requirement.features.flatMap((feature) => feature.tasks ?? []), ...(requirement.hotfixes ?? [])];
}

/**
 * The properties of an entry above its document: what the frontmatter of
 * its document states and what the service reads from it (Plan decisions 69
 * and 70) — its status, its review with the time it passed, who passed it,
 * the decision it rests on and whether the document changed since, the note
 * of the review, who owns the entry and who executes it, its description,
 * the four hours — the estimate and the actual time of an agent and of a
 * person —, what it depends on, its planned period and its environment.
 * A value that has a word in the language of the page is stated with it;
 * any other is stated as it is written. A property the document does not
 * state is left out.
 */
function propertiesPanel(properties) {
  if (properties.error) return h('section', { class: 'properties is-failed', 'data-testid': 'properties', 'data-code': properties.code }, h('p', { class: 'properties-failed' }, t('failed', { message: properties.error })));
  const frontmatter = properties.frontmatter ?? {};
  const hours = properties.hours ?? {};
  const hour = (value) => (typeof value === 'number' ? durationText(value) : null);
  const yesNo = (value) => (value ? t('yes') : t('no'));
  const list = (codes) => (Array.isArray(codes) && codes.length > 0 ? codes.join(', ') : null);
  const environment = properties.environment ?? {};
  // A property of the environment: its code as it is written, or its word when the page has one.
  const said = (group, value) => (value === null || value === undefined ? null : wordOf(`${group}.${value}`, value));
  const baseline = environment.baseline ? [environment.baseline.repo, environment.baseline.ref].filter(Boolean).join(' @ ') : null;
  const rows = [
    // The status with its word — the service states it with the words of the working language; a Hotfix entry has its own.
    ['status', t('properties.status'), properties.status ? properties.statusText ?? properties.status : null],
    ['feature', t('properties.feature'), frontmatter.feature ?? null],
    ['review', t('properties.review'), properties.review ? wordOf(`reviewStates.${properties.review}`, properties.review) : null],
    ['reviewed-at', t('properties.reviewedAt'), momentText(properties.reviewedAt) || null],
    ['reviewed-by', t('properties.reviewedBy'), properties.reviewedBy ? wordOf(`reviewers.${properties.reviewedBy}`, properties.reviewedBy) : null],
    ['decision', t('properties.decision'), properties.decision ?? null],
    ['changed', t('properties.changed'), typeof properties.changed === 'boolean' ? yesNo(properties.changed) : null],
    ['review-note', t('properties.reviewNote'), properties.reviewNote ?? null],
    ['owner', t('properties.owner'), properties.owner ?? frontmatter.owner ?? null],
    ['assignee', t('properties.assignee'), properties.assignee ? wordOf(`assignees.${properties.assignee}`, properties.assignee) : null],
    ['summary', t('properties.summary'), properties.summary ?? frontmatter.summary ?? null],
    ['hours', t('properties.hours'), hours.agent || hours.human ? [h('span', { class: 'hours-group', 'data-testid': 'hours-agent' }, t('properties.hoursAgent'), h('span', { class: 'hours-pair' }, t('properties.estimate'), ': ', hour(hours.agent?.estimate) ?? t('none')), h('span', { class: 'hours-pair' }, t('properties.actual'), ': ', hour(hours.agent?.actual) ?? t('none'))), h('span', { class: 'hours-group', 'data-testid': 'hours-human' }, t('properties.hoursHuman'), h('span', { class: 'hours-pair' }, t('properties.estimate'), ': ', hour(hours.human?.estimate) ?? t('none')), h('span', { class: 'hours-pair' }, t('properties.actual'), ': ', hour(hours.human?.actual) ?? t('none')))] : null],
    ['depends', t('properties.depends'), list(properties.depends)],
    ['planned', t('properties.planned'), properties.planned?.start || properties.planned?.end ? `${properties.planned.start ?? '…'} – ${properties.planned.end ?? '…'}` : null],
    ['environment', t('properties.environment'), [baseline, environment.branch, environment.env && typeof environment.env === 'object' ? Object.entries(environment.env).map(([name, version]) => `${name} ${version}`).join(', ') : environment.env, environment.ports, said('testData', environment.test_data), environment.external, said('production', environment.production)].filter(Boolean).join('; ') || null],
  ];
  return h(
    'section',
    { class: `properties${properties.changed ? ' is-changed' : ''}`, 'data-testid': 'properties', 'data-code': properties.code, 'data-kind': properties.kind, 'aria-label': t('propertiesTitle', { code: properties.code }) },
    h('header', { class: 'properties-head' }, svgIcon(ICONS.tag), h('span', { class: 'code' }, properties.code), t('propertiesTitle', { code: properties.title ?? '' })),
    h('dl', { class: 'properties-list' }, rows.filter(([, , value]) => value !== null && value !== undefined && value !== false).flatMap(([name, label, value]) => [h('dt', { class: `property-name property-${name}` }, label), h('dd', { class: `property-value property-${name}${name === 'changed' && properties.changed ? ' is-warning' : ''}`, 'data-testid': `property-${name}` }, value)])),
    h('p', { class: 'properties-children' }, t('propertiesChildren', { done: properties.children?.done ?? 0, total: properties.children?.total ?? 0 })),
  );
}

// ---- The browser of the files: the tree of the directory of the requirement

/** Shows the files of the requirement in the tree at the left of the document, or the entries again; without a document, the Plan of the requirement stands beside the tree. */
function toggleBrowser(requirement) {
  state.browser = !state.browser;
  if (state.browser && state.doc === null) {
    const known = requirement.plan ? putDocument({ path: requirement.plan, line: 1, code: requirement.code }) : false;
    if (!requirement.plan) state.doc = { path: '', code: null, kind: 'markdown', text: '' };
    else if (!known) loadDocument(state.doc);
  }
  state.scrollMode = 'keep';
  render();
}

/** Reads what a directory holds for the browser and draws the page again once it is read; a directory that is being read is not read twice. */
async function loadDirectory(path) {
  if (state.browserLoading.has(path)) return;
  state.browserLoading.add(path);
  try {
    const result = await api(`/files?path=${encodeURIComponent(path)}`);
    state.browserCache.set(path, result.entries);
  } catch {
    // A directory that cannot be read shows nothing.
    state.browserCache.set(path, []);
  }
  state.browserLoading.delete(path);
  render();
}

/**
 * The tree of the directory of the requirement, for the tree at the left
 * of the document: the directories that are open, each with its files — a
 * click opens a file in the document, and the file shown is the current
 * line — and its directories; the folders come first, each list in the
 * order of the alphabet. What was not read yet is read, and the tree is
 * drawn again once it is.
 */
function browserTree() {
  const root = selected()?.path ?? '';
  const list = h('ul', { class: 'browser-list' });
  if (root === '') return list;
  if (!state.browserCache.has(root)) {
    loadDirectory(root);
    return list;
  }
  const drawDirectory = (path, into) => {
    // The folders come first, each list in the order of the alphabet.
    const entries = [...(state.browserCache.get(path) ?? [])].sort((a, b) => Number(Boolean(b.directory)) - Number(Boolean(a.directory)) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const entry of entries) {
      if (!entry.directory) {
        into.append(h('li', { class: 'browser-file' }, h('button', { type: 'button', class: `link browser-open${state.doc?.path === entry.path ? ' is-current' : ''}`, 'data-testid': 'browser-file', 'data-path': entry.path, onclick: () => openFile(entry.path) }, svgIcon(ICONS.file), h('span', { class: 'node-title' }, entry.name))));
        continue;
      }
      const open = state.browserOpen.has(entry.path);
      const item = h('li', { class: `browser-dir${open ? ' is-open' : ''}` }, h('button', { type: 'button', class: 'link browser-toggle', 'data-testid': 'browser-dir', 'aria-expanded': String(open), onclick: () => { toggleIn(state.browserOpen, entry.path); state.scrollMode = 'keep'; render(); } }, svgIcon(ICONS.folder), h('span', { class: 'node-title' }, entry.name)), open ? h('ul', { class: 'browser-list' }) : null);
      into.append(item);
      if (open) {
        if (!state.browserCache.has(entry.path)) loadDirectory(entry.path);
        else drawDirectory(entry.path, item.querySelector('ul'));
      }
    }
  };
  drawDirectory(root, list);
  return list;
}

/** Every entry of a requirement, at every level, with the Hotfix entries and their verification steps. */
function entriesOf(requirement) {
  return [requirement, ...requirement.features, ...requirement.features.flatMap((feature) => feature.tasks ?? []), ...requirement.features.flatMap((feature) => feature.tasks.flatMap((task) => task.steps ?? [])), ...requirement.hotfixes, ...requirement.hotfixes.flatMap((entry) => entry.steps)];
}

/**
 * The card of a file at the right of the document, in the place of its
 * outline: its path, its type and its size, the entries it is linked to — a
 * click opens the page of the entry —, and the ways to open it elsewhere or
 * to copy its path.
 */
function fileInfoCard(doc) {
  const type = fileTypeOf(doc.path);
  const owners = selected() ? entriesOf(selected()).filter((entry) => entry.files?.some((file) => file.path === doc.path)) : [];
  return h(
    'section',
    { class: 'file-info', 'data-testid': 'file-info', 'aria-label': t('fileInfo') },
    h('h2', { class: 'outline-label' }, svgIcon(ICONS.file), t('fileInfo')),
    h(
      'dl',
      { class: 'file-info-list' },
      h('dt', {}, t('filePath')),
      h('dd', { class: 'file-info-path' }, doc.path.slice(suitesDirectory().length + 1)),
      h('dt', {}, t('fileType')),
      h('dd', {}, doc.kind === 'pdf' ? t('pdfDocument') : (t('fileTypes')[type] ?? type)),
      h('dt', {}, t('fileSize')),
      h('dd', {}, doc.size === undefined ? '—' : sizeText(doc.size)),
      h('dt', {}, t('fileOwner')),
      h('dd', {}, owners.length === 0 ? '—' : owners.map((entry) => h('button', { type: 'button', class: 'link', 'data-testid': 'file-owner', 'data-code': entry.code, onclick: () => openNext(entry.code) }, entry.code))),
    ),
    h('div', { class: 'file-info-tools' }, h('button', { type: 'button', class: 'link', onclick: () => openPath(doc.path) }, svgIcon(ICONS.external), t('openWithSystem')), h('button', { type: 'button', class: 'link', onclick: () => copyPath(doc.path) }, svgIcon(ICONS.copy), t('copyPath'))),
  );
}

/** Enlarges an image of the document; the images of its directory are shown one after the other. */
async function zoomImage(image) {
  state.zoom = { path: image.dataset.source, src: image.src };
  state.scrollMode = 'keep';
  render();
  // The other images of the directory are read, so that the enlarged one can be left for the next or the previous.
  const directory = image.dataset.source.slice(0, image.dataset.source.lastIndexOf('/'));
  try {
    const result = await api(`/files?path=${encodeURIComponent(directory)}`);
    state.zoomImages = result.entries.filter((entry) => !entry.directory && entry.kind === 'image').map((entry) => entry.path);
  } catch {
    state.zoomImages = [image.dataset.source];
  }
  render();
}

/** The image enlarged over the page, with the ways to close it and to show the next or the previous image of its directory. */
function zoomOverlay() {
  const zoom = state.zoom;
  const images = state.zoomImages ?? [zoom.path];
  const at = images.indexOf(zoom.path);
  const step = (offset) => {
    const next = images[(at + offset + images.length) % images.length];
    const image = main.querySelector(`img[data-source="${CSS.escape(next)}"]`);
    if (image) {
      state.zoom = { path: next, src: image.src };
      render();
    }
  };
  return h(
    'div',
    { class: 'image-zoom', 'data-testid': 'image-zoom', role: 'dialog', 'aria-label': t('zoomIn'), onclick: (event) => { if (event.target === event.currentTarget) closeZoom(); } },
    h('img', { src: zoom.src, alt: zoom.path.split('/').pop() }),
    h('div', { class: 'image-zoom-tools' }, h('button', { type: 'button', class: 'btn', 'data-testid': 'image-previous', onclick: () => step(-1) }, svgIcon(ICONS.chevrons-left), t('previousImage')), h('button', { type: 'button', class: 'btn', 'data-testid': 'image-close', onclick: closeZoom }, svgIcon(ICONS.close), t('closeZoom')), h('button', { type: 'button', class: 'btn', 'data-testid': 'image-next', onclick: () => step(1) }, svgIcon(ICONS.chevrons-right), t('nextImage'))),
  );
}

function closeZoom() {
  state.zoom = null;
  state.scrollMode = 'keep';
  render();
}

/** Opens a file of the requirement suites in the document — a text, an image, a PDF or a Markdown document that is not the document of an entry —; what kind it is tells the service, and the document is read first. */
function openFile(path) {
  revokeImages();
  state.zoom = null;
  state.outlineScroll = 0;
  state.outlineAt = undefined;
  state.doc = { path, line: 1, code: null, locate: false };
  state.scrollMode = 'keep';
  render();
  loadDocument(state.doc);
}

// ---- The outline of the document: its headings at the right of the document

// The items of the outline as they were drawn, each with the heading of the document it leads to.
let outline = [];

/** The reading view: the tree of the entries at the left, the document, and the outline of the document at the right. */
function readingView(requirement) {
  // A requirement without a Plan has the tree of its entries at the left and a note in place of the document (Plan decision 125); no outline stands beside a note.
  const pane = state.doc === null ? missingPlanPane() : documentPane();
  return h('div', { class: `split is-reading${state.outlineFolded ? ' is-outline-folded' : ''}`, 'data-testid': 'split' }, treePane(requirement), paneResizer('tree'), pane, state.doc === null ? null : outlinePane(pane.querySelector('[data-testid=doc-body]')));
}

/** The place of the document while a requirement without a Plan is open: a note that says so; the tree of its entries stands at the left all the same. */
function missingPlanPane() {
  return h('section', { class: 'doc-pane is-empty', 'data-testid': 'doc-pane', 'data-testid-note': 'no-plan' }, emptyNote(t('noPlanDocument')));
}

/**
 * The outline at the right of the document: the headings of the document —
 * three levels deep, below its title — each one indented by its level; a
 * click moves the document to that heading. The outline stands beside the
 * document from the moment the document opens. Its button folds it away to
 * the right, and the button that then remains brings it back.
 */
function outlinePane(body) {
  const folded = state.outlineFolded;
  const label = t(folded ? 'showOutline' : 'foldOutline');
  const button = h('button', { type: 'button', class: 'icon-button', 'data-testid': folded ? 'outline-show' : 'outline-fold', title: label, 'aria-label': label, 'aria-expanded': folded ? 'false' : 'true', onclick: toggleOutline }, svgIcon(ICONS[folded ? 'chevrons-left' : 'chevrons-right']));
  if (folded) {
    outline = [];
    return h('aside', { class: 'outline-pane is-folded', 'data-testid': 'outline-pane', 'aria-label': t('outline') }, h('header', { class: 'outline-head' }, button));
  }
  // A file that is not a Markdown document has no outline: its card stands in the place of the outline.
  if (state.doc?.kind !== undefined && state.doc.kind !== 'markdown') return h('aside', { class: 'outline-pane', 'data-testid': 'outline-pane', 'aria-label': t('fileInfo') }, fileInfoCard(state.doc));
  outline = outlineOf(body);
  const list = h('ol', { class: 'outline-list' });
  for (const item of outline) {
    // The level of the heading indents its line and tells the headings of the first level apart — by an attribute, for the service refuses styles written into the page; a long heading is cut off, so it is named in full in its tip.
    item.element = h('li', { class: 'outline-item', 'data-depth': item.depth }, h('button', { type: 'button', 'data-testid': 'outline-item', title: item.text, onclick: () => goToBlock(item.node) }, item.text));
    list.append(item.element);
  }
  return h(
    'aside',
    { class: 'outline-pane', 'data-testid': 'outline-pane', 'aria-label': t('outline') },
    h('header', { class: 'outline-head' }, h('span', { class: 'outline-label' }, svgIcon(ICONS.outline), t('outline')), button),
    // While the document is being read it has no headings yet: the outline says that it is being read, and names its lack of headings once it is read.
    h('nav', { class: 'outline-view', 'data-testid': 'outline-view', 'aria-label': t('outlineTitle') }, outline.length === 0 ? h('p', { class: 'outline-empty' }, t(state.doc.text === undefined ? 'loadingDoc' : 'outlineEmpty')) : list),
  );
}

/**
 * The headings a document lists in its outline, in the order of the document:
 * three levels of headings counted from the first one below the title. The
 * title — a heading of the first level that stands first, which the head of
 * the document names already — is left out; a document without such a title
 * counts from its shallowest heading. Each heading comes with its text, the
 * line it starts at and how far it is indented.
 */
function outlineOf(body) {
  const headings = [...(body?.querySelectorAll('h1, h2, h3, h4, h5, h6') ?? [])].map((node) => ({ node, level: Number(node.tagName.slice(1)), line: Number(node.dataset.line), text: node.textContent.replace(/\s+/g, ' ').trim() }));
  const listed = headings[0]?.level === 1 ? headings.slice(1) : headings;
  const base = Math.min(...listed.map((heading) => heading.level));
  return listed.filter((heading) => heading.level < base + 3).map((heading) => ({ ...heading, depth: heading.level - base }));
}

/** Folds the outline away to the right, or shows it again; the document keeps its place. */
function toggleOutline() {
  state.outlineFolded = !state.outlineFolded;
  render();
}

/**
 * Marks the heading of the outline that the page stands at — the last one
 * above the first block that shows below the head of the document — and,
 * when the page came to another heading, scrolls the outline so that it shows.
 */
function updateOutline() {
  const view = main.querySelector('[data-testid=outline-view]');
  if (view === null || outline.length === 0) return;
  const limit = main.getBoundingClientRect().top + documentHeadHeight() + barHeight(main.scrollTop) + 1;
  let current = null;
  for (const item of outline) {
    // A heading the page was moved to stands in the gap below the head of the document: the document stands at it from there.
    if (item.node.getBoundingClientRect().top >= limit + BLOCK_GAP) break;
    current = item;
  }
  for (const item of outline) item.element.classList.toggle('is-current', item === current);
  const line = current?.line;
  if (line === state.outlineAt) return;
  state.outlineAt = line;
  if (current === null) return;
  // The heading the page came to lies outside the outline: it is brought in, just inside its edge.
  const place = current.element.getBoundingClientRect();
  const frame = view.getBoundingClientRect();
  if (place.top < frame.top) view.scrollTop += place.top - frame.top - 8;
  else if (place.bottom > frame.bottom) view.scrollTop += place.bottom - frame.bottom + 8;
}

/**
 * Shows the document of an entry beside the tree of the entries, at the
 * entry's place. A feature, a task or a Hotfix entry has a page of its own at
 * a route of its own: that page is opened there, so that the address of the
 * browser leads back to it. A step has no page of its own — when it is
 * reached from the list of the requirement, the page of the entry it stands
 * under is opened at the step; while a page is open, the document is only
 * moved to the step. A document that is shown already is only moved to the
 * entry; another one is read from the service first.
 */
function showDocument(entry) {
  if (!entry?.path) return;
  const requirement = selected();
  const page = findEntry(requirement, entry.code);
  if (page && page.path === entry.path) {
    navigate(routeOfEntry(requirement.code, page.code));
    return;
  }
  const above = state.doc === null ? parentOf(requirement, entry) : null;
  // Only a step stands under an entry that holds it in its own document.
  if (above && above.path === entry.path) {
    navigate(routeOfEntry(requirement.code, above.code), entry.line);
    return;
  }
  const known = putDocument(entry);
  state.scrollMode = 'keep';
  render();
  if (!known) loadDocument(state.doc);
}

/**
 * Whether a click on a control of the reading view is an echo of the click
 * that opened the document: the second click of a double click, or a click
 * within a moment after the document was opened. "Open document" in a list
 * and "Close document" in the reading view lie at the same place, so such
 * a click would close the document as soon as it opened.
 */
function isEcho(event) {
  return event.detail > 1 || Date.now() - (state.openedAt ?? 0) < 400;
}

/** Puts the document of an entry in the reading view, at the entry's place, without drawing the page; returns whether its text has to be read first. */
function putDocument(entry) {
  // When the document was opened: a click that closes it right away is an echo of the click that opened it.
  state.openedAt = Date.now();
  const known = state.doc?.path === entry.path && state.doc.text !== undefined;
  if (!known) revokeImages();
  // A document whose text has to be read starts with its outline at its first heading.
  if (!known) {
    state.outlineScroll = 0;
    state.outlineAt = undefined;
  }
  state.doc = { path: entry.path, line: entry.line ?? 1, code: entry.code, locate: true, ...(known ? { text: state.doc.text } : {}) };
  // The document of an entry opens with the properties of the entry beside it; they are read once and read again when the workspace changes.
  if (!state.properties.has(entry.code)) loadProperties(entry.code);
  return known;
}

/** Reads the properties of an entry — its frontmatter and what the service reads from it — for the panel of the reading view; a panel that cannot be read says so. */
async function loadProperties(code) {
  try {
    const properties = await api(`/properties?${entryQuery(code)}`);
    state.properties.set(code, properties);
  } catch (error) {
    state.properties.set(code, { code, error: error.message });
  }
  if (state.doc?.code === code) render();
}

/** Reads a document for the reading view — its kind, its text and what is cut off —, and a PDF as the file itself; the view states when the document cannot be read. */
async function loadDocument(doc) {
  // A PDF is read as the file itself, not through the call that expects an answer in JSON.
  if (/\.pdf$/i.test(doc.path)) {
    doc.kind = 'pdf';
    await loadPdf(doc);
    return;
  }
  try {
    const result = await api(`/doc?path=${encodeURIComponent(doc.path)}`);
    if (state.doc !== doc) return;
    Object.assign(doc, { text: result.text, path: result.path, kind: result.kind, size: result.size, truncated: result.truncated, lines: result.lines, total: result.total });
    if (result.kind === 'pdf') await loadPdf(doc);
  } catch (error) {
    if (state.doc !== doc) return;
    doc.text = null;
    doc.error = error.message;
  }
  render();
}

/** Scrolls the page so that the block of the document that holds the entry the document was opened for stands below the head of the document, and marks it. */
function locateInDocument() {
  const doc = state.doc;
  doc.locate = false;
  const body = main.querySelector('[data-testid=doc-body]');
  if (!body) return;
  const blocks = [...body.querySelectorAll('[data-line]')].map((node) => ({ node, line: Number(node.dataset.line) })).sort((left, right) => left.line - right.line);
  // The lines of the text are numbered without the frontmatter of the document of an entry; a line of the file is sought by its number in the text.
  const line = doc.line - (doc.offset ?? 0);
  let target = blocks[0]?.node ?? null;
  for (const block of blocks) {
    if (block.line > line) break;
    target = block.node;
  }
  if (!target) {
    markTarget(null);
    return;
  }
  markTarget(target);
  // A document opened at its first line is shown from the top of the page.
  if (line <= 1) {
    scrollProgrammatically(() => main.scrollTo({ top: 0, behavior: 'auto' }));
    return;
  }
  // A target that can be seen below the head of the document already is left where it is.
  const stand = target.getBoundingClientRect().top - main.getBoundingClientRect().top;
  const seen = stand >= documentHeadHeight() + barHeight(main.scrollTop) + 8 && stand + target.offsetHeight <= main.clientHeight - 8;
  if (seen) return;
  const place = stand + main.scrollTop - documentHeadHeight() - 16;
  const top = place - barHeight(place);
  scrollProgrammatically(() => main.scrollTo({ top, behavior: 'auto' }));
}

/** The height of the head of the document — the line with its name and its links — which stays above the document while the page scrolls. */
function documentHeadHeight() {
  return main.querySelector('.doc-head')?.offsetHeight ?? 0;
}

/** Where a document is in the workspace: the directory of the requirement suites. */
function suitesDirectory() {
  const path = selected()?.path ?? '';
  return path.slice(0, path.lastIndexOf('/'));
}

/** The path of a file a document refers to, relative to the root of the workspace — or `null` when it lies outside the requirement suites. */
function resolveDocumentPath(href) {
  const parts = (href.startsWith('/') ? [] : state.doc.path.split('/').slice(0, -1));
  for (const part of href.split(/[?#]/)[0].split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  const path = parts.join('/');
  return path.startsWith(`${suitesDirectory()}/`) ? path : null;
}

/** Fetches the images of the document and shows them from addresses of the page itself; the addresses are released when the document is drawn again. */
async function loadImages() {
  for (const image of main.querySelectorAll('img[data-source]')) {
    // An image of a document is named by its address in the document; an image that is the document itself is named by its path.
    const path = image.dataset.path ?? resolveDocumentPath(image.dataset.source);
    if (!path) continue;
    try {
      const response = await fetch(`${CONFIG.api}/doc-image?path=${encodeURIComponent(path)}`);
      if (!response.ok) continue;
      const address = URL.createObjectURL(await response.blob());
      state.objectUrls.push(address);
      image.src = address;
    } catch {
      // An image that cannot be read shows its alternative text.
    }
  }
}

function revokeImages() {
  state.objectUrls.forEach((address) => URL.revokeObjectURL(address));
  state.objectUrls = [];
}

/** A link inside a document: one to a file of the requirement suites opens in the reading view — a Markdown document as rendered text, a text, an image or a PDF —, one to a directory of the suites opens the browser of the files there, one to a place in the document scrolls there, and one to another site opens in a new tab. */
async function followDocumentLink(link) {
  const href = link.getAttribute('href') ?? '';
  const body = main.querySelector('[data-testid=doc-body]');
  if (href.startsWith('#') && body) {
    const target = body.querySelector(`#${CSS.escape(decodeURIComponent(href.slice(1)))}`);
    if (!target) return;
    goToBlock(target);
    return;
  }
  const path = resolveDocumentPath(href);
  if (!path) {
    window.open(href, '_blank', 'noopener,noreferrer');
    return;
  }
  if (/\.md$/i.test(path)) showDocument({ path, line: 1, code: path.split('/').pop() });
  else {
    try {
      await api(`/doc?path=${encodeURIComponent(path)}`);
      openFile(path);
    } catch {
      // What is no file may be a directory of the suites: the browser of the files opens there.
      const listed = await api(`/files?path=${encodeURIComponent(path)}`).catch(() => null);
      if (listed) openDirectory(path);
      else toast(t('failed', { message: path }), { failure: true });
    }
  }
}

/** Opens the browser of the files at a directory of the requirement suites, beside the document that is shown — the Plan of the requirement when none is. */
function openDirectory(path) {
  if (state.doc === null) {
    const requirement = selected();
    if (requirement?.plan) {
      if (!putDocument({ path: requirement.plan, line: 1, code: requirement.code })) loadDocument(state.doc);
    } else state.doc = { path: '', code: null, kind: 'markdown', text: '' };
  }
  state.browser = true;
  state.browserOpen.add(path);
  if (!state.browserCache.has(path)) loadDirectory(path);
  state.scrollMode = 'keep';
  render();
}

/** The room between the head of the document and the block the page was moved to. */
const BLOCK_GAP = 16;

/** Moves the page so that a block of the document — the one a link inside the document or an item of the outline names — stands below the head of the document, and marks it. */
function goToBlock(block) {
  markTarget(block);
  const place = block.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop - documentHeadHeight() - BLOCK_GAP;
  const top = place - barHeight(place);
  scrollProgrammatically(() => main.scrollTo({ top, behavior: 'auto' }));
}

/** Marks the block of the document that an entry was opened at — or that a link inside the document goes to — and keeps what identifies the block, so that the mark is put back when the document is drawn again. */
function markTarget(block) {
  main.querySelector('[data-testid=doc-body]')?.querySelectorAll('.is-target').forEach((node) => node.classList.remove('is-target'));
  if (state.doc === null) return;
  block?.classList.add('is-target');
  state.doc.target = block ? blockAnchor(block) : null;
}

/** What identifies a block of the document: the line it starts at and the beginning of its text, so that the block is found again after the document changed — by its text when lines were added above it, by its line when its own text changed. */
function blockAnchor(block) {
  return { line: Number(block.dataset.line), text: block.textContent.slice(0, 120) };
}

/** The block of the document that an anchor names, or `null` when the document no longer holds it. */
function findBlock(anchor) {
  const blocks = [...(main.querySelector('[data-testid=doc-body]')?.querySelectorAll('[data-line]') ?? [])];
  return blocks.find((block) => Number(block.dataset.line) === anchor.line && blockAnchor(block).text === anchor.text) ?? blocks.find((block) => blockAnchor(block).text === anchor.text) ?? blocks.find((block) => Number(block.dataset.line) === anchor.line) ?? null;
}

/** Where the document stands before it is drawn again: the first block that shows in the page and its distance from the top of the page, so that the same block shows at the same place afterwards. */
function captureDocAnchor() {
  const limit = main.getBoundingClientRect().top + documentHeadHeight() + barHeight(main.scrollTop) + 1;
  for (const block of main.querySelector('[data-testid=doc-body]')?.querySelectorAll('[data-line]') ?? []) {
    if (block.getBoundingClientRect().bottom > limit) return { ...blockAnchor(block), offset: block.getBoundingClientRect().top - main.getBoundingClientRect().top };
  }
  return null;
}

/** After the view was drawn: a document that was opened for an entry is placed at the entry, and its images are read. */
function placeDocument() {
  if (state.doc === null) return;
  // A document of text is placed at the entry it was opened for, and keeps its place when it is drawn again; an image or a PDF has no lines to place.
  if (state.doc.text !== undefined) {
  if (state.doc.locate) locateInDocument();
  else {
    // The document keeps its place: the block that was being read shows at the same place, even when lines were added above it.
    const anchor = state.doc.anchor;
    const block = anchor ? findBlock(anchor) : null;
    scrollProgrammatically(() => {
      main.scrollTop = block ? main.scrollTop + block.getBoundingClientRect().top - main.getBoundingClientRect().top - anchor.offset : (state.doc.scrollTop ?? main.scrollTop);
    });
    markTarget(state.doc.target ? findBlock(state.doc.target) : null);
  }
  }
  loadImages();
}

/** Shows or hides the notice about the problems the last run of sync found. */
function showNotice() {
  const element = find('[data-testid=notice]');
  const lines = state.tree?.problems ?? [];
  element.hidden = lines.length === 0;
  element.replaceChildren(...(lines.length === 0 ? [] : [withIcon('warning', h('strong', {}, t('problems', { count: lines.length }))), h('ul', {}, lines.map((line) => h('li', {}, line)))]));
}

/** A page that shows one notice alone — the service does not answer —: the frame around the pages and the notice, in the language of the page. */
function showNoticePage(text) {
  document.title = t('title');
  drawFrame();
  main.replaceChildren(emptyNote(text));
}

/** Draws what stands around the pages — the links at the top right and the foot of the page — in the language of the page; the foot names the version of the skill. */
function drawFrame() {
  const links = find('[data-testid=topbar-links]');
  links.setAttribute('aria-label', t('links'));
  for (const [testid, key, icon, words] of [['link-site', 'site', 'globe', 'asdm.ai'], ['link-github', 'github', 'code', t('github')], ['link-feedback', 'feedback', 'message', t('feedback')]]) {
    const link = links.querySelector(`[data-testid=${testid}]`);
    link.href = CONFIG.links[key];
    // The words of a link are named to the page as well: on a narrow window the style sheet shows the icon alone.
    link.setAttribute('aria-label', words);
    link.title = words;
    link.replaceChildren(svgIcon(ICONS[icon]), h('span', { class: 'topbar-link-text' }, words));
  }
  find('[data-testid=footer-version]').replaceChildren(...(state.version === null ? [] : [svgIcon(ICONS.tag), t('version', { value: state.version })]));
  find('[data-testid=footer-copyright]').textContent = t('copyright', { year: new Date().getFullYear() });
  drawLangSwitch();
}

/**
 * Draws the menu of the languages at the top right — a globe and the names
 * of the languages in their own words, as the list of the languages states
 * them —, with the language of the page chosen. Choosing another one shows
 * the page in that language; see `switchLang`.
 */
function drawLangSwitch() {
  const select = find('[data-testid=lang-select]');
  if (select.parentElement.querySelector('svg') === null) select.before(svgIcon(ICONS.globe));
  select.setAttribute('aria-label', t('language'));
  select.replaceChildren(...texts.list.map(({ code, name }) => h('option', { value: code }, name)));
  select.value = state.lang;
}

/** Draws the page from its state: the labels in the language of the page, the way to the page at the top, the notice and the view that is open. */
function draw() {
  document.title = t('title');
  drawFrame();
  if (state.tree === null) return;
  const requirement = selected();
  // A requirement that is gone — removed or renumbered while it was open, which a live update can bring — closes the view of it, and the document with it.
  if (state.view === 'detail' && !requirement) {
    state.view = 'plan';
    if (state.doc !== null) {
      revokeImages();
      state.doc = null;
    }
  }
  drawTrail();
  // In the reading view the page stands on the document.
  const reading = state.view === 'detail' && state.doc !== null;
  // Before the view is drawn again, where the page stands is kept, so that it can be put back when the page does not move by itself.
  const drawn = state.view === 'detail' && main.querySelector('[data-testid=detail]') !== null;
  const anchor = drawn ? captureAnchor() : null;
  // The plan page and the activity page stay where the user left them when a change draws them again.
  const planDrawn = state.view !== 'detail' && main.querySelector('[data-testid=board], [data-testid=activity-view]') !== null;
  const planScroll = main.scrollTop;
  // The tree of the entries keeps how far it was scrolled, and so does the outline of the document. The document keeps its place when the view is drawn again in the reading view: the block that is being read shows at the same place afterwards.
  state.treeScroll = (state.view === 'detail' ? main.querySelector('.tree-view')?.scrollTop : undefined) ?? state.treeScroll;
  state.outlineScroll = main.querySelector('[data-testid=outline-view]')?.scrollTop ?? state.outlineScroll;
  if (reading) {
    state.doc.scrollTop = main.scrollTop;
    if (state.doc.text !== undefined && main.querySelector('[data-testid=doc-pane]')) state.doc.anchor = captureDocAnchor();
  }
  // A document whose text is still on its way takes the room its predecessor took, until the text is there: the page keeps its height and does not jump to its top, and the bar of the requirement stays in its place.
  state.docRoom = reading ? Math.round(main.querySelector('[data-testid=doc-pane]')?.getBoundingClientRect().height ?? 0) : 0;
  // The bar of the requirement that is shown stays shown when the page is drawn again — it is drawn in its state, so that it does not slide in anew on every click.
  state.compactShown = main.querySelector('[data-testid=compact-head]')?.classList.contains('is-shown') ?? state.compactShown;
  if (state.docRoom > 0) main.style.setProperty('--doc-room', `${state.docRoom}px`);
  else main.style.removeProperty('--doc-room');
  // The addresses of the images of a document belong to the view that shows them.
  if (main.querySelector('[data-testid=doc-pane]')) revokeImages();
  // The pages of the board have no blank space around them: their regions touch each other.
  main.classList.add('is-detail');
  main.replaceChildren(state.view === 'detail' ? detailView(requirement) : state.view === 'activity' ? activity.view() : planView());
  showNotice();
  // The work sessions that are shown state the time since they began; an image that was enlarged lies over the page.
  updateWorkTimers();
  if (state.zoom) main.append(zoomOverlay());
  if (state.view !== 'detail') {
    // The plan view stays where the user left it when a change draws it again.
    if (planDrawn) {
      scrollProgrammatically(() => {
        main.scrollTop = planScroll;
      });
    }
    updateCompactHead();
    return;
  }
  if (main.querySelector('.tree-view')) main.querySelector('.tree-view').scrollTop = state.treeScroll;
  const outlineView = main.querySelector('[data-testid=outline-view]');
  if (outlineView) outlineView.scrollTop = state.outlineScroll;
  updateCompactHead();
  if (reading) {
    // The text of the document is not there yet: the page stands where it stood, in the room the document kept.
    if (state.doc.text === undefined && state.docRoom > 0) scrollProgrammatically(() => {
      main.scrollTop = state.doc.scrollTop ?? main.scrollTop;
    });
    placeDocument();
    updateCompactHead();
    // The outline marks the heading the document stands at.
    updateOutline();
    state.scrollMode = 'auto';
    return;
  }
  // The page stands at its top when the view opens, or — after a change was drawn again, or the user folded a node or worked in a menu — where it stood.
  if (state.scrollMode === 'top' || !anchor) {
    scrollProgrammatically(() => {
      main.scrollTop = 0;
    });
  } else restoreAnchor(anchor);
  updateCompactHead();
  state.scrollMode = 'auto';
}

/**
 * Draws the page and keeps what was drawn: a change of the workspace is drawn
 * only when it differs from that. The address of the browser follows the page
 * that is open — see `writeRoute`; `route` tells how it follows when the
 * address of the page changed by a move of the user (`push`), and otherwise
 * (`replace`).
 */
/**
 * The numbers of the statistics the page shows now, each by the list it
 * stands in and its name (Plan decision 108).
 */
function statValuesOf() {
  const values = new Map();
  for (const item of main.querySelectorAll('[data-testid="stat"]')) values.set(`${item.parentElement?.closest('[data-testid]')?.dataset.testid ?? ''}|${item.dataset.stat ?? ''}`, item.querySelector('.stat-value')?.textContent ?? null);
  return values;
}

/**
 * Plays the change of the statistics whose numbers changed between two
 * drawings of the page (Plan decision 108): such an item flashes and grows
 * a little, then settles; the others keep still, and nothing moves when
 * the system asks for less motion.
 */
function animateChangedStats(before) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  for (const item of main.querySelectorAll('[data-testid="stat"]')) {
    const key = `${item.parentElement?.closest('[data-testid]')?.dataset.testid ?? ''}|${item.dataset.stat ?? ''}`;
    const value = item.querySelector('.stat-value')?.textContent ?? null;
    if (before.get(key) === undefined || before.get(key) === value) continue;
    item.classList.add('is-changed');
    item.addEventListener('animationend', () => item.classList.remove('is-changed'), { once: true });
  }
}

function render({ route = 'replace' } = {}) {
  // One list stands open at a time: the way to export or copy gives way to any other (Plan decision 102).
  if (state.nextOpen || state.filterOpen || state.treeFilterOpen || state.reviewFilterOpen || state.foldOpen || state.rowMenu !== null) state.exportOpen = false;
  const statsBefore = statValuesOf();
  draw();
  // The statistics whose numbers changed with the drawing play their change (Plan decision 108).
  animateChangedStats(statsBefore);
  // The menu of a row stands where its button is in the window (Plan decision 100).
  placeRowMenu();
  // The sentinel at the end of what is drawn of the list of the plan has the next batch drawn when it comes into view (Plan decision 116).
  placeListSentinel();
  // The entries under the entries that were drawn open and not read yet are asked for now that the drawing gathered them (Plan decision 116).
  flushChildren();
  state.drawn = shown();
  if (state.tree === null) return;
  document.title = pageTitle();
  writeRoute(route);
  // The plan the page stands on is kept for the next time the page opens.
  if (state.view !== 'detail') rememberPlan(state.plan);
  syncModal();
  // The hint of the picked entries follows the drawing and the modal window, which may cover it (Plan decision 112).
  updatePickHint();
}

/** The title of the tab: the pages above the one that is open — or the name of the activity page —, the number of what needs a person when something does, and the name of the board. */
function pageTitle() {
  const attention = state.sessions?.attention ?? 0;
  const codes = codesOfPage();
  const name = state.view === 'activity' ? t('activityView') : codes.join(' ');
  return `${attention > 0 ? `(${attention}) ` : ''}${name === '' ? '' : `${name} · `}${t('title')}`;
}

/** The number of sessions that have not ended and the number of what needs a person, as the service states them. */
const activityNumbers = () => ({ running: (state.sessions?.counts.queued ?? 0) + (state.sessions?.counts.running ?? 0), attention: state.sessions?.attention ?? 0 });

/**
 * Draws what the way to the activity center states — the number of the
 * sessions that have not ended and the mark of what needs a person — and the
 * title of the tab, without drawing the page: for a change that came while
 * the user works in a form or drags a card, which waits to be drawn.
 */
function updateActivityMarks() {
  document.title = pageTitle();
  const link = find('[data-testid=activity-link]');
  if (link) link.replaceChildren(svgIcon(ICONS.activity), h('span', {}, t('activityView')), ...activity.marks(activityNumbers()));
}

// ---- The routes of the pages: the plan page, the list page of a requirement and the page of an entry

/** The route of the plan page: the root of the board. */
const PLAN_ROUTE = '/';

/** The route of the list page of a requirement. */
const routeOf = (code) => `/requirements/${encodeURIComponent(code)}`;

/** The route of the activity center, with or without a slash at the end; its filters are named in the parameters of the address. */
const ACTIVITY_ROUTE = '/activity';

/** Whether the address of the browser stands on the activity page. */
const isActivityRoute = () => window.location.pathname === ACTIVITY_ROUTE || window.location.pathname === `${ACTIVITY_ROUTE}/`;

/** The address of the activity page with the filters that are not at their default. */
const activityAddress = () => {
  const query = filtersQuery(state.activity).toString();
  return `${ACTIVITY_ROUTE}${query === '' ? '' : `?${query}`}`;
};

/** The route of the page of an entry of a requirement — a feature, a task or a Hotfix entry, by its code; a step has no page of its own. */
const routeOfEntry = (requirement, code) => `${routeOf(requirement)}/${encodeURIComponent(code)}`;

/**
 * What a route names, or `null` when it is not a route of the pages: the code
 * of the requirement, and the code of the entry when the route is the page
 * of an entry.
 */
function readRoute(pathname) {
  const match = /^\/requirements\/(REQ[0-9]{3,})(?:\/([^/]+))?\/?$/.exec(pathname);
  return match ? { code: match[1], entry: match[2] ?? null } : null;
}

/** The feature, the task or the Hotfix entry of a requirement that a code names, or `null` when there is none; a step is not looked for, as it has no page of its own. */
function findEntry(requirement, code) {
  if (!requirement || code === undefined || code === null) return null;
  return (
    requirement.features.find((feature) => feature.code === code) ??
    requirement.features.flatMap((feature) => feature.tasks ?? []).find((task) => task.code === code) ??
    requirement.hotfixes.find((entry) => entry.code === code) ??
    null
  );
}

/** The entry above an entry — the feature of a task, the task or the Hotfix entry of a step — or `null` when there is none. */
function parentOf(requirement, entry) {
  if (!requirement || !entry) return null;
  for (const feature of requirement.features) {
    if ((feature.tasks ?? []).some((task) => task.code === entry.code)) return feature;
    const task = (feature.tasks ?? []).find((item) => (item.steps ?? []).some((step) => step.code === entry.code));
    if (task) return task;
  }
  return requirement.hotfixes.find((hotfix) => (hotfix.steps ?? []).some((step) => step.code === entry.code)) ?? null;
}

/** The entry whose page is open, or `null` when the page is not the page of an entry — the list of a requirement or the plan page. A document reached by a link, or the Plan of the requirement, is shown on the page it was reached from. */
function pageEntry() {
  const requirement = state.view === 'detail' ? selected() : null;
  const entry = requirement ? findEntry(requirement, state.page) : null;
  // An entry that is gone — removed or renumbered while its page was open — closes its page.
  if (!entry) state.page = null;
  return entry;
}

/** The codes of the pages above the page that is open, from the requirement to the entry whose page it is, for the bar at the top and the title of the tab. */
function codesOfPage() {
  const requirement = state.view === 'detail' ? selected() : null;
  if (!requirement) return [];
  const entry = pageEntry();
  const above = [];
  for (let parent = entry ? parentOf(requirement, entry) : null; parent; parent = parentOf(requirement, parent)) above.unshift(parent.code);
  return [requirement.code, ...above, ...(entry ? [entry.code] : [])];
}

/**
 * Draws the way to the page that is open in the bar at the top of the page:
 * the plan page, the requirement and each entry above the page of an entry,
 * by their codes — the titles stay out of the bar. Each of them but the page
 * itself leads to its page; the page that is open is marked as the current
 * one. It stands for the tabs of the views that were there before: the codes
 * name the pages a move of the user can go to.
 */
function drawTrail() {
  const nav = find('[data-testid=views]');
  nav.setAttribute('aria-label', t('trail'));
  const requirement = state.view === 'detail' ? selected() : null;
  const crumbs = [{ label: t('planView'), route: PLAN_ROUTE, icon: 'home' }];
  if (requirement) {
    const entry = pageEntry();
    crumbs.push({ label: requirement.code, route: routeOf(requirement.code), icon: 'req' });
    for (let parent = entry ? parentOf(requirement, entry) : null; parent; parent = parentOf(requirement, parent)) crumbs.push({ label: parent.code, route: routeOfEntry(requirement.code, parent.code), icon: levelIcon(parent.code) });
    if (entry) crumbs.push({ label: entry.code, route: null, icon: levelIcon(entry.code) });
  }
  const last = crumbs.length - 1;
  // On the activity page the page that is open is the way to the activity center, which stands after the crumbs; the crumbs all lead to a page then.
  const current = state.view !== 'activity';
  nav.replaceChildren(
    ...crumbs.flatMap((crumb, index) => {
      const label = { 'data-testid': 'crumb', 'data-code': index === 0 ? '' : crumb.label };
      return [
        ...(index === 0 ? [] : [h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '›')]),
        index === last && current
          ? h('span', { ...label, class: 'tab is-active', 'aria-current': 'page' }, svgIcon(ICONS[crumb.icon]), crumb.label)
          : h('button', { ...label, type: 'button', class: 'tab', onclick: () => navigate(crumb.route) }, svgIcon(ICONS[crumb.icon]), crumb.label),
      ];
    }),
    // The way to the activity center stands at the end of the way on every page: the page that is open there, else a button that goes to it — with the number of the sessions that have not ended and the mark of what needs a person.
    h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '›'),
    activity.link({ active: state.view === 'activity', ...activityNumbers() }),
  );
}

/**
 * Goes to the page a route names by a move of the user: the route is added to
 * the history of the browser and the page is shown. `line` places the
 * document of the page's entry at a line other than the entry's own — at a
 * step, which has no page of its own.
 */
function navigate(route, line = undefined) {
  // The address of the page is its path and its parameters: while a file is shown beside the page of an entry, the parameter names it — going to the page of the entry then shows its document.
  if (route === window.location.pathname && window.location.search === '') return;
  window.history.pushState(null, '', route);
  showRoute(line);
}

/**
 * Puts the address of the browser in step with the page that is open, when
 * the two differ: the plan page is at the root of the board, the list page of
 * a requirement at `/requirements/<code>` and the page of an entry at
 * `/requirements/<code>/<entry>`, so that a refresh stays on the page, and the
 * history of the browser holds an entry of its own for each of them. A move
 * of the user adds an entry to the history; anything else replaces the
 * address — a route that differs by a slash only, or a page whose
 * requirement or entry is gone. The activity page is at `/activity`, with
 * the filters that are not at their default in the parameters of its address.
 */
function writeRoute(mode) {
  const address = state.view === 'activity' ? activityAddress() : pageAddress();
  if (address === `${window.location.pathname}${window.location.search}`) return;
  if (mode === 'push') window.history.pushState(null, '', address);
  else window.history.replaceState(null, '', address);
}

/** The address of the page of a requirement or of an entry that is open: its route, and the file that is shown beside it when it is not the document of the entry. */
function pageAddress() {
  const requirement = state.view === 'detail' ? selected() : null;
  const entry = pageEntry();
  const route = !requirement ? PLAN_ROUTE : entry ? routeOfEntry(requirement.code, entry.code) : routeOf(requirement.code);
  // A file that is shown, when it is not the document of the page's entry, is named in the address — by its path from the directory of the requirement —, so that a refresh stays on it.
  const file = state.doc?.path && requirement && state.doc.path !== entry?.path && state.doc.path.startsWith(`${requirement.path}/`) ? state.doc.path.slice(requirement.path.length + 1) : null;
  // The plan page names the plan that is selected in its address — `?plan=<identifier>` —, so that a refresh stays on it; the requirements that are not scheduled name no plan.
  const query = file !== null ? `?doc=${encodeURIComponent(file)}` : requirement || state.plan === null ? '' : `?plan=${encodeURIComponent(String(state.plan))}`;
  return `${route}${query}`;
}

/** The file the address names, as the page of a requirement is opened: its path from the directory of the requirement, or `null` when the address names none. */
function docParam(requirement) {
  const value = new URLSearchParams(window.location.search).get('doc');
  if (!value || value.includes('..')) return null;
  return `${requirement.path}/${value}`;
}
/** Opens one view; a requirement that is open stays selected for the way back. A move between the pages adds an entry to the history of the browser. */
function showView(view, { route = 'push' } = {}) {
  const previous = state.view;
  state.view = view;
  state.form = null;
  state.planForm = null;
  state.workspaceForm = false;
  state.confirmRemove = null;
  // The requirement opens on its list; a document that was read is closed with the view, and so is the page of an entry.
  if (view !== 'detail') {
    state.page = null;
    if (state.doc !== null) {
      revokeImages();
      state.doc = null;
    }
  }
  // The page of a requirement opens at its top with every entry folded, so that the requirement is seen as a whole first; the choices of folding the user makes stay while the page of a requirement stays open.
  if (view === 'detail' && previous !== 'detail') {
    state.foldMode = 'all';
    state.overrides.clear();
    state.scrollMode = 'top';
  }
  render({ route });
}

/**
 * Reads the entries under every entry above the entry `code` of a
 * requirement — the tasks under the feature it stands under, the steps under
 * the task — and puts them under the entries of the tree (Plan decision 116),
 * so that the tree holds the way to the entry; an entry the requirement
 * does not hold leads to no call at all.
 */
async function showPath(requirement, code) {
  const answer = await api(`/tree/children?req=${encodeURIComponent(requirement)}&path=${encodeURIComponent(code)}`);
  attachChildren(requirement, answer.children ?? {});
}

/**
 * Shows the page a route names, as the browser goes back and forward, when
 * the page is opened and when the user moves to a page: the plan page, the
 * list page of a requirement, or the page of an entry — its document beside
 * the tree, at the entry's place or at the line `line` names. The address is
 * not written into the history — only replaced when it does not lead to the
 * page it names: a requirement the workspace does not hold, or a number that
 * is only reserved, shows the plan page instead; an entry the requirement
 * does not hold shows the list page of the requirement instead; and that is
 * said.
 */
function showRoute(line = undefined, route = readRoute(window.location.pathname)) {
  // The activity page: its filters are the ones its address names.
  if (isActivityRoute()) {
    state.activity = readFilters(new URLSearchParams(window.location.search));
    state.page = null;
    showView('activity', { route: 'replace' });
    // The sessions were read for another day than the one the address names: they are read anew for that day.
    if (state.activity.date !== null && state.sessions?.date !== state.activity.date) load().then(() => render()).catch(() => {});
    return;
  }
  const requirement = route === null ? null : (state.tree?.requirements.find((candidate) => candidate.code === route.code) ?? null);
  const page = requirement && !requirement.reserved ? requirement : null;
  if (page) {
    // A document that was read belongs to the requirement it was read in.
    if (state.selected !== page.code && state.doc !== null) {
      revokeImages();
      state.doc = null;
    }
    state.selected = page.code;
    // The address names a file of the requirement: it is shown in the document.
    // The address names a file of the requirement: it is shown in the document, on the list of the requirement or beside the page of an entry.
    const named = docParam(page);
    if (named !== null && route.entry === null) {
      state.page = null;
      state.doc = { path: named, line: 1, code: null, locate: false };
      showView('detail', { route: 'replace' });
      loadDocument(state.doc);
      return;
    }
    const entry = route.entry === null ? null : findEntry(page, route.entry);
    if (entry) {
      state.page = entry.code;
      const known = putDocument(entry);
      if (named !== null) {
        state.doc = { path: named, line: 1, code: null, locate: false };
        showView('detail', { route: 'replace' });
        loadDocument(state.doc);
        return;
      }
      if (line !== undefined) state.doc.line = line;
      showView('detail', { route: 'replace' });
      if (!known) loadDocument(state.doc);
      return;
    }
    // The requirement opens in the reading view at its Plan (Plan decision 125): the list of its entries is no more — the entries are worked with in the plan view.
    const asking = route.entry !== null && !state.children.asked.has(`${page.code}|${route.entry}`);
    if (asking) {
      // The entry may stand under an entry whose entries were not read yet (Plan decision 116): the entries under every entry above it are read — once — and the route is shown again when they came; the requirement is opened meanwhile.
      state.children.asked.add(`${page.code}|${route.entry}`);
      showPath(page.code, route.entry)
        // The address follows the page that is shown meanwhile: the route read before is shown again, not that address.
        .then(() => showRoute(line, route))
        .catch(() => { state.children.asked.delete(`${page.code}|${route.entry}`); });
    }
    state.page = null;
    // The Plan is put in the reading view before the view is drawn, so that the page is not drawn once without a document.
    openPlanInReadingView(page);
    showView('detail', { route: 'replace' });
    if (route.entry !== null && !asking) toast(t('noEntry', { code: route.entry, requirement: page.code }), { failure: true });
    return;
  }
  state.page = null;
  // The plan page opens with the plan its address names; when the address names none — the page was just opened, or the way back to the plans was taken —, with the plan it opened last on this browser, else with the requirements that are not scheduled.
  const named = new URLSearchParams(window.location.search).get('plan');
  state.plan = named === null ? rememberedPlan() : planParam();
  resetBatches();
  showView('plan', { route: 'replace' });
  if (route !== null) toast(t('noRequirement', { code: route.code }), { failure: true });
}

/** Opens the form that makes a requirement, or closes it; a change that waited while it was open is drawn when it closes. */
function showForm(form) {
  state.form = form;
  render();
  if (!form) applyPending();
}

// ---- Live updates: the channel of the service and reading the workspace anew

// The controls of the page in which the user types or chooses; a page that is drawn again would lose what was typed and close what was chosen.
const EDITABLE = 'input:not([type=checkbox]), textarea, select';

// How soon the page opens the channel again after it was lost, at first and at most; and after how long a silence of the channel it is opened again.
const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 10000;
const SILENT_MS = 60000;

/** Whether the user is working in a form of the page — typing, choosing in a menu, or dragging a card. */
function busy() {
  const active = document.activeElement;
  return state.form !== null || state.planForm !== null || state.workspaceForm || state.writing > 0 || main.querySelector('.is-dragging') !== null || (active !== null && main.contains(active) && active.matches(EDITABLE));
}

/** Draws in a change that waited while the user was working in a form, now that they are done. */
function applyPending() {
  if (!state.stale || busy()) return;
  state.stale = false;
  refresh();
}

/** What has the focus inside the page, as a selector that finds the element again after the page was drawn; nothing for a control of a form, which is never replaced while it has the focus. */
function captureFocus() {
  const active = document.activeElement;
  if (active === null || !main.contains(active)) return null;
  const marked = active.closest('[data-status-of], [data-move], [data-fold], [data-doc-of], [data-code], [data-testid]');
  if (!marked) return null;
  for (const name of ['status-of', 'move', 'fold', 'doc-of', 'code', 'testid']) {
    const value = marked.getAttribute(`data-${name}`);
    if (value !== null) return `[data-${name}="${CSS.escape(value)}"]`;
  }
  return null;
}

/**
 * Reads the workspace anew — the service keeps it in step before it answers
 * — and draws the page again when something changed: the settings, the tree
 * of the entries, the plans, or the text of the document that is shown. What
 * the user did stays as it was: the place of the page, the way the nodes are
 * folded, the requirement and the document that are open, the block of the
 * document that is being read and the element that has the focus. Nothing is
 * drawn while the user works in a form or drags a card: the change waits
 * until they are done.
 */
async function refresh() {
  // A change that comes while the workspace is being read anew, or before the page drew it the first time, is read afterwards.
  if (state.refreshing || state.tree === null) {
    state.stale = true;
    return;
  }
  state.stale = false;
  state.refreshing = true;
  try {
    await load();
    // The language of the page follows the working language of the workspace while the user chose none on this browser; what was drawn is drawn again when the language changed or its texts were not read before.
    if (await loadTexts()) state.drawn = null;
    // What the directories hold for the browser is read anew; a document that is shown is read anew as well, and one that cannot be read any more stays as it was.
    state.browserCache.clear();
    if (state.doc !== null && state.doc.path !== '' && state.doc.text !== undefined) {
      const result = await api(`/doc?path=${encodeURIComponent(state.doc.path)}`).catch(() => null);
      if (result !== null) Object.assign(state.doc, { text: result.text, kind: result.kind, size: result.size, truncated: result.truncated, lines: result.lines, total: result.total });
    }
  } catch {
    // The service does not answer: the channel is opened again and the next change reads the workspace anew.
  } finally {
    state.refreshing = false;
  }
  // Nothing is drawn while the user works in a form or drags a card: the change waits until they are done. What stands around the page — the way to the activity center and the title of the tab — is drawn anyway: it does not touch the form.
  if (busy()) {
    state.stale = true;
    updateActivityMarks();
    return;
  }
  // Only a difference from what was drawn is drawn — a change the board made itself, or one that was read already, leaves the page as it is.
  if (shown() !== state.drawn) {
    const focus = captureFocus();
    state.scrollMode = 'keep';
    render();
    if (focus) main.querySelector(focus)?.focus({ preventScroll: true });
  }
  applyPending();
}

/** The name of the event a message of the channel carries, in the form of server-sent events; a comment carries none. */
function eventOf(message) {
  for (const line of message.split('\n')) {
    if (line.startsWith('event:')) return line.slice(6).trim();
  }
  return null;
}

/** What a message of the channel carries, as the object its data line states; `null` when it carries nothing that can be read. */
function dataOf(message) {
  for (const line of message.split('\n')) {
    if (!line.startsWith('data:')) continue;
    try {
      return JSON.parse(line.slice(5).trim());
    } catch {
      return null;
    }
  }
  return null;
}

function setLive(status) {
  state.live.status = status;
  // Stated on the page as well, so that a test of the page can tell how the channel stands.
  document.body.dataset.live = status;
}

/**
 * Reads the channel through which the service tells of a change of the
 * workspace, and reads the workspace anew at every message. The channel is
 * read with `fetch`; its body is read in the form of server-sent events. A
 * channel that is lost — the service stopped, or the machine slept — is
 * opened again, each time after a longer wait. A service that refuses the
 * call — the board is not served at the address this page was opened at —
 * is not tried again: the page does not reach the service as it expects.
 */
async function connectEvents() {
  if (state.live.status === 'refused') return;
  clearTimeout(state.live.timer);
  const controller = new AbortController();
  // A channel that was open before is left to the newer try, whichever way it ends.
  state.live.controller?.abort();
  state.live.controller = controller;
  setLive('connecting');
  try {
    const response = await fetch(`${CONFIG.api}/events`, { signal: controller.signal });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw Object.assign(new Error(data.error ?? `HTTP ${response.status}`), { refused: response.status === 403 });
    }
    state.live.delay = 0;
    setLive('on');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      state.live.seen = Date.now();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const message = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        // A change of the workspace, or of a session of the activity center, reads everything anew; a change of the activity of the entries is taken as it comes, and the tree is drawn again at once.
        const event = eventOf(message);
        if (event === 'change' || event === 'session') refresh();
        if (event === 'activity') applyActivity(dataOf(message)?.entries);
      }
    }
    throw new Error('the channel was closed');
  } catch (error) {
    if (state.live.controller !== controller) return;
    state.live.controller = null;
    if (error.refused) {
      setLive('refused');
      toast(t('loadFailed', { message: error.message }), { failure: true });
      return;
    }
    setLive('lost');
    state.live.delay = Math.min(state.live.delay === 0 ? RETRY_MIN_MS : state.live.delay * 2, RETRY_MAX_MS);
    state.live.timer = setTimeout(connectEvents, state.live.delay);
  }
}

/** Opens the channel anew when it has been silent for longer than the service lets it be: the machine slept, or the connection died without the page being told. */
function checkLive() {
  if (state.live.status === 'on' && Date.now() - state.live.seen > SILENT_MS) connectEvents();
}

// ---- The activity center: the sessions of the board and the entries in progress from outside the board

// The entries of the tree by their identifier — with the requirement each belongs to and the entry above it —, for the tree that was read last.
let indexedTree = null;
let indexed = new Map();

/** The requirement an entry belongs to, the entry itself and the entry above it, by the identifier of the entry in the store; `undefined` when the tree holds no such entry. */
function entryOf(itemId) {
  // Nothing is asked for an entry that is not there — the entry above a requirement, for one.
  if (itemId === undefined || itemId === null) return undefined;
  if (indexedTree !== state.tree) {
    indexed = new Map();
    for (const requirement of state.tree?.requirements ?? []) {
      const put = (entry, parent) => indexed.set(entry.id, { requirement, entry, parent });
      put(requirement, null);
      for (const feature of requirement.features) {
        put(feature, requirement);
        for (const task of feature.tasks ?? []) {
          put(task, feature);
          for (const step of task.steps ?? []) put(step, task);
        }
      }
      for (const hotfix of requirement.hotfixes) {
        put(hotfix, requirement);
        for (const step of hotfix.steps ?? []) put(step, hotfix);
      }
    }
    indexedTree = state.tree;
  }
  return indexed.get(itemId);
}

/** Opens the page of an entry the tree holds; a step has no page of its own — the page of the entry above it opens at the line of the step. */
function openEntryById(itemId) {
  if (entryOf(itemId) === undefined) {
    // The entry stands under an entry whose entries were not read yet (Plan decision 116): the entries under every entry above it are read by the identifier of the entry, and the page opens when they came.
    if (state.children.asked.has(itemId)) return;
    state.children.asked.add(itemId);
    api(`/tree/children?path=${encodeURIComponent(itemId)}`)
      .then((answer) => { attachChildren(answer.req, answer.children ?? {}); openEntryById(itemId); })
      .catch(() => { state.children.asked.delete(itemId); });
    return;
  }
  const found = entryOf(itemId);
  const { requirement, entry, parent } = found;
  if (entry.kind === 'step') navigate(routeOfEntry(requirement.code, parent.code), entry.line);
  else if (entry.kind === 'req') navigate(routeOf(requirement.code));
  else navigate(routeOfEntry(requirement.code, entry.code));
}

/** Opens the page of an entry that is in progress from outside the board: the entry of the tree that carries its code — the one whose work session names the same session, when several do. */
function openOutsideEntry({ code, sessionId }) {
  entryOf(null);
  const candidates = [...indexed.values()].filter((found) => found.entry.code === code && !found.requirement.reserved);
  const found = candidates.find((candidate) => candidate.entry.work?.sessionId === sessionId) ?? candidates[0];
  if (found) openEntryById(found.entry.id);
}

/** Cancels one session; the message comes from the answer of the write. */
const cancelSession = (session) => perform(() => api('/sessions/cancel', { method: 'POST', body: { id: session.id } }), () => t('cancelSubmitted', { code: session.code }));

/** Cancels every session of a batch that waits or runs. */
const cancelBatch = (batch) => perform(() => api('/sessions/cancel', { method: 'POST', body: { batch } }), () => t('cancelBatchSubmitted', { batch }));

/** Carries a session that ended as refused through after all, with the reason a person states; the message comes from the answer of the write. */
const forceSession = (session, reason) => perform(() => api('/sessions/force', { method: 'POST', body: { id: session.id, reason } }), () => t('forceSubmitted', { code: session.code }));

/** Drops a session that ended as refused: it stays refused and needs nobody any more. */
const dropSession = (session) => perform(() => api('/sessions/drop', { method: 'POST', body: { id: session.id } }), () => t('dropSubmitted', { code: session.code }));

/** Has the entries a refused session waits for completed first: a session of the action complete starts for each of them. */
const completeUpstream = (session) => perform(() => api('/sessions/complete-upstream', { method: 'POST', body: { id: session.id } }), () => t('upstreamSubmitted', { code: session.code }));

/** Carries the ticked parts of a proposal out: the server writes them through the command layer; `items` names the parts by their number. */
const confirmProposal = (session, items) => perform(() => api('/sessions/confirm', { method: 'POST', body: { id: session.id, decision: 'execute', items } }), () => t('proposalSubmitted', { code: session.code }));

/** Drops the proposal of a session that waits for a person: the session ends as cancelled and nothing is written. */
const dropProposal = (session) => perform(() => api('/sessions/confirm', { method: 'POST', body: { id: session.id, decision: 'drop' } }), () => t('proposalDropped', { code: session.code }));

/** Draws the part of the activity page that changes with the filters and with the sessions again. */
function redrawActivityBody() {
  const body = main.querySelector('[data-testid=activity-body]');
  if (body === null) return;
  body.replaceChildren(...activity.body());
  body.classList.toggle('has-detail', activity.hasDetail());
  updateWorkTimers();
}

/** Opens — or closes, with `null` — the detail of a session; the page itself stays where it is. */
function selectSession(id) {
  if (state.activity.session === id) return;
  state.activity.session = id;
  writeRoute('replace');
  redrawActivityBody();
}

/** Narrows the list by the code or the title of an entry as the user types; the page itself is not drawn again, so that what was typed stays. */
function searchSessions(text) {
  state.activity.search = text;
  writeRoute('replace');
  redrawActivityBody();
}

/** Changes a filter of the activity page and draws the page again; a day of the history that changed reads the sessions of that day first. `testid` names the control that keeps the focus. */
async function setActivityFilters(patch, testid) {
  const dayChanged = patch.date !== undefined && patch.date !== state.activity.date;
  Object.assign(state.activity, patch);
  if (dayChanged) state.activity.session = null;
  if (dayChanged) {
    try {
      await load();
    } catch (error) {
      toast(t('failed', { message: error.message }), { failure: true });
      return;
    }
  }
  render();
  if (testid) main.querySelector(`[data-testid=${testid}]`)?.focus({ preventScroll: true });
}

/** The activity center, made with what the page gives it; the way to it from another page keeps the filters of the activity page. */
const activity = createActivity({ state, h, t, svgIcon, ICONS, levelIcon, durationText, entryOf, openEntry: openEntryById, openOutside: openOutsideEntry, cancel: cancelSession, cancelBatch, force: forceSession, drop: dropSession, completeUpstream, confirmProposal, dropProposal, setFilters: setActivityFilters, search: searchSessions, select: selectSession, redraw: redrawActivityBody, updateTimers: updateWorkTimers, open: () => navigate(activityAddress()) });

/** Starts the page: reads the texts of the page in its language and the workspace, and draws it; when the service does not answer, the page says so. */
async function start() {
  // The menu of the languages: a choice shows the page in that language; the menu names the language of the page again when that language cannot be shown.
  const select = find('[data-testid=lang-select]');
  select.addEventListener('change', async () => {
    await switchLang(select.value);
    select.value = state.lang;
  });
  // The tree at the left of the reading view takes the width the user gave it on this browser.
  // The panes at the left take the widths the user gave them on this browser.
  for (const pane of ['tree', 'plan']) setPaneWidth(pane, readPaneWidth(pane));
  // The outline follows the page.
  main.addEventListener('scroll', () => {
    updateCompactHead();
    updateOutline();
  });
  // While the page or a list in it scrolls, and when the window changes size, the menu of a row follows its button (Plan decision 100).
  main.addEventListener('scroll', placeRowMenu, { capture: true, passive: true });
  window.addEventListener('resize', placeRowMenu);
  main.addEventListener('click', (event) => {
    // The list of the entries that can be started closes on a click anywhere but on its own button and list; the click goes on to what it hit.
    if (state.nextOpen && !event.target.closest?.('.next-wrap')) {
      state.nextOpen = false;
      state.scrollMode = 'keep';
      render();
    }
    // The lists of the statuses and of the states of the review close the same way, and so does the menu of a row.
    if ((state.filterOpen || state.treeFilterOpen || state.reviewFilterOpen || state.foldOpen || state.exportOpen) && !event.target.closest?.('.filter-wrap')) {
      state.filterOpen = false;
      state.treeFilterOpen = false;
      state.reviewFilterOpen = false;
      state.foldOpen = false;
      state.exportOpen = false;
      state.scrollMode = 'keep';
      render();
    }
    if (state.rowMenu !== null && !event.target.closest?.('.row-menu-wrap')) {
      state.rowMenu = null;
      state.scrollMode = 'keep';
      render();
    }
    const link = event.target.closest?.('a[data-document]');
    if (!link) return;
    event.preventDefault();
    followDocumentLink(link);
  });
  // The room of the tree at the left of a document follows the size of the window.
  window.addEventListener('resize', updateCompactHead);
  // The copy shortcut of the system copies the entries picked as a table (Plan decision 102).
  document.addEventListener('keydown', copyPickedOnKey);
  // The list of the entries that can be started closes on Escape, wherever the page has the focus.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && (state.nextOpen || state.filterOpen || state.treeFilterOpen || state.reviewFilterOpen || state.rowMenu !== null || state.foldOpen || state.exportOpen)) {
      state.nextOpen = false;
      state.filterOpen = false;
      state.treeFilterOpen = false;
      state.reviewFilterOpen = false;
      state.foldOpen = false;
      state.exportOpen = false;
      state.rowMenu = null;
      state.scrollMode = 'keep';
      render();
    }
  });
  // A change that was told while a control of a form had the focus is drawn once the focus leaves it.
  main.addEventListener('focusout', () => setTimeout(applyPending, 0));
  // The channel ends with the page, and is opened again when the page comes back or the network does.
  window.addEventListener('pagehide', () => {
    clearTimeout(state.live.timer);
    state.live.controller?.abort();
    state.live.controller = null;
    setLive('off');
  });
  window.addEventListener('pageshow', () => {
    if (state.live.controller === null) connectEvents();
  });
  window.addEventListener('online', connectEvents);
  document.addEventListener('visibilitychange', checkLive);
  setInterval(checkLive, 10000);
  // The work sessions that are shown state the time since they began, now and then.
  setInterval(updateWorkTimers, 30000);
  // Going back and forward in the browser shows the page its address names.
  window.addEventListener('popstate', () => showRoute());
  // The channel opens before the workspace is read, so that a change that comes in between is told as well.
  connectEvents();
  // The activity page opens with the filters its address names, so that the sessions of the day it names are read.
  if (isActivityRoute()) state.activity = readFilters(new URLSearchParams(window.location.search));
  // The texts come first — they are served with the page — so that the loading panel speaks the language of the page; when the working language of the workspace decides the language, the texts of that language are read again once the settings are in.
  await loadTexts().catch(() => {});
  // The texts are in when the panel appears: their step is done from the start.
  loadingDone.add('texts');
  drawLoading();
  try {
    await load();
  } catch (error) {
    await loadTexts().catch(() => {});
    showNoticePage(t('loadFailed', { message: error.message }));
    return;
  }
  await loadTexts().catch(() => {});
  loadingStep('texts', 'done');
  loadingStep('draw', 'active');
  // The page opens where its address stands: the plan page, or the page of a requirement.
  showRoute();
  applyPending();
}

start();
