// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The service connection commands: `endpoint list` and `endpoint show`.
import { command, required } from '../core/client.mjs';
import { encodeSegment } from '../core/urls.mjs';

/**
 * A service connection as the commands report it. The authorization and the
 * data of a connection hold secrets and are never reported.
 */
export function describeEndpoint(endpoint) {
  return {
    id: endpoint.id,
    name: endpoint.name,
    type: endpoint.type ?? null,
    url: endpoint.url ?? null,
    isReady: endpoint.isReady ?? null,
    isShared: endpoint.isShared ?? false,
    project: (endpoint.serviceEndpointProjectReferences ?? []).map((reference) => reference.projectReference?.name).filter(Boolean),
    createdBy: endpoint.createdBy?.displayName ?? null,
  };
}

export const endpointListCommand = command({
  name: 'endpoint list',
  description: 'Lists the service connections of the project; --type keeps one type.',
  options: { type: { type: 'string', help: 'type of the connections, for example git or azurerm' } },
  async run(client) {
    const result = await client.api({ project: client.project(), path: '_apis/serviceendpoint/endpoints', query: { type: client.values.type } });
    client.print((result.body?.value ?? []).map(describeEndpoint));
  },
});

export const endpointShowCommand = command({
  name: 'endpoint show',
  description: 'Shows one service connection.',
  options: { id: { type: 'string', required: true, help: 'ID of the service connection' } },
  async run(client) {
    required(client.values, 'id');
    const result = await client.api({ project: client.project(), path: `_apis/serviceendpoint/endpoints/${encodeSegment(client.values.id)}` });
    client.print(describeEndpoint(result.body));
  },
});
