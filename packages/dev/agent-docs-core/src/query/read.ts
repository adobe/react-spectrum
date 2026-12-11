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
  CatalogEntryIR,
  CatalogSectionIR,
  CommonQueryOptions,
  DocWarning,
  EXIT_CODES,
  ExportApiIR,
  ReadDocsResult,
  ReadItemResult,
  ReadSectionRef,
  ResolvedPackageProvenance,
  SearchIndexRecord,
  SectionFilter
} from '../types.js';
import {
  candidatePackagesForLookup,
  collectEnvelopeSnapshots,
  editDistance,
  estimateTokens,
  filterExportDeprecatedMembers,
  formatFollowUpFlags,
  getStatelyCoverageWarning,
  loadQueryContext,
  parseQualifiedId,
  QueryContext,
  quoteShellArg,
  suggestIds,
  warningsForPackages
} from './shared.js';
import {createHash} from 'node:crypto';
import {formatReadOutput, ReadOutputOptions, renderDetailedExportMarkdown} from '../format.js';
import {isSafeEntrySlug, readSliceEntryBySlug} from '../cache.js';

type ReadChunk = ReadSectionRef &
  ({section: CatalogSectionIR} | {apiExport: ExportApiIR; preludeMarkdown?: string});
type ReadFailure = Extract<ReadItemResult, {ok: false}>;
type ReadSuccess = Extract<ReadItemResult, {ok: true}>;

function isApiHeading(section: CatalogSectionIR): boolean {
  return section.id === 'api' && (section.level ?? 2) === 2;
}

function getReadChunks(entry: CatalogEntryIR): ReadChunk[] {
  const exportByLowerName = new Map<string, ExportApiIR>();
  for (const apiExport of entry.exports) {
    const key = apiExport.name.toLowerCase();
    if (!exportByLowerName.has(key)) {
      exportByLowerName.set(key, apiExport);
    }
  }
  const placedExports = new Set<string>();
  const chunks: ReadChunk[] = [];
  let apiHeadingChunkIdx = -1;

  for (const section of entry.sections) {
    const level = Math.max(2, section.level ?? 2);
    const matchingExport =
      level >= 3 ? exportByLowerName.get(section.heading.trim().toLowerCase()) : undefined;
    if (matchingExport && !placedExports.has(matchingExport.name)) {
      placedExports.add(matchingExport.name);
      chunks.push({
        id: `api:${matchingExport.name}`,
        heading: matchingExport.name,
        category: 'api',
        level,
        apiExport: matchingExport,
        preludeMarkdown: section.markdown.trim() || undefined
      });
      continue;
    }
    if (isApiHeading(section) && apiHeadingChunkIdx < 0) {
      apiHeadingChunkIdx = chunks.length;
    }
    chunks.push({
      id: section.id,
      heading: section.heading,
      category: section.category,
      level,
      section
    });
  }

  const remainingExports = entry.exports.filter(exp => !placedExports.has(exp.name));
  if (remainingExports.length > 0) {
    const nextHeading =
      apiHeadingChunkIdx < 0
        ? -1
        : chunks.findIndex((chunk, i) => i > apiHeadingChunkIdx && chunk.level === 2);
    chunks.splice(
      nextHeading < 0 ? chunks.length : nextHeading,
      0,
      ...remainingExports.map<ReadChunk>(apiExport => ({
        id: `api:${apiExport.name}`,
        heading: apiExport.name,
        category: 'api',
        level: 3,
        apiExport
      }))
    );
  }
  // Duplicate headings in existing snapshots need distinct selectors.
  const counts = new Map<string, number>();
  const occurrences = new Map<string, number>();
  for (const {id} of chunks) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const chunk of chunks) {
    const {id} = chunk;
    if ((counts.get(id) ?? 0) > 1) {
      const occurrence = (occurrences.get(id) ?? 0) + 1;
      occurrences.set(id, occurrence);
      chunk.id = `${id}#${occurrence}`;
    }
  }
  return chunks;
}

