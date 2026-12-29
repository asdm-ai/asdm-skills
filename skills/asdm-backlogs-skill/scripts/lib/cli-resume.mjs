// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `resume` command: the prompt a new session begins from to take up the execution of a requirement in a workspace — the documents to read first, the point to resume from, the working branch and directory, the baseline, the gates at which to stop, the first step and the handover of the entry at that point. Nothing is written.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { skillDir, skillVersion } from '../asdm-backlogs.mjs';
import { titlesOf } from './cli-inspect.mjs';
import { statusLabel } from './cli-status.mjs';
import { readdirSync } from 'node:fs';
import { compareCodes, featureCode, kindOfCode, parentCode } from './codes.mjs';
import { handoverOf } from './handover.mjs';
import { CommandError, usage } from './options.mjs';
import { storePath } from './paths.mjs';
import { getMeta } from './schema.mjs';
import { childrenOf, parseArguments, resolveEntry } from './tracking.mjs';
import { openWorkspace } from './workspace.mjs';

// The texts of the prompt in the working languages; the messages of usage errors are English, as they are everywhere.
const TEXT = {
  'zh-CN': {
    goal: '目标',
    read: '先读的文档',
    point: '接续点',
    branch: '工作分支与工作目录',
    baseline: '当前基线',
    gates: '必须停下的关口',
    first: '第一步',
    handover: '交接指令',
    goalText: (req, title) => `在这个工作区里接续需求 ${req}${title ? `「${title}」` : ''}的执行。`,
    planLine: (plan) => `- \`${plan}\`——需求的 Plan 文档，先读其中「接续执行」与「执行约定」两节。`,
    noPlan: '- 需求的 Plan 文档：这个需求的目录里没有找到，以 `.asdm/memory/conventions.md` 为准。',
    featureLine: (path) => `- \`${path}\`——接续点所在的特性文档，按它的「执行和验收步骤」从接续点继续。`,
    recordLine: (path) => `- \`${path}\`——接续点所在的 Hotfix 记录。`,
    conventionsLine: (path) => `- \`${path}\`——工作区的约定文档。`,
    skillLine: (path) => `- \`${path}\`——asdm-backlogs skill 的说明。`,
    levels: { ft: '特性', task: '任务', hotfix: 'Hotfix 条目' },
    document: '文档',
    sameDocument: '同上',
    colon: '：',
    separator: '；',
    quoted: (title) => `「${title}」`,
    paren: (text) => `（${text}）`,
    pointStep: (code, title, state) => `- 接续点的步骤：${code}${title ? `「${title}」` : ''}（${state}）；从这一步继续。`,
    allDone: '这个条目的步骤都已完成',
    noSteps: '这个条目在文档里没有步骤',
    noTask: '这个特性下的任务都已完成或已取消，没有可以接续的步骤',
    workBranch: '工作分支',
    worktree: '工作目录',
    stated: (name, value) => `- ${name}：\`${value}\`${name === '工作目录' ? '（相对工作区根目录）' : ''}`,
    unstated: '- 特性文档的「环境汇总表」里没有写明；以 Plan「执行约定」与工作区的约定文档为准。',
    version: (version) => `- 已安装的 asdm-backlogs skill 版本：${version}`,
    schema: (version) => `- 跟踪库的表结构版本：${version}`,
    gateLines: ['- 合并、发布、安装、推送之前先停下，等用户确认之后再继续。', '- 不用会升级跟踪库表结构的代码打开真实工作区。'],
    firstLines: (code) => ['- 运行 `asdm-backlogs sync` 与 `asdm-backlogs next`。', `- 用 \`asdm-backlogs status ${code} doing\` 认领接续点的条目。`],
    nothingToResume: (req) => `需求 ${req} 的特性都已完成或已取消，没有可以接续的条目`,
    noCopier: '没有找到可以写剪贴板的命令（macOS 用 pbcopy，Linux 用 xclip 或 xsel，Windows 用 clip）；提示词照常输出。',
    copierFailed: (reason) => `写入剪贴板没有成功（${reason}）；提示词照常输出。`,
  },
  'en-US': {
    goal: 'Goal',
    read: 'Documents to read first',
    point: 'Point to resume from',
    branch: 'Working branch and directory',
    baseline: 'Current baseline',
    gates: 'Gates at which to stop',
    first: 'First step',
    handover: 'Handover',
    goalText: (req, title) => `Take up the execution of the requirement ${req}${title ? ` "${title}"` : ''} in this workspace.`,
    planLine: (plan) => `- \`${plan}\` — the Plan of the requirement; read its sections on resuming and on the conventions of the execution first.`,
    noPlan: '- The Plan of the requirement: none was found in the directory of the requirement; `.asdm/memory/conventions.md` holds.',
    featureLine: (path) => `- \`${path}\` — the feature document the point to resume from lies in; go on from that point in its steps of execution and acceptance.`,
    recordLine: (path) => `- \`${path}\` — the Hotfix record the point to resume from lies in.`,
    conventionsLine: (path) => `- \`${path}\` — the conventions of the workspace.`,
    skillLine: (path) => `- \`${path}\` — the description of the asdm-backlogs skill.`,
    levels: { ft: 'Feature', task: 'Task', hotfix: 'Hotfix entry' },
    document: 'Document',
    sameDocument: 'the same',
    colon: ': ',
    separator: '; ',
    quoted: (title) => ` "${title}"`,
    paren: (text) => ` (${text})`,
    pointStep: (code, title, state) => `- Step to resume from: ${code}${title ? ` "${title}"` : ''} (${state}); go on from this step.`,
    allDone: 'the steps of this entry are all completed',
    noSteps: 'this entry has no steps in its document',
    noTask: 'every task of this feature is completed or cancelled; there is no step to resume from',
    workBranch: 'Working branch',
    worktree: 'Working directory',
    stated: (name, value) => `- ${name}: \`${value}\`${name === 'Working directory' ? ' (relative to the root of the workspace)' : ''}`,
    unstated: '- The environment summary of the feature document does not state them; the conventions of the execution of the Plan and those of the workspace hold.',
    version: (version) => `- Version of the asdm-backlogs skill that is installed: ${version}`,
    schema: (version) => `- Table structure version of the tracking store: ${version}`,
    gateLines: ['- Stop before a merge, a release, an installation or a push, and wait for the user to confirm before going on.', '- Never open the real workspace with code that upgrades the table structure of the tracking store.'],
    firstLines: (code) => ['- Run `asdm-backlogs sync` and `asdm-backlogs next`.', `- Claim the entry of the point to resume from with \`asdm-backlogs status ${code} doing\`.`],
    nothingToResume: (req) => `every feature of ${req} is completed or cancelled; there is no entry to resume from`,
    noCopier: 'No command that writes the clipboard was found (pbcopy on macOS, xclip or xsel on Linux, clip on Windows); the prompt is written out as usual.',
    copierFailed: (reason) => `The clipboard could not be written (${reason}); the prompt is written out as usual.`,
  },
};

