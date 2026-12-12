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

export const API_VERSION = 1 as const;
export const READER_SCHEMA_VERSION = 1 as const;
export const DEFAULT_SNAPSHOT_CDN_URL = 'https://react-spectrum.adobe.com/snapshots';

export type BrandId = 's2' | 'rac';
export type LibraryId = 's2' | 'rac' | 'react-aria' | 'react-stately' | 'internationalized';

export const EXIT_CODES = {
  OK: 0,
  INTERNAL_ERROR: 1,
  INVALID_ARGS: 2,
  NOT_FOUND: 3,
  OFFLINE_OR_NETWORK: 4,
  INTEGRITY_OR_SCHEMA: 5,
  CHECK_FAILED: 6
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export class AgentDocsError extends Error {
  readonly code: string;
  readonly exitCode: ExitCode;
  readonly suggestions?: string[];
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    exitCode: ExitCode = EXIT_CODES.INVALID_ARGS,
    options?: {suggestions?: string[]; details?: Record<string, unknown>}
  ) {
    super(message);
    this.name = 'AgentDocsError';
    this.code = code;
    this.exitCode = exitCode;
    this.suggestions = options?.suggestions;
    this.details = options?.details;
  }
}

export interface DocWarning {
  code: string;
  message: string;
  packageName?: string;
  details?: Record<string, unknown>;
}

export interface PackageSlicePointer {
  packageName: string;
  packageVersion: string;
  snapshotId: string;
  docRevision: number;
  schemaVersion: number;
  minReaderSchemaVersion: number;
  docsLayout: string;
  entryCount: number;
  sliceRelPath: string;
  sliceSha256: string;
  sliceBytes: number;
  verifiedEquivalentPatches: string[];
}

export interface SnapshotSummaryInfo {
  snapshotId: string;
  docRevision: number;
  generatedAt?: string;
  channel?: string;
  sourceTag: string | null;
  sourceCommit: string;
  extractorCommit: string;
  docsLayouts: Record<string, string>;
  packages: Record<string, string>;
  manifestPath: string;
  manifestSha256?: string;
  manifestBytes?: number;
  catalogPath: string;
  catalogSha256: string;
  catalogBytes: number;
}

export interface SnapshotManifest {
  schemaVersion: number;
  minReaderSchemaVersion: number;
  snapshotId: string;
  slices: Record<string, PackageSlicePointer>;
}

export interface SnapshotIndex {
  schemaVersion: number;
  minReaderSchemaVersion: number;
  updatedAt: string;
  latest: Record<string, string>;
  channels?: Record<string, Record<string, PackageSlicePointer>>;
  packages: Record<string, Record<string, PackageSlicePointer>>;
  snapshots: Record<string, SnapshotSummaryInfo>;
}

export interface PropIR {
  name: string;
  type: string;
  required: boolean;
  defaultValue?: string;
  description: string;
  inheritedFrom?: string;
  deprecated?: boolean;
  deprecationMessage?: string;
}

export interface RenderPropIR {
  name: string;
  type: string;
  selector?: string;
  description: string;
  deprecated?: boolean;
  deprecationMessage?: string;
}

export interface GenericParamIR {
  name: string;
  constraint?: string;
  defaultType?: string;
}

export interface ExportApiIR {
  name: string;
  exportKind: 'component' | 'hook' | 'function' | 'class' | 'interface' | 'type';
  typeParameters: GenericParamIR[];
  props: PropIR[];
  events: PropIR[];
  renderProps: RenderPropIR[];
  slots: string[];
  callSignatures: Array<{
    signature: string;
    parameters: Array<{name: string; type: string; optional: boolean; description: string}>;
    returnType: string;
  }>;
  constraints: Array<{
    kind: 'controlled-pair' | 'mutual-exclusion' | 'style-restriction';
    props: string[];
    description: string;
  }>;
  returnTypeMembers?: PropIR[];
  callbackOptions?: Array<{
    name: string;
    propName: string;
    members: PropIR[];
  }>;
  typeText?: string;
  description?: string;
}

