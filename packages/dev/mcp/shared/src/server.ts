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
  BrandId,
  CommonQueryOptions,
  decodeStyles,
  EVERGREEN_SKILL_METADATA,
  EXIT_CODES,
  findNearestPackageJson,
  formatQueryJson,
  formatReadOutput,
  formatSearchMarkdown,
  getEvergreenSkillMarkdown,
  inspectStyle,
  LibraryId,
  matchTokens,
  queryApi,
  queryIcons,
  queryTokens,
  readDocs,
  ReadOutputOptions,
  ResolutionState,
  resolveWorkspace,
  runMacroCheck,
  searchDocs,
  SectionFilter
} from '../../../agent-docs-core/src/index.js';
import {fileURLToPath} from 'url';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {RootsListChangedNotificationSchema} from '@modelcontextprotocol/sdk/types.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';

export type ServerBrand = BrandId;

export interface StartServerOptions {
  defaultCwd?: string;
}

const LIBRARY_ENUM = z.enum(['s2', 'rac', 'react-aria', 'react-stately', 'internationalized']);
const SECTION_ENUM = z.enum([
  'usage',
  'api',
  'accessibility',
  'styling',
  'testing',
  'guide',
  'all'
]);
const FORMAT_ENUM = z.enum(['markdown', 'json']);

const VERSION_SOURCE_ENUM = z.enum([
  'installed',
  'lockfile',
  'override',
  'latest-fallback',
  'inferred'
]);
const RESOLUTION_SCHEMA = z.object({
  cwd: z.string(),
  workspaceDir: z.string().nullable(),
  workspacePackageName: z.string().nullable(),
  lockfilePath: z.string().nullable(),
  lockfileKind: z.enum(['npm', 'yarn-berry', 'yarn-classic', 'pnpm', 'unsupported']).nullable(),
  packages: z.record(
    z.string(),
    z.object({
      packageName: z.string(),
      packageVersion: z.string(),
      requestedVersion: z.string(),
      importer: z.string(),
      source: VERSION_SOURCE_ENUM,
      snapshotId: z.string(),
      exactMatch: z.boolean(),
      matchedViaVerifiedPatch: z.string().optional(),
      workspaceVersion: z.string().optional(),
      slicePath: z.string(),
      sliceSha256: z.string(),
      availableVersions: z.array(z.string()).optional()
    })
  ),
  instances: z.array(
    z.object({
      packageName: z.string(),
      version: z.string(),
      importer: z.string(),
      source: VERSION_SOURCE_ENUM,
      resolvedPath: z.string().optional()
    })
  ),
  warnings: z.array(
    z.object({
      code: z.string(),
      message: z.string(),
      packageName: z.string().optional(),
      details: z.record(z.string(), z.unknown()).optional()
    })
  )
});

function serializePackageVersionsOverride(
  packageVersions?: Record<string, string>,
  version?: string
): string | undefined {
  if (packageVersions && Object.keys(packageVersions).length > 0) {
    return Object.entries(packageVersions)
      .map(([pkg, ver]) => (pkg === '*' ? ver : `${pkg}@${ver}`))
      .join(',');
  }
  if (version && version.trim()) {
    return version.trim();
  }
  return undefined;
}

function fileUriToPathSafe(uri: string): string | null {
  if (!uri.startsWith('file://')) {
    return null;
  }
  try {
    return fileURLToPath(uri);
  } catch {
    return null;
  }
}

interface RootsCache {
  roots: string[] | null;
}

async function discoverMcpClientRoots(server: McpServer, cache: RootsCache): Promise<string[]> {
  if (cache.roots !== null) {
    return cache.roots;
  }
  const caps = server.server.getClientCapabilities();
  if (!caps?.roots) {
    return [];
  }
  try {
    const res = await server.server.listRoots();
    const paths: string[] = [];
    for (const root of res.roots || []) {
      const fsPath = fileUriToPathSafe(root.uri);
      if (fsPath) {
        paths.push(fsPath);
      }
    }
    cache.roots = paths;
    return paths;
  } catch {
    return [];
  }
}

