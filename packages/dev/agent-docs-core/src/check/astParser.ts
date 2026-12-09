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

import {AgentDocsError, EXIT_CODES} from '../types.js';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

export interface AstPosition {
  line: number;
  col: number;
  offset: number;
}

export interface AstBase {
  start: AstPosition;
  end: AstPosition;
  children: AstNode[];
}

export interface ProgramNode extends AstBase {
  type: 'Program';
  body: AstNode[];
}

export interface ImportDeclarationNode extends AstBase {
  type: 'ImportDeclaration';
  source: string;
  hasMacroAttribute: boolean;
  isTypeOnly: boolean;
  defaultImport?: string;
  namespaceImport?: string;
  namedImports: Array<{imported: string; local: string; isTypeOnly: boolean}>;
}

export interface VariableDeclaratorNode extends AstBase {
  type: 'VariableDeclarator';
  name: string;
  isConst: boolean;
  isTopLevel: boolean;
  init?: AstNode;
}

export interface CallExpressionNode extends AstBase {
  type: 'CallExpression';
  callee: AstNode;
  args: AstNode[];
}

export interface ObjectPropertyItem {
  kind: 'property';
  keyName?: string;
  keyComputed: boolean;
  keyNode?: AstNode;
  value: AstNode;
  shorthand: boolean;
  start: AstPosition;
  end: AstPosition;
}

export interface ObjectSpreadItem {
  kind: 'spread';
  argument: AstNode;
  start: AstPosition;
  end: AstPosition;
}

export type ObjectMemberItem = ObjectPropertyItem | ObjectSpreadItem;

export interface ObjectExpressionNode extends AstBase {
  type: 'ObjectExpression';
  properties: ObjectMemberItem[];
}

export interface ArrayExpressionNode extends AstBase {
  type: 'ArrayExpression';
  elements: Array<AstNode | null>;
}

export interface SpreadElementNode extends AstBase {
  type: 'SpreadElement';
  argument: AstNode;
}

export interface TemplateLiteralNode extends AstBase {
  type: 'TemplateLiteral';
  quasis: string[];
  expressions: AstNode[];
}

export interface BinaryExpressionNode extends AstBase {
  type: 'BinaryExpression';
  operator: string;
  left: AstNode;
  right: AstNode;
}

export interface UnaryExpressionNode extends AstBase {
  type: 'UnaryExpression';
  operator: string;
  argument: AstNode;
}

export interface ConditionalExpressionNode extends AstBase {
  type: 'ConditionalExpression';
  test: AstNode;
  consequent: AstNode;
  alternate: AstNode;
}

export interface MemberExpressionNode extends AstBase {
  type: 'MemberExpression';
  object: AstNode;
  property: AstNode;
  computed: boolean;
}

export interface IdentifierNode extends AstBase {
  type: 'Identifier';
  name: string;
}

export interface LiteralNode extends AstBase {
  type: 'Literal';
  literalKind: 'string' | 'number' | 'boolean' | 'null';
  value: string | number | boolean | null;
}

export interface JsxAttributeItem {
  name: string;
  value?: AstNode;
  start: AstPosition;
  end: AstPosition;
}

export interface JSXOpeningElementNode extends AstBase {
  type: 'JSXOpeningElement';
  attributes: JsxAttributeItem[];
}

export interface OtherAstNode extends AstBase {
  type: 'Other';
}

export type AstNode =
  | ProgramNode
  | ImportDeclarationNode
  | VariableDeclaratorNode
  | CallExpressionNode
  | ObjectExpressionNode
  | ArrayExpressionNode
  | SpreadElementNode
  | TemplateLiteralNode
  | BinaryExpressionNode
  | UnaryExpressionNode
  | ConditionalExpressionNode
  | MemberExpressionNode
  | IdentifierNode
  | LiteralNode
  | JSXOpeningElementNode
  | OtherAstNode;

export interface ParsedAst {
  backend: 'typescript' | 'babel' | 'swc';
  program: ProgramNode;
  source: string;
}

interface LineIndex {
  starts: number[];
}

function buildLineIndex(source: string): LineIndex {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return {starts};
}

function offsetToPos(index: LineIndex, offset: number): AstPosition {
  const clamped = Math.max(0, offset);
  let lo = 0;
  let hi = index.starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (index.starts[mid] <= clamped) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return {
    line: lo + 1,
    col: clamped - index.starts[lo] + 1,
    offset: clamped
  };
}

