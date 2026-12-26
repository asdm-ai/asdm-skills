// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `verify` command (Plan decision 69): it runs the verification and the assertions of a step in one shell, keeps the commands, the times, the exit codes and the whole output as evidence, and appends a record the tool captured to the step.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument } from './frontmatter.mjs';
import { parseSteps } from './docs.mjs';
import { CommandError } from './options.mjs';
import { archiveOf, storePath } from './paths.mjs';
import { getRow } from './schema.mjs';
import { appendStepRecord, documentPathOf, parseArguments, recordEvent, resolveEntry, reviewTime, touchActivity } from './tracking.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the command in the working languages.
const TEXT = {
  'zh-CN': {
    passed: '通过',
    failed: '未通过',
    unasserted: '未断言',
    clean: '干净',
    dirty: '有未提交的改动',
    noRepository: '不在 Git 仓库里',
    result: (code, conclusion, passed, total, file) => `${code}：${conclusion}（断言 ${passed}/${total}；证据 ${file}）`,
    noVerification: (code) => `${code} states no verification; there is nothing to run`,
    notAStep: (code) => `${code} is not a step: verify runs the verification of a step`,
  },
  'en-US': {
    passed: 'passed',
    failed: 'failed',
    unasserted: 'unasserted',
    clean: 'clean',
    dirty: 'with uncommitted changes',
    noRepository: 'not in a Git repository',
    result: (code, conclusion, passed, total, file) => `${code}: ${conclusion} (assertions ${passed}/${total}; evidence ${file})`,
    noVerification: (code) => `${code} states no verification; there is nothing to run`,
    notAStep: (code) => `${code} is not a step: verify runs the verification of a step`,
  },
};

// The mark the shell prints after the verification and after every assertion, so that each exit code is read apart.
const MARK = '__ASDM_BACKLOGS_EXIT__';

/** The step as its document states it: the verification and the assertions. */
function stepOf(workspace, entry, task) {
  const text = readFileSync(documentPathOf(workspace, entry), 'utf8');
  const document = parseDocument(text);
  const firstLine = text.slice(0, text.length - document.body.length).split(/\r\n|\n|\r/).length - 1;
  const { steps } = parseSteps(document.body, { owner: task.code, path: entry.path, firstLine });
  return steps.find((step) => step.code === entry.code);
}

/** The state of the management area as the record states it: the short number of the commit and whether the working tree is clean; both `null` out of a Git repository. */
function gitStateOf(workspace) {
  const git = (...args) => spawnSync('git', ['-C', workspace.paths.asdm, ...args], { encoding: 'utf8' });
  if (git('rev-parse', '--is-inside-work-tree').status !== 0) return { commit: null, clean: null };
  return { commit: git('rev-parse', '--short', 'HEAD').stdout.trim(), clean: git('status', '--porcelain').stdout.trim() === '' };
}

/** `verify <step> [--req REQnnn]`: runs the verification and the assertions of a step in one shell, keeps the evidence and appends the record the tool captured. Returns 1 when an assertion failed. */
export function verify({ args = [], cwd, stdout }) {
  const { words, options } = parseArguments(args, { count: 1, values: ['req'], command: 'verify' });
  const workspace = openWorkspace({ cwd });
  const { db, lang } = workspace;
  const text = TEXT[lang];
  try {
    return withWorkspaceLock(workspace.paths, () => {
      const entry = resolveEntry(db, words[0], { req: options.req });
      if (entry.kind !== 'step') throw new CommandError(text.notAStep(entry.code));
      const task = getRow(db, 'item', entry.parent_id);
      const step = stepOf(workspace, entry, task);
      if (step === undefined) throw new CommandError(`${entry.code} is not in the document ${entry.path}; run \`asdm-backlogs sync\` first`);
      const verification = step.parts.verify.map((part) => part.text).join('\n').trim();
      if (verification === '') throw new CommandError(text.noVerification(entry.code));
      const assertions = step.assertions;
      // One shell: the verification first, then every assertion — an assertion may use what the verification defined.
      const script = ['set +e', `(${verification})`, `echo "${MARK}verify=$?"`, ...assertions.map((assertion, index) => [`(${assertion})`, `echo "${MARK}assert-${index}=$?"`].join('\n'))].join('\n');
      const git = gitStateOf(workspace);
      const startedAt = new Date();
      const run = spawnSync('bash', ['-c', script], { cwd: workspace.root, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } });
      const endedAt = new Date();
      const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
      const exitOf = (name) => Number(new RegExp(`${MARK}${name}=(\\d+)`).exec(output)?.[1] ?? 1);
      const verificationExit = exitOf('verify');
      const exits = assertions.map((_, index) => exitOf(`assert-${index}`));
      const passed = exits.filter((code) => code === 0).length;
      const conclusion = assertions.length === 0 ? 'unasserted' : verificationExit === 0 && passed === assertions.length ? 'passed' : 'failed';
      // The evidence: the commands, the times, the exit codes and the whole output, in the directory of artifacts of the task.
      const suite = entry.path.split('/').slice(0, 4).join('/');
      const archive = `${suite}/${archiveOf(task.code)}`;
      const directory = join(workspace.root, archive);
      mkdirSync(directory, { recursive: true });
      const stamp = reviewTime(startedAt).replace(/[-:T]/g, '').slice(0, 12);
      const file = `${task.code}-verify-${entry.code}-${stamp}.log`;
      const workspaceState = git.clean === null ? text.noRepository : git.clean ? text.clean : text.dirty;
      const evidence = [
        `step: ${entry.code}`,
        `task: ${task.code}`,
        `document: ${entry.path}`,
        `started: ${startedAt.toISOString()}`,
        `ended: ${endedAt.toISOString()}`,
        `cwd: ${workspace.root}`,
        `commit: ${git.commit ?? text.noRepository}`,
        `working tree: ${workspaceState}`,
        `conclusion: ${text[conclusion]}`,
        `assertions: ${passed}/${assertions.length}`,
        '',
        '--- verification ---',
        verification,
        ...assertions.flatMap((assertion, index) => [`--- assertion ${index + 1} ---`, assertion]),
        '',
        '--- output ---',
        output.replace(new RegExp(`${MARK}[^\\n]*\\n?`, 'g'), ''),
        '--- exit codes ---',
        `verify=${verificationExit}`,
        ...exits.map((code, index) => `assert-${index}=${code}`),
        '',
      ].join('\n');
      writeFileSync(join(directory, file), evidence);
      const digest = createHash('sha256').update(evidence).digest('hex');
      writeFileSync(join(directory, `${file}.sha256`), `${digest}  ${file}\n`);
      // The record the tool captured, in the form of a log, appended to the step; it states the workspace as it was when the step ran.
      appendStepRecord(workspace, entry, `${reviewTime(startedAt)} · tool · ${text[conclusion]} · 断言 ${passed}/${assertions.length}；证据 ${file}；提交 ${git.commit ?? 'none'}；工作区 ${workspaceState}`);
      recordEvent(db, { entry, kind: 'verify', at: endedAt.toISOString(), actor: 'agent', source: 'cli', who: 'tool', reason: `${conclusion}: assertions ${passed}/${assertions.length}; evidence ${file}` });
      touchActivity(db, task, { at: endedAt.toISOString() });
      writeLedger(workspace.paths, db);
      stdout.write(`${text.result(entry.code, text[conclusion], passed, assertions.length, storePath(workspace.root, join(directory, file)))}\n`);
      return conclusion === 'failed' ? 1 : 0;
    }, { lang });
  } finally {
    workspace.close();
  }
}
