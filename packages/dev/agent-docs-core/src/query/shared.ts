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
  CommonQueryOptions,
  DocWarning,
  EXIT_CODES,
  ExportApiIR,
  LibraryId,
  PackageSlicePointer,
  ResolutionState,
  ResolvedPackageProvenance,
  SearchIndexRecord,
  SnapshotEnvelopeRef,
  SnapshotIndex
} from '../types.js';
import {
  ensurePackageSliceExtracted,
  loadSnapshotIndex,
  loadSnapshotManifest,
  readSliceSearchIndex
} from '../cache.js';
import {LIBRARY_TO_PACKAGES, resolveWorkspace} from '../resolver.js';
import path from 'node:path';

export const LIBRARY_ALIAS_MAP: Record<string, LibraryId> = {
  s2: 's2',
  spectrum: 's2',
  rac: 'rac',
  'react-aria-components': 'rac',
  'aria-components': 'rac',
  'react-aria': 'react-aria',
  aria: 'react-aria',
  'react-stately': 'react-stately',
  stately: 'react-stately',
  internationalized: 'internationalized',
  intl: 'internationalized',
  i18n: 'internationalized'
};

export function parseLibraryAlias(raw: string): LibraryId | undefined {
  return LIBRARY_ALIAS_MAP[raw.trim().toLowerCase()];
}

export interface QueryContext {
  index: SnapshotIndex;
  resolution: ResolutionState;
  getSliceDir: (prov: ResolvedPackageProvenance) => Promise<string>;
  getSearchRecords: (sliceDir: string) => SearchIndexRecord[];
}

export function createSliceContext(
  index: SnapshotIndex,
  resolution: ResolutionState,
  options: CommonQueryOptions
): QueryContext {
  const sliceCache = new Map<string, string>();
  const searchCache = new Map<string, SearchIndexRecord[]>();
  return {
    index,
    resolution,
    async getSliceDir(prov: ResolvedPackageProvenance): Promise<string> {
      const key = `${prov.packageName}@${prov.packageVersion}@${prov.snapshotId}`;
      let sliceDir = sliceCache.get(key);
      if (!sliceDir) {
        sliceDir = await openSliceForProvenance(prov, index, options);
        sliceCache.set(key, sliceDir);
      }
      return sliceDir;
    },
    getSearchRecords(sliceDir: string): SearchIndexRecord[] {
      let records = searchCache.get(sliceDir);
      if (!records) {
        records = readSliceSearchIndex(sliceDir);
        searchCache.set(sliceDir, records);
      }
      return records;
    }
  };
}

export async function loadQueryContext(
  options: CommonQueryOptions,
  overrides: {defaultLibrary?: LibraryId; forceRefreshIndex?: boolean} = {}
): Promise<QueryContext> {
  const indexWarnings: DocWarning[] = [];
  const index = await loadSnapshotIndex({
    cacheDir: options.cacheDir,
    snapshotSource: options.snapshotSource,
    offline: options.offline,
    forceRefreshIndex: overrides.forceRefreshIndex ?? options.refresh,
    warnings: indexWarnings
  });
  const resolution = await resolveWorkspace(
    {
      ...options,
      ...(overrides.defaultLibrary ? {defaultLibrary: overrides.defaultLibrary} : {}),
      refresh: false
    },
    index
  );
  if (indexWarnings.length > 0) {
    resolution.warnings.push(...indexWarnings);
  }
  return createSliceContext(index, resolution, options);
}

export function collectEnvelopeSnapshots(
  index: SnapshotIndex,
  snapshotIds: Iterable<string>
): Record<string, SnapshotEnvelopeRef> {
  const out: Record<string, SnapshotEnvelopeRef> = {};
  for (const id of snapshotIds) {
    const info = index.snapshots[id];
    if (info) {
      out[id] = {
        snapshotId: info.snapshotId,
        schemaVersion: index.schemaVersion,
        sourceTag: info.sourceTag,
        sourceCommit: info.sourceCommit,
        docRevision: info.docRevision,
        packages: info.packages
      };
    }
  }
  return out;
}

