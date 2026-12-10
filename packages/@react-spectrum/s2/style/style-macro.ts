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

import type {
  Condition,
  CSSProperties,
  CSSValue,
  CustomProperty,
  CustomValue,
  Property,
  PropertyValueDefinition,
  PropertyValueMap,
  RenderProps,
  ShorthandProperty,
  StyleFunction,
  StyleValue,
  Theme,
  ThemeProperties,
  Value
} from './types';
import {
  formatInvalidCondition,
  formatLocation,
  type MacroLocation,
  suggestProperty,
  suggestValue,
  validateColorOpacity
} from './diagnostics';
import fs from 'fs';
import propertyInfo from './properties.json';

// Postfix all class names with version for now. Omitted in tests so that class names in snapshots
// do not change with every release.
export function getVersionPostfix(version: string): string {
  if (version.includes('nightly')) {
    let match = version.match(/-nightly[-.](.+)/);
    if (match) {
      return '-' + match[1].replace(/[^a-zA-Z0-9-]/g, '_');
    }
  }
  return '-' + version.replace(/[^a-zA-Z0-9-]/g, '_');
}

const json = JSON.parse(fs.readFileSync(__dirname + '/../package.json', 'utf8'));
const POSTFIX = process.env.NODE_ENV === 'test' ? '' : getVersionPostfix(json.version);

function overrideVar(property: string): string {
  return 'o_' + property.replace(/[^a-zA-Z0-9$]/g, m => '_' + m.charCodeAt(0).toString(16) + '_');
}

export class ArbitraryProperty<T extends Value> implements Property<T> {
  property: string;
  toCSS: (value: T) => CSSValue;

  constructor(property: string, toCSS?: (value: T) => CSSValue) {
    this.property = property;
    this.toCSS = toCSS || (value => String(value));
  }

  get cssProperties(): string[] {
    return [this.property];
  }

  toCSSValue(value: T): PropertyValueDefinition<Value> {
    return this.toCSS(value);
  }

  toCSSProperties(
    customProperty: string | null,
    value: PropertyValueDefinition<Value>
  ): PropertyValueDefinition<[CSSProperties]> {
    return mapConditionalValue(value, value => [
      {[customProperty || this.property]: String(value)}
    ]);
  }
}

export class MappedProperty<T extends CSSValue>
  extends ArbitraryProperty<T>
  implements Property<T>
{
  mapping: PropertyValueMap<T> | string[];

  constructor(property: string, mapping: PropertyValueMap<T> | string[]) {
    super(property);
    this.mapping = mapping;
  }

  toCSSValue(value: T, sourceProperty?: string): PropertyValueDefinition<Value> {
    let propertyName = sourceProperty || this.property;
    if (Array.isArray(this.mapping)) {
      if (!this.mapping.includes(String(value))) {
        let hint = suggestValue(value, this.mapping, {
          allowNumeric: this instanceof SizingProperty
        });
        throw new Error(`Invalid style value: ${value} for property "${propertyName}".${hint}`);
      }
      return value;
    } else {
      let key = String(value);
      let res = Object.prototype.hasOwnProperty.call(this.mapping, key)
        ? this.mapping[key]
        : undefined;
      if (res == null) {
        let hint = suggestValue(value, Object.keys(this.mapping), {
          allowNumeric: this instanceof SizingProperty
        });
        throw new Error(`Invalid style value: ${value} for property "${propertyName}".${hint}`);
      }
      return res;
    }
  }
}

export type Color<C extends string> = C | `${string}/${number}`;
export class ColorProperty<C extends string>
  extends MappedProperty<C>
  implements Property<Color<C>>
{
  toCSSValue(value: Color<C>, sourceProperty?: string): PropertyValueDefinition<Value> {
    if (typeof value !== 'string') {
      return super.toCSSValue(value, sourceProperty);
    }
    let [color, ...opacityParts] = value.split('/');
    let resolved = super.toCSSValue(color as C, sourceProperty);
    let opacity = validateColorOpacity(color, opacityParts, value, sourceProperty || this.property);
    return mapConditionalValue(resolved, value => {
      return opacity !== undefined ? `rgb(from ${value} r g b / ${opacity}%)` : value;
    });
  }
}

export type LengthPercentageUnit =
  | '%'
  | 'vw'
  | 'svw'
  | 'dvw'
  | 'vh'
  | 'svh'
  | 'dvh'
  | 'vmin'
  | 'svmin'
  | 'dvmin'
  | 'vmax'
  | 'svmax'
  | 'dvmax'
  | 'cqw'
  | 'cqh'
  | 'cqmin'
  | 'cqmax'
  | 'lh'
  | 'rlh';
export type LengthPercentage = `${number}${LengthPercentageUnit}`;

export class PercentageProperty<T extends CSSValue>
  extends MappedProperty<T>
  implements Property<T | LengthPercentage>
{
  constructor(property: string, mapping: PropertyValueMap<T> | string[]) {
    super(property, mapping);
  }

  toCSSValue(value: T | LengthPercentage, sourceProperty?: string): PropertyValueDefinition<Value> {
    if (
      typeof value === 'string' &&
      /^-?\d+(?:\.\d+)?(%|vw|svw|dvw|vh|svh|dvh|vmin|svmin|dvmin|vmax|svmax|dvmax|cqw|cqh|cqmin|cqmax|lh|rlh)$/.test(
        value
      )
    ) {
      return value;
    }

    return super.toCSSValue(value as T, sourceProperty);
  }
}

export class SizingProperty<T extends CSSValue>
  extends PercentageProperty<T>
  implements Property<T | number | LengthPercentage>
{
  numberToCSS: (value: number) => string;

  constructor(
    property: string,
    mapping: PropertyValueMap<T> | string[],
    numberToCSS: (value: number) => string
  ) {
    super(property, mapping);
    this.numberToCSS = numberToCSS;
  }

  toCSSValue(
    value: T | LengthPercentage | number,
    sourceProperty?: string
  ): PropertyValueDefinition<Value> {
    if (typeof value === 'number') {
      return value === 0 ? '0px' : this.numberToCSS(value);
    }

    return super.toCSSValue(value, sourceProperty);
  }
}

export class ExpandedProperty<T extends Value> implements Property<T> {
  cssProperties: string[];
  mapping: Property<T> | null;
  expand: (v: T | CSSValue) => CSSProperties;

