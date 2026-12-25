// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { FrontmatterError, SUPPORTED_SCHEMA, formatFrontmatter, parseDocument, parseFrontmatter, updateDocument } from '../scripts/lib/frontmatter.mjs';

// The order of the keys as a data dictionary states it; a key that is not in it is one the skill does not know.
const ORDER = ['schema', 'kind', 'code', 'title', 'status', 'feature', 'depends_on', 'env'];
const OPTIONS = { order: ORDER };

/** The error a call ends with; the test fails when it does not end with a `FrontmatterError`. */
function refusal(text) {
  try {
    parseDocument(text);
  } catch (error) {
    if (error instanceof FrontmatterError) return error;
    throw error;
  }
  assert.fail(`not refused: ${JSON.stringify(text)}`);
}

/** The error a call ends with; the test fails when there is none. */
function failure(call) {
  try {
    call();
  } catch (error) {
    return error;
  }
  assert.fail('not refused');
}

const BODY = '# TASK1.1：建目录\n\n- [ ] **STEP1.1.1**（static · 建目录）\n  - verify: `echo ok`\n  - expect: ok\n---\n正文里的分隔线，之后没有换行';
const TASK = `---
schema: 1
kind: "task"
code: "TASK1.1"
title: "建目录"
status: "todo"
feature: "FT01"
depends_on:
  - "TASK1.0"
env:
  node: "22.23.1"
---
${BODY}`;

test('a document is split into its frontmatter and its body, and the body is written back byte for byte', () => {
  const document = parseDocument(TASK);
  assert.equal(document.hasFrontmatter, true);
  assert.equal(document.eol, '\n');
  assert.equal(document.data.schema, 1);
  assert.equal(document.data.kind, 'task');
  assert.equal(document.data.status, 'todo');
  assert.deepEqual(document.data.depends_on, ['TASK1.0']);
  assert.deepEqual(document.data.env, { node: '22.23.1' });
  assert.equal(document.body, BODY);
  const written = updateDocument(TASK, { status: 'doing' }, OPTIONS);
  const again = parseDocument(written);
  assert.equal(again.data.status, 'doing');
  assert.equal(again.data.title, '建目录');
  assert.equal(again.body, BODY);
  assert.equal(written.endsWith(BODY), true);
});

test('a document without a frontmatter gets one and keeps its text as the body', () => {
  const text = '# 标题\n\n正文\n';
  const document = parseDocument(text);
  assert.equal(document.hasFrontmatter, false);
  assert.equal(document.data, null);
  assert.equal(document.body, text);
  assert.equal(updateDocument(text, { schema: 1, title: '标题' }, OPTIONS), '---\nschema: 1\ntitle: "标题"\n---\n' + text);
  assert.equal(parseDocument('').data, null);
  assert.equal(updateDocument('', { schema: 1 }, OPTIONS), '---\nschema: 1\n---\n');
});

test('the output is in a fixed form and does not depend on how the input was written', () => {
  const loose = "---\nstatus: todo\ntitle: '建目录'\nschema: 1\nkind: task\n---\nbody";
  const tight = '---\nschema:    1\nkind: "task"\ntitle: "建目录"\nstatus: "todo"\n\n---\nbody';
  const first = updateDocument(loose, null, OPTIONS);
  const second = updateDocument(tight, null, OPTIONS);
  assert.equal(first, second);
  assert.equal(first, '---\nschema: 1\nkind: "task"\ntitle: "建目录"\nstatus: "todo"\n---\nbody');
  // The output written again does not change.
  assert.equal(updateDocument(first, null, OPTIONS), first);
});

test('a key the skill does not know is written as it was read, as long as its value did not change', () => {
  const text = ['---', 'schema: 1', 'future:', '  - kind: odd', '    value: 1.10', '  - 007', "note: it's kept", '---', 'body'].join('\n');
  const written = updateDocument(text, { schema: 1 }, OPTIONS);
  assert.equal(written, text);
  // What the value was is what it reads as: a number that is not written the way this skill writes it stays text.
  const { data } = parseDocument(written);
  assert.deepEqual(data.future, [{ kind: 'odd', value: '1.10' }, '007']);
  assert.equal(data.note, "it's kept");
  // A key the skill does not know whose value changes is written in the fixed form, after the keys it knows.
  const changed = updateDocument(text, { status: 'doing', note: 'changed "now"' }, OPTIONS);
  assert.equal(changed, ['---', 'schema: 1', 'status: "doing"', 'future:', '  - kind: odd', '    value: 1.10', '  - 007', 'note: "changed \\"now\\""', '---', 'body'].join('\n'));
});