function tryResolveModuleFromCwd(moduleId: string, cwd: string): any | null {
  const startDir = path.resolve(cwd);
  let dir = startDir;
  for (;;) {
    try {
      const anchor = path.join(dir, 'package.json');
      const req = createRequire(fs.existsSync(anchor) ? anchor : path.join(dir, '__probe__.cjs'));
      return req(moduleId);
    } catch {
      const parent = path.dirname(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  }
  try {
    const localReq = createRequire(import.meta.url);
    return localReq(moduleId);
  } catch {
    return null;
  }
}

interface ParserBackend {
  name: 'typescript' | 'babel' | 'swc';
  parse(filePath: string, source: string): ProgramNode;
}

const backendCache = new Map<string, ParserBackend>();

function resolveParserBackend(cwd: string): ParserBackend {
  const key = path.resolve(cwd);
  const cached = backendCache.get(key);
  if (cached) {
    return cached;
  }

  // 1. Workspace TypeScript 5.x compiler API (`createSourceFile`)
  const tsMod = tryResolveModuleFromCwd('typescript', key);
  if (tsMod && typeof tsMod.createSourceFile === 'function') {
    const backend: ParserBackend = {
      name: 'typescript',
      parse: (filePath, source) => parseWithTypeScript(tsMod, filePath, source)
    };
    backendCache.set(key, backend);
    return backend;
  }

  // 2. Workspace @babel/parser (handles TS/TSX/JSX + import attributes natively)
  const babelMod = tryResolveModuleFromCwd('@babel/parser', key);
  if (babelMod && typeof babelMod.parse === 'function') {
    const backend: ParserBackend = {
      name: 'babel',
      parse: (filePath, source) => parseWithBabel(babelMod, filePath, source)
    };
    backendCache.set(key, backend);
    return backend;
  }

  // 3. Workspace @swc/core (`parseSync`)
  const swcMod = tryResolveModuleFromCwd('@swc/core', key);
  if (swcMod && typeof swcMod.parseSync === 'function') {
    const backend: ParserBackend = {
      name: 'swc',
      parse: (filePath, source) => parseWithSwc(swcMod, filePath, source)
    };
    backendCache.set(key, backend);
    return backend;
  }

  throw new AgentDocsError(
    'ERR_PARSER_UNAVAILABLE',
    `Could not load a TypeScript/JSX parser from '${key}' (checked 'typescript' <7 compiler API, '@babel/parser', and '@swc/core'). Install one in the workspace to run static macro checks or AST inspection.`,
    EXIT_CODES.INTERNAL_ERROR
  );
}

export function parseSourceToAst(filePath: string, source: string, cwd: string): ParsedAst {
  const backend = resolveParserBackend(cwd);
  return {
    backend: backend.name,
    program: backend.parse(filePath, source),
    source
  };
}

/**
 * Transpiles a TypeScript file to CommonJS JavaScript using whatever compiler/transpiler
 * is available in the workspace (`typescript` 5.x, `esbuild`, or `@swc/core`).
 */
export function transpileWorkspaceTypeScript(
  source: string,
  filePath: string,
  cwd: string
): string {
  const tsMod = tryResolveModuleFromCwd('typescript', cwd);
  if (tsMod && typeof tsMod.transpileModule === 'function') {
    const out = tsMod.transpileModule(source, {
      fileName: filePath,
      compilerOptions: {
        module: tsMod.ModuleKind?.CommonJS ?? 1,
        target: tsMod.ScriptTarget?.ES2022 ?? 9,
        esModuleInterop: true,
        jsx: tsMod.JsxEmit?.Preserve ?? 1
      }
    });
    return out.outputText;
  }

  const esbuildMod = tryResolveModuleFromCwd('esbuild', cwd);
  if (esbuildMod && typeof esbuildMod.transformSync === 'function') {
    const out = esbuildMod.transformSync(source, {
      loader: filePath.endsWith('.tsx') ? 'tsx' : 'ts',
      format: 'cjs',
      target: 'es2022',
      sourcefile: filePath
    });
    return out.code;
  }

  const swcMod = tryResolveModuleFromCwd('@swc/core', cwd);
  if (swcMod && typeof swcMod.transformSync === 'function') {
    const out = swcMod.transformSync(source, {
      filename: filePath,
      jsc: {
        parser: {
          syntax: 'typescript',
          tsx: filePath.endsWith('.tsx')
        },
        target: 'es2022'
      },
      module: {
        type: 'commonjs'
      }
    });
    return out.code;
  }

  throw new AgentDocsError(
    'ERR_TRANSPILER_UNAVAILABLE',
    `Could not transpile '${filePath}' from '${cwd}' (checked 'typescript' <7, 'esbuild', and '@swc/core').`,
    EXIT_CODES.INTERNAL_ERROR
  );
}

// ---------------------------------------------------------------------------
// Backend 1: TypeScript 5.x compiler API converter
// ---------------------------------------------------------------------------

function tsScriptKindForPath(ts: any, filePath: string): number {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.tsx':
      return ts.ScriptKind.TSX;
    case '.ts':
    case '.mts':
    case '.cts':
      return ts.ScriptKind.TS;
    case '.jsx':
      return ts.ScriptKind.JSX;
    case '.js':
    case '.mjs':
    case '.cjs':
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TSX;
  }
}

function parseWithTypeScript(ts: any, filePath: string, source: string): ProgramNode {
  const sf = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    tsScriptKindForPath(ts, filePath)
  );
  const lineIndex = buildLineIndex(source);

  const posOf = (node: any): AstPosition => offsetToPos(lineIndex, node.getStart(sf));
  const endOf = (node: any): AstPosition => offsetToPos(lineIndex, node.getEnd());

  const unwrapTs = (node: any): any => {
    let cur = node;
    while (
      cur &&
      (ts.isParenthesizedExpression(cur) ||
        ts.isAsExpression(cur) ||
        ts.isSatisfiesExpression?.(cur) ||
        ts.isNonNullExpression(cur) ||
        ts.isTypeAssertionExpression?.(cur))
    ) {
      cur = cur.expression;
    }
    return cur;
  };

  const hasMacroAttr = (decl: any): boolean => {
    const attrs = decl.attributes ?? decl.assertClause;
    if (!attrs?.elements) {
      return false;
    }
    for (const el of attrs.elements) {
      const key = ts.isIdentifier(el.name)
        ? el.name.text
        : ts.isStringLiteral(el.name)
          ? el.name.text
          : null;
      const val = ts.isStringLiteral(el.value) ? el.value.text : null;
      if (key === 'type' && val === 'macro') {
        return true;
      }
    }
    return false;
  };

  const convert = (rawNode: any, isTopLevel: boolean): AstNode => {
    const node = unwrapTs(rawNode);
    const start = posOf(node);
    const end = endOf(node);

    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const namedImports: Array<{imported: string; local: string; isTypeOnly: boolean}> = [];
      let defaultImport: string | undefined;
      let namespaceImport: string | undefined;
      const isTypeOnly = Boolean(node.importClause?.isTypeOnly);
      if (node.importClause) {
        if (node.importClause.name) {
          defaultImport = node.importClause.name.text;
        }
        const nb = node.importClause.namedBindings;
        if (nb) {
          if (ts.isNamespaceImport(nb)) {
            namespaceImport = nb.name.text;
          } else if (ts.isNamedImports(nb)) {
            for (const el of nb.elements) {
              namedImports.push({
                imported: el.propertyName ? el.propertyName.text : el.name.text,
                local: el.name.text,
                isTypeOnly: isTypeOnly || Boolean(el.isTypeOnly)
              });
            }
          }
        }
      }
      return {
        type: 'ImportDeclaration',
        source: node.moduleSpecifier.text,
        hasMacroAttribute: hasMacroAttr(node),
        isTypeOnly,
        defaultImport,
        namespaceImport,
        namedImports,
        start,
        end,
        children: []
      };
    }

    if (ts.isVariableStatement(node)) {
      const isConst = Boolean(node.declarationList.flags & ts.NodeFlags.Const);
      const children: AstNode[] = [];
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          const init = decl.initializer ? convert(decl.initializer, false) : undefined;
          children.push({
            type: 'VariableDeclarator',
            name: decl.name.text,
            isConst,
            isTopLevel,
            init,
            start: posOf(decl),
            end: endOf(decl),
            children: init ? [init] : []
          });
        } else if (decl.initializer) {
          children.push(convert(decl.initializer, false));
        }
      }
      return {type: 'Other', start, end, children};
    }

    if (ts.isCallExpression(node)) {
      const callee = convert(node.expression, false);
      const args = node.arguments.map((a: any) => convert(a, false));
      return {
        type: 'CallExpression',
        callee,
        args,
        start,
        end,
        children: [callee, ...args]
      };
    }

    if (ts.isObjectLiteralExpression(node)) {
      const properties: ObjectMemberItem[] = [];
      const children: AstNode[] = [];
      for (const prop of node.properties) {
        if (ts.isSpreadAssignment(prop)) {
          const argument = convert(prop.expression, false);
          properties.push({
            kind: 'spread',
            argument,
            start: posOf(prop),
            end: endOf(prop)
          });
          children.push(argument);
        } else if (ts.isPropertyAssignment(prop)) {
          let keyName: string | undefined;
          let keyComputed = false;
          let keyNode: AstNode | undefined;
          if (
            ts.isIdentifier(prop.name) ||
            ts.isStringLiteral(prop.name) ||
            ts.isNumericLiteral(prop.name)
          ) {
            keyName = prop.name.text;
          } else if (ts.isComputedPropertyName(prop.name)) {
            keyComputed = true;
            keyNode = convert(prop.name.expression, false);
            children.push(keyNode);
          }
          const value = convert(prop.initializer, false);
          properties.push({
            kind: 'property',
            keyName,
            keyComputed,
            keyNode,
            value,
            shorthand: false,
            start: posOf(prop),
            end: endOf(prop)
          });
          children.push(value);
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          const value: IdentifierNode = {
            type: 'Identifier',
            name: prop.name.text,
            start: posOf(prop.name),
            end: endOf(prop.name),
            children: []
          };
          properties.push({
            kind: 'property',
            keyName: prop.name.text,
            keyComputed: false,
            value,
            shorthand: true,
            start: posOf(prop),
            end: endOf(prop)
          });
          children.push(value);
        }
      }
      return {type: 'ObjectExpression', properties, start, end, children};
    }

    if (ts.isArrayLiteralExpression(node)) {
      const elements: Array<AstNode | null> = [];
      const children: AstNode[] = [];
      for (const el of node.elements) {
        if (ts.isOmittedExpression(el)) {
          elements.push(null);
        } else if (ts.isSpreadElement(el)) {
          const argument = convert(el.expression, false);
          const sp: SpreadElementNode = {
            type: 'SpreadElement',
            argument,
            start: posOf(el),
            end: endOf(el),
            children: [argument]
          };
          elements.push(sp);
          children.push(sp);
        } else {
          const item = convert(el, false);
          elements.push(item);
          children.push(item);
        }
      }
      return {type: 'ArrayExpression', elements, start, end, children};
    }

    if (ts.isTemplateExpression(node)) {
      const quasis = [node.head.text, ...node.templateSpans.map((s: any) => s.literal.text)];
      const expressions = node.templateSpans.map((s: any) => convert(s.expression, false));
      return {
        type: 'TemplateLiteral',
        quasis,
        expressions,
        start,
        end,
        children: expressions
      };
    }

    if (ts.isBinaryExpression(node)) {
      const left = convert(node.left, false);
      const right = convert(node.right, false);
      const operator = ts.tokenToString(node.operatorToken.kind) ?? '';
      return {
        type: 'BinaryExpression',
        operator,
        left,
        right,
        start,
        end,
        children: [left, right]
      };
    }

    if (ts.isPrefixUnaryExpression(node)) {
      const argument = convert(node.operand, false);
      const operator =
        node.operator === ts.SyntaxKind.MinusToken
          ? '-'
          : node.operator === ts.SyntaxKind.PlusToken
            ? '+'
            : node.operator === ts.SyntaxKind.ExclamationToken
              ? '!'
              : node.operator === ts.SyntaxKind.TildeToken
                ? '~'
                : '';
      return {
        type: 'UnaryExpression',
        operator,
        argument,
        start,
        end,
        children: [argument]
      };
    }

    if (ts.isConditionalExpression(node)) {
      const test = convert(node.condition, false);
      const consequent = convert(node.whenTrue, false);
      const alternate = convert(node.whenFalse, false);
      return {
        type: 'ConditionalExpression',
        test,
        consequent,
        alternate,
        start,
        end,
        children: [test, consequent, alternate]
      };
    }

    if (ts.isPropertyAccessExpression(node)) {
      const object = convert(node.expression, false);
      const property: IdentifierNode = {
        type: 'Identifier',
        name: node.name.text,
        start: posOf(node.name),
        end: endOf(node.name),
        children: []
      };
      return {
        type: 'MemberExpression',
        object,
        property,
        computed: false,
        start,
        end,
        children: [object]
      };
    }

    if (ts.isElementAccessExpression(node)) {
      const object = convert(node.expression, false);
      const property = convert(node.argumentExpression, false);
      return {
        type: 'MemberExpression',
        object,
        property,
        computed: true,
        start,
        end,
        children: [object, property]
      };
    }

    if (ts.isIdentifier(node)) {
      return {type: 'Identifier', name: node.text, start, end, children: []};
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      return {type: 'Literal', literalKind: 'string', value: node.text, start, end, children: []};
    }

    if (ts.isNumericLiteral(node)) {
      return {
        type: 'Literal',
        literalKind: 'number',
        value: Number(node.text),
        start,
        end,
        children: []
      };
    }

    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
      return {
        type: 'Literal',
        literalKind: 'boolean',
        value: node.kind === ts.SyntaxKind.TrueKeyword,
        start,
        end,
        children: []
      };
    }

    if (node.kind === ts.SyntaxKind.NullKeyword) {
      return {type: 'Literal', literalKind: 'null', value: null, start, end, children: []};
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attributes: JsxAttributeItem[] = [];
      const children: AstNode[] = [];
      for (const attr of node.attributes.properties) {
        if (ts.isJsxAttribute(attr)) {
          const name = ts.isIdentifier(attr.name) ? attr.name.text : attr.name.getText(sf);
          let value: AstNode | undefined;
          if (attr.initializer) {
            if (ts.isStringLiteral(attr.initializer)) {
              value = convert(attr.initializer, false);
            } else if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
              value = convert(attr.initializer.expression, false);
            }
          }
          attributes.push({
            name,
            value,
            start: posOf(attr),
            end: endOf(attr)
          });
          if (value) {
            children.push(value);
          }
        } else if (ts.isJsxSpreadAttribute(attr)) {
          children.push(convert(attr.expression, false));
        }
      }
      return {type: 'JSXOpeningElement', attributes, start, end, children};
    }

    const children: AstNode[] = [];
    ts.forEachChild(node, (child: any) => {
      children.push(convert(child, false));
    });
    return {type: 'Other', start, end, children};
  };

  const body = sf.statements.map((stmt: any) => convert(stmt, true));
  return {
    type: 'Program',
    body,
    start: offsetToPos(lineIndex, 0),
    end: offsetToPos(lineIndex, source.length),
    children: body
  };
}

