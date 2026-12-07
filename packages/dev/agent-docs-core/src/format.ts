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
  CacheClearResult,
  CacheStatusResult,
  DiffDocsResult,
  DiffEntryResult,
  DiffMemberChange,
  DocWarning,
  ListDocsResult,
  ListVersionsResult,
  PrefetchDocsResult,
  ReadDocsResult,
  ResolutionState,
  SearchDocsResult
} from './types.js';

function formatWarningsBanner(warnings: DocWarning[]): string {
  if (!warnings || warnings.length === 0) {
    return '';
  }
  const lines = warnings.map(w => `> [${w.code}] ${w.message}`);
  return lines.join('\n') + '\n\n';
}

export function formatResolutionMarkdown(resolution: ResolutionState): string {
  const lines: string[] = [];
  lines.push('# Workspace Documentation Resolution');
  lines.push(`Working directory: \`${resolution.cwd}\``);
  if (resolution.workspaceDir) {
    lines.push(
      `Workspace: \`${resolution.workspacePackageName || 'unnamed'}\` (\`${resolution.workspaceDir}\`)`
    );
  }
  if (resolution.lockfilePath) {
    lines.push(`Lockfile: \`${resolution.lockfilePath}\` (${resolution.lockfileKind})`);
  }
  lines.push('');

  if (resolution.warnings.length > 0) {
    lines.push(formatWarningsBanner(resolution.warnings).trimEnd());
    lines.push('');
  }

  lines.push(
    '| Package | Resolved Version | Requested | Source | Importer | Snapshot | Exact Match |'
  );
  lines.push('|---|---|---|---|---|---|---|');
  for (const prov of Object.values(resolution.packages)) {
    lines.push(
      `| \`${prov.packageName}\` | \`${prov.packageVersion}\` | \`${prov.requestedVersion}\` | ${prov.source} | \`${prov.importer}\` | \`${prov.snapshotId}\` | ${prov.exactMatch ? 'yes' : 'no (same-minor)'} |`
    );
  }

  return lines.join('\n') + '\n';
}

export function formatSearchMarkdown(
  result: SearchDocsResult,
  options: {surface?: 'cli' | 'mcp'} = {}
): string {
  const surface = options.surface || 'cli';
  const lines: string[] = [];
  if (result.warnings.length > 0) {
    lines.push(formatWarningsBanner(result.warnings).trimEnd());
    lines.push('');
  }
  lines.push(
    `# Search Results for "${result.query}" (${result.results.length} hit${result.results.length === 1 ? '' : 's'})`
  );
  lines.push('');

  if (result.results.length === 0) {
    lines.push('_No matching components, hooks, or guides found._');
    return lines.join('\n') + '\n';
  }

  // With several hits, state the shared context flags once instead of repeating them per hit.
  const sharedFlags = surface === 'cli' && result.results.length > 1 ? result.followUpFlags : '';
  const suffix = sharedFlags ? ` ${sharedFlags}` : '';
  if (sharedFlags) {
    lines.push(`Append to every \`Next\` command below: \`${sharedFlags}\``);
    lines.push('');
  }

  for (const hit of result.results) {
    lines.push(
      `- **\`${hit.id}\`** — ${hit.title} (${hit.kind}, \`${hit.provenance.packageName}@${hit.provenance.packageVersion}\`)`
    );
    if (hit.summary) {
      lines.push(`  ${hit.summary}`);
    }
    if (surface === 'mcp') {
      lines.push(`  Next: call \`read_docs\` with \`ids: ["${hit.id}"]\``);
    } else {
      const command = hit.followUpCommands[0];
      lines.push(
        `  Next: \`${suffix && command.endsWith(suffix) ? command.slice(0, -suffix.length) : command}\``
      );
    }
  }

  return lines.join('\n') + '\n';
}

