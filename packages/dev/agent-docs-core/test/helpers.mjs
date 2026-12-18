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

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../../../..');

export const CURRENT_RAC_VERSION = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'packages/react-aria-components/package.json'), 'utf8')
).version;

export function getSnapshotSource() {
  const source = process.env.RSP_AGENT_DOCS_TEST_SNAPSHOT_SOURCE;
  assert.ok(source, 'Run yarn test:agent-docs to build binaries and test snapshots first.');
  return source;
}

export function getCliBin(brand = 's2') {
  return path.join(REPO_ROOT, `packages/dev/cli/${brand}/dist/cli/${brand}/src/index.js`);
}

export function getMcpBin(brand = 's2') {
  return path.join(REPO_ROOT, `packages/dev/mcp/${brand}/dist/mcp/${brand}/src/index.js`);
}

let corePromise;
export function loadCore() {
  corePromise ||= import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/agent-docs-core/src/index.js'))
      .href
  );
  return corePromise;
}

let tarModPromise;
export function loadTarArchive() {
  tarModPromise ||= import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/s2-docs/scripts/lib/tarArchive.mjs')).href
  );
  return tarModPromise;
}

let snapshotExtractorPromise;
export function loadSnapshotExtractor() {
  snapshotExtractorPromise ||= import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/s2-docs/scripts/lib/snapshotExtractor.mjs'))
      .href
  );
  return snapshotExtractorPromise;
}

let publishModPromise;
export function loadPublishSnapshots() {
  publishModPromise ||= import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/s2-docs/scripts/publishSnapshots.mjs')).href
  );
  return publishModPromise;
}

let pluginModPromise;
export function loadGeneratePlugins() {
  pluginModPromise ||= import(
    pathToFileURL(path.join(REPO_ROOT, 'scripts/generateAgentPlugins.mjs')).href
  );
  return pluginModPromise;
}

export function makeTempDir(t, prefix = 'rsp-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  if (t?.after) {
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  }
  return dir;
}

export function writeFile(root, relPath, content) {
  const target = path.join(root, relPath);
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.writeFileSync(target, typeof content === 'string' ? content : JSON.stringify(content));
  return target;
}

export function writeFiles(root, files) {
  for (const [relPath, content] of Object.entries(files)) {
    writeFile(root, relPath, content);
  }
  return root;
}

export function createWorkspaceApp(
  root,
  dependencies = {},
  {name = 'test-app', installed = dependencies, extraPkg = {}} = {}
) {
  writeFile(root, 'package.json', {name, dependencies, ...extraPkg});
  for (const [pkg, version] of Object.entries(installed)) {
    writeFile(root, `node_modules/${pkg}/package.json`, {name: pkg, version});
  }
  return root;
}

export function createCliRunner(t, brand = 's2', options = {}) {
  const bin = getCliBin(brand);
  const snapshotSource = options.snapshotSource ?? getSnapshotSource();
  const cacheDir = options.cacheDir ?? makeTempDir(t, `rsp-test-cli-${brand}-`);
  const cwd = options.cwd ?? REPO_ROOT;
  const env = {
    ...process.env,
    RSP_AGENT_DOCS_SNAPSHOT_SOURCE: snapshotSource,
    RSP_AGENT_DOCS_CACHE_DIR: cacheDir,
    ...options.env
  };
  const withDefaultVersion = args =>
    args.includes('--version') || options.defaultVersion === false
      ? args
      : ['--version', options.defaultVersion ?? 'latest', ...args];

  const run = (...args) =>
    execFileSync(process.execPath, [bin, ...withDefaultVersion(args)], {
      cwd,
      env,
      encoding: 'utf8',
      stdio: 'pipe'
    });

  run.spawn = (...args) =>
    spawnSync(process.execPath, [bin, ...withDefaultVersion(args)], {
      cwd,
      env,
      encoding: 'utf8'
    });

  run.bin = bin;
  run.cacheDir = cacheDir;
  run.env = env;
  return run;
}

export async function runCliInProcess(brand, args, {version = '0.1.0', cwd} = {}) {
  const {runAgentDocsCli} = await loadCore();
  let stdout = '';
  let stderr = '';
  const finalArgs = cwd ? [...args, '--cwd', cwd] : args;
  const code = await runAgentDocsCli(brand, version, finalArgs, {
    stdout: chunk => {
      stdout += chunk;
    },
    stderr: chunk => {
      stderr += chunk;
    }
  });
  return {code, stdout, stderr};
}

