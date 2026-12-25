// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The pipeline definition commands: `pipeline list`, `pipeline show`, `pipeline variable list`, `pipeline resource list`,
// and the write commands `pipeline create`, `pipeline update`, `pipeline delete`, `pipeline authorize`,
// `pipeline variable set` and `pipeline variable delete`.
import { command, required } from '../core/client.mjs';
import { AdoError, invalidArguments } from '../core/errors.mjs';
import { encodeSegment } from '../core/urls.mjs';

const PIPELINE_ID = { type: 'string', help: 'ID of the pipeline definition' };

/** A pipeline definition as the commands report it; the YAML path and the default branch are known after reading the definition itself. */
export function describePipeline(definition) {
  return {
    id: definition.id,
    name: definition.name,
    yamlPath: definition.process?.yamlFilename ?? null,
    queueName: definition.queueName ?? definition.queue?.name ?? null,
    folder: definition.path ?? null,
    revision: definition.revision ?? null,
    // The default branch of the definition as a full reference, such as refs/heads/main.
    defaultBranch: definition.repository?.defaultBranch ?? null,
    repository: definition.repository
      ? { name: definition.repository.name ?? null, type: definition.repository.type ?? null, id: definition.repository.id ?? null }
      : null,
    url: definition.url ?? null,
  };
}

/**
 * Resolves the ID of a pipeline from `--id`, or from `--name` by looking it up
 * in the definitions of the project. Exactly one must be given.
 */
export async function pipelineId(client, { id, name }) {
  if (id !== undefined) return client.numericId(id);
  if (name === undefined) throw invalidArguments('pass either --id or --name');
  const definitions = await client.list({ project: client.project(), path: '_apis/build/definitions' });
  const matches = definitions.filter((definition) => String(definition.name ?? '').toLowerCase() === name.toLowerCase());
  if (matches.length !== 1) {
    throw new AdoError(`${matches.length} pipelines are named "${name}"`, { hint: 'Pass --id with the ID of the pipeline.' });
  }
  return matches[0].id;
}

/** Reads one pipeline definition. */
export async function readPipeline(client, id) {
  const result = await client.api({ project: client.project(), path: `_apis/build/definitions/${client.numericId(id)}` });
  return result.body;
}

export const pipelineListCommand = command({
  name: 'pipeline list',
  description: 'Lists the pipeline definitions of the project; --repo keeps the ones of a repository.',
  options: { repo: { type: 'string', help: 'name or ID of a repository' } },
  async run(client) {
    const { repo } = client.values;
    const project = client.project();
    let definitions;
    if (repo === undefined) {
      definitions = await client.list({ project, path: '_apis/build/definitions' });
    } else {
      // The listing carries no repository: the server has to filter, and it needs the ID and the type together.
      const repository = (await client.api({ project, path: `_apis/git/repositories/${encodeSegment(repo)}` })).body;
      definitions = await client.list({ project, path: '_apis/build/definitions', query: { repositoryId: repository.id, repositoryType: 'TfsGit' } });
    }
    client.print(definitions.map((definition) => ({ ...describePipeline(definition), yamlPath: undefined })));
  },
});

export const pipelineShowCommand = command({
  name: 'pipeline show',
  description: 'Shows one pipeline, including the path of its YAML file.',
  options: { id: PIPELINE_ID, name: { type: 'string', help: 'name of the pipeline' } },
  async run(client) {
    client.print(describePipeline(await readPipeline(client, await pipelineId(client, client.values))));
  },
});

/** The variables of a definition as a list: secret values are hidden by the server. */
export function describeVariables(variables = {}) {
  return Object.entries(variables).map(([name, variable]) => ({
    name,
    value: variable.value ?? null,
    isSecret: variable.isSecret === true,
    allowOverride: variable.allowOverride === true,
  }));
}

export const pipelineVariableListCommand = command({
  name: 'pipeline variable list',
  description: 'Lists the variables of a pipeline. The values of secret variables are hidden by the server.',
  options: { id: { ...PIPELINE_ID, required: true } },
  async run(client) {
    required(client.values, 'id');
    const definition = await readPipeline(client, client.values.id);
    client.print(describeVariables(definition.variables));
  },
});

