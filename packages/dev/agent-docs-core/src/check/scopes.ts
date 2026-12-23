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

import {CheckSeverity} from '../types.js';
import {
  getStaticPropertyName,
  hasMacroImportAttribute,
  unwrapExpression,
  walkAst
} from './astParser.js';
import type {ImportDeclaration, Node, Program} from 'oxc-parser';

export const S2_STYLE_MODULE = '@react-spectrum/s2/style';

export type PushDiagnosticFn = (
  offset: number,
  severity: CheckSeverity,
  rule: string,
  message: string,
  suggestion?: string,
  docsId?: string
) => void;

export interface ImportBindingInfo {
  localName: string;
  importedName: string;
  moduleSpecifier: string;
  hasMacroAttribute: boolean;
  isTypeOnly: boolean;
  declNode: ImportDeclaration;
}

export interface ScopeBinding {
  isStyleOutput: boolean;
  isStaticConst: boolean;
}

export interface FileScopeAnalysis {
  importsByLocal: Map<string, ImportBindingInfo>;
  s2MacroFnLocals: Map<string, 'style' | 'iconStyle'>;
  macroImportedLocals: Set<string>;
  macroNamespaces: Set<string>;
  scopeByNode: Map<Node, Map<string, ScopeBinding>>;
  getMacroCallKind: (
    rawExpr: Node,
    scopes?: Array<Map<string, ScopeBinding>>
  ) => 'style' | 'iconStyle' | null;
  isStyleOutputExprInScopes: (rawExpr: Node, scopes: Array<Map<string, ScopeBinding>>) => boolean;
  lookupBindingInScopes: (
    scopes: Array<Map<string, ScopeBinding>>,
    name: string
  ) => ScopeBinding | undefined;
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

export function sliceNodeText(source: string, node: Node): string {
  const start = Math.max(0, node.start);
  const end = Math.min(source.length, Math.max(start, node.end));
  return source.slice(start, end).trim();
}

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

export function getMemberChainRoot(node: Node): {rootName: string | null; computedKeys: Node[]} {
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

export function analyzeImportsAndScopes(
  program: Program,
  pushDiag: PushDiagnosticFn
): FileScopeAnalysis {
  const importsByLocal = new Map<string, ImportBindingInfo>();
  const s2MacroFnLocals = new Map<string, 'style' | 'iconStyle'>();
  const macroImportedLocals = new Set<string>();
  const macroNamespaces = new Set<string>();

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
        }
        if (!declTypeOnly && isMacroAttr) {
          macroNamespaces.add(spec.local.name);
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

  const getMacroCallKind = (
    rawExpr: Node,
    scopes?: Array<Map<string, ScopeBinding>>
  ): 'style' | 'iconStyle' | null => {
    const expr = unwrapExpression(rawExpr);
    if (expr.type !== 'CallExpression') {
      return null;
    }
    const callee = unwrapExpression(expr.callee);
    if (callee.type === 'Identifier') {
      if (scopes && lookupBindingInScopes(scopes, callee.name)) {
        return null;
      }
      return s2MacroFnLocals.get(callee.name) ?? null;
    }
    if (callee.type === 'MemberExpression' && !callee.computed) {
      const obj = unwrapExpression(callee.object);
      if (
        obj.type === 'Identifier' &&
        !(scopes && lookupBindingInScopes(scopes, obj.name)) &&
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
  const scopeByNode = new Map<Node, Map<string, ScopeBinding>>();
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

  return {
    importsByLocal,
    s2MacroFnLocals,
    macroImportedLocals,
    macroNamespaces,
    scopeByNode,
    getMacroCallKind,
    isStyleOutputExprInScopes,
    lookupBindingInScopes
  };
}
