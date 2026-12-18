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
  connectMcpClient,
  createWorkspaceApp,
  CURRENT_RAC_VERSION,
  makeTempDir,
  writeFile,
  writeSyntheticSlice
} from './helpers.mjs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';

test('MCP servers support roots/list workspace discovery, reusable resolution, batched reads, SEP-2640 skills resource, and expose only current tools', async t => {
  const tmp = makeTempDir(t, 'rsp-test-mcp-roots-');
  const serverStartDir = makeTempDir(t, 'rsp-test-mcp-empty-cwd-');
  const appWorkspaceDir = createWorkspaceApp(
    path.join(tmp, 'workspace-app'),
    {'react-aria-components': CURRENT_RAC_VERSION},
    {name: 'workspace-app'}
  );

  // Start `@react-spectrum/mcp` in an EMPTY directory (`serverStartDir`) with NO `--cwd`,
  // and provide the real workspace ONLY via MCP `roots/list` capability!
  let rootsRequestCount = 0;
  const {client} = await connectMcpClient(t, {
    brand: 's2',
    cwd: serverStartDir,
    cacheDir: path.join(tmp, 'cache'),
    clientName: 'mcp-v2-test-client',
    onListRoots: async () => {
      rootsRequestCount++;
      return {roots: [{uri: pathToFileURL(appWorkspaceDir).href, name: 'workspace-app'}]};
    }
  });

  // 1. Tool surface is cleanly v2 (legacy `list_s2_pages` / `get_s2_page` removed)
  const {tools} = await client.listTools();
  const toolNames = new Set(tools.map(tool => tool.name));
  assert.deepEqual([...toolNames].sort(), [
    'check_s2_styles',
    'get_component_api',
    'read_docs',
    'resolve_versions',
    'search_docs',
    'search_s2_icons',
    'search_s2_tokens'
  ]);
  assert.equal(toolNames.has('list_s2_pages'), false);
  assert.equal(toolNames.has('get_s2_page'), false);

  // 2. `resolve_versions` with NO `cwd` discovers `appWorkspaceDir` via `roots/list`!
  const resolveRes = await client.callTool({name: 'resolve_versions', arguments: {}});
  assert.ok(!resolveRes.isError, resolveRes.content?.[0]?.text);
  const resolvedState = JSON.parse(resolveRes.content[0].text).resolution;
  assert.equal(resolvedState.workspacePackageName, 'workspace-app');
  assert.equal(resolvedState.packages['react-aria-components'].packageVersion, CURRENT_RAC_VERSION);

  // 3. Pass reusable `resolution` into batched `read_docs`
  const readRes = await client.callTool({
    name: 'read_docs',
    arguments: {
      ids: ['rac:Button', 'rac:ComboBox'],
      sections: ['usage'],
      format: 'json',
      resolution: resolvedState
    }
  });
  assert.ok(!readRes.isError, readRes.content?.[0]?.text);
  const readPayload = JSON.parse(readRes.content[0].text);
  assert.equal(readPayload.results.length, 2);
  assert.ok(readPayload.results.every(r => r.ok));

  const indexRes = await client.callTool({
    name: 'read_docs',
    arguments: {
      ids: 'rac:ComboBox',
      listSections: true,
      format: 'json',
      resolution: resolvedState
    }
  });
  assert.ok(!indexRes.isError, indexRes.content?.[0]?.text);
  const index = JSON.parse(indexRes.content[0].text).results[0];
  const section = index.sectionIndex.find(s => s.heading === 'Forms');
  assert.ok(section);
  assert.equal(index.entry, undefined);

  const sectionRes = await client.callTool({
    name: 'read_docs',
    arguments: {
      ids: 'rac:ComboBox',
      sectionHeadings: [section.id],
      format: 'json',
      resolution: resolvedState
    }
  });
  assert.ok(!sectionRes.isError, sectionRes.content?.[0]?.text);
  const focused = JSON.parse(sectionRes.content[0].text).results[0];
  assert.deepEqual(focused.includedSections, [section.id]);
  assert.equal(focused.entry.sections[0].heading, section.heading);

  const boundedRes = await client.callTool({
    name: 'read_docs',
    arguments: {ids: ['rac:ComboBox'], maxTokens: 4000, format: 'json', resolution: resolvedState}
  });
  assert.ok(!boundedRes.isError, boundedRes.content?.[0]?.text);
  assert.ok(Math.ceil(Buffer.byteLength(boundedRes.content[0].text) / 4) <= 4000);
  const firstPage = JSON.parse(boundedRes.content[0].text);
  const firstItem = firstPage.results[0];
  assert.equal(firstPage.resolution, undefined);
  assert.equal(firstItem.markdown, undefined);
  assert.ok(firstItem.nextCursor);

  const resumedRes = await client.callTool({
    name: 'read_docs',
    arguments: {
      ids: ['rac:ComboBox'],
      cursor: firstItem.nextCursor,
      format: 'json',
      jsonContent: 'markdown',
      includeResolution: true,
      resolution: resolvedState
    }
  });
  assert.ok(!resumedRes.isError, resumedRes.content?.[0]?.text);
  const resumedPage = JSON.parse(resumedRes.content[0].text);
  const resumedItem = resumedPage.results[0];
  assert.deepEqual(resumedPage.resolution, resolvedState);
  assert.ok(resumedItem.markdown);
  assert.equal(resumedItem.entry, undefined);
  assert.equal(resumedItem.truncated, false);
  assert.ok(resumedItem.includedSections.every(id => !firstItem.includedSections.includes(id)));

  // Malformed or conflicting `resolution` arguments are rejected with a clear error
  await assert.rejects(
    () =>
      client.callTool({
        name: 'read_docs',
        arguments: {ids: ['rac:Button'], resolution: {cwd: appWorkspaceDir}}
      }),
    /Invalid arguments for tool read_docs/
  );
  const conflictingRes = await client.callTool({
    name: 'read_docs',
    arguments: {ids: ['rac:Button'], resolution: resolvedState, version: 'latest'}
  });
  assert.equal(conflictingRes.isError, true);
  assert.match(conflictingRes.content[0].text, /cannot be combined/);

  // `read_docs` rejects jsonContent when format !== 'json', and returns isError: true when every requested ID fails
  const badJsonContentRes = await client.callTool({
    name: 'read_docs',
    arguments: {
      ids: ['rac:Button'],
      format: 'markdown',
      jsonContent: 'markdown',
      resolution: resolvedState
    }
  });
  assert.equal(badJsonContentRes.isError, true);
  assert.equal(JSON.parse(badJsonContentRes.content[0].text).error.code, 'ERR_INVALID_ARGS');

  const allMissingMcpRes = await client.callTool({
    name: 'read_docs',
    arguments: {ids: ['rac:NoSuchComponentXYZ'], format: 'json', resolution: resolvedState}
  });
  assert.equal(allMissingMcpRes.isError, true);
  assert.equal(
    JSON.parse(allMissingMcpRes.content[0].text).results[0].error.code,
    'ERR_ENTRY_NOT_FOUND'
  );

  // MCP v2 feature parity: `get_component_api` eventsOnly/renderPropsOnly/includeDeprecated, `resolve_versions` allowLatestFallback
  const eventsOnlyRes = await client.callTool({
    name: 'get_component_api',
    arguments: {
      id: 'rac:ComboBox',
      exportName: 'ComboBox',
      eventsOnly: true,
      renderPropsOnly: true,
      includeDeprecated: false,
      format: 'json',
      resolution: resolvedState
    }
  });
  assert.ok(!eventsOnlyRes.isError, eventsOnlyRes.content?.[0]?.text);
  const eventsOnlyPayload = JSON.parse(eventsOnlyRes.content[0].text);
  assert.equal(eventsOnlyPayload.exports[0].props.length, 0);
  assert.ok(eventsOnlyPayload.exports[0].events.length > 0);
  assert.ok(eventsOnlyPayload.exports[0].renderProps.length > 0);

  const allowLatestRes = await client.callTool({
    name: 'resolve_versions',
    arguments: {cwd: serverStartDir, allowLatestFallback: true}
  });
  assert.ok(!allowLatestRes.isError, allowLatestRes.content?.[0]?.text);
  assert.ok(Object.keys(JSON.parse(allowLatestRes.content[0].text).resolution.packages).length > 0);

  // Error results surface `suggestions` when available (e.g. misspelled prop)
  const propErrRes = await client.callTool({
    name: 'get_component_api',
    arguments: {
      id: 'rac:ComboBox',
      exportName: 'ComboBox',
      props: ['onInptChange'],
      resolution: resolvedState
    }
  });
  assert.equal(propErrRes.isError, true);
  const propErrPayload = JSON.parse(propErrRes.content[0].text);
  assert.equal(propErrPayload.error.code, 'ERR_PROP_NOT_FOUND');
  assert.equal(propErrPayload.error.suggestions[0], 'onInputChange');

  // `roots/list` is cached across calls and re-fetched only after `notifications/roots/list_changed`
  assert.equal(rootsRequestCount, 1);
  await client.callTool({name: 'resolve_versions', arguments: {}});
  assert.equal(rootsRequestCount, 1, 'Expected cached MCP roots across tool calls');
  await client.sendRootsListChanged();
  await client.callTool({name: 'resolve_versions', arguments: {}});
  assert.equal(
    rootsRequestCount,
    2,
    'Expected roots cache invalidation after list_changed notification'
  );

  // 4. `SEP-2640` evergreen skill resource (`skills://react-spectrum-s2/SKILL.md`) serves MCP-first variant
  const {resources} = await client.listResources();
  assert.ok(resources.some(r => r.uri === 'skills://react-spectrum-s2/SKILL.md'));
  const skillResource = await client.readResource({uri: 'skills://react-spectrum-s2/SKILL.md'});
  assert.ok(skillResource.contents[0].text.includes('name: "react-spectrum-s2"'));
  assert.ok(skillResource.contents[0].text.includes('(MCP)'));
  assert.ok(skillResource.contents[0].text.includes('check_s2_styles'));
});