export async function connectMcpClient(
  t,
  {
    brand = 's2',
    cwd = REPO_ROOT,
    args = [],
    snapshotSource = getSnapshotSource(),
    cacheDir,
    roots,
    onListRoots,
    clientName = 'mcp-test-client'
  } = {}
) {
  const {Client} = await import('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport} = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const {ListRootsRequestSchema} = await import('@modelcontextprotocol/sdk/types.js');

  const resolvedCacheDir = cacheDir ?? makeTempDir(t, `rsp-test-mcp-cache-${brand}-`);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [getMcpBin(brand), ...args],
    cwd,
    env: {
      ...process.env,
      RSP_AGENT_DOCS_SNAPSHOT_SOURCE: snapshotSource,
      RSP_AGENT_DOCS_CACHE_DIR: resolvedCacheDir
    }
  });

  const hasRoots = Boolean(roots || onListRoots);
  const client = new Client(
    {name: clientName, version: '1.0.0'},
    hasRoots ? {capabilities: {roots: {listChanged: true}}} : {}
  );

  let currentRoots = roots ?? [];
  const normalizeRoots = list =>
    list.map(item =>
      typeof item === 'string'
        ? {uri: pathToFileURL(item).href, name: path.basename(item)}
        : item.path
          ? {uri: pathToFileURL(item.path).href, name: item.name ?? path.basename(item.path)}
          : item
    );

  if (hasRoots) {
    client.setRequestHandler(ListRootsRequestSchema, async () => {
      if (onListRoots) {
        return onListRoots();
      }
      return {roots: normalizeRoots(currentRoots)};
    });
  }

  await client.connect(transport);
  if (t?.after) {
    t.after(async () => {
      try {
        await client.close();
      } catch {
        // ignore already-closed transport
      }
    });
  }

  return {
    client,
    transport,
    cacheDir: resolvedCacheDir,
    async setRoots(nextRoots) {
      currentRoots = nextRoots;
      await client.sendRootsListChanged();
    }
  };
}

export function buildSyntheticEntry({
  library,
  slug,
  packageName,
  packageVersion,
  kind = 'component',
  title = slug,
  summary = `${slug} summary (${packageVersion})`,
  keywords = [slug.toLowerCase()],
  imports = [`import {${slug}} from '${packageName}';`],
  sections,
  exports: entryExports,
  sourceUrl = `https://example.com/${library}/${slug}`
}) {
  const id = `${library}:${slug}`;
  const jsonRel = `entries/${library}/${slug}.json`;
  const entry = {
    schemaVersion: 1,
    id,
    slug,
    library,
    kind,
    title,
    packageName,
    packageVersion,
    summary,
    keywords,
    imports,
    compositionRules: [],
    sections: sections ?? [
      {
        id: 'usage',
        heading: 'Usage',
        kind: 'usage',
        markdown: `Usage for ${slug} in ${packageVersion}`
      }
    ],
    exports: entryExports ?? [
      {
        name: slug,
        exportKind: 'component',
        props: [
          {
            name: 'isDisabled',
            type: 'boolean',
            required: false,
            default: null,
            description: 'Disables the control.'
          }
        ],
        events: [],
        renderProps: [],
        slots: [],
        typeParameters: []
      }
    ],
    sourceUrl
  };
  const searchRecord = {
    id,
    slug,
    library,
    kind,
    title,
    packageName,
    packageVersion,
    summary,
    keywords,
    propNames: entry.exports.flatMap(e => (e.props || []).map(p => p.name)),
    exportNames: entry.exports.map(e => e.name),
    sectionHeadings: entry.sections.map(s => s.heading),
    entryPath: jsonRel
  };
  return {entry, searchRecord, jsonRel};
}