test('an anchor is refused with the line of the document', () => {
  const error = refusal('---\nschema: 1\ntitle: &name "x"\n---\n');
  assert.equal(error.code, 'outside_subset');
  assert.equal(error.line, 3);
  assert.match(error.message, /anchor/);
});

test('an alias is refused with the line of the document', () => {
  const error = refusal('---\nschema: 1\nbase: "x"\ncopy: *base\n---\n');
  assert.equal(error.code, 'outside_subset');
  assert.equal(error.line, 4);
  assert.match(error.message, /alias/);
});

test('a tag is refused with the line of the document', () => {
  const error = refusal('---\nschema: 1\ntitle: !!str plain\n---\n');
  assert.equal(error.code, 'outside_subset');
  assert.equal(error.line, 3);
  assert.match(error.message, /tag/);
});

test('a value on several lines is refused with the line it is on', () => {
  for (const [text, code, line] of [
    ['---\nschema: 1\nnotes: |\n  line one\n  line two\n---\n', 'outside_subset', 3],
    ['---\nschema: 1\nnotes: >-\n  folded\n---\n', 'outside_subset', 3],
    ['---\nschema: 1\ntitle: a title\n  that goes on\n---\n', 'multiline', 4],
    ['---\nschema: 1\ntitle: "not closed\n---\n', 'multiline', 3],
    ['---\nschema: 1\ntitle:\n  a value on the line below the key\n---\n', 'multiline', 4],
    ['---\nlist:\n  - one\n    two\n---\n', 'multiline', 4],
  ]) {
    const error = refusal(text);
    assert.equal(error.code, code, JSON.stringify(text));
    assert.equal(error.line, line, JSON.stringify(text));
  }
});

test('a document of a newer schema is read but not written', () => {
  assert.equal(SUPPORTED_SCHEMA, 1);
  const text = `---\nschema: ${SUPPORTED_SCHEMA + 1}\nstatus: "todo"\nextra: "of a newer skill"\n---\nbody\n`;
  assert.equal(parseDocument(text).data.status, 'todo');
  const error = failure(() => updateDocument(text, { status: 'done' }, OPTIONS));
  assert.equal(error instanceof FrontmatterError, true);
  assert.equal(error.code, 'schema_too_new');
  assert.equal(error.line, null);
  // The schema this skill writes is written.
  assert.equal(updateDocument('---\nschema: 1\nstatus: "todo"\n---\n', { status: 'done' }, OPTIONS), '---\nschema: 1\nstatus: "done"\n---\n');
});

test('a document with CRLF line endings keeps every byte of its body', () => {
  const body = '# 标题\r\n\r\nline\r\n';
  const text = `---\r\nschema: 1\r\ntitle: "t"\r\n---\r\n${body}`;
  const document = parseDocument(text);
  assert.equal(document.eol, '\r\n');
  assert.equal(document.body, body);
  assert.equal(updateDocument(text, { title: 'changed' }, OPTIONS), '---\r\nschema: 1\r\ntitle: "changed"\r\n---\r\n' + body);
  // A body with line endings of both kinds is not touched.
  const mixed = '---\nschema: 1\n---\na\r\nb\nc\r\n';
  assert.equal(updateDocument(mixed, { schema: 1 }, OPTIONS), mixed);
  // A document without a frontmatter gets one with its own line ending.
  assert.equal(updateDocument('a\r\nb\r\n', { schema: 1 }, OPTIONS), '---\r\nschema: 1\r\n---\r\na\r\nb\r\n');
  // The closing fence without a line break after it: the body is empty.
  assert.equal(parseDocument('---\r\nschema: 1\r\n---').body, '');
});

