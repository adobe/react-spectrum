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
  AgentDocsError,
  API_VERSION,
  CommonQueryOptions,
  DecodedStyleClass,
  EXIT_CODES,
  S2StyleMacroDecoderData,
  StyleDecodeResult,
  StyleDecodeWarning
} from '../types.js';
import {collectEnvelopeSnapshots, loadQueryContext, warningsForPackages} from './shared.js';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import {readSliceS2Assets} from '../cache.js';

export interface DecodeStyleOptions extends CommonQueryOptions {
  classNames: string | string[];
  cssFile?: string;
}

const COLOR_CSS_PROPERTIES = new Set([
  'backgroundColor',
  'color',
  'borderColor',
  'outlineColor',
  'fill',
  'stroke'
]);

/**
 * Exact tokenizer matching `packages/@react-spectrum/s2/style/runtime.ts`'s `readValue()`.
 * Reads one encoded segment starting at `index`:
 *
 * - If `s[index] === '-'`, reads until the matching closing `'-'` (inclusive).
 * - Otherwise reads zero or more `'_'` followed by one character.
 */
export function readEncodedSegment(
  s: string,
  startIndex: number
): {segment: string; nextIndex: number} {
  let i = startIndex;
  if (i >= s.length) {
    return {segment: '', nextIndex: i};
  }
  if (s[i] === '-') {
    while (i < s.length && s[i] !== ' ') {
      i++;
      if (s[i] === '-') {
        i++;
        break;
      }
    }
    return {segment: s.slice(startIndex, i), nextIndex: i};
  }
  while (i < s.length) {
    if (s[i] === '_') {
      i++;
    } else {
      i++;
      break;
    }
  }
  return {segment: s.slice(startIndex, i), nextIndex: i};
}

function computeCandidatePostfixes(version?: string): {
  newPostfix?: string;
  legacyPostfix?: string;
} {
  if (!version) {
    return {};
  }
  const nightlyMatch = /-nightly-(.*)/.exec(version);
  const newPostfix = nightlyMatch
    ? '-' + nightlyMatch[1]
    : '-' + version.replace(/[^a-zA-Z0-9-]/g, '_');
  const legacyPostfix = nightlyMatch ? nightlyMatch[1] : version.replace(/[0.]/g, '');
  return {
    newPostfix,
    legacyPostfix: legacyPostfix || undefined
  };
}

interface CssLookupEntry {
  layer: string | null;
  conditions: string[];
  declarations: Array<{property: string; value: string}>;
  rawRule: string;
}

function camelCaseCssProp(prop: string): string {
  if (prop.startsWith('--') || prop.startsWith('-webkit-') || prop.startsWith('-moz-')) {
    return prop;
  }
  return prop.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

/**
 * Lightweight CSS rule extractor for `--css <file>` resolution of hashed arbitrary values
 * and `-css-<hash>` macro classes. Tracks nested `@layer` and `@media`/`@supports`/`@container`
 * preludes via a brace-balanced stack.
 */
export function parseCssClassLookup(cssText: string): Map<string, CssLookupEntry> {
  const lookup = new Map<string, CssLookupEntry>();
  // Strip CSS block comments
  const cleaned = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const stack: Array<{kind: 'layer' | 'at' | 'rule'; prelude: string}> = [];
  let buf = '';

  const currentLayer = (): string | null => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].kind === 'layer') {
        return stack[i].prelude;
      }
    }
    return null;
  };

  const currentConditions = (): string[] => stack.filter(s => s.kind === 'at').map(s => s.prelude);

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '{') {
      const prelude = buf.trim();
      buf = '';
      if (prelude.startsWith('@layer')) {
        stack.push({kind: 'layer', prelude: prelude.replace(/^@layer\s+/, '').trim()});
      } else if (prelude.startsWith('@')) {
        stack.push({kind: 'at', prelude});
      } else {
        stack.push({kind: 'rule', prelude});
      }
    } else if (ch === '}') {
      const body = buf.trim();
      buf = '';
      const popped = stack.pop();
      if (popped && popped.kind === 'rule' && body) {
        // Parse selector for `.className` (supporting escaped characters like `\-`)
        const selector = popped.prelude;
        const classMatch = /^\.((?:\\.|[a-zA-Z0-9_-])+)(.*)$/.exec(selector);
        if (classMatch) {
          const rawClass = classMatch[1].replace(/\\(.)/g, '$1');
          const pseudo = classMatch[2].trim();
          const declarations: Array<{property: string; value: string}> = [];
          for (const decl of body.split(';')) {
            const colonIdx = decl.indexOf(':');
            if (colonIdx === -1) {
              continue;
            }
            const prop = decl.slice(0, colonIdx).trim();
            const val = decl.slice(colonIdx + 1).trim();
            if (prop && val) {
              declarations.push({property: prop, value: val});
            }
          }
          const conditions = [...currentConditions()];
          if (pseudo) {
            conditions.push(pseudo);
          }
          lookup.set(rawClass, {
            layer: currentLayer(),
            conditions,
            declarations,
            rawRule: `${selector} { ${body} }`
          });
        }
      }
    } else if (ch === ';' && stack.every(s => s.kind !== 'rule')) {
      // Top-level statement like `@layer _.a, _.b;`
      buf = '';
    } else {
      buf += ch;
    }
  }

  return lookup;
}

