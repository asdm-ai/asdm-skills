// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The page of the board, read as text: what it does with icons and with the words of its two languages.
// The page runs in a browser; these checks need none — a browser that is not the one the user has
// would show them what it likes and hide what it refuses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../board/app.js', import.meta.url), 'utf8');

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

test('页面：the words of the two languages name the same things', () => {
  const words = vm.runInNewContext(`(${stated('const TEXT = ', '};')})`, {});
  assert.deepEqual(Object.keys(words), ['zh-CN', 'en-US']);
  const keysOf = (value, prefix = '') =>
    Object.entries(value)
      .filter(([, entry]) => typeof entry !== 'function')
      .flatMap(([key, entry]) => (entry !== null && typeof entry === 'object' ? keysOf(entry, `${prefix}${key}.`) : [`${prefix}${key}`]))
      .sort();
  const [chinese, english] = [words['zh-CN'], words['en-US']].map((language) => keysOf(language));
  assert.deepEqual(english, chinese);
  // A text of one language that is a function is one in the other too.
  for (const key of Object.keys(words['zh-CN'])) assert.equal(typeof words['en-US'][key], typeof words['zh-CN'][key], key);
});
