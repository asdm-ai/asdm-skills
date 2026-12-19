// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// A small renderer of Markdown into nodes of the page, for the documents of the requirement suites. It builds elements and text — never HTML — so that a document cannot bring markup of its own; and every block states the line of the source it starts at (`data-line`), so that the page can open a document at one of its entries.
//
// It reads what these documents are written with: headings, paragraphs, quotations, lists with nested lists and checkboxes, tables, fenced code, rules, HTML comments (which show nothing), and inline code, emphasis, links and images. Anything else is shown as it is written.

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(\[[ xX]\]\s+)?(.*)$/;
const ROW = /^\s*\|.*\|\s*$/;
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/;
const QUOTE = /^\s{0,3}> ?/;
// An HTML comment starts on a line of its own and ends on the line that closes it.
const COMMENT_START = /^\s{0,3}<!--/;
const COMMENT_END = /-->/;
const SPACE = /\s/;

function element(tag, line, className) {
  const node = document.createElement(tag);
  if (line !== undefined) node.dataset.line = String(line);
  if (className) node.className = className;
  return node;
}

/**
 * Renders a Markdown document into a fragment. Every block carries the number
 * of the line it starts at in `data-line`; a heading also gets an identifier
 * made of its words, so that a link to `#words` finds it.
 */
export function renderMarkdown(text) {
  const fragment = document.createDocumentFragment();
  const lines = String(text ?? '').split(/\r?\n/);
  const state = { ids: new Map() };
  blocks(fragment, lines, 0, lines.length, state);
  return fragment;
}

/** Reads the blocks between the lines `start` and `end` into `parent`; returns the first line that was not read. */
function blocks(parent, lines, start, end, state) {
  let index = start;
  while (index < end) {
    const line = lines[index];
    const number = index + 1;
    if (line.trim() === '') {
      index += 1;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const pre = element('pre', number);
      const code = element('code', undefined, fence[2] ? `language-${fence[2]}` : undefined);
      let close = index + 1;
      while (close < end && !new RegExp(`^\\s{0,3}${fence[1][0]}{${fence[1].length},}\\s*$`).test(lines[close])) close += 1;
      code.textContent = lines.slice(index + 1, close).join('\n');
      pre.append(code);
      parent.append(pre);
      index = Math.min(close + 1, end);
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const node = element(`h${heading[1].length}`, number);
      node.id = identifier(plainText(heading[2]), state);
      inline(node, heading[2]);
      parent.append(node);
      index += 1;
      continue;
    }
    if (RULE.test(line)) {
      parent.append(element('hr', number));
      index += 1;
      continue;
    }
    if (QUOTE.test(line)) {
      const quote = element('blockquote', number);
      const inner = [];
      let close = index;
      while (close < end && (QUOTE.test(lines[close]) || (lines[close].trim() === '' && QUOTE.test(lines[close + 1] ?? '')))) {
        inner.push(lines[close].replace(QUOTE, ''));
        close += 1;
      }
      blocks(quote, inner, 0, inner.length, state);
      // The lines of the quotation are numbered as in the document.
      quote.querySelectorAll('[data-line]').forEach((node) => {
        node.dataset.line = String(Number(node.dataset.line) + index);
      });
      if (quote.firstElementChild) quote.dataset.line = quote.firstElementChild.dataset.line;
      parent.append(quote);
      index = close;
      continue;
    }
    if (ITEM.test(line)) {
      index = listBlock(parent, lines, index, end, state);
      continue;
    }
    // An HTML comment is a block of its own and shows nothing. It ends on the line that closes it — the line it
    // started on or a later one — and the line after it starts a new block: the progress summary of a Plan
    // stands directly below the marker that opens it, and is a table all the same. What stands after the
    // closing `-->` on that line is no comment and is shown as it is written.
    if (COMMENT_START.test(line)) {
      let close = index;
      while (close < end && !COMMENT_END.test(lines[close])) close += 1;
      if (close < end) {
        const after = lines[close].slice(lines[close].indexOf('-->') + 3).trim();
        if (after !== '') {
          const paragraph = element('p', close + 1);
          paragraph.textContent = after;
          parent.append(paragraph);
        }
      }
      index = Math.min(close + 1, end);
      continue;
    }
    if (ROW.test(line) && index + 1 < end && DELIMITER.test(lines[index + 1])) {
      index = tableBlock(parent, lines, index, end, state);
      continue;
    }
    // A paragraph: the lines up to the next blank line or the next block of another kind — a comment that starts a block of its own ends it as well.
    const paragraph = element('p', number);
    const text = [line.trim()];
    let close = index + 1;
    while (close < end && lines[close].trim() !== '' && !FENCE.test(lines[close]) && !HEADING.test(lines[close]) && !RULE.test(lines[close]) && !QUOTE.test(lines[close]) && !COMMENT_START.test(lines[close])) {
      text.push(lines[close].trim());
      close += 1;
    }
    const joined = text.reduce((whole, part) => whole + joiningSpace(whole, part) + part, '');
    inline(paragraph, joined);
    parent.append(paragraph);
    index = close;
  }
  return index;
}