function loadFallbackDecoderFromWorkspace(cwd: string): S2StyleMacroDecoderData | null {
  const candidates: string[] = [];
  try {
    const req = createRequire(path.join(path.resolve(cwd), 'package.json'));
    const pkgPath = req.resolve('@react-spectrum/s2/package.json');
    candidates.push(path.join(path.dirname(pkgPath), 'style', 'properties.json'));
  } catch {
    // Ignore
  }
  candidates.push(
    path.join(path.resolve(cwd), 'packages/@react-spectrum/s2/style/properties.json')
  );

  for (const file of candidates) {
    if (fs.existsSync(file)) {
      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        const invProps: Record<string, string> = {};
        for (const [k, v] of Object.entries(raw.properties || {})) {
          invProps[String(v)] = k;
        }
        const invConds: Record<string, string> = {};
        for (const [k, v] of Object.entries(raw.conditions || {})) {
          invConds[String(v)] = k;
        }
        const invVals: Record<string, Record<string, string>> = {};
        for (const [prop, map] of Object.entries(raw.values || {})) {
          const inv: Record<string, string> = {};
          for (const [val, code] of Object.entries((map || {}) as Record<string, string>)) {
            inv[code] = val;
          }
          invVals[prop] = inv;
        }
        return {
          properties: invProps,
          conditions: invConds,
          values: invVals,
          cssValueToTokens: {}
        };
      } catch {
        // Ignore parse error
      }
    }
  }
  return null;
}

function lookupTokensForValue(
  decoder: S2StyleMacroDecoderData,
  cssProp: string,
  cssVal: string
): string[] {
  const tokens: string[] = [];
  const propMap = decoder.cssValueToTokens?.[cssProp];
  if (propMap?.[cssVal]) {
    tokens.push(...propMap[cssVal]);
  }
  if (COLOR_CSS_PROPERTIES.has(cssProp) && decoder.baseColorCssValueToTokens?.[cssVal]) {
    for (const t of decoder.baseColorCssValueToTokens[cssVal]) {
      if (!tokens.includes(t)) {
        tokens.push(t);
      }
    }
  }
  // Recognize scalable `size(N)` expressions (`calc(<rem>rem * var(--s2-scale))`)
  if (tokens.length === 0) {
    const scaleMatch = /^calc\(([.\d]+)rem \* var\(--s2-scale\)\)$/.exec(cssVal);
    if (scaleMatch) {
      const px = Math.round(Number(scaleMatch[1]) * 16 * 1000) / 1000;
      tokens.push(String(px));
    }
  }
  return tokens;
}

