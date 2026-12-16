// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Tunnels through HTTP proxies (CONNECT) and SOCKS5 proxies without third-party code.
import { Agent as HttpAgent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import { connect as netConnect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

const DEFAULT_PORTS = { 'http:': 80, 'https:': 443, 'socks5:': 1080, 'socks:': 1080 };
const HANDSHAKE_TIMEOUT_MS = 30000;

/** Parses a proxy URL into its protocol, host, port and optional credentials. */
export function parseProxyUrl(proxyUrl) {
  const url = new URL(String(proxyUrl).trim());
  if (!Object.hasOwn(DEFAULT_PORTS, url.protocol)) {
    throw new Error(`unsupported proxy scheme "${url.protocol}"; expected http:, https: or socks5:`);
  }
  return {
    protocol: url.protocol,
    hostname: url.hostname,
    port: Number(url.port) || DEFAULT_PORTS[url.protocol],
    username: decodeURIComponent(url.username) || undefined,
    password: decodeURIComponent(url.password) || undefined,
  };
}

/** True when `host` matches an entry of the comma-separated `noProxy` list (exact name or domain suffix). */
export function shouldBypassProxy(host, noProxy) {
  if (!noProxy) return false;
  const name = String(host).toLowerCase();
  return String(noProxy)
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .some((entry) => entry === '*' || name === entry || (entry.startsWith('.') && name.endsWith(entry)) || (entry.startsWith('*.') && name.endsWith(entry.slice(1))));
}

function proxyAuthorization(username, password) {
  return `Basic ${Buffer.from(`${username ?? ''}:${password ?? ''}`).toString('base64')}`;
}

/**
 * Reads a handshake from a socket. One permanent data listener fills a buffer
 * while `readExactly` and `readUntil` take what they need from it, so no byte
 * is lost between two reads. A read fails when the socket errors, ends or
 * closes underneath it; `fail` rejects the current read. `finish` detaches the
 * listener and hands any unread bytes back to the socket; `destroy` detaches
 * it and closes the socket.
 */
function createHandshakeReader(socket) {
  let buffer = Buffer.alloc(0);
  let pending = null;
  let failure = null;
  const detach = () => {
    socket.off('data', onData);
    socket.off('end', onClosed);
    socket.off('close', onClosed);
    socket.off('error', onFail);
  };
  function onFail(error) {
    failure ??= error;
    if (!pending) return;
    const waiter = pending;
    pending = null;
    waiter.reject(failure);
  }
  const onClosed = () => onFail(new Error('the proxy closed the connection during the handshake'));
  function deliver() {
    if (!pending) return;
    let head;
    if (pending.bytes === undefined) {
      const index = buffer.indexOf(pending.delimiter);
      if (index === -1) return;
      head = buffer.subarray(0, index + pending.delimiter.length).toString('latin1');
      buffer = buffer.subarray(index + pending.delimiter.length);
    } else {
      if (buffer.length < pending.bytes) return;
      head = buffer.subarray(0, pending.bytes);
      buffer = buffer.subarray(pending.bytes);
    }
    const waiter = pending;
    pending = null;
    waiter.resolve(head);
  }
  const onData = (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    deliver();
  };
  socket.on('data', onData);
  socket.on('end', onClosed);
  socket.on('close', onClosed);
  socket.on('error', onFail);
  const read = (request) => new Promise((resolve, reject) => {
    pending = { ...request, resolve, reject };
    if (failure) onFail(failure);
    else deliver();
  });
  return {
    readExactly: (bytes) => read({ bytes }),
    readUntil: (delimiter) => read({ delimiter: Buffer.from(delimiter, 'latin1') }),
    fail: onFail,
    finish: () => {
      detach();
      if (buffer.length > 0 && !socket.readableEnded) socket.unshift(buffer);
      return socket;
    },
    destroy: () => {
      detach();
      socket.destroy();
    },
  };
}

function connectTo(proxy) {
  return new Promise((resolve, reject) => {
    const socket = netConnect({ host: proxy.hostname, port: proxy.port });
    const timer = setTimeout(() => socket.destroy(new Error(`timed out connecting to the proxy ${proxy.hostname}:${proxy.port}`)), HANDSHAKE_TIMEOUT_MS);
    const onError = (error) => {
      clearTimeout(timer);
      reject(error);
    };
    socket.once('error', onError);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.off('error', onError);
      resolve(socket);
    });
  });
}