export interface CatalogSectionIR {
  id: string;
  heading: string;
  category: 'usage' | 'api' | 'accessibility' | 'styling' | 'testing' | 'guide';
  level?: number;
  markdown: string;
}

export interface CatalogEntryIR {
  schemaVersion: number;
  minReaderSchemaVersion?: number;
  id: string;
  slug: string;
  library: LibraryId;
  packageName: string;
  packageVersion: string;
  kind: string;
  title: string;
  summary: string;
  keywords: string[];
  sourceUrl: string;
  imports: string[];
  compositionRules: string[];
  exports: ExportApiIR[];
  sections: CatalogSectionIR[];
}

export interface SearchIndexRecord {
  id: string;
  slug: string;
  library: LibraryId;
  packageName: string;
  packageVersion: string;
  kind: string;
  title: string;
  summary: string;
  keywords: string[];
  exports: string[];
  imports: string[];
  sourceUrl: string;
}

export type ColorRole =
  | 'backgroundColor'
  | 'color'
  | 'borderColor'
  | 'outlineColor'
  | 'fill'
  | 'stroke';

export interface VisualColorTokenEntry {
  token: string;
  semantic: boolean;
  light: [number, number, number, number];
  dark: [number, number, number, number];
  forcedColors?: string;
}

export interface VisualTypographyEntry {
  token: string;
  role: string;
  fontSizePx: number;
  fontWeight: number;
  fontWeightToken: string;
  lineHeight: string;
  fontFamily: string;
  color: string;
}

export interface VisualScaleEntry {
  token: string;
  px?: number;
  cssValue: string;
}

export interface VisualShadowEntry {
  token: string;
  cssValue: string;
}

export interface S2StyleMacroDecoderData {
  properties: Record<string, string>;
  conditions: Record<string, string>;
  hashedConditions?: Record<string, string>;
  customProperties?: Record<string, string>;
  values: Record<string, Record<string, string>>;
  conditionAliases?: Record<string, string | string[]>;
  cssValueToTokens: Record<string, Record<string, string[]>>;
  baseColorCssValueToTokens?: Record<string, string[]>;
  cssPropertyToThemeProperty?: Record<string, string>;
}

export interface S2StyleMacroVisualTokens {
  baseColors: VisualColorTokenEntry[];
  semanticColors: Partial<Record<ColorRole, VisualColorTokenEntry[]>>;
  typography: VisualTypographyEntry[];
  borderRadius: VisualScaleEntry[];
  borderWidth: VisualScaleEntry[];
  spacing: VisualScaleEntry[];
  padding: VisualScaleEntry[];
  shadows: VisualShadowEntry[];
}

export interface S2Assets {
  schemaVersion: number;
  packageName: string;
  packageVersion: string;
  icons: string[];
  iconAliases: Record<string, string[]>;
  illustrations: Array<{id: string; subpath: string}>;
  styleMacro: {
    categories: Record<
      string,
      Record<
        string,
        {
          values?: string[];
          additionalTypes?: string[];
          mapping?: Record<string, string>;
          description?: string;
        }
      >
    >;
    spacingScale: Record<string, Array<string | number>>;
    decoder?: S2StyleMacroDecoderData;
    visualTokens?: S2StyleMacroVisualTokens;
  };
}

export interface PackageInstanceResolution {
  packageName: string;
  version: string;
  importer: 'workspace' | string;
  source: 'installed' | 'lockfile' | 'override' | 'latest-fallback' | 'inferred';
  resolvedPath?: string;
}

