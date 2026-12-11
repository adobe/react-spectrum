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
  ApiBatchDocsResult,
  ApiBatchItemResult,
  ApiDocsResult,
  CommonQueryOptions,
  DocWarning,
  EXIT_CODES,
  ExportApiIR,
  SnapshotEnvelopeRef
} from '../types.js';
import {
  candidatePackagesForLookup,
  deduplicateWarnings,
  editDistance,
  filterExportDeprecatedMembers,
  loadQueryContext,
  parseQualifiedId,
  QueryContext
} from './shared.js';
import {formatApiBatchNotFoundMarkdown, formatApiMarkdown} from '../format.js';
import {readDocsWithContext} from './read.js';

export interface QueryApiOptions extends CommonQueryOptions {
  id: string;
  exportName?: string;
  propFilter?: string;
  eventsOnly?: boolean;
  renderPropsOnly?: boolean;
  includeDeprecated?: boolean;
}

export interface QueryApisOptions extends CommonQueryOptions {
  ids: string[];
  exportName?: string;
  propFilter?: string;
  eventsOnly?: boolean;
  renderPropsOnly?: boolean;
  includeDeprecated?: boolean;
}

async function findApiExport(
  options: QueryApiOptions,
  context: QueryContext
): Promise<{id: string; exportName: string} | undefined> {
  const {resolution, getSliceDir, getSearchRecords} = context;
  const {slug, library} = parseQualifiedId(options.id, options.defaultLibrary || 's2', resolution);
  const qualified = options.id.includes(':');
  const query = slug.toLowerCase();
  const matches = new Map<string, string>();
  const packages = qualified
    ? candidatePackagesForLookup(library, slug)
    : Object.keys(resolution.packages);
  for (const packageName of packages) {
    const prov = resolution.packages[packageName];
    if (!prov) {
      continue;
    }
    const sliceDir = await getSliceDir(prov);
    for (const record of getSearchRecords(sliceDir)) {
      if (!qualified || record.library === library) {
        const exportName = record.exports.find(name => name.toLowerCase() === query);
        if (exportName) {
          matches.set(record.id, exportName);
        }
      }
    }
  }
  if (matches.size > 1) {
    throw new AgentDocsError(
      'ERR_AMBIGUOUS_EXPORT',
      `Export '${options.id}' appears in more than one document. Choose a document ID with --export ${slug}.`,
      EXIT_CODES.NOT_FOUND,
      {suggestions: [...matches.keys()].sort()}
    );
  }
  const match = matches.entries().next().value;
  return match && {id: match[0], exportName: match[1]};
}

