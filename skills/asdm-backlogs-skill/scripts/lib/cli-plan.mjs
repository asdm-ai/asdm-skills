// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The commands for the plans and the workspace: `plan`, which creates, changes and removes a plan, `assign`, which puts a requirement into a plan or out of it, `order`, which sets the order of the requirements, and `workspace set`, which names the workspace. The page of the board carries the same operations out through the same functions.
import { assignRequirement, createPlanOn, orderRequirementsOn, planNamed, removePlanOn, updatePlanOn } from './backlogs.mjs';
import { requirementByCode } from './cli-create.mjs';
import { mustParseCode } from './codes.mjs';
import { CommandError, parseOptions, required } from './options.mjs';
import { updateWorkspace } from './workspace.mjs';
import { openWorkspace } from './workspace.mjs';

// The texts of the commands in the working languages.
const TEXT = {
  'zh-CN': {
    created: (plan) => `计划「${plan.name}」已创建`,
    updated: (plan) => `计划「${plan.name}」已更新`,
    removed: (plan, count) => `计划「${plan.name}」已删除，其中的 ${count} 个需求改为未排期`,
    into: (code, plan) => `${code} 已排入「${plan.name}」`,
    out: (code) => `${code} 已移出计划`,
    ordered: (codes) => `需求的顺序：${codes.join('、')}`,
    workspace: '工作区的名称与说明已更新',
    noRequirement: (code) => `${code} is not registered in the tracking store; run \`asdm-backlogs sync\` first`,
    clear: 'none',
  },
  'en-US': {
    created: (plan) => `Plan "${plan.name}" created`,
    updated: (plan) => `Plan "${plan.name}" updated`,
    removed: (plan, count) => `Plan "${plan.name}" removed; its ${count} requirement(s) are not scheduled any more`,
    into: (code, plan) => `${code} is in the plan "${plan.name}" now`,
    out: (code) => `${code} is not scheduled any more`,
    ordered: (codes) => `The order of the requirements: ${codes.join(', ')}`,
    workspace: 'The name and the description of the workspace were changed',
    noRequirement: (code) => `${code} is not registered in the tracking store; run \`asdm-backlogs sync\` first`,
    clear: 'none',
  },
};

// The options the create and the update of a plan take.
const PLAN_OPTIONS = ['name', 'description', 'start', 'end', 'status'];

/** What the options of a plan name: the description, the period — a side named \`none\` is cleared —, and the status. */
function fieldsOf(options, lang) {
  // A side that is not named stays as it is when a plan is changed; one named "none" is cleared.
  const side = (value) => (value === undefined ? undefined : value === TEXT[lang].clear ? null : value);
  return { name: options.name, description: options.description, startsOn: side(options.start), endsOn: side(options.end), status: options.status };
}

/** Runs a command of this module on an open workspace and writes the line it returns. */
function runOn(cwd, stdout, command) {
  const workspace = openWorkspace({ cwd });
  try {
    stdout.write(`${command(workspace)}\n`);
    return 0;
  } finally {
    workspace.close();
  }
}

/** `plan create --name <name> [--description <text>] [--start <day>] [--end <day>] [--status <status>]`: creates a plan; the name is checked as the board checks it. */
export const planCreate = ({ args = [], cwd, stdout }) =>
  runOn(cwd, stdout, (workspace) => {
    const options = parseOptions(args, PLAN_OPTIONS, 'plan create');
    const plan = createPlanOn(workspace, { ...fieldsOf(options, workspace.lang), name: required(options, 'name', 'plan create'), status: options.status ?? 'planning', description: options.description ?? '' });
    return TEXT[workspace.lang].created(plan);
  });

/** `plan update <plan> [--name <name>] …`: changes the plan that is named by its name or its identifier; a field that is not named stays as it is. */
export const planUpdate = ({ args = [], cwd, stdout }) => {
  const [name, ...rest] = args;
  if (name === undefined || name.startsWith('--')) throw new CommandError('asdm-backlogs plan update: the plan is missing; name it by its name or its identifier', 2);
  return runOn(cwd, stdout, (workspace) => {
    const options = parseOptions(rest, PLAN_OPTIONS, 'plan update');
    const plan = updatePlanOn(workspace, planNamed(workspace.db, name).id, fieldsOf(options, workspace.lang));
    return TEXT[workspace.lang].updated(plan);
  });
};

/** `plan remove <plan>`: removes the plan; the requirements it held are not scheduled from then on. */
export const planRemove = ({ args = [], cwd, stdout }) => {
  const [name, ...rest] = args;
  if (name === undefined || name.startsWith('--') || rest.length > 0) throw new CommandError('asdm-backlogs plan remove: name the plan by its name or its identifier', 2);
  return runOn(cwd, stdout, (workspace) => {
    const plan = planNamed(workspace.db, name);
    return TEXT[workspace.lang].removed(plan, removePlanOn(workspace, plan.id));
  });
};

/** `assign REQnnn [--to <plan>]` or `assign REQnnn --none`: puts a requirement into the plan — named by its name or its identifier —, or out of every plan. */
export const assign = ({ args = [], cwd, stdout }) => {
  const [code, ...rest] = args;
  if (code === undefined || code.startsWith('--')) throw new CommandError('asdm-backlogs assign: the requirement is missing', 2);
  return runOn(cwd, stdout, (workspace) => {
    const { db, lang } = workspace;
    // --none takes the requirement out of every plan; --to names the plan it goes into.
    const none = rest.includes('--none');
    const options = parseOptions(rest.filter((arg) => arg !== '--none'), ['to'], 'assign');
    if (none && options.to !== undefined) throw new CommandError('asdm-backlogs assign: name a plan with --to or take the requirement out with --none, not both', 2);
    if (!none && options.to === undefined) throw new CommandError('asdm-backlogs assign: name a plan with --to, or take the requirement out with --none', 2);
    const parsed = mustParseCode(code);
    if (parsed.kind !== 'req') throw new CommandError('asdm-backlogs assign: the code is the code of a requirement, for example REQ001', 2);
    const requirement = requirementByCode(db, code);
    if (!requirement) throw new CommandError(TEXT[lang].noRequirement(code));
    const plan = options.to === undefined ? null : planNamed(db, options.to);
    const inPlan = assignRequirement(workspace, { itemId: requirement.id, backlogId: plan ? plan.id : null });
    return inPlan ? TEXT[lang].into(code, inPlan) : TEXT[lang].out(code);
  });
};

/** `order REQ002 REQ001 …`: sets the order of the requirements — the priority of the moment — as the codes name them. */
export const order = ({ args = [], cwd, stdout }) => {
  if (args.some((arg) => arg.startsWith('--'))) throw new CommandError('asdm-backlogs order: name the codes of the requirements in their order', 2);
  return runOn(cwd, stdout, (workspace) => TEXT[workspace.lang].ordered(orderRequirementsOn(workspace, args)));
};

/** `workspace set --name <name> [--description <text>]`: changes the name and the description of the workspace in its settings. */
export const workspaceSet = ({ args = [], cwd, stdout }) => {
  const options = parseOptions(args, ['name', 'description'], 'workspace set');
  const name = required(options, 'name', 'workspace set');
  return runOn(cwd, stdout, (workspace) => {
    updateWorkspace(workspace, { name, description: options.description ?? '' });
    return TEXT[workspace.lang].workspace;
  });
};
