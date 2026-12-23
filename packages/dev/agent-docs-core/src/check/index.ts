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

import {
  AgentDocsError,
  API_VERSION,
  CheckDiagnostic,
  CheckResult,
  CheckSeverity,
  CommonQueryOptions,
  DocWarning,
  EXIT_CODES,
  S2Assets
} from '../types.js';
import {ALL_CHECK_RULES, checkSourceFile} from './rules.js';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {loadQueryContext} from '../query/shared.js';
import {offsetToLineCol, parseSource} from './astParser.js';
import path from 'node:path';
import {readSliceS2Assets} from '../cache.js';

export interface RunMacroCheckOptions extends CommonQueryOptions {
  paths?: string[];
  changed?: boolean;
  rule?: string;
  severity?: CheckSeverity;
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs']);
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.parcel-cache',
  '.turbo',
  '.cache',
  '.output',
  'out'
]);

function isCheckableSourceFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.d.ts') || lower.endsWith('.d.mts') || lower.endsWith('.d.cts')) {
    return false;
  }
  return SOURCE_EXTENSIONS.has(path.extname(lower));
}

function walkDirectory(dir: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, {withFileTypes: true});
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) {
        continue;
      }
      walkDirectory(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      const fullPath = path.join(dir, entry.name);
      if (isCheckableSourceFile(fullPath)) {
        out.push(fullPath);
      }
    }
  }
}

function canonicalizePath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function isPathInside(childPath: string, parentPath: string): boolean {
  const rel = path.relative(parentPath, childPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function collectGitChangedFiles(cwd: string, explicitPaths?: string[]): string[] {
  const realCwd = canonicalizePath(cwd);
  let repoRoot: string;
  try {
    repoRoot = canonicalizePath(
      execFileSync('git', ['rev-parse', '--show-toplevel'], {
        cwd: realCwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      }).trim()
    );
  } catch {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `'--changed' requires a git repository (could not run git in '${cwd}'). Pass explicit file/directory paths instead.`,
      EXIT_CODES.INVALID_ARGS
    );
  }

  let statusOut = '';
  try {
    statusOut = execFileSync('git', ['status', '--porcelain', '-z', '-uall'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    throw new AgentDocsError(
      'ERR_INTERNAL',
      `Failed to inspect git working tree: ${err instanceof Error ? err.message : String(err)}`,
      EXIT_CODES.INTERNAL_ERROR
    );
  }

  const filterRoots =
    explicitPaths && explicitPaths.length > 0
      ? explicitPaths.map(p => {
          const abs = path.resolve(realCwd, p);
          if (!fs.existsSync(abs)) {
            throw new AgentDocsError(
              'ERR_NOT_FOUND',
              `Path not found: '${p}' (resolved to '${abs}').`,
              EXIT_CODES.NOT_FOUND
            );
          }
          return canonicalizePath(abs);
        })
      : [realCwd];

  const files: string[] = [];
  const entries = statusOut.split('\0');
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry || entry.length < 4) {
      continue;
    }
    const statusCode = entry.slice(0, 2);
    const relPath = entry.slice(3);
    // In `-z` porcelain mode, renames and copies emit two NUL-terminated paths:
    // `XY newPath\0oldPath\0`. Skip the old path record.
    if (statusCode.includes('R') || statusCode.includes('C')) {
      i++;
    }
    if (statusCode.includes('D')) {
      continue;
    }
    const absPath = canonicalizePath(path.resolve(repoRoot, relPath));
    if (!filterRoots.some(root => isPathInside(absPath, root))) {
      continue;
    }
    if (fs.existsSync(absPath) && fs.statSync(absPath).isFile() && isCheckableSourceFile(absPath)) {
      files.push(absPath);
    }
  }
  return Array.from(new Set(files)).sort();
}

function resolveTargetFiles(cwd: string, paths?: string[], changed?: boolean): string[] {
  if (changed) {
    return collectGitChangedFiles(cwd, paths);
  }
  const inputPaths = paths && paths.length > 0 ? paths : ['.'];
  const collected: string[] = [];
  for (const p of inputPaths) {
    const abs = path.resolve(cwd, p);
    if (!fs.existsSync(abs)) {
      throw new AgentDocsError(
        'ERR_NOT_FOUND',
        `Path not found: '${p}' (resolved to '${abs}').`,
        EXIT_CODES.NOT_FOUND
      );
    }
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      walkDirectory(abs, collected);
    } else if (stat.isFile()) {
      collected.push(abs);
    }
  }
  return Array.from(new Set(collected)).sort();
}

