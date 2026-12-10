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

export const PROPERTY_ALIAS_SUGGESTIONS: Record<string, string> = {
  paddingLeft: 'paddingStart',
  paddingRight: 'paddingEnd',
  marginLeft: 'marginStart',
  marginRight: 'marginEnd',
  start: 'insetStart',
  end: 'insetEnd',
  borderLeftWidth: 'borderStartWidth',
  borderRightWidth: 'borderEndWidth',
  borderLeftColor: 'borderStartColor',
  borderRightColor: 'borderEndColor',
  borderTopLeftRadius: 'borderTopStartRadius',
  borderTopRightRadius: 'borderTopEndRadius',
  borderBottomLeftRadius: 'borderBottomStartRadius',
  borderBottomRightRadius: 'borderBottomEndRadius',
  scrollPaddingLeft: 'scrollPaddingStart',
  scrollPaddingRight: 'scrollPaddingEnd',
  scrollMarginLeft: 'scrollMarginStart',
  scrollMarginRight: 'scrollMarginEnd',
  gridGap: 'gap',
  gridRowGap: 'rowGap',
  gridColumnGap: 'columnGap',
  bg: 'backgroundColor',
  rounded: 'borderRadius',
  shadow: 'boxShadow'
};

export const UNPREFIXED_STATE_CONDITIONS: Record<
  string,
  {booleanProp: string; cssPseudo?: string}
> = {
  hovered: {booleanProp: 'isHovered', cssPseudo: ':hover'},
  hover: {booleanProp: 'isHovered', cssPseudo: ':hover'},
  pressed: {booleanProp: 'isPressed', cssPseudo: ':active'},
  active: {booleanProp: 'isPressed', cssPseudo: ':active'},
  focused: {booleanProp: 'isFocused', cssPseudo: ':focus'},
  focus: {booleanProp: 'isFocused', cssPseudo: ':focus'},
  focusVisible: {booleanProp: 'isFocusVisible', cssPseudo: ':focus-visible'},
  focusWithin: {booleanProp: 'isFocusWithin', cssPseudo: ':focus-within'},
  disabled: {booleanProp: 'isDisabled', cssPseudo: ':disabled'},
  selected: {booleanProp: 'isSelected'},
  checked: {booleanProp: 'isSelected', cssPseudo: ':checked'},
  indeterminate: {booleanProp: 'isIndeterminate'},
  invalid: {booleanProp: 'isInvalid'},
  required: {booleanProp: 'isRequired'},
  readOnly: {booleanProp: 'isReadOnly'},
  open: {booleanProp: 'isOpen'},
  expanded: {booleanProp: 'isExpanded'},
  empty: {booleanProp: 'isEmpty', cssPseudo: ':empty'},
  dragging: {booleanProp: 'isDragging'},
  dropTarget: {booleanProp: 'isDropTarget'},
  entering: {booleanProp: 'isEntering'},
  exiting: {booleanProp: 'isExiting'},
  pending: {booleanProp: 'isPending'}
};

export const CSS_VALUE_ALIAS_SUGGESTIONS: Record<string, string> = {
  'flex-start': 'start',
  'flex-end': 'end',
  'space-between': 'between',
  'space-around': 'around',
  'space-evenly': 'evenly'
};

export const BUILTIN_THEME_CONDITIONS = new Set([
  'default',
  'forcedColors',
  'touch',
  'xs',
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  'dark',
  'light',
  'rtl',
  'ltr'
]);

export function isValidBareConditionKey(key: string): boolean {
  return (
    BUILTIN_THEME_CONDITIONS.has(key) ||
    key.startsWith(':') ||
    key.startsWith('@') ||
    /^(?:is|allows)[A-Z]/.test(key)
  );
}

export function formatStateConditionHint(key: string): string | null {
  const hint = UNPREFIXED_STATE_CONDITIONS[key];
  if (!hint) {
    return null;
  }
  return hint.cssPseudo
    ? `Use "${hint.booleanProp}" (boolean runtime prop) or "${hint.cssPseudo}" (CSS pseudo-class).`
    : `Use "${hint.booleanProp}" (boolean runtime prop).`;
}
