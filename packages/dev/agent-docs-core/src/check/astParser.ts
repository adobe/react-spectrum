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

import {ImportDeclaration, Node, parseSync, Program, visitorKeys} from 'oxc-parser';
import path from 'node:path';

export interface LineCol {
  line: number;
  col: number;
}

export interface ParseErrorInfo {
  message: string;
  offset: number | null;
}

export interface ParsedSource {
  program: Program;
  lineStarts: number[];
  errors: ParseErrorInfo[];
}

function langFromFilePath(filePath: string): 'ts' | 'tsx' | 'jsx' {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.tsx') {
    return 'tsx';
  }
  if (ext === '.ts' || ext === '.mts' || ext === '.cts') {
    return 'ts';
  }
  // Treat .js/.jsx/.mjs/.cjs as 'jsx' so React JSX inside .js files parses cleanly.
  return 'jsx';
}

export function buildLineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

export function offsetToLineCol(lineStarts: number[], offset: number): LineCol {
  const clamped = Math.max(0, offset);
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= clamped) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return {
    line: lo + 1,
    col: clamped - lineStarts[lo] + 1
  };
}

export function parseSource(filePath: string, source: string): ParsedSource {
  const result = parseSync(filePath, source, {
    lang: langFromFilePath(filePath),
    sourceType: 'unambiguous',
    preserveParens: false
  });
  return {
    program: result.program,
    lineStarts: buildLineStarts(source),
    errors: result.errors.map(err => ({
      message: err.message,
      offset: typeof err.labels?.[0]?.start === 'number' ? err.labels[0].start : null
    }))
  };
}

export function walkAst(
  node: Node,
  visitor: (node: Node) => boolean | void,
  onExit?: (node: Node) => void
): void {
  if (!node || typeof node !== 'object') {
    return;
  }
  if (visitor(node) === false) {
    return;
  }
  const keys = visitorKeys[node.type];
  if (keys) {
    const record = node as unknown as Record<string, unknown>;
    for (const key of keys) {
      const value = record[key];
      if (!value) {
        continue;
      }
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item && typeof item === 'object' && 'type' in item) {
            walkAst(item as Node, visitor, onExit);
          }
        }
      } else if (typeof value === 'object' && 'type' in value) {
        walkAst(value as Node, visitor, onExit);
      }
    }
  }
  if (onExit) {
    onExit(node);
  }
}

export function unwrapExpression(node: Node): Node {
  let current = node;
  while (
    current.type === 'ParenthesizedExpression' ||
    current.type === 'TSAsExpression' ||
    current.type === 'TSSatisfiesExpression' ||
    current.type === 'TSNonNullExpression' ||
    current.type === 'TSTypeAssertion' ||
    current.type === 'TSInstantiationExpression'
  ) {
    current = current.expression;
  }
  return current;
}

export function getStaticPropertyName(key: Node, computed: boolean): string | undefined {
  if (computed) {
    return undefined;
  }
  if (key.type === 'Identifier') {
    return key.name;
  }
  if (key.type === 'Literal' && (typeof key.value === 'string' || typeof key.value === 'number')) {
    return String(key.value);
  }
  return undefined;
}

export function hasMacroImportAttribute(node: ImportDeclaration): boolean {
  if (!Array.isArray(node.attributes)) {
    return false;
  }
  return node.attributes.some(attr => {
    const keyName =
      attr.key.type === 'Identifier'
        ? attr.key.name
        : attr.key.type === 'Literal'
          ? String(attr.key.value)
          : '';
    return keyName === 'type' && attr.value.value === 'macro';
  });
}
