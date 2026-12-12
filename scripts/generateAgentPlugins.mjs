#!/usr/bin/env node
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

/**
 * Generates and validates Agent Skills & multi-surface Agent Plugin bundles: -
 * `packages/dev/agent-docs-core/skills/{react-spectrum-s2,react-aria}/SKILL.md` -
 * `plugins/react-spectrum` (Recommended lightweight CLI-skill bundle — NO MCP process) -
 * `plugins/react-aria` (Recommended lightweight CLI-skill bundle — NO MCP process) -
 * `plugins/react-spectrum-mcp` (Optional MCP-enabled bundle for clients without shell execution) -
 * `plugins/react-aria-mcp` (Optional MCP-enabled bundle for clients without shell execution) -
 * `.claude-plugin/marketplace.json` (Multi-plugin catalog manifest at the repo root, so
 * `/plugin marketplace add adobe/react-spectrum` can discover it)
 */

import {execFileSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
// The marketplace lives at `<root>/.claude-plugin/marketplace.json`, beside the `plugins/` directory.
const marketplacePathFor = pluginsRoot =>
  path.join(path.dirname(pluginsRoot), '.claude-plugin', 'marketplace.json');
// Keys accepted by Claude Code's marketplace schema (`claude plugin validate`).
const MARKETPLACE_ROOT_KEYS = new Set(['$schema', 'name', 'owner', 'metadata', 'plugins']);
const MARKETPLACE_PLUGIN_KEYS = new Set([
  'name',
  'source',
  'description',
  'version',
  'author',
  'homepage',
  'repository',
  'license',
  'keywords',
  'category',
  'tags',
  'strict',
  'commands',
  'agents',
  'hooks',
  'mcpServers',
  'lspServers'
]);

async function loadSkillsContentModule() {
  const sourcePath = path.join(REPO_ROOT, 'packages/dev/agent-docs-core/src/skillsContent.ts');
  const compiledCandidate = path.join(
    REPO_ROOT,
    'packages/dev/cli/s2/dist/agent-docs-core/src/skillsContent.js'
  );
  const needsBuild =
    !fs.existsSync(compiledCandidate) ||
    (fs.existsSync(sourcePath) &&
      fs.statSync(sourcePath).mtimeMs > fs.statSync(compiledCandidate).mtimeMs);
  if (needsBuild) {
    execFileSync('yarn', ['build:cli'], {cwd: REPO_ROOT, stdio: 'inherit'});
  }
  const mtimeTag = Math.floor(fs.statSync(compiledCandidate).mtimeMs);
  return import(`${pathToFileURL(compiledCandidate).href}?v=${mtimeTag}`);
}

function readPkgVersion(relPkgJsonPath) {
  const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, relPkgJsonPath), 'utf8'));
  return raw.version || '0.1.0';
}

function writeTextFile(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), {recursive: true});
  fs.writeFileSync(filePath, text, 'utf8');
}

function createPluginBundleConfig({
  pluginDirName,
  pluginName,
  version,
  description,
  skillName,
  skillMarkdown,
  homepage,
  keywords,
  mcpServer
}) {
  const baseManifest = {
    name: pluginName,
    version,
    description,
    author: {
      name: 'Adobe',
      url: 'https://www.adobe.com'
    },
    homepage,
    repository: 'https://github.com/adobe/react-spectrum',
    license: 'Apache-2.0',
    keywords,
    skills: './skills/'
  };

  if (mcpServer) {
    baseManifest.mcpServers = './mcp.json';
  }

  return {
    pluginDirName,
    pluginName,
    skillName,
    skillMarkdown,
    portableManifest: baseManifest,
    claudeManifest: {...baseManifest},
    mcpConfig: mcpServer
      ? {
          mcpServers: {
            [mcpServer.id]: {
              command: mcpServer.command,
              args: mcpServer.args
            }
          }
        }
      : null,
    readmeMarkdown: [
      `# ${pluginName}`,
      '',
      description,
      '',
      mcpServer
        ? [
            '## Bundle Type: Optional MCP + Skill Bundle',
            '',
            `Starts \`${mcpServer.args[mcpServer.args.length - 1]}\` over stdio and installs the \`${skillName}\` skill.`,
            'Use this bundle in MCP-only hosts or environments where shell execution is restricted.',
            `For CLI-capable coding agents (Claude Code, GitHub Copilot CLI, OpenAI Codex CLI, Cursor), prefer the lightweight CLI-only plugin (\`${pluginDirName.replace(/-mcp$/, '')}\`) so no idle MCP server process runs in the background.`
          ].join('\n')
        : [
            '## Bundle Type: Recommended Lightweight CLI-Skill Plugin',
            '',
            `Installs only the evergreen \`${skillName}\` skill (\`SKILL.md\`) with **zero background MCP process** and **zero bundled reference bloat**.`,
            'The skill teaches agents to resolve exact workspace package versions and batch-read documentation via the CLI.'
          ].join('\n'),
      ''
    ].join('\n')
  };
}