interface AtomicDecodeAttempt {
  property: string;
  valueProperty?: string;
  customProperty: string | null;
  conditions: string[];
  cssValue: string | null;
  valueMatched: boolean;
}

const UNTYPED_INTERNAL_CUSTOM_PROPERTIES = new Set([
  '--translateX',
  '--translateY',
  '--scaleX',
  '--scaleY',
  '--fs',
  '--s2-container-bg'
]);

function matchExactConditionsAndValue(
  rest: string,
  valueMap: Record<string, string>,
  decoder: S2StyleMacroDecoderData,
  hashedCondEntries: Array<[string, string]>
): {conditions: string[]; cssValue: string} | null {
  let best: {conditions: string[]; cssValue: string} | null = null;

  const search = (pos: number, conds: string[]): void => {
    if (best && conds.length >= best.conditions.length) {
      return;
    }
    const remaining = rest.slice(pos);
    if (!remaining) {
      return;
    }
    if (remaining in valueMap) {
      best = {conditions: conds, cssValue: valueMap[remaining]};
      return;
    }
    for (const [hashCode, prelude] of hashedCondEntries) {
      if (remaining.startsWith(hashCode) && remaining.length > hashCode.length) {
        search(pos + hashCode.length, [...conds, prelude]);
      }
    }
    const seg = readEncodedSegment(rest, pos);
    if (seg.segment && seg.nextIndex < rest.length && seg.segment in decoder.conditions) {
      search(seg.nextIndex, [...conds, decoder.conditions[seg.segment]]);
    }
  };

  search(0, []);
  return best;
}

function matchExactConditionsTypedValue(
  rest: string,
  decoder: S2StyleMacroDecoderData,
  hashedCondEntries: Array<[string, string]>,
  requiredPropCode?: string
): {conditions: string[]; valueProperty: string; cssValue: string} | null {
  let best: {conditions: string[]; valueProperty: string; cssValue: string} | null = null;

  const search = (pos: number, conds: string[]): void => {
    if (best && conds.length >= best.conditions.length) {
      return;
    }
    const remaining = rest.slice(pos);
    if (!remaining) {
      return;
    }

    // Try matching <shortCSSPropertyName><valueCode> at this position
    const propSeg = readEncodedSegment(rest, pos);
    if (
      propSeg.segment &&
      !propSeg.segment.startsWith('-') &&
      propSeg.nextIndex < rest.length &&
      (!requiredPropCode || propSeg.segment === requiredPropCode)
    ) {
      const targetCssProp = decoder.properties[propSeg.segment];
      const targetValues = targetCssProp ? decoder.values[targetCssProp] : undefined;
      const valCode = rest.slice(propSeg.nextIndex);
      if (targetCssProp && targetValues && valCode in targetValues) {
        best = {
          conditions: conds,
          valueProperty: targetCssProp,
          cssValue: targetValues[valCode]
        };
        return;
      }
    }

    for (const [hashCode, prelude] of hashedCondEntries) {
      if (remaining.startsWith(hashCode) && remaining.length > hashCode.length) {
        search(pos + hashCode.length, [...conds, prelude]);
      }
    }
    const seg = readEncodedSegment(rest, pos);
    if (seg.segment && seg.nextIndex < rest.length && seg.segment in decoder.conditions) {
      search(seg.nextIndex, [...conds, decoder.conditions[seg.segment]]);
    }
  };

  search(0, []);
  return best;
}

function peelHashedConditionsOnly(
  rest: string,
  hashedCondEntries: Array<[string, string]>
): string[] {
  const conditions: string[] = [];
  let pos = 0;
  while (pos < rest.length) {
    const remaining = rest.slice(pos);
    let matchedHashed = false;
    for (const [hashCode, prelude] of hashedCondEntries) {
      if (remaining.startsWith(hashCode) && remaining.length - hashCode.length >= 4) {
        conditions.push(prelude);
        pos += hashCode.length;
        matchedHashed = true;
        break;
      }
    }
    if (!matchedHashed) {
      break;
    }
  }
  return conditions;
}

