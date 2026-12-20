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

test('页面：a status is stated and never changed — nothing on the page writes a status', () => {
  // The board is for watching the entries change while work goes on: the status of an entry is a label, the status of a step is the picture of a box.
  assert.doesNotMatch(source, /api\('\/status'/);
  assert.doesNotMatch(source, /'data-testid': '(status-button|step-checkbox)'/);
  assert.match(source, /'data-testid': 'status-label'/);
  assert.match(source, /'data-testid': 'step-state'/);
  // Every element that states a status is a span, whatever entry it states it for.
  const labels = [...source.matchAll(/class: `status status-/g)];
  assert.ok(labels.length >= 2, 'the page states the status of a requirement and of an entry');
  for (const label of labels) {
    const opening = source.lastIndexOf('h(', label.index);
    assert.match(source.slice(opening, opening + 24), /^h\(\s*'span'/, 'a status is stated by a span');
  }
});

/** The texts of the page: a file per language under `board/locales/`, named by the code of the language, and the list of the languages. */
const LOCALES = new URL('../board/locales/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, LOCALES), 'utf8'));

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
  assert.match(partOf('function readingView(requirement) {', '}'), /treePane\(requirement\), pane, outlinePane\(/);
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
  assert.equal(columnsOf('.split.is-reading'), '300px minmax(0, 1fr) 264px');
  assert.equal(columnsOf('.split.is-reading.is-outline-folded'), '300px minmax(0, 1fr) 40px');
  // The service refuses styles written into the page — the browser drops them and reports each one —, so the page writes none: a heading of the outline is indented through the attribute that states its level.
  assert.doesNotMatch(source, /[{,]\s*'?style'?\s*:/);
  assert.match(source, /'data-depth': item\.depth/);
  for (const depth of [1, 2]) {
    const rule = new RegExp(`\\.outline-item\\[data-depth='${depth}'\\] > button \\{\\s*padding-left: ${12 + depth * 14}px;`).exec(style);
    assert.ok(rule, `a heading of the level ${depth} is not indented`);
  }
});
