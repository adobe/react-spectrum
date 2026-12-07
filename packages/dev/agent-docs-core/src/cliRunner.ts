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
  EXIT_CODES,
  IllustrationStyleFilter,
  LibraryId,
  SectionFilter
} from './types.js';
import {clearCacheDir, getCacheStatus, resolveDefaultCacheDir} from './cache.js';
import {
  diffDocs,
  getCapabilityManifest,
  listDocs,
  listVersions,
  prefetchDocs,
  queryApi,
  queryApis,
  queryIcons,
  queryTokens,
  readDocs,
  searchDocs
} from './query.js';
import {fileURLToPath} from 'node:url';
import {
  formatCacheClearMarkdown,
  formatCacheStatusMarkdown,
  formatDiffJson,
  formatDiffMarkdown,
  formatListMarkdown,
  formatPrefetchMarkdown,
  formatQueryJson,
  formatReadOutput,
  formatResolutionMarkdown,
  formatSearchMarkdown,
  formatVersionsMarkdown,
  ReadOutputOptions
} from './format.js';
import fs from 'node:fs';
import {parseArgs} from 'node:util';
import path from 'node:path';
import {resolveWorkspace} from './resolver.js';

/**
 * Walks up from a compiled or source entrypoint URL to locate the nearest enclosing `package.json`
 * and read its `version`. Avoids brittle fixed `../` depths when TypeScript `rootDir` changes.
 */
