// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The page of the board, read as text: what it does with icons and with the words of its two languages.
// The page runs in a browser; these checks need none — a browser that is not the one the user has
// would show them what it likes and hide what it refuses.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../board/app.js', import.meta.url), 'utf8');

test('页面：the script of the page is whole — Node reads it to its end without a complaint', () => {
  // A page script that cannot be read does not run at all: nothing of the page is drawn. The other checks read parts of the script, so this one reads all of it — as the module it is, wherever the skill is installed.
  const checked = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: source, encoding: 'utf8' });
  assert.equal(checked.status, 0, checked.stderr);
});

test('页面：the script of the page runs from its first line to its last without naming something that is not there yet', async () => {
  // A constant that is used at the top of the script before it is declared leaves the page blank: the browser stops at the first line. The script is run here once, against a page that answers anything, up to the point where it waits for the service.
  const anything = new Proxy(function () {}, {
    get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : anything),
    apply: () => anything,
    construct: () => anything,
    set: () => true,
  });
  const unhandled = [];
  const onUnhandled = (error) => unhandled.push(error);
  process.on('unhandledRejection', onUnhandled);
  try {
    // What the script takes from its modules stands for anything as well: the renderer of the documents and the activity center.
    const imported = [...source.matchAll(/^import \{ ([^}]+) \} from '[^']+';\n/gm)].flatMap((match) => match[1].split(',').map((name) => name.trim()));
    const run = vm.runInNewContext(`${source.replace(/^import \{ [^}]+ \} from '[^']+';\n/gm, '').replace(/\nstart\(\);\s*$/, '\n')}\nstart`, {
      ...Object.fromEntries(imported.map((name) => [name, anything])),
      document: anything,
      window: anything,
      localStorage: anything,
      navigator: anything,
      sessionStorage: anything,
      history: anything,
      location: anything,
      fetch: () => new Promise(() => {}),
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      URLSearchParams: class { get() { return null; } },
      CSS: { escape: (text) => text },
      AbortController,
      URL,
      performance,
      console,
    });
    // The page starts and waits for the service; a rejection before that is a mistake of the script.
    run().catch((error) => unhandled.push(error));
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
  assert.deepEqual(unhandled.map((error) => String(error?.message ?? error)), []);
});

/** A declaration of the page as text: from `start` to the first line after it that is `end` on its own. */
function partOf(start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `the page has no ${start}`);
  const to = source.indexOf(`\n${end}\n`, from);
  assert.notEqual(to, -1, `the part that starts with ${start} does not end with ${end}`);
  return source.slice(from, to + 1 + end.length);
}

/** What a declaration states — the value without `const name = ` and without the semicolon. */
const stated = (start, end) => partOf(start, end).slice(start.length).replace(/;\s*$/, '');

/** What a declaration that takes one line states, in the same way. */
const statedLine = (prefix) => {
  const line = source.split('\n').find((text) => text.startsWith(prefix));
  assert.ok(line, `the page has no line that starts with ${prefix}`);
  return line.slice(prefix.length).replace(/;\s*$/, '');
};

/**
 * A document that follows the rule of attribute names to the letter — as the
 * browser of the desktop application does, while a newer one takes any name:
 * a name that starts with a digit is refused. With such a document a mistake
 * shows as it does for the user, not as a picture that is simply blank.
 */
const STRICT = {
  createElementNS(namespace, tag) {
    const element = {
      tag,
      attributes: {},
      children: [],
      append(child) {
        this.children.push(child);
      },
      setAttribute(name, value) {
        if (!/^[A-Za-z_:][A-Za-z0-9_.:-]*$/.test(name)) throw new SyntaxError(`'${name}' is not a valid attribute name`);
        this.attributes[name] = String(value);
      },
    };
    return element;
  },
};