async function probeMatchingMcpRoots(
  clientRoots: string[],
  options: {offline?: boolean; strictVersion?: boolean; defaultLibrary: LibraryId}
): Promise<Array<{root: string; state: ResolutionState}>> {
  const matched: Array<{root: string; state: ResolutionState}> = [];
  for (const root of clientRoots) {
    try {
      const state = await resolveWorkspace({
        cwd: root,
        offline: options.offline,
        strictVersion: options.strictVersion,
        allowLatestFallback: false,
        defaultLibrary: options.defaultLibrary
      });
      matched.push({root, state});
    } catch {
      // Root does not contain Spectrum/Aria dependencies
    }
  }
  return matched;
}

async function resolveFromMcpRoots(
  server: McpServer,
  rootsCache: RootsCache,
  options: {
    offline?: boolean;
    strictVersion?: boolean;
    defaultLibrary: LibraryId;
    allowAmbiguous?: boolean;
  }
): Promise<{cwd?: string; resolution?: ResolutionState; firstRoot?: string}> {
  const clientRoots = await discoverMcpClientRoots(server, rootsCache);
  if (clientRoots.length === 0) {
    return {};
  }
  if (clientRoots.length === 1) {
    return {cwd: clientRoots[0], firstRoot: clientRoots[0]};
  }
  const matchedRoots = await probeMatchingMcpRoots(clientRoots, {
    offline: options.offline,
    strictVersion: options.strictVersion,
    defaultLibrary: options.defaultLibrary
  });
  if (matchedRoots.length === 1) {
    return {
      cwd: matchedRoots[0].root,
      resolution: matchedRoots[0].state,
      firstRoot: clientRoots[0]
    };
  }
  if (matchedRoots.length > 1 && !options.allowAmbiguous) {
    throw new AgentDocsError(
      'ERR_AMBIGUOUS_WORKSPACE_ROOTS',
      `Multiple MCP workspace roots contain React Spectrum / React Aria dependencies (${matchedRoots.map(c => c.root).join(', ')}). Pass 'cwd' explicitly to select the target workspace.`,
      EXIT_CODES.INVALID_ARGS
    );
  }
  return {firstRoot: clientRoots[0]};
}

