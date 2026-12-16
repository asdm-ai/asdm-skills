// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Scans the working tree for secrets. Tracked files and untracked files that git does not ignore
// are checked; binary files and the bundled third-party libraries are skipped.
//
//   node scripts/check-no-secrets.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const RULES = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['npm authentication token', /_authToken\s*=\s*\S+/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,255}\b/],
  ['GitHub fine-grained token', /\bgithub_pat_[A-Za-z0-9_]{22,}\b/],
  ['npm access token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['API secret key', /\bsk-[A-Za-z0-9]{32,}\b/],
  ['JSON web token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ['Azure DevOps personal access token', /\b[a-z2-7]{52}\b/],
];

const SKIPPED_PATH_PART = 'scripts/lib/vendor/';
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const root = process.cwd();
const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const files = listed.split('\0').filter(Boolean);

const findings = [];
let scanned = 0;
for (const relativePath of files) {
  if (relativePath.includes(SKIPPED_PATH_PART)) continue;
  const path = join(root, relativePath);
  let stat;
  try {
    stat = statSync(path);
  } catch {
    continue;
  }
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) continue;
  const content = readFileSync(path);
  if (content.subarray(0, 8000).includes(0)) continue;
  scanned += 1;
  content.toString('utf8').split('\n').forEach((line, index) => {
    for (const [name, pattern] of RULES) {
      if (pattern.test(line)) findings.push(`${relativePath}:${index + 1}: looks like a ${name}`);
    }
  });
}

if (findings.length > 0) {
  for (const finding of findings) console.error(`check-no-secrets: ${finding}`);
  console.error(`check-no-secrets: ${findings.length} finding(s) in ${scanned} files; remove the secret and rotate the credential if it was real`);
  process.exit(1);
}
console.log(`check-no-secrets: ok (${scanned} files scanned)`);
