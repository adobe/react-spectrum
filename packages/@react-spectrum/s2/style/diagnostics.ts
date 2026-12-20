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

export interface MacroLocation {
  filePath?: string;
  line?: number;
  col?: number;
}

export function formatLocation(loc?: MacroLocation): string {
  if (!loc?.filePath) {
    return '';
  }
  let location = loc.filePath;
  if (loc.line != null) {
    location += `:${loc.line}`;
    if (loc.col != null) {
      location += `:${loc.col}`;
    }
  }
  return ` (at ${location})`;
}

const PROPERTY_ALIASES: Record<string, readonly string[]> = {
  paddingLeft: ['paddingStart'],
  paddingRight: ['paddingEnd'],
  marginLeft: ['marginStart'],
  marginRight: ['marginEnd'],
  left: ['insetStart'],
  right: ['insetEnd'],
  start: ['insetStart'],
  end: ['insetEnd'],
  gridGap: ['gap'],
  borderLeftColor: ['borderStartColor', 'borderColor'],
  borderRightColor: ['borderEndColor', 'borderColor'],
  borderLeftWidth: ['borderStartWidth'],
  borderRightWidth: ['borderEndWidth'],
  borderTopLeftRadius: ['borderTopStartRadius'],
  borderTopRightRadius: ['borderTopEndRadius'],
  borderBottomLeftRadius: ['borderBottomStartRadius'],
  borderBottomRightRadius: ['borderBottomEndRadius'],
  borderLeftRadius: ['borderStartRadius'],
  borderRightRadius: ['borderEndRadius'],
  rounded: ['borderRadius'],
  bg: ['backgroundColor'],
  text: ['font', 'color'],
  shadow: ['boxShadow']
};

const VALUE_ALIASES: Record<string, readonly string[]> = {
  'flex-start': ['start'],
  'flex-end': ['end'],
  '100%': ['full'],
  md: ['default']
};

const COLOR_STATE_ALIASES: Record<string, string> = {
  hover: 'hovered',
  active: 'pressed',
  focus: 'focused',
  press: 'pressed'
};

const VALID_COLOR_STATES = ['hovered', 'pressed', 'focused'] as const;

const UNPREFIXED_STATE_HINTS: Record<string, {bool: string; css?: string}> = {
  hovered: {bool: 'isHovered', css: ':hover'},
  hover: {bool: 'isHovered', css: ':hover'},
  pressed: {bool: 'isPressed', css: ':active'},
  active: {bool: 'isPressed', css: ':active'},
  focused: {bool: 'isFocused', css: ':focus'},
  focus: {bool: 'isFocused', css: ':focus'},
  focusVisible: {bool: 'isFocusVisible', css: ':focus-visible'},
  focusWithin: {bool: 'isFocusWithin', css: ':focus-within'},
  selected: {bool: 'isSelected'},
  disabled: {bool: 'isDisabled', css: ':disabled'},
  open: {bool: 'isOpen'},
  checked: {bool: 'isChecked', css: ':checked'},
  expanded: {bool: 'isExpanded'},
  indeterminate: {bool: 'isIndeterminate', css: ':indeterminate'},
  invalid: {bool: 'isInvalid', css: ':invalid'},
  readOnly: {bool: 'isReadOnly', css: ':read-only'},
  required: {bool: 'isRequired', css: ':required'}
};

function levenshtein(a: string, b: string, maxDist: number): number {
  let lenA = a.length;
  let lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) {
    return maxDist + 1;
  }
  if (lenA === 0) {
    return lenB;
  }
  if (lenB === 0) {
    return lenA;
  }

  let prev = new Array<number>(lenB + 1);
  let curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    let charA = a.charCodeAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      let cost = charA === b.charCodeAt(j - 1) ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) {
        rowMin = val;
      }
    }
    if (rowMin > maxDist) {
      return maxDist + 1;
    }
    let tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[lenB];
}

export function suggestClosest(
  input: string,
  candidates: Iterable<string>,
  maxResults = 3
): string[] {
  let inputLower = input.toLowerCase();
  if (!inputLower) {
    return [];
  }

  let maxDist = inputLower.length <= 2 ? 1 : Math.max(2, Math.floor(inputLower.length / 3));
  let scored: Array<{candidate: string; rank: number; dist: number}> = [];
  let seen = new Set<string>();

  for (let candidate of candidates) {
    if (seen.has(candidate)) {
      continue;
    }
    seen.add(candidate);

    let candLower = candidate.toLowerCase();
    if (candLower === inputLower) {
      scored.push({candidate, rank: 0, dist: 0});
      continue;
    }

    let dist = levenshtein(inputLower, candLower, maxDist);
    let isPrefixOrSub =
      inputLower.length >= 3 &&
      candLower.length >= 3 &&
      (candLower.startsWith(inputLower) || inputLower.startsWith(candLower)) &&
      Math.abs(candLower.length - inputLower.length) <= maxDist + 4;

    if (dist <= maxDist) {
      scored.push({candidate, rank: isPrefixOrSub ? 1 : 2, dist});
    } else if (isPrefixOrSub) {
      scored.push({
        candidate,
        rank: 1,
        dist: Math.abs(candLower.length - inputLower.length)
      });
    }
  }

  scored.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.dist - b.dist ||
      a.candidate.length - b.candidate.length ||
      a.candidate.localeCompare(b.candidate)
  );

  if (scored.length === 0) {
    return [];
  }

  let best = scored[0];
  let filtered =
    best.rank === 0
      ? scored.filter(s => s.rank === 0)
      : best.dist <= 1
        ? scored.filter(s => s.dist <= 1)
        : scored.filter(s => s.dist <= best.dist + 1);

  return filtered.slice(0, maxResults).map(s => s.candidate);
}

