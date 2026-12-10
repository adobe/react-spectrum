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
  CliCapabilityManifest,
  EXIT_CODES,
  LibraryId,
  READER_SCHEMA_VERSION
} from './types.js';

export interface CliFlagMeta {
  syntax: string;
  description: string;
  type: 'string' | 'boolean';
  short?: string;
  multiple?: boolean;
}

export const CLI_PARSE_ARGS_OPTIONS = {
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
  'include-docs': {type: 'boolean'},
  property: {type: 'string'},
  match: {type: 'string'},
  'match-light': {type: 'string'},
  'match-dark': {type: 'string'},
  mode: {type: 'string'},
  css: {type: 'string'},
  props: {type: 'string'},
  overrides: {type: 'string'},
  full: {type: 'boolean'},
  changed: {type: 'boolean'},
  rule: {type: 'string'},
  severity: {type: 'string'},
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
} as const;

export type CliFlagName = keyof typeof CLI_PARSE_ARGS_OPTIONS;

export const CLI_FLAG_DESCRIPTIONS: Record<CliFlagName, {syntax: string; description: string}> = {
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
  'include-docs': {
    syntax: '--include-docs',
    description: 'Include documentation-only and import-only changes in catalog diffs'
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
    description: 'Inspect or match S2 style macro tokens for a specific CSS/macro property'
  },
  match: {
    syntax: '--match <value>',
    description:
      'Reverse-lookup S2 tokens from a visual value (hex/rgb/hsl color, px/rem length, 14px/700 font, shadow)'
  },
  'match-light': {
    syntax: '--match-light <color>',
    description:
      'Light-mode color for paired light/dark reverse token lookup (combine with --match-dark)'
  },
  'match-dark': {
    syntax: '--match-dark <color>',
    description:
      'Dark-mode color for paired light/dark reverse token lookup (combine with --match-light)'
  },
  mode: {
    syntax: '--mode <light|dark>',
    description: 'Color scheme mode for single-color --match lookup (default: light)'
  },
  css: {
    syntax: '--css <file>',
    description:
      'Optional built CSS file to resolve hashed arbitrary values or -css-* classes in style decode'
  },
  props: {
    syntax: '--props <json>',
    description:
      'JSON object of runtime props to evaluate conditional style() output in style inspect'
  },
  overrides: {
    syntax: '--overrides <expr>',
    description:
      'Optional override style object expression to preview mergeStyles() in style inspect'
  },
  full: {
    syntax: '--full',
    description: 'Show full CSS output without collapsing repetitive :lang() font-family rules'
  },
  changed: {
    syntax: '--changed',
    description: 'Check only git-modified and untracked files in the repository'
  },
  rule: {
    syntax: '--rule <id>',
    description:
      'Filter check diagnostics to a specific rule ID or prefix (e.g. macro/non-static-arg)'
  },
  severity: {
    syntax: '--severity <error|warning>',
    description:
      'Minimum severity to report (error shows errors only; warning shows warnings and errors)'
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
  'cli-version': {
    syntax: '-v, -V, --cli-version',
    description: 'Show CLI package version (also bare `--version`)'
  },
  V: {
    syntax: '-V',
    description: 'Show CLI package version'
  },
  help: {
    syntax: '-h, --help',
    description: 'Show help for this command'
  }
};

export const COMMON_COMMAND_FLAGS: readonly CliFlagName[] = [
  'cwd',
  'version',
  'snapshot',
  'strict-version',
  'allow-latest',
  'offline',
  'refresh',
  'cache-dir',
  'snapshot-source',
  'include-resolution',
  'json',
  'help'
];

export interface CliCommandSpec {
  name: string;
  s2Only?: boolean;
  summary: string;
  usage: (cliName: string) => string;
  allowedFlags: readonly CliFlagName[];
  acceptsPositionals: boolean;
  examples: (cliName: string, idPrefix: string) => string[];
}

export const CLI_COMMANDS: readonly CliCommandSpec[] = [
  {
    name: 'search',
    summary:
      'Search components, hooks, patterns, and guides matched to workspace package versions.',
    usage: cli =>
      `${cli} search <query> [--library s2|rac|react-aria|react-stately|internationalized] [--limit N] [--json]`,
    allowedFlags: ['library', 'limit', ...COMMON_COMMAND_FLAGS],
    acceptsPositionals: true,
    examples: (cli, prefix) => [
      `${cli} search "date picker"`,
      `${cli} search combobox --library ${prefix} --limit 5`
    ]
  },
  {
    name: 'list',
    summary:
      'List available components, hooks, guides, and utilities in the resolved documentation catalog.',
    usage: cli =>
      `${cli} list [--library s2|rac|react-aria|react-stately|internationalized] [--kind component|hook|guide|...] [--limit N] [--json]`,
    allowedFlags: ['library', 'kind', 'limit', ...COMMON_COMMAND_FLAGS],
    acceptsPositionals: false,
    examples: (cli, prefix) => [
      `${cli} list`,
      `${cli} list --library ${prefix} --kind component`,
      `${cli} list --kind guide --json`
    ]
  },
  {
    name: 'read',
    summary:
      'Read compact usage, anatomy, styling, accessibility, and API docs for one or more IDs in a single call.',
    usage: cli =>
      `${cli} read <id...> [--sections usage,api,accessibility,styling,testing,guide,all] [--list-sections | --section heading-or-id] [--examples-only] [--include-deprecated] [--max-tokens N] [--cursor value] [--json [--json-content entry|markdown]]`,
    allowedFlags: [
      'sections',
      'list-sections',
      'section',
      'examples-only',
      'include-deprecated',
      'max-tokens',
      'cursor',
      'json-content',
      ...COMMON_COMMAND_FLAGS
    ],
    acceptsPositionals: true,
    examples: (cli, prefix) => [
      `${cli} read ${prefix}:Button`,
      `${cli} read ${prefix}:Button --examples-only`,
      `${cli} read ${prefix}:Button --list-sections`,
      `${cli} read ${prefix}:Button --section "Props" --max-tokens 1500`
    ]
  },
  {
    name: 'api',
    summary: 'Inspect TypeScript APIs for one or more document IDs or export names.',
    usage: cli =>
      `${cli} api <id-or-export...> [--export Name] [--prop filter] [--events-only] [--render-props] [--include-deprecated] [--json]`,
    allowedFlags: [
      'export',
      'prop',
      'events-only',
      'render-props',
      'include-deprecated',
      ...COMMON_COMMAND_FLAGS
    ],
    acceptsPositionals: true,
    examples: (cli, prefix) => [
      `${cli} api ${prefix}:Button`,
      `${cli} api ${prefix}:Button ${prefix}:Menu --prop press`,
      `${cli} api ${prefix}:TextField --events-only --json`
    ]
  },
  {
    name: 'diff',
    summary:
      'Compare catalog entries or component APIs between two versions (defaults to workspace vs. latest).',
    usage: cli =>
      `${cli} diff [id...] [--from spec] [--to spec] [--library s2|rac|react-aria|react-stately|internationalized] [--include-docs] [--json]`,
    allowedFlags: [
      'from',
      'to',
      'library',
      'include-docs',
      'cwd',
      'strict-version',
      'allow-latest',
      'offline',
      'refresh',
      'cache-dir',
      'snapshot-source',
      'include-resolution',
      'json',
      'help'
    ],
    acceptsPositionals: true,
    examples: (cli, prefix) => [
      `${cli} diff`,
      `${cli} diff ${prefix}:Button --from 1.0.0 --to latest`,
      `${cli} diff --from 1.0.0 --to 1.2.0 --library ${prefix}`
    ]
  },
  {
    name: 'tokens',
    s2Only: true,
    summary:
      'Query S2 style macro properties and design tokens, or reverse-match tokens from visual values.',
    usage: cli =>
      `${cli} tokens [query] [--property name] [--match value | --match-light color --match-dark color] [--mode light|dark] [--limit N] [--json]`,
    allowedFlags: [
      'property',
      'match',
      'match-light',
      'match-dark',
      'mode',
      'limit',
      ...COMMON_COMMAND_FLAGS
    ],
    acceptsPositionals: true,
    examples: cli => [
      `${cli} tokens backgroundColor`,
      `${cli} tokens --property spacing`,
      `${cli} tokens --match "#3B63FB" --property backgroundColor --mode light`,
      `${cli} tokens --match-light "#FFFFFF" --match-dark "#222222" --property backgroundColor`,
      `${cli} tokens --match "10px" --property borderRadius`,
      `${cli} tokens --match "14px/700" --property font`
    ]
  },
  {
    name: 'style',
    s2Only: true,
    summary:
      'Decode compiled S2 atomic class names or inspect expanded CSS, layers, and shorthands for a style() expression.',
    usage: cli =>
      `${cli} style <decode <className...> [--css file] | inspect <expr-or-file:line> [--props json] [--overrides expr] [--full]> [--json]`,
    allowedFlags: ['css', 'props', 'overrides', 'full', ...COMMON_COMMAND_FLAGS],
    acceptsPositionals: true,
    examples: cli => [
      `${cli} style decode "sd g7"`,
      `${cli} style decode "-css-x9k2" --css dist/app.css`,
      `${cli} style inspect '{ font: "heading-lg", padding: 16 }'`,
      `${cli} style inspect src/Card.tsx:42 --props '{"isHovered":true}'`
    ]
  },
  {
    name: 'check',
    s2Only: true,
    summary:
      'Static AST checker for S2 style macro correctness (import attributes, static args, concatenation, cascade conflicts, and token hygiene).',
    usage: cli =>
      `${cli} check [paths...] [--changed] [--rule id] [--severity error|warning] [--cwd dir] [--json]`,
    allowedFlags: ['changed', 'rule', 'severity', ...COMMON_COMMAND_FLAGS],
    acceptsPositionals: true,
    examples: cli => [
      `${cli} check src/`,
      `${cli} check --changed --json`,
      `${cli} check src/Card.tsx --rule macro/non-static-arg`,
      `${cli} check --severity error`
    ]
  },
  {
    name: 'icons',
    s2Only: true,
    summary: 'Search S2 workflow icons and illustrations (linear/gradient) by name or alias.',
    usage: cli =>
      `${cli} icons <term...> [--illustrations] [--style linear|gradient|gradient1|gradient2] [--json]`,
    allowedFlags: ['illustrations', 'style', ...COMMON_COMMAND_FLAGS],
    acceptsPositionals: true,
    examples: cli => [
      `${cli} icons search close`,
      `${cli} icons cloud --illustrations --style gradient1`
    ]
  },
  {
    name: 'resolve',
    summary:
      'Diagnostic check of workspace dependency versions, importer contexts, and matched snapshot slices.',
    usage: cli => `${cli} resolve [--cwd path] [--json]`,
    allowedFlags: COMMON_COMMAND_FLAGS,
    acceptsPositionals: false,
    examples: cli => [`${cli} resolve`, `${cli} resolve --cwd ./apps/web --json`]
  },
  {
    name: 'versions',
    summary:
      'List published documentation snapshot versions, latest pointers, verified patches, and release channels.',
    usage: cli =>
      `${cli} versions [--package name] [--library s2|rac|react-aria|react-stately|internationalized] [--offline] [--json]`,
    allowedFlags: [
      'package',
      'library',
      'offline',
      'refresh',
      'cache-dir',
      'snapshot-source',
      'json',
      'help'
    ],
    acceptsPositionals: false,
    examples: (cli, prefix) => [
      `${cli} versions`,
      `${cli} versions --library ${prefix}`,
      `${cli} versions --refresh --json`
    ]
  },
  {
    name: 'prefetch',
    summary:
      'Download and SHA-256 verify documentation slices for the workspace into the user cache for offline/CI use.',
    usage: cli => `${cli} prefetch [--cwd path] [--cache-dir dir] [--json]`,
    allowedFlags: COMMON_COMMAND_FLAGS,
    acceptsPositionals: false,
    examples: cli => [`${cli} prefetch`, `${cli} prefetch --cache-dir ./.docs-cache`]
  },
  {
    name: 'cache',
    summary: 'Inspect, print the path of, or clear the local documentation cache.',
    usage: cli => `${cli} cache [status|path|clear] [--cache-dir dir] [--json]`,
    allowedFlags: ['cache-dir', 'json', 'help'],
    acceptsPositionals: true,
    examples: cli => [`${cli} cache status`, `${cli} cache path`, `${cli} cache clear`]
  },
  {
    name: 'manifest',
    summary: 'Print machine-readable CLI capability and schema compatibility manifest.',
    usage: cli => `${cli} manifest [--json]`,
    allowedFlags: ['json', 'help'],
    acceptsPositionals: false,
    examples: cli => [`${cli} manifest`, `${cli} manifest --json`]
  }
];

export function getBrandCommands(brand: BrandId): CliCommandSpec[] {
  return CLI_COMMANDS.filter(cmd => !cmd.s2Only || brand === 's2');
}

export function getCommandSpec(brand: BrandId, name: string): CliCommandSpec | undefined {
  return getBrandCommands(brand).find(cmd => cmd.name === name);
}

export function getCapabilityManifest(
  brand: BrandId,
  packageVersion: string
): CliCapabilityManifest {
  const isS2 = brand === 's2';
  const cliName = isS2 ? 'spectrum' : 'react-aria';
  const packageName = isS2 ? '@react-spectrum/cli' : '@react-aria/cli';
  const defaultLibrary: LibraryId = isS2 ? 's2' : 'rac';

  const commands: CliCapabilityManifest['commands'] = getBrandCommands(brand).map(cmd => ({
    name: cmd.name,
    summary: cmd.summary,
    usage: cmd.usage(cliName),
    flags: cmd.allowedFlags.filter(flag => flag !== 'help').map(flag => `--${flag}`)
  }));

  return {
    apiVersion: API_VERSION,
    readerSchemaVersion: READER_SCHEMA_VERSION,
    cliName,
    packageName,
    packageVersion,
    defaultLibrary,
    supportedSnapshotSchemaVersions: [1],
    commands,
    exitCodes: {...EXIT_CODES}
  };
}

function formatFlagTable(flags: readonly CliFlagName[]): string[] {
  const entries = flags.map(flag => {
    const info = CLI_FLAG_DESCRIPTIONS[flag];
    return {
      syntax: info?.syntax || `--${flag}`,
      description: info?.description || ''
    };
  });
  const width = Math.max(...entries.map(e => e.syntax.length), 24);
  return entries.map(entry => `  ${entry.syntax.padEnd(width + 2)}${entry.description}`);
}

export function renderSubcommandHelpText(
  brand: BrandId,
  version: string,
  subcommand: string
): string | null {
  const spec = getCommandSpec(brand, subcommand);
  if (!spec) {
    return null;
  }
  const manifest = getCapabilityManifest(brand, version);
  const cliName = manifest.cliName;
  const idPrefix = brand === 's2' ? 's2' : 'rac';

  const commonFlagSet = new Set<string>(COMMON_COMMAND_FLAGS);
  const specificFlags: CliFlagName[] = [];
  const commonFlags: CliFlagName[] = [];
  for (const flag of spec.allowedFlags) {
    if (flag === 'help') {
      continue;
    }
    if (commonFlagSet.has(flag)) {
      commonFlags.push(flag);
    } else {
      specificFlags.push(flag);
    }
  }
  const orderedFlags: CliFlagName[] = [...specificFlags, ...commonFlags, 'help'];

  const lines: string[] = [
    `${cliName} ${spec.name} — ${spec.summary}`,
    '',
    'Usage:',
    `  ${spec.usage(cliName)}`,
    '',
    'Flags:',
    ...formatFlagTable(orderedFlags)
  ];

  const examples = spec.examples(cliName, idPrefix);
  if (examples.length > 0) {
    lines.push('');
    lines.push('Examples:');
    for (const example of examples) {
      lines.push(`  ${example}`);
    }
  }

  return lines.join('\n') + '\n';
}

export function renderHelpText(brand: BrandId, version: string): string {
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
    ...formatFlagTable([
      'cwd',
      'version',
      'snapshot',
      'strict-version',
      'allow-latest',
      'offline',
      'refresh',
      'cache-dir',
      'snapshot-source',
      'include-resolution',
      'json',
      'cli-version',
      'help'
    ])
  );
  lines.push('');
  lines.push('Read Flags:');
  lines.push(
    ...formatFlagTable([
      'sections',
      'list-sections',
      'section',
      'examples-only',
      'max-tokens',
      'cursor',
      'include-deprecated',
      'json-content'
    ])
  );
  return lines.join('\n') + '\n';
}

export function validateSubcommandFlags(
  brand: BrandId,
  subcommand: string,
  values: Record<string, unknown>,
  restPositionals: string[],
  cliCommandPrefix: string
): void {
  const spec = getCommandSpec(brand, subcommand);
  if (!spec) {
    return;
  }
  const allowed = new Set<string>(spec.allowedFlags);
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
  if (!spec.acceptsPositionals && restPositionals.length > 0) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `Command '${cliCommandPrefix} ${subcommand}' does not accept positional arguments (got: ${restPositionals.join(' ')}).`,
      EXIT_CODES.INVALID_ARGS
    );
  }
}
