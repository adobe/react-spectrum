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
  AstNode,
  AstPosition,
  ImportDeclarationNode,
  JSXOpeningElementNode,
  ObjectPropertyItem,
  ProgramNode
} from './astParser.js';
import {CheckDiagnostic, CheckSeverity, ColorRole, S2Assets, VisualScaleEntry} from '../types.js';
import {oklabDeltaE, parseColorString} from '../query/tokenMatch.js';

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

const S2_STYLE_MODULE = '@react-spectrum/s2/style';
const CONCAT_HELPER_NAMES = new Set(['clsx', 'classnames', 'classNames', 'cn', 'twMerge', 'cx']);

// Built-in fallback token maps when snapshot visualTokens is unavailable (e.g. offline without cache)
const FALLBACK_BORDER_RADIUS: VisualScaleEntry[] = [
  {token: 'none', px: 0, cssValue: '0px'},
  {token: 'sm', px: 4, cssValue: '0.25rem'},
  {token: 'default', px: 8, cssValue: '0.5rem'},
  {token: 'lg', px: 10, cssValue: '0.625rem'},
  {token: 'xl', px: 16, cssValue: '1rem'},
  {token: 'full', px: 9999, cssValue: '9999px'}
];

const FALLBACK_BORDER_WIDTH: VisualScaleEntry[] = [
  {token: '0', px: 0, cssValue: '0px'},
  {token: '1', px: 1, cssValue: '1px'},
  {token: '2', px: 2, cssValue: '2px'},
  {token: '4', px: 4, cssValue: '4px'}
];

const FALLBACK_SPACING_NUMS = [0, 2, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 56, 64, 80, 96];

const PADDING_PROPS = new Set([
  'padding',
  'paddingX',
  'paddingY',
  'paddingTop',
  'paddingBottom',
  'paddingStart',
  'paddingEnd'
]);

const SPACING_PROPS = new Set([
  'margin',
  'marginX',
  'marginY',
  'marginTop',
  'marginBottom',
  'marginStart',
  'marginEnd',
  'gap',
  'rowGap',
  'columnGap',
  'scrollPadding',
  'scrollPaddingX',
  'scrollPaddingY',
  'scrollPaddingTop',
  'scrollPaddingBottom',
  'scrollPaddingStart',
  'scrollPaddingEnd',
  'scrollMargin',
  'scrollMarginX',
  'scrollMarginY',
  'scrollMarginTop',
  'scrollMarginBottom',
  'scrollMarginStart',
  'scrollMarginEnd'
]);

const SIZING_PROPS = new Set([
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'size',
  'minSize',
  'maxSize',
  'flexBasis'
]);

const RADIUS_PROPS = new Set([
  'borderRadius',
  'borderTopRadius',
  'borderBottomRadius',
  'borderStartRadius',
  'borderEndRadius',
  'borderTopStartRadius',
  'borderTopEndRadius',
  'borderBottomStartRadius',
  'borderBottomEndRadius'
]);

const BORDER_WIDTH_PROPS = new Set([
  'borderWidth',
  'borderXWidth',
  'borderYWidth',
  'borderTopWidth',
  'borderBottomWidth',
  'borderStartWidth',
  'borderEndWidth',
  'outlineWidth'
]);

const COLOR_PROPS = new Set<ColorRole>([
  'backgroundColor',
  'color',
  'borderColor',
  'outlineColor',
  'fill',
  'stroke'
]);

interface ImportBindingInfo {
  localName: string;
  importedName: string;
  moduleSpecifier: string;
  hasMacroAttribute: boolean;
  isTypeOnly: boolean;
  declNode: ImportDeclarationNode;
}

function walkAst(node: AstNode, visitor: (node: AstNode) => boolean | void): void {
  const descend = visitor(node);
  if (descend === false) {
    return;
  }
  for (const child of node.children) {
    walkAst(child, visitor);
  }
}

function getMemberName(node: AstNode): string | null {
  if (node.type === 'Identifier') {
    return node.name;
  }
  if (node.type === 'Literal' && node.literalKind === 'string') {
    return String(node.value);
  }
  return null;
}

