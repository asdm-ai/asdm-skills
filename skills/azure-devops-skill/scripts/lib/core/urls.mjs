// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Builds the API and web addresses of a target from its base address.
// The base is the organization address on the cloud (https://dev.azure.com/<org>)
// and the collection address on Azure DevOps Server (https://<server>/<collection>).
// The shape of the addresses is the same on both: <base>/<project>/_apis/...
// for what belongs to a project and <base>/_apis/... for the organization or collection.

export function withoutTrailingSlash(text) {
  return String(text).replace(/\/+$/, '');
}

/** The base address of a target: the organization or collection address. */
export function baseUrl(target) {
  return withoutTrailingSlash(target.apiBase);
}

/** A name as one path segment. */
export function encodeSegment(value) {
  return encodeURIComponent(String(value));
}

/** `url` with `params` added; entries that are null, undefined or empty are left out. */
export function addQuery(url, params = {}) {
  const parsed = new URL(url);
  for (const [name, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    parsed.searchParams.set(name, String(value));
  }
  // The APIs name some parameters "$top", "$expand" and the like; keep the dollar sign as it is written.
  const text = parsed.toString();
  const queryAt = text.indexOf('?');
  return queryAt === -1 ? text : `${text.slice(0, queryAt + 1)}${text.slice(queryAt + 1).replaceAll('%24', '$')}`;
}

/** An API address: <base>/[<project>/]<path>?<query>&api-version=<version>. */
export function apiUrl({ base, project, path, version, query }) {
  return addQuery(`${withoutTrailingSlash(base)}${project ? `/${encodeSegment(project)}` : ''}/${withoutLeadingSlash(path)}`, {
    ...query,
    'api-version': version,
  });
}

/** A web page address below a project: <base>/<project>/<path>. */
export function webUrl(target, project, path) {
  return `${withoutTrailingSlash(target.apiBase)}/${encodeSegment(project)}/${withoutLeadingSlash(path)}`;
}

function withoutLeadingSlash(path) {
  return String(path).replace(/^\/+/, '');
}

/** The pull request page. */
export function pullRequestWebUrl(target, project, repository, pullRequestId) {
  return webUrl(target, project, `_git/${encodeSegment(repository)}/pullrequest/${encodeURIComponent(String(pullRequestId))}`);
}

/** The results page of a run. */
export function buildWebUrl(target, project, buildId) {
  return `${webUrl(target, project, '_build/results')}?buildId=${encodeURIComponent(String(buildId))}`;
}
