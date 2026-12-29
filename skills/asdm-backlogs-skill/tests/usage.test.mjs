// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { changeRow, getRow, insertRow, listRows } from '../scripts/lib/schema.mjs';
import { changeStatus, closeWork, confirmHumanHours, hoursOf, hoursTotalOf, openWork, recordEvent, recordHumanEstimate } from '../scripts/lib/tracking.mjs';
import { openWorkspace } from '../scripts/lib/workspace.mjs';
import { attributeTurn, callOf, collectUsage, estimateHumanPresence, exportUsage, humanActionsOf, noteFailure, readUsage, recordDirOf, recordPathOf, removeRecord, turnOf, usageReader, usageTotals, writeTurn } from '../scripts/lib/usage.mjs';
import { addItem, collector, makeSuite, NEEDS_SQLITE, openStore } from './helpers.mjs';
import { usageReattribute } from '../scripts/lib/cli-usage.mjs';

// The record files of the tests: made after the format of the command line, with the fields and the numbers alone.
const FIXTURES = new URL('./fixtures/', import.meta.url);
const fixture = (name) => new URL(name, FIXTURES).pathname;
const at = (ms) => new Date(ms).toISOString();

/** A directory with a copy of a record file in it, and the outputs of the tools of the same conversation; returns the path of the record and a function that removes the directory. */
function recordOf(t, name, { outputs = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'asdm-backlogs-usage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'fixture-session-1.jsonl');
  copyFileSync(fixture(name), file);
  // The outputs of the tools the agent used lie in a directory named after the conversation, beside its record file.
  if (outputs) {
    mkdirSync(join(dir, 'fixture-session-1', 'tool-results'), { recursive: true });
    mkdirSync(join(dir, 'fixture-session-2', 'tool-results'), { recursive: true });
  }
  return { file, dir };
}

/** A copy of a record file in the directory of the records of the workspace `root`, stating that directory as the one the conversation was held in. */
function recordFor(name, dir, root, agentSessionId = 'fixture-session-1') {
  const file = join(dir, `${agentSessionId}.jsonl`);
  writeFileSync(file, readFileSync(fixture(name), 'utf8').replaceAll('"/workspace"', JSON.stringify(root)).replaceAll('"fixture-session-1"', JSON.stringify(agentSessionId)));
  return file;
}

/** A store with a requirement and a task under it, as the reader of the usage needs it: the session is about the task. */
function storeOf() {
  const db = openStore();
  const requirement = addItem(db, { code: 'REQ001' });
  const task = addItem(db, { kind: 'task', code: 'TASK1.1', rootId: requirement.id, parentId: requirement.id });
  return { db, requirement, task, session: { id: 'sess-1', itemId: task.id } };
}

test('用量：one record with usage states one model call — its tokens, with the part of the input that came from the cache however the record states it, the time the call took and the model —; a record without usage states no call', { skip: NEEDS_SQLITE }, () => {
  const base = 1797800000000;
  const record = JSON.parse(readFileSync(fixture('usage-one-call.jsonl'), 'utf8').split('\n')[2]);
  assert.deepEqual(callOf(record), { at: base + 5000, input: 20000, hit: 16000, miss: 4000, output: 100, thinking: 40, credit: 4.32, modelMs: 2929, model: 'glm-5.4' });
  // The cache hits are stated in the details of the prompt when the record states them nowhere else; what did not come from the cache is what remains.
  const details = { ...record, providerData: { ...record.providerData, rawUsage: { ...record.providerData.rawUsage, prompt_cache_hit_tokens: undefined, prompt_cache_miss_tokens: undefined } } };
  assert.deepEqual([callOf(details).hit, callOf(details).miss], [16000, 4000]);
  // A record with usage that states no tokens cannot be read; a record without usage is no call.
  assert.throws(() => callOf({ timestamp: 1, providerData: { rawUsage: { completion_tokens: 1 } } }), /without the tokens of the call or without its time/);
  assert.equal(callOf({ timestamp: 1, type: 'message', role: 'user' }), null);
  assert.equal(callOf(undefined), null);
  // The calls of a turn add up; the turn began when its first call began and ended when its last one ended.
  const calls = [callOf(record), { ...callOf(record), at: base + 9000, input: 21000, hit: 20000, miss: 1000, output: 90, thinking: 30, credit: 1.1, modelMs: 3000 }];
  assert.deepEqual(turnOf(calls), { startedAt: at(base + 2071), endedAt: at(base + 9000), model: 'glm-5.4', modelCalls: 2, inputTokens: 41000, cacheHitTokens: 36000, cacheMissTokens: 5000, outputTokens: 190, thinkingTokens: 70, credit: 5.42, modelMs: 5929 });
  // A call that states no credit leaves the credit of the turn to the calls that do; a turn of calls without credit states none.
  assert.equal(turnOf([{ ...calls[0], credit: null }, calls[1]]).credit, 1.1);
  assert.equal(turnOf([{ ...calls[0], credit: null }]).credit, null);
});

test('用量：a turn of one call is read from the record file and summed up', { skip: NEEDS_SQLITE }, async (t) => {
  const { file } = recordOf(t, 'usage-one-call.jsonl');
  const found = await readUsage(file, 'turn-1', 1, { waitMs: 0 });
  assert.deepEqual(found, { ok: true, complete: true, usage: { startedAt: at(1797800002071), endedAt: at(1797800005000), model: 'glm-5.4', modelCalls: 1, inputTokens: 20000, cacheHitTokens: 16000, cacheMissTokens: 4000, outputTokens: 100, thinkingTokens: 40, credit: 4.32, modelMs: 2929 } });
  // The number of calls the turn made is not always known: the turn is read as it is and counts as complete.
  assert.equal((await readUsage(file, 'turn-1', null, { waitMs: 0 })).complete, true);
  // A turn the record holds nothing of made no call: there is nothing to state.
  assert.deepEqual(await readUsage(file, 'turn-none', 0, { waitMs: 0 }), { ok: true, usage: null, complete: true });
});

test('用量：a turn of three calls is read as one usage: the tokens, the credit and the time of the calls add up', { skip: NEEDS_SQLITE }, async (t) => {
  const { file } = recordOf(t, 'usage-three-calls.jsonl');
  const { usage, complete } = await readUsage(file, 'turn-1', 3, { waitMs: 0 });
  assert.equal(complete, true);
  // The first call began 2 929 ms before its record; the last record was written when the third call ended.
  assert.deepEqual(usage, { startedAt: at(1797800001071), endedAt: at(1797800015000), model: 'glm-5.4', modelCalls: 3, inputTokens: 63000, cacheHitTokens: 57000, cacheMissTokens: 6000, outputTokens: 790, thinkingTokens: 270, credit: 7, modelMs: 9929 });
});

test('用量：a record file that holds fewer usage records than the turn made calls is read once more after a wait; a turn that is still short is stated as it was read and marked incomplete', { skip: NEEDS_SQLITE }, async (t) => {
  const { file } = recordOf(t, 'usage-three-calls.jsonl');
  // Four calls were made and three records are there: nothing more comes, and the turn is stated with its three calls.
  const short = await readUsage(file, 'turn-1', 4, { waitMs: 20 });
  assert.deepEqual([short.ok, short.complete, short.usage.modelCalls, short.usage.inputTokens], [true, false, 3, 63000]);
  // The record of the last call arrives during the wait: the turn is complete after the second read.
  const lines = readFileSync(fixture('usage-three-calls.jsonl'), 'utf8').trimEnd().split('\n');
  const last = JSON.parse(lines.at(-2));
  const fourth = { ...last, timestamp: last.timestamp + 6000, providerData: { ...last.providerData, messageId: 'm-4', rawUsage: { ...last.providerData.rawUsage, prompt_tokens: 50000, completion_tokens: 20, model_calls: [{ attempt_no: 1, duration_ms: 500, result: 'success', model: 'glm-5.4', output_tokens: 20 }] } } };
  const timer = setTimeout(() => appendFileSync(file, `${JSON.stringify(fourth)}\n`), 30);
  t.after(() => clearTimeout(timer));
  const late = await readUsage(file, 'turn-1', 4, { waitMs: 150 });
  assert.deepEqual([late.complete, late.usage.modelCalls, late.usage.inputTokens], [true, 4, 113000]);
  // A turn whose calls left no record at all is stated as nothing and marked incomplete, not as a failure.
  const none = await readUsage(file, 'turn-none', 2, { waitMs: 0 });
  assert.deepEqual([none.ok, none.complete, none.usage.modelCalls, none.usage.inputTokens], [true, false, 0, 0]);
  // A line that is still being written — the file does not end with a newline — is not read yet.
  appendFileSync(file, '{"id":"r9","type":"message","role":"assista');
  assert.equal((await readUsage(file, 'turn-1', 4, { waitMs: 0 })).usage.modelCalls, 4);
});

test('用量：a record file that is missing, cannot be read as records, or holds a record with no numbers is a failure that says why', { skip: NEEDS_SQLITE }, async (t) => {
  const { file, dir } = recordOf(t, 'usage-one-call.jsonl');
  const missing = await readUsage(join(dir, 'none.jsonl'), 'turn-1', 1, { waitMs: 0 });
  assert.deepEqual([missing.ok, missing.reason], [false, 'missing']);
  assert.match(missing.message, /there is no record file for the turn/);
  assert.deepEqual([(await readUsage(null, 'turn-1', 1, { waitMs: 0 })).reason, (await readUsage(file, null, 1, { waitMs: 0 })).reason, (await readUsage(file, '', 1, { waitMs: 0 })).reason], ['missing', 'missing', 'missing']);
  // A line that is not JSON makes the whole file a failure: nothing of it is trusted.
  copyFileSync(fixture('usage-malformed.jsonl'), file);
  const malformed = await readUsage(file, 'turn-1', 1, { waitMs: 0 });
  assert.deepEqual([malformed.ok, malformed.reason], [false, 'malformed']);
  assert.match(malformed.message, /line 3 is not JSON/);
  // A record with usage that states no tokens cannot be summed up.
  copyFileSync(fixture('usage-no-tokens.jsonl'), file);
  const tokens = await readUsage(file, 'turn-1', 1, { waitMs: 0 });
  assert.deepEqual([tokens.ok, tokens.reason], [false, 'malformed']);
  // A directory in the place of the record file cannot be read.
  rmSync(file);
  mkdirSync(file);
  const unreadable = await readUsage(file, 'turn-1', 1, { waitMs: 0 });
  assert.deepEqual([unreadable.ok, unreadable.reason], [false, 'unreadable']);
});

test('用量：the record of a conversation is removed once its usage was read — the file and the directory of the outputs of its tools —, and kept for a session that keeps the conversation', { skip: NEEDS_SQLITE }, async (t) => {
  const { file, dir } = recordOf(t, 'usage-one-call.jsonl');
  const removed = removeRecord(file);
  assert.deepEqual(removed, { file: true, directory: true });
  assert.deepEqual([existsSync(file), existsSync(join(dir, 'fixture-session-1')), existsSync(join(dir, 'fixture-session-2'))], [false, false, true]);
  // What is not there is left alone, and nothing is thrown.
  assert.deepEqual(removeRecord(file), { file: false, directory: false });
  assert.deepEqual(removeRecord(null), { file: false, directory: false });
});

test('用量：the reader the board hooks into its sessions writes the usage of a turn to the usage table, attributed to the entry of the session, and removes the record of a session that keeps no conversation', { skip: NEEDS_SQLITE }, async (t) => {
  const { db, requirement, task, session } = storeOf();
  const { file, dir } = recordOf(t, 'usage-three-calls.jsonl');
  const read = usageReader({ db, root: '/workspace' }, { waitMs: 0 });
  // A status or proposal session keeps no conversation: the usage is written, then the record is gone.
  const kept = await read(session, { agentSessionId: 'fixture-session-1', requestId: 'turn-1', model: { requestModelId: 'glm-5.4', requestModelName: 'GLM-5.4' }, recordFile: file, keep: false, turn: 1, modelCalls: 3 });
  assert.deepEqual([kept.ok, kept.complete, kept.removed, existsSync(file), existsSync(join(dir, 'fixture-session-1'))], [true, true, { file: true, directory: true }, false, false]);
  const row = listRows(db, 'usage')[0];
  assert.deepEqual([row.req_code, row.code, row.session_id, row.agent_session_id, row.request_id, row.turn, row.source, row.complete], ['REQ001', 'TASK1.1', 'sess-1', 'fixture-session-1', 'turn-1', 1, 'ui-agent', 1,]);
  assert.deepEqual([row.model, row.model_calls, row.input_tokens, row.cache_hit_tokens, row.cache_miss_tokens, row.output_tokens, row.thinking_tokens, row.credit, row.model_ms, row.started_at, row.ended_at], ['glm-5.4', 3, 63000, 57000, 6000, 790, 270, 7, 9929, at(1797800001071), at(1797800015000)]);
  // A run that reads the same turn again — a kept record file read by sync — finds the record stating the same and leaves it, so that the ledger stays as it is.
  // A record read again with the same numbers leaves the row as it is.
  assert.equal(writeTurn(db, { entry: task, sessionId: 'sess-1', agentSessionId: 'fixture-session-1', requestId: 'turn-1', turn: 1, source: 'ui-agent', complete: true, ...kept.usage }).id, row.id);
  // A turn that was read again with more calls replaces the record.
  assert.equal(writeTurn(db, { agentSessionId: 'fixture-session-1', requestId: 'turn-1', turn: 1, source: 'ui-agent', ...kept.usage, modelCalls: 4, complete: false }).id, row.id);
  assert.deepEqual([getRow(db, 'usage', row.id).model_calls, getRow(db, 'usage', row.id).complete], [4, 0]);
  // An execution or a draft keeps the conversation: the usage is written and the record stays.
  const { file: other, dir: otherDir } = recordOf(t, 'usage-one-call.jsonl');
  const executed = await read({ ...session, id: 'sess-2' }, { agentSessionId: 'fixture-session-9', requestId: 'turn-1', recordFile: other, keep: true, turn: 1, modelCalls: 1 });
  assert.deepEqual([executed.ok, existsSync(other), existsSync(join(otherDir, 'fixture-session-1')), listRows(db, 'usage').length], [true, true, true, 2]);
  assert.equal(getRow(db, 'usage_progress', 'fixture-session-1'), undefined);
});

test('用量：a turn whose usage cannot be read is skipped and noted for the check, and the record of the conversation is left for a person to look at', { skip: NEEDS_SQLITE }, async (t) => {
  const { db, session } = storeOf();
  const { file, dir } = recordOf(t, 'usage-malformed.jsonl');
  const read = usageReader({ db, root: dir }, { waitMs: 0 });
  const failed = await read(session, { agentSessionId: 'fixture-session-1', requestId: 'turn-1', recordFile: file, keep: false, turn: 1, modelCalls: 1 });
  assert.deepEqual([failed.ok, failed.reason, listRows(db, 'usage').length, existsSync(file)], [false, 'malformed', 0, true]);
  const note = getRow(db, 'usage_progress', 'fixture-session-1');
  assert.deepEqual([note.file, note.failed, note.offset], [file, failed.message, 0]);
  // A conversation without a record file is noted where its record would lie.
  const absent = await read(session, { agentSessionId: 'fixture-session-9', requestId: 'turn-1', recordFile: null, keep: false, turn: 1, modelCalls: 1 });
  assert.deepEqual([absent.ok, absent.reason], [false, 'missing']);
  assert.equal(getRow(db, 'usage_progress', 'fixture-session-9').file, recordPathOf(dir, 'fixture-session-9'));
  // A turn that made no call is neither written nor noted, whether or not a record was kept.
  const none = await read(session, { agentSessionId: 'fixture-session-10', requestId: 'turn-1', recordFile: null, keep: false, turn: 1, modelCalls: 0 });
  assert.deepEqual([none, getRow(db, 'usage_progress', 'fixture-session-10'), listRows(db, 'usage_progress').length], [{ ok: true, usage: null, complete: true }, undefined, 2]);
  // The note of a conversation is replaced when it is noted again, and a note names one conversation.
  noteFailure(db, 'fixture-session-1', file, 'read again');
  assert.deepEqual([listRows(db, 'usage_progress').length, getRow(db, 'usage_progress', 'fixture-session-1').failed], [2, 'read again']);
});

// ---- The conversations nobody started from the page: attributed by time and collected by sync

/** A store with a requirement, a feature and a task under it, and a way to open a work session on an entry at a given time. */
function workingStore() {
  const db = openStore();
  const requirement = addItem(db, { code: 'REQ001' });
  const feature = addItem(db, { kind: 'ft', code: 'FT01', rootId: requirement.id, parentId: requirement.id });
  const task = addItem(db, { kind: 'task', code: 'TASK1.1', rootId: requirement.id, parentId: feature.id });
  const other = addItem(db, { kind: 'task', code: 'TASK1.2', rootId: requirement.id, parentId: feature.id });
  const elsewhere = addItem(db, { code: 'REQ002' });
  const task2 = addItem(db, { kind: 'task', code: 'TASK2.1', rootId: elsewhere.id, parentId: elsewhere.id });
  const work = (item, startedAt, endedAt = null, sessionId = null) => insertRow(db, 'work_log', { id: `w-${item.id}-${startedAt}-${sessionId}`, item_id: item.id, actor: 'agent', source: 'cli', started_at: startedAt, ended_at: endedAt, session_id: sessionId });
  return { db, requirement, feature, task, other, elsewhere, task2, work };
}

test('用量：a turn of a conversation nobody started from the page is attributed by time — to the one entry whose work session was open, to the one naming the conversation first, shared by the entries in progress when several are open, and to nothing when they lie in several requirements or none was open', { skip: NEEDS_SQLITE }, () => {
  const { db, requirement, task, other, elsewhere, task2, work } = workingStore();
  const turn = { agentSessionId: 'conversation-1', startedAt: at(1797800001071), endedAt: at(1797800005000) };
  // Nobody worked while the turn ran: the usage counts for the workspace alone.
  assert.deepEqual(attributeTurn(db, turn), { reqCode: null, code: null });
  // One work session was open: the turn is attributed to its entry.
  work(task, at(1797799000000), at(1797800100000));
  assert.deepEqual(attributeTurn(db, turn), { reqCode: 'REQ001', code: 'TASK1.1' });
  // Two work sessions of the requirement are open and neither names the conversation: which entry did the work cannot be told — the two share the turn (Plan decision 115), named by their code.
  work(other, at(1797799500000), at(1797800200000));
  assert.deepEqual(attributeTurn(db, turn), { reqCode: 'REQ001', code: null, shared: [{ reqCode: 'REQ001', code: 'TASK1.1' }, { reqCode: 'REQ001', code: 'TASK1.2' }] });
  // A work session that names the conversation comes first among the ones that are open.
  work(other, at(1797799600000), at(1797800200000), 'conversation-1');
  assert.deepEqual(attributeTurn(db, turn), { reqCode: 'REQ001', code: 'TASK1.2' });
  // Work sessions of several requirements are open: the usage counts for the workspace alone.
  work(task2, at(1797799700000), at(1797800200000));
  assert.deepEqual(attributeTurn(db, { ...turn, agentSessionId: 'conversation-9' }), { reqCode: null, code: null });
  // The usage of an entry counts until it is completed: a turn that begins after the completion is not attributed to it, even when its work session stayed open — as one does that somebody left open by hand.
  changeStatus(db, getRow(db, 'item', other.id), 'done', { at: at(1797800002000) });
  const reopened = db.prepare('SELECT id FROM work_log WHERE item_id = ?').get(other.id).id;
  changeRow(db, 'work_log', reopened, { ended_at: null });
  const later = { agentSessionId: 'conversation-1', startedAt: at(1797800003000), endedAt: at(1797800004000) };
  assert.deepEqual(attributeTurn(db, later), { reqCode: null, code: null });
  // A turn that ran while a work session of another requirement alone was open is that requirement's.
  assert.deepEqual(attributeTurn(db, { ...later, startedAt: at(1797800110000), endedAt: at(1797800120000) }), { reqCode: 'REQ002', code: 'TASK2.1' });
});

test('用量：an entry that lies under another one whose work session is open too takes the usage — the feature while its tasks are being planned, the task once it exists and is in progress (Plan decision 77)', { skip: NEEDS_SQLITE }, () => {
  const { db, requirement, feature, task, other, work } = workingStore();
  const turn = { agentSessionId: 'conversation-1', startedAt: at(1797800001071), endedAt: at(1797800005000) };
  // The feature alone is in progress — its tasks are being planned: the usage is the feature's.
  work(feature, at(1797799000000), at(1797800100000));
  assert.deepEqual(attributeTurn(db, turn), { reqCode: 'REQ001', code: 'FT01' });
  // The feature and one of its tasks are in progress: the task takes the usage.
  work(task, at(1797799500000), at(1797800200000));
  assert.deepEqual(attributeTurn(db, turn), { reqCode: 'REQ001', code: 'TASK1.1' });
  // The requirement above them is in progress as well: the task still does.
  work(requirement, at(1797799500000), at(1797800200000));
  assert.deepEqual(attributeTurn(db, turn), { reqCode: 'REQ001', code: 'TASK1.1' });
  // A second task of the feature is in progress too: which of the two did the work cannot be told — the two tasks share the turn, and the feature and the requirement above them do not (Plan decision 115).
  work(other, at(1797799600000), at(1797800200000));
  assert.deepEqual(attributeTurn(db, turn), { reqCode: 'REQ001', code: null, shared: [{ reqCode: 'REQ001', code: 'TASK1.1' }, { reqCode: 'REQ001', code: 'TASK1.2' }] });
});

test('用量：a step that is in progress takes the usage before the task that holds it — the step is the entry that lies under the others (Plan decisions 77 and 92)', { skip: NEEDS_SQLITE }, () => {
  const { db, requirement, task, work } = workingStore();
  const step = addItem(db, { kind: 'step', code: 'STEP1.1.1', rootId: requirement.id, parentId: task.id });
  const turn = { agentSessionId: 'conversation-1', startedAt: at(1797800001071), endedAt: at(1797800005000) };
  // The task alone is in progress: the usage is the task's.
  work(task, at(1797799500000), at(1797800200000));
  assert.deepEqual(attributeTurn(db, turn), { reqCode: 'REQ001', code: 'TASK1.1' });
  // The task and one of its steps are in progress: the step takes the usage.
  work(step, at(1797799600000), at(1797800200000));
  assert.deepEqual(attributeTurn(db, turn), { reqCode: 'REQ001', code: 'STEP1.1.1' });
});

test('用量：sync collects the turns of the record files of the workspace from where the last run stopped, attributes them by time, and counts no turn twice', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await makeSuite(t);
  const workspace = openWorkspace({ cwd: made.root });
  t.after(() => workspace.close());
  const { db } = workspace;
  const home = mkdtempSync(join(tmpdir(), 'asdm-backlogs-usage-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  workspace.usageHome = home;
  const dir = recordDirOf(made.root, { home });
  mkdirSync(dir, { recursive: true });
  const file = recordFor('usage-two-turns.jsonl', dir, made.root);
  // The record of a conversation of another directory lies in the same record directory — a path that moved leaves records behind — and is not read.
  const elsewhere = join(dir, 'fixture-session-2.jsonl');
  writeFileSync(elsewhere, readFileSync(fixture('usage-one-call.jsonl'), 'utf8'));
  const task = made.item('TASK1.1');
  const requirement = made.item('REQ001');
  // TASK1.1 was being worked on while the first turn ran, by the same conversation; the second turn ran after the work session ended.
  insertRow(db, 'work_log', { id: 'work-1', item_id: task.id, actor: 'agent', source: 'cli', started_at: at(1797800000000), ended_at: at(1797800006000), session_id: 'fixture-session-1' });
  const collected = collectUsage(workspace);
  assert.deepEqual([collected.files, collected.turns, collected.failed], [2, 2, 0]);
  const rows = db.prepare('SELECT * FROM usage ORDER BY started_at').all();
  assert.deepEqual(rows.map((row) => [row.agent_session_id, row.request_id, row.turn, row.req_code, row.code, row.session_id, row.source, row.model_calls, row.input_tokens]), [
    ['fixture-session-1', 'turn-1', 1, 'REQ001', 'TASK1.1', null, 'cli', 1, 20000],
    ['fixture-session-1', 'turn-2', 2, null, null, null, 'cli', 2, 61000],
  ]);
  // The record of the conversation of another directory was read and contributed nothing.
  assert.ok(getRow(db, 'usage_progress', 'fixture-session-2').offset < statSync(elsewhere).size);
  // The second turn lies after the work session ended: it counts for the workspace alone. How far the files were read is stated, and the last turn of a file is read again whole by the next run.
  const progress = db.prepare("SELECT agent_session_id, offset, failed FROM usage_progress ORDER BY agent_session_id").all();
  assert.deepEqual(progress.map((row) => [row.agent_session_id, row.failed]), [['fixture-session-1', null], ['fixture-session-2', null]]);
  // How far the file was read: to the beginning of its last turn, which may go on and is read whole by the next run — not to its end.
  const text = readFileSync(file, 'utf8');
  assert.equal(progress[0].offset, text.indexOf(text.split('\n').find((line) => line.includes('"conversationRequestId":"turn-2"'))));
  assert.ok(progress[0].offset < statSync(file).size);
  // Running sync again reads nothing new and adds no row.
  const again = collectUsage(workspace);
  assert.deepEqual([again.turns, db.prepare('SELECT COUNT(*) AS count FROM usage').get().count], [0, 2]);
  assert.equal((await made.run(['sync'])).code, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM usage').get().count, 2);
  // The record file grows by a turn: the next run reads it alone.
  appendFileSync(file, `${JSON.stringify({ id: 'x1', parentId: null, timestamp: 1797800100000, type: 'message', role: 'user', providerData: { conversationRequestId: 'turn-3' }, sessionId: 'fixture-session-1', cwd: made.root })}\n${JSON.stringify({ id: 'x2', parentId: 'x1', timestamp: 1797800105000, type: 'message', role: 'assistant', providerData: { conversationRequestId: 'turn-3', messageId: 'm-9', model: 'glm-5.4', rawUsage: { prompt_tokens: 1000, completion_tokens: 10, model_calls: [{ attempt_no: 1, duration_ms: 500, result: 'success', model: 'glm-5.4' }] } }, sessionId: 'fixture-session-1', cwd: made.root })}\n`);
  assert.deepEqual(((c) => [c.files, c.turns, c.failed])(collectUsage(workspace)), [1, 1, 0]);
  assert.deepEqual(db.prepare('SELECT turn, input_tokens FROM usage WHERE agent_session_id = ? ORDER BY turn').all('fixture-session-1').map((row) => [row.turn, row.input_tokens]), [[1, 20000], [2, 61000], [3, 1000]]);
  // The last turn of a file goes on between two runs: the next run reads it from its beginning and the record of the turn takes what it states then — it is not a second row.
  appendFileSync(file, `${JSON.stringify({ id: 'x3', parentId: 'x2', timestamp: 1797800109000, type: 'message', role: 'assistant', providerData: { conversationRequestId: 'turn-3', messageId: 'm-10', model: 'glm-5.4', rawUsage: { prompt_tokens: 2000, completion_tokens: 20, model_calls: [{ attempt_no: 1, duration_ms: 500, result: 'success', model: 'glm-5.4' }] } }, sessionId: 'fixture-session-1', cwd: made.root })}\n`);
  assert.deepEqual(((c) => [c.files, c.turns, c.failed])(collectUsage(workspace)), [1, 0, 0]);
  assert.deepEqual({ ...db.prepare('SELECT turn, input_tokens, model_calls FROM usage WHERE agent_session_id = ? AND request_id = ?').get('fixture-session-1', 'turn-3') }, { turn: 3, input_tokens: 3000, model_calls: 2 });
  // A record file that was written again from its beginning is read again the same way, and no turn is counted twice.
  writeFileSync(file, readFileSync(fixture('usage-two-turns.jsonl'), 'utf8'));
  assert.deepEqual(((c) => [c.files, c.turns, c.failed])(collectUsage(workspace)), [1, 0, 0]);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM usage').get().count, 3);
});

test('用量：a record file that cannot be read is skipped when sync runs and noted for the check; the next run reads it again, and a note whose record file is gone is dropped', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await makeSuite(t);
  // The review of the sample's documents is the conclusion of an agent: the check has no problem to report beside the notice.
  for (const file of [made.plan, made.feature, made.task1, made.task2, made.hotfix]) writeFileSync(file, readFileSync(file, 'utf8').replace('reviewed_by: "user"', 'reviewed_by: "agent"'));
  const workspace = openWorkspace({ cwd: made.root });
  t.after(() => workspace.close());
  const { db } = workspace;
  const home = mkdtempSync(join(tmpdir(), 'asdm-backlogs-usage-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  workspace.usageHome = home;
  const dir = recordDirOf(made.root, { home });
  mkdirSync(dir, { recursive: true });
  const broken = recordFor('usage-malformed.jsonl', dir, made.root);
  const good = recordFor('usage-one-call.jsonl', dir, made.root, 'fixture-session-2');
  const collected = collectUsage(workspace);
  assert.deepEqual([collected.files, collected.turns, collected.failed], [2, 1, 1]);
  const note = getRow(db, 'usage_progress', 'fixture-session-1');
  assert.deepEqual([note.offset, note.failed !== null], [0, true]);
  assert.match(note.failed, /fixture-session-1\.jsonl: the record at byte \d+ is not JSON/);
  // The check states the failure as a notice: it is no problem, and the exit code says the workspace is fine.
  const checked = await made.run(['check']);
  assert.equal(checked.code, 0);
  assert.equal(checked.code, 0);
  assert.match(checked.stdout, /^提示（\d+）\n(?:- .*\n)*- .*fixture-session-1\.jsonl：会话记录读取失败，下次运行 sync 会重试：.*is not JSON.*\n(?:- .*\n)*没有发现问题。\n$/m);
  // The record file is repaired: the next run reads it from its beginning and the note goes away.
  recordFor('usage-one-call.jsonl', dir, made.root);
  // The other file did not grow and is not looked at again.
  assert.deepEqual(((c) => [c.files, c.turns, c.failed])(collectUsage(workspace)), [1, 1, 0]);
  assert.equal(getRow(db, 'usage_progress', 'fixture-session-1').failed, null);
  // The record file of a conversation that could not be read disappears: nothing is left to read again, and the note is dropped.
  copyFileSync(fixture('usage-malformed.jsonl'), broken);
  collectUsage(workspace);
  rmSync(broken);
  assert.deepEqual(((c) => [c.files, c.turns, c.failed])(collectUsage(workspace)), [0, 0, 0]);
  assert.equal(getRow(db, 'usage_progress', 'fixture-session-1'), undefined);
});

test('用量：the record of an execution the board kept is read by sync without a second row and without moving the usage away from the entry of the session', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await makeSuite(t);
  const workspace = openWorkspace({ cwd: made.root });
  t.after(() => workspace.close());
  const { db } = workspace;
  const home = mkdtempSync(join(tmpdir(), 'asdm-backlogs-usage-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  workspace.usageHome = home;
  const dir = recordDirOf(made.root, { home });
  mkdirSync(dir, { recursive: true });
  recordFor('usage-two-turns.jsonl', dir, made.root);
  const task = made.item('TASK1.1');
  const requirement = made.item('REQ001');
  // The board wrote the first turn after it ended, with fewer calls than the turn made — the record was still being written.
  writeTurn(db, { entry: task, sessionId: 'sess-1', agentSessionId: 'fixture-session-1', requestId: 'turn-1', turn: 1, source: 'ui-agent', complete: false, ...turnOf([{ at: 1797800005000, input: 20000, hit: 16000, miss: 4000, output: 100, thinking: 40, credit: 4.32, modelMs: 2929, model: 'glm-5.4' }]) });
  assert.deepEqual(((c) => [c.files, c.turns, c.failed])(collectUsage(workspace)), [1, 1, 0]);
  const rows = db.prepare('SELECT * FROM usage ORDER BY turn').all();
  // The turn the board wrote takes the numbers as the record states them now, and keeps its entry, its requirement, its session and its source; the other turn comes from the command line and is attributed by time — to nobody here.
  assert.deepEqual(rows.map((row) => [row.turn, row.req_code, row.code, row.session_id, row.source, row.complete]), [[1, 'REQ001', 'TASK1.1', 'sess-1', 'ui-agent', 1], [2, null, null, null, 'cli', 1]]);
  assert.equal(rows[0].model_calls, 1);
});

// ---- The usage attributed by the call (Plan decision 96)

/**
 * A record file of one conversation in the directory of the records of the
 * workspace `root` with the turns `turns`: each its id, when it began and its
 * calls — when each ended, its input tokens and how long it took —, written
 * after the format of the command line. Returns the path of the file.
 */
function recordWith(dir, root, turns, agentSessionId = 'fixture-session-1') {
  const file = join(dir, `${agentSessionId}.jsonl`);
  writeFileSync(file, `${turns.flatMap((turn) => [lineOfUser(turn, root, agentSessionId), ...turn.calls.map((call) => lineOfCall(turn, call, root, agentSessionId))]).join('\n')}\n`);
  return file;
}

/** The lines of a record file: the message of a person that begins a turn, and the record of a model call with its usage. */
const lineOfUser = (turn, root, agentSessionId) => JSON.stringify({ id: `u-${turn.id}`, parentId: null, timestamp: Date.parse(turn.startedAt), type: 'message', role: 'user', providerData: { conversationRequestId: turn.id }, sessionId: agentSessionId, cwd: root });
const lineOfCall = (turn, call, root, agentSessionId) => JSON.stringify({ id: `a-${turn.id}-${call.at}`, parentId: `u-${turn.id}`, timestamp: call.at, type: 'message', role: 'assistant', providerData: { conversationRequestId: turn.id, messageId: `m-${call.at}`, model: 'glm-5.4', rawUsage: { prompt_tokens: call.input, completion_tokens: 10, model_calls: [{ attempt_no: 1, duration_ms: call.ms ?? 1000, result: 'success', model: 'glm-5.4' }] } }, sessionId: agentSessionId, cwd: root });

/** A workspace on the sample with a directory of records under a home of its own, ready for a record file. */
async function workspaceWithRecords(t) {
  const made = await makeSuite(t);
  const workspace = openWorkspace({ cwd: made.root });
  t.after(() => workspace.close());
  const home = mkdtempSync(join(tmpdir(), 'asdm-backlogs-usage-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  workspace.usageHome = home;
  const dir = recordDirOf(made.root, { home });
  mkdirSync(dir, { recursive: true });
  // A work session of the conversation on an entry of the sample, from `from` to `to`.
  const work = (code, from, to) => insertRow(workspace.db, 'work_log', { id: `work-${code}`, item_id: made.item(code).id, actor: 'agent', source: 'cli', started_at: at(from), ended_at: at(to), session_id: 'fixture-session-1' });
  return { ...made, workspace, dir, work, db: workspace.db };
}

const collected = (workspace) => ((c) => [c.files, c.turns, c.failed])(collectUsage(workspace));
const segmentsOf = (db) => db.prepare('SELECT * FROM usage ORDER BY turn, segment').all().map((row) => [row.turn, row.segment, row.req_code, row.code, row.source, row.model_calls, row.input_tokens, row.started_at, row.ended_at]);

test('用量：a turn nobody started from the page is attributed by its calls — each call to the entry in progress when it ended, and the calls that follow one another with the same entry are one row (Plan decision 96)', { skip: NEEDS_SQLITE }, async (t) => {
  const { workspace, dir, root, work, db } = await workspaceWithRecords(t);
  // One turn with four calls: two while TASK1.1 was in progress, two while TASK1.2 was.
  recordWith(dir, root, [{ id: 'turn-1', startedAt: at(1797800000000), calls: [{ at: 1797800001000, input: 1000 }, { at: 1797800005000, input: 2000 }, { at: 1797800008000, input: 3000 }, { at: 1797800012000, input: 4000 }] }]);
  work('TASK1.1', 1797800000000, 1797800006000);
  work('TASK1.2', 1797800007000, 1797800020000);
  assert.deepEqual(collected(workspace), [1, 1, 0]);
  // Two rows of one turn — the number of the turn is the same —, each with the calls of its own span: the segment began when its first call began.
  assert.deepEqual(segmentsOf(db), [
    [1, 1, 'REQ001', 'TASK1.1', 'cli', 2, 3000, at(1797800000000), at(1797800005000)],
    [1, 2, 'REQ001', 'TASK1.2', 'cli', 2, 7000, at(1797800007000), at(1797800012000)],
  ]);
  // The totals count the turn once under each task.
  const totals = usageTotals(db);
  assert.deepEqual([totals.byEntry.get('REQ001|TASK1.1').turns, totals.byEntry.get('REQ001|TASK1.1').inputTokens, totals.byEntry.get('REQ001|TASK1.2').turns, totals.byEntry.get('REQ001|TASK1.2').inputTokens], [1, 3000, 1, 7000]);
});

test('用量：calls made while two tasks of one requirement were in progress together are shared by them equally — a row for each with what does not divide going to the first by code, and the rows of a turn numbered in a row (Plan decision 115)', { skip: NEEDS_SQLITE }, async (t) => {
  const { workspace, dir, root, work, db } = await workspaceWithRecords(t);
  recordWith(dir, root, [{ id: 'turn-1', startedAt: at(1797800000000), calls: [{ at: 1797800001000, input: 1000 }, { at: 1797800005000, input: 2001 }, { at: 1797800009000, input: 4000 }] }]);
  work('TASK1.1', 1797800000000, 1797800020000);
  work('TASK1.2', 1797800000000, 1797800020000);
  assert.deepEqual(collected(workspace), [1, 1, 0]);
  // One segment — the calls share one attribution —, and two rows: TASK1.1 comes first by code and takes what does not divide; the calls and the time of the model are divided the same way.
  assert.deepEqual(segmentsOf(db).map((row) => [row[0], row[1], row[3], row[5], row[6]]), [[1, 1, 'TASK1.1', 2, 3501], [1, 2, 'TASK1.2', 1, 3500]]);
  const parts = db.prepare('SELECT code, model_calls, model_ms, cache_hit_tokens, cache_miss_tokens, output_tokens FROM usage ORDER BY segment').all();
  // Every column of the segment is divided the same way — the 30 output tokens of the three calls are 15 and 15, as the calls are not shared out one by one; the hits and the misses of the cache add up to the input of their row.
  assert.deepEqual([parts.map((row) => [row.code, row.model_calls, row.model_ms, row.output_tokens]), parts.map((row) => row.cache_hit_tokens + row.cache_miss_tokens)], [[['TASK1.1', 2, 1500, 15], ['TASK1.2', 1, 1500, 15]], [3501, 3500]]);
  // The whole is kept: the turn counts once under each task and the tokens add up to what the turn used.
  const totals = usageTotals(db);
  assert.deepEqual([totals.byEntry.get('REQ001|TASK1.1').turns, totals.byEntry.get('REQ001|TASK1.1').inputTokens, totals.byEntry.get('REQ001|TASK1.2').turns, totals.byEntry.get('REQ001|TASK1.2').inputTokens], [1, 3501, 1, 3500]);
});

test('用量：a turn that ran first under one task alone and then under two is two segments — one row, then two that share —, and the rows are numbered in a row', { skip: NEEDS_SQLITE }, async (t) => {
  const { workspace, dir, root, work, db } = await workspaceWithRecords(t);
  recordWith(dir, root, [{ id: 'turn-1', startedAt: at(1797800000000), calls: [{ at: 1797800001000, input: 1000 }, { at: 1797800005000, input: 2001 }, { at: 1797800009000, input: 4000 }] }]);
  work('TASK1.1', 1797800000000, 1797800020000);
  // The second task was set in progress after the first call ended.
  work('TASK1.2', 1797800004000, 1797800020000);
  assert.deepEqual(collected(workspace), [1, 1, 0]);
  assert.deepEqual(segmentsOf(db).map((row) => [row[0], row[1], row[3], row[5], row[6]]), [[1, 1, 'TASK1.1', 1, 1000], [1, 2, 'TASK1.1', 1, 3001], [1, 3, 'TASK1.2', 1, 3000]]);
});

test('用量：usage reattribute reads every record again and attributes the usage by the work sessions as they are now — a work session recorded after the fact lets a task share the usage of its time; what the board wrote stays, and the ledger is written again (Plan decision 115)', { skip: NEEDS_SQLITE }, async (t) => {
  const { workspace, dir, root, work, db } = await workspaceWithRecords(t);
  recordWith(dir, root, [{ id: 'turn-1', startedAt: at(1797800000000), calls: [{ at: 1797800001000, input: 1001 }, { at: 1797800005000, input: 2000 }] }]);
  work('TASK1.1', 1797800000000, 1797800020000);
  // The board wrote a turn of another conversation, for the session on TASK1.1.
  writeTurn(db, { entry: { reqCode: 'REQ001', code: 'TASK1.1' }, sessionId: 'sess-1', agentSessionId: 'board-1', requestId: 'turn-9', turn: 1, source: 'ui-agent', ...turnOf([{ at: 1797800001000, input: 1000, hit: 0, miss: 1000, output: 10, thinking: 0, credit: null, modelMs: 1000, model: 'glm-5.4' }]) });
  assert.deepEqual(collected(workspace), [1, 1, 0]);
  // A second task was in progress at the same time, as the work session recorded afterwards states: read again from the beginning, the turn is shared by the two; the row the board wrote is as it was.
  work('TASK1.2', 1797800000000, 1797800020000);
  const rows = () => db.prepare('SELECT agent_session_id, code, source, model_calls, input_tokens FROM usage ORDER BY agent_session_id, segment').all();
  const before = rows();
  const run = async () => { const stdout = collector(); const code = await usageReattribute({ cwd: root, stdout, home: workspace.usageHome }); return { code, stdout: stdout.text }; };
  const result = await run();
  assert.equal(result.code, 0);
  assert.match(result.stdout, /^重新归属：清除 1 行命令行写入的用量，重读 1 个记录文件，写入 1 轮，现有 2 行；看板写入的用量行保持不动\n$/);
  const shared = [['board-1', 'TASK1.1', 'ui-agent', 1, 1000], ['fixture-session-1', 'TASK1.1', 'cli', 1, 1501], ['fixture-session-1', 'TASK1.2', 'cli', 1, 1500]];
  assert.deepEqual(rows().map((row) => [row.agent_session_id, row.code, row.source, row.model_calls, row.input_tokens]), shared);
  // The rows the board wrote were not touched.
  assert.equal(before.some((row) => row.agent_session_id === 'board-1'), true);
  // The ledger states the rows as they are now, and reading again changes nothing.
  assert.match(readFileSync(workspace.paths.ledger, 'utf8'), /"table":"usage"[^\n]*"code":"TASK1.2"/);
  assert.equal((await run()).code, 0);
  assert.deepEqual(rows().map((row) => [row.agent_session_id, row.code, row.source, row.model_calls, row.input_tokens]), shared);
});

test('用量：a call that ends after the next entry was set in progress counts for the next entry — what matters is when the call ended', { skip: NEEDS_SQLITE }, async (t) => {
  const { workspace, dir, root, work, db } = await workspaceWithRecords(t);
  // The second call began while TASK1.1 was in progress and took five seconds: it ended after TASK1.2 was set in progress.
  recordWith(dir, root, [{ id: 'turn-1', startedAt: at(1797800000000), calls: [{ at: 1797800004000, input: 1000 }, { at: 1797800009000, input: 5000, ms: 5000 }] }]);
  work('TASK1.1', 1797800000000, 1797800006000);
  work('TASK1.2', 1797800007000, 1797800020000);
  assert.deepEqual(collected(workspace), [1, 1, 0]);
  assert.deepEqual(segmentsOf(db).map((row) => [row[1], row[3], row[5], row[6]]), [[1, 'TASK1.1', 1, 1000], [2, 'TASK1.2', 1, 5000]]);
});

test('用量：a turn that goes on is read again whole — a segment that grows is the same row, a new segment is a new row, and a segment the turn no longer has is taken away', { skip: NEEDS_SQLITE }, async (t) => {
  const { workspace, dir, root, work, db } = await workspaceWithRecords(t);
  const turn = { id: 'turn-1', startedAt: at(1797800000000), calls: [{ at: 1797800001000, input: 1000 }] };
  const file = recordWith(dir, root, [turn]);
  work('TASK1.1', 1797800000000, 1797800006000);
  work('TASK1.2', 1797800007000, 1797800020000);
  assert.deepEqual(collected(workspace), [1, 1, 0]);
  const [first] = db.prepare('SELECT id FROM usage').all();
  // The turn goes on under the same task: the row takes the numbers and stays the same row.
  appendFileSync(file, `${lineOfCall(turn, { at: 1797800005000, input: 2000 }, root, 'fixture-session-1')}\n`);
  assert.deepEqual(collected(workspace), [1, 0, 0]);
  assert.deepEqual(db.prepare('SELECT id, code, model_calls, input_tokens FROM usage').all().map((row) => [row.id === first.id, row.code, row.model_calls, row.input_tokens]), [[true, 'TASK1.1', 2, 3000]]);
  // The work moves on to the other task: a second segment is a new row.
  appendFileSync(file, `${lineOfCall(turn, { at: 1797800008000, input: 4000 }, root, 'fixture-session-1')}\n`);
  assert.deepEqual(collected(workspace), [1, 0, 0]);
  assert.deepEqual(segmentsOf(db).map((row) => [row[1], row[3], row[5], row[6]]), [[1, 'TASK1.1', 2, 3000], [2, 'TASK1.2', 1, 4000]]);
  // The work sessions are rewritten — the first ends before the turn began and the second covers the whole turn —, and the turn goes on: read again whole, the whole turn is the second task's — one segment again. The first row takes what the turn states now and the row of the segment that is gone is taken away.
  changeRow(db, 'work_log', 'work-TASK1.1', { ended_at: at(1797799999000) });
  changeRow(db, 'work_log', 'work-TASK1.2', { started_at: at(1797799990000) });
  appendFileSync(file, `${lineOfCall(turn, { at: 1797800015000, input: 8000 }, root, 'fixture-session-1')}\n`);
  assert.deepEqual(collected(workspace), [1, 0, 0]);
  assert.deepEqual(db.prepare('SELECT id, code, model_calls, input_tokens FROM usage').all().map((row) => [row.id === first.id, row.code, row.model_calls, row.input_tokens]), [[true, 'TASK1.2', 4, 15000]]);
});

test('用量：a turn the board wrote is not cut by its calls — it stays one row the board attributed by its session, and only its numbers are completed', { skip: NEEDS_SQLITE }, async (t) => {
  const { workspace, dir, root, work, db } = await workspaceWithRecords(t);
  recordWith(dir, root, [{ id: 'turn-1', startedAt: at(1797800000000), calls: [{ at: 1797800001000, input: 1000 }, { at: 1797800008000, input: 4000 }] }]);
  work('TASK1.1', 1797800000000, 1797800006000);
  work('TASK1.2', 1797800007000, 1797800020000);
  // The board wrote the turn after its first call, for the session on TASK1.1.
  writeTurn(db, { entry: { reqCode: 'REQ001', code: 'TASK1.1' }, sessionId: 'sess-1', agentSessionId: 'fixture-session-1', requestId: 'turn-1', turn: 1, source: 'ui-agent', complete: false, ...turnOf([{ at: 1797800001000, input: 1000, hit: 0, miss: 1000, output: 10, thinking: 0, credit: null, modelMs: 1000, model: 'glm-5.4' }]) });
  assert.deepEqual(collected(workspace), [1, 0, 0]);
  assert.deepEqual(segmentsOf(db).map((row) => [row[0], row[1], row[3], row[4], row[5], row[6]]), [[1, 1, 'TASK1.1', 'ui-agent', 2, 5000]]);
});

test('用量：a conversation whose record file is gone is not read again — its rows stay as they are', { skip: NEEDS_SQLITE }, async (t) => {
  const { workspace, dir, root, work, db } = await workspaceWithRecords(t);
  const file = recordWith(dir, root, [{ id: 'turn-1', startedAt: at(1797800000000), calls: [{ at: 1797800001000, input: 1000 }] }]);
  work('TASK1.1', 1797800000000, 1797800006000);
  assert.deepEqual(collected(workspace), [1, 1, 0]);
  const before = segmentsOf(db);
  // The reading progress starts over — as the migration to version 8 does — but the record file is gone: nothing is read and nothing changes.
  changeRow(db, 'usage_progress', 'fixture-session-1', { offset: 0, size: 0 });
  rmSync(file);
  assert.deepEqual(collected(workspace), [0, 0, 0]);
  assert.deepEqual(segmentsOf(db), before);
});

// ---- The export

/** A usage row for the tests of the sums: a turn of `agent` with `input` tokens, of which `hit` came from the cache, and `output` tokens, taking `ms` of model time. */
function turnRow(db, { agent, requestId = 'turn-1', entry = null, sessionId = null, source = 'cli', input = 1000, hit = 800, output = 100, ms = 60000, credit = 1 }) {
  return writeTurn(db, { entry, sessionId, agentSessionId: agent, requestId, turn: 1, source, startedAt: at(1797800000000), endedAt: at(1797800006000), model: 'glm-5.4', modelCalls: 1, inputTokens: input, cacheHitTokens: hit, cacheMissTokens: input - hit, outputTokens: output, thinkingTokens: 10, credit, modelMs: ms });
}

test('用量：usage export writes a line for the requirement, each feature, task and step with the tokens and the two kinds of agent hours, each the sum of what the usage table holds for it and the entries under it; without usage the header alone', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await makeSuite(t);
  const workspace = openWorkspace({ cwd: made.root });
  t.after(() => workspace.close());
  const { db } = workspace;
  const [requirement, feature, task, step, other] = ['REQ001', 'FT01', 'TASK1.1', 'STEP1.1.1', 'TASK1.2'].map(made.item);
  // Without any usage the header alone is written.
  const empty = await made.run(['usage', 'export']);
  assert.equal(empty.code, 0, empty.stderr);
  assert.equal(empty.stdout, '编号,层级,轮次,模型调用次数,输入 token,其中缓存命中,其中缓存未命中,输出 token,其中思考,额度,agent 预估（小时）,人工预估（小时）,agent 实际（小时）,人工实际（小时）\n');
  // A turn the board wrote for a session about TASK1.1, a turn of a conversation nobody started from the page attributed to a step of it, one attributed to no entry but counted for the requirement, and one that counts for the workspace alone.
  turnRow(db, { agent: 'board-1', entry: task, sessionId: 'sess-1', source: 'ui-agent', input: 3000, hit: 2000, output: 300, ms: 180000, credit: 2.5 });
  turnRow(db, { agent: 'ide-1', entry: step, input: 1000, hit: 800, output: 100, ms: 60000 });
  turnRow(db, { agent: 'ide-2', entry: { reqCode: 'REQ001', code: null }, input: 500, hit: 0, output: 50, ms: 30000, credit: null });
  turnRow(db, { agent: 'ide-3', input: 200, hit: 200, output: 20, ms: 10000 });
  const exported = await made.run(['usage', 'export', '--req', 'REQ001']);
  assert.equal(exported.code, 0, exported.stderr);
  const lines = exported.stdout.trimEnd().split('\n');
  // An entry with no usage in its scope states no line.
  assert.deepEqual(lines.map((line) => line.split(',').slice(0, 2)), [['编号', '层级'], ['REQ001', '需求'], ['FT01', '特性'], ['TASK1.1', '任务'], ['STEP1.1.1', '步骤']]);
  assert.equal(lines.some((line) => line.startsWith('TASK1.2,')), false);
  // The line of a task sums its own usage and that of its steps; the line of the requirement counts what was attributed to no entry of it as well; the hours of the work sessions are those of the entry and the entries under it, the hours of the model calls those of its usage.
  const rowOf = (code) => lines.find((line) => line.startsWith(`${code},`)).split(',');
  assert.deepEqual(rowOf('STEP1.1.1'), ['STEP1.1.1', '步骤', '1', '1', '1000', '800', '200', '100', '10', '1', '', '', '0.0167', '']);
  assert.deepEqual(rowOf('TASK1.1'), ['TASK1.1', '任务', '2', '2', '4000', '2800', '1200', '400', '20', '3.5', '', '', '0.0667', '']);
  assert.deepEqual(rowOf('REQ001'), ['REQ001', '需求', '3', '3', '4500', '2800', '1700', '450', '30', '3.5', '', '', '0.075', '']);
  // Without --req every requirement is exported, and the turn that counts for the workspace alone is in no line of an entry.
  const all = await made.run(['usage', 'export']);
  assert.equal(all.stdout.trimEnd().split('\n').length, lines.length);
  assert.equal(all.stdout.includes('200,200,0,20'), false);
  // An English workspace writes the header and the levels in English.
  const english = await makeSuite(t, { lang: 'en-US' });
  assert.match((await english.run(['usage', 'export'])).stdout, /^Code,Level,Turns,Model calls,Input tokens,of which cache hits,of which cache misses,Output tokens,of which reasoning,Credit,Agent estimate \(hours\),Human estimate \(hours\),Agent actual \(hours\),Human actual \(hours\)\n$/);
  // A requirement that is not registered is an error, and an option that is not known is a usage error.
  const missing = await made.run(['usage', 'export', '--req', 'REQ009']);
  assert.deepEqual([missing.code, missing.stdout], [1, '']);
  assert.match(missing.stderr, /REQ009 is not in the index of the tracking store; run `asdm-backlogs sync` first/);
  assert.equal((await made.run(['usage', 'export', '--csv'])).code, 2);
});

test('用量：the usage of a turn is attributed to the entry a work session of the conversation claimed before any other that was open at the time', { skip: NEEDS_SQLITE }, () => {
  const { db, task, other, work } = workingStore();
  // Another entry was being worked on while the turn ran, by another conversation; the conversation of the turn claimed TASK1.2.
  work(task, at(1797800000000), at(1797800100000), 'conversation-1');
  work(other, at(1797800000000), at(1797800100000), 'conversation-2');
  assert.deepEqual(attributeTurn(db, { agentSessionId: 'conversation-2', startedAt: at(1797800001000), endedAt: at(1797800002000) }), { reqCode: 'REQ001', code: 'TASK1.2' });
  assert.deepEqual(attributeTurn(db, { agentSessionId: 'conversation-1', startedAt: at(1797800001000), endedAt: at(1797800002000) }), { reqCode: 'REQ001', code: 'TASK1.1' });
  // The totals are kept by the codes of the entry.
  writeTurn(db, { entry: task, agentSessionId: 'conversation-1', requestId: 'turn-1', turn: 1, source: 'cli', startedAt: at(1797800000000), endedAt: at(1797800006000), modelCalls: 1, inputTokens: 10, cacheHitTokens: 0, cacheMissTokens: 10, outputTokens: 1, thinkingTokens: 0, credit: null, modelMs: 5000 });
  assert.deepEqual(usageTotals(db).byEntry.get('REQ001|TASK1.1').modelMs, 5000);
  assert.equal(usageTotals(db).byEntry.has('REQ001|TASK1.2'), false);
});

test('人工时：the presence of a person is estimated between their actions — the messages of a conversation, the changes they made and the decisions they ruled — and recorded once', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await makeSuite(t);
  const workspace = openWorkspace({ cwd: made.root });
  t.after(() => workspace.close());
  const { db } = workspace;
  const home = mkdtempSync(join(tmpdir(), 'asdm-backlogs-usage-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  workspace.usageHome = home;
  const dir = recordDirOf(made.root, { home });
  mkdirSync(dir, { recursive: true });
  // The conversation claimed TASK1.1; a person sent three messages — ten minutes apart, then two hours later.
  const task = made.item('TASK1.1');
  openWork(db, task, { at: at(1797800000000), sessionId: 'talk-1' });
  const message = (id, timestamp) => `${JSON.stringify({ id, parentId: null, timestamp, type: 'message', role: 'user', providerData: { conversationRequestId: `turn-${id}` }, sessionId: 'talk-1', message: { role: 'user', content: '' }, cwd: made.root })}\n`;
  writeFileSync(join(dir, 'talk-1.jsonl'), message('m1', 1797800000000) + message('m2', 1797800600000) + message('m3', 1797807800000));
  // A person changed the status of TASK1.2 on the board, and ruled a decision at a stated time.
  recordEvent(db, { entry: made.item('TASK1.2'), kind: 'status', fromStatus: 'doing', toStatus: 'todo', at: at(1797800660000), actor: 'human', source: 'board' });
  const first = estimateHumanPresence(workspace);
  assert.deepEqual(first, { actions: 4, written: 2 });
  const estimates = db.prepare("SELECT req_code, code, hours, source, actor, session_id FROM work_log WHERE source = 'estimate' ORDER BY started_at").all();
  // Ten minutes between the two messages, attributed to the entry the conversation claimed; a minute between the second message and the change the person made, attributed to the entry of the change.
  assert.deepEqual(estimates.map((row) => [row.req_code, row.code, Math.round(row.hours * 60), row.actor, row.session_id]), [['REQ001', 'TASK1.1', 10, 'human', 'talk-1'], ['REQ001', 'TASK1.2', 1, 'human', 'talk-1']]);
  // The two hours until the third message count as no presence.
  assert.equal(estimates.length, 2);
  // Running it again records nothing twice.
  assert.deepEqual(estimateHumanPresence(workspace), { actions: 4, written: 0 });
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM work_log WHERE source = 'estimate'").get().count, 2);
  // The estimate is the actual human hours of the entry until a person times or confirms them.
  assert.deepEqual(hoursOf(db, task).human, { estimate: null, actual: 0.16666666666666666, from: 'estimate' });
  // The decision a person ruled at a stated time counts as well: a document of the workspace records it.
  const dir2 = join(made.suite, 'decisions');
  const decision = join(dir2, 'DECISION1-confirm-sample.md');
  const text = readFileSync(decision, 'utf8');
  writeFileSync(decision, text.replace('ruled_at: "2026-12-18"', 'ruled_at: "2026-12-26T01:00:00.000Z"'));
  assert.equal((await made.run(['sync'])).code, 0);
  // The time of the ruling is one action among the others; the messages of the record file lie in 2026 and the ruling in 2026-12 — far apart, so nothing more is estimated between them.
  assert.equal(humanActionsOf(workspace).some((action) => action.entry?.code === 'REQ001' && action.agentSessionId === null), true);
});

test('人工时：the messages of a person are found in record files without reading every line as text — a line that merely tells of the user is no message —, and a record file is read again only once it changed', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await makeSuite(t);
  const workspace = openWorkspace({ cwd: made.root });
  t.after(() => workspace.close());
  const home = mkdtempSync(join(tmpdir(), 'asdm-backlogs-usage-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  workspace.usageHome = home;
  const dir = recordDirOf(made.root, { home });
  mkdirSync(dir, { recursive: true });
  // Lines of the conversation that are not the person's: an assistant's message that tells of the user in prose, and one that quotes the word in a string of JSON, where the quotation marks are written escaped.
  const others = [
    { id: 'a1', timestamp: 1797800000000, type: 'message', role: 'assistant', message: { role: 'assistant', content: 'the user asked for the board' }, sessionId: 'talk-2' },
    { id: 'a2', timestamp: 1797800100000, type: 'message', role: 'assistant', message: { role: 'assistant', content: 'the word is "user", written escaped' }, sessionId: 'talk-2' },
    { id: 'c1', timestamp: 1797800200000, type: 'tool_call', name: 'read', sessionId: 'talk-2' },
  ].map((record) => JSON.stringify(record)).join('\n');
  const file = join(dir, 'talk-2.jsonl');
  // A message of the person written with spaces around the colons, as a record file may be written; no newline ends it yet — it is still being written.
  const message = '{ "id": "m1", "timestamp": 1797800300000, "type": "message", "role": "user", "sessionId": "talk-2", "message": { "role": "user", "content": "" } }';
  writeFileSync(file, `${others}\n${message}`);
  const messagesOf = (actions) => actions.filter((action) => action.agentSessionId === 'talk-2').map((action) => action.at);
  // The last line is not complete: nothing of the person is found yet, and the lines that tell of the user are no messages.
  assert.deepEqual(messagesOf(humanActionsOf(workspace)), []);
  const known = workspace.recordMessages.get('talk-2.jsonl');
  // The file did not change: what it held is kept and not read again.
  humanActionsOf(workspace);
  assert.equal(workspace.recordMessages.get('talk-2.jsonl'), known);
  // The file grew: it is read again — the line that was being written is complete now, and a message follows it.
  appendFileSync(file, `\n${JSON.stringify({ id: 'm2', timestamp: 1797800400000, type: 'message', role: 'user', sessionId: 'talk-2', message: { role: 'user', content: '' } })}\n`);
  assert.deepEqual(messagesOf(humanActionsOf(workspace)), [1797800300000, 1797800400000]);
  assert.notEqual(workspace.recordMessages.get('talk-2.jsonl'), known);
});

test('工时：the agent hours and the human hours of an entry — the estimates as its document states them, the actual hours from the usage and from what states the presence of a person; a total is the entry and the entries under it', { skip: NEEDS_SQLITE }, async (t) => {
  const made = await makeSuite(t);
  const workspace = openWorkspace({ cwd: made.root });
  t.after(() => workspace.close());
  const { db } = workspace;
  // The documents state the two estimates; the index holds them.
  const edit = (path, change) => writeFileSync(path, change(readFileSync(path, 'utf8')));
  edit(made.feature, (text) => text.replace('summary: ', 'estimate_agent_hours: 10\nestimate_human_hours: 4\nsummary: '));
  edit(made.task1, (text) => text.replace('feature: "FT01"', 'feature: "FT01"\nestimate_agent_hours: 3\nestimate_human_hours: 1'));
  assert.equal((await made.run(['sync'])).code, 0);
  const task = made.item('TASK1.1');
  const feature = made.item('FT01');
  assert.deepEqual(hoursOf(db, task), { agent: { estimate: 3, actual: null }, human: { estimate: 1, actual: null, from: null } });
  // A turn attributed to the step of the task: its model calls are the agent hours of the step, and of the task with what lies under it.
  writeTurn(db, { entry: made.item('STEP1.1.1'), agentSessionId: 'ide-1', requestId: 'turn-1', turn: 1, source: 'cli', startedAt: at(1797800000000), endedAt: at(1797800006000), modelCalls: 1, inputTokens: 10, cacheHitTokens: 0, cacheMissTokens: 10, outputTokens: 1, thinkingTokens: 0, credit: null, modelMs: 1800000 });
  assert.deepEqual(hoursTotalOf(db, task).agent, { estimate: 3, actual: 0.5 });
  // The human hours: an estimate of the presence, then a timer a person started, then a number a person confirmed — each takes precedence over the one before.
  recordHumanEstimate(db, { entry: task, startedAt: at(1797800000000), endedAt: at(1797801800000) });
  assert.deepEqual(hoursOf(db, task).human, { estimate: 1, actual: 0.5, from: 'estimate' });
  openWork(db, task, { at: at(1797800000000), actor: 'human', source: 'cli' });
  closeWork(db, task, { at: at(1797803600000) });
  assert.deepEqual(hoursOf(db, task).human, { estimate: 1, actual: 1, from: 'timer' });
  confirmHumanHours(db, task, 1.25, { at: at(1797803700000) });
  assert.deepEqual(hoursOf(db, task).human, { estimate: 1, actual: 1.25, from: 'confirm' });
  // A later confirmation replaces the earlier one; the hours have to be a number of 0 or more.
  confirmHumanHours(db, task, 2, { at: at(1797803800000) });
  assert.throws(() => confirmHumanHours(db, task, -1), /the human hours of TASK1\.1 are a number of hours of 0 or more: -1/);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM work_log WHERE source = 'confirm'").get().count, 1);
  assert.equal(hoursOf(db, task).human.actual, 2);
  // The feature states its own estimate; its actual agent hours are its own — none — and those of the entries under it; the human hours are summed on their own.
  assert.deepEqual(hoursTotalOf(db, feature), { agent: { estimate: 13, actual: 0.5 }, human: { estimate: 5, actual: 2 } });
  // The actual hours are written into no document.
  assert.equal(readFileSync(made.task1, 'utf8').includes('actual'), false);
});
