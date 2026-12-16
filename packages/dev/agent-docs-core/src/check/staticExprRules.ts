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
  FileScopeAnalysis,
  getMemberChainRoot,
  PushDiagnosticFn,
  S2_STYLE_MODULE,
  sliceNodeText
} from './scopes.js';
import {
  findExactTokenForArbitrary,
  findNearestCandidate,
  getExpectedFontColor,
  StyleCatalogIndex,
  validateCatalogValue
} from './catalog.js';
import {
  formatStateConditionHint,
  isValidBareConditionKey,
  PROPERTY_ALIAS_SUGGESTIONS
} from '../styleHints.js';
import {getStaticPropertyName, unwrapExpression} from './astParser.js';
import type {Node} from 'oxc-parser';
import {S2Assets} from '../types.js';

export interface StaticExprContext {
  inSpread?: boolean;
  propName?: string;
  validateCatalog?: boolean;
  inStyleRoot?: boolean;
  inVariantMap?: boolean;
}

export interface StaticExprRuleDeps {
  source: string;
  s2Assets: S2Assets | null;
  styleCatalog: StyleCatalogIndex | null;
  analysis: FileScopeAnalysis;
  isStaticConstIdentifier: (name: string) => boolean;
  pushDiag: PushDiagnosticFn;
}

/**
 * Validates static evaluability, S2 style catalog properties/values/conditions,
 * arbitrary-value token equivalents, and redundant font/color combinations inside
 * `style(...)` / `iconStyle(...)` calls.
 */
export function createStaticExprChecker(deps: StaticExprRuleDeps) {
  const {source, s2Assets, styleCatalog, analysis, isStaticConstIdentifier, pushDiag} = deps;
  const {importsByLocal, macroImportedLocals, macroNamespaces} = analysis;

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

  const checkStaticExpr = (rawNode: Node, context: StaticExprContext) => {
    const node = unwrapExpression(rawNode);

    // Primitives
    if (node.type === 'Literal') {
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
          // Skip S2 style module itself, which is already reported by `macro/missing-import-attribute`.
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

  return checkStaticExpr;
}
