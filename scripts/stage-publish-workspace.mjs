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
 * Build the repository (`make build`) and stage every publishable package into
 * a standalone Yarn workspace whose contents look just like published npm
 * packages installed from the registry.
 *
 * Progress logs are written to stderr; the staged workspace's absolute path is
 * printed to stdout so callers can capture it:
 *
 * Staged=$(node scripts/stage-publish-workspace.mjs) packages/dev/tsdiff/target/release/tsdiff
 * get-local-api --repo-root "$staged" --output dist/branch-api rm -rf "$staged"
 *
 * Options:
 * --repo-root <dir>  Repository checkout to build and stage (default: cwd)
 * --output <dir>     Destination directory (default: a new temp dir)
 * --skip-build       Skip `make build` (use when the checkout is already built)
 * --quiet            Suppress stderr progress messages.
 */

import {createRequire} from 'node:module';
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const COPY_MODE = fs.constants.COPYFILE_FICLONE;
const PACKAGE_CONCURRENCY = 12;

function usage() {
  console.error(
    'Usage: node scripts/stage-publish-workspace.mjs [--repo-root <dir>] [--output <dir>] [--skip-build] [--quiet]'
  );
}

function parseArgs(argv) {
  const opts = {
    repoRoot: process.cwd(),
    output: null,
    skipBuild: false,
    quiet: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--skip-build') {
      opts.skipBuild = true;
    } else if (arg === '--quiet') {
      opts.quiet = true;
    } else if (arg === '--repo-root') {
      opts.repoRoot = argv[++i];
      if (!opts.repoRoot) {
        throw new Error('--repo-root requires a directory path');
      }
    } else if (arg.startsWith('--repo-root=')) {
      opts.repoRoot = arg.slice('--repo-root='.length);
    } else if (arg === '--output' || arg === '-o') {
      opts.output = argv[++i];
      if (!opts.output) {
        throw new Error(`${arg} requires a directory path`);
      }
    } else if (arg.startsWith('--output=')) {
      opts.output = arg.slice('--output='.length);
    } else if (arg === '-h' || arg === '--help') {
      usage();
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  opts.repoRoot = path.resolve(opts.repoRoot);
  if (opts.output) {
    opts.output = path.resolve(opts.output);
  }
  return opts;
}

function log(opts, message) {
  if (!opts.quiet) {
    console.error(`stage-publish-workspace: ${message}`);
  }
}

function runMakeBuild(repoRoot, opts) {
  log(opts, `running \`make build\` in ${repoRoot}`);
  const result = spawnSync('make', ['build'], {
    cwd: repoRoot,
    // Keep stdout clean for the final staged workspace path.
    stdio: ['ignore', process.stderr, process.stderr]
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`\`make build\` failed with exit code ${result.status}`);
  }
}

function readTsdiffConfig(repoRoot) {
  for (const name of ['tsdiff.json', '.tsdiff.json']) {
    const file = path.join(repoRoot, name);
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  }
  return null;
}

function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\*?]/g, '\\$&');
  const pattern = escaped
    .replace(/\\\*\\\*\//g, '(?:.*/)?')
    .replace(/\\\*\\\*/g, '.*')
    .replace(/\\\*/g, '[^/]*')
    .replace(/\\\?/g, '[^/]');
  return new RegExp(`^${pattern}$`);
}

function compileExcludeMatchers(patterns) {
  const regexes = [];
  for (const pattern of patterns) {
    regexes.push(globToRegExp(pattern));
    if (pattern.endsWith('/**')) {
      const prefix = pattern.slice(0, -3);
      if (prefix) {
        regexes.push(globToRegExp(prefix));
      }
    }
  }
  return regexes;
}

function isExcludedLocation(relLocation, matchers) {
  const normalized = relLocation.split(path.sep).join('/');
  const parts = normalized.split('/');
  for (let i = parts.length; i >= 1; i--) {
    const candidate = parts.slice(0, i).join('/');
    if (matchers.some(re => re.test(candidate))) {
      return true;
    }
  }
  return false;
}

function listWorkspaces(repoRoot) {
  const raw = execFileSync('yarn', ['workspaces', 'list', '--json'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  });
  const workspaces = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const parsed = JSON.parse(trimmed);
    if (parsed.location && parsed.location !== '.') {
      workspaces.push(parsed);
    }
  }
  return workspaces;
}

function loadPacklist(repoRoot) {
  for (const base of [path.join(repoRoot, 'package.json'), import.meta.url]) {
    try {
      const req = createRequire(base);
      const mod = req('npm-packlist');
      return typeof mod === 'function' ? mod : mod.default;
    } catch {
      // Try next resolution root.
    }
  }
  return null;
}

async function getPublishableFiles(pkg, packlist) {
  const files = await packlist({path: pkg.dir});
  return files.filter(f => f !== '.gitignore' && f !== '.npmignore');
}