export async function openSliceForProvenance(
  prov: ResolvedPackageProvenance,
  index: SnapshotIndex,
  options: CommonQueryOptions
): Promise<string> {
  let ptr: PackageSlicePointer | undefined =
    index.packages[prov.packageName]?.[prov.packageVersion];
  if (!ptr || ptr.snapshotId !== prov.snapshotId) {
    const channelPtr = Object.values(index.channels || {})
      .map(ch => ch[prov.packageName])
      .find(candidate => candidate && candidate.snapshotId === prov.snapshotId);
    if (channelPtr) {
      ptr = channelPtr;
    } else {
      const snapshot = index.snapshots[prov.snapshotId];
      ptr = snapshot
        ? (await loadSnapshotManifest(snapshot, options)).slices[prov.packageName]
        : undefined;
    }
  }
  if (!ptr) {
    throw new AgentDocsError(
      'ERR_SNAPSHOT_NOT_FOUND',
      `Slice metadata missing in index for ${prov.packageName}@${prov.packageVersion}.`,
      EXIT_CODES.NOT_FOUND
    );
  }
  if (
    ptr.snapshotId !== prov.snapshotId ||
    ptr.packageVersion !== prov.packageVersion ||
    ptr.sliceRelPath !== prov.slicePath ||
    ptr.sliceSha256 !== prov.sliceSha256
  ) {
    throw new AgentDocsError(
      'ERR_CACHE_INTEGRITY',
      `Slice metadata no longer matches the resolution for ${prov.packageName}@${prov.packageVersion} in snapshot '${prov.snapshotId}'.`,
      EXIT_CODES.INTEGRITY_OR_SCHEMA
    );
  }
  return ensurePackageSliceExtracted(prov.packageName, prov.packageVersion, ptr, {
    cacheDir: options.cacheDir,
    snapshotSource: options.snapshotSource,
    offline: options.offline
  });
}

export function parseQualifiedId(
  rawId: string,
  defaultLibrary: LibraryId,
  resolution: ResolutionState
): {library: LibraryId; slug: string} {
  const trimmed = rawId.trim();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    const parsedLibrary = parseLibraryAlias(trimmed.slice(0, colonIdx));
    if (parsedLibrary) {
      return {library: parsedLibrary, slug: trimmed.slice(colonIdx + 1).replace(/^\/+|\/+$/g, '')};
    }
  }

  // Unqualified ID: prefer defaultLibrary if present in resolution, otherwise first primary library in resolution
  const cleanSlug = trimmed.replace(/^\/+|\/+$/g, '');
  if (defaultLibrary === 's2' && resolution.packages['@react-spectrum/s2']) {
    return {library: 's2', slug: cleanSlug};
  }
  if (defaultLibrary === 'rac' && resolution.packages['react-aria-components']) {
    return {library: 'rac', slug: cleanSlug};
  }
  if (resolution.packages['@react-spectrum/s2']) {
    return {library: 's2', slug: cleanSlug};
  }
  if (resolution.packages['react-aria-components']) {
    return {library: 'rac', slug: cleanSlug};
  }
  if (resolution.packages['react-aria']) {
    return {library: 'react-aria', slug: cleanSlug};
  }
  return {library: defaultLibrary, slug: cleanSlug};
}

export function candidatePackagesForLookup(library: LibraryId, slug: string): string[] {
  if (library === 'internationalized') {
    if (slug.startsWith('number/')) {
      return ['@internationalized/number', '@internationalized/date'];
    }
    return ['@internationalized/date', '@internationalized/number'];
  }
  if (library === 'rac') {
    return ['react-aria-components', 'react-aria'];
  }
  return LIBRARY_TO_PACKAGES[library] || ['@react-spectrum/s2'];
}

export function quoteShellArg(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}

export function formatFollowUpFlags(
  options: CommonQueryOptions,
  resolution: ResolutionState
): string {
  const source = options.snapshotSource;
  const explicitCwd =
    options.cwd && path.resolve(options.cwd) !== path.resolve(process.cwd())
      ? resolution.cwd
      : undefined;
  const values = {
    '--cwd': explicitCwd,
    '--version': options.versionOverride,
    '--snapshot': options.snapshotOverride,
    '--cache-dir': options.cacheDir ? path.resolve(options.cacheDir) : undefined,
    '--snapshot-source':
      source && !/^(?:https?|file):\/\//i.test(source) ? path.resolve(source) : source
  };
  return [
    ...Object.entries(values).flatMap(([flag, value]) =>
      value ? [flag, quoteShellArg(value)] : []
    ),
    ...(options.offline ? ['--offline'] : []),
    ...(options.strictVersion ? ['--strict-version'] : []),
    ...(options.allowLatestFallback ? ['--allow-latest'] : [])
  ].join(' ');
}