export function readPackageVersion(entryUrl: string, fallback = '0.1.0'): string {
  try {
    let dir = path.dirname(fileURLToPath(entryUrl));
    for (let i = 0; i < 8; i++) {
      const candidate = path.join(dir, 'package.json');
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {version?: unknown};
        if (typeof parsed.version === 'string' && parsed.version.trim()) {
          return parsed.version;
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  } catch {
    // ignore and return fallback
  }
  return fallback;
}

const FLAG_DESCRIPTIONS: Record<string, {syntax: string; description: string}> = {
  // Command-specific flags
  library: {
    syntax: '--library <name>',
    description: 'Filter by library (s2, rac, react-aria, react-stately, internationalized)'
  },
  package: {
    syntax: '--package <name>',
    description: 'Filter by npm package name (e.g. @react-spectrum/s2, react-aria-components)'
  },
  kind: {
    syntax: '--kind <kind>',
    description: 'Filter catalog entries by kind (e.g. component, hook, guide, utility)'
  },
  limit: {
    syntax: '--limit <N>',
    description: 'Maximum number of results or entries to return'
  },
  sections: {
    syntax: '--sections <list>',
    description: 'Comma-separated section kinds (usage,api,accessibility,styling,testing,guide,all)'
  },
  'list-sections': {
    syntax: '--list-sections',
    description: 'List available headings and section IDs without body content'
  },
  section: {
    syntax: '--section <heading|id>',
    description: 'Read a specific section by heading or section ID (repeatable)'
  },
  'examples-only': {
    syntax: '--examples-only',
    description: 'Return only fenced code examples (strip prose and API tables)'
  },
  'max-tokens': {
    syntax: '--max-tokens <N>',
    description: 'Bound rendered read output (~4 UTF-8 bytes/token)'
  },
  cursor: {
    syntax: '--cursor <value>',
    description: 'Resume a truncated read for one document using its continuation cursor'
  },
  'json-content': {
    syntax: '--json-content <type>',
    description: 'Read JSON payload format: entry (default) or markdown'
  },
  export: {
    syntax: '--export <name>',
    description: 'Filter API output to a specific exported symbol name'
  },
  prop: {
    syntax: '--prop <filter>',
    description: 'Filter API props/events/members by substring match'
  },
  'events-only': {
    syntax: '--events-only',
    description: 'Show only event handler props (on*)'
  },
  'render-props': {
    syntax: '--render-props',
    description: 'Show only render props / data attributes'
  },
  'include-deprecated': {
    syntax: '--include-deprecated',
    description: 'Include @deprecated props, events, and render props'
  },
  from: {
    syntax: '--from <spec>',
    description: 'Base version spec for diff (repeatable; default: workspace)'
  },
  to: {
    syntax: '--to <spec>',
    description: 'Target version spec for diff (repeatable; default: latest when --from is omitted)'
  },
  property: {
    syntax: '--property <name>',
    description: 'Inspect allowed S2 style macro token values for a specific CSS/macro property'
  },
  illustrations: {
    syntax: '--illustrations',
    description: 'Search S2 illustrations instead of workflow icons'
  },
  style: {
    syntax: '--style <variant>',
    description: 'Filter illustrations by style (linear, gradient, gradient1, gradient2)'
  },
  // Common flags
  cwd: {
    syntax: '--cwd <dir>',
    description: 'Resolve workspace dependencies from <dir> (default: process.cwd())'
  },
  version: {
    syntax: '--version <spec>',
    description:
      'Override package version (repeatable; e.g. 1.2.0, latest, canary, @react-spectrum/s2@1.2.0)'
  },
  snapshot: {
    syntax: '--snapshot <id>',
    description: 'Pin an exact immutable snapshot ID'
  },
  'strict-version': {
    syntax: '--strict-version',
    description: 'Fail instead of warning when an unverified patch falls back to same-minor'
  },
  'allow-latest': {
    syntax: '--allow-latest',
    description: 'Fall back to latest published docs when workspace has no matching packages'
  },
  offline: {
    syntax: '--offline',
    description: 'Read strictly from local cache without network requests'
  },
  refresh: {
    syntax: '--refresh',
    description: 'Bypass the local index TTL cache and revalidate against the remote index'
  },
  'cache-dir': {
    syntax: '--cache-dir <dir>',
    description: 'Override shared documentation cache directory'
  },
  'snapshot-source': {
    syntax: '--snapshot-source <src>',
    description: 'Override snapshot CDN URL or local snapshot directory'
  },
  'include-resolution': {
    syntax: '--include-resolution',
    description: 'Include full workspace resolution in JSON output'
  },
  json: {
    syntax: '--json',
    description: 'Output structured JSON envelope (apiVersion: 1)'
  },
  help: {
    syntax: '-h, --help',
    description: 'Show help for this command'
  }
};

function getSubcommandExamples(brand: BrandId, subcommand: string): string[] {
  const cli = brand === 's2' ? 'spectrum' : 'react-aria';
  const idPrefix = brand === 's2' ? 's2' : 'rac';
  switch (subcommand) {
    case 'search':
      return [
        `${cli} search "date picker"`,
        `${cli} search combobox --library ${idPrefix} --limit 5`
      ];
    case 'list':
      return [
        `${cli} list`,
        `${cli} list --library ${idPrefix} --kind component`,
        `${cli} list --kind guide --json`
      ];
    case 'read':
      return [
        `${cli} read ${idPrefix}:Button`,
        `${cli} read ${idPrefix}:Button --examples-only`,
        `${cli} read ${idPrefix}:Button --list-sections`,
        `${cli} read ${idPrefix}:Button --section "Props" --max-tokens 1500`
      ];
    case 'api':
      return [
        `${cli} api ${idPrefix}:Button`,
        `${cli} api ${idPrefix}:Button ${idPrefix}:Menu --prop press`,
        `${cli} api ${idPrefix}:TextField --events-only --json`
      ];
    case 'diff':
      return [
        `${cli} diff`,
        `${cli} diff ${idPrefix}:Button --from 1.0.0 --to latest`,
        `${cli} diff --from 1.0.0 --to 1.2.0 --library ${idPrefix}`
      ];
    case 'tokens':
      return [`${cli} tokens backgroundColor`, `${cli} tokens --property spacing`];
    case 'icons':
      return [`${cli} icons search close`, `${cli} icons cloud --illustrations --style gradient1`];
    case 'resolve':
      return [`${cli} resolve`, `${cli} resolve --cwd ./apps/web --json`];
    case 'versions':
      return [
        `${cli} versions`,
        `${cli} versions --library ${idPrefix}`,
        `${cli} versions --refresh --json`
      ];
    case 'prefetch':
      return [`${cli} prefetch`, `${cli} prefetch --cache-dir ./.docs-cache`];
    case 'cache':
      return [`${cli} cache status`, `${cli} cache path`, `${cli} cache clear`];
    case 'manifest':
      return [`${cli} manifest`, `${cli} manifest --json`];
    default:
      return [];
  }
}

function renderSubcommandHelpText(
  brand: BrandId,
  version: string,
  subcommand: string
): string | null {
  const allowed = SUBCOMMAND_ALLOWED_FLAGS[subcommand];
  if (!allowed) {
    return null;
  }
  const manifest = getCapabilityManifest(brand, version);
  const cmd =
    manifest.commands.find(c => c.name === subcommand) ||
    getCapabilityManifest('s2', version).commands.find(c => c.name === subcommand);
  if (!cmd) {
    return null;
  }

  const commonFlagSet = new Set<string>(COMMON_COMMAND_FLAGS);
  const specificFlags: string[] = [];
  const commonFlags: string[] = [];
  for (const flag of allowed) {
    if (flag === 'help') {
      continue;
    }
    if (commonFlagSet.has(flag)) {
      commonFlags.push(flag);
    } else {
      specificFlags.push(flag);
    }
  }
  const orderedFlags = [...specificFlags, ...commonFlags, 'help'];

  const lines: string[] = [
    `${manifest.cliName} ${cmd.name} — ${cmd.summary}`,
    '',
    'Usage:',
    `  ${cmd.usage}`,
    '',
    'Flags:'
  ];

  const entries = orderedFlags.map(flag => {
    const info = FLAG_DESCRIPTIONS[flag];
    return {
      syntax: info?.syntax || `--${flag}`,
      description: info?.description || ''
    };
  });
  const width = Math.max(...entries.map(e => e.syntax.length), 24);
  for (const entry of entries) {
    lines.push(`  ${entry.syntax.padEnd(width + 2)}${entry.description}`);
  }

  const examples = getSubcommandExamples(brand, subcommand);
  if (examples.length > 0) {
    lines.push('');
    lines.push('Examples:');
    for (const example of examples) {
      lines.push(`  ${example}`);
    }
  }

  return lines.join('\n') + '\n';
}

function renderHelpText(brand: BrandId, version: string): string {
  const manifest = getCapabilityManifest(brand, version);
  const lines: string[] = [
    `${manifest.cliName} (${manifest.packageName}@${manifest.packageVersion})`,
    `Version-matched documentation & API CLI for ${brand === 's2' ? 'React Spectrum S2' : 'React Aria Components & Hooks'}.`,
    '',
    'Commands:'
  ];
  for (const cmd of manifest.commands) {
    lines.push(`  ${cmd.usage}`);
    lines.push(`    ${cmd.summary}`);
  }
  lines.push('');
  lines.push(
    `Run '${manifest.cliName} <command> --help' or '${manifest.cliName} help <command>' for command-specific flags and examples.`
  );
  lines.push('');
  lines.push('Common Flags:');
  lines.push(
    '  --cwd <dir>              Resolve workspace dependencies from <dir> (default: process.cwd())'
  );
  lines.push(
    '  --version <spec>         Override package version (repeatable; e.g. 1.2.0, latest, canary, @react-spectrum/s2@1.2.0)'
  );
  lines.push('  --snapshot <id>          Pin an exact immutable snapshot ID');
  lines.push(
    '  --strict-version         Fail instead of warning when an unverified patch falls back to same-minor'
  );
  lines.push(
    '  --allow-latest           Fall back to latest published docs when workspace has no matching packages'
  );
  lines.push('  --offline                Read strictly from local cache without network requests');
  lines.push(
    '  --refresh                Bypass the local index TTL cache and revalidate against the remote index'
  );
  lines.push('  --cache-dir <dir>        Override shared documentation cache directory');
  lines.push('  --snapshot-source <src>  Override snapshot CDN URL or local snapshot directory');
  lines.push('  --include-resolution     Include full workspace resolution in JSON output');
  lines.push('  --json                   Output structured JSON envelope (apiVersion: 1)');
  lines.push('  -v, -V, --cli-version    Show CLI package version (also bare `--version`)');
  lines.push('  -h, --help               Show this help text');
  lines.push('');
  lines.push('Read Flags:');
  lines.push(
    '  --sections <list>        Comma-separated section kinds (usage,api,accessibility,styling,testing,guide,all)'
  );
  lines.push('  --list-sections          List available headings and section IDs');
  lines.push('  --section <heading|id>   Read a specific section (repeatable)');
  lines.push(
    '  --examples-only          Return only fenced code examples (strip prose and API tables)'
  );
  lines.push('  --max-tokens <N>         Bound rendered read output (~4 UTF-8 bytes/token)');
  lines.push('  --cursor <value>         Resume a truncated read for one document');
  lines.push('  --include-deprecated     Include @deprecated props, events, and render props');
  lines.push('  --json-content <type>    Read JSON content: entry (default) or markdown');
  return lines.join('\n') + '\n';
}

function parseLibraryArg(raw: string | undefined): LibraryId | undefined {
  if (!raw) {
    return undefined;
  }
  const lower = raw.toLowerCase();
  if (lower === 's2' || lower === 'spectrum') {
    return 's2';
  }
  if (lower === 'rac' || lower === 'react-aria-components' || lower === 'aria-components') {
    return 'rac';
  }
  if (lower === 'react-aria' || lower === 'aria') {
    return 'react-aria';
  }
  if (lower === 'react-stately' || lower === 'stately') {
    return 'react-stately';
  }
  if (lower === 'internationalized' || lower === 'i18n') {
    return 'internationalized';
  }
  throw new AgentDocsError(
    'ERR_INVALID_ARGS',
    `Unsupported --library '${raw}'. Expected one of: s2, rac, react-aria, react-stately, internationalized.`,
    EXIT_CODES.INVALID_ARGS
  );
}

function parseIllustrationStyleArg(raw: string | undefined): IllustrationStyleFilter | undefined {
  if (!raw) {
    return undefined;
  }
  const lower = raw.trim().toLowerCase();
  if (lower === 'linear') {
    return 'linear';
  }
  if (lower === 'gradient') {
    return 'gradient';
  }
  if (lower === 'gradient1' || lower === 'generic1' || lower === 'gradient/generic1') {
    return 'gradient1';
  }
  if (lower === 'gradient2' || lower === 'generic2' || lower === 'gradient/generic2') {
    return 'gradient2';
  }
  throw new AgentDocsError(
    'ERR_INVALID_ARGS',
    `Unsupported --style '${raw}'. Expected one of: linear, gradient, gradient1, gradient2.`,
    EXIT_CODES.INVALID_ARGS
  );
}

function toAgentDocsError(err: unknown): AgentDocsError {
  if (err instanceof AgentDocsError) {
    return err;
  }
  const message = err instanceof Error ? err.message : String(err);
  const nodeCode = (err as {code?: unknown} | null)?.code;
  if (typeof nodeCode === 'string' && nodeCode.startsWith('ERR_PARSE_ARGS')) {
    return new AgentDocsError('ERR_INVALID_ARGS', message, EXIT_CODES.INVALID_ARGS);
  }
  return new AgentDocsError('ERR_INTERNAL', message, EXIT_CODES.INTERNAL_ERROR);
}

function parseIntegerArg(
  flag: string,
  raw: string | undefined,
  min: number,
  max = Number.MAX_SAFE_INTEGER
): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const value = Number(raw.trim());
  if (!/^\d+$/.test(raw.trim()) || value < min || value > max) {
    const range = max === Number.MAX_SAFE_INTEGER ? `>= ${min}` : `between ${min} and ${max}`;
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `Invalid ${flag} '${raw}'. Expected an integer ${range}.`,
      EXIT_CODES.INVALID_ARGS
    );
  }
  return value;
}

