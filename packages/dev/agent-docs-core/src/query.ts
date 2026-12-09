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

export {LIBRARY_ALIAS_MAP, parseLibraryAlias, type QueryContext} from './query/shared.js';
export {
  listDocs,
  listVersions,
  searchDocs,
  type ListDocsOptions,
  type ListVersionsOptions,
  type SearchDocsOptions
} from './query/search.js';
export {readDocs, type ReadDocsOptions} from './query/read.js';
export {queryApi, queryApis, type QueryApiOptions, type QueryApisOptions} from './query/api.js';
export {
  prefetchDocs,
  queryIcons,
  queryTokens,
  type QueryIconsOptions,
  type QueryTokensOptions
} from './query/s2Assets.js';
export {
  formatTokenMatchMarkdown,
  matchTokens,
  oklabDeltaE,
  parseColorString,
  rgbaToHex,
  rgbaToOklab,
  type MatchTokensOptions,
  type RgbaTuple
} from './query/tokenMatch.js';
export {
  decodeSingleClass,
  decodeStyles,
  formatStyleDecodeMarkdown,
  parseCssClassLookup,
  readEncodedSegment,
  type DecodeStyleOptions
} from './query/styleDecode.js';
export {
  formatStyleInspectMarkdown,
  inspectStyle,
  type InspectStyleOptions
} from './query/styleInspect.js';
export {formatCheckMarkdown, runMacroCheck, type RunMacroCheckOptions} from './check/index.js';
export {ALL_CHECK_RULES, checkSourceFile} from './check/rules.js';
export {parseSourceToAst, transpileWorkspaceTypeScript} from './check/astParser.js';
export {diffDocs, type DiffDocsOptions} from './query/diff.js';
export {getCapabilityManifest} from './cliCommands.js';