export async function generateAllAgentPlugins({
  pluginsOutRoot = path.join(REPO_ROOT, 'plugins'),
  coreSkillsOutRoot = path.join(REPO_ROOT, 'packages/dev/agent-docs-core/skills'),
  marketplaceOutPath = marketplacePathFor(pluginsOutRoot)
} = {}) {
  const {EVERGREEN_SKILL_METADATA, getEvergreenSkillMarkdown} = await loadSkillsContentModule();
  const s2CliSkillMd = getEvergreenSkillMarkdown('s2', 'cli');
  const racCliSkillMd = getEvergreenSkillMarkdown('rac', 'cli');
  const s2McpSkillMd = getEvergreenSkillMarkdown('s2', 'mcp');
  const racMcpSkillMd = getEvergreenSkillMarkdown('rac', 'mcp');

  const s2CliVersion = readPkgVersion('packages/dev/cli/s2/package.json');
  const racCliVersion = readPkgVersion('packages/dev/cli/react-aria/package.json');
  const s2McpVersion = readPkgVersion('packages/dev/mcp/s2/package.json');
  const racMcpVersion = readPkgVersion('packages/dev/mcp/react-aria/package.json');

  // 1. Canonical evergreen SKILL.md files in `packages/dev/agent-docs-core/skills/`
  writeTextFile(
    path.join(coreSkillsOutRoot, EVERGREEN_SKILL_METADATA.s2.name, 'SKILL.md'),
    s2CliSkillMd
  );
  writeTextFile(
    path.join(coreSkillsOutRoot, EVERGREEN_SKILL_METADATA.rac.name, 'SKILL.md'),
    racCliSkillMd
  );

  // 2. Four separated plugin bundles (2 lightweight CLI-only + 2 optional MCP-enabled)
  const bundles = [
    createPluginBundleConfig({
      pluginDirName: 'react-spectrum',
      pluginName: 'react-spectrum',
      version: s2CliVersion,
      description:
        'Version-matched React Spectrum S2 documentation, APIs, tokens, and icons via @react-spectrum/cli (lightweight skill, no background MCP server).',
      skillName: EVERGREEN_SKILL_METADATA.s2.name,
      skillMarkdown: s2CliSkillMd,
      homepage: 'https://react-spectrum.adobe.com',
      keywords: ['react-spectrum', 'spectrum-2', 'adobe', 'design-system', 'react', 'cli'],
      mcpServer: null
    }),
    createPluginBundleConfig({
      pluginDirName: 'react-aria',
      pluginName: 'react-aria',
      version: racCliVersion,
      description:
        'Version-matched React Aria Components, hooks, React Stately, and @internationalized/* documentation and APIs via @react-aria/cli (lightweight skill, no background MCP server).',
      skillName: EVERGREEN_SKILL_METADATA.rac.name,
      skillMarkdown: racCliSkillMd,
      homepage: 'https://react-aria.adobe.com',
      keywords: ['react-aria', 'accessibility', 'adobe', 'aria', 'react', 'cli'],
      mcpServer: null
    }),
    createPluginBundleConfig({
      pluginDirName: 'react-spectrum-mcp',
      pluginName: 'react-spectrum-mcp',
      version: s2McpVersion,
      description:
        'Optional MCP-enabled bundle for React Spectrum S2 (@react-spectrum/mcp + evergreen skill) for clients without shell execution.',
      skillName: EVERGREEN_SKILL_METADATA.s2.name,
      skillMarkdown: s2McpSkillMd,
      homepage: 'https://react-spectrum.adobe.com',
      keywords: ['react-spectrum', 'spectrum-2', 'adobe', 'mcp', 'design-system'],
      mcpServer: {
        id: 'react-spectrum',
        command: 'npx',
        args: ['-y', '@react-spectrum/mcp@latest']
      }
    }),
    createPluginBundleConfig({
      pluginDirName: 'react-aria-mcp',
      pluginName: 'react-aria-mcp',
      version: racMcpVersion,
      description:
        'Optional MCP-enabled bundle for React Aria (@react-aria/mcp + evergreen skill) for clients without shell execution.',
      skillName: EVERGREEN_SKILL_METADATA.rac.name,
      skillMarkdown: racMcpSkillMd,
      homepage: 'https://react-aria.adobe.com',
      keywords: ['react-aria', 'accessibility', 'adobe', 'mcp', 'aria'],
      mcpServer: {
        id: 'react-aria',
        command: 'npx',
        args: ['-y', '@react-aria/mcp@latest']
      }
    })
  ];

  fs.rmSync(pluginsOutRoot, {recursive: true, force: true});
  fs.mkdirSync(pluginsOutRoot, {recursive: true});

  const jsonFiles = [];
  const writeJsonFile = (filePath, value) => {
    writeTextFile(filePath, JSON.stringify(value, null, 2) + '\n');
    jsonFiles.push(path.resolve(filePath));
  };

  for (const bundle of bundles) {
    const dir = path.join(pluginsOutRoot, bundle.pluginDirName);
    writeJsonFile(path.join(dir, 'plugin.json'), bundle.portableManifest);
    writeJsonFile(path.join(dir, '.claude-plugin', 'plugin.json'), bundle.claudeManifest);
    writeTextFile(path.join(dir, 'skills', bundle.skillName, 'SKILL.md'), bundle.skillMarkdown);
    writeTextFile(path.join(dir, 'README.md'), bundle.readmeMarkdown);
    if (bundle.mcpConfig) {
      writeJsonFile(path.join(dir, 'mcp.json'), bundle.mcpConfig);
    }
  }

  // Sources are relative to the marketplace root (the repo root), where `.claude-plugin/` lives.
  writeJsonFile(marketplaceOutPath, {
    name: 'adobe-react-spectrum-plugins',
    owner: {
      name: 'Adobe',
      url: 'https://github.com/adobe/react-spectrum'
    },
    metadata: {
      description:
        'Version-matched documentation, APIs, and styling tools for React Spectrum S2 and React Aria, as CLI skills or MCP servers.'
    },
    plugins: bundles.map(b => ({
      name: b.pluginName,
      source: `./${path.basename(pluginsOutRoot)}/${b.pluginDirName}`,
      description: b.portableManifest.description,
      version: b.portableManifest.version
    }))
  });

  execFileSync('yarn', ['format', ...jsonFiles], {cwd: REPO_ROOT, stdio: 'pipe'});

  const validation = validateGeneratedPlugins(pluginsOutRoot, marketplaceOutPath);
  if (!validation.ok) {
    throw new Error(`Plugin validation failed:\n  - ${validation.errors.join('\n  - ')}`);
  }

  return {bundles: bundles.map(b => b.pluginDirName), validation};
}