const VALID_SECTIONS = new Set<SectionFilter>([
  'usage',
  'api',
  'accessibility',
  'styling',
  'testing',
  'guide',
  'all'
]);

function parseSectionsArg(raw: string | undefined): SectionFilter[] | undefined {
  if (!raw) {
    return undefined;
  }
  const items = raw
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean) as SectionFilter[];
  for (const item of items) {
    if (!VALID_SECTIONS.has(item)) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `Unsupported section '${item}' in --sections. Allowed: ${Array.from(VALID_SECTIONS).join(', ')}.`,
        EXIT_CODES.INVALID_ARGS
      );
    }
  }
  return items;
}

const COMMON_COMMAND_FLAGS = [
  'help',
  'version',
  'json',
  'cwd',
  'include-resolution',
  'snapshot',
  'strict-version',
  'offline',
  'refresh',
  'allow-latest',
  'cache-dir',
  'snapshot-source'
] as const;

const SUBCOMMAND_ALLOWED_FLAGS: Record<string, ReadonlySet<string>> = {
  manifest: new Set(['help', 'json']),
  resolve: new Set(COMMON_COMMAND_FLAGS),
  search: new Set([...COMMON_COMMAND_FLAGS, 'library', 'limit']),
  list: new Set([...COMMON_COMMAND_FLAGS, 'library', 'kind', 'limit']),
  read: new Set([
    ...COMMON_COMMAND_FLAGS,
    'sections',
    'list-sections',
    'section',
    'examples-only',
    'cursor',
    'json-content',
    'max-tokens',
    'include-deprecated'
  ]),
  api: new Set([
    ...COMMON_COMMAND_FLAGS,
    'export',
    'prop',
    'events-only',
    'render-props',
    'include-deprecated'
  ]),
  diff: new Set([
    'help',
    'json',
    'cwd',
    'include-resolution',
    'strict-version',
    'offline',
    'refresh',
    'allow-latest',
    'cache-dir',
    'snapshot-source',
    'from',
    'to',
    'library'
  ]),
  tokens: new Set([...COMMON_COMMAND_FLAGS, 'property']),
  icons: new Set([...COMMON_COMMAND_FLAGS, 'illustrations', 'style']),
  prefetch: new Set(COMMON_COMMAND_FLAGS),
  versions: new Set([
    'help',
    'json',
    'package',
    'library',
    'offline',
    'refresh',
    'cache-dir',
    'snapshot-source'
  ]),
  cache: new Set(['help', 'json', 'cache-dir'])
};

