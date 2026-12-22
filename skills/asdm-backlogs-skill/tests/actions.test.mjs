// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTIONS, ACTION_GROUPS, CHECKS, CONCLUSIONS, parseConclusion, proposalOf, REFUSAL_KINDS, refusalText } from '../scripts/lib/actions.mjs';
import { refusalFor } from '../scripts/lib/cli-status.mjs';
import { ACTORS, SOURCES } from '../scripts/lib/schema.mjs';
import { STATUSES } from '../scripts/lib/status.mjs';
import { openWork } from '../scripts/lib/tracking.mjs';
import { addItem, link, NEEDS_SQLITE, openStore } from './helpers.mjs';

const LANGS = ['zh-CN', 'en-US'];

test('parseConclusion：an output that is one JSON object is taken as it is; missing fields are empty strings', () => {
  assert.deepEqual(parseConclusion('{"conclusion":"execute"}'), { conclusion: 'execute', reason: '', suggestion: '' });
  assert.deepEqual(parseConclusion('  \n{"conclusion":"needs_human"}  '), { conclusion: 'needs_human', reason: '', suggestion: '' });
});

test('parseConclusion：reason and suggestion are taken when they are strings', () => {
  assert.deepEqual(parseConclusion('{"conclusion":"do_not_execute","reason":"TASK1.1 is not completed","suggestion":"complete TASK1.1 first"}'), { conclusion: 'do_not_execute', reason: 'TASK1.1 is not completed', suggestion: 'complete TASK1.1 first' });
});

test('parseConclusion：a code block around the object is tolerated, with or without a language', () => {
  const expected = { conclusion: 'execute', reason: '', suggestion: '' };
  assert.deepEqual(parseConclusion('```json\n{"conclusion":"execute"}\n```'), expected);
  assert.deepEqual(parseConclusion('```\n{"conclusion":"execute"}\n```'), expected);
});

test('parseConclusion：text before and after the object is ignored', () => {
  assert.deepEqual(parseConclusion('结论如下：{"conclusion":"do_not_execute","reason":"上游未完成"} 以上。'), { conclusion: 'do_not_execute', reason: '上游未完成', suggestion: '' });
  assert.deepEqual(parseConclusion('Here is my conclusion.\n\n```json\n{"conclusion":"needs_human","suggestion":"confirm STEP1.1.3"}\n```\nI did not write anything.'), { conclusion: 'needs_human', reason: '', suggestion: 'confirm STEP1.1.3' });
});

test('parseConclusion：nothing comes of an empty output', () => {
  assert.equal(parseConclusion(''), null);
  assert.equal(parseConclusion('   \n\t '), null);
  assert.equal(parseConclusion(undefined), null);
  assert.equal(parseConclusion(null), null);
});

test('parseConclusion：a conclusion that is not known is not taken', () => {
  assert.equal(parseConclusion('{"conclusion":"excute"}'), null);
  assert.equal(parseConclusion('{"conclusion":"Execute"}'), null);
  assert.equal(parseConclusion('{"conclusion":"maybe"}'), null);
  assert.equal(parseConclusion('{"reason":"upstream"}'), null);
  assert.equal(parseConclusion('{"conclusion":null}'), null);
});

test('parseConclusion：additional fields that are not strings are not taken', () => {
  assert.equal(parseConclusion('{"conclusion":"execute","reason":3}'), null);
  assert.equal(parseConclusion('{"conclusion":"execute","suggestion":true}'), null);
  assert.equal(parseConclusion('{"conclusion":"execute","reason":null}'), null);
  assert.equal(parseConclusion('{"conclusion":"execute","suggestion":[]}'), null);
});

test('parseConclusion：what is not an object is not taken', () => {
  assert.equal(parseConclusion('[{"conclusion":"execute"}]'), null);
  assert.equal(parseConclusion('"execute"'), null);
  assert.equal(parseConclusion('42'), null);
  assert.equal(parseConclusion('null'), null);
  // A brace in prose is no object, and an object that is cut off does not parse.
  assert.equal(parseConclusion('The entry {TASK1.1} cannot be started.'), null);
  assert.equal(parseConclusion('{"conclusion":"execute","reason":"upstream'), null);
  assert.equal(parseConclusion('{'), null);
  assert.equal(parseConclusion('no conclusion at all'), null);
});