async function resolveMcpQueryOptions(
  server: McpServer,
  rootsCache: RootsCache,
  defaultLibrary: LibraryId,
  serverDefaultCwd: string | undefined,
  toolArgs: {
    cwd?: string;
    version?: string;
    packageVersions?: Record<string, string>;
    snapshot?: string;
    resolution?: unknown;
    offline?: boolean;
    strictVersion?: boolean;
    allowLatestFallback?: boolean;
  }
): Promise<CommonQueryOptions> {
  const versionOverride = serializePackageVersionsOverride(
    toolArgs.packageVersions,
    toolArgs.version
  );

  // 1. Reusable `resolution` object from a prior `resolve_versions` call
  if (toolArgs.resolution !== undefined) {
    if (toolArgs.cwd || versionOverride || toolArgs.snapshot) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        "'resolution' cannot be combined with 'cwd', 'version', 'packageVersions', or 'snapshot'. Pass either a resolution from resolve_versions or the workspace/version arguments.",
        EXIT_CODES.INVALID_ARGS
      );
    }
    const parsed = RESOLUTION_SCHEMA.safeParse(toolArgs.resolution);
    if (!parsed.success) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `Invalid 'resolution' object; pass the value returned by resolve_versions unmodified. ${parsed.error.message}`,
        EXIT_CODES.INVALID_ARGS
      );
    }
    const resolution = parsed.data as ResolutionState;
    return {
      // Keep the workspace directory so file-based tools (check, inspect) run against the
      // resolved workspace rather than the server process's working directory.
      cwd: resolution.cwd,
      resolution,
      offline: toolArgs.offline,
      strictVersion: toolArgs.strictVersion,
      allowLatestFallback: toolArgs.allowLatestFallback,
      defaultLibrary
    };
  }

  // 2. Explicit `cwd` or explicit version/snapshot override in tool arguments
  if (toolArgs.cwd || versionOverride || toolArgs.snapshot) {
    const isSelfContainedOverride = toolArgs.version === 'latest' || toolArgs.version === 'canary';
    let resolvedCwd = toolArgs.cwd || serverDefaultCwd || process.env.RSP_WORKSPACE_ROOT;
    if (!resolvedCwd) {
      const fromRoots = await resolveFromMcpRoots(server, rootsCache, {
        offline: toolArgs.offline,
        strictVersion: toolArgs.strictVersion,
        defaultLibrary,
        allowAmbiguous: isSelfContainedOverride
      });
      resolvedCwd = fromRoots.cwd;
    }
    return {
      cwd: resolvedCwd || process.cwd(),
      versionOverride,
      snapshotOverride: toolArgs.snapshot,
      offline: toolArgs.offline,
      strictVersion: toolArgs.strictVersion,
      allowLatestFallback: toolArgs.allowLatestFallback,
      defaultLibrary
    };
  }

  // 3. Server-level `--cwd` or `RSP_WORKSPACE_ROOT`
  const configuredRoot = serverDefaultCwd || process.env.RSP_WORKSPACE_ROOT;
  if (configuredRoot) {
    return {
      cwd: configuredRoot,
      offline: toolArgs.offline,
      strictVersion: toolArgs.strictVersion,
      allowLatestFallback: toolArgs.allowLatestFallback,
      defaultLibrary
    };
  }

  // 4. MCP `roots/list` workspace discovery
  const fromRoots = await resolveFromMcpRoots(server, rootsCache, {
    offline: toolArgs.offline,
    strictVersion: toolArgs.strictVersion,
    defaultLibrary
  });
  if (fromRoots.resolution) {
    return {
      cwd: fromRoots.cwd ?? fromRoots.resolution.cwd,
      resolution: fromRoots.resolution,
      offline: toolArgs.offline,
      strictVersion: toolArgs.strictVersion,
      allowLatestFallback: toolArgs.allowLatestFallback,
      defaultLibrary
    };
  }
  if (fromRoots.cwd) {
    return {
      cwd: fromRoots.cwd,
      offline: toolArgs.offline,
      strictVersion: toolArgs.strictVersion,
      allowLatestFallback: toolArgs.allowLatestFallback,
      defaultLibrary
    };
  }
  if (fromRoots.firstRoot && toolArgs.allowLatestFallback) {
    return {
      cwd: fromRoots.firstRoot,
      offline: toolArgs.offline,
      strictVersion: toolArgs.strictVersion,
      allowLatestFallback: true,
      defaultLibrary
    };
  }

  // 5. Fallback to process.cwd() only when inside a project directory
  if (findNearestPackageJson(process.cwd())) {
    return {
      cwd: process.cwd(),
      offline: toolArgs.offline,
      strictVersion: toolArgs.strictVersion,
      allowLatestFallback: toolArgs.allowLatestFallback,
      defaultLibrary
    };
  }

  if (toolArgs.allowLatestFallback) {
    return {
      cwd: process.cwd(),
      offline: toolArgs.offline,
      strictVersion: toolArgs.strictVersion,
      allowLatestFallback: true,
      defaultLibrary
    };
  }

  throw new AgentDocsError(
    'ERR_WORKSPACE_REQUIRED',
    'Could not determine target workspace automatically over stdio. Pass `cwd` pointing to your project directory, or pass `version: "latest"` / `packageVersions`.',
    EXIT_CODES.INVALID_ARGS
  );
}

function toolSuccessText(text: string) {
  return {
    content: [{type: 'text' as const, text}]
  };
}

