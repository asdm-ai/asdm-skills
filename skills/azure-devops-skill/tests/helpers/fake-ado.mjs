// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// A scripted Azure DevOps for tests. It answers the connection data of the
// signed-in identity and whatever routes a test registers.
export const USER = { id: 'user-0001', providerDisplayName: 'Ada Lovelace', customDisplayName: null };
export const CONNECTION_DATA = { authenticatedUser: { ...USER, descriptor: 'aad.user.0001' }, instanceId: 'instance-0001', deploymentType: 'Hosted' };

/**
 * Builds the handler of a mock server. `routes` is a list of
 * [method, RegExp over the request URL, reply]; a registered route wins over
 * the built-in answer. A reply that is a function receives the request and
 * returns a response { status?, headers?, body }; any other value is the body.
 */
export function fakeAdo(routes = []) {
  return (received) => {
    for (const [method, pattern, reply] of routes) {
      if (received.method !== method || !pattern.test(received.url)) continue;
      if (typeof reply === 'function') {
        const { status, headers, body } = reply(received);
        return { status, headers: { 'Content-Type': 'application/json', ...headers }, body };
      }
      return { body: reply };
    }
    if (received.method === 'GET' && /^\/_apis\/connectionData\?/.test(received.url)) return { body: CONNECTION_DATA };
    return { status: 404, body: { message: `no route for ${received.method} ${received.url}` } };
  };
}

/** Parses the query of a recorded request URL. */
export function queryOf(url) {
  return Object.fromEntries(new URL(url, 'http://ado.invalid').searchParams);
}
