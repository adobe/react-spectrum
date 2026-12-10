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
  IconsDocsResult,
  IllustrationStyleFilter,
  PrefetchDocsResult,
  TokensDocsResult
} from '../types.js';
import {collectEnvelopeSnapshots, loadQueryContext, warningsForPackages} from './shared.js';
import {formatIconsMarkdown, formatTokensMarkdown} from '../format.js';
import {loadSnapshotManifest, readSliceS2Assets, resolveDefaultCacheDir} from '../cache.js';
import path from 'node:path';

export interface QueryTokensOptions extends CommonQueryOptions {
  query?: string;
  propertyFilter?: string;
  limit?: number;
}

function rankTokenPropertyName(propName: string, needles: string[]): number {
  if (needles.length === 0) {
    return 3;
  }
  const lower = propName.toLowerCase();
  let best = 3;
  for (const needle of needles) {
    if (lower === needle) {
      return 0;
    }
    if (lower.startsWith(needle)) {
      best = Math.min(best, 1);
    } else if (lower.includes(needle)) {
      best = Math.min(best, 2);
    }
  }
  return best;
}

export async function queryTokens(options: QueryTokensOptions = {}): Promise<TokensDocsResult> {
  const {index, resolution, getSliceDir} = await loadQueryContext(options, {defaultLibrary: 's2'});
  const s2Prov = resolution.packages['@react-spectrum/s2'];
  if (!s2Prov) {
    throw new AgentDocsError(
      'ERR_SNAPSHOT_NOT_FOUND',
      `'@react-spectrum/s2' is not installed in '${resolution.cwd}'. Pass --version @react-spectrum/s2@latest to inspect S2 tokens outside an S2 project.`,
      EXIT_CODES.NOT_FOUND
    );
  }

  const sliceDir = await getSliceDir(s2Prov);
  const assets = readSliceS2Assets(sliceDir);
  if (!assets) {
    throw new AgentDocsError(
      'ERR_SNAPSHOT_NOT_FOUND',
      `S2 token metadata is not available in snapshot '${s2Prov.snapshotId}'.`,
      EXIT_CODES.NOT_FOUND
    );
  }

  const propNeedle = options.propertyFilter?.toLowerCase() || null;
  // Every word must hit the property (name, category, description) or all non-property words
  // must intersect on a single value, so "blue background" finds blue values of `backgroundColor`
  // and "blue 100" finds `blue-100` instead of `red-100`.
  const queryWords = (options.query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const matchedProps: TokensDocsResult['properties'] = [];
  const spacingScale = assets.styleMacro?.spacingScale ?? {};

  for (const [categoryName, catMap] of Object.entries(assets.styleMacro?.categories || {})) {
    for (const [propName, def] of Object.entries(catMap || {})) {
      if (
        propNeedle &&
        propName.toLowerCase() !== propNeedle &&
        !propName.toLowerCase().includes(propNeedle)
      ) {
        continue;
      }
      const spacingValues = (def.additionalTypes || []).flatMap(type => {
        const scale = spacingScale[type];
        return Array.isArray(scale) ? scale : [];
      });
      const allValues = [...new Set([...(def.values || []), ...spacingValues].map(String))];
      const desc = def.description || `${categoryName} style macro property`;
      let matchingValues = allValues;
      if (queryWords.length > 0) {
        const haystack = `${propName}\n${categoryName}\n${desc}`.toLowerCase();
        const valueWords = queryWords.filter(w => !haystack.includes(w));
        if (valueWords.length > 0) {
          matchingValues = allValues.filter(v => {
            const lower = v.toLowerCase();
            return valueWords.every(w => lower.includes(w));
          });
        } else {
          const allWordValHits = allValues.filter(v => {
            const lower = v.toLowerCase();
            return queryWords.every(w => lower.includes(w));
          });
          matchingValues = allWordValHits.length > 0 ? allWordValHits : allValues;
        }
        if (matchingValues.length === 0) {
          continue;
        }
      }
      matchedProps.push({
        property: propName,
        description: desc,
        matchedValues: matchingValues.slice(0, 40),
        matchingValueCount: matchingValues.length,
        totalValueCount: allValues.length
      });
    }
  }

  const rankNeedles = propNeedle ? [propNeedle] : queryWords;
  matchedProps.sort((a, b) => {
    const rankDiff =
      rankTokenPropertyName(a.property, rankNeedles) -
      rankTokenPropertyName(b.property, rankNeedles);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    if (a.property.length !== b.property.length) {
      return a.property.length - b.property.length;
    }
    return a.property.localeCompare(b.property);
  });

  const totalMatchedProperties = matchedProps.length;
  const limitedProps =
    options.limit !== undefined ? matchedProps.slice(0, options.limit) : matchedProps;

  return {
    apiVersion: API_VERSION,
    query: options.query || null,
    propertyFilter: options.propertyFilter || null,
    totalMatchedProperties,
    provenance: {
      packageName: s2Prov.packageName,
      packageVersion: s2Prov.packageVersion,
      snapshotId: s2Prov.snapshotId,
      exactMatch: s2Prov.exactMatch
    },
    snapshots: collectEnvelopeSnapshots(index, [s2Prov.snapshotId]),
    resolution,
    warnings: warningsForPackages(resolution, [s2Prov.packageName]),
    properties: limitedProps,
    markdown: formatTokensMarkdown({
      packageName: s2Prov.packageName,
      packageVersion: s2Prov.packageVersion,
      query: options.query,
      propertyFilter: options.propertyFilter,
      properties: limitedProps,
      totalMatchedProperties,
      limit: options.limit
    })
  };
}

export interface QueryIconsOptions extends CommonQueryOptions {
  terms: string | string[];
  illustrations?: boolean;
  illustrationStyle?: IllustrationStyleFilter;
}

function matchesIllustrationStyle(canonicalId: string, style: IllustrationStyleFilter): boolean {
  if (style === 'linear') {
    return canonicalId.startsWith('linear/');
  }
  if (style === 'gradient') {
    return canonicalId.startsWith('gradient/');
  }
  if (style === 'gradient1') {
    return canonicalId.startsWith('gradient/generic1/');
  }
  if (style === 'gradient2') {
    return canonicalId.startsWith('gradient/generic2/');
  }
  return true;
}

export async function queryIcons(options: QueryIconsOptions): Promise<IconsDocsResult> {
  if (options.illustrationStyle && !options.illustrations) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      "Illustration style filter ('--style' / 'style') can only be used when searching illustrations ('--illustrations' / kind: 'illustrations').",
      EXIT_CODES.INVALID_ARGS
    );
  }
  const rawTerms = Array.isArray(options.terms) ? options.terms : [options.terms];
  const normalized = Array.from(
    new Set(
      rawTerms
        .flatMap(t => String(t || '').split(/[\s,]+/))
        .map(t => t.trim().toLowerCase())
        .filter(Boolean)
    )
  );
  if (normalized.length === 0) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide at least one search term for icons or illustrations.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  const {index, resolution, getSliceDir} = await loadQueryContext(options, {defaultLibrary: 's2'});
  const s2Prov = resolution.packages['@react-spectrum/s2'];
  if (!s2Prov) {
    throw new AgentDocsError(
      'ERR_SNAPSHOT_NOT_FOUND',
      `'@react-spectrum/s2' is not installed in '${resolution.cwd}'. Pass --version @react-spectrum/s2@latest to search S2 icons.`,
      EXIT_CODES.NOT_FOUND
    );
  }

  const sliceDir = await getSliceDir(s2Prov);
  const assets = readSliceS2Assets(sliceDir);
  if (!assets) {
    throw new AgentDocsError(
      'ERR_SNAPSHOT_NOT_FOUND',
      `S2 icon metadata is not available in snapshot '${s2Prov.snapshotId}'.`,
      EXIT_CODES.NOT_FOUND
    );
  }

  const kind = options.illustrations ? 'illustrations' : 'icons';
  const illustrationSubpaths = new Map<string, string>();
  const allNames = options.illustrations
    ? (assets.illustrations || [])
        .map(item => {
          const canonicalId = item.id.includes('/')
            ? item.id
            : item.subpath.replace(/^@react-spectrum\/s2\/illustrations\//, '') || item.id;
          illustrationSubpaths.set(canonicalId, item.subpath);
          return canonicalId;
        })
        .filter(
          canonicalId =>
            !options.illustrationStyle ||
            matchesIllustrationStyle(canonicalId, options.illustrationStyle)
        )
    : assets.icons || [];
  const aliases: Record<string, string[]> = options.illustrations ? {} : assets.iconAliases || {};
  const nameSet = new Set(allNames);
  // Lower rank sorts first: exact name, alias target, name prefix, then any substring match.
  const matches = new Map<string, number>();
  const matchedTerms = new Set<string>();
  const addMatch = (name: string, rank: number, term: string) => {
    matches.set(name, Math.min(rank, matches.get(name) ?? rank));
    matchedTerms.add(term);
  };

  for (const name of allNames) {
    const lower = name.toLowerCase();
    const baseLower = options.illustrations ? path.posix.basename(name).toLowerCase() : lower;
    for (const term of normalized) {
      if (lower === term || baseLower === term) {
        addMatch(name, 0, term);
      } else if (lower.startsWith(term) || baseLower.startsWith(term)) {
        addMatch(name, 2, term);
      } else if (lower.includes(term)) {
        addMatch(name, 3, term);
      }
    }
  }
  for (const [alias, targets] of Object.entries(aliases)) {
    const aliasLower = alias.toLowerCase();
    const knownTargets = targets.filter(target => nameSet.has(target));
    for (const term of normalized) {
      const aliasMatchesTerm =
        aliasLower === term ||
        (term.length >= 2 && aliasLower.includes(term)) ||
        (aliasLower.length >= 3 && term.includes(aliasLower));
      if (aliasMatchesTerm) {
        for (const target of knownTargets) {
          addMatch(target, 1, term);
        }
      }
    }
  }

  const sortedMatches = Array.from(matches.keys()).sort(
    (a, b) => matches.get(a)! - matches.get(b)! || a.localeCompare(b)
  );
  const unmatchedTerms = normalized.filter(term => !matchedTerms.has(term));
  const sampleName = sortedMatches[0];
  let importExample = '';
  if (sampleName) {
    const subpath = options.illustrations
      ? illustrationSubpaths.get(sampleName)
      : `@react-spectrum/s2/icons/${sampleName}`;
    if (subpath) {
      const rawIdentifier = path.posix.basename(sampleName).replace(/[^A-Za-z0-9_$]/g, '');
      const fallbackPrefix = options.illustrations ? 'Illustration' : 'Icon';
      const importIdentifier =
        !rawIdentifier || /^[0-9]/.test(rawIdentifier)
          ? `${fallbackPrefix}${rawIdentifier}`
          : rawIdentifier;
      importExample = `import ${importIdentifier} from '${subpath}';`;
    }
  }

  return {
    apiVersion: API_VERSION,
    terms: normalized,
    assetKind: kind,
    ...(options.illustrationStyle ? {styleFilter: options.illustrationStyle} : {}),
    provenance: {
      packageName: s2Prov.packageName,
      packageVersion: s2Prov.packageVersion,
      snapshotId: s2Prov.snapshotId,
      exactMatch: s2Prov.exactMatch
    },
    snapshots: collectEnvelopeSnapshots(index, [s2Prov.snapshotId]),
    resolution,
    warnings: warningsForPackages(resolution, [s2Prov.packageName]),
    matches: sortedMatches,
    unmatchedTerms,
    importExample,
    markdown: formatIconsMarkdown({
      packageName: s2Prov.packageName,
      packageVersion: s2Prov.packageVersion,
      illustrations: Boolean(options.illustrations),
      illustrationStyle: options.illustrationStyle,
      totalCount: allNames.length,
      terms: normalized,
      matches: sortedMatches,
      unmatchedTerms,
      importExample
    })
  };
}

