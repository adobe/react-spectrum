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
  CommonQueryOptions,
  EXIT_CODES,
  LibraryId,
  ListDocsResult,
  ListEntryItem,
  ListVersionsResult,
  PackageVersionsSummary,
  PublishedChannelInfo,
  PublishedVersionInfo,
  SearchDocsResult,
  SearchHit,
  SearchIndexRecord
} from '../types.js';
import {
  candidatePackagesForLookup,
  collectEnvelopeSnapshots,
  formatFollowUpFlags,
  getStatelyCoverageWarning,
  loadQueryContext,
  parseLibraryAlias,
  quoteShellArg,
  warningsForPackages
} from './shared.js';
import {compareSemverDesc, LIBRARY_TO_PACKAGES} from '../resolver.js';
import {loadSnapshotIndex} from '../cache.js';

const QUERY_SYNONYMS: Record<string, string[]> = {
  dropdown: ['picker', 'select', 'combobox', 'menu'],
  picker: ['picker', 'select', 'combobox'],
  searchable: ['combobox', 'autocomplete', 'searchfield', 'filter'],
  currency: ['numberformatter', 'usenumberformatter'],
  modal: ['dialog', 'alertdialog', 'popover'],
  popup: ['popover', 'dialog', 'tooltip', 'contextualhelp'],
  notification: ['toast', 'inlinealert', 'badge'],
  spinner: ['progresscircle', 'progressbar', 'pending'],
  toggle: ['switch', 'togglebutton', 'checkbox'],
  tabs: ['tabs', 'tablist', 'tabpanel'],
  date: ['datepicker', 'daterangepicker', 'calendar', 'calendardate'],
  grid: ['tableview', 'table', 'gridlist', 'treeview'],
  drawer: ['tray', 'dialog', 'modal'],
  style: ['styling', 'style-macro', 'tokens']
};

const TESTING_QUERY_PATTERN =
  /\b(test|tests|testing|tester|test-utils|jest|vitest|playwright|cypress)\b/i;

function isTestingDocRecord(rec: SearchIndexRecord): boolean {
  return rec.kind === 'testing' || /(?:^|\/)testing$/i.test(rec.slug);
}

function tokenizeQuery(query: string): string[] {
  const raw = query
    .toLowerCase()
    .split(/[^a-z0-9@/_-]+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2);
  return Array.from(new Set(raw));
}

function scoreSearchRecord(
  rec: SearchIndexRecord,
  rawQueryLower: string,
  terms: Array<{token: string; synonyms: string[]}>,
  preferredLibrary: LibraryId | null
): number {
  const titleLower = rec.title.toLowerCase();
  const slugLower = rec.slug.toLowerCase();
  const idLower = rec.id.toLowerCase();
  const summaryLower = rec.summary.toLowerCase();
  const keywordsLower = (rec.keywords || []).map(k => k.toLowerCase());
  const exportsLower = (rec.exports || []).map(e => e.toLowerCase());

  let score = 0;

  if (idLower === rawQueryLower || titleLower === rawQueryLower || slugLower === rawQueryLower) {
    score += 120;
  } else if (titleLower.includes(rawQueryLower) || slugLower.includes(rawQueryLower)) {
    score += 65;
  }

  for (const {token, synonyms} of terms) {
    let directScore = 0;
    if (titleLower === token || slugLower === token) {
      directScore += 55;
    } else if (titleLower.includes(token) || slugLower.includes(token)) {
      directScore += 30;
    }
    if (exportsLower.includes(token)) {
      directScore += 35;
    } else if (exportsLower.some(e => e.includes(token))) {
      directScore += 15;
    }
    if (keywordsLower.some(k => k.includes(token))) {
      directScore += 22;
    }
    if (summaryLower.includes(token)) {
      directScore += 12;
    }
    if (rec.kind.toLowerCase().includes(token)) {
      directScore += 10;
    }

    let synonymScore = 0;
    for (const synonym of synonyms) {
      if (titleLower === synonym || slugLower === synonym) {
        synonymScore = 28;
        break;
      }
      if (
        titleLower.includes(synonym) ||
        keywordsLower.some(k => k.includes(synonym)) ||
        summaryLower.includes(synonym)
      ) {
        synonymScore = 12;
      }
    }
    // A synonym is evidence for its query term. Several aliases for the same term
    // should not outweigh a result that matches more of the query.
    score += Math.max(directScore, synonymScore);
  }

  const isTesting = isTestingDocRecord(rec);
  const wantsTesting = TESTING_QUERY_PATTERN.test(rawQueryLower);
  if (score > 0 && isTesting && !wantsTesting) {
    score = Math.max(1, Math.round(score * 0.35));
  }

  if (score > 0 && preferredLibrary && rec.library === preferredLibrary) {
    score += !isTesting && rec.kind === 'component' ? 32 : 24;
  }
  // Slightly prefer primary component/guide docs over secondary subpages on ties
  if (score > 0 && !isTesting && (rec.kind === 'component' || rec.kind === 'guide')) {
    score += 4;
  }

  return score;
}