function collectRelativeFiles(rootDir) {
  if (!fs.existsSync(rootDir)) {
    return new Map();
  }
  const files = new Map();
  const walk = rel => {
    const abs = rel ? path.join(rootDir, rel) : rootDir;
    for (const entry of fs.readdirSync(abs, {withFileTypes: true})) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(childRel);
      } else if (entry.isFile()) {
        files.set(childRel, fs.readFileSync(path.join(rootDir, childRel), 'utf8'));
      }
    }
  };
  walk('');
  return files;
}

function diffFileMaps(label, actualMap, expectedMap) {
  const diffs = [];
  for (const [relPath, expectedContent] of expectedMap.entries()) {
    if (!actualMap.has(relPath)) {
      diffs.push(`${label}/${relPath}: missing generated file`);
    } else if (actualMap.get(relPath) !== expectedContent) {
      diffs.push(`${label}/${relPath}: content is out of date with generator`);
    }
  }
  for (const relPath of actualMap.keys()) {
    if (!expectedMap.has(relPath)) {
      diffs.push(`${label}/${relPath}: unexpected stale file not produced by generator`);
    }
  }
  return diffs;
}

/**
 * Verifies both structural plugin invariants AND that committed `plugins/**` and
 * `packages/dev/agent-docs-core/skills/**` exactly match freshly generated output.
 */