  constructor(
    properties: string[],
    expand: (v: T | CSSValue) => CSSProperties,
    mapping?: Property<T> | PropertyValueMap<CSSValue>
  ) {
    this.cssProperties = properties;
    this.expand = expand;
    if (mapping && typeof (mapping as Property<T>).toCSSValue === 'function') {
      this.mapping = mapping as Property<T>;
    } else if (mapping) {
      this.mapping = new MappedProperty<any>(properties[0], mapping as any);
    } else {
      this.mapping = null;
    }
  }

  toCSSValue(value: T, sourceProperty?: string): PropertyValueDefinition<Value> {
    if (!this.mapping) {
      return value;
    }

    return this.mapping.toCSSValue(value, sourceProperty);
  }

  toCSSProperties(
    customProperty: string | null,
    value: PropertyValueDefinition<T>
  ): PropertyValueDefinition<[CSSProperties]> {
    if (customProperty) {
      throw new Error(
        'Style properties that expand into multiple CSS properties cannot be set as CSS variables.'
      );
    }
    return mapConditionalValue(value, value => [this.expand(value)]);
  }
}

function mapConditionalValue<T, U>(
  value: PropertyValueDefinition<T>,
  fn: (value: T) => U
): PropertyValueDefinition<U> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    let res: PropertyValueDefinition<U> = {};
    for (let condition in value) {
      res[condition] = mapConditionalValue((value as any)[condition], fn);
    }
    return res;
  } else {
    return fn(value);
  }
}

function mapConditionalShorthand<T, C extends string, R extends RenderProps<string>>(
  value: PropertyValueDefinition<T>,
  fn: ShorthandProperty<T>
): {[property: string]: StyleValue<Value, C, R>} {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    let res = {};
    for (let condition in value) {
      let properties = mapConditionalShorthand(value[condition], fn);
      for (let property in properties) {
        res[property] ??= {};
        res[property][condition] = properties[property];
      }
    }
    return res;
  } else {
    return fn(value);
  }
}

export function parseArbitraryValue(value: Value): string | undefined {
  if (typeof value === 'string' && value.startsWith('--')) {
    return `var(${value})`;
  } else if (typeof value === 'string' && value[0] === '[' && value[value.length - 1] === ']') {
    return value.slice(1, -1);
  } else if (
    typeof value === 'string' &&
    (/^(var|calc|min|max|clamp|round|mod|rem|sin|cos|tan|asin|acos|atan|atan2|pow|sqrt|hypot|log|exp|abs|sign)\(.+\)$/.test(
      value
    ) ||
      /^(inherit|initial|unset)$/.test(value))
  ) {
    return value;
  }
}

function shortCSSPropertyName(property: string) {
  return propertyInfo.properties[property] ?? generateArbitraryValueSelector(property, true);
}

function classNamePrefix(property: string, cssProperty: string) {
  let className = propertyInfo.properties[cssProperty];
  if (className && property === '--' + className) {
    return '-' + className + '_-';
  }

  if (className && !property.startsWith('--')) {
    return className;
  }

  return '-' + generateArbitraryValueSelector(property, true) + '-';
}

interface MacroContext {
  addAsset(asset: {type: string; content: string}): void;
  loc?: MacroLocation;
}

let isCompilingDependencies: boolean | null | string = false;

