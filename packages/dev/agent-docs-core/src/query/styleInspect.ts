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
  DocWarning,
  EXIT_CODES,
  StyleInspectDroppedItem,
  StyleInspectLayer,
  StyleInspectResult
} from '../types.js';
import {createRequire} from 'node:module';
import {
  formatStateConditionHint,
  isValidBareConditionKey,
  PROPERTY_ALIAS_SUGGESTIONS
} from '../styleHints.js';
import {formatWarningsBanner} from '../format.js';
import fs from 'node:fs';
import {
  getStaticPropertyName,
  offsetToLineCol,
  parseSource,
  unwrapExpression,
  walkAst
} from '../check/astParser.js';
import type {Node, Program} from 'oxc-parser';
import path from 'node:path';
import vm from 'node:vm';

export interface InspectStyleOptions extends CommonQueryOptions {
  target: string;
  props?: string | Record<string, unknown>;
  overrides?: string;
  full?: boolean;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  if (
    err &&
    typeof err === 'object' &&
    'message' in err &&
    typeof (err as {message: unknown}).message === 'string'
  ) {
    return (err as {message: string}).message;
  }
  return String(err).replace(/^Error:\s*/, '');
}

function runWithProductionNodeEnv<T>(fn: () => T): T {
  const hadNodeEnv = Object.prototype.hasOwnProperty.call(process.env, 'NODE_ENV');
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    return fn();
  } finally {
    if (hadNodeEnv) {
      process.env.NODE_ENV = prevNodeEnv;
    } else {
      delete process.env.NODE_ENV;
    }
  }
}

function stripDevMacroMetadataFromCss(cssText: string): string {
  return cssText
    .replace(/\.-macro-static-[^\s{]+\s*\{[^}]*\}\s*/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripDevMacroClassName(className: string): string {
  return className
    .split(/\s+/)
    .filter(tok => tok && !tok.startsWith('-macro-static-'))
    .join(' ');
}

interface LoadedS2StylePackage {
  version: string;
  resolvedPath: string;
  style: (
    this: any,
    styleObj: Record<string, unknown>,
    allowedOverrides?: readonly string[]
  ) => any;
  iconStyle?: (this: any, styleObj: Record<string, unknown>) => any;
  mergeStyles?: (...styles: Array<string | null | undefined>) => string;
  helpers: Record<string, (...args: any[]) => any>;
}

const ARRAY_SHORTHANDS: Record<string, string[]> = {
  padding: ['paddingTop', 'paddingBottom', 'paddingStart', 'paddingEnd'],
  paddingX: ['paddingStart', 'paddingEnd'],
  paddingY: ['paddingTop', 'paddingBottom'],
  margin: ['marginTop', 'marginBottom', 'marginStart', 'marginEnd'],
  marginX: ['marginStart', 'marginEnd'],
  marginY: ['marginTop', 'marginBottom'],
  scrollPadding: [
    'scrollPaddingTop',
    'scrollPaddingBottom',
    'scrollPaddingStart',
    'scrollPaddingEnd'
  ],
  scrollPaddingX: ['scrollPaddingStart', 'scrollPaddingEnd'],
  scrollPaddingY: ['scrollPaddingTop', 'scrollPaddingBottom'],
  scrollMargin: ['scrollMarginTop', 'scrollMarginBottom', 'scrollMarginStart', 'scrollMarginEnd'],
  scrollMarginX: ['scrollMarginStart', 'scrollMarginEnd'],
  scrollMarginY: ['scrollMarginTop', 'scrollMarginBottom'],
  borderWidth: ['borderTopWidth', 'borderBottomWidth', 'borderStartWidth', 'borderEndWidth'],
  borderXWidth: ['borderStartWidth', 'borderEndWidth'],
  borderYWidth: ['borderTopWidth', 'borderBottomWidth'],
  borderRadius: [
    'borderTopStartRadius',
    'borderTopEndRadius',
    'borderBottomStartRadius',
    'borderBottomEndRadius'
  ],
  borderTopRadius: ['borderTopStartRadius', 'borderTopEndRadius'],
  borderBottomRadius: ['borderBottomStartRadius', 'borderBottomEndRadius'],
  borderStartRadius: ['borderTopStartRadius', 'borderBottomStartRadius'],
  borderEndRadius: ['borderTopEndRadius', 'borderBottomEndRadius'],
  translate: ['translateX', 'translateY'],
  scale: ['scaleX', 'scaleY'],
  inset: ['top', 'bottom', 'insetStart', 'insetEnd'],
  insetX: ['insetStart', 'insetEnd'],
  insetY: ['top', 'bottom'],
  placeItems: ['alignItems', 'justifyItems'],
  placeContent: ['alignContent', 'justifyContent'],
  placeSelf: ['alignSelf', 'justifySelf'],
  gap: ['rowGap', 'columnGap'],
  size: ['width', 'height'],
  minSize: ['minWidth', 'minHeight'],
  maxSize: ['maxWidth', 'maxHeight'],
  overflow: ['overflowX', 'overflowY'],
  overscrollBehavior: ['overscrollBehaviorX', 'overscrollBehaviorY'],
  gridArea: ['gridColumnStart', 'gridColumnEnd', 'gridRowStart', 'gridRowEnd']
};

function computeExpandedShorthands(
  inputStyle: Record<string, unknown>
): Record<string, Record<string, unknown>> {
  const expanded: Record<string, Record<string, unknown>> = {};
  for (const [key, value] of Object.entries(inputStyle)) {
    if (key in ARRAY_SHORTHANDS) {
      const targetProps = ARRAY_SHORTHANDS[key];
      const out: Record<string, unknown> = {};
      for (const prop of targetProps) {
        out[prop] = value;
      }
      expanded[key] = out;
    } else if (key === 'font' && typeof value === 'string') {
      const type = value.split('-')[0];
      expanded[key] = {
        fontFamily: type === 'code' ? 'code' : 'sans',
        fontSize: value,
        fontWeight: type === 'heading' || type === 'title' || type === 'detail' ? type : 'normal',
        lineHeight: type,
        color: type === 'ui' ? 'body' : type
      };
    } else if (key === 'truncate' && typeof value === 'boolean') {
      expanded[key] = {
        overflowX: value ? 'hidden' : 'visible',
        overflowY: value ? 'hidden' : 'visible',
        textOverflow: value ? 'ellipsis' : 'clip',
        whiteSpace: value ? 'nowrap' : 'normal'
      };
    } else if (key === 'transition' && typeof value === 'string') {
      expanded[key] = {
        transition: value,
        transitionDuration: 150,
        transitionTimingFunction: 'default'
      };
    } else if (key === 'animation' && typeof value === 'string') {
      expanded[key] = {
        animation: value,
        animationDuration: 150,
        animationTimingFunction: 'default'
      };
    }
  }
  return expanded;
}

function resolveFromDirs(pkgName: string, startDirs: string[]): any | null {
  for (const start of startDirs) {
    let dir = path.resolve(start);
    while (true) {
      try {
        const anchor = path.join(dir, 'package.json');
        const req = createRequire(fs.existsSync(anchor) ? anchor : path.join(dir, '_anchor.js'));
        return req(pkgName);
      } catch {
        const parent = path.dirname(dir);
        if (parent === dir) {
          break;
        }
        dir = parent;
      }
    }
  }
  return null;
}

/**
 * Transpiles an unbuilt monorepo TypeScript source file to CommonJS for `vm` evaluation.
 * Only used when inspecting `@react-spectrum/s2/style/index.ts` directly in a source checkout
 * (published `@react-spectrum/s2` ships compiled `style/dist/main.cjs`).
 */
function transpileMonorepoTypeScript(source: string, filePath: string, cwd: string): string {
  const dirs = [cwd, process.cwd()];
  const esbuild = resolveFromDirs('esbuild', dirs);
  if (esbuild && typeof esbuild.transformSync === 'function') {
    return esbuild.transformSync(source, {
      loader: filePath.endsWith('.tsx') ? 'tsx' : 'ts',
      format: 'cjs',
      target: 'node22',
      sourcefile: filePath
    }).code;
  }

  const swc = resolveFromDirs('@swc/core', dirs);
  if (swc && typeof swc.transformSync === 'function') {
    return swc.transformSync(source, {
      filename: filePath,
      jsc: {
        parser: {syntax: 'typescript', tsx: filePath.endsWith('.tsx')},
        target: 'es2022'
      },
      module: {type: 'commonjs'}
    }).code;
  }

  const ts = resolveFromDirs('typescript', dirs);
  if (ts && typeof ts.transpileModule === 'function') {
    return ts.transpileModule(source, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true
      }
    }).outputText;
  }

  throw new AgentDocsError(
    'ERR_INTERNAL',
    `Cannot transpile unbuilt S2 style source '${filePath}': no workspace transpiler (esbuild, @swc/core, or TypeScript transpileModule) was found. Build '@react-spectrum/s2' first so 'style/dist/main.cjs' exists.`,
    EXIT_CODES.INTERNAL_ERROR
  );
}