function selectReadChunks(
  entryId: string,
  chunks: ReadChunk[],
  headings: string[]
): {chunks: ReadChunk[]} | {error: ReadFailure['error']} {
  if (headings.length === 0) {
    return {chunks};
  }

  const selected = new Set<ReadChunk>();
  for (const heading of headings) {
    const needle = heading.toLowerCase();
    const byId = chunks.find(chunk => chunk.id.toLowerCase() === needle);
    const matches = byId ? [byId] : chunks.filter(chunk => chunk.heading.toLowerCase() === needle);
    if (matches.length === 0) {
      const suggestions = chunks
        .map(chunk => ({id: chunk.id, distance: editDistance(needle, chunk.heading.toLowerCase())}))
        .filter(({distance}) => distance <= 3)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 5)
        .map(({id}) => id);
      return {
        error: {
          code: 'ERR_SECTION_NOT_FOUND',
          message: `Section '${heading}' was not found on '${entryId}' with the selected filters. Use --list-sections to see available headings.`,
          suggestions
        }
      };
    }
    if (matches.length > 1) {
      return {
        error: {
          code: 'ERR_AMBIGUOUS_SECTION',
          message: `Multiple sections match '${heading}' on '${entryId}'. Use one of their section IDs.`,
          suggestions: matches.map(chunk => chunk.id)
        }
      };
    }
    const matched = matches[0];
    selected.add(matched);
    const startIdx = chunks.indexOf(matched);
    if (startIdx >= 0) {
      for (let i = startIdx + 1; i < chunks.length && chunks[i].level > matched.level; i++) {
        selected.add(chunks[i]);
      }
    }
  }
  return {chunks: chunks.filter(chunk => selected.has(chunk))};
}

function summaryDuplicatesFirstChunk(summary: string, chunks: ReadChunk[]): boolean {
  if (chunks.length === 0 || !('section' in chunks[0])) {
    return false;
  }
  const firstPara = chunks[0].section.markdown
    .split(/\n\n/)
    .map(s => s.trim())
    .find(
      s =>
        s && !s.startsWith('#') && !s.startsWith('```') && !s.startsWith('|') && !s.startsWith('-')
    );
  if (!firstPara) {
    return false;
  }
  const normSummary = summary.replace(/\s+/g, ' ').trim();
  const normFirstPara = firstPara.replace(/\s+/g, ' ').trim();
  return normSummary.length > 0 && normFirstPara.startsWith(normSummary);
}

function renderReadEntry(
  entry: CatalogEntryIR,
  chunks: ReadChunk[],
  emptySectionsHint?: string
): string {
  const lines = [
    `# ${entry.title} (\`${entry.id}\`)`,
    `Package: \`${entry.packageName}@${entry.packageVersion}\``
  ];
  if (entry.summary && !summaryDuplicatesFirstChunk(entry.summary, chunks)) {
    lines.push('', entry.summary);
  }
  if (entry.imports.length > 0) {
    lines.push('', '## Imports', '```tsx', ...entry.imports, '```');
  }
  if (entry.compositionRules.length > 0) {
    lines.push('', '## Implementation Rules', ...entry.compositionRules.map(rule => `- ${rule}`));
  }
  if (chunks.length === 0 && emptySectionsHint) {
    lines.push('', `> ${emptySectionsHint}`);
  }
  let hasApiHeading = false;
  for (const chunk of chunks) {
    if ('section' in chunk) {
      const {section} = chunk;
      const {level} = chunk;
      lines.push('', `${'#'.repeat(level)} ${section.heading}`, '', section.markdown);
      if (level === 2) {
        hasApiHeading = isApiHeading(section);
      }
    } else {
      if (!hasApiHeading && chunk.level === 3) {
        // Only synthesize `## API` when not already under a parent h2 heading
        const chunkIdx = chunks.indexOf(chunk);
        const hasParentH2 = chunks
          .slice(0, chunkIdx)
          .some(prev => 'section' in prev && prev.level === 2);
        if (!hasParentH2) {
          lines.push('', '## API');
          hasApiHeading = true;
        }
      }
      lines.push(
        '',
        renderDetailedExportMarkdown(chunk.apiExport, chunk.level, {
          preludeMarkdown: chunk.preludeMarkdown
        })
      );
    }
  }
  return lines.join('\n').trim() + '\n';
}