export function formatReadMarkdown(result: ReadDocsResult): string {
  const blocks: string[] = [];
  if (result.warnings.length > 0) {
    blocks.push(formatWarningsBanner(result.warnings).trimEnd());
  }

  for (const item of result.results) {
    if (item.ok) {
      const continuation = item.continueCommand
        ? `\n\n> Continue with \`${item.continueCommand}\`.`
        : item.nextCursor
          ? `\n\n> Call read_docs for this ID with cursor \`${item.nextCursor}\` and the same options.`
          : '';
      blocks.push(item.markdown.trimEnd() + continuation);
    } else {
      const suggestionText =
        item.error.suggestions && item.error.suggestions.length > 0
          ? ` Did you mean: ${item.error.suggestions.map(s => `\`${s}\``).join(', ')}?`
          : '';
      blocks.push(
        `## Error reading \`${item.requestedId}\` [${item.error.code}]\n${item.error.message}${suggestionText}`
      );
    }
  }

  return blocks.join('\n\n---\n\n') + '\n';
}

export interface ReadOutputOptions {
  format: 'markdown' | 'json';
  jsonContent?: 'entry' | 'markdown';
  includeResolution?: boolean;
  continuation?: 'cursor';
}

export function formatQueryJson<T extends {resolution: ResolutionState}>(
  {resolution, ...result}: T,
  includeResolution?: boolean
): string {
  return JSON.stringify(includeResolution ? {...result, resolution} : result) + '\n';
}

export function formatReadOutput(result: ReadDocsResult, options: ReadOutputOptions): string {
  if (options.format === 'markdown') {
    return formatReadMarkdown(result);
  }
  const results = result.results.map(item => {
    if (!item.ok) {
      return item;
    }
    const {entry, markdown, sectionIndex, ...metadata} = item;
    if (sectionIndex) {
      const {
        includedSections: _includedSections,
        omittedSections: _omittedSections,
        ...outlineMetadata
      } = metadata;
      return options.jsonContent === 'markdown'
        ? {...outlineMetadata, markdown}
        : {...outlineMetadata, sectionIndex};
    }
    return options.jsonContent === 'markdown' ? {...metadata, markdown} : {...metadata, entry};
  });
  return formatQueryJson({...result, results}, options.includeResolution);
}

export function formatPrefetchMarkdown(result: PrefetchDocsResult): string {
  const lines: string[] = [];
  if (result.warnings.length > 0) {
    lines.push(formatWarningsBanner(result.warnings).trimEnd());
    lines.push('');
  }
  lines.push(`# Prefetched ${result.prefetchedSlices.length} Documentation Slice(s)`);
  lines.push(`Cache directory: \`${result.cacheDir}\``);
  lines.push('');
  for (const s of result.prefetchedSlices) {
    lines.push(
      `- \`${s.packageName}@${s.packageVersion}\` (snapshot \`${s.snapshotId}\`, sha256 \`${s.sliceSha256.slice(0, 12)}…\`)`
    );
  }
  return lines.join('\n') + '\n';
}

function formatHumanBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function formatCacheStatusMarkdown(result: CacheStatusResult): string {
  const lines: string[] = [
    '# Documentation Cache Status',
    `Cache directory: \`${result.cacheDir}\``,
    `Status: ${result.exists ? 'present' : 'empty (not created)'}`,
    `Total size: ${formatHumanBytes(result.totalBytes)} (${result.sliceCount} slice(s), ${result.manifestCount} manifest(s), ${result.indexCount} index(es))`
  ];
  if (result.slices.length > 0) {
    lines.push('');
    lines.push('## Cached Slices');
    for (const s of result.slices) {
      const ts = s.extractedAt ? `, extracted ${s.extractedAt}` : '';
      lines.push(`- \`${s.key}\` (${formatHumanBytes(s.bytes)}${ts})`);
    }
  }
  return lines.join('\n') + '\n';
}

export function formatCacheClearMarkdown(result: CacheClearResult): string {
  if (!result.cleared) {
    return `Cache directory \`${result.cacheDir}\` was already empty.\n`;
  }
  return `Cleared documentation cache at \`${result.cacheDir}\` (freed ${formatHumanBytes(result.removedBytes)}).\n`;
}

export function formatDiffJson(result: DiffDocsResult, includeResolution?: boolean): string {
  const {fromResolution, toResolution, ...rest} = result;
  return JSON.stringify(includeResolution ? {...rest, fromResolution, toResolution} : rest) + '\n';
}

