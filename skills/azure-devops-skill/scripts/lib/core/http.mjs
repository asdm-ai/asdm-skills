// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The request layer: authentication, timeouts, retries for read requests,
// pagination, and error messages that never contain a credential.
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { AdoError, EXIT_CODES, HttpError, OutcomeUnknownError } from './errors.mjs';
import { agentFor, forwardOptions, proxySecrets } from './proxy.mjs';
import { redact } from './redact.mjs';
import { skillName, skillVersion } from './skill-meta.mjs';

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const RETRYABLE_NETWORK_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EPIPE', 'ECONNABORTED', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);
const CONTINUATION_HEADER = 'x-ms-continuationtoken';
const DEFAULT_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 10000;

/** Identifies the skill in every request. */
const USER_AGENT = `${skillName()}/${skillVersion()}`;

/** The header that authenticates a request with a personal access token. */
export function authorizationHeader(pat) {
  return `Basic ${Buffer.from(`:${pat}`).toString('base64')}`;
}

function secretsOf(target) {
  return [target.pat, ...proxySecrets(target)].filter(Boolean);
}

function backoffMs(attempt, retryDelayMs) {
  return Math.min(MAX_RETRY_DELAY_MS, retryDelayMs * 2 ** attempt);
}

function retryDelayMsFor(response, attempt, retryDelayMs) {
  const retryAfter = Number(response.headers['retry-after']);
  if (Number.isFinite(retryAfter) && retryAfter >= 0) {
    return Math.min(MAX_RETRY_DELAY_MS, retryAfter * 1000);
  }
  return backoffMs(attempt, retryDelayMs);
}

function stripHtml(text) {
  return text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Extracts the human-readable message from an error response of either product. */
export function errorMessage(status, body) {
  if (body && typeof body === 'object' && typeof body.message === 'string') {
    const validations = body.customProperties?.ValidationResults;
    const details = Array.isArray(validations)
      ? validations.filter((item) => item && item.result === 'error' && item.message).map((item) => item.message)
      : [];
    const typeName = typeof body.typeName === 'string' && body.typeName ? ` (${body.typeName.split('.').pop()})` : '';
    return [`HTTP ${status}: ${body.message}${typeName}`, ...details.map((detail) => `  - ${detail}`)].join('\n');
  }
  if (body && typeof body === 'object') {
    // A rejected request arrives as { count, value: { Message } }; any other object is shown as it came.
    const inner = body.value?.Message ?? body.value?.message;
    if (typeof inner === 'string') return `HTTP ${status}: ${inner}`;
    const json = JSON.stringify(body);
    return `HTTP ${status}${json ? `: ${json.slice(0, 200)}` : ''}`;
  }
  const text = String(body ?? '').trim();
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(text);
  if (title) return `HTTP ${status}: ${title[1].trim()}`;
  return `HTTP ${status}${text ? `: ${stripHtml(text).slice(0, 200)}` : ''}`;
}

function toHttpError(response, method) {
  const message = redact(errorMessage(response.status, response.body), secretsOf(response.target));
  return new HttpError(message, { status: response.status, details: { method } });
}

function parseBody(buffer, contentType) {
  const text = buffer.toString('utf8');
  if (/json/i.test(contentType ?? '') || /^[[{]/.test(text.trim())) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

function sendOnce(target, { method, url, body, headers, timeoutMs, auth = true }) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const forward = target.proxy ? forwardOptions(target, url) : undefined;
    const agent = forward ? undefined : agentFor(target, url);
    const options = {
      method,
      hostname: forward ? forward.host : parsed.hostname,
      port: forward ? forward.port : (parsed.port || (parsed.protocol === 'https:' ? 443 : 80)),
      path: forward ? forward.path : `${parsed.pathname}${parsed.search}`,
      protocol: parsed.protocol,
      headers: {
        'User-Agent': USER_AGENT,
        ...(auth ? { Authorization: authorizationHeader(target.pat) } : {}),
        Accept: 'application/json',
        ...headers,
        ...(forward ? forward.headers : {}),
      },
      agent,
    };
    if (body !== undefined && body !== null && !Buffer.isBuffer(body) && typeof body !== 'string') {
      options.headers['Content-Type'] ??= 'application/json';
    }
    const transport = parsed.protocol === 'https:' ? httpsRequest : httpRequest;
    const request = transport(options);
    const state = { sent: false };
    request.on('finish', () => {
      state.sent = true;
    });
    request.setTimeout(timeoutMs, () => {
      request.destroy(Object.assign(new Error(`the request timed out after ${Math.round(timeoutMs / 1000)} seconds`), { code: 'ETIMEDOUT' }));
    });
    request.on('error', (error) => {
      error.sent = state.sent;
      reject(error);
    });
    request.on('response', (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const buffer = Buffer.concat(chunks);
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: parseBody(buffer, response.headers['content-type']),
          text: buffer.toString('utf8'),
          buffer,
          target,
        });
      });
      response.on('error', (error) => {
        error.sent = true;
        reject(error);
      });
    });
    if (body !== undefined && body !== null) {
      request.write(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
    }
    request.end();
  });
}

