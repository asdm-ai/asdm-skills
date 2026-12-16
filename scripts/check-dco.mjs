// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Checks that every commit carries a Developer Certificate of Origin sign-off.
//
//   node scripts/check-dco.mjs --range <git revision range>   check the non-merge commits of a range
//   node scripts/check-dco.mjs --file <path|->                check one commit message read from a file or stdin
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const SIGN_OFF = /^Signed-off-by: .* <[^>]+>\s*$/m;

function usage(message) {
  console.error(`check-dco: ${message}`);
  console.error('usage: node scripts/check-dco.mjs (--range <revision range> | --file <path|->)');
  process.exit(2);
}

function fail(message) {
  console.error(`check-dco: ${message}`);
  process.exit(1);
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

const args = process.argv.slice(2);
let range;
let file;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--range' && args[i + 1]) {
    range = args[i + 1];
    i += 1;
  } else if (args[i] === '--file' && args[i + 1]) {
    file = args[i + 1];
    i += 1;
  } else {
    usage(`unknown argument ${args[i]}`);
  }
}

if (file !== undefined) {
  const message = file === '-' ? readFileSync(0, 'utf8') : readFileSync(file, 'utf8');
  if (!SIGN_OFF.test(message)) {
    fail(`the commit message${file === '-' ? '' : ` in ${file}`} has no Signed-off-by line`);
  }
  console.log('check-dco: ok');
  process.exit(0);
}

if (range !== undefined) {
  const commits = git('rev-list', '--no-merges', range).split('\n').filter(Boolean);
  const missing = commits.filter((sha) => !SIGN_OFF.test(git('log', '-1', '--format=%B', sha)));
  for (const sha of missing) {
    const subject = git('log', '-1', '--format=%s', sha).trim();
    console.error(`check-dco: commit ${sha.slice(0, 8)} (${subject}) has no Signed-off-by line`);
  }
  if (missing.length > 0) {
    fail(`${missing.length} of ${commits.length} commits are not signed off; sign them with "git commit -s"`);
  }
  console.log(`check-dco: ok (${commits.length} commits)`);
  process.exit(0);
}

usage('one of --range or --file is required');
