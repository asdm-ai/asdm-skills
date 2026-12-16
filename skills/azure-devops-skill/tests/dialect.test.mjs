// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
import assert from 'node:assert/strict';
import test from 'node:test';
import { API_VERSIONS, POLICY_TYPE_IDS, dialectFor, identityBase } from '../scripts/lib/core/dialect.mjs';

test('identity and connection data live under a host of their own on the cloud', () => {
  assert.equal(identityBase('https://dev.azure.com/fabrikam'), 'https://vssps.dev.azure.com/fabrikam');
  assert.equal(identityBase('https://dev.azure.com/fabrikam/'), 'https://vssps.dev.azure.com/fabrikam');
  assert.equal(identityBase('https://fabrikam.visualstudio.com/'), 'https://fabrikam.vssps.visualstudio.com');
  assert.equal(identityBase('http://DEV.AZURE.COM/fabrikam'), 'http://vssps.dev.azure.com/fabrikam');
});

test('on a server they live under the collection address, whatever the host is', () => {
  assert.equal(identityBase('https://server.example.invalid/DefaultCollection/'), 'https://server.example.invalid/DefaultCollection');
  assert.equal(identityBase('http://127.0.0.1:5000/'), 'http://127.0.0.1:5000');
});

test('the API versions are the default one, the four that need a preview marker, and the delete of a service connection', () => {
  assert.deepEqual(API_VERSIONS, {
    default: '7.1',
    connectionData: '5.1-preview.1',
    policyEvaluations: '7.1-preview.1',
    authorizedResources: '5.1-preview.1',
    testSummary: '7.1-preview',
    serviceEndpointDelete: '5.0',
  });
});

test('the dialect of a target states the identity address and what only the cloud can do', () => {
  const cloud = dialectFor({ name: 'cloud', apiBase: 'https://dev.azure.com/fabrikam/' });
  const server = dialectFor({ name: 'server', apiBase: 'https://server.example.invalid/DefaultCollection' });
  assert.equal(cloud.isCloud, true);
  assert.equal(server.isCloud, false);
  assert.equal(cloud.identityBase, 'https://vssps.dev.azure.com/fabrikam');
  assert.equal(server.identityBase, 'https://server.example.invalid/DefaultCollection');
  assert.equal(cloud.supportsWorkItemDestroy, true);
  assert.equal(server.supportsWorkItemDestroy, false);
  // The credential follows a download to the target and, on the cloud, to the hosts of the service; nowhere else.
  assert.equal(cloud.trustsAddress('https://dev.azure.com/fabrikam/_apis/x', 'https://dev.azure.com/fabrikam/'), true);
  assert.equal(cloud.trustsAddress('https://artprodsea1.artifacts.visualstudio.com/Abc/_apis/artifact/xyz/content?format=zip', 'https://dev.azure.com/fabrikam/'), true);
  assert.equal(cloud.trustsAddress('https://fabrikam.blob.core.windows.net/abc/drop.zip?sig=1', 'https://dev.azure.com/fabrikam/'), false);
  assert.equal(cloud.trustsAddress('https://artifacts.visualstudio.com.example.invalid/x', 'https://dev.azure.com/fabrikam/'), false);
  assert.equal(server.trustsAddress('https://server.example.invalid/tfs/DefaultCollection/_apis/x', 'https://server.example.invalid/DefaultCollection'), true);
  assert.equal(server.trustsAddress('https://artprodsea1.artifacts.visualstudio.com/x', 'https://server.example.invalid/DefaultCollection'), false);
  assert.equal(cloud.version, '7.1');
  assert.equal(cloud.versions.policyEvaluations, '7.1-preview.1');
  assert.deepEqual(POLICY_TYPE_IDS, {
    build: '0609b952-1397-4640-95ec-e00a01b2c241',
    minimumReviewerCount: 'fa4e907d-c982-46e0-93d7-4c4a17cfb7c6',
  });
});