// The commands that write the clipboard, by platform, in the order they are tried; the text is handed to the command over the standard input.
const COPY_COMMANDS = {
  darwin: [['pbcopy']],
  linux: [['xclip', '-selection', 'clipboard'], ['xsel', '--clipboard', '--input']],
  win32: [['clip']],
};

/**
 * Puts `text` on the clipboard with the first command of the platform that is
 * there — `pbcopy` on macOS, `xclip` or `xsel` on Linux, `clip` on Windows —,
 * handing it the text over the standard input. Returns whether it was put
 * there; with `reason: null` no command was found.
 */
export function copyToClipboard(text, { platform = process.platform, commands = COPY_COMMANDS[platform] ?? [] } = {}) {
  for (const [command, ...args] of commands) {
    const run = spawnSync(command, args, { input: text, encoding: 'utf8', stdio: ['pipe', 'ignore', 'ignore'] });
    // A command that is not there is passed over; the next one is tried.
    if (run.error?.code === 'ENOENT') continue;
    if (run.error) return { ok: false, reason: run.error.message };
    return run.status === 0 ? { ok: true, reason: null } : { ok: false, reason: `exit code ${run.status}` };
  }
  return { ok: false, reason: null };
}

/** Whether an entry is still to be worked on: neither completed nor cancelled. */
const isOpen = (item) => item.status !== 'done' && item.status !== 'cancelled';

/** The children of `item` that are not deleted, in the order of their codes. */
const childrenSorted = (db, item) => childrenOf(db, item).sort((a, b) => compareCodes(a.code, b.code));

/** The first child of `item` that is neither completed nor cancelled; `undefined` when there is none. */
const firstOpenChild = (db, item) => childrenSorted(db, item).find((child) => isOpen(child));