function stripSourceCondition(value) {
  if (Array.isArray(value)) {
    return value.map(stripSourceCondition);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (key === 'source') {
        continue;
      }
      out[key] = stripSourceCondition(val);
    }
    return out;
  }
  return value;
}

function cleanPublishedManifest(manifest) {
  const cleaned = {...manifest};
  // Mirror prepack / publish cleanup without mutating the source checkout.
  for (const key of ['scripts', 'devDependencies', 'resolutions', 'alias', 'targets', 'source']) {
    delete cleaned[key];
  }
  if (cleaned.exports && typeof cleaned.exports === 'object') {
    cleaned.exports = stripSourceCondition(cleaned.exports);
  }
  return cleaned;
}

async function stagePackage(pkg, stagedRoot, packlist) {
  const files = await getPublishableFiles(pkg, packlist);
  const destDir = path.join(stagedRoot, 'packages', ...pkg.name.split('/'));
  await fs.promises.mkdir(destDir, {recursive: true});

  const createdDirs = new Set([destDir]);
  let wroteManifest = false;

  for (const rel of files) {
    if (rel === 'package.json') {
      wroteManifest = true;
      continue;
    }
    const src = path.join(pkg.dir, rel);
    const dst = path.join(destDir, rel);
    const parent = path.dirname(dst);
    if (!createdDirs.has(parent)) {
      await fs.promises.mkdir(parent, {recursive: true});
      createdDirs.add(parent);
    }
    const stat = await fs.promises.lstat(src);
    if (stat.isSymbolicLink()) {
      const target = await fs.promises.readlink(src);
      await fs.promises.symlink(target, dst);
    } else if (stat.isFile()) {
      await fs.promises.copyFile(src, dst, COPY_MODE);
    }
  }

  // Always write a fresh, cleaned package.json (never hardlink/mutate the repo's).
  if (wroteManifest || fs.existsSync(path.join(pkg.dir, 'package.json'))) {
    const manifest = JSON.parse(fs.readFileSync(path.join(pkg.dir, 'package.json'), 'utf8'));
    const cleaned = cleanPublishedManifest(manifest);
    await fs.promises.writeFile(
      path.join(destDir, 'package.json'),
      `${JSON.stringify(cleaned, null, 2)}\n`
    );
  }

  return files.length;
}