// ---------------------------------------------------------------------------
// Backend 2: @babel/parser converter
// ---------------------------------------------------------------------------

function parseWithBabel(babelParser: any, filePath: string, source: string): ProgramNode {
  const ext = path.extname(filePath).toLowerCase();
  const isJsx = ext === '.tsx' || ext === '.jsx' || ext === '' || ext === '.js';
  const isTs = ext === '.ts' || ext === '.tsx' || ext === '.mts' || ext === '.cts' || ext === '';
  const plugins: string[] = ['importAttributes', 'decorators-legacy'];
  if (isTs) {
    plugins.push('typescript');
  }
  if (isJsx) {
    plugins.push('jsx');
  }

  const fileAst = babelParser.parse(source, {
    sourceType: 'unambiguous',
    plugins,
    errorRecovery: true
  });

  const lineIndex = buildLineIndex(source);
  const posFromBabel = (node: any, which: 'start' | 'end'): AstPosition => {
    if (node?.loc?.[which]) {
      return {
        line: node.loc[which].line,
        col: node.loc[which].column + 1,
        offset: typeof node[which] === 'number' ? node[which] : 0
      };
    }
    return offsetToPos(lineIndex, typeof node?.[which] === 'number' ? node[which] : 0);
  };

  const unwrapBabel = (node: any): any => {
    let cur = node;
    while (
      cur &&
      (cur.type === 'ParenthesizedExpression' ||
        cur.type === 'TSAsExpression' ||
        cur.type === 'TSSatisfiesExpression' ||
        cur.type === 'TSNonNullExpression' ||
        cur.type === 'TSTypeAssertion')
    ) {
      cur = cur.expression;
    }
    return cur;
  };

  const convert = (rawNode: any, isTopLevel: boolean): AstNode => {
    const node = unwrapBabel(rawNode);
    if (!node || typeof node !== 'object') {
      const zero = {line: 1, col: 1, offset: 0};
      return {type: 'Other', start: zero, end: zero, children: []};
    }
    const start = posFromBabel(node, 'start');
    const end = posFromBabel(node, 'end');

    switch (node.type) {
      case 'ImportDeclaration': {
        const attrs = node.attributes ?? node.assertions ?? [];
        const hasMacroAttribute = attrs.some((attr: any) => {
          const key = attr.key?.name ?? attr.key?.value;
          const val = attr.value?.value;
          return key === 'type' && val === 'macro';
        });
        const isTypeOnly = node.importKind === 'type';
        const namedImports: Array<{imported: string; local: string; isTypeOnly: boolean}> = [];
        let defaultImport: string | undefined;
        let namespaceImport: string | undefined;
        for (const spec of node.specifiers ?? []) {
          if (spec.type === 'ImportDefaultSpecifier') {
            defaultImport = spec.local?.name;
          } else if (spec.type === 'ImportNamespaceSpecifier') {
            namespaceImport = spec.local?.name;
          } else if (spec.type === 'ImportSpecifier') {
            namedImports.push({
              imported: spec.imported?.name ?? spec.imported?.value ?? spec.local?.name,
              local: spec.local?.name,
              isTypeOnly: isTypeOnly || spec.importKind === 'type'
            });
          }
        }
        return {
          type: 'ImportDeclaration',
          source: node.source?.value ?? '',
          hasMacroAttribute,
          isTypeOnly,
          defaultImport,
          namespaceImport,
          namedImports,
          start,
          end,
          children: []
        };
      }

      case 'ExportNamedDeclaration': {
        const children: AstNode[] = [];
        if (node.declaration) {
          children.push(convert(node.declaration, isTopLevel));
        }
        return {type: 'Other', start, end, children};
      }

      case 'VariableDeclaration': {
        const isConst = node.kind === 'const';
        const children: AstNode[] = [];
        for (const decl of node.declarations ?? []) {
          if (decl.id?.type === 'Identifier') {
            const init = decl.init ? convert(decl.init, false) : undefined;
            children.push({
              type: 'VariableDeclarator',
              name: decl.id.name,
              isConst,
              isTopLevel,
              init,
              start: posFromBabel(decl, 'start'),
              end: posFromBabel(decl, 'end'),
              children: init ? [init] : []
            });
          } else if (decl.init) {
            children.push(convert(decl.init, false));
          }
        }
        return {type: 'Other', start, end, children};
      }

      case 'CallExpression': {
        const callee = convert(node.callee, false);
        const args = (node.arguments ?? []).map((a: any) => convert(a, false));
        return {type: 'CallExpression', callee, args, start, end, children: [callee, ...args]};
      }

      case 'ObjectExpression': {
        const properties: ObjectMemberItem[] = [];
        const children: AstNode[] = [];
        for (const prop of node.properties ?? []) {
          if (prop.type === 'SpreadElement') {
            const argument = convert(prop.argument, false);
            properties.push({
              kind: 'spread',
              argument,
              start: posFromBabel(prop, 'start'),
              end: posFromBabel(prop, 'end')
            });
            children.push(argument);
          } else if (prop.type === 'ObjectProperty') {
            let keyName: string | undefined;
            let keyComputed = Boolean(prop.computed);
            let keyNode: AstNode | undefined;
            if (!keyComputed) {
              if (prop.key?.type === 'Identifier') {
                keyName = prop.key.name;
              } else if (
                prop.key?.type === 'StringLiteral' ||
                prop.key?.type === 'NumericLiteral'
              ) {
                keyName = String(prop.key.value);
              }
            } else {
              keyNode = convert(prop.key, false);
              children.push(keyNode);
            }
            const value = convert(prop.value, false);
            properties.push({
              kind: 'property',
              keyName,
              keyComputed,
              keyNode,
              value,
              shorthand: Boolean(prop.shorthand),
              start: posFromBabel(prop, 'start'),
              end: posFromBabel(prop, 'end')
            });
            children.push(value);
          }
        }
        return {type: 'ObjectExpression', properties, start, end, children};
      }

      case 'ArrayExpression': {
        const elements: Array<AstNode | null> = [];
        const children: AstNode[] = [];
        for (const el of node.elements ?? []) {
          if (!el) {
            elements.push(null);
          } else if (el.type === 'SpreadElement') {
            const argument = convert(el.argument, false);
            const sp: SpreadElementNode = {
              type: 'SpreadElement',
              argument,
              start: posFromBabel(el, 'start'),
              end: posFromBabel(el, 'end'),
              children: [argument]
            };
            elements.push(sp);
            children.push(sp);
          } else {
            const item = convert(el, false);
            elements.push(item);
            children.push(item);
          }
        }
        return {type: 'ArrayExpression', elements, start, end, children};
      }

      case 'TemplateLiteral': {
        const quasis = (node.quasis ?? []).map((q: any) => q.value?.cooked ?? q.value?.raw ?? '');
        const expressions = (node.expressions ?? []).map((e: any) => convert(e, false));
        if (expressions.length === 0 && quasis.length === 1) {
          return {
            type: 'Literal',
            literalKind: 'string',
            value: quasis[0],
            start,
            end,
            children: []
          };
        }
        return {
          type: 'TemplateLiteral',
          quasis,
          expressions,
          start,
          end,
          children: expressions
        };
      }

      case 'BinaryExpression':
      case 'LogicalExpression': {
        const left = convert(node.left, false);
        const right = convert(node.right, false);
        return {
          type: 'BinaryExpression',
          operator: node.operator,
          left,
          right,
          start,
          end,
          children: [left, right]
        };
      }

      case 'UnaryExpression': {
        const argument = convert(node.argument, false);
        return {
          type: 'UnaryExpression',
          operator: node.operator,
          argument,
          start,
          end,
          children: [argument]
        };
      }

      case 'ConditionalExpression': {
        const test = convert(node.test, false);
        const consequent = convert(node.consequent, false);
        const alternate = convert(node.alternate, false);
        return {
          type: 'ConditionalExpression',
          test,
          consequent,
          alternate,
          start,
          end,
          children: [test, consequent, alternate]
        };
      }

      case 'MemberExpression':
      case 'OptionalMemberExpression': {
        const object = convert(node.object, false);
        const property = convert(node.property, false);
        return {
          type: 'MemberExpression',
          object,
          property,
          computed: Boolean(node.computed),
          start,
          end,
          children: node.computed ? [object, property] : [object]
        };
      }

      case 'Identifier':
        return {type: 'Identifier', name: node.name, start, end, children: []};

      case 'StringLiteral':
        return {
          type: 'Literal',
          literalKind: 'string',
          value: node.value,
          start,
          end,
          children: []
        };

      case 'NumericLiteral':
        return {
          type: 'Literal',
          literalKind: 'number',
          value: node.value,
          start,
          end,
          children: []
        };

      case 'BooleanLiteral':
        return {
          type: 'Literal',
          literalKind: 'boolean',
          value: node.value,
          start,
          end,
          children: []
        };

      case 'NullLiteral':
        return {type: 'Literal', literalKind: 'null', value: null, start, end, children: []};

      case 'JSXOpeningElement': {
        const attributes: JsxAttributeItem[] = [];
        const children: AstNode[] = [];
        for (const attr of node.attributes ?? []) {
          if (attr.type === 'JSXAttribute') {
            const name =
              attr.name?.type === 'JSXIdentifier'
                ? attr.name.name
                : attr.name?.type === 'JSXNamespacedName'
                  ? `${attr.name.namespace?.name}:${attr.name.name?.name}`
                  : '';
            let value: AstNode | undefined;
            if (attr.value) {
              if (attr.value.type === 'StringLiteral') {
                value = convert(attr.value, false);
              } else if (
                attr.value.type === 'JSXExpressionContainer' &&
                attr.value.expression &&
                attr.value.expression.type !== 'JSXEmptyExpression'
              ) {
                value = convert(attr.value.expression, false);
              }
            }
            attributes.push({
              name,
              value,
              start: posFromBabel(attr, 'start'),
              end: posFromBabel(attr, 'end')
            });
            if (value) {
              children.push(value);
            }
          } else if (attr.type === 'JSXSpreadAttribute' && attr.argument) {
            children.push(convert(attr.argument, false));
          }
        }
        return {type: 'JSXOpeningElement', attributes, start, end, children};
      }

      default: {
        const children: AstNode[] = [];
        for (const [key, val] of Object.entries(node)) {
          if (
            key === 'loc' ||
            key === 'start' ||
            key === 'end' ||
            key === 'type' ||
            key === 'extra' ||
            key === 'leadingComments' ||
            key === 'trailingComments' ||
            key === 'innerComments'
          ) {
            continue;
          }
          if (Array.isArray(val)) {
            for (const item of val) {
              if (item && typeof item === 'object' && typeof (item as any).type === 'string') {
                children.push(convert(item, false));
              }
            }
          } else if (val && typeof val === 'object' && typeof (val as any).type === 'string') {
            children.push(convert(val, false));
          }
        }
        return {type: 'Other', start, end, children};
      }
    }
  };

  const body = (fileAst.program?.body ?? []).map((stmt: any) => convert(stmt, true));
  return {
    type: 'Program',
    body,
    start: offsetToPos(lineIndex, 0),
    end: offsetToPos(lineIndex, source.length),
    children: body
  };
}

