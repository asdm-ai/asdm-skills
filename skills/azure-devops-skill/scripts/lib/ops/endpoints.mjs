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

// ---- write commands ----

export const endpointCreateCommand = command({
  name: 'endpoint create',
  description: 'Creates a service connection in the project. Secret parameters of the form @env:NAME are read from the environment and never appear on the command line.',
  options: {
    name: { type: 'string', required: true, help: 'name of the connection' },
    type: { type: 'string', required: true, help: 'type of the connection, such as azurerm, git or generic' },
    url: { type: 'string', required: true, help: 'address of the service' },
    'auth-scheme': { type: 'string', help: 'authorization scheme, such as OAuth, Token or UsernamePassword' },
    param: { type: 'string', multiple: true, help: 'authorization parameter as name=value; repeat the option for several' },
    'secret-param': { type: 'string', multiple: true, help: 'secret authorization parameter as name=value or name=@env:NAME; repeat the option for several' },
    data: { type: 'string', multiple: true, help: 'data field as name=value; repeat the option for several' },
  },
  async run(client) {
    required(client.values, 'name', 'type', 'url');
    const { name, type, url } = client.values;
    const project = client.project();
    const projectReference = (await client.api({ path: `_apis/projects/${encodeSegment(project)}` })).body;
    const parameters = { ...client.pairs(client.values.param, 'param'), ...client.pairs(client.values['secret-param'], 'secret-param') };
    const scheme = client.values['auth-scheme'];
    // The API refuses an authorization without a single parameter: a connection that needs no
    // authentication gets an inert one, and a connection without any authorization is refused as well.
    if (scheme === 'None' && Object.keys(parameters).length === 0) parameters.authentication = 'none';
    const result = await client.api({
      project,
      path: '_apis/serviceendpoint/endpoints',
      method: 'POST',
      body: {
        name,
        type,
        url,
        ...(scheme === undefined && Object.keys(parameters).length === 0 ? {} : { authorization: { ...(scheme === undefined ? {} : { scheme }), parameters } }),
        data: client.pairs(client.values.data, 'data'),
        serviceEndpointProjectReferences: [{ name, projectReference: { id: projectReference.id, name: project } }],
      },
    });
    if (!result.dryRun) client.print(describeEndpoint(result.body));
  },
});

export const endpointDeleteCommand = command({
  name: 'endpoint delete',
  description: 'Deletes a service connection.',
  options: { id: { type: 'string', required: true, help: 'ID of the service connection' } },
  async run(client) {
    required(client.values, 'id');
    // Both targets refuse the deletion with the default version; 5.0 is the version they accept.
    const result = await client.api({ project: client.project(), path: `_apis/serviceendpoint/endpoints/${encodeSegment(client.values.id)}`, version: client.dialect.versions.serviceEndpointDelete, method: 'DELETE' });
    if (!result.dryRun) client.print({ id: client.values.id, deleted: true });
  },
});