function readYarnPath(repoRoot) {
  const yarnrcPath = path.join(repoRoot, '.yarnrc.yml');
  if (!fs.existsSync(yarnrcPath)) {
    return null;
  }
  const text = fs.readFileSync(yarnrcPath, 'utf8');
  const match = text.match(/^yarnPath:\s*(.+)$/m);
  if (!match) {
    return null;
  }
  const rel = match[1].trim().replace(/^['"]|['"]$/g, '');
  if (!rel || !fs.existsSync(path.join(repoRoot, rel))) {
    return null;
  }
  return rel;
}

function writeWorkspaceRoot(stagedRoot, repoRoot, tsdiffConfig) {
  const rootPkg = {
    name: 'tsdiff-staged-workspace',
    private: true,
    workspaces: ['packages/*', 'packages/@*/*']
  };
  fs.writeFileSync(path.join(stagedRoot, 'package.json'), `${JSON.stringify(rootPkg, null, 2)}\n`);

  // Empty yarn.lock anchors this directory as a standalone Yarn project root.
  fs.writeFileSync(path.join(stagedRoot, 'yarn.lock'), '');

  const yarnrcLines = ['nodeLinker: node-modules'];
  const yarnPath = readYarnPath(repoRoot);
  if (yarnPath) {
    const yarnDir = path.join(repoRoot, '.yarn');
    if (fs.existsSync(yarnDir)) {
      fs.symlinkSync(yarnDir, path.join(stagedRoot, '.yarn'));
      yarnrcLines.push(`yarnPath: ${yarnPath}`);
    }
  }
  fs.writeFileSync(path.join(stagedRoot, '.yarnrc.yml'), `${yarnrcLines.join('\n')}\n`);

  if (tsdiffConfig) {
    const stagedConfig = {};
    if (Array.isArray(tsdiffConfig.pinnedPeers)) {
      stagedConfig.pinnedPeers = tsdiffConfig.pinnedPeers;
    }
    if (typeof tsdiffConfig.allowFailures === 'boolean') {
      stagedConfig.allowFailures = tsdiffConfig.allowFailures;
    }
    if (Object.keys(stagedConfig).length > 0) {
      fs.writeFileSync(
        path.join(stagedRoot, 'tsdiff.json'),
        `${JSON.stringify(stagedConfig, null, 2)}\n`
      );
    }
  }
}

function linkNodeModules(stagedRoot, repoRoot, stagedNames, allWorkspaceNames) {
  const stagedNm = path.join(stagedRoot, 'node_modules');
  fs.mkdirSync(stagedNm, {recursive: true});

  // 1. Link every staged workspace package into node_modules/<name> using
  // relative symlinks, matching Yarn's nodeLinker: node-modules layout.
  for (const name of stagedNames) {
    const parts = name.split('/');
    const linkPath = path.join(stagedNm, ...parts);
    fs.mkdirSync(path.dirname(linkPath), {recursive: true});
    const up = '../'.repeat(parts.length);
    const target = path.join(up, 'packages', ...parts);
    fs.symlinkSync(target, linkPath);
  }

  // 2. Link external (non-workspace) packages from the repo's node_modules so
  // third-party dependencies and peer dependencies resolve without network.
  const repoNm = path.join(repoRoot, 'node_modules');
  if (!fs.existsSync(repoNm)) {
    return;
  }

  for (const entry of fs.readdirSync(repoNm, {withFileTypes: true})) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    if (entry.name.startsWith('@')) {
      const scopeSrc = path.join(repoNm, entry.name);
      if (!fs.statSync(scopeSrc).isDirectory()) {
        continue;
      }
      const scopeDst = path.join(stagedNm, entry.name);
      for (const pkgEntry of fs.readdirSync(scopeSrc, {withFileTypes: true})) {
        if (pkgEntry.name.startsWith('.')) {
          continue;
        }
        const fullName = `${entry.name}/${pkgEntry.name}`;
        if (allWorkspaceNames.has(fullName)) {
          continue;
        }
        fs.mkdirSync(scopeDst, {recursive: true});
        const dst = path.join(scopeDst, pkgEntry.name);
        if (!fs.existsSync(dst)) {
          fs.symlinkSync(path.join(scopeSrc, pkgEntry.name), dst);
        }
      }
    } else {
      if (allWorkspaceNames.has(entry.name)) {
        continue;
      }
      const dst = path.join(stagedNm, entry.name);
      if (!fs.existsSync(dst)) {
        fs.symlinkSync(path.join(repoNm, entry.name), dst);
      }
    }
  }
}

async function runPool(items, concurrency, worker) {
  let index = 0;
  const results = new Array(items.length);
  const runners = Array.from({length: Math.min(concurrency, items.length)}, async () => {
    while (true) {
      const current = index++;
      if (current >= items.length) {
        break;
      }
      results[current] = await worker(items[current]);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const startedAt = Date.now();

  if (!opts.skipBuild) {
    runMakeBuild(opts.repoRoot, opts);
  }

  const tsdiffConfig = readTsdiffConfig(opts.repoRoot);
  const excludeGlobs = tsdiffConfig?.exclude ?? ['packages/dev/**'];
  const excludeMatchers = compileExcludeMatchers(excludeGlobs);

  const allWorkspaces = listWorkspaces(opts.repoRoot);
  const allWorkspaceNames = new Set(allWorkspaces.map(w => w.name));

  const publishable = [];
  for (const ws of allWorkspaces) {
    if (isExcludedLocation(ws.location, excludeMatchers)) {
      continue;
    }
    const dir = path.join(opts.repoRoot, ws.location);
    const manifestPath = path.join(dir, 'package.json');
    if (!fs.existsSync(manifestPath)) {
      continue;
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (manifest.private) {
      continue;
    }
    publishable.push({
      name: manifest.name || ws.name,
      location: ws.location,
      dir
    });
  }

  if (publishable.length === 0) {
    throw new Error(`No publishable workspace packages found in ${opts.repoRoot}`);
  }

  let stagedRoot;
  if (opts.output) {
    fs.rmSync(opts.output, {recursive: true, force: true});
    fs.mkdirSync(opts.output, {recursive: true});
    stagedRoot = opts.output;
  } else {
    stagedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tsdiff-workspace-'));
  }

  log(opts, `staging ${publishable.length} publishable packages into ${stagedRoot}`);
  const packlist = loadPacklist(opts.repoRoot);
  if (!packlist) {
    throw new Error(
      'Unable to resolve `npm-packlist`. Run `yarn install` before staging packages.'
    );
  }
  const counts = await runPool(publishable, PACKAGE_CONCURRENCY, pkg =>
    stagePackage(pkg, stagedRoot, packlist)
  );
  const totalFiles = counts.reduce((sum, n) => sum + n, 0);

  writeWorkspaceRoot(stagedRoot, opts.repoRoot, tsdiffConfig);
  linkNodeModules(
    stagedRoot,
    opts.repoRoot,
    publishable.map(p => p.name),
    allWorkspaceNames
  );

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(2);
  log(opts, `staged ${publishable.length} packages (${totalFiles} files) in ${elapsed}s`);

  // Print only the staged directory path to stdout for callers to capture.
  process.stdout.write(`${stagedRoot}\n`);
}

main().catch(err => {
  console.error(`stage-publish-workspace: ${err.message}`);
  process.exit(1);
});
