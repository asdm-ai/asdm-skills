// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The handover: the whole prompt a person gives to their own agent — the one in their IDE, for example — to work on an entry, in the two working languages. It names the entry, the command that claims it before the work begins, the way of working the skill asks for, and the commands that end the work.

/** The templates of the handover in the working languages: the entry — its code, its title when it has one and the document it lies in —, the way of working and the commands, with what is specific to the entry filled in. */
const TEXT = {
  'zh-CN': ({ code, title, path }) =>
    [
      `请完成条目 ${code}${title ? `「${title}」` : ''}。`,
      '',
      `所在的文档：${path}（相对工作区根目录）。`,
      '',
      '开始之前，先认领这个条目：',
      '',
      '```sh',
      `asdm-backlogs status ${code} doing`,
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
  'en-US': ({ code, title, path }) =>
    [
      `Please carry out the entry ${code}${title ? ` "${title}"` : ''}.`,
      '',
      `It lies in the document ${path} (relative to the root of the workspace).`,
      '',
      'Before you begin, claim the entry:',
      '',
      '```sh',
      `asdm-backlogs status ${code} doing`,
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
 * workspace.
 */
export function handoverOf(lang, { code, title = null, path }) {
  const make = TEXT[lang] ?? TEXT['zh-CN'];
  return make({ code, title, path });
}
