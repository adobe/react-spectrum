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
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const {generateSnapshotFromTarget, updateSnapshotsIndex} = await import(
  new URL('../../s2-docs/scripts/lib/snapshotExtractor.mjs', import.meta.url).href
);
const {createLocalBucketStorage, publishStagedSnapshots} = await import(
  new URL('../../s2-docs/scripts/publishSnapshots.mjs', import.meta.url).href
);
const {
  diffDocs,
  formatDiffMarkdown,
  listDocs,
  listVersions,
  loadSnapshotIndex,
  prefetchDocs,
  queryApi,
  queryApis,
  queryIcons,
  readDocs,
  resolveWorkspace,
  runAgentDocsCli,
  searchDocs
} = await import(new URL('../../cli/s2/dist/agent-docs-core/src/index.js', import.meta.url).href);
const {extractGitRefSnapshot} = await import(
  new URL('../../s2-docs/scripts/generateDocSnapshots.mjs', import.meta.url).href
);
const {runBackfill} = await import(
  new URL('../../s2-docs/scripts/backfillSnapshots.mjs', import.meta.url).href
);

const PACKAGE = '@react-spectrum/s2';
const PACKAGE_DIR = 'packages/@react-spectrum/s2';
const SOURCE = `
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
const PAGE = `# Button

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

function write(root, file, content) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.writeFileSync(target, content);
}

function createTarget(root, version = '1.0.0') {
  write(root, 'package.json', JSON.stringify({name: 'agent-docs-fixture', private: true}));
  write(
    root,
    `${PACKAGE_DIR}/package.json`,
    JSON.stringify({
      name: PACKAGE,
      version,
      source: 'src/index.ts'
    })
  );
  write(root, `${PACKAGE_DIR}/src/index.ts`, SOURCE);
  write(root, 'packages/dev/s2-docs/pages/s2/Button.mdx', PAGE);
  write(root, 'packages/dev/s2-docs/pages/s2/useButton.mdx', '# useButton\n\nUse a button hook.\n');
}