function tryDecodeAtomicBody(
  body: string,
  decoder: S2StyleMacroDecoderData
): AtomicDecodeAttempt | null {
  if (!body) {
    return null;
  }

  const first = readEncodedSegment(body, 0);
  if (!first.segment) {
    return null;
  }

  const rest = body.slice(first.nextIndex);
  if (!rest) {
    return null;
  }

  const hashedCondEntries = Object.entries(decoder.hashedConditions || {}).sort(
    (a, b) => b[0].length - a[0].length
  );

  if (first.segment.startsWith('-') && first.segment.endsWith('-')) {
    // 1. Known custom property from theme (e.g. `-_6BNtrc-` -> `--fs`, `-_8sjo0b-` -> `--iconPrimary`)
    const knownCustomProp = decoder.customProperties?.[first.segment];
    if (knownCustomProp) {
      const untypedValueMap = decoder.values[knownCustomProp] || {};
      const untypedMatch = matchExactConditionsAndValue(
        rest,
        untypedValueMap,
        decoder,
        hashedCondEntries
      );
      const typedMatch = matchExactConditionsTypedValue(rest, decoder, hashedCondEntries);

      const preferUntyped = UNTYPED_INTERNAL_CUSTOM_PROPERTIES.has(knownCustomProp);
      if (preferUntyped) {
        if (untypedMatch) {
          return {
            property: knownCustomProp,
            customProperty: knownCustomProp,
            conditions: untypedMatch.conditions,
            cssValue: untypedMatch.cssValue,
            valueMatched: true
          };
        }
        if (typedMatch) {
          return {
            property: knownCustomProp,
            valueProperty: typedMatch.valueProperty,
            customProperty: knownCustomProp,
            conditions: typedMatch.conditions,
            cssValue: typedMatch.cssValue,
            valueMatched: true
          };
        }
      } else {
        // Typed custom properties (like `--iconPrimary: {type: 'fill', value: ...}`) emit
        // `<conditions><shortCSSPropertyName><value>`; prefer typed when it needs fewer conditions.
        if (
          typedMatch &&
          (!untypedMatch || typedMatch.conditions.length < untypedMatch.conditions.length)
        ) {
          return {
            property: knownCustomProp,
            valueProperty: typedMatch.valueProperty,
            customProperty: knownCustomProp,
            conditions: typedMatch.conditions,
            cssValue: typedMatch.cssValue,
            valueMatched: true
          };
        }
        if (untypedMatch) {
          return {
            property: knownCustomProp,
            customProperty: knownCustomProp,
            conditions: untypedMatch.conditions,
            cssValue: untypedMatch.cssValue,
            valueMatched: true
          };
        }
      }

      return {
        property: knownCustomProp,
        customProperty: knownCustomProp,
        conditions: peelHashedConditionsOnly(rest, hashedCondEntries),
        cssValue: null,
        valueMatched: false
      };
    }

    // 2. self() intermediary `-<propCode>_-` (always emits `<conditions><propCode><value>`)
    const selfMatch = /^-(.+)_-$/.exec(first.segment);
    if (selfMatch && decoder.properties[selfMatch[1]]) {
      const propCode = selfMatch[1];
      const cssProp = decoder.properties[propCode];
      const customProperty = `--${propCode}`;
      const typedMatch = matchExactConditionsTypedValue(rest, decoder, hashedCondEntries, propCode);
      if (typedMatch) {
        return {
          property: cssProp,
          customProperty,
          conditions: typedMatch.conditions,
          cssValue: typedMatch.cssValue,
          valueMatched: true
        };
      }
      return {
        property: cssProp,
        customProperty,
        conditions: peelHashedConditionsOnly(rest, hashedCondEntries),
        cssValue: null,
        valueMatched: false
      };
    }

    // 3. Arbitrary custom property `-<hash>-<conditions><propCode><value>`
    const typedMatch = matchExactConditionsTypedValue(rest, decoder, hashedCondEntries);
    if (typedMatch) {
      return {
        property: typedMatch.valueProperty,
        customProperty: first.segment,
        conditions: typedMatch.conditions,
        cssValue: typedMatch.cssValue,
        valueMatched: true
      };
    }
    const leadingProp = readEncodedSegment(rest, 0);
    if (
      leadingProp.segment &&
      !leadingProp.segment.startsWith('-') &&
      leadingProp.nextIndex < rest.length &&
      decoder.properties[leadingProp.segment]
    ) {
      return {
        property: decoder.properties[leadingProp.segment],
        customProperty: first.segment,
        conditions: [],
        cssValue: null,
        valueMatched: false
      };
    }
    return null;
  }

  // 4. Regular CSS property `<propCode><conditions><value>`
  const cssProp = decoder.properties[first.segment] || null;
  if (!cssProp) {
    return null;
  }

  const valueMap = decoder.values[cssProp] || {};
  const exact = matchExactConditionsAndValue(rest, valueMap, decoder, hashedCondEntries);
  if (exact) {
    return {
      property: cssProp,
      customProperty: null,
      conditions: exact.conditions,
      cssValue: exact.cssValue,
      valueMatched: true
    };
  }

  // Hashed arbitrary value: do not greedily strip single-char condition codes from the hash.
  return {
    property: cssProp,
    customProperty: null,
    conditions: peelHashedConditionsOnly(rest, hashedCondEntries),
    cssValue: null,
    valueMatched: false
  };
}