test('scalars are read: quoted strings with their escapes, plain scalars, numbers, booleans and null', () => {
  const { data } = parseFrontmatter([
    'double: "a \\"quote\\", a \\\\ backslash, a tab\\t, \\u4e2d\\u6587, \\x41 and a slash \\/"',
    "single: 'it''s kept: as is (a \\\\ is a character)'",
    'plain: todo',
    'integer: 42',
    'negative: -7',
    'zero: 0',
    'decimal: 1.5',
    'not_a_number: 1.10',
    'leading_zero: 007',
    'yes: true',
    'no: false',
    'nothing: null',
    'empty: ""',
    'url: https://example.com/x',
    'commit: 3817dc8',
  ].join('\n'));
  assert.equal(data.double, 'a "quote", a \\ backslash, a tab\t, 中文, A and a slash /');
  assert.equal(data.single, "it's kept: as is (a \\\\ is a character)");
  assert.equal(data.plain, 'todo');
  assert.equal(data.integer, 42);
  assert.equal(data.negative, -7);
  assert.equal(data.zero, 0);
  assert.equal(data.decimal, 1.5);
  assert.equal(data.not_a_number, '1.10');
  assert.equal(data.leading_zero, '007');
  assert.equal(data.yes, true);
  assert.equal(data.no, false);
  assert.equal(data.nothing, null);
  assert.equal(data.empty, '');
  assert.equal(data.url, 'https://example.com/x');
  assert.equal(data.commit, '3817dc8');
  // A key without a value reads as null; an empty block reads as an empty mapping.
  assert.equal(parseFrontmatter('key:\n').data.key, null);
  assert.deepEqual(parseFrontmatter('').data, {});
  // An escape that is not supported is refused with its line.
  const error = failure(() => parseFrontmatter('title: "a \\q escape"', { firstLine: 10 }));
  assert.equal(error.line, 10);
});

test('a string is written in double quotes on one line and reads back the same', () => {
  const value = 'say "hi" \\ \n\t\u0000\u0085\u2028 😀 中文';
  const written = formatFrontmatter({ title: value }, OPTIONS);
  assert.equal(written, '---\ntitle: "say \\"hi\\" \\\\ \\n\\t\\u0000\\u0085\\u2028 😀 中文"\n---\n');
  assert.equal(parseDocument(written).data.title, value);
  assert.equal(formatFrontmatter({ schema: 1, estimate_hours: 1.5, nothing: null, flag: false }, OPTIONS), '---\nschema: 1\nestimate_hours: 1.5\nnothing: null\nflag: false\n---\n');
});

test('lists and nested mappings are read and written', () => {
  const text = [
    '---',
    'depends_on:',
    '  - "FT04C"',
    '  - "FT04D"',
    'env:',
    '  node: "22.23.1"',
    '  codebuddy: "2.1913"',
    'ports:',
    '  board: 5279',
    'baseline:',
    '  repo: asdm-skills',
    '  commit: 3817dc8',
    'items:',
    '  - name: one',
    '    value: 1',
    '  - name: two',
    '    tags:',
    '      - a',
    '      - b',
    '  - - x',
    '    - y',
    '  -',
    '---',
    '',
  ].join('\n');
  const { data } = parseDocument(text);
  assert.deepEqual(data.depends_on, ['FT04C', 'FT04D']);
  assert.deepEqual(data.env, { node: '22.23.1', codebuddy: '2.1913' });
  assert.deepEqual(data.ports, { board: 5279 });
  assert.deepEqual(data.baseline, { repo: 'asdm-skills', commit: '3817dc8' });
  assert.deepEqual(data.items, [{ name: 'one', value: 1 }, { name: 'two', tags: ['a', 'b'] }, ['x', 'y'], null]);
  // The keys of a nested mapping are written in alphabetical order.
  const written = formatFrontmatter({ ...data, items: undefined }, { order: [...ORDER, 'ports', 'baseline'] });
  assert.equal(written, [
    '---',
    'depends_on:',
    '  - "FT04C"',
    '  - "FT04D"',
    'env:',
    '  codebuddy: "2.1913"',
    '  node: "22.23.1"',
    'ports:',
    '  board: 5279',
    'baseline:',
    '  commit: "3817dc8"',
    '  repo: "asdm-skills"',
    '---',
    '',
  ].join('\n'));
  // Every shape of a list is written in a form that reads back as the same list.
  const items = [{ name: 'one', value: 1 }, { name: 'two', tags: ['a', 'b'] }, [['x'], ['y']], [], {}];
  const list = formatFrontmatter({ items }, { order: ['items'] });
  assert.equal(list, ['---', 'items:', '  - name: "one"', '    value: 1', '  - name: "two"', '    tags:', '      - "a"', '      - "b"', '  - - - "x"', '    - - "y"', '  - []', '  - {}', '---', ''].join('\n'));
  assert.deepEqual(parseDocument(list).data.items, items);
});