export function warningsForPackages(
  resolution: ResolutionState,
  packages: Iterable<string>
): DocWarning[] {
  const selected = new Set(packages);
  return resolution.warnings.filter(
    warning => !warning.packageName || selected.has(warning.packageName)
  );
}

export function getStatelyCoverageWarning(resolution: ResolutionState): DocWarning | undefined {
  if (resolution.packages['react-stately']) {
    return undefined;
  }
  const warning = resolution.warnings.find(
    warning =>
      warning.packageName === 'react-stately' &&
      warning.code === 'WARN_AUX_PACKAGE_SLICE_UNAVAILABLE'
  );
  return (
    warning ?? {
      code: 'WARN_LIBRARY_UNAVAILABLE',
      packageName: 'react-stately',
      message:
        'No version-matched React Stately documentation snapshot is available for this workspace. Run resolve to inspect package versions.'
    }
  );
}

export function deduplicateWarnings(warnings: DocWarning[]): DocWarning[] {
  const seen = new Set<string>();
  const out: DocWarning[] = [];
  for (const w of warnings) {
    const key = `${w.code}|${w.packageName || ''}|${w.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(w);
    }
  }
  return out;
}

export function estimateTokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, 'utf8') / 4);
}

export function filterExportDeprecatedMembers(
  exp: ExportApiIR,
  includeDeprecated: boolean
): ExportApiIR {
  if (includeDeprecated) {
    return exp;
  }
  const deprecatedNames = new Set(
    [...exp.props, ...exp.events, ...exp.renderProps].filter(m => m.deprecated).map(m => m.name)
  );
  return {
    ...exp,
    props: exp.props.filter(p => !p.deprecated),
    events: exp.events.filter(e => !e.deprecated),
    renderProps: exp.renderProps.filter(rp => !rp.deprecated),
    constraints:
      deprecatedNames.size > 0
        ? exp.constraints.filter(c => !c.props.some(name => deprecatedNames.has(name)))
        : exp.constraints
  };
}

export function editDistance(a: string, b: string): number {
  let previousPrevious: number[] | undefined;
  let previous = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      if (previousPrevious && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        current[j] = Math.min(current[j], previousPrevious[j - 2] + 1);
      }
    }
    previousPrevious = previous;
    previous = current;
  }
  return previous[b.length];
}

function scoreIdSuggestion(record: SearchIndexRecord, query: string): number {
  if (record.exports.some(name => name.toLowerCase() === query)) {
    return 0;
  }
  const title = record.title.toLowerCase();
  const slug = record.slug.toLowerCase();
  const maxDistance = query.length >= 6 ? 2 : 1;
  let score = Infinity;
  for (const name of new Set([title, slug, path.posix.basename(slug)])) {
    if (query.length >= 4 && Math.abs(name.length - query.length) <= maxDistance) {
      const distance = editDistance(query, name);
      if (distance <= maxDistance) {
        score = Math.min(score, distance);
      }
    }
    if (name.includes(query) || (name.length >= 4 && query.includes(name))) {
      score = Math.min(score, 3);
    }
  }
  return score;
}

export function suggestIds(
  records: Iterable<SearchIndexRecord>,
  query: string,
  preferredLibrary: LibraryId
): string[] {
  const ranked = [...records].map(record => ({
    id: record.id,
    score: scoreIdSuggestion(record, query),
    preferred: record.library === preferredLibrary
  }));
  ranked.sort(
    (a, b) =>
      a.score - b.score || Number(b.preferred) - Number(a.preferred) || a.id.localeCompare(b.id)
  );
  const ids = new Set(ranked.filter(item => Number.isFinite(item.score)).map(item => item.id));
  return [...ids].slice(0, 5);
}
