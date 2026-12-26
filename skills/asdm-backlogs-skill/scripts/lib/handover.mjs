// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The handover: the whole prompt a person gives to their own agent — the one in their IDE, for example — to work on an entry, in the two working languages. It names the entry, the command that claims it before the work begins, the way of working the skill asks for, and the commands that end the work.

/** The templates of the handover in the working languages: the entry — its code, its title when it has one and the document it lies in —, the way of working and the commands, with what is specific to the entry filled in. */
const TEXT = {
  'zh-CN': ({ code, title, path, claim, overview = null }) =>
    [
      `请完成条目 ${code}${title ? `「${title}」` : ''}。`,
      '',
      // A task is handed over with the overview of its feature: the preconditions, the rules of execution and the known pitfalls of the environment are stated there, so it is read first.
      ...(overview === null ? [`所在的文档：${path}（相对工作区根目录）。`] : [`所在的文档（先读概览，再读任务文档）：`, `- 概览：${overview}（相对工作区根目录）——前置条件、执行规则与已知环境坑都在这里，先读它。`, `- 任务文档：${path}（相对工作区根目录）。`]),
      '',
      claim === code ? '开始之前，先认领这个条目：' : `开始之前，先认领它所在的条目 ${claim}（步骤本身只有待开始和已完成两种状态）：`,
      '',
      '```sh',
      `asdm-backlogs status ${claim} doing`,
      '```',
      '',
      '工作方式：',
      '- 按特性文档的「执行和验收步骤」从第一个未完成的步骤继续，每一步都执行并记录实测输出。',
      '- 按 asdm-backlogs skill 的规则使用 next 与 status：用 next 找可以开始的条目，用 status 改状态；不要手工修改状态行或勾选框。',
      '- 遇到需要裁决的事先停下询问，不要自行决定。',
      '',
      '结束的时候执行：',
      '',
      '```sh',
      `asdm-backlogs status ${code} done`,
      'asdm-backlogs sync',
      '```',
    ].join('\n'),
  'en-US': ({ code, title, path, claim, overview = null }) =>
    [
      `Please carry out the entry ${code}${title ? ` "${title}"` : ''}.`,
      '',
      // A task is handed over with the overview of its feature: the preconditions, the rules of execution and the known pitfalls of the environment are stated there, so it is read first.
      ...(overview === null ? [`It lies in the document ${path} (relative to the root of the workspace).`] : ['Its documents, the overview first and then the document of the task:', `- The overview: ${overview} (relative to the root of the workspace) — the preconditions, the rules of execution and the known pitfalls of the environment are stated there; read it first.`, `- The document of the task: ${path} (relative to the root of the workspace).`]),
      '',
      claim === code ? 'Before you begin, claim the entry:' : `Before you begin, claim the entry ${claim} that holds it (a step itself is either todo or done):`,
      '',
      '```sh',
      `asdm-backlogs status ${claim} doing`,
      '```',
      '',
      'How to work:',
      '- Go on from the first step that is not completed in "Steps of execution and acceptance" of the feature document; carry out every step and record what it actually output.',
      '- Use next and status as the asdm-backlogs skill asks: next to find the entries that can be started, status to change a status; never change a status line or a checkbox by hand.',
      '- When something needs a decision, stop and ask; do not decide on your own.',
      '',
      'When the work is done, run:',
      '',
      '```sh',
      `asdm-backlogs status ${code} done`,
      'asdm-backlogs sync',
      '```',
    ].join('\n'),
};

/**
 * The handover for an entry in the working language `lang` — Chinese when
 * the language is not known: `code` names the entry, `title` is its title or
 * `null`, and `path` the document it lies in, relative to the root of the
 * workspace. `overview` names the overview of the feature of a task, which
 * the handover tells to read first; `claim` names the entry that is to be
 * claimed before the work —
 * the entry itself, or the entry that holds it when the entry is a step: a
 * step has no status of its own beyond todo and done, so the work on it
 * begins with the claim of the task or of the Hotfix entry it belongs to.
 */
export function handoverOf(lang, { code, title = null, path, claim = code, overview = null }) {
  const make = TEXT[lang] ?? TEXT['zh-CN'];
  return make({ code, title, path, claim, overview });
}