// ---------------------------------------------------------------------------
// Backend 3: @swc/core converter
// ---------------------------------------------------------------------------

function parseWithSwc(swc: any, filePath: string, source: string): ProgramNode {
  const ext = path.extname(filePath).toLowerCase();
  const isTs = ext === '.ts' || ext === '.tsx' || ext === '.mts' || ext === '.cts' || ext === '';
  const isJsx = ext === '.tsx' || ext === '.jsx' || ext === '' || ext === '.js';
  const mod = swc.parseSync(source, {
    syntax: isTs ? 'typescript' : 'ecmascript',
    tsx: isTs && isJsx,
    jsx: !isTs && isJsx
  });

  const lineIndex = buildLineIndex(source);
  const baseOffset = typeof mod.span?.start === 'number' ? mod.span.start : 0;
  const posFromSwc = (span: any, which: 'start' | 'end'): AstPosition => {
    const raw = typeof span?.[which] === 'number' ? span[which] - baseOffset : 0;
    return offsetToPos(lineIndex, raw);
  };

  const unwrapSwc = (node: any): any => {
    let cur = node;
    while (
      cur &&
      (cur.type === 'ParenthesisExpression' ||
        cur.type === 'TsAsExpression' ||
        cur.type === 'TsSatisfiesExpression' ||
        cur.type === 'TsNonNullExpression' ||
        cur.type === 'TsTypeAssertion')
    ) {
      cur = cur.expression;
    }
    return cur;
  };

  const convert = (rawNode: any, isTopLevel: boolean): AstNode => {
    const node = unwrapSwc(rawNode);
    if (!node || typeof node !== 'object') {
      const zero = {line: 1, col: 1, offset: 0};
      return {type: 'Other', start: zero, end: zero, children: []};
    }
    const start = posFromSwc(node.span, 'start');
    const end = posFromSwc(node.span, 'end');

    switch (node.type) {
      case 'ImportDeclaration': {
        const props = node.with?.properties ?? node.asserts?.properties ?? [];
        const hasMacroAttribute = props.some((p: any) => {
          const key = p.key?.value ?? p.key?.name;
          const val = p.value?.value;
          return key === 'type' && val === 'macro';
        });
        const isTypeOnly = Boolean(node.typeOnly);
        const namedImports: Array<{imported: string; local: string; isTypeOnly: boolean}> = [];
        let defaultImport: string | undefined;
        let namespaceImport: string | undefined;
        for (const spec of node.specifiers ?? []) {
          if (spec.type === 'ImportDefaultSpecifier') {
            defaultImport = spec.local?.value;
          } else if (spec.type === 'ImportNamespaceSpecifier') {
            namespaceImport = spec.local?.value;
          } else if (spec.type === 'ImportSpecifier') {
            namedImports.push({
              imported: spec.imported?.value ?? spec.local?.value,
              local: spec.local?.value,
              isTypeOnly: isTypeOnly || Boolean(spec.isTypeOnly)
            });
          }
        }
        return {
          type: 'ImportDeclaration',
          source: node.source?.value ?? '',
          hasMacroAttribute,
          isTypeOnly,
          defaultImport,
          namespaceImport,
          namedImports,
          start,
          end,
          children: []
        };
      }

      case 'ExportDeclaration': {
        const children = node.declaration ? [convert(node.declaration, isTopLevel)] : [];
        return {type: 'Other', start, end, children};
      }

      case 'VariableDeclaration': {
        const isConst = node.kind === 'const';
        const children: AstNode[] = [];
        for (const decl of node.declarations ?? []) {
          if (decl.id?.type === 'Identifier') {
            const init = decl.init ? convert(decl.init, false) : undefined;
            children.push({
              type: 'VariableDeclarator',
              name: decl.id.value,
              isConst,
              isTopLevel,
              init,
              start: posFromSwc(decl.span, 'start'),
              end: posFromSwc(decl.span, 'end'),
              children: init ? [init] : []
            });
          } else if (decl.init) {
            children.push(convert(decl.init, false));
          }
        }
        return {type: 'Other', start, end, children};
      }

      case 'CallExpression': {
        const callee = convert(node.callee, false);
        const args = (node.arguments ?? []).map((a: any) => convert(a.expression ?? a, false));
        return {type: 'CallExpression', callee, args, start, end, children: [callee, ...args]};
      }

      case 'ObjectExpression': {
        const properties: ObjectMemberItem[] = [];
        const children: AstNode[] = [];
        for (const prop of node.properties ?? []) {
          if (prop.type === 'SpreadElement') {
            const argument = convert(prop.arguments ?? prop.argument, false);
            properties.push({
              kind: 'spread',
              argument,
              start: posFromSwc(prop.span, 'start'),
              end: posFromSwc(prop.span, 'end')
            });
            children.push(argument);
          } else if (prop.type === 'KeyValueProperty') {
            let keyName: string | undefined;
            let keyComputed = false;
            let keyNode: AstNode | undefined;
            if (prop.key?.type === 'Computed') {
              keyComputed = true;
              keyNode = convert(prop.key.expression, false);
              children.push(keyNode);
            } else if (
              prop.key?.type === 'Identifier' ||
              prop.key?.type === 'StringLiteral' ||
              prop.key?.type === 'NumericLiteral'
            ) {
              keyName = String(prop.key.value);
            }
            const value = convert(prop.value, false);
            properties.push({
              kind: 'property',
              keyName,
              keyComputed,
              keyNode,
              value,
              shorthand: false,
              start: posFromSwc(prop.key?.span ?? node.span, 'start'),
              end: posFromSwc(prop.value?.span ?? node.span, 'end')
            });
            children.push(value);
          } else if (prop.type === 'Identifier') {
            const value: IdentifierNode = {
              type: 'Identifier',
              name: prop.value,
              start: posFromSwc(prop.span, 'start'),
              end: posFromSwc(prop.span, 'end'),
              children: []
            };
            properties.push({
              kind: 'property',
              keyName: prop.value,
              keyComputed: false,
              value,
              shorthand: true,
              start: value.start,
              end: value.end
            });
            children.push(value);
          }
        }
        return {type: 'ObjectExpression', properties, start, end, children};
      }

      case 'ArrayExpression': {
        const elements: Array<AstNode | null> = [];
        const children: AstNode[] = [];
        for (const el of node.elements ?? []) {
          if (!el) {
            elements.push(null);
          } else if (el.spread) {
            const argument = convert(el.expression, false);
            const sp: SpreadElementNode = {
              type: 'SpreadElement',
              argument,
              start: argument.start,
              end: argument.end,
              children: [argument]
            };
            elements.push(sp);
            children.push(sp);
          } else {
            const item = convert(el.expression ?? el, false);
            elements.push(item);
            children.push(item);
          }
        }
        return {type: 'ArrayExpression', elements, start, end, children};
      }

      case 'TemplateLiteral': {
        const quasis = (node.quasis ?? []).map((q: any) => q.cooked ?? q.raw ?? '');
        const expressions = (node.expressions ?? []).map((e: any) => convert(e, false));
        if (expressions.length === 0 && quasis.length === 1) {
          return {
            type: 'Literal',
            literalKind: 'string',
            value: quasis[0],
            start,
            end,
            children: []
          };
        }
        return {type: 'TemplateLiteral', quasis, expressions, start, end, children: expressions};
      }

      case 'BinaryExpression': {
        const left = convert(node.left, false);
        const right = convert(node.right, false);
        return {
          type: 'BinaryExpression',
          operator: node.operator,
          left,
          right,
          start,
          end,
          children: [left, right]
        };
      }

      case 'UnaryExpression': {
        const argument = convert(node.argument, false);
        return {
          type: 'UnaryExpression',
          operator: node.operator,
          argument,
          start,
          end,
          children: [argument]
        };
      }

      case 'ConditionalExpression': {
        const test = convert(node.test, false);
        const consequent = convert(node.consequent, false);
        const alternate = convert(node.alternate, false);
        return {
          type: 'ConditionalExpression',
          test,
          consequent,
          alternate,
          start,
          end,
          children: [test, consequent, alternate]
        };
      }

      case 'MemberExpression': {
        const object = convert(node.object, false);
        const computed = node.property?.type === 'Computed';
        const property = convert(computed ? node.property.expression : node.property, false);
        return {
          type: 'MemberExpression',
          object,
          property,
          computed,
          start,
          end,
          children: computed ? [object, property] : [object]
        };
      }

      case 'Identifier':
        return {type: 'Identifier', name: node.value, start, end, children: []};

      case 'StringLiteral':
        return {
          type: 'Literal',
          literalKind: 'string',
          value: node.value,
          start,
          end,
          children: []
        };

      case 'NumericLiteral':
        return {
          type: 'Literal',
          literalKind: 'number',
          value: node.value,
          start,
          end,
          children: []
        };

      case 'BooleanLiteral':
        return {
          type: 'Literal',
          literalKind: 'boolean',
          value: node.value,
          start,
          end,
          children: []
        };

      case 'NullLiteral':
        return {type: 'Literal', literalKind: 'null', value: null, start, end, children: []};

      case 'JSXOpeningElement': {
        const attributes: JsxAttributeItem[] = [];
        const children: AstNode[] = [];
        for (const attr of node.attributes ?? []) {
          if (attr.type === 'JSXAttribute') {
            const name = attr.name?.value ?? '';
            let value: AstNode | undefined;
            if (attr.value) {
              if (attr.value.type === 'StringLiteral') {
                value = convert(attr.value, false);
              } else if (attr.value.type === 'JSXExpressionContainer' && attr.value.expression) {
                value = convert(attr.value.expression, false);
              }
            }
            attributes.push({
              name,
              value,
              start: posFromSwc(attr.span, 'start'),
              end: posFromSwc(attr.span, 'end')
            });
            if (value) {
              children.push(value);
            }
          } else if (attr.type === 'SpreadElement' && attr.expression) {
            children.push(convert(attr.expression, false));
          }
        }
        return {type: 'JSXOpeningElement', attributes, start, end, children};
      }

      default: {
        const children: AstNode[] = [];
        for (const [key, val] of Object.entries(node)) {
          if (key === 'span' || key === 'type') {
            continue;
          }
          if (Array.isArray(val)) {
            for (const item of val) {
              if (item && typeof item === 'object' && typeof (item as any).type === 'string') {
                children.push(convert(item, false));
              }
            }
          } else if (val && typeof val === 'object' && typeof (val as any).type === 'string') {
            children.push(convert(val, false));
          }
        }
        return {type: 'Other', start, end, children};
      }
    }
  };

  const body = (mod.body ?? []).map((stmt: any) => convert(stmt, true));
  return {
    type: 'Program',
    body,
    start: offsetToPos(lineIndex, 0),
    end: offsetToPos(lineIndex, source.length),
    children: body
  };
}
