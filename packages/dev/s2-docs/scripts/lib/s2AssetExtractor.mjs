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
import {fileURLToPath, pathToFileURL} from 'node:url';
import fs from 'node:fs';
import glob from 'fast-glob';
import path from 'node:path';
import {ts} from 'ts-morph';
import vm from 'node:vm';

const MAIN_REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const MAIN_REPO_S2_REQUIRE = createRequire(
  path.join(MAIN_REPO_ROOT, 'packages/@react-spectrum/s2/style/spectrum-theme.ts')
);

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
  let capturedStyleMacroMod = null;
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
            capturedStyleMacroMod = loaded;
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
      try {
        return nodeRequire(specifier);
      } catch (err) {
        if (err && (err.code === 'MODULE_NOT_FOUND' || err.code === 'ERR_MODULE_NOT_FOUND')) {
          return MAIN_REPO_S2_REQUIRE(specifier);
        }
        throw err;
      }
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
  return {themeMod, theme: capturedTheme, styleMacroMod: capturedStyleMacroMod};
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

function extractVisualTokens(loadedTheme) {
  let visualTokens = undefined;

  if (loadedTheme?.theme && loadedTheme?.themeMod) {
    let {theme, themeMod} = loadedTheme;
    let resolveColorToken = themeMod.resolveColorToken;

    // Identify baseColors from `stroke` mapping (which is { none, currentColor, ...baseColors })
    let strokeMapping = theme.properties.stroke?.mapping || {};
    let baseColorKeySet = new Set(
      Object.keys(strokeMapping).filter(k => k !== 'none' && k !== 'currentColor')
    );

    // 1. Visual colors
    let resolveVisualColorEntry = (token, raw, semantic) => {
      try {
        let resolved = resolveColorToken(raw);
        let light = parseCssColorToRgba(resolved.light);
        let dark = parseCssColorToRgba(resolved.dark);
        if (!light || !dark) {
          return null;
        }
        let entry = {token, semantic, light, dark};
        let forcedColors =
          (raw && typeof raw === 'object' && raw.forcedColors) ||
          (semantic ? resolved.forcedColors : undefined);
        if (forcedColors) {
          entry.forcedColors = forcedColors;
        }
        return entry;
      } catch {
        // Skip dynamic or non-RGB color expressions like `auto`
        return null;
      }
    };

    let extractSemanticColors = () => {
      let result = {};
      if (typeof resolveColorToken !== 'function') {
        return result;
      }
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
          let entry = resolveVisualColorEntry(token, raw, true);
          if (entry) {
            entries.push(entry);
          }
        }
        if (entries.length > 0) {
          result[role] = entries;
        }
      }
      return result;
    };

    let baseColors = [];
    if (typeof resolveColorToken === 'function') {
      for (let token of baseColorKeySet) {
        let entry = resolveVisualColorEntry(token, strokeMapping[token], false);
        if (entry) {
          baseColors.push(entry);
        }
      }
    }

    let semanticColors = extractSemanticColors();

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

function classifyThemePropertyCategory(propName, isColorProp) {
  if (isColorProp || COLOR_ROLES.includes(propName)) {
    return 'color';
  }
  if (
    /^(?:width|height|minWidth|maxWidth|minHeight|maxHeight|size|minSize|maxSize|padding|margin|gap|rowGap|columnGap|inset|top|bottom|left|right|borderRadius|border.*Radius|borderWidth|border.*Width|outlineWidth|outlineOffset|scrollPadding|scrollMargin|flexBasis|aspectRatio|textIndent|strokeWidth)$/.test(
      propName
    )
  ) {
    return 'dimensions';
  }
  if (
    /^(?:font|lineHeight|lineClamp|listStyle|text|verticalAlign|hyphens|whiteSpace|wordBreak|overflowWrap|truncate|letterSpacing|boxDecorationBreak)/.test(
      propName
    )
  ) {
    return 'text';
  }
  if (
    /^(?:boxShadow|opacity|filter|backdropFilter|mixBlendMode|backgroundBlendMode|isolation|transition|animation|transform|translate|scale|rotate|perspective|backfaceVisibility|willChange)/.test(
      propName
    )
  ) {
    return 'effects';
  }
  if (
    /^(?:display|flex|grid|align|justify|place|order|position|float|clear|overflow|zIndex|container|columns|break|boxSizing|visibility|objectFit|objectPosition)/.test(
      propName
    )
  ) {
    return 'layout';
  }
  return 'misc';
}