/** Reads a list with its nested lists into `parent`; returns the first line after the list. */
function listBlock(parent, lines, start, end, state) {
  const first = ITEM.exec(lines[start]);
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const list = element(ordered ? 'ol' : 'ul', start + 1);
  parent.append(list);
  let item = null;
  let index = start;
  while (index < end) {
    const line = lines[index];
    if (line.trim() === '') {
      // A blank line inside the list: the list goes on when the next line is one of its items or a deeper one.
      const next = lines.findIndex((candidate, at) => at > index && candidate.trim() !== '');
      const following = next === -1 ? null : ITEM.exec(lines[next]);
      if (!following || following[1].length < indent) break;
      index = next;
      continue;
    }
    const match = ITEM.exec(line);
    if (match && match[1].length === indent && /\d/.test(match[2]) === ordered) {
      item = element('li', index + 1, match[3] ? 'task' : undefined);
      if (match[3]) {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.disabled = true;
        box.checked = match[3] !== '[ ]';
        item.append(box);
      }
      inline(item, match[4]);
      list.append(item);
      index += 1;
      continue;
    }
    if (match && match[1].length > indent) {
      if (!item) break;
      index = listBlock(item, lines, index, end, state);
      continue;
    }
    // Another item — one of a level above, or of another kind at this level — ends the list; the list above reads it.
    if (match) break;
    // A line of the item that goes on: its text joins the item's.
    if (item) {
      item.append(document.createTextNode(joiningSpace(item.textContent, line.trim())));
      inline(item, line.trim());
      index += 1;
      continue;
    }
    break;
  }
  return index;
}

/** The space between two lines of one paragraph: none between two words of Chinese or Japanese, one elsewhere. */
function joiningSpace(before, after) {
  const farEastern = /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/;
  const last = Array.from(before ?? '').pop() ?? '';
  const first = Array.from(after ?? '')[0] ?? '';
  return farEastern.test(last) || farEastern.test(first) ? '' : ' ';
}

/** Reads a table into `parent`; returns the first line after the table. */
function tableBlock(parent, lines, start, end, state) {
  const cells = (line) => {
    const text = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    const found = [];
    let cell = '';
    for (let at = 0; at < text.length; at += 1) {
      if (text[at] === '\\' && text[at + 1] === '|') {
        cell += '|';
        at += 1;
      } else if (text[at] === '|') {
        found.push(cell.trim());
        cell = '';
      } else {
        cell += text[at];
      }
    }
    found.push(cell.trim());
    return found;
  };
  const align = (delimiter) => (/^:-+:$/.test(delimiter) ? 'center' : /^-+:$/.test(delimiter) ? 'right' : /^:-+$/.test(delimiter) ? 'left' : '');
  const table = element('table', start + 1);
  const head = element('thead');
  const headRow = element('tr', start + 1);
  const aligns = cells(lines[start + 1]);
  cells(lines[start]).forEach((cell, at) => {
    const node = element('th', start + 1);
    inline(node, cell);
    node.style.textAlign = align(aligns[at] ?? '');
    headRow.append(node);
  });
  head.append(headRow);
  const body = element('tbody');
  let index = start + 2;
  while (index < end && ROW.test(lines[index])) {
    const row = element('tr', index + 1);
    cells(lines[index]).forEach((cell, at) => {
      const node = element('td', index + 1);
      inline(node, cell);
      node.style.textAlign = align(aligns[at] ?? '');
      row.append(node);
    });
    body.append(row);
    index += 1;
  }
  table.append(head, body);
  parent.append(table);
  return index;
}

