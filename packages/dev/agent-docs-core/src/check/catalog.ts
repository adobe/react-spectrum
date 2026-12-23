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

import {BUILTIN_THEME_CONDITIONS, CSS_VALUE_ALIAS_SUGGESTIONS} from '../styleHints.js';
import {ColorRole, S2Assets, VisualScaleEntry} from '../types.js';
import {editDistance} from '../query/shared.js';
import {oklabDeltaE, parseColorString} from '../query/tokenMatch.js';

// Built-in fallback token maps when snapshot visualTokens is unavailable (e.g. offline without cache)
const FALLBACK_BORDER_RADIUS: VisualScaleEntry[] = [
  {token: 'none', px: 0, cssValue: '0px'},
  {token: 'sm', px: 4, cssValue: '0.25rem'},
  {token: 'default', px: 8, cssValue: '0.5rem'},
  {token: 'lg', px: 10, cssValue: '0.625rem'},
  {token: 'xl', px: 16, cssValue: '1rem'},
  {token: 'full', px: 9999, cssValue: '9999px'}
];

const FALLBACK_BORDER_WIDTH: VisualScaleEntry[] = [
  {token: '0', px: 0, cssValue: '0px'},
  {token: '1', px: 1, cssValue: '1px'},
  {token: '2', px: 2, cssValue: '2px'},
  {token: '4', px: 4, cssValue: '4px'}
];

const FALLBACK_SPACING_NUMS = [0, 2, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 56, 64, 80, 96];

const PADDING_PROPS = new Set([
  'padding',
  'paddingX',
  'paddingY',
  'paddingTop',
  'paddingBottom',
  'paddingStart',
  'paddingEnd'
]);

const SPACING_PROPS = new Set([
  'margin',
  'marginX',
  'marginY',
  'marginTop',
  'marginBottom',
  'marginStart',
  'marginEnd',
  'gap',
  'rowGap',
  'columnGap',
  'scrollPadding',
  'scrollPaddingX',
  'scrollPaddingY',
  'scrollPaddingTop',
  'scrollPaddingBottom',
  'scrollPaddingStart',
  'scrollPaddingEnd',
  'scrollMargin',
  'scrollMarginX',
  'scrollMarginY',
  'scrollMarginTop',
  'scrollMarginBottom',
  'scrollMarginStart',
  'scrollMarginEnd'
]);

const SIZING_PROPS = new Set([
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'size',
  'minSize',
  'maxSize',
  'flexBasis'
]);

const RADIUS_PROPS = new Set([
  'borderRadius',
  'borderTopRadius',
  'borderBottomRadius',
  'borderStartRadius',
  'borderEndRadius',
  'borderTopStartRadius',
  'borderTopEndRadius',
  'borderBottomStartRadius',
  'borderBottomEndRadius'
]);

const BORDER_WIDTH_PROPS = new Set([
  'borderWidth',
  'borderXWidth',
  'borderYWidth',
  'borderTopWidth',
  'borderBottomWidth',
  'borderStartWidth',
  'borderEndWidth',
  'outlineWidth'
]);

const COLOR_PROPS = new Set<ColorRole>([
  'backgroundColor',
  'color',
  'borderColor',
  'outlineColor',
  'fill',
  'stroke'
]);

export interface StyleCatalogProperty {
  values: Set<string>;
  allowsAnyString: boolean;
  allowsAnyNumber: boolean;
  allowsLengthPercentage: boolean;
  isColorProp: boolean;
  templatePatterns: RegExp[];
}

export interface StyleCatalogIndex {
  properties: Map<string, StyleCatalogProperty>;
  conditions: Set<string>;
}

const LENGTH_PERCENTAGE_RE =
  /^-?\d+(?:\.\d+)?(%|vw|svw|dvw|vh|svh|dvh|vmin|svmin|dvmin|vmax|svmax|dvmax|cqw|cqh|cqmin|cqmax|lh|rlh)$/;