export interface SearchDocsOptions extends CommonQueryOptions {
  query: string;
  library?: LibraryId;
  limit?: number;
  cliCommandPrefix?: string;
}

export async function searchDocs(options: SearchDocsOptions): Promise<SearchDocsResult> {
  const query = String(options.query || '').trim();
  if (!query) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide a non-empty search query.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  const {index, resolution, getSliceDir, getSearchRecords} = await loadQueryContext(options);
  const limit = Math.max(1, Math.min(options.limit ?? 10, 50));
  const cliPrefix =
    options.cliCommandPrefix || (options.defaultLibrary === 'rac' ? 'react-aria' : 'spectrum');
  const followUpFlags = formatFollowUpFlags(options, resolution);

  const colonIdx = query.indexOf(':');
  const prefixedLibrary = colonIdx > 0 ? parseLibraryAlias(query.slice(0, colonIdx)) : undefined;
  const remainderAfterPrefix = prefixedLibrary ? query.slice(colonIdx + 1).trim() : '';
  const usePrefix = Boolean(prefixedLibrary && remainderAfterPrefix);
  const library = options.library ?? (usePrefix ? prefixedLibrary : undefined);
  const searchTerm = usePrefix && library === prefixedLibrary ? remainderAfterPrefix : query;
  const rawQueryLower = searchTerm.toLowerCase();
  const terms = tokenizeQuery(searchTerm).map(token => ({
    token,
    synonyms: Object.entries(QUERY_SYNONYMS)
      .filter(([key]) => token === key || token === `${key}s`)
      .flatMap(([, synonyms]) => synonyms)
  }));

  const hits: SearchHit[] = [];
  const usedSnapshots = new Set<string>();
  const isHookQuery = /^use[A-Z][\w$]*$/.test(searchTerm);
  let foundExactHook = false;

  for (const prov of Object.values(resolution.packages)) {
    const sliceDir = await getSliceDir(prov);
    const records = getSearchRecords(sliceDir);
    for (const rec of records) {
      if (library && rec.library !== library) {
        continue;
      }
      const score = scoreSearchRecord(
        rec,
        rawQueryLower,
        terms,
        library || options.defaultLibrary || null
      );
      if (score <= 0) {
        continue;
      }
      if (
        isHookQuery &&
        (rec.title.toLowerCase() === rawQueryLower ||
          rec.exports.some(name => name.toLowerCase() === rawQueryLower))
      ) {
        foundExactHook = true;
      }
      usedSnapshots.add(prov.snapshotId);
      hits.push({
        id: rec.id,
        title: rec.title,
        kind: rec.kind,
        library: rec.library,
        summary: rec.summary,
        score,
        exports: (rec.exports || []).slice(0, 8),
        sourceUrl: rec.sourceUrl,
        provenance: {
          packageName: prov.packageName,
          packageVersion: prov.packageVersion,
          snapshotId: prov.snapshotId,
          exactMatch: prov.exactMatch
        },
        followUpCommands: [
          `${cliPrefix} read ${quoteShellArg(rec.id)} ${followUpFlags}`.trimEnd(),
          ...(rec.exports && rec.exports.length > 0
            ? [`${cliPrefix} api ${quoteShellArg(rec.id)} ${followUpFlags}`.trimEnd()]
            : [])
        ]
      });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const topHits = hits.slice(0, limit);
  const warnings = warningsForPackages(
    resolution,
    library ? candidatePackagesForLookup(library, '') : Object.keys(resolution.packages)
  );
  const coverageWarning =
    library === 'react-stately' ? getStatelyCoverageWarning(resolution) : undefined;
  if (coverageWarning && !warnings.includes(coverageWarning)) {
    warnings.push(coverageWarning);
  }
  if (isHookQuery && !foundExactHook && topHits.length > 0) {
    warnings.push({
      code: 'WARN_NO_EXACT_HOOK_MATCH',
      message: `No documented hook exactly matches '${searchTerm}' in the selected snapshots. Showing related results.`
    });
  }

  return {
    apiVersion: API_VERSION,
    query,
    libraryFilter: library || null,
    snapshots: collectEnvelopeSnapshots(index, usedSnapshots),
    resolution,
    warnings,
    followUpFlags,
    results: topHits
  };
}

export interface ListDocsOptions extends CommonQueryOptions {
  library?: LibraryId;
  kind?: string | string[];
  limit?: number;
}

function normalizeKindToken(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower === 'utilities') {
    return 'utility';
  }
  if (lower.endsWith('s') && lower.length > 3 && !lower.endsWith('ss')) {
    return lower.slice(0, -1);
  }
  return lower;
}

function parseKindFilters(raw: string | string[] | undefined): string[] | null {
  if (!raw) {
    return null;
  }
  const rawList = Array.isArray(raw) ? raw : raw.split(',');
  const normalized = Array.from(
    new Set(rawList.map(item => normalizeKindToken(item)).filter(Boolean))
  );
  return normalized.length > 0 ? normalized : null;
}

const KIND_SORT_ORDER: Record<string, number> = {
  component: 0,
  hook: 1,
  guide: 2,
  utility: 3,
  function: 4,
  class: 5
};

export async function listDocs(options: ListDocsOptions = {}): Promise<ListDocsResult> {
  const {index, resolution, getSliceDir, getSearchRecords} = await loadQueryContext(options);
  const library = options.library ?? null;
  const kindFilter = parseKindFilters(options.kind);
  const kindSet = kindFilter ? new Set(kindFilter) : null;
  const limit =
    options.limit !== undefined ? Math.max(1, Math.min(options.limit, 1000)) : undefined;
  const defaultLibrary = options.defaultLibrary || 's2';

  const entries: ListEntryItem[] = [];
  const usedSnapshots = new Set<string>();
  const countsByLibrary: Record<string, number> = {};
  const countsByKind: Record<string, number> = {};

  for (const prov of Object.values(resolution.packages)) {
    if (library) {
      const candidatePkgs = LIBRARY_TO_PACKAGES[library] || [];
      if (candidatePkgs.length > 0 && !candidatePkgs.includes(prov.packageName)) {
        continue;
      }
    }
    const sliceDir = await getSliceDir(prov);
    const records = getSearchRecords(sliceDir);
    for (const rec of records) {
      if (library && rec.library !== library) {
        continue;
      }
      if (kindSet && !kindSet.has(normalizeKindToken(rec.kind))) {
        continue;
      }
      usedSnapshots.add(prov.snapshotId);
      countsByLibrary[rec.library] = (countsByLibrary[rec.library] || 0) + 1;
      countsByKind[rec.kind] = (countsByKind[rec.kind] || 0) + 1;
      entries.push({
        id: rec.id,
        title: rec.title,
        kind: rec.kind,
        library: rec.library,
        summary: rec.summary,
        exports: (rec.exports || []).slice(0, 8),
        sourceUrl: rec.sourceUrl,
        provenance: {
          packageName: prov.packageName,
          packageVersion: prov.packageVersion,
          snapshotId: prov.snapshotId,
          exactMatch: prov.exactMatch
        }
      });
    }
  }

  entries.sort((a, b) => {
    const aLibRank = a.library === defaultLibrary ? 0 : 1;
    const bLibRank = b.library === defaultLibrary ? 0 : 1;
    if (aLibRank !== bLibRank) {
      return aLibRank - bLibRank;
    }
    if (a.library !== b.library) {
      return a.library.localeCompare(b.library);
    }
    const aKindRank = KIND_SORT_ORDER[a.kind.toLowerCase()] ?? 99;
    const bKindRank = KIND_SORT_ORDER[b.kind.toLowerCase()] ?? 99;
    if (aKindRank !== bKindRank) {
      return aKindRank - bKindRank;
    }
    if (a.kind !== b.kind) {
      return a.kind.localeCompare(b.kind);
    }
    return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });

  const totalCount = entries.length;
  const visibleEntries = limit !== undefined ? entries.slice(0, limit) : entries;
  const truncated = visibleEntries.length < totalCount;

  const warnings = warningsForPackages(
    resolution,
    library ? candidatePackagesForLookup(library, '') : Object.keys(resolution.packages)
  );
  const coverageWarning =
    library === 'react-stately' ? getStatelyCoverageWarning(resolution) : undefined;
  if (coverageWarning && !warnings.includes(coverageWarning)) {
    warnings.push(coverageWarning);
  }

  return {
    apiVersion: API_VERSION,
    libraryFilter: library,
    kindFilter,
    totalCount,
    truncated,
    countsByLibrary,
    countsByKind,
    snapshots: collectEnvelopeSnapshots(index, usedSnapshots),
    resolution,
    warnings,
    entries: visibleEntries
  };
}

export interface ListVersionsOptions {
  cacheDir?: string;
  snapshotSource?: string;
  offline?: boolean;
  refresh?: boolean;
  library?: LibraryId;
  packageName?: string;
  defaultLibrary?: LibraryId;
}

export async function listVersions(options: ListVersionsOptions = {}): Promise<ListVersionsResult> {
  const index = await loadSnapshotIndex({
    cacheDir: options.cacheDir,
    snapshotSource: options.snapshotSource,
    offline: options.offline,
    forceRefreshIndex: options.refresh
  });
  const libraryFilter = options.library ?? null;
  const packageFilter = options.packageName?.trim() || null;
  const defaultLibrary = options.defaultLibrary || 's2';
  const defaultPkgs = new Set(LIBRARY_TO_PACKAGES[defaultLibrary] || []);
  const libraryPkgs = libraryFilter ? new Set(LIBRARY_TO_PACKAGES[libraryFilter] || []) : null;

  const allPkgNames = new Set<string>([
    ...Object.keys(index.packages || {}),
    ...Object.keys(index.latest || {})
  ]);
  for (const channelMap of Object.values(index.channels || {})) {
    for (const pkgName of Object.keys(channelMap || {})) {
      allPkgNames.add(pkgName);
    }
  }

  const filteredPkgNames = Array.from(allPkgNames)
    .filter(pkgName => {
      if (packageFilter && pkgName !== packageFilter) {
        return false;
      }
      if (libraryPkgs && !libraryPkgs.has(pkgName)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aDefault = defaultPkgs.has(a) ? 0 : 1;
      const bDefault = defaultPkgs.has(b) ? 0 : 1;
      if (aDefault !== bDefault) {
        return aDefault - bDefault;
      }
      return a.localeCompare(b);
    });

  const packages: PackageVersionsSummary[] = filteredPkgNames.map(pkgName => {
    const versionMap = index.packages[pkgName] || {};
    const versions: PublishedVersionInfo[] = Object.keys(versionMap)
      .sort(compareSemverDesc)
      .map(ver => {
        const ptr = versionMap[ver];
        return {
          version: ver,
          snapshotId: ptr.snapshotId,
          docRevision: ptr.docRevision,
          entryCount: ptr.entryCount,
          verifiedEquivalentPatches: [...(ptr.verifiedEquivalentPatches || [])].sort(
            compareSemverDesc
          )
        };
      });

    const channels: PublishedChannelInfo[] = [];
    for (const [channelName, channelMap] of Object.entries(index.channels || {}).sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      const ptr = channelMap?.[pkgName];
      if (ptr) {
        channels.push({
          channel: channelName,
          version: ptr.packageVersion,
          snapshotId: ptr.snapshotId,
          docRevision: ptr.docRevision,
          entryCount: ptr.entryCount
        });
      }
    }

    return {
      packageName: pkgName,
      latest: index.latest[pkgName] || null,
      versions,
      channels
    };
  });

  return {
    apiVersion: API_VERSION,
    updatedAt: index.updatedAt,
    libraryFilter,
    packageFilter,
    packages
  };
}
