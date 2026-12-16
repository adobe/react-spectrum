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

import {getStaticPropertyName, unwrapExpression} from './astParser.js';
import type {Node} from 'oxc-parser';
import {PushDiagnosticFn} from './scopes.js';

const CONCAT_HELPER_NAMES = new Set(['clsx', 'classnames', 'classNames', 'cn', 'twMerge', 'cx']);

function hasStaticInlineCssProps(rawExpr: Node): string[] {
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
}

/**
 * Checks style macro usage rules outside the `style()` call:
 * - `macro/concatenated-styles`
 * - `macro/inline-style-conflict`
 * - `macro/unsafe-style`
 */
export function createUsageRuleChecker(
  isStyleOutputExpr: (rawExpr: Node) => boolean,
  pushDiag: PushDiagnosticFn
) {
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
      return containsStyleOutputExpr(expr.consequent) || containsStyleOutputExpr(expr.alternate);
    }
    if (expr.type === 'CallExpression') {
      return expr.arguments.some(arg =>
        containsStyleOutputExpr(arg.type === 'SpreadElement' ? arg.argument : arg)
      );
    }
    if (expr.type === 'ArrayExpression') {
      return expr.elements.some(
        el => el !== null && containsStyleOutputExpr(el.type === 'SpreadElement' ? el.argument : el)
      );
    }
    return false;
  };

  return (node: Node) => {
    // 1. Template literal: `${style(...)} ...`
    if (node.type === 'TemplateLiteral') {
      if (node.expressions.some(expr => isStyleOutputExpr(expr))) {
        pushDiag(
          node.start,
          'error',
          'macro/concatenated-styles',
          'Concatenating `style()` macro output inside a template literal breaks atomic CSS layer deduplication.',
          'Combine conditional styles in a single `style()` call or use `mergeStyles()` from `@react-spectrum/s2`.'
        );
      }
      return;
    }

    // 2. Binary `+`: `style(...) + ' ' + other` (flatten chained `+` so each chain reports once)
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
      return;
    }

    // 3. `clsx(...)`, `classnames(...)`, `cn(...)`, `twMerge(...)`, or `[style(...), ...].join(' ')`
    if (node.type === 'CallExpression') {
      const callee = unwrapExpression(node.callee);
      if (callee.type === 'Identifier' && CONCAT_HELPER_NAMES.has(callee.name)) {
        const hasStyleArg = node.arguments.some(rawArg => {
          const arg = unwrapExpression(rawArg.type === 'SpreadElement' ? rawArg.argument : rawArg);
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
      return;
    }

    // 4. JSX attributes (`macro/inline-style-conflict` & `macro/unsafe-style`)
    if (node.type === 'JSXOpeningElement') {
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
  };
}
