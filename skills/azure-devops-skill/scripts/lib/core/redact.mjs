// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Removes credentials from text before it is logged or reported.
const REDACTED = '[redacted]';

/**
 * Replaces every occurrence of the given secrets by "[redacted]" and masks
 * credentials that follow well-known patterns: credentials in URLs and the
 * values of Authorization, Proxy-Authorization and X-TFS-FedAuthRedirect headers.
 */
export function redact(text, secrets = []) {
  let result = String(text);
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      result = result.split(secret).join(REDACTED);
    }
  }
  result = result.replace(/\b(https?:\/\/)[^/\s:@]+(?::[^/\s@]*)?@/gi, (_match, scheme) => `${scheme}${REDACTED}@`);
  return result.replace(
    /(\b(?:Proxy-)?Authorization|\bX-TFS-FedAuthRedirect)(\s*[:=]\s*)[^\r\n]+/gi,
    (_match, name, separator) => `${name}${separator}${REDACTED}`,
  );
}
