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
  ExportApiIR,
  IllustrationStyleFilter,
  ListDocsResult,
  ListVersionsResult,
  PrefetchDocsResult,
  ReadDocsResult,
  ResolutionState,
  SearchDocsResult,
  TokensDocsResult
} from './types.js';

export function formatWarningsBanner(warnings: DocWarning[]): string {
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
      `| \`${prov.packageName}\` | \`${prov.packageVersion}\` | \`${prov.requestedVersion}\` | ${prov.source} | \`${prov.importer}\` | \`${prov.snapshotId}\` | ${prov.workspaceVersion ? `no (workspace has \`${prov.workspaceVersion}\`)` : prov.exactMatch ? 'yes' : 'no (same-minor)'} |`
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
    const {addedEntries, removedEntries, changedEntries, unchangedCount, docsOnlyChangedCount} =
      result.catalogDiff;
    if (addedEntries.length === 0 && removedEntries.length === 0 && changedEntries.length === 0) {
      if (docsOnlyChangedCount > 0) {
        lines.push(
          `_No API differences found across ${unchangedCount + docsOnlyChangedCount} entry/entries (${docsOnlyChangedCount} had documentation/import-only changes; pass \`--include-docs\` to list them)._`
        );
      } else {
        lines.push(`_No differences found across ${unchangedCount} entry/entries._`);
      }
      return lines.join('\n') + '\n';
    }

    const docsOnlyNote =
      docsOnlyChangedCount > 0
        ? `, ${docsOnlyChangedCount} docs-only (pass \`--include-docs\` to include)`
        : '';
    lines.push(
      `Summary: **${addedEntries.length} added**, **${removedEntries.length} removed**, **${changedEntries.length} changed**, ${unchangedCount} unchanged${docsOnlyNote}.`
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
  if (result.warnings.length > 0) {
    lines.push(formatWarningsBanner(result.warnings).trimEnd());
  }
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

function cleanDisplayType(type: string): string {
  return type.replace(/^\s*\|\s*/, '').trim();
}

function formatMemberDescription(
  member: {
    name?: string;
    description: string;
    deprecated?: boolean;
    deprecationMessage?: string;
  },
  requestedExact?: boolean
): string {
  const parts: string[] = [];
  if (requestedExact) {
    parts.push('*(requested)*');
  }
  if (member.deprecated) {
    parts.push(
      member.deprecationMessage ? `*(deprecated: ${member.deprecationMessage})*` : '*(deprecated)*'
    );
  }
  if (member.description) {
    parts.push(member.description);
  }
  return (parts.join(' ') || '—').replace(/\|/g, '\\|');
}

export function renderDetailedExportMarkdown(
  exp: ExportApiIR,
  headingLevel = 2,
  options?: {
    preludeMarkdown?: string;
    exportRoleLabel?: string;
    highlightExactMembers?: Set<string>;
  }
): string {
  const lines: string[] = [];
  const heading = '#'.repeat(headingLevel);
  const genSuffix =
    exp.typeParameters.length > 0
      ? `<${exp.typeParameters.map(g => `${g.name}${g.constraint ? ` extends ${g.constraint}` : ''}${g.defaultType ? ` = ${g.defaultType}` : ''}`).join(', ')}>`
      : '';
  const roleSuffix = options?.exportRoleLabel ? ` · ${options.exportRoleLabel}` : '';
  lines.push(`${heading} \`${exp.name}${genSuffix}\` (${exp.exportKind}${roleSuffix})`);
  if (options?.preludeMarkdown) {
    lines.push('', options.preludeMarkdown);
  }
  if (exp.description) {
    lines.push(exp.description);
  }
  if (exp.constraints && exp.constraints.length > 0) {
    lines.push('');
    lines.push('**Constraints:**');
    for (const c of exp.constraints) {
      lines.push(`- ${c.description}`);
    }
  }
  if (exp.callSignatures.length > 0) {
    lines.push('');
    lines.push('```ts');
    for (const sig of exp.callSignatures) {
      lines.push(sig.signature);
    }
    lines.push('```');
  }
  if (exp.typeText) {
    lines.push('');
    lines.push('```ts');
    lines.push(`type ${exp.name} = ${cleanDisplayType(exp.typeText)}`);
    lines.push('```');
  }

  const highlight = options?.highlightExactMembers;
  const isRequested = (name: string) => Boolean(highlight && highlight.has(name.toLowerCase()));

  const props = exp.props;
  if (props.length > 0) {
    lines.push('');
    if (exp.exportKind === 'class') {
      lines.push(`${heading}# Properties & Methods`);
      lines.push('| Member | Type | Default | Inherited From | Description |');
    } else {
      lines.push(`${heading}# Props`);
      lines.push('| Prop | Type | Default | Inherited From | Description |');
    }
    lines.push('|---|---|---|---|---|');
    for (const p of props) {
      const req = p.required ? '**required**' : p.defaultValue || '—';
      lines.push(
        `| \`${p.name}\` | \`${cleanDisplayType(p.type).replace(/\|/g, '\\|')}\` | ${req.replace(/\|/g, '\\|')} | ${p.inheritedFrom ? `\`${p.inheritedFrom}\`` : '—'} | ${formatMemberDescription(p, isRequested(p.name))} |`
      );
    }
  }
  const events = exp.events;
  if (events.length > 0) {
    lines.push('');
    lines.push(`${heading}# Events`);
    lines.push('| Event | Signature | Description |');
    lines.push('|---|---|---|');
    for (const ev of events) {
      lines.push(
        `| \`${ev.name}\` | \`${cleanDisplayType(ev.type).replace(/\|/g, '\\|')}\` | ${formatMemberDescription(ev, isRequested(ev.name))} |`
      );
    }
  }
  const rps = exp.renderProps;
  if (rps.length > 0) {
    lines.push('');
    lines.push(`${heading}# Render Props & Data Attributes`);
    lines.push('| State | Type | CSS Selector | Description |');
    lines.push('|---|---|---|---|');
    for (const rp of rps) {
      lines.push(
        `| \`${rp.name}\` | \`${cleanDisplayType(rp.type).replace(/\|/g, '\\|')}\` | ${rp.selector ? `\`${rp.selector}\`` : '—'} | ${formatMemberDescription(rp, isRequested(rp.name))} |`
      );
    }
  }
  if (exp.returnTypeMembers && exp.returnTypeMembers.length > 0) {
    lines.push('');
    lines.push(`${heading}# Return Value`);
    lines.push('| Member | Type | Default | Inherited From | Description |');
    lines.push('|---|---|---|---|---|');
    for (const m of exp.returnTypeMembers) {
      const req = m.required ? '**required**' : m.defaultValue || '—';
      lines.push(
        `| \`${m.name}\` | \`${cleanDisplayType(m.type).replace(/\|/g, '\\|')}\` | ${req.replace(/\|/g, '\\|')} | ${m.inheritedFrom ? `\`${m.inheritedFrom}\`` : '—'} | ${formatMemberDescription(m, isRequested(m.name))} |`
      );
    }
  }
  if (exp.callbackOptions && exp.callbackOptions.length > 0) {
    for (const cb of exp.callbackOptions) {
      if (cb.members.length === 0) {
        continue;
      }
      lines.push('');
      lines.push(`${heading}# Callback Option: \`${cb.name}\` (\`${cb.propName}\`)`);
      lines.push('| Property | Type | Default | Inherited From | Description |');
      lines.push('|---|---|---|---|---|');
      for (const m of cb.members) {
        const req = m.required ? '**required**' : m.defaultValue || '—';
        lines.push(
          `| \`${m.name}\` | \`${cleanDisplayType(m.type).replace(/\|/g, '\\|')}\` | ${req.replace(/\|/g, '\\|')} | ${m.inheritedFrom ? `\`${m.inheritedFrom}\`` : '—'} | ${formatMemberDescription(m, isRequested(m.name))} |`
        );
      }
    }
  }
  return lines.join('\n');
}

export function formatApiMarkdown(params: {
  title: string;
  id: string;
  packageName: string;
  packageVersion: string;
  snapshotId: string;
  imports: string[];
  warnings: DocWarning[];
  exports: ExportApiIR[];
  apiTarget: string;
  eventsOnly?: boolean;
  renderPropsOnly?: boolean;
  propNeedles?: string[];
  primaryExportName?: string;
}): string {
  const filterByKind = Boolean(params.eventsOnly || params.renderPropsOnly);
  const mdLines: string[] = [
    `# API Reference: ${params.title} (\`${params.id}\`)`,
    `Package: \`${params.packageName}@${params.packageVersion}\` · Snapshot: \`${params.snapshotId}\``
  ];
  if (params.imports.length > 0) {
    mdLines.push('');
    mdLines.push('```tsx');
    for (const imp of params.imports) {
      mdLines.push(imp);
    }
    mdLines.push('```');
  }
  if (params.warnings.length > 0) {
    mdLines.push('');
    for (const warning of params.warnings) {
      mdLines.push(`> [${warning.code}] ${warning.message}`);
    }
  }
  if (params.exports.length === 0 && filterByKind) {
    mdLines.push('');
    const kindLabel =
      params.eventsOnly && params.renderPropsOnly
        ? 'events or render props'
        : params.eventsOnly
          ? 'events'
          : 'render props';
    mdLines.push(`_No matching ${kindLabel} found on ${params.apiTarget}._`);
  }
  const hasPropFilter = Boolean(params.propNeedles && params.propNeedles.length > 0);
  const totalVisibleMembers = params.exports.reduce(
    (sum, exp) => sum + exp.props.length + exp.events.length + exp.renderProps.length,
    0
  );
  const highlightExactMembers =
    hasPropFilter && totalVisibleMembers > (params.propNeedles?.length ?? 0)
      ? new Set(params.propNeedles)
      : undefined;
  for (const exp of params.exports) {
    mdLines.push('');
    const exportRoleLabel =
      hasPropFilter &&
      params.primaryExportName &&
      params.exports.length > 1 &&
      exp.name !== params.primaryExportName
        ? 'related export'
        : undefined;
    mdLines.push(
      renderDetailedExportMarkdown(exp, 2, {
        exportRoleLabel,
        highlightExactMembers
      })
    );
  }
  return mdLines.join('\n').trim() + '\n';
}

export function formatApiBatchNotFoundMarkdown(
  requestedId: string,
  code: string,
  message: string,
  suggestions?: string[]
): string {
  const errLines = [
    `# API Reference: \`${requestedId}\` (Not Found)`,
    '',
    `> [${code}] ${message}`
  ];
  if (suggestions && suggestions.length > 0) {
    errLines.push(`> Suggestions: ${suggestions.map(s => `\`${s}\``).join(', ')}`);
  }
  return errLines.join('\n');
}

export function formatTokensMarkdown(params: {
  packageName: string;
  packageVersion: string;
  query?: string;
  propertyFilter?: string;
  properties: TokensDocsResult['properties'];
  totalMatchedProperties?: number;
  limit?: number;
  warnings?: DocWarning[];
}): string {
  const mdLines: string[] = [
    `# S2 Style Macro Tokens (\`${params.packageName}@${params.packageVersion}\`)`,
    `Import: \`import {style} from '@react-spectrum/s2/style' with {type: 'macro'};\``,
    ''
  ];
  if (params.warnings && params.warnings.length > 0) {
    mdLines.push(formatWarningsBanner(params.warnings).trimEnd(), '');
  }
  if (params.properties.length === 0) {
    const searched = [
      ...(params.query ? [`query \`${params.query}\``] : []),
      ...(params.propertyFilter ? [`property \`${params.propertyFilter}\``] : [])
    ].join(' and ');
    mdLines.push(
      `_No style macro properties or values matched ${searched || 'this request'}. Search by a property name (\`backgroundColor\`) or a value (\`blue\`)._`
    );
  }
  const maxRendered = params.limit ?? 25;
  const rendered = params.properties.slice(0, maxRendered);
  const totalMatched = params.totalMatchedProperties ?? params.properties.length;
  for (const p of rendered) {
    const countLabel =
      p.matchingValueCount < p.totalValueCount
        ? `${p.matchingValueCount} matching of ${p.totalValueCount} allowed values`
        : `${p.totalValueCount} allowed values`;
    mdLines.push(`## \`${p.property}\` (${countLabel})`);
    if (p.description) {
      mdLines.push(p.description);
    }
    const remainingMatching = p.matchingValueCount - p.matchedValues.length;
    const truncationHint =
      remainingMatching > 0
        ? ` … (+${remainingMatching} more; pass \`--limit <N>\` or \`--match <value>\` to inspect more)`
        : '';
    mdLines.push(`Values: ${p.matchedValues.map(v => `\`${v}\``).join(', ')}${truncationHint}`);
    if (p.valueNotes && p.valueNotes.length > 0) {
      for (const note of p.valueNotes) {
        mdLines.push(`Note: ${note}`);
      }
    }
    mdLines.push('');
  }
  if (totalMatched > rendered.length) {
    mdLines.push(
      `_Showing ${rendered.length} of ${totalMatched} matching properties. Narrow results with \`--property <name>\`, \`--limit <N>\`, or a more specific query._`
    );
  }
  return mdLines.join('\n').trim() + '\n';
}

export function formatIconsMarkdown(params: {
  packageName: string;
  packageVersion: string;
  illustrations: boolean;
  illustrationStyle?: IllustrationStyleFilter;
  totalCount: number;
  terms: string[];
  matches: string[];
  unmatchedTerms: string[];
  importExample: string;
  warnings?: DocWarning[];
}): string {
  const kind = params.illustrations ? 'illustrations' : 'icons';
  const styleNote = params.illustrationStyle ? ` (style: ${params.illustrationStyle})` : '';
  const mdLines: string[] = [
    `# S2 ${params.illustrations ? 'Illustrations' : 'Workflow Icons'} (\`${params.packageName}@${params.packageVersion}\`)`,
    `Matched ${params.matches.length} of ${params.totalCount} ${kind}${styleNote} for: ${params.terms.map(t => `\`${t}\``).join(', ')}`,
    '',
    ...(params.warnings && params.warnings.length > 0
      ? [formatWarningsBanner(params.warnings).trimEnd(), '']
      : []),
    ...(params.importExample ? ['```tsx', params.importExample, '```', ''] : []),
    params.matches.length > 0
      ? params.matches.map(m => `- \`${m}\``).join('\n')
      : '_No matching names found._',
    ...(params.matches.length > 0 && params.unmatchedTerms.length > 0
      ? ['', `_No matches for: ${params.unmatchedTerms.map(t => `\`${t}\``).join(', ')}._`]
      : [])
  ];
  return mdLines.join('\n').trim() + '\n';
}