export function decodeSingleClass(
  cls: string,
  decoder: S2StyleMacroDecoderData,
  versionPostfixes: {newPostfix?: string; legacyPostfix?: string},
  cssLookup: Map<string, CssLookupEntry> | null
): DecodedStyleClass {
  // 1. Dev-mode metadata classes (-macro-static-* / -macro-dynamic-*)
  if (cls.startsWith('-macro-static-') || cls.startsWith('-macro-dynamic-')) {
    return {
      className: cls,
      kind: 'dev-metadata',
      property: null,
      cssValue: null,
      tokens: [],
      conditions: [],
      layer: null,
      note: 'development-only style macro source-location metadata'
    };
  }

  // 2. css() macro classes from PR #11104 (-css-<hash>[<postfix>])
  if (cls.startsWith('-css-')) {
    const cssEntry = cssLookup?.get(cls);
    if (cssEntry) {
      const summary = cssEntry.declarations.map(d => `${d.property}: ${d.value}`).join('; ');
      return {
        className: cls,
        kind: 'css-macro',
        property:
          cssEntry.declarations.length === 1
            ? camelCaseCssProp(cssEntry.declarations[0].property)
            : '(css() macro)',
        cssValue: summary,
        tokens: [],
        conditions: cssEntry.conditions,
        layer: cssEntry.layer,
        resolvedFromCss: true
      };
    }
    return {
      className: cls,
      kind: 'css-macro',
      property: '(css() macro)',
      cssValue: null,
      tokens: [],
      conditions: [],
      layer: null,
      note: 'hashed css() macro — pass --css <file> to resolve'
    };
  }

  // 3. Build candidate bodies by stripping version postfixes (PR #11104 `-1_9_0`, exact legacy, or trailing digits)
  const primaryCandidates: string[] = [];
  if (versionPostfixes.newPostfix && cls.endsWith(versionPostfixes.newPostfix)) {
    primaryCandidates.push(cls.slice(0, -versionPostfixes.newPostfix.length));
  }
  const genericNewPostfixMatch = /^(.+)(-\d+_\d+(?:_[a-zA-Z0-9_-]+)?)$/.exec(cls);
  if (genericNewPostfixMatch && !primaryCandidates.includes(genericNewPostfixMatch[1])) {
    primaryCandidates.push(genericNewPostfixMatch[1]);
  }
  // Try exact body (NODE_ENV=test / no postfix)
  if (!primaryCandidates.includes(cls)) {
    primaryCandidates.push(cls);
  }
  // Try exact legacy postfix (e.g. `19` for 1.9.0)
  if (
    versionPostfixes.legacyPostfix &&
    cls.endsWith(versionPostfixes.legacyPostfix) &&
    cls.length > versionPostfixes.legacyPostfix.length + 1
  ) {
    const stripped = cls.slice(0, -versionPostfixes.legacyPostfix.length);
    if (!primaryCandidates.includes(stripped)) {
      primaryCandidates.push(stripped);
    }
  }

  let bestMatched: AtomicDecodeAttempt | null = null;
  let fallbackHashed: AtomicDecodeAttempt | null = null;

  for (const body of primaryCandidates) {
    const attempt = tryDecodeAtomicBody(body, decoder);
    if (!attempt) {
      continue;
    }
    if (attempt.valueMatched) {
      bestMatched = attempt;
      break;
    }
    if (!fallbackHashed) {
      fallbackHashed = attempt;
    }
  }

  // Fallback for legacy numeric postfixes from a different S2 version (e.g. `g018`, `ga18`, `g0112`).
  // Try stripping 2, 3, 4, then 1 trailing digits (up to trailing digit count) and pick the match
  // with the fewest conditions so e.g. `ga18` strips `18` (`ga`, 0 conds) instead of `8` (`ga1`, 1 cond).
  if (!bestMatched) {
    const trailingDigits = /(\d+)$/.exec(cls)?.[1];
    if (trailingDigits) {
      const stripLengths = [2, 3, 4, 1].filter(
        len => len <= trailingDigits.length && cls.length - len >= 2
      );
      for (const len of stripLengths) {
        const stripped = cls.slice(0, -len);
        if (primaryCandidates.includes(stripped)) {
          continue;
        }
        const attempt = tryDecodeAtomicBody(stripped, decoder);
        if (!attempt) {
          continue;
        }
        if (attempt.valueMatched) {
          if (!bestMatched || attempt.conditions.length < bestMatched.conditions.length) {
            bestMatched = attempt;
          }
        } else if (!fallbackHashed) {
          fallbackHashed = attempt;
        }
      }
    }
  }

  const chosen = bestMatched || fallbackHashed;
  const cssEntry = cssLookup?.get(cls);

  if (chosen && chosen.valueMatched && chosen.cssValue !== null) {
    const tokenLookupProp = chosen.valueProperty || chosen.property;
    const tokens = lookupTokensForValue(decoder, tokenLookupProp, chosen.cssValue);
    const themeProperty = decoder.cssPropertyToThemeProperty?.[chosen.property] || null;
    const conditions = cssEntry?.conditions.length ? cssEntry.conditions : chosen.conditions;
    const layer = cssEntry?.layer ?? (conditions.length > 0 ? '_.b' : '_.a');
    return {
      className: cls,
      kind: 'atomic',
      property: chosen.property,
      ...(themeProperty ? {themeProperty} : {}),
      ...(chosen.customProperty ? {customProperty: chosen.customProperty} : {}),
      cssValue: chosen.cssValue,
      tokens,
      conditions,
      layer,
      layerEstimated: !cssEntry?.layer,
      ...(cssEntry ? {resolvedFromCss: true} : {})
    };
  }

  // If hashed arbitrary value OR unknown, check `--css` lookup first!
  if (cssEntry) {
    const firstDecl = cssEntry.declarations[0];
    const cssProp = firstDecl ? camelCaseCssProp(firstDecl.property) : chosen?.property || null;
    const cssVal =
      cssEntry.declarations.length === 1
        ? firstDecl.value
        : cssEntry.declarations.map(d => `${d.property}: ${d.value}`).join('; ');
    const tokens = cssProp && cssVal ? lookupTokensForValue(decoder, cssProp, cssVal) : [];
    const themeProperty = cssProp ? decoder.cssPropertyToThemeProperty?.[cssProp] || null : null;
    return {
      className: cls,
      kind: chosen ? 'atomic' : 'unknown',
      property: cssProp,
      ...(themeProperty ? {themeProperty} : {}),
      ...(chosen?.customProperty ? {customProperty: chosen.customProperty} : {}),
      cssValue: cssVal,
      tokens,
      conditions: cssEntry.conditions,
      layer: cssEntry.layer,
      resolvedFromCss: true
    };
  }

  if (chosen) {
    const themeProperty = decoder.cssPropertyToThemeProperty?.[chosen.property] || null;
    return {
      className: cls,
      kind: 'atomic',
      property: chosen.property,
      ...(themeProperty ? {themeProperty} : {}),
      ...(chosen.customProperty ? {customProperty: chosen.customProperty} : {}),
      cssValue: null,
      tokens: [],
      conditions: chosen.conditions,
      layer: chosen.conditions.length > 0 ? '_.b' : '_.a',
      layerEstimated: true,
      note: 'hashed arbitrary value — pass --css <file> to resolve'
    };
  }

  return {
    className: cls,
    kind: 'unknown',
    property: null,
    cssValue: null,
    tokens: [],
    conditions: [],
    layer: null,
    note: 'not a recognized S2 style macro class'
  };
}

