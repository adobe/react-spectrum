/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {Header, Pax} from 'tar';
import zlib from 'node:zlib';

const BLOCK_SIZE = 512;

function normalizeArchivePath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    throw new Error('Invalid archive entry path: empty path');
  }
  if (rawPath.includes('\0')) {
    throw new Error(`Invalid archive entry path containing NUL byte: ${rawPath}`);
  }
  let normalized = rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`Invalid absolute archive entry path: ${rawPath}`);
  }
  let parts = normalized.split('/').filter(Boolean);
  if (parts.length === 0) {
    throw new Error(`Invalid empty archive entry path: ${rawPath}`);
  }
  for (let part of parts) {
    if (part === '.' || part === '..') {
      throw new Error(`Unsafe traversal segment in archive entry path: ${rawPath}`);
    }
  }
  return parts.join('/');
}

/**
 * Deterministically packs in-memory files into a gzip-compressed POSIX ustar/PAX tar archive.
 *
 * @param {{path: string; content: Buffer | string}[]} entries
 * @returns {Buffer}
 */
export function packTarGz(entries) {
  let sorted = [...entries]
    .map(entry => ({
      path: normalizeArchivePath(entry.path),
      data: Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, 'utf8')
    }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  let chunks = [];
  for (let entry of sorted) {
    let header = new Header({
      path: entry.path,
      mode: 0o644,
      uid: 0,
      gid: 0,
      size: entry.data.length,
      mtime: new Date(0),
      type: 'File',
      uname: '',
      gname: ''
    });
    if (header.encode()) {
      let pax = new Pax({path: entry.path});
      let paxBlock = pax.encode();
      if (paxBlock) {
        chunks.push(paxBlock);
      }
    }
    chunks.push(header.block);
    if (entry.data.length > 0) {
      chunks.push(entry.data);
      let remainder = entry.data.length % BLOCK_SIZE;
      if (remainder !== 0) {
        chunks.push(Buffer.alloc(BLOCK_SIZE - remainder, 0));
      }
    }
  }

  chunks.push(Buffer.alloc(BLOCK_SIZE * 2, 0));
  let tarBuffer = Buffer.concat(chunks);
  let gz = zlib.gzipSync(tarBuffer, {level: 9});
  // Normalize the RFC 1952 gzip OS header byte (offset 9) to Unix (0x03) so digests match across macOS and Linux.
  if (gz.length >= 10) {
    gz[9] = 0x03;
  }
  return gz;
}
