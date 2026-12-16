// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// Reads and extracts zip archives without third-party code, as Node.js has no
// built-in reader for the zip container. Artifacts of a run are zip archives.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const END_OF_DIRECTORY = 0x06054b50;
const CENTRAL_HEADER = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const STORED = 0x00;
const DEFLATED = 0x08;

function findEndOfDirectory(buffer) {
  const last = buffer.length - 22;
  for (let offset = last; offset >= Math.max(0, last - 0xffff); offset--) {
    if (buffer.readUInt32LE(offset) === END_OF_DIRECTORY) return offset;
  }
  throw new Error('not a zip archive: no end of central directory');
}

/** The entries of the central directory: { name, directory, method, crc, compressedSize, size, local }. */
export function zipEntries(buffer) {
  const end = findEndOfDirectory(buffer);
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const entries = [];
  for (let index = 0; index < count; index++) {
    if (buffer.readUInt32LE(offset) !== CENTRAL_HEADER) throw new Error('not a zip archive: bad central directory');
    const size = buffer.readUInt32LE(offset + 24);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    if (size === 0xffffffff || compressedSize === 0xffffffff || offset + 46 + buffer.readUInt16LE(offset + 28) + buffer.readUInt16LE(offset + 30) > buffer.length) {
      throw new Error('the zip archive uses a layout this reader does not support (zip64)');
    }
    const nameLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    entries.push({
      name,
      // A folder is marked as one, or named with a trailing slash: the build artifacts of a server do the latter only.
      directory: (buffer.readUInt8(offset + 38) & 0x10) !== 0 || name.endsWith('/'),
      method: buffer.readUInt16LE(offset + 10),
      crc: buffer.readUInt32LE(offset + 16),
      compressedSize,
      size,
      local: buffer.readUInt32LE(offset + 42),
    });
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  return entries;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let byte = 0; byte < 256; byte++) {
    let value = byte;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[byte] = value >>> 0;
  }
  return table;
})();

/** The CRC-32 checksum of a buffer, as stored in zip entries. */
export function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** The files of a zip archive: [{ name, data }]; each one is checked against its size and checksum. */
export function readZip(buffer) {
  const files = [];
  for (const entry of zipEntries(buffer)) {
    if (entry.directory) continue;
    if (buffer.readUInt32LE(entry.local) !== LOCAL_HEADER) throw new Error(`not a zip archive: bad local header for "${entry.name}"`);
    const start = entry.local + 30 + buffer.readUInt16LE(entry.local + 26) + buffer.readUInt16LE(entry.local + 28);
    const stored = buffer.subarray(start, start + entry.compressedSize);
    let data;
    if (entry.method === STORED) data = stored;
    else if (entry.method === DEFLATED) data = inflateRawSync(stored);
    else throw new Error(`the zip entry "${entry.name}" uses an unsupported compression (${entry.method})`);
    if (data.length !== entry.size || crc32(data) !== entry.crc) throw new Error(`the zip entry "${entry.name}" is damaged`);
    files.push({ name: entry.name, data });
  }
  return files;
}

/** Extracts the files of a zip archive below `directory`; resolves with [{ name, path, bytes }]. */
export function extractZip(buffer, directory) {
  const root = resolve(directory);
  const files = readZip(buffer);
  // Some archives, such as the build artifacts of a server, name a folder as an entry of its own
  // without marking it as one: it is the folder of other entries here, not a file.
  const folders = new Set(files
    .filter((file) => file.data.length === 0 && files.some((other) => other.name.startsWith(`${file.name}/`)))
    .map((file) => file.name));
  return files.filter((file) => !folders.has(file.name)).map(({ name, data }) => {
    const target = resolve(root, name);
    if (target !== root && !target.startsWith(`${root}${sep}`)) throw new Error(`the zip entry "${name}" leaves the target directory`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
    return { name, path: target, bytes: data.length };
  });
}