/**
 * The step a task or a Hotfix entry is resumed from: the step that is in
 * progress when there is one — the one that comes first when there are
 * several —, else the first step that is neither completed nor cancelled.
 */
const stepToResume = (db, holder) => {
  const open = holder === undefined ? [] : childrenSorted(db, holder).filter((child) => child.kind === 'step' && child.status !== 'done' && child.status !== 'cancelled');
  return open.find((child) => child.status === 'doing') ?? open[0];
};

/**
 * The row of the "环境汇总表" of a feature document that states the working
 * branch — `工作分支` in Chinese, `Working branch` in English — read for what
 * `$WORK_BRANCH` and `$WT` are stated as; what the row does not state is `null`.
 */
export function branchOf(documentText) {
  const row = String(documentText ?? '').split(/\r?\n/).find((line) => /^\|\s*(工作分支|Working branch)\s*\|/.test(line));
  if (row === undefined) return { workBranch: null, worktree: null };
  const stated = (name) => new RegExp(`\\$${name}\`\\s*=\\s*\`([^\`]+)\``).exec(row)?.[1] ?? null;
  return { workBranch: stated('WORK_BRANCH'), worktree: stated('WT') };
}

/**
 * The prompt of `resume` in the working language `lang`, built from what
 * `facts` states: the requirement, the documents, the entries on the way to
 * the point to resume from, the working branch and directory, the baseline,
 * and the handover of the entry at that point — each part under its title.
 */
export function resumePrompt(lang, facts) {
  const text = TEXT[lang] ?? TEXT['zh-CN'];
  const sections = [];
  const section = (title, lines) => sections.push(`## ${title}\n${lines.filter((line) => line !== '').join('\n')}`);
  const { req, plan, document, feature, task, step, stepState, branch, baseline, handover, conventions, skill, claim } = facts;
  // The line of an entry on the way to the point: its level, its code and title, its status and its document — named as "the same" when it lies in the document of the feature.
  const line = (item) => (item ? `- ${text.levels[item.kind]}${text.colon}${item.code}${item.title ? text.quoted(item.title) : ''}${text.paren(statusLabel(item.status, lang, item.kind))}${text.separator}${text.document}${text.colon}${feature !== undefined && item !== feature && item.path === feature.path ? text.sameDocument : `\`${item.path}\``}` : null);
  const branchLines = [branch.workBranch ? text.stated(text.workBranch, branch.workBranch) : '', branch.worktree ? text.stated(text.worktree, branch.worktree) : ''].filter((entry) => entry !== '');
  section(text.goal, [text.goalText(req.code, req.title)]);
  section(text.read, [plan ? text.planLine(plan) : text.noPlan, document ? (feature === undefined ? text.recordLine(document) : text.featureLine(document)) : '', text.conventionsLine(conventions), text.skillLine(skill)]);
  sections.push(`## ${text.point}\n${[line(feature), line(task), step ? text.pointStep(step.code, step.title, statusLabel(step.status, lang, 'step')) : `- ${stepState}`].filter((entry) => entry !== null).join('\n')}`);
  section(text.branch, branchLines.length > 0 ? branchLines : [text.unstated]);
  section(text.baseline, [text.version(baseline.version), text.schema(baseline.schema)]);
  section(text.gates, text.gateLines);
  section(text.first, text.firstLines(claim));
  section(text.handover, [handover]);
  return `${sections.join('\n\n')}\n`;
}

/**
 * `resume (--req REQnnn | --code <code>) [--copy]`: writes the prompt a new
 * session takes up the execution of a requirement from. With `--req` the
 * point to resume from is the first feature of the requirement that is
 * neither completed nor cancelled — by the tracking store —, its first such
 * task and — by the checkboxes of the feature document — its first step that
 * is not checked; with `--code` it is the first step that is not checked
 * inside the entry the code names, or the entry itself when it is a step.
 * With `--copy` the prompt is put on the clipboard as well — a note says so
 * on the standard error when it could not be —, and it is written out either
 * way. The command only reads.
 */
