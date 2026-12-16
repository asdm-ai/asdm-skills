// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The pipeline definition commands: `pipeline list`, `pipeline show`, `pipeline variable list` and `pipeline resource list`.
import { AdoError, invalidArguments } from '../core/errors.mjs';
import { command, required } from '../core/client.mjs';
import { encodeSegment } from '../core/urls.mjs';

const PIPELINE_ID = { type: 'string', help: 'ID of the pipeline definition' };

/** A pipeline definition as the commands report it; the YAML path is known after reading the definition itself. */
export function describePipeline(definition) {
  return {
    id: definition.id,
    name: definition.name,
    yamlPath: definition.process?.yamlFilename ?? null,
    queueName: definition.queueName ?? null,
    folder: definition.path ?? null,
    revision: definition.revision ?? null,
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
    const definitions = await client.list({ project, path: '_apis/build/definitions' });
    let repository;
    if (repo !== undefined) {
      repository = (await client.api({ project, path: `_apis/git/repositories/${encodeSegment(repo)}` })).body;
    }
    client.print(definitions
      .filter((definition) => repository === undefined
        || definition.repository?.id === repository.id
        || String(definition.repository?.name ?? '').toLowerCase() === String(repository.name).toLowerCase())
      .map((definition) => ({ ...describePipeline(definition), yamlPath: undefined })));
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

export const pipelineResourceListCommand = command({
  name: 'pipeline resource list',
  description: 'Lists the resources a pipeline is authorized to use, such as the agent queues.',
  options: { id: { ...PIPELINE_ID, required: true } },
  async run(client) {
    required(client.values, 'id');
    const id = client.numericId(client.values.id);
    const resources = await client.list({
      project: client.project(),
      path: '_apis/build/authorizedresources',
      version: client.dialect.versions.authorizedResources,
      query: { type: 'definition', id },
    });
    client.print(resources.map((resource) => ({ id: resource.id, name: resource.name ?? null, type: resource.type ?? null, authorized: resource.authorized === true })));
  },
});