export async function checkGeneratedPluginsFreshness({
  pluginsRoot = path.join(REPO_ROOT, 'plugins'),
  coreSkillsRoot = path.join(REPO_ROOT, 'packages/dev/agent-docs-core/skills'),
  marketplacePath = marketplacePathFor(pluginsRoot)
} = {}) {
  const validation = validateGeneratedPlugins(pluginsRoot, marketplacePath);
  const errors = [...validation.errors];

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-plugin-check-'));
  try {
    const expectedPluginsRoot = path.join(tmpDir, 'plugins');
    const expectedSkillsRoot = path.join(tmpDir, 'skills');
    const expectedMarketplacePath = marketplacePathFor(expectedPluginsRoot);
    await generateAllAgentPlugins({
      pluginsOutRoot: expectedPluginsRoot,
      coreSkillsOutRoot: expectedSkillsRoot
    });

    // A missing marketplace is already reported by validateGeneratedPlugins.
    if (
      fs.existsSync(marketplacePath) &&
      fs.readFileSync(marketplacePath, 'utf8') !== fs.readFileSync(expectedMarketplacePath, 'utf8')
    ) {
      errors.push('.claude-plugin/marketplace.json: content is out of date with generator');
    }

    errors.push(
      ...diffFileMaps(
        'plugins',
        collectRelativeFiles(pluginsRoot),
        collectRelativeFiles(expectedPluginsRoot)
      ),
      ...diffFileMaps(
        'packages/dev/agent-docs-core/skills',
        collectRelativeFiles(coreSkillsRoot),
        collectRelativeFiles(expectedSkillsRoot)
      )
    );
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }

  return {ok: errors.length === 0, errors};
}

/**
 * Multi-surface validation across Agent Plugins 1.0, GitHub Copilot CLI, OpenAI Codex CLI, and
 * Claude Code plugin conventions, including duplicate-MCP prevention and version-neutrality
 * checks.
 */