function renderReadSectionIndex(entry: CatalogEntryIR, sections: ReadSectionRef[]): string {
  const outline = sections.length
    ? sections
        .map(
          ({id, heading, category, level}) =>
            `${'  '.repeat(level - 2)}- ${heading} (\`${id}\`, ${category})`
        )
        .join('\n')
    : '_No matching sections._';
  return renderReadEntry(entry, []) + '\n' + outline + '\n';
}

function getChunkPartCount(chunk: ReadChunk): number {
  if ('section' in chunk) {
    return chunk.section.markdown.split('\n').length;
  }
  const {apiExport} = chunk;
  return apiExport.props.length + apiExport.events.length + apiExport.renderProps.length;
}

function sliceRange<T>(items: T[], start: number, end: number, baseOffset: number): T[] {
  const localStart = Math.max(0, start - baseOffset);
  const localEnd = Math.min(items.length, end - baseOffset);
  return localStart < localEnd ? items.slice(localStart, localEnd) : [];
}

function findUnclosedFence(lines: string[]): string | null {
  let openFence: string | null = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      openFence = openFence ? null : trimmed;
    }
  }
  return openFence;
}

function sliceReadChunk(chunk: ReadChunk, partStart: number, partEnd: number): ReadChunk {
  if ('section' in chunk) {
    const lines = chunk.section.markdown.split('\n');
    const sliceLines = lines.slice(partStart, partEnd);
    const prefixFence = partStart > 0 ? findUnclosedFence(lines.slice(0, partStart)) : null;
    const outputLines = prefixFence ? [prefixFence, ...sliceLines] : [...sliceLines];
    if (partEnd < lines.length && findUnclosedFence(outputLines)) {
      outputLines.push('```');
    }
    return {
      ...chunk,
      section: {
        ...chunk.section,
        markdown: outputLines.join('\n')
      }
    };
  }
  const exp = chunk.apiExport;
  const propsLen = exp.props.length;
  const eventsLen = exp.events.length;
  const slicedExport: ExportApiIR = {
    ...exp,
    description: partStart === 0 ? exp.description : undefined,
    constraints: partStart === 0 ? exp.constraints : [],
    callSignatures: partStart === 0 ? exp.callSignatures : [],
    typeText: partStart === 0 ? exp.typeText : undefined,
    props: sliceRange(exp.props, partStart, partEnd, 0),
    events: sliceRange(exp.events, partStart, partEnd, propsLen),
    renderProps: sliceRange(exp.renderProps, partStart, partEnd, propsLen + eventsLen)
  };
  return {
    ...chunk,
    apiExport: slicedExport
  };
}

function parseReadCursor(
  raw: string | undefined,
  cursorKey: string,
  chunks: ReadChunk[],
  listSections: boolean
): {start: number; startPart: number} | null {
  if (raw === undefined) {
    return {start: 0, startPart: 0};
  }
  const match = /^(\d+)(?:_(\d+))?\.([a-f0-9]+)$/.exec(raw);
  if (!match || match[3] !== cursorKey) {
    return null;
  }
  const start = Number(match[1]);
  const startPart = match[2] !== undefined ? Number(match[2]) : 0;
  if (!Number.isSafeInteger(start) || start < 0 || start >= chunks.length) {
    return null;
  }
  if (!Number.isSafeInteger(startPart) || startPart < 0) {
    return null;
  }
  if (startPart > 0 && (listSections || startPart >= getChunkPartCount(chunks[start]))) {
    return null;
  }
  return {start, startPart};
}