test('parseConclusion：the first object is taken when there are two, and braces inside strings do not count', () => {
  assert.deepEqual(parseConclusion('{"conclusion":"do_not_execute","reason":"see {this} below"} {"conclusion":"execute"}'), { conclusion: 'do_not_execute', reason: 'see {this} below', suggestion: '' });
  assert.deepEqual(parseConclusion('{"conclusion":"needs_human","reason":"a \\"quoted\\" {brace}","suggestion":"x}y"}'), { conclusion: 'needs_human', reason: 'a "quoted" {brace}', suggestion: 'x}y' });
});

test('parseConclusion：fields that are not known are left out of the result', () => {
  assert.deepEqual(parseConclusion('{"conclusion":"execute","confidence":0.9,"action":"start"}'), { conclusion: 'execute', reason: '', suggestion: '' });
});

test('parseConclusion：the three conclusions of the design are the ones that are known', () => {
  assert.deepEqual(CONCLUSIONS, ['execute', 'do_not_execute', 'needs_human']);
  for (const conclusion of CONCLUSIONS) assert.equal(parseConclusion(`{"conclusion":"${conclusion}"}`).conclusion, conclusion);
});

test('proposalOf：the proposal of an agent — what the server writes once a person confirms — is a list of a code and a status; what is not that is not taken', () => {
  assert.deepEqual(proposalOf('{"conclusion":"needs_human","proposal":[{"code":"STEP1.1.1","status":"done"}]}'), [{ code: 'STEP1.1.1', status: 'done' }]);
  // A code block around the object is tolerated, as it is for the conclusion; a part with more fields keeps the two that matter.
  assert.deepEqual(proposalOf('```json\n{"conclusion":"needs_human","proposal":[{"code":"STEP1.1.1","status":"done","why":"passed"}]}\n```'), [{ code: 'STEP1.1.1', status: 'done' }]);
  // No proposal gives `null`, as does one that is not a list or whose parts are not a code and a status.
  for (const text of ['{"conclusion":"execute"}', '{"conclusion":"needs_human","proposal":null}', '{"proposal":{"code":"STEP1.1.1"}}', '{"proposal":[{"code":"STEP1.1.1"}]}', '{"proposal":["STEP1.1.1"]}', 'nothing', '']) assert.equal(proposalOf(text), null, text);
});

test('ACTIONS：the list of actions is covered, by name', () => {
  assert.deepEqual(Object.keys(ACTIONS).sort(), ['align-progress', 'analyze-dependencies', 'block', 'cancel', 'complete', 'draft', 'execute', 'pause', 'review', 'start']);
});

test('ACTIONS：every action states its group, its title in both languages, its inputs, its cases and its checks', () => {
  for (const [name, action] of Object.entries(ACTIONS)) {
    assert.ok(ACTION_GROUPS.includes(action.group), `${name}: group`);
    for (const lang of LANGS) assert.ok(typeof action.title[lang] === 'string' && action.title[lang].trim() !== '', `${name}: title in ${lang}`);
    assert.deepEqual(Object.keys(action.title).sort(), [...LANGS].sort(), `${name}: titles`);
    assert.ok(Array.isArray(action.inputs) && action.inputs.includes('code'), `${name}: inputs name the entry`);
    for (const input of action.required) assert.ok(action.inputs.includes(input), `${name}: required input ${input} is not an input`);
    assert.ok(action.direct !== null || action.agent !== null, `${name}: no case`);
    for (const [channel, step] of [['direct', action.direct], ['agent', action.agent]]) {
      if (step === null) continue;
      assert.ok(typeof step.when === 'string' && step.when !== '', `${name}: ${channel} case`);
      for (const lang of LANGS) assert.ok(typeof step.detail[lang] === 'string' && step.detail[lang].trim() !== '', `${name}: ${channel} detail in ${lang}`);
      if (step.writes !== null) assert.equal(typeof step.writes, 'object', `${name}: ${channel} writes`);
    }
    assert.ok(Array.isArray(action.verify) && action.verify.length > 0, `${name}: checks`);
    for (const check of action.verify) assert.ok(CHECKS.includes(check), `${name}: check ${check}`);
  }
});