export interface ResolvedPackageProvenance {
  packageName: string;
  packageVersion: string;
  requestedVersion: string;
  importer: 'workspace' | string;
  source: 'installed' | 'lockfile' | 'override' | 'latest-fallback' | 'inferred';
  snapshotId: string;
  exactMatch: boolean;
  matchedViaVerifiedPatch?: string;
  /**
   * Version the workspace actually uses when a `--version` / `--snapshot` override selected docs
   * for a different version (see `WARN_VERSION_DIFFERS_FROM_WORKSPACE`).
   */
  workspaceVersion?: string;
  slicePath: string;
  sliceSha256: string;
  availableVersions?: string[];
}

export interface ResolutionState {
  cwd: string;
  workspaceDir: string | null;
  workspacePackageName: string | null;
  lockfilePath: string | null;
  lockfileKind: 'npm' | 'yarn-berry' | 'yarn-classic' | 'pnpm' | 'unsupported' | null;
  packages: Record<string, ResolvedPackageProvenance>;
  instances: PackageInstanceResolution[];
  warnings: DocWarning[];
}

export interface SnapshotEnvelopeRef {
  snapshotId: string;
  schemaVersion: number;
  sourceTag: string | null;
  sourceCommit: string;
  docRevision: number;
  packages: Record<string, string>;
}

export type SectionFilter =
  | 'usage'
  | 'api'
  | 'accessibility'
  | 'styling'
  | 'testing'
  | 'guide'
  | 'all';

export interface CommonQueryOptions {
  cwd?: string;
  resolution?: ResolutionState;
  cacheDir?: string;
  snapshotSource?: string;
  offline?: boolean;
  refresh?: boolean;
  allowLatestFallback?: boolean;
  strictVersion?: boolean;
  versionOverride?: string;
  snapshotOverride?: string;
  defaultLibrary?: LibraryId;
}

export interface SearchHit {
  id: string;
  title: string;
  kind: string;
  library: LibraryId;
  summary: string;
  score: number;
  exports: string[];
  sourceUrl: string;
  provenance: {
    packageName: string;
    packageVersion: string;
    snapshotId: string;
    exactMatch: boolean;
  };
  followUpCommands: string[];
}

export interface SearchDocsResult {
  apiVersion: typeof API_VERSION;
  query: string;
  libraryFilter: LibraryId | null;
  snapshots: Record<string, SnapshotEnvelopeRef>;
  resolution: ResolutionState;
  warnings: DocWarning[];
  /** Context flags that every `followUpCommands` entry ends with; empty when there are none. */
  followUpFlags: string;
  results: SearchHit[];
}

export interface ListEntryItem {
  id: string;
  title: string;
  kind: string;
  library: LibraryId;
  summary: string;
  exports: string[];
  sourceUrl: string;
  provenance: {
    packageName: string;
    packageVersion: string;
    snapshotId: string;
    exactMatch: boolean;
  };
}

export interface ListDocsResult {
  apiVersion: typeof API_VERSION;
  libraryFilter: LibraryId | null;
  kindFilter: string[] | null;
  totalCount: number;
  truncated: boolean;
  countsByLibrary: Record<string, number>;
  countsByKind: Record<string, number>;
  snapshots: Record<string, SnapshotEnvelopeRef>;
  resolution: ResolutionState;
  warnings: DocWarning[];
  entries: ListEntryItem[];
}

export interface PublishedVersionInfo {
  version: string;
  snapshotId: string;
  docRevision: number;
  entryCount: number;
  verifiedEquivalentPatches: string[];
}

export interface PublishedChannelInfo {
  channel: string;
  version: string;
  snapshotId: string;
  docRevision: number;
  entryCount: number;
}

export interface PackageVersionsSummary {
  packageName: string;
  latest: string | null;
  versions: PublishedVersionInfo[];
  channels: PublishedChannelInfo[];
}

export interface ListVersionsResult {
  apiVersion: typeof API_VERSION;
  updatedAt: string;
  libraryFilter: LibraryId | null;
  packageFilter: string | null;
  packages: PackageVersionsSummary[];
}

export interface ReadSectionRef {
  id: string;
  heading: string;
  category: CatalogSectionIR['category'];
  level: number;
}

