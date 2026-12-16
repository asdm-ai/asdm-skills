// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The rules that differ between Azure DevOps Services (the cloud) and Azure DevOps
// Server, kept in one place so that no command has to ask which one it talks to.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { skillDir } from './skill-meta.mjs';

const config = JSON.parse(readFileSync(join(skillDir, 'config.json'), 'utf8'));

/** The default API version and the APIs that need another one. */
export const API_VERSIONS = Object.freeze({ ...config.apiVersion });

/** The IDs of the policy types the commands create by name. */
export const POLICY_TYPE_IDS = Object.freeze({ ...config.policyTypes });

/**
 * The address that answers identity and connection data for an API base.
 * On the cloud these APIs live under a host of their own: dev.azure.com
 * answers from vssps.dev.azure.com, and the older <organization>.visualstudio.com
 * from <organization>.vssps.visualstudio.com. Azure DevOps Server serves them
 * under the collection address, so any other host is left as it is.
 */
export function identityBase(apiBase) {
  const url = new URL(String(apiBase).trim());
  let { hostname } = url;
  if (hostname.toLowerCase() === 'dev.azure.com') {
    hostname = 'vssps.dev.azure.com';
  } else if (/\.visualstudio\.com$/i.test(hostname)) {
    hostname = hostname.replace(/\.visualstudio\.com$/i, '.vssps.visualstudio.com');
  }
  return `${url.protocol}//${hostname}${url.port ? `:${url.port}` : ''}${url.pathname.replace(/\/+$/, '')}`;
}

/** The rules of the target `target` (the resolved target of the environment layer). */
export function dialectFor(target) {
  const cloud = target.name === 'cloud';
  return Object.freeze({
    isCloud: cloud,
    version: API_VERSIONS.default,
    versions: API_VERSIONS,
    identityBase: identityBase(target.apiBase),
    /** Only the cloud can destroy a work item for good. */
    supportsWorkItemDestroy: cloud,
  });
}
