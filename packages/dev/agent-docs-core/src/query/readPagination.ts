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
  CatalogSectionIR,
  EXIT_CODES,
  ExportApiIR,
  ReadDocsResult,
  ReadItemResult,
  ReadSectionRef
} from '../types.js';
import {estimateTokens} from './shared.js';
import {formatReadOutput, ReadOutputOptions} from '../format.js';

export type ReadChunk = ReadSectionRef &
  ({section: CatalogSectionIR} | {apiExport: ExportApiIR; preludeMarkdown?: string});
export type ReadSuccess = Extract<ReadItemResult, {ok: true}>;

export interface ReadPage {
  start: number;
  startPart: number;
  end: number;
  totalFirstChunkParts: number;
  allowSubChunking: boolean;
  project: (end: number) => ReadSuccess;
  projectSlice: (partEnd: number) => ReadSuccess;
}

export function getChunkPartCount(chunk: ReadChunk): number {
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

export function sliceReadChunk(chunk: ReadChunk, partStart: number, partEnd: number): ReadChunk {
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

export function parseReadCursor(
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

export function boundReadResult(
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