function sliceNodeText(source: string, node: AstNode): string {
  const start = Math.max(0, node.start.offset);
  const end = Math.min(source.length, Math.max(start, node.end.offset));
  return source.slice(start, end).trim();
}

function parseLengthPxExact(val: string): number | null {
  const s = val.trim().toLowerCase();
  const pxMatch = /^(-?[.\d]+)px$/.exec(s);
  if (pxMatch) {
    return Number(pxMatch[1]);
  }
  const remMatch = /^(-?[.\d]+)rem$/.exec(s);
  if (remMatch) {
    return Math.round(Number(remMatch[1]) * 16 * 1000) / 1000;
  }
  if (s === '0') {
    return 0;
  }
  return null;
}

function findExactTokenForArbitrary(
  propName: string,
  rawInner: string,
  s2Assets: S2Assets | null
): {tokenDisplay: string; note?: string} | null {
  const inner = rawInner.trim();
  const lower = inner.toLowerCase();
  const vt = s2Assets?.styleMacro?.visualTokens;

  // 1. Padding
  if (PADDING_PROPS.has(propName)) {
    const px = parseLengthPxExact(inner);
    if (px !== null) {
      const entries =
        vt?.padding ||
        FALLBACK_SPACING_NUMS.map(n => ({token: String(n), px: n, cssValue: `${n}px`}));
      const hit = entries.find(e => e.px === px);
      if (hit) {
        return {tokenDisplay: /^-?\d+$/.test(hit.token) ? hit.token : `'${hit.token}'`};
      }
    }
    return null;
  }

  // 2. Spacing / Margin / Gap
  if (SPACING_PROPS.has(propName)) {
    if (lower === 'auto' && propName.startsWith('margin')) {
      return {tokenDisplay: `'auto'`};
    }
    const px = parseLengthPxExact(inner);
    if (px !== null) {
      const entries =
        vt?.spacing ||
        FALLBACK_SPACING_NUMS.map(n => ({token: String(n), px: n, cssValue: `${n / 16}rem`}));
      const allowNeg = propName.startsWith('margin');
      const hit = entries.find(e => e.px === px || (allowNeg && e.px === -px && px < 0));
      if (hit) {
        const tok = px < 0 && hit.px !== px ? String(px) : hit.token;
        return {tokenDisplay: /^-?\d+$/.test(tok) ? tok : `'${tok}'`};
      }
    }
    return null;
  }

  // 3. Sizing (width, height, size, flexBasis, min/max)
  if (SIZING_PROPS.has(propName)) {
    if (lower === '100%') return {tokenDisplay: `'full'`};
    if (lower === 'auto' && !propName.startsWith('max')) return {tokenDisplay: `'auto'`};
    if (lower === 'fit-content') return {tokenDisplay: `'fit'`};
    if (lower === 'min-content') return {tokenDisplay: `'min'`};
    if (lower === 'max-content') return {tokenDisplay: `'max'`};
    if (lower === '100vw' && propName.toLowerCase().includes('width'))
      return {tokenDisplay: `'screen'`};
    if (lower === '100vh' && propName.toLowerCase().includes('height'))
      return {tokenDisplay: `'screen'`};
    if (lower === '0px' || lower === '0') return {tokenDisplay: '0'};
    return null;
  }

  // 4. Inset / top / left / right / bottom
  if (
    [
      'inset',
      'insetX',
      'insetY',
      'insetStart',
      'insetEnd',
      'top',
      'bottom',
      'left',
      'right'
    ].includes(propName)
  ) {
    if (lower === '100%') return {tokenDisplay: `'full'`};
    if (lower === 'auto') return {tokenDisplay: `'auto'`};
    const px = parseLengthPxExact(inner);
    if (px !== null && (FALLBACK_SPACING_NUMS.includes(Math.abs(px)) || px === 0)) {
      return {tokenDisplay: String(px)};
    }
    return null;
  }

  // 5. Border radius
  if (RADIUS_PROPS.has(propName)) {
    const px = parseLengthPxExact(inner);
    const entries = vt?.borderRadius || FALLBACK_BORDER_RADIUS;
    if (px !== null) {
      const hit = entries.find(e => e.px === px);
      if (hit) {
        return {tokenDisplay: `'${hit.token}'`};
      }
    }
    return null;
  }

  // 6. Border width
  if (BORDER_WIDTH_PROPS.has(propName)) {
    const px = parseLengthPxExact(inner);
    const entries = vt?.borderWidth || FALLBACK_BORDER_WIDTH;
    if (px !== null) {
      const hit = entries.find(e => e.px === px);
      if (hit) {
        return {tokenDisplay: /^\d+$/.test(hit.token) ? hit.token : `'${hit.token}'`};
      }
    }
    return null;
  }

  // 7. Colors
  if (COLOR_PROPS.has(propName as ColorRole)) {
    if (lower === 'transparent' || lower === 'white' || lower === 'black') {
      return {tokenDisplay: `'${lower}'`};
    }
    const parsed = parseColorString(inner);
    if (parsed && vt) {
      const role = propName as ColorRole;
      const semanticHit = (vt.semanticColors[role] || []).find(
        e => oklabDeltaE(parsed, e.light) === 0 || oklabDeltaE(parsed, e.dark) === 0
      );
      if (semanticHit) {
        return {
          tokenDisplay: `'${semanticHit.token}'`,
          note: 'semantic color token (adapts to light & dark mode)'
        };
      }
      const baseHit = (vt.baseColors || []).find(
        e => oklabDeltaE(parsed, e.light) === 0 || oklabDeltaE(parsed, e.dark) === 0
      );
      if (baseHit) {
        return {
          tokenDisplay: `'${baseHit.token}'`,
          note: 'Spectrum color token (adapts to light & dark mode)'
        };
      }
    }
  }

  return null;
}