async function querySingleApiWithContext(
  options: QueryApiOptions,
  context: QueryContext
): Promise<ApiDocsResult> {
  const includeDeprecated = Boolean(options.includeDeprecated);
  let readRes = await readDocsWithContext(
    {
      ...options,
      ids: [options.id],
      sections: ['api'],
      includeDeprecated: true
    },
    context
  );
  let item = readRes.results[0];
  let exportName = options.exportName;
  if (item && !item.ok && item.error.code === 'ERR_ENTRY_NOT_FOUND') {
    const match = await findApiExport(options, context);
    if (match) {
      exportName ??= match.exportName;
      readRes = await readDocsWithContext(
        {
          ...options,
          ids: [match.id],
          sections: ['api'],
          includeDeprecated: true
        },
        context
      );
      item = readRes.results[0];
    }
  }
  if (!item || !item.ok) {
    throw new AgentDocsError(
      item?.error.code || 'ERR_ENTRY_NOT_FOUND',
      item?.error.message || `Component '${options.id}' not found.`,
      EXIT_CODES.NOT_FOUND,
      {suggestions: item && !item.ok ? item.error.suggestions : undefined}
    );
  }

  let rawExportsList = item.entry.exports || [];
  if (exportName) {
    const needle = exportName.toLowerCase();
    rawExportsList = rawExportsList.filter(e => e.name.toLowerCase() === needle);
    if (rawExportsList.length === 0) {
      const available = (item.entry.exports || []).map(e => e.name);
      throw new AgentDocsError(
        'ERR_ENTRY_NOT_FOUND',
        `Export '${exportName}' not found on '${item.id}'. Available exports: ${available.join(', ') || 'none'}.`,
        EXIT_CODES.NOT_FOUND,
        {suggestions: available}
      );
    }
  }
  const filterByKind = Boolean(options.eventsOnly || options.renderPropsOnly);
  const hiddenDeprecatedNames = includeDeprecated
    ? new Set<string>()
    : new Set(
        rawExportsList.flatMap(exp =>
          [
            ...(filterByKind ? [] : exp.props),
            ...(!filterByKind || options.eventsOnly ? exp.events : []),
            ...(!filterByKind || options.renderPropsOnly ? exp.renderProps : [])
          ]
            .filter(m => m.deprecated)
            .map(m => m.name.toLowerCase())
        )
      );
  let exportsList = rawExportsList.map(exp =>
    filterExportDeprecatedMembers(exp, includeDeprecated)
  );

  const uniqueRawFilters: Array<{filter: string; needle: string}> = [];
  const seenNeedles = new Set<string>();
  for (const raw of (options.propFilter || '').split(',')) {
    const filter = raw.trim();
    if (!filter) {
      continue;
    }
    const needle = filter.toLowerCase();
    if (!seenNeedles.has(needle)) {
      seenNeedles.add(needle);
      uniqueRawFilters.push({filter, needle});
    }
  }
  const propNeedles = uniqueRawFilters.map(f => f.needle);
  const visibleExports = exportsList.map(exp => ({
    ...exp,
    props: filterByKind ? [] : exp.props,
    events: !filterByKind || options.eventsOnly ? exp.events : [],
    renderProps: !filterByKind || options.renderPropsOnly ? exp.renderProps : []
  }));

  // Report every filter that matched nothing, so a partly wrong list is never silently narrowed.
  const visibleMembers = visibleExports.flatMap(exp => [
    ...exp.props,
    ...exp.events,
    ...exp.renderProps
  ]);
  // Prefer member-name matches per needle; fall back to description matching only if no name matched.
  const nameMatchedNeedles = new Set(
    propNeedles.filter(needle => visibleMembers.some(p => p.name.toLowerCase().includes(needle)))
  );
  const memberMatchesNeedle = (member: {name: string; description: string}, needle: string) => {
    if (member.name.toLowerCase().includes(needle)) {
      return true;
    }
    return !nameMatchedNeedles.has(needle) && member.description.toLowerCase().includes(needle);
  };
  const filterMembers = <T extends {name: string; description: string}>(items: T[]): T[] =>
    propNeedles.length > 0
      ? items.filter(p => propNeedles.some(needle => memberMatchesNeedle(p, needle)))
      : items;
  exportsList = visibleExports.map(exp => ({
    ...exp,
    props: filterMembers(exp.props),
    events: filterMembers(exp.events),
    renderProps: filterMembers(exp.renderProps)
  }));
  if (propNeedles.length > 0 || filterByKind) {
    exportsList = exportsList.filter(
      exp => exp.props.length > 0 || exp.events.length > 0 || exp.renderProps.length > 0
    );
  }

  const memberNames = [...new Set(visibleMembers.map(p => p.name))];
  const suggestMembers = (needle: string): string[] =>
    memberNames
      .map(name => ({name, distance: editDistance(needle, name.toLowerCase())}))
      .filter(({distance}) => distance <= 3)
      .sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name))
      .slice(0, 5)
      .map(({name}) => name);
  const unmatchedFilters = uniqueRawFilters
    .filter(({needle}) => !visibleMembers.some(p => memberMatchesNeedle(p, needle)))
    .map(({filter, needle}) => ({
      filter,
      matchesHiddenDeprecated: [...hiddenDeprecatedNames].some(name => name.includes(needle)),
      suggestions: suggestMembers(needle)
    }));
  const apiTarget = exportName ? `'${exportName}' in '${item.id}'` : `'${item.id}'`;
  const describeUnmatched = ({
    filter,
    matchesHiddenDeprecated,
    suggestions
  }: {
    filter: string;
    matchesHiddenDeprecated: boolean;
    suggestions: string[];
  }) => {
    const hints: string[] = [];
    if (matchesHiddenDeprecated) {
      hints.push('matches a deprecated member — pass --include-deprecated to view it');
    }
    if (suggestions.length > 0) {
      hints.push(`did you mean ${suggestions.map(s => `\`${s}\``).join(', ')}?`);
    }
    return `'${filter}'${hints.length > 0 ? ` (${hints.join('; ')})` : ''}`;
  };

  if (propNeedles.length > 0 && unmatchedFilters.length === propNeedles.length) {
    const deprecatedHint = unmatchedFilters.some(u => u.matchesHiddenDeprecated)
      ? ' Re-run with --include-deprecated to include @deprecated members.'
      : '';
    throw new AgentDocsError(
      'ERR_PROP_NOT_FOUND',
      `Prop filter ${unmatchedFilters.map(u => `'${u.filter}'`).join(', ')} not found on ${apiTarget}.${deprecatedHint}`,
      EXIT_CODES.NOT_FOUND,
      {suggestions: [...new Set(unmatchedFilters.flatMap(u => u.suggestions))].slice(0, 5)}
    );
  }
  const apiWarnings: DocWarning[] = unmatchedFilters.map(u => ({
    code: 'WARN_PROP_NOT_FOUND',
    message: `No prop, event, or render prop matching ${describeUnmatched(u)} exists on ${apiTarget}.`,
    packageName: item.provenance.packageName,
    details: {filter: u.filter, suggestions: u.suggestions}
  }));

  let imports = item.entry.imports;
  if (exportName) {
    const targetExportName = rawExportsList[0]?.name ?? exportName;
    const focusedImports = imports.flatMap(statement => {
      const match = /^(import\s+\{)([^}]+)(\}\s+from\s+.+)$/.exec(statement);
      const binding = match?.[2]
        .split(',')
        .map(specifier => specifier.trim())
        .find(specifier => specifier.replace(/^type\s+/, '').split(/\s+/)[0] === targetExportName);
      return match && binding ? [`${match[1]}${binding}${match[3]}`] : [];
    });
    if (focusedImports.length > 0) {
      imports = focusedImports;
    }
  }

  const primaryExportName = item.entry.exports[0]?.name;
  if (propNeedles.length > 0 && !exportName && exportsList.length > 1) {
    const exactNeedleSet = new Set(propNeedles);
    const hasExactMemberMatch = (exp: ExportApiIR) =>
      [...exp.props, ...exp.events, ...exp.renderProps].some(m =>
        exactNeedleSet.has(m.name.toLowerCase())
      );
    exportsList = [...exportsList].sort((a, b) => {
      const aPrimary = a.name === primaryExportName ? 1 : 0;
      const bPrimary = b.name === primaryExportName ? 1 : 0;
      const aExact = hasExactMemberMatch(a) ? 1 : 0;
      const bExact = hasExactMemberMatch(b) ? 1 : 0;
      if (aExact !== bExact) {
        return bExact - aExact;
      }
      if (aPrimary !== bPrimary) {
        return bPrimary - aPrimary;
      }
      return 0;
    });
  }

  const markdown = formatApiMarkdown({
    title: item.entry.title,
    id: item.id,
    packageName: item.provenance.packageName,
    packageVersion: item.provenance.packageVersion,
    snapshotId: item.provenance.snapshotId,
    imports,
    warnings: apiWarnings,
    exports: exportsList,
    apiTarget,
    eventsOnly: options.eventsOnly,
    renderPropsOnly: options.renderPropsOnly,
    propNeedles,
    primaryExportName: exportName ? undefined : primaryExportName
  });

  return {
    apiVersion: API_VERSION,
    requestedId: options.id,
    resolvedId: item.id,
    provenance: item.provenance,
    snapshots: readRes.snapshots,
    resolution: readRes.resolution,
    warnings: [...readRes.warnings, ...apiWarnings],
    imports,
    exports: exportsList,
    markdown
  };
}

export async function queryApi(options: QueryApiOptions): Promise<ApiDocsResult> {
  const context = await loadQueryContext(options);
  return querySingleApiWithContext(options, context);
}

export async function queryApis(options: QueryApisOptions): Promise<ApiBatchDocsResult> {
  const ids = options.ids.map(id => id.trim()).filter(Boolean);
  if (ids.length === 0) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide at least one document ID or export name.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  // Load index, resolve workspace, and share slice/search caches once across the whole batch
  const context = await loadQueryContext(options);
  const snapshots: Record<string, SnapshotEnvelopeRef> = {};
  const allWarnings: DocWarning[] = [];
  const results: ApiBatchItemResult[] = [];
  const markdownBlocks: string[] = [];

  for (const id of ids) {
    try {
      const single = await querySingleApiWithContext(
        {
          ...options,
          id,
          resolution: context.resolution
        },
        context
      );
      Object.assign(snapshots, single.snapshots);
      allWarnings.push(...single.warnings);
      results.push({
        requestedId: id,
        ok: true,
        resolvedId: single.resolvedId,
        provenance: single.provenance,
        warnings: single.warnings,
        imports: single.imports,
        exports: single.exports,
        markdown: single.markdown
      });
      markdownBlocks.push(single.markdown.trimEnd());
    } catch (err) {
      if (err instanceof AgentDocsError) {
        results.push({
          requestedId: id,
          ok: false,
          error: {
            code: err.code,
            message: err.message,
            ...(err.suggestions && err.suggestions.length > 0 ? {suggestions: err.suggestions} : {})
          }
        });
        markdownBlocks.push(
          formatApiBatchNotFoundMarkdown(id, err.code, err.message, err.suggestions)
        );
      } else {
        throw err;
      }
    }
  }

  return {
    apiVersion: API_VERSION,
    snapshots,
    resolution: context.resolution,
    warnings: deduplicateWarnings(allWarnings),
    results,
    markdown: markdownBlocks.join('\n\n---\n\n') + '\n'
  };
}
