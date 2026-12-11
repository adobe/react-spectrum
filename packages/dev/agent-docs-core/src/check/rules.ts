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
  BUILTIN_THEME_CONDITIONS,
  CSS_VALUE_ALIAS_SUGGESTIONS,
  formatStateConditionHint,
  isValidBareConditionKey,
  PROPERTY_ALIAS_SUGGESTIONS
} from '../styleHints.js';
import {CheckDiagnostic, CheckSeverity, ColorRole, S2Assets, VisualScaleEntry} from '../types.js';
import {editDistance} from '../query/shared.js';
import {
  getStaticPropertyName,
  hasMacroImportAttribute,
  offsetToLineCol,
  unwrapExpression,
  walkAst
} from './astParser.js';
import type {ImportDeclaration, Node, Program} from 'oxc-parser';
import {oklabDeltaE, parseColorString} from '../query/tokenMatch.js';

export const ALL_CHECK_RULES: Array<{
  id: string;
  severity: CheckSeverity;
  summary: string;
}> = [
  {
    id: 'macro/missing-import-attribute',
    severity: 'error',
    summary: "Importing from '@react-spectrum/s2/style' without `with {type: 'macro'}`."
  },
  {
    id: 'macro/non-static-arg',
    severity: 'error',
    summary:
      'Referencing runtime variables, props, or non-macro calls inside `style()` / `iconStyle()`.'
  },
  {
    id: 'macro/concatenated-styles',
    severity: 'error',
    summary:
      'Joining `style()` outputs via template literals, `+`, `clsx`, `classnames`, or `Array.join`.'
  },
  {
    id: 'macro/inline-style-conflict',
    severity: 'error',
    summary:
      'Combining `className`/`styles` macro output with static inline `style={{...}}` on the same JSX element.'
  },
  {
    id: 'macro/unattributed-helper',
    severity: 'error',
    summary:
      "Spreading an imported helper into `style()` without `with {type: 'macro'}` on its import."
  },
  {
    id: 'macro/unknown-property',
    severity: 'error',
    summary:
      'Using an unknown property name in `style()` that is not in the S2 style macro catalog.'
  },
  {
    id: 'macro/invalid-value',
    severity: 'error',
    summary: 'Using a literal value in `style()` that is not a valid token for that S2 property.'
  },
  {
    id: 'macro/invalid-condition',
    severity: 'error',
    summary:
      'Using an invalid bare condition key (such as `hovered` instead of `isHovered` or `:hover`) inside `style()`.'
  },
  {
    id: 'macro/arbitrary-value-has-token',
    severity: 'warning',
    summary:
      "Using an arbitrary bracket value (e.g. `'[16px]'`, `'[100%]'`) when an exact S2 token exists."
  },
  {
    id: 'macro/redundant-color-with-font',
    severity: 'warning',
    summary: 'Setting `color` alongside a `font` shorthand that already sets the exact same color.'
  },
  {
    id: 'macro/unsafe-style',
    severity: 'warning',
    summary:
      'Using `UNSAFE_style` or `UNSAFE_className` escape hatches instead of S2 `styles={style(...)}`.'
  }
];

const S2_STYLE_MODULE = '@react-spectrum/s2/style';
const CONCAT_HELPER_NAMES = new Set(['clsx', 'classnames', 'classNames', 'cn', 'twMerge', 'cx']);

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

interface ImportBindingInfo {
  localName: string;
  importedName: string;
  moduleSpecifier: string;
  hasMacroAttribute: boolean;
  isTypeOnly: boolean;
  declNode: ImportDeclaration;
}

function sliceNodeText(source: string, node: Node): string {
  const start = Math.max(0, node.start);
  const end = Math.min(source.length, Math.max(start, node.end));
  return source.slice(start, end).trim();
}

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

const SCOPE_NODE_TYPES = new Set([
  'Program',
  'BlockStatement',
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'CatchClause',
  'SwitchStatement'
]);

const FUNCTION_SCOPE_TYPES = new Set([
  'Program',
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression'
]);

function collectPatternNames(pattern: Node | null | undefined, out: string[]): void {
  if (!pattern) {
    return;
  }
  if (pattern.type === 'Identifier') {
    out.push(pattern.name);
  } else if (pattern.type === 'AssignmentPattern') {
    collectPatternNames(pattern.left, out);
  } else if (pattern.type === 'RestElement') {
    collectPatternNames(pattern.argument, out);
  } else if (pattern.type === 'ArrayPattern') {
    for (const el of pattern.elements) {
      collectPatternNames(el, out);
    }
  } else if (pattern.type === 'ObjectPattern') {
    for (const prop of pattern.properties) {
      if (prop.type === 'RestElement') {
        collectPatternNames(prop.argument, out);
      } else if (prop.type === 'Property') {
        collectPatternNames(prop.value, out);
      }
    }
  }
}

function getMemberChainRoot(node: Node): {rootName: string | null; computedKeys: Node[]} {
  const computedKeys: Node[] = [];
  let cur: Node = unwrapExpression(node);
  while (cur.type === 'MemberExpression') {
    if (cur.computed) {
      computedKeys.push(cur.property);
    }
    cur = unwrapExpression(cur.object);
  }
  return {
    rootName: cur.type === 'Identifier' ? cur.name : null,
    computedKeys
  };
}