test('页面：every icon is drawn from the shapes of its icon — a call of svgIcon names ICONS', () => {
  const calls = [...source.matchAll(/(?<!function )\bsvgIcon\(/g)];
  assert.ok(calls.length > 20, `the page draws ${calls.length} icons`);
  for (const call of calls) {
    const argument = source.slice(call.index + 'svgIcon('.length).split(')')[0];
    assert.match(argument, /ICONS/, `svgIcon is given "${argument}", which does not name the shapes of an icon`);
  }
});

test('页面：an icon is drawn from its shapes and from its name alike, in a browser that refuses an attribute name which starts with a digit', () => {
  const icons = vm.runInNewContext(`(${stated('const ICONS = ', '};')})`, {});
  const draw = vm.runInNewContext(`(${partOf('function svgIcon(shapes) {', '}')})`, { document: STRICT, ICONS: icons });
  // The shapes of an icon: a path for each of them, each with what draws it.
  const drawn = draw(icons.task);
  assert.equal(drawn.children.length, icons.task.length);
  assert.ok(drawn.children.every((path) => typeof path.attributes.d === 'string'));
  // A name that reaches the function where its shapes are meant draws the same icon; an unknown name draws no path — neither throws.
  const named = draw('task');
  assert.deepEqual(named.children.map((path) => path.attributes), drawn.children.map((path) => path.attributes));
  assert.equal(draw('no-such-icon').children.length, 0);
  assert.equal(draw('home').children.length, icons.home.length);
});

test('页面：a status is written only through the interface of the board — the calls of /api/status and /api/actions — and never edited on the page', () => {
  // The board is for watching the entries change while work goes on: the status of an entry is a label, the status of a step is the picture of a box. Nothing on the page edits a status in place: there is no control for it, and no code that writes a document.
  assert.doesNotMatch(source, /'data-testid': '(status-button|step-checkbox)'/);
  assert.match(source, /'data-testid': 'status-label'/);
  assert.match(source, /'data-testid': 'step-state'/);
  assert.doesNotMatch(source, /writeFile|\.md['"]\s*,\s*(await|\w+\()|\/api\/doc[^\n]*method: 'POST'/);
  // Every element that states a status is a span, whatever entry it states it for.
  const labels = [...source.matchAll(/class: `status status-/g)];
  assert.ok(labels.length >= 2, 'the page states the status of a requirement and of an entry');
  for (const label of labels) {
    const opening = source.lastIndexOf('h(', label.index);
    assert.match(source.slice(opening, opening + 24), /^h\(\s*'span'/, 'a status is stated by a span');
  }
  // What changes a status asks the board: the actions go through /api/actions and name the action and the entry; the page holds no other call that changes a status.
  const writes = [...source.matchAll(/api\('(\/[a-z/-]+)'/g)].map((match) => match[1]);
  assert.ok(writes.includes('/actions'), 'the page triggers actions through the interface');
  for (const call of writes) assert.ok(!/\/doc|\/files/.test(call), `the page writes to ${call}`);
  assert.match(source, /api\('\/actions', \{ method: 'POST', body: \{ action, code: entry\.code, \.\.\.entryScope\(\) \} \}\)/);
});

/** The texts of the page: a file per language under `board/locales/`, named by the code of the language, and the list of the languages. */
const LOCALES = new URL('../board/locales/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, LOCALES), 'utf8'));

/** How the page shortens a number of tokens with the texts of one language, as it reads them in the language of the page. */
const tokensTextIn = (lang) => {
  const words = readJson(`${lang}.json`);
  const given = { t: (key) => words[key] ?? key };
  given.tokenUnits = vm.runInNewContext(`(${partOf('function tokenUnits() {', '}')})`, given);
  given.tokensParts = vm.runInNewContext(`(${partOf('function tokensParts(count) {', '}')})`, given);
  return vm.runInNewContext(`(${partOf('function tokensText(count) {', '}')})`, given);
};

/** The keys of a table of texts, the key of a nested table in front of its own: `planStatuses.planning`. */
const keysOf = (value, prefix = '') =>
  Object.entries(value)
    .flatMap(([key, entry]) => (entry !== null && typeof entry === 'object' ? keysOf(entry, `${prefix}${key}.`) : [`${prefix}${key}`]))
    .sort();

/** The names in the placeholders of a text — `{done}/{total}` names `done` and `total` — in the order they stand. */
const placeholdersOf = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);

test('页面：the words of the two languages name the same things', () => {
  // The page reads its texts from these files; a language is added by adding its file and one entry to the list.
  const languages = readJson('languages.json');
  assert.deepEqual(
    languages.map(({ code }) => code),
    ['zh-CN', 'en-US'],
  );
  const tables = languages.map(({ code }) => {
    assert.ok(existsSync(new URL(`${code}.json`, LOCALES)), `the language ${code} is listed but has no file`);
    return [code, readJson(`${code}.json`)];
  });
  // Every text is a text — a file cannot hold the function a text with parameters once was — and every pair of braces in it names a parameter.
  for (const [code, table] of tables) {
    for (const key of keysOf(table)) {
      const text = key.split('.').reduce((value, part) => value[part], table);
      assert.equal(typeof text, 'string', `${code}.${key} is not text`);
      for (const braces of text.matchAll(/\{([^}]*)\}/g)) assert.match(braces[1], /^\w+$/, `${code}.${key}: "${braces[0]}" does not name a parameter`);
    }
  }
  // The languages name the same things, and a text that takes parameters takes the same ones in each of them.
  const [first, ...others] = tables.map(([, table]) => table);
  for (const other of others) {
    assert.deepEqual(keysOf(other), keysOf(first));
    for (const key of keysOf(first)) {
      const text = (table) => key.split('.').reduce((value, part) => value[part], table);
      assert.deepEqual(placeholdersOf(text(other)).sort(), placeholdersOf(text(first)).sort(), `${key} does not take the same parameters in every language`);
    }
  }
});

test('页面：a number of tokens is shortened in the units of the language of the page — k, M, B and T in English; 万, 千万, 亿, 千亿 and 万亿 in Chinese', () => {
  // Each language states its units in its text `tokenUnits` as a power of ten and its sign; the page takes the largest unit a count reaches and states the count in it with one decimal.
  assert.equal(readJson('en-US.json').tokenUnits, '3:k,6:M,9:B,12:T');
  assert.equal(readJson('zh-CN.json').tokenUnits, '4:万,7:千万,8:亿,11:千亿,12:万亿');
  // English keeps its units — whole below a thousand, then thousands and millions with one decimal — and states a thousand million in billions and a million million in trillions: 1318.6M is 1.3B.
  assert.deepEqual([999, 1000, 12345, 123456, 1234567, 12000000, 1318600000, 2400000000000].map(tokensTextIn('en-US')), ['999', '1k', '12.3k', '123.5k', '1.2M', '12M', '1.3B', '2.4T']);
  // Chinese counts by 万 and by 亿: whole below 万, then 万 with up to three digits before the decimal point, 千万 with one digit, 亿 with up to three digits and 千亿 with one digit, 万亿 above — 1318.6M is 13.2亿.
  assert.deepEqual([9999, 10000, 12345, 123456, 1234567, 13186000, 131860000, 1318600000, 131860000000, 2400000000000].map(tokensTextIn('zh-CN')), ['9999', '1万', '1.2万', '12.3万', '123.5万', '1.3千万', '1.3亿', '13.2亿', '1.3千亿', '2.4万亿']);
  // A count that rounds up to the next unit is stated in that unit, exactly at the boundary: 999.96万 is 1千万 and 9.95千万 is 1亿, not 1000万 and 9.9千万; the same in English, where 999.96k is 1M.
  assert.deepEqual([9999400, 9999600, 99499999, 99500000, 999960000000].map(tokensTextIn('zh-CN')), ['999.9万', '1千万', '9.9千万', '1亿', '1万亿']);
  assert.deepEqual([999940, 999960, 999949999, 999950000].map(tokensTextIn('en-US')), ['999.9k', '1M', '999.9M', '1B']);
  // The page itself takes the units of its own language — the same count is 13.2亿 on the Chinese page and 1.3B on the English one —, a language that states none shows the units of another, and where no language states any the count stays whole.
  const given = { state: { lang: 'zh-CN' }, texts: { tables: new Map([['zh-CN', readJson('zh-CN.json')], ['en-US', readJson('en-US.json')]]) } };
  for (const declaration of [partOf('function lookup(table, key) {', '}'), partOf('function fill(text, args = {}) {', '}'), partOf('function message(tables, lang, key, args) {', '}'), source.match(/^const t = .*$/m)[0], partOf('function tokenUnits() {', '}'), partOf('function tokensParts(count) {', '}'), partOf('function tokensText(count) {', '}')]) vm.runInNewContext(declaration, given);
  const pageTokens = (lang, count) => {
    given.state.lang = lang;
    return given.tokensText(count);
  };
  assert.deepEqual([['zh-CN', 1318600000], ['en-US', 1318600000], ['zh-CN', 1234], ['en-US', 1234], ['fr-FR', 1318600000]].map(([lang, count]) => pageTokens(lang, count)), ['13.2亿', '1.3B', '1234', '1.2k', '13.2亿']);
  given.texts.tables = new Map([['zh-CN', { tokenUnits: 'x:万,3.5:千,,7' }]]);
  assert.equal(pageTokens('zh-CN', 1318600000), '1318600000');
  given.texts.tables = new Map();
  assert.equal(pageTokens('zh-CN', 1318600000), '1318600000');
});

/** A part of the page as a function, with what it reads given to it. */
const part = (start, end, given) => vm.runInNewContext(`(${partOf(start, end)})`, given);

/** The value a table of texts holds for a key, as the page looks it up; `undefined` when it holds none. */
const valueOf = (key, table) => key.split('.').reduce((value, part) => (value !== null && typeof value === 'object' ? value[part] : undefined), table);

test('页面：a text with parameters takes them by name, and a text a language lacks is taken from another language, or is its key', () => {
  const lookup = part('function lookup(table, key) {', '}', {});
  const fill = part('function fill(text, args = {}) {', '}', {});
  const message = part('function message(tables, lang, key, args) {', '}', { lookup, fill });
  // The placeholders of a text are filled by name, whatever their order in the text.
  assert.equal(fill('{done}/{total} tasks', { total: 3, done: 1 }), '1/3 tasks');
  // An argument the text does not use changes nothing, and a placeholder that was given no argument stays as it is.
  assert.equal(fill('{done}/{total} tasks', { done: 1, total: 3, other: 'x' }), '1/3 tasks');
  assert.equal(fill('{done}/{total} tasks', { done: 1 }), '1/{total} tasks');
  // The texts as the page reads them from its files: a text with parameters in the language of the page.
  const files = Object.fromEntries(['zh-CN', 'en-US'].map((code) => [code, readJson(`${code}.json`)]));
  const tables = new Map(Object.entries(files));
  assert.equal(message(tables, 'en-US', 'tasks', { done: 1, total: 3 }), '1/3 tasks');
  assert.equal(message(tables, 'zh-CN', 'tasks', { done: 1, total: 3 }), '任务 1/3');
  // The names — not the positions — of the parameters matter: the Chinese text names its requirement before its code.
  assert.equal(message(tables, 'zh-CN', 'noEntry', { code: 'TASK1.1', requirement: 'REQ001' }), 'REQ001 里没有条目 TASK1.1，显示的是它的列表页。');
  assert.equal(message(tables, 'en-US', 'noEntry', { code: 'TASK1.1', requirement: 'REQ001' }), 'REQ001 holds no entry TASK1.1; its list page is shown instead.');
  // A text without parameters, a nested table, and an entry of it.
  assert.equal(message(tables, 'en-US', 'title'), 'ASDM backlogs board');
  assert.deepEqual(message(tables, 'en-US', 'planStatuses'), files['en-US'].planStatuses);
  assert.equal(message(tables, 'en-US', 'planStatuses.active'), 'In progress');
  // A text the language of the page lacks is taken from another language that was read — the page is never blank for it —, and is its key when no language holds it.
  const chinese = { ...files['zh-CN'] };
  delete chinese.title;
  const partial = new Map([
    ['zh-CN', chinese],
    ['en-US', files['en-US']],
  ]);
  assert.equal(message(partial, 'zh-CN', 'title'), 'ASDM backlogs board');
  assert.equal(message(partial, 'zh-CN', 'noSuchText'), 'noSuchText');
  // A language whose texts were not read falls back as well.
  assert.equal(message(new Map([['zh-CN', files['zh-CN']]]), 'en-US', 'title'), 'ASDM backlogs 看板');
  // Before any text was read — or when none could be —, the page names the key and goes on.
  assert.equal(message(new Map(), 'zh-CN', 'title'), 'title');
  assert.equal(message(new Map(), null, 'failed', { message: 'HTTP 500' }), 'failed');
});

test('页面：the language of the page is the one the browser remembers, else the working language of the workspace, else Chinese', () => {
  const chooseLang = part('function chooseLang({ remembered, working, offered }) {', '}', { DEFAULT_LANG: 'zh-CN' });
  const offered = ['zh-CN', 'en-US'];
  // Without a choice and without a working language the page is Chinese; the working language of the workspace comes next.
  assert.equal(chooseLang({ remembered: null, working: null, offered }), 'zh-CN');
  assert.equal(chooseLang({ remembered: null, working: 'en-US', offered }), 'en-US');
  // The choice of the user comes before the working language, whichever of the two it is.
  assert.equal(chooseLang({ remembered: 'en-US', working: 'zh-CN', offered }), 'en-US');
  assert.equal(chooseLang({ remembered: 'zh-CN', working: 'en-US', offered }), 'zh-CN');
  // A choice the page no longer offers, and a working language it does not offer, fall back in order.
  assert.equal(chooseLang({ remembered: 'fr-FR', working: 'en-US', offered }), 'en-US');
  assert.equal(chooseLang({ remembered: 'fr-FR', working: 'ja-JP', offered }), 'zh-CN');
  // The choice is kept by the browser under a name of its own, as the switch of the auto-scroll is, and is read again when the page opens.
  assert.match(stated('const CONFIG = ', '};'), /langKey: 'asdm-backlogs\.board\.lang'/);
  assert.match(source, /localStorage\.setItem\(CONFIG\.langKey, code\)/);
  assert.match(source, /localStorage\.getItem\(CONFIG\.langKey\)/);
  // The page reads the list of the languages and the texts of its language before it draws the first time, and sets the language of the document.
  const start = partOf('async function start() {', '}');
  assert.match(start, /await loadTexts\(\)\.catch\(\(\) => \{\}\);\n\s+loadingStep\('texts', 'done'\);\n\s+loadingStep\('draw', 'active'\);\n\s+\/\/ The page opens where its address stands/);
  assert.match(partOf('async function loadTexts() {', '}'), /document\.documentElement\.lang = code/);
});

test('页面：the page carries no access token — none is read from its address, none is sent in a call of the interface', () => {
  // Until REQ000 HOTFIX35 the board had an access token: the page took it from the parameter `token` of its address, kept it for the tab and sent it in the header `X-Board-Token` of every call. The board is opened at the address of this machine alone now: nothing of a token is left in the page.
  assert.doesNotMatch(source, /X-Board-Token|tokenHeader|tokenKey|noToken|takeToken/);
  // A call of the interface names a header only when it sends a body.
  assert.match(partOf('async function api(path', '}'), /headers: body === undefined \? \{\} : \{ 'content-type': 'application\/json' \}/);
  // Every file the page fetches for itself — the texts of a language, a call of the interface, a document, an image and the channel — goes without a header of a token.
  const calls = [...source.matchAll(/fetch\((.*)$/gm)].map(([, args]) => args);
  assert.equal(calls.length, 5);
  for (const args of calls) assert.doesNotMatch(args, /token/i, args);
  // The start of the page reads nothing of a token from the address and keeps nothing for the tab — the address is read for the filters of the activity page alone: an address that still names a token, a bookmark of an earlier start, opens the board as any other.
  const start = partOf('async function start() {', '}');
  assert.doesNotMatch(start, /token|sessionStorage/);
  assert.doesNotMatch(source, /['"]token['"]/);
});

test('页面：the page reads the list of the languages first, then the texts of its language — once —, and shows another language on request without loading anew', async () => {
  const chooseLang = part('function chooseLang({ remembered, working, offered }) {', '}', { DEFAULT_LANG: 'zh-CN' });
  // The service as the page reads it: the files it asks for, by name; a language it does not offer answers with a failure.
  const asked = [];
  const readLocale = async (name) => {
    asked.push(name);
    if (name === 'languages.json') return [{ code: 'zh-CN', name: '简体中文' }, { code: 'en-US', name: 'English' }];
    if (name === 'en-US.json') return { title: 'ASDM backlogs board' };
    if (name === 'zh-CN.json') return { title: 'ASDM backlogs 看板' };
    throw new Error('HTTP 404');
  };
  const texts = { list: [], tables: new Map() };
  const state = { lang: null, workspaceLang: 'en-US', scrollMode: 'auto' };
  const document = { documentElement: {} };
  let remembered = null;
  let drawn = 0;
  const said = [];
  const given = {
    DEFAULT_LANG: 'zh-CN',
    readLocale,
    texts,
    state,
    document,
    CONFIG: { langKey: 'asdm-backlogs.board.lang' },
    localStorage: { getItem: () => remembered, setItem: (_, code) => (remembered = code) },
    render: () => (drawn += 1),
    toast: (text) => said.push(text),
    t: (key, args) => `${key}:${args?.message}`,
  };
  given.chooseLang = chooseLang;
  given.rememberedLang = part('function rememberedLang() {', '}', given);
  given.storeLang = part('function storeLang(code) {', '}', given);
  given.languageNow = vm.runInNewContext(`(${statedLine('const languageNow = ')})`, given);
  given.readTexts = part('async function readTexts(code) {', '}', given);
  const loadTexts = part('async function loadTexts() {', '}', given);
  const switchLang = part('async function switchLang(code) {', '}', given);
  // The page opens on a workspace whose working language is English, and the browser remembers no choice: the list of the languages is read first, then the English texts.
  assert.equal(await loadTexts(), true);
  assert.deepEqual(asked, ['languages.json', 'en-US.json']);
  assert.equal(state.lang, 'en-US');
  assert.equal(document.documentElement.lang, 'en-US');
  // Reading again changes nothing and asks for nothing.
  assert.equal(await loadTexts(), false);
  assert.equal(asked.length, 2);
  // The user asks for Chinese: its texts are read, the choice is kept, and the page is drawn again where it stands — once —, not loaded anew.
  await switchLang('zh-CN');
  assert.deepEqual(asked, ['languages.json', 'en-US.json', 'zh-CN.json']);
  assert.equal(remembered, 'zh-CN');
  assert.equal(state.lang, 'zh-CN');
  assert.equal(document.documentElement.lang, 'zh-CN');
  assert.equal(drawn, 1);
  assert.equal(state.scrollMode, 'keep');
  // The page then keeps Chinese although the workspace works in English; the language asked for again draws nothing.
  assert.equal(await loadTexts(), false);
  await switchLang('zh-CN');
  assert.equal(drawn, 1);
  // A language whose texts cannot be read is not switched to: the page says so and stays as it is.
  await switchLang('fr-FR');
  assert.equal(remembered, 'zh-CN');
  assert.equal(state.lang, 'zh-CN');
  assert.equal(drawn, 1);
  assert.deepEqual(said, ['loadFailed:HTTP 404']);
});

test('页面：every text the page names is in the files of its languages, and no word of the page is written anywhere else', () => {
  const files = ['zh-CN', 'en-US'].map((code) => readJson(`${code}.json`));
  // The keys the page names: every word in single quotes inside a call of t() — a literal key, or one of two keys it chooses between.
  const named = new Set();
  for (const call of source.matchAll(/\bt\([^\n]*?\)/g)) for (const key of call[0].matchAll(/'([A-Za-z]+)'/g)) named.add(key[1]);
  // The three buttons of the tree name their labels to a function that passes them on to t().
  for (const match of source.matchAll(/foldButtonIcon\('[^']+', '([A-Za-z]+)'/g)) named.add(match[1]);
  assert.ok(named.size > 100, `the page names ${named.size} texts`);
  for (const key of named) for (const [code, table] of [
    ['zh-CN', files[0]],
    ['en-US', files[1]],
  ]) {
    assert.notEqual(valueOf(key, table), undefined, `${code}.json holds no ${key}`);
  }
  // No word of the page is written into its script: the script holds no character of the Chinese writing outside its comments — its texts were Chinese and English —, and what it states as a tool tip, a label, a placeholder or the text of an element comes from t(). The node of the Plan in the tree of the entries is the one exception: its title is the same word in every language.
  const code = source
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
  assert.doesNotMatch(code, /\p{Script=Han}/u);
  const written = [...code.matchAll(/\b(title|'aria-label'|placeholder|text): ('[^']*')/g)].map((match) => match[2]);
  assert.deepEqual(written.filter((literal) => /[A-Za-z]/.test(literal)), ["'Plan'", "'Plan'"]);
  // The page as it lies before its script runs has no language of its own: a name, a mark or a blank, nothing else.
  const html = readFileSync(new URL('../board/index.html', import.meta.url), 'utf8');
  const shown = [...html.matchAll(/>([^<]*)</g)].map((match) => match[1].trim()).filter((text) => text !== '');
  // The placeholder before the script runs is a spinner alone: no word but the name of the board.
  assert.deepEqual(shown, ['ASDM backlogs', 'ASDM backlogs']);
  assert.doesNotMatch(html, /\slang="|aria-label="[^"]+"|title="[^"]+"|placeholder="[^"]+"/);
});

/** A document as the page draws it, for the outline: its headings by level, by the line they start at and by their text. */
function drawnDocument(headings) {
  const nodes = headings.map(([level, line, text]) => ({ tagName: `H${level}`, dataset: { line: String(line) }, textContent: text }));
  return { querySelectorAll: (selector) => (selector.startsWith('h1,') ? nodes : []) };
}

test('页面：the outline lists three levels of headings below the title of the document, each one indented by its level', () => {
  const outlineOf = vm.runInNewContext(`(${partOf('function outlineOf(body) {', '}')})`, {});
  // What the outline of a document lists: the text of each heading and how far it is indented.
  const listed = (headings) => Array.from(outlineOf(drawnDocument(headings)), ({ text, depth }) => [text, depth]);
  // A document of the requirement suites: its title as a heading of the first level, its sections, the parts of a section and the parts of those; a heading deeper than the third level is left out, and the blank space inside a heading is made one space.
  const outline = outlineOf(
    drawnDocument([
      [1, 1, 'REQ001 Plan：A plan'],
      [2, 10, '接续执行'],
      [2, 23, '引用  文档'],
      [3, 30, '环境汇总表'],
      [4, 40, '改动详情'],
      [3, 50, '分项前置条件'],
      [5, 60, '更深的一级'],
    ]),
  );
  assert.deepEqual(Array.from(outline, ({ text, depth }) => [text, depth]), [
    ['接续执行', 0],
    ['引用 文档', 0],
    ['环境汇总表', 1],
    ['改动详情', 2],
    ['分项前置条件', 1],
  ]);
  // Each heading keeps the line it starts at, which is how the outline finds it again.
  assert.deepEqual(Array.from(outline, ({ line }) => line), [10, 23, 30, 40, 50]);
  // A document without a title counts from its shallowest heading; a heading of the first level that does not stand first is a heading like the others.
  assert.deepEqual(listed([[2, 3, '背景'], [3, 9, '根因'], [1, 20, '另一部分'], [2, 30, '修复']]), [['背景', 1], ['根因', 2], ['另一部分', 0], ['修复', 1]]);
  // A document of a title alone, one without headings and one that was not read have no outline.
  for (const empty of [[[1, 1, 'Only a title']], [], null]) assert.equal(outlineOf(empty === null ? null : drawnDocument(empty)).length, 0);
});

test('页面：the outline marks the heading the document stands at, and scrolls to it only when the document came to another heading', () => {
  // Where the headings stand in the page, from the top of the scrolling area; the head of the document takes the first 44 pixels of it.
  const tops = { first: 10, second: 100, third: 200 };
  const marked = [];
  const item = (name, shown = { top: 400, bottom: 420 }) => ({
    line: name.length,
    node: { getBoundingClientRect: () => ({ top: tops[name] }) },
    element: {
      classList: { toggle: (nameOfClass, on) => marked.push([name, nameOfClass, on]) },
      getBoundingClientRect: () => shown,
    },
  });
  const outline = [item('first'), item('second'), item('third', { top: 50, bottom: 70 })];
  const view = { scrollTop: 0, getBoundingClientRect: () => ({ top: 100, bottom: 300 }) };
  const state = { outlineAt: undefined };
  const updateOutline = vm.runInNewContext(`(${partOf('function updateOutline() {', '}')})`, {
    outline,
    state,
    main: { querySelector: (selector) => (selector === '[data-testid=outline-view]' ? view : null), getBoundingClientRect: () => ({ top: 0 }), scrollTop: 0 },
    documentHeadHeight: () => 44,
    barHeight: () => 0,
    // The room the page leaves between the head of the document and the block it was moved to.
    BLOCK_GAP: 16,
  });
  // The document opens at its first heading: it is marked, and the outline scrolls to it because it lies below what the outline shows.
  updateOutline();
  assert.deepEqual(marked, [['first', 'is-current', true], ['second', 'is-current', false], ['third', 'is-current', false]]);
  assert.equal(view.scrollTop, 128);
  // The page is drawn again at the same heading: nothing moves in the outline.
  updateOutline();
  assert.equal(view.scrollTop, 128);
  // The document moves on to its second heading — the one the page was moved to, which stands in the room below the head of the document: it is marked and brought into the outline.
  tops.second = 60;
  updateOutline();
  assert.deepEqual(marked.slice(-3), [['first', 'is-current', false], ['second', 'is-current', true], ['third', 'is-current', false]]);
  assert.equal(view.scrollTop, 256);
  // A heading that lies above what the outline shows is brought in as well.
  tops.third = 30;
  updateOutline();
  assert.equal(marked.at(-1)[0], 'third');
  assert.equal(marked.at(-1)[2], true);
  assert.equal(view.scrollTop, 198);
});

test('页面：the outline stands at the right of the document, is shown when a document opens and folds away to the right', () => {
  // The reading view: the tree of the entries, the document and the outline of the document, in this order.
  // A requirement without a Plan has a note in place of the document and no outline beside it (Plan decision 125).
  assert.match(partOf('function readingView(requirement) {', '}'), /treePane\(requirement\), paneResizer\('tree'\), pane, state\.doc === null \? null : outlinePane\(/);
  assert.match(partOf('function readingView(requirement) {', '}'), /state\.doc === null \? missingPlanPane\(\) : documentPane\(\)/);
  assert.match(stated('const state = ', '};'), /outlineFolded: false/);
  for (const part of ['outline-pane', 'outline-view', 'outline-item', 'outline-fold', 'outline-show']) assert.ok(source.includes(`'${part}'`), `the page has no ${part}`);
  // The outline takes a column of its own; folded away, the column is as wide as its button. The page of the plans keeps its two columns.
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  const columnsOf = (selector) => {
    const rule = new RegExp(`${selector.replaceAll('.', '\\.')} \\{[^}]*grid-template-columns: ([^;]+);`).exec(style);
    assert.ok(rule, `${selector} does not state its columns`);
    return rule[1];
  };
  assert.equal(columnsOf('.split'), '300px minmax(0, 1fr)');
  // The tree takes the width the user gave it, and the divider between the tree and the document is a column of its own.
  assert.equal(columnsOf('.split.is-reading'), 'var(--tree-width, 300px) 6px minmax(0, 1fr) 264px');
  assert.equal(columnsOf('.split.is-reading.is-outline-folded'), 'var(--tree-width, 300px) 6px minmax(0, 1fr) 40px');
  // The service refuses styles written into the page — the browser drops them and reports each one —, so the page writes none: a heading of the outline is indented through the attribute that states its level.
  assert.doesNotMatch(source, /[{,]\s*'?style'?\s*:/);
  assert.match(source, /'data-depth': item\.depth/);
  for (const depth of [1, 2]) {
    const rule = new RegExp(`\\.outline-item\\[data-depth='${depth}'\\] > button \\{\\s*padding-left: ${12 + depth * 14}px;`).exec(style);
    assert.ok(rule, `a heading of the level ${depth} is not indented`);
  }
});

// ---- What the tracking holds about the entries, and the files of the requirement

test('页面：the elements the interface steps read are named in the page, the handover a ready entry offers is named on its button, and the page writes no style into an element', () => {
  // The identifiers the steps of the interface depend on, declared where they are made.
  for (const [testid, declaration] of [
    ['next-item', `'data-testid': 'next-item'`],
    ['next-select', `'data-testid': 'next-select', 'data-code': entry.code`],
    ['start-selected', `'data-testid': 'start-selected'`],
    ['action-button', `'data-testid': 'action-button', 'data-action': action, 'data-code': entry.code`],
    ['session-stage', `'data-testid': 'session-stage', 'data-stage': mark.stage`],
    ['handover-preview', `'data-testid': 'handover-preview'`],
    ['wait-for', `'data-testid': 'wait-for'`],
    ['copy-handover', `'data-testid': 'copy-handover'`],
    ['work-timer', `'data-testid': 'work-timer', 'data-started': entry.workStartedAt`],
    ['file-count', `'data-testid': 'file-count'`],
    ['file-node', `'data-testid': 'file-node', 'data-path': file.path`],
    ['file-browser', `'data-testid': 'file-browser'`],
    ['tree-mode', `'data-testid': 'tree-mode'`],
    ['pdf-viewer', `'data-testid': 'pdf-viewer'`],
    ['file-info', `'data-testid': 'file-info'`],
    ['file-owner', `'data-testid': 'file-owner'`],
  ]) {
    assert.ok(source.includes(declaration), `the page does not declare ${testid}`);
  }
  // The way to copy the command that claims an entry is gone: the handover took its place.
  assert.doesNotMatch(source, /copy-command|copyCommand|commandCopied/);
  // Differences of look are made with classes and attributes, never with a style written into an element: the service refuses those.
  assert.doesNotMatch(source, /setAttribute\('style'/);
  assert.doesNotMatch(source, /'data-testid': '[a-z-]+', style:/);
});

/** A call of `h` for a test: what it was asked to make — the tag, its attributes and its children. */
function fakeH(tag, attrs, ...children) {
  return { tag, attrs: attrs ?? {}, children: children.flat(Infinity).filter((child) => child !== null && child !== false && child !== undefined) };
}

/** What a drawn element holds: its attributes, and the text of its children in their order. */
const textOf = (node) => (typeof node === 'string' ? node : (node.children ?? []).map(textOf).join(''));

/** What comes out of another realm, as plain data. */
const plain = (value) => JSON.parse(JSON.stringify(value));

/** A drawn element and every element under it, in the order of the document. */
function allOf(node) {
  if (typeof node !== 'object' || node === null) return [];
  return [node, ...(node.children ?? []).flatMap(allOf)];
}

/** The drawn elements under a node that carry a testid, in the order of the document. */
const byTestid = (node, testid) => allOf(node).filter((element) => element.attrs?.['data-testid'] === testid);

test('页面：the line of a row states, in the style of the statistics of tasks and steps, the estimate, the time worked, the work session, what the entry waits for, the mark of an entry that can be started, the handover to copy and the files — each when it is known', () => {
  const state = { waitOpen: new Set(), filesOpen: new Set() };
  const copied = [];
  const context = {
    state,
    h: fakeH,
    t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`,
    svgIcon: (icon) => ({ icon }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    hoursText: (hours) => String(Math.round(hours * 10) / 10),
    durationText: (hours) => (hours >= 1 ? `${Math.round(hours * 10) / 10}h` : `${Math.round(hours * 60)}min`),
    readyMark: (entry) => ({ tag: 'span', attrs: { 'data-testid': 'ready-mark', 'data-code': entry.code }, children: [] }),
    // The mark of the activity is the one of the page, with what it reads from the sessions and the texts of the page held still.
    HOUR_MS: 60 * 60 * 1000,
    sessionMarks: () => new Map(),
    stageWord: (stage) => stage,
    momentText: (iso) => iso ?? '',
    wordOf: (key, code) => code,
    copyHandover: (entry) => copied.push(entry.code),
    actionsOf: () => [],
    toggleIn: (set, key) => (set.has(key) ? set.delete(key) : set.add(key)),
    render: () => {},
  };
  context.activityMark = vm.runInNewContext(`(${partOf('function activityMark(entry) {', '}')})`, context);
  context.statButton = vm.runInNewContext(`(${partOf('function statButton(attributes, name, ...text) {', '}')})`, context);
  const trackingOf = vm.runInNewContext(`(${partOf('function trackingOf(entry, level) {', '}')})`, context);
  // What comes out of the other realm is compared as plain data.
  const of = (entry, level = 'task') => JSON.parse(JSON.stringify(trackingOf(entry, level).map((part) => [part.attrs['data-testid'], textOf(part), part.attrs['data-command'] ?? part.attrs['data-started'] ?? part.attrs['aria-expanded']])));
  // An entry nothing is known about states nothing.
  assert.deepEqual(of({ code: 'TASK1.1', estimate: 0, worked: 0, waiting: [], fileCount: 0 }), []);
  // A task states the estimate and the time worked on it; an entry that can be started carries the mark and offers its handover.
  assert.deepEqual(of({ code: 'TASK1.1', estimate: 2, worked: 0.5, ready: true }), [
    ['estimate', 'estimate:2h', null],
    ['worked', 'worked:30min', null],
    ['ready-mark', '', null],
    ['copy-handover', 'copyHandover:', null],
  ]);
  // A feature states the totals and the difference between the estimate and the time worked; no handover is offered, for a feature is not started.
  assert.deepEqual(of({ code: 'FT01', estimate: 4, worked: 3, ready: false }, 'ft'), [
    ['estimate', 'estimateTotal:4h', null],
    ['worked', 'worked:3h', null],
    ['deviation', 'deviation:-1h', null],
  ]);
  // An entry that waits for another one says which one; on request the whole chain takes the place of the first, on the same line.
  const waiting = { code: 'TASK2.1', estimate: 0, worked: 0, waiting: ['TASK1.1', 'STEP1.1.1'], fileCount: 0 };
  assert.deepEqual(of(waiting), [['wait-for', 'waitFor:TASK1.1', 'false']]);
  state.waitOpen.add('TASK2.1');
  assert.deepEqual(of(waiting), [['wait-for', 'waitFor:TASK1.1 ← STEP1.1.1', 'true']]);
  // A work session that is open is stated with the activity of the entry — the word of the state and the time the session began —, and the files are counted in words; their number leads to the reading view.
  // An entry in progress offers its handover as well, as an entry that can be started does.
  assert.deepEqual(of({ code: 'TASK1.1', estimate: 0, worked: 0, activity: { activity: 'working', startedAt: '2026-12-20T01:00:00.000Z', lastActivityAt: '2026-12-20T01:30:00.000Z', actor: 'human', running: false }, fileCount: 2 }), [
    ['activity', 'activity.working:activityActor:human', null],
    ['copy-handover', 'copyHandover:', null],
    ['file-count', 'files:2', null],
  ]);
  // An entry with usage states its tokens with the two ways of counting the hours of an agent, each named — the work sessions and the model calls —; the description states how much of the input came from the cache and how much of the output was reasoning. The time worked stands alone only when there is no usage.
  context.tokensText = (count) => `${count} tokens`;
  context.HOUR_MS = 60 * 60 * 1000;
  context.spanOf = vm.runInNewContext(`(${partOf('function spanOf(ms) {', '}')})`, context);
  context.usageCell = vm.runInNewContext(`(${partOf('function usageCell(entry) {', '}')})`, context);
  const usageRow = (entry) => {
    const cell = vm.runInNewContext(`(${partOf('function trackingOf(entry, level) {', '}')})`, context)(entry, 'task').find((part) => part.attrs['data-testid'] === 'usage-cell');
    return [textOf(cell), cell.attrs.title, cell.children.map((child) => child.attrs?.class).filter(Boolean)];
  };
  const usage = { turns: 1, calls: 3, inputTokens: 3000, cacheHitTokens: 2800, cacheMissTokens: 200, outputTokens: 600, thinkingTokens: 120, modelMs: 30 * 60 * 1000 };
  assert.deepEqual(usageRow({ code: 'TASK1.1', estimate: 0, worked: 0.5, usage }), ['usageTokens:3600 tokensusageWorked:30minusageModel:30min', 'usageDetail:1,3,3000,2800,200,600,120', ['usage-part', 'usage-part']]);
  // The time of the model calls is stated in seconds while it is under a minute, so that a short turn is not stated as no time at all.
  assert.equal(usageRow({ code: 'TASK1.1', estimate: 0, worked: 0.5, usage: { ...usage, modelMs: 21000 } })[0], 'usageTokens:3600 tokensusageWorked:30minusageModel:unitSeconds:21');
  // The tokens are written compactly once there are many, in the units of the language of the page — thousands and millions in English; the units of both languages have a check of their own.
  assert.deepEqual([999, 1000, 12345, 123456, 1234567, 12000000].map(tokensTextIn('en-US')), ['999', '1k', '12.3k', '123.5k', '1.2M', '12M']);
  assert.deepEqual(of({ code: 'TASK1.1', estimate: 0, worked: 0.5 }), [['worked', 'worked:30min', null]]);
  // The usage stands on the row without a style written into it, and the words come from the files of both languages.
  const row = partOf('function trackingOf(entry, level) {', '}');
  assert.doesNotMatch(row, /style:/);
  for (const lang of ['zh-CN', 'en-US']) {
    const words = JSON.parse(readFileSync(new URL(`../board/locales/${lang}.json`, import.meta.url), 'utf8'));
    for (const key of ['usageTokens', 'tokenUnits', 'usageWorked', 'usageModel', 'usageDetail', 'statTokens', 'statTokensTitle']) assert.equal(typeof words[key], 'string', `${lang} has no ${key}`);
  }
  assert.match(readFileSync(new URL('../board/style.css', import.meta.url), 'utf8'), /^\.usage-cell \{/m);
  assert.deepEqual(of({ code: 'TASK1.1', estimate: 0, worked: 0, ready: true, fileCount: 3 }), [
    ['ready-mark', '', null],
    ['copy-handover', 'copyHandover:', null],
    ['file-count', 'files:3', null],
  ]);
  // A click on the number of the files does not list them under the row: it leads to the reading view with the files of the entry shown.
  const leads = [];
  context.openFilesOf = (entry) => leads.push(entry.code);
  const opened = vm.runInNewContext(`(${partOf('function trackingOf(entry, level) {', '}')})`, context)({ code: 'TASK1.1', estimate: 0, worked: 0, fileCount: 2 }, 'task').at(-1);
  opened.attrs.onclick({ stopPropagation: () => {} });
  assert.deepEqual(leads, ['TASK1.1']);
});

test('页面：the line of a row offers the actions of an entry — to start it when it can be started now, to have an agent look at it when it cannot, to complete it — while an entry a session locks offers none and states the stage of that session', () => {
  const calls = [];
  const state = {
    sessions: { groups: { queued: [], running: [], ended: [] }, counts: { queued: 0, running: 0, ended: 0 } },
    tree: {
      requirements: [
        {
          id: 'req-1',
          code: 'REQ001',
          reserved: false,
          features: [
            { id: 'ft-1', code: 'FT01', tasks: [{ id: 't-1', code: 'TASK1.1', steps: [{ id: 's-1', code: 'STEP1.1.1' }] }, { id: 't-2', code: 'TASK1.2', steps: [] }] },
            { id: 'ft-2', code: 'FT02', tasks: [{ id: 't-3', code: 'TASK2.1', steps: [] }] },
          ],
          hotfixes: [],
        },
      ],
    },
  };
  const context = vm.createContext({ state, calls, h: fakeH, t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`, svgIcon: (icon) => ({ icon }), ICONS: new Proxy({}, { get: (_, name) => name }), indexedTree: null, indexed: new Map(), triggerAction: (action, entry) => calls.push([action, entry.code]) });
  vm.runInContext(['function entryOf(itemId) {', 'let markedWith = null;', 'function stageWord(stage) {', 'function actionsOf(entry, level) {'].map((start) => partOf(start, '}')).join('\n') + '\nglobalThis.actionsOf = actionsOf;', context);
  const actionsOf = context.actionsOf;
  // What the line of a row holds: the testid, the action, the entry, whether it is disabled, the stage it states and its text.
  const of = (entry, level = 'task') => JSON.parse(JSON.stringify(actionsOf(entry, level).map((part) => [part.attrs['data-testid'], part.attrs['data-action'] ?? null, part.attrs['data-code'] ?? null, part.attrs.disabled === true ? true : null, part.attrs['data-stage'] ?? null, textOf(part)])));
  // An entry that can be started offers to start it, to complete it and to have an agent execute it; one that cannot be started yet offers to have an agent look at it, to complete it and to have an agent execute it; a completed entry offers nothing; a requirement offers nothing.
  assert.deepEqual(of({ code: 'TASK1.1', status: 'todo', ready: true }), [
    ['action-button', 'start', 'TASK1.1', null, null, 'actions.start:'],
    ['action-button', 'complete', 'TASK1.1', null, null, 'actions.complete:'],
    ['action-button', 'execute', 'TASK1.1', null, null, 'actions.execute:'],
  ]);
  assert.deepEqual(of({ code: 'TASK1.2', status: 'todo', ready: false }), [
    ['action-button', 'analyze', 'TASK1.2', null, null, 'analyze:'],
    ['action-button', 'complete', 'TASK1.2', null, null, 'actions.complete:'],
    ['action-button', 'execute', 'TASK1.2', null, null, 'actions.execute:'],
  ]);
  assert.deepEqual(of({ code: 'TASK1.1', status: 'done', ready: false }), []);
  // A requirement offers the status actions of every entry (Plan decisions 92 and 93).
  assert.deepEqual(of({ code: 'REQ001', status: 'todo' }, 'req').map((part) => part[1]), ['analyze', 'complete']);
  assert.deepEqual(of({ code: 'STEP1.1.1', status: 'todo' }, 'step').map((part) => part[1]), ['analyze', 'complete']);
  // The proposal actions: the analysis of dependencies stands on a feature that is not completed; the alignment of progress on an entry in progress — a task or a feature —; a completed feature offers neither.
  assert.deepEqual(of({ code: 'FT02', status: 'todo', ready: false }, 'ft'), [
    ['action-button', 'analyze', 'FT02', null, null, 'analyze:'],
    ['action-button', 'analyze-deps', 'FT02', null, null, 'actions.analyze-dependencies:'],
    ['action-button', 'complete', 'FT02', null, null, 'actions.complete:'],
    ['action-button', 'execute', 'FT02', null, null, 'actions.execute:'],
  ]);
  assert.deepEqual(of({ code: 'FT02', status: 'doing', ready: false }, 'ft'), [
    ['action-button', 'analyze-deps', 'FT02', null, null, 'actions.analyze-dependencies:'],
    ['action-button', 'align', 'FT02', null, null, 'actions.align-progress:'],
    ['action-button', 'complete', 'FT02', null, null, 'actions.complete:'],
    ['action-button', 'execute', 'FT02', null, null, 'actions.execute:'],
  ]);
  assert.deepEqual(of({ code: 'FT02', status: 'done', ready: false }, 'ft'), []);
  assert.deepEqual(of({ code: 'TASK1.1', status: 'doing', ready: false }).map((part) => [part[1], part[5]]), [['align', 'actions.align-progress:'], ['complete', 'actions.complete:'], ['execute', 'actions.execute:']]);
  // A feature whose tasks are not worked out yet offers to have them drafted; one that has tasks does not.
  assert.deepEqual(of({ code: 'FT03', status: 'todo', ready: false, tasks: [] }, 'ft').map((part) => [part[1], part[5]]), [['analyze', 'analyze:'], ['analyze-deps', 'actions.analyze-dependencies:'], ['complete', 'actions.complete:'], ['execute', 'actions.execute:'], ['draft', 'actions.draft:']]);
  assert.equal(of({ code: 'FT02', status: 'todo', ready: false, tasks: [{ code: 'TASK2.1' }] }, 'ft').some((part) => part[1] === 'draft'), false);
  // A click asks the page to trigger the action for the entry, and does not open the document of the entry.
  actionsOf({ code: 'TASK1.1', status: 'todo', ready: true })[0].attrs.onclick({ stopPropagation: () => calls.push('stop') });
  assert.deepEqual(calls.splice(0), ['stop', ['start', 'TASK1.1']]);
  actionsOf({ code: 'FT02', status: 'todo', ready: false }, 'ft').find((part) => part.attrs['data-action'] === 'analyze-deps').attrs.onclick({ stopPropagation: () => calls.push('stop') });
  actionsOf({ code: 'TASK1.1', status: 'doing', ready: false })[0].attrs.onclick({ stopPropagation: () => calls.push('stop') });
  assert.deepEqual(calls.splice(0), ['stop', ['analyze-deps', 'FT02'], 'stop', ['align', 'TASK1.1']]);
  // A session that assesses the completion of TASK1.1 locks the entry, the feature and the requirement above it and the step under it: they state the stage of the session, and the actions are disabled.
  state.sessions = { groups: { queued: [], running: [{ id: 's-1', itemId: 't-1', status: 'running', stage: 'evaluating', attention: false }], ended: [] }, counts: { queued: 0, running: 1, ended: 0 } };
  assert.deepEqual(of({ code: 'TASK1.1', status: 'todo', ready: true }), [
    ['session-stage', null, null, null, 'evaluating', 'stages.evaluating:'],
    ['action-button', 'start', 'TASK1.1', true, null, 'actions.start:'],
    ['action-button', 'complete', 'TASK1.1', true, null, 'actions.complete:'],
    ['action-button', 'execute', 'TASK1.1', true, null, 'actions.execute:'],
  ]);
  // A step a session locks states the stage of that session and offers its actions disabled, as every entry does.
  assert.deepEqual(of({ code: 'STEP1.1.1', status: 'todo' }, 'step'), [['session-stage', null, null, null, 'evaluating', 'stages.evaluating:'], ['action-button', 'analyze', 'STEP1.1.1', true, null, 'analyze:'], ['action-button', 'complete', 'STEP1.1.1', true, null, 'actions.complete:']]);
  assert.deepEqual(of({ code: 'FT01', status: 'todo' }, 'ft').map((part) => part.slice(0, 5)), [
    ['session-stage', null, null, null, 'evaluating'],
    ['action-button', 'analyze', 'FT01', true, null],
    ['action-button', 'analyze-deps', 'FT01', true, null],
    ['action-button', 'complete', 'FT01', true, null],
    ['action-button', 'execute', 'FT01', true, null],
  ]);
  // An entry an agent is working on — a session that executes — states that instead of the stage.
  state.sessions = { groups: { queued: [], running: [{ id: 's-1', itemId: 't-1', status: 'running', stage: 'executing', attention: false }], ended: [] }, counts: { queued: 0, running: 1, ended: 0 } };
  assert.deepEqual(of({ code: 'TASK1.1', status: 'doing', ready: false })[0], ['session-stage', null, null, null, 'executing', 'agentWorking:']);
  state.sessions = { groups: { queued: [], running: [{ id: 's-1', itemId: 't-1', status: 'running', stage: 'evaluating', attention: false }], ended: [] }, counts: { queued: 0, running: 1, ended: 0 } };
  // An entry under another feature is not locked; a session that waits in the queue states that.
  assert.deepEqual(of({ code: 'TASK2.1', status: 'todo', ready: true }).map((part) => part[3]), [null, null, null]);
  state.sessions = { groups: { queued: [{ id: 's-2', itemId: 'ft-2', status: 'queued', stage: 'waiting' }], running: [], ended: [] }, counts: { queued: 1, running: 0, ended: 0 } };
  assert.deepEqual(of({ code: 'TASK2.1', status: 'todo', ready: true }).map((part) => [part[3], part[4], part[5]]), [[null, 'waiting', 'sessionStates.queued:'], [true, null, 'actions.start:'], [true, null, 'actions.complete:'], [true, null, 'actions.execute:']]);
  // A session that ended as refused marks its entry as refused without locking it: its actions stay.
  state.sessions = { groups: { queued: [], running: [], ended: [{ id: 's-3', itemId: 't-2', status: 'ended', outcome: 'rejected', attention: true }] }, counts: { queued: 0, running: 0, ended: 1 } };
  assert.deepEqual(of({ code: 'TASK1.2', status: 'todo', ready: false }).map((part) => [part[0], part[1], part[3], part[4], part[5]]), [['session-stage', null, null, 'rejected', 'sessionStates.rejected:'], ['action-button', 'analyze', null, null, 'analyze:'], ['action-button', 'complete', null, null, 'actions.complete:'], ['action-button', 'execute', null, null, 'actions.execute:']]);
});

test('页面：copying the handover of an entry reads it from the interface, puts it on the clipboard and shows it on the page at the same time; a clipboard that may not be written leaves the text on the page', async () => {
  const calls = [];
  const state = {};
  const context = {
    state,
    api: async (path) => (calls.push(['api', path]), { text: 'HANDOVER TEXT' }),
    toast: (message, options) => calls.push(['toast', message, options?.failure ?? false]),
    t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`,
    showHandover: () => calls.push(['shown', state.handover]),
    navigator: { clipboard: { writeText: async (text) => calls.push(['clipboard', text]) } },
  };
  context.entryQuery = vm.runInNewContext(`(${statedLine('const entryQuery = ')})`, context);
  const copyHandover = vm.runInNewContext(`(${partOf('async function copyHandover(entry) {', '}')})`, context);
  await copyHandover({ code: 'TASK1.1' });
  // What comes out of the other realm is compared as plain data.
  assert.deepEqual(plain(calls.splice(0)), [['api', '/handover?code=TASK1.1'], ['shown', { code: 'TASK1.1', text: 'HANDOVER TEXT' }], ['clipboard', 'HANDOVER TEXT'], ['toast', 'handoverCopied:TASK1.1', false]]);
  // The clipboard may not be written: the handover is on the page all the same, and the message says so.
  context.navigator.clipboard.writeText = async () => {
    throw new Error('denied');
  };
  await copyHandover({ code: 'TASK1.2' });
  assert.deepEqual(plain(calls.splice(0)), [['api', '/handover?code=TASK1.2'], ['shown', { code: 'TASK1.2', text: 'HANDOVER TEXT' }], ['toast', 'handoverFailed:TASK1.2', true]]);
  // The interface does not answer: the failure is stated, and nothing is shown.
  context.api = async () => {
    throw new Error('HTTP 404');
  };
  await copyHandover({ code: 'TASK9.9' });
  assert.deepEqual(plain(calls.splice(0)), [['toast', 'failed:HTTP 404', true]]);
  assert.equal(state.handover.code, 'TASK1.2');
  // The place on the page is made once, with a way to close it, and shows the text of the handover that was copied last; it is hidden when there is none.
  const panel = { attrs: null, hidden: true, querySelector: () => text };
  const text = { textContent: 'old' };
  const shown = [];
  const made = [];
  const page = { find: () => null, h: fakeH, t: (key) => key, svgIcon: (icon) => ({ icon }), ICONS: new Proxy({}, { get: (_, name) => name }), document: { body: { append: (node) => made.push(node) } }, state: { handover: { code: 'TASK1.1', text: 'THE TEXT' } }, handoverPanel: () => panel };
  const handoverPanel = vm.runInNewContext(`(${partOf('function handoverPanel() {', '}')})`, page);
  const first = handoverPanel();
  assert.deepEqual([first.attrs['data-testid'], first.attrs.hidden, first.attrs['aria-label'], byTestid(first, 'handover-text').length, byTestid(first, 'close-handover')[0].attrs.title, made.length], ['handover-preview', true, 'handoverTitle', 1, 'closeHandover', 1]);
  // Closing hides the place and forgets the handover.
  page.handoverPanel = () => first;
  page.state = { handover: { code: 'TASK1.1', text: 'THE TEXT' } };
  page.showHandover = () => shown.push('hidden');
  byTestid(first, 'close-handover')[0].attrs.onclick();
  assert.deepEqual([page.state.handover, shown], [null, ['hidden']]);
  const showHandover = vm.runInNewContext(`(${partOf('function showHandover() {', '}')})`, { handoverPanel: () => panel, state: { handover: { code: 'TASK1.1', text: 'THE TEXT' } } });
  showHandover();
  assert.deepEqual([panel.hidden, text.textContent], [false, 'THE TEXT']);
  const hidden = vm.runInNewContext(`(${partOf('function showHandover() {', '}')})`, { handoverPanel: () => panel, state: { handover: null } });
  hidden();
  assert.deepEqual([panel.hidden, text.textContent], [true, '']);
});

test('页面：starting the ticked entries asks the board for each of them in turn, in one batch; the ones the board could not start stay ticked and are named', async () => {
  const calls = [];
  const state = { nextSelected: new Set(['TASK1.1', 'TASK1.2', 'TASK1.3']), writing: 0 };
  const context = {
    state,
    api: async (path, options) => {
      calls.push([path, options.body]);
      if (options.body.code === 'TASK1.2') throw new Error('claimed');
      return { direct: { code: options.body.code } };
    },
    load: async () => calls.push('load'),
    render: () => calls.push('render'),
    toast: (message, options) => calls.push(['toast', message, options?.failure ?? false]),
    applyPending: () => calls.push('pending'),
    t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`,
  };
  context.entryScope = vm.runInNewContext(`(${statedLine('const entryScope = ')})`, context);
  const startSelected = vm.runInNewContext(`(${partOf('async function startSelected() {', '}')})`, context);
  await startSelected();
  const asked = calls.filter((call) => Array.isArray(call) && call[0] === '/actions').map(([path, body]) => [path, body.action, body.code, body.batch]);
  assert.deepEqual(asked.map(([path, action, code]) => [path, action, code]), [
    ['/actions', 'start', 'TASK1.1'],
    ['/actions', 'start', 'TASK1.2'],
    ['/actions', 'start', 'TASK1.3'],
  ]);
  assert.equal(new Set(asked.map(([, , , batch]) => batch)).size, 1, 'the requests name one batch');
  assert.deepEqual(calls.filter((call) => typeof call === 'string'), ['load', 'render', 'pending']);
  assert.deepEqual([plain(calls.filter((call) => Array.isArray(call) && call[0] === 'toast')), [...state.nextSelected], state.writing], [[[ 'toast', 'startedSome:2,TASK1.2', true]], ['TASK1.2'], 0]);
  // When every ticked entry started, the message counts them and the ticks are gone.
  calls.length = 0;
  state.nextSelected = new Set(['TASK1.4']);
  await startSelected();
  assert.deepEqual([plain(calls.filter((call) => Array.isArray(call) && call[0] === 'toast')), state.nextSelected.size], [[[ 'toast', 'startedSelected:1', false]], 0]);
  // Nothing ticked: nothing is asked.
  calls.length = 0;
  await startSelected();
  assert.deepEqual(calls, []);
});

test('页面：an action is asked of the board with the action and the entry, and the message says whether it was carried out at once or handed to an agent', async () => {
  const calls = [];
  const context = { state: {}, perform: (write, message) => [write, message], api: async (path, options) => calls.push([path, options.body]), t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}` };
  context.NAMED = vm.runInNewContext(`(${statedLine('const NAMED = ')})`, {});
  context.actionName = vm.runInNewContext(`(${statedLine('const actionName = ')})`, context);
  context.entryScope = vm.runInNewContext(`(${statedLine('const entryScope = ')})`, context);
  const triggerAction = vm.runInNewContext(`(${statedLine('const triggerAction = ')})`, context);
  const [write, message] = triggerAction('complete', { code: 'TASK1.1' });
  await write();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.splice(0))), [['/actions', { action: 'complete', code: 'TASK1.1' }]]);
  assert.equal(message({ direct: { code: 'TASK1.1', status: 'done' } }), 'actionDone:actions.complete:,TASK1.1');
  assert.equal(message({ session: { id: 's-1' }, existing: null }), 'actionSubmitted:actions.complete:,TASK1.1');
  assert.equal(message({ session: { id: 's-1' }, existing: 'same' }), 'actionSubmitted:actions.complete:,TASK1.1');
  // The analysis an agent is asked for is named as the page names it, not by the action it is handed to the agent as.
  const [, analyse] = triggerAction('analyze', { code: 'TASK1.2' });
  assert.equal(analyse({ session: { id: 's-2' }, existing: null }), 'actionSubmitted:analyze:,TASK1.2');
  // The two proposal actions are asked for under the names the page uses and named in the message by the names of the list of actions.
  const [analyseDeps, analysed] = triggerAction('analyze-deps', { code: 'FT02' });
  await analyseDeps();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.splice(0))), [['/actions', { action: 'analyze-deps', code: 'FT02' }]]);
  assert.equal(analysed({ session: { id: 's-3' }, existing: null }), 'actionSubmitted:actions.analyze-dependencies:,FT02');
  const [, aligned] = triggerAction('align', { code: 'TASK1.1' });
  assert.equal(aligned({ session: { id: 's-4' }, existing: null }), 'actionSubmitted:actions.align-progress:,TASK1.1');
});

test('页面：a row of an entry stands in the columns every level of the tree shares — the place in its section, the code with the way to fold, the title, the status, the tasks, the hours, the tokens, the duration and the ways —; a long title is cut off and states its whole text as a tip', () => {
  const text = (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`;
  const icon = (name) => ({ icon: name });
  const context = {
    h: fakeH,
    t: text,
    svgIcon: icon,
    ICONS: new Proxy({}, { get: (_, name) => name }),
    withIcon: (name, ...children) => ({ tag: 'span', attrs: { class: 'with-icon', icon: name }, children }),
    statButton: (attributes, name, ...children) => ({ tag: 'button', attrs: { ...attributes, icon: name }, children }),
    doneOf: (entries) => entries.filter((entry) => entry.status === 'done').length,
    liveOf: (entries) => (entries ?? []).filter((entry) => entry.status !== 'cancelled').length,
    isFolded: () => false,
    foldButton: () => null,
    stepState: () => null,
    statusLabel: () => ({ tag: 'span', attrs: { class: 'status' }, children: ['status'] }),
    // The mark of the review is the one of the page.
    reviewMark: vm.runInNewContext(`(${partOf('function reviewMark(entry) {', '}')})`, { h: fakeH, t: text, wordOf: (key, code) => code, svgIcon: icon, ICONS: new Proxy({}, { get: (_, name) => name }) }),
    // What the tracking holds about the entry: one item for an entry that is not a step, none for a step.
    trackingOf: (entry) => (entry.code.startsWith('STEP') ? [] : [{ tag: 'span', attrs: { 'data-testid': 'wait-for' }, children: ['waitFor:FT05'] }]),
    tokensOf: (entry) => (entry.usage?.turns > 0 ? `${entry.usage.inputTokens + entry.usage.outputTokens} tokens` : '—'),
    hoursText: (hours) => String(hours),
    daysText: () => '0',
    openFilesOf: () => {},
    showDocument: () => {},
    // A row at the top of the tree can be dragged, and its ways stand behind a button; what those do is not at issue here.
    dragSource: () => ({}),
    refuseMenuAfterPick: () => {},
    rowMenu: (entry, items) => ({ tag: 'div', attrs: { class: 'cell cell-actions' }, children: items }),
    state: { rowMenu: null, picked: new Set() },
    routeOfEntry: (requirement, code) => `/${requirement}/${code}`,
  };
  context.pickCell = vm.runInNewContext(`(${partOf('function pickCell(code, picked) {', '}')})`, context);
  context.typeLabel = vm.runInNewContext(`(${partOf('function typeLabel(level) {', '}')})`, context);
  context.codeCell = vm.runInNewContext(`(${partOf('function codeCell(entry, href, open) {', '}')})`, context);
  context.taskCell = vm.runInNewContext(`(${partOf('function taskCell(entry, level) {', '}')})`, context);
  context.statusMenuItems = vm.runInNewContext(`(${partOf('function statusMenuItems(entry) {', '}')})`, { ...context, STATUS_WAYS: {} });
  context.entryMenu = vm.runInNewContext(`(${partOf('function entryMenu(entry, parts, openDocument, openFiles) {', '}')})`, context);
  const row = vm.runInNewContext(`(${partOf('function row(entry, level, children = [], { order = null, list = null, open = null, openFiles = null, depth = 0, href = null, leftOut = [], reveal = null, expandable = null, req = null } = {}) {', '}')})`, context);
  const columns = (drawn) => drawn.children[0].children.map((cell) => cell.attrs.class.split(' ')[1]);
  // The row of a step states its line alone, whatever results were recorded under it in its document.
  const stepRow = row({ code: 'STEP6.1.1', title: '建页', path: '.asdm/REQ001/FT06/TASK6.1-build.md', status: 'todo', records: [{ raw: '2026-12-26 18:33+08:00 · agent · 通过 · 输出 0' }] }, 'step', []);
  assert.equal(allOf(stepRow).some((element) => element.attrs?.['data-testid'] === 'records'), false);
  // The columns, from the left: the place, the type, the code, the title — with the ways of the row at its right end —, the status, the review, the tasks, the hours, the tokens, the duration (Plan decision 98).
  assert.deepEqual(columns(stepRow), ['cell-select', 'cell-order', 'cell-type', 'cell-code', 'cell-title', 'cell-status', 'cell-review', 'cell-tasks', 'cell-hours', 'cell-tokens', 'cell-duration']);
  // A step has no place in a section — only the entries at the top of a tree are ordered by hand —, no tasks of its own, no hours and no duration; it states its tokens.
  assert.deepEqual(stepRow.children[0].children.filter((cell) => textOf(cell) !== '').map((cell) => cell.attrs.class.split(' ')[1]), ['cell-type', 'cell-code', 'cell-title', 'cell-tokens']);
  const feature = row({ code: 'FT06', title: '中心工作区的工具集、配置脱敏与命令', path: '.asdm/REQ001/FT06/REQ001-FT06-tools.md', worked: 12.5, startedAt: '2026-12-01T00:00:00.000Z', tasks: [{ status: 'todo', steps: [{ status: 'todo' }, { status: 'done' }] }, { status: 'done', steps: [{ status: 'done' }] }, { status: 'todo', steps: [] }] }, 'ft', [{}], { order: 2, list: [], depth: 0 });
  assert.deepEqual(columns(feature), ['cell-select', 'cell-order', 'cell-type', 'cell-code', 'cell-title', 'cell-status', 'cell-review', 'cell-tasks', 'cell-hours', 'cell-tokens', 'cell-duration']);
  const [, place, type, code, title, status, review, tasks, hours, tokens, duration] = feature.children[0].children;
  // The ways of the row stand at the right end of its title (Plan decision 98); the stub of the menu keeps the class the test knows them by.
  const ways = title.children.find((child) => child.attrs?.class === 'cell cell-actions');
  // The review stands in a column of its own, between the status and the tasks; the status column holds the mark of the status alone.
  assert.equal(review.children.some((child) => child.attrs?.['data-testid'] === 'review-mark'), false);
  assert.equal(status.children.some((child) => child.attrs?.['data-testid'] === 'review-mark'), false);
  // The column of the type names the level; the code stands in its own column and the title follows, after the way to fold (Plan decisions 88, 89 and 98).
  assert.deepEqual([textOf(place), textOf(type), textOf(code), textOf(title.children.find((child) => child.attrs?.class === 'entry-link'))], ['2', 'types.ft:', 'FT06', '中心工作区的工具集、配置脱敏与命令']);
  // The code and the title are two links to the same document; the whole text of the title is its tip.
  const link = title.children.find((child) => child.attrs?.class === 'entry-link');
  assert.equal(link.attrs['data-testid'], 'entry-link');
  // Without a page to lead to — no requirement is shown — the code is plain words; with one it is a link, as the title is.
  assert.equal(code.children[0].attrs.class, 'entry-plain');
  // The address of the link is the page of the entry in the requirement the page shows; a list that names the requirement itself passes the address, and without one there is none to name.
  assert.equal(link.attrs.href ?? undefined, undefined);
  const withRoute = row({ code: 'FT06', title: 'T', path: 'x', tasks: [] }, 'ft', [], { href: '/requirements/REQ001/FT06' }).children[0].children;
  assert.equal(withRoute[4].children.find((child) => child.attrs?.class === 'entry-link').attrs.href, '/requirements/REQ001/FT06');
  assert.equal(withRoute[3].children[0].attrs.class, 'entry-link code-link');
  assert.equal(withRoute[3].children[0].attrs['data-testid'], 'code-link');
  assert.equal(withRoute[3].children[0].attrs.href, '/requirements/REQ001/FT06');
  assert.equal(link.children[0].attrs.title, '中心工作区的工具集、配置脱敏与命令');
  const rowSource = partOf('function row(entry, level, children = [], { order = null, list = null, open = null, openFiles = null, depth = 0, href = null, leftOut = [], reveal = null, expandable = null, req = null } = {}) {', '}');
  assert.equal(rowSource.indexOf('foldButton(entry, folded)') < rowSource.indexOf("h('span', { class: 'title', title: entry.title ?? undefined }"), true);
  // The ways of the row are drawn inside its title, last of all, so that they stand at its right end (Plan decision 98).
  assert.equal(rowSource.lastIndexOf('entryMenu(entry, parts,') < rowSource.indexOf("h('span', { class: 'cell cell-status' },"), true);
  // Only the link opens the document; a click on the row away from its links and its controls selects the entry, or unselects it (Plan decision 99), and a press with Ctrl or Command held that picked the entry is not picked twice by its click. The pick is made on the press (`pickOnPress`), for on macOS no click follows such a press; its menu is refused for that press alone (Plan decision 90).
  assert.match(rowSource, /onclick: \(event\) => rowClick\(event, entry\.code\),/);
  const click = partOf('function rowClick(event, code) {', '}');
  assert.match(click, /if \(pickedOnPress\) \{\s*pickedOnPress = false;\s*return;\s*\}/);
  // A click on a row under the entry — a task under its feature — bubbles to the row of the entry and selects nothing there (Plan decision 101).
  assert.match(click, /if \(!event\.currentTarget\.querySelector\(':scope > \.row-main'\)\?\.contains\(event\.target\)\) return;/);
  assert.match(click, /if \(event\.target\.closest\('a, button, input, select, textarea, label'\)\) return;\s*togglePick\(code\);/);
  // The row of a requirement in the list of a plan selects the same way.
  assert.match(partOf('function requirementRow(requirement, index, list) {', '}'), /onclick: \(event\) => rowClick\(event, requirement\.code\),/);
  assert.match(partOf('function dragSource(entry, list, { allowed, refused, req = null } = {}) {', '}'), /onmousedown: \(event\) => \{\s*if \(pickOnPress\(event, entry\.code\)\) return;/);
  assert.match(rowSource, /oncontextmenu: refuseMenuAfterPick,/);
  assert.doesNotMatch(rowSource, /onclick: \(event\) => \{[^}]*togglePick/);
  const press = partOf('function pickOnPress(event, code) {', '}');
  assert.match(press, /if \(!\(event\.ctrlKey \|\| event\.metaKey\) \|\| event\.button !== 0\) return false;/);
  assert.match(press, /event\.target\.closest\('button, input, select, textarea, a, label'\)\) return false;/);
  assert.match(press, /event\.preventDefault\(\);\s*pickedOnPress = true;\s*togglePick\(code\);\s*return true;/);
  assert.match(rowSource, /onclick: \(event\) => \{ event\.preventDefault\(\); event\.stopPropagation\(\); \(open \?\? \(\(\) => showDocument\(entry\)\)\)\(\); \} \}/);
  // The box of the row picks it too, and does not reach the row.
  assert.match(partOf('function pickCell(code, picked) {', '}'), /onclick: \(event\) => \{ event\.stopPropagation\(\); togglePick\(code\); \}/);
  assert.equal(feature.attrs['data-picked'], 'false');
  // The tasks of a feature: how many are done out of how many, with the bar; the hours worked, the tokens, the duration as numbers.
  assert.deepEqual([tasks.children[0].attrs.title, textOf(tasks.children[0].children[1])], ['tasks:1,3', '1/3']);
  assert.equal(tasks.children[0].children[0].attrs['data-testid'], 'progress-bar');
  assert.deepEqual([textOf(hours), textOf(tokens), textOf(duration)], ['12.5', '—', '0']);
  // What the tracking holds about the entry — here what it waits for — stands in the ways of the row, not on its line.
  // The menu of a row offers the ways to block and to cancel an entry that is not completed (Plan decisions 92 and 93) after its other ways.
  assert.deepEqual(JSON.parse(JSON.stringify(ways.children.map((item) => item.attrs?.['data-testid'] ?? item.attrs?.['data-action']))), ['wait-for', 'open-doc', 'row-menu-item', 'row-menu-item']);
  // The ways lead to the files of the entry when it has any, to its document, and the drag of a row at the top of the tree begins only when every row there is folded.
  const files = context.entryMenu({ code: 'TASK6.1', path: 'x.md', fileCount: 3 }, [], () => {}, () => {});
  assert.equal(files.children[0].attrs['data-testid'], 'file-count');
  const source = partOf('function dragSource(entry, list, { allowed, refused, req = null } = {}) {', '}');
  assert.match(source, /if \(allowed !== undefined && !allowed\(\)\) \{\s*event\.preventDefault\(\);[\s\S]{0,120}toast\(refused, \{ failure: true \}\);/);
  assert.match(partOf('function row(entry, level, children = [], { order = null, list = null, open = null, openFiles = null, depth = 0, href = null, leftOut = [], reveal = null, expandable = null, req = null } = {}) {', '}'), /dragSource\(entry, list, \{ allowed: \(\) => list\.every\(\(candidate\) => !hasChildren\(candidate\) \|\| isFolded\(candidate\)\), refused: t\('reorderFeaturesFolded'\), req \}\)/);
  // No style is written into the page: the depth of a row is stated by an attribute.
  assert.match(partOf('function row(entry, level, children = [], { order = null, list = null, open = null, openFiles = null, depth = 0, href = null, leftOut = [], reveal = null, expandable = null, req = null } = {}) {', '}'), /'data-depth': String\(depth\)/);
});



test('页面：the tree at the left of the document shows the entries or the files of the requirement, as its head chooses; the way "Browse the files" shows the files and opens the Plan when no document is shown', () => {
  const calls = [];
  const state = { browser: false, doc: null, scrollMode: 'auto', overrides: new Map(), foldMode: 'none' };
  const context = {
    state,
    h: fakeH,
    t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`,
    svgIcon: (icon) => ({ icon }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    treeNode: (entry) => ({ tag: 'li', attrs: { 'data-code': entry.code }, children: [] }),
    isFolded: () => false,
    hotfixGroupOf: () => ({ code: 'HOTFIX', status: 'todo', folded: false }),
    currentPath: () => new Set(),
    foldButton: () => ({ tag: 'button', attrs: { 'data-testid': 'fold' }, children: [] }),
    browserTree: () => ({ tag: 'ul', attrs: { class: 'browser-list' }, children: [] }),
    isEcho: () => false,
    render: () => calls.push('render'),
  };
  context.treeModeButton = vm.runInNewContext(`(${partOf('function treeModeButton(mode) {', '}')})`, context);
  const treePane = vm.runInNewContext(`(${partOf('function treePane(requirement) {', '}')})`, context);
  const requirement = { code: 'REQ001', plan: '.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md', features: [{ code: 'FT01', tasks: [] }], hotfixes: [{ code: 'HOTFIX1', steps: [] }] };
  // By default the tree shows the entries. Its head holds the two ways at the left — where the name of the tree stood — and the way back to the list at the right; the tree has no foot.
  const entries = treePane(requirement);
  assert.equal(entries.attrs['data-mode'], 'entries');
  assert.equal(entries.children.length, 2);
  const [head, body] = entries.children;
  const [modes, tools] = head.children;
  assert.equal(modes.attrs['data-testid'], 'tree-mode');
  assert.deepEqual(modes.children.map((button) => [button.attrs['data-testid'], button.attrs['aria-pressed'], textOf(button)]), [['tree-mode-entries', 'true', 'entries:'], ['tree-mode-files', 'false', 'treeFiles:']]);
  // The way back to the list is gone with the list (Plan decision 125): the head holds the two ways of the tree alone.
  assert.equal(tools.children.length, 0);
  assert.equal(body.attrs.class, 'tree-view');
  // The way of the files shows the tree of the directory in the place of the entries; the pressed way changes with it.
  modes.children[1].attrs.onclick();
  assert.deepEqual(calls, ['render']);
  assert.equal(state.browser, true);
  const files = treePane(requirement);
  assert.equal(files.attrs['data-mode'], 'files');
  assert.equal(files.children.length, 2);
  assert.deepEqual(files.children[0].children[0].children.map((button) => button.attrs['aria-pressed']), ['false', 'true']);
  assert.equal(files.children[1].attrs['data-testid'], 'file-browser');
  assert.equal(files.children[1].children[0].attrs.class, 'browser-list');
  // The pressed way does nothing; the other way shows the entries again.
  calls.length = 0;
  files.children[0].children[0].children[1].attrs.onclick();
  assert.deepEqual(calls, []);
  files.children[0].children[0].children[0].attrs.onclick();
  assert.equal(state.browser, false);
  // "Browse the files" shows the files and, without a document, the Plan of the requirement beside the tree.
  const opened = [];
  const toggleBrowser = vm.runInNewContext(`(${partOf('function toggleBrowser(requirement) {', '}')})`, { ...context, state, putDocument: (entry) => (opened.push(`put:${entry.path}`), (state.doc = { path: entry.path }), false), loadDocument: (doc) => opened.push(`load:${doc.path}`) });
  state.doc = { path: 'x.md' };
  toggleBrowser(requirement);
  assert.deepEqual([state.browser, opened], [true, []]);
  toggleBrowser(requirement);
  assert.equal(state.browser, false);
  state.doc = null;
  calls.length = 0;
  toggleBrowser(requirement);
  assert.deepEqual([state.browser, state.doc.path, opened], [true, requirement.plan, [`put:${requirement.plan}`, `load:${requirement.plan}`]]);
});

test('页面：the document stands alone — the list of the files beside it is gone, and so is the list of the files under a row', () => {
  assert.doesNotMatch(source, /browser-split|is-browsing|fileList\(|file-list/);
  const pane = vm.runInNewContext(`(${partOf('function documentPane() {', '}')})`, { state: { doc: { path: 'a.md', kind: 'markdown', text: '' } }, stepRecords: () => null, shownText: vm.runInNewContext(`(${partOf('function shownText(doc) {', '}')})`, {}), renderMarkdown: () => ({ tag: 'div', attrs: {}, children: [] }), emptyNote: () => null, levelIcon: () => 'ft', svgIcon: (icon) => ({ icon }), ICONS: new Proxy({}, { get: (_, name) => name }), t: (key) => key, isEcho: () => false, backToList: () => {}, openPath: () => {}, copyPath: () => {}, docTool: (testid, icon, key) => ({ tag: 'button', attrs: { 'data-testid': testid }, children: [key] }), h: fakeH })();
  assert.deepEqual(pane.children.map((child) => child.tag), ['header', 'article']);
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(style, /browser-split|is-browsing|\.file-list/);
  assert.match(style, /\.pane-resizer \{/);
  assert.match(style, /\.tree-mode\[aria-pressed='true'\] \{/);
  assert.doesNotMatch(style, /tree-pane-foot/);
});

test('页面：the tree at the left of a document is as tall as the room between its top and the foot of the page, so that its foot stays in sight', () => {
  const set = {};
  const removed = [];
  const pane = { getBoundingClientRect: () => ({ top: 215 }) };
  const main = { clientHeight: 707, scrollTop: 0, style: { setProperty: (name, value) => (set[name] = value), removeProperty: (name) => removed.push(name) }, querySelector: (selector) => (selector === '[data-testid=compact-head]' ? { classList: { toggle() {} } } : selector === '.tree-pane:not(.plan-pane)' ? pane : null), getBoundingClientRect: () => ({ top: 60 }) };
  const updateCompactHead = () => vm.runInNewContext(`(${partOf('function updateCompactHead() {', '}')})`, { main, state: {}, barHeight: () => 0 })();
  // The page stands at its top: the tree lies 155 pixels below the top of what is visible and may take the room from there to the foot of the page.
  updateCompactHead();
  assert.equal(set['--pane-room'], '552px');
  // Once the head of the requirement has scrolled away, the tree sticks below the bar of one line and takes the room from there.
  pane.getBoundingClientRect = () => ({ top: 148 });
  assert.equal(vm.runInNewContext(`(${partOf('function updateCompactHead() {', '}')})`, { main, state: {}, barHeight: () => 88 })() ?? set['--pane-room'], '619px');
  // A page without the tree — the plan page — leaves its height as it was.
  main.querySelector = () => null;
  updateCompactHead();
  assert.deepEqual(removed, ['--pane-room']);
  // The style of the tree takes its room from that distance, else from the height of the window.
  assert.match(readFileSync(new URL('../board/style.css', import.meta.url), 'utf8'), /\.tree-pane \{[^}]*max-height: var\(--pane-room, calc\(100vh - 62px - var\(--compact-top, 0px\)\)\);/);
});

test('页面：the dividers of the panes at the left — the tree of the reading view and the list of the plans — give each pane its width when they are dragged, each kept apart on this browser between a least and a most; the arrow keys do the same', () => {
  const stored = {};
  const properties = {};
  const kept = { 'asdm-backlogs.board.treeWidth': '420', 'asdm-backlogs.board.planWidth': '9000' };
  const context = {
    state: { paneWidths: { tree: 300, plan: 300 } },
    main: { style: { setProperty: (name, value) => (properties[name] = value) } },
    // What the page keeps is read back: a width written in this test is found before the one the test started with.
    localStorage: { getItem: (key) => stored[key] ?? kept[key] ?? null, setItem: (key, value) => (stored[key] = value) },
    CONFIG: { paneWidthKeys: { tree: 'asdm-backlogs.board.treeWidth', plan: 'asdm-backlogs.board.planWidth' }, planFoldKey: 'asdm-backlogs.board.planPaneFolded' },
    h: fakeH,
    t: (key) => key,
  };
  let drawn = 0;
  context.render = () => { drawn += 1; };
  context.PANE_WIDTH = vm.runInNewContext(`${source.match(/^const PANE_WIDTH = .*$/m)[0]}\nPANE_WIDTH`, context);
  context.PANE_LABELS = vm.runInNewContext(`${source.match(/^const PANE_LABELS = .*$/m)[0]}\nPANE_LABELS`, context);
  context.readPaneWidth = vm.runInNewContext(`(${partOf('function readPaneWidth(pane) {', '}')})`, context);
  context.storePaneWidth = vm.runInNewContext(`(${partOf('function storePaneWidth(pane, width) {', '}')})`, context);
  context.setPaneWidth = vm.runInNewContext(`(${partOf('function setPaneWidth(pane, width) {', '}')})`, context);
  context.paneResizer = vm.runInNewContext(`(${partOf('function paneResizer(pane) {', '}')})`, context);
  context.storeFlag = vm.runInNewContext(`(${partOf('function storeFlag(key, value) {', '}')})`, context);
  context.togglePlanPane = vm.runInNewContext(`(${partOf('function togglePlanPane() {', '}')})`, context);
  const { readPaneWidth: read, setPaneWidth: set, paneResizer: resizer } = context;
  // The width the browser keeps is taken when the pane can take it; otherwise the width it starts with — each pane on its own.
  assert.deepEqual([read('tree'), read('plan')], [420, 300]);
  kept['asdm-backlogs.board.treeWidth'] = '9000';
  assert.equal(read('tree'), 300);
  // The divider states the width and its bounds to the page, and takes the focus; each divider is named for its pane.
  const divider = resizer('tree');
  assert.deepEqual([divider.attrs.role, divider.attrs['aria-valuenow'], divider.attrs.tabindex, divider.attrs['data-testid']], ['separator', '300', '0', 'tree-resizer']);
  assert.equal(resizer('plan').attrs['data-testid'], 'plan-resizer');
  // A drag: the width follows the pointer, and is kept once the pointer is let go.
  let captured = null;
  const target = { setPointerCapture: (id) => (captured = id), releasePointerCapture: () => (captured = null) };
  divider.attrs.onpointerdown({ clientX: 400, pointerId: 7, currentTarget: target, preventDefault: () => {} });
  assert.equal(captured, 7);
  divider.attrs.onpointermove({ clientX: 470 });
  assert.deepEqual([context.state.paneWidths.tree, properties['--tree-width']], [370, '370px']);
  divider.attrs.onpointermove({ clientX: 9000 });
  assert.equal(context.state.paneWidths.tree, 560);
  divider.attrs.onpointermove({ clientX: -9000 });
  assert.equal(context.state.paneWidths.tree, 200);
  divider.attrs.onpointerup({ pointerId: 7, currentTarget: target });
  assert.deepEqual([stored['asdm-backlogs.board.treeWidth'], captured], ['200', null]);
  // A move without a drag changes nothing.
  divider.attrs.onpointermove({ clientX: 500 });
  assert.equal(context.state.paneWidths.tree, 200);
  // The arrow keys move the width a step at a time.
  divider.attrs.onkeydown({ key: 'ArrowRight', preventDefault: () => {} });
  divider.attrs.onkeydown({ key: 'ArrowRight', preventDefault: () => {} });
  divider.attrs.onkeydown({ key: 'ArrowDown', preventDefault: () => {} });
  assert.equal(context.state.paneWidths.tree, 232);
  assert.equal(stored['asdm-backlogs.board.treeWidth'], '232');
  // The list of the plans has a divider of its own, kept under a name of its own; the tree keeps its width.
  const planDivider = resizer('plan');
  planDivider.attrs.onpointerdown({ clientX: 300, pointerId: 8, currentTarget: target, preventDefault: () => {} });
  planDivider.attrs.onpointermove({ clientX: 250 });
  planDivider.attrs.onpointerup({ pointerId: 8, currentTarget: target });
  assert.deepEqual([context.state.paneWidths, properties['--plan-width'], stored['asdm-backlogs.board.planWidth'], stored['asdm-backlogs.board.treeWidth']], [{ tree: 232, plan: 250 }, '250px', '250', '232']);
  // Dragged to its least width — or past it — the list of the plans folds away at once: the pointer is let go, the choice is kept, and the width it had stays (Plan decision 107).
  const before = drawn;
  planDivider.attrs.onpointerdown({ clientX: 250, pointerId: 9, currentTarget: target, preventDefault: () => {} });
  planDivider.attrs.onpointermove({ clientX: 200, pointerId: 9, currentTarget: target });
  assert.deepEqual([context.state.planPaneFolded, stored['asdm-backlogs.board.planPaneFolded'], context.state.paneWidths.plan, captured, drawn - before], [true, 'true', 250, null, 1]);
  // The arrow that would make it narrower than its least width folds it the same way.
  context.state.planPaneFolded = false;
  set('plan', 200);
  planDivider.attrs.onkeydown({ key: 'ArrowLeft', preventDefault: () => {} });
  assert.deepEqual([context.state.planPaneFolded, context.state.paneWidths.plan], [true, 200]);
  // Shown again, the list takes the width it had; a width no wider than its least gives way to the width it starts with.
  set('plan', 250);
  context.togglePlanPane();
  assert.deepEqual([context.state.planPaneFolded, context.state.paneWidths.plan, stored['asdm-backlogs.board.planPaneFolded']], [false, 250, 'false']);
  stored['asdm-backlogs.board.planWidth'] = '200';
  set('plan', 200);
  context.state.planPaneFolded = true;
  context.togglePlanPane();
  assert.deepEqual([context.state.paneWidths.plan, properties['--plan-width'], stored['asdm-backlogs.board.planWidth']], [300, '300px', '300']);
  // The page of the plans puts the divider between the list of the plans and the requirements, and gives the list the width the user chose.
  assert.match(partOf('function planView() {', '}'), /planPane\(\), paneResizer\('plan'\), requirementsPane\(selectedPlan\(\)\)/);
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  assert.match(style, /\.split\.is-plans \{\s*grid-template-columns: var\(--plan-width, 300px\) 6px minmax\(0, 1fr\);/);
  // The divider is as tall as the page it stands in: a divider without height cannot be taken.
  assert.match(style, /\.pane-resizer \{[^}]*align-self: stretch;/);
});

test('页面：the file tree lists the folders first, each list in the order of the alphabet, and draws a line to every child', () => {
  // A document that keeps what was appended, with the first list inside a node — what the tree needs.
  const node = (tag, attrs = {}, ...children) => ({ tag, attrs, children: children.filter((child) => child !== null && child !== false), append(...more) { this.children.push(...more); }, querySelector(selector) { return this.children.find((child) => child.tag === selector) ?? null; } });
  const state = {
    browserCache: new Map([
      ['root', [
        { path: 'root/zeta.md', name: 'zeta.md' },
        { path: 'root/assets', name: 'assets', directory: true },
        { path: 'root/Alpha.md', name: 'Alpha.md' },
        { path: 'root/artifacts', name: 'artifacts', directory: true },
      ]],
      ['root/artifacts', [
        { path: 'root/artifacts/FT10', name: 'FT10', directory: true },
        { path: 'root/artifacts/FT2', name: 'FT2', directory: true },
        { path: 'root/artifacts/b.md', name: 'b.md' },
        { path: 'root/artifacts/a.md', name: 'a.md' },
      ]],
    ]),
    browserOpen: new Set(['root/artifacts']),
    browserLoading: new Set(),
    doc: null,
  };
  const browserTree = vm.runInNewContext(`(${partOf('function browserTree() {', '}')})`, { state, selected: () => ({ path: 'root' }), h: node, svgIcon: (icon) => ({ icon }), ICONS: new Proxy({}, { get: (_, name) => name }), openFile: () => {}, toggleIn: () => {}, render: () => {}, loadDirectory: () => {}, scrollMode: 'auto', t: (key) => key });
  const names = (list) => list.children.map((item) => item.children[0].children.at(-1).children[0]);
  const root = browserTree();
  assert.deepEqual(names(root), ['artifacts', 'assets', 'Alpha.md', 'zeta.md']);
  const folder = root.children[0];
  assert.deepEqual(names(folder.querySelector('ul')), ['FT2', 'FT10', 'a.md', 'b.md']);
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  assert.match(style, /\.tree-view \.browser-list \.browser-list > li::before \{[^}]*border-top: 1px solid var\(--border\);/);
  assert.match(style, /\.tree-view \{[^}]*padding: 6px 0 6px 10px;/);
});

test('页面：the Hotfix entries of a requirement are one node that folds like the others in the tree at the left of a document — by the choice of the user, by the mode of folding, and as done when every entry is done — and stand in the sections by status in the list', () => {
  const state = { overrides: new Map(), foldMode: 'done' };
  const context = { state };
  context.isFolded = vm.runInNewContext(`(${partOf('function isFolded(entry) {', '}')})`, context);
  // What comes out of the other realm is compared as plain data.
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const hotfixGroupOf = (requirement) => plain(vm.runInNewContext(`(${partOf('function hotfixGroupOf(requirement) {', '}')})`, context)(requirement));
  const requirement = (...statuses) => ({ hotfixes: statuses.map((status) => ({ status })) });
  // Not every entry done: the group stands open in the mode that folds what is done.
  assert.deepEqual(hotfixGroupOf(requirement('done', 'doing', 'todo')), { code: 'HOTFIX', status: 'todo', folded: false });
  // Every entry done: the group counts as done and is folded by that mode; the modes that show or fold everything treat it like any node.
  assert.deepEqual(hotfixGroupOf(requirement('done', 'done')), { code: 'HOTFIX', status: 'done', folded: true });
  state.foldMode = 'none';
  assert.equal(hotfixGroupOf(requirement('done', 'done')).folded, false);
  state.foldMode = 'all';
  assert.equal(hotfixGroupOf(requirement('todo')).folded, true);
  // The choice the user makes for the group comes first, and is kept apart from the entries HOTFIX1 and the like.
  state.foldMode = 'none';
  state.overrides.set('HOTFIX', false);
  assert.equal(hotfixGroupOf(requirement('todo')).folded, true);
  state.overrides.set('HOTFIX', true);
  assert.equal(hotfixGroupOf(requirement('done')).folded, false);
  // The page of a requirement is the reading view alone (Plan decision 125); the tree gives the Hotfix entries the button of a node, and hides them while the group is folded.
  assert.match(partOf('function detailView(requirement) {', '}'), /requirementToolbar\(requirement\),\s*readingView\(requirement\),/);
  assert.match(partOf('function topEntries(requirement) {', '}'), /requirement\.hotfixes\.map\(\(entry\) => \(\{ \.\.\.entry, level: 'hotfix' \}\)\)/);
  assert.match(partOf('function treePane(requirement) {', '}'), /'data-testid': 'tree-group' \}, h\('div', \{ class: 'tree-group-head' \}, foldButton\(hotfixGroup, hotfixGroup\.folded\), t\('hotfix'\)\), h\('ol', \{ class: 'children', hidden: hotfixGroup\.folded \}/);
  assert.match(readFileSync(new URL('../board/style.css', import.meta.url), 'utf8'), /\.group:not\(\.is-folded\) \.group-title \.fold::before/);
});

test('页面：the work on a requirement and on the workspace is stated as the hours the agents worked and the days since the first task was started; the list of the plan shows the progress by tasks, with the tokens of the requirement in a bar, with the hours and the duration beside it', () => {
  const context = {
    state: { backlogs: [], tree: { requirements: [] } },
    // The units of the tokens are the ones the page reads from the texts of a language.
    t: (key, args) => (key === 'tokenUnits' ? readJson('en-US.json')[key] : `${key}:${Object.values(args ?? {}).join(',')}`),
    h: fakeH,
    svgIcon: (icon) => ({ icon }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
  };
  context.TREE_WIDTH = undefined;
  vm.runInNewContext(source.match(/\/\*\* An hour, and a day, in milliseconds\. \*\/\nconst HOUR_MS = [^\n]*\nconst DAY_MS = [^\n]*/)[0], context);
  for (const [name, signature] of [
    ['hoursText', 'const hoursText = '],
    ['daysText', 'function daysText(since, { now = Date.now() } = {}) {'],
    ['tokenUnits', 'function tokenUnits() {'],
    ['tokensParts', 'function tokensParts(count) {'],
    ['tokensText', 'function tokensText(count) {'],
    ['tokensStat', 'function tokensStat(usage) {'],
    ['workOf', 'function workOf(requirement) {'],
    ['workOfWorkspace', 'function workOfWorkspace() {'],
    ['workspaceStats', 'function workspaceStats() {'],
    ['requirementStats', 'function requirementStats(requirement) {'],
  ]) {
    context[name] = name === 'hoursText' ? vm.runInNewContext(`${source.match(/^const hoursText = .*$/m)[0]}\nhoursText`, context) : vm.runInNewContext(`(${partOf(signature, '}')})`, context);
  }
  const task = (startedAt) => ({ startedAt });
  const requirement = {
    code: 'REQ001',
    reserved: false,
    worked: 12.34,
    startedAt: '2026-12-01T00:00:00.000Z',
    progress: { tasks: 2, tasksDone: 1, steps: 10, stepsDone: 4 },
    features: [{ tasks: [task('2026-12-18T08:00:00.000Z'), task(null)] }, { tasks: [task('2026-12-17T08:00:00.000Z')] }],
    hotfixes: [{ startedAt: '2026-12-19T08:00:00.000Z' }],
  };
  // The hours are those worked on the requirement and the entries under it; the duration counts from the first task started, not from the requirement itself.
  assert.deepEqual(JSON.parse(JSON.stringify(context.workOf(requirement))), { hours: 12.34, firstStartedAt: '2026-12-17T08:00:00.000Z' });
  assert.deepEqual(JSON.parse(JSON.stringify(context.workOf({ ...requirement, worked: undefined, features: [{ tasks: [task(null)] }], hotfixes: [] }))), { hours: 0, firstStartedAt: null });
  // The days since a moment: up to one decimal, never below zero.
  assert.equal(context.daysText('2026-12-19T00:00:00.000Z', { now: Date.parse('2026-12-20T12:00:00.000Z') }), '1.5');
  assert.equal(context.daysText('2026-12-21T00:00:00.000Z', { now: Date.parse('2026-12-20T12:00:00.000Z') }), '0');
  // The statistics of a requirement: tasks, steps, the hours of the agents, the tokens and the duration; without a start the duration is a dash, and without any usage the tokens are a dash.
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const statsOf = plain(context.requirementStats(requirement));
  // The steps are not counted among the statistics of a requirement: the page of an entry counts them.
  assert.deepEqual(statsOf.slice(0, 2), [
    ['task', 'statTasks:', '1/2'],
    ['clock', 'statHours:', '12.3'],
  ]);
  // The tokens are the usage of the requirement and of the entries under it — input and output together — in a statistic of their own; without any usage a dash.
  assert.deepEqual(statsOf[2].slice(0, 3), ['coins', 'statTokens:', '—']);
  assert.deepEqual(statsOf[2][3], { 'data-testid': 'usage-summary', title: 'statTokensTitle:' });
  const used = { ...requirement, usage: { turns: 3, inputTokens: 1234567, outputTokens: 23456, modelMs: 3 * 60 * 60 * 1000 } };
  // The number of the tokens stands alone; its unit is named in the label (Plan decision 109).
  assert.deepEqual(plain(context.requirementStats(used))[2].slice(0, 3), ['coins', 'statTokensUnit:M', '1.3']);
  // The duration is counted to the moment of the page, so it is a number of days and grows.
  assert.equal(statsOf[3].slice(0, 2).join(' '), 'plan statDuration:');
  assert.match(statsOf[3][2], /^\d+(\.\d)?$/);
  assert.equal(plain(context.requirementStats({ ...requirement, features: [{ tasks: [task(null)] }], hotfixes: [] }))[3][2], '—');
  // The statistics of the workspace: the counts, then the hours of every requirement and the duration from the first task started anywhere.
  context.state.tree.requirements = [requirement, { ...requirement, code: 'REQ002', worked: 1, features: [{ tasks: [task('2026-12-10T08:00:00.000Z')] }], hotfixes: [] }, { ...requirement, code: 'REQ003', reserved: true, worked: 100 }];
  // The usage of the workspace is what the service states for it — every requirement and what counted for no requirement.
  context.state.tree.usage = { turns: 2, inputTokens: 999, outputTokens: 1 };
  const stats = plain(context.workspaceStats());
  // The requirement whose number is reserved is not counted.
  assert.deepEqual(stats.slice(0, 4), [['plan', 'statPlans:', 0], ['req', 'statRequirements:', 2], ['ft', 'statFeatures:', 3], ['task', 'statTasks:', 4]]);
  assert.deepEqual([stats[4][0], stats[4][1], stats[4][2]], ['clock', 'statHours:', '13.3']);
  // The number stands alone; its unit is named in the label, as the hours and the duration carry theirs (Plan decision 109).
  assert.deepEqual([stats[5][0], stats[5][1], stats[5][2], stats[5][3]['data-testid']], ['coins', 'statTokensUnit:k', '1', 'usage-summary']);
  assert.equal(stats[6][1], 'statDuration:');
  assert.equal(context.daysText('2026-12-10T08:00:00.000Z', { now: Date.parse('2026-12-20T12:00:00.000Z') }), '10.2');
  // In the list of the plan the progress is a bar by tasks — the part that is done out of the whole —, then the hours, the tokens and the duration; the menu of the plans is gone from the row.
  const row = partOf('function requirementRow(requirement, index, list) {', '}');
  // The order of the rows changes within a section alone: a row of another status takes no drop, and the drop goes to `reorder` with the dragged requirement and the row it was dropped on.
  assert.match(row, /reorder\(draggedRequirement\(event\), requirement, above\)/);
  assert.match(row, /if \(dragged && dragged\.status !== requirement\.status\) \{[\s\S]{0,200}return;/);
  // Reordering moves a requirement among the ones of its status alone: the places they take in the whole list stay, and only which of them takes each place changes.
  const sent = [];
  const list = [{ code: 'REQ001', status: 'doing' }, { code: 'REQ002', status: 'done' }, { code: 'REQ003', status: 'todo' }, { code: 'REQ004', status: 'todo' }];
  const reorder = vm.runInNewContext(`(${partOf('function reorder(dragged, target, above) {', '}')})`, { inPlan: () => list, state: {}, perform: (write) => write(), api: (path, { body }) => sent.push(body.reqs), t: (key) => key });
  reorder(list[3], list[2], true);
  assert.deepEqual(sent, [['REQ001', 'REQ002', 'REQ004', 'REQ003']]);
  // A drop on a row of another status, on the row itself, or that leaves the order as it is sends nothing.
  sent.length = 0;
  reorder(list[3], list[0], true);
  reorder(list[3], list[3], true);
  reorder(list[3], list[2], false);
  assert.deepEqual(sent, []);
  // The column of the tasks of a requirement or of a feature: a bar by tasks — the part that is done out of the whole — and the numbers done out of the whole beside it; the style sheet takes the bar away when the column has no room for it.
  const taskCell = partOf('function taskCell(entry, level) {', '}');
  assert.match(taskCell, /tasks > 0 \? h\('progress', \{ class: 'progress-bar', 'data-testid': 'progress-bar', max: String\(tasks\), value: String\(tasksDone\)/);
  assert.match(taskCell, /h\('span', \{ class: 'task-count' \}, `\$\{tasksDone\}\/\$\{tasks\}`\)/);
  // The hours, the tokens and the duration stand in their columns as numbers: the head names what each one is.
  assert.match(row, /taskCell\(requirement, 'req'\)/);
  assert.match(row, /'data-testid': 'req-hours'.*hoursText\(work\.hours\)/);
  assert.match(row, /'data-testid': 'req-tokens'.*tokensOf\(requirement\)/);
  assert.match(row, /'data-testid': 'req-duration'.*work\.firstStartedAt === null \? '' : daysText\(work\.firstStartedAt\)/);
  // The order of the requirements changes only while every requirement of the plan is folded.
  assert.match(row, /const mayReorder = \(\) => list\.every\(\(candidate\) => !hasChildren\(candidate\) \|\| isFolded\(candidate\)\)/);
  assert.match(row, /if \(!mayReorder\(\)\) \{[\s\S]{0,200}toast\(t\('reorderRequirementsFolded'\), \{ failure: true \}\);/);
  assert.doesNotMatch(row, /moveMenu|class: 'move'/);
  // The tokens of a row are the usage of its requirement — input and output together —, a dash without any usage.
  const tokensOf = vm.runInNewContext(`(${partOf('function tokensOf(requirement) {', '}')})`, { tokensText: (count) => `${count} tokens` });
  assert.equal(tokensOf({ usage: { turns: 0, inputTokens: 0, outputTokens: 0 } }), '—');
  assert.equal(tokensOf({ usage: { turns: 2, inputTokens: 1000, outputTokens: 234 } }), '1234 tokens');
  assert.equal(tokensOf({}), '—');
  // The head names the columns every level shares, in their order: the place, the code, the title, the status, the tasks, the hours, the tokens, the duration, and the ways — which stay in the narrowest layout, with the place, the code, the title and the status.
  const head = partOf('function treeHead(testid) {', '}');
  assert.deepEqual([...head.matchAll(/class: 'cell (cell-[a-z]+)'/g)].map((found) => found[1]), ['cell-order', 'cell-type', 'cell-code', 'cell-title', 'cell-status', 'cell-review', 'cell-tasks', 'cell-hours', 'cell-tokens', 'cell-duration']);
  // The first column is the column of the boxes: its head holds the box that picks every row drawn or unpicks them all (Plan decision 91).
  assert.equal(head.indexOf('pickAllCell(),') < head.indexOf("class: 'cell cell-order'"), true);
  const pickAll = partOf('function pickAllCell() {', '}');
  assert.match(pickAll, /class: 'cell cell-select' \}, box\)/);
  assert.match(pickAll, /'data-testid': 'pick-all', checked: picked > 0 && picked === drawn.length/);
  assert.match(pickAll, /box\.indeterminate = picked > 0 && picked < drawn.length;/);
  const toggle = partOf('function togglePickAll() {', '}');
  assert.match(toggle, /if \(state\.picked\.size > 0\) state\.picked\.clear\(\);\s*else for \(const code of drawnCodes\(\)\) state\.picked\.add\(code\);/);
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  const narrowest = style.slice(style.lastIndexOf('@container tree'));
  assert.match(narrowest, /--tree-columns: 28px 26px 64px 112px minmax\(var\(--least-title\), 1fr\) var\(--w-status\) 44px;/);
  assert.doesNotMatch(style, /\.tree-grid > \.(cell-select|cell-order|cell-type|cell-title|cell-status|cell-review|cell-actions) \{\s*display: none/);
  // The title never has less than its least width: a column goes before the title would be narrower.
  assert.match(style, /--least-title: calc\(15em \+ 84px\);/);
});

test('页面：the page of a requirement does not move to the next entry that can be started — it opens at its top with every entry folded, and stands where it is after a change', () => {
  // The ways that found and marked the next entry are gone.
  for (const name of ['function nextRow() {', 'function markNext() {', 'function scrollToNext() {', 'function autoScrollSwitch() {', 'function pageMovedByUser() {']) assert.equal(source.includes(name), false, name);
  assert.doesNotMatch(readFileSync(new URL('../board/style.css', import.meta.url), 'utf8'), /\.item-row\.is-next/);
  // The page of a requirement opens with every entry folded, and at its top.
  assert.match(partOf('function showView(view, { route = \'push\' } = {}) {', '}'), /view === 'detail' && previous !== 'detail'\) \{\s*state\.foldMode = 'all';\s*state\.overrides\.clear\(\);\s*state\.scrollMode = 'top';/);
  assert.match(source, /foldMode: 'all',/);
  // After a drawing the page stands where it stood, unless the view opened anew.
  assert.match(partOf('function draw() {', '}'), /if \(state\.scrollMode === 'top' \|\| !anchor\) \{\s*scrollProgrammatically\(\(\) => \{\s*main\.scrollTop = 0;/);
});


test('页面：the plan page does not show what can be started now — the way to it stands in the toolbar of a requirement alone', () => {
  // The list names the tasks and Hotfix entries of the whole workspace, whatever plan is selected: on the plan page it had no relation to what the page shows.
  const context = {
    state: { workspace: { name: 'ws' }, plan: null, backlogs: [] },
    h: fakeH,
    workspaceHead: () => ({ tag: 'header', attrs: { 'data-testid': 'workspace-head' }, children: [] }),
    planPane: () => ({ tag: 'nav', attrs: {}, children: [] }),
    paneResizer: (pane) => ({ tag: 'div', attrs: { 'data-testid': `${pane}-resizer` }, children: [] }),
    requirementsPane: () => ({ tag: 'section', attrs: {}, children: [] }),
    selectedPlan: () => null,
  };
  const page = vm.runInNewContext(`(${partOf('function planView() {', '}')})`, context)();
  assert.deepEqual(page.children.map((child) => child.attrs['data-testid'] ?? child.tag), ['workspace-head', 'split']);
  // Between the list of the plans and the requirements stands the divider of the list.
  assert.deepEqual(page.children[1].children.map((child) => child.tag), ['nav', 'div', 'section']);
  // The page of a requirement offers the list behind a button of its toolbar: the function is declared once and called there once; the panel that stood above the entries is gone.
  assert.equal(source.match(/\n\s*nextControl\(requirement\),/g).length, 1);
  assert.match(partOf('function requirementToolbar(requirement) {', '}'), /\n\s*nextControl\(requirement\),/);
  assert.doesNotMatch(source, /next-panel|nextPanel/);
});

test('页面：the button of the toolbar counts the entries that can be started and unfolds their list in the order of their priority, by feature; a click on a feature opens its page; under each feature its entries can be ticked to start them together', () => {
  const calls = [];
  const state = {
    tree: {
      next: [
        { code: 'TASK1.1', title: 'First', plan: null, estimate: 2, depends: [] },
        { code: 'TASK1.2', title: 'Second', plan: null, estimate: 0, depends: ['FT09'] },
        { code: 'TASK2.1', title: 'Third', plan: 'Iteration 1', estimate: 0, depends: ['TASK1.1'] },
        { code: 'HOTFIX1', title: 'Fix', plan: null, estimate: 1, depends: [] },
      ],
      requirements: [{ code: 'REQ001' }, { code: 'REQ002' }],
    },
    nextOpen: false,
    nextSelected: new Set(['TASK1.2']),
  };
  const inRequirement = (requirement, code) => ((code === 'TASK1.1' || code === 'TASK1.2' || code === 'HOTFIX1') && requirement.code === 'REQ001') || (code === 'TASK2.1' && requirement.code === 'REQ002');
  const context = {
    state,
    h: fakeH,
    t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`,
    svgIcon: (icon) => ({ icon }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    durationText: (hours) => `${hours}h`,
    findEntry: (requirement, code) => (inRequirement(requirement, code) ? { code } : null),
    // The feature above a task; nothing above a Hotfix entry.
    parentOf: (requirement, entry) => ({ 'TASK1.1': { code: 'FT01', title: 'Feature 1' }, 'TASK1.2': { code: 'FT01', title: 'Feature 1' }, 'TASK2.1': { code: 'FT02', title: 'Feature 2' } })[entry.code] ?? null,
    openNext: (code) => calls.push(code),
    render: () => calls.push('render'),
    copyHandover: (entry) => calls.push(`copy:${entry.code}`),
    startSelected: () => calls.push('start-selected'),
    // An entry of the list states its activity as the tree does; no entry of this tree is in progress.
    entryByCode: () => undefined,
    activityMark: () => null,
  };
  context.statButton = vm.runInNewContext(`(${partOf('function statButton(attributes, name, ...text) {', '}')})`, context);
  context.toggleNext = vm.runInNewContext(`(${partOf('function toggleNext(code, ticked) {', '}')})`, { ...context, main: { querySelector: () => null } });
  context.nextMenu = vm.runInNewContext(`(${partOf('function nextMenu(entries, requirement) {', '}')})`, context);
  const nextControl = vm.runInNewContext(`(${partOf('function nextControl(requirement) {', '}')})`, context);
  const page = { code: 'REQ001' };
  // Closed: the button counts the entries; no list is drawn.
  const [button] = nextControl(page).children;
  assert.equal(button.attrs['data-testid'], 'next-button');
  assert.equal(button.attrs['aria-expanded'], 'false');
  assert.equal(textOf(button), 'nextTitle:4');
  assert.equal(nextControl(page).children.length, 1);
  // The button unfolds the list and folds it back.
  button.attrs.onclick({ stopPropagation: () => calls.push('stop') });
  assert.equal(state.nextOpen, true);
  button.attrs.onclick({ stopPropagation: () => calls.push('stop') });
  assert.equal(state.nextOpen, false);
  calls.length = 0;
  // Open: the list goes down to the features — the tasks of a feature on one line, with how many of them can be started —, in the order of the service; a Hotfix entry stands for itself.
  state.nextOpen = true;
  const [, menu] = nextControl(page).children;
  assert.equal(menu.attrs['data-testid'], 'next-menu');
  const [caption, list, actions] = menu.children;
  assert.equal(textOf(caption), 'nextOrder:');
  const items = list.children;
  assert.deepEqual(
    items.map((item) => [item.attrs['data-code'], item.attrs['data-testid'], textOf(item.children[0])]),
    [
      ['FT01', 'next-item', 'FT01Feature 1'],
      ['FT02', 'next-item', 'FT02Feature 2'],
      ['HOTFIX1', 'next-item', 'HOTFIX1Fix'],
    ],
  );
  // A feature of the page states how many of its tasks can be started, its plan, the estimate of those tasks and what they depend on; a feature of another requirement names that requirement.
  assert.deepEqual(items.map((item) => item.children[1].children.map(textOf)), [['readyTasks:2', 'unscheduled:', 'estimate:2h', 'dependsOn:FT09'], ['REQ002', 'Iteration 1', 'dependsOn:TASK1.1'], ['unscheduled:', 'estimate:1h']]);
  // Under each feature stand its entries that can be started, in the order of the service: a box to tick — ticked for the entries the user chose —, the code, the title and the way to copy the handover; the box and the way do not open the feature.
  const entries = items.map((item) => byTestid(item.children[2], 'next-entry'));
  assert.deepEqual(
    entries.map((group) => group.map((entry) => [entry.attrs['data-code'], textOf(entry.children[1]), textOf(entry.children[2]), entry.children[0].attrs.checked === true, entry.children[0].attrs['aria-label'], textOf(entry.children[3])])),
    [
      [['TASK1.1', 'TASK1.1', 'First', false, 'nextSelect:TASK1.1', 'copyHandover:'], ['TASK1.2', 'TASK1.2', 'Second', true, 'nextSelect:TASK1.2', 'copyHandover:']],
      [['TASK2.1', 'TASK2.1', 'Third', false, 'nextSelect:TASK2.1', 'copyHandover:']],
      [['HOTFIX1', 'HOTFIX1', 'Fix', false, 'nextSelect:HOTFIX1', 'copyHandover:']],
    ],
  );
  const [first] = entries[0];
  first.children[0].attrs.onclick({ stopPropagation: () => calls.push('stop-box') });
  first.children[3].attrs.onclick({ stopPropagation: () => calls.push('stop-copy') });
  assert.deepEqual(calls.splice(-3), ['stop-box', 'stop-copy', 'copy:TASK1.1']);
  // Ticking a box keeps the entry among the ones to start; unting takes it out; the list itself is drawn again on its own.
  context.toggleNext('TASK1.1', true);
  context.toggleNext('TASK1.2', false);
  assert.deepEqual([...state.nextSelected], ['TASK1.1']);
  // The button at the end of the list starts the ticked entries together and counts them; with nothing ticked it is disabled.
  const [start] = actions.children;
  assert.deepEqual([start.attrs['data-testid'], start.attrs.disabled, textOf(start)], ['start-selected', false, 'startSelected:1']);
  start.attrs.onclick({ stopPropagation: () => calls.push('stop') });
  assert.deepEqual(calls.splice(0), ['stop', 'start-selected']);
  state.nextSelected.clear();
  const [, , none] = context.nextMenu(state.tree.next, page).children;
  assert.deepEqual([byTestid(none, 'start-selected')[0].attrs.disabled, textOf(none)], [true, 'startSelected:']);
  // A click on a feature closes the list and opens the page of the feature.
  items[1].children[0].attrs.onclick();
  assert.deepEqual(calls.splice(0), ['FT02']);
  assert.equal(state.nextOpen, false);
  // When nothing can be started the list says so.
  const empty = context.nextMenu([], page);
  assert.equal(textOf(empty), 'nextEmpty:');
});

test('页面：a picture and its text stand on one line — the title of a document, the name of the auto-scroll switch — each part a row that centres them', () => {
  // A picture set inline sits on the baseline of the text beside it and stands higher than the text: the parts that hold a picture and a text centre them instead.
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  // The rules are read as they are written: a part is a row that centres what it holds.
  assert.ok(style.includes('.doc-title .code,\n.doc-title .doc-name {\n  display: inline-flex;\n  align-items: center;'), 'the code and the name of a document title do not centre their picture and their text');
  assert.ok(style.includes('.switch-label {\n  display: inline-flex;\n  align-items: center;'), 'the name of the switch does not centre its picture and its text');
});

test('页面：the three tools of the head of a document — to open it with the system application, to copy its path and to close it — keep their words while the document is wide enough and show their icon alone when it is narrow; each names itself to the page. The title keeps the name of the file while it has room for it, leaves it out when it has not, and cuts it off with an ellipsis in between', () => {
  // Each tool is a button with its icon and its words; the words are the name and the tip of the button as well, so that the button is named when only its icon is shown.
  const icons = { external: 'the icon of opening', copy: 'the icon of copying', close: 'the icon of closing' };
  const docTool = vm.runInNewContext(`(${partOf('function docTool(testid, icon, key, onclick) {', '}')})`, { t: (key) => `words of ${key}`, h: fakeH, svgIcon: (icon) => ({ tag: 'svg', attrs: {}, children: [icon] }), ICONS: icons });
  const drawn = (testid, icon, key) => {
    const { tag, attrs, children } = docTool(testid, icon, key, () => {});
    return JSON.parse(JSON.stringify([tag, attrs, children.map((child) => (typeof child === 'string' ? child : [child.tag, child.attrs.class, textOf(child)]))]));
  };
  assert.deepEqual(drawn('close-doc', 'close', 'closeDoc'), ['button', { type: 'button', class: 'link', 'data-testid': 'close-doc', title: 'words of closeDoc', 'aria-label': 'words of closeDoc' }, [['svg', null, 'the icon of closing'], ['span', 'doc-tool-text', 'words of closeDoc']]]);
  // The head of the document holds the three of them, each doing what it names.
  assert.match(partOf('function documentPane() {', '}'), /class: 'doc-tools' \},\s*docTool\('open-with-system', 'external', 'openWithSystem', \(\) => openPath\(doc\.path\)\),\s*docTool\('copy-path', 'copy', 'copyPath', \(\) => copyPath\(doc\.path\)\),\s*docTool\('close-doc', 'close', 'closeDoc', \(event\) => \(isEcho\(event\) \? undefined : backToPlan\(\)\)\),/);
  // Whether the words are shown is decided by the width of the document, not by the width of the window alone — the tree at the left takes the width the user gave it. The document is a container; narrow, it leaves the words out. The pane of the requirements of a plan is a pane of the same class and is left out.
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  assert.ok(style.includes('.doc-pane:not(.plan-requirements) {\n  container: document / inline-size;\n}'), 'the document is not a container of its own width');
  const narrow = /@container document \(max-width: (\d+)px\) \{\n  \.doc-tools \.doc-tool-text \{\n    display: none;\n  \}\n\}/.exec(style);
  assert.ok(narrow, 'the words of the tools are not left out when the document is narrow');
  // A window of 1280 pixels leaves the document 710 pixels — the tree takes 300, the divider 6 and the outline 264 —; there the words are shown, as they were before.
  assert.ok(Number(narrow[1]) < 1280 - 300 - 6 - 264, `the words are left out at ${narrow[1]} pixels, where a window of 1280 pixels still shows them`);
  // A document as narrow as 320 pixels keeps less room at the sides of its head and between the title and the tools, so that the code of the entry still fits beside the three icons.
  assert.ok(style.includes('@container document (max-width: 320px) {\n  .doc-head {\n    gap: 8px;\n    padding: 0 12px;\n  }\n}'), 'the head of a very narrow document does not keep less room at its sides');
  // The title is a container of the room its tools leave: when that room is too narrow for the name of the file beside the code of the entry, the name is left out — whole, never as a sliver of its picture. A window of 1280 pixels leaves the title 150 pixels in either language, and the name is shown there.
  assert.ok(style.includes('.doc-pane:not(.plan-requirements) .doc-title {\n  flex: 1 1 0;\n  overflow: hidden;\n  container: title / inline-size;\n}'), 'the title of a document is not a container of the room its tools leave');
  const cramped = /@container title \(max-width: (\d+)px\) \{\n  \.doc-title \.doc-name \{\n    display: none;\n  \}\n\}/.exec(style);
  assert.ok(cramped, 'the name of the file is not left out when the title is narrow');
  assert.ok(Number(cramped[1]) < 150, `the name of the file is left out at ${cramped[1]} pixels, where a window of 1280 pixels still shows it`);
  // The name of the file is cut off with an ellipsis when it does not fit: its words stand in a part of their own, for the row that centres the picture and the words does not cut its own text off with an ellipsis.
  assert.match(partOf('function documentPane() {', '}'), /h\('span', \{ class: 'doc-name' \}, svgIcon\(ICONS\.file\), h\('span', \{ class: 'doc-name-text' \}, doc\.path\.split\('\/'\)\.pop\(\)\)\)/);
  assert.ok(style.includes('.doc-name-text {\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}'), 'the name of the file is not cut off with an ellipsis');
});

test('页面：the list of what can be started closes on a click anywhere else and on Escape, and hangs below its button without a style written into the page', () => {
  assert.match(source, /main\.addEventListener\('click'[\s\S]{0,200}state\.nextOpen && !event\.target\.closest\?\.\('\.next-wrap'\)[\s\S]{0,200}state\.nextOpen = false;/);
  assert.match(source, /document\.addEventListener\('keydown'[\s\S]{0,120}event\.key === 'Escape' && \(state\.nextOpen \|\| state\.filterOpen \|\| state\.rowMenu !== null \|\| state\.foldOpen \|\| state\.exportOpen\)[\s\S]{0,300}state\.nextOpen = false;[\s\S]{0,200}state\.rowMenu = null;/);
  // The list of the statuses to show closes the same way: on a click anywhere but on it, and on Escape.
  assert.match(source, /main\.addEventListener\('click'[\s\S]{0,600}\(state\.filterOpen \|\| state\.foldOpen \|\| state\.exportOpen\) && !event\.target\.closest\?\.\('\.filter-wrap'\)[\s\S]{0,200}state\.filterOpen = false;/);
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  for (const [selector, property] of [
    ['.next-wrap', 'position: relative'],
    ['.next-menu', 'position: absolute'],
    ['.next-menu', 'top: calc(100% + 6px)'],
    ['.filter-wrap', 'position: relative'],
  ]) {
    const rule = new RegExp(`${selector.replaceAll('.', '\\.')} \\{[^}]*${property.replaceAll(/[()+*]/g, '\\$&')};`).exec(style);
    assert.ok(rule, `${selector} does not state ${property}`);
  }
});

test('页面：a node of the tree carries the mark of an entry that can be started at its right end, beside the number of its files', () => {
  const context = {
    state: { doc: null, filesOpen: new Set() },
    h: fakeH,
    t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`,
    svgIcon: (icon) => ({ icon }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    isFolded: () => false,
    foldButton: () => null,
    statusIcon: () => ({ tag: 'svg', attrs: {}, children: [] }),
    showDocument: () => {},
    readyMark: (entry) => ({ tag: 'span', attrs: { 'data-testid': 'ready-mark', 'data-code': entry.code }, children: [] }),
    linkedFiles: vm.runInNewContext(`${source.match(/^const linkedFiles = .*$/m)[0]}\nlinkedFiles`, {}),
    fileNodes: () => null,
    toggleIn: () => {},
    render: () => {},
  };
  const treeNode = vm.runInNewContext(`(${partOf('function treeNode(entry, level, children = [], { expandable = children.length > 0, opened = false } = {}) {', '}')})`, context);
  const endOf = (entry) => treeNode(entry, 'task').children[0].children.at(-1);
  const holds = (entry) => JSON.parse(JSON.stringify(endOf(entry).children.map((child) => child.attrs['data-testid'])));
  // An entry that can be started and has files: the mark and the number of the files stand together in one group.
  assert.equal(endOf({ code: 'TASK1.1', ready: true, path: 'a.md', files: [{ path: 'a.md' }, { path: 'b.png' }] }).attrs.class, 'node-end');
  assert.deepEqual(holds({ code: 'TASK1.1', ready: true, path: 'a.md', files: [{ path: 'a.md' }, { path: 'b.png' }] }), ['ready-mark', 'file-count']);
  // An entry that cannot be started shows its files alone; one with no file beside its document has no group at its end.
  assert.deepEqual(holds({ code: 'TASK1.2', ready: false, path: 'a.md', files: [{ path: 'b.png' }] }), ['file-count']);
  assert.equal(endOf({ code: 'TASK1.3', ready: false, path: 'a.md', files: [{ path: 'a.md' }] }).attrs.class, 'visually-hidden');
});

test('页面：the files linked to an entry are child nodes of its node in the tree — the document of the entry itself is left out, and a click shows the file at the right', () => {
  const calls = [];
  const state = { doc: null, filesOpen: new Set(['TASK1.1']) };
  const context = {
    state,
    h: fakeH,
    t: (key, args) => (key === 'fileTypes' ? { doc: '文档', image: '图片', evidence: '证据' } : `${key}:${Object.values(args ?? {}).join(',')}`),
    svgIcon: (icon) => ({ icon }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    isFolded: () => false,
    foldButton: () => null,
    statusIcon: () => ({ tag: 'svg', attrs: {}, children: [] }),
    showDocument: () => {},
    readyMark: () => null,
    toggleIn: () => {},
    render: () => {},
    scrollMode: 'auto',
    openFile: (path) => calls.push(path),
  };
  context.linkedFiles = vm.runInNewContext(`${source.match(/^const linkedFiles = .*$/m)[0]}\nlinkedFiles`, context);
  context.fileNodes = vm.runInNewContext(`(${partOf('function fileNodes(files) {', '}')})`, context);
  const treeNode = vm.runInNewContext(`(${partOf('function treeNode(entry, level, children = [], { expandable = children.length > 0, opened = false } = {}) {', '}')})`, context);
  const own = '.asdm/workspace/backlogs/REQ001/REQ001-FT01-login.md';
  const shot = '.asdm/workspace/backlogs/REQ001/artifacts/FT01/TASK1.1/TASK1.1-shot.png';
  const log = '.asdm/workspace/backlogs/REQ001/artifacts/FT01/TASK1.1/TASK1.1-tests.log';
  const entry = { code: 'TASK1.1', path: own, files: [{ path: own, type: 'doc' }, { path: shot, type: 'image' }, { path: log, type: 'evidence' }] };
  // The document of the entry itself is not one of the files beside it: the number is that of the other files.
  const [line, nodes] = treeNode(entry, 'task').children;
  assert.equal(textOf(line.children.at(-1).children[0]), '2');
  // The files are child nodes like those of the entries, each with the icon of a file or an image and the word of its type before its name.
  assert.equal(nodes.attrs['data-testid'], 'file-nodes');
  assert.equal(nodes.attrs.class, 'children file-nodes');
  assert.deepEqual(
    nodes.children.map((node) => [node.attrs['data-testid'], node.attrs['data-path'], textOf(node.children[0])]),
    [
      ['file-node', shot, '图片TASK1.1-shot.png'],
      ['file-node', log, '证据TASK1.1-tests.log'],
    ],
  );
  assert.deepEqual(nodes.children[0].children[0].children.map((child) => (child.attrs === undefined ? `icon:${child.icon}` : child.attrs.class)), ['fold-space', 'icon:image', 'file-type', 'node-title']);
  // A click on a file shows it at the right, in the place of the document; the click does not reach the node of the entry.
  let stopped = false;
  nodes.children[0].children[0].attrs.onclick({ stopPropagation: () => (stopped = true) });
  assert.deepEqual(calls, [shot]);
  assert.equal(stopped, true);
  // The file shown at the right is the current node.
  state.doc = { path: log, code: null };
  assert.match(treeNode(entry, 'task').children[1].children[1].attrs.class, /is-current/);
  assert.doesNotMatch(treeNode(entry, 'task').children[1].children[0].attrs.class, /is-current/);
  // An entry whose files are not asked for shows none; an entry with no file beside its document shows no number.
  state.filesOpen.clear();
  assert.equal(treeNode(entry, 'task').children.length, 1);
  assert.equal(treeNode({ code: 'TASK1.2', path: own, files: [{ path: own, type: 'doc' }] }, 'task').children[0].children.at(-1).attrs.class, 'visually-hidden');
});

test('页面：the document of an entry opens when its node is clicked while one of its files is shown beside the tree', () => {
  const written = [];
  const shown = [];
  const window = { location: { pathname: '/requirements/REQ001/FT01', search: '?doc=artifacts%2FT01%2Fa.png' }, history: { pushState: (_, __, address) => written.push(address) } };
  const navigate = vm.runInNewContext(`(${partOf('function navigate(route, line = undefined) {', '}')})`, { window, showRoute: (line) => shown.push(line ?? null) });
  // The parameter of the address names a file: going to the page of the entry shows the page anew, with the document of the entry.
  navigate('/requirements/REQ001/FT01');
  assert.deepEqual([written, shown], [['/requirements/REQ001/FT01'], [null]]);
  // On the page of the entry already, without a file named, nothing happens.
  window.location.search = '';
  navigate('/requirements/REQ001/FT01', 12);
  assert.deepEqual([written, shown], [['/requirements/REQ001/FT01'], [null]]);
  // Another line of the same page is gone to.
  window.location.search = '?doc=x';
  navigate('/requirements/REQ001/FT01', 12);
  assert.equal(shown.at(-1), 12);
});

test('页面：a text shows every line with its number, and says so above its lines when it was cut off', () => {
  const textBody = vm.runInNewContext(`(${partOf('function textBody(doc) {', '}')})`, { h: fakeH, t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`, svgIcon: (icon) => ({ icon }), ICONS: { warning: 'warning' } });
  const whole = textBody({ text: 'first\nsecond\n', truncated: false });
  assert.equal(whole.children.length, 1);
  const lines = whole.children[0].children;
  // The empty line at the end is a line as well; an empty line is drawn with a space so that it keeps its height.
  assert.deepEqual(lines.map((line) => [line.children[0].children[0], line.children[1]]), [['1', 'first'], ['2', 'second'], ['3', ' ']]);
  // A line without a number does not exist; the numbers are not read out.
  assert.ok(lines.every((line) => line.children[0].attrs['aria-hidden'] === 'true'));
  // A file that was cut off says how many lines it has and how many are shown.
  const cut = textBody({ text: 'a\nb\n', truncated: true, lines: 2000, total: 2101 });
  assert.equal(textOf(cut.children[0]), 'truncated:2000,2101');
});

test('页面：every line of a text stands on a line of its own — a line is a block, not an inline block that stands beside the next one', () => {
  // The lines are elements one after the other without a line break between them, inside a pre: as inline blocks they find no place to break and all stand on one line, however wide the text is.
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  const rule = /\.text-line \{([^}]*)\}/.exec(style);
  assert.ok(rule, 'the style states no rule for a line of a text');
  assert.match(rule[1], /(^|\n)  display: block;/, 'a line of a text is not a block');
  assert.doesNotMatch(rule[1], /inline-block/, 'a line of a text is an inline block: the lines stand beside each other');
});

test('页面：the address names the file that is shown when it is not the document of the page, and leaves the address alone otherwise', () => {
  const written = [];
  const window = { location: { pathname: '/requirements/REQ001', search: '' }, history: { pushState: (_, __, address) => written.push(['push', address]), replaceState: (_, __, address) => written.push(['replace', address]) } };
  const context = {
    window,
    state: { view: 'detail' },
    selected: () => ({ code: 'REQ001', path: '.asdm/workspace/backlogs/REQ001' }),
    pageEntry: () => null,
    routeOf: (code) => `/requirements/${code}`,
    routeOfEntry: (requirement, code) => `/requirements/${requirement}/${code}`,
    PLAN_ROUTE: '/',
  };
  // The address of the page of a requirement or of an entry is made on its own; the activity page names its filters in its address.
  context.pageAddress = vm.runInNewContext(`(${partOf('function pageAddress() {', '}')})`, context);
  context.activityAddress = () => '/activity?status=running';
  const writeRoute = vm.runInNewContext(`(${partOf('function writeRoute(mode) {', '}')})`, context);
  // A file opened beside the list of the requirement, by a link or from the browser, is named by its path from the directory of the requirement.
  context.state.doc = { path: '.asdm/workspace/backlogs/REQ001/artifacts/FT01/report.pdf' };
  writeRoute('replace');
  assert.deepEqual(written.pop(), ['replace', '/requirements/REQ001?doc=artifacts%2FFT01%2Freport.pdf']);
  // The document of the page's entry is named by the route itself; so is the list of the requirement without a file.
  context.pageEntry = () => ({ code: 'FT01', path: '.asdm/workspace/backlogs/REQ001/REQ001-FT01-x.md' });
  context.state.doc = { path: '.asdm/workspace/backlogs/REQ001/REQ001-FT01-x.md' };
  writeRoute('push');
  assert.deepEqual(written.pop(), ['push', '/requirements/REQ001/FT01']);
  // The activity page is at its own route, with the filters that are not at their default; when the address already names them, nothing is written.
  context.state.view = 'activity';
  writeRoute('replace');
  assert.deepEqual(written.pop(), ['replace', '/activity?status=running']);
  window.location = { pathname: '/activity', search: '?status=running' };
  writeRoute('push');
  assert.deepEqual(written, []);
  // The parameter is read back as the path of the file; one that climbs out of the directory is ignored.
  const docParam = vm.runInNewContext(`(${partOf('function docParam(requirement) {', '}')})`, { window: { location: { search: '?doc=assets%2Fimages%2Fa.svg' } }, URLSearchParams });
  assert.equal(docParam({ path: '.asdm/workspace/backlogs/REQ001' }), '.asdm/workspace/backlogs/REQ001/assets/images/a.svg');
  assert.equal(vm.runInNewContext(`(${partOf('function docParam(requirement) {', '}')})`, { window: { location: { search: '?doc=../x' } }, URLSearchParams })({ path: '.asdm/workspace/backlogs/REQ001' }), null);
});

test('页面：the type and the size of a file are stated as the service states them', () => {
  const context = {};
  const fileTypeOf = vm.runInNewContext(`(${partOf('function fileTypeOf(path) {', '}')})`, context);
  const sizeText = vm.runInNewContext(`(${partOf('function sizeText(size) {', '}')})`, context);
  assert.deepEqual(['REQ001-Plan-a.md', 'artifacts/FT01/test-report-1.md', 'x/TASK1.1-evidence.txt', 'x/run.log', 'x/a.json', 'x/a.csv', 'x/shot.png', 'x/logo.svg', 'x/archive.zip'].map(fileTypeOf), ['doc', 'report', 'evidence', 'evidence', 'evidence', 'evidence', 'image', 'image', 'other']);
  assert.deepEqual([0, 1023, 1024, 300000, 5 * 1024 * 1024].map(sizeText), ['0 B', '1023 B', '1 KB', '293 KB', '5 MB']);
});

// ---- The properties of an entry, the mark of its review, the recorded results of a step and the activity of an entry in progress (feature 4G)

/** The texts of the two languages as the page reads them, for the checks that want the words the page really states. */
const TEXTS = new Map(
  ['zh-CN', 'en-US'].map((code) => [code, JSON.parse(readFileSync(new URL(`../board/locales/${code}.json`, import.meta.url), 'utf8'))]),
);

/** The parts of the page that state a text — `message`, `fill`, `lookup` and `t` — bound to the language `lang`, as the page states them. */
function textsOf(lang) {
  const context = { tables: TEXTS, state: { lang } };
  for (const name of ['lookup', 'fill', 'message']) context[name] = vm.runInNewContext(`(${partOf(`function ${name}(`, '}')})`, context);
  context.t = vm.runInNewContext(`(${statedLine('const t = ')})`, { message: context.message, texts: { tables: TEXTS }, state: { lang } });
  context.wordOf = vm.runInNewContext(`(${partOf('function wordOf(key, code) {', '}')})`, { texts: { tables: TEXTS }, lookup: context.lookup, state: { lang } });
  return context;
}

/** What the functions of the activity, the review and the properties need from the page, with the words of `lang` and no session of the board. */
function pageOf(lang, extra = {}) {
  const texts = textsOf(lang);
  const icons = vm.runInNewContext(`(${stated('const ICONS = ', '};')})`, {});
  return {
    h: fakeH,
    t: texts.t,
    wordOf: texts.wordOf,
    lookup: texts.lookup,
    texts: { tables: TEXTS },
    svgIcon: (shapes) => ({ icon: Object.keys(icons).find((name) => icons[name] === shapes) ?? 'none' }),
    ICONS: icons,
    durationText: (hours) => (hours >= 1 ? `${Math.round(hours * 10) / 10}h` : `${Math.round(hours * 60)}min`),
    hoursText: (hours) => String(Math.round(hours * 10) / 10),
    momentText: (iso) => (iso ? `<${iso}>` : ''),
    HOUR_MS: 60 * 60 * 1000,
    sessionMarks: () => new Map(),
    stageWord: (stage) => `stage:${stage}`,
    statusWord: (status) => status,
    ...extra,
  };
}

/** What a drawn element states for a test id: the element with that test id, and its text. */
const withTestid = (node, testid) => allOf(node).find((element) => element.attrs?.['data-testid'] === testid);

test('页面：the properties of an entry stand above its document — the status, the review with its time and who passed it, the decision, whether the document changed since, the note, the owner, the assignee and the description — with the words of the language of the page and the codes as they are written', () => {
  const properties = {
    code: 'TASK1.1',
    kind: 'task',
    title: '建页',
    path: '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md',
    frontmatter: { code: 'TASK1.1', title: '建页', owner: 'Lei Xu' },
    status: 'doing',
    statusText: '🔶 进行中',
    review: 'confirmed',
    reviewedAt: '2026-12-19T10:00:00.000Z',
    reviewedBy: 'user',
    decision: 'DECISION1',
    changed: false,
    reviewNote: null,
    owner: 'Lei Xu',
    assignee: 'agent',
    summary: '建出登录页。',
    depends: ['TASK1.2', 'FT02'],
    relatesTo: [],
    planned: { start: '2026-12-21', end: '2026-12-23', from: 'entry' },
    environment: { baseline: { repo: 'asdm-skills', ref: 'main' }, branch: 'feat/login', env: { node: '22.13' }, env_min: null, env_checked_on: null, ports: '5173', test_data: 'temporary', external: null, production: 'none' },
    hours: { agent: { estimate: 2, actual: 1.5 }, human: { estimate: 0.5, actual: null } },
    children: { total: 2, done: 1 },
  };
  for (const [lang, words] of [
    ['zh-CN', ['状态', '🔶 进行中', '评审状态', '已确认', '评审通过时间', '<2026-12-19T10:00:00.000Z>', '评审通过者', '用户', '依据的决策', 'DECISION1', '评审通过后被改动', '否', '责任人', 'Lei Xu', '执行方', 'agent', '说明', '建出登录页。', '工时（预估 / 实际）', 'agent 工时预估: 2h实际: 1.5h人工时预估: 30min实际: —', '依赖', 'TASK1.2, FT02', '计划日期', '2026-12-21 – 2026-12-23', '环境信息', 'asdm-skills @ main; feat/login; node 22.13; 5173; 临时目录搭建; 不涉及']],
    ['en-US', ['Status', '🔶 进行中', 'Review', 'Confirmed', 'Review passed on', '<2026-12-19T10:00:00.000Z>', 'Passed by', 'User', 'Rests on decision', 'DECISION1', 'Changed after the review passed', 'no', 'Owner', 'Lei Xu', 'Assignee', 'Agent', 'Description', '建出登录页。', 'Hours (estimate / actual)', 'Agent hoursestimate: 2hactual: 1.5hHuman hoursestimate: 30minactual: —', 'Depends on', 'TASK1.2, FT02', 'Planned', '2026-12-21 – 2026-12-23', 'Environment', 'asdm-skills @ main; feat/login; node 22.13; 5173; Temporary directory; None']],
  ]) {
    const panel = vm.runInNewContext(`(${partOf('function propertiesPanel(properties) {', '}')})`, pageOf(lang))(properties);
    assert.equal(panel.attrs['data-testid'], 'properties');
    assert.equal(panel.attrs['data-code'], 'TASK1.1');
    // Every property is a pair of a name and its value; the order of the names is the order of the panel.
    const pairs = panel.children[1].children;
    const rows = pairs.filter((_, index) => index % 2 === 0).map((name, index) => [textOf(name), textOf(pairs[index * 2 + 1])]);
    assert.deepEqual(rows.map(([name]) => name), words.filter((_, index) => index % 2 === 0), lang);
    assert.deepEqual(rows.map(([, value]) => value), words.filter((_, index) => index % 2 === 1), lang);
    // Below the properties: how many of the entries below this one are completed.
    assert.equal(textOf(panel.children.at(-1)), lang === 'zh-CN' ? '下级条目：已完成 1 / 2' : 'Entries below: 1 of 2 completed');
    // The word of a reviewer the texts have no word for is the code as it is written.
    const other = { ...properties, reviewedBy: 'tool', assignee: 'both', reviewNote: '第二条', environment: { baseline: null, branch: null, env: null, ports: null, test_data: null, external: null, production: 'write' } };
    const rowsOf = (drawn) => { const list = drawn.children[1].children; return list.filter((_, index) => index % 2 === 0).map((name, index) => [textOf(name), textOf(list[index * 2 + 1])]); };
    const noted = rowsOf(vm.runInNewContext(`(${partOf('function propertiesPanel(properties) {', '}')})`, pageOf(lang))(other));
    assert.deepEqual([noted.find(([name]) => name === words[6])?.[1], noted.find(([name]) => name === words[14])?.[1], noted.find(([name]) => name === words[24])?.[1]], ['tool', lang === 'zh-CN' ? '人与 agent' : 'User and agent', lang === 'zh-CN' ? '会改动' : 'Writes']);
    assert.ok(noted.some(([name, value]) => value === '第二条'));
  }
});

test('页面：the properties state the four hours — the estimate and the actual time of an agent and of a person — each when it is known, and nothing of what the document does not state', () => {
  const propertiesPanel = vm.runInNewContext(`(${partOf('function propertiesPanel(properties) {', '}')})`, pageOf('zh-CN'));
  const panel = propertiesPanel({ code: 'TASK1.1', kind: 'task', status: 'todo', review: 'draft', hours: { agent: { estimate: 2, actual: 1.5 }, human: { estimate: 0.5, actual: null } }, depends: [], planned: { start: null, end: null }, environment: {}, children: { total: 0, done: 0 } });
  const [agent, human] = ['hours-agent', 'hours-human'].map((testid) => textOf(withTestid(panel, testid)));
  assert.deepEqual([agent, human], ['agent 工时预估: 2h实际: 1.5h', '人工时预估: 30min实际: —']);
  const names = panel.children[1].children.filter((_, index) => index % 2 === 0).map(textOf);
  // A draft was passed by nobody, rests on no decision and changed after no review; a task with no dependency, period or environment states none of them.
  for (const absent of ['评审通过时间', '评审通过者', '依据的决策', '评审通过后被改动', '评审意见', '依赖', '计划日期', '环境信息']) assert.equal(names.includes(absent), false, absent);
  // The properties that cannot be read say so, and nothing more.
  const failed = propertiesPanel({ code: 'TASK1.1', error: 'HTTP 500' });
  assert.deepEqual([failed.attrs['data-testid'], failed.attrs.class, textOf(failed)], ['properties', 'properties is-failed', '没有完成：HTTP 500']);
});

test('页面：the line of an entry carries the mark of its review — a tick for a confirmed document, a letter for a draft or a pending one — and a warning beside it when the document changed after the review passed', () => {
  const reviewMark = vm.runInNewContext(`(${partOf('function reviewMark(entry) {', '}')})`, pageOf('zh-CN'));
  assert.equal(reviewMark({ code: 'TASK1.1', review: null }), null);
  const confirmed = reviewMark({ code: 'TASK1.1', review: 'confirmed', changed: false });
  assert.deepEqual([confirmed.attrs['data-testid'], confirmed.attrs['data-review'], confirmed.attrs['data-changed'], confirmed.attrs.class, confirmed.attrs.title, confirmed.children[0].icon, confirmed.children.length], ['review-mark', 'confirmed', 'false', 'review-mark is-confirmed', '已确认', 'check', 1]);
  const changed = reviewMark({ code: 'TASK1.1', review: 'confirmed', changed: true });
  assert.deepEqual([changed.attrs.class, changed.attrs['data-changed'], changed.attrs['aria-label'], textOf(changed.children[0]), changed.children[1].children[0].icon], ['review-mark is-confirmed is-changed', 'true', '已确认 — 评审通过后被改动', '', 'warning']);
  for (const [review, letter] of [['draft', '草'], ['pending', '评']]) {
    const mark = reviewMark({ code: 'TASK1.1', review, changed: false });
    assert.deepEqual([mark.attrs.class, mark.attrs['data-review'], textOf(mark), mark.attrs.title], [`review-mark is-${review}`, review, letter, review === 'draft' ? '草稿' : '待评审']);
  }
  const english = vm.runInNewContext(`(${partOf('function reviewMark(entry) {', '}')})`, pageOf('en-US'))({ code: 'TASK1.1', review: 'pending', changed: true });
  assert.deepEqual([textOf(english.children[0]), english.attrs['aria-label']], ['R', 'Pending review — changed after the review passed']);
});

test('页面：the recorded results of a step stand below its line one after the other in the order of their time; the one the tool captured states its assertions, its evidence, its commit and the state of the working tree, and one of any other form is stated as it was written', () => {
  const recordsOf = vm.runInNewContext(`(${partOf('function recordsOf(step) {', '}')})`, { ...pageOf('zh-CN'), passedWord: vm.runInNewContext(`(${partOf('function passedWord(conclusion) {', '}')})`, { texts: { tables: TEXTS }, lookup: textsOf('zh-CN').lookup }) });
  const records = [
    { raw: '2026-12-25 10:30+08:00 · agent · 通过 · 按上面的命令执行，输出 `1`', time: '2026-12-25 10:30+08:00', operator: 'agent', conclusion: '通过', text: '按上面的命令执行，输出 `1`' },
    { raw: '2026-12-25 11:20+08:00 · tool · 通过 · 断言 2/2；证据 TASK1.1-verify.log；提交 0f825b2；工作区 干净', time: '2026-12-25 11:20+08:00', operator: 'tool', conclusion: '通过', text: '断言 2/2；证据 TASK1.1-verify.log；提交 0f825b2；工作区 干净', passed: 2, total: 2, evidence: 'TASK1.1-verify.log', commit: '0f825b2', clean: true },
    { raw: '随手记了一句' },
  ];
  // The results come as the document holds them — in the order in which they were written.
  const list = recordsOf({ code: 'STEP1.1.1', records });
  assert.deepEqual([list.tag, list.attrs['data-testid'], list.attrs['data-records-of'], list.attrs['aria-label']], ['ol', 'records', 'STEP1.1.1', 'STEP1.1.1 的实测记录']);
  assert.deepEqual(list.children.map((item) => [item.attrs['data-testid'], item.attrs['data-operator'], item.attrs.class, textOf(withTestid(item, 'record-captured') ?? { children: [] })]), [
    ['record', 'agent', 'record', ''],
    ['record', 'tool', 'record', '断言 2/2TASK1.1-verify.log0f825b2工作区干净'],
    ['record', 'text', 'record is-raw', ''],
  ]);
  assert.deepEqual(textOf(list.children[1]), ['2026-12-25 11:20+08:00', '工具', '通过', '断言 2/2；证据 TASK1.1-verify.log；提交 0f825b2；工作区 干净', '断言 2/2', 'TASK1.1-verify.log', '0f825b2', '工作区干净'].join(''));
  // A conclusion that is not a pass is told apart by its look; a record in any other form is kept as it was written.
  assert.deepEqual([allOf(list.children[1]).find((element) => element.attrs?.class === 'record-conclusion is-passed') !== undefined, textOf(list.children[2])], [true, '随手记了一句']);
  const failed = recordsOf({ code: 'STEP1.1.1', records: [{ raw: '2026-12-25 09:00+08:00 · user · 未通过 · 还差一步', time: '2026-12-25 09:00+08:00', operator: 'user', conclusion: '未通过', text: '还差一步' }] });
  assert.deepEqual([textOf(failed.children[0]), allOf(failed.children[0]).find((element) => element.attrs?.class === 'record-conclusion is-other') !== undefined], ['2026-12-25 09:00+08:00人未通过还差一步', true]);
  // A dirty working tree is pointed out.
  const dirty = recordsOf({ code: 'STEP1.1.1', records: [{ ...records[1], clean: false, passed: 1 }] });
  assert.ok(allOf(dirty).some((element) => element.attrs?.class === 'record-dirty' && textOf(element) === '工作区有未提交的改动'));
  // A record takes one line however long it is: its whole text is the tip of the line, and a click unfolds it and folds it again.
  const [agent, tool, raw] = list.children;
  assert.deepEqual([agent.attrs.title, tool.attrs.title, raw.attrs.title], records.map((record) => record.raw));
  const opened = { classList: { toggle(name) { this[name] = !(this[name] ?? false); return this[name]; } } };
  agent.attrs.onclick({ currentTarget: opened });
  assert.equal(opened.classList['is-open'], true);
  agent.attrs.onclick({ currentTarget: opened });
  assert.equal(opened.classList['is-open'], false);
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  assert.match(style, /\.record:not\(\.is-open\) > \* \{[^}]*text-overflow: ellipsis;/);
});

test('页面：an entry in progress states how it is being worked on — active with a moving icon, the stage of the session and the time used; working with a still mark, the time used and who works; stale with a warning and the moment of the last activity; an entry with no work session states nothing', () => {
  const mark = (entry, lang = 'zh-CN', marks = new Map()) => vm.runInNewContext(`(${partOf('function activityMark(entry) {', '}')})`, pageOf(lang, { sessionMarks: () => marks }))(entry);
  assert.equal(mark({ code: 'TASK1.1', activity: { activity: 'idle', startedAt: null, lastActivityAt: null, actor: null, running: false } }), null);
  assert.equal(mark({ code: 'TASK1.1' }), null);
  const startedAt = '2026-12-20T01:00:00.000Z';
  // Active by a command: the word of the state and the time used since the session began; no stage, for no session of the board runs.
  const active = mark({ code: 'TASK1.1', activity: { activity: 'active', startedAt, lastActivityAt: startedAt, actor: 'human', running: false } });
  assert.deepEqual([active.attrs['data-testid'], active.attrs['data-activity'], active.attrs.class, textOf(active), active.children[0].children[0].icon, withTestid(active, 'work-timer').attrs['data-started']], ['activity', 'active', 'activity is-active', '活跃', 'activity', startedAt]);
  // Every icon the mark draws is one the page has.
  for (const state of ['active', 'working', 'stale']) assert.equal(typeof allOf(mark({ code: 'TASK1.1', activity: { activity: state, startedAt, lastActivityAt: startedAt, actor: 'human', running: false } })).find((element) => element.attrs?.class === 'activity-icon')?.children[0].icon, 'string', state);
  // Active by a session of the board that executes the entry: the stage of the session is stated as well.
  const running = mark({ code: 'TASK1.1', activity: { activity: 'active', startedAt, lastActivityAt: startedAt, actor: 'agent', running: true } }, 'zh-CN', new Map([['TASK1.1', { locked: true, stage: 'executing', sessionId: 's-1' }]]));
  assert.deepEqual([running.attrs.class, textOf(running), running.attrs['aria-label']], ['activity is-active is-running', '活跃stage:executing', '活跃 — stage:executing']);
  // Working: a still mark, the time used and who works.
  const working = mark({ code: 'TASK1.1', activity: { activity: 'working', startedAt, lastActivityAt: '2026-12-20T01:30:00.000Z', actor: 'human', running: false } });
  assert.deepEqual([working.attrs.class, textOf(working), working.children[0].children[0].icon, withTestid(working, 'work-timer').attrs['data-started'], allOf(working).some((element) => element.attrs?.['data-testid'] === 'last-activity'), allOf(working).find((element) => element.attrs?.class === 'activity-actor')?.attrs['data-actor']], ['activity is-working', '进行中人', 'clock', startedAt, false, 'human']);
  // Stale: a warning with the moment of the last activity, and who works; no timer, for nothing goes on.
  const stale = mark({ code: 'TASK1.1', activity: { activity: 'stale', startedAt, lastActivityAt: '2026-12-20T01:30:00.000Z', actor: 'agent', running: false } });
  assert.deepEqual([stale.attrs.class, textOf(stale), stale.children[0].children[0].icon, withTestid(stale, 'last-activity').attrs['data-at'], withTestid(stale, 'work-timer')], ['activity is-stale', '可能已停止上次活动 <2026-12-20T01:30:00.000Z>agent', 'warning', '2026-12-20T01:30:00.000Z', undefined]);
  const english = mark({ code: 'TASK1.1', activity: { activity: 'stale', startedAt, lastActivityAt: '2026-12-20T01:30:00.000Z', actor: 'human', running: false } }, 'en-US');
  assert.equal(textOf(english), 'Stale?last activity <2026-12-20T01:30:00.000Z>user'.replace('Stale?', TEXTS.get('en-US').activity.stale));
});

test('页面：what the channel tells of the activity of the entries is taken as it comes — the entries it names state their activity, every other entry of the tree is idle — and the tree is drawn again at once', () => {
  const drawn = [];
  const task = { code: 'TASK1.1', activity: { activity: 'idle' } };
  const other = { code: 'TASK1.2', activity: { activity: 'working', startedAt: '2026-12-20T01:00:00.000Z' } };
  const hotfix = { code: 'HOTFIX1', steps: [{ code: 'HOTFIX1.1', activity: { activity: 'active' } }] };
  const state = { tree: { requirements: [{ code: 'REQ001', features: [{ code: 'FT01', tasks: [task, other] }], hotfixes: [hotfix] }] }, scrollMode: 'auto' };
  const applyActivity = vm.runInNewContext(`(${partOf('function applyActivity(entries) {', '}')})`, { state, render: () => drawn.push(Date.now()) });
  applyActivity([{ code: 'TASK1.1', activity: 'active', startedAt: '2026-12-26T10:00:00.000Z', lastActivityAt: '2026-12-26T10:00:00.000Z', actor: 'agent', running: true }]);
  assert.deepEqual(plain([task.activity.activity, other.activity, hotfix.activity.activity, hotfix.steps[0].activity.activity, state.scrollMode, drawn.length]), ['active', { activity: 'idle', lastActivityAt: null, startedAt: null, actor: null, running: false }, 'idle', 'idle', 'keep', 1]);
  // The channel that tells of nothing in progress leaves every entry idle.
  applyActivity([]);
  assert.equal(task.activity.activity, 'idle');
  assert.equal(drawn.length, 2);
  // What the channel carries is read from its data line.
  const dataOf = vm.runInNewContext(`(${partOf('function dataOf(message) {', '}')})`, {});
  assert.deepEqual([dataOf('event: activity\ndata: {"activities":3,"entries":[{"code":"TASK1.1"}]}\n\n'), dataOf('event: change\ndata: not json\n\n'), dataOf('event: ready\n\n')].map(plain), [{ activities: 3, entries: [{ code: 'TASK1.1' }] }, null, null]);
});

test('页面：the handover of a task that is shown as text names two documents — the overview of its feature and the document of the task —, the overview first', () => {
  const text = { textContent: '' };
  const panel = { hidden: true, querySelector: () => text };
  const handover = '请完成条目 TASK1.1「建页」。\n\n所在的文档（先读概览，再读任务文档）：\n- 概览：.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md（相对工作区根目录）——前置条件、执行规则与已知环境坑都在这里，先读它。\n- 任务文档：.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md（相对工作区根目录）。';
  vm.runInNewContext(`(${partOf('function showHandover() {', '}')})`, { handoverPanel: () => panel, state: { handover: { code: 'TASK1.1', text: handover } } })();
  assert.deepEqual([panel.hidden, text.textContent.split('\n').filter((line) => line.startsWith('- '))], [false, ['- 概览：.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md（相对工作区根目录）——前置条件、执行规则与已知环境坑都在这里，先读它。', '- 任务文档：.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md（相对工作区根目录）。']]);
});

test('页面：the styles of the four states of an entry in progress live in the style sheet alone — the active icon moves, the others stand still — and a user who asks for less motion gets a still highlight', () => {
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  assert.match(style, /\.activity\.is-active \.activity-icon > svg\s*\{\s*animation: activity-pulse/);
  for (const still of ['.activity.is-working', '.activity.is-stale']) assert.equal(new RegExp(`${still.replace('.', '\\.')}[^{]*\\{[^}]*animation`).test(style), false, still);
  // The animation is written nowhere but in the style sheet.
  assert.equal(/animation\s*:/.test(source), false, 'the script of the page writes an animation');
  assert.equal(/@keyframes activity-pulse/.test(style), true);
  // Less motion: the icon stands still and the active entry is highlighted instead.
  const reduced = style.slice(style.indexOf('@media (prefers-reduced-motion: reduce) {', style.indexOf('activity-pulse')));
  assert.match(reduced.slice(0, 400), /\.activity\.is-active \.activity-icon > svg\s*\{\s*animation: none;/);
  assert.match(reduced.slice(0, 400), /\.activity\.is-active\s*\{[^}]*background: var\(--doing-soft\)/);
});

test('页面：a date alone is stated as it was written — it names a day and is no moment —; a moment is stated with its date and its time in the language of the page; an empty value states nothing', () => {
  const momentText = (lang) => vm.runInNewContext(`(${partOf('function momentText(iso) {', '}')})`, { state: { lang } });
  // A date alone — the day a person confirmed a document — is not read as midnight of that day.
  for (const lang of ['zh-CN', 'en-US']) {
    assert.equal(momentText(lang)('2026-12-23'), '2026-12-23', lang);
    assert.equal(momentText(lang)(''), '', lang);
    assert.equal(momentText(lang)(undefined), '', lang);
    assert.equal(momentText(lang)(null), '', lang);
    assert.equal(momentText(lang)('not a moment'), 'not a moment', lang);
  }
  // A moment is stated in the language of the page.
  const zh = momentText('zh-CN')('2026-12-23T08:15:00.000Z');
  const en = momentText('en-US')('2026-12-23T08:15:00.000Z');
  assert.equal(typeof zh, 'string');
  assert.equal(zh === en, false);
  assert.equal(new Date('2026-12-23T08:15:00.000Z').toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' }), en);
});

test('页面：a document is shown without its frontmatter — for an entry the panel above states it as properties, for any other document it is metadata —, and the lines it took are told apart, for a line of the file to be found in the text; a first block that is no frontmatter is shown as it was written', () => {
  const shownText = vm.runInNewContext(`(${partOf('function shownText(doc) {', '}')})`, { isFrontmatter: vm.runInNewContext(`(${partOf('function isFrontmatter(lines) {', '}')})`, {}) });
  const file = '---\nschema: 1\nkind: "task"\ncode: "TASK1.1"\n---\n\n# TASK1.1: 建页\n\n正文。\n';
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(shownText({ code: 'TASK1.1', text: file })), { text: '\n# TASK1.1: 建页\n\n正文。\n', offset: 5 });
  // The document of an entry and any other document — evidence, a reference — lose their frontmatter alike; its lines may name a list or continue a field indented.
  const evidence = '---\nschema: 1\nkind: "document"\ncode: "TASK1.1"\ntitle: "记录"\ntype: "record"\ndate: "2026-12-26"\n---\n# 记录\n';
  assert.deepEqual(plain(shownText({ path: 'x.md', code: null, text: evidence })), { text: '# 记录\n', offset: 8 });
  assert.deepEqual(plain(shownText({ text: '---\ndepends_on:\n  - "FT01"\n  - "FT02"\nowner: "Lei Xu"\n---\n正文\n' })), { text: '正文\n', offset: 6 });
  // A document without a frontmatter, one whose block is not closed, and one whose first block holds prose or names no field are shown as they are.
  assert.deepEqual(plain(shownText({ code: 'TASK1.1', text: '# 标题\n' })), { text: '# 标题\n', offset: 0 });
  assert.deepEqual(plain(shownText({ code: 'TASK1.1', text: '---\nschema: 1\n# 没有闭合\n' })), { text: '---\nschema: 1\n# 没有闭合\n', offset: 0 });
  const rules = '---\n第一段是用两条横线围起来的说明，不是 frontmatter。\n---\n# 标题\n';
  assert.deepEqual(plain(shownText({ text: rules })), { text: rules, offset: 0 });
  assert.deepEqual(plain(shownText({ text: '---\n- 只是一个列表\n---\n# 标题\n' })), { text: '---\n- 只是一个列表\n---\n# 标题\n', offset: 0 });
  assert.deepEqual(plain(shownText({ code: 'TASK1.1' })), { text: '', offset: 0 });
  // The pane renders the text without the frontmatter and keeps the number of lines it took.
  const doc = { path: 'a.md', kind: 'markdown', text: file, code: 'TASK1.1' };
  let rendered = null;
  const pane = vm.runInNewContext(`(${partOf('function documentPane() {', '}')})`, { state: { doc, properties: new Map() }, stepRecords: () => null, shownText, renderMarkdown: (text) => (rendered = text, { tag: 'div', attrs: {}, children: [] }), emptyNote: () => null, levelIcon: () => 'task', svgIcon: (icon) => ({ icon }), ICONS: new Proxy({}, { get: (_, name) => name }), t: (key) => key, isEcho: () => false, backToList: () => {}, openPath: () => {}, copyPath: () => {}, docTool: (testid, icon, key) => ({ tag: 'button', attrs: { 'data-testid': testid }, children: [key] }), h: fakeH })();
  assert.equal(pane.children.length, 2);
  assert.equal(rendered.startsWith('---'), false);
  assert.equal(doc.offset, 5);
});

test('页面：a request that names an entry by its code names the requirement the page shows as well — the codes of the entries repeat from one requirement to the next —, in the handover, in the properties and in an action', async () => {
  const naming = (selected) => vm.runInNewContext(`(() => { const entryQuery = ${statedLine('const entryQuery = ')};\nconst entryScope = ${statedLine('const entryScope = ')};\nreturn { entryQuery, entryScope }; })()`, { state: { selected }, encodeURIComponent });
  // The page shows a requirement: its code goes along; on the page of the plans, which shows none, the code alone goes.
  assert.equal(naming('REQ000').entryQuery('FT03'), 'code=FT03&req=REQ000');
  assert.deepEqual(plain(naming('REQ000').entryScope()), { req: 'REQ000' });
  assert.equal(naming(null).entryQuery('FT03'), 'code=FT03');
  assert.deepEqual(plain(naming(null).entryScope()), {});
  // The handover, the properties and an action are asked with it.
  const calls = [];
  const context = { state: { selected: 'REQ003', properties: new Map() }, api: async (path, options) => (calls.push([path, options?.body]), { text: 'HANDOVER', frontmatter: {} }), toast: () => {}, t: (key) => key, showHandover: () => {}, navigator: { clipboard: { writeText: async () => {} } } };
  context.entryQuery = vm.runInNewContext(`(${statedLine('const entryQuery = ')})`, context);
  context.entryScope = vm.runInNewContext(`(${statedLine('const entryScope = ')})`, context);
  await vm.runInNewContext(`(${partOf('async function copyHandover(entry) {', '}')})`, context)({ code: 'FT03' });
  await vm.runInNewContext(`(${partOf('async function loadProperties(code) {', '}')})`, context)('FT03');
  const [write] = vm.runInNewContext(`(${statedLine('const triggerAction = ')})`, { ...context, perform: (task) => [task], NAMED: vm.runInNewContext(`(${statedLine('const NAMED = ')})`, {}), actionName: vm.runInNewContext(`(${statedLine('const actionName = ')})`, context) })('complete', { code: 'FT03' });
  await write();
  assert.deepEqual(plain(calls), [['/handover?code=FT03&req=REQ003', null], ['/properties?code=FT03&req=REQ003', null], ['/actions', { action: 'complete', code: 'FT03', req: 'REQ003' }]]);
});

test('页面：a document whose text is still on its way takes the room of its predecessor, so that the page does not jump to its top and the bar of the requirement stays where it is', () => {
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  assert.match(style, /\.doc-pane\.is-loading\s*\{\s*min-height: var\(--doc-room, 0px\);?\s*\}/);
  // The room is measured before the view is drawn again and stated to the page as a custom property; while the text is on its way the page stands where it stood.
  assert.match(source, /state\.docRoom = reading \? Math\.round\(main\.querySelector\('\[data-testid=doc-pane\]'\)\?\.getBoundingClientRect\(\)\.height \?\? 0\) : 0;\n(?:  .*\n)*?  if \(state\.docRoom > 0\) main\.style\.setProperty\('--doc-room'/);
  assert.match(source, /if \(state\.doc\.text === undefined && state\.docRoom > 0\) scrollProgrammatically\(\(\) => \{\n      main\.scrollTop = state\.doc\.scrollTop \?\? main\.scrollTop;/);
  // The pane of a document that is being read carries the class only when a predecessor left a room to keep.
  const shownText = vm.runInNewContext(`(${partOf('function shownText(doc) {', '}')})`, {});
  const paneOf = (doc, docRoom) => {
    let rendered = null;
    const pane = vm.runInNewContext(`(${partOf('function documentPane() {', '}')})`, { state: { doc, docRoom, properties: new Map() }, stepRecords: () => null, shownText, renderMarkdown: (text) => (rendered = text, { tag: 'div', attrs: {}, children: [] }), emptyNote: () => null, levelIcon: () => 'task', svgIcon: (icon) => ({ icon }), ICONS: new Proxy({}, { get: (_, name) => name }), t: (key) => key, isEcho: () => false, backToList: () => {}, openPath: () => {}, copyPath: () => {}, docTool: (testid, icon, key) => ({ tag: 'button', attrs: { 'data-testid': testid }, children: [key] }), h: fakeH })();
    return { cls: pane.attrs.class, rendered };
  };
  assert.equal(paneOf({ path: 'a.md', kind: 'markdown', code: 'TASK1.1' }, 2400).cls, 'doc-pane is-loading');
  assert.equal(paneOf({ path: 'a.md', kind: 'markdown', code: 'TASK1.1' }, 0).cls, 'doc-pane');
  assert.equal(paneOf({ path: 'a.md', kind: 'markdown', code: 'TASK1.1', text: '# 标题\n' }, 2400).cls, 'doc-pane');
});

test('页面：the bar of the requirement that is shown is drawn shown when the page is drawn again — it does not slide in anew on every click —, and it forgets that state once the page shows no bar', () => {
  // Before the view is drawn again the state of the bar is kept, and the bar is drawn with it.
  assert.match(source, /state\.compactShown = main\.querySelector\('\[data-testid=compact-head\]'\)\?\.classList\.contains\('is-shown'\) \?\? state\.compactShown;/);
  assert.match(source, /class: `compact-head\$\{state\.compactShown \? ' is-shown' : ''\}`/);
  // The page without a bar — the plan page — forgets the state.
  const state = { compactShown: true };
  const main = { querySelector: () => null, style: { setProperty() {}, removeProperty() {} } };
  vm.runInNewContext(`(${partOf('function updateCompactHead() {', '}')})`, { main, state, barHeight: () => 0 })();
  assert.equal(state.compactShown, false);
  // On the page of a requirement the state follows the scroll.
  main.querySelector = (selector) => (selector === '[data-testid=compact-head]' ? { classList: { toggle() {} }, getBoundingClientRect: () => ({ top: 0 }) } : null);
  vm.runInNewContext(`(${partOf('function updateCompactHead() {', '}')})`, { main, state, barHeight: () => 44 })();
  assert.equal(state.compactShown, true);
});

test('页面：the list of a requirement never grows wider than the page — a line wraps what follows its title, and the statistics shrink and wrap among themselves —, and the page alone scrolls: the hidden way to a document is placed in its row', () => {
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  // A line of the list wraps instead of overflowing: no scrollbar across the list, whatever the entry states.
  assert.match(style, /^\.row-main \{\n(?:  [^\n]*\n)*?  flex-wrap: wrap;/m);
  assert.match(style, /\.item-row \.row-stats \{[^}]*flex: 0 1 auto;[^}]*min-width: 0;[^}]*flex-wrap: wrap;/);
  // The button that opens the document of a row for the keyboard is placed absolutely: it lies in its row, so that it is scrolled and clipped with the list, and does not stretch the page beyond its viewport.
  assert.match(style, /^\.item-row \{\n  position: relative;/m);
});

test('页面：the recorded results of a step stand above the document of the entry that holds the step once it is opened for the step — a step without results, an entry that is no step and a code the requirement does not hold state none', () => {
  const page = pageOf('zh-CN');
  const records = [{ raw: '2026-12-26 18:33+08:00 · agent · 通过 · 按验证动作依次得到 0、1、0' }];
  const step = { code: 'STEP1.1.1', status: 'todo', path: '.asdm/REQ001/FT01/TASK1.1-build-page.md', line: 19, records };
  const requirement = { code: 'REQ001', features: [{ code: 'FT01', tasks: [{ code: 'TASK1.1', steps: [step] }] }], hotfixes: [] };
  // Above the document opened for the step, the results of the step are stated; a step without results, an entry that is no step, and a code the requirement does not hold state none.
  const context = { ...page, state: {}, selected: () => requirement, recordsOf: (entry) => ({ tag: 'ol', attrs: { 'data-records-of': entry.code }, children: [] }) };
  Object.assign(context, vm.runInNewContext(`(() => { ${partOf('function holdersOf(requirement) {', '}')}\n${partOf('function stepOf(requirement, code) {', '}')}\n${partOf('function stepAtLine(requirement, code, line) {', '}')}\nreturn { stepOf, stepAtLine, holdersOf }; })()`, {}));
  const stepRecords = vm.runInNewContext(`(${partOf('function stepRecords(code) {', '}')})`, context);
  const section = stepRecords('STEP1.1.1');
  assert.deepEqual([section.tag, section.attrs['data-testid'], section.children[0].tag, textOf(section.children[0]), section.children[1].attrs['data-records-of']], ['section', 'step-records', 'h3', 'STEP1.1.1 的实测记录', 'STEP1.1.1']);
  // Opened from the list of the requirement, the document of the task is opened at the line of the step: the results of the step at that line are stated.
  const atLine = vm.runInNewContext(`(${partOf('function stepRecords(code) {', '}')})`, { ...context, state: { doc: { line: 19 } } });
  assert.equal(atLine('TASK1.1')?.attrs['data-testid'], 'step-records');
  assert.equal(vm.runInNewContext(`(${partOf('function stepRecords(code) {', '}')})`, { ...context, state: { doc: { line: 1 } } })('TASK1.1'), null);
  assert.equal(stepRecords('TASK1.1'), null);
  assert.equal(stepRecords('STEP9.9.9'), null);
  assert.equal(vm.runInNewContext(`(${partOf('function stepRecords(code) {', '}')})`, { ...context, selected: () => ({ ...requirement, features: [{ code: 'FT01', tasks: [{ code: 'TASK1.1', steps: [{ code: 'STEP1.1.1', records: [] }] }] }] }) })('STEP1.1.1'), null);
});

test('页面：the menu of a row offers the ways to pause, to block, to cancel and to choose a sub-status — to a step and to a requirement as to every entry; the status of a step is drawn like the status of every entry', () => {
  assert.match(source, /function statusMenuItems\(entry\)/);
  assert.match(source, /return rowMenu\(entry, \[\.\.\.items, \.\.\.statusMenuItems\(entry\)\]\);/);
  assert.match(source, /rowMenu\(requirement, \[\.\.\.statusMenuItems\(requirement\), /);
  assert.match(source, /'data-testid': 'substatus-option'/);
  // No entry is left out of the status actions: neither a step nor a requirement.
  const actions = partOf('function actionsOf(entry, level) {', '}');
  assert.doesNotMatch(actions, /level === 'req'\) return \[\]/);
  assert.doesNotMatch(actions, /level === 'step'\) return parts/);
  // The status of a step is the status of every entry: its ring and its word, not a box.
  const step = partOf('function stepState(step) {', '}');
  assert.match(step, /statusIcon\(step\.status/);
  assert.doesNotMatch(step, /ICONS\.box/);
});

test('页面：the open menu of a row is placed by its button in the window — below it, flush with its right end and kept inside the window; above it when the room below is short (Plan decision 100)', () => {
  const place = vm.runInNewContext(`(${partOf('function rowMenuPlace(button, size, { margin = 8, gap = 6, least = 120 } = {}) {', '}')})`, { window: { innerWidth: 1080, innerHeight: 420 } });
  // The values come from another context: they are compared as plain data.
  const plain = (button, size) => JSON.parse(JSON.stringify(place(button, size)));
  // Room below the button: the menu hangs under it, its right end at the right end of the button, as high as the room there is.
  assert.deepEqual(plain({ top: 100, bottom: 126, right: 800 }, { width: 260, height: 300 }), { left: 540, maxHeight: 280, upwards: false, top: 132, bottom: null });
  // A short room below and a larger one above: the menu hangs above the button.
  assert.deepEqual(plain({ top: 300, bottom: 326, right: 800 }, { width: 260, height: 300 }), { left: 540, maxHeight: 286, upwards: true, top: null, bottom: 126 });
  // A button near the left edge keeps the menu inside the window.
  assert.equal(place({ top: 100, bottom: 126, right: 200 }, { width: 260, height: 100 }).left, 8);
  // The place is taken after every drawing, while the page or a list in it scrolls, and when the window changes size.
  assert.match(partOf("function render({ route = 'replace' } = {}) {", '}'), /draw\(\);\s*\/\/ The statistics[^\n]*\n\s*animateChangedStats\(statsBefore\);\s*\/\/ The menu of a row stands[^\n]*\n\s*placeRowMenu\(\);/);
  assert.match(source, /main\.addEventListener\('scroll', placeRowMenu, \{ capture: true, passive: true \}\);\s*window\.addEventListener\('resize', placeRowMenu\);/);
  assert.match(partOf('function placeRowMenu() {', '}'), /position: 'fixed'/);
});

test('页面：the entries picked are a table of nine columns — the words the rows show and plain numbers —, written with tabs and as HTML by the copy shortcut (Plan decision 102)', () => {
  const context = vm.createContext({
    state: { picked: new Set(['TASK1.1', 'FT01', 'STEP1.1.1']), tree: { requirements: [{ code: 'REQ001', features: [{ code: 'FT01', title: '登录页', status: 'doing', review: 'confirmed', changed: true, tasks: [{ code: 'TASK1.1', title: '建页', status: 'todo', review: 'draft', worked: 12.5, startedAt: '2026-12-01T00:00:00.000Z', usage: { turns: 2, inputTokens: 1000, outputTokens: 40 }, steps: [{ code: 'STEP1.1.1', title: '准备', status: 'done' }] }, { code: 'TASK1.2', title: '另一页', status: 'todo' }] }] }] } },
    t: (key) => (key === 'words' ? { doing: '进行中', todo: '待开始', done: '已完成' } : ({ 'types.ft': '特性', 'types.task': '任务', 'types.step': '步骤', 'reviewStates.confirmed': '已确认', 'reviewStates.draft': '草稿', changedAfterReview: '评审通过后被改动' }[key] ?? key)),
    drawnCodes: () => ['FT01', 'TASK1.1', 'STEP1.1.1'],
  });
  const load = (start) => vm.runInNewContext(`(${partOf(start, '}')})`, context);
  for (const start of ['function entriesOfPage() {', 'function reviewWordOf(entry) {', 'function numbersOf(entry, level) {', 'function pickedTable() {', 'function statusWordOf(entry) {', 'function daysText(since, { now = Date.now() } = {}) {']) context[start.split(' ')[1].split('(')[0]] = load(start);
  // The declarations on one line are cut out of the page as text.
  const lineOf = (start) => source.slice(source.indexOf(start), source.indexOf('\n', source.indexOf(start)));
  context.PICKED_COLUMNS = vm.runInNewContext(`(${lineOf('const PICKED_COLUMNS = ').replace(/^const PICKED_COLUMNS = /, '').replace(/;$/, '')})`, context);
  context.FILLED_CELLS = vm.runInNewContext(`(${lineOf('const FILLED_CELLS = ').replace(/^const FILLED_CELLS = /, '').replace(/;$/, '')})`, context);
  context.doneOf = (entries) => entries.filter((entry) => entry.status === 'done').length;
  context.liveOf = (entries) => (entries ?? []).filter((entry) => entry.status !== 'cancelled').length;
  context.hoursText = (hours) => String(Math.round(hours * 10) / 10);
  context.DAY_MS = 24 * 60 * 60 * 1000;
  const table = JSON.parse(JSON.stringify(context.pickedTable()));
  // The rows in the order of the page; the status with its sub-status word, the review with its note, the tasks of a feature, the hours, the tokens and the duration as plain numbers.
  assert.deepEqual(table.columns, ['pickedColumns.type', 'pickedColumns.code', 'pickedColumns.title', 'pickedColumns.status', 'pickedColumns.review', 'pickedColumns.tasks', 'pickedColumns.hours', 'pickedColumns.tokens', 'pickedColumns.duration']);
  // A cell that states nothing is filled: the numbers as 0, the progress of tasks as 0/0, the review of a step as a dash — no cell is left empty (Plan decision 113).
  assert.deepEqual(table.rows.map((row) => [row[1], row[3], row[4], row[5], row[6], row[7]]), [
    ['FT01', '进行中', '已确认 (评审通过后被改动)', '0/2', '0', '0'],
    ['TASK1.1', '待开始', '草稿', '0/0', '12.5', '1040'],
    ['STEP1.1.1', '已完成', '—', '0/0', '0', '0'],
  ]);
  assert.equal(table.rows.every((row) => row.length === 9 && row.every((cell) => String(cell).trim() !== '')), true);
  // The text with tabs: a line per row, the head first; a cell with a tab or a line break keeps to one line.
  const cellText = vm.runInNewContext(`(${lineOf('const cellText = ').replace(/^const cellText = /, '').replace(/;$/, '')})`, {});
  const tsv = vm.runInNewContext(`(${lineOf('const toTsv = ').replace(/^const toTsv = /, '').replace(/;$/, '')})`, { cellText });
  assert.equal(tsv({ columns: ['a', 'b'], rows: [['x\ty', 'z\nw']] }), 'a\tb\nx y\tz w');
  const escapeHtml = vm.runInNewContext(`(${lineOf('const escapeHtml = ').replace(/^const escapeHtml = /, '').replace(/;$/, '')})`, {});
  const html = vm.runInNewContext(`(${lineOf('const toHtml = ').replace(/^const toHtml = /, '').replace(/;$/, '')})`, { cellText, escapeHtml });
  assert.equal(html({ columns: ['a<b', 'c'], rows: [['&', '"']] }), '<table><tr><th>a&lt;b</th><th>c</th></tr><tr><td>&amp;</td><td>&quot;</td></tr></table>');
  // The copy shortcut — Ctrl or Command with C — writes the table to the clipboard, as text with tabs and as HTML, when nothing is in a field and no text is selected; with nothing picked, or in a field, the shortcut does what it would (Plan decision 102).
  const key = partOf('async function copyPickedOnKey(event) {', '}');
  assert.match(key, /if \(String\(event\.key\)\.toLowerCase\(\) !== 'c' \|\| !\(event\.ctrlKey \|\| event\.metaKey\) \|\| event\.shiftKey \|\| event\.altKey\) return;/);
  assert.match(key, /if \(state\.picked\.size === 0 \|\| isField\(event\.target\) \|\| isField\(document\.activeElement\)\) return;/);
  assert.match(key, /if \(selection !== undefined && selection\.toString\(\) !== ''\) return;/);
  assert.match(key, /event\.preventDefault\(\);\s*const written = await writeClipboard\(toTsv\(table\), toHtml\(table\)\);/);
  assert.match(source, /document\.addEventListener\('keydown', copyPickedOnKey\);/);
});

test('页面：the entries picked are exported as a file of CSV with its byte order mark, or as a table of Markdown; the way to export or copy stands in the toolbars, dimmed while nothing is picked, and offers both ways for both formats (Plan decision 102)', () => {
  const lineOf = (start) => source.slice(source.indexOf(start), source.indexOf('\n', source.indexOf(start))).replace(/^(const|async function|function) [A-Za-z]+ = /, '').replace(/;$/, '');
  const cellText = vm.runInNewContext(`(${lineOf('const cellText = ')})`, {});
  const csvCell = vm.runInNewContext(`(${lineOf('const csvCell = ')})`, { cellText });
  const toCsv = vm.runInNewContext(`(${lineOf('const toCsv = ')})`, { csvCell });
  const mdCell = vm.runInNewContext(`(${lineOf('const mdCell = ')})`, { cellText });
  const toMarkdown = vm.runInNewContext(`(${lineOf('const toMarkdown = ')})`, { mdCell });
  const table = { columns: ['类型', '编号', 'a,b'], rows: [['特性', 'FT01', 'x"y'], ['任务', 'TASK1.1', 'a|b\nc']] };
  // CSV: a comma or a quote in a cell is quoted, the quotes doubled, a line break in a cell kept to one line, Windows line ends, the byte order mark first.
  assert.equal(toCsv(table), '\uFEFF类型,编号,"a,b"\r\n特性,FT01,"x""y"\r\n任务,TASK1.1,a|b c\r\n');
  // Markdown: a pipe in a cell is escaped, a line per row under the line that parts the names from the rows.
  assert.equal(toMarkdown(table), '| 类型 | 编号 | a,b |\n| --- | --- | --- |\n| 特性 | FT01 | x"y |\n| 任务 | TASK1.1 | a\\|b c |\n');
  // The file is named after the requirement or the plan the page shows, the day, and the extension of the format; the download is made by the page itself.
  assert.match(partOf('function exportFileName(extension) {', '}'), /selected\(\)\?\.code \?\? planName\(state\.plan\)/);
  const save = partOf('function exportPicked(format) {', '}');
  assert.match(save, /URL\.createObjectURL\(new Blob\(\[text\], \{ type \}\)\)/);
  assert.match(save, /const link = h\('a', \{ href: url, download: exportFileName\(extension\) \}\);\s*document\.body\.append\(link\);\s*link\.click\(\);/);
  // The control: disabled while nothing is picked, counting otherwise; a line per format with the way to save a file and the way to copy.
  const control = partOf('function exportControl() {', '}');
  assert.match(control, /disabled: count === 0/);
  assert.match(control, /'data-testid': 'export-count'/);
  // A heading names each format; under it the two ways are whole lines of a menu, with a picture and no border (Plan decision 103).
  assert.match(control, /h\('div', \{ class: 'menu-head', 'data-testid': 'export-format', 'data-format': format, role: 'presentation' \}, t\(`exportFormats\.\$\{format\}`\)\)/);
  assert.match(control, /menuItem\(t\('exportFile'\), \(\) => exportPicked\(format\), \{ icon: svgIcon\(ICONS\.file\), testid: 'export-download', 'data-format': format \}\)/);
  assert.match(control, /menuItem\(t\('copyButton'\), \(\) => copyPickedAs\(format\), \{ icon: svgIcon\(ICONS\.copy\), testid: 'export-copy', 'data-format': format \}\)/);
  assert.equal((source.match(/\bexportControl\(\),/g) ?? []).length, 2);
  // Escape and a click outside close it, and another list of the page gives it no room.
  assert.match(source, /state\.foldOpen \|\| state\.exportOpen\)\) \{/);
  assert.match(partOf('function render({ route = \'replace\' } = {}) {', '}'), /if \(state\.nextOpen \|\| state\.filterOpen \|\| state\.foldOpen \|\| state\.rowMenu !== null\) state\.exportOpen = false;/);
});

test('页面：the lists that hang from the buttons of the toolbar are made of whole lines — no border, a picture or the room of a tick before the words —; the ways to fold tick the way the page shows (Plan decision 103)', () => {
  const context = vm.createContext({ ICONS: { check: 'check-icon', file: 'file-icon' }, svgIcon: (icon) => ({ icon }), h: (tag, attrs, ...children) => ({ tag, attrs, children }) });
  const menuItem = vm.runInNewContext(`(${partOf('function menuItem(text, onclick, { icon = null, testid = null, ticked = null, ...data } = {}) {', '}')})`, context);
  // A line with a picture; a line with a tick, or with the room of one so that the words line up.
  const plain = JSON.parse(JSON.stringify(menuItem('导出文件', () => {}, { icon: { icon: 'file-icon' }, testid: 'export-download', 'data-format': 'csv' })));
  assert.equal(plain.attrs.class, 'menu-item');
  assert.equal(plain.attrs['data-testid'], 'export-download');
  assert.equal(plain.attrs['data-format'], 'csv');
  assert.deepEqual(plain.children.slice(0, 1), [{ icon: 'file-icon' }]);
  assert.deepEqual(plain.children[1], { tag: 'span', attrs: { class: 'menu-word' }, children: ['导出文件'] });
  const ticked = JSON.parse(JSON.stringify(menuItem('展开任务', () => {}, { testid: 'fold-view', ticked: true })));
  assert.equal(ticked.attrs['aria-checked'], 'true');
  assert.deepEqual(ticked.children[0], { tag: 'span', attrs: { class: 'menu-tick', 'aria-hidden': 'true' }, children: [{ icon: 'check-icon' }] });
  const unticked = JSON.parse(JSON.stringify(menuItem('全部折叠', () => {}, { testid: 'fold-view', ticked: false })));
  assert.deepEqual(unticked.children[0].children, [null]);
  // The click on a line goes to its way alone.
  let called = 0;
  const event = { stopPropagation: () => { called += 1; } };
  menuItem('x', () => { called += 10; }, {}).attrs.onclick(event);
  assert.equal(called, 11);
  // The way of folding is read from the rows: all open, all folded, features open under folded rows, tasks open under them — or a way of the page's own.
  const FOLD_VIEWS = [['all', 'foldAll', 0], ['features', 'foldFeatures', 1], ['tasks', 'foldTasks', 2], ['none', 'foldNone', Infinity]];
  // The entries as the page holds them: a feature holds tasks, a task holds steps.
  const leaf = { code: 'STEP1.1.1' };
  const task = { code: 'TASK1.1', steps: [leaf] };
  const feature = { code: 'FT01', tasks: [task] };
  const tree = [feature, { code: 'FT02', tasks: [] }];
  const run = (overrides, foldMode) => {
    const context = vm.createContext({ FOLD_VIEWS, state: { view: 'detail', plan: null }, inPlan: () => [], hasChildren: (entry) => ['tasks', 'steps', 'features', 'hotfixes'].some((key) => (entry[key]?.length ?? 0) > 0), selected: () => ({ features: tree }), isFolded: (entry) => (overrides.has(entry.code) ? !overrides.get(entry.code) : foldMode === 'all') });
    return vm.runInNewContext(`(${partOf('function currentFoldView() {', '}')})`, context)();
  };
  assert.equal(run(new Map(), 'none'), 'none');
  assert.equal(run(new Map(), 'all'), 'all');
  // A feature open with its task folded: the way that shows the features.
  assert.equal(run(new Map([['FT01', true]]), 'all'), 'features');
  // Everything open is the way that shows everything, even where no row lies deeper than the tasks.
  assert.equal(run(new Map([['FT01', true], ['TASK1.1', true]]), 'all'), 'none');
  // Rows folded by hand — a feature open, a task under another feature folded by hand — are told by how deep the open rows reach.
  assert.equal(run(new Map([['TASK1.1', false]]), 'none'), 'features');
  // In the list of a plan the requirements lie above the features and the tasks: a requirement open with its features open and the tasks under them folded is the way that shows the tasks.
  const plan = vm.createContext({ FOLD_VIEWS, state: { view: 'plan', plan: 'p1' }, inPlan: () => [{ code: 'REQ001', features: [{ code: 'FT01', tasks: [task] }] }], hasChildren: (entry) => ['tasks', 'steps', 'features', 'hotfixes'].some((key) => (entry[key]?.length ?? 0) > 0), selected: () => null, isFolded: (entry) => (entry.code === 'TASK1.1' ? true : entry.code === 'REQ001' || entry.code === 'FT01' ? false : false) });
  assert.equal(vm.runInNewContext(`(${partOf('function currentFoldView() {', '}')})`, plan)(), 'tasks');
  // The ways to fold are drawn as such lines, each ticked when it is the way the page shows.
  assert.match(partOf('function foldControl() {', '}'), /FOLD_VIEWS\.map\(\(\[view, key\]\) => menuItem\(t\(key\), \(\) => \{ state\.foldOpen = false; setFoldView\(view\); \}, \{ testid: 'fold-view', 'data-view': view, ticked: currentFoldView\(\) === view \}\)\)/);
  assert.doesNotMatch(partOf('function foldControl() {', '}'), /filter-item fold-view/);
  assert.match(readFileSync(new URL('../board/style.css', import.meta.url), 'utf8'), /\.menu-item \{\s*display: flex;[^}]*border: 0;/);
});

test('页面：the way to edit the workspace stands right after its name; a statistic whose number changed with a drawing of the page plays its change, the others keep still, and nothing moves under reduced motion (Plan decision 108)', () => {
  const context = vm.createContext({ ICONS: { workspace: 'w', folder: 'f', edit: 'e' }, svgIcon: (icon) => ({ icon }), t: (key) => key, openFormFrom: () => {}, state: {}, withIcon: (icon, text) => ({ icon, text }), workspaceStats: () => [], h: (tag, attrs, ...children) => ({ tag, attrs, children }) });
  const head = vm.runInNewContext(`(${partOf('function workspaceHead(workspace) {', '}')})`, context)({ name: 'ASDM 中心共享产品', root: '/w', description: '' });
  // The button lies in the title, after the name; it is the last thing of the head no more.
  const [title, stats, ...rest] = head.children;
  assert.equal(title.children[0].tag, 'h1');
  assert.deepEqual(title.children[0].children.map((child) => child.tag ?? child.text), ['ASDM 中心共享产品', 'button']);
  assert.equal(title.children[0].children[1].attrs['data-testid'], 'edit-workspace');
  assert.equal(title.children[0].children[1].attrs.class, 'icon-button workspace-edit');
  assert.equal(rest.length, 0);
  assert.match(readFileSync(new URL('../board/style.css', import.meta.url), 'utf8'), /\.workspace-head \.workspace-edit \{[^}]*opacity: 0\.55;/);
  // The statistics are read before a drawing and compared after it: the ones whose number changed flash, the ones that did not — or that are new — keep still.
  const item = (list, name, value) => ({ dataset: { testid: 'stat', stat: name }, parentElement: { closest: () => ({ dataset: { testid: list } }) }, querySelector: () => ({ textContent: value }), classes: [], classList: { add(name) { this.owner.classes.push(name); }, get owner() { return null; } }, listeners: [], addEventListener(name, listener) { this.listeners.push([name, listener]); } });
  const make = (list) => { const node = { dataset: { testid: 'stat', stat: list.name }, parentElement: { closest: () => ({ dataset: { testid: list.list } }) }, value: list.value, classes: [], listeners: [] }; node.querySelector = () => ({ textContent: node.value }); node.classList = { add: (name) => node.classes.push(name), remove: (name) => { node.classes = node.classes.filter((kept) => kept !== name); } }; node.addEventListener = (type, listener) => node.listeners.push([type, listener]); return node; };
  const changed = make({ list: 'workspace-stats', name: '任务', value: '187' });
  const same = make({ list: 'workspace-stats', name: '需求', value: '4' });
  const fresh = make({ list: 'requirement-stats', name: '任务', value: '1' });
  const main = { querySelectorAll: () => [changed, same, fresh] };
  const page = vm.createContext({ main, window: { matchMedia: () => ({ matches: false }) } });
  const valuesOf = vm.runInNewContext(`(${partOf('function statValuesOf() {', '}')})`, page);
  const before = new Map([['workspace-stats|任务', '186'], ['workspace-stats|需求', '4']]);
  const values = valuesOf();
  assert.deepEqual(JSON.parse(JSON.stringify([...values])), [['workspace-stats|任务', '187'], ['workspace-stats|需求', '4'], ['requirement-stats|任务', '1']]);
  const animate = vm.runInNewContext(`(${partOf('function animateChangedStats(before) {', '}')})`, page);
  animate(before);
  assert.deepEqual([changed.classes, same.classes, fresh.classes], [['is-changed'], [], []]);
  // The flash ends with its animation.
  changed.listeners.find(([type]) => type === 'animationend')[1]();
  assert.deepEqual(changed.classes, []);
  // Under reduced motion nothing moves.
  const still = make({ list: 'workspace-stats', name: '任务', value: '188' });
  vm.runInNewContext(`(${partOf('function animateChangedStats(before) {', '}')})`, { main: { querySelectorAll: () => [still] }, window: { matchMedia: () => ({ matches: true }) } })(new Map([['workspace-stats|任务', '187']]));
  assert.deepEqual(still.classes, []);
  const style = readFileSync(new URL('../board/style.css', import.meta.url), 'utf8');
  assert.match(style, /@keyframes stat-changed \{/);
  assert.match(style, /\.stat\.is-changed \{\s*animation: stat-changed 0\.6s ease-out;/);
  assert.match(style, /@media \(prefers-reduced-motion: reduce\) \{\s*\.stat\.is-changed \{\s*animation: none;/);
});

test('页面：the statistic of the tokens states the number alone and names its unit in the label — the unit the language of the page counts in, none below its least, a dash without usage (Plan decision 109)', () => {
  const words = readJson('en-US.json');
  const given = { t: (key, args) => (key === 'statTokensUnit' ? `${words[key].replace('{unit}', args.unit)}` : words[key] ?? key), state: { lang: 'en-US' }, texts: { tables: new Map([['en-US', words]]) } };
  for (const declaration of [partOf('function lookup(table, key) {', '}'), partOf('function fill(text, args = {}) {', '}'), partOf('function message(tables, lang, key, args) {', '}'), source.match(/^const t = .*$/m)[0], partOf('function tokenUnits() {', '}'), partOf('function tokensParts(count) {', '}')]) vm.runInNewContext(declaration, given);
  const stat = vm.runInNewContext(`(${partOf('function tokensStat(usage) {', '}')})`, given);
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual([plain(stat({ turns: 2, inputTokens: 797000000, outputTokens: 0 })), plain(stat({ turns: 2, inputTokens: 1234, outputTokens: 6 })), plain(stat({ turns: 0, inputTokens: 0, outputTokens: 0 }))], [
    { label: 'Tokens (M)', value: '797' },
    { label: 'Tokens (k)', value: '1.2' },
    { label: 'Tokens', value: '—' },
  ]);
  // A line of a row keeps the number and its unit together.
  given.tokensText = vm.runInNewContext(`(${partOf('function tokensText(count) {', '}')})`, given);
  assert.equal(given.tokensText(797000000), '797M');
});


test('页面：the status filter of the list of a plan reaches the entries under every level — the tasks under a feature, the steps under a task or a Hotfix entry (Plan decisions 92 and 110); the list of a requirement and the filter of the review are no more (Plan decision 125)', () => {
  const context = vm.createContext({ state: { planHidden: new Set(['blocked']) } });
  vm.runInNewContext(source.match(/^const ALL_SHOWN = .*$/m)[0], context);
  const shown = vm.runInNewContext(`${source.match(/^const shownEntries = .*$/m)[0]}\nshownEntries`, context);
  const entries = [{ code: 'A', status: 'todo', review: 'confirmed' }, { code: 'B', status: 'done', review: 'draft' }, { code: 'C', status: 'blocked' }, { code: 'D', status: 'todo', review: 'pending' }];
  // The filter takes the statuses to leave out as its argument alone: no list has a filter of its own any more, and no state of the review is left out.
  assert.equal(shown.length, 2);
  assert.deepEqual(plain(shown(entries, new Set(['done'])).map((entry) => entry.code)), ['A', 'C', 'D']);
  assert.deepEqual(plain(shown(entries, context.state.planHidden).map((entry) => entry.code)), ['A', 'B', 'D']);
  // What stands under an entry is shown all the same once the user asked to see what the filter left out there (Plan decision 114): no status is left out.
  assert.deepEqual(plain(shown(entries, vm.runInNewContext('ALL_SHOWN', context)).map((entry) => entry.code)), ['A', 'B', 'C', 'D']);
  // The list of the plan draws the entries under a requirement through its own filter: `visibleRowsOf` filters what stands under each entry as the list filters it — or not at all under an entry the user asked to see whole (Plan decision 114).
  const planRows = partOf('function visibleRowsOf(requirement, hidden = state.planHidden) {', '}');
  assert.match(planRows, /shownEntries\(own, hiddenUnder\(entry, hidden\)\)/);
  // The list is drawn from that data by `drawPlanRows`, as the filter of the plan leaves it in.
  assert.match(partOf('function requirementList(shown) {', '}'), /planRowsOf\(order, state\.planHidden\)/);
  assert.match(partOf('function drawPlanRows(order, from, to) {', '}'), /planRowsOf\(order, state\.planHidden\)/);
  // The row of a requirement is drawn alone; the rows under it follow batch by batch.
  const requirementRow = partOf('function requirementRow(requirement, index, list) {', '}');
  assert.match(requirementRow, /const foldable = !requirement\.reserved && top\.length > 0;\s*const folded = foldable && isFolded\(requirement\);\s*const children = \[\];/);
  assert.match(requirementRow, /foldable && !folded \? h\('ol', \{ class: 'children', 'data-testid': 'req-entries' \}, children\) : null/);
  // A change of the filter ends the showing of what the filter left out under an entry (Plan decision 114) and draws the list again from its first batch (Plan decision 116); the choice is kept for the list of the plan alone.
  assert.match(partOf('function toggleStatusFilter(status, shown) {', '}'), /state\.revealed\.clear\(\);[\s\S]*resetBatches\(\);\s*storeList\(CONFIG\.planFilterKey, hidden\);/);
  // The ways of folding and the way "show" change what the list draws the same way.
  for (const name of ['setFoldView(view)', 'setFoldMode(mode)', 'revealUnder(entry)', 'selectPlan(id)']) assert.match(partOf(`function ${name} {`, '}'), /resetBatches\(\);/);
  assert.match(partOf('function resetBatches() {', '}'), /state\.batches = 1;/);
  // The list of a requirement, its filters and their keys on the browser are gone from the page.
  for (const gone of ['entrySections', 'underOf', 'leftOutOf', 'reviewFilter', 'treeHidden', 'reviewHidden', 'treeFilterKey', 'reviewFilterKey', "'back-to-list'", "'tree-status-filter'"]) assert.equal(source.includes(gone), false, gone);
});


test('页面：an entry whose children the filter left out entirely keeps its way to fold in the list of a plan; opened, a line states how many were left out — by status — and its way shows them under the entry all the same, until the filter changes (Plan decision 114)', () => {
  const text = (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`;
  const words = { todo: '待开始', doing: '进行中', done: '已完成', blocked: '阻塞', cancelled: '已取消' };
  let renders = 0;
  const context = {
    h: fakeH,
    t: (key, args) => (key === 'words' ? words : key === 'listSeparator' ? '、' : text(key, args)),
    svgIcon: (name) => ({ icon: name }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    REQUIREMENT_STATUSES: ['todo', 'doing', 'done', 'blocked', 'cancelled'],
    state: { planHidden: new Set(['done']), revealed: new Set(), rowMenu: null, picked: new Set(), overrides: new Map(), foldMode: 'none' },
    render: () => { renders += 1; },
    storeList: () => {},
    resetBatches: () => {},
    CONFIG: { planFilterKey: 'plan' },
    // The columns and the ways of a row are the ones of the page; what those do is not at issue here.
    pickCell: () => null, typeLabel: () => null, codeCell: () => null, taskCell: () => null, statusLabel: () => null, entryMenu: () => null, reviewMark: () => null,
    trackingOf: () => [], tokensOf: () => '—', hoursText: String, daysText: () => '0',
    dragSource: () => ({}), refuseMenuAfterPick: () => {}, rowClick: () => {},
    routeOfEntry: () => null, showDocument: () => {}, openFilesOf: () => {},
  };
  for (const declaration of [source.match(/^const ALL_SHOWN = .*$/m)[0], source.match(/^const hiddenUnder = .*$/m)[0], source.match(/^const shownEntries = .*$/m)[0], partOf('function revealUnder(entry) {', '}'), partOf('function hiddenNote(leftOut, reveal, depth) {', '}'), partOf('function row(entry, level, children = [], { order = null, list = null, open = null, openFiles = null, depth = 0, href = null, leftOut = [], reveal = null, expandable = null, req = null } = {}) {', '}'), partOf('function toggleStatusFilter(status, shown) {', '}'), partOf('function isFolded(entry) {', '}'), partOf('function foldButton(entry, folded) {', '}'), source.match(/^const ownOf = .*$/m)[0], source.match(/^const childrenLoaded = .*$/m)[0], source.match(/^const pendingCountOf = .*$/m)[0], source.match(/^const expandableOf = .*$/m)[0], source.match(/^const hasChildren = .*$/m)[0], 'let draggedCode = null;']) vm.runInNewContext(declaration, context);
  const { row, hiddenNote, toggleStatusFilter } = context;
  const ownOf = vm.runInNewContext('ownOf', context);
  // What is declared with a const in the context is read back from it.
  const [allShown, hiddenUnder, shownEntries] = vm.runInNewContext('[ALL_SHOWN, hiddenUnder, shownEntries]', context);
  const leftOut = [{ code: 'TASK1', status: 'done' }, { code: 'TASK2', status: 'cancelled' }, { code: 'TASK3', status: 'done' }];
  const feature = { code: 'FT04J', level: 'ft', title: '个人版看板的界面调整', status: 'doing', tasks: leftOut };
  // The children are filtered as the list filters them, or not at all under an entry the user asked to see whole.
  assert.equal(hiddenUnder(feature, context.state.planHidden), context.state.planHidden);
  context.state.revealed.add('FT04J');
  assert.equal(hiddenUnder(feature, context.state.planHidden), allShown);
  assert.deepEqual(plain(shownEntries(leftOut, allShown)).length, 3);
  context.state.revealed.clear();
  // The line that states what was left out — three tasks, counted by status in the order of the statuses — with the way to show them; it is laid out like the rows it stands for: set in by their depth — one under the row —, and its words stand where their titles do.
  const note = hiddenNote(leftOut, () => context.reveal(), 1);
  assert.equal(note.attrs['data-testid'], 'hidden-children-note');
  assert.equal(note.attrs['data-count'], '3');
  assert.equal(note.children[0].attrs['data-depth'], '1');
  const [space, wordsOfNote, show] = byTestid(note, 'hidden-children-text')[0].children;
  assert.deepEqual([space.attrs.class, wordsOfNote, show.attrs['data-testid'], textOf(show)], ['fold-space', 'hiddenChildren:3,已完成 2、已取消 1', 'reveal-hidden', 'showHidden:']);
  // The list of the plan gives the line under an open entry whose children were all left out, as data, and draws nothing of the kind under a folded entry (Plan decision 116).
  const planRows = partOf('function visibleRowsOf(requirement, hidden = state.planHidden) {', '}');
  assert.match(planRows, /own\.length > 0\) rows\.push\(\{ kind: 'note', code: entry\.code, level, depth: depth \+ 1, path: \[\.\.\.path, entry\.code\], foldable: false, open: false, leftOut: own, entry \}\);/);
  // The row of the feature folds although the filter left every task under it out: it keeps its way to fold, and opens on the line that states what was left out.
  const drawn = row(feature, 'ft', [], { depth: 0, expandable: ownOf(feature).length > 0 });
  assert.equal(byTestid(drawn, 'fold').length, 1);
  assert.equal(byTestid(drawn, 'fold')[0].attrs['aria-expanded'], 'true');
  // A folded row keeps its way to fold and builds nothing under it — no rows and no line; the rows under an entry are drawn only while it stands open, batch by batch.
  context.state.foldMode = 'all';
  const folded = row(feature, 'ft', [], { depth: 0, expandable: ownOf(feature).length > 0 });
  assert.equal(folded.attrs.class.includes('is-folded'), true);
  // No list is made under it at all: the row is its line alone, and the way to fold is still there.
  assert.deepEqual([folded.children.length, byTestid(folded, 'fold').length], [1, 1]);
  context.state.foldMode = 'none';
  // The way shows the entries under the feature all the same: the feature is among those revealed, and the page is drawn again.
  context.reveal = () => { context.state.revealed.add('FT04J'); renders += 1; };
  show.attrs.onclick({ stopPropagation() {} });
  assert.deepEqual([context.state.revealed.has('FT04J'), renders], [true, 1]);
  // A change of the filter of the statuses ends it.
  toggleStatusFilter('done', true);
  assert.equal(context.state.revealed.size, 0);
  // With some of the children shown, the row states nothing about the rest: what is left in stands under it, and no line is drawn.
  const partial = row(feature, 'ft', [{}], { depth: 0 });
  assert.equal(byTestid(partial, 'hidden-children-note').length, 0);
  // The line of a requirement stands at the depth of the entries at the top of its tree; the line under a task at the depth of its steps.
  assert.equal(hiddenNote(leftOut, () => {}, 0).children[0].attrs['data-depth'], '0');
  assert.equal(hiddenNote(leftOut, () => {}, 2).children[0].attrs['data-depth'], '2');
});

test('页面：the rows of the list of the plan are computed as data before anything is drawn — in the order of the list, as the filter and the folding leave them in — and cut into batches that run on from one to the next (Plan decision 116)', () => {
  const state = { planHidden: new Set(['done']), revealed: new Set(), overrides: new Map(), foldMode: 'all' };
  const context = vm.createContext({ state, compareText: (a, b) => (a < b ? -1 : 1) });
  for (const declaration of [source.match(/^const ALL_SHOWN = .*$/m)[0], source.match(/^const hiddenUnder = .*$/m)[0], source.match(/^const shownEntries = .*$/m)[0], source.match(/^const ownOf = .*$/m)[0], source.match(/^const childrenLoaded = .*$/m)[0], source.match(/^const pendingCountOf = .*$/m)[0], source.match(/^const expandableOf = .*$/m)[0], source.match(/^const BATCH_SIZE = .*$/m)[0], source.match(/^const batchesFor = .*$/m)[0], partOf('function isFolded(entry) {', '}'), partOf('function topEntries(requirement) {', '}'), partOf('function visibleRowsOf(requirement, hidden = state.planHidden) {', '}'), partOf('function planRowsOf(requirements, hidden = state.planHidden) {', '}'), partOf('function batchOf(rows, { from = 0, size = BATCH_SIZE } = {}) {', '}')]) vm.runInNewContext(declaration, context);
  const [visibleRowsOf, planRowsOf, batchOf, batchesFor] = vm.runInNewContext('[visibleRowsOf, planRowsOf, batchOf, batchesFor]', context);
  // One requirement: two features and one Hotfix entry; the second feature holds only tasks that are done.
  const step = (code, status) => ({ code, status, steps: [] });
  const task = (code, status, steps = []) => ({ code, status, steps });
  const feature = (code, status, tasks) => ({ code, status, tasks });
  const requirement = { code: 'REQ001', status: 'doing', features: [feature('FT01', 'doing', [task('TASK1.1', 'doing', [step('STEP1.1.1', 'done'), step('STEP1.1.2', 'todo')]), task('TASK1.2', 'done')]), feature('FT02', 'doing', [task('TASK2.1', 'done'), task('TASK2.2', 'done')])], hotfixes: [{ code: 'HOTFIX1', status: 'todo', steps: [step('STEPH1.1', 'todo')] }] };
  // What comes out of another realm is compared as plain data.
  const codes = (rows) => plain(rows.map((row) => row.code));
  const shape = (row) => plain([row.kind, row.code, row.level, row.depth, row.path.join('>'), row.foldable, row.open]);
  // Everything is folded: the requirement's row alone.
  state.foldMode = 'all';
  assert.deepEqual(codes(planRowsOf([requirement])), ['REQ001']);
  // Everything is open: the rows follow the order of the list — the features, each with its tasks and their steps, then the Hotfix entries; the filter leaves the done out, and under the entry whose tasks were all left out a line stands in their place.
  state.foldMode = 'none';
  const rows = planRowsOf([requirement]);
  assert.deepEqual(codes(rows), ['REQ001', 'FT01', 'TASK1.1', 'STEP1.1.2', 'FT02', 'FT02', 'HOTFIX1', 'STEPH1.1']);
  // The depth counts from the top of the tree: the feature is at 0, its task at 1, the task's step at 2.
  assert.deepEqual(shape(rows[2]), ['entry', 'TASK1.1', 'task', 1, 'REQ001>FT01', true, true]);
  assert.deepEqual(shape(rows[3]), ['entry', 'STEP1.1.2', 'step', 2, 'REQ001>FT01>TASK1.1', false, true]);
  assert.deepEqual(shape(rows[4]), ['entry', 'FT02', 'ft', 0, 'REQ001', true, true]);
  assert.deepEqual(shape(rows[5]), ['note', 'FT02', 'ft', 1, 'REQ001>FT02', false, false]);
  assert.deepEqual([rows[5].leftOut.length, rows[2].level, rows[7].level], [2, 'task', 'step']);
  // What the user asked to see is left in all the same under that entry (Plan decision 114); with every status shown there is no line, and nothing is left out.
  state.revealed.add('FT02');
  assert.deepEqual(codes(planRowsOf([requirement])), ['REQ001', 'FT01', 'TASK1.1', 'STEP1.1.2', 'FT02', 'TASK2.1', 'TASK2.2', 'HOTFIX1', 'STEPH1.1']);
  state.revealed.clear();
  // One node folded by hand keeps its row and hides what is under it.
  // The choice of the user is `true` to show what stands under a node, `false` to fold it away.
  state.overrides.set('FT01', false);
  assert.deepEqual(codes(planRowsOf([requirement])), ['REQ001', 'FT01', 'FT02', 'FT02', 'HOTFIX1', 'STEPH1.1']);
  state.overrides.clear();
  // The rows under the requirement alone, for the drawing of a requirement that stands open.
  assert.deepEqual(codes(visibleRowsOf(requirement)), ['FT01', 'TASK1.1', 'STEP1.1.2', 'FT02', 'FT02', 'HOTFIX1', 'STEPH1.1']);
  // A requirement whose every entry the filter left out has a line under its row while it is open.
  const empty = { code: 'REQ002', status: 'todo', features: [feature('FT09', 'done', [])], hotfixes: [] };
  const open = planRowsOf([empty]);
  assert.deepEqual([codes(open), open[1].kind, open[1].leftOut.length], [['REQ002', 'REQ002'], 'note', 1]);
  state.foldMode = 'all';
  assert.deepEqual(codes(planRowsOf([empty, requirement])), ['REQ002', 'REQ001']);
  // The batches run on from one to the next: each row once, in its order; the next batch begins where the last ended; a list shorter than a batch is drawn at once, and so is an empty one.
  state.foldMode = 'none';
  const all = planRowsOf([requirement]);
  const first = batchOf(all, { size: 3 });
  const second = batchOf(all, { from: first.next, size: 3 });
  const third = batchOf(all, { from: second.next, size: 3 });
  assert.deepEqual([[...codes(first.rows), ...codes(second.rows), ...codes(third.rows)], [first.next, second.next, third.next], [first.done, second.done, third.done]], [codes(all), [3, 6, 8], [false, false, true]]);
  assert.deepEqual([plain(batchOf(all, { from: 6, size: 3 }).rows.map((row) => row.code)), batchOf(all, { from: 6, size: 3 }).next, batchOf(all, { from: 6, size: 3 }).done], [['HOTFIX1', 'STEPH1.1'], 8, true]);
  assert.deepEqual(plain(batchOf(['a'], { size: 100 })), { rows: ['a'], next: 1, done: true });
  assert.deepEqual(plain(batchOf([], { size: 100 })), { rows: [], next: 0, done: true });
  assert.deepEqual(plain(batchOf(all, { from: 8, size: 3 })), { rows: [], next: 8, done: true });
  // A row is drawn with the batch that holds it: the first row with the first batch, the row at the place of a batch's size with the next.
  assert.deepEqual([0, 99, 100, 199, 250].map((position) => batchesFor(position)), [1, 1, 2, 2, 3]);
});

test('页面：the list of the plan is drawn batch by batch — the first batch when the page is drawn, the next when the sentinel at the end comes into view —, each row into the list under its parent, whatever batch it is drawn in (Plan decision 116)', () => {
  const step = (code) => ({ code, status: 'todo', steps: [] });
  const task = (code, steps) => ({ code, status: 'todo', steps });
  const feature = (code, tasks) => ({ code, status: 'todo', tasks });
  const first = { code: 'REQ001', status: 'doing', features: [feature('FT01', [task('TASK1.1', [step('STEP1.1.1'), step('STEP1.1.2')])]), feature('FT02', [])], hotfixes: [] };
  const second = { code: 'REQ002', status: 'todo', features: [feature('FT09', [task('TASK9.1', [])])], hotfixes: [] };
  const state = { plan: null, planHidden: new Set(), treeHidden: new Set(), reviewHidden: new Set(), revealed: new Set(), overrides: new Map(), foldMode: 'none', batches: 1 };
  // The rows are kept as data: every row is an element with its code and, when it stands open, a list under it.
  const rowOf = (item) => ({ tag: 'li', attrs: { 'data-code': item.code }, children: item.foldable && item.open ? [{ tag: 'ol', attrs: {}, children: [] }] : [] });
  const observers = [];
  const context = {
    state, h: fakeH, inPlan: () => [first, second],
    SECTION_ORDER: ['doing', 'todo'], REQUIREMENT_STATUSES: ['todo', 'doing', 'done', 'blocked', 'cancelled'],
    requirementRow: (entry, order) => ({ ...rowOf({ code: entry.code, foldable: true, open: true }), attrs: { 'data-code': entry.code, 'data-testid': 'req-row', order } }),
    entryRowOf: (item) => rowOf(item),
    hiddenNote: (leftOut, reveal, depth) => ({ tag: 'li', attrs: { 'data-testid': 'hidden-children-note' }, children: [] }),
    // As in the page, putting an element that stands somewhere else moves it.
    parents: new WeakMap(),
    appendTo: (parent, child) => { const before = context.parents.get(child); if (before !== undefined) before.children.splice(before.children.indexOf(child), 1); context.parents.set(child, parent); parent.children.push(child); },
    childListOf: (row) => row.children.find((child) => child.tag === 'ol') ?? null,
    sentinelOf: (list) => list.children.find((child) => child.attrs?.['data-testid'] === 'list-sentinel') ?? null,
    sentinelInView: () => false,
    removeElement: (element) => { const parent = [list, ...allLists()].find((node) => node.children.includes(element)); parent.children.splice(parent.children.indexOf(element), 1); },
    main: { querySelector: () => list, getBoundingClientRect: () => ({ bottom: 0 }) },
    IntersectionObserver: class { constructor(callback) { this.callback = callback; } observe(target) { this.target = target; observers.push(this); } disconnect() { this.disconnected = true; } },
  };
  // Every list of the page, to take elements out of them.
  const allLists = () => { const found = []; const walk = (node) => { if (node === null || node === undefined || typeof node !== 'object') return; if (Array.isArray(node.children)) { found.push(node); node.children.forEach(walk); } }; walk(list); return found; };
  for (const declaration of [source.match(/^const ALL_SHOWN = .*$/m)[0], source.match(/^const hiddenUnder = .*$/m)[0], source.match(/^const shownEntries = .*$/m)[0], source.match(/^const ownOf = .*$/m)[0], source.match(/^const childrenLoaded = .*$/m)[0], source.match(/^const pendingCountOf = .*$/m)[0], source.match(/^const expandableOf = .*$/m)[0], source.match(/^const BATCH_SIZE = .*$/m)[0].replace('100', '3'), partOf('function isFolded(entry) {', '}'), partOf('function topEntries(requirement) {', '}'), partOf('function visibleRowsOf(requirement, hidden = state.planHidden) {', '}'), partOf('function planRowsOf(requirements, hidden = state.planHidden) {', '}'), partOf('function orderedRequirements() {', '}'), partOf('function placementOf(item) {', '}'), partOf('function drawPlanRows(order, from, to) {', '}'), partOf('function requirementList(shown) {', '}'), partOf('function placeListSentinel() {', '}'), partOf('function drawNextBatch() {', '}'), 'let planList = null;', 'let planLists = new Map();', 'let listObserver = null;', 'let draggedCode = null;', partOf('function resetBatches() {', '}'), partOf('function resumeListLoading() {', '}')]) vm.runInNewContext(declaration, context);
  context.compareText = (a, b) => (a < b ? -1 : 1);
  vm.runInNewContext(partOf('function topEntries(requirement) {', '}'), context);
  const [requirementList, placeListSentinel, drawNextBatch, placementOf, planRowsOf, orderedRequirements, resetBatches, resumeListLoading] = vm.runInNewContext('[requirementList, placeListSentinel, drawNextBatch, placementOf, planRowsOf, orderedRequirements, resetBatches, resumeListLoading]', context);
  // Where a row goes follows from its path alone: a requirement's row into the list of the plan, an entry into the list under its parent, and the rows under an open row into its own list; a folded row holds no list.
  const data = planRowsOf(orderedRequirements(), state.planHidden);
  assert.deepEqual(plain(data.map((item) => { const { into, under } = placementOf(item); return [into, under]; })), [['', 'REQ001'], ['REQ001', 'REQ001/FT01'], ['REQ001/FT01', 'REQ001/FT01/TASK1.1'], ['REQ001/FT01/TASK1.1', null], ['REQ001/FT01/TASK1.1', null], ['REQ001', null], ['', 'REQ002'], ['REQ002', 'REQ002/FT09'], ['REQ002/FT09', null]]);
  // The page is drawn with the first batch alone: three rows, each under its parent; the sentinel stands after them and is watched.
  const list = requirementList(orderedRequirements());
  const codesOf = (node) => plain((node.children ?? []).filter((child) => child.attrs !== undefined).map((child) => child.attrs['data-code'] ?? child.attrs['data-testid']));
  // `listOf` is the list under a row.
  const listOf = (row) => row.children.find((child) => child.tag === 'ol');
  assert.deepEqual([codesOf(list), codesOf(listOf(list.children[0])), codesOf(listOf(listOf(list.children[0]).children[0]))], [['REQ001'], ['FT01'], ['TASK1.1']]);
  vm.runInNewContext('planList', context);
  placeListSentinel();
  const sentinel = list.children.at(-1);
  assert.deepEqual([sentinel.attrs['data-testid'], observers.length, observers[0].target], ['list-sentinel', 1, sentinel]);
  assert.notEqual(vm.runInNewContext('listObserver', context), null);
  // The sentinel comes into view: the next batch is drawn into the lists that stand already — the steps under the task drawn in the first batch —, and the sentinel moves after them; nothing else is drawn again.
  const [reqRow, ftRow] = list.children;
  observers[0].callback([{ isIntersecting: true }]);
  assert.deepEqual([codesOf(list), codesOf(listOf(list.children[0])), codesOf(listOf(listOf(list.children[0]).children[0])), codesOf(listOf(listOf(listOf(list.children[0]).children[0]).children[0])), list.children.at(-1).attrs['data-testid'], state.batches], [['REQ001', 'list-sentinel'], ['FT01', 'FT02'], ['TASK1.1'], ['STEP1.1.1', 'STEP1.1.2'], 'list-sentinel', 2]);
  assert.equal(list.children[0] === reqRow, true);
  assert.equal(list.children[1] === ftRow, true);
  // Batch by batch to the end: the sentinel is taken away and nothing is watched any more; a further call draws nothing.
  observers[0].callback([{ isIntersecting: true }]);
  observers[0].callback([{ isIntersecting: true }]);
  assert.deepEqual([codesOf(list), list.children.filter((child) => child.attrs?.['data-testid'] === 'req-row').map((row) => row.attrs['data-code']), allLists().some((node) => node.children.some((child) => child.attrs?.['data-testid'] === 'list-sentinel'))], [['REQ001', 'REQ002'], ['REQ001', 'REQ002'], false]);
  assert.equal(vm.runInNewContext('listObserver', context), null);
  const before = codesOf(list);
  drawNextBatch();
  assert.deepEqual(codesOf(list), before);
  // While a row is dragged the sentinel coming into view draws nothing; when the drag is over and the sentinel is still in view, the next batch is drawn at once.
  state.batches = 2;
  requirementList(orderedRequirements());
  placeListSentinel();
  vm.runInNewContext('draggedCode = "TASK9.1"', context);
  const held = codesOf(list);
  observers[1].callback([{ isIntersecting: true }]);
  assert.deepEqual(codesOf(list), held);
  context.sentinelInView = () => false;
  vm.runInNewContext('draggedCode = null', context);
  resumeListLoading();
  assert.deepEqual(codesOf(list), held);
  context.sentinelInView = () => true;
  resumeListLoading();
  // The last batch was the one that was left: the list is drawn to its end and the sentinel is gone.
  assert.deepEqual([codesOf(list), state.batches, allLists().some((node) => node.children.some((child) => child.attrs?.['data-testid'] === 'list-sentinel'))], [['REQ001', 'REQ002'], 3, false]);
  // A change of the filters, of the way of folding, of the plan, or the way "show" draws the list again from its first batch.
  resetBatches();
  assert.equal(state.batches, 1);
  // When everything is drawn already, no sentinel is placed.
  state.batches = 12;
  requirementList(orderedRequirements());
  placeListSentinel();
  assert.equal(allLists().some((node) => node.children.some((child) => child.attrs?.['data-testid'] === 'list-sentinel')), false);
  // When the page is drawn again after two batches, the first two are drawn at once.
  state.batches = 2;
  const again = requirementList(orderedRequirements());
  assert.deepEqual([codesOf(listOf(again.children[0])), codesOf(listOf(listOf(again.children[0]).children[0]))], [['FT01', 'FT02'], ['TASK1.1']]);
});

test('页面：the compact tree at the left of a document builds the nodes under a node only while it stands open, or while the node lies on the path of the entry whose document is shown (Plan decision 116)', () => {
  const context = {
    state: { browser: false, doc: null, scrollMode: 'auto', overrides: new Map(), foldMode: 'all', filesOpen: new Set(), rowMenu: null },
    h: fakeH,
    t: (key, args) => `${key}:${Object.values(args ?? {}).join(',')}`,
    svgIcon: (name) => ({ icon: name }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    statusIcon: () => null,
    readyMark: () => null,
    showDocument: () => {},
    toggleIn: () => {},
    fileNodes: () => [],
    treeModeButton: () => null,
    browserTree: () => null,
    isEcho: () => false,
    toggleBrowser: () => {},
  };
  context.state.overrides = new Map();
  for (const declaration of [partOf('function foldButton(entry, folded) {', '}'), partOf('function treeNode(entry, level, children = [], { expandable = children.length > 0, opened = false } = {}) {', '}'), source.match(/^const linkedFiles = .*$/m)[0], partOf('function hotfixGroupOf(requirement) {', '}'), partOf('function currentPath(requirement) {', '}'), partOf('function treePane(requirement) {', '}')]) vm.runInNewContext(declaration, context);
  context.isFolded = vm.runInNewContext(`(${partOf('function isFolded(entry) {', '}')})`, context);
  // isFolded reads the state of the context it runs in.
  const treePane = context.treePane;
  const step = { code: 'STEP1.1.1', status: 'done', steps: [] };
  const task = { code: 'TASK1.1', status: 'doing', steps: [step] };
  const feature = { code: 'FT01', status: 'doing', tasks: [task, { code: 'TASK1.2', status: 'todo', steps: [] }] };
  const other = { code: 'FT02', status: 'todo', tasks: [{ code: 'TASK2.1', status: 'todo', steps: [] }] };
  const hotfixStep = { code: 'STEPH1.1', status: 'todo', steps: [] };
  const requirement = { code: 'REQ001', features: [feature, other], hotfixes: [{ code: 'HOTFIX1', status: 'todo', steps: [hotfixStep] }] };
  context.compareText = (a, b) => (a < b ? -1 : 1);
  vm.runInNewContext(partOf('function topEntries(requirement) {', '}'), context);
  const currentPath = (code) => { context.state.doc = { code }; return vm.runInNewContext('currentPath', context)(requirement); };
  // The path runs from the top of the tree down to the entry shown; it is empty without a document, and an entry outside the tree is on no path.
  assert.deepEqual([...currentPath(null)], []);
  // The path is a set looked up by code, filled from the entry up; its order is not what matters.
  assert.deepEqual([...currentPath('STEP1.1.1')].sort(), ['FT01', 'STEP1.1.1', 'TASK1.1']);
  assert.deepEqual([...currentPath('HOTFIX1')], ['HOTFIX1']);
  assert.deepEqual([...currentPath('STEPH1.1')].sort(), ['HOTFIX1', 'STEPH1.1']);
  assert.deepEqual([...currentPath('FT09')], []);
  // Every node is folded and no document is shown: no node has children, and every node that holds entries keeps its way to fold.
  context.state.doc = null;
  const nodesOf = (pane) => allOf(pane).filter((element) => element.tag === 'li' && element.attrs?.['data-testid'] === 'tree-node');
  const foldedPane = treePane(requirement);
  assert.deepEqual(nodesOf(foldedPane).map((node) => [node.attrs['data-code'], byTestid(node, 'fold').length, node.children.at(-1)?.tag ?? null]), [['FT01', 1, 'div'], ['FT02', 1, 'div'], ['HOTFIX1', 1, 'div']]);
  // The document of the step under the first task of the first feature is shown: the nodes on its path stand open however the tree is folded, and only they; the other feature still holds its children back.
  context.state.doc = { code: 'STEP1.1.1' };
  const nodes = nodesOf(treePane(requirement));
  // The nodes on the path stand open and show their children — the first feature shows both its tasks; the other feature holds its children back.
  assert.deepEqual(nodes.map((node) => node.attrs['data-code']), ['FT01', 'TASK1.1', 'STEP1.1.1', 'TASK1.2', 'FT02', 'HOTFIX1']);
  assert.deepEqual(nodes.filter((node) => node.children.at(-1)?.tag === 'ol').map((node) => node.attrs['data-code']), ['FT01', 'TASK1.1']);
  assert.deepEqual(nodes.filter((node) => node.attrs.class.includes('is-current')).map((node) => node.attrs['data-code']), ['STEP1.1.1']);
  // The nodes off the path stay folded.
  assert.deepEqual(nodes.filter((node) => node.attrs.class.includes('is-folded')).map((node) => node.attrs['data-code']), ['FT02', 'HOTFIX1']);
  // An entry under the Hotfix entries: the group of the Hotfix entries stands open too.
  context.state.doc = { code: 'STEPH1.1' };
  const hot = nodesOf(treePane(requirement));
  assert.deepEqual(hot.map((node) => node.attrs['data-code']), ['FT01', 'FT02', 'HOTFIX1', 'STEPH1.1']);
  assert.equal(allOf(treePane(requirement)).some((element) => element.attrs?.['data-testid'] === 'tree-group' && element.attrs.class.includes('is-folded')), false);
});

test('页面：a plan dropped on a card of its own group takes its place above or below the card, and the order of the group is kept; on a card of another group it changes its status; a card takes the drop so that the group does not take it twice (Plan decision 111)', () => {
  const calls = [];
  const context = vm.createContext({ state: { backlogs: [{ id: 'a', status: 'planning' }, { id: 'b', status: 'planning' }, { id: 'c', status: 'planning' }, { id: 'd', status: 'active' }] }, t: (key) => key, api: (path, options) => { calls.push([path, options.body]); if (path === '/plan-order') context.state.backlogs = [...context.state.backlogs.filter((plan) => plan.status !== options.body.status), ...options.body.ids.map((id) => context.state.backlogs.find((plan) => plan.id === id))]; return {}; }, perform: (write, message, options) => { calls.push(['perform', 'perform', options]); write(); }, movePlanTo: (id, status) => calls.push(['move', id, status]) });
  // The three ways of the page work together through the context they share.
  context.movePlanTo = (id, status) => calls.push(['move', id, status]);
  const reorder = vm.runInNewContext(`(${partOf('function reorderPlan(plan, order) {', '}')})`, context);
  context.reorderPlan = reorder;
  const drop = vm.runInNewContext(`(${partOf('function planDroppedOnCard(id, targetId, above) {', '}')})`, context);
  context.planDroppedOnCard = drop;
  const group = vm.runInNewContext(`(${partOf('function planDroppedOnGroup(id, status) {', '}')})`, context);
  // Above the second card: the dragged plan takes the second place.
  drop('c', 'b', true);
  drop('c', 'b', false);
  // The first card dragged below itself does nothing; a drag that changes nothing asks nothing.
  drop('a', 'a', true);
  drop('a', 'b', true);
  // Two orders were asked — above and below the second card —, each with the dragged card focused after it; the two drags that change nothing ask nothing.
  assert.deepEqual(calls.filter((call) => call[0] === '/plan-order').map((call) => JSON.parse(JSON.stringify(call[1].ids))), [['a', 'c', 'b'], ['a', 'b', 'c']]);
  assert.deepEqual(calls.filter((call) => call[0] === 'perform').map((call) => call[2].focus), ['[data-plan="c"]', '[data-plan="c"]']);
  // A plan dropped on a card of another group takes the status of that group.
  drop('a', 'd', true);
  assert.deepEqual(calls.at(-1), ['move', 'a', 'active']);
  // A plan dropped on the empty part of its own group goes to the end of the group.
  calls.length = 0;
  group('a', 'planning');
  const asked = calls.find((call) => call[0] === '/plan-order')[1];
  assert.deepEqual([asked.status, JSON.parse(JSON.stringify(asked.ids))], ['planning', ['b', 'c', 'a']]);
  group('a', 'active');
  assert.deepEqual(calls.at(-1), ['move', 'a', 'active']);
  // A card takes a plan dropped on it, so the group around does not take it again; a requirement dropped on a card still moves to the plan.
  const card = vm.runInNewContext(`(${partOf('function dropTarget(attributes, id) {', '}')})`, { ...context, PLAN_TYPE: 'application/x-asdm-plan', draggedRequirement: () => ({ code: 'REQ001', backlog: null }), moveTo: (code) => calls.push(['moveTo', code]) });
  const classes = new Set();
  const element = { classList: { add: (...names) => names.forEach((name) => classes.add(name)), remove: (...names) => names.forEach((name) => classes.delete(name)), toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) }, getBoundingClientRect: () => ({ top: 100, height: 40 }), contains: () => false };
  let stopped = 0;
  const event = { dataTransfer: { types: ['application/x-asdm-plan', 'text/plain'], getData: () => 'c', dropEffect: '' }, preventDefault() {}, stopPropagation() { stopped += 1; }, currentTarget: element, clientY: 110 };
  const target = card({ class: 'plan-card' }, 'b');
  target.ondragover(event);
  // The pointer is in the upper half of the card: the card says the plan would land above it.
  assert.deepEqual([...classes], ['is-drop-before']);
  target.ondrop(event);
  assert.equal(stopped, 1);
  assert.deepEqual([...classes], []);
  target.ondrop({ ...event, dataTransfer: { types: ['text/plain'], getData: () => 'REQ001', dropEffect: '' }, clientY: 140 });
  assert.deepEqual(calls.at(-1), ['moveTo', 'REQ001']);
});

test('页面：a message carries the picture of its kind — success, failure, warning, tip and info —, a message that states failure alone is a failure and one that states nothing is a success; the hint of the picked entries names the count and the copy shortcut of the system, stands while entries are picked and raises a message above it (Plan decision 112)', () => {
  const icons = vm.runInNewContext(`${source.match(/^const TOAST_ICONS = .*$/m)[0]}\nTOAST_ICONS`, {});
  assert.deepEqual(JSON.parse(JSON.stringify(icons)), { success: 'check', failure: 'error', warning: 'warning', tip: 'tip', info: 'info' });
  // Every picture the kinds name is drawn among the icons of the page.
  const names = [...source.slice(source.indexOf('const ICONS = {'), source.indexOf('const FOLD_VIEWS')).matchAll(/^\s+'?([a-zA-Z]+)'?: \[/gm)].map((found) => found[1]);
  for (const icon of Object.values(icons)) assert.ok(names.includes(icon), `the page has no icon ${icon}`);
  // The shortcut of the system: ⌘C on a Mac, Ctrl+C elsewhere.
  for (const [platform, data, expected] of [['MacIntel', undefined, '⌘C'], ['Win32', undefined, 'Ctrl+C'], ['', 'macOS', '⌘C'], ['Linux x86_64', 'Linux', 'Ctrl+C']]) {
    const shortcut = vm.runInNewContext(`${source.match(/^const ON_MAC = .*$/m)[0]}\n${source.match(/^const copyShortcut = .*$/m)[0]}\ncopyShortcut`, { navigator: { platform, userAgentData: data === undefined ? undefined : { platform: data } } });
    assert.equal(shortcut(), expected);
  }
  // The toast: a message of each kind with its picture, a failure twice as long, and raised above the hint while the hint stands.
  const nodes = { toast: { hidden: true, classes: new Set(), children: [], replaceChildren(...children) { this.children = children; }, classList: { toggle: (name, on) => (on ? nodes.toast.classes.add(name) : nodes.toast.classes.delete(name)) } }, 'pick-hint': { hidden: true, classes: new Set(), children: [], replaceChildren(...children) { this.children = children; } } };
  let timer = null;
  const context = vm.createContext({ ICONS: new Proxy({}, { get: (_, name) => `icon:${name}` }), svgIcon: (shape) => shape, find: (selector) => nodes[selector.match(/testid=([\w-]+)/)[1]], modal: { open: false }, state: { picked: new Set() }, t: (key, args) => `${key}:${JSON.stringify(args)}`, clearTimeout: () => {}, setTimeout: (run, ms) => { timer = ms; } });
  context.toastTimer = null;
  context.TOAST_ICONS = icons;
  const toast = vm.runInNewContext(`(${partOf('function toast(message, { failure = false, kind } = {}) {', '}')})`, context);
  const hint = vm.runInNewContext(`(${partOf('function updatePickHint() {', '}')})`, context);
  const copyShortcut = vm.runInNewContext(`${source.match(/^const ON_MAC = .*$/m)[0]}\n${source.match(/^const copyShortcut = .*$/m)[0]}\ncopyShortcut`, { navigator: { platform: 'MacIntel' } });
  context.copyShortcut = copyShortcut;
  context.pickHintShown = vm.runInNewContext(`${source.match(/^const pickHintShown = .*$/m)[0]}\npickHintShown`, context);
  toast('done', {});
  assert.deepEqual([nodes.toast.children, nodes.toast.classes.has('is-failure'), timer], [['icon:check', 'done'], false, 2500]);
  toast('no', { failure: true });
  assert.deepEqual([nodes.toast.children, nodes.toast.classes.has('is-failure'), timer], [['icon:error', 'no'], true, 6000]);
  toast('careful', { kind: 'warning' });
  assert.deepEqual([nodes.toast.children, nodes.toast.classes.has('is-failure')], [['icon:warning', 'careful'], false]);
  toast('a tip', { kind: 'tip' });
  assert.deepEqual(nodes.toast.children, ['icon:tip', 'a tip']);
  toast('fyi', { kind: 'info' });
  assert.deepEqual(nodes.toast.children, ['icon:info', 'fyi']);
  // The hint stands while entries are picked, names the count and the shortcut, and hides when none is picked or the modal window is open.
  hint();
  assert.deepEqual([nodes['pick-hint'].hidden, nodes.toast.classes.has('is-raised')], [true, false]);
  context.state.picked.add('TASK1.1');
  context.state.picked.add('STEP1.1.1');
  hint();
  assert.deepEqual([nodes['pick-hint'].hidden, nodes['pick-hint'].children, nodes.toast.classes.has('is-raised')], [false, ['icon:copy', 'pickedHint:{"count":2,"key":"⌘C"}'], true]);
  context.modal.open = true;
  hint();
  assert.equal(nodes['pick-hint'].hidden, true);
  context.modal.open = false;
  context.state.picked.clear();
  hint();
  assert.equal(nodes['pick-hint'].hidden, true);
  // The words of the hint exist in both languages, with the count and the key in them.
  for (const lang of ['zh-CN', 'en-US']) assert.match(readJson(`${lang}.json`).pickedHint, /\{count\}.*\{key\}/);
  assert.match(readFileSync(new URL('../board/index.html', import.meta.url), 'utf8'), /data-testid="pick-hint"/);
});

/** What the page needs to read the entries under an entry (Plan decision 116): the declarations of the page and the state they read, around a tree the service stated down to its features. */
function onDemandContext({ steps, fail = false } = {}) {
  const byStatus = (todo) => ({ todo, doing: 0, blocked: 0, cancelled: 0, done: 0 });
  const tasks = [
    { id: 't1', code: 'TASK1.1', status: 'todo', byStatus: byStatus(1) },
    { id: 't2', code: 'TASK1.2', status: 'done', byStatus: byStatus(0) },
  ];
  // The features as the service states them before the tasks under them were read: no `tasks`, but what stands under them by status and the progress summed.
  const open = { id: 'ft1', code: 'FT01', status: 'doing', byStatus: byStatus(2), progress: { tasks: 2, tasksDone: 0, steps: 1, stepsDone: 0 } };
  const folded = { id: 'ft2', code: 'FT02', status: 'doing', byStatus: byStatus(1), progress: { tasks: 1, tasksDone: 0, steps: 0, stepsDone: 0 } };
  const bare = { id: 'ft3', code: 'FT03', status: 'todo', byStatus: byStatus(0), progress: { tasks: 0, tasksDone: 0, steps: 0, stepsDone: 0 } };
  const first = { id: 'r1', code: 'REQ001', status: 'doing', features: [open, folded, bare], hotfixes: [] };
  const second = { id: 'r2', code: 'REQ002', status: 'todo', features: [], hotfixes: [] };
  // What the service answers: the tasks under the first feature and the steps under its first task.
  const answer = { FT01: tasks, 'TASK1.1': steps, FT09: tasks };
  const calls = [];
  let renders = 0;
  let failing = fail;
  const state = { tree: { requirements: [first, second] }, planHidden: new Set(), treeHidden: new Set(), reviewHidden: new Set(), revealed: new Set(), overrides: new Map([['FT02', false]]), foldMode: 'none', batches: 1, scrollMode: 'auto', browser: false, doc: null, filesOpen: new Set(), rowMenu: null, children: { wanted: new Map(), loading: new Set(), failed: new Map(), asked: new Set(), pendingRender: false } };
  const context = {
    state, h: fakeH, inPlan: () => [first, second],
    SECTION_ORDER: ['doing', 'todo'], REQUIREMENT_STATUSES: ['todo', 'doing', 'done', 'blocked', 'cancelled'],
    t: (key, args) => `${key}:${JSON.stringify(args ?? {})}`,
    api: async (path) => {
      calls.push(path);
      if (failing) throw new Error('the service is away');
      const parents = new URL(path, 'http://board').searchParams.get('parents');
      return { children: Object.fromEntries((parents === null ? [] : parents.split(',')).filter((code) => answer[code] !== undefined).map((code) => [code, answer[code]])) };
    },
    render: () => { renders += 1; },
    compareText: (a, b) => (a < b ? -1 : 1),
    svgIcon: (name) => ({ icon: name }),
    ICONS: new Proxy({}, { get: (_, name) => name }),
    statusIcon: () => null,
    readyMark: () => null,
    showDocument: () => {},
    toggleIn: () => {},
    fileNodes: () => [],
    treeModeButton: () => null,
    browserTree: () => null,
    isEcho: () => false,
    toggleBrowser: () => {},
    // The rows of the list of the plan as plain elements; a row that can be folded and stands open has the list under it, as the page draws it.
    requirementRow: (entry) => ({ tag: 'li', attrs: { 'data-code': entry.code, 'data-testid': 'req-row' }, children: [{ tag: 'ol', attrs: {}, children: [] }] }),
    entryRowOf: (item) => ({ tag: 'li', attrs: { 'data-code': item.code, 'data-testid': 'item-row' }, children: item.foldable && item.open ? [{ tag: 'ol', attrs: {}, children: [] }] : [] }),
    appendTo: (parent, child) => { parent.children.push(child); },
    childListOf: (row) => row.children.find((child) => child.tag === 'ol') ?? null,
  };
  for (const declaration of [
    source.match(/^const ALL_SHOWN = .*$/m)[0], source.match(/^const hiddenUnder = .*$/m)[0], source.match(/^const shownEntries = .*$/m)[0], source.match(/^const ownOf = .*$/m)[0],
    source.match(/^const childrenLoaded = .*$/m)[0], source.match(/^const pendingCountOf = .*$/m)[0], source.match(/^const expandableOf = .*$/m)[0], source.match(/^const hasChildren = .*$/m)[0], source.match(/^const BATCH_SIZE = .*$/m)[0],
    partOf('function isFolded(entry) {', '}'), partOf('function topEntries(requirement) {', '}'),
    partOf('function visibleRowsOf(requirement, hidden = state.planHidden) {', '}'), partOf('function planRowsOf(requirements, hidden = state.planHidden) {', '}'), partOf('function orderedRequirements() {', '}'), partOf('function placementOf(item) {', '}'), partOf('function drawPlanRows(order, from, to) {', '}'), partOf('function requirementList(shown) {', '}'),
    'let planList = null;', 'let planLists = new Map();', 'let draggedCode = null;', 'let indexedTree = null;', 'let indexed = new Map();',
    partOf('function entryOf(itemId) {', '}'), partOf('function requirementCodeOf(entry) {', '}'), partOf('function entryUnder(code, requirement, tree = state.tree) {', '}'), partOf('function underKeyOf(parent, requirement) {', '}'), partOf('function attachChildren(requirement, children) {', '}'), partOf('function ensureChildren(entry) {', '}'), partOf('async function flushChildren() {', '}'), partOf('function retryChildren(entry) {', '}'), partOf('function pendingRowOf(entry, depth) {', '}'), partOf('function pendingNodeOf(entry) {', '}'),
    partOf('async function keepChildren(before, after) {', '}'),
    partOf('function foldButton(entry, folded) {', '}'), partOf('function treeNode(entry, level, children = [], { expandable = children.length > 0, opened = false } = {}) {', '}'), source.match(/^const linkedFiles = .*$/m)[0], partOf('function hotfixGroupOf(requirement) {', '}'), partOf('function currentPath(requirement) {', '}'), partOf('function treePane(requirement) {', '}'),
  ]) vm.runInNewContext(declaration, context);
  context.isFolded = vm.runInNewContext(`(${partOf('function isFolded(entry) {', '}')})`, context);
  context.functions = vm.runInNewContext('[requirementList, planRowsOf, orderedRequirements, flushChildren, retryChildren, hasChildren, expandableOf, treePane, keepChildren]', context);
  return { context, state, calls, first, second, open, folded, bare, tasks, answer, renders: () => renders, fail: (value) => { failing = value; } };
}

test('页面：the entries under an entry are read as the entry opens (Plan decision 116) — an entry that holds entries the page does not have yet keeps its way to fold, a line stands under it while they are read, they are asked for once, the rows follow when they came, and a failure is stated with the way to ask again', async () => {
  const { context, state, calls, first, open, folded, bare, tasks, renders, fail } = onDemandContext({ steps: [{ id: 's1', code: 'STEP1.1.1', status: 'todo' }] });
  const [requirementList, planRowsOf, orderedRequirements, flushChildren, retryChildren, hasChildren, expandableOf] = context.functions;
  // `listOf` is the list under a row; `rowsOf` names the rows a list holds.
  const listOf = (row) => row.children.find((child) => child.tag === 'ol');
  const rowsOf = (node) => node.children.filter((child) => child.attrs !== undefined).map((child) => child.attrs['data-testid'] ?? child.attrs['data-code']);
  // The rows as data: the open feature keeps a way to fold although the page holds no task under it yet, and a line to load stands under it; the folded feature has no line; a feature that holds nothing has neither.
  const data = planRowsOf(orderedRequirements(), state.planHidden);
  assert.deepEqual(plain(data.filter((item) => item.depth <= 1 && (item.kind === 'req' ? item.code === 'REQ001' : item.path[0] === 'REQ001')).map((item) => [item.kind, item.code, item.foldable])), [['req', 'REQ001', true], ['entry', 'FT01', true], ['loading', 'FT01', false], ['entry', 'FT02', true], ['entry', 'FT03', false]]);
  assert.deepEqual([hasChildren(open), expandableOf(folded), hasChildren(bare)], [true, true, false]);
  // The list is drawn with its first batch: under the open feature, in the list where the rows of its tasks will stand, a line says the entries are being read; the ask was gathered while the list was drawn, by requirement.
  const list = requirementList(orderedRequirements());
  const entries = listOf(list.children[0]);
  assert.deepEqual([rowsOf(entries), rowsOf(listOf(entries.children[0])), textOf(listOf(entries.children[0]).children[0])], [['item-row', 'item-row', 'item-row'], ['children-loading'], 'childrenLoading:{}']);
  assert.deepEqual([...state.children.wanted.entries()].map(([requirement, codes]) => [requirement, [...codes]]), [['REQ001', ['FT01']]]);
  // The ask is sent when the drawing is done — once — and the entries that came are put under the feature; the page is drawn again then, and nothing more is asked for.
  await flushChildren();
  assert.deepEqual([calls, open.tasks === tasks, renders()], [['/tree/children?req=REQ001&parents=FT01'], true, 1]);
  await flushChildren();
  assert.deepEqual([calls.length, renders()], [1, 1]);
  // Drawn again, the tasks stand under the feature; the task that stands open asks for its own entries — the steps —, and they come in a second call; the row of the task then holds the step.
  const again = requirementList(orderedRequirements());
  const tasksList = listOf(listOf(again.children[0]).children[0]);
  assert.deepEqual([rowsOf(tasksList), rowsOf(listOf(tasksList.children[0]))], [['item-row', 'item-row'], ['children-loading']]);
  await flushChildren();
  assert.deepEqual(calls, ['/tree/children?req=REQ001&parents=FT01', '/tree/children?req=REQ001&parents=TASK1.1']);
  const last = listOf(listOf(listOf(requirementList(orderedRequirements()).children[0]).children[0]).children[0]);
  assert.deepEqual(rowsOf(last), ['item-row']);
  // The service does not answer: the line under the entry states why and offers to ask again; asking again reads the entries.
  const later = { id: 'ft9', code: 'FT09', status: 'todo', byStatus: { todo: 1, doing: 0, blocked: 0, cancelled: 0, done: 0 }, progress: { tasks: 1, tasksDone: 0, steps: 0, stepsDone: 0 } };
  first.features.push(later);
  fail(true);
  requirementList(orderedRequirements());
  const rendersBefore = renders();
  await flushChildren();
  assert.deepEqual([renders(), state.children.failed.has('REQ001|FT09'), calls.length], [rendersBefore + 1, true, 3]);
  const failedRow = byTestid(requirementList(orderedRequirements()), 'children-failed')[0];
  assert.deepEqual([failedRow.attrs['data-code'], textOf(failedRow)], ['FT09', 'childrenFailed:{"message":"the service is away"}retry:{}']);
  fail(false);
  byTestid(failedRow, 'retry-children')[0].attrs.onclick({ stopPropagation() {} });
  await flushChildren();
  assert.deepEqual([later.tasks === tasks, state.children.failed.size, calls.at(-1)], [true, 0, '/tree/children?req=REQ001&parents=FT09']);
  // An entry the answer says nothing of holds nothing from then on: it is not asked for again.
  const gone = { id: 'ft8', code: 'FT08', status: 'todo', byStatus: { todo: 1, doing: 0, blocked: 0, cancelled: 0, done: 0 } };
  first.features.push(gone);
  requirementList(orderedRequirements());
  await flushChildren();
  const asked = calls.length;
  requirementList(orderedRequirements());
  await flushChildren();
  assert.deepEqual([plain(gone.tasks), calls.length], [[], asked]);
  // The words of the line exist in both languages, with the message in the failure.
  for (const lang of ['zh-CN', 'en-US']) assert.deepEqual([/\{message\}/.test(readJson(`${lang}.json`).childrenFailed), readJson(`${lang}.json`).retry.length > 0], [true, true]);
});

test('页面：the compact tree asks for the entries under an entry as it opens; after the workspace is read anew the entries read under an entry are read again for the new tree, or stay as they were when that fails (Plan decision 116)', async () => {
  const steps = [{ id: 's1', code: 'STEP1.1.1', status: 'todo' }];
  const { context, state, calls, first, open, tasks, fail } = onDemandContext({ steps });
  const [, , , flushChildren, , , , treePane, keepChildren] = context.functions;
  // The compact tree asks for the entries under a node as it opens (the list page of a requirement, which asked the same way, is no more — Plan decision 125): with every node folded nothing is asked.
  state.overrides = new Map();
  state.foldMode = 'all';
  const pane = () => treePane(first);
  const nodesOf = (node) => allOf(node).filter((element) => element.tag === 'li' && element.attrs?.['data-testid'] === 'tree-node');
  assert.deepEqual([byTestid(pane(), 'children-loading').length, state.children.wanted.size], [0, 0]);
  // A node that stands open and holds entries the page does not have shows a node that waits and asks, keeping its way to fold; the entries that came are drawn under it.
  state.overrides.set('FT01', true);
  const waitingForTasks = pane();
  const featureNode = nodesOf(waitingForTasks).find((element) => element.attrs['data-code'] === 'FT01');
  assert.deepEqual([byTestid(waitingForTasks, 'children-loading').map(textOf), featureNode.attrs.class.includes('is-folded'), byTestid(featureNode, 'fold').length, [...state.children.wanted.get('REQ001')]], [['childrenLoading:{}'], false, 1, ['FT01']]);
  await flushChildren();
  assert.deepEqual([calls, byTestid(pane(), 'children-loading').length, nodesOf(pane()).filter((element) => element.attrs['data-code'] === 'TASK1.1').length], [['/tree/children?req=REQ001&parents=FT01'], 0, 1]);
  state.overrides.set('FT02', true);
  const waiting = pane();
  const node = nodesOf(waiting).find((element) => element.attrs['data-code'] === 'FT02');
  assert.deepEqual([byTestid(waiting, 'children-loading').map(textOf), node.attrs.class.includes('is-folded'), byTestid(node, 'fold').length, [...state.children.wanted.get('REQ001')]], [['childrenLoading:{}'], false, 1, ['FT02']]);
  // The document of an entry under a folded node is shown: the node stands open for the path, and the entry shown asks for its own entries all the same.
  state.overrides.clear();
  state.children.wanted = new Map();
  state.doc = { code: 'TASK1.1' };
  pane();
  assert.deepEqual([...state.children.wanted.entries()].map(([requirement, codes]) => [requirement, [...codes]]), [['REQ001', ['TASK1.1']]]);
  state.children.wanted = new Map();
  // The workspace is read anew: the new tree holds the features without the tasks; the entries read before are asked for again — the tasks under the feature and the steps under a task in one call — and put under the entries of the new tree.
  const loaded = { ...open, tasks: tasks.map((task) => ({ ...task, steps })) };
  const before = { requirements: [{ ...first, features: [loaded] }] };
  const after = { requirements: [{ ...first, features: [{ ...open }] }] };
  await keepChildren(before, after);
  assert.deepEqual([calls.at(-1), after.requirements[0].features[0].tasks === tasks, after.requirements[0].features[0].tasks[0].steps === steps, after.requirements[0].features[0].tasks[1].steps === steps], ['/tree/children?req=REQ001&parents=FT01,TASK1.1,TASK1.2', true, true, true]);
  // When the call fails, what was read before stands under the entries of the new tree as it was.
  fail(true);
  const again = { requirements: [{ ...first, features: [{ ...open }] }] };
  await keepChildren(before, again);
  assert.deepEqual([again.requirements[0].features[0].tasks === loaded.tasks, again.requirements[0].features[0].tasks[0].steps === steps], [true, true]);
});

test('页面：the numbers of a feature the page holds no entries under come from what the service summed — the column of its tasks, the tasks of the workspace and the duration of a requirement (Plan decision 116)', () => {
  const context = { h: fakeH, state: { tree: { requirements: [{ code: 'REQ001', reserved: false, features: [{ code: 'FT01', progress: { tasks: 3, tasksDone: 1 }, byStatus: { todo: 2, doing: 0, blocked: 0, cancelled: 0, done: 1 } }], hotfixes: [] }, { code: 'REQ002', reserved: false, features: [{ code: 'FT01', tasks: [{ code: 'TASK2.1', status: 'done' }, { code: 'TASK2.2', status: 'cancelled' }] }] }], usage: { turns: 0 } }, backlogs: [] }, t: (key) => key, tokensStat: () => ({ label: 'tokens', value: '0' }), hoursText: String, daysText: String, workOfWorkspace: () => ({ hours: 0, firstStartedAt: null }) };
  for (const declaration of [partOf('function taskCell(entry, level) {', '}'), partOf('function numbersOf(entry, level) {', '}'), partOf('function workOf(requirement) {', '}'), partOf('function workspaceStats() {', '}'), source.match(/^const doneOf = .*$/m)[0], source.match(/^const liveOf = .*$/m)[0]]) vm.runInNewContext(declaration, context);
  const [taskCell, numbersOf, workOf, workspaceStats] = vm.runInNewContext('[taskCell, numbersOf, workOf, workspaceStats]', context);
  // A feature the page holds no tasks under: its column states what the service summed; a requirement counts its tasks from the features alike.
  const feature = context.state.tree.requirements[0].features[0];
  assert.deepEqual([taskCell(feature, 'ft').attrs.title, numbersOf(feature, 'ft').tasks], ['tasks', '1/3']);
  assert.equal(workspaceStats().find(([name]) => name === 'task')[2], 5);
  // A feature the service summed nothing for is counted on the page the same way: a task that was cancelled is no part of the progress (Plan decision 122), while the count of the tasks of the workspace still holds it.
  const counted = context.state.tree.requirements[1].features[0];
  assert.deepEqual([taskCell(counted, 'ft').attrs.title, numbersOf(counted, 'ft').tasks], ['tasks', '1/1']);
  // The duration of a requirement counts from the start the service summed; without that, from the tasks the page holds.
  assert.deepEqual([workOf({ code: 'REQ001', worked: 1, firstStartedAt: '2026-01-02T03:04:05.000Z', features: [] }).firstStartedAt, workOf({ code: 'REQ002', worked: 1, features: [], hotfixes: [{ code: 'HOTFIX1', startedAt: '2026-02-03T04:05:06.000Z' }] }).firstStartedAt], ['2026-01-02T03:04:05.000Z', '2026-02-03T04:05:06.000Z']);
});

test('页面：the page of a requirement is the reading view alone — the route of a requirement opens its Plan, a requirement without a Plan has a note in place of the document, the toolbar has no filters and no way back to a list, and closing the document goes to the plan page (Plan decision 125)', async () => {
  const plan = '.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md';
  const withPlan = { code: 'REQ001', path: '.asdm/workspace/backlogs/REQ001', reserved: false, plan };
  const bare = { code: 'REQ002', path: '.asdm/workspace/backlogs/REQ002', reserved: false, plan: null };
  const calls = [];
  const state = { tree: { requirements: [withPlan, bare] }, selected: null, doc: null, page: 'TASK1.1', properties: new Map(), children: { asked: new Set() }, browser: false, docRoom: 0, outlineFolded: false };
  const context = {
    state, h: fakeH, t: (key) => key,
    // The ways of the page and of reading a document are replaced by notes of their calls.
    putDocument: (entry) => { calls.push(['put', entry.path]); state.doc = { path: entry.path, code: entry.code, text: undefined }; return false; },
    loadDocument: (doc) => calls.push(['load', doc.path]),
    revokeImages: () => calls.push(['revoke']),
    showView: (view, options) => calls.push(['view', view, options.route]),
    readRoute: () => ({ code: 'REQ001', entry: null }),
    isActivityRoute: () => false,
    docParam: () => null,
    findEntry: () => null,
    showPath: async () => {},
    toast: (message, options) => calls.push(['toast', message, options.failure]),
    rememberedPlan: () => null, planParam: () => null, resetBatches: () => {}, load: async () => {},
    // The controls of the toolbar are drawn as plain elements; what they do is not asked here.
    foldButtonIcon: (icon, key, mode) => ({ tag: 'button', attrs: { 'data-fold': key } }),
    nextControl: () => ({ tag: 'div', attrs: { 'data-testid': 'next-wrap' } }),
    triggerAction: () => {},
    svgIcon: () => null,
    ICONS: {},
    exportControl: () => ({ tag: 'div', attrs: { 'data-testid': 'export-wrap' } }),
    copyPath: () => {},
    toggleBrowser: () => {},
    isEcho: () => false,
    openPlanOf: () => {},
    emptyNote: (text) => ({ tag: 'p', attrs: { class: 'empty-note' }, children: [text] }),
    treePane: () => ({ tag: 'aside', attrs: { 'data-testid': 'tree-pane' }, children: [] }),
    paneResizer: () => ({ tag: 'div', attrs: { class: 'resizer' }, children: [] }),
    window: { location: { pathname: '/requirements/REQ001', search: '' } },
    URLSearchParams,
  };
  for (const declaration of [partOf('function openPlanInReadingView(requirement) {', '}'), partOf('function missingPlanPane() {', '}'), partOf('function detailView(requirement) {', '}'), partOf('function readingView(requirement) {', '}'), partOf('function requirementToolbar(requirement) {', '}'), ].slice(0, 5)) vm.runInNewContext(declaration, context);
  vm.runInNewContext(partOf('function showRoute(line = undefined, route = readRoute(window.location.pathname)) {', '}'), context);
  // The page of a requirement: the head, the toolbar and the reading view — whatever document is shown; the list of the entries in sections is gone.
  assert.match(partOf('function detailView(requirement) {', '}'), /requirementToolbar\(requirement\),\s*readingView\(requirement\),/);
  assert.doesNotMatch(partOf('function detailView(requirement) {', '}'), /entrySections|state\.doc === null/);
  const toolbar = context.requirementToolbar(withPlan).children;
  const testids = toolbar.filter((part) => part?.attrs !== undefined).map((part) => part.attrs['data-testid'] ?? part.attrs.class);
  assert.deepEqual([toolbar.length, testids], [8, ['icon-group', 'next-wrap', 'action-button', 'spacer', 'open-plan', 'copy-plan-path', 'export-wrap', 'file-browser']]);
  assert.equal(source.includes("'back-to-list'"), false);
  assert.equal(source.includes('backToList('), false);
  // A requirement without a Plan: the tree at the left and a note in place of the document, and no outline.
  const note = context.missingPlanPane();
  assert.deepEqual([note.attrs['data-testid'], textOf(note)], ['doc-pane', 'noPlanDocument']);
  state.doc = null;
  const view = context.readingView(bare);
  assert.deepEqual([view.children.length, view.children[2].attrs['data-testid'], textOf(view.children[2])], [3, 'doc-pane', 'noPlanDocument']);
  // Opening a requirement puts its Plan in the reading view and reads it; shown already, nothing is read again.
  calls.length = 0;
  context.openPlanInReadingView(withPlan);
  assert.deepEqual(calls, [['put', plan], ['load', plan]]);
  calls.length = 0;
  context.openPlanInReadingView(withPlan);
  assert.deepEqual(calls, []);
  // A requirement without a Plan keeps no document.
  calls.length = 0;
  context.openPlanInReadingView(bare);
  assert.deepEqual([calls, state.doc], [[['revoke']], null]);
  // The route of a requirement opens its Plan before the view is drawn, and writes the address of the requirement.
  calls.length = 0;
  state.selected = null;
  state.doc = null;
  state.page = 'TASK9.9';
  context.showRoute();
  assert.deepEqual([calls, state.selected, state.page], [[['put', plan], ['load', plan], ['view', 'detail', 'replace']], 'REQ001', null]);
  // A requirement without a Plan opens its page without a document; a document read before is let go of.
  calls.length = 0;
  state.doc = { path: 'other.md' };
  context.readRoute = () => ({ code: 'REQ002', entry: null });
  context.showRoute();
  // The document read before is let go of, and so are its images, twice over: by the route and by the opening without a Plan.
  assert.deepEqual([calls, state.doc], [[['revoke'], ['revoke'], ['view', 'detail', 'replace']], null]);
  // Closing the document goes to the plan page, as the back button of the head does.
  assert.match(partOf('function documentPane() {', '}'), /docTool\('close-doc', 'close', 'closeDoc', \(event\) => \(isEcho\(event\) \? undefined : backToPlan\(\)\)\)/);
  // The way back to the plan page restores the plan this browser opened last when none is selected.
  assert.match(partOf('function backToPlan() {', '}'), /state\.plan = rememberedPlan\(\);\s*resetBatches\(\);\s*\}\s*showView\('plan'\);/);
  for (const lang of ['zh-CN', 'en-US']) assert.equal(typeof readJson(`${lang}.json`).noPlanDocument, 'string');
});

test('页面：a link inside a document to a Markdown file that is the document of an entry opens the page of that entry; a link to any other Markdown document of the suites — a design, a decision — is opened by its path alone, and nothing asks for the properties of an entry that does not exist (Plan decision 127)', async () => {
  const plan = '.asdm/workspace/backlogs/REQ001/REQ001-Plan-demo.md';
  const design = '.asdm/workspace/backlogs/REQ001/REQ001-Design-overall-plan.md';
  const taskPath = '.asdm/workspace/backlogs/REQ001/FT01/TASK1.1-build-page.md';
  const requirement = { code: 'REQ001', path: '.asdm/workspace/backlogs/REQ001', plan, features: [{ code: 'FT01', path: '.asdm/workspace/backlogs/REQ001/FT01/REQ001-FT01-login.md', tasks: [{ code: 'TASK1.1', path: taskPath, steps: [{ code: 'STEP1.1.1', path: taskPath }] }] }], hotfixes: [{ code: 'HOTFIX1', path: '.asdm/workspace/backlogs/REQ001/hotfix/HOTFIX1-narrow-columns.md' }] };
  const calls = [];
  const context = {
    state: { tree: { requirements: [requirement] }, doc: { path: plan } },
    main: { querySelector: () => null },
    CSS: { escape: (value) => value },
    window: { open: () => calls.push(['window.open']) },
    resolveDocumentPath: (href) => (href.startsWith('./') ? `.asdm/workspace/backlogs/REQ001/${href.slice(2)}` : `.asdm/workspace/backlogs/REQ001/${href}`),
    showDocument: (entry) => calls.push(['showDocument', entry.code]),
    openFile: (path) => calls.push(['openFile', path]),
    api: async () => ({}),
  };
  for (const declaration of [partOf('function entryByDocument(path) {', '}'), partOf('async function followDocumentLink(link) {', '}')]) vm.runInNewContext(declaration, context);
  // The entry whose document lies at a path: the requirement at its Plan, a feature, a task — a step stands in the document of its task —, a Hotfix entry; nothing for a document that is no entry's.
  const byDocument = context.entryByDocument;
  assert.deepEqual([byDocument(plan)?.code, byDocument(taskPath)?.code, byDocument(requirement.hotfixes[0].path)?.code, byDocument(design)], ['REQ001', 'TASK1.1', 'HOTFIX1', null]);
  // A link to a design document: opened by its path — the properties of no entry are asked for, so no request goes out for a code that is a file name.
  calls.length = 0;
  await context.followDocumentLink({ getAttribute: () => './REQ001-Design-overall-plan.md' });
  assert.deepEqual(calls, [['openFile', design]]);
  // A link to the document of an entry: the page of that entry opens, as before.
  calls.length = 0;
  await context.followDocumentLink({ getAttribute: () => 'FT01/TASK1.1-build-page.md' });
  assert.deepEqual(calls, [['showDocument', 'TASK1.1']]);
  // The link no longer passes a file name as the code of an entry.
  assert.doesNotMatch(partOf('async function followDocumentLink(link) {', '}'), /code: path\.split/);
});
