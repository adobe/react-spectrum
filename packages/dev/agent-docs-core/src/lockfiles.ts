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

import fs from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import YAML from 'yaml';

export interface LockfileResolutionResult {
  lockfilePath: string;
  lockfileKind: 'npm' | 'yarn-berry' | 'yarn-classic' | 'pnpm' | 'unsupported';
  workspacePackages: Record<string, string>;
  nestedPackages: Record<string, Record<string, string>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePosixRel(rootDir: string, targetDir: string): string {
  const rel = path.relative(rootDir, targetDir).replace(/\\/g, '/');
  return rel === '' ? '.' : rel;
}

function stripPeerSuffix(rawSpec: string): string {
  const cleaned = rawSpec.trim().replace(/^['"]|['"]$/g, '');
  const parenIdx = cleaned.indexOf('(');
  const core = parenIdx === -1 ? cleaned : cleaned.slice(0, parenIdx);
  if (core.startsWith('npm:')) {
    const atIdx = core.lastIndexOf('@');
    return atIdx > 4 ? core.slice(atIdx + 1) : core;
  }
  return core;
}

function isExactSemver(ver: string): boolean {
  return /^\d/.test(ver) && ver === ver.trim() && semver.parse(ver) !== null;
}

interface NpmLockPackageEntry {
  version?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

interface NpmV1DepEntry {
  version?: string;
  dependencies?: Record<string, NpmV1DepEntry>;
}

function collectEntryDeclaredDeps(entry: NpmLockPackageEntry | undefined): string[] {
  if (!entry) {
    return [];
  }
  return [
    ...Object.keys(entry.dependencies || {}),
    ...Object.keys(entry.devDependencies || {}),
    ...Object.keys(entry.optionalDependencies || {}),
    ...Object.keys(entry.peerDependencies || {})
  ];
}

/**
 * Parses npm `package-lock.json` v2/v3 `packages` map (and v1 `dependencies` tree at root)
 * relative to `workspaceDir`. Returns null when the lockfile belongs to an ancestor project that
 * doesn't include the workspace, and avoids attributing root-hoisted sibling workspace packages
 * that the target workspace didn't declare.
 */
function parseNpmPackageLock(
  lockPath: string,
  lockRootDir: string,
  workspaceDir: string,
  declaredWorkspaceSpecs: Record<string, string>,
  candidatePkgNames: string[]
): LockfileResolutionResult | null {
  let json: Record<string, unknown>;
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (!isRecord(parsed)) {
      return {
        lockfilePath: lockPath,
        lockfileKind: 'unsupported',
        workspacePackages: {},
        nestedPackages: {}
      };
    }
    json = parsed;
  } catch {
    return {
      lockfilePath: lockPath,
      lockfileKind: 'unsupported',
      workspacePackages: {},
      nestedPackages: {}
    };
  }
  const wsRel = normalizePosixRel(lockRootDir, workspaceDir);

  // npm lockfile v1 (`dependencies` tree, no `packages` map; npm v1 did not support workspaces)
  if (!json.packages) {
    if (wsRel !== '.') {
      return null;
    }
    if (!json.dependencies || typeof json.dependencies !== 'object') {
      return {
        lockfilePath: lockPath,
        lockfileKind: 'unsupported',
        workspacePackages: {},
        nestedPackages: {}
      };
    }
    const depsMap = json.dependencies as Record<string, NpmV1DepEntry>;
    const workspacePackages: Record<string, string> = {};
    const nestedPackages: Record<string, Record<string, string>> = {};
    for (const pkgName of candidatePkgNames) {
      const entry = depsMap[pkgName];
      if (!entry?.version || !isExactSemver(entry.version)) {
        continue;
      }
      workspacePackages[pkgName] = entry.version;
      for (const nestedCandidate of candidatePkgNames) {
        if (nestedCandidate === pkgName) {
          continue;
        }
        const nestedVer = entry.dependencies?.[nestedCandidate]?.version;
        if (nestedVer && isExactSemver(nestedVer)) {
          nestedPackages[pkgName] ??= {};
          nestedPackages[pkgName][nestedCandidate] = nestedVer;
        }
      }
    }
    return {
      lockfilePath: lockPath,
      lockfileKind: 'npm',
      workspacePackages,
      nestedPackages
    };
  }

  if (!isRecord(json.packages)) {
    return {
      lockfilePath: lockPath,
      lockfileKind: 'unsupported',
      workspacePackages: {},
      nestedPackages: {}
    };
  }
  const packagesMap = json.packages as Record<string, NpmLockPackageEntry>;
  if (wsRel !== '.' && !packagesMap[wsRel]) {
    return null;
  }
  const wsPrefix = wsRel === '.' ? '' : `${wsRel}/`;
  const wsDeclaredSet = new Set<string>([
    ...Object.keys(declaredWorkspaceSpecs),
    ...collectEntryDeclaredDeps(packagesMap[wsRel])
  ]);
  const restrictRootHoistToDeclared = wsRel !== '.';

  const workspacePackages: Record<string, string> = {};
  const nestedPackages: Record<string, Record<string, string>> = {};

  for (const pkgName of candidatePkgNames) {
    const localKey = `${wsPrefix}node_modules/${pkgName}`;
    const rootKey = `node_modules/${pkgName}`;
    const hasLocal = Boolean(packagesMap[localKey]?.version);
    const canUseRoot = !restrictRootHoistToDeclared || wsDeclaredSet.has(pkgName);
    const hasRoot = canUseRoot && Boolean(packagesMap[rootKey]?.version);
    const resolvedBaseKey = hasLocal ? localKey : hasRoot ? rootKey : null;
    const entry = resolvedBaseKey ? packagesMap[resolvedBaseKey] : undefined;
    if (entry?.version && resolvedBaseKey) {
      workspacePackages[pkgName] = entry.version;
      const entryDeps = new Set([
        ...Object.keys(entry.dependencies || {}),
        ...Object.keys(entry.optionalDependencies || {})
      ]);
      for (const nestedCandidate of candidatePkgNames) {
        if (nestedCandidate === pkgName) {
          continue;
        }
        const nestedKey = `${resolvedBaseKey}/node_modules/${nestedCandidate}`;
        if (packagesMap[nestedKey]?.version) {
          nestedPackages[pkgName] ??= {};
          nestedPackages[pkgName][nestedCandidate] = packagesMap[nestedKey].version!;
        } else if (
          entryDeps.has(nestedCandidate) &&
          packagesMap[`node_modules/${nestedCandidate}`]?.version
        ) {
          nestedPackages[pkgName] ??= {};
          nestedPackages[pkgName][nestedCandidate] =
            packagesMap[`node_modules/${nestedCandidate}`].version!;
        }
      }
    }
  }

  return {
    lockfilePath: lockPath,
    lockfileKind: 'npm',
    workspacePackages,
    nestedPackages
  };
}

function collectPnpmDeps(
  container: Record<string, unknown>,
  candidateSet: Set<string>,
  workspacePackages: Record<string, string>,
  workspaceRawVersions: Record<string, string>
): void {
  for (const group of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
    const depMap = container[group];
    if (!isRecord(depMap)) {
      continue;
    }
    for (const [name, entry] of Object.entries(depMap)) {
      if (!candidateSet.has(name)) {
        continue;
      }
      const raw =
        typeof entry === 'string'
          ? entry
          : isRecord(entry) && typeof entry.version === 'string'
            ? entry.version
            : null;
      if (!raw) {
        continue;
      }
      const ver = stripPeerSuffix(raw);
      if (isExactSemver(ver)) {
        workspacePackages[name] = ver;
        workspaceRawVersions[name] = raw.trim();
      }
    }
  }
}

function matchPnpmEntryOwner(
  entryKey: string,
  workspacePackages: Record<string, string>,
  workspaceRawVersions: Record<string, string>
): {pkgName: string; exactMatch: boolean} | null {
  const cleanKey = entryKey.replace(/^\/+/, '');
  for (const [pkgName, exactVer] of Object.entries(workspacePackages)) {
    const rawVer = workspaceRawVersions[pkgName] || exactVer;
    if (cleanKey === `${pkgName}@${rawVer}` || cleanKey === `${pkgName}/${rawVer}`) {
      return {pkgName, exactMatch: true};
    }
    if (
      cleanKey === `${pkgName}@${exactVer}` ||
      cleanKey === `${pkgName}/${exactVer}` ||
      cleanKey.startsWith(`${pkgName}@${exactVer}(`) ||
      cleanKey.startsWith(`${pkgName}/${exactVer}(`) ||
      cleanKey.startsWith(`${pkgName}/${exactVer}_`)
    ) {
      return {pkgName, exactMatch: false};
    }
  }
  return null;
}

function scanPnpmSectionNestedDeps(
  section: unknown,
  workspacePackages: Record<string, string>,
  workspaceRawVersions: Record<string, string>,
  candidateSet: Set<string>,
  nestedPackages: Record<string, Record<string, string>>,
  exactMatchedPkgs: Set<string>
): void {
  if (!isRecord(section)) {
    return;
  }
  for (const [entryKey, entryVal] of Object.entries(section)) {
    if (!isRecord(entryVal)) {
      continue;
    }
    const match = matchPnpmEntryOwner(entryKey, workspacePackages, workspaceRawVersions);
    if (!match || (exactMatchedPkgs.has(match.pkgName) && !match.exactMatch)) {
      continue;
    }
    if (match.exactMatch) {
      exactMatchedPkgs.add(match.pkgName);
      nestedPackages[match.pkgName] = {};
    }
    for (const group of ['dependencies', 'optionalDependencies'] as const) {
      const deps = entryVal[group];
      if (!isRecord(deps)) {
        continue;
      }
      for (const [depName, depRaw] of Object.entries(deps)) {
        if (depName === match.pkgName || !candidateSet.has(depName) || typeof depRaw !== 'string') {
          continue;
        }
        const depVer = stripPeerSuffix(depRaw);
        if (!isExactSemver(depVer)) {
          continue;
        }
        nestedPackages[match.pkgName] ??= {};
        if (match.exactMatch || !nestedPackages[match.pkgName][depName]) {
          nestedPackages[match.pkgName][depName] = depVer;
        }
      }
    }
  }
}

/**
 * Parses pnpm `pnpm-lock.yaml` `importers:` block for the selected workspace.
 * Returns null when the lockfile belongs to an ancestor project that doesn't include the workspace.
 */
function parsePnpmLock(
  lockPath: string,
  lockRootDir: string,
  workspaceDir: string,
  candidatePkgNames: string[]
): LockfileResolutionResult | null {
  const text = fs.readFileSync(lockPath, 'utf8');
  let parsed: unknown;
  try {
    parsed = YAML.parse(text, {uniqueKeys: false});
  } catch {
    return {
      lockfilePath: lockPath,
      lockfileKind: 'unsupported',
      workspacePackages: {},
      nestedPackages: {}
    };
  }
  const doc = isRecord(parsed) ? parsed : {};
  const wsRel = normalizePosixRel(lockRootDir, workspaceDir);
  const candidateSet = new Set(candidatePkgNames);
  const workspacePackages: Record<string, string> = {};
  const workspaceRawVersions: Record<string, string> = {};

  const importers = isRecord(doc.importers) ? doc.importers : null;
  if (!importers && wsRel !== '.') {
    return null;
  }

  if (importers) {
    if (!Object.prototype.hasOwnProperty.call(importers, wsRel)) {
      return null;
    }
    const importerEntry = importers[wsRel];
    if (isRecord(importerEntry)) {
      collectPnpmDeps(importerEntry, candidateSet, workspacePackages, workspaceRawVersions);
    }
  } else {
    collectPnpmDeps(doc, candidateSet, workspacePackages, workspaceRawVersions);
  }

  const nestedPackages: Record<string, Record<string, string>> = {};
  if (Object.keys(workspacePackages).length > 0) {
    const exactMatchedPkgs = new Set<string>();
    // pnpm v9 stores resolved dependency edges under `snapshots:`; v6–v8 stores them under `packages:`.
    scanPnpmSectionNestedDeps(
      doc.snapshots,
      workspacePackages,
      workspaceRawVersions,
      candidateSet,
      nestedPackages,
      exactMatchedPkgs
    );
    const missingFromSnapshots: Record<string, string> = {};
    for (const [pkg, ver] of Object.entries(workspacePackages)) {
      if (!nestedPackages[pkg] || Object.keys(nestedPackages[pkg]).length === 0) {
        missingFromSnapshots[pkg] = ver;
      }
    }
    if (Object.keys(missingFromSnapshots).length > 0) {
      scanPnpmSectionNestedDeps(
        doc.packages,
        missingFromSnapshots,
        workspaceRawVersions,
        candidateSet,
        nestedPackages,
        exactMatchedPkgs
      );
    }
  }

  return {
    lockfilePath: lockPath,
    lockfileKind: 'pnpm',
    workspacePackages,
    nestedPackages
  };
}

interface YarnLockBlock {
  version: string;
  dependencies: Record<string, string>;
}

function lookupYarnBlock(
  descriptorToBlock: Map<string, YarnLockBlock>,
  pkgName: string,
  spec: string
): YarnLockBlock | undefined {
  const cleanSpec = spec.startsWith('npm:') ? spec.slice(4) : spec;
  return (
    descriptorToBlock.get(`${pkgName}@npm:${cleanSpec}`) ||
    descriptorToBlock.get(`${pkgName}@${cleanSpec}`)
  );
}

function parseYarnBerryDescriptors(text: string): Map<string, YarnLockBlock> | null {
  const descriptorToBlock = new Map<string, YarnLockBlock>();
  let parsed: unknown;
  try {
    parsed = YAML.parse(text, {uniqueKeys: false});
  } catch {
    return null;
  }
  if (!isRecord(parsed)) {
    return descriptorToBlock;
  }
  for (const [header, entry] of Object.entries(parsed)) {
    if (header === '__metadata' || !isRecord(entry)) {
      continue;
    }
    const ver = typeof entry.version === 'string' ? entry.version.trim() : '';
    if (!isExactSemver(ver)) {
      continue;
    }
    const dependencies: Record<string, string> = {};
    for (const group of ['dependencies', 'optionalDependencies'] as const) {
      const deps = entry[group];
      if (!isRecord(deps)) {
        continue;
      }
      for (const [depName, depSpec] of Object.entries(deps)) {
        if (typeof depSpec === 'string' || typeof depSpec === 'number') {
          dependencies[depName] = String(depSpec).trim();
        }
      }
    }
    const block: YarnLockBlock = {version: ver, dependencies};
    for (const part of header.split(',')) {
      const desc = part.trim().replace(/^['"]|['"]$/g, '');
      if (desc) {
        descriptorToBlock.set(desc, block);
      }
    }
  }
  return descriptorToBlock;
}

function parseYarnClassicDescriptors(text: string): Map<string, YarnLockBlock> {
  const descriptorToBlock = new Map<string, YarnLockBlock>();
  let activeDescriptors: string[] = [];
  let activeBlock: YarnLockBlock | null = null;
  let inDepsSection = false;

  const commitActiveBlock = () => {
    if (activeBlock && activeBlock.version && activeDescriptors.length > 0) {
      for (const desc of activeDescriptors) {
        descriptorToBlock.set(desc, activeBlock);
      }
    }
    activeDescriptors = [];
    activeBlock = null;
    inDepsSection = false;
  };

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) {
      continue;
    }
    if (!line.startsWith(' ') && line.endsWith(':')) {
      commitActiveBlock();
      activeDescriptors = line
        .slice(0, -1)
        .trim()
        .split(',')
        .map(part => part.trim().replace(/^['"]|['"]$/g, ''));
      activeBlock = {version: '', dependencies: {}};
      continue;
    }
    if (!activeBlock) {
      continue;
    }
    const verMatch = line.match(/^ {2}version\s+"([^"]+)"\s*$/);
    if (verMatch && isExactSemver(verMatch[1])) {
      activeBlock.version = verMatch[1];
      continue;
    }
    if (/^ {2}(dependencies|optionalDependencies):\s*$/.test(line)) {
      inDepsSection = true;
      continue;
    }
    if (/^ {2}\S/.test(line)) {
      inDepsSection = false;
      continue;
    }
    if (!inDepsSection) {
      continue;
    }
    const depMatch = line.match(/^ {4}['"]?([^'"\s]+)['"]?\s+"([^"]+)"\s*$/);
    if (depMatch) {
      activeBlock.dependencies[depMatch[1]] = depMatch[2].trim();
    }
  }
  commitActiveBlock();
  return descriptorToBlock;
}

/**
 * Parses Yarn Berry (v2–v4) and Yarn Classic (v1) `yarn.lock` matched strictly against
 * the selected workspace's declared dependency specifiers in `package.json`, including
 * direct transitive dependencies declared inside matched package blocks.
 */
function parseYarnLock(
  lockPath: string,
  declaredWorkspaceSpecs: Record<string, string>,
  candidatePkgNames: string[]
): LockfileResolutionResult {
  const text = fs.readFileSync(lockPath, 'utf8');
  const isBerry = text.includes('__metadata:');
  const candidateSet = new Set(candidatePkgNames);
  const workspacePackages: Record<string, string> = {};
  const nestedPackages: Record<string, Record<string, string>> = {};
  const descriptorToBlock = isBerry
    ? parseYarnBerryDescriptors(text)
    : parseYarnClassicDescriptors(text);
  if (!descriptorToBlock) {
    return {
      lockfilePath: lockPath,
      lockfileKind: 'unsupported',
      workspacePackages: {},
      nestedPackages: {}
    };
  }

  for (const pkgName of candidatePkgNames) {
    const spec = declaredWorkspaceSpecs[pkgName];
    if (!spec) {
      continue;
    }
    const block = lookupYarnBlock(descriptorToBlock, pkgName, spec);
    if (!block) {
      continue;
    }
    workspacePackages[pkgName] = block.version;
    for (const [depName, depSpec] of Object.entries(block.dependencies)) {
      if (depName === pkgName || !candidateSet.has(depName)) {
        continue;
      }
      const nestedBlock = lookupYarnBlock(descriptorToBlock, depName, depSpec);
      if (nestedBlock && isExactSemver(nestedBlock.version)) {
        nestedPackages[pkgName] ??= {};
        nestedPackages[pkgName][depName] = nestedBlock.version;
      }
    }
  }

  return {
    lockfilePath: lockPath,
    lockfileKind: isBerry ? 'yarn-berry' : 'yarn-classic',
    workspacePackages,
    nestedPackages
  };
}

function declaresWorkspaces(dir: string): boolean {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return Boolean(pkg?.workspaces);
  } catch {
    return false;
  }
}

/**
 * Walks upward from `workspaceDir` to find the nearest lockfile and resolves
 * workspace-specific dependency versions. A lockfile in an ancestor directory is only used when
 * it covers `workspaceDir` as a workspace; otherwise it belongs to an unrelated project and null
 * is returned.
 */
export function resolveFromWorkspaceLockfile(
  workspaceDir: string,
  declaredWorkspaceSpecs: Record<string, string>,
  candidatePkgNames: string[]
): LockfileResolutionResult | null {
  const startDir = path.resolve(workspaceDir);
  let curr = startDir;
  while (true) {
    const isAncestor = curr !== startDir;
    const npmLock = path.join(curr, 'package-lock.json');
    if (fs.existsSync(npmLock)) {
      return parseNpmPackageLock(
        npmLock,
        curr,
        startDir,
        declaredWorkspaceSpecs,
        candidatePkgNames
      );
    }
    const npmShrinkwrap = path.join(curr, 'npm-shrinkwrap.json');
    if (fs.existsSync(npmShrinkwrap)) {
      return parseNpmPackageLock(
        npmShrinkwrap,
        curr,
        startDir,
        declaredWorkspaceSpecs,
        candidatePkgNames
      );
    }
    const pnpmLock = path.join(curr, 'pnpm-lock.yaml');
    if (fs.existsSync(pnpmLock)) {
      return parsePnpmLock(pnpmLock, curr, startDir, candidatePkgNames);
    }
    const yarnLock = path.join(curr, 'yarn.lock');
    if (fs.existsSync(yarnLock)) {
      if (isAncestor && !declaresWorkspaces(curr)) {
        return null;
      }
      return parseYarnLock(yarnLock, declaredWorkspaceSpecs, candidatePkgNames);
    }
    for (const bunFile of ['bun.lockb', 'bun.lock']) {
      const bunLockPath = path.join(curr, bunFile);
      if (fs.existsSync(bunLockPath)) {
        if (isAncestor && !declaresWorkspaces(curr)) {
          return null;
        }
        return {
          lockfilePath: bunLockPath,
          lockfileKind: 'unsupported',
          workspacePackages: {},
          nestedPackages: {}
        };
      }
    }

    const parent = path.dirname(curr);
    if (parent === curr) {
      break;
    }
    curr = parent;
  }
  return null;
}