export async function writeSyntheticSlice(
  snapshotsDir,
  {
    snapshotId,
    packageName,
    packageVersion,
    library,
    entries = [],
    extraFiles = [],
    verifiedEquivalentPatches,
    sliceRelPath,
    writeManifest = false,
    generatedAt = '2026-04-20T00:00:00.000Z',
    sourceCommit = 'abc123456789'
  }
) {
  const {packTarGz} = await loadTarArchive();
  const safeName = packageName.replace(/^@/, '').replace(/\//g, '__');
  const built = entries.map(item =>
    typeof item === 'string'
      ? buildSyntheticEntry({library, slug: item, packageName, packageVersion})
      : item.entry
        ? item
        : buildSyntheticEntry({library, packageName, packageVersion, ...item})
  );

  const archiveEntries = [
    ...built.map(({jsonRel, entry}) => ({path: jsonRel, content: JSON.stringify(entry)})),
    {path: 'search-index.json', content: JSON.stringify(built.map(b => b.searchRecord))},
    {
      path: 'slice-manifest.json',
      content: JSON.stringify({
        schemaVersion: 1,
        snapshotId,
        packageName,
        packageVersion,
        libraries: [library],
        entryCount: built.length
      })
    },
    ...extraFiles.map(file => ({
      path: file.path,
      content: typeof file.content === 'string' ? file.content : JSON.stringify(file.content)
    }))
  ];

  const relPath = sliceRelPath ?? `by-id/${snapshotId}/packages/${safeName}.tar.gz`;
  const absPath = path.join(snapshotsDir, relPath);
  fs.mkdirSync(path.dirname(absPath), {recursive: true});
  const gz = packTarGz(archiveEntries);
  fs.writeFileSync(absPath, gz);
  const sha256 = crypto.createHash('sha256').update(gz).digest('hex');

  const pointer = {
    packageName,
    packageVersion,
    snapshotId,
    docRevision: 1,
    sliceRelPath: relPath,
    sliceSha256: sha256,
    sliceBytes: gz.length,
    entryCount: built.length,
    ...(verifiedEquivalentPatches !== undefined ? {verifiedEquivalentPatches} : {})
  };

  let summary;
  if (writeManifest) {
    const manifest = {
      schemaVersion: 1,
      snapshotId,
      docRevision: 1,
      generatedAt,
      sourceTag: null,
      sourceCommit,
      extractorCommit: sourceCommit,
      docsLayouts: {[library]: 's2-docs'},
      packages: {[packageName]: packageVersion},
      files: {},
      slices: {[packageName]: pointer}
    };
    const manifestRel = `by-id/${snapshotId}/manifest.json`;
    const manifestBytes = Buffer.from(JSON.stringify(manifest), 'utf8');
    writeFile(snapshotsDir, manifestRel, manifestBytes.toString('utf8'));
    summary = {
      snapshotId,
      docRevision: 1,
      generatedAt,
      sourceTag: null,
      sourceCommit,
      extractorCommit: sourceCommit,
      docsLayouts: manifest.docsLayouts,
      packages: manifest.packages,
      manifestPath: manifestRel,
      manifestSha256: crypto.createHash('sha256').update(manifestBytes).digest('hex'),
      manifestBytes: manifestBytes.length
    };
  }

  return {pointer, summary, gz, sha256};
}

export const BUTTON_FIXTURE_PACKAGE = '@react-spectrum/s2';
export const BUTTON_FIXTURE_PACKAGE_DIR = 'packages/@react-spectrum/s2';
export const BUTTON_FIXTURE_SOURCE = `
export interface ButtonProps<T extends object = {id: string}> {
  /** Current value. */
  value?: T;
  /** Initial value. */
  defaultValue?: T;
  /** Called when the value changes. */
  onChange?: (value: T) => void;
  /**
   * Size of the button.
   * @default 'M'
   */
  size?: 'S' | 'M';
}
export interface ButtonRenderProps {
  /**
   * Whether the button is pressed.
   * @selector [data-pressed]
   */
  isPressed: boolean;
}
export function Button<T extends object = {id: string}>(props: ButtonProps<T>): void {}
export function useButton(options: ButtonProps, ref: object): boolean;
export function useButton(options: ButtonProps): boolean;
export function useButton(options: ButtonProps, ref?: object): boolean { return true; }
`;
export const BUTTON_FIXTURE_PAGE = `# Button

A fixture button.

## Usage

Revision one.

\`\`\`tsx
import {Button} from '@react-spectrum/s2';
<Button />;
\`\`\`

## Styling

Styling-only content.
`;

export function createButtonFixtureTarget(root, version = '1.0.0') {
  return writeFiles(root, {
    'package.json': {name: 'agent-docs-fixture', private: true},
    [`${BUTTON_FIXTURE_PACKAGE_DIR}/package.json`]: {
      name: BUTTON_FIXTURE_PACKAGE,
      version,
      source: 'src/index.ts'
    },
    [`${BUTTON_FIXTURE_PACKAGE_DIR}/src/index.ts`]: BUTTON_FIXTURE_SOURCE,
    'packages/dev/s2-docs/pages/s2/Button.mdx': BUTTON_FIXTURE_PAGE,
    'packages/dev/s2-docs/pages/s2/useButton.mdx': '# useButton\n\nUse a button hook.\n'
  });
}

export async function generateButtonSnapshot(targetRoot, outRoot, snapshotId, docRevision = 1) {
  const {generateSnapshotFromTarget, updateSnapshotsIndex} = await loadSnapshotExtractor();
  const result = await generateSnapshotFromTarget({
    targetRoot,
    repoRoot: targetRoot,
    outRoot,
    snapshotId,
    docRevision,
    sourceCommit: 'fixture',
    extractorCommit: 'fixture',
    libraries: ['s2'],
    filterSlugs: ['s2:Button', 's2:useButton']
  });
  updateSnapshotsIndex(outRoot, [result], {markAsLatest: true});
  return result;
}