function loadTsStyleModuleFromSource(s2Root: string, cwd: string): Record<string, any> {
  const entryPath = path.join(s2Root, 'style', 'index.ts');
  const cache = new Map<string, {exports: any}>();
  const cleanEnv: NodeJS.ProcessEnv = {...process.env, NODE_ENV: 'production'};
  delete cleanEnv.DOCS_ENV;
  const sandboxProcess = {...process, env: cleanEnv};

  function resolveRelative(fromDir: string, specifier: string): string | null {
    const base = path.resolve(fromDir, specifier);
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.json`]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
    return null;
  }

  function loadFile(filePath: string): any {
    const existing = cache.get(filePath);
    if (existing) {
      return existing.exports;
    }
    if (filePath.endsWith('.json')) {
      const json = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      cache.set(filePath, {exports: json});
      return json;
    }

    const modObj = {exports: {} as any};
    cache.set(filePath, modObj);
    const raw = fs.readFileSync(filePath, 'utf8');
    const transpiledCode = transpileMonorepoTypeScript(raw, filePath, cwd);

    const fileDir = path.dirname(filePath);
    const nodeRequire = createRequire(filePath);
    const customRequire = (specifier: string) => {
      if (specifier.startsWith('.')) {
        const resolved = resolveRelative(fileDir, specifier);
        if (resolved) {
          return loadFile(resolved);
        }
      }
      return nodeRequire(specifier);
    };

    vm.runInNewContext(transpiledCode, {
      exports: modObj.exports,
      module: modObj,
      require: customRequire,
      __filename: filePath,
      __dirname: fileDir,
      process: sandboxProcess,
      console,
      Buffer,
      URL
    });

    return modObj.exports;
  }

  return loadFile(entryPath);
}

function loadInstalledS2Style(cwd: string): LoadedS2StylePackage {
  const resolvedCwd = path.resolve(cwd);
  let s2Root: string | null = null;

  // Walk upward looking for node_modules/@react-spectrum/s2 or monorepo packages/@react-spectrum/s2
  let dir = resolvedCwd;
  while (true) {
    try {
      const anchor = path.join(dir, 'package.json');
      const req = createRequire(fs.existsSync(anchor) ? anchor : path.join(dir, '_anchor.js'));
      const pkgJsonPath = req.resolve('@react-spectrum/s2/package.json');
      s2Root = path.dirname(pkgJsonPath);
      break;
    } catch {
      // Check monorepo layout
      const monorepoPkg = path.join(dir, 'packages/@react-spectrum/s2/package.json');
      if (fs.existsSync(monorepoPkg)) {
        s2Root = path.dirname(monorepoPkg);
        break;
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }

  if (!s2Root) {
    throw new AgentDocsError(
      'ERR_NOT_FOUND',
      `Could not locate '@react-spectrum/s2' from '${resolvedCwd}'. Install '@react-spectrum/s2' in your workspace or pass --cwd pointing to a project with '@react-spectrum/s2'.`,
      EXIT_CODES.NOT_FOUND
    );
  }

  const pkgJson = JSON.parse(fs.readFileSync(path.join(s2Root, 'package.json'), 'utf8'));
  const version = String(pkgJson.version || '0.0.0');

  // Prefer compiled style/dist/main.cjs, fall back to transpiling style/index.ts in monorepo checkouts
  const distCjs = path.join(s2Root, 'style', 'dist', 'main.cjs');
  let styleMod: Record<string, any> | null = null;
  let resolvedPath = distCjs;
  if (fs.existsSync(distCjs)) {
    const req = createRequire(path.join(s2Root, 'package.json'));
    styleMod = req(distCjs);
  } else if (fs.existsSync(path.join(s2Root, 'style', 'index.ts'))) {
    resolvedPath = path.join(s2Root, 'style', 'index.ts');
    styleMod = loadTsStyleModuleFromSource(s2Root, resolvedCwd);
  }

  if (!styleMod || typeof styleMod.style !== 'function') {
    throw new AgentDocsError(
      'ERR_INTERNAL',
      `Found '@react-spectrum/s2' at '${s2Root}', but could not load its 'style' macro export.`,
      EXIT_CODES.INTERNAL_ERROR
    );
  }

  // Also try loading mergeStyles from runtime
  let mergeStyles: ((...styles: Array<string | null | undefined>) => string) | undefined;
  const runtimeCjs = path.join(s2Root, 'dist', 'main.cjs');
  if (typeof styleMod.mergeStyles === 'function') {
    mergeStyles = styleMod.mergeStyles;
  } else if (fs.existsSync(runtimeCjs)) {
    try {
      const req = createRequire(path.join(s2Root, 'package.json'));
      const mainMod = req(runtimeCjs);
      if (typeof mainMod.mergeStyles === 'function') {
        mergeStyles = mainMod.mergeStyles;
      }
    } catch {
      // Fallback below
    }
  }

  const helperNames = [
    'baseColor',
    'size',
    'space',
    'color',
    'lightDark',
    'colorMix',
    'fontRelative',
    'edgeToText',
    'centerPadding',
    'focusRing',
    'linearGradient',
    'setColorScheme'
  ];
  const helpers: Record<string, (...args: any[]) => any> = {};
  for (const name of helperNames) {
    if (typeof styleMod[name] === 'function') {
      helpers[name] = styleMod[name];
    }
  }

  return {
    version,
    resolvedPath,
    style: styleMod.style,
    iconStyle: typeof styleMod.iconStyle === 'function' ? styleMod.iconStyle : undefined,
    mergeStyles,
    helpers
  };
}

function evaluateStaticAst(
  rawNode: Node,
  scope: Map<string, unknown>,
  helpers: Record<string, (...args: any[]) => any>,
  macroCtx: {addAsset(asset: {type: string; content: string}): void}
): unknown {
  const node = unwrapExpression(rawNode);
  if (node.type === 'Literal') {
    return node.value;
  }
  if (node.type === 'Identifier') {
    if (node.name === 'undefined') {
      return undefined;
    }
    if (scope.has(node.name)) {
      return scope.get(node.name);
    }
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `Cannot statically evaluate identifier '${node.name}' inside style expression.`,
      EXIT_CODES.INVALID_ARGS
    );
  }
  if (node.type === 'UnaryExpression') {
    const val = evaluateStaticAst(node.argument, scope, helpers, macroCtx);
    if (node.operator === '-') return -(val as number);
    if (node.operator === '+') return +(val as number);
    if (node.operator === '!') return !val;
  }
  if (node.type === 'BinaryExpression') {
    const left = evaluateStaticAst(node.left, scope, helpers, macroCtx) as any;
    const right = evaluateStaticAst(node.right, scope, helpers, macroCtx) as any;
    if (node.operator === '+') return left + right;
    if (node.operator === '-') return left - right;
    if (node.operator === '*') return left * right;
    if (node.operator === '/') return left / right;
  }
  if (node.type === 'TemplateLiteral') {
    let out = node.quasis[0]?.value.cooked ?? node.quasis[0]?.value.raw ?? '';
    for (let i = 0; i < node.expressions.length; i++) {
      out += String(evaluateStaticAst(node.expressions[i], scope, helpers, macroCtx));
      out += node.quasis[i + 1]?.value.cooked ?? node.quasis[i + 1]?.value.raw ?? '';
    }
    return out;
  }
  if (node.type === 'ArrayExpression') {
    const arr: unknown[] = [];
    for (const el of node.elements) {
      if (!el) continue;
      if (el.type === 'SpreadElement') {
        const spreadVal = evaluateStaticAst(el.argument, scope, helpers, macroCtx);
        if (Array.isArray(spreadVal)) {
          arr.push(...spreadVal);
        }
      } else {
        arr.push(evaluateStaticAst(el, scope, helpers, macroCtx));
      }
    }
    return arr;
  }
  if (node.type === 'ObjectExpression') {
    const obj: Record<string, unknown> = {};
    for (const prop of node.properties) {
      if (prop.type === 'SpreadElement') {
        const spreadVal = evaluateStaticAst(prop.argument, scope, helpers, macroCtx);
        if (spreadVal && typeof spreadVal === 'object') {
          Object.assign(obj, spreadVal);
        }
      } else if (prop.shorthand) {
        const name = prop.key.type === 'Identifier' ? prop.key.name : '';
        if (!scope.has(name)) {
          throw new AgentDocsError(
            'ERR_INVALID_ARGS',
            `Cannot statically evaluate shorthand property '${name}' in style expression.`,
            EXIT_CODES.INVALID_ARGS
          );
        }
        obj[name] = scope.get(name);
      } else {
        let key: string;
        const staticKey = getStaticPropertyName(prop.key, prop.computed);
        if (staticKey !== undefined) {
          key = staticKey;
        } else if (prop.computed) {
          key = String(evaluateStaticAst(prop.key, scope, helpers, macroCtx));
        } else {
          throw new AgentDocsError(
            'ERR_INVALID_ARGS',
            'Unsupported property name in style expression.',
            EXIT_CODES.INVALID_ARGS
          );
        }
        obj[key] = evaluateStaticAst(prop.value, scope, helpers, macroCtx);
      }
    }
    return obj;
  }
  if (node.type === 'CallExpression') {
    const callee = unwrapExpression(node.callee);
    const calleeName = callee.type === 'Identifier' ? callee.name : null;
    if (calleeName && helpers[calleeName]) {
      const args: unknown[] = [];
      for (const a of node.arguments) {
        if (a.type === 'SpreadElement') {
          const spreadVal = evaluateStaticAst(a.argument, scope, helpers, macroCtx);
          if (!Array.isArray(spreadVal)) {
            throw new AgentDocsError(
              'ERR_INVALID_ARGS',
              `Spread argument to '${calleeName}()' did not evaluate to an array.`,
              EXIT_CODES.INVALID_ARGS
            );
          }
          args.push(...spreadVal);
        } else {
          args.push(evaluateStaticAst(a, scope, helpers, macroCtx));
        }
      }
      return helpers[calleeName].apply(macroCtx, args);
    }
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `Unsupported function call '${calleeName || 'expression'}' in style expression. Only allow-listed S2 style helpers (${Object.keys(helpers).join(', ')}) can be evaluated.`,
      EXIT_CODES.INVALID_ARGS
    );
  }
  throw new AgentDocsError(
    'ERR_INVALID_ARGS',
    `Cannot statically evaluate AST node (${node.type}) in style expression.`,
    EXIT_CODES.INVALID_ARGS
  );
}

function collectTopLevelStaticScope(
  program: Program,
  helpers: Record<string, (...args: any[]) => any>,
  macroCtx: {addAsset(asset: {type: string; content: string}): void}
): Map<string, unknown> {
  const scope = new Map<string, unknown>();
  for (const stmt of program.body) {
    const varDecl =
      stmt.type === 'VariableDeclaration'
        ? stmt
        : stmt.type === 'ExportNamedDeclaration' && stmt.declaration?.type === 'VariableDeclaration'
          ? stmt.declaration
          : null;
    if (!varDecl) {
      continue;
    }
    for (const decl of varDecl.declarations) {
      if (decl.id.type === 'Identifier' && decl.init) {
        try {
          const val = evaluateStaticAst(decl.init, scope, helpers, macroCtx);
          scope.set(decl.id.name, val);
        } catch {
          // Skip non-static bindings
        }
      }
    }
  }
  return scope;
}

function parseInlineStyleExpression(exprText: string): {
  macroName: 'style' | 'iconStyle';
  argNode: Node;
  allowedOverridesNode?: Node;
} {
  const {program, errors} = parseSource('__inline__.tsx', `const __expr = (${exprText});`);
  if (errors.length > 0) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `Could not parse style expression '${exprText}': ${errors[0].message}`,
      EXIT_CODES.INVALID_ARGS
    );
  }
  let initNode: Node | undefined;
  const firstStmt = program.body[0];
  if (firstStmt?.type === 'VariableDeclaration') {
    const decl = firstStmt.declarations.find(
      d => d.id.type === 'Identifier' && d.id.name === '__expr' && d.init
    );
    if (decl?.init) {
      initNode = unwrapExpression(decl.init);
    }
  }
  if (!initNode) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `Could not parse style expression: '${exprText}'.`,
      EXIT_CODES.INVALID_ARGS
    );
  }
  if (initNode.type === 'CallExpression' && initNode.arguments.length >= 1) {
    const callee = unwrapExpression(initNode.callee);
    if (callee.type === 'Identifier' && (callee.name === 'style' || callee.name === 'iconStyle')) {
      const firstArg = initNode.arguments[0];
      const secondArg = initNode.arguments[1];
      return {
        macroName: callee.name,
        argNode: firstArg.type === 'SpreadElement' ? firstArg.argument : firstArg,
        ...(secondArg && secondArg.type !== 'SpreadElement'
          ? {allowedOverridesNode: secondArg}
          : {})
      };
    }
  }
  return {macroName: 'style', argNode: initNode};
}

function collectStyleMacroAliases(program: Program): {
  localToMacro: Map<string, 'style' | 'iconStyle'>;
  namespaceLocals: Set<string>;
} {
  const localToMacro = new Map<string, 'style' | 'iconStyle'>([
    ['style', 'style'],
    ['iconStyle', 'iconStyle']
  ]);
  const namespaceLocals = new Set<string>();
  for (const stmt of program.body) {
    if (stmt.type !== 'ImportDeclaration' || stmt.source.value !== '@react-spectrum/s2/style') {
      continue;
    }
    for (const spec of stmt.specifiers) {
      if (spec.type === 'ImportNamespaceSpecifier') {
        namespaceLocals.add(spec.local.name);
      } else if (spec.type === 'ImportSpecifier') {
        const imported =
          spec.imported.type === 'Identifier' ? spec.imported.name : String(spec.imported.value);
        if (imported === 'style' || imported === 'iconStyle') {
          localToMacro.set(spec.local.name, imported);
        }
      }
    }
  }
  return {localToMacro, namespaceLocals};
}

function findMacroCallAtLine(
  program: Program,
  lineStarts: number[],
  targetLine: number
): {
  macroName: 'style' | 'iconStyle';
  argNode: Node;
  allowedOverridesNode?: Node;
  callLine: number;
} | null {
  const {localToMacro, namespaceLocals} = collectStyleMacroAliases(program);
  const matches: Array<{
    macroName: 'style' | 'iconStyle';
    argNode: Node;
    allowedOverridesNode?: Node;
    startLine: number;
    endLine: number;
  }> = [];

  walkAst(program, node => {
    if (node.type === 'CallExpression' && node.arguments.length >= 1) {
      const callee = unwrapExpression(node.callee);
      let resolvedMacro: 'style' | 'iconStyle' | null = null;
      if (callee.type === 'Identifier' && localToMacro.has(callee.name)) {
        resolvedMacro = localToMacro.get(callee.name)!;
      } else if (callee.type === 'MemberExpression' && !callee.computed) {
        const obj = unwrapExpression(callee.object);
        const prop = getStaticPropertyName(callee.property, false);
        if (
          obj.type === 'Identifier' &&
          namespaceLocals.has(obj.name) &&
          (prop === 'style' || prop === 'iconStyle')
        ) {
          resolvedMacro = prop;
        }
      }
      if (resolvedMacro) {
        const firstArg = node.arguments[0];
        const secondArg = node.arguments[1];
        matches.push({
          macroName: resolvedMacro,
          argNode: firstArg.type === 'SpreadElement' ? firstArg.argument : firstArg,
          ...(secondArg && secondArg.type !== 'SpreadElement'
            ? {allowedOverridesNode: secondArg}
            : {}),
          startLine: offsetToLineCol(lineStarts, node.start).line,
          endLine: offsetToLineCol(lineStarts, node.end).line
        });
      }
    }
  });

  // Prefer call whose span contains targetLine (innermost / smallest span)
  const containing = matches
    .filter(m => m.startLine <= targetLine && targetLine <= m.endLine)
    .sort((a, b) => a.endLine - a.startLine - (b.endLine - b.startLine));
  if (containing.length > 0) {
    return {
      macroName: containing[0].macroName,
      argNode: containing[0].argNode,
      ...(containing[0].allowedOverridesNode
        ? {allowedOverridesNode: containing[0].allowedOverridesNode}
        : {}),
      callLine: containing[0].startLine
    };
  }
  return null;
}

function groupCssByLayers(cssText: string): StyleInspectLayer[] {
  const layers = new Map<string, string[]>();
  const layerRegex = /@layer\s+([^{;]+)\{([\s\S]*?)\n\}/g;
  let match: RegExpExecArray | null;
  let matchedAny = false;
  while ((match = layerRegex.exec(cssText)) !== null) {
    matchedAny = true;
    const layer = match[1].trim();
    const body = match[2].trim();
    if (!body) {
      continue;
    }
    const existing = layers.get(layer) || [];
    existing.push(body);
    layers.set(layer, existing);
  }
  if (!matchedAny && cssText.includes('{')) {
    layers.set('(unlayered)', [cssText.trim()]);
  }
  return Array.from(layers.entries()).map(([layer, rules]) => ({layer, rules}));
}

function parseAtomicStyleString(str: string): Map<string, string> {
  const properties = new Map<string, string>();
  let i = 0;
  while (i < str.length) {
    while (i < str.length && str[i] === ' ') i++;
    if (i >= str.length) break;
    const start = i;
    if (str[i] === '-') {
      while (i < str.length && str[i] !== ' ') {
        i++;
        if (str[i] === '-') {
          i++;
          break;
        }
      }
    } else {
      while (i < str.length) {
        if (str[i] === '_') i++;
        else {
          i++;
          break;
        }
      }
    }
    const propEnd = i;
    while (i < str.length && str[i] !== ' ') i++;
    const prop = str.slice(start, propEnd);
    const token = str.slice(start, i);
    if (prop.startsWith('-macro-') || prop.startsWith('-css-')) {
      properties.set(token, ' ' + token);
    } else {
      properties.set(prop, (properties.get(prop) || '') + ' ' + token);
    }
  }
  return properties;
}

/**
 * Fallback atomic merge matching S2's `mergeStyles`
 * (`packages/@react-spectrum/s2/style/runtime.ts`) when runtime `dist/main.cjs` isn't built: later
 * style arguments replace earlier entries per property.
 */
function fallbackMergeStyles(...styles: Array<string | null | undefined>): string {
  const map = new Map<string, string>();
  for (const s of styles) {
    if (!s) continue;
    for (const [k, v] of parseAtomicStyleString(String(s))) {
      map.set(k, v);
    }
  }
  return Array.from(map.values()).join('');
}

function extractLangRulesInCss(rules: string[]): {kept: string[]; langCount: number} {
  const kept: string[] = [];
  let langCount = 0;

  for (const block of rules) {
    const pieces = block.split(/\n{2,}/);
    const outPieces: string[] = [];
    for (const piece of pieces) {
      const trimmed = piece.trim();
      if (!trimmed) {
        continue;
      }
      // Split single-newline separated rules inside a @layer block when each line is a self-contained rule
      const subLines = trimmed.split('\n');
      const allSingleLineRules =
        subLines.length > 1 &&
        subLines.every(line => {
          const t = line.trim();
          return !t || (t.includes('{') && t.endsWith('}'));
        });
      if (allSingleLineRules) {
        for (const line of subLines) {
          const t = line.trim();
          if (!t) continue;
          if (t.includes(':lang(')) {
            langCount++;
          } else {
            outPieces.push(line);
          }
        }
      } else if (trimmed.includes(':lang(') && !trimmed.includes('@layer')) {
        langCount++;
      } else {
        outPieces.push(piece);
      }
    }
    if (outPieces.length > 0) {
      kept.push(outPieces.join('\n\n'));
    }
  }

  return {kept, langCount};
}

export function formatStyleInspectMarkdown(
  result: Omit<StyleInspectResult, 'markdown'>,
  options: {full?: boolean} = {}
): string {
  const lines: string[] = [];
  if (result.warnings.length > 0) {
    lines.push(formatWarningsBanner(result.warnings).trimEnd());
    lines.push('');
  }
  const srcLabel =
    result.source.kind === 'file'
      ? `${result.source.file}:${result.source.line}`
      : `${result.source.macroName}(${result.source.expression})`;
  lines.push(
    `Style inspection for \`${srcLabel}\` (@react-spectrum/s2@${result.s2Package.version})`
  );

  const shorthandKeys = Object.keys(result.expandedShorthands);
  if (shorthandKeys.length > 0) {
    lines.push('');
    lines.push('Expanded shorthands:');
    for (const k of shorthandKeys) {
      lines.push(`- \`${k}\` -> ${JSON.stringify(result.expandedShorthands[k])}`);
    }
  }

  lines.push('');
  lines.push(
    `Evaluated className${result.propsApplied ? ` (props: ${JSON.stringify(result.propsApplied)})` : ''}:`
  );
  lines.push('```text');
  lines.push(result.className.trim() || '(empty)');
  lines.push('```');

  if (result.mergedClassName !== undefined) {
    lines.push('');
    lines.push(`Merged className with overrides (${JSON.stringify(result.overridesApplied)}):`);
    lines.push('```text');
    lines.push(result.mergedClassName.trim() || '(empty)');
    lines.push('```');
  }

  if (result.layers.length > 0) {
    lines.push('');
    lines.push('Generated CSS by @layer:');
    const analyzed = result.layers.map(layer => ({
      layer: layer.layer,
      rules: layer.rules,
      ...extractLangRulesInCss(layer.rules)
    }));
    const totalLangCount = analyzed.reduce((sum, item) => sum + item.langCount, 0);
    const collapseLang = !options.full && totalLangCount >= 3;
    const omittedLangOnlyLayers: Array<{layer: string; count: number}> = [];
    const flushOmittedLangLayers = () => {
      if (omittedLangOnlyLayers.length === 0) {
        return;
      }
      const totalOmitted = omittedLangOnlyLayers.reduce((sum, item) => sum + item.count, 0);
      const layerRange =
        omittedLangOnlyLayers.length === 1
          ? `\`@layer ${omittedLangOnlyLayers[0].layer}\``
          : `\`@layer ${omittedLangOnlyLayers[0].layer}\`–\`${omittedLangOnlyLayers[omittedLangOnlyLayers.length - 1].layer}\``;
      const noun = totalOmitted === 1 ? 'rule' : 'rules';
      lines.push(
        `_… ${totalOmitted} :lang(...) locale font-family ${noun} omitted (${layerRange}); pass \`--full\` or \`--json\` to view all_`
      );
      omittedLangOnlyLayers.length = 0;
    };

    for (const item of analyzed) {
      if (collapseLang && item.langCount > 0 && item.kept.length === 0) {
        omittedLangOnlyLayers.push({layer: item.layer, count: item.langCount});
        continue;
      }
      flushOmittedLangLayers();
      const displayRules =
        collapseLang && item.langCount > 0
          ? [
              ...item.kept,
              `/* ... ${item.langCount} :lang(...) locale font-family rules omitted; pass --full or --json to view all */`
            ]
          : item.rules;
      lines.push(`### \`@layer ${item.layer}\``);
      lines.push('```css');
      lines.push(displayRules.join('\n\n'));
      lines.push('```');
    }
    flushOmittedLangLayers();
  }

  return lines.join('\n');
}

