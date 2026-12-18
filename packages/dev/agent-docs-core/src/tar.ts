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

import {AgentDocsError, EXIT_CODES} from './types.js';
import fs from 'node:fs';
import path from 'node:path';
import {TarReaderSync} from 'tar';
import zlib from 'node:zlib';

const DEFAULT_MAX_UNCOMPRESSED_BYTES = 128 * 1024 * 1024;
const DEFAULT_MAX_FILES = 10_000;

export function validateSafeRelativePath(relPath: string): string {
  if (!relPath || relPath.includes('\0')) {
    throw new AgentDocsError(
      'ERR_ARCHIVE_SECURITY',
      `Invalid empty or null-containing archive path: ${JSON.stringify(relPath)}`,
      EXIT_CODES.INTEGRITY_OR_SCHEMA
    );
  }
  const posix = relPath.replace(/\\/g, '/');
  if (posix.startsWith('/') || /^[a-zA-Z]:/.test(posix)) {
    throw new AgentDocsError(
      'ERR_ARCHIVE_SECURITY',
      `Refusing absolute path in snapshot archive: ${relPath}`,
      EXIT_CODES.INTEGRITY_OR_SCHEMA
    );
  }
  const segments = posix.split('/').filter(Boolean);
  if (segments.length === 0 || segments.some(seg => seg === '.' || seg === '..')) {
    throw new AgentDocsError(
      'ERR_ARCHIVE_SECURITY',
      `Refusing path traversal segment in snapshot archive: ${relPath}`,
      EXIT_CODES.INTEGRITY_OR_SCHEMA
    );
  }
  return segments.join('/');
}

export interface UnpackOptions {
  maxUncompressedBytes?: number;
  maxFiles?: number;
}

/**
 * Security-hardened `.tar.gz` unpacker for cached snapshot slices.
 * Rejects symlinks, hardlinks, device nodes, absolute/traversal paths, and zip/tar bombs.
 */
export function unpackTarGzBufferToDir(
  gzBuffer: Buffer,
  destDir: string,
  options: UnpackOptions = {}
): string[] {
  const maxBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES;
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;

  let tarBuf: Buffer;
  try {
    tarBuf = zlib.gunzipSync(gzBuffer, {maxOutputLength: maxBytes});
  } catch (err) {
    throw new AgentDocsError(
      'ERR_ARCHIVE_SECURITY',
      `Failed to decompress snapshot archive (exceeded ${maxBytes} bytes or corrupt gzip): ${err instanceof Error ? err.message : String(err)}`,
      EXIT_CODES.INTEGRITY_OR_SCHEMA
    );
  }

  fs.mkdirSync(destDir, {recursive: true});
  const resolvedDestRoot = fs.realpathSync(destDir);

  let totalWritten = 0;
  let fileCount = 0;
  const writtenFiles: string[] = [];

  try {
    const reader = new TarReaderSync(tarBuf, {strict: true});
    for (const entry of reader) {
      if (entry.type === 'Directory') {
        validateSafeRelativePath(entry.path.replace(/\/+$/, ''));
        continue;
      }

      if (entry.type !== 'File' && entry.type !== 'OldFile') {
        throw new AgentDocsError(
          'ERR_ARCHIVE_SECURITY',
          `Disallowed tar entry type '${entry.type}' for '${entry.path}' (symlinks, hardlinks, and special files are prohibited).`,
          EXIT_CODES.INTEGRITY_OR_SCHEMA
        );
      }

      fileCount++;
      if (fileCount > maxFiles) {
        throw new AgentDocsError(
          'ERR_ARCHIVE_SECURITY',
          `Archive exceeds maximum file count (${maxFiles}).`,
          EXIT_CODES.INTEGRITY_OR_SCHEMA
        );
      }

      const payload = entry.bytes();
      totalWritten += payload.byteLength;
      if (totalWritten > maxBytes) {
        throw new AgentDocsError(
          'ERR_ARCHIVE_SECURITY',
          `Archive exceeds maximum uncompressed size (${maxBytes} bytes).`,
          EXIT_CODES.INTEGRITY_OR_SCHEMA
        );
      }

      const safeRel = validateSafeRelativePath(entry.path);
      const targetPath = path.resolve(resolvedDestRoot, safeRel);
      const relCheck = path.relative(resolvedDestRoot, targetPath);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        throw new AgentDocsError(
          'ERR_ARCHIVE_SECURITY',
          `Archive entry escaped destination directory: ${entry.path}`,
          EXIT_CODES.INTEGRITY_OR_SCHEMA
        );
      }

      fs.mkdirSync(path.dirname(targetPath), {recursive: true});
      fs.writeFileSync(targetPath, payload);
      writtenFiles.push(safeRel);
    }
  } catch (err) {
    if (err instanceof AgentDocsError) {
      throw err;
    }
    throw new AgentDocsError(
      'ERR_ARCHIVE_SECURITY',
      `Failed to parse snapshot tar archive: ${err instanceof Error ? err.message : String(err)}`,
      EXIT_CODES.INTEGRITY_OR_SCHEMA
    );
  }

  return writtenFiles;
}