function formatDiffMemberChanges(label: string, changes: DiffMemberChange[]): string[] {
  if (changes.length === 0) {
    return [];
  }
  const lines = [`- Changed ${label}:`];
  for (const ch of changes) {
    lines.push(`  - \`${ch.name}\`: ${ch.changes.join('; ')}`);
  }
  return lines;
}

function formatDiffEntryMarkdown(entry: DiffEntryResult): string {
  const lines: string[] = [];
  if (entry.status === 'not-found' && entry.error) {
    const suggestionText =
      entry.error.suggestions && entry.error.suggestions.length > 0
        ? ` Did you mean: ${entry.error.suggestions.map(s => `\`${s}\``).join(', ')}?`
        : '';
    lines.push(
      `## \`${entry.requestedId}\` — Not Found [${entry.error.code}]\n${entry.error.message}${suggestionText}`
    );
    return lines.join('\n');
  }

  const versionTag =
    entry.from && entry.to
      ? ` (\`${entry.from.packageVersion}\` → \`${entry.to.packageVersion}\`)`
      : entry.to
        ? ` (added in \`${entry.to.packageVersion}\`)`
        : entry.from
          ? ` (removed after \`${entry.from.packageVersion}\`)`
          : '';
  lines.push(`## \`${entry.id}\`${versionTag}`);

  if (entry.status === 'added') {
    lines.push(`Added entry${entry.title ? `: ${entry.title}` : ''}.`);
    if (entry.exports.added.length > 0) {
      lines.push(
        `- Exports: ${entry.exports.added.map(e => `\`${e.name}\` (${e.exportKind})`).join(', ')}`
      );
    }
    return lines.join('\n');
  }

  if (entry.status === 'removed') {
    lines.push(`Removed entry${entry.title ? `: ${entry.title}` : ''}.`);
    if (entry.exports.removed.length > 0) {
      lines.push(
        `- Removed exports: ${entry.exports.removed.map(e => `\`${e.name}\` (${e.exportKind})`).join(', ')}`
      );
    }
    return lines.join('\n');
  }

  if (entry.status === 'unchanged') {
    lines.push('_No API, import, or section changes._');
    return lines.join('\n');
  }

  if (entry.imports.added.length > 0 || entry.imports.removed.length > 0) {
    lines.push('### Imports');
    for (const imp of entry.imports.added) {
      lines.push(`- Added: \`${imp}\``);
    }
    for (const imp of entry.imports.removed) {
      lines.push(`- Removed: \`${imp}\``);
    }
  }

  if (
    entry.exports.added.length > 0 ||
    entry.exports.removed.length > 0 ||
    entry.exports.changed.length > 0
  ) {
    lines.push('### Exports');
    for (const exp of entry.exports.added) {
      lines.push(`- Added export: \`${exp.name}\` (${exp.exportKind})`);
    }
    for (const exp of entry.exports.removed) {
      lines.push(`- Removed export: \`${exp.name}\` (${exp.exportKind})`);
    }
    for (const exp of entry.exports.changed) {
      lines.push(`#### \`${exp.name}\` (${exp.exportKind})`);
      if (exp.addedProps.length > 0) {
        lines.push(
          `- Added props: ${exp.addedProps.map(p => `\`${p.name}\` (\`${p.type}\`)`).join(', ')}`
        );
      }
      if (exp.removedProps.length > 0) {
        lines.push(`- Removed props: ${exp.removedProps.map(p => `\`${p.name}\``).join(', ')}`);
      }
      lines.push(...formatDiffMemberChanges('props', exp.changedProps));
      if (exp.addedEvents.length > 0) {
        lines.push(
          `- Added events: ${exp.addedEvents.map(e => `\`${e.name}\` (\`${e.type}\`)`).join(', ')}`
        );
      }
      if (exp.removedEvents.length > 0) {
        lines.push(`- Removed events: ${exp.removedEvents.map(e => `\`${e.name}\``).join(', ')}`);
      }
      lines.push(...formatDiffMemberChanges('events', exp.changedEvents));
      if (exp.addedRenderProps.length > 0) {
        lines.push(
          `- Added render props: ${exp.addedRenderProps.map(rp => `\`${rp.name}\` (\`${rp.type}\`)`).join(', ')}`
        );
      }
      if (exp.removedRenderProps.length > 0) {
        lines.push(
          `- Removed render props: ${exp.removedRenderProps.map(rp => `\`${rp.name}\``).join(', ')}`
        );
      }
      lines.push(...formatDiffMemberChanges('render props', exp.changedRenderProps));
      if (exp.addedSlots.length > 0) {
        lines.push(`- Added slots: ${exp.addedSlots.map(s => `\`${s}\``).join(', ')}`);
      }
      if (exp.removedSlots.length > 0) {
        lines.push(`- Removed slots: ${exp.removedSlots.map(s => `\`${s}\``).join(', ')}`);
      }
    }
  }

  if (entry.sections.added.length > 0 || entry.sections.removed.length > 0) {
    lines.push('### Documentation Sections');
    if (entry.sections.added.length > 0) {
      lines.push(`- Added: ${entry.sections.added.map(s => `\`${s}\``).join(', ')}`);
    }
    if (entry.sections.removed.length > 0) {
      lines.push(`- Removed: ${entry.sections.removed.map(s => `\`${s}\``).join(', ')}`);
    }
  }

  return lines.join('\n');
}

export function formatDiffMarkdown(result: DiffDocsResult): string {
  const lines: string[] = [];
  if (result.warnings.length > 0) {
    lines.push(formatWarningsBanner(result.warnings).trimEnd());
    lines.push('');
  }

  const pkgPairs = Array.from(
    new Set([...Object.keys(result.from.packages), ...Object.keys(result.to.packages)])
  )
    .sort()
    .map(pkg => {
      const f = result.from.packages[pkg]?.packageVersion || 'none';
      const t = result.to.packages[pkg]?.packageVersion || 'none';
      return `\`${pkg}\` (\`${f}\` → \`${t}\`)`;
    });

  lines.push(`# Documentation Diff (${result.from.spec} → ${result.to.spec})`);
  if (pkgPairs.length > 0) {
    lines.push(`Packages: ${pkgPairs.join(', ')}`);
  }
  lines.push('');

  if (result.mode === 'catalog' && result.catalogDiff) {
    const {addedEntries, removedEntries, changedEntries, unchangedCount} = result.catalogDiff;
    if (addedEntries.length === 0 && removedEntries.length === 0 && changedEntries.length === 0) {
      lines.push(`_No differences found across ${unchangedCount} entry/entries._`);
      return lines.join('\n') + '\n';
    }

    lines.push(
      `Summary: **${addedEntries.length} added**, **${removedEntries.length} removed**, **${changedEntries.length} changed**, ${unchangedCount} unchanged.`
    );
    lines.push('');

    if (addedEntries.length > 0) {
      lines.push('## Added Entries');
      for (const e of addedEntries) {
        lines.push(`- **\`${e.id}\`** — ${e.title} (${e.kind})`);
      }
      lines.push('');
    }

    if (removedEntries.length > 0) {
      lines.push('## Removed Entries');
      for (const e of removedEntries) {
        lines.push(`- **\`${e.id}\`** — ${e.title} (${e.kind})`);
      }
      lines.push('');
    }

    if (changedEntries.length > 0) {
      lines.push('## Changed Entries');
      for (const e of changedEntries) {
        const parts: string[] = [];
        if (e.addedExports.length > 0) {
          parts.push(`+${e.addedExports.length} export(s)`);
        }
        if (e.removedExports.length > 0) {
          parts.push(`-${e.removedExports.length} export(s)`);
        }
        if (e.addedProps > 0) {
          parts.push(`+${e.addedProps} member(s)`);
        }
        if (e.removedProps > 0) {
          parts.push(`-${e.removedProps} member(s)`);
        }
        if (e.changedProps > 0) {
          parts.push(`~${e.changedProps} changed`);
        }
        if (e.newlyDeprecated > 0) {
          parts.push(`${e.newlyDeprecated} newly deprecated`);
        }
        if (e.importsChanged) {
          parts.push('imports changed');
        }
        if (e.sectionsChanged) {
          parts.push('sections changed');
        }
        lines.push(`- **\`${e.id}\`** (${e.kind}): ${parts.join(', ')}`);
      }
      lines.push('');
    }
    return lines.join('\n').trimEnd() + '\n';
  }

  const blocks = result.entryDiffs.map(formatDiffEntryMarkdown);
  return lines.join('\n') + blocks.join('\n\n---\n\n') + '\n';
}