function detectCollisions(decoded: DecodedStyleClass[]): StyleDecodeWarning[] {
  const warnings: StyleDecodeWarning[] = [];
  const groups = new Map<string, DecodedStyleClass[]>();

  for (const item of decoded) {
    if (item.kind !== 'atomic' || !item.property) {
      continue;
    }
    const key = `${item.property}|${item.customProperty || ''}|${item.conditions.join(',')}|${item.layer || ''}`;
    const list = groups.get(key) || [];
    list.push(item);
    groups.set(key, list);
  }

  for (const list of groups.values()) {
    const distinctClasses = Array.from(new Set(list.map(i => i.className)));
    if (distinctClasses.length > 1) {
      const sample = list[0];
      const condSuffix =
        sample.conditions.length > 0 ? ` under \`${sample.conditions.join(', ')}\`` : '';
      const layerLabel = sample.layer ? ` in layer \`${sample.layer}\`` : '';
      warnings.push({
        code: 'DUPLICATE_PROPERTY',
        property: sample.property || undefined,
        classes: distinctClasses,
        layer: sample.layer,
        message: `Duplicate property \`${sample.property}\` (${distinctClasses.map(c => `\`${c}\``).join(' and ')}${condSuffix}${layerLabel}): likely string concatenation; use \`mergeStyles()\` or one conditional \`style()\`.`
      });
    }
  }

  return warnings;
}

