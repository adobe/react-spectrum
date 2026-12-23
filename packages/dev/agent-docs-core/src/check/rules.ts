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

import {analyzeImportsAndScopes, ScopeBinding} from './scopes.js';
import {buildStyleCatalogIndex} from './catalog.js';
import {CheckDiagnostic, CheckSeverity, S2Assets} from '../types.js';
import {createStaticExprChecker} from './staticExprRules.js';
import {createUsageRuleChecker} from './usageRules.js';
import type {Node, Program} from 'oxc-parser';
import {offsetToLineCol, walkAst} from './astParser.js';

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

export function checkSourceFile(
  program: Program,
  lineStarts: number[],
  source: string,
  displayFilePath: string,
  s2Assets: S2Assets | null
): CheckDiagnostic[] {
  const diagnostics: CheckDiagnostic[] = [];
  const styleCatalog = buildStyleCatalogIndex(s2Assets);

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

  const analysis = analyzeImportsAndScopes(program, pushDiag);
  const activeScopes: Array<Map<string, ScopeBinding>> = [];

  const isStyleOutputExpr = (rawExpr: Node): boolean =>
    analysis.isStyleOutputExprInScopes(rawExpr, activeScopes);
  const isStaticConstIdentifier = (name: string): boolean =>
    Boolean(analysis.lookupBindingInScopes(activeScopes, name)?.isStaticConst);

  const checkStaticExpr = createStaticExprChecker({
    source,
    s2Assets,
    styleCatalog,
    analysis,
    isStaticConstIdentifier,
    pushDiag
  });
  const checkUsageNode = createUsageRuleChecker(isStyleOutputExpr, pushDiag);

  walkAst(
    program,
    node => {
      const scopeMap = analysis.scopeByNode.get(node);
      if (scopeMap) {
        activeScopes.push(scopeMap);
      }

      if (node.type === 'CallExpression') {
        const macroKind = analysis.getMacroCallKind(node, activeScopes);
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

      checkUsageNode(node);
    },
    node => {
      if (analysis.scopeByNode.has(node)) {
        activeScopes.pop();
      }
    }
  );

  diagnostics.sort((a, b) => a.line - b.line || a.col - b.col || a.rule.localeCompare(b.rule));
  return diagnostics;
}
