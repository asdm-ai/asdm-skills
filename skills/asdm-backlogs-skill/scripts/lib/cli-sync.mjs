// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The sync command on the layout of feature 4G: it checks the documents against the data dictionary, builds the index of the store again out of them — the entries, their links and the files linked to them — and exports the history. The documents are the only source of what an entry states; a status that was changed in a document by hand is recorded as an event that came from the document. The command writes no document.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { kindOfCode, parseCode } from './codes.mjs';
import { isReservation } from './cli-create.mjs';
import { validateFrontmatter } from './dictionary.mjs';
import { parseDocument } from './frontmatter.mjs';
import { scanSuite } from './docs.mjs';
import { syncFiles, typeOfFile } from './files.mjs';
import { importLedger } from './ledger.mjs';
import { compileAgentsMd } from './manifest.mjs';
import { parseOptions } from './options.mjs';
import { MEMORY_FILES, storePath } from './paths.mjs';
import { changeRow, entryId, getRow, insertRow, listRows, newGuid, transaction } from './schema.mjs';
import { changeStatus, recordEvent } from './tracking.mjs';
import { collectUsage } from './usage.mjs';
import { writeProgress } from './progress.mjs';
import { codesOf, readVocab } from './vocab.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// How the issues of a document are reported, by their type.
export const ISSUE_LINES = {
  'zh-CN': {
    'file-of-another-requirement': (issue) => `${issue.path}：文件名里的需求编号是 ${issue.found}，目录是 ${issue.expected}`,
    'duplicate-file': (issue) => `${issue.path}：${issue.code ? `${issue.code} 有` : '这个需求有'}两份${{ plan: ' Plan', solution: ' Solution', feature: '特性概览', task: '任务文档', hotfix: ' Hotfix 条目文档' }[issue.kind] ?? '文档'}`,
    'step-outside-task': (issue) => `${issue.path} 第 ${issue.line} 行：${issue.code} 不在它的任务下面`,
    'frontmatter-missing': (issue) => `${issue.path}：文档没有 frontmatter`,
    'kind-mismatch': (issue) => `${issue.path}：文档在这里是 ${issue.expected}，frontmatter 里的 kind 是 "${issue.found}"`,
    'code-mismatch': (issue) => `${issue.path}：文档的编号是 ${issue.expected}，frontmatter 里的 code 是 "${issue.found}"`,
    'document-unreadable': (issue) => `${issue.path}：文档读不出来：${issue.message}`,
    'document-without-frontmatter': (issue) => `${issue.path}：进入 backlogs 的 Markdown 文档都要有 frontmatter（kind 是 document）`,
    'document-kind': (issue) => `${issue.path}：这份文档的 frontmatter 应是 ${issue.expected}，写的是 ${issue.found}`,
    'frontmatter': (issue) => `${issue.path}：frontmatter 的 ${issue.field} 不符合数据字典：${issue.message}`,
    'old-layout': (issue) => `${issue.path}：这是旧布局里的文件；新布局里特性在以编号命名的目录里，Hotfix 条目在 hotfix/ 下`,
    'misplaced-file': (issue) => `${issue.path}：${issue.kind === 'task' ? '任务文档' : 'Hotfix 条目'}要放在${issue.kind === 'task' ? '它的特性目录' : ' hotfix/ '}下`,
    'unexpected-directory': (issue) => `${issue.path}：目录约定里没有这个目录`,
    'file-of-another-feature': (issue) => `${issue.path}：文件名里的特性编号是 ${issue.found}，目录是 ${issue.expected}`,
    'task-of-another-feature': (issue) => `${issue.path}：任务属于特性 ${issue.found}，目录是 ${issue.expected}`,
    'step-without-category': (issue) => `${issue.path} 第 ${issue.line} 行：${issue.code} 没有写类别`,
    'hotfix-step-with-category': (issue) => `${issue.path} 第 ${issue.line} 行：${issue.code} 是 Hotfix 条目的验证步骤，不带类别`,
    'directory-unreadable': (issue) => `${issue.path} 无法读取：${issue.message}`,
    unrecognized: (issue) => `${issue.path}：不是需求目录，已忽略`,
    'step-outside-hotfix': (issue) => `${issue.path} 第 ${issue.line} 行：${issue.code} 不在 Hotfix 条目里${issue.hotfix ? `（它写在了 ${issue.hotfix} 里，却编着别的条目的号）` : '（这一行之前没有条目）'}`,
    'hotfix-sections': (issue) => `${issue.path} 第 ${issue.line} 行：${issue.code} 缺少「${issue.missing.join('、')}」${issue.missing.length > 1 ? '这几节' : '这一节'}`,
    'ledger-conflict': (conflict) => `账本里 ${conflict.code ?? conflict.id} 的这条记录指向跟踪库里没有的记录，没有导入`,
    'code-taken': (conflict) => `${conflict.code} 的编号已被另一条记录占用，账本里的这条记录没有导入（标识 ${conflict.id}）`,
    'ledger-unreadable': (issue) => `账本无法读取：${issue.message}`,
    'file-unattributed': (issue) => `${issue.path}：无法归属的文件或目录，不在目录约定覆盖的范围内；用 asdm-backlogs attach 登记`,
    'link-broken': (issue) => `${issue.document}：指向 ${issue.target} 的链接没有可以打开的文件`,
    'lfs-pointer': (issue) => `${issue.path}：Git LFS 对象还没有下载，文件是指针文本`,
  },
  'en-US': {
    'file-of-another-requirement': (issue) => `${issue.path}: its name carries the requirement ${issue.found}; the directory is ${issue.expected}`,
    'duplicate-file': (issue) => `${issue.path}: two ${{ plan: 'Plans', solution: 'Solutions', feature: 'feature overviews', task: `documents of ${issue.code}`, hotfix: `documents of ${issue.code}` }[issue.kind] ?? 'documents'}`,
    'step-outside-task': (issue) => `${issue.path}, line ${issue.line}: ${issue.code} is not under its task`,
    'frontmatter-missing': (issue) => `${issue.path}: the document has no frontmatter`,
    'kind-mismatch': (issue) => `${issue.path}: the document is a ${issue.expected} here, but its frontmatter says kind "${issue.found}"`,
    'code-mismatch': (issue) => `${issue.path}: the code of the document is ${issue.expected}, but its frontmatter says code "${issue.found}"`,
    'document-unreadable': (issue) => `${issue.path}: the document cannot be read: ${issue.message}`,
    'document-without-frontmatter': (issue) => `${issue.path}: every Markdown document that enters the backlogs carries a frontmatter (kind document)`,
    'document-kind': (issue) => `${issue.path}: the frontmatter of this document should say ${issue.expected}, but says ${issue.found}`,
    'frontmatter': (issue) => `${issue.path}: the field ${issue.field} of the frontmatter does not follow the data dictionary: ${issue.message}`,
    'old-layout': (issue) => `${issue.path}: a file of the layout from before; a feature is a directory named by its code, a Hotfix entry a document under hotfix/`,
    'misplaced-file': (issue) => `${issue.path}: a document of ${issue.kind === 'task' ? 'a task belongs in the directory of its feature' : 'a Hotfix entry belongs under hotfix/'}`,
    'unexpected-directory': (issue) => `${issue.path}: no convention of the directories covers this directory`,
    'file-of-another-feature': (issue) => `${issue.path}: its name carries the feature ${issue.found}; the directory is ${issue.expected}`,
    'task-of-another-feature': (issue) => `${issue.path}: the task belongs to the feature ${issue.found}; the directory is ${issue.expected}`,
    'step-without-category': (issue) => `${issue.path}, line ${issue.line}: ${issue.code} states no category`,
    'hotfix-step-with-category': (issue) => `${issue.path}, line ${issue.line}: ${issue.code} is a verification step of a Hotfix entry and takes no category`,
    'directory-unreadable': (issue) => `${issue.path} cannot be read: ${issue.message}`,
    unrecognized: (issue) => `${issue.path}: not a requirement directory; left out`,
    'step-outside-hotfix': (issue) => `${issue.path}, line ${issue.line}: ${issue.code} is not a verification step where it stands${issue.hotfix ? ` (it lies inside ${issue.hotfix} but names another entry)` : ' (no entry precedes this line)'}`,
    'hotfix-sections': (issue) => `${issue.path}, line ${issue.line}: ${issue.code} lacks the section(s) ${issue.missing.join(', ')}`,
    'ledger-conflict': (conflict) => `${conflict.code ?? conflict.id} in the ledger names a record that is not in the store, so the record was not imported`,
    'code-taken': (conflict) => `${conflict.code} is taken by another record, so this record of the ledger was not imported (identifier ${conflict.id})`,
    'ledger-unreadable': (issue) => `the ledger cannot be read: ${issue.message}`,
    'file-unattributed': (issue) => `${issue.path}: a file or directory that no convention covers; link it with asdm-backlogs attach`,
    'link-broken': (issue) => `${issue.document}: the link to ${issue.target} reaches no file`,
    'lfs-pointer': (issue) => `${issue.path}: its Git LFS object was not downloaded; the file is the pointer`,
  },
};