export function resume({ args = [], cwd, stdout, stderr = process.stderr, copy = copyToClipboard } = {}) {
  const { options } = parseArguments(args, { count: 0, flags: ['copy'], values: ['req', 'code'], command: 'resume' });
  if ((options.req === undefined) === (options.code === undefined)) throw usage('asdm-backlogs resume: give one of --req REQnnn or --code <code>');
  const workspace = openWorkspace({ cwd, readOnly: true });
  try {
    const { db, root, paths, lang } = workspace;
    const titles = titlesOf(paths, root);
    const titled = (item) => ({ ...item, title: titles.get(`${item.path}|${item.code}`) ?? null });

    let feature;
    let task;
    let step;
    let stepState;
    let requirement;
    if (options.req !== undefined) {
      requirement = resolveEntry(db, options.req);
      if (requirement.kind !== 'req') throw usage('asdm-backlogs resume: --req takes the code of a requirement, for example REQ001');
      feature = childrenSorted(db, requirement).find((item) => item.kind === 'ft' && isOpen(item));
      if (feature === undefined) throw new CommandError(TEXT[lang].nothingToResume(requirement.code));
      task = firstOpenChild(db, feature);
      // The step is the one the task is resumed from, as the index states the status of every step from the brackets of the document of the task.
      const next = task === undefined ? undefined : stepToResume(db, task);
      step = next ? { kind: 'step', code: next.code, title: titles.get(`${task.path}|${next.code}`) ?? null, status: next.status, path: task.path } : null;
      stepState = task === undefined ? TEXT[lang].noTask : step ? step.status : TEXT[lang].allDone;
    } else {
      const entry = resolveEntry(db, options.code);
      if (entry.kind === 'req') throw usage('asdm-backlogs resume: --code takes the code of a feature, a task, a step or a Hotfix entry; a requirement is named with --req');
      requirement = db.prepare('SELECT * FROM item WHERE id = ?').get(entry.root_id);
      const code = featureCode(entry.code);
      feature = code ? db.prepare("SELECT * FROM item WHERE kind = 'ft' AND code = ? AND root_id = ? AND deleted_at IS NULL").get(code, entry.root_id) : undefined;
      if (entry.kind === 'step') {
        step = entry;
        stepState = step.status;
        task = db.prepare('SELECT * FROM item WHERE id = ?').get(entry.parent_id);
      } else if (entry.kind === 'task' || entry.kind === 'hotfix') {
        task = entry;
        step = stepToResume(db, entry);
        stepState = step ? step.status : childrenSorted(db, entry).length === 0 ? TEXT[lang].noSteps : TEXT[lang].allDone;
      } else {
        task = firstOpenChild(db, entry);
        step = task === undefined ? undefined : stepToResume(db, task);
        stepState = task === undefined ? TEXT[lang].noTask : step ? step.status : TEXT[lang].allDone;
      }
    }
    const point = step ?? task ?? feature;
    // The Plan of the requirement: the document named after it in the directory of the requirement.
    const planFile = readdirSync(join(root, requirement.path)).find((name) => new RegExp(`^${requirement.code}-Plan-[a-z0-9-]+\\.md$`).test(name)) ?? null;
    const document = feature?.path ?? task?.path ?? point.path;
    const branch = feature && existsSync(join(root, feature.path)) ? branchOf(readFileSync(join(root, feature.path), 'utf8')) : { workBranch: null, worktree: null };
    const prompt = resumePrompt(lang, {
      req: titled(requirement),
      plan: planFile === null ? null : storePath(root, join(root, requirement.path, planFile)),
      document,
      feature: feature === undefined ? undefined : titled(feature),
      task: task === undefined ? undefined : titled(task),
      step: step ? titled(step) : undefined,
      stepState,
      branch,
      baseline: { version: skillVersion(), schema: getMeta(db, 'schema_version') },
      // The point is claimed itself — a step as well: it takes the five statuses as every entry does (Plan decision 92).
      // A task or a step is handed over with the overview of its feature, which is read first.
      handover: handoverOf(lang, { code: point.code, title: titles.get(`${point.path}|${point.code}`) ?? null, path: point.path, claim: point.code, overview: feature === undefined ? null : feature.path }),
      conventions: storePath(root, join(paths.memory, 'conventions.md')),
      skill: storePath(root, join(skillDir, 'SKILL.md')),
      claim: point.code,
    });
    stdout.write(prompt);
    if (options.copy === true) {
      const copied = copy(prompt);
      if (!copied.ok) stderr.write(`${copied.reason === null ? TEXT[lang].noCopier : TEXT[lang].copierFailed(copied.reason)}\n`);
    }
    return 0;
  } finally {
    workspace.close();
  }
}
