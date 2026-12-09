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

import {createRequire} from 'node:module';
import fs from 'node:fs';
import glob from 'fast-glob';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {ts} from 'ts-morph';
import vm from 'node:vm';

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
  let v = value.trim().toLowerCase();
  if (v === 'white') {
    return [255, 255, 255, 1];
  }
  if (v === 'black') {
    return [0, 0, 0, 1];
  }
  if (v === 'transparent') {
    return [0, 0, 0, 0];
  }
  let rgbMatch = /^rgba?\(\s*([.\d]+)\s*,\s*([.\d]+)\s*,\s*([.\d]+)(?:\s*,\s*([.\d]+))?\s*\)$/.exec(
    v
  );
  if (rgbMatch) {
    return [
      Math.round(Number(rgbMatch[1])),
      Math.round(Number(rgbMatch[2])),
      Math.round(Number(rgbMatch[3])),
      rgbMatch[4] != null ? Number(rgbMatch[4]) : 1
    ];
  }
  let hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
        1
      ];
    }
    let r = parseInt(hex.slice(0, 2), 16);
    let g = parseInt(hex.slice(2, 4), 16);
    let b = parseInt(hex.slice(4, 6), 16);
    let a = hex.length === 8 ? Number((parseInt(hex.slice(6, 8), 16) / 255).toFixed(3)) : 1;
    return [r, g, b, a];
  }
  return null;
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

