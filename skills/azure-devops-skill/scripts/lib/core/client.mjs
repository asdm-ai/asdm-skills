// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Plumbing shared by every command: argument parsing, help, the banner with the
// target, project and identity, requests with dry-run and verbose logging, output.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseCliArgs, resolveSecret } from '../cli/args.mjs';
import { formatJson, formatOutput } from '../cli/output.mjs';
import { dialectFor } from './dialect.mjs';
import { AdoError, EXIT_CODES, invalidArguments } from './errors.mjs';
import { listAll, send } from './http.mjs';
import { redact } from './redact.mjs';
import { apiUrl, baseUrl } from './urls.mjs';

const READ_METHODS = new Set(['GET', 'HEAD']);

/**
 * Turns `run` into a command handler. The handler receives (argv, io, context)
 * from the dispatcher, parses the command options and hands `run` a client.
 */
export function command({ name, description, options = {}, positionals = [], banner = true, run }) {
  return async (argv, io, context) => {
    const { values, positionals: args } = parseCliArgs(argv, { options, positionals: positionals.length });
    if (values.help) {
      io.stdout.write(helpText({ name, description, options, positionals }));
      return EXIT_CODES.ok;
    }
    const client = createClient({ target: context.target, values, io, dialect: context.dialect });
    if (banner) await client.showBanner();
    return (await run(client, args)) ?? EXIT_CODES.ok;
  };
}

function helpText({ name, description, options, positionals }) {
  const rows = Object.entries(options)
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([key, spec]) => {
      const value = spec.type === 'boolean' || spec.type === undefined ? '' : ` <${spec.multiple ? 'text...' : 'text'}>`;
      const required = spec.required ? ' (required)' : '';
      const help = spec.help ? `: ${spec.help}` : '';
      return `  --${key}${value}${required}${help}`;
    });
  return [
    `asdm-ado ${name}${positionals.map((placeholder) => ` <${placeholder}>`).join('')}`,
    description,
    ...(rows.length > 0 ? ['', 'Options:', ...rows] : []),
    '',
    'Common options: --target cloud|server  --project NAME  --output json|tsv|table  --query JMESPATH  --verbose  --dry-run  --env-file PATH',
    '',
  ].join('\n');
}

/** Requires the option `name` of `values`; `values` is the parsed options. */
export function required(values, ...names) {
  for (const name of names) {
    if (values[name] === undefined) {
      throw invalidArguments(`--${name} is required`, 'Run the command with --help to see its options.');
    }
  }
}

/**
 * A client bound to one command invocation. It knows the target, the options
 * and where to write, and offers the request helpers the commands use.
 */