function probeSilentDrops(
  macroFn: LoadedS2StylePackage['style'],
  inputStyle: Record<string, unknown>,
  s2Version: string
): {warnings: DocWarning[]; dropped: StyleInspectDroppedItem[]} {
  const warnings: DocWarning[] = [];
  const dropped: StyleInspectDroppedItem[] = [];
  const probeHasCssRules = (obj: Record<string, unknown>): boolean | 'threw' => {
    const out: string[] = [];
    const ctx = {
      addAsset(asset: {type: string; content: string}) {
        if (asset?.type === 'css' && typeof asset.content === 'string') {
          out.push(asset.content);
        }
      }
    };
    try {
      runWithProductionNodeEnv(() => macroFn.call(ctx, obj));
    } catch {
      return 'threw';
    }
    const cleaned = stripDevMacroMetadataFromCss(out.join('\n\n'));
    return groupCssByLayers(cleaned).length > 0;
  };

  for (const [key, value] of Object.entries(inputStyle)) {
    const keyHasRules = probeHasCssRules({[key]: value});
    if (keyHasRules === 'threw') {
      continue;
    }

    if (!keyHasRules) {
      const alias = PROPERTY_ALIAS_SUGGESTIONS[key];
      const condHints: string[] = [];
      const droppedConditions: Array<{condition: string; suggestion?: string}> = [];
      if (value && typeof value === 'object' && !Array.isArray(value) && !key.startsWith('--')) {
        for (const [condKey, condVal] of Object.entries(value as Record<string, unknown>)) {
          if (
            condVal !== null &&
            typeof condVal !== 'object' &&
            !isValidBareConditionKey(condKey)
          ) {
            const stateHint = formatStateConditionHint(condKey);
            droppedConditions.push({condition: condKey, suggestion: stateHint || undefined});
            condHints.push(
              stateHint
                ? `Condition "${condKey}" is invalid. ${stateHint}`
                : `Condition "${condKey}" is not a valid bare condition key (use a CSS selector, boolean prop like "isHovered", or a variant map).`
            );
          }
        }
      }
      if (alias) {
        const message = `Property "${key}" produced no CSS in @react-spectrum/s2@${s2Version} and was silently ignored. Did you mean "${alias}"?`;
        warnings.push({code: 'WARN_SILENT_DROP', message});
        dropped.push({kind: 'property', property: key, suggestion: alias, message});
      } else if (condHints.length > 0) {
        const message = `Property "${key}" produced no CSS in @react-spectrum/s2@${s2Version}. ${condHints.join(' ')}`;
        warnings.push({code: 'WARN_SILENT_DROP', message});
        for (const dc of droppedConditions) {
          dropped.push({
            kind: 'condition',
            property: key,
            condition: dc.condition,
            ...(dc.suggestion ? {suggestion: dc.suggestion} : {}),
            message
          });
        }
      } else {
        const message = `Property "${key}" produced no CSS in @react-spectrum/s2@${s2Version} and was silently ignored. Check the property name, token value, or condition keys.`;
        warnings.push({code: 'WARN_SILENT_DROP', message});
        dropped.push({kind: 'property', property: key, message});
      }
      continue;
    }

    // Even when a conditional object produced CSS for some keys (e.g. `default`), check if any
    // non-default bare condition key was silently dropped.
    if (value && typeof value === 'object' && !Array.isArray(value) && !key.startsWith('--')) {
      for (const [condKey, condVal] of Object.entries(value as Record<string, unknown>)) {
        if (condKey === 'default') {
          continue;
        }
        if (condVal !== null && typeof condVal !== 'object' && !isValidBareConditionKey(condKey)) {
          const branchHasRules = probeHasCssRules({[key]: {[condKey]: condVal}});
          if (branchHasRules === false) {
            const stateHint = formatStateConditionHint(condKey);
            const message = `Condition "${condKey}" on "${key}" produced no CSS in @react-spectrum/s2@${s2Version} and was silently ignored.${stateHint ? ` ${stateHint}` : ''}`;
            warnings.push({code: 'WARN_SILENT_DROP', message});
            dropped.push({
              kind: 'condition',
              property: key,
              condition: condKey,
              ...(stateHint ? {suggestion: stateHint} : {}),
              message
            });
          }
        }
      }
    }
  }

  return {warnings, dropped};
}