export async function prefetchDocs(options: CommonQueryOptions = {}): Promise<PrefetchDocsResult> {
  const cacheDir = resolveDefaultCacheDir(options.cacheDir);
  const {index, resolution, getSliceDir} = await loadQueryContext(
    {...options, cacheDir},
    {forceRefreshIndex: !options.offline}
  );
  const prefetchedSlices: PrefetchDocsResult['prefetchedSlices'] = [];

  for (const snapshotId of new Set(
    Object.values(resolution.packages).map(prov => prov.snapshotId)
  )) {
    const snapshot = index.snapshots[snapshotId];
    if (!snapshot) {
      throw new AgentDocsError(
        'ERR_SNAPSHOT_NOT_FOUND',
        `Unknown snapshot '${snapshotId}'.`,
        EXIT_CODES.NOT_FOUND
      );
    }
    await loadSnapshotManifest(snapshot, {...options, cacheDir});
  }
  for (const prov of Object.values(resolution.packages)) {
    const localDir = await getSliceDir(prov);
    prefetchedSlices.push({
      packageName: prov.packageName,
      packageVersion: prov.packageVersion,
      snapshotId: prov.snapshotId,
      sliceSha256: prov.sliceSha256,
      localDir
    });
  }

  return {
    apiVersion: API_VERSION,
    cacheDir,
    resolution,
    warnings: [...resolution.warnings],
    prefetchedSlices
  };
}