test('ACTIONS：the status actions write the status of the list of actions, directly or through an agent', () => {
  const statusOf = (action, channel) => action[channel]?.writes?.status;
  assert.equal(statusOf(ACTIONS.start, 'direct'), 'doing');
  assert.equal(statusOf(ACTIONS.complete, 'direct'), 'done');
  assert.equal(statusOf(ACTIONS.complete, 'agent'), 'done');
  assert.equal(statusOf(ACTIONS.pause, 'direct'), 'todo');
  assert.equal(statusOf(ACTIONS.block, 'direct'), 'blocked');
  assert.equal(statusOf(ACTIONS.cancel, 'direct'), 'cancelled');
  // Starting is handed to an agent only to find out why it cannot happen: the agent writes nothing then.
  assert.equal(ACTIONS.start.agent.writes, null);
  for (const action of Object.values(ACTIONS)) {
    for (const channel of ['direct', 'agent']) {
      const status = statusOf(action, channel);
      if (status !== undefined) assert.ok(STATUSES.includes(status), `${action.title['en-US']}: ${status}`);
    }
  }
});

test('ACTIONS：a change states who brings it about and where it comes from — the page for a direct change, the agent set to work from the page for an assessed one', () => {
  for (const action of Object.values(ACTIONS)) {
    for (const channel of ['direct', 'agent']) {
      const writes = action[channel]?.writes;
      if (writes?.status === undefined && writes?.command === undefined) continue;
      assert.ok(ACTORS.includes(writes.actor), `${action.title['en-US']}: actor`);
      assert.ok(SOURCES.includes(writes.source), `${action.title['en-US']}: source`);
      assert.deepEqual([writes.actor, writes.source], channel === 'direct' ? ['human', 'board'] : ['human', 'ui-agent'], `${action.title['en-US']}: ${channel}`);
    }
  }
});

test('ACTIONS：an action that changes the status of an entry is followed by the four checks', () => {
  for (const action of Object.values(ACTIONS)) {
    const changesStatus = [action.direct, action.agent].some((step) => step?.writes?.status !== undefined);
    if (changesStatus) assert.deepEqual(action.verify, CHECKS, `${action.title['en-US']}`);
    else assert.equal(action.verify.includes('status'), false, `${action.title['en-US']}: no status to expect`);
  }
});

test('ACTIONS：blocking needs a reason, and the reason is recorded; the other status actions take none', () => {
  assert.deepEqual(ACTIONS.block.required, ['code', 'reason']);
  assert.equal(ACTIONS.block.direct.writes.reason, 'input');
  assert.equal(ACTIONS.cancel.inputs.includes('children'), true);
  for (const name of ['start', 'complete', 'pause', 'cancel']) assert.equal(ACTIONS[name].direct.writes.reason, null, name);
});

test('ACTIONS：review is read only — it is never executed directly and the agent writes nothing', () => {
  assert.equal(ACTIONS.review.direct, null);
  assert.equal(ACTIONS.review.agent.writes, null);
  assert.deepEqual(ACTIONS.review.verify, ['files']);
  // The proposal actions are confirmed by a person before the server writes.
  for (const name of ['analyze-dependencies', 'align-progress']) {
    assert.equal(ACTIONS[name].group, 'proposal');
    assert.equal(ACTIONS[name].direct, null);
    assert.ok(ACTIONS[name].inputs.includes('proposal'), name);
  }
});

test('refusalText：each of the three kinds of refusal has a text in both languages', () => {
  assert.deepEqual(REFUSAL_KINDS, ['upstream', 'incomplete', 'claimed']);
  for (const kind of REFUSAL_KINDS) {
    for (const lang of LANGS) assert.ok(typeof refusalText(kind, lang, ['TASK1.1']) === 'string' && refusalText(kind, lang, ['TASK1.1']).trim() !== '', `${kind} in ${lang}`);
    assert.notEqual(refusalText(kind, 'zh-CN', ['TASK1.1']), refusalText(kind, 'en-US', ['TASK1.1']), kind);
  }
});

