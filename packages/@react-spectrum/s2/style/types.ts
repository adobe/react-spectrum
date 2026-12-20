/*
 * Copyright 2024 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import type * as CSS from 'csstype';

export type CSSValue = string | number;
export type CustomValue = string | number | boolean;
export type Value = CustomValue | readonly any[];
export type PropertyValueDefinition<T> = T | {[condition: string]: PropertyValueDefinition<T>};
export type PropertyValueMap<T extends CSSValue = CSSValue> = {
  [name in T]: PropertyValueDefinition<CSSValue>;
};

export type CustomProperty = `--${string}`;
export type CSSProperties = CSS.Properties & {
  [k: CustomProperty]: CSSValue;
};

export interface Property<T> {
  cssProperties: string[];
  toCSSValue(value: T, sourceProperty?: string): PropertyValueDefinition<Value>;
  toCSSProperties(
    customProperty: string | null,
    value: PropertyValueDefinition<Value>
  ): PropertyValueDefinition<[CSSProperties]>;
}

export type ShorthandProperty<T> = (value: T) => {[name: string]: Value};

export interface Theme {
  properties: {
    [name: string]: PropertyValueMap | Property<any> | string[];
  };
  conditions: {
    [name: string]: string | string[];
  };
  shorthands: {
    [name: string]: string[] | ShorthandProperty<any>;
  };
}

type PropertyValue<T> =
  T extends Property<infer P>
    ? P
    : T extends PropertyValueMap<infer P>
      ? P
      : T extends string[]
        ? T[number]
        : never;

type FunctionName =
  | 'var'
  | 'calc'
  | 'min'
  | 'max'
  | 'clamp'
  | 'round'
  | 'mod'
  | 'rem'
  | 'sin'
  | 'cos'
  | 'tan'
  | 'asin'
  | 'acos'
  | 'atan'
  | 'atan2'
  | 'pow'
  | 'sqrt'
  | 'hypot'
  | 'log'
  | 'exp'
  | 'abs'
  | 'sign';
type CSSWideKeyword = 'inherit' | 'initial' | 'unset';
export type ArbitraryValue =
  | CustomProperty
  | `[${string}]`
  | `${FunctionName}(${string})`
  | CSSWideKeyword;
type PropertyValue2<T> = PropertyValue<T> | ArbitraryValue;
type Merge<T> = T extends any ? T : never;
type ShorthandValue<T extends Theme, P> = P extends string[]
  ? PropertyValue2<T['properties'][P[0]]>
  : P extends ShorthandProperty<infer V>
    ? V
    : never;

// Pre-compute value types for all theme properties ahead of time.
export type ThemeProperties<T extends Theme> = Merge<{
  [K in keyof T['properties'] | keyof T['shorthands']]: K extends keyof T['properties']
    ? Merge<PropertyValue2<T['properties'][K]>>
    : K extends keyof T['shorthands']
      ? Merge<ShorthandValue<T, T['shorthands'][K]>>
      : never;
}>;

type Style<
  T extends ThemeProperties<Theme>,
  C extends string,
  R extends RenderProps<string>
> = StaticProperties<T, C, R> & CustomProperties<T, C, R>;

type StaticProperties<
  T extends ThemeProperties<Theme>,
  C extends string,
  R extends RenderProps<string>
> = {
  [Name in keyof T]?: StyleValue<T[Name], C, R>;
};

type CustomProperties<
  T extends ThemeProperties<Theme>,
  C extends string,
  R extends RenderProps<string>
> = {
  [key: CustomProperty]: CustomPropertyValue<T, keyof T, C, R>;
};

// Infer the value type of custom property values from the `type` key, which references a theme property.
type CustomPropertyValue<
  T extends ThemeProperties<Theme>,
  P extends keyof T,
  C extends string,
  R extends RenderProps<string>
> = P extends any ? {type: P; value: StyleValue<T[P], C, R>} : never;

export type RenderProps<K extends string> = {
  [key in K]: any;
};

export type StyleValue<V extends Value, C extends string, R extends RenderProps<string>> =
  | V
  | Conditional<V, C, R>;
export type Condition<T extends Theme> = 'default' | Extract<keyof T['conditions'], string>;
type Conditional<V extends Value, C extends string, R extends RenderProps<string>> = CSSConditions<
  V,
  C,
  R
> &
  RuntimeConditions<V, C, R>;

type ArbitraryCondition = `:${string}` | `@${string}`;
type CSSConditions<V extends Value, C extends string, R extends RenderProps<string>> = {
  [name in C]?: StyleValue<V, C, R>;
};

// If render props are unknown, allow any custom conditions to be inferred.
// Unfortunately this breaks "may only specify known properties" errors.
type RuntimeConditions<V extends Value, C extends string, R extends RenderProps<string>> = [
  R
] extends [never]
  ? UnknownConditions<V, C>
  : RenderPropConditions<V, C, R>;

type UnknownConditions<V extends Value, C extends string> = {
  [name: string]: StyleValue<V, C, never> | VariantMap<string, V, C, never>;
};

type UppercaseLetter =
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'G'
  | 'H'
  | 'I'
  | 'J'
  | 'K'
  | 'L'
  | 'M'
  | 'N'
  | 'O'
  | 'P'
  | 'Q'
  | 'R'
  | 'S'
  | 'T'
  | 'U'
  | 'V'
  | 'W'
  | 'X'
  | 'Y'
  | 'Z';
type BooleanConditionName = `is${UppercaseLetter}${string}` | `allows${UppercaseLetter}${string}`;
type RenderPropConditions<V extends Value, C extends string, R extends RenderProps<string>> = {
  [K in keyof R]?: K extends BooleanConditionName ? StyleValue<V, C, R> : VariantMap<R[K], V, C, R>;
};

type Values<T, K extends keyof T = keyof T> = {
  [k in K]: T[k];
}[K];

export type VariantMap<
  K extends CSSValue,
  V extends Value,
  C extends string,
  R extends RenderProps<string>
> = {
  [k in K]?: StyleValue<V, C, R>;
};

// Key-directed validation for untyped style({...}) calls without an index signature,
// so unknown top-level properties, invalid condition/variant values, and bare values on
// non-boolean keys are checked directly against their target property type.
// The `0 extends 1 & Actual` checks short-circuit `any` (e.g. from Record<string, any> spreads)
// to avoid exponential recursion across theme conditions.
type ValidateStyleValue<Actual, V extends Value, C extends string> = 0 extends 1 & Actual
  ? any
  : Actual extends undefined
    ? undefined
    : Actual extends readonly any[] | ((...args: any[]) => any)
      ? V
      : Actual extends Record<string, any>
        ? ValidateUnknownConditions<Actual, V, C>
        : V;

type ValidateVariantMap<Actual, V extends Value, C extends string> = 0 extends 1 & Actual
  ? any
  : Actual extends undefined
    ? undefined
    : Actual extends readonly any[] | ((...args: any[]) => any)
      ? VariantMap<string, V, C, never>
      : Actual extends Record<string, any>
        ? {
            [VK in keyof Actual]: string extends VK
              ? any
              : number extends VK
                ? any
                : ValidateStyleValue<Actual[VK], V, C>;
          }
        : VariantMap<string, V, C, never>;

type ValidateUnknownConditions<Actual, V extends Value, C extends string> = {
  [K in C | keyof Actual]?: K extends keyof Actual
    ? string extends K
      ? any
      : number extends K
        ? any
        : K extends C | ArbitraryCondition | BooleanConditionName
          ? ValidateStyleValue<Actual[K], V, C>
          : ValidateVariantMap<Actual[K], V, C>
    : V;
};

// Flat O(1) lookup table for common physical/logical CSS property aliases and shorthands
// that map to Spectrum style macro property names.
interface PropertyAliasHints {
  // Padding
  paddingLeft: 'paddingStart';
  paddingRight: 'paddingEnd';
  paddingInline: 'paddingX';
  paddingInlineStart: 'paddingStart';
  paddingInlineEnd: 'paddingEnd';
  paddingBlock: 'paddingY';
  paddingBlockStart: 'paddingTop';
  paddingBlockEnd: 'paddingBottom';
  // Margin
  marginLeft: 'marginStart';
  marginRight: 'marginEnd';
  marginInline: 'marginX';
  marginInlineStart: 'marginStart';
  marginInlineEnd: 'marginEnd';
  marginBlock: 'marginY';
  marginBlockStart: 'marginTop';
  marginBlockEnd: 'marginBottom';
  // Scroll padding
  scrollPaddingLeft: 'scrollPaddingStart';
  scrollPaddingRight: 'scrollPaddingEnd';
  scrollPaddingInline: 'scrollPaddingX';
  scrollPaddingInlineStart: 'scrollPaddingStart';
  scrollPaddingInlineEnd: 'scrollPaddingEnd';
  scrollPaddingBlock: 'scrollPaddingY';
  scrollPaddingBlockStart: 'scrollPaddingTop';
  scrollPaddingBlockEnd: 'scrollPaddingBottom';
  // Scroll margin
  scrollMarginLeft: 'scrollMarginStart';
  scrollMarginRight: 'scrollMarginEnd';
  scrollMarginInline: 'scrollMarginX';
  scrollMarginInlineStart: 'scrollMarginStart';
  scrollMarginInlineEnd: 'scrollMarginEnd';
  scrollMarginBlock: 'scrollMarginY';
  scrollMarginBlockStart: 'scrollMarginTop';
  scrollMarginBlockEnd: 'scrollMarginBottom';
  // Border width
  borderLeftWidth: 'borderStartWidth';
  borderRightWidth: 'borderEndWidth';
  borderInlineWidth: 'borderXWidth';
  borderInlineStartWidth: 'borderStartWidth';
  borderInlineEndWidth: 'borderEndWidth';
  borderBlockWidth: 'borderYWidth';
  borderBlockStartWidth: 'borderTopWidth';
  borderBlockEndWidth: 'borderBottomWidth';
  // Border radius
  borderTopLeftRadius: 'borderTopStartRadius';
  borderTopRightRadius: 'borderTopEndRadius';
  borderBottomLeftRadius: 'borderBottomStartRadius';
  borderBottomRightRadius: 'borderBottomEndRadius';
  borderStartStartRadius: 'borderTopStartRadius';
  borderStartEndRadius: 'borderTopEndRadius';
  borderEndStartRadius: 'borderBottomStartRadius';
  borderEndEndRadius: 'borderBottomEndRadius';
  borderLeftRadius: 'borderStartRadius';
  borderRightRadius: 'borderEndRadius';
  // Inset
  insetInline: 'insetX';
  insetInlineStart: 'insetStart';
  insetInlineEnd: 'insetEnd';
  insetBlock: 'insetY';
  insetBlockStart: 'top';
  insetBlockEnd: 'bottom';
  start: 'insetStart';
  end: 'insetEnd';
  // Sizing & overflow
  inlineSize: 'width';
  blockSize: 'height';
  minInlineSize: 'minWidth';
  maxInlineSize: 'maxWidth';
  minBlockSize: 'minHeight';
  maxBlockSize: 'maxHeight';
  overflowInline: 'overflowX';
  overflowBlock: 'overflowY';
  overscrollBehaviorInline: 'overscrollBehaviorX';
  overscrollBehaviorBlock: 'overscrollBehaviorY';
  // Common CSS & shorthand aliases
  background: 'backgroundColor';
  bg: 'backgroundColor';
  bgColor: 'backgroundColor';
  transitionProperty: 'transition';
  animationName: 'animation';
  gridGap: 'gap';
  gridRowGap: 'rowGap';
  gridColumnGap: 'columnGap';
  wordWrap: 'overflowWrap';
  textDecorationLine: 'textDecoration';
  shadow: 'boxShadow';
  rounded: 'borderRadius';
  WebkitLineClamp: 'lineClamp';
  webkitLineClamp: 'lineClamp';
}

type UnknownPropertyError<K extends PropertyKey, T> = K extends keyof PropertyAliasHints
  ? PropertyAliasHints[K] extends keyof T
    ? `Unknown style property '${K & string}'. Did you mean '${PropertyAliasHints[K]}'?`
    : `Unknown style property '${K & string}'`
  : K extends string | number
    ? `Unknown style property '${K}'`
    : never;

type ValidateCustomProp<Actual, T extends ThemeProperties<Theme>, C extends string> = 0 extends 1 &
  Actual
  ? any
  : Actual extends undefined
    ? undefined
    : Actual extends {type: infer P; value: infer V}
      ? P extends keyof T
        ? {type: P; value: ValidateStyleValue<V, T[P], C>} & {
            [K in Exclude<keyof Actual, 'type' | 'value'>]: string extends K
              ? any
              : number extends K
                ? any
                : K extends string | number
                  ? `Unknown custom property option '${K}'. Expected 'type' or 'value'.`
                  : never;
          }
        : {type: keyof T; value: any}
      : {type: keyof T; value: any};

type ValidateStyle<S, T extends ThemeProperties<Theme>, C extends string> = {
  [K in keyof T]?: K extends keyof S ? ValidateStyleValue<S[K], T[K], C> : T[K];
} & {
  [K in Extract<Exclude<keyof S, keyof T>, CustomProperty>]?: ValidateCustomProp<S[K], T, C>;
} & {
  [K in Exclude<keyof S, keyof T | CustomProperty>]: string extends K
    ? any
    : number extends K
      ? any
      : UnknownPropertyError<K, T>;
};

// These types are used to recursively extract all runtime conditions/variants in case an
// explicit render prop generic type is not provided/inferred. This allows the returned function
// to automatically accept the correct arguments based on the style definition.
type ExtractConditionalValue<C extends keyof any, V> = 0 extends 1 & V
  ? {[x: string]: any}
  : V extends Value | undefined
    ? never
    : string extends keyof V
      ? {[x: string]: any}
      :
          // Add the keys from this level for boolean conditions not in the theme.
          | RuntimeConditionObject<Extract<keyof V, BooleanConditionName>, boolean>
          // Add variant values for non-boolean named keys.
          | Variants<V, Exclude<keyof V, C | BooleanConditionName>>
          // Recursively include conditions from the next level.
          | ExtractConditionalValue<
              C,
              | Values<V, Extract<keyof V, C | BooleanConditionName>>
              // And skip over variants to get to the values.
              | Values<Values<V, Exclude<keyof V, C | BooleanConditionName>>>
            >;

type RuntimeConditionObject<K, V> = K extends keyof any ? {[P in K]?: V} : never;

type Variants<T, K extends keyof T> = K extends any
  ? {
      [k in K]?: keyof T[k];
    }
  : never;

type InferCustomPropertyValue<T> = T extends {value: infer V} ? V : never;

// https://stackoverflow.com/questions/49401866/all-possible-keys-of-an-union-type
type KeysOfUnion<T> = T extends T ? keyof T : never;
type KeyValue<T, K extends KeysOfUnion<T>> = T extends {[k in K]?: any} ? T[K] : never;
type MergeUnion<T> = {[K in KeysOfUnion<T>]: KeyValue<T, K>};

type RuntimeConditionsObject<C extends keyof any, S> = MergeUnion<
  ExtractConditionalValue<
    C,
    | Values<S, Exclude<keyof S, CustomProperty>>
    // Skip top-level object for custom properties and go straight to value.
    | InferCustomPropertyValue<Values<S, Extract<keyof S, CustomProperty>>>
  >
>;

// Return an intersection between string and the used style props so we can prevent passing certain properties to components.
export type StyleString<P = string> = string & {properties: P};
type Keys<R> = [R] extends [never] ? never : keyof R;
export type RuntimeStyleFunction<S extends string, R> =
  Keys<R> extends never ? () => StyleString<S> : (props: R) => StyleString<S>;

// If a render prop type was provided, use that so that we get autocomplete for conditions.
// Otherwise, fall back to inferring the render props from the style definition itself.
type InferProps<R, C extends keyof any, S> = [R] extends [never]
  ? AllowOthers<RuntimeConditionsObject<C, S>>
  : R;
type AllowOthers<R> = Keys<R> extends never ? never : R | {[x: string]: any};
type StyleFunctionResult<S, R> =
  Keys<R> extends never ? StyleString<S> : (props: R) => StyleString<S>;
type StyleFunctionResultWithOverrides<S, R> = (
  props: Keys<R> extends never ? null : R,
  overrides?: StyleString<string> | null
) => StyleString<S>;
// Validate untyped style() calls via the parameter type (`StyleParam`) with a `const` type parameter
// instead of a self-referential `S extends ValidateStyle<S, ...>` constraint, which triggers a stack
// overflow in `@parcel/transformer-ts-doc` (its packager only breaks cycles on interfaces/aliases).
type StyleConstraint<
  T extends ThemeProperties<Theme>,
  C extends string,
  R extends RenderProps<string>
> = [R] extends [never] ? unknown : Style<T, C, R>;
type StyleParam<
  S,
  T extends ThemeProperties<Theme>,
  C extends string,
  R extends RenderProps<string>
> = [R] extends [never] ? ValidateStyle<S, T, C> : S;
type DefaultStyle<
  T extends ThemeProperties<Theme>,
  C extends string,
  R extends RenderProps<string>
> = [R] extends [never] ? never : Style<T, C | ArbitraryCondition, R>;
export type StyleFunction<T extends ThemeProperties<Theme>, C extends string> = {
  <
    R extends RenderProps<string> = never,
    const S extends StyleConstraint<T, C, R> = DefaultStyle<T, C, R>
  >(
    style: StyleParam<S, T, C, R>
  ): StyleFunctionResult<keyof S, InferProps<R, C | ArbitraryCondition, S>>;
  <
    R extends RenderProps<string> = never,
    const S extends StyleConstraint<T, C, R> = DefaultStyle<T, C, R>
  >(
    style: StyleParam<S, T, C, R>,
    allowedProperties: readonly (Extract<keyof T, string> | CustomProperty)[]
  ): StyleFunctionResultWithOverrides<keyof S, InferProps<R, C | ArbitraryCondition, S>>;
};
