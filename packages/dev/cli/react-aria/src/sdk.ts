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
  type ApiBatchDocsResult,
  type ApiDocsResult,
  type CommonQueryOptions,
  diffDocs as coreDiffDocs,
  listDocs as coreListDocs,
  listVersions as coreListVersions,
  prefetchDocs as corePrefetchDocs,
  queryApi as coreQueryApi,
  queryApis as coreQueryApis,
  readDocs as coreReadDocs,
  resolveWorkspace as coreResolveWorkspace,
  searchDocs as coreSearchDocs,
  type DiffDocsOptions,
  type DiffDocsResult,
  type ListDocsOptions,
  type ListDocsResult,
  type ListVersionsOptions,
  type ListVersionsResult,
  type PrefetchDocsResult,
  type QueryApiOptions,
  type QueryApisOptions,
  type ReadDocsOptions,
  type ReadDocsResult,
  type ResolutionState,
  type SearchDocsOptions,
  type SearchDocsResult
} from '../../../agent-docs-core/src/index.js';

export {
  AgentDocsError,
  API_VERSION,
  clearCacheDir,
  DEFAULT_SNAPSHOT_CDN_URL,
  EXIT_CODES,
  getCacheStatus,
  getCapabilityManifest,
  READER_SCHEMA_VERSION,
  resolveDefaultCacheDir,
  type ApiBatchDocsResult,
  type ApiBatchItemResult,
  type ApiDocsResult,
  type BrandId,
  type CacheClearResult,
  type CacheStatusResult,
  type CatalogEntryIR,
  type CatalogSectionIR,
  type CliCapabilityManifest,
  type CommonQueryOptions,
  type DiffCatalogChangedSummary,
  type DiffCatalogEntrySummary,
  type DiffDocsOptions,
  type DiffDocsResult,
  type DiffEntryProvenance,
  type DiffEntryResult,
  type DiffExportResult,
  type DiffMemberChange,
  type DocWarning,
  type ExitCode,
  type ExportApiIR,
  type GenericParamIR,
  type LibraryId,
  type ListDocsOptions,
  type ListDocsResult,
  type ListEntryItem,
  type ListVersionsOptions,
  type ListVersionsResult,
  type PackageInstanceResolution,
  type PackageSlicePointer,
  type PackageVersionsSummary,
  type PrefetchDocsResult,
  type PropIR,
  type PublishedChannelInfo,
  type PublishedVersionInfo,
  type QueryApiOptions,
  type QueryApisOptions,
  type ReadDocsOptions,
  type ReadDocsResult,
  type ReadItemResult,
  type ReadSectionRef,
  type RenderPropIR,
  type ResolutionState,
  type ResolvedPackageProvenance,
  type SearchDocsOptions,
  type SearchDocsResult,
  type SearchHit,
  type SectionFilter,
  type SnapshotEnvelopeRef
} from '../../../agent-docs-core/src/index.js';

export function resolveWorkspace(options: CommonQueryOptions = {}): Promise<ResolutionState> {
  return coreResolveWorkspace({defaultLibrary: 'rac', ...options});
}

export function searchDocs(options: SearchDocsOptions): Promise<SearchDocsResult> {
  return coreSearchDocs({defaultLibrary: 'rac', ...options});
}

export function listDocs(options: ListDocsOptions = {}): Promise<ListDocsResult> {
  return coreListDocs({defaultLibrary: 'rac', ...options});
}

export function listVersions(options: ListVersionsOptions = {}): Promise<ListVersionsResult> {
  return coreListVersions({defaultLibrary: 'rac', ...options});
}

export function readDocs(options: ReadDocsOptions): Promise<ReadDocsResult> {
  return coreReadDocs({defaultLibrary: 'rac', ...options});
}

export function queryApi(options: QueryApiOptions): Promise<ApiDocsResult> {
  return coreQueryApi({defaultLibrary: 'rac', ...options});
}

export function queryApis(options: QueryApisOptions): Promise<ApiBatchDocsResult> {
  return coreQueryApis({defaultLibrary: 'rac', ...options});
}

export function diffDocs(options: DiffDocsOptions = {}): Promise<DiffDocsResult> {
  return coreDiffDocs({defaultLibrary: 'rac', ...options});
}

export function prefetchDocs(options: CommonQueryOptions = {}): Promise<PrefetchDocsResult> {
  return corePrefetchDocs({defaultLibrary: 'rac', ...options});
}
