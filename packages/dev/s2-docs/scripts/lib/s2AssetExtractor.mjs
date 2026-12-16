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

import {
  ColorSpace,
  HSL,
  HWB,
  Lab,
  LCH,
  OKLab,
  OKLCH,
  P3,
  parse as parseColor,
  sRGB,
  to as toColorSpace
} from 'colorjs.io/fn';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import glob from 'fast-glob';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {ts} from 'ts-morph';
import vm from 'node:vm';

for (let space of [sRGB, HSL, HWB, OKLab, OKLCH, Lab, LCH, P3]) {
  ColorSpace.register(space);
}

const COLOR_ROLES = ['backgroundColor', 'color', 'borderColor', 'outlineColor', 'fill', 'stroke'];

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

/**
 * Loads a TypeScript module inside `targetRoot/packages/@react-spectrum/s2/style`
 * (and its relative TS/JSON dependencies) in an isolated CJS vm context with `DOCS_ENV` unset.
 * Captures the theme object passed to `createTheme(...)` when evaluating `spectrum-theme.ts`.
 */
function loadS2ThemeModule(s2StyleDir) {
  let themePath = path.join(s2StyleDir, 'spectrum-theme.ts');
  if (!fs.existsSync(themePath)) {
    return null;
  }

  let cache = new Map();
  let capturedTheme = null;
  let cleanEnv = {...process.env};
  delete cleanEnv.DOCS_ENV;
  let sandboxProcess = {...process, env: cleanEnv};

  function resolveRelative(fromDir, specifier) {
    let base = path.resolve(fromDir, specifier);
    for (let candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.json`]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
    return null;
  }

  function loadFile(filePath) {
    if (cache.has(filePath)) {
      return cache.get(filePath).exports;
    }

    if (filePath.endsWith('.json')) {
      let json = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      cache.set(filePath, {exports: json});
      return json;
    }

    let modObj = {exports: {}};
    cache.set(filePath, modObj);

    let raw = fs.readFileSync(filePath, 'utf8');
    let transpiled = ts.transpileModule(raw, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true
      }
    });

    let fileDir = path.dirname(filePath);
    let nodeRequire = createRequire(filePath);

    function customRequire(specifier) {
      if (specifier.startsWith('.')) {
        let resolved = resolveRelative(fileDir, specifier);
        if (resolved) {
          let loaded = loadFile(resolved);
          if (
            path.basename(resolved) === 'style-macro.ts' &&
            typeof loaded.createTheme === 'function'
          ) {
            return {
              ...loaded,
              createTheme(theme) {
                capturedTheme = theme;
                return loaded.createTheme(theme);
              }
            };
          }
          return loaded;
        }
      }
      return nodeRequire(specifier);
    }

    vm.runInNewContext(transpiled.outputText, {
      exports: modObj.exports,
      module: modObj,
      require: customRequire,
      __filename: filePath,
      __dirname: fileDir,
      process: sandboxProcess,
      console,
      Buffer,
      URL
    });

    return modObj.exports;
  }

  let themeMod = loadFile(themePath);
  return {themeMod, theme: capturedTheme};
}

function parseCssColorToRgba(value) {
  if (typeof value !== 'string') {
    return null;
  }
  let s = value.trim();
  if (!s) {
    return null;
  }
  try {
    let converted = toColorSpace(parseColor(s), sRGB);
    let [r, g, b] = converted.coords;
    let alpha = converted.alpha ?? 1;
    if (
      typeof r !== 'number' ||
      typeof g !== 'number' ||
      typeof b !== 'number' ||
      !Number.isFinite(r) ||
      !Number.isFinite(g) ||
      !Number.isFinite(b) ||
      !Number.isFinite(alpha)
    ) {
      return null;
    }
    return [
      Math.max(0, Math.min(255, Math.round(r * 255))),
      Math.max(0, Math.min(255, Math.round(g * 255))),
      Math.max(0, Math.min(255, Math.round(b * 255))),
      Math.max(0, Math.min(1, Number(alpha.toFixed(3))))
    ];
  } catch {
    return null;
  }
}

function parseLengthPx(cssValue, token) {
  if (typeof token === 'string' && /^-?\d+$/.test(token)) {
    return Number(token);
  }
  if (typeof cssValue !== 'string') {
    return undefined;
  }
  let pxMatch = /^(-?[.\d]+)px$/.exec(cssValue.trim());
  if (pxMatch) {
    return Number(pxMatch[1]);
  }
  let remMatch = /^(-?[.\d]+)rem$/.exec(cssValue.trim());
  if (remMatch) {
    return Math.round(Number(remMatch[1]) * 16 * 1000) / 1000;
  }
  return undefined;
}

function computeLineHeightPx(fontSizePx) {
  let minFontScale = 1.15;
  let maxFontScale = 1.3;
  let minFontSize = 10;
  let maxFontSize = 32;
  let clamped = Math.min(maxFontSize, fontSizePx);
  let ratio =
    minFontScale +
    (1 - (clamped - minFontSize) / (maxFontSize - minFontSize)) * (maxFontScale - minFontScale);
  return `${Math.round((fontSizePx * ratio) / 2) * 2}px`;
}

function extractVisualTokens(s2Dir) {
  let s2StyleDir = path.join(s2Dir, 'style');
  let visualTokens = undefined;

  let loadedTheme = null;
  try {
    loadedTheme = loadS2ThemeModule(s2StyleDir);
  } catch (err) {
    console.warn(
      `[snapshotExtractor] Failed to evaluate S2 theme from '${s2StyleDir}': ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (loadedTheme?.theme && loadedTheme?.themeMod) {
    let {theme, themeMod} = loadedTheme;
    let resolveColorToken = themeMod.resolveColorToken;

    // Identify baseColors from `stroke` mapping (which is { none, currentColor, ...baseColors })
    let strokeMapping = theme.properties.stroke?.mapping || {};
    let baseColorKeySet = new Set(
      Object.keys(strokeMapping).filter(k => k !== 'none' && k !== 'currentColor')
    );

    // 1. Visual colors
    let baseColors = [];
    if (typeof resolveColorToken === 'function') {
      for (let token of baseColorKeySet) {
        let raw = strokeMapping[token];
        try {
          let resolved = resolveColorToken(raw);
          let light = parseCssColorToRgba(resolved.light);
          let dark = parseCssColorToRgba(resolved.dark);
          if (light && dark) {
            let entry = {token, semantic: false, light, dark};
            if (raw && typeof raw === 'object' && raw.forcedColors) {
              entry.forcedColors = raw.forcedColors;
            }
            baseColors.push(entry);
          }
        } catch {
          // Skip dynamic or non-RGB color expressions
        }
      }
    }

    let semanticColors = {};
    if (typeof resolveColorToken === 'function') {
      for (let role of COLOR_ROLES) {
        let propDef = theme.properties[role];
        if (!propDef?.mapping) {
          continue;
        }
        let entries = [];
        for (let [token, raw] of Object.entries(propDef.mapping)) {
          if (baseColorKeySet.has(token) || token === 'none' || token === 'currentColor') {
            continue;
          }
          try {
            let resolved = resolveColorToken(raw);
            let light = parseCssColorToRgba(resolved.light);
            let dark = parseCssColorToRgba(resolved.dark);
            if (light && dark) {
              let entry = {token, semantic: true, light, dark};
              let forcedColors =
                (raw && typeof raw === 'object' && raw.forcedColors) || resolved.forcedColors;
              if (forcedColors) {
                entry.forcedColors = forcedColors;
              }
              entries.push(entry);
            }
          } catch {
            // Skip dynamic color expressions like `auto`
          }
        }
        if (entries.length > 0) {
          semanticColors[role] = entries;
        }
      }
    }

    // 2. Visual typography
    let typography = [];
    if (themeMod.fontSize && themeMod.fontWeight && typeof theme.shorthands?.font === 'function') {
      for (let [token, index] of Object.entries(themeMod.fontSize)) {
        if (typeof index !== 'number') {
          continue;
        }
        let expanded = theme.shorthands.font(token);
        let role = token.split('-')[0];
        let fontSizePx = Math.round(14 * Math.pow(1.125, index));
        let fwToken = String(expanded.fontWeight || 'normal');
        let fwEntry = themeMod.fontWeight[fwToken];
        let fwStr = typeof fwEntry === 'string' ? fwEntry : fwEntry?.default || '400';
        let fontWeightNum = Number(fwStr) || 400;
        let lhDef = themeMod.lineHeight?.[expanded.lineHeight];
        let lhRaw = typeof lhDef === 'string' ? lhDef : lhDef?.default;
        let lineHeightStr =
          typeof lhRaw === 'string' && !lhRaw.includes('round(')
            ? lhRaw
            : computeLineHeightPx(fontSizePx);
        typography.push({
          token,
          role,
          fontSizePx,
          fontWeight: fontWeightNum,
          fontWeightToken: fwToken,
          lineHeight: lineHeightStr,
          fontFamily: String(expanded.fontFamily || 'sans'),
          color: String(expanded.color || 'body')
        });
      }
    }

    // 3. Visual scale tokens (borderRadius, borderWidth, spacing, padding, shadows)
    function extractScale(mapping) {
      if (!mapping || typeof mapping !== 'object') {
        return [];
      }
      let out = [];
      for (let [token, rawVal] of Object.entries(mapping)) {
        let cssVal = typeof rawVal === 'string' ? rawVal : rawVal?.default;
        if (typeof cssVal !== 'string') {
          continue;
        }
        let px = parseLengthPx(cssVal, token);
        let entry = {token, cssValue: cssVal};
        if (px !== undefined) {
          entry.px = px;
        }
        out.push(entry);
      }
      return out;
    }

    let borderRadius = extractScale(theme.properties.borderTopStartRadius?.mapping);
    let borderWidth = extractScale(theme.properties.borderTopWidth);
    let spacing = extractScale(theme.properties.rowGap);
    let padding = extractScale(theme.properties.paddingTop?.mapping);
    let shadows = [];
    if (theme.properties.boxShadow && typeof theme.properties.boxShadow === 'object') {
      for (let [token, cssVal] of Object.entries(theme.properties.boxShadow)) {
        if (typeof cssVal === 'string') {
          shadows.push({token, cssValue: cssVal});
        }
      }
    }

    visualTokens = {
      baseColors,
      semanticColors,
      typography,
      borderRadius,
      borderWidth,
      spacing,
      padding,
      shadows
    };
  }

  return visualTokens;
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

  // 4. Style macro visual tokens from targetRoot/packages/@react-spectrum/s2/style
  let visualTokens = extractVisualTokens(s2Dir);

  return {
    schemaVersion,
    packageName: '@react-spectrum/s2',
    packageVersion: s2Version,
    icons,
    iconAliases,
    illustrations,
    styleMacro: {
      categories: styleCategories,
      spacingScale,
      ...(visualTokens ? {visualTokens} : {})
    }
  };
}