test('a key that appears twice is refused', () => {
  const error = refusal('---\nstatus: "todo"\nstatus: "done"\n---\n');
  assert.equal(error.code, 'duplicate_key');
  assert.equal(error.line, 3);
});

test('what is outside the subset is refused with its line: comments, brackets, tabs, a list at the top level', () => {
  for (const [text, code, line] of [
    ['---\n# a comment\nschema: 1\n---\n', 'outside_subset', 2],
    ['---\nschema: 1 # a comment\n---\n', 'outside_subset', 2],
    ['---\ndepends_on: ["FT04C", "FT04D"]\n---\n', 'outside_subset', 2],
    ['---\nenv: { node: "22" }\n---\n', 'outside_subset', 2],
    ['---\nenv:\n\tnode: "22"\n---\n', 'tab', 3],
    ['---\n- one\n- two\n---\n', 'syntax', 2],
    ['---\n  schema: 1\n---\n', 'indentation', 2],
    ['---\nschema: 1\n', 'unclosed', 1],
    ['---\nschema: 1\ntitle: "fine" junk\n---\n', 'syntax', 3],
    ['---\nschema: 1\ntitle: a: b\n---\n', 'syntax', 3],
    ['---\nschema: 1\nlist:\n  - one\n  two: 2\n---\n', 'syntax', 5],
    ['---\nschema: 1\nlist:\n  - one\n  - two\n mapping: 1\n---\n', 'indentation', 6],
    ['---\n__proto__: 1\n---\n', 'syntax', 2],
  ]) {
    const error = refusal(text);
    assert.equal(error.code, code, JSON.stringify(text));
    assert.equal(error.line, line, JSON.stringify(text));
  }
});

test('values that cannot be written are refused', () => {
  assert.throws(() => formatFrontmatter({ when: new Date() }, OPTIONS), TypeError);
  assert.throws(() => formatFrontmatter({ number: Number.NaN }, OPTIONS), TypeError);
  assert.throws(() => formatFrontmatter({ number: 1e21 }, OPTIONS), TypeError);
  assert.throws(() => formatFrontmatter({ 'not a key': 1 }, OPTIONS), TypeError);
  assert.throws(() => formatFrontmatter(JSON.parse('{"__proto__": 1}'), OPTIONS), TypeError);
  assert.throws(() => formatFrontmatter(['a'], OPTIONS), TypeError);
  // A key without a value is left out.
  assert.equal(formatFrontmatter({ schema: 1, gone: undefined }, OPTIONS), '---\nschema: 1\n---\n');
  assert.equal(formatFrontmatter({}, OPTIONS), '---\n---\n');
  assert.equal(formatFrontmatter({ env: {} }, OPTIONS), '---\nenv: {}\n---\n');
});

test('the changes can be a function that works on a copy of the frontmatter', () => {
  const text = '---\nschema: 1\nenv:\n  node: "22"\n---\n';
  const written = updateDocument(text, (data) => {
    data.env.node = '24';
    data.depends_on = [];
  }, OPTIONS);
  assert.equal(written, '---\nschema: 1\ndepends_on: []\nenv:\n  node: "24"\n---\n');
  assert.equal(updateDocument(text, (data) => ({ ...data, status: 'done' }), OPTIONS), '---\nschema: 1\nstatus: "done"\nenv:\n  node: "22"\n---\n');
});