/** The words of a piece of inline Markdown, without its markup — for identifiers. */
function plainText(text) {
  return String(text ?? '').replace(/`([^`]*)`/g, '$1').replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_~]+/g, '');
}

/** An identifier made of the words of a heading; a heading whose words were used before gets a number. */
function identifier(text, state) {
  const base = `h-${Array.from(text.toLowerCase().trim()).filter((character) => /[\p{L}\p{N}\s\-_]/u.test(character)).join('').trim().replace(/\s+/g, '-')}`;
  const count = state.ids.get(base) ?? 0;
  state.ids.set(base, count + 1);
  return count === 0 ? base : `${base}-${count + 1}`;
}

/** The next piece of markup in a piece of text, or `null` when there is none. */
function nextToken(text) {
  let found = null;
  const consider = (candidate) => {
    if (candidate && (found === null || candidate.at < found.at)) found = candidate;
  };
  const linkAt = (at) => {
    const close = text.indexOf('](', at);
    if (close === -1) return null;
    const end = text.indexOf(')', close);
    if (end === -1) return null;
    const target = text.slice(close + 2, end).trim().replace(/\s+"[^"]*"$/, '');
    if (/^\s*$/.test(target)) return null;
    return { content: text.slice(at + 1, close), target, length: end + 1 - at };
  };
  for (let at = 0; at < text.length; at += 1) {
    const character = text[at];
    if (character === '`') {
      const run = /^`+/.exec(text.slice(at))[0];
      const close = text.indexOf(run, at + run.length);
      if (close !== -1) consider({ type: 'code', content: text.slice(at + run.length, close), at, length: close + run.length - at });
      continue;
    }
    if (character === '!' && text[at + 1] === '[') {
      const link = linkAt(at + 1);
      if (link) consider({ type: 'image', content: link.content, target: link.target, at, length: link.length + 1 });
      continue;
    }
    if (character === '[') {
      const link = linkAt(at);
      if (link) consider({ type: 'link', content: link.content, target: link.target, at, length: link.length });
      continue;
    }
    if (character === '<') {
      const address = /^<((?:https?:\/\/)[^>\s]+)>/.exec(text.slice(at));
      if (address) consider({ type: 'link', content: address[1], target: address[1], at, length: address[0].length });
      continue;
    }
    if (character === '*' || character === '_' || character === '~') {
      const doubled = text[at + 1] === character;
      const marker = doubled ? character + character : character;
      // A single tilde is not emphasis; an opening marker is followed by a word character and closed by one.
      if (character === '~' && !doubled) continue;
      if (SPACE.test(text[at + marker.length] ?? ' ')) continue;
      const close = text.indexOf(marker, at + marker.length);
      if (close === -1 || SPACE.test(text[close - 1])) continue;
      if (!doubled && text[close + 1] === character) continue;
      consider({ type: character === '~' ? 'strike' : doubled ? 'strong' : 'emphasis', content: text.slice(at + marker.length, close), at, length: close + marker.length - at });
    }
  }
  return found;
}

/** Writes a piece of inline Markdown into `parent` as elements and text. */
export function inline(parent, text) {
  let rest = String(text ?? '');
  for (;;) {
    const token = nextToken(rest);
    if (!token) break;
    if (token.at > 0) parent.append(document.createTextNode(rest.slice(0, token.at)));
    const content = rest.slice(token.at, token.at + token.length);
    if (token.type === 'code') {
      const code = document.createElement('code');
      code.textContent = token.content;
      parent.append(code);
    } else if (token.type === 'strong') {
      const strong = document.createElement('strong');
      inline(strong, token.content);
      parent.append(strong);
    } else if (token.type === 'emphasis') {
      const emphasis = document.createElement('em');
      inline(emphasis, token.content);
      parent.append(emphasis);
    } else if (token.type === 'strike') {
      const strike = document.createElement('del');
      inline(strike, token.content);
      parent.append(strike);
    } else if (token.type === 'link') {
      const link = document.createElement('a');
      link.href = token.target;
      // An address of another site opens in a new tab; a document of the suites is handled by the page.
      if (/^https?:\/\//i.test(token.target)) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      } else {
        link.dataset.document = '';
      }
      inline(link, token.content);
      parent.append(link);
    } else if (token.type === 'image') {
      const image = document.createElement('img');
      image.alt = token.content;
      image.dataset.source = token.target;
      parent.append(image);
    }
    rest = rest.slice(token.at + token.length);
  }
  if (rest !== '') parent.append(document.createTextNode(rest));
}