interface ReadPage {
  start: number;
  startPart: number;
  end: number;
  totalFirstChunkParts: number;
  allowSubChunking: boolean;
  project: (end: number) => ReadSuccess;
  projectSlice: (partEnd: number) => ReadSuccess;
}

function fitOversizedFirstChunk(
  result: ReadDocsResult,
  pageIndex: number,
  page: ReadPage,
  entryLimit: number,
  outputTokens: () => number
): {fitted: boolean; minSliceTokens: number} {
  if (!page.allowSubChunking || page.totalFirstChunkParts <= page.startPart + 1) {
    return {fitted: false, minSliceTokens: 0};
  }
  let lo = page.startPart + 1;
  let hi = page.totalFirstChunkParts - 1;
  let best = -1;
  let minSliceTokens = 0;

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    result.results[pageIndex] = page.projectSlice(mid);
    const tokens = outputTokens();
    if (mid === page.startPart + 1) {
      minSliceTokens = tokens;
    }
    if (tokens <= entryLimit) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (best !== -1) {
    result.results[pageIndex] = page.projectSlice(best);
    return {fitted: true, minSliceTokens};
  }
  if (minSliceTokens === 0) {
    result.results[pageIndex] = page.projectSlice(page.startPart + 1);
    minSliceTokens = outputTokens();
  }
  return {fitted: false, minSliceTokens};
}

function boundReadResult(
  result: ReadDocsResult,
  pages: Map<number, ReadPage>,
  maxTokens: number,
  output?: ReadOutputOptions
): void {
  const outputTokens = () =>
    estimateTokens(
      output ? formatReadOutput(result, output) : JSON.stringify(result, null, 2) + '\n'
    );
  if (outputTokens() <= maxTokens) {
    return;
  }

  const budgetError = (required: number, subject: string) =>
    new AgentDocsError(
      'ERR_INVALID_ARGS',
      `The token budget ${maxTokens} is too small for ${subject} (requires at least ${required}). Increase --max-tokens or request fewer entries.`,
      EXIT_CODES.INVALID_ARGS,
      {details: {maxTokens, minimumTokens: required}}
    );

  for (const [i, page] of pages) {
    result.results[i] = page.project(page.start);
  }
  const minimumTokens = outputTokens();
  if (minimumTokens > maxTokens) {
    throw budgetError(minimumTokens, 'the response metadata');
  }

  let remainingPages = pages.size;
  for (const [i, page] of pages) {
    const entryLimit = outputTokens() + Math.floor((maxTokens - outputTokens()) / remainingPages--);
    let current = result.results[i];
    for (let end = page.start + 1; end <= page.end; end++) {
      const next = page.project(end);
      result.results[i] = next;
      const tokens = outputTokens();
      if (tokens <= entryLimit) {
        current = next;
        continue;
      }
      if (end === page.start + 1) {
        const sliced = fitOversizedFirstChunk(result, i, page, entryLimit, outputTokens);
        if (sliced.fitted) {
          break;
        }
        result.results[i] = current;
        if (pages.size === 1) {
          throw budgetError(sliced.minSliceTokens || tokens, 'the next section or API export');
        }
        break;
      }
      result.results[i] = current;
      break;
    }
  }
}

export interface ReadDocsOptions extends CommonQueryOptions {
  ids: string[];
  sections?: SectionFilter[];
  listSections?: boolean;
  sectionHeadings?: string[];
  examplesOnly?: boolean;
  includeDeprecated?: boolean;
  maxTokens?: number;
  cursor?: string;
  output?: ReadOutputOptions;
  cliCommandPrefix?: string;
}