const CATALOG_CHECK_RULES = new Set([
  'macro/unknown-property',
  'macro/invalid-value',
  'macro/invalid-condition',
  'macro/arbitrary-value-has-token'
]);

async function tryLoadS2AssetsBestEffort(options: CommonQueryOptions): Promise<{
  s2Assets: S2Assets | null;
  errorReason?: string;
  warnings: DocWarning[];
}> {
  let resolutionWarnings: DocWarning[] = [];
  try {
    const {resolution, getSliceDir} = await loadQueryContext(options, {defaultLibrary: 's2'});
    resolutionWarnings = resolution.warnings;
    const s2Prov = resolution.packages['@react-spectrum/s2'];
    if (!s2Prov) {
      return {
        s2Assets: null,
        errorReason: 'no @react-spectrum/s2 snapshot was resolved for this workspace',
        warnings: resolutionWarnings
      };
    }
    const sliceDir = await getSliceDir(s2Prov);
    const s2Assets = readSliceS2Assets(sliceDir);
    if (
      !s2Assets?.styleMacro?.categories ||
      Object.keys(s2Assets.styleMacro.categories).length === 0
    ) {
      return {
        s2Assets,
        errorReason: `snapshot '${s2Prov.snapshotId}' does not include an S2 style catalog`,
        warnings: resolutionWarnings
      };
    }
    return {s2Assets, warnings: resolutionWarnings};
  } catch (err) {
    // Check still runs all AST rules even offline / without snapshot, but reports the skipped catalog rules.
    return {
      s2Assets: null,
      errorReason: err instanceof Error ? err.message : String(err),
      warnings: resolutionWarnings
    };
  }
}

export function formatCheckMarkdown(result: Omit<CheckResult, 'markdown'>): string {
  const lines: string[] = [];
  if (result.diagnostics.length === 0) {
    if (!result.ok) {
      lines.push(
        `Checked ${result.filesChecked} file${result.filesChecked === 1 ? '' : 's'}, but S2 style catalog validation was skipped (see warnings below).`
      );
    } else {
      lines.push(
        `No S2 style macro issues found (${result.filesChecked} file${result.filesChecked === 1 ? '' : 's'} checked).`
      );
    }
  } else {
    lines.push(
      `Checked ${result.filesChecked} file${result.filesChecked === 1 ? '' : 's'}: ${result.errorCount} error(s), ${result.warningCount} warning(s).`
    );
    lines.push('');

    const byFile = new Map<string, CheckDiagnostic[]>();
    for (const d of result.diagnostics) {
      const list = byFile.get(d.file) || [];
      list.push(d);
      byFile.set(d.file, list);
    }

    for (const [file, diags] of byFile) {
      lines.push(`### \`${file}\``);
      for (const d of diags) {
        lines.push(`- **${d.severity}** \`${d.rule}\` (${d.line}:${d.col}): ${d.message}`);
        if (d.suggestion) {
          lines.push(`  - Suggestion: ${d.suggestion}`);
        }
      }
      lines.push('');
    }
  }

  if (result.warnings.length > 0) {
    lines.push('');
    lines.push('### Warnings');
    for (const w of result.warnings) {
      lines.push(`- \`${w.code}\`: ${w.message}`);
    }
  }

  return lines.join('\n').trimEnd();
}