export type ReadItemResult =
  | {
      requestedId: string;
      ok: true;
      id: string;
      provenance: {
        packageName: string;
        packageVersion: string;
        snapshotId: string;
        exactMatch: boolean;
        sourceUrl: string;
      };
      entry: CatalogEntryIR;
      markdown: string;
      sectionIndex?: ReadSectionRef[];
      includedSections: string[];
      omittedSections: string[];
      truncated: boolean;
      nextCursor?: string;
      continueCommand?: string;
    }
  | {
      requestedId: string;
      ok: false;
      error: {
        code: string;
        message: string;
        suggestions?: string[];
      };
    };

export interface ReadDocsResult {
  apiVersion: typeof API_VERSION;
  snapshots: Record<string, SnapshotEnvelopeRef>;
  resolution: ResolutionState;
  warnings: DocWarning[];
  results: ReadItemResult[];
}

export interface ApiDocsResult {
  apiVersion: typeof API_VERSION;
  requestedId: string;
  resolvedId: string;
  provenance: {
    packageName: string;
    packageVersion: string;
    snapshotId: string;
    exactMatch: boolean;
    sourceUrl: string;
  };
  snapshots: Record<string, SnapshotEnvelopeRef>;
  resolution: ResolutionState;
  warnings: DocWarning[];
  imports: string[];
  exports: ExportApiIR[];
  markdown: string;
}

export type ApiBatchItemResult =
  | {
      requestedId: string;
      ok: true;
      resolvedId: string;
      provenance: ApiDocsResult['provenance'];
      warnings: DocWarning[];
      imports: string[];
      exports: ExportApiIR[];
      markdown: string;
    }
  | {
      requestedId: string;
      ok: false;
      error: {
        code: string;
        message: string;
        suggestions?: string[];
      };
    };

export interface ApiBatchDocsResult {
  apiVersion: typeof API_VERSION;
  snapshots: Record<string, SnapshotEnvelopeRef>;
  resolution: ResolutionState;
  warnings: DocWarning[];
  results: ApiBatchItemResult[];
  markdown: string;
}

export interface TokensDocsResult {
  apiVersion: typeof API_VERSION;
  query: string | null;
  propertyFilter: string | null;
  totalMatchedProperties?: number;
  provenance: {
    packageName: string;
    packageVersion: string;
    snapshotId: string;
    exactMatch: boolean;
  };
  snapshots: Record<string, SnapshotEnvelopeRef>;
  resolution: ResolutionState;
  warnings: DocWarning[];
  properties: Array<{
    property: string;
    description: string;
    matchedValues: string[];
    matchingValueCount: number;
    totalValueCount: number;
    valueNotes?: string[];
  }>;
  markdown: string;
}

export type IllustrationStyleFilter = 'linear' | 'gradient' | 'gradient1' | 'gradient2';

export interface IconsDocsResult {
  apiVersion: typeof API_VERSION;
  terms: string[];
  assetKind: 'icons' | 'illustrations';
  styleFilter?: IllustrationStyleFilter | null;
  provenance: {
    packageName: string;
    packageVersion: string;
    snapshotId: string;
    exactMatch: boolean;
  };
  snapshots: Record<string, SnapshotEnvelopeRef>;
  resolution: ResolutionState;
  warnings: DocWarning[];
  matches: string[];
  /** Search terms that matched no asset name or alias. */
  unmatchedTerms: string[];
  importExample: string;
  markdown: string;
}

export interface CacheStatusResult {
  apiVersion: typeof API_VERSION;
  cacheDir: string;
  exists: boolean;
  indexCount: number;
  manifestCount: number;
  sliceCount: number;
  totalBytes: number;
  slices: Array<{
    key: string;
    bytes: number;
    extractedAt: string | null;
  }>;
}

export interface CacheClearResult {
  apiVersion: typeof API_VERSION;
  cacheDir: string;
  cleared: boolean;
  removedBytes: number;
}