function formatQuotedList(items: readonly string[]): string {
  if (items.length === 1) {
    return `"${items[0]}"`;
  }
  if (items.length === 2) {
    return `"${items[0]}" or "${items[1]}"`;
  }
  return `${items
    .slice(0, -1)
    .map(i => `"${i}"`)
    .join(', ')}, or "${items[items.length - 1]}"`;
}

export function suggestProperty(name: string, validProperties: Iterable<string>): string {
  let validSet = validProperties instanceof Set ? validProperties : new Set(validProperties);
  let alias = Object.prototype.hasOwnProperty.call(PROPERTY_ALIASES, name)
    ? PROPERTY_ALIASES[name].filter(p => validSet.has(p))
    : [];
  if (alias.length > 0) {
    return ` Did you mean ${formatQuotedList(alias)}?`;
  }

  let closest = suggestClosest(name, validSet);
  if (closest.length > 0) {
    return ` Did you mean ${formatQuotedList(closest)}?`;
  }
  return '';
}

export function suggestValue(
  value: unknown,
  validValues: Iterable<string>,
  options?: {allowNumeric?: boolean; allowArbitrary?: boolean; arbitraryLabel?: string}
): string {
  let str = String(value);
  let validSet = validValues instanceof Set ? validValues : new Set(validValues);

  if (/^-?\d+(?:\.\d+)?px$/.test(str)) {
    let numStr = str.slice(0, -2);
    if (options?.allowNumeric || validSet.has(numStr)) {
      return ` Use numeric ${numStr} (or "[${str}]" for an arbitrary CSS value).`;
    }
    let hasNumericKey = false;
    for (let k of validSet) {
      if (/^-?\d+(?:\.\d+)?$/.test(k)) {
        hasNumericKey = true;
        break;
      }
    }
    if (hasNumericKey) {
      return ` Use a numeric token or "[${str}]" for an arbitrary CSS value.`;
    }
    if (options?.allowArbitrary) {
      return ` Use "[${str}]" for an arbitrary CSS value.`;
    }
  }

  let alias = Object.prototype.hasOwnProperty.call(VALUE_ALIASES, str)
    ? VALUE_ALIASES[str].filter(v => validSet.has(v))
    : [];
  if (alias.length > 0) {
    return ` Did you mean ${formatQuotedList(alias)}?`;
  }

  let closest = suggestClosest(str, validSet);
  let arbitrarySuffix = options?.allowArbitrary
    ? ` Use "[...]" for an arbitrary ${options.arbitraryLabel ?? 'CSS value'}.`
    : '';
  if (closest.length > 0) {
    return ` Did you mean ${formatQuotedList(closest)}?${arbitrarySuffix}`;
  }
  return arbitrarySuffix;
}

export function validateColorOpacity(
  color: string,
  opacityParts: string[],
  value: string,
  property?: string
): string | undefined {
  if (opacityParts.length === 0) {
    return undefined;
  }
  let opacity = opacityParts.join('/');
  if (opacityParts.length > 1 || !/^\d+(?:\.\d+)?$/.test(opacity)) {
    let propSuffix = property ? ` for property "${property}"` : '';
    throw new Error(
      `Invalid opacity "${opacity}" in color "${value}"${propSuffix}. Expected a numeric percentage (e.g. "${color}/50").`
    );
  }
  return opacity;
}

export function formatInvalidColorState(
  value: string,
  colorPart: string,
  state: string,
  property?: string
): string {
  let suggested = Object.prototype.hasOwnProperty.call(COLOR_STATE_ALIASES, state)
    ? COLOR_STATE_ALIASES[state]
    : suggestClosest(state, VALID_COLOR_STATES, 1)[0];
  let propSuffix = property ? ` for property "${property}"` : '';
  let suggestion = suggested ? ` Did you mean "${colorPart}:${suggested}"?` : '';
  return `Invalid color state ":${state}" in "${value}"${propSuffix}.${suggestion} Valid states are :hovered, :pressed, and :focused.`;
}

export function formatInvalidCondition(
  condition: string,
  property: string | undefined,
  themeConditions: Iterable<string>
): string {
  let propSuffix = property ? ` for property "${property}"` : '';
  let stateHint = Object.prototype.hasOwnProperty.call(UNPREFIXED_STATE_HINTS, condition)
    ? UNPREFIXED_STATE_HINTS[condition]
    : undefined;
  if (stateHint) {
    let suggestion = stateHint.css
      ? `Did you mean "${stateHint.bool}" or "${stateHint.css}"?`
      : `Did you mean "${stateHint.bool}"?`;
    return `Invalid condition "${condition}"${propSuffix}. ${suggestion} Bare conditional values require a CSS condition or boolean condition.`;
  }
  let closest = suggestClosest(condition, themeConditions);
  let hint = closest.length > 0 ? ` Did you mean ${formatQuotedList(closest)}?` : '';
  return `Invalid condition "${condition}"${propSuffix}. Bare conditional values require a CSS condition, boolean condition (e.g. "isHovered"), or a variant map (e.g. {${condition}: {primary: ..., secondary: ...}}).${hint}`;
}
