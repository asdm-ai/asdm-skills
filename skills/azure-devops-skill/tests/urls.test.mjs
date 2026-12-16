// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { addQuery, apiUrl, baseUrl, buildWebUrl, pullRequestWebUrl } from '../scripts/lib/core/urls.mjs';

test('a project-level API address carries the project, the query and the version', () => {
  assert.equal(
    apiUrl({ base: 'https://dev.azure.com/fabrikam/', project: 'My Project', path: '/_apis/git/repositories', version: '7.1', query: { top: 5, skip: undefined, name: '' } }),
    'https://dev.azure.com/fabrikam/My%20Project/_apis/git/repositories?top=5&api-version=7.1',
  );
});

test('an organization or collection level API address has no project segment', () => {
  assert.equal(
    apiUrl({ base: 'https://server.example.invalid/Collection/', path: '_apis/distributedtask/pools', version: '7.1' }),
    'https://server.example.invalid/Collection/_apis/distributedtask/pools?api-version=7.1',
  );
  assert.equal(baseUrl({ apiBase: 'https://dev.azure.com/fabrikam//' }), 'https://dev.azure.com/fabrikam');
});

test('the web addresses of a pull request and of a run', () => {
  const target = { apiBase: 'https://dev.azure.com/fabrikam' };
  assert.equal(pullRequestWebUrl(target, 'My Project', 'My Repo', 12), 'https://dev.azure.com/fabrikam/My%20Project/_git/My%20Repo/pullrequest/12');
  assert.equal(buildWebUrl(target, 'Fabrikam', 99), 'https://dev.azure.com/fabrikam/Fabrikam/_build/results?buildId=99');
});

test('addQuery leaves out empty parameters and replaces a repeated name', () => {
  assert.equal(addQuery('https://a.invalid/x?y=1', { a: 2, b: null, c: undefined, d: '', y: 9 }), 'https://a.invalid/x?y=9&a=2');
});
