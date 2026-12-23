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
  API_VERSION,
  CatalogEntryIR,
  CommonQueryOptions,
  DiffCatalogChangedSummary,
  DiffCatalogEntrySummary,
  DiffDocsResult,
  DiffEntryProvenance,
  DiffEntryResult,
  DiffExportResult,
  DiffMemberChange,
  DocWarning,
  ExportApiIR,
  LibraryId,
  PropIR,
  RenderPropIR,
  ResolutionState,
  ResolvedPackageProvenance,
  SearchIndexRecord
} from '../types.js';
import {
  collectEnvelopeSnapshots,
  createSliceContext,
  deduplicateWarnings,
  openSliceForProvenance
} from './shared.js';
import {LIBRARY_TO_PACKAGES, resolveWorkspace} from '../resolver.js';
import {loadSnapshotIndex, readSliceEntryBySlug, readSliceSearchIndex} from '../cache.js';
import {readDocsWithContext} from './read.js';

export interface DiffDocsOptions extends CommonQueryOptions {
  ids?: string[];
  fromVersion?: string;
  toVersion?: string;
  library?: LibraryId;
  includeDocs?: boolean;
}

interface DiffableMember {
  name: string;
  type: string;
  deprecated?: boolean;
  deprecationMessage?: string;
}

function diffNamedMembers<T extends DiffableMember>(
  beforeList: T[],
  afterList: T[],
  compareSpecific: (before: T, after: T, changes: string[]) => void,
  snapshotMember: (member: T) => DiffMemberChange['before']
): {added: T[]; removed: T[]; changed: DiffMemberChange[]} {
  const beforeMap = new Map(beforeList.map(m => [m.name, m]));
  const afterMap = new Map(afterList.map(m => [m.name, m]));
  const added: T[] = [];
  const removed: T[] = [];
  const changed: DiffMemberChange[] = [];

  for (const [name, after] of afterMap) {
    const before = beforeMap.get(name);
    if (!before) {
      added.push(after);
      continue;
    }
    const changes: string[] = [];
    if (before.type !== after.type) {
      changes.push(`type: \`${before.type}\` → \`${after.type}\``);
    }
    compareSpecific(before, after, changes);
    if (Boolean(before.deprecated) !== Boolean(after.deprecated)) {
      if (after.deprecated) {
        changes.push(
          after.deprecationMessage ? `deprecated (${after.deprecationMessage})` : 'deprecated'
        );
      } else {
        changes.push('undeprecated');
      }
    }
    if (changes.length > 0) {
      changed.push({
        name,
        changes,
        before: snapshotMember(before),
        after: snapshotMember(after)
      });
    }
  }

  for (const [name, before] of beforeMap) {
    if (!afterMap.has(name)) {
      removed.push(before);
    }
  }

  added.sort((a, b) => a.name.localeCompare(b.name));
  removed.sort((a, b) => a.name.localeCompare(b.name));
  changed.sort((a, b) => a.name.localeCompare(b.name));
  return {added, removed, changed};
}

function diffPropList(
  beforeList: PropIR[],
  afterList: PropIR[]
): {added: PropIR[]; removed: PropIR[]; changed: DiffMemberChange[]} {
  return diffNamedMembers(
    beforeList,
    afterList,
    (before, after, changes) => {
      if (Boolean(before.required) !== Boolean(after.required)) {
        changes.push(
          after.required ? 'required: optional → required' : 'required: required → optional'
        );
      }
      if ((before.defaultValue ?? '') !== (after.defaultValue ?? '')) {
        if (before.defaultValue && after.defaultValue) {
          changes.push(`default: \`${before.defaultValue}\` → \`${after.defaultValue}\``);
        } else if (after.defaultValue) {
          changes.push(`default added: \`${after.defaultValue}\``);
        } else {
          changes.push(`default removed: \`${before.defaultValue}\``);
        }
      }
    },
    m => ({
      type: m.type,
      required: m.required,
      defaultValue: m.defaultValue,
      deprecated: m.deprecated,
      deprecationMessage: m.deprecationMessage
    })
  );
}

function diffRenderPropList(
  beforeList: RenderPropIR[],
  afterList: RenderPropIR[]
): {added: RenderPropIR[]; removed: RenderPropIR[]; changed: DiffMemberChange[]} {
  return diffNamedMembers(
    beforeList,
    afterList,
    (before, after, changes) => {
      if ((before.selector ?? '') !== (after.selector ?? '')) {
        changes.push(
          `selector: \`${before.selector || 'none'}\` → \`${after.selector || 'none'}\``
        );
      }
    },
    m => ({
      type: m.type,
      selector: m.selector,
      deprecated: m.deprecated,
      deprecationMessage: m.deprecationMessage
    })
  );
}

