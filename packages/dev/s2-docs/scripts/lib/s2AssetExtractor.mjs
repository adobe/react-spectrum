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
import glob from 'fast-glob';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {ts} from 'ts-morph';
import vm from 'node:vm';

function loadStylePropertiesModule(stylePropsPath) {
  let rawTs = fs.readFileSync(stylePropsPath, 'utf8');
  let transpiled = ts.transpileModule(rawTs, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  });
  let modExports = {};
  let modObj = {exports: modExports};
  vm.runInNewContext(transpiled.outputText, {
    exports: modExports,
    module: modObj
  });
  return modObj.exports;
}

function buildStyleCategoriesFromModule(styleMod) {
  let styleCategories = {};
  for (let cat of ['color', 'dimensions', 'text', 'effects', 'layout', 'misc', 'conditions']) {
    let defs = styleMod.getPropertyDefinitions(cat);
    styleCategories[cat] = Object.fromEntries(
      Object.entries(defs).map(([propName, def]) => [
        propName,
        {
          values: def.values,
          additionalTypes: def.additionalTypes || [],
          mapping: def.mapping || undefined,
          description: def.description || undefined
        }
      ])
    );
  }
  return styleCategories;
}

/**
 * Extracts S2 style macro token definitions, workflow icons, and illustrations from `targetRoot`
 * (leaving optional metadata empty when older tags lack helper files so HEAD assets never leak
 * into historical snapshots).
 */
export async function extractS2Assets(targetRoot, s2Version, schemaVersion = 1) {
  let s2Dir = path.join(targetRoot, 'packages/@react-spectrum/s2');
  if (!fs.existsSync(s2Dir)) {
    return null;
  }

  // 1. Icons from targetRoot/packages/@react-spectrum/s2/s2wf-icons/*.svg
  let svgFiles = glob.sync('s2wf-icons/S2_Icon_*.svg', {cwd: s2Dir});
  let iconSet = new Set();
  for (let svg of svgFiles) {
    let base = path.basename(svg, '.svg');
    let id = base.replace(/^S2_Icon_(.*?)(Size\d+)?_2.*/, '$1');
    if (id) {
      iconSet.add(id);
    }
  }
  let icons = [...iconSet].sort((a, b) => a.localeCompare(b));

  // Optional icon aliases from targetRoot only (never fall back to HEAD)
  let iconAliases = {};
  let aliasFile = path.join(targetRoot, 'packages/dev/s2-docs/src/iconAliases.js');
  if (fs.existsSync(aliasFile)) {
    try {
      let mod = await import(pathToFileURL(aliasFile).href);
      iconAliases = mod.iconAliases || {};
    } catch (err) {
      console.warn(
        `[snapshotExtractor] Failed to load icon aliases from '${aliasFile}': ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // 2. Illustrations from targetRoot/packages/@react-spectrum/s2/spectrum-illustrations/{linear,gradient}/**/*.tsx
  let illustrationFiles = glob.sync('spectrum-illustrations/{linear,gradient}/**/*.tsx', {
    cwd: s2Dir,
    ignore: ['**/internal/**']
  });
  let illustrations = illustrationFiles
    .map(rel => {
      let clean = rel.replace(/^spectrum-illustrations\//, '').replace(/\.tsx$/, '');
      return {
        id: clean,
        subpath: `@react-spectrum/s2/illustrations/${clean}`
      };
    })
    .sort((a, b) => a.subpath.localeCompare(b.subpath));

  // 3. Style macro properties & token values from targetRoot only (never fall back to HEAD)
  let styleCategories = {};
  let spacingScale = {};
  let stylePropsPath = path.join(targetRoot, 'packages/dev/s2-docs/src/styleProperties.ts');
  if (fs.existsSync(stylePropsPath)) {
    try {
      let styleMod = loadStylePropertiesModule(stylePropsPath);
      styleCategories = buildStyleCategoriesFromModule(styleMod);
      spacingScale = styleMod.spacingTypeValues || {};
    } catch (err) {
      console.warn(
        `[snapshotExtractor] Failed to evaluate S2 style macro properties from '${stylePropsPath}': ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return {
    schemaVersion,
    packageName: '@react-spectrum/s2',
    packageVersion: s2Version,
    icons,
    iconAliases,
    illustrations,
    styleMacro: {
      categories: styleCategories,
      spacingScale
    }
  };
}
