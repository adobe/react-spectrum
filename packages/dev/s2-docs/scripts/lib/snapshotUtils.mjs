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

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function encodePackageSliceName(pkgName, pkgVersion) {
  return `${pkgName.replace(/^@/, '').replace(/\//g, '__')}@${pkgVersion}`;
}

export function parseSemver(v) {
  let m = String(v).match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
  if (!m) {
    return null;
  }
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] || null
  };
}

export function comparePrerelease(aPre, bPre) {
  let aParts = aPre.split('.');
  let bParts = bPre.split('.');
  let len = Math.max(aParts.length, bParts.length);
  for (let i = 0; i < len; i++) {
    if (i >= aParts.length) {
      return -1;
    }
    if (i >= bParts.length) {
      return 1;
    }
    let aNum = /^\d+$/.test(aParts[i]);
    let bNum = /^\d+$/.test(bParts[i]);
    if (aNum && bNum) {
      let diff = Number(aParts[i]) - Number(bParts[i]);
      if (diff !== 0) {
        return diff;
      }
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (aParts[i] !== bParts[i]) {
      return aParts[i] < bParts[i] ? -1 : 1;
    }
  }
  return 0;
}

export function compareSemver(aStr, bStr) {
  let a = parseSemver(aStr);
  let b = parseSemver(bStr);
  if (!a || !b) {
    return String(aStr).localeCompare(String(bStr));
  }
  if (a.major !== b.major) {
    return a.major - b.major;
  }
  if (a.minor !== b.minor) {
    return a.minor - b.minor;
  }
  if (a.patch !== b.patch) {
    return a.patch - b.patch;
  }
  if (a.prerelease && !b.prerelease) {
    return -1;
  }
  if (!a.prerelease && b.prerelease) {
    return 1;
  }
  if (a.prerelease && b.prerelease) {
    return comparePrerelease(a.prerelease, b.prerelease);
  }
  return 0;
}

export function sortSemverStrings(versions) {
  return [...versions].sort(compareSemver);
}

export function isNewerStableSemver(candidate, current) {
  if (!current) {
    return true;
  }
  let a = parseSemver(candidate);
  let b = parseSemver(current);
  if (!a || !b) {
    return candidate > current;
  }
  if (a.prerelease && !b.prerelease) {
    return false;
  }
  if (!a.prerelease && b.prerelease) {
    return true;
  }
  return compareSemver(candidate, current) >= 0;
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