/** The kinds of resources the authorization API lists; it answers 400 for any other type. */
const RESOURCE_TYPES = ['queue', 'endpoint', 'variablegroup'];

/** The resources of the given kinds a pipeline may use, each with its authorization. */
async function authorizedResources(client, pipelineId, types) {
  const resources = [];
  for (const type of types) {
    resources.push(...await client.list({
      project: client.project(),
      path: '_apis/build/authorizedresources',
      version: client.dialect.versions.authorizedResources,
      // The type is the kind of the resource; the pipeline is named by its ID.
      query: { type, id: pipelineId },
    }));
  }
  return resources;
}

export const pipelineResourceListCommand = command({
  name: 'pipeline resource list',
  description: 'Lists the resources a pipeline is authorized to use, such as the agent queues.',
  options: { id: { ...PIPELINE_ID, required: true } },
  async run(client) {
    required(client.values, 'id');
    const resources = await authorizedResources(client, client.numericId(client.values.id), RESOURCE_TYPES);
    client.print(resources.map((resource) => ({ id: resource.id, name: resource.name ?? null, type: resource.type ?? null, authorized: resource.authorized === true })));
  },
});

// ---- write commands ----

/** Resolves an agent queue by its name: { id, name, pool: { id, name } }. */
export async function findQueue(client, name) {
  const result = await client.api({ project: client.project(), path: '_apis/distributedtask/queues', query: { queueName: name } });
  const queues = result.body?.value ?? [];
  const queue = queues.find((entry) => entry.name === name) ?? queues[0];
  if (!queue?.id) throw new AdoError(`no agent queue is named "${name}"`);
  return queue;
}

/**
 * Authorizes a pipeline for its agent queue and reads the authorization back.
 * The queue is addressed as a resource by the pool behind it.
 */
export async function authorizeQueue(client, pipelineId, queue) {
  const request = { project: client.project(), path: '_apis/build/authorizedresources', version: client.dialect.authorizationVersion };
  await client.api({ ...request, method: 'PATCH', body: { allPipelines: false, pipelines: [{ id: pipelineId }], resource: { id: queue.pool?.id ?? queue.id, type: 'queue' }, authorized: true } });
  if (client.dryRun) return;
  // A queue the pipeline was refused is listed once it asked for it; nothing listed means nothing refused.
  const resources = await authorizedResources(client, pipelineId, ['queue']);
  const entry = resources.find((resource) => resource.type === 'queue' && (resource.name === queue.name || resource.id === queue.pool?.id));
  if (entry && entry.authorized !== true) {
    throw new AdoError(`pipeline ${pipelineId} is still not authorized for the queue "${queue.name}"`, { hint: 'Run "asdm-ado pipeline authorize" on its own and read the result with "asdm-ado pipeline resource list".' });
  }
}

/**
 * Starts a run through the pipelines API and resolves with the run it reports.
 * Template parameters and queue-time variables are fields of the request there;
 * the build API takes them as one JSON string and refuses them with an internal error.
 */
export async function queueRun(client, { definitionId, branch, commit, templateParameters, variables }) {
  const source = { refName: client.refName(branch) };
  if (commit !== undefined) source.version = commit;
  const body = { resources: { repositories: { self: source } } };
  if (templateParameters && Object.keys(templateParameters).length > 0) body.templateParameters = templateParameters;
  if (variables && Object.keys(variables).length > 0) body.variables = variables;
  return client.api({ project: client.project(), path: `_apis/pipelines/${client.numericId(definitionId)}/runs`, method: 'POST', body });
}