// The texts of the report in the working languages.
const TEXT = {
  'zh-CN': {
    colon: '：',
    list: '、',
    ledger: '导入账本',
    inserted: '新增',
    updated: '更新',
    both: (count) => `两边都保留 ${count}`,
    markers: (count) => `（账本里有 ${count} 处合并冲突，两边都已读入）`,
    registered: '登记',
    index: '索引',
    kinds: { req: '需求', ft: '特性', task: '任务', step: '步骤', hotfix: 'Hotfix 条目' },
    hotfix: 'Hotfix',
    count: (word, count) => `${word} ${count}`,
    adopted: '采用文档',
    handEdited: (count) => `手改的状态 ${count} 处已采用；下次请用 asdm-backlogs status 改状态`,
    upstreamOpen: '上游依赖没有完成',
    handEditedInProgress: (code, entries) => `${code}：在文档里被改为「进行中」，但上游依赖还没有完成：${entries}`,
    paren: (text) => `（${text}）`,
    plans: '进度概要',
    none: '无',
    planUpdated: (count) => `更新了 ${count} 份 Plan`,
    agents: 'AGENTS.md',
    regenerated: '已重新生成',
    upToDate: '无需更新',
    codes: '编号冲突',
    files: '关联文件',
    filesChanged: (result) => `新增 ${result.added}、恢复 ${result.restored}、更新 ${result.changed}、标记删除 ${result.deleted}`,
    issues: '文档问题',
    unreadable: '读不出的状态',
    usage: (turns, failed, human) => `用量${failed > 0 ? `：新增 ${turns} 轮，${failed} 个会话记录读取失败（详见 check）` : `：新增 ${turns} 轮`}${human > 0 ? `；人工时估计 ${human} 段` : ''}`,
  },
  'en-US': {
    colon: ': ',
    list: ', ',
    ledger: 'Ledger imported',
    inserted: 'inserted',
    updated: 'updated',
    both: (count) => `${count} kept from both sides`,
    markers: (count) => ` (${count} merge conflict(s) in the ledger; both sides were read)`,
    registered: 'Registered',
    index: 'Index',
    kinds: { req: 'requirements', ft: 'features', task: 'tasks', step: 'steps', hotfix: 'Hotfix entries' },
    hotfix: 'Hotfix entries',
    count: (word, count) => `${count} ${word}`,
    adopted: 'Status changes taken from the documents',
    handEdited: (count) => `${count} status change(s) were read from the documents; change a status with asdm-backlogs status next time`,
    upstreamOpen: 'Upstream entries not completed',
    handEditedInProgress: (code, entries) => `${code}: set in progress in its document while the entries it depends on are not completed: ${entries}`,
    paren: (text) => ` (${text})`,
    plans: 'Progress summary',
    none: 'none',
    planUpdated: (count) => `${count} Plan(s) updated`,
    agents: 'AGENTS.md',
    regenerated: 'compiled again',
    upToDate: 'up to date',
    codes: 'Code conflicts',
    files: 'Files linked',
    filesChanged: (result) => `${result.added} added, ${result.restored} restored, ${result.changed} changed, ${result.deleted} marked as deleted`,
    issues: 'Document issues',
    unreadable: 'a status that cannot be read',
    usage: (turns, failed, human) => `Usage${failed > 0 ? `: ${turns} turn(s) added, ${failed} record file(s) could not be read (see check)` : `: ${turns} turn(s) added`}${human > 0 ? `; human presence estimated in ${human} span(s)` : ''}`,
  },
};

