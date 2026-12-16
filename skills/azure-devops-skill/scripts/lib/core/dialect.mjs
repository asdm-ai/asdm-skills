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

/**
 * The body that completes a pull request. It carries only the status and the
 * commit to merge — sending the whole pull request back, or the target commit,
 * is refused — plus the completion options when they are asked for. The
 * completion is asynchronous: read the pull request again to see it finish.
 */
export function completePullRequest(pullRequest, { deleteSourceBranch = false } = {}) {
  const source = pullRequest.lastMergeSourceCommit ?? {};
  return {
    status: 'completed',
    lastMergeSourceCommit: { refName: source.refName, commitId: source.commitId },
    ...(deleteSourceBranch ? { completionOptions: { deleteSourceBranch: true } } : {}),
  };
}

/** The rules of the target `target` (the resolved target of the environment layer). */
export function dialectFor(target) {
  const cloud = target.name === 'cloud';
  return Object.freeze({
    isCloud: cloud,
    version: API_VERSIONS.default,
    versions: API_VERSIONS,
    /** The API version of policy evaluations and of the resources a pipeline is authorized to use. */
    evaluationVersion: API_VERSIONS.policyEvaluations,
    authorizationVersion: API_VERSIONS.authorizedResources,
    identityBase: identityBase(target.apiBase),
    /** Only the cloud can destroy a work item for good. */
    supportsWorkItemDestroy: cloud,
    /**
     * Whether an address may receive the credential: the target itself, and on the
     * cloud the other hosts of the service (artifacts are kept below *.visualstudio.com).
     * A download redirected to any other host, such as a store with a signed address, goes without it.
     */
    trustsAddress(address, apiBase) {
      const host = new URL(address).hostname.toLowerCase();
      return host === new URL(apiBase).hostname.toLowerCase() || (cloud && /\.visualstudio\.com$/i.test(host));
    },
    /** A server runs a new pipeline only after it was authorized for its agent queue; `pipeline create` authorizes it on both targets. */
    authorizeBeforeFirstRun: !cloud,
    /**
     * The work item type that goes by `name`, from the types of the project. It is
     * matched by its display name, by its reference name or by the last part of
     * that reference name: on a server the names are localized, and "Task" must
     * find "任务" there as it finds "Task" on the cloud.
     */
    workItemType(types, name) {
      const wanted = String(name).toLowerCase();
      return types.find((type) => [type.name, type.referenceName, String(type.referenceName ?? '').split('.').pop()]
        .some((text) => String(text ?? '').toLowerCase() === wanted));
    },
    /** The body that completes a pull request (see `completePullRequest`). */
    completePullRequest,
  });
}