export async function runMacroCheck(options: RunMacroCheckOptions = {}): Promise<CheckResult> {
  const cwd = canonicalizePath(options.cwd || options.resolution?.cwd || process.cwd());

  if (options.rule) {
    const validIds = ALL_CHECK_RULES.map(r => r.id);
    const matchesAny = validIds.some(id => id === options.rule || id.startsWith(options.rule!));
    if (!matchesAny) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `Unknown check rule '${options.rule}'. Available rules: ${validIds.join(', ')}.`,
        EXIT_CODES.INVALID_ARGS
      );
    }
  }

  if (options.severity && options.severity !== 'error' && options.severity !== 'warning') {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `Invalid --severity '${options.severity}'. Expected 'error' or 'warning'.`,
      EXIT_CODES.INVALID_ARGS
    );
  }

  const files = resolveTargetFiles(cwd, options.paths, options.changed);
  const candidateFiles: Array<{absFile: string; text: string; hasStyleMacro: boolean}> = [];
  for (const absFile of files) {
    let text: string;
    try {
      text = fs.readFileSync(absFile, 'utf8');
    } catch {
      continue;
    }
    const hasStyleMacro = text.includes('@react-spectrum/s2/style');
    // Fast pre-filter: skip files that don't mention style macro or UNSAFE_style / UNSAFE_className at all
    if (!hasStyleMacro && !text.includes('UNSAFE_style') && !text.includes('UNSAFE_className')) {
      continue;
    }
    candidateFiles.push({absFile, text, hasStyleMacro});
  }

  const needsCatalog =
    candidateFiles.some(f => f.hasStyleMacro) &&
    (!options.rule ||
      Array.from(CATALOG_CHECK_RULES).some(
        id => id === options.rule || id.startsWith(options.rule!)
      ));

  let s2Assets: S2Assets | null = null;
  let catalogErrorReason: string | undefined;
  const warnings: DocWarning[] = [];
  if (needsCatalog) {
    const loaded = await tryLoadS2AssetsBestEffort(options);
    s2Assets = loaded.s2Assets;
    catalogErrorReason = loaded.errorReason;
    warnings.push(...loaded.warnings);
  }
  const catalogUnavailable = Boolean(needsCatalog && catalogErrorReason);
  if (catalogUnavailable) {
    warnings.push({
      code: 'WARN_CATALOG_UNAVAILABLE',
      message: `Could not load S2 style catalog (${catalogErrorReason}); property, value, and condition validation rules were skipped.`
    });
  }

  const allDiagnostics: CheckDiagnostic[] = [];
  for (const {absFile, text} of candidateFiles) {
    const {program, lineStarts, errors} = parseSource(absFile, text);
    const displayPath = path.relative(cwd, canonicalizePath(absFile)) || absFile;
    if (errors.length > 0) {
      const firstErr = errors[0];
      const loc =
        firstErr.offset !== null ? offsetToLineCol(lineStarts, firstErr.offset) : {line: 1, col: 1};
      warnings.push({
        code: 'PARSE_ERROR',
        message: `Syntax error in '${displayPath}' (${loc.line}:${loc.col}): ${firstErr.message} (check results for this file may be incomplete).`,
        details: {
          file: displayPath,
          line: loc.line,
          col: loc.col,
          errorCount: errors.length
        }
      });
    }
    const fileDiags = checkSourceFile(program, lineStarts, text, displayPath, s2Assets);
    allDiagnostics.push(...fileDiags);
  }

  let filtered = allDiagnostics;
  if (options.rule) {
    filtered = filtered.filter(d => d.rule === options.rule || d.rule.startsWith(options.rule!));
  }
  if (options.severity === 'error') {
    filtered = filtered.filter(d => d.severity === 'error');
  }

  const errorCount = filtered.filter(d => d.severity === 'error').length;
  const warningCount = filtered.filter(d => d.severity === 'warning').length;

  const baseResult: Omit<CheckResult, 'markdown'> = {
    apiVersion: API_VERSION,
    cwd,
    filesChecked: files.length,
    errorCount,
    warningCount,
    ok: errorCount === 0 && !catalogUnavailable,
    diagnostics: filtered,
    warnings
  };

  return {
    ...baseResult,
    markdown: formatCheckMarkdown(baseResult)
  };
}