export function formatStyleDecodeMarkdown(result: Omit<StyleDecodeResult, 'markdown'>): string {
  const lines: string[] = [];
  lines.push(
    `Decoded ${result.decoded.length} class(es) (${result.provenance.packageName}@${result.provenance.packageVersion}):`
  );
  lines.push('');

  const headers = ['Class', 'Property', 'Token / Value', 'Conditions', 'Layer'];
  const rows = result.decoded.map(d => {
    const prop =
      d.customProperty && d.customProperty !== d.property
        ? `${d.property || ''} (${d.customProperty})`.trim()
        : d.themeProperty && d.property && d.themeProperty !== d.property
          ? `${d.themeProperty} (${d.property})`
          : d.property || '—';

    let valText: string;
    if (d.tokens.length > 0 && d.cssValue) {
      const tokenStr = d.tokens.slice(0, 3).join(' / ');
      const shortCss = d.cssValue.length > 48 ? d.cssValue.slice(0, 45) + '…' : d.cssValue;
      valText = `${tokenStr}  (${shortCss})`;
    } else if (d.cssValue) {
      valText = d.cssValue.length > 64 ? d.cssValue.slice(0, 61) + '…' : d.cssValue;
    } else {
      valText = d.note ? `[${d.note}]` : '—';
    }

    const conds =
      d.conditions.length > 0 ? d.conditions.join(', ') : d.kind === 'atomic' ? 'default' : '—';
    const layer = d.layer ? (d.layerEstimated ? `${d.layer} (est.)` : d.layer) : '—';
    return [d.className, prop, valText, conds, layer];
  });

  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map(r => r[i].length)));
  const formatRow = (cols: string[]) =>
    cols
      .map((c, i) => c.padEnd(widths[i]))
      .join('  ')
      .trimEnd();

  lines.push(formatRow(headers));
  lines.push(formatRow(widths.map(w => '-'.repeat(w))));
  for (const row of rows) {
    lines.push(formatRow(row));
  }

  if (result.diagnostics.length > 0) {
    lines.push('');
    lines.push('Warnings:');
    for (const diag of result.diagnostics) {
      lines.push(`- ${diag.message}`);
    }
  }

  return lines.join('\n');
}