export async function inspectStyle(options: InspectStyleOptions): Promise<StyleInspectResult> {
  const cwd = path.resolve(options.cwd || options.resolution?.cwd || process.cwd());
  const rawTarget = (options.target || '').trim();
  if (!rawTarget) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Provide a style object expression (e.g. \'{ font: "heading-lg", padding: 16 }\') or a file:line location (e.g. src/Card.tsx:42).',
      EXIT_CODES.INVALID_ARGS
    );
  }

  const s2 = loadInstalledS2Style(cwd);
  const warnings: DocWarning[] = [];

  let parsedProps: Record<string, unknown> | undefined;
  if (options.props !== undefined) {
    let rawParsed: unknown;
    if (typeof options.props === 'string') {
      try {
        rawParsed = JSON.parse(options.props);
      } catch (err) {
        throw new AgentDocsError(
          'ERR_INVALID_ARGS',
          `Invalid JSON for --props: ${err instanceof Error ? err.message : String(err)}`,
          EXIT_CODES.INVALID_ARGS
        );
      }
    } else {
      rawParsed = options.props;
    }
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        '--props must be a JSON object (e.g. \'{"isSelected": true}\').',
        EXIT_CODES.INVALID_ARGS
      );
    }
    parsedProps = rawParsed as Record<string, unknown>;
  }

  const collectedCss: string[] = [];
  const macroCtx = {
    addAsset(asset: {type: string; content: string}) {
      if (asset?.type === 'css' && typeof asset.content === 'string') {
        collectedCss.push(asset.content);
      }
    }
  };
  const noopMacroCtx = {addAsset() {}};

  let source: StyleInspectResult['source'];
  let evaluatedStyle: unknown;
  let evaluatedAllowedOverrides: unknown;
  let macroName: 'style' | 'iconStyle' = 'style';

  // Detect file:line target
  const fileLineMatch = /^(.+):(\d+)$/.exec(rawTarget);
  const resolvedCandidateFile = fileLineMatch ? path.resolve(cwd, fileLineMatch[1]) : null;
  const looksLikeFileTarget = Boolean(
    fileLineMatch &&
    !/^[({[]/.test(fileLineMatch[1]) &&
    (/[\\/]/.test(fileLineMatch[1]) || /\.[a-zA-Z0-9]+$/.test(fileLineMatch[1]))
  );
  if (
    fileLineMatch &&
    resolvedCandidateFile &&
    fs.existsSync(resolvedCandidateFile) &&
    fs.statSync(resolvedCandidateFile).isFile()
  ) {
    const lineNum = Number(fileLineMatch[2]);
    const fileText = fs.readFileSync(resolvedCandidateFile, 'utf8');
    const {program, lineStarts, errors} = parseSource(resolvedCandidateFile, fileText);
    const found = findMacroCallAtLine(program, lineStarts, lineNum);
    if (!found) {
      const parseHint = errors.length > 0 ? ` (file has syntax error: ${errors[0].message})` : '';
      throw new AgentDocsError(
        'ERR_NOT_FOUND',
        `No style(...) or iconStyle(...) call found at ${fileLineMatch[1]}:${lineNum}${parseHint}.`,
        EXIT_CODES.NOT_FOUND
      );
    }
    macroName = found.macroName;
    const scope = collectTopLevelStaticScope(program, s2.helpers, noopMacroCtx);
    evaluatedStyle = evaluateStaticAst(found.argNode, scope, s2.helpers, macroCtx);
    if (found.allowedOverridesNode) {
      evaluatedAllowedOverrides = evaluateStaticAst(
        found.allowedOverridesNode,
        scope,
        s2.helpers,
        noopMacroCtx
      );
    }
    source = {
      kind: 'file',
      file: path.relative(cwd, resolvedCandidateFile) || resolvedCandidateFile,
      line: found.callLine,
      macroName
    };
  } else if (looksLikeFileTarget && fileLineMatch && resolvedCandidateFile) {
    throw new AgentDocsError(
      'ERR_NOT_FOUND',
      `File not found: '${fileLineMatch[1]}' (resolved to '${resolvedCandidateFile}').`,
      EXIT_CODES.NOT_FOUND
    );
  } else {
    const parsed = parseInlineStyleExpression(rawTarget);
    macroName = parsed.macroName;
    evaluatedStyle = evaluateStaticAst(parsed.argNode, new Map(), s2.helpers, macroCtx);
    if (parsed.allowedOverridesNode) {
      evaluatedAllowedOverrides = evaluateStaticAst(
        parsed.allowedOverridesNode,
        new Map(),
        s2.helpers,
        noopMacroCtx
      );
    }
    source = {
      kind: 'inline',
      expression: rawTarget,
      macroName
    };
  }

  if (!evaluatedStyle || typeof evaluatedStyle !== 'object' || Array.isArray(evaluatedStyle)) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      'Style expression must evaluate to an object literal.',
      EXIT_CODES.INVALID_ARGS
    );
  }

  const inputStyle = evaluatedStyle as Record<string, unknown>;
  let allowedOverrides: readonly string[] | undefined;
  if (evaluatedAllowedOverrides !== undefined) {
    if (
      !Array.isArray(evaluatedAllowedOverrides) ||
      !evaluatedAllowedOverrides.every(v => typeof v === 'string')
    ) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        'Second argument (allowedOverrides) to style() must evaluate to an array of property names.',
        EXIT_CODES.INVALID_ARGS
      );
    }
    allowedOverrides = evaluatedAllowedOverrides;
  }
  const macroFn = macroName === 'iconStyle' && s2.iconStyle ? s2.iconStyle : s2.style;

  let macroOutput: any;
  try {
    macroOutput = runWithProductionNodeEnv(() =>
      allowedOverrides !== undefined
        ? macroFn.call(macroCtx, inputStyle, allowedOverrides)
        : macroFn.call(macroCtx, inputStyle)
    );
  } catch (err) {
    throw new AgentDocsError(
      'ERR_INVALID_ARGS',
      `S2 ${macroName}() macro failed: ${getErrorMessage(err)}`,
      EXIT_CODES.INVALID_ARGS
    );
  }

  let className: string;
  if (typeof macroOutput === 'function') {
    className = stripDevMacroClassName(String(macroOutput(parsedProps || {})));
  } else {
    className = stripDevMacroClassName(String(macroOutput));
  }

  let mergedClassName: string | undefined;
  let overridesApplied: Record<string, unknown> | undefined;
  if (options.overrides) {
    const parsedOverride = parseInlineStyleExpression(options.overrides);
    const evaluatedOverrides = evaluateStaticAst(
      parsedOverride.argNode,
      new Map(),
      s2.helpers,
      noopMacroCtx
    );
    if (
      !evaluatedOverrides ||
      typeof evaluatedOverrides !== 'object' ||
      Array.isArray(evaluatedOverrides)
    ) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        '--overrides must evaluate to a style object.',
        EXIT_CODES.INVALID_ARGS
      );
    }
    overridesApplied = evaluatedOverrides as Record<string, unknown>;
    let overrideOut: any;
    try {
      overrideOut = runWithProductionNodeEnv(() => s2.style.call(noopMacroCtx, overridesApplied!));
    } catch (err) {
      throw new AgentDocsError(
        'ERR_INVALID_ARGS',
        `S2 style() override macro failed: ${getErrorMessage(err)}`,
        EXIT_CODES.INVALID_ARGS
      );
    }
    const overrideClass = stripDevMacroClassName(
      typeof overrideOut === 'function'
        ? String(overrideOut(parsedProps || {}))
        : String(overrideOut)
    );
    const mergeFn = s2.mergeStyles || fallbackMergeStyles;
    mergedClassName = stripDevMacroClassName(mergeFn(className, overrideClass));
  }

  const css = stripDevMacroMetadataFromCss(collectedCss.join('\n\n'));
  let dropped: StyleInspectDroppedItem[] = [];
  if (Object.keys(inputStyle).length > 0) {
    const dropProbe = probeSilentDrops(macroFn, inputStyle, s2.version);
    warnings.push(...dropProbe.warnings);
    dropped = dropProbe.dropped;
  }
  const layers = groupCssByLayers(css);
  const expandedShorthands = computeExpandedShorthands(inputStyle);

  const baseResult: Omit<StyleInspectResult, 'markdown'> = {
    apiVersion: API_VERSION,
    source,
    s2Package: {
      version: s2.version,
      resolvedPath: s2.resolvedPath
    },
    inputStyle,
    expandedShorthands,
    className: className.trim(),
    ...(mergedClassName !== undefined ? {mergedClassName: mergedClassName.trim()} : {}),
    ...(parsedProps ? {propsApplied: parsedProps} : {}),
    ...(overridesApplied ? {overridesApplied} : {}),
    layers,
    css,
    dropped,
    warnings
  };

  return {
    ...baseResult,
    markdown: formatStyleInspectMarkdown(baseResult, {full: options.full})
  };
}