function diffStringSets(
  beforeList: string[],
  afterList: string[]
): {added: string[]; removed: string[]} {
  const beforeSet = new Set(beforeList);
  const afterSet = new Set(afterList);
  const added = [...afterSet].filter(x => !beforeSet.has(x)).sort();
  const removed = [...beforeSet].filter(x => !afterSet.has(x)).sort();
  return {added, removed};
}

function diffCatalogEntries(
  requestedId: string,
  fromEntry: CatalogEntryIR | null,
  fromProv: DiffEntryProvenance | undefined,
  toEntry: CatalogEntryIR | null,
  toProv: DiffEntryProvenance | undefined
): DiffEntryResult {
  if (!fromEntry && !toEntry) {
    return {
      requestedId,
      id: requestedId,
      status: 'not-found',
      imports: {added: [], removed: []},
      exports: {added: [], removed: [], changed: []},
      sections: {added: [], removed: []}
    };
  }

  if (!fromEntry && toEntry) {
    return {
      requestedId,
      id: toEntry.id,
      title: toEntry.title,
      kind: toEntry.kind,
      status: 'added',
      to: toProv,
      imports: {added: [...(toEntry.imports || [])].sort(), removed: []},
      exports: {
        added: (toEntry.exports || [])
          .map(e => ({name: e.name, exportKind: e.exportKind}))
          .sort((a, b) => a.name.localeCompare(b.name)),
        removed: [],
        changed: []
      },
      sections: {
        added: (toEntry.sections || []).map(s => s.heading).filter(Boolean),
        removed: []
      }
    };
  }

  if (fromEntry && !toEntry) {
    return {
      requestedId,
      id: fromEntry.id,
      title: fromEntry.title,
      kind: fromEntry.kind,
      status: 'removed',
      from: fromProv,
      imports: {added: [], removed: [...(fromEntry.imports || [])].sort()},
      exports: {
        added: [],
        removed: (fromEntry.exports || [])
          .map(e => ({name: e.name, exportKind: e.exportKind}))
          .sort((a, b) => a.name.localeCompare(b.name)),
        changed: []
      },
      sections: {
        added: [],
        removed: (fromEntry.sections || []).map(s => s.heading).filter(Boolean)
      }
    };
  }

  const before = fromEntry!;
  const after = toEntry!;
  const importsDiff = diffStringSets(before.imports || [], after.imports || []);
  const sectionsDiff = diffStringSets(
    (before.sections || []).map(s => s.heading).filter(Boolean),
    (after.sections || []).map(s => s.heading).filter(Boolean)
  );

  const beforeExports = new Map((before.exports || []).map(e => [e.name, e]));
  const afterExports = new Map((after.exports || []).map(e => [e.name, e]));
  const addedExports: Array<{name: string; exportKind: ExportApiIR['exportKind']}> = [];
  const removedExports: Array<{name: string; exportKind: ExportApiIR['exportKind']}> = [];
  const changedExports: DiffExportResult[] = [];

  for (const [name, afterExp] of afterExports) {
    const beforeExp = beforeExports.get(name);
    if (!beforeExp) {
      addedExports.push({name: afterExp.name, exportKind: afterExp.exportKind});
      continue;
    }
    const propsDiff = diffPropList(beforeExp.props || [], afterExp.props || []);
    const eventsDiff = diffPropList(beforeExp.events || [], afterExp.events || []);
    const renderPropsDiff = diffRenderPropList(
      beforeExp.renderProps || [],
      afterExp.renderProps || []
    );
    const slotsDiff = diffStringSets(beforeExp.slots || [], afterExp.slots || []);
    const hasExportChanges =
      propsDiff.added.length > 0 ||
      propsDiff.removed.length > 0 ||
      propsDiff.changed.length > 0 ||
      eventsDiff.added.length > 0 ||
      eventsDiff.removed.length > 0 ||
      eventsDiff.changed.length > 0 ||
      renderPropsDiff.added.length > 0 ||
      renderPropsDiff.removed.length > 0 ||
      renderPropsDiff.changed.length > 0 ||
      slotsDiff.added.length > 0 ||
      slotsDiff.removed.length > 0;
    if (hasExportChanges) {
      changedExports.push({
        name: afterExp.name,
        exportKind: afterExp.exportKind,
        addedProps: propsDiff.added,
        removedProps: propsDiff.removed,
        changedProps: propsDiff.changed,
        addedEvents: eventsDiff.added,
        removedEvents: eventsDiff.removed,
        changedEvents: eventsDiff.changed,
        addedRenderProps: renderPropsDiff.added,
        removedRenderProps: renderPropsDiff.removed,
        changedRenderProps: renderPropsDiff.changed,
        addedSlots: slotsDiff.added,
        removedSlots: slotsDiff.removed
      });
    }
  }

  for (const [name, beforeExp] of beforeExports) {
    if (!afterExports.has(name)) {
      removedExports.push({name: beforeExp.name, exportKind: beforeExp.exportKind});
    }
  }

  addedExports.sort((a, b) => a.name.localeCompare(b.name));
  removedExports.sort((a, b) => a.name.localeCompare(b.name));
  changedExports.sort((a, b) => a.name.localeCompare(b.name));

  const hasChanges =
    importsDiff.added.length > 0 ||
    importsDiff.removed.length > 0 ||
    addedExports.length > 0 ||
    removedExports.length > 0 ||
    changedExports.length > 0 ||
    sectionsDiff.added.length > 0 ||
    sectionsDiff.removed.length > 0;

  return {
    requestedId,
    id: after.id,
    title: after.title,
    kind: after.kind,
    status: hasChanges ? 'changed' : 'unchanged',
    from: fromProv,
    to: toProv,
    imports: importsDiff,
    exports: {
      added: addedExports,
      removed: removedExports,
      changed: changedExports
    },
    sections: sectionsDiff
  };
}