function extractFencedCodeBlocks(markdown: string): string {
  const lines = markdown.split('\n');
  const blocks: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let currentBlock: string[] = [];

  for (const line of lines) {
    if (!inFence) {
      const openMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (openMatch) {
        inFence = true;
        fenceChar = openMatch[1][0];
        fenceLen = openMatch[1].length;
        currentBlock = [line];
      }
    } else {
      currentBlock.push(line);
      const closeMatch = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`).exec(line);
      if (closeMatch) {
        blocks.push(currentBlock.join('\n'));
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        currentBlock = [];
      }
    }
  }
  if (inFence && currentBlock.length > 0) {
    blocks.push(currentBlock.join('\n'));
  }
  return blocks.join('\n\n');
}

export async function readDocsWithContext(
  options: ReadDocsOptions,
  context: QueryContext
): Promise<ReadDocsResult> {
  const ids = (options.ids || []).map(s => s.trim()).filter(Boolean);
  if (ids.length === 0) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide at least one document ID (for example: s2:ComboBox or rac:Dialog).',
      EXIT_CODES.INVALID_ARGS
    );
  }

  if (options.cursor !== undefined && (ids.length !== 1 || !options.cursor)) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide a non-empty cursor with exactly one document ID.',
      EXIT_CODES.INVALID_ARGS
    );
  }
  if (
    options.maxTokens !== undefined &&
    (!Number.isSafeInteger(options.maxTokens) || options.maxTokens < 1)
  ) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'maxTokens must be a positive safe integer.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  const headings = [...new Set((options.sectionHeadings ?? []).map(heading => heading.trim()))];
  if (headings.includes('') || (options.listSections && headings.length > 0)) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide non-empty section headings or IDs. Listing sections and reading specific headings are separate operations.',
      EXIT_CODES.INVALID_ARGS
    );
  }
  if (options.listSections && options.examplesOnly) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Cannot combine --list-sections with --examples-only.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  const {index, resolution, getSliceDir, getSearchRecords} = context;
  const defaultLibrary = options.defaultLibrary || 's2';
  const cliPrefix =
    options.cliCommandPrefix || (defaultLibrary === 'rac' ? 'react-aria' : 'spectrum');
  const followUpFlags = formatFollowUpFlags(options, resolution);
  const sections =
    options.sections?.length && !options.sections.includes('all')
      ? [...new Set(options.sections)].sort()
      : undefined;
  const continuationFlags = [
    ...(sections ? ['--sections', sections.join(',')] : []),
    ...(options.listSections ? ['--list-sections'] : []),
    ...headings.flatMap(heading => ['--section', quoteShellArg(heading)]),
    ...(options.examplesOnly ? ['--examples-only'] : []),
    ...(options.includeDeprecated ? ['--include-deprecated'] : []),
    ...(options.maxTokens === undefined ? [] : ['--max-tokens', String(options.maxTokens)]),
    ...(options.output?.format === 'json' ? ['--json'] : []),
    ...(options.output?.jsonContent === 'markdown' ? ['--json-content', 'markdown'] : []),
    ...(options.output?.includeResolution ? ['--include-resolution'] : []),
    followUpFlags
  ]
    .filter(Boolean)
    .join(' ');

  const results: ReadItemResult[] = [];
  const usedSnapshots = new Set<string>();
  const pages = new Map<number, ReadPage>();
  const relevantPackages = new Set<string>();
  const extraWarnings: DocWarning[] = [];
  for (const requestedId of ids) {
    const {library, slug} = parseQualifiedId(requestedId, defaultLibrary, resolution);
    if (!isSafeEntrySlug(slug)) {
      results.push({
        requestedId,
        ok: false,
        error: {
          code: 'ERR_INVALID_ID',
          message: `Document ID '${requestedId}' is not a valid documentation ID.`,
          suggestions: []
        }
      });
      continue;
    }
    const candidatePkgs = candidatePackagesForLookup(library, slug);

    let matchedData: {
      entry: CatalogEntryIR;
      prov: ResolvedPackageProvenance;
    } | null = null;
    const slugLower = slug.toLowerCase();
    const suggestionRecords = new Set<SearchIndexRecord>();

    for (const pkgName of candidatePkgs) {
      const prov = resolution.packages[pkgName];
      if (!prov) {
        continue;
      }
      const sliceDir = await getSliceDir(prov);
      const direct = readSliceEntryBySlug(sliceDir, library, slug);
      if (direct) {
        matchedData = {entry: direct.entry, prov};
        break;
      }

      // Case-insensitive exact ID/slug/title lookup via search index (without fuzzy hallucination!)
      const searchRecords = getSearchRecords(sliceDir);
      const exactRecord = searchRecords.find(
        r =>
          r.library === library &&
          (r.slug.toLowerCase() === slugLower || r.title.toLowerCase() === slugLower)
      );
      if (exactRecord) {
        const byExact = readSliceEntryBySlug(sliceDir, exactRecord.library, exactRecord.slug);
        if (byExact) {
          matchedData = {entry: byExact.entry, prov};
          break;
        }
      }

      for (const record of searchRecords) {
        if (record.library === library) {
          suggestionRecords.add(record);
        }
      }
    }

    // Fallback: if unqualified slug (e.g. `CalendarDate`) didn't match defaultLibrary, check other resolved packages for an exact title/slug match
    if (!matchedData && !requestedId.includes(':')) {
      for (const prov of Object.values(resolution.packages)) {
        const sliceDir = await getSliceDir(prov);
        const records = getSearchRecords(sliceDir);
        const exactRecord = records.find(
          r => r.slug.toLowerCase() === slugLower || r.title.toLowerCase() === slugLower
        );
        const found = exactRecord
          ? readSliceEntryBySlug(sliceDir, exactRecord.library, exactRecord.slug)
          : null;
        if (found) {
          matchedData = {entry: found.entry, prov};
          break;
        }
        for (const record of records) {
          suggestionRecords.add(record);
        }
      }
    }

    if (!matchedData) {
      for (const pkg of candidatePkgs) {
        relevantPackages.add(pkg);
      }
      const primaryPkg = candidatePkgs[0];
      const prov = resolution.packages[primaryPkg];
      const coverageWarning =
        library === 'react-stately' ? getStatelyCoverageWarning(resolution) : undefined;
      const versionNote = prov
        ? ` in ${prov.packageName}@${prov.packageVersion} (snapshot ${prov.snapshotId})`
        : ` (package '${primaryPkg}' is not resolved in this workspace)`;
      results.push({
        requestedId,
        ok: false,
        error: {
          code: coverageWarning ? 'ERR_SNAPSHOT_NOT_FOUND' : 'ERR_ENTRY_NOT_FOUND',
          message:
            coverageWarning?.message ?? `Document '${requestedId}' was not found${versionNote}.`,
          suggestions: suggestIds(suggestionRecords, slugLower, library)
        }
      });
      continue;
    }

    const {entry: rawEntry, prov} = matchedData;
    const includeDeprecated = Boolean(options.includeDeprecated);
    const examplesOnly = Boolean(options.examplesOnly);
    const fullEntry: CatalogEntryIR = {
      ...rawEntry,
      exports: rawEntry.exports.map(exp => filterExportDeprecatedMembers(exp, includeDeprecated))
    };
    usedSnapshots.add(prov.snapshotId);
    relevantPackages.add(prov.packageName);
    const allChunks = getReadChunks(fullEntry);
    const isGuideEntry = fullEntry.kind === 'guide' || fullEntry.kind === 'tokens';
    const isStylingGuide = fullEntry.slug.toLowerCase() === 'styling';
    const categoryChunks = sections
      ? allChunks.filter(
          chunk =>
            sections.includes(chunk.category) ||
            (sections.includes('guide') && isGuideEntry && 'section' in chunk) ||
            (sections.includes('styling') && isStylingGuide && 'section' in chunk)
        )
      : allChunks;
    let emptySectionsHint: string | undefined;
    if (sections && allChunks.length > 0 && categoryChunks.length === 0) {
      const availableKinds = [...new Set(allChunks.map(c => c.category))];
      emptySectionsHint = `No sections in '${fullEntry.id}' matched --sections ${sections.join(',')}. Available section kinds: ${availableKinds.join(', ')}. Use --list-sections to inspect available headings.`;
      extraWarnings.push({
        code: 'WARN_SECTIONS_EMPTY',
        message: emptySectionsHint,
        packageName: prov.packageName
      });
    }
    const selection = selectReadChunks(fullEntry.id, categoryChunks, headings);
    if ('error' in selection) {
      results.push({requestedId, ok: false, error: selection.error});
      continue;
    }
    const chunks = examplesOnly
      ? selection.chunks.flatMap(chunk => {
          if (!('section' in chunk)) {
            return [];
          }
          const codeOnly = extractFencedCodeBlocks(chunk.section.markdown);
          if (!codeOnly) {
            return [];
          }
          return [
            {
              ...chunk,
              section: {
                ...chunk.section,
                markdown: codeOnly
              }
            }
          ];
        })
      : selection.chunks;
    const selectedIds = new Set(chunks.map(chunk => chunk.id));
    const filteredIds = allChunks.map(chunk => chunk.id).filter(id => !selectedIds.has(id));
    const cursorScope = [
      fullEntry.id,
      prov.snapshotId,
      prov.sliceSha256,
      sections,
      ...(examplesOnly ? ['examples-only'] : []),
      ...(includeDeprecated ? ['deprecated'] : [])
    ];
    const cursorKey = createHash('sha256')
      .update(
        JSON.stringify(
          options.listSections || headings.length
            ? [...cursorScope, Boolean(options.listSections), [...selectedIds]]
            : cursorScope
        )
      )
      .digest('hex')
      .slice(0, 20);
    const parsedCursor = parseReadCursor(
      options.cursor,
      cursorKey,
      chunks,
      Boolean(options.listSections)
    );
    if (!parsedCursor) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        'This cursor does not match the document, snapshot, or section selection. Start a new read or use the original options.',
        EXIT_CODES.INVALID_ARGS
      );
    }
    const {start, startPart} = parsedCursor;
    const firstChunkParts = start < chunks.length ? getChunkPartCount(chunks[start]) : 0;

    const header =
      options.cursor !== undefined || options.listSections || headings.length > 0
        ? {...fullEntry, summary: '', imports: [], compositionRules: []}
        : {
            ...fullEntry,
            compositionRules:
              !examplesOnly &&
              (!sections || sections.includes('usage') || sections.includes('accessibility'))
                ? fullEntry.compositionRules
                : []
          };
    const buildReadSuccess = (
      selected: ReadChunk[],
      omittedAfterEnd: string[],
      truncated: boolean,
      nextCursor: string | undefined
    ): ReadSuccess => {
      const sectionIndex = options.listSections
        ? selected.map(({id, heading, category, level}) => ({id, heading, category, level}))
        : undefined;
      const pageEntry = {
        ...header,
        sections: sectionIndex
          ? []
          : selected.flatMap(chunk =>
              'section' in chunk ? [{...chunk.section, id: chunk.id}] : []
            ),
        exports: sectionIndex
          ? []
          : selected.flatMap(chunk => ('apiExport' in chunk ? [chunk.apiExport] : []))
      };
      return {
        requestedId,
        ok: true,
        id: fullEntry.id,
        provenance: {
          packageName: prov.packageName,
          packageVersion: prov.packageVersion,
          snapshotId: prov.snapshotId,
          exactMatch: prov.exactMatch,
          sourceUrl: fullEntry.sourceUrl
        },
        entry: pageEntry,
        markdown: sectionIndex
          ? renderReadSectionIndex(pageEntry, sectionIndex)
          : renderReadEntry(pageEntry, selected, emptySectionsHint),
        sectionIndex,
        includedSections: [...new Set(selected.map(chunk => chunk.id))],
        omittedSections: [...new Set([...filteredIds, ...omittedAfterEnd])],
        truncated,
        nextCursor,
        continueCommand:
          nextCursor && options.output?.continuation !== 'cursor'
            ? `${cliPrefix} read ${quoteShellArg(fullEntry.id)} --cursor ${nextCursor}${continuationFlags ? ` ${continuationFlags}` : ''}`
            : undefined
      };
    };

    const project = (end: number): ReadSuccess => {
      let selected: ReadChunk[];
      if (end <= start) {
        selected = [];
      } else if (startPart > 0) {
        selected = [
          sliceReadChunk(chunks[start], startPart, firstChunkParts),
          ...chunks.slice(start + 1, end)
        ];
      } else {
        selected = chunks.slice(start, end);
      }
      const truncated = end < chunks.length;
      const nextCursor = truncated
        ? end === start && startPart > 0
          ? `${start}_${startPart}.${cursorKey}`
          : `${end}.${cursorKey}`
        : undefined;
      return buildReadSuccess(
        selected,
        chunks.slice(end).map(chunk => chunk.id),
        truncated,
        nextCursor
      );
    };

    const projectSlice = (partEnd: number): ReadSuccess => {
      const selected = [sliceReadChunk(chunks[start], startPart, partEnd)];
      return buildReadSuccess(
        selected,
        chunks.slice(start + 1).map(chunk => chunk.id),
        true,
        `${start}_${partEnd}.${cursorKey}`
      );
    };

    if (start < chunks.length) {
      pages.set(results.length, {
        start,
        startPart,
        end: chunks.length,
        totalFirstChunkParts: firstChunkParts,
        allowSubChunking: !options.listSections,
        project,
        projectSlice
      });
    }
    results.push(project(chunks.length));
  }

  const warnings = [...warningsForPackages(resolution, relevantPackages), ...extraWarnings];
  const okCount = results.filter(r => r.ok).length;
  const failCount = results.length - okCount;
  if (okCount > 0 && failCount > 0) {
    warnings.push({
      code: 'WARN_PARTIAL_BATCH_MISS',
      message: `${failCount} of ${results.length} requested document IDs could not be resolved; ${okCount} succeeded.`
    });
  }

  const result: ReadDocsResult = {
    apiVersion: API_VERSION,
    snapshots: collectEnvelopeSnapshots(index, usedSnapshots),
    resolution,
    warnings,
    results
  };
  if (options.maxTokens !== undefined) {
    boundReadResult(result, pages, options.maxTokens, options.output);
  }
  return result;
}

/**
 * Batched multi-document read across one or more resolved per-package snapshots.
 * Returns per-entry `{ok: true | false}` results so one unknown ID never discards valid siblings.
 */
export async function readDocs(options: ReadDocsOptions): Promise<ReadDocsResult> {
  // Validate arguments before performing snapshot I/O
  const ids = (options.ids || []).map(s => s.trim()).filter(Boolean);
  if (ids.length === 0) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide at least one document ID (for example: s2:ComboBox or rac:Dialog).',
      EXIT_CODES.INVALID_ARGS
    );
  }
  if (options.cursor !== undefined && (ids.length !== 1 || !options.cursor)) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide a non-empty cursor with exactly one document ID.',
      EXIT_CODES.INVALID_ARGS
    );
  }
  if (
    options.maxTokens !== undefined &&
    (!Number.isSafeInteger(options.maxTokens) || options.maxTokens < 1)
  ) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'maxTokens must be a positive safe integer.',
      EXIT_CODES.INVALID_ARGS
    );
  }
  const headings = [...new Set((options.sectionHeadings ?? []).map(heading => heading.trim()))];
  if (headings.includes('') || (options.listSections && headings.length > 0)) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide non-empty section headings or IDs. Listing sections and reading specific headings are separate operations.',
      EXIT_CODES.INVALID_ARGS
    );
  }
  if (options.listSections && options.examplesOnly) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Cannot combine --list-sections with --examples-only.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  const context = await loadQueryContext(options);
  return readDocsWithContext(options, context);
}