function extractThemePropertyDef(propName, prop, styleMacroMod) {
  if (!prop) {
    return {values: [], additionalTypes: []};
  }
  if (Array.isArray(prop)) {
    return {values: prop.map(String), additionalTypes: []};
  }

  let ctorName = prop.constructor?.name;
  let ExpandedProperty = styleMacroMod?.ExpandedProperty;
  let SizingProperty = styleMacroMod?.SizingProperty;
  let PercentageProperty = styleMacroMod?.PercentageProperty;
  let MappedProperty = styleMacroMod?.MappedProperty;
  let ArbitraryProperty = styleMacroMod?.ArbitraryProperty;

  if ((ExpandedProperty && prop instanceof ExpandedProperty) || ctorName === 'ExpandedProperty') {
    if (prop.mapping) {
      return extractThemePropertyDef(propName, prop.mapping, styleMacroMod);
    }
    if (propName === 'textDecoration') {
      return {values: ['underline', 'overline', 'line-through', 'none'], additionalTypes: []};
    }
    if (propName === 'scaleX' || propName === 'scaleY') {
      return {values: [], additionalTypes: ['number', 'lengthPercentage']};
    }
    if (propName === 'lineClamp') {
      return {values: [], additionalTypes: ['number']};
    }
    if (propName === 'backgroundImage') {
      return {values: ['string', 'LinearGradient'], additionalTypes: []};
    }
    return {values: ['string', 'number'], additionalTypes: ['number']};
  }

  if ((SizingProperty && prop instanceof SizingProperty) || ctorName === 'SizingProperty') {
    let values = Array.isArray(prop.mapping)
      ? prop.mapping.map(String)
      : Object.keys(prop.mapping || {});
    return {values, additionalTypes: ['lengthPercentage', 'number']};
  }

  if (
    (PercentageProperty && prop instanceof PercentageProperty) ||
    ctorName === 'PercentageProperty'
  ) {
    let values = Array.isArray(prop.mapping)
      ? prop.mapping.map(String)
      : Object.keys(prop.mapping || {});
    return {values, additionalTypes: ['lengthPercentage']};
  }

  if (
    (MappedProperty && prop instanceof MappedProperty) ||
    ctorName === 'MappedProperty' ||
    ctorName === 'ColorProperty' ||
    ctorName === 'SpectrumColorProperty'
  ) {
    let values = Array.isArray(prop.mapping)
      ? prop.mapping.map(String)
      : Object.keys(prop.mapping || {});
    return {values, additionalTypes: []};
  }

  if (
    (ArbitraryProperty && prop instanceof ArbitraryProperty) ||
    ctorName === 'ArbitraryProperty'
  ) {
    return {values: ['string', 'number'], additionalTypes: ['number']};
  }

  if (typeof prop === 'object') {
    return {values: Object.keys(prop), additionalTypes: []};
  }

  return {values: [], additionalTypes: []};
}

