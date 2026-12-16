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

import crypto from 'node:crypto';
import semver from 'semver';

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function encodePackageSliceName(pkgName, pkgVersion) {
  return `${pkgName.replace(/^@/, '').replace(/\//g, '__')}@${pkgVersion}`;
}

export function compareSemver(aStr, bStr) {
  let a = semver.parse(String(aStr));
  let b = semver.parse(String(bStr));
  if (!a || !b) {
    return String(aStr).localeCompare(String(bStr));
  }
  return semver.compare(a, b);
}

export function sortSemverStrings(versions) {
  return [...versions].sort(compareSemver);
}

export function isNewerStableSemver(candidate, current) {
  if (!current) {
    return true;
  }
  let a = semver.parse(String(candidate));
  let b = semver.parse(String(current));
  if (!a || !b) {
    return candidate > current;
  }
  if (a.prerelease.length > 0 && b.prerelease.length === 0) {
    return false;
  }
  if (a.prerelease.length === 0 && b.prerelease.length > 0) {
    return true;
  }
  return semver.compare(a, b) >= 0;
}

export function collectReferencedSnapshotIds(packagesMap, channelsMap, extraIds = []) {
  let referenced = new Set(extraIds.filter(Boolean));
  for (let verMap of Object.values(packagesMap || {})) {
    for (let ptr of Object.values(verMap || {})) {
      if (ptr?.snapshotId) {
        referenced.add(ptr.snapshotId);
      }
    }
  }
  for (let pkgMap of Object.values(channelsMap || {})) {
    for (let ptr of Object.values(pkgMap || {})) {
      if (ptr?.snapshotId) {
        referenced.add(ptr.snapshotId);
      }
    }
  }
  return referenced;
}