function findExactTokenForArbitrary(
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

function getExpectedFontColor(fontToken: string): string | null {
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

interface StyleCatalogProperty {
  values: Set<string>;
  allowsAnyString: boolean;
  allowsAnyNumber: boolean;
  allowsLengthPercentage: boolean;
  isColorProp: boolean;
  templatePatterns: RegExp[];
}

interface StyleCatalogIndex {
  properties: Map<string, StyleCatalogProperty>;
  conditions: Set<string>;
}

const LENGTH_PERCENTAGE_RE =
  /^-?\d+(?:\.\d+)?(%|vw|svw|dvw|vh|svh|dvh|vmin|svmin|dvmin|vmax|svmax|dvmax|cqw|cqh|cqmin|cqmax|lh|rlh)$/;
const FRACTION_RE = /^\d+\/\d+$/;
const CSS_FN_RE =
  /^(?:calc|self|var|min|max|clamp|fit-content|minmax|repeat|light-dark|color-mix|linear-gradient|radial-gradient|conic-gradient|url|env)\(/i;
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

function buildStyleCatalogIndex(s2Assets: S2Assets | null): StyleCatalogIndex | null {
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

      let missingBaseColors = false;
      if (values.has('baseColors')) {
        values.delete('baseColors');
        const baseColors = s2Assets?.styleMacro?.visualTokens?.baseColors || [];
        if (baseColors.length > 0) {
          for (const entry of baseColors) {
            values.add(entry.token);
          }
          values.add('transparent');
          values.add('black');
          values.add('white');
        } else {
          missingBaseColors = true;
        }
      }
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

function findNearestCandidate(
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

function validateCatalogValue(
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

export function checkSourceFile(
  program: Program,
  lineStarts: number[],
  source: string,
  displayFilePath: string,
  s2Assets: S2Assets | null
): CheckDiagnostic[] {
  const diagnostics: CheckDiagnostic[] = [];
  const styleCatalog = buildStyleCatalogIndex(s2Assets);

  // Track imports and macro-bound identifiers
  const importsByLocal = new Map<string, ImportBindingInfo>();
  const s2MacroFnLocals = new Map<string, 'style' | 'iconStyle'>();
  const macroImportedLocals = new Set<string>();
  const macroNamespaces = new Set<string>();

  const pushDiag = (
    offset: number,
    severity: CheckSeverity,
    rule: string,
    message: string,
    suggestion?: string,
    docsId = 's2:styling'
  ) => {
    const pos = offsetToLineCol(lineStarts, offset);
    diagnostics.push({
      file: displayFilePath,
      line: pos.line,
      col: pos.col,
      severity,
      rule,
      message,
      ...(suggestion ? {suggestion} : {}),
      docsId
    });
  };

  // Pass 1: Collect imports & check `macro/missing-import-attribute`
  for (const stmt of program.body) {
    if (stmt.type !== 'ImportDeclaration') {
      continue;
    }
    const modSpec = stmt.source.value;
    const isMacroAttr = hasMacroImportAttribute(stmt);
    const declTypeOnly = stmt.importKind === 'type';

    const recordBinding = (localName: string, importedName: string, isTypeOnly: boolean) => {
      importsByLocal.set(localName, {
        localName,
        importedName,
        moduleSpecifier: modSpec,
        hasMacroAttribute: isMacroAttr,
        isTypeOnly,
        declNode: stmt
      });
      if (!isTypeOnly && isMacroAttr) {
        macroImportedLocals.add(localName);
      }
      if (
        !isTypeOnly &&
        modSpec === S2_STYLE_MODULE &&
        (importedName === 'style' || importedName === 'iconStyle')
      ) {
        s2MacroFnLocals.set(localName, importedName);
      }
    };

    let hasNonTypeRuntimeImport = false;

    for (const spec of stmt.specifiers) {
      if (spec.type === 'ImportDefaultSpecifier') {
        recordBinding(spec.local.name, 'default', declTypeOnly);
        if (!declTypeOnly) {
          hasNonTypeRuntimeImport = true;
        }
      } else if (spec.type === 'ImportNamespaceSpecifier') {
        recordBinding(spec.local.name, '*', declTypeOnly);
        if (!declTypeOnly) {
          hasNonTypeRuntimeImport = true;
          if (isMacroAttr) {
            macroNamespaces.add(spec.local.name);
          }
        }
      } else if (spec.type === 'ImportSpecifier') {
        const importedName =
          spec.imported.type === 'Identifier' ? spec.imported.name : String(spec.imported.value);
        const isTypeOnly = declTypeOnly || spec.importKind === 'type';
        recordBinding(spec.local.name, importedName, isTypeOnly);
        if (!isTypeOnly) {
          hasNonTypeRuntimeImport = true;
        }
      }
    }

    // Rule 1: `macro/missing-import-attribute`
    if (modSpec === S2_STYLE_MODULE && hasNonTypeRuntimeImport && !isMacroAttr) {
      pushDiag(
        stmt.start,
        'error',
        'macro/missing-import-attribute',
        `Import from '${S2_STYLE_MODULE}' is missing \`with {type: 'macro'}\`.`,
        `Add \`with {type: 'macro'}\` to the import declaration (e.g. \`import {style} from '@react-spectrum/s2/style' with {type: 'macro'};\`).`
      );
    }
  }

  interface ScopeBinding {
    isStyleOutput: boolean;
    isStaticConst: boolean;
  }

  // Lexically scoped tracking of:
  // - variables initialized from `style()` / `iconStyle()` / `mergeStyles()` (`isStyleOutput`)
  // - local `const` variables whose initializers are statically evaluable (`isStaticConst`)
  const scopeByNode = new Map<Node, Map<string, ScopeBinding>>();

  const getMacroCallKind = (rawExpr: Node): 'style' | 'iconStyle' | null => {
    const expr = unwrapExpression(rawExpr);
    if (expr.type !== 'CallExpression') {
      return null;
    }
    const callee = unwrapExpression(expr.callee);
    if (callee.type === 'Identifier') {
      return s2MacroFnLocals.get(callee.name) ?? null;
    }
    if (callee.type === 'MemberExpression' && !callee.computed) {
      const obj = unwrapExpression(callee.object);
      if (
        obj.type === 'Identifier' &&
        importsByLocal.get(obj.name)?.moduleSpecifier === S2_STYLE_MODULE
      ) {
        const prop = getStaticPropertyName(callee.property, false);
        if (prop === 'style' || prop === 'iconStyle') {
          return prop;
        }
      }
    }
    return null;
  };

  const isMacroCallExpr = (rawExpr: Node): boolean => getMacroCallKind(rawExpr) !== null;

  const lookupBindingInScopes = (
    scopes: Array<Map<string, ScopeBinding>>,
    name: string
  ): ScopeBinding | undefined => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const map = scopes[i];
      if (map.has(name)) {
        return map.get(name)!;
      }
    }
    return undefined;
  };

  const lookupStyleVarInScopes = (
    scopes: Array<Map<string, ScopeBinding>>,
    name: string
  ): boolean => Boolean(lookupBindingInScopes(scopes, name)?.isStyleOutput);

  const isStyleOutputExprInScopes = (
    rawExpr: Node,
    scopes: Array<Map<string, ScopeBinding>>
  ): boolean => {
    const expr = unwrapExpression(rawExpr);
    if (isMacroCallExpr(expr)) {
      return true;
    }
    if (expr.type === 'CallExpression') {
      const callee = unwrapExpression(expr.callee);
      if (isMacroCallExpr(callee)) {
        return true;
      }
      if (callee.type === 'Identifier' && lookupStyleVarInScopes(scopes, callee.name)) {
        return true;
      }
      if (callee.type === 'Identifier' && callee.name === 'mergeStyles') {
        return true;
      }
    }
    if (expr.type === 'Identifier' && lookupStyleVarInScopes(scopes, expr.name)) {
      return true;
    }
    return false;
  };

  const isStaticConstExprInScopes = (
    rawExpr: Node,
    scopes: Array<Map<string, ScopeBinding>>
  ): boolean => {
    const expr = unwrapExpression(rawExpr);
    if (expr.type === 'Literal') {
      return true;
    }
    if (expr.type === 'UnaryExpression') {
      return isStaticConstExprInScopes(expr.argument, scopes);
    }
    if (expr.type === 'BinaryExpression' || expr.type === 'LogicalExpression') {
      return (
        isStaticConstExprInScopes(expr.left, scopes) &&
        isStaticConstExprInScopes(expr.right, scopes)
      );
    }
    if (expr.type === 'ConditionalExpression') {
      return (
        isStaticConstExprInScopes(expr.test, scopes) &&
        isStaticConstExprInScopes(expr.consequent, scopes) &&
        isStaticConstExprInScopes(expr.alternate, scopes)
      );
    }
    if (expr.type === 'TemplateLiteral') {
      return expr.expressions.every(inner => isStaticConstExprInScopes(inner, scopes));
    }
    if (expr.type === 'ArrayExpression') {
      return expr.elements.every(el => {
        if (!el) return true;
        return isStaticConstExprInScopes(el.type === 'SpreadElement' ? el.argument : el, scopes);
      });
    }
    if (expr.type === 'ObjectExpression') {
      return expr.properties.every(prop => {
        if (prop.type === 'SpreadElement') {
          return isStaticConstExprInScopes(prop.argument, scopes);
        }
        if (prop.computed && !isStaticConstExprInScopes(prop.key, scopes)) {
          return false;
        }
        return isStaticConstExprInScopes(prop.value, scopes);
      });
    }
    if (expr.type === 'Identifier') {
      if (expr.name === 'undefined' || macroImportedLocals.has(expr.name)) {
        return true;
      }
      return Boolean(lookupBindingInScopes(scopes, expr.name)?.isStaticConst);
    }
    if (expr.type === 'MemberExpression') {
      const {rootName, computedKeys} = getMemberChainRoot(expr);
      if (
        rootName &&
        (macroNamespaces.has(rootName) ||
          macroImportedLocals.has(rootName) ||
          Boolean(lookupBindingInScopes(scopes, rootName)?.isStaticConst))
      ) {
        return computedKeys.every(k => isStaticConstExprInScopes(k, scopes));
      }
      return false;
    }
    if (expr.type === 'CallExpression') {
      if (isMacroCallExpr(expr)) {
        return false;
      }
      const callee = unwrapExpression(expr.callee);
      let isAllowedMacroHelper = false;
      if (callee.type === 'Identifier') {
        const imp = importsByLocal.get(callee.name);
        if (imp && imp.hasMacroAttribute) {
          isAllowedMacroHelper = true;
        }
      } else if (callee.type === 'MemberExpression') {
        const {rootName, computedKeys} = getMemberChainRoot(callee);
        if (
          rootName &&
          (macroNamespaces.has(rootName) || macroImportedLocals.has(rootName)) &&
          computedKeys.every(k => isStaticConstExprInScopes(k, scopes))
        ) {
          isAllowedMacroHelper = true;
        }
      }
      if (!isAllowedMacroHelper) {
        return false;
      }
      return expr.arguments.every(arg =>
        isStaticConstExprInScopes(arg.type === 'SpreadElement' ? arg.argument : arg, scopes)
      );
    }
    return false;
  };

  // Pre-pass: collect lexically scoped variable bindings across all blocks/functions
  const buildScopes: Array<{type: string; map: Map<string, ScopeBinding>}> = [];
  const varDeclKindStack: string[] = [];
  walkAst(
    program,
    node => {
      if (node.type === 'FunctionDeclaration' && node.id && buildScopes.length > 0) {
        buildScopes[buildScopes.length - 1].map.set(node.id.name, {
          isStyleOutput: false,
          isStaticConst: false
        });
      }
      if (SCOPE_NODE_TYPES.has(node.type)) {
        const map = new Map<string, ScopeBinding>();
        scopeByNode.set(node, map);
        buildScopes.push({type: node.type, map});
        if (
          node.type === 'FunctionDeclaration' ||
          node.type === 'FunctionExpression' ||
          node.type === 'ArrowFunctionExpression'
        ) {
          for (const param of node.params) {
            const names: string[] = [];
            collectPatternNames(param as Node, names);
            for (const name of names) {
              map.set(name, {isStyleOutput: false, isStaticConst: false});
            }
          }
        } else if (node.type === 'CatchClause' && node.param) {
          const names: string[] = [];
          collectPatternNames(node.param as Node, names);
          for (const name of names) {
            map.set(name, {isStyleOutput: false, isStaticConst: false});
          }
        }
      } else if (node.type === 'VariableDeclaration') {
        varDeclKindStack.push(node.kind);
      } else if (node.type === 'VariableDeclarator' && buildScopes.length > 0) {
        const declKind = varDeclKindStack[varDeclKindStack.length - 1];
        let targetScope = buildScopes[buildScopes.length - 1].map;
        if (declKind === 'var') {
          for (let i = buildScopes.length - 1; i >= 0; i--) {
            if (FUNCTION_SCOPE_TYPES.has(buildScopes[i].type)) {
              targetScope = buildScopes[i].map;
              break;
            }
          }
        }
        const activeMaps = buildScopes.map(s => s.map);
        if (node.id.type === 'Identifier') {
          const isStyleOutput = Boolean(
            node.init && isStyleOutputExprInScopes(node.init, activeMaps)
          );
          const isStaticConst =
            declKind === 'const' &&
            !isStyleOutput &&
            Boolean(node.init && isStaticConstExprInScopes(node.init, activeMaps));
          targetScope.set(node.id.name, {isStyleOutput, isStaticConst});
        } else {
          const names: string[] = [];
          collectPatternNames(node.id as Node, names);
          for (const name of names) {
            targetScope.set(name, {isStyleOutput: false, isStaticConst: false});
          }
        }
      }
    },
    node => {
      if (node.type === 'VariableDeclaration') {
        varDeclKindStack.pop();
      } else if (SCOPE_NODE_TYPES.has(node.type)) {
        buildScopes.pop();
      }
    }
  );

  const activeScopes: Array<Map<string, ScopeBinding>> = [];
  const isStyleOutputExpr = (rawExpr: Node): boolean =>
    isStyleOutputExprInScopes(rawExpr, activeScopes);
  const isStaticConstIdentifier = (name: string): boolean =>
    Boolean(lookupBindingInScopes(activeScopes, name)?.isStaticConst);

  interface StaticExprContext {
    inSpread?: boolean;
    propName?: string;
    validateCatalog?: boolean;
    inStyleRoot?: boolean;
    inVariantMap?: boolean;
  }

  const checkCatalogLiteralValue = (propName: string, val: string | number, offset: number) => {
    if (!styleCatalog || propName.startsWith('--')) {
      return;
    }
    const propDef = styleCatalog.properties.get(propName);
    if (!propDef) {
      return;
    }
    const res = validateCatalogValue(propName, propDef, val);
    if (!res.valid) {
      const displayVal = typeof val === 'string' ? `'${val}'` : String(val);
      pushDiag(
        offset,
        'error',
        'macro/invalid-value',
        `Invalid value \`${displayVal}\` for S2 style property \`${propName}\`.`,
        res.suggestion
      );
    }
  };

  // Helper to check static evaluability & catalog validity inside `style(...)` / `iconStyle(...)`
  const checkStaticExpr = (rawNode: Node, context: StaticExprContext) => {
    const node = unwrapExpression(rawNode);

    // Primitives
    if (node.type === 'Literal') {
      // Rule 6: `macro/arbitrary-value-has-token`
      if (
        context.propName &&
        typeof node.value === 'string' &&
        node.value.startsWith('[') &&
        node.value.endsWith(']') &&
        node.value.length > 2
      ) {
        const innerVal = node.value.slice(1, -1);
        const tokenMatch = findExactTokenForArbitrary(context.propName, innerVal, s2Assets);
        if (tokenMatch) {
          const extra = tokenMatch.note ? ` (${tokenMatch.note})` : '';
          pushDiag(
            node.start,
            'warning',
            'macro/arbitrary-value-has-token',
            `Arbitrary value \`'${node.value}'\` for \`${context.propName}\` has an exact Spectrum token \`${tokenMatch.tokenDisplay}\`${extra}.`,
            `Replace \`'${node.value}'\` with \`${tokenMatch.tokenDisplay}\`.`
          );
        }
      } else if (
        context.validateCatalog &&
        context.propName &&
        (typeof node.value === 'string' || typeof node.value === 'number')
      ) {
        checkCatalogLiteralValue(context.propName, node.value, node.start);
      }
      return;
    }

    if (node.type === 'UnaryExpression') {
      const arg = unwrapExpression(node.argument);
      if (
        (node.operator === '-' || node.operator === '+') &&
        arg.type === 'Literal' &&
        typeof arg.value === 'number'
      ) {
        if (context.validateCatalog && context.propName) {
          const signedVal = node.operator === '-' ? -arg.value : arg.value;
          checkCatalogLiteralValue(context.propName, signedVal, node.start);
        }
        return;
      }
      checkStaticExpr(node.argument, {
        ...context,
        validateCatalog: false
      });
      return;
    }

    if (node.type === 'BinaryExpression' || node.type === 'LogicalExpression') {
      checkStaticExpr(node.left, {});
      checkStaticExpr(node.right, {});
      return;
    }

    if (node.type === 'TemplateLiteral') {
      for (const inner of node.expressions) {
        checkStaticExpr(inner, {});
      }
      return;
    }

    if (node.type === 'ArrayExpression') {
      for (const el of node.elements) {
        if (!el) {
          continue;
        }
        if (el.type === 'SpreadElement') {
          checkStaticExpr(el.argument, {inSpread: true});
        } else {
          checkStaticExpr(el, {});
        }
      }
      return;
    }

    if (node.type === 'ObjectExpression') {
      let fontLiteral: string | null = null;
      let colorPropOffset: number | null = null;
      let colorLiteral: string | null = null;

      for (const prop of node.properties) {
        if (prop.type === 'SpreadElement') {
          const spreadTarget = unwrapExpression(prop.argument);
          // Rule 5: `macro/unattributed-helper` (skip S2 style module itself, which is already
          // reported by `macro/missing-import-attribute`).
          if (spreadTarget.type === 'Identifier') {
            const imp = importsByLocal.get(spreadTarget.name);
            if (imp && !imp.hasMacroAttribute) {
              if (imp.moduleSpecifier !== S2_STYLE_MODULE) {
                pushDiag(
                  prop.start,
                  'error',
                  'macro/unattributed-helper',
                  `Spreading imported helper \`${spreadTarget.name}\` from '${imp.moduleSpecifier}' without \`with {type: 'macro'}\`.`,
                  `Add \`with {type: 'macro'}\` to the import of \`${spreadTarget.name}\` from '${imp.moduleSpecifier}'.`
                );
              }
              continue;
            }
          } else if (spreadTarget.type === 'CallExpression') {
            const spreadCallee = unwrapExpression(spreadTarget.callee);
            if (spreadCallee.type === 'Identifier') {
              const imp = importsByLocal.get(spreadCallee.name);
              if (imp && !imp.hasMacroAttribute) {
                if (imp.moduleSpecifier !== S2_STYLE_MODULE) {
                  pushDiag(
                    prop.start,
                    'error',
                    'macro/unattributed-helper',
                    `Spreading call to imported helper \`${spreadCallee.name}()\` from '${imp.moduleSpecifier}' without \`with {type: 'macro'}\`.`,
                    `Add \`with {type: 'macro'}\` to the import of \`${spreadCallee.name}\` from '${imp.moduleSpecifier}'.`
                  );
                }
                for (const arg of spreadTarget.arguments) {
                  checkStaticExpr(arg.type === 'SpreadElement' ? arg.argument : arg, {});
                }
                continue;
              }
            }
          }
          checkStaticExpr(prop.argument, {inSpread: true});
        } else if (prop.shorthand) {
          const name = prop.key.type === 'Identifier' ? prop.key.name : '';
          if (
            context.validateCatalog &&
            context.inStyleRoot &&
            styleCatalog &&
            name &&
            !name.startsWith('--') &&
            !styleCatalog.properties.has(name)
          ) {
            const alias = PROPERTY_ALIAS_SUGGESTIONS[name];
            const nearest = alias || findNearestCandidate(name, styleCatalog.properties.keys(), 2);
            pushDiag(
              prop.start,
              'error',
              'macro/unknown-property',
              `Unknown S2 style property \`${name}\`.`,
              nearest
                ? `Did you mean \`${nearest}\`?`
                : 'Run `tokens <query>` to find valid S2 style macro properties.'
            );
          }
          if (!macroImportedLocals.has(name) && !isStaticConstIdentifier(name)) {
            pushDiag(
              prop.start,
              'error',
              'macro/non-static-arg',
              `Shorthand property \`${name}\` inside \`style()\` references a runtime variable that cannot be statically evaluated by the macro bundler.`,
              `Use a literal token value or conditional key inside \`style({...})\` instead of a runtime variable.`
            );
          }
        } else {
          if (prop.computed) {
            checkStaticExpr(prop.key, {});
          }
          const keyName = getStaticPropertyName(prop.key, prop.computed);
          const propVal = unwrapExpression(prop.value);

          // Top-level property check (`macro/unknown-property`)
          let isKnownTopLevelProp = true;
          if (
            context.validateCatalog &&
            context.inStyleRoot &&
            styleCatalog &&
            keyName &&
            !keyName.startsWith('--') &&
            !styleCatalog.properties.has(keyName)
          ) {
            isKnownTopLevelProp = false;
            const alias = PROPERTY_ALIAS_SUGGESTIONS[keyName];
            const nearest =
              alias || findNearestCandidate(keyName, styleCatalog.properties.keys(), 2);
            pushDiag(
              prop.start,
              'error',
              'macro/unknown-property',
              `Unknown S2 style property \`${keyName}\`.`,
              nearest
                ? `Did you mean \`${nearest}\`?`
                : 'Run `tokens <query>` to find valid S2 style macro properties.'
            );
          }

          // Condition key check (`macro/invalid-condition`) inside conditional objects
          let childInVariantMap = false;
          if (
            context.validateCatalog &&
            context.propName &&
            !context.propName.startsWith('--') &&
            keyName
          ) {
            const isValidCondKey =
              (styleCatalog?.conditions.has(keyName) ?? false) || isValidBareConditionKey(keyName);
            if (!context.inVariantMap) {
              if (propVal.type === 'ObjectExpression') {
                // Non-condition key mapping to an object is a variant map (e.g. `variant: {accent: ...}`).
                childInVariantMap = !isValidCondKey;
              } else if (!isValidCondKey) {
                const stateHint = formatStateConditionHint(keyName);
                pushDiag(
                  prop.start,
                  'error',
                  'macro/invalid-condition',
                  `Invalid bare condition key \`${keyName}\` for \`${context.propName}\`.`,
                  stateHint ||
                    `Use a CSS selector (e.g. \`:hover\`), a boolean prop (e.g. \`isHovered\`), a theme condition (e.g. \`forcedColors\`, \`md\`), or a nested variant map.`
                );
              }
            }
          }

          const nextPropName = context.propName || keyName;
          checkStaticExpr(prop.value, {
            propName: nextPropName,
            validateCatalog: context.validateCatalog && isKnownTopLevelProp,
            inStyleRoot: false,
            inVariantMap: childInVariantMap
          });

          if (!context.propName && keyName === 'font') {
            if (propVal.type === 'Literal' && typeof propVal.value === 'string') {
              fontLiteral = propVal.value;
            }
          } else if (!context.propName && keyName === 'color') {
            if (propVal.type === 'Literal' && typeof propVal.value === 'string') {
              colorPropOffset = prop.start;
              colorLiteral = propVal.value;
            }
          }
        }
      }

      // Rule 7: `macro/redundant-color-with-font`
      if (fontLiteral && colorLiteral && colorPropOffset !== null) {
        const expected = getExpectedFontColor(fontLiteral);
        if (expected && expected === colorLiteral) {
          pushDiag(
            colorPropOffset,
            'warning',
            'macro/redundant-color-with-font',
            `Redundant \`color: '${colorLiteral}'\` alongside \`font: '${fontLiteral}'\`: the \`font\` shorthand already sets \`color: '${expected}'\`.`,
            `Remove \`color: '${colorLiteral}'\`.`
          );
        }
      }
      return;
    }

    if (node.type === 'CallExpression') {
      const callee = unwrapExpression(node.callee);
      let isAllowedMacroCall = false;
      if (callee.type === 'Identifier') {
        const imp = importsByLocal.get(callee.name);
        if (imp && imp.hasMacroAttribute) {
          isAllowedMacroCall = true;
        }
      } else if (callee.type === 'MemberExpression') {
        const {rootName, computedKeys} = getMemberChainRoot(callee);
        if (rootName && (macroNamespaces.has(rootName) || macroImportedLocals.has(rootName))) {
          isAllowedMacroCall = true;
          for (const keyNode of computedKeys) {
            checkStaticExpr(keyNode, {});
          }
        }
      }

      if (!isAllowedMacroCall) {
        const calleeText = sliceNodeText(source, callee);
        const imp = callee.type === 'Identifier' ? importsByLocal.get(callee.name) : undefined;
        if (imp && !imp.hasMacroAttribute && imp.moduleSpecifier === S2_STYLE_MODULE) {
          for (const arg of node.arguments) {
            checkStaticExpr(arg.type === 'SpreadElement' ? arg.argument : arg, {});
          }
          return;
        }
        pushDiag(
          node.start,
          'error',
          'macro/non-static-arg',
          `Non-macro function call \`${calleeText}()\` inside \`style()\` cannot be statically evaluated at build time.`,
          `Only calls to functions imported with \`with {type: 'macro'}\` (such as \`baseColor()\`, \`size()\`, \`space()\`, \`focusRing()\`, \`lightDark()\`) can be called inside \`style()\`.`
        );
        return;
      }

      for (const arg of node.arguments) {
        checkStaticExpr(arg.type === 'SpreadElement' ? arg.argument : arg, {});
      }
      return;
    }

    if (node.type === 'Identifier') {
      if (
        node.name === 'undefined' ||
        macroImportedLocals.has(node.name) ||
        isStaticConstIdentifier(node.name)
      ) {
        return;
      }
      const imp = importsByLocal.get(node.name);
      if (imp && imp.moduleSpecifier === S2_STYLE_MODULE && !imp.hasMacroAttribute) {
        return;
      }
      pushDiag(
        node.start,
        'error',
        'macro/non-static-arg',
        `Runtime identifier \`${node.name}\` inside \`style()\` cannot be statically evaluated at build time.`,
        `Use conditional keys inside \`style({ prop: { default: ..., condition: ... } })\` and pass runtime props to the returned function, or import shared helpers with \`with {type: 'macro'}\`.`
      );
      return;
    }

    if (node.type === 'MemberExpression') {
      const {rootName, computedKeys} = getMemberChainRoot(node);
      if (
        rootName &&
        (macroNamespaces.has(rootName) ||
          macroImportedLocals.has(rootName) ||
          isStaticConstIdentifier(rootName))
      ) {
        for (const keyNode of computedKeys) {
          checkStaticExpr(keyNode, {});
        }
        return;
      }
      pushDiag(
        node.start,
        'error',
        'macro/non-static-arg',
        `Runtime expression \`${sliceNodeText(source, node)}\` inside \`style()\` cannot be statically evaluated at build time.`,
        `Move runtime conditions to conditional keys inside \`style({...})\` and invoke the returned style function with props.`
      );
      return;
    }

    // Any other runtime expression (ConditionalExpression `a ? b : c`, ArrowFunction, etc.)
    pushDiag(
      node.start,
      'error',
      'macro/non-static-arg',
      `Dynamic expression \`${sliceNodeText(source, node).slice(0, 60)}\` inside \`style()\` cannot be statically evaluated at build time.`,
      `Express conditional logic with S2 style macro condition keys (e.g. \`{ default: ..., isSelected: ... }\`) instead of runtime expressions.`
    );
  };

  // Helper: detect if an inline `style={{...}}` JSX attribute contains static (non-custom-property) CSS values
  const hasStaticInlineCssProps = (rawExpr: Node): string[] => {
    const expr = unwrapExpression(rawExpr);
    if (expr.type !== 'ObjectExpression') {
      return [];
    }
    const staticProps: string[] = [];
    for (const prop of expr.properties) {
      if (prop.type !== 'Property' || prop.computed) {
        continue;
      }
      const keyName = getStaticPropertyName(prop.key, false);
      if (!keyName || keyName.startsWith('--')) {
        continue;
      }
      const val = unwrapExpression(prop.value);
      if (
        (val.type === 'Literal' &&
          (typeof val.value === 'string' || typeof val.value === 'number')) ||
        (val.type === 'UnaryExpression' &&
          unwrapExpression(val.argument).type === 'Literal' &&
          typeof (unwrapExpression(val.argument) as {value?: unknown}).value === 'number')
      ) {
        staticProps.push(keyName);
      }
    }
    return staticProps;
  };

  const reportedConcatPlusNodes = new Set<Node>();
  const flattenPlusChain = (bin: Node, operands: Node[]) => {
    const unwrapped = unwrapExpression(bin);
    if (unwrapped.type === 'BinaryExpression' && unwrapped.operator === '+') {
      reportedConcatPlusNodes.add(unwrapped);
      flattenPlusChain(unwrapped.left, operands);
      flattenPlusChain(unwrapped.right, operands);
    } else {
      operands.push(unwrapped);
    }
  };

  // Pass 2: Walk AST for rules 2–11 with active lexical scope stack
  walkAst(
    program,
    node => {
      const scopeMap = scopeByNode.get(node);
      if (scopeMap) {
        activeScopes.push(scopeMap);
      }

      // Rules 2, 5, 6, 7 + catalog rules: `style(...)` / `iconStyle(...)` call arguments
      if (node.type === 'CallExpression') {
        const macroKind = getMacroCallKind(node);
        if (macroKind) {
          for (let idx = 0; idx < node.arguments.length; idx++) {
            const arg = node.arguments[idx];
            const target = arg.type === 'SpreadElement' ? arg.argument : arg;
            checkStaticExpr(target, {
              validateCatalog: macroKind === 'style' && idx === 0,
              inStyleRoot: macroKind === 'style' && idx === 0
            });
          }
          return false;
        }
      }

      // Rule 3: `macro/concatenated-styles`
      // 3a. Template literal: `${style(...)} ...`
      if (node.type === 'TemplateLiteral') {
        const hasStyleSpan = node.expressions.some(expr => isStyleOutputExpr(expr));
        if (hasStyleSpan) {
          pushDiag(
            node.start,
            'error',
            'macro/concatenated-styles',
            'Concatenating `style()` macro output inside a template literal breaks atomic CSS layer deduplication.',
            'Combine conditional styles in a single `style()` call or use `mergeStyles()` from `@react-spectrum/s2`.'
          );
        }
      }

      // 3b. Binary `+`: `style(...) + ' ' + other` (flatten chained `+` so each chain reports once)
      if (
        node.type === 'BinaryExpression' &&
        node.operator === '+' &&
        !reportedConcatPlusNodes.has(node)
      ) {
        const operands: Node[] = [];
        flattenPlusChain(node, operands);
        if (operands.some(op => isStyleOutputExpr(op))) {
          pushDiag(
            node.start,
            'error',
            'macro/concatenated-styles',
            'Concatenating `style()` macro output with `+` breaks atomic CSS layer deduplication.',
            'Combine conditional styles in a single `style()` call or use `mergeStyles()` from `@react-spectrum/s2`.'
          );
        }
      }

      // 3c. `clsx(...)`, `classnames(...)`, `cn(...)`, `twMerge(...)`, or `[style(...), ...].join(' ')`
      if (node.type === 'CallExpression') {
        const callee = unwrapExpression(node.callee);
        if (callee.type === 'Identifier' && CONCAT_HELPER_NAMES.has(callee.name)) {
          const hasStyleArg = node.arguments.some(rawArg => {
            const arg = unwrapExpression(
              rawArg.type === 'SpreadElement' ? rawArg.argument : rawArg
            );
            if (isStyleOutputExpr(arg)) {
              return true;
            }
            if (
              (arg.type === 'BinaryExpression' || arg.type === 'LogicalExpression') &&
              (isStyleOutputExpr(arg.left) || isStyleOutputExpr(arg.right))
            ) {
              return true;
            }
            if (
              arg.type === 'ConditionalExpression' &&
              (isStyleOutputExpr(arg.consequent) || isStyleOutputExpr(arg.alternate))
            ) {
              return true;
            }
            return false;
          });
          if (hasStyleArg) {
            pushDiag(
              node.start,
              'error',
              'macro/concatenated-styles',
              `Joining \`style()\` macro output with \`${callee.name}()\` breaks atomic CSS cascade ordering.`,
              'Use a single conditional `style()` call or `mergeStyles()` from `@react-spectrum/s2` instead.'
            );
          }
        } else if (
          callee.type === 'MemberExpression' &&
          !callee.computed &&
          getStaticPropertyName(callee.property, false) === 'join'
        ) {
          const obj = unwrapExpression(callee.object);
          if (
            obj.type === 'ArrayExpression' &&
            obj.elements.some(
              el => el !== null && el.type !== 'SpreadElement' && isStyleOutputExpr(el)
            )
          ) {
            pushDiag(
              node.start,
              'error',
              'macro/concatenated-styles',
              'Joining `style()` macro output with `Array.join()` breaks atomic CSS layer deduplication.',
              'Use a single conditional `style()` call or `mergeStyles()` from `@react-spectrum/s2`.'
            );
          }
        }
      }

      // Rules 4 & 8: JSX attributes (`macro/inline-style-conflict` & `macro/unsafe-style`)
      if (node.type === 'JSXOpeningElement') {
        const containsStyleOutputExpr = (raw: Node | null | undefined): boolean => {
          if (!raw) {
            return false;
          }
          const expr = unwrapExpression(raw);
          if (isStyleOutputExpr(expr)) {
            return true;
          }
          if (expr.type === 'TemplateLiteral') {
            return expr.expressions.some(part => containsStyleOutputExpr(part));
          }
          if (expr.type === 'BinaryExpression' || expr.type === 'LogicalExpression') {
            return containsStyleOutputExpr(expr.left) || containsStyleOutputExpr(expr.right);
          }
          if (expr.type === 'ConditionalExpression') {
            return (
              containsStyleOutputExpr(expr.consequent) || containsStyleOutputExpr(expr.alternate)
            );
          }
          if (expr.type === 'CallExpression') {
            return expr.arguments.some(arg =>
              containsStyleOutputExpr(arg.type === 'SpreadElement' ? arg.argument : arg)
            );
          }
          if (expr.type === 'ArrayExpression') {
            return expr.elements.some(
              el =>
                el !== null &&
                containsStyleOutputExpr(el.type === 'SpreadElement' ? el.argument : el)
            );
          }
          return false;
        };

        let hasMacroClassOrStyles = false;
        let inlineStyleOffset: number | null = null;
        let staticInlineProps: string[] = [];

        for (const attr of node.attributes) {
          if (attr.type !== 'JSXAttribute' || attr.name.type !== 'JSXIdentifier') {
            continue;
          }
          const attrName = attr.name.name;
          const attrValueExpr: Node | null =
            attr.value?.type === 'JSXExpressionContainer'
              ? attr.value.expression.type === 'JSXEmptyExpression'
                ? null
                : attr.value.expression
              : attr.value;

          if (attrName === 'UNSAFE_style' || attrName === 'UNSAFE_className') {
            pushDiag(
              attr.start,
              'warning',
              'macro/unsafe-style',
              `Avoid \`${attrName}\` escape hatch when Spectrum 2 \`styles={style({...})}\` can express the layout/styling.`,
              'Use the S2 `styles={style({...})}` prop instead of `UNSAFE_style` / `UNSAFE_className`.'
            );
          }

          if (
            (attrName === 'className' || attrName === 'styles') &&
            attrValueExpr &&
            containsStyleOutputExpr(attrValueExpr)
          ) {
            hasMacroClassOrStyles = true;
          }

          if (attrName === 'style' && attrValueExpr) {
            const props = hasStaticInlineCssProps(attrValueExpr);
            if (props.length > 0) {
              inlineStyleOffset = attr.start;
              staticInlineProps = props;
            }
          }
        }

        if (hasMacroClassOrStyles && inlineStyleOffset !== null) {
          pushDiag(
            inlineStyleOffset,
            'error',
            'macro/inline-style-conflict',
            `Static inline \`style={{ ${staticInlineProps.join(', ')} }}\` combined with S2 style macro on the same element overrides atomic layers.`,
            `Move static CSS properties (${staticInlineProps.map(p => `\`${p}\``).join(', ')}) into the \`style()\` macro call. Keep inline \`style\` only for truly dynamic runtime values or CSS variables.`
          );
        }
      }
    },
    node => {
      if (scopeByNode.has(node)) {
        activeScopes.pop();
      }
    }
  );

  // Stable sort by line, then col
  diagnostics.sort((a, b) => a.line - b.line || a.col - b.col || a.rule.localeCompare(b.rule));
  return diagnostics;
}
