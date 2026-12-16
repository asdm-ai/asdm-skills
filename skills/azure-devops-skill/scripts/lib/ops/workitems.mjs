// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The work item commands: `workitem types`, `workitem show` and `boards query`.
import { readFileSync } from 'node:fs';
import { command, required } from '../core/client.mjs';
import { invalidArguments } from '../core/errors.mjs';

/** A field value as the commands report it: an identity becomes its display name. */
function plain(value) {
  if (value !== null && typeof value === 'object' && typeof value.displayName === 'string') return value.displayName;
  return value ?? null;
}

/** A work item as the commands report it, with every field below `fields`. */
export function describeWorkItem(workItem) {
  const fields = workItem.fields ?? {};
  return {
    id: workItem.id,
    rev: workItem.rev ?? null,
    type: plain(fields['System.WorkItemType']),
    title: plain(fields['System.Title']),
    state: plain(fields['System.State']),
    assignedTo: plain(fields['System.AssignedTo']),
    fields: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, plain(value)])),
  };
}

/** The types of work item the project offers, whatever language their names are in. */
export async function workItemTypes(client) {
  const result = await client.api({ project: client.project(), path: '_apis/wit/workitemtypes' });
  return result.body?.value ?? [];
}

export const workitemTypesCommand = command({
  name: 'workitem types',
  description: 'Lists the work item types of the project.',
  async run(client) {
    client.print((await workItemTypes(client)).map((type) => ({
      name: type.name,
      referenceName: type.referenceName ?? null,
      description: type.description ?? '',
      disabled: type.disabled === true,
    })));
  },
});

export const workitemShowCommand = command({
  name: 'workitem show',
  description: 'Shows one work item with all its fields.',
  options: { id: { type: 'string', required: true, help: 'ID of the work item' } },
  async run(client) {
    required(client.values, 'id');
    const result = await client.api({ path: `_apis/wit/workitems/${client.numericId(client.values.id)}`, query: { $expand: 'all' } });
    client.print(describeWorkItem(result.body));
  },
});

export const boardsQueryCommand = command({
  name: 'boards query',
  description: 'Runs a work item query (WIQL) and lists the work items it returns.',
  options: {
    wiql: { type: 'string', help: 'the query text' },
    'query-file': { type: 'string', help: 'file with the query text' },
    top: { type: 'string', help: 'number of work items to return' },
  },
  async run(client) {
    const { wiql } = client.values;
    const file = client.values['query-file'];
    if ((wiql === undefined) === (file === undefined)) throw invalidArguments('pass either --wiql or --query-file');
    const result = await client.api({
      project: client.project(),
      path: '_apis/wit/wiql',
      method: 'POST',
      query: { $top: client.count(client.values.top, 'top') },
      body: { query: wiql ?? readFileSync(file, 'utf8') },
    });
    client.print((result.body?.workItems ?? []).map((item) => ({ id: item.id, url: item.url ?? null })));
  },
});