export function createClient({ target, values, io, dialect = dialectFor(target) }) {
  const dryRun = values['dry-run'] === true;
  const verbose = values.verbose === true || target.settings.verbose === true;
  // Secrets of this invocation: the credential and every value read behind @env:.
  // They are masked in what a dry run prints.
  const secrets = new Set([target.pat].filter(Boolean));
  let pendingIdentity;

  /** Like resolveSecret, and remembers a value that came from the environment. */
  const secret = (value, name) => {
    const resolved = resolveSecret(value, name);
    if (String(value).startsWith('@env:') && resolved) secrets.add(resolved);
    return resolved;
  };

  async function request({ method = 'GET', url, body, headers, auth = true, all = false }) {
    if (dryRun && !READ_METHODS.has(method)) {
      // A secret may appear escaped in the JSON; mask both of its forms.
      const masked = [...secrets].flatMap((value) => [value, JSON.stringify(value).slice(1, -1)]);
      io.stdout.write(redact(formatJson({ method, url, body: body ?? null }), masked));
      return { status: 200, headers: {}, body: undefined, list: [], text: '', buffer: Buffer.alloc(0), dryRun: true };
    }
    const started = Date.now();
    const settings = { method, url, body, headers, auth };
    let result;
    if (all) {
      const list = await listAll(target, settings);
      result = { status: 200, headers: {}, list, body: list, text: '', buffer: Buffer.alloc(0) };
    } else {
      result = { ...(await send(target, settings)), list: undefined };
    }
    if (verbose) io.stderr.write(`asdm-ado: ${method} ${url} -> ${result.status} (${Date.now() - started} ms)\n`);
    return result;
  }

  async function fetchIdentity() {
    const result = await request({ url: apiUrl({ base: dialect.identityBase, path: '_apis/connectionData', version: dialect.versions.connectionData }) });
    const user = result.body?.authenticatedUser ?? {};
    return { id: user.id ?? null, displayName: user.providerDisplayName ?? user.customDisplayName ?? null };
  }

  const client = {
    target,
    dialect,
    values,
    io,
    dryRun,
    base: baseUrl(target),
    request,
    /** The API version to use unless an API needs another one. */
    version: dialect.version,

    /** Sends one request to an API below the project; `query` holds extra query parameters. */
    api({ project, path, version = dialect.version, query, headers, method = 'GET', body }) {
      return request({ method, url: apiUrl({ base: client.base, project, path, version, query }), headers, body });
    },

    /** The same, following the continuation header until the list is complete; resolves with the merged items. */
    list({ project, path, version = dialect.version, query, headers }) {
      return request({ url: apiUrl({ base: client.base, project, path, version, query }), headers, all: true }).then((result) => result.list);
    },

    /** The project in effect (the option, then the default project of the target); an argument error when none is stated. */
    project() {
      const project = target.project;
      if (!project) throw invalidArguments('no project stated', 'Pass --project NAME or set the default project of the target.');
      return project;
    },

    /** Resolves the numeric ID of `--id`, which must be a positive integer. */
    numericId(value, name = '--id') {
      if (!/^\d+$/.test(String(value ?? ''))) throw invalidArguments(`${name} must be a number, not "${value}"`);
      return Number(value);
    },

    /** A positive integer option; `undefined` when the option was not given. */
    count(value, name) {
      if (value === undefined) return undefined;
      if (!/^\d+$/.test(String(value)) || Number(value) === 0) throw invalidArguments(`--${name} must be a positive integer, not "${value}"`);
      return Number(value);
    },

    /** `refs/heads/<branch>` from a branch name; a full reference is kept as it is. */
    refName(branch) {
      return String(branch).startsWith('refs/') ? branch : `refs/heads/${branch}`;
    },

    /** Parses repeatable name=value options into an object; a value of the form @env:NAME comes from the environment. */
    pairs(value, name) {
      const pairs = {};
      for (const entry of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
        const at = entry.indexOf('=');
        if (at <= 0) throw invalidArguments(`--${name} must be name=value, not "${entry}"`);
        pairs[entry.slice(0, at)] = secret(entry.slice(at + 1), name);
      }
      return pairs;
    },

    /** Resolves one option value of the form @env:NAME the same way `pairs` does. */
    secret,

    output() {
      return values.output ?? target.settings.output;
    },

    /** Prints `result` in the chosen format after applying `--query`; nothing is printed when there is no result. */
    print(result) {
      if (result === undefined) return;
      io.stdout.write(formatOutput(result, { output: client.output(), query: values.query }));
    },

    /** The signed-in identity of the target, fetched once per invocation. */
    identity() {
      pendingIdentity ??= fetchIdentity().catch((error) => {
        pendingIdentity = undefined;
        throw error;
      });
      return pendingIdentity;
    },

    /** Reports the target, the project and the signed-in identity before the command runs. */
    async showBanner() {
      const who = await client.identity();
      io.stderr.write(`asdm-ado: target ${target.name}, project ${target.project ?? '(none)'}, user ${who.displayName}\n`);
    },

    /** Finds a user by display name or account; resolves with { id, displayName }. */
    async findIdentity(filter) {
      const result = await client.api({ path: '_apis/identities', query: { searchFilter: 'General', filterValue: filter } });
      const matches = result.body?.value ?? [];
      const wanted = String(filter).toLowerCase();
      const same = (identity) => {
        const mail = identity.properties?.['Mail$a']?.Value?.$value ?? identity.properties?.['Mail$a']?.Value;
        return [identity.providerDisplayName, identity.customDisplayName, mail, identity.properties?.['Account$aAid']?.Value?.$value]
          .some((text) => typeof text === 'string' && text.toLowerCase() === wanted);
      };
      const found = matches.find(same) ?? matches[0];
      if (!found?.id) {
        throw new AdoError(`no identity found for "${filter}"`, { hint: 'Pass the display name or the account of an existing user.' });
      }
      return { id: found.id, displayName: found.providerDisplayName ?? filter };
    },

    /** Writes `content` to `path`, creating its directory; `path` may be relative to the working directory. */
    writeFile(path, content) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    },

    /** Saves `buffer` to the file given with `out`, or prints it when no file was given. */
    save(buffer, out, description) {
      if (out === undefined) {
        io.stdout.write(buffer);
        return;
      }
      client.writeFile(out, buffer);
      client.print({ saved: out, description, bytes: buffer.length });
    },
  };
  return client;
}