/** Connects to the proxy, runs `exchange` over the handshake reader and returns the tunnelled socket. */
async function handshake(proxy, exchange) {
  const socket = await connectTo(proxy);
  const reader = createHandshakeReader(socket);
  const timer = setTimeout(() => reader.fail(new Error(`timed out during the handshake with the proxy ${proxy.hostname}:${proxy.port}`)), HANDSHAKE_TIMEOUT_MS);
  try {
    await exchange(socket, reader);
    return reader.finish();
  } catch (error) {
    reader.destroy();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function openHttpTunnel(proxy, target) {
  return handshake(proxy, async (socket, reader) => {
    const headers = [`CONNECT ${target.host}:${target.port} HTTP/1.1`, `Host: ${target.host}:${target.port}`];
    if (proxy.username !== undefined) headers.push(`Proxy-Authorization: ${proxyAuthorization(proxy.username, proxy.password)}`);
    socket.write(`${headers.join('\r\n')}\r\n\r\n`);
    const head = await reader.readUntil('\r\n\r\n');
    const status = Number(/^HTTP\/\S+\s+(\d{3})/.exec(head)?.[1]);
    if (status !== 200) {
      throw new Error(`the proxy ${proxy.hostname}:${proxy.port} refused the tunnel to ${target.host}:${target.port} (HTTP ${status})`);
    }
  });
}

function openSocks5Tunnel(proxy, target) {
  return handshake(proxy, async (socket, reader) => {
    const useCredentials = proxy.username !== undefined;
    socket.write(useCredentials ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]));
    const method = await reader.readExactly(2);
    if (method[0] !== 0x05 || (method[1] !== 0x00 && method[1] !== 0x02)) {
      throw new Error(`the proxy ${proxy.hostname}:${proxy.port} did not accept a SOCKS5 handshake`);
    }
    if (method[1] === 0x02) {
      const user = Buffer.from(proxy.username ?? '');
      const password = Buffer.from(proxy.password ?? '');
      socket.write(Buffer.concat([Buffer.from([0x01, user.length]), user, Buffer.from([password.length]), password]));
      const authentication = await reader.readExactly(2);
      if (authentication[1] !== 0x00) throw new Error(`the proxy ${proxy.hostname}:${proxy.port} rejected the proxy credentials`);
    }
    const host = Buffer.from(target.host);
    socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, host.length]), host, Buffer.from([target.port >> 8, target.port & 0xff])]));
    const reply = await reader.readExactly(4);
    if (reply[1] !== 0x00) throw new Error(`the proxy ${proxy.hostname}:${proxy.port} could not connect to ${target.host}:${target.port} (SOCKS5 code ${reply[1]})`);
    const addressLength = reply[3] === 0x01 ? 4 : reply[3] === 0x04 ? 16 : (await reader.readExactly(1))[0];
    await reader.readExactly(addressLength + 2);
  });
}

/**
 * Opens a connected socket to `target` through `proxy`.
 * `proxy` is the result of parseProxyUrl; `target` is { host, port }.
 */
export async function openTunnel(proxy, target) {
  if (proxy.protocol === 'socks5:' || proxy.protocol === 'socks:') return openSocks5Tunnel(proxy, target);
  return openHttpTunnel(proxy, target);
}

/** An http agent whose connections are tunnelled through the proxy. */
class TunnelHttpAgent extends HttpAgent {
  constructor(proxy, options) {
    super(options);
    this.proxy = proxy;
  }

  createConnection(options, callback) {
    openTunnel(this.proxy, { host: options.host, port: Number(options.port) || 80 })
      .then((socket) => callback(null, socket))
      .catch((error) => callback(error));
  }
}

/** An https agent whose connections are tunnelled through the proxy and then upgraded to TLS. */
class TunnelHttpsAgent extends HttpsAgent {
  constructor(proxy, options) {
    super(options);
    this.proxy = proxy;
  }

  createConnection(options, callback) {
    const host = options.host;
    const port = Number(options.port) || 443;
    openTunnel(this.proxy, { host, port })
      .then((socket) => {
        const tlsSocket = tlsConnect({ socket, servername: options.servername || host, rejectUnauthorized: options.rejectUnauthorized !== false });
        callback(null, tlsSocket);
      })
      .catch((error) => callback(error));
  }
}

/**
 * Returns the agent to use for a request to `url`, or undefined for a direct connection.
 * Plain-http requests through an HTTP proxy are sent as forwarded requests instead
 * (see forwardOptions), so they get no agent.
 */
export function agentFor(target, url) {
  if (!target.proxy) return undefined;
  const { protocol, hostname, port } = new URL(url);
  if (shouldBypassProxy(hostname, target.noProxy)) return undefined;
  const proxy = parseProxyUrl(target.proxy);
  const isTunnelled = protocol === 'https:' || proxy.protocol === 'socks5:' || proxy.protocol === 'socks:';
  if (!isTunnelled) return undefined;
  const options = { keepAlive: false };
  return protocol === 'https:' ? new TunnelHttpsAgent(proxy, options) : new TunnelHttpAgent(proxy, options);
}

/**
 * For a plain-http request through an HTTP proxy: the connection and path to use.
 * The request line carries the absolute URL, as required for forwarded requests.
 */
export function forwardOptions(target, url) {
  const proxy = parseProxyUrl(target.proxy);
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'http:' || (proxy.protocol !== 'http:' && proxy.protocol !== 'https:')) return undefined;
  if (shouldBypassProxy(hostname, target.noProxy)) return undefined;
  const headers = {};
  if (proxy.username !== undefined) headers['Proxy-Authorization'] = proxyAuthorization(proxy.username, proxy.password);
  return { host: proxy.hostname, port: proxy.port, path: url, headers };
}

export function proxySecrets(target) {
  if (!target.proxy) return [];
  const proxy = parseProxyUrl(target.proxy);
  return [proxy.password].filter(Boolean);
}