function getExpectedFontColor(fontToken: string): string | null {
  const type = fontToken.split('-')[0];
  switch (type) {
    case 'ui':
    case 'body':
      return 'body';
    case 'heading':
      return 'heading';
    case 'title':
      return 'title';
    case 'detail':
      return 'detail';
    case 'code':
      return 'code';
    default:
      return null;
  }
}

export function checkSourceFile(
  program: ProgramNode,
  source: string,
  displayFilePath: string,
  s2Assets: S2Assets | null
): CheckDiagnostic[] {
  const diagnostics: CheckDiagnostic[] = [];

  // Track imports and macro-bound identifiers
  const importsByLocal = new Map<string, ImportBindingInfo>();
  const s2MacroFnLocals = new Set<string>();
  const macroImportedLocals = new Set<string>();
  const macroNamespaces = new Set<string>();

  const pushDiag = (
    pos: AstPosition,
    severity: CheckSeverity,
    rule: string,
    message: string,
    suggestion?: string,
    docsId = 's2/styling'
  ) => {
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

  // Pass 1: Collect imports & check `macro/missing-import-attribute`
  for (const stmt of program.body) {
    if (stmt.type !== 'ImportDeclaration') {
      continue;
    }
    const modSpec = stmt.source;
    const isMacroAttr = stmt.hasMacroAttribute;
    const declTypeOnly = stmt.isTypeOnly;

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
        s2MacroFnLocals.add(localName);
      }
    };

    let hasNonTypeRuntimeImport = false;

    if (stmt.defaultImport) {
      recordBinding(stmt.defaultImport, 'default', declTypeOnly);
      if (!declTypeOnly) {
        hasNonTypeRuntimeImport = true;
      }
    }

    if (stmt.namespaceImport) {
      recordBinding(stmt.namespaceImport, '*', declTypeOnly);
      if (!declTypeOnly) {
        hasNonTypeRuntimeImport = true;
        if (isMacroAttr) {
          macroNamespaces.add(stmt.namespaceImport);
        }
      }
    }

    for (const el of stmt.namedImports) {
      recordBinding(el.local, el.imported, el.isTypeOnly);
      if (!el.isTypeOnly) {
        hasNonTypeRuntimeImport = true;
      }
    }

    // Rule 1: `macro/missing-import-attribute`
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

  // Track variables initialized directly from `style(...)` / `iconStyle(...)` / `mergeStyles(...)`
  const styleResultVars = new Set<string>();

  const isMacroCallExpr = (expr: AstNode): boolean => {
    if (expr.type !== 'CallExpression') {
      return false;
    }
    if (expr.callee.type === 'Identifier' && s2MacroFnLocals.has(expr.callee.name)) {
      return true;
    }
    if (
      expr.callee.type === 'MemberExpression' &&
      !expr.callee.computed &&
      expr.callee.object.type === 'Identifier' &&
      importsByLocal.get(expr.callee.object.name)?.moduleSpecifier === S2_STYLE_MODULE
    ) {
      const prop = getMemberName(expr.callee.property);
      if (prop === 'style' || prop === 'iconStyle') {
        return true;
      }
    }
    return false;
  };

  const isStyleOutputExpr = (expr: AstNode): boolean => {
    if (isMacroCallExpr(expr)) {
      return true;
    }
    if (expr.type === 'CallExpression') {
      if (isMacroCallExpr(expr.callee)) {
        return true;
      }
      if (expr.callee.type === 'Identifier' && styleResultVars.has(expr.callee.name)) {
        return true;
      }
      if (expr.callee.type === 'Identifier' && expr.callee.name === 'mergeStyles') {
        return true;
      }
    }
    if (expr.type === 'Identifier' && styleResultVars.has(expr.name)) {
      return true;
    }
    return false;
  };

  // Pre-pass: collect local variable names holding `style()` / `iconStyle()` outputs
  walkAst(program, node => {
    if (node.type === 'VariableDeclarator' && node.init && isStyleOutputExpr(node.init)) {
      styleResultVars.add(node.name);
    }
  });

  // Helper to check static evaluability inside `style(...)` / `iconStyle(...)`
  const checkStaticExpr = (node: AstNode, context: {inSpread?: boolean; propName?: string}) => {
    // Primitives
    if (node.type === 'Literal') {
      // Rule 6: `macro/arbitrary-value-has-token`
      if (
        context.propName &&
        node.literalKind === 'string' &&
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
      }
      return;
    }

    if (node.type === 'UnaryExpression') {
      checkStaticExpr(node.argument, context);
      return;
    }

    if (node.type === 'BinaryExpression') {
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
      let colorPropNode: ObjectPropertyItem | null = null;
      let colorLiteral: string | null = null;

      for (const prop of node.properties) {
        if (prop.kind === 'spread') {
          const spreadTarget = prop.argument;
          // Rule 5: `macro/unattributed-helper`
          if (spreadTarget.type === 'Identifier') {
            const imp = importsByLocal.get(spreadTarget.name);
            if (imp && !imp.hasMacroAttribute) {
              pushDiag(
                prop.start,
                'error',
                'macro/unattributed-helper',
                `Spreading imported helper \`${spreadTarget.name}\` from '${imp.moduleSpecifier}' without \`with {type: 'macro'}\`.`,
                `Add \`with {type: 'macro'}\` to the import of \`${spreadTarget.name}\` from '${imp.moduleSpecifier}'.`
              );
              continue;
            }
          } else if (spreadTarget.type === 'CallExpression') {
            if (spreadTarget.callee.type === 'Identifier') {
              const imp = importsByLocal.get(spreadTarget.callee.name);
              if (imp && !imp.hasMacroAttribute) {
                pushDiag(
                  prop.start,
                  'error',
                  'macro/unattributed-helper',
                  `Spreading call to imported helper \`${spreadTarget.callee.name}()\` from '${imp.moduleSpecifier}' without \`with {type: 'macro'}\`.`,
                  `Add \`with {type: 'macro'}\` to the import of \`${spreadTarget.callee.name}\` from '${imp.moduleSpecifier}'.`
                );
                for (const arg of spreadTarget.args) {
                  checkStaticExpr(arg, {});
                }
                continue;
              }
            }
          }
          checkStaticExpr(prop.argument, {inSpread: true});
        } else if (prop.shorthand) {
          const name = prop.keyName ?? '';
          if (!macroImportedLocals.has(name)) {
            pushDiag(
              prop.start,
              'error',
              'macro/non-static-arg',
              `Shorthand property \`${name}\` inside \`style()\` references a runtime variable that cannot be statically evaluated by the macro bundler.`,
              `Use a literal token value or conditional key inside \`style({...})\` instead of a runtime variable.`
            );
          }
        } else {
          if (prop.keyComputed && prop.keyNode) {
            checkStaticExpr(prop.keyNode, {});
          }
          const keyName = prop.keyComputed ? undefined : prop.keyName;
          const nextPropName = context.propName || keyName;
          checkStaticExpr(prop.value, {propName: nextPropName});

          if (!context.propName && keyName === 'font') {
            if (prop.value.type === 'Literal' && prop.value.literalKind === 'string') {
              fontLiteral = String(prop.value.value);
            }
          } else if (!context.propName && keyName === 'color') {
            if (prop.value.type === 'Literal' && prop.value.literalKind === 'string') {
              colorPropNode = prop;
              colorLiteral = String(prop.value.value);
            }
          }
        }
      }

      // Rule 7: `macro/redundant-color-with-font`
      if (fontLiteral && colorLiteral && colorPropNode) {
        const expected = getExpectedFontColor(fontLiteral);
        if (expected && expected === colorLiteral) {
          pushDiag(
            colorPropNode.start,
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
      const callee = node.callee;
      let isAllowedMacroCall = false;
      if (callee.type === 'Identifier') {
        const imp = importsByLocal.get(callee.name);
        if (imp && imp.hasMacroAttribute) {
          isAllowedMacroCall = true;
        }
      } else if (
        callee.type === 'MemberExpression' &&
        !callee.computed &&
        callee.object.type === 'Identifier' &&
        macroNamespaces.has(callee.object.name)
      ) {
        isAllowedMacroCall = true;
      }

      if (!isAllowedMacroCall) {
        const calleeText = sliceNodeText(source, callee);
        const imp = callee.type === 'Identifier' ? importsByLocal.get(callee.name) : undefined;
        if (imp && !imp.hasMacroAttribute && imp.moduleSpecifier === S2_STYLE_MODULE) {
          for (const arg of node.args) {
            checkStaticExpr(arg, {});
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

      for (const arg of node.args) {
        checkStaticExpr(arg, {});
      }
      return;
    }

    if (node.type === 'Identifier') {
      if (node.name === 'undefined' || macroImportedLocals.has(node.name)) {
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
      if (
        !node.computed &&
        node.object.type === 'Identifier' &&
        macroNamespaces.has(node.object.name)
      ) {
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

  // Helper: detect if an inline `style={{...}}` JSX attribute contains static (non-custom-property) CSS values
  const hasStaticInlineCssProps = (expr: AstNode): string[] => {
    if (expr.type !== 'ObjectExpression') {
      return [];
    }
    const staticProps: string[] = [];
    for (const prop of expr.properties) {
      if (prop.kind !== 'property' || prop.keyComputed || !prop.keyName) {
        continue;
      }
      if (prop.keyName.startsWith('--')) {
        continue;
      }
      if (
        (prop.value.type === 'Literal' &&
          (prop.value.literalKind === 'string' || prop.value.literalKind === 'number')) ||
        (prop.value.type === 'UnaryExpression' &&
          prop.value.argument.type === 'Literal' &&
          prop.value.argument.literalKind === 'number')
      ) {
        staticProps.push(prop.keyName);
      }
    }
    return staticProps;
  };

  // Pass 2: Walk AST for rules 2–8
  walkAst(program, node => {
    // Rules 2, 5, 6, 7: `style(...)` / `iconStyle(...)` call arguments
    if (node.type === 'CallExpression' && isMacroCallExpr(node)) {
      for (const arg of node.args) {
        checkStaticExpr(arg, {});
      }
      return false;
    }

    // Rule 3: `macro/concatenated-styles`
    // 3a. Template literal: `${style(...)} ...`
    if (node.type === 'TemplateLiteral') {
      const hasStyleSpan = node.expressions.some(expr => isStyleOutputExpr(expr));
      if (hasStyleSpan) {
        pushDiag(
          node.start,
          'error',
          'macro/concatenated-styles',
          'Concatenating `style()` macro output inside a template literal breaks atomic CSS layer deduplication.',
          'Combine conditional styles in a single `style()` call or use `mergeStyles()` from `@react-spectrum/s2`.'
        );
      }
    }

    // 3b. Binary `+`: `style(...) + ' ' + other`
    if (
      node.type === 'BinaryExpression' &&
      node.operator === '+' &&
      (isStyleOutputExpr(node.left) || isStyleOutputExpr(node.right))
    ) {
      pushDiag(
        node.start,
        'error',
        'macro/concatenated-styles',
        'Concatenating `style()` macro output with `+` breaks atomic CSS layer deduplication.',
        'Combine conditional styles in a single `style()` call or use `mergeStyles()` from `@react-spectrum/s2`.'
      );
    }

    // 3c. `clsx(...)`, `classnames(...)`, `cn(...)`, `twMerge(...)`, or `[style(...), ...].join(' ')`
    if (node.type === 'CallExpression') {
      const callee = node.callee;
      if (callee.type === 'Identifier' && CONCAT_HELPER_NAMES.has(callee.name)) {
        const hasStyleArg = node.args.some(arg => {
          if (isStyleOutputExpr(arg)) {
            return true;
          }
          if (
            arg.type === 'BinaryExpression' &&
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
        getMemberName(callee.property) === 'join' &&
        callee.object.type === 'ArrayExpression'
      ) {
        if (
          callee.object.elements.some(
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
    }

    // Rules 4 & 8: JSX attributes (`macro/inline-style-conflict` & `macro/unsafe-style`)
    if (node.type === 'JSXOpeningElement') {
      const jsx = node as JSXOpeningElementNode;
      let hasMacroClassOrStyles = false;
      let inlineStylePos: AstPosition | null = null;
      let staticInlineProps: string[] = [];

      for (const attr of jsx.attributes) {
        if (attr.name === 'UNSAFE_style' || attr.name === 'UNSAFE_className') {
          pushDiag(
            attr.start,
            'warning',
            'macro/unsafe-style',
            `Avoid \`${attr.name}\` escape hatch when Spectrum 2 \`styles={style({...})}\` can express the layout/styling.`,
            'Use the S2 `styles={style({...})}` prop instead of `UNSAFE_style` / `UNSAFE_className`.'
          );
        }

        if (
          (attr.name === 'className' || attr.name === 'styles') &&
          attr.value &&
          isStyleOutputExpr(attr.value)
        ) {
          hasMacroClassOrStyles = true;
        }

        if (attr.name === 'style' && attr.value) {
          const props = hasStaticInlineCssProps(attr.value);
          if (props.length > 0) {
            inlineStylePos = attr.start;
            staticInlineProps = props;
          }
        }
      }

      if (hasMacroClassOrStyles && inlineStylePos) {
        pushDiag(
          inlineStylePos,
          'error',
          'macro/inline-style-conflict',
          `Static inline \`style={{ ${staticInlineProps.join(', ')} }}\` combined with S2 style macro on the same element overrides atomic layers.`,
          `Move static CSS properties (${staticInlineProps.map(p => `\`${p}\``).join(', ')}) into the \`style()\` macro call. Keep inline \`style\` only for truly dynamic runtime values or CSS variables.`
        );
      }
    }
  });

  // Stable sort by line, then col
  diagnostics.sort((a, b) => a.line - b.line || a.col - b.col || a.rule.localeCompare(b.rule));
  return diagnostics;
}