function toolErrorResult(err: unknown) {
  const payload =
    err instanceof AgentDocsError
      ? {
          apiVersion: API_VERSION,
          ok: false,
          error: {
            code: err.code,
            message: err.message,
            ...(err.suggestions && err.suggestions.length > 0
              ? {suggestions: err.suggestions}
              : {}),
            details: err.details
          }
        }
      : {
          apiVersion: API_VERSION,
          ok: false,
          error: {
            code: 'ERR_MCP_TOOL_FAILURE',
            message: err instanceof Error ? err.message : String(err)
          }
        };
  return {
    isError: true,
    content: [{type: 'text' as const, text: JSON.stringify(payload, null, 2)}]
  };
}

export async function createAgentDocsMcpServer(
  brand: ServerBrand,
  version: string,
  options: StartServerOptions = {}
): Promise<McpServer> {
  const isS2 = brand === 's2';
  const defaultLibrary: LibraryId = isS2 ? 's2' : 'rac';
  const skillMeta = EVERGREEN_SKILL_METADATA[brand];
  const serverName = isS2 ? '@react-spectrum/mcp' : '@react-aria/mcp';

  const server = new McpServer(
    {name: serverName, version},
    {
      instructions: `Version-aware documentation and API server for ${isS2 ? 'React Spectrum S2 and React Aria' : 'React Aria Components, hooks, React Stately, and @internationalized/*'}. Prefer batched 'read_docs' and 'search_docs'; pass 'cwd' when working across multiple workspace roots.`
    }
  );
  const rootsCache: RootsCache = {roots: null};
  server.server.setNotificationHandler(RootsListChangedNotificationSchema, () => {
    rootsCache.roots = null;
  });

  // Opportunistic SEP-2640 Skills-over-MCP resource
  server.registerResource(
    skillMeta.name,
    skillMeta.resourceUri,
    {
      title: `${isS2 ? 'React Spectrum S2' : 'React Aria'} Agent Skill`,
      description: skillMeta.description,
      mimeType: 'text/markdown'
    },
    async uri => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: getEvergreenSkillMarkdown(brand, 'mcp')
        }
      ]
    })
  );

  const commonContextSchema = {
    cwd: z
      .string()
      .optional()
      .describe(
        'Path to the target application or workspace directory for exact version resolution.'
      ),
    version: z
      .string()
      .optional()
      .describe(
        'Optional explicit version override (e.g. "latest", "canary", or "@react-spectrum/s2@1.8.2").'
      ),
    packageVersions: z
      .record(z.string(), z.string())
      .optional()
      .describe('Optional map of package names to exact semver versions (or "latest" / "canary").'),
    snapshot: z.string().optional().describe('Optional immutable snapshotId override.'),
    resolution: RESOLUTION_SCHEMA.optional().describe(
      'Optional reusable resolution state returned by resolve_versions. Pass it unmodified; do not combine with cwd, version, packageVersions, or snapshot.'
    ),
    includeResolution: z
      .boolean()
      .optional()
      .describe('Include full workspace resolution in JSON output.'),
    strictVersion: z
      .boolean()
      .optional()
      .describe(
        'Fail instead of warning when an unverified patch falls back to the same minor version.'
      ),
    allowLatestFallback: z
      .boolean()
      .optional()
      .describe('Fall back to latest published docs when the workspace has no matching packages.'),
    offline: z.boolean().optional().describe('Use only cached snapshots without network requests.')
  };

  server.registerTool(
    'resolve_versions',
    {
      title: 'Resolve workspace package versions',
      description:
        'Resolves exact installed or lockfile package versions for the workspace and returns a reusable resolution object plus matched documentation snapshot provenance.',
      inputSchema: {
        cwd: commonContextSchema.cwd,
        version: commonContextSchema.version,
        packageVersions: commonContextSchema.packageVersions,
        snapshot: commonContextSchema.snapshot,
        strictVersion: commonContextSchema.strictVersion,
        allowLatestFallback: commonContextSchema.allowLatestFallback,
        offline: commonContextSchema.offline
      },
      annotations: {readOnlyHint: true}
    },
    async args => {
      try {
        const queryOpts = await resolveMcpQueryOptions(
          server,
          rootsCache,
          defaultLibrary,
          options.defaultCwd,
          args
        );
        const resolution = await resolveWorkspace(queryOpts);
        return toolSuccessText(
          JSON.stringify(
            {
              apiVersion: API_VERSION,
              ok: true,
              resolution,
              warnings: resolution.warnings
            },
            null,
            2
          )
        );
      } catch (err) {
        return toolErrorResult(err);
      }
    }
  );

  server.registerTool(
    'search_docs',
    {
      title: 'Search version-matched documentation',
      description:
        'Searches components, guides, hooks, utilities, and testing documentation matched to the workspace package versions.',
      inputSchema: {
        query: z.string().min(1).describe('Natural-language or identifier search query.'),
        library: LIBRARY_ENUM.optional().describe('Optional library namespace filter.'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum results (default 10).'),
        format: FORMAT_ENUM.optional().describe('Output format: "markdown" (default) or "json".'),
        ...commonContextSchema
      },
      annotations: {readOnlyHint: true}
    },
    async args => {
      try {
        const queryOpts = await resolveMcpQueryOptions(
          server,
          rootsCache,
          defaultLibrary,
          options.defaultCwd,
          args
        );
        const res = await searchDocs({
          ...queryOpts,
          query: args.query,
          library: args.library,
          limit: args.limit
        });
        return toolSuccessText(
          args.format === 'json'
            ? formatQueryJson(res, args.includeResolution)
            : formatSearchMarkdown(res, {surface: 'mcp'})
        );
      } catch (err) {
        return toolErrorResult(err);
      }
    }
  );

  server.registerTool(
    'read_docs',
    {
      title: 'Batch-read version-matched documentation and APIs',
      description:
        'Reads one or more component, guide, hook, or testing entries in a single call, matched to the workspace package versions. Supports section filtering and partial-batch error reporting.',
      inputSchema: {
        ids: z
          .union([z.string(), z.array(z.string()).min(1)])
          .describe(
            'One or more entry IDs, e.g. ["s2:guide/implementation-guidance", "s2:ComboBox"].'
          ),
        sections: z
          .array(SECTION_ENUM)
          .optional()
          .describe('Optional section filter (e.g. ["usage", "api", "accessibility"]).'),
        listSections: z
          .boolean()
          .optional()
          .describe('Return the headings and IDs of available sections.'),
        sectionHeadings: z
          .array(z.string().min(1))
          .optional()
          .describe('Read specific sections by exact heading or section ID.'),
        maxTokens: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('Optional budget for the rendered output (~4 UTF-8 bytes per token).'),
        cursor: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Resume one document with its nextCursor and the same section and version options.'
          ),
        jsonContent: z
          .enum(['entry', 'markdown'])
          .optional()
          .describe('Content for JSON output: structured entry (default) or rendered Markdown.'),
        includeDeprecated: z
          .boolean()
          .optional()
          .describe('Include @deprecated props, events, and render props in API output.'),
        format: FORMAT_ENUM.optional().describe('Output format: "markdown" (default) or "json".'),
        ...commonContextSchema
      },
      annotations: {readOnlyHint: true}
    },
    async args => {
      try {
        if (args.jsonContent !== undefined && args.format !== 'json') {
          throw new AgentDocsError(
            'ERR_INVALID_ARGS',
            "'jsonContent' requires format: 'json'.",
            EXIT_CODES.INVALID_ARGS
          );
        }
        const queryOpts = await resolveMcpQueryOptions(
          server,
          rootsCache,
          defaultLibrary,
          options.defaultCwd,
          args
        );
        const ids = Array.isArray(args.ids) ? args.ids : [args.ids];
        const output: ReadOutputOptions = {
          format: args.format ?? 'markdown',
          jsonContent: args.jsonContent,
          includeResolution: args.includeResolution,
          continuation: 'cursor'
        };
        const res = await readDocs({
          ...queryOpts,
          ids,
          sections: args.sections as SectionFilter[] | undefined,
          listSections: args.listSections,
          sectionHeadings: args.sectionHeadings,
          includeDeprecated: args.includeDeprecated,
          maxTokens: args.maxTokens,
          cursor: args.cursor,
          output
        });
        const text = formatReadOutput(res, output);
        const allFailed = res.results.length > 0 && res.results.every(item => !item.ok);
        return allFailed
          ? {isError: true, content: [{type: 'text' as const, text}]}
          : toolSuccessText(text);
      } catch (err) {
        return toolErrorResult(err);
      }
    }
  );

  server.registerTool(
    'get_component_api',
    {
      title: 'Get version-matched TypeScript component/hook API',
      description:
        'Returns exact imports, TypeScript props, events, render props, slots, type parameters, and defaults for a component or hook in the workspace version.',
      inputSchema: {
        id: z
          .string()
          .min(1)
          .describe('Document ID or export name, e.g. "s2:ComboBox" or "useOption".'),
        exportName: z
          .string()
          .optional()
          .describe('Optional specific sub-export name (e.g. "ComboBoxItem").'),
        props: z
          .array(z.string())
          .optional()
          .describe('Optional list of prop/event names to filter.'),
        eventsOnly: z.boolean().optional().describe('Return only event handler props (on*).'),
        renderPropsOnly: z
          .boolean()
          .optional()
          .describe('Return only render props and CSS data-attribute states.'),
        includeDeprecated: z
          .boolean()
          .optional()
          .describe('Include @deprecated props, events, and render props.'),
        format: FORMAT_ENUM.optional().describe('Output format: "markdown" (default) or "json".'),
        ...commonContextSchema
      },
      annotations: {readOnlyHint: true}
    },
    async args => {
      try {
        const queryOpts = await resolveMcpQueryOptions(
          server,
          rootsCache,
          defaultLibrary,
          options.defaultCwd,
          args
        );
        const res = await queryApi({
          ...queryOpts,
          id: args.id,
          exportName: args.exportName,
          propFilter: args.props ? args.props.join(',') : undefined,
          eventsOnly: args.eventsOnly,
          renderPropsOnly: args.renderPropsOnly,
          includeDeprecated: args.includeDeprecated
        });
        return toolSuccessText(
          args.format === 'json' ? formatQueryJson(res, args.includeResolution) : res.markdown
        );
      } catch (err) {
        return toolErrorResult(err);
      }
    }
  );

  if (isS2) {
    server.registerTool(
      'search_s2_tokens',
      {
        title: 'Search or reverse-match Spectrum 2 style macro design tokens',
        description:
          'Searches version-matched Spectrum 2 style macro properties and allowed token values, or reverse-matches visual values (colors in hex/rgb/hsl, light+dark pairs, spacing/radii lengths, typography, shadows) to semantic and palette tokens.',
        inputSchema: {
          query: z
            .string()
            .optional()
            .describe('Search term across style properties and token values.'),
          property: z
            .string()
            .optional()
            .describe(
              'Exact style macro property name (e.g. "backgroundColor", "borderRadius", "padding", "font").'
            ),
          match: z
            .string()
            .optional()
            .describe(
              'Visual value to reverse-match against S2 tokens (e.g. "#3B63FB", "10px", "14px/700").'
            ),
          matchLight: z
            .string()
            .optional()
            .describe(
              'Light-mode color for paired light/dark reverse token lookup (combine with matchDark).'
            ),
          matchDark: z
            .string()
            .optional()
            .describe(
              'Dark-mode color for paired light/dark reverse token lookup (combine with matchLight).'
            ),
          mode: z
            .enum(['light', 'dark'])
            .optional()
            .describe('Color scheme mode for single-color `match` lookup (default: "light").'),
          limit: z
            .number()
            .int()
            .min(1)
            .max(25)
            .optional()
            .describe('Maximum number of reverse-matched candidates per group (default: 8).'),
          format: FORMAT_ENUM.optional().describe('Output format: "markdown" (default) or "json".'),
          ...commonContextSchema
        },
        annotations: {readOnlyHint: true}
      },
      async args => {
        try {
          const queryOpts = await resolveMcpQueryOptions(
            server,
            rootsCache,
            defaultLibrary,
            options.defaultCwd,
            args
          );
          if (args.match || args.matchLight || args.matchDark) {
            const res = await matchTokens({
              ...queryOpts,
              match: args.match,
              matchLight: args.matchLight,
              matchDark: args.matchDark,
              propertyFilter: args.property,
              mode: args.mode,
              limit: args.limit
            });
            return toolSuccessText(
              args.format === 'json' ? formatQueryJson(res, args.includeResolution) : res.markdown
            );
          }
          const res = await queryTokens({
            ...queryOpts,
            query: args.query,
            propertyFilter: args.property,
            limit: args.limit
          });
          return toolSuccessText(
            args.format === 'json' ? formatQueryJson(res, args.includeResolution) : res.markdown
          );
        } catch (err) {
          return toolErrorResult(err);
        }
      }
    );

    server.registerTool(
      'decode_s2_styles',
      {
        title: 'Decode compiled Spectrum 2 atomic style macro class names',
        description:
          'Decodes S2 style macro atomic class names back into CSS properties, Spectrum token names, conditions, @layer info, and collision warnings.',
        inputSchema: {
          classNames: z
            .union([z.string(), z.array(z.string()).min(1)])
            .describe('Space-separated className string or array of S2 atomic class names.'),
          cssFile: z
            .string()
            .optional()
            .describe(
              'Optional path to a built CSS file for resolving hashed arbitrary values or -css-* classes.'
            ),
          format: FORMAT_ENUM.optional().describe('Output format: "markdown" (default) or "json".'),
          ...commonContextSchema
        },
        annotations: {readOnlyHint: true}
      },
      async args => {
        try {
          const queryOpts = await resolveMcpQueryOptions(
            server,
            rootsCache,
            defaultLibrary,
            options.defaultCwd,
            args
          );
          const res = await decodeStyles({
            ...queryOpts,
            classNames: args.classNames,
            cssFile: args.cssFile
          });
          return toolSuccessText(
            args.format === 'json' ? formatQueryJson(res, args.includeResolution) : res.markdown
          );
        } catch (err) {
          return toolErrorResult(err);
        }
      }
    );

    server.registerTool(
      'inspect_s2_style',
      {
        title: 'Inspect Spectrum 2 style() macro expansion, className, and @layer CSS',
        description:
          'Evaluates an S2 style() / iconStyle() expression or file:line location using the workspace @react-spectrum/s2 package, returning expanded shorthands, generated @layer CSS, and evaluated className.',
        inputSchema: {
          target: z
            .string()
            .min(1)
            .describe(
              'Inline style object expression (e.g. \'{ font: "heading-lg", padding: 16 }\') or file:line path.'
            ),
          props: z
            .union([z.string(), z.record(z.string(), z.unknown())])
            .optional()
            .describe(
              'Optional runtime props (JSON string or object) for conditional style() evaluation.'
            ),
          overrides: z
            .string()
            .optional()
            .describe('Optional override style object expression to preview mergeStyles() output.'),
          format: FORMAT_ENUM.optional().describe('Output format: "markdown" (default) or "json".'),
          ...commonContextSchema
        },
        annotations: {readOnlyHint: true}
      },
      async args => {
        try {
          const queryOpts = await resolveMcpQueryOptions(
            server,
            rootsCache,
            defaultLibrary,
            options.defaultCwd,
            args
          );
          const res = await inspectStyle({
            ...queryOpts,
            target: args.target,
            props: args.props,
            overrides: args.overrides
          });
          return toolSuccessText(
            args.format === 'json' ? JSON.stringify(res, null, 2) : res.markdown
          );
        } catch (err) {
          return toolErrorResult(err);
        }
      }
    );

    server.registerTool(
      'search_s2_icons',
      {
        title: 'Search Spectrum 2 workflow icons and illustrations',
        description:
          'Searches version-matched Spectrum 2 workflow icons or illustrations by name or semantic alias.',
        inputSchema: {
          query: z
            .union([z.string(), z.array(z.string()).min(1)])
            .describe('One or more icon/illustration search terms.'),
          kind: z
            .enum(['icons', 'illustrations'])
            .optional()
            .describe('Asset set to search: "icons" (default) or "illustrations".'),
          style: z
            .enum(['linear', 'gradient', 'gradient1', 'gradient2'])
            .optional()
            .describe(
              'Optional illustration style filter (only valid with kind: "illustrations"): "linear", "gradient", "gradient1", or "gradient2".'
            ),
          format: FORMAT_ENUM.optional().describe('Output format: "markdown" (default) or "json".'),
          ...commonContextSchema
        },
        annotations: {readOnlyHint: true}
      },
      async args => {
        try {
          const queryOpts = await resolveMcpQueryOptions(
            server,
            rootsCache,
            defaultLibrary,
            options.defaultCwd,
            args
          );
          const terms = Array.isArray(args.query) ? args.query : [args.query];
          const res = await queryIcons({
            ...queryOpts,
            terms,
            illustrations: args.kind === 'illustrations',
            illustrationStyle: args.style
          });
          return toolSuccessText(
            args.format === 'json' ? formatQueryJson(res, args.includeResolution) : res.markdown
          );
        } catch (err) {
          return toolErrorResult(err);
        }
      }
    );

    server.registerTool(
      'check_s2_styles',
      {
        title: 'Check Spectrum 2 style macro usage',
        description:
          'Statically checks TypeScript/JavaScript source files for S2 style macro errors (missing `with {type: "macro"}`, unknown properties, invalid tokens/conditions, non-static arguments, concatenated styles, inline style conflicts, and arbitrary values with exact tokens).',
        inputSchema: {
          paths: z
            .array(z.string().min(1))
            .optional()
            .describe(
              'Optional file or directory paths to check (relative to workspace cwd or absolute). Defaults to the workspace cwd when omitted and changed is false.'
            ),
          changed: z
            .boolean()
            .optional()
            .describe('When true, check only git-modified and untracked files in the workspace.'),
          rule: z
            .string()
            .optional()
            .describe('Optional rule ID filter (e.g. "macro/invalid-value").'),
          severity: z
            .enum(['error', 'warning'])
            .optional()
            .describe('Optional minimum severity filter: "error" or "warning".'),
          format: FORMAT_ENUM.optional().describe('Output format: "markdown" (default) or "json".'),
          ...commonContextSchema
        },
        annotations: {readOnlyHint: true}
      },
      async args => {
        try {
          const queryOpts = await resolveMcpQueryOptions(
            server,
            rootsCache,
            defaultLibrary,
            options.defaultCwd,
            args
          );
          const res = await runMacroCheck({
            ...queryOpts,
            paths: args.paths,
            changed: args.changed,
            rule: args.rule,
            severity: args.severity
          });
          return toolSuccessText(
            args.format === 'json' ? JSON.stringify(res, null, 2) + '\n' : res.markdown + '\n'
          );
        } catch (err) {
          return toolErrorResult(err);
        }
      }
    );
  }

  return server;
}

export async function startServer(
  brand: ServerBrand,
  version = '2.0.0',
  options: StartServerOptions = {}
): Promise<McpServer> {
  const server = await createAgentDocsMcpServer(brand, version, options);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}
