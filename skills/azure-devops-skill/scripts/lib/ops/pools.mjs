// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The agent pool commands: `pool list`, `pool show`, `agent list` and `queue list`.
// Agent pools and queues belong to the organization or collection, not to a project.
import { command, required } from '../core/client.mjs';
import { AdoError, invalidArguments } from '../core/errors.mjs';

/** An agent pool as the commands report it. */
export function describePool(pool) {
  return {
    id: pool.id,
    name: pool.name,
    isHosted: pool.isHosted ?? false,
    isInternal: pool.isInternal ?? null,
    size: pool.size ?? 0,
    poolType: pool.poolType ?? null,
  };
}

/** Resolves a pool from `--id`, or from `--name` by looking it up in the pools of the target. */
export async function findPool(client, { id, name }) {
  if (id !== undefined) {
    const result = await client.api({ path: `_apis/distributedtask/pools/${client.numericId(id)}` });
    return result.body;
  }
  if (name === undefined) throw invalidArguments('pass either --id or --name');
  const pools = await client.list({ path: '_apis/distributedtask/pools' });
  const matches = pools.filter((pool) => String(pool.name ?? '').toLowerCase() === name.toLowerCase());
  if (matches.length !== 1) {
    throw new AdoError(`${matches.length} pools are named "${name}"`, { hint: 'Pass --id with the ID of the pool.' });
  }
  return matches[0];
}

export const poolListCommand = command({
  name: 'pool list',
  description: 'Lists the agent pools of the organization or collection.',
  async run(client) {
    client.print((await client.list({ path: '_apis/distributedtask/pools' })).map(describePool));
  },
});

export const poolShowCommand = command({
  name: 'pool show',
  description: 'Shows one agent pool.',
  options: {
    id: { type: 'string', help: 'ID of the pool' },
    name: { type: 'string', help: 'name of the pool' },
  },
  async run(client) {
    const { id, name } = client.values;
    if ((id === undefined) === (name === undefined)) throw invalidArguments('pass either --id or --name');
    client.print(describePool(await findPool(client, client.values)));
  },
});

export const agentListCommand = command({
  name: 'agent list',
  description: 'Lists the agents of an agent pool.',
  options: { pool: { type: 'string', required: true, help: 'name or ID of the pool' } },
  async run(client) {
    required(client.values, 'pool');
    const pool = await findPool(client, /^\d+$/.test(client.values.pool) ? { id: client.values.pool } : { name: client.values.pool });
    const result = await client.api({ path: `_apis/distributedtask/pools/${pool.id}/agents` });
    client.print((result.body?.value ?? []).map((agent) => ({
      id: agent.id,
      name: agent.name ?? null,
      enabled: agent.enabled !== false,
      status: agent.status ?? null,
      os: agent.systemCapabilities?.['Agent.OS'] ?? null,
      version: agent.version ?? null,
    })));
  },
});

export const queueListCommand = command({
  name: 'queue list',
  description: 'Lists the agent queues of the project with the pool each one uses.',
  async run(client) {
    // The queues API needs a project: below the organization or collection alone it answers 400.
    const queues = await client.list({ project: client.project(), path: '_apis/distributedtask/queues' });
    client.print(queues.map((queue) => ({ id: queue.id, name: queue.name ?? null, poolId: queue.pool?.id ?? null, pool: queue.pool?.name ?? null })));
  },
});

// ---- write commands ----

export const poolCreateCommand = command({
  name: 'pool create',
  description: 'Creates an agent pool.',
  options: {
    name: { type: 'string', required: true, help: 'name of the pool' },
    'auto-provision': { type: 'boolean', help: 'let the service grant agent licences as needed' },
    'auto-update': { type: 'boolean', help: 'update the agents of the pool automatically' },
  },
  async run(client) {
    required(client.values, 'name');
    const result = await client.api({
      path: '_apis/distributedtask/pools',
      method: 'POST',
      body: { name: client.values.name, autoProvision: client.values['auto-provision'] === true, autoUpdate: client.values['auto-update'] === true },
    });
    if (!result.dryRun) client.print(describePool(result.body));
  },
});

export const poolDeleteCommand = command({
  name: 'pool delete',
  description: 'Deletes an agent pool.',
  options: {
    id: { type: 'string', help: 'ID of the pool' },
    name: { type: 'string', help: 'name of the pool' },
  },
  async run(client) {
    const { id, name } = client.values;
    if ((id === undefined) === (name === undefined)) throw invalidArguments('pass either --id or --name');
    const pool = await findPool(client, client.values);
    const result = await client.api({ path: `_apis/distributedtask/pools/${pool.id}`, method: 'DELETE' });
    if (!result.dryRun) client.print({ id: pool.id, name: pool.name, deleted: true });
  },
});
