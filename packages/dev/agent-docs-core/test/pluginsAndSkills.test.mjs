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
  createCliRunner,
  getCliBin,
  getSnapshotSource,
  loadGeneratePlugins,
  makeTempDir,
  REPO_ROOT
} from './helpers.mjs';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';

const SNAPSHOT_SOURCE = getSnapshotSource();

test('every CLI command documented in the generated SKILL.md files parses and runs', t => {
  const s2Bin = getCliBin('s2');
  const raBin = getCliBin('react-aria');
  const bins = {
    'npx -y @react-spectrum/cli@latest': s2Bin,
    'npx -y @react-aria/cli@latest': raBin,
    spectrum: s2Bin,
    'react-aria': raBin
  };
  const tmpCache = makeTempDir(t, 'rsp-test-skill-cache-');
  const env = {
    ...process.env,
    RSP_AGENT_DOCS_SNAPSHOT_SOURCE: SNAPSHOT_SOURCE,
    RSP_AGENT_DOCS_CACHE_DIR: tmpCache
  };

  const skillsDir = path.join(REPO_ROOT, 'packages/dev/agent-docs-core/skills');
  let count = 0;
  for (const skill of fs.readdirSync(skillsDir)) {
    const md = fs.readFileSync(path.join(skillsDir, skill, 'SKILL.md'), 'utf8');
    for (const line of md.split('\n')) {
      const bin = Object.keys(bins).find(b => line.startsWith(`${b} `));
      if (!bin) {
        continue;
      }
      const args = (line.slice(bin.length).match(/"[^"]*"|\S+/g) || [])
        .map(a => a.replace(/^"|"$/g, ''))
        .map(a => (a === '<app-dir>' ? REPO_ROOT : a === '<path>' ? tmpCache : a));
      const stdout = execFileSync(
        process.execPath,
        [bins[bin], ...args, '--version', 'latest', '--json'],
        {cwd: REPO_ROOT, env, encoding: 'utf8'}
      );
      const results = args[0] === 'read' ? JSON.parse(stdout).results : [];
      for (const result of results) {
        assert.ok(result.ok, `${line}: ${result.requestedId} -> ${result.error?.code}`);
      }
      const guidance = results.find(
        result => result.requestedId === 's2:guide/implementation-guidance'
      );
      if (guidance) {
        assert.ok(
          guidance.entry.sections.length > 0,
          'Skill must include implementation guidance sections'
        );
        assert.ok(guidance.entry.sections.some(section => section.heading === 'Styling'));
      }
      count++;
    }
  }
  assert.ok(count >= 10, `Expected to exercise SKILL.md commands, ran ${count}`);
});

test('validateGeneratedPlugins enforces CLI vs MCP separation, duplicate-server prevention, and version-neutral SKILL.md', async t => {
  const {checkGeneratedPluginsFreshness, generateAllAgentPlugins, validateGeneratedPlugins} =
    await loadGeneratePlugins();
  const tmp = makeTempDir(t, 'rsp-test-plugins-');
  const pluginsDir = path.join(tmp, 'plugins');
  const skillsDir = path.join(tmp, 'skills');

  const generated = await generateAllAgentPlugins({
    pluginsOutRoot: pluginsDir,
    coreSkillsOutRoot: skillsDir
  });
  assert.equal(generated.validation.ok, true);
  const manifests = fs
    .readdirSync(pluginsDir, {recursive: true})
    .filter(file => file.endsWith('.json'))
    .map(file => path.join(pluginsDir, file));
  execFileSync('yarn', ['format:check', ...manifests], {cwd: REPO_ROOT});

  // Negative check 1: adding `.mcp.json` alongside `mcp.json` in an MCP bundle fails validation
  fs.writeFileSync(path.join(pluginsDir, 'react-spectrum-mcp/.mcp.json'), '{"mcpServers":{}}');
  const dupCheck = validateGeneratedPlugins(pluginsDir);
  assert.equal(dupCheck.ok, false);
  assert.ok(dupCheck.errors.some(e => e.includes('duplicate MCP server')));
  fs.rmSync(path.join(pluginsDir, 'react-spectrum-mcp/.mcp.json'));

  // Negative check 2: adding `mcp.json` to CLI-only bundle fails validation
  fs.writeFileSync(path.join(pluginsDir, 'react-spectrum/mcp.json'), '{"mcpServers":{}}');
  const cliLeakCheck = validateGeneratedPlugins(pluginsDir);
  assert.equal(cliLeakCheck.ok, false);
  assert.ok(cliLeakCheck.errors.some(e => e.includes('CLI-only plugin bundle must not include')));
  fs.rmSync(path.join(pluginsDir, 'react-spectrum/mcp.json'));

  // Negative check 3: leaking version-sensitive subpath import rule into SKILL.md fails validation
  const skillPath = path.join(pluginsDir, 'react-spectrum/skills/react-spectrum-s2/SKILL.md');
  const origSkill = fs.readFileSync(skillPath, 'utf8');
  fs.writeFileSync(skillPath, origSkill + "\nImport from '@react-spectrum/s2/ComboBox'\n");
  const leakCheck = validateGeneratedPlugins(pluginsDir);
  assert.equal(leakCheck.ok, false);
  assert.ok(leakCheck.errors.some(e => e.includes('subpath import')));
  fs.writeFileSync(skillPath, origSkill);

  // Freshness check: passes when matching generator output, fails on drift or extra stale files
  const freshCheck = await checkGeneratedPluginsFreshness({
    pluginsRoot: pluginsDir,
    coreSkillsRoot: skillsDir
  });
  assert.equal(freshCheck.ok, true);

  fs.writeFileSync(skillPath, origSkill + '\n<!-- stale drift -->\n');
  const driftedCheck = await checkGeneratedPluginsFreshness({
    pluginsRoot: pluginsDir,
    coreSkillsRoot: skillsDir
  });
  assert.equal(driftedCheck.ok, false);
  assert.ok(driftedCheck.errors.some(e => e.includes('out of date with generator')));
  fs.writeFileSync(skillPath, origSkill);

  fs.writeFileSync(path.join(pluginsDir, 'react-spectrum/stale.txt'), 'stale');
  const extraCheck = await checkGeneratedPluginsFreshness({
    pluginsRoot: pluginsDir,
    coreSkillsRoot: skillsDir
  });
  assert.equal(extraCheck.ok, false);
  assert.ok(extraCheck.errors.some(e => e.includes('unexpected stale file')));
});

test('Evergreen SKILL.md variants (CLI vs MCP) and extracted guides include task triggers, MCP-first tools, and resolved links', t => {
  const s2CliSkill = fs.readFileSync(
    path.join(REPO_ROOT, 'plugins/react-spectrum/skills/react-spectrum-s2/SKILL.md'),
    'utf8'
  );
  const s2McpSkill = fs.readFileSync(
    path.join(REPO_ROOT, 'plugins/react-spectrum-mcp/skills/react-spectrum-s2/SKILL.md'),
    'utf8'
  );
  const racCliSkill = fs.readFileSync(
    path.join(REPO_ROOT, 'plugins/react-aria/skills/react-aria/SKILL.md'),
    'utf8'
  );
  const racMcpSkill = fs.readFileSync(
    path.join(REPO_ROOT, 'plugins/react-aria-mcp/skills/react-aria/SKILL.md'),
    'utf8'
  );

  for (const skill of [s2CliSkill, s2McpSkill]) {
    assert.match(skill, /s2:guide\/figma-to-s2/);
    assert.match(skill, /s2:guide\/creating-custom-components/);
    assert.match(skill, /s2:guide\/test-utils-guidance/);
    assert.match(skill, /\.d\.ts/);
    assert.doesNotMatch(skill, /follow returned guidance verbatim/i);
  }

  for (const skill of [racCliSkill, racMcpSkill]) {
    assert.match(skill, /rac:styling/);
    assert.match(skill, /rac:guide\/test-utils-guidance/);
    assert.doesNotMatch(skill, /decision guide.*rac:collections|rac:collections.*decision guide/i);
    assert.match(skill, /\.d\.ts/);
  }

  assert.equal([...s2CliSkill.matchAll(/--cwd <app-dir>/g)].length, 1);
  assert.equal([...racCliSkill.matchAll(/--cwd <app-dir>/g)].length, 1);

  assert.match(s2McpSkill, /check_s2_styles/);
  assert.doesNotMatch(s2McpSkill, /```sh/);
  assert.doesNotMatch(racMcpSkill, /```sh/);
  assert.doesNotMatch(racMcpSkill, /check_s2_styles/);

  const run = createCliRunner(t);
  const guideList = JSON.parse(run('list', '--kind', 'guide', '--json'));
  const implGuide = guideList.entries.find(e => e.id === 's2:guide/implementation-guidance');
  assert.equal(implGuide?.title, 'Implementation Guidance');
  for (const entry of guideList.entries) {
    assert.doesNotMatch(
      entry.description || '',
      /\{\{(guidesBase|componentsBase|testingBase)\}\}/,
      `Guide catalog description leaked template variable in ${entry.id}: ${entry.description}`
    );
  }
  const customCompMd = run('read', 's2:guide/creating-custom-components');
  assert.doesNotMatch(customCompMd, /\{\{(guidesBase|componentsBase|testingBase)\}\}/);
  assert.match(customCompMd, /s2:styling/);
});

test('CLI SDK entrypoints export only the curated public API without internal helpers', async () => {
  const s2Sdk = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/cli/s2/src/sdk.js')).href
  );
  const racSdk = await import(
    pathToFileURL(
      path.join(REPO_ROOT, 'packages/dev/cli/react-aria/dist/cli/react-aria/src/sdk.js')
    ).href
  );

  for (const sdk of [s2Sdk, racSdk]) {
    for (const expected of [
      'resolveWorkspace',
      'searchDocs',
      'listDocs',
      'listVersions',
      'readDocs',
      'queryApi',
      'queryApis',
      'diffDocs',
      'prefetchDocs',
      'getCapabilityManifest'
    ]) {
      assert.equal(typeof sdk[expected], 'function', `Expected SDK export ${expected}`);
    }
    for (const internal of [
      'runAgentDocsCli',
      'unpackTarGzBufferToDir',
      'getEvergreenSkillMarkdown',
      'parseLockfilesInWorkspace',
      'readPackageVersion'
    ]) {
      assert.equal(sdk[internal], undefined, `Internal helper ${internal} leaked from SDK`);
    }
  }

  assert.equal(typeof s2Sdk.queryTokens, 'function');
  assert.equal(typeof s2Sdk.queryIcons, 'function');
  assert.equal(racSdk.queryTokens, undefined);
  assert.equal(racSdk.queryIcons, undefined);
});