export interface PrefetchDocsResult {
  apiVersion: typeof API_VERSION;
  cacheDir: string;
  resolution: ResolutionState;
  warnings: DocWarning[];
  prefetchedSlices: Array<{
    packageName: string;
    packageVersion: string;
    snapshotId: string;
    sliceSha256: string;
    localDir: string;
  }>;
}

export interface DiffMemberChange {
  name: string;
  changes: string[];
  before: {
    type: string;
    required?: boolean;
    defaultValue?: string;
    selector?: string;
    deprecated?: boolean;
    deprecationMessage?: string;
  };
  after: {
    type: string;
    required?: boolean;
    defaultValue?: string;
    selector?: string;
    deprecated?: boolean;
    deprecationMessage?: string;
  };
}

export interface DiffExportResult {
  name: string;
  exportKind: ExportApiIR['exportKind'];
  addedProps: PropIR[];
  removedProps: PropIR[];
  changedProps: DiffMemberChange[];
  addedEvents: PropIR[];
  removedEvents: PropIR[];
  changedEvents: DiffMemberChange[];
  addedRenderProps: RenderPropIR[];
  removedRenderProps: RenderPropIR[];
  changedRenderProps: DiffMemberChange[];
  addedSlots: string[];
  removedSlots: string[];
}

export type DiffEntryStatus = 'unchanged' | 'changed' | 'added' | 'removed' | 'not-found';

export interface DiffEntryProvenance {
  packageName: string;
  packageVersion: string;
  snapshotId: string;
  exactMatch: boolean;
}

export interface DiffEntryResult {
  requestedId: string;
  id: string;
  title?: string;
  kind?: string;
  status: DiffEntryStatus;
  from?: DiffEntryProvenance;
  to?: DiffEntryProvenance;
  imports: {
    added: string[];
    removed: string[];
  };
  exports: {
    added: Array<{name: string; exportKind: ExportApiIR['exportKind']}>;
    removed: Array<{name: string; exportKind: ExportApiIR['exportKind']}>;
    changed: DiffExportResult[];
  };
  sections: {
    added: string[];
    removed: string[];
  };
  error?: {
    code: string;
    message: string;
    suggestions?: string[];
  };
}

export interface DiffCatalogEntrySummary {
  id: string;
  title: string;
  kind: string;
  summary: string;
}

export interface DiffCatalogChangedSummary {
  id: string;
  title: string;
  kind: string;
  addedExports: string[];
  removedExports: string[];
  addedProps: number;
  removedProps: number;
  changedProps: number;
  newlyDeprecated: number;
  importsChanged: boolean;
  sectionsChanged: boolean;
}

export interface DiffCatalogResult {
  addedEntries: DiffCatalogEntrySummary[];
  removedEntries: DiffCatalogEntrySummary[];
  changedEntries: DiffCatalogChangedSummary[];
  unchangedCount: number;
  docsOnlyChangedCount: number;
}

export interface DiffDocsResult {
  apiVersion: typeof API_VERSION;
  mode: 'catalog' | 'entries';
  libraryFilter: LibraryId | null;
  from: {
    spec: string;
    packages: Record<string, {packageVersion: string; snapshotId: string; exactMatch: boolean}>;
  };
  to: {
    spec: string;
    packages: Record<string, {packageVersion: string; snapshotId: string; exactMatch: boolean}>;
  };
  fromResolution: ResolutionState;
  toResolution: ResolutionState;
  snapshots: Record<string, SnapshotEnvelopeRef>;
  warnings: DocWarning[];
  catalogDiff?: DiffCatalogResult;
  entryDiffs: DiffEntryResult[];
}

export interface TokenMatchCandidate {
  token: string;
  semantic: boolean;
  property: string;
  deltaE?: number;
  deltaPx?: number;
  exact: boolean;
  lightHex?: string;
  darkHex?: string;
  forcedColors?: string;
  cssValue?: string;
  details?: string;
}

