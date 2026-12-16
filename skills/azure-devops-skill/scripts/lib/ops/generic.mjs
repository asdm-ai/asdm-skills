// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// `rest`, `project list` and `project show`.
import { readFileSync } from 'node:fs';
import { command } from '../core/client.mjs';
import { invalidArguments } from '../core/errors.mjs';
import { addQuery, encodeSegment } from '../core/urls.mjs';

const METHODS = new Set(['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE']);

function requestBody(text) {
  if (text === undefined) return undefined;
  const content = text.startsWith('@') ? readFileSync(text.slice(1), 'utf8') : text;
  try {
    return JSON.parse(content);
  } catch (error) {
    throw invalidArguments(`--body is not valid JSON: ${error.message}`, 'Pass a JSON object, or @file.json.');
  }
}

/** A project as the commands report it. */
export function describeProject(project) {
  return {
    id: project.id,
    name: project.name,
    description: project.description ?? '',
    state: project.state,
    visibility: project.visibility,
    url: project.url,
    lastUpdateTime: project.lastUpdateTime ?? null,
  };
}

export const restCommand = command({
  name: 'rest',
  description: 'Calls any REST API of the target. METHOD is GET, POST, PATCH, PUT or DELETE. PATH starts with a slash and is relative to the organization or collection address; put the project into the path when the API belongs to one.',
  options: {
    body: { type: 'string', help: 'request body as JSON, or @file.json' },
    'api-version': { type: 'string', help: 'used when PATH has no api-version; default 7.1' },
  },
  positionals: ['METHOD', 'PATH'],
  async run(client, [method, path]) {
    const verb = String(method).toUpperCase();
    if (!METHODS.has(verb)) throw invalidArguments(`unknown method "${method}"`, 'Use GET, POST, PATCH, PUT or DELETE.');
    if (!String(path).startsWith('/')) throw invalidArguments('PATH must start with a slash', 'For example /_apis/projects or /<project>/_apis/git/repositories.');
    let stated;
    try {
      stated = new URL(`http://ado.invalid${path}`).searchParams.has('api-version');
    } catch {
      throw invalidArguments(`PATH "${path}" is not a valid address`);
    }
    const url = stated ? `${client.base}${path}` : addQuery(`${client.base}${path}`, { 'api-version': client.values['api-version'] ?? client.version });
    const result = await client.request({ method: verb, url, body: requestBody(client.values.body) });
    client.print(result.body);
  },
});

export const projectListCommand = command({
  name: 'project list',
  description: 'Lists the projects of the organization or collection.',
  async run(client) {
    client.print((await client.list({ path: '_apis/projects' })).map(describeProject));
  },
});

export const projectShowCommand = command({
  name: 'project show',
  description: 'Shows one project by its ID or its name.',
  options: {
    id: { type: 'string', help: 'ID of the project' },
    name: { type: 'string', help: 'name of the project' },
  },
  async run(client) {
    const { id, name } = client.values;
    if ((id === undefined) === (name === undefined)) throw invalidArguments('pass either --id or --name');
    const result = await client.api({ path: `_apis/projects/${encodeSegment(id ?? name)}` });
    client.print(describeProject(result.body));
  },
});