export function validateGeneratedPlugins(
  pluginsRoot = path.join(REPO_ROOT, 'plugins'),
  marketplacePath = marketplacePathFor(pluginsRoot)
) {
  const errors = [];
  const expectedBundles = [
    {dir: 'react-spectrum', expectsMcp: false, skill: 'react-spectrum-s2'},
    {dir: 'react-aria', expectsMcp: false, skill: 'react-aria'},
    {dir: 'react-spectrum-mcp', expectsMcp: true, skill: 'react-spectrum-s2'},
    {dir: 'react-aria-mcp', expectsMcp: true, skill: 'react-aria'}
  ];

  // Banned version-sensitive implementation phrases in evergreen SKILL.md
  const bannedVersionSensitivePatterns = [
    {
      re: /from\s+['"]@react-spectrum\/s2\/\w+['"]/,
      reason: 'Evergreen SKILL.md must not hardcode S2 subpath import conventions'
    },
    {
      re: /Every control needs a visible <Label>/i,
      reason: 'Evergreen SKILL.md must not hardcode version-sensitive <Label> rules'
    },
    {
      re: /static values only/i,
      reason: 'Evergreen SKILL.md must not hardcode simplified style-macro rules'
    }
  ];

  for (const spec of expectedBundles) {
    const bundleDir = path.join(pluginsRoot, spec.dir);
    const portablePath = path.join(bundleDir, 'plugin.json');
    const claudePath = path.join(bundleDir, '.claude-plugin', 'plugin.json');
    const mcpPath = path.join(bundleDir, 'mcp.json');
    const dotMcpPath = path.join(bundleDir, '.mcp.json');
    const skillPath = path.join(bundleDir, 'skills', spec.skill, 'SKILL.md');

    if (!fs.existsSync(portablePath)) {
      errors.push(`${spec.dir}: missing portable plugin.json`);
      continue;
    }
    if (!fs.existsSync(claudePath)) {
      errors.push(`${spec.dir}: missing .claude-plugin/plugin.json`);
      continue;
    }
    if (!fs.existsSync(skillPath)) {
      errors.push(`${spec.dir}: missing skills/${spec.skill}/SKILL.md`);
      continue;
    }

    const portable = JSON.parse(fs.readFileSync(portablePath, 'utf8'));
    const claude = JSON.parse(fs.readFileSync(claudePath, 'utf8'));

    if (!/^[a-z0-9-]+$/.test(portable.name || '') || portable.name !== claude.name) {
      errors.push(`${spec.dir}: plugin name mismatch or invalid kebab-case identifier`);
    }
    if (portable.skills !== './skills/' || claude.skills !== './skills/') {
      errors.push(`${spec.dir}: both manifests must resolve './skills/' from plugin root`);
    }

    // Ensure zero reference file bloat in plugin skills
    const skillEntries = fs.readdirSync(path.dirname(skillPath));
    if (skillEntries.length !== 1 || skillEntries[0] !== 'SKILL.md') {
      errors.push(
        `${spec.dir}: expected single-file SKILL.md only, found: ${skillEntries.join(', ')}`
      );
    }

    const skillContent = fs.readFileSync(skillPath, 'utf8');
    if (!skillContent.startsWith(`---\nname: "${spec.skill}"\n`)) {
      errors.push(`${spec.dir}: SKILL.md missing required YAML frontmatter name "${spec.skill}"`);
    }
    for (const rule of bannedVersionSensitivePatterns) {
      if (rule.re.test(skillContent)) {
        errors.push(`${spec.dir}: ${rule.reason}`);
      }
    }

    if (!spec.expectsMcp) {
      // CLI-only bundles MUST NOT start any MCP server on any host!
      if (
        portable.mcpServers ||
        claude.mcpServers ||
        fs.existsSync(mcpPath) ||
        fs.existsSync(dotMcpPath)
      ) {
        errors.push(`${spec.dir}: CLI-only plugin bundle must not include mcpServers or mcp.json`);
      }
    } else {
      // MCP-enabled bundles must point both manifests to the exact same `./mcp.json` and NOT also have `.mcp.json` (which would auto-register a second copy in Claude Code!)
      if (fs.existsSync(dotMcpPath)) {
        errors.push(
          `${spec.dir}: must not contain both mcp.json and .mcp.json (causes duplicate MCP server registration)`
        );
      }
      if (portable.mcpServers !== './mcp.json' || claude.mcpServers !== './mcp.json') {
        errors.push(`${spec.dir}: both manifests must reference './mcp.json' identically`);
      }
      if (!fs.existsSync(mcpPath)) {
        errors.push(`${spec.dir}: missing mcp.json`);
      } else {
        const mcpJson = JSON.parse(fs.readFileSync(mcpPath, 'utf8'));
        const serverIds = Object.keys(mcpJson.mcpServers || {});
        if (serverIds.length !== 1) {
          errors.push(`${spec.dir}: expected exactly 1 MCP server entry in mcp.json`);
        }
      }
    }
  }

  if (!fs.existsSync(marketplacePath)) {
    errors.push('missing .claude-plugin/marketplace.json');
  } else {
    errors.push(...validateMarketplace(marketplacePath, pluginsRoot, expectedBundles));
  }

  return {ok: errors.length === 0, errors};
}

function validateMarketplace(marketplacePath, pluginsRoot, expectedBundles) {
  const errors = [];
  let marketplace;
  try {
    marketplace = JSON.parse(fs.readFileSync(marketplacePath, 'utf8'));
  } catch (err) {
    return [`marketplace.json: invalid JSON (${err.message})`];
  }
  for (const key of Object.keys(marketplace)) {
    if (!MARKETPLACE_ROOT_KEYS.has(key)) {
      errors.push(`marketplace.json: unrecognized key '${key}'`);
    }
  }
  if (typeof marketplace.owner?.name !== 'string') {
    errors.push('marketplace.json: owner.name is required');
  }
  const plugins = Array.isArray(marketplace.plugins) ? marketplace.plugins : [];
  const marketplaceRoot = path.dirname(path.dirname(marketplacePath));
  for (const plugin of plugins) {
    for (const key of Object.keys(plugin)) {
      if (!MARKETPLACE_PLUGIN_KEYS.has(key)) {
        errors.push(`marketplace.json: plugin '${plugin.name}' has unrecognized key '${key}'`);
      }
    }
    if (typeof plugin.source !== 'string' || !plugin.source.startsWith('./')) {
      errors.push(`marketplace.json: plugin '${plugin.name}' source must be a './' relative path`);
      continue;
    }
    const expectedDir = path.join(pluginsRoot, path.basename(plugin.source));
    if (path.resolve(marketplaceRoot, plugin.source) !== path.resolve(expectedDir)) {
      errors.push(
        `marketplace.json: plugin '${plugin.name}' source '${plugin.source}' does not point to ${path.relative(marketplaceRoot, expectedDir)}`
      );
    }
  }
  for (const spec of expectedBundles) {
    if (!plugins.some(p => typeof p.source === 'string' && path.basename(p.source) === spec.dir)) {
      errors.push(`marketplace.json: missing entry for plugins/${spec.dir}`);
    }
  }
  return errors;
}

async function main() {
  const checkOnly = process.argv.includes('--check');
  if (checkOnly) {
    const res = await checkGeneratedPluginsFreshness();
    if (!res.ok) {
      console.error(
        `Agent plugin validation/freshness check failed:\n  - ${res.errors.join('\n  - ')}\nRun 'yarn generate:plugins' to regenerate.`
      );
      process.exit(1);
    }
    console.log(
      'Validated all 4 agent plugin bundles and verified generated files are up to date.'
    );
    return;
  }

  const res = await generateAllAgentPlugins();
  console.log(
    `Generated and validated ${res.bundles.length} plugin bundles (${res.bundles.join(', ')}).`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
