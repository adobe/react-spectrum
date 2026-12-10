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
  CheckSeverity,
  CommonQueryOptions,
  EXIT_CODES,
  IllustrationStyleFilter,
  LibraryId,
  SectionFilter
} from './types.js';
import {clearCacheDir, getCacheStatus, resolveDefaultCacheDir} from './cache.js';
import {
  CLI_PARSE_ARGS_OPTIONS,
  getCapabilityManifest,
  renderHelpText,
  renderSubcommandHelpText,
  validateSubcommandFlags
} from './cliCommands.js';
import {
  decodeStyles,
  diffDocs,
  inspectStyle,
  listDocs,
  listVersions,
  matchTokens,
  parseLibraryAlias,
  prefetchDocs,
  queryApi,
  queryApis,
  queryIcons,
  queryTokens,
  readDocs,
  runMacroCheck,
  searchDocs
} from './query.js';
import {editDistance} from './query/shared.js';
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

function parseLibraryArg(raw: string | undefined): LibraryId | undefined {
  if (!raw) {
    return undefined;
  }
  const parsed = parseLibraryAlias(raw);
  if (parsed) {
    return parsed;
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

function suggestCliFlags(unknownFlag: string): string[] {
  const bare = unknownFlag.replace(/^-+/, '').toLowerCase();
  if (!bare) {
    return [];
  }
  const scored: Array<{flag: string; dist: number}> = [];
  for (const name of Object.keys(CLI_PARSE_ARGS_OPTIONS)) {
    if (name.length <= 1) {
      continue;
    }
    const dist = editDistance(bare, name.toLowerCase());
    const maxDist = Math.max(2, Math.floor(name.length / 3));
    if (dist <= maxDist) {
      scored.push({flag: `--${name}`, dist});
    }
  }
  scored.sort((a, b) => a.dist - b.dist || a.flag.localeCompare(b.flag));
  return scored.slice(0, 3).map(s => s.flag);
}

function toAgentDocsError(err: unknown, cliCommandPrefix: string): AgentDocsError {
  if (err instanceof AgentDocsError) {
    return err;
  }
  const message =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && typeof (err as {message?: unknown}).message === 'string'
        ? (err as {message: string}).message
        : String(err);
  const nodeCode = (err as {code?: unknown} | null)?.code;
  if (nodeCode === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
    const match = /Unknown option '([^']+)'/.exec(message);
    const badFlag = match?.[1];
    if (badFlag) {
      const suggestions = suggestCliFlags(badFlag);
      return new AgentDocsError(
        'ERR_INVALID_ARGS',
        `Unknown option '${badFlag}'. Run '${cliCommandPrefix} --help' to see valid options.`,
        EXIT_CODES.INVALID_ARGS,
        suggestions.length > 0 ? {suggestions} : {}
      );
    }
  }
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
    // Allow leading-hyphen S2 class names (e.g. `-css-x9k2`, `-macro-static-abc`) directly after `style decode`
    // (even when global flags like `--version latest` precede `style decode`) without requiring `--`.
    let normalizedArgv = argv;
    let extractedDecodeClasses: string[] | null = null;
    {
      const stringFlagSet = new Set(
        Object.entries(CLI_PARSE_ARGS_OPTIONS)
          .filter(([, meta]) => meta.type === 'string')
          .map(([name]) => `--${name}`)
      );
      const boolFlagSet = new Set([
        '-h',
        '-v',
        '-V',
        ...Object.entries(CLI_PARSE_ARGS_OPTIONS)
          .filter(([, meta]) => meta.type === 'boolean')
          .map(([name]) => `--${name}`)
      ]);
      // Locate the first two positional tokens while skipping leading known flags
      const posIndices: number[] = [];
      for (let i = 0; i < argv.length && posIndices.length < 2; i++) {
        const tok = argv[i];
        if (tok === '--') break;
        const eqIdx = tok.indexOf('=');
        const flagName = eqIdx !== -1 ? tok.slice(0, eqIdx) : tok;
        if (stringFlagSet.has(flagName)) {
          if (eqIdx === -1) i++;
        } else if (boolFlagSet.has(tok) || tok.startsWith('-')) {
          // Flag token
        } else {
          posIndices.push(i);
        }
      }
      if (
        posIndices.length === 2 &&
        argv[posIndices[0]] === 'style' &&
        argv[posIndices[1]] === 'decode'
      ) {
        const decodePosIdx = posIndices[1];
        const flagTokens: string[] = argv.slice(0, decodePosIdx + 1);
        const classTokens: string[] = [];
        for (let i = decodePosIdx + 1; i < argv.length; i++) {
          const tok = argv[i];
          if (tok === '--') {
            classTokens.push(...argv.slice(i + 1));
            break;
          }
          const eqIdx = tok.indexOf('=');
          const flagName = eqIdx !== -1 ? tok.slice(0, eqIdx) : tok;
          if (stringFlagSet.has(flagName)) {
            flagTokens.push(tok);
            if (eqIdx === -1 && i + 1 < argv.length) {
              flagTokens.push(argv[++i]);
            }
          } else if (boolFlagSet.has(tok)) {
            flagTokens.push(tok);
          } else if (tok.startsWith('--')) {
            // Unknown long flag — let parseArgs report it cleanly
            flagTokens.push(tok);
          } else {
            classTokens.push(tok);
          }
        }
        normalizedArgv = flagTokens;
        extractedDecodeClasses = classTokens;
      }
      // Normalize `--match -16px` (negative numeric values) into `--match=-16px` so Node's
      // `parseArgs` does not reject the negative value as an unknown short option.
      const normalizedWithNegativeMatch: string[] = [];
      for (let i = 0; i < normalizedArgv.length; i++) {
        const tok = normalizedArgv[i];
        if (tok === '--') {
          normalizedWithNegativeMatch.push(...normalizedArgv.slice(i));
          break;
        }
        if (
          tok === '--match' &&
          i + 1 < normalizedArgv.length &&
          /^-(?:\d+\.?\d*|\.\d+)/.test(normalizedArgv[i + 1])
        ) {
          normalizedWithNegativeMatch.push(`--match=${normalizedArgv[++i]}`);
        } else {
          normalizedWithNegativeMatch.push(tok);
        }
      }
      normalizedArgv = normalizedWithNegativeMatch;
    }

    const parsed = parseArgs({
      args: normalizedArgv,
      allowPositionals: true,
      strict: true,
      options: CLI_PARSE_ARGS_OPTIONS
    });

    wantJson = Boolean(parsed.values.json);
    const [subcommand, ...rawRestPositionals] = parsed.positionals;
    const restPositionals =
      extractedDecodeClasses !== null ? ['decode', ...extractedDecodeClasses] : rawRestPositionals;

    const S2_ONLY_SUBCOMMANDS = new Set(['tokens', 'icons', 'style', 'check']);

    if ((parsed.values['cli-version'] || parsed.values.V) && !subcommand) {
      writeOut(`${packageVersion}\n`);
      return EXIT_CODES.OK;
    }

    if (parsed.values.help || !subcommand || subcommand === 'help') {
      const targetSubcommand = subcommand === 'help' ? restPositionals[0] : subcommand;
      if (targetSubcommand && targetSubcommand !== 'help') {
        if (brand !== 's2' && S2_ONLY_SUBCOMMANDS.has(targetSubcommand)) {
          throw new AgentDocsError(
            'ERR_INVALID_ARGS',
            `Unknown command '${targetSubcommand}'. S2 '${targetSubcommand}' is available through the 'spectrum' CLI (@react-spectrum/cli).`,
            EXIT_CODES.INVALID_ARGS
          );
        }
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

    if (brand !== 's2' && S2_ONLY_SUBCOMMANDS.has(subcommand)) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `Unknown command '${subcommand}'. S2 '${subcommand}' is available through the 'spectrum' CLI (@react-spectrum/cli).`,
        EXIT_CODES.INVALID_ARGS
      );
    }

    validateSubcommandFlags(brand, subcommand, parsed.values, restPositionals, cliCommandPrefix);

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
          library: parseLibraryArg(parsed.values.library),
          includeDocs: Boolean(parsed.values['include-docs'])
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
        const matchArg = parsed.values.match;
        const matchLightArg = parsed.values['match-light'];
        const matchDarkArg = parsed.values['match-dark'];
        const modeArg = parsed.values.mode;
        if (modeArg && modeArg !== 'light' && modeArg !== 'dark') {
          throw new AgentDocsError(
            'ERR_INVALID_ARGS',
            `Invalid --mode '${modeArg}'. Expected 'light' or 'dark'.`,
            EXIT_CODES.INVALID_ARGS
          );
        }
        if (matchArg || matchLightArg || matchDarkArg) {
          const limit = parseIntegerArg('--limit', parsed.values.limit, 1, 25);
          const result = await matchTokens({
            ...common,
            match: matchArg,
            matchLight: matchLightArg,
            matchDark: matchDarkArg,
            propertyFilter: parsed.values.property,
            mode: (modeArg as 'light' | 'dark' | undefined) || 'light',
            limit
          });
          if (wantJson) {
            writeOut(formatQueryJson(result, includeResolution));
          } else {
            writeOut(result.markdown + '\n');
          }
          return EXIT_CODES.OK;
        }
        const query = restPositionals.join(' ').trim() || undefined;
        const limit = parseIntegerArg('--limit', parsed.values.limit, 1, 100);
        const result = await queryTokens({
          ...common,
          query,
          propertyFilter: parsed.values.property,
          limit
        });
        if (wantJson) {
          writeOut(formatQueryJson(result, includeResolution));
        } else {
          writeOut(result.markdown);
        }
        return EXIT_CODES.OK;
      }

      case 'style': {
        const action = restPositionals[0];
        const actionArgs = restPositionals.slice(1);
        if (action === 'decode') {
          if (
            parsed.values.props !== undefined ||
            parsed.values.overrides !== undefined ||
            parsed.values.full !== undefined
          ) {
            throw new AgentDocsError(
              'ERR_INVALID_ARGS',
              `--props, --overrides, and --full are only valid for '${cliCommandPrefix} style inspect'.`,
              EXIT_CODES.INVALID_ARGS
            );
          }
          const result = await decodeStyles({
            ...common,
            classNames: actionArgs,
            cssFile: parsed.values.css
          });
          if (wantJson) {
            writeOut(formatQueryJson(result, includeResolution));
          } else {
            writeOut(result.markdown + '\n');
          }
          return EXIT_CODES.OK;
        }
        if (action === 'inspect') {
          if (parsed.values.css !== undefined) {
            throw new AgentDocsError(
              'ERR_INVALID_ARGS',
              `--css is only valid for '${cliCommandPrefix} style decode'.`,
              EXIT_CODES.INVALID_ARGS
            );
          }
          const target = actionArgs.join(' ').trim();
          const result = await inspectStyle({
            ...common,
            target,
            props: parsed.values.props,
            overrides: parsed.values.overrides,
            full: Boolean(parsed.values.full)
          });
          if (wantJson) {
            writeOut(JSON.stringify(result, null, 2) + '\n');
          } else {
            writeOut(result.markdown + '\n');
          }
          return EXIT_CODES.OK;
        }
        throw new AgentDocsError(
          'ERR_INVALID_ARGS',
          `Usage: ${cliCommandPrefix} style <decode <className...> [--css file] | inspect <expr-or-file:line> [--props json] [--overrides expr]> [--json]`,
          EXIT_CODES.INVALID_ARGS
        );
      }

      case 'check': {
        const severity = parsed.values.severity as CheckSeverity | undefined;
        const result = await runMacroCheck({
          ...common,
          paths: restPositionals,
          changed: Boolean(parsed.values.changed),
          rule: parsed.values.rule,
          severity
        });
        if (wantJson) {
          writeOut(JSON.stringify(result, null, 2) + '\n');
        } else {
          writeOut(result.markdown + '\n');
        }
        return result.errorCount > 0 ? EXIT_CODES.CHECK_FAILED : EXIT_CODES.OK;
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
    const agentErr = toAgentDocsError(err, cliCommandPrefix);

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