test('MCP multi-root discovery ignores unrelated roots under allowLatestFallback, honors roots with explicit version, and formats MCP search_docs guidance', async t => {
  const tmp = makeTempDir(t, 'rsp-test-mcp-multiroot-');
  const serverStartDir = makeTempDir(t, 'rsp-test-mcp-multiroot-cwd-');
  const unrelatedRoot = path.join(tmp, 'unrelated-docs');
  writeFile(unrelatedRoot, 'package.json', {name: 'unrelated'});
  const appRoot = createWorkspaceApp(
    path.join(tmp, 'spectrum-app'),
    {'react-aria-components': CURRENT_RAC_VERSION},
    {name: 'spectrum-app'}
  );

  const {client, setRoots} = await connectMcpClient(t, {
    brand: 's2',
    cwd: serverStartDir,
    cacheDir: path.join(tmp, 'cache'),
    clientName: 'mcp-multiroot-test-client',
    roots: [unrelatedRoot, appRoot]
  });

  // 1. Multi-root with allowLatestFallback: true resolves the single Spectrum/Aria root instead of throwing ERR_AMBIGUOUS_WORKSPACE_ROOTS
  const multiRootRes = await client.callTool({
    name: 'resolve_versions',
    arguments: {allowLatestFallback: true}
  });
  assert.ok(!multiRootRes.isError, multiRootRes.content?.[0]?.text);
  const multiRootPayload = JSON.parse(multiRootRes.content[0].text);
  assert.equal(multiRootPayload.resolution.workspacePackageName, 'spectrum-app');

  // 1b. File-based tools run against the discovered root (or a reused `resolution`), never the server cwd
  writeFile(
    appRoot,
    'src/Card.tsx',
    [
      "import {style} from '@react-spectrum/s2/style';",
      'export const cls = style({padding: 16});'
    ].join('\n')
  );
  writeFile(serverStartDir, 'Decoy.tsx', 'export const x = 1;\n');
  for (const extraArgs of [{}, {resolution: multiRootPayload.resolution}]) {
    const checkRes = await client.callTool({
      name: 'check_s2_styles',
      arguments: {paths: ['src/Card.tsx'], format: 'json', ...extraArgs}
    });
    assert.ok(!checkRes.isError, checkRes.content?.[0]?.text);
    const checkJson = JSON.parse(checkRes.content[0].text);
    assert.equal(checkJson.filesChecked, 1);
    assert.ok(
      checkJson.diagnostics.some(d => d.rule === 'macro/missing-import-attribute'),
      JSON.stringify(checkJson.diagnostics)
    );

    const scanRes = await client.callTool({
      name: 'check_s2_styles',
      arguments: {format: 'json', ...extraArgs}
    });
    assert.ok(!scanRes.isError, scanRes.content?.[0]?.text);
    assert.doesNotMatch(scanRes.content[0].text, /Decoy\.tsx/);
  }

  // 2. Explicit version override without `cwd` still discovers `appRoot` via roots/list
  const overrideRes = await client.callTool({
    name: 'resolve_versions',
    arguments: {version: '@react-spectrum/s2@latest'}
  });
  assert.ok(!overrideRes.isError, overrideRes.content?.[0]?.text);
  const overridePayload = JSON.parse(overrideRes.content[0].text);
  assert.equal(overridePayload.resolution.workspacePackageName, 'spectrum-app');
  assert.equal(
    overridePayload.resolution.packages['react-aria-components']?.packageVersion,
    CURRENT_RAC_VERSION
  );

  // 3. `search_docs` Markdown uses MCP `read_docs` guidance, not CLI shell commands
  const searchMdRes = await client.callTool({
    name: 'search_docs',
    arguments: {query: 'Button', limit: 3, format: 'markdown'}
  });
  assert.ok(!searchMdRes.isError, searchMdRes.content?.[0]?.text);
  const searchMd = searchMdRes.content[0].text;
  assert.match(searchMd, /Next: call `read_docs` with `ids: \["[^"]+"\]`/);
  assert.doesNotMatch(searchMd, /Next: `(?:spectrum|react-aria) read /);
  assert.doesNotMatch(searchMd, /Append to every `Next` command/);

  // 4. Two matching roots + partial version override fails with ERR_AMBIGUOUS_WORKSPACE_ROOTS; self-contained latest succeeds
  const secondAppRoot = createWorkspaceApp(
    path.join(tmp, 'spectrum-app-2'),
    {'react-aria-components': CURRENT_RAC_VERSION},
    {name: 'spectrum-app-2'}
  );
  await setRoots([appRoot, secondAppRoot]);

  const ambiguousPartialRes = await client.callTool({
    name: 'resolve_versions',
    arguments: {packageVersions: {'@react-spectrum/s2': 'latest'}}
  });
  assert.equal(ambiguousPartialRes.isError, true);
  assert.equal(
    JSON.parse(ambiguousPartialRes.content[0].text).error.code,
    'ERR_AMBIGUOUS_WORKSPACE_ROOTS'
  );

  const selfContainedLatestRes = await client.callTool({
    name: 'resolve_versions',
    arguments: {version: 'latest'}
  });
  assert.ok(!selfContainedLatestRes.isError, selfContainedLatestRes.content?.[0]?.text);
});

test('MCP exposes illustration style filters, includeDeprecated, and canary channel parity', async t => {
  const tmp = makeTempDir(t, 'rsp-test-mcp-parity-');
  const snapRoot = path.join(tmp, 'snapshots');
  const cacheDir = path.join(tmp, 'cache');
  const appDir = createWorkspaceApp(
    path.join(tmp, 'app'),
    {'@react-spectrum/s2': '1.8.2'},
    {name: 'feature-app'}
  );

  const buildBadgeSlice = (snapshotId, summaryText) =>
    writeSyntheticSlice(snapRoot, {
      snapshotId,
      packageName: '@react-spectrum/s2',
      packageVersion: '1.8.2',
      library: 's2',
      writeManifest: true,
      entries: [
        {
          slug: 'Badge',
          summary: summaryText,
          sections: [
            {id: 'usage', kind: 'usage', heading: 'Usage', markdown: summaryText},
            {id: 'api', kind: 'api', heading: 'API', markdown: 'Props for Badge.'}
          ],
          exports: [
            {
              name: 'Badge',
              exportKind: 'component',
              typeParameters: [],
              props: [
                {name: 'variant', type: "'accent' | 'neutral'", required: false, description: ''},
                {
                  name: 'legacyTone',
                  type: 'string',
                  required: false,
                  deprecated: true,
                  description: 'Deprecated tone prop.'
                }
              ],
              events: [],
              renderProps: [],
              slots: [],
              callSignatures: [],
              constraints: []
            }
          ]
        }
      ],
      extraFiles: [
        {
          path: 's2-assets.json',
          content: {
            icons: ['Folder', 'Search'],
            iconAliases: {},
            illustrations: [
              {id: 'linear/Folder', subpath: '@react-spectrum/s2/illustrations/linear/Folder'},
              {
                id: 'gradient/generic1/Folder',
                subpath: '@react-spectrum/s2/illustrations/gradient/generic1/Folder'
              },
              {
                id: 'gradient/generic2/Folder',
                subpath: '@react-spectrum/s2/illustrations/gradient/generic2/Folder'
              }
            ]
          }
        }
      ]
    });

  const stable = await buildBadgeSlice('snap-stable-182', 'Stable Badge docs.');
  const canary = await buildBadgeSlice('20260421-canary-gabcdef123456-d1', 'Canary Badge docs.');
  writeFile(snapRoot, 'index.json', {
    schemaVersion: 1,
    minReaderSchemaVersion: 1,
    updatedAt: '2026-04-21T00:00:00.000Z',
    latest: {'@react-spectrum/s2': '1.8.2'},
    channels: {canary: {'@react-spectrum/s2': canary.pointer}},
    packages: {'@react-spectrum/s2': {'1.8.2': stable.pointer}},
    snapshots: {
      'snap-stable-182': stable.summary,
      '20260421-canary-gabcdef123456-d1': canary.summary
    }
  });

  const {client} = await connectMcpClient(t, {
    brand: 's2',
    args: ['--cwd', appDir],
    snapshotSource: snapRoot,
    cacheDir,
    clientName: 'feature-parity-test'
  });

  const mcpIconGrad1 = await client.callTool({
    name: 'search_s2_icons',
    arguments: {query: 'Folder', kind: 'illustrations', style: 'gradient1', format: 'json'}
  });
  assert.ok(!mcpIconGrad1.isError, mcpIconGrad1.content?.[0]?.text);
  const mcpIconGrad1Json = JSON.parse(mcpIconGrad1.content[0].text);
  assert.equal(mcpIconGrad1Json.styleFilter, 'gradient1');
  assert.deepEqual(mcpIconGrad1Json.matches, ['gradient/generic1/Folder']);

  const mcpIconBadStyle = await client.callTool({
    name: 'search_s2_icons',
    arguments: {query: 'Folder', kind: 'icons', style: 'linear'}
  });
  assert.equal(mcpIconBadStyle.isError, true);

  const mcpReadDefault = await client.callTool({
    name: 'read_docs',
    arguments: {ids: 's2:Badge', sections: ['api'], format: 'json'}
  });
  assert.ok(!mcpReadDefault.isError, mcpReadDefault.content?.[0]?.text);
  const defaultParsed = JSON.parse(mcpReadDefault.content[0].text);
  assert.ok(defaultParsed.results?.[0]?.ok, mcpReadDefault.content[0].text);
  assert.deepEqual(
    defaultParsed.results[0].entry.exports[0].props.map(p => p.name),
    ['variant']
  );

  const mcpReadWithDeprecated = await client.callTool({
    name: 'read_docs',
    arguments: {ids: 's2:Badge', sections: ['api'], includeDeprecated: true, format: 'json'}
  });
  assert.deepEqual(
    JSON.parse(mcpReadWithDeprecated.content[0].text).results[0].entry.exports[0].props.map(
      p => p.name
    ),
    ['variant', 'legacyTone']
  );

  const mcpApiWithDeprecated = await client.callTool({
    name: 'get_component_api',
    arguments: {id: 's2:Badge', includeDeprecated: true, format: 'json'}
  });
  assert.deepEqual(
    JSON.parse(mcpApiWithDeprecated.content[0].text).exports[0].props.map(p => p.name),
    ['variant', 'legacyTone']
  );

  const mcpCanaryRead = await client.callTool({
    name: 'read_docs',
    arguments: {ids: 's2:Badge', version: 'canary', format: 'markdown'}
  });
  assert.ok(!mcpCanaryRead.isError, mcpCanaryRead.content?.[0]?.text);
  assert.match(mcpCanaryRead.content[0].text, /Canary Badge docs\./);
});