function validateSubcommandFlags(
  subcommand: string,
  values: Record<string, unknown>,
  restPositionals: string[],
  cliCommandPrefix: string
): void {
  const allowed = SUBCOMMAND_ALLOWED_FLAGS[subcommand];
  if (!allowed) {
    return;
  }
  for (const [flag, val] of Object.entries(values)) {
    if (val === undefined || val === false) {
      continue;
    }
    if (Array.isArray(val) && val.length === 0) {
      continue;
    }
    if (!allowed.has(flag)) {
      const displayFlag = flag === 'V' ? '-V' : `--${flag}`;
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `Flag '${displayFlag}' is not valid for '${cliCommandPrefix} ${subcommand}'.`,
        EXIT_CODES.INVALID_ARGS
      );
    }
  }
  if (
    (subcommand === 'manifest' ||
      subcommand === 'resolve' ||
      subcommand === 'prefetch' ||
      subcommand === 'list' ||
      subcommand === 'versions') &&
    restPositionals.length > 0
  ) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `Command '${cliCommandPrefix} ${subcommand}' does not accept positional arguments (got: ${restPositionals.join(' ')}).`,
      EXIT_CODES.INVALID_ARGS
    );
  }
}

export async function runAgentDocsCli(
  brand: BrandId,
  packageVersion: string,
  argv: string[] = process.argv.slice(2),
  io: {stdout?: (text: string) => void; stderr?: (text: string) => void} = {}
): Promise<number> {
  const writeOut = io.stdout || ((text: string) => process.stdout.write(text));
  const writeErr = io.stderr || ((text: string) => process.stderr.write(text));
  const defaultLibrary: LibraryId = brand === 's2' ? 's2' : 'rac';
  const cliCommandPrefix = brand === 's2' ? 'spectrum' : 'react-aria';

  let wantJson = argv.includes('--json');

  // Support standard bare `spectrum --version` / `-V` / `-v` / `--cli-version` before parseArgs,
  // where `--version <spec>` expects a package-version override argument on subcommands.
  if (
    argv.length === 1 &&
    (argv[0] === '--version' || argv[0] === '-V' || argv[0] === '-v' || argv[0] === '--cli-version')
  ) {
    writeOut(`${packageVersion}\n`);
    return EXIT_CODES.OK;
  }

  try {
    const parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        help: {type: 'boolean', short: 'h'},
        version: {type: 'string', multiple: true},
        'cli-version': {type: 'boolean', short: 'v'},
        V: {type: 'boolean', short: 'V'},
        json: {type: 'boolean'},
        cwd: {type: 'string'},
        library: {type: 'string'},
        package: {type: 'string'},
        kind: {type: 'string'},
        sections: {type: 'string'},
        'list-sections': {type: 'boolean'},
        section: {type: 'string', multiple: true},
        'examples-only': {type: 'boolean'},
        cursor: {type: 'string'},
        'json-content': {type: 'string'},
        'include-resolution': {type: 'boolean'},
        'max-tokens': {type: 'string'},
        limit: {type: 'string'},
        prop: {type: 'string'},
        export: {type: 'string'},
        'events-only': {type: 'boolean'},
        'render-props': {type: 'boolean'},
        'include-deprecated': {type: 'boolean'},
        property: {type: 'string'},
        illustrations: {type: 'boolean'},
        style: {type: 'string'},
        from: {type: 'string', multiple: true},
        to: {type: 'string', multiple: true},
        snapshot: {type: 'string'},
        'strict-version': {type: 'boolean'},
        offline: {type: 'boolean'},
        refresh: {type: 'boolean'},
        'allow-latest': {type: 'boolean'},
        'cache-dir': {type: 'string'},
        'snapshot-source': {type: 'string'}
      }
    });

    wantJson = Boolean(parsed.values.json);
    const [subcommand, ...restPositionals] = parsed.positionals;

    if ((parsed.values['cli-version'] || parsed.values.V) && !subcommand) {
      writeOut(`${packageVersion}\n`);
      return EXIT_CODES.OK;
    }

    if (parsed.values.help || !subcommand || subcommand === 'help') {
      const targetSubcommand = subcommand === 'help' ? restPositionals[0] : subcommand;
      if (targetSubcommand && targetSubcommand !== 'help') {
        const subcommandHelp = renderSubcommandHelpText(brand, packageVersion, targetSubcommand);
        if (!subcommandHelp) {
          throw new AgentDocsError(
            'ERR_INVALID_ARGS',
            `Unknown command '${targetSubcommand}'. Run '${cliCommandPrefix} --help' for usage.`,
            EXIT_CODES.INVALID_ARGS
          );
        }
        writeOut(subcommandHelp);
        return EXIT_CODES.OK;
      }
      writeOut(renderHelpText(brand, packageVersion));
      return EXIT_CODES.OK;
    }

    const versionOverride = parsed.values.version?.filter(Boolean).join(',') || undefined;
    const offline = Boolean(parsed.values.offline);
    const refresh = Boolean(parsed.values.refresh);
    if (offline && refresh) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        'Cannot combine --refresh with --offline.',
        EXIT_CODES.INVALID_ARGS
      );
    }
    const common: CommonQueryOptions = {
      cwd: parsed.values.cwd,
      cacheDir: parsed.values['cache-dir'],
      snapshotSource: parsed.values['snapshot-source'],
      offline,
      refresh,
      allowLatestFallback: Boolean(parsed.values['allow-latest']),
      strictVersion: Boolean(parsed.values['strict-version']),
      versionOverride,
      snapshotOverride: parsed.values.snapshot,
      defaultLibrary
    };
    const includeResolution = parsed.values['include-resolution'];
    const jsonContent = parsed.values['json-content'];
    if (
      jsonContent !== undefined &&
      (subcommand !== 'read' ||
        !wantJson ||
        (jsonContent !== 'entry' && jsonContent !== 'markdown'))
    ) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        '--json-content must be entry or markdown and requires read --json.',
        EXIT_CODES.INVALID_ARGS
      );
    }

    if (brand !== 's2' && (subcommand === 'tokens' || subcommand === 'icons')) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `Unknown command '${subcommand}'. S2 ${subcommand} are available through the 'spectrum' CLI (@react-spectrum/cli).`,
        EXIT_CODES.INVALID_ARGS
      );
    }

    validateSubcommandFlags(subcommand, parsed.values, restPositionals, cliCommandPrefix);

    switch (subcommand) {
      case 'manifest': {
        const manifest = getCapabilityManifest(brand, packageVersion);
        writeOut(JSON.stringify(manifest, null, 2) + '\n');
        return EXIT_CODES.OK;
      }

      case 'resolve': {
        const resolution = await resolveWorkspace(common);
        if (wantJson) {
          writeOut(
            JSON.stringify(
              {
                apiVersion: API_VERSION,
                resolution,
                warnings: resolution.warnings
              },
              null,
              2
            ) + '\n'
          );
        } else {
          writeOut(formatResolutionMarkdown(resolution));
        }
        return EXIT_CODES.OK;
      }

      case 'search': {
        const query = restPositionals.join(' ').trim();
        const limit = parseIntegerArg('--limit', parsed.values.limit, 1, 50);
        const result = await searchDocs({
          ...common,
          query,
          library: parseLibraryArg(parsed.values.library),
          limit,
          cliCommandPrefix
        });
        if (wantJson) {
          writeOut(formatQueryJson(result, includeResolution));
        } else {
          writeOut(formatSearchMarkdown(result));
        }
        return EXIT_CODES.OK;
      }

      case 'list': {
        const limit = parseIntegerArg('--limit', parsed.values.limit, 1, 1000);
        const result = await listDocs({
          ...common,
          library: parseLibraryArg(parsed.values.library),
          kind: parsed.values.kind,
          limit
        });
        if (wantJson) {
          writeOut(formatQueryJson(result, includeResolution));
        } else {
          writeOut(formatListMarkdown(result));
        }
        return EXIT_CODES.OK;
      }

      case 'read': {
        const maxTokens = parseIntegerArg('--max-tokens', parsed.values['max-tokens'], 1);
        const output: ReadOutputOptions = {
          format: wantJson ? 'json' : 'markdown',
          jsonContent,
          includeResolution
        };
        const result = await readDocs({
          ...common,
          ids: restPositionals,
          sections: parseSectionsArg(parsed.values.sections),
          listSections: parsed.values['list-sections'],
          sectionHeadings: parsed.values.section,
          examplesOnly: Boolean(parsed.values['examples-only']),
          includeDeprecated: Boolean(parsed.values['include-deprecated']),
          maxTokens,
          cursor: parsed.values.cursor,
          output,
          cliCommandPrefix
        });
        writeOut(formatReadOutput(result, output));
        const anyOk = result.results.some(r => r.ok);
        return anyOk ? EXIT_CODES.OK : EXIT_CODES.NOT_FOUND;
      }

      case 'api': {
        if (restPositionals.length === 0) {
          throw new AgentDocsError(
            'ERR_INVALID_ARGS',
            `Usage: ${cliCommandPrefix} api <id-or-export...> [--export Name] [--prop filter]`,
            EXIT_CODES.INVALID_ARGS
          );
        }
        const sharedApiOpts = {
          ...common,
          exportName: parsed.values.export,
          propFilter: parsed.values.prop,
          eventsOnly: Boolean(parsed.values['events-only']),
          renderPropsOnly: Boolean(parsed.values['render-props']),
          includeDeprecated: Boolean(parsed.values['include-deprecated'])
        };
        if (restPositionals.length === 1) {
          const result = await queryApi({
            ...sharedApiOpts,
            id: restPositionals[0]
          });
          if (wantJson) {
            writeOut(formatQueryJson(result, includeResolution));
          } else {
            writeOut(result.markdown);
          }
          return EXIT_CODES.OK;
        }
        const batchResult = await queryApis({
          ...sharedApiOpts,
          ids: restPositionals
        });
        if (wantJson) {
          writeOut(formatQueryJson(batchResult, includeResolution));
        } else {
          writeOut(batchResult.markdown);
        }
        return batchResult.results.some(r => r.ok) ? EXIT_CODES.OK : EXIT_CODES.NOT_FOUND;
      }

      case 'diff': {
        const fromVersion = parsed.values.from?.filter(Boolean).join(',') || undefined;
        const toVersion = parsed.values.to?.filter(Boolean).join(',') || undefined;
        const result = await diffDocs({
          ...common,
          ids: restPositionals,
          fromVersion,
          toVersion,
          library: parseLibraryArg(parsed.values.library)
        });
        if (wantJson) {
          writeOut(formatDiffJson(result, includeResolution));
        } else {
          writeOut(formatDiffMarkdown(result));
        }
        if (
          result.mode === 'entries' &&
          result.entryDiffs.length > 0 &&
          result.entryDiffs.every(entry => entry.status === 'not-found')
        ) {
          return EXIT_CODES.NOT_FOUND;
        }
        return EXIT_CODES.OK;
      }

      case 'tokens': {
        const query = restPositionals.join(' ').trim() || undefined;
        const result = await queryTokens({
          ...common,
          query,
          propertyFilter: parsed.values.property
        });
        if (wantJson) {
          writeOut(formatQueryJson(result, includeResolution));
        } else {
          writeOut(result.markdown);
        }
        return EXIT_CODES.OK;
      }

      case 'icons': {
        const result = await queryIcons({
          ...common,
          terms: restPositionals,
          illustrations: Boolean(parsed.values.illustrations),
          illustrationStyle: parseIllustrationStyleArg(parsed.values.style)
        });
        if (wantJson) {
          writeOut(formatQueryJson(result, includeResolution));
        } else {
          writeOut(result.markdown);
        }
        return EXIT_CODES.OK;
      }

      case 'versions': {
        const result = await listVersions({
          cacheDir: parsed.values['cache-dir'],
          snapshotSource: parsed.values['snapshot-source'],
          offline,
          refresh,
          library: parseLibraryArg(parsed.values.library),
          packageName: parsed.values.package,
          defaultLibrary
        });
        if (wantJson) {
          writeOut(JSON.stringify(result, null, 2) + '\n');
        } else {
          writeOut(formatVersionsMarkdown(result));
        }
        return EXIT_CODES.OK;
      }

      case 'prefetch': {
        const result = await prefetchDocs(common);
        if (wantJson) {
          writeOut(formatQueryJson(result, includeResolution));
        } else {
          writeOut(formatPrefetchMarkdown(result));
        }
        return EXIT_CODES.OK;
      }

      case 'cache': {
        if (restPositionals.length > 1) {
          throw new AgentDocsError(
            'ERR_INVALID_ARGS',
            `Usage: ${cliCommandPrefix} cache [status|path|clear] [--cache-dir dir] [--json]`,
            EXIT_CODES.INVALID_ARGS
          );
        }
        const action = restPositionals[0] || 'status';
        if (action === 'status') {
          const result = getCacheStatus({cacheDir: parsed.values['cache-dir']});
          if (wantJson) {
            writeOut(JSON.stringify(result, null, 2) + '\n');
          } else {
            writeOut(formatCacheStatusMarkdown(result));
          }
          return EXIT_CODES.OK;
        }
        if (action === 'path') {
          const cacheDir = resolveDefaultCacheDir(parsed.values['cache-dir']);
          if (wantJson) {
            writeOut(JSON.stringify({apiVersion: API_VERSION, cacheDir}, null, 2) + '\n');
          } else {
            writeOut(`${cacheDir}\n`);
          }
          return EXIT_CODES.OK;
        }
        if (action === 'clear') {
          const result = clearCacheDir({cacheDir: parsed.values['cache-dir']});
          if (wantJson) {
            writeOut(JSON.stringify(result, null, 2) + '\n');
          } else {
            writeOut(formatCacheClearMarkdown(result));
          }
          return EXIT_CODES.OK;
        }
        throw new AgentDocsError(
          'ERR_INVALID_ARGS',
          `Unknown cache action '${action}'. Expected one of: status, path, clear.`,
          EXIT_CODES.INVALID_ARGS
        );
      }

      default:
        throw new AgentDocsError(
          'ERR_INVALID_ARGS',
          `Unknown command '${subcommand}'. Run '${cliCommandPrefix} --help' for usage.`,
          EXIT_CODES.INVALID_ARGS
        );
    }
  } catch (err) {
    const agentErr = toAgentDocsError(err);

    if (wantJson) {
      writeOut(
        JSON.stringify(
          {
            apiVersion: API_VERSION,
            ok: false,
            error: {
              code: agentErr.code,
              message: agentErr.message,
              suggestions: agentErr.suggestions,
              details: agentErr.details
            }
          },
          null,
          2
        ) + '\n'
      );
    } else {
      writeErr(`[${agentErr.code}] ${agentErr.message}\n`);
      if (agentErr.suggestions && agentErr.suggestions.length > 0) {
        writeErr(`Available / suggested: ${agentErr.suggestions.join(', ')}\n`);
      }
    }
    return agentErr.exitCode;
  }
}
