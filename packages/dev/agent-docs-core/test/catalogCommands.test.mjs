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
import {
  createButtonFixtureTarget,
  createWorkspaceApp,
  loadCore,
  loadSnapshotExtractor,
  makeTempDir,
  BUTTON_FIXTURE_PACKAGE as PACKAGE,
  BUTTON_FIXTURE_PACKAGE_DIR as PACKAGE_DIR,
  BUTTON_FIXTURE_PAGE as PAGE,
  runCliInProcess,
  writeFile,
  writeFiles
} from './helpers.mjs';
import {createServer} from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';

const {generateSnapshotFromTarget, updateSnapshotsIndex} = await loadSnapshotExtractor();
const {diffDocs, formatDiffMarkdown, listDocs, listVersions, queryApis} = await loadCore();

async function buildAndIndex(snapshots, specs) {
  const results = [];
  for (const {targetRoot, snapshotId, sourceCommit = 'v1', libraries = ['s2']} of specs) {
    results.push(
      await generateSnapshotFromTarget({
        targetRoot,
        repoRoot: targetRoot,
        outRoot: snapshots,
        snapshotId,
        sourceCommit,
        extractorCommit: 'test',
        libraries
      })
    );
  }
  updateSnapshotsIndex(snapshots, results, {markAsLatest: true});
  return results;
}