export function formatListMarkdown(result: ListDocsResult): string {
  const lines: string[] = [];
  if (result.warnings.length > 0) {
    lines.push(formatWarningsBanner(result.warnings).trimEnd());
    lines.push('');
  }

  const filterParts: string[] = [];
  if (result.libraryFilter) {
    filterParts.push(`library: ${result.libraryFilter}`);
  }
  if (result.kindFilter && result.kindFilter.length > 0) {
    filterParts.push(`kind: ${result.kindFilter.join(', ')}`);
  }
  const filterSuffix = filterParts.length > 0 ? ` (${filterParts.join('; ')})` : '';
  const countSuffix = result.truncated
    ? `showing ${result.entries.length} of ${result.totalCount}`
    : `${result.totalCount} entr${result.totalCount === 1 ? 'y' : 'ies'}`;

  lines.push(`# Documentation Catalog — ${countSuffix}${filterSuffix}`);
  lines.push('');

  if (result.entries.length === 0) {
    lines.push('_No matching documentation entries found._');
    return lines.join('\n') + '\n';
  }

  const byLibrary = new Map<string, typeof result.entries>();
  for (const entry of result.entries) {
    const group = byLibrary.get(entry.library);
    if (group) {
      group.push(entry);
    } else {
      byLibrary.set(entry.library, [entry]);
    }
  }

  for (const [lib, items] of byLibrary) {
    const firstProv = items[0].provenance;
    const totalForLib = result.countsByLibrary[lib] ?? items.length;
    const libCountText =
      items.length < totalForLib ? `showing ${items.length} of ${totalForLib}` : `${items.length}`;
    lines.push(
      `## ${lib} (\`${firstProv.packageName}@${firstProv.packageVersion}\`, ${libCountText})`
    );
    for (const item of items) {
      const summary = item.summary ? ` — ${item.summary}` : '';
      lines.push(`- \`${item.id}\` (${item.kind})${summary}`);
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function formatVersionsMarkdown(result: ListVersionsResult): string {
  const lines: string[] = ['# Published Documentation Versions'];
  const filterParts: string[] = [];
  if (result.packageFilter) {
    filterParts.push(`package: \`${result.packageFilter}\``);
  }
  if (result.libraryFilter) {
    filterParts.push(`library: ${result.libraryFilter}`);
  }
  lines.push(
    `Index updated: \`${result.updatedAt}\`${filterParts.length > 0 ? ` · Filter: ${filterParts.join(', ')}` : ''}`
  );
  lines.push('');

  if (result.packages.length === 0) {
    lines.push('_No published documentation versions found._');
    return lines.join('\n') + '\n';
  }

  for (const pkg of result.packages) {
    lines.push(`## \`${pkg.packageName}\`${pkg.latest ? ` (latest: \`${pkg.latest}\`)` : ''}`);
    if (pkg.channels.length > 0) {
      const chList = pkg.channels
        .map(ch => `\`${ch.channel}\` → \`${ch.version}\` (\`${ch.snapshotId}\`)`)
        .join(', ');
      lines.push(`Channels: ${chList}`);
    }
    if (pkg.versions.length === 0) {
      lines.push('_No stable versions published._');
    } else {
      lines.push('| Version | Snapshot | Entries | Verified Equivalent Patches |');
      lines.push('|---|---|---|---|');
      for (const ver of pkg.versions) {
        const latestTag = pkg.latest === ver.version ? ' *(latest)*' : '';
        const patches =
          ver.verifiedEquivalentPatches.length > 0
            ? ver.verifiedEquivalentPatches.map(p => `\`${p}\``).join(', ')
            : '—';
        lines.push(
          `| \`${ver.version}\`${latestTag} | \`${ver.snapshotId}\` | ${ver.entryCount} | ${patches} |`
        );
      }
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}