function describeNetworkError(error, target, method) {
  const code = error.cause?.code ?? error.code ?? 'UNKNOWN';
  const what = `${method} ${redact(String(error.message), secretsOf(target))}`;
  if (error.sent && method !== 'GET' && method !== 'HEAD') {
    return new OutcomeUnknownError(`the request did not complete (${what}); the server may or may not have applied it`, { cause: error });
  }
  return new AdoError(`the request failed (${what})`, { code: EXIT_CODES.operationFailed });
}

/**
 * Sends one request and resolves with { status, headers, body } when the server
 * answered with a success status. Read requests (GET, HEAD) are retried on
 * network failures and on 429/5xx; other methods are never sent twice.
 * `auth: false` sends the request without the credential — for addresses
 * outside the target, such as the download address of an artifact.
 */
export async function send(target, {
  method = 'GET',
  url,
  body,
  headers = {},
  auth = true,
  timeoutMs = target.settings.requestTimeoutSeconds * 1000,
  maxRetries = target.settings.maxRetries,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  sleep = delay,
} = {}) {
  const idempotent = method === 'GET' || method === 'HEAD';
  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      response = await sendOnce(target, { method, url, body, headers, timeoutMs, auth });
    } catch (error) {
      const code = error.code ?? 'UNKNOWN';
      const retry = idempotent && attempt < maxRetries && RETRYABLE_NETWORK_CODES.has(code);
      if (!retry) throw describeNetworkError(error, target, method);
      await sleep(backoffMs(attempt, retryDelayMs));
      continue;
    }
    if (RETRYABLE_STATUS.has(response.status) && idempotent && attempt < maxRetries) {
      await sleep(retryDelayMsFor(response, attempt, retryDelayMs));
      continue;
    }
    if (response.status >= 400) throw toHttpError(response, method);
    return response;
  }
}

/**
 * Sends GET requests and follows the continuation-token header of list
 * responses until the server has no more pages; resolves with the merged `value` arrays.
 * A `$top` in the address is the number of items wanted in all, not the size of
 * one page: the pages stop — and the result is cut — once that many are collected.
 */
export async function listAll(target, { url, headers = {}, ...rest } = {}) {
  const values = [];
  const top = Number(new URL(url).searchParams.get('$top')) || undefined;
  let pageUrl = url;
  for (;;) {
    const response = await send(target, { url: pageUrl, headers, ...rest });
    if (Array.isArray(response.body)) {
      values.push(...response.body);
    } else if (response.body && typeof response.body === 'object' && Array.isArray(response.body.value)) {
      values.push(...response.body.value);
    }
    if (top !== undefined && values.length >= top) return values.slice(0, top);
    const token = response.headers[CONTINUATION_HEADER];
    if (!token) return values;
    const next = new URL(pageUrl);
    next.searchParams.set('continuationToken', token);
    pageUrl = next.toString();
  }
}