test('diffDocs and CLI diff compare catalog entries and component APIs across versions', async t => {
  const tmp = makeTempDir(t, 'rsp-agent-diff-');
  const v1Target = path.join(tmp, 'v1');
  const v2Target = path.join(tmp, 'v2');
  const snapshots = path.join(tmp, 'snapshots');
  const cacheDir = path.join(tmp, 'cache');

  createButtonFixtureTarget(v1Target, '1.0.0');
  writeFile(
    v1Target,
    'packages/dev/s2-docs/pages/s2/LegacyBox.mdx',
    '# LegacyBox\n\nOld component.\n'
  );

  writeFiles(v2Target, {
    'package.json': {name: 'agent-docs-fixture', private: true},
    [`${PACKAGE_DIR}/package.json`]: {name: PACKAGE, version: '1.2.0', source: 'src/index.ts'},
    [`${PACKAGE_DIR}/src/index.ts`]: `
export interface ButtonProps<T extends object = {id: string}> {
  /** Current value. */
  value?: T;
  /**
   * Initial value.
   * @deprecated Use value instead.
   */
  defaultValue?: T;
  /** Called when pressed. */
  onPress?: () => void;
  /**
   * Size of the button.
   * @default 'L'
   */
  size?: 'S' | 'M' | 'L';
  /** Leading icon slot. */
  prefix?: string;
}
export interface ButtonRenderProps {
  /**
   * Whether the button is pressed.
   * @selector [data-active]
   */
  isPressed: boolean;
}
export function Button<T extends object = {id: string}>(props: ButtonProps<T>): void {}
export function ButtonGroup(): void {}
export function useButton(options: ButtonProps): boolean { return true; }
`,
    'packages/dev/s2-docs/pages/s2/Button.mdx': `${PAGE}\n## Accessibility\n\nAccessible button.\n`,
    'packages/dev/s2-docs/pages/s2/useButton.mdx': '# useButton\n\nUse a button hook.\n',
    'packages/dev/s2-docs/pages/s2/Badge.mdx': '# Badge\n\nNew badge component.\n'
  });

  await buildAndIndex(snapshots, [
    {targetRoot: v1Target, snapshotId: 'snap-1-0-0', sourceCommit: 'v1'},
    {targetRoot: v2Target, snapshotId: 'snap-1-2-0', sourceCommit: 'v2'}
  ]);

  const workspace = createWorkspaceApp(
    path.join(tmp, 'app'),
    {[PACKAGE]: '1.0.0'},
    {name: 'app', extraPkg: {private: true}}
  );

  // 1. Catalog diff defaulting to workspace (1.0.0) -> latest (1.2.0)
  const catalogDiff = await diffDocs({
    cwd: workspace,
    snapshotSource: snapshots,
    cacheDir,
    defaultLibrary: 's2'
  });
  assert.equal(catalogDiff.mode, 'catalog');
  assert.equal(catalogDiff.from.packages[PACKAGE].packageVersion, '1.0.0');
  assert.equal(catalogDiff.to.packages[PACKAGE].packageVersion, '1.2.0');
  assert.deepEqual(
    catalogDiff.catalogDiff?.addedEntries.map(e => e.id),
    ['s2:Badge']
  );
  assert.deepEqual(
    catalogDiff.catalogDiff?.removedEntries.map(e => e.id),
    ['s2:LegacyBox']
  );
  const changedButton = catalogDiff.catalogDiff?.changedEntries.find(e => e.id === 's2:Button');
  assert.ok(changedButton);
  assert.ok(changedButton.addedProps >= 2);
  assert.ok(changedButton.removedProps >= 1);
  assert.equal(changedButton.newlyDeprecated, 1);
  assert.equal(changedButton.sectionsChanged, true);

  // 2. Entry-level diff via CLI (JSON + Markdown) covering changed, added, removed, and not-found
  const runCli = args => runCliInProcess('s2', args, {cwd: workspace});
  const common = ['--snapshot-source', snapshots, '--cache-dir', cacheDir];

  const jsonRun = await runCli([
    'diff',
    's2:Button',
    's2:Badge',
    's2:LegacyBox',
    's2:MissingWidget',
    '--from',
    '1.0.0',
    '--to',
    '1.2.0',
    ...common,
    '--json'
  ]);
  assert.equal(jsonRun.code, 0);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.mode, 'entries');
  assert.equal('fromResolution' in parsed, false);
  const buttonDiff = parsed.entryDiffs.find(e => e.requestedId === 's2:Button');
  assert.equal(buttonDiff.status, 'changed');
  assert.deepEqual(buttonDiff.sections.added, ['Accessibility']);
  const buttonExp = buttonDiff.exports.changed.find(e => e.name === 'Button');
  assert.ok(buttonExp);
  assert.deepEqual(
    buttonExp.addedProps.map(p => p.name),
    ['prefix']
  );
  assert.deepEqual(
    buttonExp.addedEvents.map(e => e.name),
    ['onPress']
  );
  assert.deepEqual(
    buttonExp.removedEvents.map(e => e.name),
    ['onChange']
  );
  const sizeChange = buttonExp.changedProps.find(c => c.name === 'size');
  assert.ok(sizeChange);
  assert.ok(sizeChange.changes.some(c => c.includes('type:')));
  assert.ok(sizeChange.changes.some(c => c.includes('default:')));
  const deprecatedChange = buttonExp.changedProps.find(c => c.name === 'defaultValue');
  assert.ok(deprecatedChange);
  assert.ok(deprecatedChange.changes.some(c => c.includes('deprecated')));
  const rpChange = buttonExp.changedRenderProps.find(c => c.name === 'isPressed');
  assert.ok(rpChange);
  assert.ok(rpChange.changes.some(c => c.includes('selector:')));

  assert.equal(parsed.entryDiffs.find(e => e.requestedId === 's2:Badge').status, 'added');
  assert.equal(parsed.entryDiffs.find(e => e.requestedId === 's2:LegacyBox').status, 'removed');
  assert.equal(
    parsed.entryDiffs.find(e => e.requestedId === 's2:MissingWidget').status,
    'not-found'
  );

  // 3. Markdown output for catalog diff
  const mdRun = await runCli(['diff', ...common]);
  assert.equal(mdRun.code, 0);
  assert.match(mdRun.stdout, /# Documentation Diff \(workspace → latest\)/);
  assert.match(mdRun.stdout, /## Added Entries[\s\S]*s2:Badge/);
  assert.match(mdRun.stdout, /## Removed Entries[\s\S]*s2:LegacyBox/);
  assert.match(mdRun.stdout, /## Changed Entries[\s\S]*s2:Button/);

  // 4. All requested IDs missing -> exit code 3; rejects --version on diff -> exit code 2
  const notFoundRun = await runCli([
    'diff',
    's2:DoesNotExist',
    '--from',
    '1.0.0',
    '--to',
    '1.2.0',
    ...common
  ]);
  assert.equal(notFoundRun.code, 3);

  const invalidFlagRun = await runCli(['diff', '--version', '1.0.0', ...common]);
  assert.equal(invalidFlagRun.code, 2);
});

test('listDocs and CLI list enumerate catalog entries with library, kind, and limit filters', async t => {
  const tmp = makeTempDir(t, 'rsp-list-test-');
  const target = path.join(tmp, 'target');
  const snapshots = path.join(tmp, 'snapshots');
  const cacheDir = path.join(tmp, 'cache');

  createButtonFixtureTarget(target);
  writeFiles(target, {
    'packages/react-aria-components/package.json': {
      name: 'react-aria-components',
      version: '1.8.0',
      source: 'src/index.ts'
    },
    'packages/react-aria-components/src/index.ts': 'export function Button() {}\n',
    'packages/react-aria/package.json': {
      name: 'react-aria',
      version: '3.38.0',
      source: 'src/index.ts'
    },
    'packages/react-aria/src/index.ts': 'export function useButton() {}\n',
    'packages/dev/s2-docs/pages/s2/Button.mdx':
      '# Button\n\nA button allows a user to perform an action.\n',
    'packages/dev/s2-docs/pages/s2/getting-started.mdx':
      '# Getting Started\n\nLearn how to install and configure Spectrum 2.\n',
    'packages/dev/s2-docs/pages/react-aria/ComboBox.mdx':
      '# ComboBox\n\nA headless combobox component.\n',
    'packages/dev/s2-docs/pages/react-aria/useButton.mdx':
      '# useButton\n\nProvides behavior and accessibility for a button element.\n'
  });

  await buildAndIndex(snapshots, [
    {targetRoot: target, snapshotId: 'snap-list-1', libraries: ['s2', 'rac', 'react-aria']}
  ]);

  const workspace = createWorkspaceApp(
    path.join(tmp, 'app'),
    {
      '@react-spectrum/s2': '1.0.0',
      'react-aria-components': '1.8.0',
      'react-aria': '3.38.0'
    },
    {name: 'app', extraPkg: {private: true}}
  );

  // 1. Full catalog listing orders defaultLibrary first and reports counts
  const all = await listDocs({
    cwd: workspace,
    snapshotSource: snapshots,
    cacheDir,
    defaultLibrary: 's2'
  });
  assert.equal(all.truncated, false);
  assert.equal(all.entries[0].library, 's2');
  assert.equal(all.totalCount, all.entries.length);
  assert.ok(all.entries.some(e => e.id === 's2:Button'));
  assert.ok(all.entries.some(e => e.id === 's2:getting-started'));
  assert.ok(all.entries.some(e => e.id === 'rac:ComboBox'));
  assert.ok(all.entries.some(e => e.id === 'react-aria:useButton'));
  assert.ok(all.countsByLibrary.s2 >= 2);
  assert.ok(all.countsByLibrary.rac >= 1);
  assert.ok(all.countsByLibrary['react-aria'] >= 1);

  // 2. CLI list with --library, --kind (plural normalization), --limit, Markdown & JSON
  const runCli = args => runCliInProcess('s2', args, {cwd: workspace});
  const common = ['--snapshot-source', snapshots, '--cache-dir', cacheDir];

  const jsonRun = await runCli([
    'list',
    '--kind',
    'components,hooks',
    '--limit',
    '2',
    ...common,
    '--json'
  ]);
  assert.equal(jsonRun.code, 0);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.ok(parsed.totalCount >= 3);
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.entries.length, 2);
  assert.deepEqual(parsed.kindFilter, ['component', 'hook']);
  assert.ok(parsed.entries.every(e => e.kind === 'component' || e.kind === 'hook'));

  const mdRun = await runCli(['list', '--library', 's2', ...common]);
  assert.equal(mdRun.code, 0);
  assert.match(mdRun.stdout, /# Documentation Catalog/);
  assert.match(mdRun.stdout, /`s2:Button`/);
  assert.doesNotMatch(mdRun.stdout, /`rac:ComboBox`/);

  // 3. Rejects positional arguments with exit code 2
  const badPosRun = await runCli(['list', 'extra', ...common]);
  assert.equal(badPosRun.code, 2);
});

test('listVersions and CLI versions report published versions, latest, verified patches, and channels', async t => {
  const tmp = makeTempDir(t, 'rsp-versions-test-');
  const snapshots = path.join(tmp, 'snapshots');
  const cacheDir = path.join(tmp, 'cache');
  const targetV1 = createButtonFixtureTarget(path.join(tmp, 'v1'), '1.0.0');
  const targetV2 = createButtonFixtureTarget(path.join(tmp, 'v2'), '1.2.0');

  await buildAndIndex(snapshots, [
    {targetRoot: targetV1, snapshotId: 'snap-v1', sourceCommit: 'v1'},
    {targetRoot: targetV2, snapshotId: 'snap-v2', sourceCommit: 'v2'}
  ]);

  const indexPath = path.join(snapshots, 'index.json');
  const idx = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  idx.packages[PACKAGE]['1.0.0'].verifiedEquivalentPatches = ['1.0.1', '1.0.2'];
  idx.channels = {
    canary: {
      [PACKAGE]: {
        ...idx.packages[PACKAGE]['1.2.0'],
        packageVersion: '1.3.0-canary.4',
        snapshotId: 'snap-canary-4'
      }
    }
  };
  fs.writeFileSync(indexPath, JSON.stringify(idx, null, 2));

  // 1. Programmatic listVersions
  const res = await listVersions({
    snapshotSource: snapshots,
    cacheDir,
    defaultLibrary: 's2'
  });
  assert.equal(res.packages.length, 1);
  const s2Pkg = res.packages[0];
  assert.equal(s2Pkg.packageName, PACKAGE);
  assert.equal(s2Pkg.latest, '1.2.0');
  assert.deepEqual(
    s2Pkg.versions.map(v => v.version),
    ['1.2.0', '1.0.0']
  );
  assert.deepEqual(s2Pkg.versions[1].verifiedEquivalentPatches, ['1.0.2', '1.0.1']);
  assert.equal(s2Pkg.channels.length, 1);
  assert.equal(s2Pkg.channels[0].channel, 'canary');
  assert.equal(s2Pkg.channels[0].version, '1.3.0-canary.4');

  // 2. CLI versions (Markdown, JSON, --package filter, positional rejection)
  const common = ['--snapshot-source', snapshots, '--cache-dir', cacheDir];

  const mdRun = await runCliInProcess('s2', ['versions', ...common]);
  assert.equal(mdRun.code, 0);
  assert.match(mdRun.stdout, /# Published Documentation Versions/);
  assert.match(mdRun.stdout, /1\.2\.0.*\(latest\)/);
  assert.match(mdRun.stdout, /`canary` → `1\.3\.0-canary\.4`/);
  assert.match(mdRun.stdout, /`1\.0\.2`, `1\.0\.1`/);

  const jsonRun = await runCliInProcess('s2', [
    'versions',
    '--package',
    'react-aria-components',
    ...common,
    '--json'
  ]);
  assert.equal(jsonRun.code, 0);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.packageFilter, 'react-aria-components');
  assert.equal(parsed.packages.length, 0);

  const badPosRun = await runCliInProcess('s2', ['versions', 'extra', ...common]);
  assert.equal(badPosRun.code, 2);
});

test('queryApis and CLI api support batched multi-ID lookups with partial-batch resilience', async t => {
  const tmp = makeTempDir(t, 'rsp-api-batch-test-');
  const target = createButtonFixtureTarget(path.join(tmp, 'target'));
  const snapshots = path.join(tmp, 'snapshots');
  const cacheDir = path.join(tmp, 'cache');

  writeFiles(target, {
    'packages/dev/s2-docs/pages/s2/Button.mdx':
      "import docs from 'docs:@react-spectrum/s2';\n\n# Button\n\n<PropTable component={docs.exports.Button} />\n",
    'packages/dev/s2-docs/pages/s2/useButton.mdx':
      "import docs from 'docs:@react-spectrum/s2';\n\n# useButton\n\n<FunctionAPI function={docs.exports.useButton} />\n"
  });
  await buildAndIndex(snapshots, [{targetRoot: target, snapshotId: 'snap-api-batch'}]);

  const workspace = createWorkspaceApp(
    path.join(tmp, 'app'),
    {[PACKAGE]: '1.0.0'},
    {name: 'app', extraPkg: {private: true}}
  );
  const runCli = args => runCliInProcess('s2', args, {cwd: workspace});
  const common = ['--snapshot-source', snapshots, '--cache-dir', cacheDir];

  // 1. Partial-batch JSON: 2 valid IDs + 1 missing ID -> exit 0
  const batchJson = await runCli([
    'api',
    's2:Button',
    's2:useButton',
    's2:MissingWidget',
    ...common,
    '--json'
  ]);
  assert.equal(batchJson.code, 0);
  const parsed = JSON.parse(batchJson.stdout);
  assert.equal(parsed.results.length, 3);
  assert.equal(parsed.results[0].ok, true);
  assert.equal(parsed.results[0].resolvedId, 's2:Button');
  assert.equal(parsed.results[1].ok, true);
  assert.equal(parsed.results[1].resolvedId, 's2:useButton');
  assert.equal(parsed.results[2].ok, false);
  assert.equal(parsed.results[2].error.code, 'ERR_ENTRY_NOT_FOUND');

  // 2. Partial-batch Markdown separates entries with ---
  const batchMd = await runCli(['api', 's2:Button', 's2:MissingWidget', ...common]);
  assert.equal(batchMd.code, 0);
  assert.match(batchMd.stdout, /# API Reference: Button/);
  assert.match(batchMd.stdout, /\n---\n/);
  assert.match(batchMd.stdout, /# API Reference: `s2:MissingWidget` \(Not Found\)/);

  // 3. All-missing batch returns exit code 3
  const allMissing = await runCli(['api', 's2:MissingOne', 's2:MissingTwo', ...common, '--json']);
  assert.equal(allMissing.code, 3);

  // 4. Single-ID lookup preserves original ApiDocsResult shape
  const singleJson = await runCli(['api', 's2:Button', ...common, '--json']);
  assert.equal(singleJson.code, 0);
  const singleParsed = JSON.parse(singleJson.stdout);
  assert.equal(singleParsed.resolvedId, 's2:Button');
  assert.equal('results' in singleParsed, false);

  // 5. Programmatic queryApis reuses resolution across IDs
  const prog = await queryApis({
    cwd: workspace,
    snapshotSource: snapshots,
    cacheDir,
    ids: ['s2:Button', 's2:useButton']
  });
  assert.equal(prog.results.filter(r => r.ok).length, 2);
});

test('readDocs and CLI read --examples-only strip prose and API tables while preserving fenced code blocks', async t => {
  const tmp = makeTempDir(t, 'rsp-examples-only-test-');
  const target = createButtonFixtureTarget(path.join(tmp, 'target'));
  const snapshots = path.join(tmp, 'snapshots');
  const cacheDir = path.join(tmp, 'cache');

  writeFile(
    target,
    'packages/dev/s2-docs/pages/s2/Button.mdx',
    `import docs from 'docs:@react-spectrum/s2';

# Button

A fixture button.

## Usage

Prose explanation before example.

\`\`\`tsx
import {Button} from '@react-spectrum/s2';
<Button variant="accent">Save</Button>;
\`\`\`

Trailing prose paragraph.

## Accessibility

Prose-only accessibility notes without any code blocks.

## Styling

\`\`\`tsx
import {style} from '@react-spectrum/s2/style' with {type: 'macro'};
<Button styles={style({marginTop: 8})}>Styled</Button>;
\`\`\`

## API

<PropTable component={docs.exports.Button} />
`
  );
  await buildAndIndex(snapshots, [{targetRoot: target, snapshotId: 'snap-examples-only'}]);

  const workspace = createWorkspaceApp(
    path.join(tmp, 'app'),
    {[PACKAGE]: '1.0.0'},
    {name: 'app', extraPkg: {private: true}}
  );
  const runCli = args => runCliInProcess('s2', args, {cwd: workspace});
  const common = ['--snapshot-source', snapshots, '--cache-dir', cacheDir];

  const mdRun = await runCli(['read', 's2:Button', '--examples-only', ...common]);
  assert.equal(mdRun.code, 0);
  assert.match(mdRun.stdout, /<Button variant="accent">Save<\/Button>/);
  assert.match(mdRun.stdout, /marginTop: 8/);
  assert.doesNotMatch(mdRun.stdout, /Prose explanation before example/);
  assert.doesNotMatch(mdRun.stdout, /Trailing prose paragraph/);
  assert.doesNotMatch(mdRun.stdout, /Prose-only accessibility notes/);
  assert.doesNotMatch(mdRun.stdout, /\| Prop \| Type \|/);

  const jsonRun = await runCli(['read', 's2:Button', '--examples-only', ...common, '--json']);
  assert.equal(jsonRun.code, 0);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.results[0].ok, true);
  assert.deepEqual(
    parsed.results[0].entry.sections.map(s => s.heading),
    ['Usage', 'Styling']
  );
  assert.equal(parsed.results[0].entry.exports.length, 0);

  // Rejects combining --examples-only with --list-sections
  const badCombo = await runCli([
    'read',
    's2:Button',
    '--examples-only',
    '--list-sections',
    ...common
  ]);
  assert.equal(badCombo.code, 2);
});

test('CLI --refresh bypasses index TTL cache, sends If-None-Match, and rejects --offline', async t => {
  const tmp = makeTempDir(t, 'rsp-refresh-test-');
  const snapshots = path.join(tmp, 'snapshots');
  const cacheDir = path.join(tmp, 'cache');
  const targetV1 = createButtonFixtureTarget(path.join(tmp, 'v1'), '1.0.0');
  await buildAndIndex(snapshots, [{targetRoot: targetV1, snapshotId: 'snap-r1'}]);

  let indexPayload = fs.readFileSync(path.join(snapshots, 'index.json'), 'utf8');
  let currentEtag = '"etag-v1"';
  let indexRequests = 0;
  const seenIfNoneMatch = [];

  const server = createServer((req, res) => {
    if (req.url === '/index.json') {
      indexRequests++;
      seenIfNoneMatch.push(req.headers['if-none-match'] || null);
      if (req.headers['if-none-match'] === currentEtag) {
        res.writeHead(304, {ETag: currentEtag});
        res.end();
        return;
      }
      res.writeHead(200, {'Content-Type': 'application/json', ETag: currentEtag});
      res.end(indexPayload);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));

  const {port} = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const common = ['--snapshot-source', baseUrl, '--cache-dir', cacheDir];

  // 1. Initial call fetches index.json
  const first = await runCliInProcess('s2', ['versions', ...common, '--json']);
  assert.equal(first.code, 0);
  assert.equal(indexRequests, 1);

  // 2. Second call within TTL uses cache (no network request)
  const cached = await runCliInProcess('s2', ['versions', ...common, '--json']);
  assert.equal(cached.code, 0);
  assert.equal(indexRequests, 1);

  // 3. Server updates index; --refresh bypasses TTL, sends If-None-Match, and sees new version
  const updatedIdx = JSON.parse(indexPayload);
  updatedIdx.latest[PACKAGE] = '1.1.0';
  updatedIdx.packages[PACKAGE]['1.1.0'] = {
    ...updatedIdx.packages[PACKAGE]['1.0.0'],
    packageVersion: '1.1.0',
    snapshotId: 'snap-r2'
  };
  indexPayload = JSON.stringify(updatedIdx);
  currentEtag = '"etag-v2"';

  const refreshed = await runCliInProcess('s2', ['versions', '--refresh', ...common, '--json']);
  assert.equal(refreshed.code, 0);
  assert.equal(indexRequests, 2);
  assert.equal(seenIfNoneMatch[1], '"etag-v1"');
  assert.equal(JSON.parse(refreshed.stdout).packages[0].latest, '1.1.0');

  // 4. Rejects --refresh combined with --offline
  const conflict = await runCliInProcess('s2', ['versions', '--refresh', '--offline', ...common]);
  assert.equal(conflict.code, 2);
});

test('CLI per-subcommand --help and help <command> render targeted help and reject unknown commands', async () => {
  const topHelp = await runCliInProcess('s2', ['--help']);
  assert.equal(topHelp.code, 0);
  assert.match(topHelp.stdout, /spectrum <command> --help/);

  const readHelp = await runCliInProcess('s2', ['read', '--help']);
  assert.equal(readHelp.code, 0);
  assert.match(readHelp.stdout, /^spectrum read — /);
  assert.match(readHelp.stdout, /--examples-only/);
  assert.match(readHelp.stdout, /--max-tokens/);
  assert.match(readHelp.stdout, /Examples:/);
  assert.doesNotMatch(readHelp.stdout, /--from <spec>/);

  const diffHelpLong = await runCliInProcess('rac', ['help', 'diff']);
  const diffHelpShort = await runCliInProcess('rac', ['diff', '-h']);
  assert.equal(diffHelpLong.code, 0);
  assert.equal(diffHelpLong.stdout, diffHelpShort.stdout);
  assert.match(diffHelpLong.stdout, /^react-aria diff — /);
  assert.match(diffHelpLong.stdout, /--from <spec>/);
  assert.match(diffHelpLong.stdout, /react-aria diff rac:Button/);

  const unknownFlag = await runCliInProcess('s2', ['nonexistent', '--help']);
  assert.equal(unknownFlag.code, 2);
  assert.match(unknownFlag.stderr, /Unknown command 'nonexistent'/);

  const unknownHelp = await runCliInProcess('s2', ['help', 'nonexistent']);
  assert.equal(unknownHelp.code, 2);
  assert.match(unknownHelp.stderr, /Unknown command 'nonexistent'/);

  for (const args of [
    ['tokens', '--help'],
    ['icons', '-h'],
    ['help', 'tokens'],
    ['help', 'icons']
  ]) {
    const res = await runCliInProcess('rac', args);
    assert.equal(res.code, 2, `Expected exit 2 for react-aria ${args.join(' ')}`);
    assert.match(res.stderr, /Unknown command '(tokens|icons)'/);
  }
});

test('diffDocs catalog mode filters docs/import-only churn by default and exposes it with includeDocs', async t => {
  const tmp = makeTempDir(t, 'rsp-diff-docs-only-');
  const v1Target = createButtonFixtureTarget(path.join(tmp, 'v1'), '1.0.0');
  const v2Target = createButtonFixtureTarget(path.join(tmp, 'v2'), '1.1.0');
  const snapshots = path.join(tmp, 'snapshots');
  const cacheDir = path.join(tmp, 'cache');

  // Only add an extra prose section in v2 (no API changes at all)
  writeFile(
    v2Target,
    'packages/dev/s2-docs/pages/s2/Button.mdx',
    `${PAGE}\n## Notes\n\nExtra prose section only.\n`
  );

  await buildAndIndex(snapshots, [
    {targetRoot: v1Target, snapshotId: 'snap-docs-v1', sourceCommit: 'v1'},
    {targetRoot: v2Target, snapshotId: 'snap-docs-v2', sourceCommit: 'v2'}
  ]);

  const workspace = createWorkspaceApp(
    path.join(tmp, 'app'),
    {[PACKAGE]: '1.0.0'},
    {name: 'app', extraPkg: {private: true}}
  );

  const apiOnly = await diffDocs({
    cwd: workspace,
    from: '1.0.0',
    to: '1.1.0',
    snapshotSource: snapshots,
    cacheDir,
    defaultLibrary: 's2'
  });
  assert.equal(apiOnly.catalogDiff?.changedEntries.length, 0);
  assert.equal(apiOnly.catalogDiff?.docsOnlyChangedCount, 1);
  assert.match(formatDiffMarkdown(apiOnly), /--include-docs/);

  const withDocs = await diffDocs({
    cwd: workspace,
    from: '1.0.0',
    to: '1.1.0',
    includeDocs: true,
    snapshotSource: snapshots,
    cacheDir,
    defaultLibrary: 's2'
  });
  assert.equal(withDocs.catalogDiff?.changedEntries.length, 1);
  assert.equal(withDocs.catalogDiff?.changedEntries[0].id, 's2:Button');
  assert.equal(withDocs.catalogDiff?.docsOnlyChangedCount, 0);
});