function extractDecoderAndVisualTokens(s2Dir) {
  let s2StyleDir = path.join(s2Dir, 'style');
  let propsJsonPath = path.join(s2StyleDir, 'properties.json');
  let decoder = undefined;
  let visualTokens = undefined;

  let propertiesJson = null;
  if (fs.existsSync(propsJsonPath)) {
    try {
      propertiesJson = JSON.parse(fs.readFileSync(propsJsonPath, 'utf8'));
    } catch (err) {
      console.warn(
        `[snapshotExtractor] Failed to parse '${propsJsonPath}': ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  let loadedTheme = null;
  try {
    loadedTheme = loadS2ThemeModule(s2StyleDir);
  } catch (err) {
    console.warn(
      `[snapshotExtractor] Failed to evaluate S2 theme from '${s2StyleDir}': ${err instanceof Error ? err.message : String(err)}`
    );
  }

  let cssValueToTokens = {};
  let baseColorCssValueToTokens = {};
  let cssPropertyToThemeProperty = {};

  function addCssValueMapping(cssProp, cssVal, token) {
    if (typeof cssVal !== 'string' || !cssVal || cssVal === token) {
      return;
    }
    if (!cssValueToTokens[cssProp]) {
      cssValueToTokens[cssProp] = {};
    }
    if (!cssValueToTokens[cssProp][cssVal]) {
      cssValueToTokens[cssProp][cssVal] = [];
    }
    if (!cssValueToTokens[cssProp][cssVal].includes(token)) {
      cssValueToTokens[cssProp][cssVal].push(token);
    }
  }

  function addBaseColorCssMapping(cssVal, token) {
    if (typeof cssVal !== 'string' || !cssVal || cssVal === token) {
      return;
    }
    if (!baseColorCssValueToTokens[cssVal]) {
      baseColorCssValueToTokens[cssVal] = [];
    }
    if (!baseColorCssValueToTokens[cssVal].includes(token)) {
      baseColorCssValueToTokens[cssVal].push(token);
    }
  }

  if (loadedTheme?.theme && loadedTheme?.themeMod) {
    let {theme, themeMod} = loadedTheme;
    let resolveColorToken = themeMod.resolveColorToken;
    let colorTokenToString = themeMod.colorTokenToString;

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

    // 4. cssValueToTokens & cssPropertyToThemeProperty for decoder
    if (typeof resolveColorToken === 'function' && typeof colorTokenToString === 'function') {
      for (let token of baseColorKeySet) {
        let raw = strokeMapping[token];
        try {
          let resolved = resolveColorToken(raw);
          let cssVal = colorTokenToString(resolved);
          addBaseColorCssMapping(cssVal, token);
        } catch {
          // Ignore dynamic values
        }
      }
    }

    for (let [themeProp, propDef] of Object.entries(theme.properties)) {
      if (!propDef || Array.isArray(propDef)) {
        continue;
      }

      // Mapped / Color / Percentage / Sizing properties with .property + .mapping
      if (typeof propDef === 'object' && 'property' in propDef) {
        let cssProp = propDef.property;
        if (cssProp && cssProp !== themeProp && !cssPropertyToThemeProperty[cssProp]) {
          cssPropertyToThemeProperty[cssProp] = themeProp;
        }

        if (
          COLOR_ROLES.includes(themeProp) &&
          propDef.mapping &&
          typeof resolveColorToken === 'function' &&
          typeof colorTokenToString === 'function'
        ) {
          // Store only role-specific semantic color tokens here; base colors live in baseColorCssValueToTokens
          for (let [token, raw] of Object.entries(propDef.mapping)) {
            if (baseColorKeySet.has(token)) {
              continue;
            }
            try {
              let resolved = resolveColorToken(raw);
              let cssVal = colorTokenToString(resolved);
              addCssValueMapping(cssProp, cssVal, token);
              let forcedColors =
                (raw && typeof raw === 'object' && raw.forcedColors) || resolved.forcedColors;
              if (forcedColors) {
                addCssValueMapping(cssProp, forcedColors, token);
              }
            } catch {
              // Ignore dynamic values
            }
          }
          continue;
        }

        if (propDef.mapping && typeof propDef.mapping === 'object') {
          for (let [token, rawVal] of Object.entries(propDef.mapping)) {
            let cssVal = typeof rawVal === 'string' ? rawVal : rawVal?.default;
            if (typeof cssVal === 'string') {
              addCssValueMapping(cssProp, cssVal, token);
            }
          }
        }
        continue;
      }

      // Plain object token maps (boxShadow, borderTopWidth, rowGap, lineHeight, fontFamily, etc.)
      if (typeof propDef === 'object' && !('properties' in propDef)) {
        for (let [token, rawVal] of Object.entries(propDef)) {
          let cssVal = typeof rawVal === 'string' ? rawVal : rawVal?.default;
          if (typeof cssVal === 'string') {
            addCssValueMapping(themeProp, cssVal, token);
          }
        }
      }
    }

    // Expanded properties: fontSize (--fs), fontWeight, aspectRatio, disableTapHighlight
    if (themeMod.fontSize) {
      for (let [token, index] of Object.entries(themeMod.fontSize)) {
        if (typeof index === 'number') {
          addCssValueMapping('--fs', `pow(1.125, ${index})`, token);
        }
      }
    }
    if (themeMod.fontWeight) {
      for (let [token, rawVal] of Object.entries(themeMod.fontWeight)) {
        let cssVal = typeof rawVal === 'string' ? rawVal : rawVal?.default;
        if (typeof cssVal === 'string') {
          addCssValueMapping('fontWeight', cssVal, token);
        }
      }
    }
    addCssValueMapping('aspectRatio', '1/1', 'square');
    addCssValueMapping('aspectRatio', '16/9', 'video');
    addCssValueMapping('-webkit-tap-highlight-color', 'rgba(0,0,0,0)', 'true');
  }

  if (propertiesJson) {
    // Exact djb2 + base62 selector hash from `packages/@react-spectrum/s2/style/style-macro.ts`
    const s2GenerateName = (index, atStart = false) => {
      if (index < 26) return String.fromCharCode(index + 97);
      if (index < 52) return String.fromCharCode(index - 26 + 65);
      if (index < 62 && !atStart) return String.fromCharCode(index - 52 + 48);
      return '_' + s2GenerateName(index - (atStart ? 52 : 62));
    };
    const s2Hash = v => {
      let h = 5381;
      for (let i = 0; i < v.length; i++) {
        h = ((h << 5) + h + v.charCodeAt(i)) >>> 0;
      }
      return h;
    };
    const s2ToBase62 = value => {
      if (value === 0) return s2GenerateName(0);
      let res = '';
      while (value) {
        let remainder = value % 62;
        res += s2GenerateName(remainder);
        value = Math.floor((value - remainder) / 62);
      }
      return res;
    };
    const s2ArbitrarySelector = (v, atStart = false) => {
      let c = s2ToBase62(s2Hash(v));
      if (atStart && /^[0-9]/.test(c)) {
        c = `_${c}`;
      }
      return c;
    };

    let invProperties = {};
    let customProperties = {};
    for (let [cssProp, code] of Object.entries(propertiesJson.properties || {})) {
      invProperties[code] = cssProp;
      if (cssProp.startsWith('--')) {
        customProperties[`-${s2ArbitrarySelector(cssProp, true)}-`] = cssProp;
      }
    }
    let invConditions = {};
    for (let [prelude, code] of Object.entries(propertiesJson.conditions || {})) {
      invConditions[code] = prelude;
    }
    let invValues = {};
    for (let [cssProp, valMap] of Object.entries(propertiesJson.values || {})) {
      let inv = {};
      for (let [cssVal, code] of Object.entries(valMap || {})) {
        inv[code] = cssVal;
      }
      invValues[cssProp] = inv;
    }

    // Collect hashed conditions (e.g. `:lang(ja, ko, zh)`, `:lang(zh-HK)`) and hashed theme values
    // (e.g. Arabic/Hebrew fontFamily stacks) from `spectrum-theme.ts` that are not in `properties.json`.
    let hashedConditions = {};
    const collectThemeConditionsAndValues = (obj, cssPropHint = null) => {
      if (!obj || typeof obj !== 'object') return;
      if (Array.isArray(obj)) {
        for (let item of obj) collectThemeConditionsAndValues(item, cssPropHint);
        return;
      }
      for (let [k, v] of Object.entries(obj)) {
        if (/^[@:]/.test(k) && !(k in (propertiesJson.conditions || {}))) {
          hashedConditions[s2ArbitrarySelector(k)] = k;
        }
        if (typeof v === 'string' && cssPropHint) {
          let existing = propertiesJson.values?.[cssPropHint];
          if (!existing || !(v in existing)) {
            if (!invValues[cssPropHint]) invValues[cssPropHint] = {};
            invValues[cssPropHint][s2ArbitrarySelector(v)] = v;
          }
        } else if (v && typeof v === 'object') {
          collectThemeConditionsAndValues(v, cssPropHint);
        }
      }
    };
    if (loadedTheme?.theme) {
      let {theme, themeMod} = loadedTheme;
      for (let [condKey, prelude] of Object.entries(theme.conditions || {})) {
        let preludes = Array.isArray(prelude) ? prelude : [prelude];
        for (let p of preludes) {
          if (typeof p === 'string' && !(p in (propertiesJson.conditions || {}))) {
            hashedConditions[s2ArbitrarySelector(condKey)] = p;
          }
        }
      }
      for (let [propKey, propDef] of Object.entries(theme.properties || {})) {
        if (propDef && typeof propDef === 'object' && !Array.isArray(propDef)) {
          let cssPropHint =
            propKey === 'fontFamily' || propKey === 'lineHeight' || propKey === 'fontWeight'
              ? propKey
              : null;
          collectThemeConditionsAndValues(propDef.mapping || propDef, cssPropHint);
        }
      }
      if (themeMod?.fontWeight) {
        collectThemeConditionsAndValues(themeMod.fontWeight, 'fontWeight');
      }
    }

    // Hash theme token CSS values absent from `properties.json` (e.g. `backgroundColor: 'layer-1'`)
    // so they decode directly instead of falling through as opaque arbitrary hashes.
    for (let [cssProp, valueMap] of Object.entries(cssValueToTokens)) {
      let existing = propertiesJson.values?.[cssProp];
      if (!existing) continue;
      for (let cssVal of Object.keys(valueMap)) {
        if (!(cssVal in existing)) {
          if (!invValues[cssProp]) invValues[cssProp] = {};
          invValues[cssProp][s2ArbitrarySelector(cssVal)] = cssVal;
        }
      }
    }

    decoder = {
      properties: invProperties,
      conditions: invConditions,
      ...(Object.keys(hashedConditions).length > 0 ? {hashedConditions} : {}),
      ...(Object.keys(customProperties).length > 0 ? {customProperties} : {}),
      values: invValues,
      conditionAliases: loadedTheme?.theme?.conditions || undefined,
      cssValueToTokens,
      baseColorCssValueToTokens,
      cssPropertyToThemeProperty
    };
  }

  return {decoder, visualTokens};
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

  // 4. Style macro decoder & visual tokens from targetRoot/packages/@react-spectrum/s2/style
  let {decoder, visualTokens} = extractDecoderAndVisualTokens(s2Dir);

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
      ...(decoder ? {decoder} : {}),
      ...(visualTokens ? {visualTokens} : {})
    }
  };
}