function buildStyleCategoriesFromTheme(theme, styleMacroMod, docCategories = {}) {
  let styleCategories = {
    color: {},
    dimensions: {},
    text: {},
    effects: {},
    layout: {},
    misc: {},
    conditions: {}
  };

  let docMeta = new Map();
  let docConditionMeta = new Map();
  for (let [cat, defs] of Object.entries(docCategories || {})) {
    for (let [propName, def] of Object.entries(defs || {})) {
      if (cat === 'conditions') {
        docConditionMeta.set(propName, def);
      } else {
        docMeta.set(propName, {category: cat, def});
      }
    }
  }

  let ColorProperty = styleMacroMod?.ColorProperty;
  let themeProps = theme.properties || {};
  let themeShorthands = theme.shorthands || {};

  const recordProp = (propName, def, isColorProp) => {
    let meta = docMeta.get(propName);
    let cat = meta?.category || classifyThemePropertyCategory(propName, isColorProp);
    if (!styleCategories[cat]) {
      styleCategories[cat] = {};
    }
    styleCategories[cat][propName] = {
      values: def.values,
      additionalTypes: def.additionalTypes || [],
      mapping: meta?.def?.mapping || undefined,
      description: meta?.def?.description || undefined
    };
  };

  for (let [propName, prop] of Object.entries(themeProps)) {
    let isColorProp =
      (ColorProperty && prop instanceof ColorProperty) ||
      prop?.constructor?.name === 'SpectrumColorProperty' ||
      prop?.constructor?.name === 'ColorProperty';
    let def = extractThemePropertyDef(propName, prop, styleMacroMod);
    recordProp(propName, def, isColorProp);
  }

  for (let [shorthandName, shorthand] of Object.entries(themeShorthands)) {
    if (shorthandName in themeProps) {
      continue;
    }
    let def;
    let isColorProp = false;
    if (Array.isArray(shorthand) && shorthand.length > 0) {
      let targetName = shorthand[0];
      let targetProp = themeProps[targetName];
      isColorProp =
        (ColorProperty && targetProp instanceof ColorProperty) ||
        targetProp?.constructor?.name === 'SpectrumColorProperty' ||
        targetProp?.constructor?.name === 'ColorProperty';
      def = extractThemePropertyDef(shorthandName, targetProp, styleMacroMod);
    } else if (typeof shorthand === 'function') {
      if (shorthandName === 'truncate') {
        def = {values: ['true', 'false'], additionalTypes: []};
      } else if (shorthandName === 'font' && themeProps.fontSize) {
        def = extractThemePropertyDef('font', themeProps.fontSize, styleMacroMod);
      } else {
        def = {values: ['string', 'number'], additionalTypes: ['number']};
      }
    } else {
      continue;
    }
    recordProp(shorthandName, def, isColorProp);
  }

  for (let [condKey, condVal] of Object.entries(theme.conditions || {})) {
    let meta = docConditionMeta.get(condKey);
    styleCategories.conditions[condKey] = {
      values: meta?.values || (typeof condVal === 'string' ? [condVal] : []),
      additionalTypes: meta?.additionalTypes || [],
      mapping: meta?.mapping || undefined,
      description: meta?.description || (typeof condVal === 'string' ? condVal : undefined)
    };
  }

  return styleCategories;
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

  // 3. Load S2 theme from targetRoot/packages/@react-spectrum/s2/style/spectrum-theme.ts
  // When spectrum-theme.ts exists, failure to evaluate it must fail snapshot generation so we
  // never silently ship an incomplete style catalog or missing visual tokens.
  let s2StyleDir = path.join(s2Dir, 'style');
  let themePath = path.join(s2StyleDir, 'spectrum-theme.ts');
  let loadedTheme = null;
  if (fs.existsSync(themePath)) {
    try {
      loadedTheme = loadS2ThemeModule(s2StyleDir);
    } catch (err) {
      throw new Error(
        `Failed to evaluate S2 theme from '${themePath}': ${err instanceof Error ? err.message : String(err)}`
      );
    }
    if (!loadedTheme?.theme) {
      throw new Error(
        `Failed to capture S2 theme from '${themePath}': createTheme(...) was not invoked.`
      );
    }
  }

  // Optional docs metadata (category grouping, descriptions, spacingScale) from targetRoot
  let docCategories = {};
  let spacingScale = {};
  let stylePropsPath = path.join(targetRoot, 'packages/dev/s2-docs/src/styleProperties.ts');
  if (fs.existsSync(stylePropsPath)) {
    try {
      let styleMod = loadStylePropertiesModule(stylePropsPath);
      docCategories = buildStyleCategoriesFromModule(styleMod);
      spacingScale = styleMod.spacingTypeValues || {};
    } catch (err) {
      console.warn(
        `[snapshotExtractor] Failed to evaluate S2 style macro properties from '${stylePropsPath}': ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // Authoritatively build styleCategories from spectrum-theme.ts when available; fall back to
  // styleProperties.ts only when spectrum-theme.ts does not exist in targetRoot.
  let styleCategories = loadedTheme?.theme
    ? buildStyleCategoriesFromTheme(loadedTheme.theme, loadedTheme.styleMacroMod, docCategories)
    : docCategories;

  // 4. Style macro visual tokens from the already-loaded S2 theme
  let visualTokens = extractVisualTokens(loadedTheme);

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