test('without an order of its own a frontmatter is written in the four segments of the data dictionary', () => {
  // Identity, status and review, ownership and plan, environment and dates: whatever order the fields were read in.
  const text = [
    '---',
    'date: "2026-12-25"',
    'summary: "文档即数据"',
    'reviewed_revision: "' + 'a'.repeat(64) + '"',
    'review: "confirmed"',
    'owner: "Lei Xu"',
    'baseline:',
    '  repo: "asdm-skills"',
    '  ref: "main"',
    'reviewed_by: "user"',
    'code: "FT04G"',
    'deliverables:',
    '  - summary: "测试基线"',
    '    file: "FT04G/artifacts/TASK4G.1/TASK4G.1-baseline.txt"',
    'title: "超级文档"',
    'status: "doing"',
    'reviewed_commit: "aef7e35"',
    'schema: 1',
    'decision: "DECISION64"',
    'kind: "feature"',
    'reviewed_at: "2026-12-25T10:30:00+08:00"',
    'assignee: "agent"',
    '---',
    'body',
  ].join('\n');
  const expected = [
    '---',
    'schema: 1',
    'kind: "feature"',
    'code: "FT04G"',
    'title: "超级文档"',
    'status: "doing"',
    'review: "confirmed"',
    'reviewed_at: "2026-12-25T10:30:00+08:00"',
    'reviewed_by: "user"',
    'decision: "DECISION64"',
    'reviewed_commit: "aef7e35"',
    'reviewed_revision: "' + 'a'.repeat(64) + '"',
    'owner: "Lei Xu"',
    'assignee: "agent"',
    'summary: "文档即数据"',
    'deliverables:',
    '  - file: "FT04G/artifacts/TASK4G.1/TASK4G.1-baseline.txt"',
    '    summary: "测试基线"',
    'baseline:',
    '  ref: "main"',
    '  repo: "asdm-skills"',
    'date: "2026-12-25"',
    '---',
    'body',
  ].join('\n');
  const written = updateDocument(text, null);
  assert.equal(written, expected);
  assert.equal(updateDocument(written, null), written);
  // The fields the dictionary does not know stay last, as they were read.
  const withUnknown = updateDocument(text.replace('\n---\nbody', '\nfuture: "kept"\n---\nbody'), null);
  assert.ok(withUnknown.includes('date: "2026-12-25"\nfuture: "kept"\n---\nbody'), withUnknown);
});

test('the fields of a review, of a decision and of the deliverables are written as they are read', () => {
  const data = {
    schema: 1,
    kind: 'document',
    code: 'REQ001',
    title: '决策 69',
    type: 'decision',
    ruled_by: 'user',
    quote: '全部按建议',
    ruled_at: '2026-12-25',
    decides: '评审通过绑定提交',
    proposal: 'REQ000-Design-superdoc.md',
    approves: [{ file: 'REQ000-Design-superdoc.md', commit: '8447a2b' }],
    review_ref: 'review-log.md',
    date: '2026-12-25',
  };
  const written = formatFrontmatter(data);
  assert.equal(written, ['---', 'schema: 1', 'kind: "document"', 'code: "REQ001"', 'title: "决策 69"', 'type: "decision"', 'ruled_by: "user"', 'quote: "全部按建议"', 'ruled_at: "2026-12-25"', 'decides: "评审通过绑定提交"', 'proposal: "REQ000-Design-superdoc.md"', 'approves:', '  - commit: "8447a2b"', '    file: "REQ000-Design-superdoc.md"', 'review_ref: "review-log.md"', 'date: "2026-12-25"', '---', ''].join('\n'));
  assert.deepEqual(parseDocument(`${written}body`).data, data);
  // The two estimates are numbers; a time with its zone and a fingerprint stay texts.
  const task = { schema: 1, kind: 'task', code: 'TASK4G.1', title: '建页', status: 'todo', review: 'confirmed', reviewed_at: '2026-12-25T10:30:00+08:00', reviewed_by: 'user', feature: 'FT04G', estimate_agent_hours: 1.5, estimate_human_hours: 0, reviewed_revision: 'b'.repeat(64) };
  const read = parseDocument(formatFrontmatter(task)).data;
  assert.deepEqual(read, task);
  assert.equal(typeof read.estimate_agent_hours, 'number');
  assert.equal(typeof read.reviewed_at, 'string');
});