export function createTheme<T extends Theme>(
  theme: T
): StyleFunction<ThemeProperties<T>, 'default' | Extract<keyof T['conditions'], string>> {
  let properties = new Map<string, Property<any>>(
    Object.entries(theme.properties).map(([k, v]) => {
      if (!Array.isArray(v) && v.cssProperties) {
        return [k, v as Property<any>];
      }

      return [k, new MappedProperty(k, v as any)];
    })
  );

  let dependencies = new Set<string>();
  let hasConditions = false;
  return function style(
    this: MacroContext | void,
    style,
    allowedOverrides?: readonly (Extract<keyof ThemeProperties<T>, string> | CustomProperty)[]
  ) {
    // Check if `this` is undefined, which means style was not called as a macro but as a normal function.
    // We also check if this is globalThis, which happens in non-strict mode bundles.
    // Also allow style to be called as a normal function in tests.
    // @ts-ignore

    if ((this == null || this === globalThis) && process.env.NODE_ENV !== 'test') {
      throw new Error('The style macro must be imported with {type: "macro"}.');
    }

    try {
      return compileStyle(this, style, allowedOverrides);
    } catch (err) {
      let locText = formatLocation(this?.loc);
      if (locText && err instanceof Error && !err.message.includes(locText)) {
        err.message += locText;
      }
      throw err;
    }
  };

  function compileStyle(
    ctx: MacroContext | void,
    style: any,
    allowedOverrides?: readonly (Extract<keyof ThemeProperties<T>, string> | CustomProperty)[]
  ) {
    // Generate rules for each property.
    let rules = new Map<string, Rule>();
    let values = new Map();
    dependencies.clear();
    let usedPriorities = 0;
    let setRules = (key: string, value: [number, Rule[]]) => {
      usedPriorities = Math.max(usedPriorities, value[0]);
      rules.set(key, new GroupRule(value[1]));
    };

    let compileProperty = (key: string, value: any) => {
      let themeProperty = key;
      values.set(key, value);

      // Get the type of custom properties in the theme.
      if (key.startsWith('--')) {
        if (
          !value ||
          typeof value !== 'object' ||
          Array.isArray(value) ||
          typeof value.type !== 'string'
        ) {
          throw new Error(
            `Invalid value for custom property ${key}. Expected {type: '<themeProperty>', value: ...}.`
          );
        }
        themeProperty = value.type;
        value = value.value;
        if (
          !Object.prototype.hasOwnProperty.call(theme.properties, themeProperty) &&
          Object.prototype.hasOwnProperty.call(theme.shorthands, themeProperty)
        ) {
          let shorthand = theme.shorthands[themeProperty];
          if (
            Array.isArray(shorthand) &&
            Object.prototype.hasOwnProperty.call(theme.properties, shorthand[0])
          ) {
            themeProperty = shorthand[0];
          } else {
            throw new Error(
              'Style properties that expand into multiple CSS properties cannot be set as CSS variables.'
            );
          }
        }
      }

      // Expand shorthands to longhands so that merging works as expected.
      if (!key.startsWith('--') && Object.prototype.hasOwnProperty.call(theme.shorthands, key)) {
        let shorthand = theme.shorthands[key];
        if (typeof shorthand === 'function') {
          let expanded = mapConditionalShorthand(value, shorthand);
          for (let k in expanded) {
            let v = expanded[k];
            values.set(k, v);
            setRules(k, compileValue(k, k, v, key));
          }
        } else {
          for (let prop of shorthand) {
            values.set(prop, value);
            setRules(prop, compileValue(prop, prop, value, key));
          }
        }
      } else if (Object.prototype.hasOwnProperty.call(theme.properties, themeProperty)) {
        setRules(key, compileValue(key, themeProperty, value, key));
      } else {
        let validProperties = [...Object.keys(theme.properties), ...Object.keys(theme.shorthands)];
        let hint = suggestProperty(themeProperty, validProperties);
        throw new Error(`Unknown property ${themeProperty}.${hint}`);
      }
    };

    hasConditions = false;
    let errors: string[] = [];
    for (let key in style) {
      try {
        compileProperty(key, style[key]!);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    let allowedOverridesSet = new Set<string>();
    if (allowedOverrides?.length) {
      for (let property of allowedOverrides) {
        let shorthand = Object.prototype.hasOwnProperty.call(theme.shorthands, property)
          ? theme.shorthands[property]
          : undefined;
        let props = Array.isArray(shorthand)
          ? shorthand
          : typeof shorthand === 'function'
            ? Object.keys(shorthand(''))
            : [property];
        for (let property of props) {
          if (property.startsWith('--')) {
            allowedOverridesSet.add(property);
            continue;
          }

          let prop = properties.get(property);
          if (!prop) {
            let hint = suggestProperty(property, [
              ...Object.keys(theme.properties),
              ...Object.keys(theme.shorthands)
            ]);
            errors.push(`Invalid property ${property} in allowedOverrides.${hint}`);
            continue;
          }
          for (let property of prop.cssProperties) {
            allowedOverridesSet.add(property);
          }
        }
      }
    }

    if (errors.length > 0) {
      dependencies.clear();
      if (errors.length === 1) {
        throw new Error(errors[0]);
      }
      let locText = formatLocation(ctx?.loc);
      throw new Error(
        `Found ${errors.length} style errors${locText}:\n${errors.map(e => `- ${e}`).join('\n')}`
      );
    }

    // For properties referenced by self(), rewrite the declarations to assign
    // to an intermediary custom property so we can access the value.
    try {
      for (let dep of dependencies) {
        let value = values.get(dep);
        if (value != null) {
          if (!(dep in theme.properties)) {
            throw new Error(`Unknown dependency ${dep}`);
          }
          let prop = properties.get(dep)!;
          let name = `--${shortCSSPropertyName(prop.cssProperties[0])}`;
          // Could potentially use @property to prevent the var from inheriting in children.
          isCompilingDependencies = dep;
          setRules(name, compileValue(name, dep, value));
          isCompilingDependencies = null;
          setRules(dep, compileValue(dep, dep, name));
          isCompilingDependencies = false;
        }
      }
    } finally {
      isCompilingDependencies = false;
      dependencies.clear();
    }

    let css = '';

    // Declare layers for each priority ahead of time so the order is always correct.
    // The `prose` layer is declared first so that it is always lower priority than
    // the rest of the style macro layers. Reserving here will make more sense when
    // prose eventually moves to live here after the API settles.
    // See the prose macro in @react-spectrum/ai.
    css += '@layer ';
    let first = true;
    for (let i = 0; i <= usedPriorities; i++) {
      if (!first) {
        css += ', ';
      }
      if (first) {
        first = false;
        css += '_.prose, ';
      }
      css += layerName(generateName(i, true));
    }
    css += ';\n\n';

    // If allowed overrides are provided, generate code to match the input override string and include only allowed classes.
    // Also generate a variable for each overridable property that overlaps with the style definition. If those are defined,
    // the defaults from the style definition are omitted.
    let js =
      process.env.NODE_ENV !== 'production'
        ? 'let rules = " ", currentRules = {};\n'
        : 'let rules = " ";\n';
    if (allowedOverrides?.length) {
      let loop = '';
      let overrideVars = new Set<string>();
      let addOverrideVar = (cssProperty: string) => {
        if (
          !cssProperty ||
          !allowedOverridesSet.has(cssProperty) ||
          overrideVars.has(cssProperty)
        ) {
          return;
        }
        overrideVars.add(cssProperty);
        let selector = classNamePrefix(cssProperty, cssProperty);
        let p = overrideVar(cssProperty);
        js += `let ${p} = false;\n`;
        if (!cssProperty.startsWith('--')) {
          let depSelector = classNamePrefix('--' + shortCSSPropertyName(cssProperty), cssProperty);
          loop += `  if (p[1] === ${JSON.stringify(selector)} || p[1] === ${JSON.stringify(depSelector)}) ${p} = true;\n`;
        } else {
          loop += `  if (p[1] === ${JSON.stringify(selector)}) ${p} = true;\n`;
        }
      };

      for (let property of rules.keys()) {
        let prop = properties.get(property);
        if (prop) {
          for (let cssProperty of prop.cssProperties) {
            addOverrideVar(cssProperty);
          }
        } else if (property.startsWith('--')) {
          addOverrideVar(property);
        }
      }

      let overrideSelectors = new Set<string>();
      for (let p of allowedOverridesSet) {
        overrideSelectors.add(classNamePrefix(p, p));
        if (!p.startsWith('--')) {
          overrideSelectors.add(classNamePrefix('--' + shortCSSPropertyName(p), p));
        }
      }
      let macroPart = process.env.NODE_ENV !== 'production' ? '|-macro-' : '';
      let regex = `/(?:^|\\s)(${[...overrideSelectors].join('|')}${macroPart})[^\\s]+/g`;
      if (loop) {
        js += `let matches = String(overrides || '').matchAll(${regex});\n`;
        js += 'for (let p of matches) {\n';
        js += loop;
        js += '  rules += p[0];\n';
        js += '}\n';
      } else {
        js += `rules += (String(overrides || '').match(${regex}) || []).join('')\n`;
      }
    }

    // Generate JS and CSS for each rule.
    let isStatic = !(hasConditions || allowedOverrides);
    let className = '';
    let rulesByLayer = new Map<string, string[]>();
    let rootRule = new GroupRule([...rules.values()]);
    if (isStatic) {
      className += rootRule.getStaticClassName();
    } else {
      conditionStack.length = 0;
      try {
        js += rootRule.toJS(allowedOverridesSet) + '\n';
      } finally {
        conditionStack.length = 0;
      }
    }
    rootRule.toCSS(rulesByLayer);

    for (let [layer, rules] of rulesByLayer) {
      css += `@layer ${layerName(layer)} {\n`;
      css += rules.join('\n\n');
      css += '}\n\n';
    }
    let loc = ctx?.loc?.filePath + ':' + ctx?.loc?.line + ':' + ctx?.loc?.col;
    if (isStatic && process.env.NODE_ENV !== 'production') {
      let id = toBase62(hash(className + loc));
      css += `.-macro-static-${id} {
        --macro-data-${id}: ${JSON.stringify({style, loc})};
      }\n\n`;
      className += ` -macro-static-${id}`;
    }

    if (ctx && typeof ctx.addAsset === 'function') {
      ctx.addAsset({
        type: 'css',
        content: css
      });
    }

    if (isStatic) {
      return className;
    }

    if (process.env.NODE_ENV !== 'production') {
      js += `let targetRules = rules + ${JSON.stringify(loc)};\n`;
      js +=
        'let hash = 5381;for (let i = 0; i < targetRules.length; i++) { hash = ((hash << 5) + hash) + targetRules.charCodeAt(i) >>> 0; }\n';
      js += 'let hashStr = hash.toString(36);\n';
      js += 'rules += " -macro-dynamic-" + hashStr;\n';
      // Skip global __styleMacroDynamic__ in Jest so we dont' pollute the test environment and don't cause issues with timer advancement.
      if (!process.env.JEST_WORKER_ID) {
        js += 'if (typeof window !== "undefined") {\n';
        js += '  let g = window.__styleMacroDynamic__;\n';
        js += '  if (!g) {\n';
        js += '    g = window.__styleMacroDynamic__ = { map: {}, _timer: null };\n';
        js += '    g._timer = setInterval(function() {\n';
        js += '      for (let k in g.map) {\n';
        js +=
          '        try { if (!document.querySelector("." + CSS.escape(k))) delete g.map[k]; } catch (e) {}\n';
        js += '      }\n';
        js += '    }, 300000);\n';
        js += '  }\n';
        js += `  g.map["-macro-dynamic-" + hashStr] = { style: currentRules, loc: ${JSON.stringify(loc)} };\n`;
        js += '}\n';
      }
    }
    js += 'return rules;';
    if (allowedOverrides) {
      return new Function('props', 'overrides', js) as any;
    }
    return new Function('props', js) as any;
  }

  function compileValue(
    property: string,
    themeProperty: string,
    value: StyleValue<Value, Condition<T>, any>,
    sourceProperty?: string
  ) {
    return conditionalToRules(
      value as any,
      0,
      new Set(),
      new Set(),
      (value, priority, conditions, skipConditions) => {
        return compileRule(
          property,
          themeProperty,
          value,
          priority,
          conditions,
          skipConditions,
          sourceProperty
        );
      },
      sourceProperty || property
    );
  }

  function hasThemeCondition(condition: string): boolean {
    return Object.prototype.hasOwnProperty.call(theme.conditions, condition);
  }

  function conditionalToRules<P extends CustomValue | any[]>(
    value: PropertyValueDefinition<P>,
    parentPriority: number,
    currentConditions: Set<string>,
    skipConditions: Set<string>,
    fn: (
      value: P,
      priority: number,
      conditions: Set<string>,
      skipConditions: Set<string>
    ) => [number, Rule[]],
    property?: string
  ): [number, Rule[]] {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      let rules: Rule[] = [];

      // Later conditions in parent rules override conditions in child rules.
      let subSkipConditions = new Set(skipConditions);
      for (let condition in value) {
        if (condition === 'default') {
          continue;
        }
        let val = value[condition];
        if (val === undefined) {
          continue;
        }
        let isCSSCondition = hasThemeCondition(condition) || /^[@:]/.test(condition);
        if (isCSSCondition) {
          // Only skip this CSS condition in earlier branches if the later override is unconditional
          // (either a non-object value or an object with a default branch).
          if (
            !(val && typeof val === 'object' && !Array.isArray(val)) ||
            val.default !== undefined
          ) {
            subSkipConditions.add(condition);
          }
        } else if (/^is[A-Z]/.test(condition) || /^allows[A-Z]/.test(condition)) {
          subSkipConditions.add(condition);
        } else if (val && typeof val === 'object' && !Array.isArray(val)) {
          for (let key in val) {
            // oxlint-disable-next-line max-depth
            if (val[key] !== undefined) {
              subSkipConditions.add(`${condition} === ${JSON.stringify(key)}`);
            }
          }
        }
      }

      // Skip the default condition if we're already filtering by one of the other possible conditions.
      // For example, if someone specifies `dark: 'gray-400'`, only include the dark version of `gray-400` from the theme.
      let skipDefault = Object.keys(value).some(
        k => value[k] !== undefined && currentConditions.has(k)
      );
      let wasCSSCondition = false;
      let priority = parentPriority;

      for (let condition in value) {
        if (skipConditions.has(condition) || (condition === 'default' && skipDefault)) {
          continue;
        }

        let val = value[condition];
        if (val === undefined) {
          continue;
        }

        // If a theme condition comes after runtime conditions, create a new grouping.
        // This makes the CSS class unconditional so it appears outside the `else` block in the JS.
        // The @layer order in the generated CSS will ensure that it overrides classes applied by runtime conditions.
        let isCSSCondition = hasThemeCondition(condition) || /^[@:]/.test(condition);
        let isBooleanCondition = /^is[A-Z]/.test(condition) || /^allows[A-Z]/.test(condition);
        if (isCSSCondition || isBooleanCondition) {
          subSkipConditions.delete(condition);
        }

        if (!wasCSSCondition && isCSSCondition && rules.length) {
          rules = [new GroupRule(rules)];
        }
        wasCSSCondition = isCSSCondition;

        // Increment the current priority whenever we see a new CSS condition.
        if (isCSSCondition) {
          priority++;
        }

        // If this is a runtime condition, inherit the priority from the parent rule.
        // Otherwise, use the current maximum of the parent and current priorities.
        let rulePriority = isCSSCondition ? priority : parentPriority;

        if (condition === 'default' || isCSSCondition || isBooleanCondition) {
          let subConditions = currentConditions;
          if (isCSSCondition) {
            subConditions = new Set([...currentConditions, condition]);
          }
          let branchValue = val;
          // If a boolean runtime branch has no default, inherit the parent's default so e.g.
          // base styles still apply when isSelected only overrides forcedColors or a nested state.
          if (
            isBooleanCondition &&
            value.default !== undefined &&
            branchValue &&
            typeof branchValue === 'object' &&
            !Array.isArray(branchValue) &&
            branchValue.default === undefined
          ) {
            let merged = {default: value.default, ...branchValue};
            merged.default = value.default;
            branchValue = merged;
          }
          let [subPriority, subRules] = conditionalToRules(
            branchValue,
            rulePriority,
            subConditions,
            subSkipConditions,
            fn,
            property
          );
          rules.push(...compileCondition(currentConditions, condition, priority, subRules));
          priority = Math.max(priority, subPriority);
        } else if (val && typeof val === 'object' && !Array.isArray(val)) {
          for (let key in val) {
            let variantCondition = `${condition} === ${JSON.stringify(key)}`;
            // oxlint-disable-next-line max-depth
            if (skipConditions.has(variantCondition) || val[key] === undefined) {
              continue;
            }
            subSkipConditions.delete(variantCondition);
            let branchValue = val[key];
            // If this branch has no default, inherit the parent's default so e.g. forcedColors.default
            // applies when selectionStyle.highlight doesn't define its own default.
            // oxlint-disable-next-line max-depth
            if (
              value.default !== undefined &&
              branchValue &&
              typeof branchValue === 'object' &&
              !Array.isArray(branchValue) &&
              branchValue.default === undefined
            ) {
              let merged = {default: value.default, ...branchValue};
              merged.default = value.default;
              branchValue = merged;
            }
            let [subPriority, subRules] = conditionalToRules(
              branchValue,
              rulePriority,
              currentConditions,
              subSkipConditions,
              fn,
              property
            );
            rules.push(
              ...compileCondition(currentConditions, variantCondition, priority, subRules)
            );
            priority = Math.max(priority, subPriority);
          }
        } else {
          throw new Error(
            formatInvalidCondition(condition, property, Object.keys(theme.conditions))
          );
        }
      }
      return [priority, rules];
    } else {
      // @ts-ignore - broken in non-strict?
      return fn(value, parentPriority, currentConditions, skipConditions);
    }
  }

  function compileCondition(
    conditions: Set<string>,
    condition: string,
    priority: number,
    rules: Rule[]
  ): Rule[] {
    if (condition === 'default' || conditions.has(condition)) {
      return [new GroupRule(rules)];
    }

    if (hasThemeCondition(condition) || /^[@:]/.test(condition)) {
      // Conditions starting with : are CSS pseudo classes. Nest them inside the parent rule.
      let prelude =
        (hasThemeCondition(condition) ? theme.conditions[condition] : undefined) || condition;
      let preludes = Array.isArray(prelude) ? prelude : [prelude];
      let compiled = preludes.map((prelude, i) => {
        let branchRules = i > 0 || prelude.startsWith(':') ? rules.map(rule => rule.copy()) : rules;
        if (prelude.startsWith(':')) {
          for (let rule of branchRules) {
            rule.addPseudo(prelude);
          }

          return new GroupRule(branchRules, generateName(priority, true));
        }

        // Otherwise, wrap the rule in the condition (e.g. @media).
        // Top level layer is based on the priority of the rule, not the condition.
        // Also group in a sub-layer based on the condition so that lightningcss can more effectively deduplicate rules.
        let layer = `${generateName(priority, true)}.${propertyInfo.conditions[prelude] || generateArbitraryValueSelector(condition, true)}`;
        return new AtRule(branchRules, prelude, layer, condition);
      });
      return compiled.length > 1 ? [new MultiConditionRule(compiled)] : compiled;
    }

    hasConditions = true;
    return [new ConditionalRule(rules, condition)];
  }

  function compileRule(
    property: string,
    themeProperty: string,
    value: Value,
    priority: number,
    conditions: Set<string>,
    skipConditions: Set<string>,
    sourceProperty?: string
  ): [number, Rule[]] {
    let propertyFunction = properties.get(themeProperty);
    if (propertyFunction) {
      // Expand value to conditional CSS values, and then to rules.
      let propertyValue = value;
      let arbitrary = parseArbitraryValue(value);
      let cssValue = arbitrary
        ? arbitrary
        : propertyFunction.toCSSValue(value, sourceProperty || property);
      let cssProperties = propertyFunction.toCSSProperties(
        property.startsWith('--') ? property : null,
        cssValue
      );

      return conditionalToRules(
        cssProperties,
        priority,
        conditions,
        skipConditions,
        (value, priority, conditions) => {
          let [obj] = value;
          let rules: Rule[] = [];
          for (let key in obj) {
            let k = key as any;
            let value = obj[k];
            if (value === undefined) {
              continue;
            }
            if (typeof value === 'string') {
              // Replace self() references with variables and track the dependencies.
              value = value.replace(/self\(([a-zA-Z]+)/g, (_, v) => {
                let prop = properties.get(v);
                if (!prop) {
                  let singleCssProps = [...properties.entries()]
                    .filter(([, p]) => p.cssProperties.length === 1)
                    .map(([k]) => k);
                  let hint = suggestProperty(v, singleCssProps);
                  throw new Error(`self(${v}) is invalid. ${v} is not a known property.${hint}`);
                }
                let cssProperties = prop.cssProperties;
                if (cssProperties.length !== 1) {
                  throw new Error(
                    `self(${v}) is not supported. ${v} expands to multiple CSS properties.`
                  );
                }
                dependencies.add(v);
                return `var(--${shortCSSPropertyName(cssProperties[0])}`;
              });
            }

            // Generate selector. This consists of three parts: property, conditions, value.
            let cssProperty = key;
            if (property.startsWith('--')) {
              cssProperty = propertyFunction.cssProperties[0];
            }

            let className = classNamePrefix(key, cssProperty);
            if (conditions.size > 0) {
              for (let condition of conditions) {
                let prelude =
                  (hasThemeCondition(condition) ? theme.conditions[condition] : undefined) ||
                  condition;
                let preludes = Array.isArray(prelude) ? prelude : [prelude];
                for (let prelude of preludes) {
                  className +=
                    propertyInfo.conditions[prelude] || generateArbitraryValueSelector(condition);
                }
              }
            }

            if (cssProperty !== key) {
              className += shortCSSPropertyName(cssProperty);
            }

            className +=
              propertyInfo.values[cssProperty]?.[String(value)] ??
              generateArbitraryValueSelector(String(value));
            className += POSTFIX;
            rules.push(
              new StyleRule(
                className,
                key,
                String(value),
                isCompilingDependencies ? themeProperty : property,
                propertyValue,
                typeof isCompilingDependencies === 'string' ? cssProperty : undefined
              )
            );
          }

          return [0, rules];
        }
      );
    } else {
      throw new Error('Unknown property ' + themeProperty);
    }
  }
}

function kebab(property: string) {
  if (property.startsWith('--')) {
    return property;
  }
  return property.replace(/([a-z])([A-Z])/g, (_, a, b) => `${a}-${b.toLowerCase()}`);
}

// Generate a class name from a number, e.g. index within the theme.
// This maps to an alphabet containing lower case letters, upper case letters, and numbers.
// For numbers larger than 62, an underscore is prepended.
// This encoding allows easy parsing to enable runtime merging by property.
function generateName(index: number, atStart = false): string {
  if (index < 26) {
    // lower case letters
    return String.fromCharCode(index + 97);
  }

  if (index < 52) {
    // upper case letters
    return String.fromCharCode(index - 26 + 65);
  }

  if (index < 62 && !atStart) {
    // numbers
    return String.fromCharCode(index - 52 + 48);
  }

  return '_' + generateName(index - (atStart ? 52 : 62));
}

// For arbitrary values, we use a hash of the string to generate the class name.
function generateArbitraryValueSelector(v: string, atStart = false) {
  let c = toBase62(hash(v));
  if (atStart && /^[0-9]/.test(c)) {
    c = `_${c}`;
  }
  return c;
}

function toBase62(value: number) {
  if (value === 0) {
    return generateName(value);
  }

  let res = '';
  while (value) {
    let remainder = value % 62;
    res += generateName(remainder);
    value = Math.floor((value - remainder) / 62);
  }

  return res;
}

// djb2 hash function.
// http://www.cse.yorku.ca/~oz/hash.html
function hash(v: string) {
  let hash = 5381;
  for (let i = 0; i < v.length; i++) {
    hash = ((hash << 5) + hash + v.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function layerName(name: string) {
  // All of our layers should be sub-layers of a single parent layer, so that
  // the unsafe overrides layer always comes after.
  return `_.${name}`;
}

interface Rule {
  addPseudo(prelude: string): void;
  getStaticClassName(): string;
  toCSS(rulesByLayer: Map<string, string[]>, preludes?: string[], layer?: string): void;
  toJS(allowedOverridesSet: Set<string>, indent?: string): string;
  copy(): Rule;
}

let conditionStack: string[] = [];

/** A CSS style rule. */
class StyleRule implements Rule {
  className: string;
  pseudos: string;
  property: string;
  value: string;
  themeProperty: string | undefined;
  themeValue: Value | undefined;
  overrideProperty: string | undefined;

  constructor(
    className: string,
    property: string,
    value: string,
    themeProperty: string | undefined,
    themeValue: Value | undefined,
    overrideProperty?: string
  ) {
    this.className = className;
    this.pseudos = '';
    this.property = property;
    this.value = value;
    this.overrideProperty = overrideProperty;
    if (process.env.NODE_ENV !== 'production' && isCompilingDependencies !== null) {
      this.themeProperty = themeProperty;
      this.themeValue = themeValue;
    }
  }

  copy(): Rule {
    let rule = new StyleRule(
      this.className,
      this.property,
      this.value,
      this.themeProperty,
      this.themeValue,
      this.overrideProperty
    );
    rule.pseudos = this.pseudos;
    return rule;
  }

  addPseudo(prelude: string) {
    this.pseudos += prelude;
  }

  getStaticClassName(): string {
    return ' ' + this.className;
  }

  toCSS(rulesByLayer: Map<string, string[]>, preludes: string[] = [], layer = 'a') {
    let prelude = `.${this.className}${this.pseudos}`;
    preludes.push(prelude);

    // Nest rule in our stack of preludes (e.g. media queries/selectors).
    let content = '  ';
    preludes.forEach((p, i) => {
      content += `${p} {\n${' '.repeat((i + 2) * 2)}`;
    });
    content += `${kebab(this.property)}: ${this.value};\n`;
    preludes.map((_, i) => {
      content += `${' '.repeat((preludes.length - i) * 2)}}\n`;
    });

    // Group rule into the appropriate layer.
    let rules = rulesByLayer.get(layer);
    if (!rules) {
      rules = [];
      rulesByLayer.set(layer, rules);
    }
    rules.push(content);
    preludes.pop();
  }

  toJS(allowedOverridesSet: Set<string>, indent = ''): string {
    let res = '';
    let overrideProp = this.overrideProperty || this.property;
    let hasOverride = allowedOverridesSet.has(overrideProp);
    if (hasOverride) {
      res += `${indent}if (!${overrideVar(overrideProp)}) {\n`;
      indent += '  ';
    }
    res += `${indent}rules += ' ${this.className}';`;
    if (process.env.NODE_ENV !== 'production' && this.themeProperty) {
      let name = this.themeProperty;
      if (this.pseudos) {
        conditionStack.push(this.pseudos);
      }
      try {
        let propertyName = JSON.stringify(name);
        let valueJson = JSON.stringify(this.themeValue);
        if (conditionStack.length) {
          // name += ` (${conditionStack.join(', ')})`;
          let conditionKey = JSON.stringify(conditionStack.join(' && '));
          // Ensure currentRules[name] is an object, converting from simple value if needed
          res += ` currentRules[${propertyName}] = typeof currentRules[${propertyName}] === 'object' && currentRules[${propertyName}] !== null && !Array.isArray(currentRules[${propertyName}]) ? currentRules[${propertyName}] : {"default": currentRules[${propertyName}]};`;
          // Set the value for this specific condition
          res += ` currentRules[${propertyName}][${conditionKey}] = ${valueJson};`;
        } else {
          res += ` currentRules[${propertyName}] = ${valueJson};`;
        }
      } finally {
        if (this.pseudos) {
          conditionStack.pop();
        }
      }
    }
    if (hasOverride) {
      res += `\n${indent.slice(2)}}`;
    }
    return res;
  }
}

/** Base class for rules that contain other rules. */
class GroupRule implements Rule {
  rules: Rule[];
  layer: string | null;

  constructor(rules: Rule[], layer?: string | null) {
    this.rules = rules;
    this.layer = layer ?? null;
  }

  copy(): Rule {
    return new GroupRule(
      this.rules.map(rule => rule.copy()),
      this.layer
    );
  }

  addPseudo(prelude: string) {
    for (let rule of this.rules) {
      rule.addPseudo(prelude);
    }
  }

  getStaticClassName(): string {
    return this.rules.map(rule => rule.getStaticClassName()).join('');
  }

  toCSS(rulesByLayer: Map<string, string[]>, preludes?: string[], layer?: string) {
    for (let rule of this.rules) {
      rule.toCSS(rulesByLayer, preludes, this.layer || layer);
    }
  }

  toJS(allowedOverridesSet: Set<string>, indent = ''): string {
    let rules = this.rules.slice();
    let conditional = rules
      .filter(rule => rule instanceof ConditionalRule)
      .reverse()
      .map((rule, i) => {
        return `${i > 0 ? ' else ' : ''}${rule.toJS(allowedOverridesSet, indent)}`;
      });

    let elseCases = rules
      .filter(rule => !(rule instanceof ConditionalRule))
      .map(rule => rule.toJS(allowedOverridesSet, indent));
    if (conditional.length && elseCases.length) {
      return `${conditional.join('')} else {\n${indent}  ${elseCases.join('\n' + indent + '  ')}\n${indent}}`;
    }

    if (conditional.length) {
      return conditional.join('');
    }

    return elseCases.join('\n' + indent);
  }
}

/** A rule that emits multiple CSS representations (e.g. array conditions) for the same class names. */
class MultiConditionRule implements Rule {
  rules: Rule[];

  constructor(rules: Rule[]) {
    this.rules = rules;
  }

  copy(): Rule {
    return new MultiConditionRule(this.rules.map(rule => rule.copy()));
  }

  addPseudo(prelude: string) {
    for (let rule of this.rules) {
      rule.addPseudo(prelude);
    }
  }

  getStaticClassName(): string {
    return this.rules[0]?.getStaticClassName() ?? '';
  }

  toCSS(rulesByLayer: Map<string, string[]>, preludes?: string[], layer?: string) {
    for (let rule of this.rules) {
      rule.toCSS(rulesByLayer, preludes, layer);
    }
  }

  toJS(allowedOverridesSet: Set<string>, indent?: string): string {
    return this.rules[0]?.toJS(allowedOverridesSet, indent) ?? '';
  }
}

/** A rule that applies conditionally in CSS (e.g. @media). */
class AtRule extends GroupRule {
  prelude: string;
  themeCondition: string | null;

  constructor(rules: Rule[], prelude: string, layer: string | null, themeCondition: string | null) {
    super(rules, layer);
    this.prelude = prelude;
    this.themeCondition = themeCondition;
  }

  copy(): Rule {
    return new AtRule(
      this.rules.map(rule => rule.copy()),
      this.prelude,
      this.layer,
      this.themeCondition
    );
  }

  toCSS(rulesByLayer: Map<string, string[]>, preludes: string[] = [], layer?: string): void {
    preludes.push(this.prelude);
    super.toCSS(rulesByLayer, preludes, layer);
    preludes?.pop();
  }

  toJS(allowedOverridesSet: Set<string>, indent?: string): string {
    conditionStack.push(this.themeCondition || this.prelude);
    try {
      return super.toJS(allowedOverridesSet, indent);
    } finally {
      conditionStack.pop();
    }
  }
}

/** A rule that applies conditionally at runtime. */
class ConditionalRule extends GroupRule {
  condition: string;

  constructor(rules: Rule[], condition: string) {
    super(rules);
    this.condition = condition;
  }

  copy(): Rule {
    return new ConditionalRule(
      this.rules.map(rule => rule.copy()),
      this.condition
    );
  }

  getStaticClassName(): string {
    throw new Error('Conditional rules cannot be compiled to a static class name. This is a bug.');
  }

  toJS(allowedOverridesSet: Set<string>, indent = ''): string {
    conditionStack.push(this.condition);
    try {
      return `${indent}if (props.${this.condition}) {\n${super.toJS(allowedOverridesSet, indent + '  ')}\n${indent}}`;
    } finally {
      conditionStack.pop();
    }
  }
}

/**
 * Injects a raw CSS string into the style system. The CSS is wrapped in a generated
 * class name and placed within the specified `@layer`. Returns the generated class name.
 * This is an escape hatch for advanced cases (e.g. pseudo selectors or features not yet
 * available in the style macro API), and should be used sparingly.
 * Must be imported with `{type: 'macro'}`.
 *
 * @example
 *   import {css} from '@react-spectrum/s2/style' with {type: 'macro'};
 *
 *   const styles = css(`
 *   backdrop-filter: blur(8px);
 *   `);
 *
 * @param content - The CSS declarations to inject.
 * @param layer - The CSS `@layer` to place the styles in. Defaults to `'_.a'`.
 * @returns The generated class name that applies the styles.
 */
export function css(this: MacroContext | void, content: string, layer = '_.a'): string {
  // Check if `this` is undefined, which means style was not called as a macro but as a normal function.
  // We also check if this is globalThis, which happens in non-strict mode bundles.
  // Also allow style to be called as a normal function in tests.
  // @ts-ignore

  if ((this == null || this === globalThis) && process.env.NODE_ENV !== 'test') {
    throw new Error('The css macro must be imported with {type: "macro"}.');
  }
  let className = '-css-' + generateArbitraryValueSelector(layer + '\0' + content) + POSTFIX;
  content = `@layer ${layer} {
  .${className} {
  ${content}
  }
}`;

  // Ensure layer is always declared after the _ layer used by style macro.
  if (!layer.startsWith('_.')) {
    content = `@layer _, ${layer};\n` + content;
  }

  if (this && typeof this.addAsset === 'function') {
    this.addAsset({
      type: 'css',
      content
    });
  }
  return className;
}

export function keyframes(this: MacroContext | void, css: string): string {
  // Check if `this` is undefined, which means style was not called as a macro but as a normal function.
  // We also check if this is globalThis, which happens in non-strict mode bundles.
  // Also allow style to be called as a normal function in tests.
  // @ts-ignore

  if ((this == null || this === globalThis) && process.env.NODE_ENV !== 'test') {
    throw new Error('The keyframes macro must be imported with {type: "macro"}.');
  }
  let name = generateArbitraryValueSelector(css, true);
  css = `@keyframes ${name} {
  ${css}
}`;
  if (this && typeof this.addAsset === 'function') {
    this.addAsset({
      type: 'css',
      content: css
    });
  }
  return name;
}

export interface ScrollFadeOptions {
  top?: number;
  bottom?: number;
  start?: number;
  end?: number;
  x?: number;
  y?: number;
  inset?: number;
}

/**
 * Generates a `mask-image` that fades out the edges of a scrollable element, animated via
 * `animation-timeline: scroll()` so the fade only appears where there's more content to scroll to.
 * Must be imported with `{type: 'macro'}`.
 *
 * @example
 *   import {scrollFade, style} from '@react-spectrum/s2/style' with {type: 'macro'};
 *
 *   const styles =
 *     style({
 *       overflow: 'auto'
 *     }) +
 *     ' ' +
 *     scrollFade({y: 24});
 *
 * @param options - Fade sizes (in px) per edge, or `x`/`y` shorthands for both edges on an axis.
 * @returns A class name string to append to the result of `style()`.
 */
export function scrollFade(this: MacroContext | void, options: ScrollFadeOptions) {
  let {x = 0, y = 0, top = y, bottom = y, start = x, end = x, inset = 0} = options;
  let topEdge = top ? top + inset : 0;
  let bottomEdge = bottom ? bottom + inset : 0;
  let startEdge = start ? start + inset : 0;
  let endEdge = end ? end + inset : 0;

  let blockMask = '',
    inlineMask = '';

  if (top || bottom) {
    let topStops = top
      ? `transparent 0px calc(var(--scroll-fade-top, ${topEdge}px) - ${top}px),
      black var(--scroll-fade-top, ${topEdge}px),`
      : 'black 0px,';
    let bottomStops = bottom
      ? `black var(--scroll-fade-bottom, calc(100% - ${bottomEdge}px)),
      transparent calc(var(--scroll-fade-bottom, calc(100% - ${bottomEdge}px)) + ${bottom}px) 100%`
      : 'black 100%';
    blockMask = `linear-gradient(
      to bottom,
      ${topStops}
      ${bottomStops}
    )`;
  }

  if (start || end) {
    inlineMask = `linear-gradient(
      to right,
      transparent 0px calc(var(--scroll-fade-left, var(--scroll-fade-left-edge)) - var(--scroll-fade-left-size)),
      black var(--scroll-fade-left, var(--scroll-fade-left-edge)),
      black var(--scroll-fade-right, calc(100% - var(--scroll-fade-right-edge))),
      transparent calc(var(--scroll-fade-right, calc(100% - var(--scroll-fade-right-edge))) + var(--scroll-fade-right-size)) 100%
    )`;
  }

  let topAnimation = scrollFadeKeyframes.call(this, 'top', '0px', top ? `${topEdge}px` : '', '0px');
  let bottomAnimation = scrollFadeKeyframes.call(
    this,
    'bottom',
    bottom ? `calc(100% - ${bottomEdge}px)` : '',
    '100%',
    '100%'
  );
  let leftAnimation = scrollFadeKeyframes.call(
    this,
    'left',
    '0px',
    start || end ? 'var(--scroll-fade-left-edge)' : '',
    '0px'
  );
  let rightAnimation = scrollFadeKeyframes.call(
    this,
    'right',
    start || end ? 'calc(100% - var(--scroll-fade-right-edge))' : '',
    '100%',
    '100%'
  );
  let animations = [
    {
      name: topAnimation,
      timeline: 'scroll(self y)',
      range: `0px ${top}px`,
      rtlRange: `0px ${top}px`,
      rtlDirection: 'normal'
    },
    {
      name: bottomAnimation,
      timeline: 'scroll(self y)',
      range: `calc(100% - ${bottom}px) 100%`,
      rtlRange: `calc(100% - ${bottom}px) 100%`,
      rtlDirection: 'normal'
    },
    {
      name: leftAnimation,
      timeline: 'scroll(self x)',
      range: '0px var(--scroll-fade-left-size)',
      rtlRange: 'calc(100% - var(--scroll-fade-left-size)) 100%',
      rtlDirection: 'reverse'
    },
    {
      name: rightAnimation,
      timeline: 'scroll(self x)',
      range: 'calc(100% - var(--scroll-fade-right-size)) 100%',
      rtlRange: '0px var(--scroll-fade-right-size)',
      rtlDirection: 'reverse'
    }
  ].filter(animation => animation.name);
  let timeline = animations.map(animation => animation.timeline).join(', ');
  let range = animations.map(animation => animation.range).join(', ');
  let rtlRange = animations.map(animation => animation.rtlRange).join(', ');

  if (blockMask || inlineMask) {
    let inlineVariables =
      start || end
        ? `
      --scroll-fade-left-size: ${start}px;
      --scroll-fade-right-size: ${end}px;
      --scroll-fade-left-edge: ${startEdge}px;
      --scroll-fade-right-edge: ${endEdge}px;

      &:dir(rtl) {
        --scroll-fade-left-size: ${end}px;
        --scroll-fade-right-size: ${start}px;
        --scroll-fade-left-edge: ${endEdge}px;
        --scroll-fade-right-edge: ${startEdge}px;
      }
    `
        : '';

    let animationDirection = animations.map(() => 'normal').join(', ');
    let rtlAnimationDirection = animations.map(animation => animation.rtlDirection).join(', ');
    let rtlAnimationRules =
      start || end
        ? `
        &:dir(rtl) {
          animation-range: ${rtlRange};
          animation-direction: ${rtlAnimationDirection};
        }`
        : '';

    return css.call(
      this,
      `
      ${inlineVariables}
      mask-image: ${[blockMask, inlineMask].filter(Boolean).join(', ')};
      mask-composite: intersect;
      mask-repeat: no-repeat;

      @supports (animation-timeline: scroll()) {
        animation: ${animations.map(animation => animation.name).join(', ')};
        animation-duration: 1ms;
        animation-timing-function: ease-in-out;
        animation-timeline: ${timeline};
        animation-range: ${range};
        animation-fill-mode: both;
        animation-direction: ${animationDirection};${rtlAnimationRules}
      }
    `
    );
  }

  return '';
}

function scrollFadeKeyframes(
  this: MacroContext | void,
  name: string,
  start: string,
  end: string,
  initial: string
) {
  if (!start || !end) {
    return '';
  }

  if (this && typeof this.addAsset === 'function') {
    this.addAsset({
      type: 'css',
      content: `
    @property --scroll-fade-${name} {
      syntax: "<length-percentage>";
      inherits: false;
      initial-value: ${initial};
    }
  `
    });
  }

  return keyframes.call(
    this,
    `
      from { --scroll-fade-${name}: ${start}; }
      to { --scroll-fade-${name}: ${end}; }
    `
  );
}
