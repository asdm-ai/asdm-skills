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

// ---- write commands ----

/** Work item field changes travel as JSON Patch. */
const PATCH_HEADERS = { 'Content-Type': 'application/json-patch+json' };
const setField = (name, value) => ({ op: 'add', path: `/fields/${name}`, value });

export const workitemCreateCommand = command({
  name: 'workitem create',
  description: 'Creates a work item. The type is matched against the types of the project, whatever their language.',
  options: {
    type: { type: 'string', required: true, help: 'work item type, such as Task or Bug' },
    title: { type: 'string', required: true, help: 'title' },
    field: { type: 'string', multiple: true, help: 'another field as name=value; repeat the option for several' },
  },
  async run(client) {
    required(client.values, 'type', 'title');
    const type = client.dialect.workItemType(await workItemTypes(client), client.values.type);
    if (!type) throw invalidArguments(`the project has no work item type named "${client.values.type}"`);
    const result = await client.api({
      // The type follows the dollar sign directly, below the project: the organization-level address answers 404.
      project: client.project(),
      path: `_apis/wit/workitems/$${encodeURIComponent(type.referenceName ?? type.name)}`,
      method: 'POST',
      headers: PATCH_HEADERS,
      body: [setField('System.Title', client.values.title), ...Object.entries(client.pairs(client.values.field, 'field')).map(([name, value]) => setField(name, value))],
    });
    if (!result.dryRun) client.print(describeWorkItem(result.body));
  },
});

export const workitemUpdateCommand = command({
  name: 'workitem update',
  description: 'Changes the title or other fields of a work item.',
  options: {
    id: { type: 'string', required: true, help: 'ID of the work item' },
    title: { type: 'string', help: 'new title' },
    field: { type: 'string', multiple: true, help: 'a field as name=value; repeat the option for several' },
  },
  async run(client) {
    required(client.values, 'id');
    const { title } = client.values;
    const fields = client.pairs(client.values.field, 'field');
    if (title === undefined && Object.keys(fields).length === 0) throw invalidArguments('nothing to update', 'Pass --title or --field.');
    const result = await client.api({
      path: `_apis/wit/workitems/${client.numericId(client.values.id)}`,
      method: 'PATCH',
      headers: PATCH_HEADERS,
      body: [...(title === undefined ? [] : [setField('System.Title', title)]), ...Object.entries(fields).map(([name, value]) => setField(name, value))],
    });
    if (!result.dryRun) client.print(describeWorkItem(result.body));
  },
});

export const workitemDeleteCommand = command({
  name: 'workitem delete',
  description: 'Deletes a work item; it goes to the recycle bin. --destroy removes it for good and is available on the cloud only.',
  options: {
    id: { type: 'string', required: true, help: 'ID of the work item' },
    destroy: { type: 'boolean', help: 'remove it for good instead of moving it to the recycle bin' },
  },
  async run(client) {
    required(client.values, 'id');
    const destroy = client.values.destroy === true;
    if (destroy && !client.dialect.supportsWorkItemDestroy) {
      throw invalidArguments('destroying a work item is not available on this server', 'Delete it without --destroy; it goes to the recycle bin.');
    }
    const result = await client.api({ path: `_apis/wit/workitems/${client.numericId(client.values.id)}`, query: { destroy: destroy ? 'true' : undefined }, method: 'DELETE' });
    if (!result.dryRun) client.print({ id: Number(client.values.id), deleted: true, destroyed: destroy });
  },
});