export interface TokenMatchResult {
  apiVersion: typeof API_VERSION;
  matchKind:
    | 'color'
    | 'color-pair'
    | 'spacing'
    | 'padding'
    | 'borderRadius'
    | 'borderWidth'
    | 'font'
    | 'shadow';
  query: {
    match?: string;
    matchLight?: string;
    matchDark?: string;
    property?: string | null;
    mode?: 'light' | 'dark';
  };
  provenance: {
    packageName: string;
    packageVersion: string;
    snapshotId: string;
    exactMatch: boolean;
  };
  snapshots: Record<string, SnapshotEnvelopeRef>;
  resolution: ResolutionState;
  warnings: DocWarning[];
  semanticMatches: TokenMatchCandidate[];
  paletteMatches: TokenMatchCandidate[];
  markdown: string;
}

export interface DecodedStyleClass {
  className: string;
  kind: 'atomic' | 'css-macro' | 'dev-metadata' | 'unknown';
  property: string | null;
  themeProperty?: string | null;
  customProperty?: string | null;
  cssValue: string | null;
  tokens: string[];
  conditions: string[];
  layer: string | null;
  layerEstimated?: boolean;
  resolvedFromCss?: boolean;
  note?: string;
}

export interface StyleDecodeWarning {
  code: string;
  property?: string;
  classes?: string[];
  layer?: string | null;
  message: string;
}

export interface StyleDecodeResult {
  apiVersion: typeof API_VERSION;
  input: string;
  cssFile: string | null;
  provenance: {
    packageName: string;
    packageVersion: string;
    snapshotId: string;
    exactMatch: boolean;
  };
  snapshots: Record<string, SnapshotEnvelopeRef>;
  resolution: ResolutionState;
  warnings: DocWarning[];
  decoded: DecodedStyleClass[];
  diagnostics: StyleDecodeWarning[];
  markdown: string;
}

export interface StyleInspectLayer {
  layer: string;
  rules: string[];
}

export interface StyleInspectDroppedItem {
  kind: 'property' | 'condition';
  property: string;
  condition?: string;
  suggestion?: string;
  message: string;
}

export interface StyleInspectResult {
  apiVersion: typeof API_VERSION;
  source: {
    kind: 'inline' | 'file';
    expression?: string;
    file?: string;
    line?: number;
    macroName: 'style' | 'iconStyle';
  };
  s2Package: {
    version: string;
    resolvedPath: string;
  };
  inputStyle: Record<string, unknown>;
  expandedShorthands: Record<string, Record<string, unknown>>;
  className: string;
  mergedClassName?: string;
  propsApplied?: Record<string, unknown>;
  overridesApplied?: Record<string, unknown>;
  layers: StyleInspectLayer[];
  css: string;
  dropped: StyleInspectDroppedItem[];
  warnings: DocWarning[];
  markdown: string;
}

export type CheckSeverity = 'error' | 'warning';

export interface CheckDiagnostic {
  file: string;
  line: number;
  col: number;
  severity: CheckSeverity;
  rule: string;
  message: string;
  suggestion?: string;
  docsId?: string;
}

export interface CheckResult {
  apiVersion: typeof API_VERSION;
  cwd: string;
  filesChecked: number;
  errorCount: number;
  warningCount: number;
  ok: boolean;
  diagnostics: CheckDiagnostic[];
  warnings: DocWarning[];
  markdown: string;
}

export interface CliCapabilityManifest {
  apiVersion: typeof API_VERSION;
  readerSchemaVersion: typeof READER_SCHEMA_VERSION;
  cliName: string;
  packageName: string;
  packageVersion: string;
  defaultLibrary: LibraryId;
  supportedSnapshotSchemaVersions: number[];
  commands: Array<{
    name: string;
    summary: string;
    usage: string;
    flags: string[];
  }>;
  exitCodes: Record<string, number>;
}