const FRACTION_RE = /^\d+\/\d+$/;
const CSS_GLOBAL_KEYWORDS = new Set(['inherit', 'initial', 'unset']);
const CSS_FN_RE =
  /^(?:calc|self|var|min|max|clamp|round|mod|rem|sin|cos|tan|asin|acos|atan|atan2|pow|sqrt|hypot|log|exp|abs|sign|fit-content|minmax|repeat|light-dark|color-mix|linear-gradient|radial-gradient|conic-gradient|url|env)\(/i;
const POSITION_KEYWORD_VALUES = [
  'bottom',
  'center',
  'left',
  'left bottom',
  'left top',
  'right',
  'right bottom',
  'right top',
  'top'
];

function parseLengthPxExact(val: string): number | null {
  const s = val.trim().toLowerCase();
  const pxMatch = /^(-?(?:\d+\.?\d*|\.\d+))px$/.exec(s);
  if (pxMatch) {
    const num = Number(pxMatch[1]);
    return Number.isFinite(num) ? num : null;
  }
  const remMatch = /^(-?(?:\d+\.?\d*|\.\d+))rem$/.exec(s);
  if (remMatch) {
    const num = Number(remMatch[1]);
    return Number.isFinite(num) ? Math.round(num * 16 * 1000) / 1000 : null;
  }
  if (s === '0') {
    return 0;
  }
  return null;
}

export function findExactTokenForArbitrary(
  propName: string,
  rawInner: string,
  s2Assets: S2Assets | null
): {tokenDisplay: string; note?: string} | null {
  const inner = rawInner.trim();
  const lower = inner.toLowerCase();
  const vt = s2Assets?.styleMacro?.visualTokens;

  // 1. Padding
  if (PADDING_PROPS.has(propName)) {
    const px = parseLengthPxExact(inner);
    if (px !== null) {
      const entries =
        vt?.padding ||
        FALLBACK_SPACING_NUMS.map(n => ({token: String(n), px: n, cssValue: `${n}px`}));
      const hit = entries.find(e => e.px === px);
      if (hit) {
        return {tokenDisplay: /^-?\d+$/.test(hit.token) ? hit.token : `'${hit.token}'`};
      }
    }
    return null;
  }

  // 2. Spacing / Margin / Gap
  if (SPACING_PROPS.has(propName)) {
    if (lower === 'auto' && propName.startsWith('margin')) {
      return {tokenDisplay: `'auto'`};
    }
    const px = parseLengthPxExact(inner);
    if (px !== null) {
      const entries =
        vt?.spacing ||
        FALLBACK_SPACING_NUMS.map(n => ({token: String(n), px: n, cssValue: `${n / 16}rem`}));
      const allowNeg = propName.startsWith('margin');
      const hit = entries.find(e => e.px === px || (allowNeg && e.px === -px && px < 0));
      if (hit) {
        const tok = px < 0 && hit.px !== px ? String(px) : hit.token;
        return {tokenDisplay: /^-?\d+$/.test(tok) ? tok : `'${tok}'`};
      }
    }
    return null;
  }

  // 3. Sizing (width, height, size, flexBasis, min/max)
  if (SIZING_PROPS.has(propName)) {
    if (lower === '100%') return {tokenDisplay: `'full'`};
    if (lower === 'auto' && !propName.startsWith('max')) return {tokenDisplay: `'auto'`};
    if (lower === 'fit-content') return {tokenDisplay: `'fit'`};
    if (lower === 'min-content') return {tokenDisplay: `'min'`};
    if (lower === 'max-content') return {tokenDisplay: `'max'`};
    if (lower === '100vw' && propName.toLowerCase().includes('width'))
      return {tokenDisplay: `'screen'`};
    if (lower === '100vh' && propName.toLowerCase().includes('height'))
      return {tokenDisplay: `'screen'`};
    if (lower === '0px' || lower === '0') return {tokenDisplay: '0'};
    return null;
  }

  // 4. Inset / top / left / right / bottom
  if (
    [
      'inset',
      'insetX',
      'insetY',
      'insetStart',
      'insetEnd',
      'top',
      'bottom',
      'left',
      'right'
    ].includes(propName)
  ) {
    if (lower === '100%') return {tokenDisplay: `'full'`};
    if (lower === 'auto') return {tokenDisplay: `'auto'`};
    const px = parseLengthPxExact(inner);
    if (px !== null && (FALLBACK_SPACING_NUMS.includes(Math.abs(px)) || px === 0)) {
      return {tokenDisplay: String(px)};
    }
    return null;
  }

  // 5. Border radius
  if (RADIUS_PROPS.has(propName)) {
    const px = parseLengthPxExact(inner);
    const entries = vt?.borderRadius || FALLBACK_BORDER_RADIUS;
    if (px !== null) {
      const hit = entries.find(e => e.px === px);
      if (hit) {
        return {tokenDisplay: `'${hit.token}'`};
      }
    }
    return null;
  }

  // 6. Border width
  if (BORDER_WIDTH_PROPS.has(propName)) {
    const px = parseLengthPxExact(inner);
    const entries = vt?.borderWidth || FALLBACK_BORDER_WIDTH;
    if (px !== null) {
      const hit = entries.find(e => e.px === px);
      if (hit) {
        return {tokenDisplay: /^\d+$/.test(hit.token) ? hit.token : `'${hit.token}'`};
      }
    }
    return null;
  }

  // 7. Colors
  if (COLOR_PROPS.has(propName as ColorRole)) {
    if (lower === 'transparent' || lower === 'white' || lower === 'black') {
      return {tokenDisplay: `'${lower}'`};
    }
    const parsed = parseColorString(inner);
    if (parsed && vt) {
      const role = propName as ColorRole;
      const semanticHit = (vt.semanticColors[role] || []).find(
        e => oklabDeltaE(parsed, e.light) === 0 || oklabDeltaE(parsed, e.dark) === 0
      );
      if (semanticHit) {
        return {
          tokenDisplay: `'${semanticHit.token}'`,
          note: 'semantic color token (adapts to light & dark mode)'
        };
      }
      const baseHit = (vt.baseColors || []).find(
        e => oklabDeltaE(parsed, e.light) === 0 || oklabDeltaE(parsed, e.dark) === 0
      );
      if (baseHit) {
        return {
          tokenDisplay: `'${baseHit.token}'`,
          note: 'Spectrum color token (adapts to light & dark mode)'
        };
      }
    }
  }

  return null;
}

export function getExpectedFontColor(fontToken: string): string | null {
  const type = fontToken.split('-')[0];
  switch (type) {
    case 'ui':
    case 'body':
      return 'body';
    case 'heading':
      return 'heading';
    case 'title':
      return 'title';
    case 'detail':
      return 'detail';
    case 'code':
      return 'code';
    default:
      return null;
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileTemplateValuePattern(val: string): RegExp | null {
  if (!val.includes('${')) {
    return null;
  }
  const parts = val.split(/(\$\{(?:number|string)\})/g);
  const regexBody = parts
    .map(part => {
      if (part === '${number}') {
        return '-?\\d+(?:\\.\\d+)?';
      }
      if (part === '${string}') {
        return '.+';
      }
      return escapeRegExp(part);
    })
    .join('');
  return new RegExp(`^${regexBody}$`);
}

function expandBaseColorTokens(values: Set<string>, s2Assets: S2Assets | null): boolean {
  if (!values.has('baseColors')) {
    return false;
  }
  values.delete('baseColors');
  const baseColors = s2Assets?.styleMacro?.visualTokens?.baseColors || [];
  if (baseColors.length === 0) {
    return true;
  }
  for (const entry of baseColors) {
    values.add(entry.token);
  }
  values.add('transparent');
  values.add('black');
  values.add('white');
  return false;
}

export function buildStyleCatalogIndex(s2Assets: S2Assets | null): StyleCatalogIndex | null {
  const categories = s2Assets?.styleMacro?.categories;
  if (!categories) {
    return null;
  }
  const properties = new Map<string, StyleCatalogProperty>();
  const conditions = new Set<string>(BUILTIN_THEME_CONDITIONS);
  const spacingScale = s2Assets?.styleMacro?.spacingScale || {};

  for (const [catName, propsObj] of Object.entries(categories)) {
    if (catName === 'conditions') {
      for (const condKey of Object.keys(propsObj)) {
        conditions.add(condKey);
      }
      continue;
    }
    for (const [propName, def] of Object.entries(propsObj)) {
      const rawValues = Array.isArray(def.values) ? def.values.map(String) : [];
      const additionalTypes = new Set(
        Array.isArray(def.additionalTypes) ? def.additionalTypes : []
      );
      const values = new Set<string>();
      const templatePatterns: RegExp[] = [];

      for (const v of rawValues) {
        const re = compileTemplateValuePattern(v);
        if (re) {
          templatePatterns.push(re);
        } else {
          values.add(v);
        }
      }

      if (additionalTypes.has('baseSpacing') && Array.isArray(spacingScale.baseSpacing)) {
        for (const v of spacingScale.baseSpacing) {
          values.add(String(v));
        }
      }
      if (additionalTypes.has('negativeSpacing') && Array.isArray(spacingScale.negativeSpacing)) {
        for (const v of spacingScale.negativeSpacing) {
          values.add(String(v));
        }
      }
      if (values.has('positionKeywords') || additionalTypes.has('positionKeywords')) {
        values.delete('positionKeywords');
        for (const v of POSITION_KEYWORD_VALUES) {
          values.add(v);
        }
      }

      const missingBaseColors = expandBaseColorTokens(values, s2Assets);
      const semanticColors =
        s2Assets?.styleMacro?.visualTokens?.semanticColors?.[propName as ColorRole];
      if (Array.isArray(semanticColors)) {
        for (const entry of semanticColors) {
          values.add(entry.token);
        }
      }

      const allowsAnyString =
        missingBaseColors ||
        values.has('string') ||
        values.has('string[]') ||
        values.has('color') ||
        values.has('LinearGradient') ||
        (values.size === 0 && additionalTypes.size === 0 && templatePatterns.length === 0);
      const allowsAnyNumber = values.has('number') || additionalTypes.has('number');
      const allowsLengthPercentage = additionalTypes.has('lengthPercentage');

      properties.set(propName, {
        values,
        allowsAnyString,
        allowsAnyNumber,
        allowsLengthPercentage,
        isColorProp: catName === 'color',
        templatePatterns
      });
    }
  }

  return properties.size > 0 ? {properties, conditions} : null;
}

export function findNearestCandidate(
  query: string,
  candidates: Iterable<string>,
  maxDistance: number
): string | null {
  const qLower = query.toLowerCase();
  let best: string | null = null;
  let bestDist = maxDistance + 1;
  for (const cand of candidates) {
    if (cand === 'string' || cand === 'number' || cand === 'string[]') {
      continue;
    }
    if (Math.abs(cand.length - query.length) > maxDistance) {
      continue;
    }
    const dist = editDistance(qLower, cand.toLowerCase());
    if (dist < bestDist) {
      bestDist = dist;
      best = cand;
    }
  }
  return best;
}

export function validateCatalogValue(
  propName: string,
  propDef: StyleCatalogProperty,
  val: string | number
): {valid: boolean; suggestion?: string} {
  if (typeof val === 'number') {
    if (propDef.allowsAnyNumber || propDef.values.has(String(val))) {
      return {valid: true};
    }
    const numericCandidates = [...propDef.values]
      .map(v => Number(v))
      .filter(n => !Number.isNaN(n))
      .sort((a, b) => Math.abs(a - val) - Math.abs(b - val));
    if (numericCandidates.length > 0) {
      return {
        valid: false,
        suggestion: `Use a valid spacing/scale number such as \`${numericCandidates[0]}\`, or use \`'[${val}px]'\` / \`size(${val})\` for an arbitrary value.`
      };
    }
    return {
      valid: false,
      suggestion: `Run \`tokens --property ${propName}\` to inspect valid values for \`${propName}\`.`
    };
  }

  // String literal value
  if (
    propDef.allowsAnyString ||
    propDef.values.has(val) ||
    CSS_GLOBAL_KEYWORDS.has(val) ||
    (val.startsWith('[') && val.endsWith(']') && val.length > 2) ||
    val.startsWith('--') ||
    CSS_FN_RE.test(val)
  ) {
    return {valid: true};
  }

  if (propDef.allowsLengthPercentage && (LENGTH_PERCENTAGE_RE.test(val) || FRACTION_RE.test(val))) {
    return {valid: true};
  }

  if (propDef.templatePatterns.some(re => re.test(val))) {
    return {valid: true};
  }

  if (propDef.isColorProp) {
    const slashIdx = val.lastIndexOf('/');
    if (slashIdx > 0) {
      const base = val.slice(0, slashIdx);
      const opacity = val.slice(slashIdx + 1);
      if (/^\d+(?:\.\d+)?$/.test(opacity) && propDef.values.has(base)) {
        return {valid: true};
      }
    }
  }

  // Build actionable suggestion
  const pxMatch = /^(-?\d+(?:\.\d+)?)px$/i.exec(val);
  if (pxMatch) {
    const pxNum = Number(pxMatch[1]);
    if (propDef.allowsAnyNumber || propDef.values.has(String(pxNum))) {
      return {
        valid: false,
        suggestion: `Replace \`'${val}'\` with numeric token \`${pxNum}\` (or \`'[${val}]'\` for an arbitrary CSS value).`
      };
    }
    return {
      valid: false,
      suggestion: `Use a Spectrum token or wrap the arbitrary CSS value in brackets: \`'[${val}]'\`.`
    };
  }

  const alias = CSS_VALUE_ALIAS_SUGGESTIONS[val];
  if (alias && propDef.values.has(alias)) {
    return {
      valid: false,
      suggestion: `Did you mean \`'${alias}'\`?`
    };
  }

  const nearest = findNearestCandidate(val, propDef.values, 3);
  if (nearest) {
    return {
      valid: false,
      suggestion: `Did you mean \`'${nearest}'\`? Run \`tokens --property ${propName}\` to list valid tokens.`
    };
  }

  return {
    valid: false,
    suggestion: `Run \`tokens --property ${propName}\` to inspect valid values for \`${propName}\`.`
  };
}