/** The branch a run starts from when none is stated: the default branch of the repository of the pipeline. */
export async function defaultBranch(client, definition) {
  const repository = definition.repository ?? {};
  if (!repository.id && !repository.name) return 'main';
  const result = await client.api({ project: client.project(), path: `_apis/git/repositories/${encodeSegment(repository.id ?? repository.name)}` });
  return String(result.body.defaultBranch ?? 'main').replace(/^refs\/heads\//, '');
}

/** Sends a definition back without the values of secrets the server hid when it was read. */
function keepHiddenSecrets(variables = {}) {
  const kept = { ...variables };
  for (const [name, variable] of Object.entries(kept)) {
    if (variable?.isSecret === true && (variable.value === null || variable.value === undefined)) {
      const { value, ...rest } = variable;
      kept[name] = rest;
    }
  }
  return kept;
}

export const pipelineCreateCommand = command({
  name: 'pipeline create',
  description: 'Creates a YAML pipeline, authorizes it for its agent queue and starts a first run unless --skip-first-run is given. A --branch given is the default branch of the definition as well. The definition gets no branch filter of its own, so the triggers in the YAML apply.',
  options: {
    name: { type: 'string', required: true, help: 'name of the new pipeline' },
    repo: { type: 'string', required: true, help: 'name or ID of the repository with the YAML file' },
    'yaml-path': { type: 'string', required: true, help: 'path of the YAML file, such as /azure-pipelines.yml' },
    branch: { type: 'string', help: 'branch of the first run, which becomes the default branch of the definition; default: the default branch of the repository' },
    queue: { type: 'string', required: true, help: 'name of the agent queue, such as Azure Pipelines or Default; list the queues of the project with asdm-ado queue list' },
    folder: { type: 'string', help: 'folder to create the definition in, such as \\Release; default: the root folder' },
    'skip-first-run': { type: 'boolean', help: 'create the pipeline without starting a run' },
  },
  async run(client) {
    required(client.values, 'name', 'repo', 'yaml-path', 'queue');
    const { name, repo, branch, folder } = client.values;
    const project = client.project();
    const yamlPath = `/${String(client.values['yaml-path']).replace(/^\/+/, '')}`;
    const repository = (await client.api({ project, path: `_apis/git/repositories/${encodeSegment(repo)}` })).body;
    const queue = await findQueue(client, client.values.queue);
    // No "triggers" in the definition: a branch filter on the definition would override the triggers in the YAML.
    // The queue goes into the definition as its ID: a queueName alone is not taken over.
    // A stated branch is the default branch of the definition too, as it is with az pipelines create.
    const created = await client.api({
      project,
      path: '_apis/build/definitions',
      method: 'POST',
      body: {
        name,
        type: 2,
        queue: { id: queue.id },
        process: { type: 2, yamlFilename: yamlPath },
        repository: { id: repository.id, type: 'TfsGit', ...(branch !== undefined ? { defaultBranch: client.refName(branch) } : {}) },
        ...(folder !== undefined ? { path: folder } : {}),
      },
    });
    const id = created.body?.id ?? null;
    await authorizeQueue(client, id, queue);
    const report = { ...describePipeline(created.body ?? {}), authorized: true, run: undefined };
    if (!client.values['skip-first-run']) {
      const run = await queueRun(client, { definitionId: id, branch: branch ?? String(repository.defaultBranch ?? 'main').replace(/^refs\/heads\//, '') });
      if (!run.dryRun) report.run = { id: run.body.id, webUrl: run.body._links?.web?.href ?? null };
    }
    if (!client.dryRun) client.print(report);
  },
});

export const pipelineUpdateCommand = command({
  name: 'pipeline update',
  description: 'Changes the name, the YAML file, the agent queue, the folder or the default branch of a pipeline.',
  options: {
    id: { ...PIPELINE_ID, required: true },
    name: { type: 'string', help: 'new name' },
    'yaml-path': { type: 'string', help: 'new path of the YAML file' },
    queue: { type: 'string', help: 'new agent queue' },
    folder: { type: 'string', help: 'new folder, such as \\Release' },
    branch: { type: 'string', help: 'new default branch of the definition' },
  },
  async run(client) {
    required(client.values, 'id');
    const { name, queue, folder, branch } = client.values;
    const yamlPath = client.values['yaml-path'];
    if (name === undefined && yamlPath === undefined && queue === undefined && folder === undefined && branch === undefined) throw invalidArguments('nothing to update', 'Pass --name, --yaml-path, --queue, --folder or --branch.');
    const id = client.numericId(client.values.id);
    const definition = { ...(await readPipeline(client, id)) };
    definition.variables = keepHiddenSecrets(definition.variables);
    if (name !== undefined) definition.name = name;
    if (yamlPath !== undefined) definition.process = { ...(definition.process ?? { type: 2 }), yamlFilename: `/${String(yamlPath).replace(/^\/+/, '')}` };
    if (queue !== undefined) definition.queue = { id: (await findQueue(client, queue)).id };
    if (folder !== undefined) definition.path = folder;
    if (branch !== undefined) definition.repository = { ...definition.repository, defaultBranch: client.refName(branch) };
    const saved = await client.api({ project: client.project(), path: `_apis/build/definitions/${id}`, method: 'PUT', body: definition });
    if (!saved.dryRun) client.print(describePipeline(saved.body));
  },
});

export const pipelineDeleteCommand = command({
  name: 'pipeline delete',
  description: 'Deletes a pipeline definition and its run history.',
  options: { id: { ...PIPELINE_ID, required: true } },
  async run(client) {
    required(client.values, 'id');
    const id = client.numericId(client.values.id);
    const result = await client.api({ project: client.project(), path: `_apis/build/definitions/${id}`, method: 'DELETE' });
    if (!result.dryRun) client.print({ id, deleted: true });
  },
});

export const pipelineAuthorizeCommand = command({
  name: 'pipeline authorize',
  description: 'Authorizes a pipeline for its agent queue. On a server a new pipeline can run only after this was done.',
  options: { id: { ...PIPELINE_ID, required: true }, queue: { type: 'string', required: true, help: 'name of the agent queue' } },
  async run(client) {
    required(client.values, 'id', 'queue');
    const id = client.numericId(client.values.id);
    const queue = await findQueue(client, client.values.queue);
    await authorizeQueue(client, id, queue);
    if (!client.dryRun) client.print({ pipeline: id, queue: queue.name, authorized: true });
  },
});

export const pipelineVariableSetCommand = command({
  name: 'pipeline variable set',
  description: 'Sets one variable of a pipeline. A value of the form @env:NAME is read from the environment and never appears on the command line.',
  options: {
    id: { ...PIPELINE_ID, required: true },
    name: { type: 'string', required: true, help: 'name of the variable' },
    value: { type: 'string', required: true, help: 'the value, or @env:NAME' },
    secret: { type: 'boolean', help: 'make it a secret variable; the server hides its value from then on' },
    'allow-override': { type: 'boolean', help: 'let a run set the variable when it is queued' },
  },
  async run(client) {
    required(client.values, 'id', 'name', 'value');
    const { name } = client.values;
    const value = client.secret(client.values.value, 'value');
    const definition = await readPipeline(client, client.values.id);
    definition.variables = { ...keepHiddenSecrets(definition.variables), [name]: { value, isSecret: client.values.secret === true, allowOverride: client.values['allow-override'] === true } };
    const saved = await client.api({ project: client.project(), path: `_apis/build/definitions/${client.numericId(client.values.id)}`, method: 'PUT', body: definition });
    if (saved.dryRun) return;
    // A secret is never reported back, whatever the server chose to return.
    const variable = describeVariables(saved.body?.variables ?? definition.variables).find((entry) => entry.name === name);
    client.print(client.values.secret === true ? { ...variable, value: null } : variable);
  },
});

export const pipelineVariableDeleteCommand = command({
  name: 'pipeline variable delete',
  description: 'Deletes one variable of a pipeline.',
  options: { id: { ...PIPELINE_ID, required: true }, name: { type: 'string', required: true, help: 'name of the variable' } },
  async run(client) {
    required(client.values, 'id', 'name');
    const { name } = client.values;
    const definition = await readPipeline(client, client.values.id);
    if (!Object.hasOwn(definition.variables ?? {}, name)) throw new AdoError(`pipeline ${client.values.id} has no variable "${name}"`);
    delete definition.variables[name];
    definition.variables = keepHiddenSecrets(definition.variables);
    const result = await client.api({ project: client.project(), path: `_apis/build/definitions/${client.numericId(client.values.id)}`, method: 'PUT', body: definition });
    if (!result.dryRun) client.print({ pipeline: Number(client.values.id), name, deleted: true });
  },
});