/** The entries of a directory; none when the directory does not exist. */
function entriesOf(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/** The item of a feature, a task or a step of a requirement that is not deleted and holds the code; `undefined` when there is none. */
export function childItem(db, rootId, code) {
  return db.prepare('SELECT * FROM item WHERE root_id = ? AND code = ? AND deleted_at IS NULL').get(rootId, code);
}


/** The kind of a document of the data dictionary that an entry of the index is: the Plan of a requirement, the overview of a feature, a task, a Hotfix entry. */
const DOCUMENT_KIND = { req: 'requirement', ft: 'feature', task: 'task', hotfix: 'hotfix' };

/** The report of one run of the command. */
function newReport() {
  return { ledger: undefined, index: { req: 0, ft: 0, task: 0, step: 0, hotfix: 0 }, registered: { req: 0, ft: 0, task: 0, step: 0, hotfix: 0 }, adopted: 0, plans: 0, codes: [], issues: [], warnings: [], files: { added: 0, restored: 0, changed: 0, deleted: 0 }, agents: false, usage: null };
}

/**
 * The entries a suite holds, in the order they are written: the requirement
 * by its directory, every feature by its overview, its tasks and their steps,
 * and every Hotfix entry with its verification steps. Each names its kind,
 * its code, its parent, its document and the status its document states.
 */
function entriesOfSuite(suite) {
  const entries = [{ kind: 'req', code: suite.code, parent: null, path: suite.path, status: suite.status, data: suite.data }];
  for (const feature of suite.features) {
    entries.push({ kind: 'ft', code: feature.code, parent: suite.code, path: feature.path, status: feature.status, data: feature.data });
    for (const task of feature.tasks) {
      entries.push({ kind: 'task', code: task.code, parent: feature.code, path: task.path, status: task.status, data: task.data });
      for (const step of task.steps) entries.push({ kind: 'step', code: step.code, parent: task.code, path: step.path, status: step.status, data: null });
    }
  }
  for (const entry of suite.hotfixes) {
    entries.push({ kind: 'hotfix', code: entry.code, parent: suite.code, path: entry.path, status: entry.status, data: entry.data });
    for (const step of entry.steps) entries.push({ kind: 'step', code: step.code, parent: entry.code, path: step.path, status: step.status, data: null });
  }
  return entries;
}

/**
 * Takes entries out of the index, children first — a step before its task,
 * a task before its feature. The history that named them by their identifier
 * in the index keeps them by their codes: the identifier is cleared, nothing
 * is deleted. The links and the files linked to them go with them.
 */
function forget(db, rows) {
  const depth = { step: 0, task: 1, hotfix: 1, ft: 2, req: 3 };
  for (const row of [...rows].sort((a, b) => depth[a.kind] - depth[b.kind])) {
    for (const table of ['event', 'work_log', 'usage', 'session']) db.prepare(`UPDATE ${table} SET item_id = NULL WHERE item_id = ?`).run(row.id);
    db.prepare('UPDATE usage SET root_id = NULL WHERE root_id = ?').run(row.id);
    db.prepare('DELETE FROM link WHERE from_id = ? OR to_id = ?').run(row.id, row.id);
    db.prepare('DELETE FROM item_file WHERE item_id = ?').run(row.id);
    db.prepare('DELETE FROM item WHERE id = ?').run(row.id);
  }
}

/**
 * Builds the index of a requirement again out of its documents. An entry the
 * index knew keeps its record — and so its history reaches it — and takes
 * what its document states now; a status that differs from the one the index
 * read last time is recorded as a change that came from the document, by
 * nobody known. An entry the documents hold that the index did not know is
 * added, and — when the index knew the requirement before — its creation is
 * recorded. An entry the documents hold no longer leaves the index; the
 * history keeps it, by the codes of the entry. After a run that built the
 * index from nothing there is nothing to compare with: the recording starts
 * with the next change.
 */
function indexSuite(ctx, suite) {
  const { db, root, report } = ctx;
  const suitePath = storePath(root, suite.path);
  // The requirement: a number that was reserved and whose documents appeared becomes the requirement itself.
  let requirement = db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NULL ORDER BY rowid").get(suite.code);
  const known = requirement !== undefined && !isReservation(requirement);
  if (requirement !== undefined && isReservation(requirement)) {
    db.prepare('UPDATE item SET path = ?, seq = ?, req_code = ?, substatus = ? WHERE id = ?').run(suitePath, parseCode(suite.code).numbers[0], suite.code, suite.data?.substatus ?? null, requirement.id);
    requirement = getRow(db, 'item', requirement.id);
    changeStatus(db, requirement, suite.status ?? 'todo', { actor: 'unknown', source: 'document' });
  } else if (requirement === undefined) {
    const id = entryId(suite.code, suite.code);
    insertRow(db, 'item', { id, kind: 'req', parent_id: null, root_id: id, req_code: suite.code, code: suite.code, path: suitePath, seq: parseCode(suite.code).numbers[0], status: suite.status ?? 'todo', substatus: suite.data?.substatus ?? null });
    requirement = getRow(db, 'item', id);
    report.registered.req += 1;
  } else if ((suite.status ?? 'todo') !== requirement.status) {
    changeStatus(db, requirement, suite.status ?? 'todo', { actor: 'unknown', source: 'document' });
    requirement = getRow(db, 'item', requirement.id);
    report.adopted += 1;
  }
  // The sub-status the Plan states now is written into the record of the requirement; the documents are the one source of it.
  if ((suite.data?.substatus ?? null) !== (requirement.substatus ?? null)) {
    changeRow(db, 'item', requirement.id, { substatus: suite.data?.substatus ?? null });
    requirement = getRow(db, 'item', requirement.id);
  }
  const rootId = requirement.id;
  const before = new Map(db.prepare('SELECT * FROM item WHERE root_id = ? AND id <> ? AND deleted_at IS NULL').all(rootId, rootId).map((row) => [row.code, row]));
  const wanted = entriesOfSuite(suite);
  const ids = new Map([[suite.code, rootId]]);
  const seen = new Set([rootId]);
  let order = 0;
  for (const entry of wanted.slice(1)) {
    // An entry whose document could not be read — it is reported with the issues of the suite — is not in the index.
    if (entry.path === null) continue;
    order += 1;
    const previous = before.get(entry.code);
    const id = previous?.kind === entry.kind ? previous.id : entryId(suite.code, entry.code);
    const parentId = ids.get(entry.parent);
    // An entry whose parent could not be read — a task in the directory of a feature without its overview — is left to `check` to report, with the entries below it.
    if (parentId === undefined) continue;
    const status = entry.status ?? 'todo';
    if (previous?.kind === entry.kind) {
      // The record stays; what the document states now is written into it. A status that changed is recorded as a change from the document.
      if (previous.status !== status) {
        changeStatus(db, previous, status, { actor: 'unknown', source: 'document' });
        report.adopted += 1;
      }
      db.prepare('UPDATE item SET parent_id = ?, path = ?, seq = ?, estimate_agent_hours = ?, estimate_human_hours = ?, planned_start_at = ?, planned_end_at = ?, substatus = ? WHERE id = ?').run(parentId, storePath(root, entry.path), order, entry.data?.estimate_agent_hours ?? null, entry.data?.estimate_human_hours ?? null, entry.data?.planned_start ?? null, entry.data?.planned_end ?? null, entry.data?.substatus ?? null, id);
    } else {
      insertRow(db, 'item', { id, kind: entry.kind, parent_id: parentId, root_id: rootId, req_code: suite.code, code: entry.code, path: storePath(root, entry.path), seq: order, status, estimate_agent_hours: entry.data?.estimate_agent_hours ?? null, estimate_human_hours: entry.data?.estimate_human_hours ?? null, planned_start_at: entry.data?.planned_start ?? null, planned_end_at: entry.data?.planned_end ?? null, substatus: entry.data?.substatus ?? null });
      report.registered[entry.kind] += 1;
      // What was created since the last run is recorded when the index knew the requirement already.
      // The command that made the document records its creation itself; the index does not record it a second time.
      if (known && db.prepare("SELECT 1 FROM event WHERE req_code = ? AND code = ? AND kind = 'created'").get(suite.code, entry.code) === undefined) recordEvent(db, { entry: { reqCode: suite.code, code: entry.code }, kind: 'created', toStatus: status, actor: 'unknown', source: 'document' });
    }
    ids.set(entry.code, id);
    seen.add(id);
    // The verification steps of a Hotfix entry belong to the entry; the steps of the index summary are those of the tasks.
    if (entry.kind !== 'step' || entry.parent?.startsWith('TASK')) report.index[entry.kind] += 1;
  }
  report.index.req += 1;
  // The entries the documents hold no longer leave the index; the history keeps them by their codes.
  forget(db, [...before.values()].filter((row) => !seen.has(row.id)));
  // The links: what the frontmatter of an entry states it depends on and relates to.
  db.prepare('DELETE FROM link WHERE from_id IN (SELECT id FROM item WHERE root_id = ?)').run(rootId);
  for (const entry of wanted) {
    for (const type of ['depends_on', 'relates_to']) {
      for (const target of Array.isArray(entry.data?.[type]) ? entry.data[type] : []) {
        const to = ids.get(target);
        // An entry that is not in the documents is left to `check` to report.
        if (to === undefined) continue;
        insertRow(db, 'link', { from_id: ids.get(entry.code), to_id: to, type });
      }
    }
  }
  // While callers still read the identifier of an entry in the index (see the note on the version in `schema.mjs`), the history that came from the ledger — it names an entry by its codes — is pointed at the entries of the index again.
  for (const table of ['event', 'work_log', 'usage', 'session']) db.prepare(`UPDATE ${table} SET item_id = (SELECT id FROM item WHERE root_id = ? AND code = ${table}.code) WHERE item_id IS NULL AND req_code = ?`).run(rootId, suite.code);
  db.prepare('UPDATE usage SET root_id = ? WHERE root_id IS NULL AND req_code = ?').run(rootId, suite.code);
  // The files a document registers explicitly — the `files` of its frontmatter, relative to the directory of the requirement — are linked to the entry as a command registered them.
  db.prepare("DELETE FROM item_file WHERE source = 'explicit' AND item_id IN (SELECT id FROM item WHERE root_id = ?)").run(rootId);
  for (const entry of wanted) {
    for (const file of Array.isArray(entry.data?.files) ? entry.data.files : []) {
      if (ids.get(entry.code) === undefined) continue;
      const path = `${suitePath}/${file}`;
      // A file the convention of the directories links to the entry already is not registered a second time.
      if (db.prepare('SELECT 1 FROM item_file WHERE item_id = ? AND path = ? AND referrer = ?').get(ids.get(entry.code), path, '') !== undefined) continue;
      insertRow(db, 'item_file', { id: newGuid(), item_id: ids.get(entry.code), path, type: typeOfFile(file), role: file.endsWith('.md') ? 'document' : 'evidence', source: 'explicit', referrer: '' });
    }
  }
  // The files of the suite are linked to the entries they belong to.
  const linked = syncFiles(db, root, suitePath);
  for (const name of Object.keys(report.files)) report.files[name] += linked[name];
}

/**
 * Writes the progress summary of the Plan of a suite between its two
 * markers — two tables of six columns out of the frontmatter of the
 * documents —, when the Plan holds the markers and the summary differs from
 * what it states. Nothing else in the Plan changes.
 */
function writeSummary(ctx, suite) {
  const { root, report, lang } = ctx;
  const plan = suite.files.plan === null ? null : join(suite.path, suite.files.plan);
  if (plan === null || !existsSync(plan)) return;
  const text = readFileSync(plan, 'utf8');
  let updated;
  try {
    updated = writeProgress(text, suite, { lang, vocab: ctx.merged });
  } catch (error) {
    report.issues.push({ type: 'progress-unwritable', path: storePath(root, plan), message: error.message });
    return;
  }
  if (updated === null) {
    report.issues.push({ type: 'no-markers', path: storePath(root, plan) });
    return;
  }
  if (updated === text) return;
  writeFileSync(plan, updated);
  report.plans += 1;
}

/**
 * Checks the documents of a suite against the data dictionary; every problem
 * is an issue of the report that names the document and the field.
 */
function checkSuite(ctx, suite) {
  const { root, report, vocab } = ctx;
  const document = (path, kind, data) => {
    if (data === null || data === undefined || !DOCUMENT_KIND[kind]) return;
    for (const problem of validateFrontmatter(DOCUMENT_KIND[kind], data, { vocab })) report.issues.push({ type: 'frontmatter', path: storePath(root, path), field: problem.field, message: problem.message });
  };
  document(suite.path, 'req', suite.data);
  if (suite.files.solution !== null) {
    // The Solution is checked here as well: the parser of the suite reads its name only.
    try {
      document(join(suite.path, suite.files.solution), 'solution', parseDocument(readFileSync(join(suite.path, suite.files.solution), 'utf8')).data);
    } catch (error) {
      report.issues.push({ type: 'document-unreadable', path: storePath(root, join(suite.path, suite.files.solution)), message: error.message });
    }
  }
  for (const feature of suite.features) {
    document(feature.path, 'ft', feature.data);
    for (const task of feature.tasks) document(task.path, 'task', task.data);
  }
  for (const entry of suite.hotfixes) document(entry.path, 'hotfix', entry.data);
  for (const file of suite.documents) document(file.path, 'document', file.data);
}

/**
 * Keeps an open workspace in step, as `sync` does: imports the ledger,
 * checks the documents, builds the index of the store again out of them,
 * exports the ledger and compiles `AGENTS.md` when the shared memory is
 * newer. The whole of it runs inside the lock of the workspace. Returns the
 * report; the command line and the board are both built on it.
 */
export function syncWorkspace(workspace) {
  return withWorkspaceLock(workspace.paths, () => syncLocked(workspace), { lang: workspace.lang });
}

/** What `syncWorkspace` does while it holds the lock of the workspace. */
function syncLocked(workspace) {
  const { root, paths, db, lang } = workspace;
  const report = newReport();
  // The two tables of the values the workspace configures, as codes for the check of the frontmatter.
  const merged = readVocab(paths.settings);
  // The language of the workspace states the words of the progress summary the sync writes into the Plans.
  const ctx = { db, root, report, lang, merged, vocab: { found_in: codesOf(merged, 'found_in'), step_category: codesOf(merged, 'step_category') } };
  transaction(db, () => {
    // 1. The ledger.
    if (existsSync(paths.ledger)) {
      const ledger = readFileSync(paths.ledger, 'utf8');
      if (ledger.trim() !== '') {
        // A ledger that cannot be read stops the run before anything is written; the markers of a merge Git could not make are no obstacle: both sides are read.
        report.ledger = importLedger(db, ledger);
        for (const conflict of report.ledger.conflicts) report.issues.push({ type: 'ledger-conflict', ...conflict });
      }
    }
    // 2 and 3. The documents: checked and indexed.
    const visited = new Set();
    for (const entry of entriesOf(paths.backlogs).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(paths.backlogs, entry.name);
      if (!entry.isDirectory() || kindOfCode(entry.name) !== 'req') {
        report.issues.push({ type: 'unrecognized', path: storePath(root, path) });
        continue;
      }
      const suite = scanSuite(path);
      for (const issue of suite.issues) {
        if (issue.type === 'duplicate-file' && issue.code) report.codes.push({ type: 'code-taken', code: issue.code, id: issue.path, path: storePath(root, issue.path) });
        else report.issues.push({ ...issue, path: storePath(root, issue.path ?? path) });
      }
      checkSuite(ctx, suite);
      indexSuite(ctx, suite);
      writeSummary(ctx, suite);
      visited.add(suite.code);
    }
    // A requirement whose directory is gone leaves the index with its entries; a reserved number names no directory and stays.
    const requirementOf = new Map(listRows(db, 'item').filter((row) => row.kind === 'req').map((row) => [row.id, row.code]));
    const gone = listRows(db, 'item').filter((row) => row.deleted_at === null && !isReservation(row) && !visited.has(row.kind === 'req' ? row.code : requirementOf.get(row.root_id)));
    forget(db, gone);
  });
  // 4. The usage of the conversations nobody started from the page, read from their record files — before the ledger is written, so that it travels with it. A record file that cannot be read is skipped and noted; nothing else is held up by it.
  report.usage = collectUsage(workspace);

  // 5. The ledger and AGENTS.md.
  writeLedger(paths, db);
  const newer = MEMORY_FILES.some(([, file]) => {
    const memory = join(paths.memory, file);
    return existsSync(memory) && (!existsSync(paths.agents) || statSync(memory).mtimeMs > statSync(paths.agents).mtimeMs);
  });
  report.agents = !existsSync(paths.agents) || newer;
  if (report.agents) writeFileSync(paths.agents, compileAgentsMd(paths.memory, workspace.manifest, lang));
  return report;
}

/** Whether a report holds something the user has to look at: a conflict of the ledger or a code that appears twice. */
export function hasProblems(report) {
  return report.codes.length > 0 || (report.ledger?.conflicts.length ?? 0) > 0;
}

/** The lines of the groups of problems of a report — the conflicts of the ledger, the codes that appear twice and the issues of the documents — with the count of each; nothing when there is none. */
export function problemLines(report, lang) {
  const text = TEXT[lang];
  return [
    ...group(text.issues, (report.ledger?.conflicts ?? []).map((conflict) => ISSUE_LINES[lang]['ledger-conflict'](conflict)), lang),
    ...group(text.codes, report.codes.map((item) => ISSUE_LINES[lang][item.type](item)), lang),
    ...group(text.issues, report.issues.map((item) => (ISSUE_LINES[lang][item.type] ?? ((issue) => `${issue.path}: ${issue.type}`))(item)), lang),
  ];
}

/** The lines of the report of a run of `sync`: the counts, then the groups of problems. */
export function reportLines(report, lang) {
  const text = TEXT[lang];
  const lines = [];
  if (report.ledger !== undefined) {
    lines.push(`${text.ledger}${text.colon}${text.inserted} ${report.ledger.inserted}${text.list}${text.updated} ${report.ledger.updated}${text.list}${text.both(report.ledger.both)}${report.ledger.markers > 0 ? text.markers(report.ledger.markers) : ''}`);
  }
  const counted = (counts) => Object.entries(text.kinds).map(([kind, word]) => text.count(word, counts[kind])).join(text.list);
  lines.push(`${text.index}${text.colon}${counted(report.index)}`);
  lines.push(`${text.registered}${text.colon}${counted(report.registered)}`);
  lines.push(`${text.adopted} ${report.adopted}${report.adopted > 0 ? `；${text.handEdited(report.adopted)}` : ''}`);
  lines.push(`${text.plans}${text.colon}${report.plans === 0 ? text.none : text.planUpdated(report.plans)}`);
  lines.push(`${text.agents}${text.colon}${report.agents ? text.regenerated : text.upToDate}`);
  lines.push(...problemLines(report, lang));
  if (Object.values(report.files).some((count) => count > 0)) lines.push(`${text.files}${text.colon}${text.filesChanged(report.files)}`);
  // The usage is stated when a run collected any or could not read a record file, so that a workspace without records reads as before.
  if (report.usage !== null && (report.usage.turns > 0 || report.usage.failed > 0 || report.usage.human.written > 0)) lines.push(text.usage(report.usage.turns, report.usage.failed, report.usage.human.written));
  return lines;
}

/**
 * `sync`: imports the ledger, checks the documents, builds the index of the
 * store again out of them and exports the ledger. Returns the exit code: 1
 * when the ledger holds a conflict or a code appears twice, as the user has
 * to look at it.
 */
export function sync({ args = [], cwd, stdout }) {
  parseOptions(args, [], 'sync');
  // A store that is missing is made: its index is built out of the documents and its history comes from the ledger.
  const workspace = openWorkspace({ cwd, create: true });
  try {
    const report = syncWorkspace(workspace);
    const lines = reportLines(report, workspace.lang);
    stdout.write(`${lines.join('\n')}\n`);
    return hasProblems(report) ? 1 : 0;
  } finally {
    workspace.close();
  }
}

/** The lines of one group of the report: its title with the count and one line per entry; nothing when the group is empty. */
function group(title, entries, lang) {
  return entries.length === 0 ? [] : [lang === 'en-US' ? `${title} (${entries.length})` : `${title}（${entries.length}）`, ...entries.map((entry) => `- ${entry}`)];
}