export async function decodeStyles(options: DecodeStyleOptions): Promise<StyleDecodeResult> {
  const rawList = Array.isArray(options.classNames) ? options.classNames : [options.classNames];
  const classList = rawList
    .flatMap(s => String(s || '').split(/\s+/))
    .map(s => s.trim())
    .filter(Boolean);

  if (classList.length === 0) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide one or more S2 style macro class names to decode.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  const {index, resolution, getSliceDir} = await loadQueryContext(options, {defaultLibrary: 's2'});
  const s2Prov = resolution.packages['@react-spectrum/s2'];
  if (!s2Prov) {
    throw new AgentDocsError(
      'ERR_SNAPSHOT_NOT_FOUND',
      `'@react-spectrum/s2' is not installed in '${resolution.cwd}'. Pass --version @react-spectrum/s2@latest to decode S2 classes outside an S2 project.`,
      EXIT_CODES.NOT_FOUND
    );
  }

  const sliceDir = await getSliceDir(s2Prov);
  const assets = readSliceS2Assets(sliceDir);
  const decoder = assets?.styleMacro?.decoder || loadFallbackDecoderFromWorkspace(resolution.cwd);
  if (!decoder) {
    throw new AgentDocsError(
      'ERR_SNAPSHOT_NOT_FOUND',
      `Style macro decoder tables are not available in snapshot '${s2Prov.snapshotId}' or workspace '${resolution.cwd}'.`,
      EXIT_CODES.NOT_FOUND
    );
  }

  let cssLookup: Map<string, CssLookupEntry> | null = null;
  let resolvedCssFile: string | null = null;
  if (options.cssFile) {
    resolvedCssFile = path.resolve(resolution.cwd, options.cssFile);
    if (!fs.existsSync(resolvedCssFile)) {
      throw new AgentDocsError(
        'ERR_NOT_FOUND',
        `CSS file not found: '${resolvedCssFile}'.`,
        EXIT_CODES.NOT_FOUND
      );
    }
    cssLookup = parseCssClassLookup(fs.readFileSync(resolvedCssFile, 'utf8'));
  }

  const versionPostfixes = computeCandidatePostfixes(s2Prov.packageVersion);
  const decoded = classList.map(cls =>
    decodeSingleClass(cls, decoder, versionPostfixes, cssLookup)
  );
  const diagnostics = detectCollisions(decoded);

  const baseResult: Omit<StyleDecodeResult, 'markdown'> = {
    apiVersion: API_VERSION,
    input: classList.join(' '),
    cssFile: resolvedCssFile,
    provenance: {
      packageName: s2Prov.packageName,
      packageVersion: s2Prov.packageVersion,
      snapshotId: s2Prov.snapshotId,
      exactMatch: s2Prov.exactMatch
    },
    snapshots: collectEnvelopeSnapshots(index, [s2Prov.snapshotId]),
    resolution,
    warnings: warningsForPackages(resolution, [s2Prov.packageName]),
    decoded,
    diagnostics
  };

  return {
    ...baseResult,
    markdown: formatStyleDecodeMarkdown(baseResult)
  };
}
