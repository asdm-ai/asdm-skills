// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands about the usage: the one that exports it — the tokens and the two kinds of agent hours of every entry, as CSV for whoever evaluates how work is done —, and the one that reads every record again and attributes the usage again.
import { transaction } from './schema.mjs';
import { parseArguments } from './tracking.mjs';
import { collectUsage, exportUsage } from './usage.mjs';
import { openWorkspace, writeLedger } from './workspace.mjs';
import { withWorkspaceLock } from './workspace-lock.mjs';

// The texts of the command in the working languages.
const TEXT = {
  'zh-CN': {
    reattributed: (before, files, turns, after) => `重新归属：清除 ${before} 行命令行写入的用量，重读 ${files} 个记录文件，写入 ${turns} 轮，现有 ${after} 行；看板写入的用量行保持不动`,
  },
  'en-US': {
    reattributed: (before, files, turns, after) => `Usage attributed again: ${before} row(s) written by the command line taken away, ${files} record file(s) read again, ${turns} turn(s) written, ${after} row(s) now; what the board wrote stays`,
  },
};

/**
 * `usage export [--req REQnnn]`: writes the usage of every entry as CSV to
 * the output — every requirement with its features, tasks and steps and its
 * Hotfix entries, each on one line, or those of one requirement with `--req`.
 * The store is read alone. Returns 0; a requirement that is not registered
 * is an error.
 */
export function usageExport({ args = [], cwd, stdout }) {
  const { options } = parseArguments(args, { count: 0, values: ['req'], command: 'usage export' });
  const workspace = openWorkspace({ cwd, readOnly: true });
  try {
    stdout.write(exportUsage(workspace, { req: options.req ?? null }));
    return 0;
  } finally {
    workspace.close();
  }
}

/**
 * `usage reattribute`: reads every record of the workspace again from its
 * beginning and attributes the usage again — by the work sessions as they
 * are now (Plan decision 115): a work session recorded after the fact
 * changes where the usage of its time went. The rows the command line wrote
 * are taken away first; the rows the board wrote stay, and only their
 * numbers are completed. The ledger is written again. Returns 0. `home` names
 * the home directory the records of the workspace lie under, for a test.
 */
export function usageReattribute({ args = [], cwd, stdout, home }) {
  parseArguments(args, { count: 0, command: 'usage reattribute' });
  const workspace = openWorkspace({ cwd });
  const { db, lang, paths } = workspace;
  const text = TEXT[lang];
  try {
    return withWorkspaceLock(paths, () => {
      const count = () => db.prepare("SELECT COUNT(*) AS count FROM usage WHERE source = 'cli'").get().count;
      const before = count();
      // The reading starts over: every record file is read again from its beginning, and the turns the command line wrote are written anew.
      transaction(db, () => {
        db.prepare("DELETE FROM usage WHERE source = 'cli'").run();
        db.prepare('UPDATE usage_progress SET offset = 0, size = 0').run();
      });
      const report = collectUsage(workspace, { home });
      writeLedger(paths, db);
      stdout.write(`${text.reattributed(before, report.files, report.turns, count())}\n`);
      return 0;
    }, { lang });
  } finally {
    workspace.close();
  }
}
