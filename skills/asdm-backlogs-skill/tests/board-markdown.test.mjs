// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The renderer of the documents on the page (`board/markdown.js`), run without a browser: what it makes of
// the progress summary of a Plan, whose table stands directly below the marker that opens it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PROGRESS_END, PROGRESS_START, writeProgress } from '../scripts/lib/progress.mjs';

/** A text node: its data. */
class Text {
  constructor(data) {
    this.data = String(data);
  }

  get textContent() {
    return this.data;
  }
}

/** The least of an element that the renderer needs: its children, the properties it sets and a search below it. */
class Element {
  constructor(tag) {
    this.tag = tag.toUpperCase();
    this.childNodes = [];
    this.dataset = {};
    this.style = {};
    this.attributes = {};
  }

  append(...nodes) {
    for (const node of nodes) this.childNodes.push(typeof node === 'string' ? new Text(node) : node);
  }

  get children() {
    return this.childNodes.filter((node) => node instanceof Element);
  }

  get firstElementChild() {
    return this.children[0] ?? null;
  }

  set textContent(value) {
    this.childNodes = [new Text(value)];
  }

  get textContent() {
    return this.childNodes.map((node) => node.textContent).join('');
  }

  set className(value) {
    this.attributes.class = String(value);
  }

  get className() {
    return this.attributes.class ?? '';
  }

  querySelectorAll(selector) {
    const found = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matches(child, selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
}

/** `[data-line]` names a property of the dataset, `.name` a class and anything else a tag. */
function matches(element, selector) {
  if (selector === '[data-line]') return 'line' in element.dataset;
  if (selector.startsWith('.')) return element.className.split(/\s+/).includes(selector.slice(1));
  return element.tag === selector.toUpperCase();
}

const { renderMarkdown } = await import('../board/markdown.js');

/** Renders `text` into the document of the test and returns the elements of its top level. */
function render(text) {
  globalThis.document = {
    createDocumentFragment: () => new Element('#fragment'),
    createElement: (tag) => new Element(tag),
    createTextNode: (data) => new Text(data),
  };
  return renderMarkdown(text).children;
}

/** A requirement suite as `writeProgress` reads it: a feature with its overview and a task with its document, their status, review and title in their frontmatter. */
const suite = {
  path: '.asdm/workspace/backlogs/REQ000',
  features: [
    {
      code: 'FT01',
      path: '.asdm/workspace/backlogs/REQ000/FT01/REQ000-FT01-workspace-standard.md',
      status: 'done',
      data: { title: '工作区标准化', review: 'confirmed' },
      tasks: [{ code: 'TASK1.1', path: '.asdm/workspace/backlogs/REQ000/FT01/TASK1.1-tools-first.md', status: 'todo', data: { title: '先改工具再移目录', review: 'draft' }, steps: [{ status: 'todo' }, { status: 'todo' }] }],
    },
  ],
  hotfixes: [],
};

test('页面：the progress summary of a Plan is a table on the page — the marker directly above it shows nothing', () => {
  // What the command line writes into a Plan: the opening marker, then the table at once, then the closing marker.
  const plan = writeProgress(['# REQ000 Plan', '', '> 执行顺序：特性 1 → 2。', '', PROGRESS_START, PROGRESS_END, '', '其余正文。'].join('\n'), suite, { lang: 'zh-CN' });
  const blocks = render(plan);
  assert.deepEqual(blocks.map((block) => block.tag), ['H1', 'BLOCKQUOTE', 'TABLE', 'P']);
  const [table] = blocks.filter((block) => block.tag === 'TABLE');
  // The table states the line of its header row and each row the line it is written on, so that the page can open a document at an entry.
  assert.equal(table.dataset.line, '6');
  const rows = table.querySelectorAll('tr');
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].children.map((cell) => cell.textContent), ['类型', '编号', '标题', '状态', '评审', '说明']);
  assert.equal(rows[1].dataset.line, '8');
  const [type, code, title, status, review, summary] = rows[1].children;
  assert.deepEqual([type.textContent, code.textContent, status.textContent, review.textContent, summary.textContent], ['特性', 'FT01', '✅ 已完成', '已确认', '已完成任务 0/1']);
  // The title of an entry opens its own document.
  assert.equal(title.querySelectorAll('a')[0]?.textContent, '工作区标准化');
  assert.equal(title.querySelectorAll('a')[0]?.href, 'FT01/REQ000-FT01-workspace-standard.md');
  assert.deepEqual([...rows[2].children].map((cell) => cell.textContent), ['任务', 'TASK1.1', '先改工具再移目录', '⬜ 待开始', '草稿', '已完成步骤 0/2']);
  // The two markers are comments: nothing of them reaches the page.
  assert.doesNotMatch(blocks.map((block) => block.textContent).join('\n'), /backlogs:progress/);
});

test('页面：a comment that runs over several lines ends on the line that closes it; what follows it there is shown as written', () => {
  const blocks = render(['之前', '', '<!-- 第一行', '第二行 --> 之后', '## 标题', '', '   <!-- 缩进的注释 -->', '段落'].join('\n'));
  assert.deepEqual(
    blocks.map((block) => [block.tag, block.textContent]),
    [
      ['P', '之前'],
      ['P', '之后'],
      ['H2', '标题'],
      ['P', '段落'],
    ],
  );
});

test('页面：a comment ends the paragraph before it', () => {
  // A comment starts a block of its own, as a heading or a list does.
  const blocks = render(['段落的第一行', '<!-- note -->', '段落的第二行'].join('\n'));
  assert.deepEqual(
    blocks.map((block) => block.textContent),
    ['段落的第一行', '段落的第二行'],
  );
});

test('页面：a comment inside a fenced block or a span of code is shown as written', () => {
  const blocks = render(['```html', '<!-- in code -->', '```', '', '进度概要写在 `<!-- backlogs:progress:start -->` 之后。'].join('\n'));
  assert.deepEqual(
    blocks.map((block) => block.tag),
    ['PRE', 'P'],
  );
  assert.equal(blocks[0].textContent, '<!-- in code -->');
  const [code] = blocks[1].children;
  assert.equal(code.tag, 'CODE');
  assert.equal(code.textContent, '<!-- backlogs:progress:start -->');
  assert.equal(blocks[1].textContent, '进度概要写在 <!-- backlogs:progress:start --> 之后。');
});