async function generate(targetRoot, outRoot, snapshotId, docRevision = 1) {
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

test('renders extracted APIs and applies the same member and section filters to Markdown and JSON', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-api-ir-'));
  try {
    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    createTarget(target);
    write(
      target,
      'packages/dev/s2-docs/pages/s2/useButton.mdx',
      '# useButton\n\n## Options\n\n### Examples\n\nOption example.\n\n## Return value\n\n### Examples\n\nReturn example.\n'
    );
    await generate(target, snapshots, 'api');
    const opts = {
      cwd: target,
      snapshotSource: snapshots,
      cacheDir: path.join(tmp, 'cache'),
      versionOverride: '1.0.0'
    };
    const component = await queryApi({...opts, id: 's2:Button'});
    assert.match(component.markdown, /Button<T extends object = \{id: string\}>.*\(component\)/);
    assert.match(component.markdown, /Pass either `value`/);
    assert.match(component.markdown, /\| `size` .*'M'/);
    assert.match(component.markdown, /\[data-pressed\]/);
    assert.doesNotMatch(component.markdown, /\(undefined\)|\[object Object\]/);

    const hook = await queryApi({...opts, id: 's2:useButton'});
    assert.equal(hook.exports[0].callSignatures.length, 2);
    for (const signature of hook.exports[0].callSignatures) {
      assert.ok(hook.markdown.includes(signature.signature));
    }

    const focused = await queryApi({...opts, id: 's2:Button', propFilter: 'size'});
    assert.deepEqual(
      focused.exports[0].props.map(prop => prop.name),
      ['size']
    );
    assert.equal(focused.exports[0].events.length, 0);
    const events = await queryApi({...opts, id: 's2:Button', eventsOnly: true});
    assert.equal(events.exports[0].props.length, 0);
    assert.equal(events.exports[0].renderProps.length, 0);
    assert.deepEqual(
      events.exports[0].events.map(event => event.name),
      ['onChange']
    );
    const renderProps = await queryApi({...opts, id: 's2:Button', renderPropsOnly: true});
    assert.equal(renderProps.exports[0].props.length, 0);
    assert.equal(renderProps.exports[0].events.length, 0);
    assert.match(renderProps.markdown, /\[data-pressed\]/);

    const usage = await readDocs({...opts, ids: ['s2:Button'], sections: ['usage']});
    assert.ok(usage.results[0].entry.sections.every(section => section.category === 'usage'));
    assert.equal(usage.results[0].entry.exports.length, 0);
    assert.ok(!JSON.stringify(usage).includes('Styling-only content'));

    const hookReadOptions = {...opts, ids: ['s2:useButton']};
    const ambiguous = await readDocs({...hookReadOptions, sectionHeadings: ['Examples']});
    assert.equal(ambiguous.results[0].error.code, 'ERR_AMBIGUOUS_SECTION');
    const choices = ambiguous.results[0].error.suggestions;
    assert.deepEqual(choices, ['examples#1', 'examples#2']);
    const selected = await readDocs({...hookReadOptions, sectionHeadings: [choices[1]]});
    assert.equal(selected.results[0].entry.sections[0].id, choices[1]);
    assert.match(selected.results[0].markdown, /Return example/);
    assert.doesNotMatch(selected.results[0].markdown, /Option example/);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('rebuilds publish idempotently and old pins and resolutions retain their original content', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-snapshot-pins-'));
  let server;
  try {
    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    createTarget(target);
    const first = await generate(target, snapshots, 'revision-1');
    const storage = createLocalBucketStorage(path.join(tmp, 'bucket'));
    await publishStagedSnapshots({stagedDir: snapshots, storage});
    const manifestPath = path.join(snapshots, 'by-id/revision-1/manifest.json');
    const originalManifest = fs.readFileSync(manifestPath);
    await new Promise(resolve => setTimeout(resolve, 10));
    const rebuilt = await generate(target, snapshots, 'revision-1');
    assert.deepEqual(rebuilt.manifest.files, first.manifest.files);
    assert.deepEqual(fs.readFileSync(manifestPath), originalManifest);
    await publishStagedSnapshots({stagedDir: snapshots, storage});

    const opts = {
      cwd: target,
      snapshotSource: snapshots,
      cacheDir: path.join(tmp, 'cache'),
      versionOverride: '1.0.0'
    };
    const resolution = await resolveWorkspace(opts);
    server = createServer((request, response) => {
      const file = path.join(snapshots, new URL(request.url, 'http://localhost').pathname);
      if (!fs.existsSync(file)) {
        response.writeHead(404).end();
        return;
      }
      response.end(fs.readFileSync(file));
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const remoteOpts = {
      ...opts,
      snapshotSource: `http://127.0.0.1:${server.address().port}`,
      cacheDir: path.join(tmp, 'remote-cache')
    };
    const remoteResolution = await resolveWorkspace(remoteOpts);
    await prefetchDocs({...remoteOpts, resolution: remoteResolution});
    write(
      target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      PAGE.replace('Revision one.', 'Revision two.')
    );
    await generate(target, snapshots, 'revision-2', 2);
    const latest = await readDocs({...opts, ids: ['s2:Button']});
    assert.match(latest.results[0].markdown, /Revision two/);
    await loadSnapshotIndex({...remoteOpts, forceRefreshIndex: true});
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    for (const selection of [{resolution: remoteResolution}, {snapshotOverride: 'revision-1'}]) {
      const offline = await readDocs({
        ...remoteOpts,
        ...selection,
        ids: ['s2:Button'],
        offline: true
      });
      assert.match(offline.results[0].markdown, /Revision one/);
      assert.equal(offline.results[0].provenance.snapshotId, 'revision-1');
    }

    for (const selection of [
      {resolution},
      {snapshotOverride: 'revision-1', versionOverride: undefined}
    ]) {
      const read = await readDocs({...opts, ...selection, ids: ['s2:Button']});
      assert.equal(read.results[0].provenance.snapshotId, 'revision-1');
      assert.match(read.results[0].markdown, /Revision one/);
      assert.doesNotMatch(read.results[0].markdown, /Revision two/);
      const search = await searchDocs({...opts, ...selection, query: 'Button'});
      assert.ok(search.results.every(hit => hit.provenance.snapshotId === 'revision-1'));
      const prefetch = await prefetchDocs({...opts, ...selection});
      assert.equal(prefetch.prefetchedSlices[0].snapshotId, 'revision-1');
      const offline = await readDocs({...opts, ...selection, ids: ['s2:Button'], offline: true});
      assert.match(offline.results[0].markdown, /Revision one/);
    }
    const tampered = structuredClone(resolution);
    tampered.packages[PACKAGE].sliceSha256 = 'f'.repeat(64);
    await assert.rejects(() => readDocs({...opts, resolution: tampered, ids: ['s2:Button']}), {
      code: 'ERR_CACHE_INTEGRITY'
    });
    await assert.rejects(
      () => readDocs({...opts, snapshotOverride: 'missing', ids: ['s2:Button']}),
      {code: 'ERR_SNAPSHOT_NOT_FOUND'}
    );
    fs.appendFileSync(manifestPath, '\n');
    await assert.rejects(
      () =>
        readDocs({
          ...opts,
          snapshotOverride: 'revision-1',
          cacheDir: path.join(tmp, 'cold-cache'),
          ids: ['s2:Button']
        }),
      {code: 'ERR_CACHE_INTEGRITY'}
    );
  } finally {
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('backfills equivalent patches and dedicated API or documentation changes from release tags', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-backfill-'));
  try {
    const repoRoot = path.join(tmp, 'repo');
    createTarget(repoRoot);
    const git = (...args) =>
      execFileSync(
        'git',
        ['-c', 'user.name=Agent Docs Test', '-c', 'user.email=agent-docs@example.invalid', ...args],
        {cwd: repoRoot, stdio: 'pipe'}
      );
    git('init', '--quiet');
    const changedDocPage = PAGE.replace('Revision one.', 'Changed documentation.');
    for (const [version, source, page] of [
      ['1.0.0', SOURCE, PAGE],
      ['1.0.1', SOURCE, PAGE],
      ['1.0.2', SOURCE.replace("'S' | 'M'", "'S' | 'M' | 'L'"), PAGE],
      ['1.0.3', SOURCE, changedDocPage],
      ['1.0.4', SOURCE, changedDocPage]
    ]) {
      write(
        repoRoot,
        `${PACKAGE_DIR}/package.json`,
        JSON.stringify({name: PACKAGE, version, source: 'src/index.ts'})
      );
      write(repoRoot, `${PACKAGE_DIR}/src/index.ts`, source);
      write(repoRoot, 'packages/dev/s2-docs/pages/s2/Button.mdx', page);
      git('add', '.');
      git('commit', '--quiet', '-m', version);
      git('tag', `${PACKAGE}@${version}`);
    }
    const outRoot = path.join(tmp, 'snapshots');
    const result = await runBackfill({repoRoot, outRoot});
    assert.deepEqual(result.verifiedPatches, [
      {tag: `${PACKAGE}@1.0.1`, equivalentTo: '1.0.0'},
      {tag: `${PACKAGE}@1.0.4`, equivalentTo: '1.0.3'}
    ]);
    assert.deepEqual(
      result.dedicatedPatchSnapshots.map(snapshot => snapshot.tag),
      [`${PACKAGE}@1.0.2`, `${PACKAGE}@1.0.3`]
    );
    const index = JSON.parse(fs.readFileSync(path.join(outRoot, 'index.json'), 'utf8'));
    for (const snapshot of [...result.extractedSnapshots, ...result.dedicatedPatchSnapshots]) {
      assert.ok(index.snapshots[snapshot.snapshotId]);
    }
    assert.deepEqual(index.packages[PACKAGE]['1.0.0'].verifiedEquivalentPatches, ['1.0.1']);
    assert.deepEqual(index.packages[PACKAGE]['1.0.3'].verifiedEquivalentPatches, ['1.0.4']);
    const firstHead = await extractGitRefSnapshot({
      gitRef: 'HEAD',
      repoRoot,
      outRoot,
      libraries: ['s2']
    });
    const secondHead = await extractGitRefSnapshot({
      gitRef: 'HEAD',
      repoRoot,
      outRoot,
      libraries: ['s2']
    });
    assert.deepEqual(firstHead.manifest, secondHead.manifest);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('preserves current MDX API references and VisualExample starter implementations', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-mdx-components-'));
  try {
    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    createTarget(target);
    write(
      target,
      'packages/react-stately/package.json',
      JSON.stringify({
        name: 'react-stately',
        version: '1.0.0',
        source: 'src/index.ts'
      })
    );
    write(
      target,
      'packages/react-stately/src/index.ts',
      `
export interface ListState { selectedKey: string; }
export function useListState(): ListState { return {selectedKey: ''}; }
`
    );
    write(
      target,
      'starters/docs/src/Button.tsx',
      "import './Button.css';\nexport const starterButton = 'vanilla implementation';"
    );
    write(
      target,
      'starters/docs/src/Helper.tsx',
      "export const helper = 'supporting implementation';"
    );
    write(
      target,
      'starters/tailwind/src/Button.tsx',
      "export const alternative = 'tailwind implementation';"
    );
    write(
      target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      `
import docs from 'docs:@react-spectrum/s2';
import state from 'docs:react-stately';

# Button

<ExampleSwitcher examples={['Vanilla CSS', 'Tailwind']}>
  <VisualExample files={["starters/docs/src/Button.tsx", "starters/docs/src/Button.css", "starters/docs/src/Helper.tsx"]} />
  <VisualExample files={["starters/tailwind/src/Button.tsx"]} />
</ExampleSwitcher>

## API

<FunctionAPI function={docs.exports.useButton} />
<FunctionAPIGroup functions={[
  {function: state.exports.useListState, links: state.links},
  {function: docs.exports.useButton, links: docs.links}
]} />
<InterfaceType {...state.exports.ListState} links={state.links} />
`
    );
    await generate(target, snapshots, 'mdx');
    const opts = {
      cwd: target,
      snapshotSource: snapshots,
      cacheDir: path.join(tmp, 'cache'),
      versionOverride: '1.0.0'
    };
    const api = await queryApi({...opts, id: 's2:Button'});
    assert.deepEqual(api.exports.map(exp => exp.name).sort(), [
      'Button',
      'ListState',
      'useButton',
      'useListState'
    ]);
    const state = await queryApi({...opts, id: 's2:Button', exportName: 'ListState'});
    assert.deepEqual(
      state.exports[0].props.map(prop => prop.name),
      ['selectedKey']
    );
    const read = await readDocs({...opts, ids: ['s2:Button']});
    assert.match(read.results[0].markdown, /vanilla implementation/);
    assert.match(read.results[0].markdown, /supporting implementation/);
    assert.doesNotMatch(
      read.results[0].markdown,
      /tailwind implementation|import '\.\/Button\.css'/
    );
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('captures S2 style macro imports, isolates historical S2 assets from repoRoot, and detects asset-only patch changes', async () => {
  const {verifyAndRecordEquivalentPatch} = await import(
    new URL('../../s2-docs/scripts/generateDocSnapshots.mjs', import.meta.url).href
  );
  const racSdk = await import(
    new URL('../../cli/react-aria/dist/cli/react-aria/src/sdk.js', import.meta.url).href
  );
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-assets-macro-'));
  try {
    // 1. Style macro `with {type: 'macro'}` import is captured and preserved, and repoRoot assets are NOT leaked into targetRoot
    const repoWithHeadAssets = path.join(tmp, 'head-repo');
    write(
      repoWithHeadAssets,
      'packages/dev/s2-docs/src/iconAliases.js',
      "export const iconAliases = {leaked: ['Button']};\n"
    );
    write(
      repoWithHeadAssets,
      'packages/dev/s2-docs/src/styleProperties.ts',
      "export const colorProperties = {leakedColor: ['red']};\nexport const spacingTypeValues = {4: '4px'};\n"
    );

    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    createTarget(target);
    write(
      target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      `# Button

\`\`\`tsx
import {Button} from '@react-spectrum/s2';
import {style} from '@react-spectrum/s2/style' with {type: 'macro'};

<Button styles={style({margin: 8})} />;
\`\`\`
`
    );
    const snap = await generateSnapshotFromTarget({
      targetRoot: target,
      repoRoot: repoWithHeadAssets,
      outRoot: snapshots,
      snapshotId: 'macro-snap',
      sourceCommit: 'test',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    updateSnapshotsIndex(snapshots, [snap], {markAsLatest: true});
    assert.equal(
      fs.existsSync(path.join(snapshots, 'by-id/macro-snap/entries')),
      false,
      'Snapshot must not emit redundant loose entries/ directory'
    );
    const manifest = JSON.parse(
      fs.readFileSync(path.join(snapshots, 'by-id/macro-snap/manifest.json'), 'utf8')
    );
    assert.ok(
      !Object.keys(manifest.files).some(rel => rel.startsWith('entries/') || rel.endsWith('.md')),
      'Manifest must not reference loose entries/ or .md artifacts'
    );
    const entry = snap.entries.find(e => e.id === 's2:Button');
    assert.ok(
      entry?.imports.includes(
        "import {style} from '@react-spectrum/s2/style' with {type: 'macro'};"
      )
    );
    const assets = JSON.parse(
      fs.readFileSync(path.join(snapshots, 'by-id/macro-snap/s2-assets.json'), 'utf8')
    );
    assert.deepEqual(assets.iconAliases, {});
    assert.deepEqual(assets.styleMacro.categories, {});

    // 2. verifyAndRecordEquivalentPatch detects S2 asset-only patch changes (e.g. new icon)
    const gitRepo = path.join(tmp, 'git-repo');
    createTarget(gitRepo, '1.0.0');
    write(gitRepo, `${PACKAGE_DIR}/s2wf-icons/S2_Icon_Edit_20_N.svg`, '<svg />');
    const git = (...args) =>
      execFileSync(
        'git',
        [
          '-c',
          'user.name=Test',
          '-c',
          'user.email=test@example.com',
          '-c',
          'commit.gpgsign=false',
          ...args
        ],
        {cwd: gitRepo, stdio: 'pipe'}
      );
    git('init');
    git('add', '.');
    git('commit', '-m', '1.0.0');
    git('tag', `${PACKAGE}@1.0.0`);

    write(
      gitRepo,
      `${PACKAGE_DIR}/package.json`,
      JSON.stringify({name: PACKAGE, version: '1.0.1', source: 'src/index.ts'})
    );
    write(gitRepo, `${PACKAGE_DIR}/s2wf-icons/S2_Icon_Sparkles_20_N.svg`, '<svg />');
    git('add', '.');
    git('commit', '-m', '1.0.1 new icon');
    git('tag', `${PACKAGE}@1.0.1`);

    const outRoot = path.join(tmp, 'git-snaps');
    const baseSnap = await extractGitRefSnapshot({
      gitRef: `${PACKAGE}@1.0.0`,
      repoRoot: gitRepo,
      outRoot,
      libraries: ['s2']
    });
    updateSnapshotsIndex(outRoot, [baseSnap], {markAsLatest: true});
    const check = await verifyAndRecordEquivalentPatch({
      outRoot,
      packageName: PACKAGE,
      baseVersion: '1.0.0',
      patchVersion: '1.0.1',
      baseRef: `${PACKAGE}@1.0.0`,
      patchRef: `${PACKAGE}@1.0.1`,
      repoRoot: gitRepo,
      baseExtraction: baseSnap,
      libraries: ['s2'],
      commitPatchOnDiff: true
    });
    assert.equal(check.equivalent, false);
    assert.ok(check.dedicatedSnapshotId);
    const updatedIdx = JSON.parse(fs.readFileSync(path.join(outRoot, 'index.json'), 'utf8'));
    assert.equal(updatedIdx.packages[PACKAGE]['1.0.1']?.snapshotId, check.dedicatedSnapshotId);

    // 3. @react-aria/cli programmatic SDK defaults to `rac` library ranking
    const racRes = await racSdk.searchDocs({
      query: 'Button',
      cwd: target,
      snapshotSource: process.env.RSP_AGENT_DOCS_TEST_SNAPSHOT_SOURCE,
      cacheDir: path.join(tmp, 'rac-sdk-cache'),
      versionOverride: 'latest'
    });
    assert.equal(racRes.results[0].library, 'rac');
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('extracts class constructors/properties/methods, gates @deprecated members behind includeDeprecated, and sub-chunks oversized sections under maxTokens', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-class-deprecated-subchunk-'));
  try {
    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    createTarget(target);
    write(
      target,
      'packages/@react-spectrum/s2/src/Button.tsx',
      `export interface ButtonProps {
  /** Active label prop. */
  label: string;
  /**
   * Legacy quiet appearance.
   * @deprecated Use isQuiet instead.
   */
  quiet?: boolean;
  /**
   * Press handler.
   */
  onPress?: () => void;
  /**
   * Legacy click handler.
   * @deprecated Use onPress instead.
   */
  onOldClick?: () => void;
  /** @private */
  internalSecret?: string;
${Array.from({length: 18}, (_, i) => `  /** Extra option ${i + 1} for testing large API tables. */\n  extraOption${i + 1}?: string;`).join('\n')}
}
export function Button(props: ButtonProps) {
  return props;
}

/** Represents a custom widget value. */
export class WidgetValue {
  /** Current count value. */
  readonly count: number;
  private secretState: string;
  #hashState = 0;

  /** Creates a widget value from a count. */
  constructor(count: number);
  constructor(count: number, label: string);
  constructor(...args: any[]) {
    this.count = args[0] || 0;
    this.secretState = String(args[1] || '');
    void this.secretState;
    void this.#hashState;
  }

  /** Whether the count is positive. */
  get isPositive(): boolean {
    return this.count > 0;
  }

  /** Adds a delta to the count. */
  add(delta: number): WidgetValue {
    return new WidgetValue(this.count + delta);
  }

  /**
   * Legacy reset helper.
   * @deprecated Create a new WidgetValue(0) instead.
   */
  reset(): WidgetValue {
    return new WidgetValue(0);
  }

  private hiddenHelper(): void {}
}
`
    );
    write(
      target,
      'packages/@react-spectrum/s2/src/index.ts',
      "export {Button, WidgetValue} from './Button';\n"
    );
    const longProseLines = [
      'Here is an oversized guide section with a multi-line code example:',
      '',
      '```tsx',
      ...Array.from(
        {length: 28},
        (_, i) =>
          `const line${i + 1} = 'Oversized example statement number ${i + 1} with plenty of descriptive text';`
      ),
      '```',
      '',
      'Final closing note after the code fence.'
    ].join('\n');
    write(
      target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      `# Button

## Oversized Guide

${longProseLines}

## API

<PropTable component={docs.exports.Button} />
<InterfaceType {...docs.exports.WidgetValue} />
`
    );
    await generate(target, snapshots, 'features');
    const opts = {
      cwd: target,
      snapshotSource: snapshots,
      cacheDir: path.join(tmp, 'cache'),
      versionOverride: '1.0.0'
    };

    // 1. Class member extraction: constructors, public properties/getters/methods extracted; private/# excluded
    const classApiDefault = await queryApi({...opts, id: 's2:Button', exportName: 'WidgetValue'});
    const widgetExport = classApiDefault.exports[0];
    assert.equal(widgetExport.exportKind, 'class');
    assert.ok(
      widgetExport.callSignatures.some(s =>
        s.signature.includes('new WidgetValue(count: number): WidgetValue')
      )
    );
    assert.ok(
      widgetExport.callSignatures.some(s =>
        s.signature.includes('new WidgetValue(count: number, label: string): WidgetValue')
      )
    );
    const defaultMemberNames = widgetExport.props.map(p => p.name);
    assert.ok(defaultMemberNames.includes('count'));
    assert.ok(defaultMemberNames.includes('isPositive'));
    assert.ok(defaultMemberNames.includes('add'));
    assert.equal(defaultMemberNames.includes('secretState'), false);
    assert.equal(defaultMemberNames.includes('#hashState'), false);
    assert.equal(defaultMemberNames.includes('hiddenHelper'), false);
    assert.equal(
      defaultMemberNames.includes('reset'),
      false,
      'Deprecated class method hidden by default'
    );
    assert.match(classApiDefault.markdown, /### Properties & Methods/);

    // 2. Deprecated props/events/methods: hidden by default, surfaced with includeDeprecated: true
    const buttonApiDefault = await queryApi({...opts, id: 's2:Button', exportName: 'Button'});
    assert.equal(
      buttonApiDefault.exports[0].props.some(p => p.name === 'quiet'),
      false
    );
    assert.equal(
      buttonApiDefault.exports[0].events.some(e => e.name === 'onOldClick'),
      false
    );
    assert.equal(
      buttonApiDefault.exports[0].props.some(p => p.name === 'internalSecret'),
      false
    );

    // Searching a hidden deprecated prop hints --include-deprecated
    await assert.rejects(
      () => queryApi({...opts, id: 's2:Button', exportName: 'Button', propFilter: 'quiet'}),
      err => {
        assert.equal(err.code, 'ERR_PROP_NOT_FOUND');
        assert.match(err.message, /--include-deprecated/);
        return true;
      }
    );

    // Filtering to eventsOnly must NOT hint --include-deprecated for a deprecated non-event prop
    await assert.rejects(
      () =>
        queryApi({
          ...opts,
          id: 's2:Button',
          exportName: 'Button',
          eventsOnly: true,
          propFilter: 'quiet'
        }),
      err => {
        assert.equal(err.code, 'ERR_PROP_NOT_FOUND');
        assert.doesNotMatch(err.message, /--include-deprecated/);
        return true;
      }
    );

    const buttonApiWithDep = await queryApi({
      ...opts,
      id: 's2:Button',
      exportName: 'Button',
      includeDeprecated: true
    });
    const quietProp = buttonApiWithDep.exports[0].props.find(p => p.name === 'quiet');
    assert.equal(quietProp?.deprecated, true);
    assert.match(quietProp?.deprecationMessage || '', /Use isQuiet instead/);
    assert.match(buttonApiWithDep.markdown, /\*\(deprecated: Use isQuiet instead\.\)\*/);
    assert.ok(
      buttonApiWithDep.exports[0].events.some(e => e.name === 'onOldClick' && e.deprecated)
    );

    // 3. Oversized single prose section sub-chunks gracefully under maxTokens and resumes cleanly via cursor
    const prosePages = [];
    let cursor;
    for (let guard = 0; guard < 12; guard++) {
      const page = await readDocs({
        ...opts,
        ids: ['s2:Button'],
        sectionHeadings: ['Oversized Guide'],
        maxTokens: 280,
        cursor,
        output: {format: 'markdown'}
      });
      const item = page.results[0];
      assert.ok(item.ok);
      prosePages.push(item);
      if (!item.truncated) {
        break;
      }
      assert.ok(item.nextCursor);
      cursor = item.nextCursor;
    }
    assert.ok(prosePages.length >= 2, 'Oversized prose section must split into multiple sub-pages');
    assert.equal(prosePages.at(-1).truncated, false);
    const combinedProse = prosePages.map(p => p.markdown).join('\n');
    assert.match(combinedProse, /const line1 =/);
    assert.match(combinedProse, /const line28 =/);
    assert.match(combinedProse, /Final closing note after the code fence/);
    for (const p of prosePages) {
      const fenceCount = (p.markdown.match(/^```/gm) || []).length;
      assert.equal(
        fenceCount % 2,
        0,
        'Sub-chunked markdown page must keep fenced code blocks balanced'
      );
    }

    // 4. Oversized single API export sub-chunks its props table gracefully under maxTokens
    const apiPages = [];
    cursor = undefined;
    for (let guard = 0; guard < 12; guard++) {
      const page = await readDocs({
        ...opts,
        ids: ['s2:Button'],
        sections: ['api'],
        sectionHeadings: ['Button'],
        maxTokens: 280,
        cursor,
        output: {format: 'markdown'}
      });
      const item = page.results[0];
      assert.ok(item.ok);
      apiPages.push(item);
      if (!item.truncated) {
        break;
      }
      assert.ok(item.nextCursor);
      cursor = item.nextCursor;
    }
    assert.ok(apiPages.length >= 2, 'Oversized API export must split into multiple sub-pages');
    assert.equal(apiPages.at(-1).truncated, false);
    const seenExtraOptions = apiPages.flatMap(p =>
      p.entry.exports.flatMap(e => e.props.map(prop => prop.name))
    );
    assert.ok(seenExtraOptions.includes('extraOption1'));
    assert.ok(seenExtraOptions.includes('extraOption18'));
    assert.equal(
      seenExtraOptions.length,
      new Set(seenExtraOptions).size,
      'Resumed API sub-pages must not duplicate props'
    );
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('keeps S2 illustration variants unique with valid JS import identifiers, populates typeText for type aliases, and routes non-hook react-aria pages properly', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-illustrations-type-aria-'));
  try {
    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    createTarget(target);

    // 1. S2 illustrations: distinct variants for Cloud + numeric-starting 3D
    write(
      target,
      `${PACKAGE_DIR}/spectrum-illustrations/linear/Cloud.tsx`,
      'export default function Cloud() { return null; }\n'
    );
    write(
      target,
      `${PACKAGE_DIR}/spectrum-illustrations/gradient/generic1/Cloud.tsx`,
      'export default function Cloud() { return null; }\n'
    );
    write(
      target,
      `${PACKAGE_DIR}/spectrum-illustrations/gradient/generic2/Cloud.tsx`,
      'export default function Cloud() { return null; }\n'
    );
    write(
      target,
      `${PACKAGE_DIR}/spectrum-illustrations/linear/3D.tsx`,
      'export default function ThreeD() { return null; }\n'
    );

    // 2. Type alias export for typeText verification
    write(
      target,
      `${PACKAGE_DIR}/src/index.ts`,
      `${SOURCE}\n/** Allowed selection modes. */\nexport type SelectionMode = 'none' | 'single' | 'multiple';\n`
    );
    write(
      target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      `import docs from 'docs:@react-spectrum/s2';\n\n# Button\n\n<InterfaceType {...docs.exports.SelectionMode} />\n`
    );

    // 3. Non-hook react-aria pages vs RAC testing guide
    write(
      target,
      'packages/react-aria-components/package.json',
      JSON.stringify({name: 'react-aria-components', version: '1.0.0', source: 'src/index.ts'})
    );
    write(
      target,
      'packages/react-aria-components/src/index.ts',
      'export interface ButtonProps { isDisabled?: boolean; }\nexport function Button(props: ButtonProps) { return props; }\n'
    );
    write(
      target,
      'packages/react-aria/package.json',
      JSON.stringify({name: 'react-aria', version: '3.40.0', source: 'src/index.ts'})
    );
    write(
      target,
      'packages/react-aria/src/index.ts',
      'export interface FocusScopeProps { contain?: boolean; }\nexport function FocusScope(props: FocusScopeProps) { return props; }\n'
    );
    write(
      target,
      'packages/@react-aria/focus/package.json',
      JSON.stringify({name: '@react-aria/focus', version: '3.20.0', source: 'src/index.ts'})
    );
    write(
      target,
      'packages/@react-aria/focus/src/index.ts',
      'export interface FocusScopeProps { contain?: boolean; }\nexport function FocusScope(props: FocusScopeProps) { return props; }\n'
    );
    write(
      target,
      'packages/dev/s2-docs/pages/react-aria/ComboBox.mdx',
      `import docs from 'docs:react-aria-components';\n\n# ComboBox\n\nRAC ComboBox component.\n`
    );
    write(
      target,
      'packages/dev/s2-docs/pages/react-aria/FocusScope.mdx',
      `import docs from 'docs:@react-aria/focus';\n\n# FocusScope\n\n<PropTable component={docs.exports.FocusScope} />\n`
    );
    write(
      target,
      'packages/dev/s2-docs/pages/react-aria/testing.mdx',
      `import testUtilDocs from 'docs:@react-aria/test-utils';\n\n# Testing\n\nGuide for testing RAC components.\n`
    );

    const snap = await generateSnapshotFromTarget({
      targetRoot: target,
      repoRoot: target,
      outRoot: snapshots,
      snapshotId: 'snap-med-fixes',
      sourceCommit: 'test',
      extractorCommit: 'test',
      libraries: ['s2', 'rac']
    });
    updateSnapshotsIndex(snapshots, [snap], {markAsLatest: true});

    // Non-hook react-aria page routes to `react-aria:FocusScope` and sets docsLayouts['react-aria']
    assert.ok(snap.entries.some(e => e.id === 'react-aria:FocusScope'));
    assert.equal(
      snap.entries.some(e => e.id === 'rac:FocusScope'),
      false
    );
    assert.ok(snap.entries.some(e => e.id === 'rac:testing'));
    assert.equal(snap.manifest.docsLayouts['react-aria'], 's2-docs');

    const opts = {
      cwd: target,
      snapshotSource: snapshots,
      cacheDir: path.join(tmp, 'cache'),
      versionOverride: 'latest'
    };

    // Illustrations preserve all 3 Cloud variants and generate a valid JS identifier for `3D`
    const clouds = await queryIcons({...opts, terms: ['Cloud'], illustrations: true});
    assert.deepEqual(clouds.matches, [
      'gradient/generic1/Cloud',
      'gradient/generic2/Cloud',
      'linear/Cloud'
    ]);
    assert.equal(
      clouds.importExample,
      "import Cloud from '@react-spectrum/s2/illustrations/gradient/generic1/Cloud';"
    );

    const threeD = await queryIcons({...opts, terms: ['3D'], illustrations: true});
    assert.deepEqual(threeD.matches, ['linear/3D']);
    assert.equal(
      threeD.importExample,
      "import Illustration3D from '@react-spectrum/s2/illustrations/linear/3D';"
    );

    // Type alias `typeText` is extracted and rendered in both `queryApi` and `readDocs`
    const typeApi = await queryApi({...opts, id: 's2:Button', exportName: 'SelectionMode'});
    assert.equal(typeApi.exports[0].exportKind, 'type');
    assert.equal(typeApi.exports[0].typeText, "'none' | 'single' | 'multiple'");
    assert.match(typeApi.markdown, /type SelectionMode = 'none' \| 'single' \| 'multiple'/);
    const readRes = await readDocs({...opts, ids: ['s2:Button']});
    assert.match(
      readRes.results[0].markdown,
      /type SelectionMode = 'none' \| 'single' \| 'multiple'/
    );
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('tracks code fences when splitting headings and isolates @internationalized/* library & slug filters', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-fence-intl-'));
  try {
    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    createTarget(target);

    // 1. MDX doc and Markdown guide with heading-like lines inside fenced code blocks
    write(
      target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      [
        '# Real Button Title',
        '',
        '## Setup',
        '',
        '```sh',
        '# Install dependencies',
        'npm install @react-spectrum/s2',
        '## Not a section heading',
        '```',
        '',
        '## Usage',
        '',
        'Use Button to trigger actions.'
      ].join('\n')
    );
    write(
      target,
      'packages/dev/s2-docs/skills/react-spectrum-s2/fenced-guide.md',
      [
        '# Fenced Guide Title',
        '',
        '## Template',
        '',
        '```md',
        '# Fake H1 inside fence',
        '## Fake H2 inside fence',
        '```',
        '',
        '## Real Next Section',
        '',
        'Body text.'
      ].join('\n')
    );

    // 2. `@internationalized/date` doc under `pages/react-aria/internationalized/`
    write(
      target,
      'packages/react-aria-components/package.json',
      JSON.stringify({name: 'react-aria-components', version: '1.0.0', source: 'src/index.ts'})
    );
    write(
      target,
      'packages/react-aria-components/src/index.ts',
      'export interface ButtonProps { isDisabled?: boolean; }\nexport function Button(props: ButtonProps) { return props; }\n'
    );
    write(
      target,
      'packages/@internationalized/date/package.json',
      JSON.stringify({name: '@internationalized/date', version: '3.8.0', source: 'src/index.ts'})
    );
    write(
      target,
      'packages/@internationalized/date/src/index.ts',
      'export class CalendarDate { readonly year: number = 2026; }\n'
    );
    write(
      target,
      'packages/dev/s2-docs/pages/react-aria/ComboBox.mdx',
      `import docs from 'docs:react-aria-components';\n\n# ComboBox\n\nRAC ComboBox.\n`
    );
    write(
      target,
      'packages/dev/s2-docs/pages/react-aria/Button.mdx',
      `import docs from 'docs:react-aria-components';\n\n# Button\n\nRAC Button.\n`
    );
    write(
      target,
      'packages/dev/s2-docs/pages/react-aria/internationalized/date/CalendarDate.mdx',
      `# CalendarDate\n\nRepresents a date without time.\n`
    );

    const fencedSnap = await generateSnapshotFromTarget({
      targetRoot: target,
      repoRoot: target,
      outRoot: snapshots,
      snapshotId: 'snap-fenced',
      sourceCommit: 'test',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    const btnEntry = fencedSnap.entries.find(e => e.id === 's2:Button');
    assert.equal(btnEntry?.title, 'Real Button Title');
    assert.deepEqual(
      btnEntry?.sections.map(s => s.heading),
      ['Setup', 'Usage']
    );
    assert.match(btnEntry.sections[0].markdown, /# Install dependencies/);
    assert.match(btnEntry.sections[0].markdown, /## Not a section heading/);

    const guideEntry = fencedSnap.entries.find(e => e.id === 's2:guide/fenced-guide');
    assert.equal(guideEntry?.title, 'Fenced Guide Title');
    assert.deepEqual(
      guideEntry?.sections.map(s => s.heading),
      ['Template', 'Real Next Section']
    );
    assert.match(guideEntry.sections[0].markdown, /## Fake H2 inside fence/);

    // `--libraries rac` excludes `@internationalized/*`
    const racOnly = await generateSnapshotFromTarget({
      targetRoot: target,
      repoRoot: target,
      outRoot: snapshots,
      snapshotId: 'snap-rac-only',
      sourceCommit: 'test',
      extractorCommit: 'test',
      libraries: ['rac']
    });
    assert.ok(racOnly.entries.some(e => e.id === 'rac:Button'));
    assert.equal(
      racOnly.entries.some(e => e.library === 'internationalized'),
      false
    );

    // `--libraries internationalized` + `--filter-slugs internationalized:date/CalendarDate` extracts it
    const intlFiltered = await generateSnapshotFromTarget({
      targetRoot: target,
      repoRoot: target,
      outRoot: snapshots,
      snapshotId: 'snap-intl-only',
      sourceCommit: 'test',
      extractorCommit: 'test',
      libraries: ['internationalized'],
      filterSlugs: ['internationalized:date/CalendarDate']
    });
    assert.deepEqual(
      intlFiltered.entries.map(e => e.id),
      ['internationalized:date/CalendarDate']
    );

    // `react-aria-components:` prefix alias resolves identically to `rac:` in `readDocs`
    updateSnapshotsIndex(snapshots, [racOnly], {markAsLatest: true});
    const aliasRead = await readDocs({
      ids: ['react-aria-components:Button'],
      cwd: target,
      snapshotSource: snapshots,
      cacheDir: path.join(tmp, 'cache'),
      versionOverride: 'latest'
    });
    assert.equal(aliasRead.results[0].ok, true);
    assert.equal(aliasRead.results[0].id, 'rac:Button');
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('diffDocs and CLI diff compare catalog entries and component APIs across versions', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-agent-diff-'));
  try {
    const v1Target = path.join(tmp, 'v1');
    const v2Target = path.join(tmp, 'v2');
    const snapshots = path.join(tmp, 'snapshots');
    const cacheDir = path.join(tmp, 'cache');

    createTarget(v1Target, '1.0.0');
    write(
      v1Target,
      'packages/dev/s2-docs/pages/s2/LegacyBox.mdx',
      '# LegacyBox\n\nOld component.\n'
    );

    write(v2Target, 'package.json', JSON.stringify({name: 'agent-docs-fixture', private: true}));
    write(
      v2Target,
      `${PACKAGE_DIR}/package.json`,
      JSON.stringify({name: PACKAGE, version: '1.2.0', source: 'src/index.ts'})
    );
    write(
      v2Target,
      `${PACKAGE_DIR}/src/index.ts`,
      `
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
`
    );
    write(
      v2Target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      `${PAGE}\n## Accessibility\n\nAccessible button.\n`
    );
    write(
      v2Target,
      'packages/dev/s2-docs/pages/s2/useButton.mdx',
      '# useButton\n\nUse a button hook.\n'
    );
    write(v2Target, 'packages/dev/s2-docs/pages/s2/Badge.mdx', '# Badge\n\nNew badge component.\n');

    const snap1 = await generateSnapshotFromTarget({
      targetRoot: v1Target,
      repoRoot: v1Target,
      outRoot: snapshots,
      snapshotId: 'snap-1-0-0',
      sourceCommit: 'v1',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    const snap2 = await generateSnapshotFromTarget({
      targetRoot: v2Target,
      repoRoot: v2Target,
      outRoot: snapshots,
      snapshotId: 'snap-1-2-0',
      sourceCommit: 'v2',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    updateSnapshotsIndex(snapshots, [snap1, snap2], {markAsLatest: true});

    // Consumer workspace pinned to 1.0.0
    const workspace = path.join(tmp, 'app');
    write(
      workspace,
      'package.json',
      JSON.stringify({name: 'app', private: true, dependencies: {[PACKAGE]: '1.0.0'}})
    );
    write(
      workspace,
      `node_modules/${PACKAGE}/package.json`,
      JSON.stringify({name: PACKAGE, version: '1.0.0'})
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
    assert.ok(changedButton.addedProps >= 2); // prefix prop + onPress event
    assert.ok(changedButton.removedProps >= 1); // onChange event
    assert.equal(changedButton.newlyDeprecated, 1); // defaultValue
    assert.equal(changedButton.sectionsChanged, true);

    // 2. Entry-level diff via CLI (JSON + Markdown) covering changed, added, removed, and not-found
    const runCli = async args => {
      let stdout = '';
      let stderr = '';
      const code = await runAgentDocsCli('s2', '0.1.0', [...args, '--cwd', workspace], {
        stdout: chunk => {
          stdout += chunk;
        },
        stderr: chunk => {
          stderr += chunk;
        }
      });
      return {code, stdout, stderr};
    };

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
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir,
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
    const mdRun = await runCli([
      'diff',
      '--cwd',
      workspace,
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(mdRun.code, 0);
    assert.match(mdRun.stdout, /# Documentation Diff \(workspace → latest\)/);
    assert.match(mdRun.stdout, /## Added Entries[\s\S]*s2:Badge/);
    assert.match(mdRun.stdout, /## Removed Entries[\s\S]*s2:LegacyBox/);
    assert.match(mdRun.stdout, /## Changed Entries[\s\S]*s2:Button/);

    // 4. All requested IDs missing -> exit code 3
    const notFoundRun = await runCli([
      'diff',
      's2:DoesNotExist',
      '--from',
      '1.0.0',
      '--to',
      '1.2.0',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(notFoundRun.code, 3);

    // 5. Rejects --version on diff -> exit code 2
    const invalidFlagRun = await runCli([
      'diff',
      '--version',
      '1.0.0',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(invalidFlagRun.code, 2);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('listDocs and CLI list enumerate catalog entries with library, kind, and limit filters', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-list-test-'));
  try {
    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    const cacheDir = path.join(tmp, 'cache');
    createTarget(target);
    write(
      target,
      'packages/react-aria-components/package.json',
      JSON.stringify({name: 'react-aria-components', version: '1.8.0', source: 'src/index.ts'})
    );
    write(target, 'packages/react-aria-components/src/index.ts', 'export function Button() {}\n');
    write(
      target,
      'packages/react-aria/package.json',
      JSON.stringify({name: 'react-aria', version: '3.38.0', source: 'src/index.ts'})
    );
    write(target, 'packages/react-aria/src/index.ts', 'export function useButton() {}\n');

    write(
      target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      `# Button

A button allows a user to perform an action.
`
    );
    write(
      target,
      'packages/dev/s2-docs/pages/s2/getting-started.mdx',
      `# Getting Started

Learn how to install and configure Spectrum 2.
`
    );
    write(
      target,
      'packages/dev/s2-docs/pages/react-aria/ComboBox.mdx',
      `# ComboBox

A headless combobox component.
`
    );
    write(
      target,
      'packages/dev/s2-docs/pages/react-aria/useButton.mdx',
      `# useButton

Provides behavior and accessibility for a button element.
`
    );

    const snap = await generateSnapshotFromTarget({
      targetRoot: target,
      repoRoot: target,
      outRoot: snapshots,
      snapshotId: 'snap-list-1',
      sourceCommit: 'v1',
      extractorCommit: 'test',
      libraries: ['s2', 'rac', 'react-aria']
    });
    updateSnapshotsIndex(snapshots, [snap], {markAsLatest: true});

    const workspace = path.join(tmp, 'app');
    write(
      workspace,
      'package.json',
      JSON.stringify({
        name: 'app',
        private: true,
        dependencies: {
          '@react-spectrum/s2': '1.0.0',
          'react-aria-components': '1.8.0',
          'react-aria': '3.38.0'
        }
      })
    );
    write(
      workspace,
      'node_modules/@react-spectrum/s2/package.json',
      JSON.stringify({name: '@react-spectrum/s2', version: '1.0.0'})
    );
    write(
      workspace,
      'node_modules/react-aria-components/package.json',
      JSON.stringify({name: 'react-aria-components', version: '1.8.0'})
    );
    write(
      workspace,
      'node_modules/react-aria/package.json',
      JSON.stringify({name: 'react-aria', version: '3.38.0'})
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
    const runCli = async args => {
      let stdout = '';
      let stderr = '';
      const code = await runAgentDocsCli('s2', '0.1.0', [...args, '--cwd', workspace], {
        stdout: chunk => {
          stdout += chunk;
        },
        stderr: chunk => {
          stderr += chunk;
        }
      });
      return {code, stdout, stderr};
    };

    const jsonRun = await runCli([
      'list',
      '--kind',
      'components,hooks',
      '--limit',
      '2',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
    assert.equal(jsonRun.code, 0);
    const parsed = JSON.parse(jsonRun.stdout);
    assert.ok(parsed.totalCount >= 3);
    assert.equal(parsed.truncated, true);
    assert.equal(parsed.entries.length, 2);
    assert.deepEqual(parsed.kindFilter, ['component', 'hook']);
    assert.ok(parsed.entries.every(e => e.kind === 'component' || e.kind === 'hook'));

    const mdRun = await runCli([
      'list',
      '--library',
      's2',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(mdRun.code, 0);
    assert.match(mdRun.stdout, /# Documentation Catalog/);
    assert.match(mdRun.stdout, /`s2:Button`/);
    assert.doesNotMatch(mdRun.stdout, /`rac:ComboBox`/);

    // 3. Rejects positional arguments with exit code 2
    const badPosRun = await runCli([
      'list',
      'extra',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(badPosRun.code, 2);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('listVersions and CLI versions report published versions, latest, verified patches, and channels', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-versions-test-'));
  try {
    const snapshots = path.join(tmp, 'snapshots');
    const cacheDir = path.join(tmp, 'cache');
    const targetV1 = path.join(tmp, 'v1');
    const targetV2 = path.join(tmp, 'v2');
    createTarget(targetV1, '1.0.0');
    createTarget(targetV2, '1.2.0');

    const snap1 = await generateSnapshotFromTarget({
      targetRoot: targetV1,
      repoRoot: targetV1,
      outRoot: snapshots,
      snapshotId: 'snap-v1',
      sourceCommit: 'v1',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    const snap2 = await generateSnapshotFromTarget({
      targetRoot: targetV2,
      repoRoot: targetV2,
      outRoot: snapshots,
      snapshotId: 'snap-v2',
      sourceCommit: 'v2',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    updateSnapshotsIndex(snapshots, [snap1, snap2], {markAsLatest: true});

    // Add a verifiedEquivalentPatch and a canary channel pointer to index.json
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
    const runCli = async args => {
      let stdout = '';
      let stderr = '';
      const code = await runAgentDocsCli('s2', '0.1.0', args, {
        stdout: chunk => {
          stdout += chunk;
        },
        stderr: chunk => {
          stderr += chunk;
        }
      });
      return {code, stdout, stderr};
    };

    const mdRun = await runCli([
      'versions',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(mdRun.code, 0);
    assert.match(mdRun.stdout, /# Published Documentation Versions/);
    assert.match(mdRun.stdout, /1\.2\.0.*\(latest\)/);
    assert.match(mdRun.stdout, /`canary` → `1\.3\.0-canary\.4`/);
    assert.match(mdRun.stdout, /`1\.0\.2`, `1\.0\.1`/);

    const jsonRun = await runCli([
      'versions',
      '--package',
      'react-aria-components',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
    assert.equal(jsonRun.code, 0);
    const parsed = JSON.parse(jsonRun.stdout);
    assert.equal(parsed.packageFilter, 'react-aria-components');
    assert.equal(parsed.packages.length, 0);

    const badPosRun = await runCli([
      'versions',
      'extra',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(badPosRun.code, 2);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('queryApis and CLI api support batched multi-ID lookups with partial-batch resilience', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-api-batch-test-'));
  try {
    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    const cacheDir = path.join(tmp, 'cache');
    createTarget(target);
    write(
      target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      `import docs from 'docs:@react-spectrum/s2';\n\n# Button\n\n<PropTable component={docs.exports.Button} />\n`
    );
    write(
      target,
      'packages/dev/s2-docs/pages/s2/useButton.mdx',
      `import docs from 'docs:@react-spectrum/s2';\n\n# useButton\n\n<FunctionAPI function={docs.exports.useButton} />\n`
    );

    const snap = await generateSnapshotFromTarget({
      targetRoot: target,
      repoRoot: target,
      outRoot: snapshots,
      snapshotId: 'snap-api-batch',
      sourceCommit: 'v1',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    updateSnapshotsIndex(snapshots, [snap], {markAsLatest: true});

    const workspace = path.join(tmp, 'app');
    write(
      workspace,
      'package.json',
      JSON.stringify({name: 'app', private: true, dependencies: {[PACKAGE]: '1.0.0'}})
    );
    write(
      workspace,
      `node_modules/${PACKAGE}/package.json`,
      JSON.stringify({name: PACKAGE, version: '1.0.0'})
    );

    const runCli = async args => {
      let stdout = '';
      let stderr = '';
      const code = await runAgentDocsCli('s2', '0.1.0', [...args, '--cwd', workspace], {
        stdout: chunk => {
          stdout += chunk;
        },
        stderr: chunk => {
          stderr += chunk;
        }
      });
      return {code, stdout, stderr};
    };

    // 1. Partial-batch JSON: 2 valid IDs + 1 missing ID -> exit 0
    const batchJson = await runCli([
      'api',
      's2:Button',
      's2:useButton',
      's2:MissingWidget',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir,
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
    const batchMd = await runCli([
      'api',
      's2:Button',
      's2:MissingWidget',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(batchMd.code, 0);
    assert.match(batchMd.stdout, /# API Reference: Button/);
    assert.match(batchMd.stdout, /\n---\n/);
    assert.match(batchMd.stdout, /# API Reference: `s2:MissingWidget` \(Not Found\)/);

    // 3. All-missing batch returns exit code 3
    const allMissing = await runCli([
      'api',
      's2:MissingOne',
      's2:MissingTwo',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
    assert.equal(allMissing.code, 3);

    // 4. Single-ID lookup preserves original ApiDocsResult shape
    const singleJson = await runCli([
      'api',
      's2:Button',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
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
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('readDocs and CLI read --examples-only strip prose and API tables while preserving fenced code blocks', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-examples-only-test-'));
  try {
    const target = path.join(tmp, 'target');
    const snapshots = path.join(tmp, 'snapshots');
    const cacheDir = path.join(tmp, 'cache');
    createTarget(target);
    write(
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

    const snap = await generateSnapshotFromTarget({
      targetRoot: target,
      repoRoot: target,
      outRoot: snapshots,
      snapshotId: 'snap-examples-only',
      sourceCommit: 'v1',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    updateSnapshotsIndex(snapshots, [snap], {markAsLatest: true});

    const workspace = path.join(tmp, 'app');
    write(
      workspace,
      'package.json',
      JSON.stringify({name: 'app', private: true, dependencies: {[PACKAGE]: '1.0.0'}})
    );
    write(
      workspace,
      `node_modules/${PACKAGE}/package.json`,
      JSON.stringify({name: PACKAGE, version: '1.0.0'})
    );

    const runCli = async args => {
      let stdout = '';
      let stderr = '';
      const code = await runAgentDocsCli('s2', '0.1.0', [...args, '--cwd', workspace], {
        stdout: chunk => {
          stdout += chunk;
        },
        stderr: chunk => {
          stderr += chunk;
        }
      });
      return {code, stdout, stderr};
    };

    const mdRun = await runCli([
      'read',
      's2:Button',
      '--examples-only',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(mdRun.code, 0);
    assert.match(mdRun.stdout, /<Button variant="accent">Save<\/Button>/);
    assert.match(mdRun.stdout, /marginTop: 8/);
    assert.doesNotMatch(mdRun.stdout, /Prose explanation before example/);
    assert.doesNotMatch(mdRun.stdout, /Trailing prose paragraph/);
    assert.doesNotMatch(mdRun.stdout, /Prose-only accessibility notes/);
    assert.doesNotMatch(mdRun.stdout, /\| Prop \| Type \|/);

    const jsonRun = await runCli([
      'read',
      's2:Button',
      '--examples-only',
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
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
      '--snapshot-source',
      snapshots,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(badCombo.code, 2);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('CLI --refresh bypasses index TTL cache, sends If-None-Match, and rejects --offline', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-refresh-test-'));
  let server;
  try {
    const snapshots = path.join(tmp, 'snapshots');
    const cacheDir = path.join(tmp, 'cache');
    const targetV1 = path.join(tmp, 'v1');
    createTarget(targetV1, '1.0.0');
    const snap1 = await generateSnapshotFromTarget({
      targetRoot: targetV1,
      repoRoot: targetV1,
      outRoot: snapshots,
      snapshotId: 'snap-r1',
      sourceCommit: 'v1',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    updateSnapshotsIndex(snapshots, [snap1], {markAsLatest: true});

    let indexPayload = fs.readFileSync(path.join(snapshots, 'index.json'), 'utf8');
    let currentEtag = '"etag-v1"';
    let indexRequests = 0;
    const seenIfNoneMatch = [];

    server = createServer((req, res) => {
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
    const {port} = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const runCli = async args => {
      let stdout = '';
      let stderr = '';
      const code = await runAgentDocsCli('s2', '0.1.0', args, {
        stdout: chunk => {
          stdout += chunk;
        },
        stderr: chunk => {
          stderr += chunk;
        }
      });
      return {code, stdout, stderr};
    };

    // 1. Initial call fetches index.json
    const first = await runCli([
      'versions',
      '--snapshot-source',
      baseUrl,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
    assert.equal(first.code, 0);
    assert.equal(indexRequests, 1);

    // 2. Second call within TTL uses cache (no network request)
    const cached = await runCli([
      'versions',
      '--snapshot-source',
      baseUrl,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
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

    const refreshed = await runCli([
      'versions',
      '--refresh',
      '--snapshot-source',
      baseUrl,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
    assert.equal(refreshed.code, 0);
    assert.equal(indexRequests, 2);
    assert.equal(seenIfNoneMatch[1], '"etag-v1"');
    const parsed = JSON.parse(refreshed.stdout);
    assert.equal(parsed.packages[0].latest, '1.1.0');

    // 4. Rejects --refresh combined with --offline
    const conflict = await runCli([
      'versions',
      '--refresh',
      '--offline',
      '--snapshot-source',
      baseUrl,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(conflict.code, 2);
  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('CLI per-subcommand --help and help <command> render targeted help and reject unknown commands', async () => {
  const runCli = async (brand, args) => {
    let stdout = '';
    let stderr = '';
    const code = await runAgentDocsCli(brand, '0.1.0', args, {
      stdout: chunk => {
        stdout += chunk;
      },
      stderr: chunk => {
        stderr += chunk;
      }
    });
    return {code, stdout, stderr};
  };

  // Top-level help mentions per-subcommand help
  const topHelp = await runCli('s2', ['--help']);
  assert.equal(topHelp.code, 0);
  assert.match(topHelp.stdout, /spectrum <command> --help/);

  // `spectrum read --help` shows read-specific flags and omits unrelated flags like --from
  const readHelp = await runCli('s2', ['read', '--help']);
  assert.equal(readHelp.code, 0);
  assert.match(readHelp.stdout, /^spectrum read — /);
  assert.match(readHelp.stdout, /--examples-only/);
  assert.match(readHelp.stdout, /--max-tokens/);
  assert.match(readHelp.stdout, /Examples:/);
  assert.doesNotMatch(readHelp.stdout, /--from <spec>/);

  // `react-aria help diff` matches `react-aria diff -h` with brand-specific examples
  const diffHelpLong = await runCli('rac', ['help', 'diff']);
  const diffHelpShort = await runCli('rac', ['diff', '-h']);
  assert.equal(diffHelpLong.code, 0);
  assert.equal(diffHelpLong.stdout, diffHelpShort.stdout);
  assert.match(diffHelpLong.stdout, /^react-aria diff — /);
  assert.match(diffHelpLong.stdout, /--from <spec>/);
  assert.match(diffHelpLong.stdout, /react-aria diff rac:Button/);

  // Unknown subcommand with --help or `help <unknown>` exits with code 2
  const unknownFlag = await runCli('s2', ['nonexistent', '--help']);
  assert.equal(unknownFlag.code, 2);
  assert.match(unknownFlag.stderr, /Unknown command 'nonexistent'/);

  const unknownHelp = await runCli('s2', ['help', 'nonexistent']);
  assert.equal(unknownHelp.code, 2);
  assert.match(unknownHelp.stderr, /Unknown command 'nonexistent'/);

  // S2-only commands (`tokens`, `icons`) are rejected under react-aria even for `--help` and `help <cmd>`
  for (const args of [
    ['tokens', '--help'],
    ['icons', '-h'],
    ['help', 'tokens'],
    ['help', 'icons']
  ]) {
    const res = await runCli('rac', args);
    assert.equal(res.code, 2, `Expected exit 2 for react-aria ${args.join(' ')}`);
    assert.match(res.stderr, /Unknown command '(tokens|icons)'/);
  }
});

test('diffDocs catalog mode filters docs/import-only churn by default and exposes it with includeDocs', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-diff-docs-only-'));
  try {
    const v1Target = path.join(tmp, 'v1');
    const v2Target = path.join(tmp, 'v2');
    const snapshots = path.join(tmp, 'snapshots');
    const cacheDir = path.join(tmp, 'cache');

    createTarget(v1Target, '1.0.0');
    createTarget(v2Target, '1.1.0');
    // Only add an extra prose section in v2 (no API changes at all)
    write(
      v2Target,
      'packages/dev/s2-docs/pages/s2/Button.mdx',
      `${PAGE}\n## Notes\n\nExtra prose section only.\n`
    );

    const snap1 = await generateSnapshotFromTarget({
      targetRoot: v1Target,
      repoRoot: v1Target,
      outRoot: snapshots,
      snapshotId: 'snap-docs-v1',
      sourceCommit: 'v1',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    const snap2 = await generateSnapshotFromTarget({
      targetRoot: v2Target,
      repoRoot: v2Target,
      outRoot: snapshots,
      snapshotId: 'snap-docs-v2',
      sourceCommit: 'v2',
      extractorCommit: 'test',
      libraries: ['s2']
    });
    updateSnapshotsIndex(snapshots, [snap1, snap2], {markAsLatest: true});

    const workspace = path.join(tmp, 'app');
    write(
      workspace,
      'package.json',
      JSON.stringify({name: 'app', private: true, dependencies: {[PACKAGE]: '1.0.0'}})
    );
    write(
      workspace,
      `node_modules/${PACKAGE}/package.json`,
      JSON.stringify({name: PACKAGE, version: '1.0.0'})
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
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});
