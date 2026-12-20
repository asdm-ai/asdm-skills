// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The `next` command: the entries that can be started now, in the order they come — for an agent to know what to do next. The board's "what is next" panel shows the same entries.
import { listBacklogs } from './backlogs.mjs';
import { titlesOf } from './cli-inspect.mjs';
import { formatCode, mustParseCode } from './codes.mjs';
import { CommandError, parseOptions } from './options.mjs';
import { compareCodes } from './codes.mjs';
import { displayHours, HOUR_MS } from './tracking.mjs';
import { readyEntries } from './ready.mjs';
import { openWorkspace } from './workspace.mjs';

// The texts of the command in the working languages.
const TEXT = {
  'zh-CN': {
    list: '、',
    unscheduled: '未排期',
    estimate: (hours) => `预估 ${hours} 小时`,
    upstream: (codes) => `上游依赖 ${codes}`,
    total: (count) => `共 ${count} 个可以开始的条目`,
    unknownRequirement: (code) => `${code} is not registered in the tracking store; run \`asdm-backlogs sync\` first`,
  },
  'en-US': {
    list: ', ',
    unscheduled: 'not scheduled',
    estimate: (hours) => `estimate ${hours} hour(s)`,
    upstream: (codes) => `depends on ${codes}`,
    total: (count) => `${count} entr${count === 1 ? 'y' : 'ies'} can be started`,
    unknownRequirement: (code) => `${code} is not registered in the tracking store; run \`asdm-backlogs sync\` first`,
  },
};

/** The line of one entry that can be started: its code, its title, the plan its requirement is in — or that it is not scheduled —, its estimate and the entries it depends on. */
export function nextLine(entry, lang) {
  const text = TEXT[lang];
  const depends = [...entry.depends].sort((a, b) => compareCodes(a.code, b.code)).map((other) => other.code);
  return [entry.code, entry.title ?? '—', entry.plan ? entry.plan.name : text.unscheduled, text.estimate(displayHours(entry.estimate * HOUR_MS)), ...(depends.length > 0 ? [text.upstream(depends.join(text.list))] : [])].join('  ');
}

/**
 * `next [--req REQnnn]`: lists the tasks and the Hotfix entries that can be
 * started now — not started, not blocked, with every entry they depend on
 * completed or cancelled —, the active plans first and the requirement of
 * each plan in the order of the plan. What is in progress is not listed, so
 * that two agents do not claim the same entry.
 */
export function next({ args = [], cwd, stdout }) {
  const options = parseOptions(args, ['req'], 'next');
  const workspace = openWorkspace({ cwd, readOnly: true });
  try {
    const { db, root, paths, lang } = workspace;
    let requirement;
    if (options.req !== undefined) {
      const code = mustParseCode(options.req);
      if (code.kind !== 'req') throw new CommandError('--req takes the code of a requirement, for example REQ001', 2);
      requirement = db.prepare("SELECT * FROM item WHERE kind = 'req' AND code = ? AND deleted_at IS NULL").get(formatCode('req', code.numbers));
      if (!requirement) throw new CommandError(TEXT[lang].unknownRequirement(formatCode('req', code.numbers)));
    }
    const entries = readyEntries(db, { plans: listBacklogs(db), titles: titlesOf(paths, root) }).filter((entry) => requirement === undefined || entry.root_id === requirement.id);
    const lines = entries.map((entry) => nextLine(entry, lang));
    stdout.write(`${[...lines, TEXT[lang].total(entries.length)].join('\n')}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}