function summarizeResolutionPackages(
  resolution: ResolutionState,
  filterPkgs?: Set<string>
): Record<string, {packageVersion: string; snapshotId: string; exactMatch: boolean}> {
  const out: Record<string, {packageVersion: string; snapshotId: string; exactMatch: boolean}> = {};
  for (const [pkg, prov] of Object.entries(resolution.packages)) {
    if (filterPkgs && !filterPkgs.has(pkg)) {
      continue;
    }
    out[pkg] = {
      packageVersion: prov.packageVersion,
      snapshotId: prov.snapshotId,
      exactMatch: prov.exactMatch
    };
  }
  return out;
}

export async function diffDocs(options: DiffDocsOptions = {}): Promise<DiffDocsResult> {
  const ids = (options.ids || []).map(id => id.trim()).filter(Boolean);
  const fromSpec = options.fromVersion?.trim() || 'workspace';
  const toOverride = options.toVersion?.trim() || (options.fromVersion ? undefined : 'latest');
  const toSpec = toOverride || 'workspace';

  const baseResolveOptions: CommonQueryOptions = {
    cwd: options.cwd,
    cacheDir: options.cacheDir,
    snapshotSource: options.snapshotSource,
    offline: options.offline,
    allowLatestFallback: options.allowLatestFallback,
    strictVersion: options.strictVersion,
    defaultLibrary: options.defaultLibrary
  };

  const indexWarnings: DocWarning[] = [];
  const index = await loadSnapshotIndex({
    cacheDir: options.cacheDir,
    snapshotSource: options.snapshotSource,
    offline: options.offline,
    forceRefreshIndex: options.refresh,
    warnings: indexWarnings
  });

  const [fromResolution, toResolution] = await Promise.all([
    resolveWorkspace({...baseResolveOptions, versionOverride: options.fromVersion, refresh: false}),
    resolveWorkspace({...baseResolveOptions, versionOverride: toOverride, refresh: false})
  ]);

  const usedSnapshotIds = new Set<string>();
  const usedPackages = new Set<string>();

  if (ids.length > 0) {
    const [fromRead, toRead] = await Promise.all([
      readDocsWithContext(
        {
          ...baseResolveOptions,
          resolution: fromResolution,
          ids,
          sections: ['all'],
          includeDeprecated: true
        },
        createSliceContext(index, fromResolution, baseResolveOptions)
      ),
      readDocsWithContext(
        {
          ...baseResolveOptions,
          resolution: toResolution,
          ids,
          sections: ['all'],
          includeDeprecated: true
        },
        createSliceContext(index, toResolution, baseResolveOptions)
      )
    ]);

    const entryDiffs: DiffEntryResult[] = [];
    for (let i = 0; i < ids.length; i++) {
      const requestedId = ids[i];
      const fromItem = fromRead.results[i];
      const toItem = toRead.results[i];
      const fromOk = fromItem && fromItem.ok ? fromItem : null;
      const toOk = toItem && toItem.ok ? toItem : null;

      if (fromOk) {
        usedSnapshotIds.add(fromOk.provenance.snapshotId);
        usedPackages.add(fromOk.provenance.packageName);
      }
      if (toOk) {
        usedSnapshotIds.add(toOk.provenance.snapshotId);
        usedPackages.add(toOk.provenance.packageName);
      }

      if (!fromOk && !toOk) {
        const fromSuggestions = fromItem && !fromItem.ok ? fromItem.error.suggestions || [] : [];
        const toSuggestions = toItem && !toItem.ok ? toItem.error.suggestions || [] : [];
        const mergedSuggestions = Array.from(new Set([...toSuggestions, ...fromSuggestions])).slice(
          0,
          6
        );
        entryDiffs.push({
          requestedId,
          id: requestedId,
          status: 'not-found',
          imports: {added: [], removed: []},
          exports: {added: [], removed: [], changed: []},
          sections: {added: [], removed: []},
          error: {
            code: 'ERR_ENTRY_NOT_FOUND',
            message: `Document '${requestedId}' was not found in either ${fromSpec} or ${toSpec}.`,
            ...(mergedSuggestions.length > 0 ? {suggestions: mergedSuggestions} : {})
          }
        });
        continue;
      }

      const fromProv: DiffEntryProvenance | undefined = fromOk
        ? {
            packageName: fromOk.provenance.packageName,
            packageVersion: fromOk.provenance.packageVersion,
            snapshotId: fromOk.provenance.snapshotId,
            exactMatch: fromOk.provenance.exactMatch
          }
        : undefined;
      const toProv: DiffEntryProvenance | undefined = toOk
        ? {
            packageName: toOk.provenance.packageName,
            packageVersion: toOk.provenance.packageVersion,
            snapshotId: toOk.provenance.snapshotId,
            exactMatch: toOk.provenance.exactMatch
          }
        : undefined;

      entryDiffs.push(
        diffCatalogEntries(
          requestedId,
          fromOk?.entry ?? null,
          fromProv,
          toOk?.entry ?? null,
          toProv
        )
      );
    }

    const pkgFilter = usedPackages.size > 0 ? usedPackages : undefined;
    const warnings = deduplicateWarnings([
      ...indexWarnings,
      ...fromRead.warnings,
      ...toRead.warnings
    ]);
    return {
      apiVersion: API_VERSION,
      mode: 'entries',
      libraryFilter: options.library ?? null,
      from: {
        spec: fromSpec,
        packages: summarizeResolutionPackages(fromResolution, pkgFilter)
      },
      to: {
        spec: toSpec,
        packages: summarizeResolutionPackages(toResolution, pkgFilter)
      },
      fromResolution,
      toResolution,
      snapshots: collectEnvelopeSnapshots(index, usedSnapshotIds),
      warnings,
      entryDiffs
    };
  }

  // Catalog-level diff mode
  const defaultLibrary = options.defaultLibrary || 's2';
  const defaultPkgs = LIBRARY_TO_PACKAGES[defaultLibrary] || [];
  const hasDefaultInEither = defaultPkgs.some(
    pkg => Boolean(fromResolution.packages[pkg]) || Boolean(toResolution.packages[pkg])
  );
  const libraryFilter: LibraryId | null =
    options.library ?? (hasDefaultInEither ? defaultLibrary : null);

  const allowedPackages = libraryFilter ? new Set(LIBRARY_TO_PACKAGES[libraryFilter] || []) : null;

  async function loadCatalogRecords(
    resolution: ResolutionState
  ): Promise<
    Map<string, {record: SearchIndexRecord; sliceDir: string; prov: ResolvedPackageProvenance}>
  > {
    const map = new Map<
      string,
      {record: SearchIndexRecord; sliceDir: string; prov: ResolvedPackageProvenance}
    >();
    for (const [pkg, prov] of Object.entries(resolution.packages)) {
      if (allowedPackages && !allowedPackages.has(pkg)) {
        continue;
      }
      usedSnapshotIds.add(prov.snapshotId);
      usedPackages.add(pkg);
      const sliceDir = await openSliceForProvenance(prov, index, baseResolveOptions);
      for (const rec of readSliceSearchIndex(sliceDir)) {
        if (libraryFilter && rec.library !== libraryFilter) {
          continue;
        }
        map.set(rec.id, {record: rec, sliceDir, prov});
      }
    }
    return map;
  }

  const [fromCatalog, toCatalog] = await Promise.all([
    loadCatalogRecords(fromResolution),
    loadCatalogRecords(toResolution)
  ]);

  const addedEntries: DiffCatalogEntrySummary[] = [];
  const removedEntries: DiffCatalogEntrySummary[] = [];
  const changedEntries: DiffCatalogChangedSummary[] = [];
  let unchangedCount = 0;
  let docsOnlyChangedCount = 0;

  for (const [id, toInfo] of toCatalog) {
    const fromInfo = fromCatalog.get(id);
    if (!fromInfo) {
      addedEntries.push({
        id,
        title: toInfo.record.title,
        kind: toInfo.record.kind,
        summary: toInfo.record.summary
      });
      continue;
    }

    const fromLoaded = readSliceEntryBySlug(
      fromInfo.sliceDir,
      fromInfo.record.library,
      fromInfo.record.slug
    );
    const toLoaded = readSliceEntryBySlug(
      toInfo.sliceDir,
      toInfo.record.library,
      toInfo.record.slug
    );
    if (!fromLoaded || !toLoaded) {
      unchangedCount++;
      continue;
    }

    const entryDiff = diffCatalogEntries(
      id,
      fromLoaded.entry,
      {
        packageName: fromInfo.prov.packageName,
        packageVersion: fromInfo.prov.packageVersion,
        snapshotId: fromInfo.prov.snapshotId,
        exactMatch: fromInfo.prov.exactMatch
      },
      toLoaded.entry,
      {
        packageName: toInfo.prov.packageName,
        packageVersion: toInfo.prov.packageVersion,
        snapshotId: toInfo.prov.snapshotId,
        exactMatch: toInfo.prov.exactMatch
      }
    );

    if (entryDiff.status !== 'changed') {
      unchangedCount++;
      continue;
    }

    const hasApiChanges =
      entryDiff.exports.added.length > 0 ||
      entryDiff.exports.removed.length > 0 ||
      entryDiff.exports.changed.length > 0;

    if (!hasApiChanges && !options.includeDocs) {
      docsOnlyChangedCount++;
      continue;
    }

    let addedProps = 0;
    let removedProps = 0;
    let changedProps = 0;
    let newlyDeprecated = 0;
    for (const exp of entryDiff.exports.changed) {
      addedProps += exp.addedProps.length + exp.addedEvents.length + exp.addedRenderProps.length;
      removedProps +=
        exp.removedProps.length + exp.removedEvents.length + exp.removedRenderProps.length;
      const allChanged = [...exp.changedProps, ...exp.changedEvents, ...exp.changedRenderProps];
      changedProps += allChanged.length;
      newlyDeprecated += allChanged.filter(c => !c.before.deprecated && c.after.deprecated).length;
    }

    changedEntries.push({
      id,
      title: toInfo.record.title,
      kind: toInfo.record.kind,
      addedExports: entryDiff.exports.added.map(e => e.name),
      removedExports: entryDiff.exports.removed.map(e => e.name),
      addedProps,
      removedProps,
      changedProps,
      newlyDeprecated,
      importsChanged: entryDiff.imports.added.length > 0 || entryDiff.imports.removed.length > 0,
      sectionsChanged: entryDiff.sections.added.length > 0 || entryDiff.sections.removed.length > 0
    });
  }

  for (const [id, fromInfo] of fromCatalog) {
    if (!toCatalog.has(id)) {
      removedEntries.push({
        id,
        title: fromInfo.record.title,
        kind: fromInfo.record.kind,
        summary: fromInfo.record.summary
      });
    }
  }

  addedEntries.sort((a, b) => a.id.localeCompare(b.id));
  removedEntries.sort((a, b) => a.id.localeCompare(b.id));
  changedEntries.sort((a, b) => a.id.localeCompare(b.id));

  const pkgFilter = usedPackages.size > 0 ? usedPackages : undefined;
  const warnings = deduplicateWarnings([
    ...indexWarnings,
    ...fromResolution.warnings.filter(w => !w.packageName || usedPackages.has(w.packageName)),
    ...toResolution.warnings.filter(w => !w.packageName || usedPackages.has(w.packageName))
  ]);

  return {
    apiVersion: API_VERSION,
    mode: 'catalog',
    libraryFilter,
    from: {
      spec: fromSpec,
      packages: summarizeResolutionPackages(fromResolution, pkgFilter)
    },
    to: {
      spec: toSpec,
      packages: summarizeResolutionPackages(toResolution, pkgFilter)
    },
    fromResolution,
    toResolution,
    snapshots: collectEnvelopeSnapshots(index, usedSnapshotIds),
    warnings,
    catalogDiff: {
      addedEntries,
      removedEntries,
      changedEntries,
      unchangedCount,
      docsOnlyChangedCount
    },
    entryDiffs: []
  };
}
