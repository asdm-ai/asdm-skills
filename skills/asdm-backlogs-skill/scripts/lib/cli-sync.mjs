// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The sync command: import the ledger, register what the documents hold, keep the status in the documents and in the tracking store in step, write the progress summary of every Plan and export the ledger.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { kindOfCode, parseCode } from './codes.mjs';
import { isReservation, requirementByCode } from './cli-create.mjs';
import { parseHotfixRecord, scanLegacySuite } from './docs.mjs';
import { importLedger } from './ledger.mjs';
import { compileAgentsMd } from './manifest.mjs';
import { parseOptions } from './options.mjs';
import { isDirectory, MEMORY_FILES, storePath } from './paths.mjs';
import { planStatus, writePlanStatus, writeProgress } from './progress.mjs';
import { changeRow, getRow, insertRow, listRows, newGuid, transaction } from './schema.mjs';
import { decideSync, symbolOf, wordsOf, writeStatus } from './status.mjs';
import { changeStatus, markDeleted, recordEvent } from './tracking.mjs';
import { expectedFiles, syncFiles } from './files.mjs';
import { waitingFor } from './ready.mjs';
import { collectUsage } from './usage.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// How the issues of a document are reported, by their type.
export const ISSUE_LINES = {
  'zh-CN': {
    'file-of-another-requirement': (issue) => `${issue.path}：文件名里的需求编号是 ${issue.found}，目录是 ${issue.expected}`,
    'duplicate-file': (issue) => `${issue.path}：这个需求有两份${issue.kind === 'plan' ? ' Plan' : issue.kind === 'hotfix' ? ' Hotfix 记录' : ' Solution'}`,
    'step-outside-task': (issue) => `${issue.path} 第 ${issue.line} 行：${issue.code} 不在它的任务下面`,
    'unknown-status': (issue) => `${issue.path} 第 ${issue.line} 行：${issue.code} 的状态读不出来`,
    'directory-unreadable': (issue) => `${issue.path} 无法读取：${issue.message}`,
    unrecognized: (issue) => `${issue.path}：不是需求目录，已忽略`,
    'no-markers': (issue) => `${issue.path}：没有进度概要的两个标记，进度概要没有生成`,
    'no-status-line': (issue) => `${issue.path}：${issue.code} 没有状态行，按待开始登记`,
    'step-outside-hotfix': (issue) => `${issue.path} 第 ${issue.line} 行：${issue.code} 不在 Hotfix 条目里${issue.hotfix ? `（它写在了 ${issue.hotfix} 里，却编着别的条目的号）` : '（这一行之前没有条目）'}`,
    'hotfix-sections': (issue) => `${issue.path} 第 ${issue.line} 行：${issue.code} 缺少「${issue.missing.join('、')}」${issue.missing.length > 1 ? '这几节' : '这一节'}`,
    'cannot-write': (issue) => `${issue.code}：${issue.message}`,
    'ledger-conflict': (conflict) => `账本里 ${conflict.code ?? conflict.id} 的修订号 ${conflict.rev} 与跟踪库里的记录不一致，这条记录没有导入`,
    'code-taken': (conflict) => `${conflict.code} 的编号已被另一条记录占用，账本里的这条记录没有导入（标识 ${conflict.id}）`,
    'code-duplicate': (issue) => `${issue.path}：特性 ${issue.code} 出现两次，只登记了排在前面的那份`,
    'ledger-unreadable': (issue) => `账本无法读取：${issue.message}`,
    'file-unattributed': (issue) => `${issue.path}：无法归属的文件或目录，不在目录约定覆盖的范围内；用 asdm-backlogs attach 登记`,
    'link-broken': (issue) => `${issue.document}：指向 ${issue.target} 的链接没有可以打开的文件`,
    'lfs-pointer': (issue) => `${issue.path}：Git LFS 对象还没有下载，文件是指针文本`,
  },
  'en-US': {
    'file-of-another-requirement': (issue) => `${issue.path}: its name carries the requirement ${issue.found}; the directory is ${issue.expected}`,
    'duplicate-file': (issue) => `${issue.path}: the requirement has two ${issue.kind === 'plan' ? 'Plans' : issue.kind === 'hotfix' ? 'Hotfix records' : 'Solutions'}`,
    'step-outside-task': (issue) => `${issue.path}, line ${issue.line}: ${issue.code} is not under its task`,
    'unknown-status': (issue) => `${issue.path}, line ${issue.line}: the status of ${issue.code} cannot be read`,
    'directory-unreadable': (issue) => `${issue.path} cannot be read: ${issue.message}`,
    unrecognized: (issue) => `${issue.path}: not a requirement directory; left out`,
    'no-markers': (issue) => `${issue.path}: it has no markers of the progress summary, so none was written`,
    'no-status-line': (issue) => `${issue.path}: ${issue.code} has no status line; it was registered as not started`,
    'step-outside-hotfix': (issue) => `${issue.path}, line ${issue.line}: ${issue.code} is not a verification step where it stands${issue.hotfix ? ` (it lies inside ${issue.hotfix} but names another entry)` : ' (no entry precedes this line)'}`,
    'hotfix-sections': (issue) => `${issue.path}, line ${issue.line}: ${issue.code} lacks the section(s) ${issue.missing.join(', ')}`,
    'cannot-write': (issue) => `${issue.code}: ${issue.message}`,
    'ledger-conflict': (conflict) => `revision ${conflict.rev} of ${conflict.code ?? conflict.id} in the ledger differs from the record in the store, so the record was not imported`,
    'code-taken': (conflict) => `${conflict.code} is taken by another record, so this record of the ledger was not imported (identifier ${conflict.id})`,
    'code-duplicate': (issue) => `${issue.path}: feature ${issue.code} appears twice; only the one that sorts first was registered`,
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
    registered: '登记',
    kinds: { req: '需求', ft: '特性', task: '任务', step: '步骤' },
    hotfix: 'Hotfix',
    count: (word, count) => `${word} ${count}`,
    adopted: '采用文档',
    handEdited: (count) => `手改的状态 ${count} 处已采用；下次请用 asdm-backlogs status 改状态`,
    upstreamOpen: '上游依赖没有完成',
    handEditedInProgress: (code, entries) => `${code}：在文档里被改为「进行中」，但上游依赖还没有完成：${entries}`,
    paren: (text) => `（${text}）`,
    written: '写入文档',
    moved: '位置更新',
    plans: '进度概要',
    none: '无',
    planUpdated: (count) => `更新了 ${count} 份 Plan`,
    agents: 'AGENTS.md',
    regenerated: '已重新生成',
    upToDate: '无需更新',
    conflicts: '状态冲突',
    inConflict: '冲突',
    codes: '编号冲突',
    missing: '文件缺失',
    deleted: '标记删除',
    restored: '恢复',
    files: '关联文件',
    filesChanged: (result) => `新增 ${result.added}、恢复 ${result.restored}、更新 ${result.changed}、标记删除 ${result.deleted}`,
    entries: (codes, count) => `${codes}（共 ${count} 个条目）`,
    issues: '文档问题',
    unreadable: '读不出的状态',
    conflict: (item, document, store) => `${item.code}：文档里是 ${document}，跟踪库里是 ${store}；两边都不改，等人工决定`,
    missingFile: (path, codes, count) => `${path}：${codes}（共 ${count} 个条目）`,
    missingEntry: (path, codes, count) => `${path}：${codes}（共 ${count} 个条目，文档里已经没有）`,
    usage: (turns, failed) => `用量${failed > 0 ? `：新增 ${turns} 轮，${failed} 个会话记录读取失败（详见 check）` : `：新增 ${turns} 轮`}`,
  },
  'en-US': {
    colon: ': ',
    list: ', ',
    ledger: 'Ledger imported',
    inserted: 'inserted',
    updated: 'updated',
    registered: 'Registered',
    kinds: { req: 'requirements', ft: 'features', task: 'tasks', step: 'steps' },
    hotfix: 'Hotfix entries',
    count: (word, count) => `${count} ${word}`,
    adopted: 'taken from the documents',
    handEdited: (count) => `${count} status change(s) were read from the documents; change a status with asdm-backlogs status next time`,
    upstreamOpen: 'Upstream entries not completed',
    handEditedInProgress: (code, entries) => `${code}: set in progress in its document while the entries it depends on are not completed: ${entries}`,
    paren: (text) => ` (${text})`,
    written: 'written into the documents',
    moved: 'relocated',
    plans: 'Progress summary',
    none: 'none',
    planUpdated: (count) => `${count} Plan(s) updated`,
    agents: 'AGENTS.md',
    regenerated: 'compiled again',
    upToDate: 'up to date',
    conflicts: 'Status conflicts',
    inConflict: 'in conflict',
    codes: 'Code conflicts',
    missing: 'Missing files',
    deleted: 'Marked as deleted',
    restored: 'Restored',
    files: 'Files linked',
    filesChanged: (result) => `${result.added} added, ${result.restored} restored, ${result.changed} changed, ${result.deleted} marked as deleted`,
    entries: (codes, count) => `${codes} (${count} entries)`,
    issues: 'Document issues',
    unreadable: 'a status that cannot be read',
    conflict: (item, document, store) => `${item.code}: the document says ${document}, the store says ${store}; neither side is changed until the user decides`,
    missingFile: (path, codes, count) => `${path}: ${codes} (${count} entries)`,
    missingEntry: (path, codes, count) => `${path}: ${codes} (${count} entries that are no longer in the document)`,
    usage: (turns, failed) => `Usage${failed > 0 ? `: ${turns} turn(s) added, ${failed} record file(s) could not be read (see check)` : `: ${turns} turn(s) added`}`,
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

/** The report of one run of the command. */
function newReport() {
  return { ledger: undefined, registered: { req: 0, ft: 0, task: 0, step: 0, hotfix: 0 }, adopted: 0, written: 0, moved: 0, deleted: [], restored: [], conflicts: [], missing: [], codes: [], issues: [], warnings: [], files: { added: 0, restored: 0, changed: 0, deleted: 0 }, plans: 0, agents: false, usage: null };
}

/** The status of an entry as a line of the report states it. */
function statusLabel(status, lang) {
  if (status === undefined || status === null) return TEXT[lang].unreadable;
  return `${symbolOf(status)} ${wordsOf(status, lang)}`;
}

/** The codes of the missing entries of a document, shortened when there are many. */
function codesOf(codes) {
  return codes.length > 6 ? `${codes.slice(0, 5).join('、')}…` : codes.join('、');
}

/**
 * Compares the status of an entry in its document with the one in the
 * tracking store and applies the result: the store takes the status of the
 * document, the document takes the status of the store through `write`, or
 * a conflict is reported and neither side changes. `document` is `undefined`
 * when the status of the document cannot be read.
 */
function align(ctx, item, document, write) {
  const { db, report, lang } = ctx;
  const decision = decideSync(document, item.doc_status, item.status);
  if (decision === 'none') return;
  if (decision === 'conflict') {
    report.conflicts.push({ code: item.code, document, store: item.status });
    return;
  }
  if (decision === 'use-document') {
    // The status was changed in the document by hand: the store takes it, and the event, the times and the work sessions that follow a status follow here too — read from a document, by nobody known, at the time of this run.
    changeStatus(db, item, document, { actor: 'unknown', source: 'document', docStatus: document });
    report.adopted += 1;
    // Set in progress by hand while an entry it depends on is not completed: the change stands, and it is pointed out.
    const waiting = document === 'doing' ? waitingFor(db, getRow(db, 'item', item.id)).filter((other) => other.status !== 'done' && other.status !== 'cancelled') : [];
    if (waiting.length > 0) report.warnings.push({ code: item.code, entries: waiting.map((other) => `${other.code}${TEXT[lang].paren(statusLabel(other.status, lang))}`).join(TEXT[lang].list) });
    return;
  }
  try {
    write();
  } catch (error) {
    report.issues.push({ type: 'cannot-write', code: item.code, message: error.message });
    return;
  }
  changeRow(db, 'item', item.id, { doc_status: item.status });
  report.written += 1;
}

/**
 * The entry of a requirement that holds the code. One that was marked as
 * deleted comes back when its document holds it again: its record is used
 * as it was, with its events, and the return is recorded.
 */
function entryOf(ctx, rootId, code) {
  const item = ctx.db.prepare('SELECT * FROM item WHERE root_id = ? AND code = ? ORDER BY deleted_at IS NOT NULL, rowid').get(rootId, code);
  if (!item || item.deleted_at === null) return item;
  changeRow(ctx.db, 'item', item.id, { deleted_at: null });
  recordEvent(ctx.db, { itemId: item.id, kind: 'restored', toStatus: item.status, actor: 'unknown', source: 'document' });
  ctx.report.restored.push(code);
  return getRow(ctx.db, 'item', item.id);
}

/** Registers an entry of a requirement that the store does not know yet and returns it. */
function register(ctx, { parent, kind, code, path, seq, status }) {
  const id = newGuid();
  const item = insertRow(ctx.db, 'item', { id, kind, parent_id: parent.id, root_id: parent.root_id, code, path: storePath(ctx.root, path), seq, status: status ?? 'todo', doc_status: status ?? null });
  // The entry comes into the store with its first event.
  recordEvent(ctx.db, { itemId: id, kind: 'created', toStatus: item.status, at: item.created_at, actor: 'unknown', source: 'document' });
  ctx.report.registered[kind] += 1;
  return item;
}

/**
 * Registers one requirement suite and keeps the statuses of its documents
 * and of the store in step. An entry the store knows already follows a
 * document that was renamed.
 */
function syncSuite(ctx, suite) {
  const { db, root, report, seen, textOf, write, lang } = ctx;
  const suitePath = storePath(root, suite.path);
  const planPath = suite.files.plan === null ? null : join(suite.path, suite.files.plan);
  const planDocument = planPath === null ? undefined : planStatus(textOf(planPath)).status;

  // The requirement. A number that was reserved and whose documents appeared becomes the requirement itself; a requirement whose directory came back is restored.
  let requirement = requirementByCode(db, suite.code);
  if (!requirement) {
    const deleted = db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NOT NULL").get(suite.code);
    if (deleted) {
      changeRow(db, 'item', deleted.id, { deleted_at: null });
      recordEvent(db, { itemId: deleted.id, kind: 'restored', toStatus: deleted.status, actor: 'unknown', source: 'document' });
      report.restored.push(suite.code);
      requirement = getRow(db, 'item', deleted.id);
    }
  }
  let fresh = false;
  if (requirement && isReservation(requirement)) {
    changeRow(db, 'item', requirement.id, { path: suitePath, status: planDocument ?? 'todo', doc_status: planDocument ?? null });
    requirement = getRow(db, 'item', requirement.id);
    // The requirement is there now: it is created, with the status of its Plan.
    recordEvent(db, { itemId: requirement.id, kind: 'created', toStatus: requirement.status, at: requirement.created_at, actor: 'unknown', source: 'document' });
    report.registered.req += 1;
  } else if (requirement && requirement.path !== suitePath) {
    changeRow(db, 'item', requirement.id, { path: suitePath });
    requirement = getRow(db, 'item', requirement.id);
    report.moved += 1;
  } else if (!requirement) {
    const id = newGuid();
    insertRow(db, 'item', { id, kind: 'req', parent_id: null, root_id: id, code: suite.code, path: suitePath, seq: parseCode(suite.code).numbers[0], status: planDocument ?? 'todo', doc_status: planDocument ?? null });
    requirement = getRow(db, 'item', id);
    // The requirement comes into the store with its first event.
    recordEvent(db, { itemId: id, kind: 'created', toStatus: requirement.status, at: requirement.created_at, actor: 'unknown', source: 'document' });
    report.registered.req += 1;
    fresh = true;
  }
  seen.add(requirement.id);
  if (!fresh) {
    // A requirement that was registered now takes the status of its Plan as it is.
    align(ctx, requirement, planDocument, planPath === null ? null : () => write(planPath, writePlanStatus(textOf(planPath), requirement.status, { lang })));
  }

  // The features with their tasks and steps. A feature document whose code appears twice is left to the first one.
  const duplicated = new Set(suite.issues.filter((issue) => issue.type === 'duplicate-feature').map((issue) => issue.path));
  const unreadable = new Set(suite.issues.filter((issue) => issue.type === 'unknown-status').map((issue) => issue.code));
  for (const [index, feature] of suite.features.entries()) {
    if (duplicated.has(feature.path)) continue;
    const featurePath = storePath(root, feature.path);
    let ft = entryOf(ctx, requirement.id, feature.code);
    let registered = false;
    if (!ft) {
      ft = register(ctx, { parent: requirement, kind: 'ft', code: feature.code, path: feature.path, seq: index + 1, status: feature.status });
      registered = true;
      if (feature.status === undefined) report.issues.push({ type: 'no-status-line', path: featurePath, code: feature.code });
    } else if (ft.path !== featurePath) {
      changeRow(db, 'item', ft.id, { path: featurePath });
      ft = getRow(db, 'item', ft.id);
      report.moved += 1;
    }
    seen.add(ft.id);
    if (!registered) {
      align(ctx, ft, unreadable.has(feature.code) ? undefined : feature.status, () => write(feature.path, writeStatus(textOf(feature.path), feature.code, ft.status, { lang })));
    }
    for (const task of feature.tasks) {
      let item = entryOf(ctx, requirement.id, task.code);
      registered = false;
      if (!item) {
        item = register(ctx, { parent: ft, kind: 'task', code: task.code, path: feature.path, seq: task.seq, status: task.status });
        registered = true;
      } else if (item.path !== featurePath) {
        changeRow(db, 'item', item.id, { path: featurePath });
        item = getRow(db, 'item', item.id);
        report.moved += 1;
      }
      seen.add(item.id);
      if (!registered) {
        align(ctx, item, unreadable.has(task.code) ? undefined : task.status, () => write(feature.path, writeStatus(textOf(feature.path), task.code, item.status, { lang })));
      }
      for (const step of task.steps) {
        let entry = entryOf(ctx, requirement.id, step.code);
        registered = false;
        if (!entry) {
          entry = register(ctx, { parent: item, kind: 'step', code: step.code, path: feature.path, seq: step.seq, status: step.status });
          registered = true;
        } else if (entry.path !== featurePath) {
          changeRow(db, 'item', entry.id, { path: featurePath });
          entry = getRow(db, 'item', entry.id);
          report.moved += 1;
        }
        seen.add(entry.id);
        if (!registered) {
          align(ctx, entry, step.status, () => write(feature.path, writeStatus(textOf(feature.path), step.code, entry.status, { lang })));
        }
      }
    }
  }

  // The Hotfix record of the requirement: every entry with its verification steps, kept in step like the tasks and the steps of a feature.
  if (suite.hotfix !== null) {
    const hotfixPath = join(suite.path, suite.files.hotfix);
    const hotfixStorePath = storePath(root, hotfixPath);
    for (const [index, entry] of suite.hotfix.entries.entries()) {
      let item = entryOf(ctx, requirement.id, entry.code);
      let registered = false;
      if (!item) {
        item = register(ctx, { parent: requirement, kind: 'hotfix', code: entry.code, path: hotfixPath, seq: index + 1, status: entry.status });
        registered = true;
        if (entry.statusLine === null) report.issues.push({ type: 'no-status-line', path: hotfixStorePath, code: entry.code });
      } else if (item.path !== hotfixStorePath) {
        changeRow(db, 'item', item.id, { path: hotfixStorePath });
        item = getRow(db, 'item', item.id);
        report.moved += 1;
      }
      seen.add(item.id);
      if (!registered) align(ctx, item, entry.status, () => write(hotfixPath, writeStatus(textOf(hotfixPath), entry.code, item.status, { lang })));
      for (const step of entry.steps) {
        let stored = entryOf(ctx, requirement.id, step.code);
        registered = false;
        if (!stored) {
          stored = register(ctx, { parent: item, kind: 'step', code: step.code, path: hotfixPath, seq: step.seq, status: step.status });
          registered = true;
        } else if (stored.path !== hotfixStorePath) {
          changeRow(db, 'item', stored.id, { path: hotfixStorePath });
          stored = getRow(db, 'item', stored.id);
          report.moved += 1;
        }
        seen.add(stored.id);
        if (!registered) align(ctx, stored, step.status, () => write(hotfixPath, writeStatus(textOf(hotfixPath), step.code, stored.status, { lang })));
      }
    }
  }

  // The progress summary of the Plan, from the status lines as they are now.
  if (planPath !== null) {
    const features = suite.features.filter((feature) => !duplicated.has(feature.path)).map((feature) => ({ ...feature, lines: textOf(feature.path).split(/\r?\n/) }));
    const plan = textOf(planPath);
    // The Hotfix record is read again: a status this run wrote into it is stated in the summary as it is now.
    const recordPath = suite.hotfix === null ? null : join(suite.path, suite.files.hotfix);
    const record = recordPath === null ? null : parseHotfixRecord(textOf(recordPath), { path: recordPath, code: suite.code });
    const updated = writeProgress(plan, features, { lang, hotfix: record === null ? null : { file: suite.files.hotfix, entries: record.entries } });
    if (updated === null) report.issues.push({ type: 'no-markers', path: storePath(root, planPath) });
    else if (updated !== plan) {
      write(planPath, updated);
      report.plans += 1;
    }
  }
}

/**
 * Keeps an open workspace in step, as `sync` does: imports the ledger,
 * registers the requirements, the features, the tasks and the steps the
 * documents hold, keeps every status in step between the documents and the
 * store, writes the progress summary of every Plan, exports the ledger and
 * compiles `AGENTS.md` when the shared memory is newer. The whole of it runs
 * inside the lock of the workspace. Returns the report; the command line and
 * the board are both built on it.
 */
export function syncWorkspace(workspace) {
  return withWorkspaceLock(workspace.paths, () => syncLocked(workspace), { lang: workspace.lang });
}

/** What `syncWorkspace` does while it holds the lock of the workspace. */
function syncLocked(workspace) {
  const { root, paths, db, lang } = workspace;
  const report = newReport();
  // Every document is read once per run and written back as it stands now.
  const texts = new Map();
  const textOf = (path) => {
    if (!texts.has(path)) texts.set(path, readFileSync(path, 'utf8'));
    return texts.get(path);
  };
  const write = (path, content) => {
    texts.set(path, content);
    writeFileSync(path, content);
  };
  const seen = new Set();
  const ctx = { db, root, report, seen, textOf, write, lang };
  transaction(db, () => {
    // 1. The ledger.
    if (existsSync(paths.ledger)) {
      const ledger = readFileSync(paths.ledger, 'utf8');
      if (ledger.trim() !== '') {
        report.ledger = importLedger(db, ledger);
        for (const conflict of report.ledger.conflicts) {
          if (conflict.reason === 'code') report.codes.push({ type: 'code-taken', ...conflict });
          else report.issues.push({ type: 'ledger-conflict', ...conflict });
        }
      }
    }
    // 2 and 3. The documents.
    const suites = [];
    for (const entry of entriesOf(paths.backlogs).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(paths.backlogs, entry.name);
      if (entry.isDirectory() && kindOfCode(entry.name) === 'req') {
        const suite = scanLegacySuite(path);
        for (const issue of suite.issues) {
          if (issue.type === 'duplicate-feature') report.codes.push({ type: 'code-duplicate', path: storePath(root, issue.path), code: issue.code });
          else report.issues.push({ ...issue, path: storePath(root, issue.path ?? path) });
        }
        syncSuite(ctx, suite);
        // The files of the suite are linked to the entries they belong to; a reservation has no directory.
        const requirement = requirementByCode(db, suite.code);
        if (requirement && !isReservation(requirement)) {
          const linked = syncFiles(db, root, storePath(root, suite.path));
          for (const name of Object.keys(report.files)) report.files[name] += linked[name];
        }
        suites.push(suite);
      } else {
        report.issues.push({ type: 'unrecognized', path: storePath(root, path) });
      }
    }
    // What the store holds and the documents hold no longer: marked as deleted where the documents could be read as a whole, reported where they could not.
    const gone = missingOf({ ...ctx, suites });
    report.missing.push(...gone.reported);
    for (const item of gone.markable) report.deleted.push(...markDeleted(db, item));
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

/** Whether a report holds something the user has to look at: a conflict, a code that appears twice or something that is missing. */
export function hasProblems(report) {
  return report.conflicts.length + report.codes.length + report.missing.length > 0;
}

/** The lines of the groups of problems of a report — the conflicts, the codes that appear twice, what is missing and the issues of the documents — with the count of each; nothing when there is none. */
export function problemLines(report, lang) {
  const text = TEXT[lang];
  return [
    ...group(text.conflicts, report.conflicts.map((item) => text.conflict(item, statusLabel(item.document, lang), statusLabel(item.store, lang)))),
    ...group(text.codes, report.codes.map((item) => ISSUE_LINES[lang][item.type](item))),
    ...group(text.missing, report.missing.map((item) => (item.reason === 'file' ? text.missingFile : text.missingEntry)(item.path, codesOf(item.codes), item.codes.length))),
    ...group(text.issues, report.issues.map((item) => ISSUE_LINES[lang][item.type](item))),
  ];
}

/** The lines of the report of a run of `sync`: the counts, then the groups of problems. */
export function reportLines(report, lang) {
  const text = TEXT[lang];
  const lines = [];
  if (report.ledger !== undefined) {
    lines.push(`${text.ledger}${text.colon}${text.inserted} ${report.ledger.inserted}${text.list}${text.updated} ${report.ledger.updated}${text.list}${text.inConflict} ${report.ledger.conflicts.length}`);
  }
  // The count of the Hotfix entries is stated when there are any, so that a workspace without them reads as before.
  const registered = Object.entries(text.kinds).map(([kind, word]) => text.count(word, report.registered[kind]));
  if (report.registered.hotfix > 0) registered.push(text.count(text.hotfix, report.registered.hotfix));
  lines.push(
    `${text.registered}${text.colon}${registered.join(text.list)}`,
    `${text.adopted} ${report.adopted}${text.list}${text.written} ${report.written}${text.list}${text.moved} ${report.moved}`,
    // A status that was changed in a document by hand is pointed out, so that the command is used the next time.
    ...(report.adopted > 0 ? [text.handEdited(report.adopted)] : []),
    `${text.plans}${text.colon}${report.plans === 0 ? text.none : text.planUpdated(report.plans)}`,
    `${text.agents}${text.colon}${report.agents ? text.regenerated : text.upToDate}`,
  );
  lines.push(...problemLines(report, lang));
  lines.push(...group(TEXT[lang].upstreamOpen, report.warnings.map((item) => TEXT[lang].handEditedInProgress(item.code, item.entries))));
  if (Object.values(report.files).some((count) => count > 0)) lines.push(`${text.files}${text.colon}${text.filesChanged(report.files)}`);
  if (report.deleted.length > 0) lines.push(`${text.deleted}${text.colon}${text.entries(codesOf(report.deleted), report.deleted.length)}`);
  if (report.restored.length > 0) lines.push(`${text.restored}${text.colon}${text.entries(codesOf(report.restored), report.restored.length)}`);
  // The usage is stated when a run collected any or could not read a record file, so that a workspace without records reads as before.
  if (report.usage !== null && (report.usage.turns > 0 || report.usage.failed > 0)) lines.push(text.usage(report.usage.turns, report.usage.failed));
  return lines;
}

/**
 * `sync`: imports the ledger, registers the requirements, the features, the
 * tasks and the steps the documents hold, keeps every status in step between
 * the documents and the store, writes the progress summary of every Plan and
 * exports the ledger. Returns the exit code: 1 when there is a conflict or
 * something is missing, as the user has to look at it.
 */
export function sync({ args = [], cwd, stdout }) {
  parseOptions(args, [], 'sync');
  const workspace = openWorkspace({ cwd });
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
function group(title, entries) {
  return entries.length === 0 ? [] : [`${title}（${entries.length}）`, ...entries.map((entry) => `- ${entry}`)];
}

/**
 * The entries of the store that the documents hold no longer, in two parts.
 *
 * - `markable`: the entries a run of `sync` marks as deleted — those of a
 *   requirement whose directory is gone, those whose document is gone, and
 *   those that a document holds no longer while every document of their
 *   requirement could be read as a whole.
 * - `reported`: the entries that are only reported, grouped by the document
 *   they were in — because an issue was found in the documents of their
 *   requirement, which may be half written or malformed; nothing is marked
 *   for them until the documents can be read.
 *
 * Reservations are left out: they name no documents.
 */
export function missingOf(ctx) {
  const { db, root, seen, suites = [] } = ctx;
  const items = listRows(db, 'item').filter((item) => item.deleted_at === null && !seen.has(item.id) && !isReservation(item));
  const exists = (item) => existsSync(join(root, item.path));
  const rootsGone = new Set(items.filter((item) => item.kind === 'req' && !exists(item)).map((item) => item.id));
  const unreadable = new Set(suites.filter((suite) => suite.issues.length > 0).map((suite) => suite.code));
  const markable = [];
  const gone = new Map();
  for (const item of items) {
    const present = exists(item);
    const requirement = item.kind === 'req' ? item : getRow(db, 'item', item.root_id);
    // A requirement whose directory is gone, an entry of such a requirement and an entry whose document is gone are deleted; what a document holds no longer is deleted when the documents could be read.
    const mark = rootsGone.has(item.root_id) || !present || !unreadable.has(requirement?.code);
    if (mark) {
      markable.push(item);
      continue;
    }
    if (!gone.has(item.path)) gone.set(item.path, { path: item.path, reason: present ? 'entry' : 'file', codes: [] });
    gone.get(item.path).codes.push(item.code);
  }
  return { markable, reported: [...gone.values()] };
}