test('refusalText：the entries a refusal is about are listed', () => {
  assert.equal(refusalText('upstream', 'zh-CN', ['TASK1.1（⬜ 待开始）', 'FT00（🔶 进行中）']), '它的上游依赖还没有完成：TASK1.1（⬜ 待开始）、FT00（🔶 进行中）');
  assert.equal(refusalText('incomplete', 'en-US', ['STEP1.1.1', 'STEP1.1.2']), 'its entries are not all completed: STEP1.1.1, STEP1.1.2');
  assert.equal(refusalText('claimed', 'en-US'), 'it is in progress already and a work session is open — it is claimed');
  assert.equal(refusalText('claimed', 'zh-CN', ['TASK1.1']), refusalText('claimed', 'zh-CN'));
});

test('refusalText：a kind or a language that is not known is an error', () => {
  assert.throws(() => refusalText('later', 'zh-CN'), RangeError);
  assert.throws(() => refusalText('claimed', 'fr-FR'), RangeError);
});

/** A tracking store in memory with a requirement, a feature, two tasks and the two steps of the first task. */
function storeOf() {
  const db = openStore();
  const req = addItem(db, { kind: 'req', code: 'REQ001' });
  const ft = addItem(db, { kind: 'ft', code: 'FT01', rootId: req.id, parentId: req.id });
  const first = addItem(db, { kind: 'task', code: 'TASK1.1', rootId: req.id, parentId: ft.id });
  const second = addItem(db, { kind: 'task', code: 'TASK1.2', rootId: req.id, parentId: ft.id });
  const steps = ['STEP1.1.1', 'STEP1.1.2'].map((code) => addItem(db, { kind: 'step', code, rootId: req.id, parentId: first.id }));
  return { db, req, ft, first, second, steps };
}

test('refusalFor：an entry that waits for an upstream entry is refused with the kind upstream and names the entry', { skip: NEEDS_SQLITE }, (t) => {
  const { db, first, second } = storeOf();
  t.after(() => db.close());
  link(db, second.id, first.id);
  const refusal = refusalFor(db, second, 'doing', 'zh-CN');
  assert.equal(refusal.kind, 'upstream');
  assert.equal(refusal.text, '它的上游依赖还没有完成：TASK1.1（⬜ 待开始）');
  assert.deepEqual(refusal.entries, [{ code: 'TASK1.1', status: 'todo', kind: 'task' }]);
  assert.equal(refusalFor(db, second, 'doing', 'en-US').text, 'the entries it depends on are not all completed: TASK1.1 (⬜ Not started)');
});

test('refusalFor：an entry with an entry under it that is not completed is refused with the kind incomplete', { skip: NEEDS_SQLITE }, (t) => {
  const { db, first } = storeOf();
  t.after(() => db.close());
  const refusal = refusalFor(db, first, 'done', 'en-US');
  assert.equal(refusal.kind, 'incomplete');
  assert.equal(refusal.text, 'its entries are not all completed: STEP1.1.1, STEP1.1.2');
  assert.deepEqual(refusal.entries.map((entry) => entry.code), ['STEP1.1.1', 'STEP1.1.2']);
});

test('refusalFor：an entry in progress with a work session that has not ended is refused with the kind claimed', { skip: NEEDS_SQLITE }, (t) => {
  const { db, first } = storeOf();
  t.after(() => db.close());
  openWork(db, first.id);
  const claimed = refusalFor(db, { ...first, status: 'doing' }, 'doing', 'zh-CN');
  assert.equal(claimed.kind, 'claimed');
  assert.equal(claimed.text, '它已是「进行中」，且有一个没有结束的工作时段——已被认领');
  assert.deepEqual(claimed.entries, []);
  // The status alone does not claim the entry: the open work session does.
  assert.equal(refusalFor(db, first, 'doing', 'zh-CN'), null);
});

test('refusalFor：an entry that can take the status is not refused', { skip: NEEDS_SQLITE }, (t) => {
  const { db, first, steps } = storeOf();
  t.after(() => db.close());
  assert.equal(refusalFor(db, first, 'doing', 'zh-CN'), null);
  assert.equal(refusalFor(db, first, 'done', 'zh-CN').kind, 'incomplete');
  for (const step of steps) db.prepare('UPDATE item SET status = ? WHERE id = ?').run('cancelled', step.id);
  assert.equal(refusalFor(db, first, 'done', 'en-US'), null);
});
