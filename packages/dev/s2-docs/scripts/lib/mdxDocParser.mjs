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

import {extractExportIR} from './tsApiExtractor.mjs';
import fs from 'node:fs';
import matter from 'gray-matter';
import {mdxToMarkdown} from 'mdast-util-mdx';
import path from 'node:path';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import {toMarkdown} from 'mdast-util-to-markdown';
import {ts} from 'ts-morph';
import {unified} from 'unified';
import {visit} from 'unist-util-visit';

const LICENSE_COMMENT_REGEX = /\{\/\*\s*Copyright[\s\S]*?\*\/\}\s*/m;
const MID_FILE_FRONTMATTER_REGEX = /(?:^|\n)---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/m;
const HIGHLIGHT_COMMENT_LINE_REGEX =
  /^[ \t]*(?:\{\/\*-\s*(?:begin|end)\s+(?:focus|highlight|collapse)\s*-\*\/\}|\/\*-\s*(?:begin|end)\s+(?:focus|highlight|collapse)\s*-\*\/|\/\/\/-\s*(?:begin|end)\s+(?:focus|highlight|collapse)\s*-\/\/\/)[ \t]*\r?\n?/gm;
const HIGHLIGHT_COMMENT_INLINE_REGEX =
  /[ \t]*(?:\{\/\*-\s*(?:begin|end)\s+(?:focus|highlight|collapse)\s*-\*\/\}|\/\*-\s*(?:begin|end)\s+(?:focus|highlight|collapse)\s*-\*\/|\/\/\/-\s*(?:begin|end)\s+(?:focus|highlight|collapse)\s*-\/\/\/)/g;
const PROPS_MARKER_REGEX = /[ \t]*\{\.\.\.props\}\/\*\s*PROPS\s*\*\/|[ \t]*\/\*\s*PROPS\s*\*\//g;
const PARCEL_URL_IMPORT_REGEX =
  /^[ \t]*import\s+([\w$]+)\s+from\s+['"]url:[^'"]+['"];?[ \t]*\r?\n?/gm;
const STATELY_HOOK_SLUGS = new Set(['useAsyncList', 'useListData', 'useTreeData']);

function cleanCodeSnippet(raw) {
  let code = raw || '';
  let urlImports = [];
  code = code.replace(PARCEL_URL_IMPORT_REGEX, (_full, ident) => {
    urlImports.push(ident);
    return '';
  });
  for (let ident of urlImports) {
    code = code.replace(
      new RegExp(`\\bsrc=\\{${ident}\\}`, 'g'),
      'src="https://example.com/image.png"'
    );
  }
  return code
    .replace(HIGHLIGHT_COMMENT_LINE_REGEX, '')
    .replace(HIGHLIGHT_COMMENT_INLINE_REGEX, '')
    .replace(PROPS_MARKER_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getJsxAttrString(node, attrName) {
  let attr = node.attributes?.find(a => a.name === attrName);
  if (!attr) {
    return null;
  }
  if (typeof attr.value === 'string') {
    return attr.value;
  }
  return attr.value?.value ?? null;
}

/**
 * Converts a docs playground `initialProps={{...}}` object into JSX attribute strings, mirroring
 * how the docs site renders `/* PROPS *\/` (`CodeProps` in VisualExampleClient). String `children`
 * is returned separately. Dynamic values (identifiers, calls) can't be rendered statically and are
 * skipped.
 */
export function parseInitialProps(initialPropsExpr, propsObject = null) {
  let attrs = [];
  let childrenText = null;
  if (!initialPropsExpr.startsWith('{') || !initialPropsExpr.endsWith('}')) {
    return {attrs, childrenText};
  }
  try {
    let sf = ts.createSourceFile(
      'example.tsx',
      `const __p = (${initialPropsExpr});`,
      ts.ScriptTarget.Latest
    );
    let stmt = sf.statements[0];
    let decl = ts.isVariableStatement(stmt) ? stmt.declarationList.declarations[0] : null;
    let init = decl?.initializer;
    if (init && ts.isParenthesizedExpression(init)) {
      init = init.expression;
    }
    if (!init || !ts.isObjectLiteralExpression(init)) {
      return {attrs, childrenText};
    }
    if (propsObject) {
      // e.g. `propsObject="layoutOptions"` renders `layoutOptions={{rowSize: 32, gap: 4}}`
      let compact = init.getText(sf).replace(/\s+/g, ' ').trim();
      return {attrs: [`${propsObject}={${compact}}`], childrenText};
    }
    for (let prop of init.properties) {
      if (!ts.isPropertyAssignment(prop)) {
        continue;
      }
      let propName =
        ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null;
      if (!propName) {
        continue;
      }
      let val = prop.initializer;
      if (propName === 'children') {
        if (ts.isStringLiteral(val)) {
          childrenText = val.text;
        }
      } else if (ts.isStringLiteral(val) || ts.isNoSubstitutionTemplateLiteral(val)) {
        attrs.push(`${propName}=${JSON.stringify(val.text)}`);
      } else if (val.kind === ts.SyntaxKind.TrueKeyword) {
        attrs.push(propName);
      } else if (val.kind === ts.SyntaxKind.FalseKeyword) {
        attrs.push(`${propName}={false}`);
      } else if (
        ts.isNumericLiteral(val) ||
        (ts.isPrefixUnaryExpression(val) && ts.isNumericLiteral(val.operand))
      ) {
        attrs.push(`${propName}={${val.getText(sf)}}`);
      } else if (ts.isArrayLiteralExpression(val) || ts.isObjectLiteralExpression(val)) {
        let compact = val.getText(sf).replace(/\s+/g, ' ').trim();
        if (compact.length <= 80) {
          attrs.push(`${propName}={${compact}}`);
        }
      }
    }
  } catch {
    // Unparseable initialProps: render no props, like a bare playground.
  }
  return {attrs, childrenText};
}

/** Extracts the balanced `{...}` value of a `name={...}` attribute from a code fence meta string. */
function getMetaBraceAttr(metaStr, attrName) {
  let start = metaStr.search(new RegExp(`(?:^|\\s)${attrName}=\\{`));
  if (start < 0) {
    return null;
  }
  let open = metaStr.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < metaStr.length; i++) {
    if (metaStr[i] === '{') {
      depth++;
    } else if (metaStr[i] === '}') {
      depth--;
      if (depth === 0) {
        return metaStr.slice(open + 1, i).trim();
      }
    }
  }
  return null;
}

const PROPS_MARKER_REGEX_SOURCE = String.raw`(\{\.\.\.props\}[ \t]*)?\/\*\s*PROPS\s*\*\/`;

/** Returns the source of the JSX opening tag that contains `index` (from `<` to its closing `>`). */
function enclosingOpeningTag(code, index) {
  let start = code.lastIndexOf('<', index);
  let depth = 0;
  for (let i = index; i < code.length; i++) {
    let ch = code[i];
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
    } else if (ch === '>' && depth === 0) {
      return code.slice(Math.max(start, 0), i + 1);
    }
  }
  return code.slice(Math.max(start, 0));
}

/**
 * Fills a playground example's `/* PROPS *\/` marker with its `initialProps`, so extracted examples
 * keep required props (e.g. AlertDialog `title`) and accessible labels (e.g. ComboBox `label`) that
 * the docs site injects at render time. Also inlines `{props.children}` when initialProps has
 * string children. Props the element already sets explicitly are not duplicated, and a
 * `{...props}` spread is kept only when the example declares a `props` parameter.
 */
export function inlinePlaygroundProps(code, metaStr) {
  let markerRegex = new RegExp(PROPS_MARKER_REGEX_SOURCE, 'g');
  if (!markerRegex.test(code)) {
    return code;
  }
  let propsObjectMatch = (metaStr || '').match(/propsObject="([\w$]+)"/);
  let {attrs, childrenText} = parseInitialProps(
    getMetaBraceAttr(metaStr || '', 'initialProps') || '',
    propsObjectMatch?.[1] || null
  );
  let hasPropsParam = /\(\s*props\s*[,:)]/.test(code);

  let out = '';
  let last = 0;
  markerRegex.lastIndex = 0;
  let match;
  while ((match = markerRegex.exec(code)) !== null) {
    let markerStart = match.index;
    let markerEnd = markerStart + match[0].length;
    let tag = enclosingOpeningTag(code, markerStart).replace(match[0], '');
    let elementAttrs = attrs.filter(attr => {
      let name = attr.match(/^[\w$-]+/)?.[0];
      return !name || !new RegExp(`(^|[\\s{])${name.replace(/\$/g, '\\$')}=`).test(tag);
    });
    let spread = match[1] && hasPropsParam ? ['{...props}'] : [];
    let items = [...spread, ...elementAttrs];

    let lineStart = code.lastIndexOf('\n', markerStart - 1) + 1;
    let lineEndIdx = code.indexOf('\n', markerEnd);
    let lineEnd = lineEndIdx === -1 ? code.length : lineEndIdx;
    let before = code.slice(lineStart, markerStart);
    let after = code.slice(markerEnd, lineEnd);
    if (/^[ \t]*$/.test(before) && /^[ \t]*$/.test(after)) {
      // Marker on its own line: one attribute per line at the marker's indentation, or drop the line.
      out += code.slice(last, lineStart);
      out += items.map(item => `${before}${item}`).join('\n');
      if (items.length === 0) {
        last = lineEndIdx === -1 ? code.length : lineEndIdx + 1;
        continue;
      }
      last = lineEnd;
    } else {
      // Inline marker, e.g. `<ComboBox/* PROPS */>` or `<Sheet {...props}/* PROPS */>`.
      let text = items.map(item => ` ${item}`).join('');
      if (/[ \t]$/.test(code.slice(last, markerStart))) {
        text = text.trimStart();
        if (text && /^[^ \t>/]/.test(after)) {
          text += ' ';
        }
      }
      out += code.slice(last, markerStart) + text;
      last = markerEnd;
    }
  }
  out += code.slice(last);
  if (childrenText !== null) {
    out = out.replace(/\{props\.children\}/g, childrenText);
  }
  return out;
}

function synthesizeVisualExampleNodes(node, defaultPackageName, supportsSubpathExports) {
  let compExpr = (getJsxAttrString(node, 'component') || '').trim();
  let explicitName = (getJsxAttrString(node, 'name') || '').trim();
  let componentName = explicitName || (/^[A-Z][\w$]*$/.test(compExpr) ? compExpr : '');
  if (!componentName) {
    return [];
  }

  let importSource =
    (getJsxAttrString(node, 'importSource') || '').trim() ||
    (supportsSubpathExports && /^[A-Z]/.test(componentName)
      ? `${defaultPackageName}/${componentName}`
      : defaultPackageName);

  let {attrs: jsxProps, childrenText} = parseInitialProps(
    (getJsxAttrString(node, 'initialProps') || '').trim()
  );

  let propsSuffix = jsxProps.length > 0 ? ` ${jsxProps.join(' ')}` : '';
  let jsxTag =
    childrenText !== null
      ? `<${componentName}${propsSuffix}>${childrenText}</${componentName}>`
      : `<${componentName}${propsSuffix} />`;

  return [
    {
      type: 'code',
      lang: 'tsx',
      meta: null,
      value: `import {${componentName}} from '${importSource}';\n\n${jsxTag}`
    }
  ];
}

function rewriteDocHrefToCliId(rawHref, currentLibrary, currentSlug) {
  if (!rawHref || /^(?:https?:|mailto:|tel:|\/\/|#)/i.test(rawHref)) {
    return rawHref;
  }

  let hashIdx = rawHref.indexOf('#');
  let hash = hashIdx >= 0 ? rawHref.slice(hashIdx) : '';
  let beforeHash = hashIdx >= 0 ? rawHref.slice(0, hashIdx) : rawHref;
  let queryIdx = beforeHash.indexOf('?');
  let pathPart = (queryIdx >= 0 ? beforeHash.slice(0, queryIdx) : beforeHash).trim();
  if (!pathPart) {
    return rawHref;
  }

  let targetLibrary = currentLibrary;
  let explicitPrefixMatch = pathPart.match(
    /^(s2|rac|react-aria|react-stately|internationalized):(.*)$/i
  );
  if (explicitPrefixMatch) {
    let prefix = explicitPrefixMatch[1].toLowerCase();
    pathPart = explicitPrefixMatch[2].replace(/^\/+/, '');
    if (!pathPart) {
      return prefix === 'react-aria' ? 'rac:getting-started' : `${prefix}:getting-started`;
    }
    targetLibrary = prefix === 'react-aria' ? 'rac' : prefix;
  }

  pathPart = pathPart.replace(/\.(?:html|mdx?)$/i, '');

  if (
    /^(?:blog|releases)(?:\/|$)/i.test(pathPart) ||
    /\.(?:png|jpe?g|gif|svg|webp|avif|pdf|css|js|ts|tsx|json)$/i.test(pathPart)
  ) {
    return rawHref;
  }

  let resolvedSlug = pathPart.replace(/^\/+/, '');
  if (pathPart.startsWith('./') || pathPart.startsWith('../')) {
    let baseDir = path.posix.dirname(currentSlug);
    resolvedSlug = path.posix
      .normalize(baseDir === '.' ? pathPart : path.posix.join(baseDir, pathPart))
      .replace(/^\.\//, '');
  }

  let leaf = path.posix.basename(resolvedSlug);
  if ((targetLibrary === 'rac' || targetLibrary === 'react-aria') && /^use[A-Z]/.test(leaf)) {
    targetLibrary = STATELY_HOOK_SLUGS.has(leaf) ? 'react-stately' : 'react-aria';
  }

  return `${targetLibrary}:${resolvedSlug}${hash}`;
}

export function parseSimpleYamlFrontmatter(yamlBlock) {
  let meta = {keywords: [], category: null, type: null};
  if (!yamlBlock) {
    return meta;
  }
  try {
    let {data} = matter(`---\n${yamlBlock}\n---\n`);
    if (Array.isArray(data?.keywords)) {
      meta.keywords = data.keywords.map(k => String(k).trim()).filter(Boolean);
    } else if (typeof data?.keywords === 'string') {
      meta.keywords = data.keywords
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    }
    if (typeof data?.category === 'string' && data.category.trim()) {
      meta.category = data.category.trim();
    }
    if (typeof data?.type === 'string' && data.type.trim()) {
      meta.type = data.type.trim();
    }
  } catch {
    // Ignore non-YAML blocks (e.g. horizontal rules).
  }
  return meta;
}

export function parseEsmMetadata(rawMdx) {
  let tags = [];
  let section = null;
  let description = null;

  let tagsMatch = rawMdx.match(/export\s+const\s+tags\s*=\s*\[([^\]]*)\]/m);
  if (tagsMatch) {
    tags = tagsMatch[1]
      .split(',')
      .map(s => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
  }
  let secMatch = rawMdx.match(/export\s+const\s+section\s*=\s*['"]([^'"]+)['"]/m);
  if (secMatch) {
    section = secMatch[1].trim();
  }
  let descMatch = rawMdx.match(
    /export\s+const\s+description\s*=\s*("(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*')/
  );
  if (descMatch) {
    let source = ts.createSourceFile('description.ts', descMatch[1], ts.ScriptTarget.Latest);
    let statement = source.statements[0];
    if (ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression)) {
      description = statement.expression.text.trim();
    }
  }

  let docsImports = new Map();
  let importRe = /import\s+([\w$]+)\s+from\s+['"]docs:([^'"]+)['"]/g;
  let match;
  while ((match = importRe.exec(rawMdx)) !== null) {
    docsImports.set(match[1], match[2]);
  }

  return {tags, section, description, docsImports};
}

function getPackageRootExports(ctx, packageName) {
  ctx.rootExportsCache ??= new Map();
  if (ctx.rootExportsCache.has(packageName)) {
    return ctx.rootExportsCache.get(packageName);
  }
  let names = null;
  let pkgMeta = ctx.packagesByName?.get(packageName);
  if (pkgMeta?.entry && ctx.project) {
    let sf =
      ctx.project.getSourceFile(pkgMeta.entry) ||
      ctx.project.addSourceFileAtPathIfExists(pkgMeta.entry);
    if (sf) {
      names = new Set(sf.getExportedDeclarations().keys());
    }
  }
  ctx.rootExportsCache.set(packageName, names);
  return names;
}

/**
 * Picks the public package a documented export should be imported from. Prefers the page's own
 * package when it exports the name (e.g. `useAsyncList` from `@react-spectrum/s2`), otherwise the
 * umbrella package of the docs source (e.g. `useComboBoxState`, documented via
 * `docs:@react-stately/combobox`, comes from `react-stately` rather than `react-aria`).
 */
export function resolvePublicImportSource(ctx, exportName, docsPackageName, defaultPackageName) {
  let umbrella = /^@react-stately\//.test(docsPackageName)
    ? 'react-stately'
    : /^@react-aria\//.test(docsPackageName)
      ? 'react-aria'
      : docsPackageName;
  for (let candidate of [defaultPackageName, umbrella]) {
    if (candidate && getPackageRootExports(ctx, candidate)?.has(exportName)) {
      return candidate;
    }
  }
  return defaultPackageName;
}

export function getReactAriaPageLibrary(rawMdx, pageName, slug) {
  let {docsImports} = parseEsmMetadata(rawMdx);
  if (/^use[A-Z]/.test(pageName)) {
    // A page may document several related hooks from both libraries. Use the
    // package of the export that matches the page name.
    for (let [, alias, exportName] of rawMdx.matchAll(/([\w$]+)\.exports\.([\w$]+)/g)) {
      let pkg = docsImports.get(alias);
      if (exportName === pageName && pkg) {
        return /^(?:@react-stately\/|react-stately(?:\/|$))/.test(pkg)
          ? 'react-stately'
          : 'react-aria';
      }
    }
    return 'react-aria';
  }

  // Component testing guides import `@react-aria/test-utils` but belong under RAC.
  if (pageName === 'testing' || slug.endsWith('/testing')) {
    return 'rac';
  }

  let docPackages = [...docsImports.values()].filter(pkg => pkg !== '@react-aria/test-utils');
  if (docPackages.some(pkg => /^react-aria-components(?:\/|$)/.test(pkg))) {
    return 'rac';
  }
  let hasStately = docPackages.some(pkg => /^(?:@react-stately\/|react-stately(?:\/|$))/.test(pkg));
  let hasAria = docPackages.some(pkg => /^(?:@react-aria\/|react-aria(?:\/|$))/.test(pkg));
  if (hasStately && !hasAria) {
    return 'react-stately';
  }
  if (hasAria) {
    return 'react-aria';
  }
  return 'rac';
}

export function classifyHeadingCategory(heading, slug) {
  let h = heading.toLowerCase();
  if (slug === 'styling' || slug === 'style-macro') {
    return 'styling';
  }
  if (
    h === 'props' ||
    h === 'api' ||
    h === 'events' ||
    h === 'render props' ||
    h === 'methods' ||
    h === 'properties' ||
    h === 'return value' ||
    h === 'parameters' ||
    h.endsWith(' props')
  ) {
    return 'api';
  }
  if (
    h.includes('accessib') ||
    h.includes('labeling') ||
    h.includes('keyboard') ||
    h.includes('aria') ||
    h.includes('internationalization')
  ) {
    return 'accessibility';
  }
  if (
    h.includes('styl') ||
    h.includes('tailwind') ||
    h.includes('vanilla css') ||
    h.includes('customiz') ||
    h.includes('css')
  ) {
    return 'styling';
  }
  if (h.includes('test')) {
    return 'testing';
  }
  return 'usage';
}

export function slugifyHeading(heading) {
  return (
    heading
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-') || 'overview'
  );
}

function extractFencedCodeBlocks(markdown) {
  let lines = markdown.split(/\r?\n/);
  let blocks = [];
  let activeFence = null;
  let currentBlock = [];

  for (let line of lines) {
    if (!activeFence) {
      let openMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (openMatch) {
        activeFence = {char: openMatch[1][0], length: openMatch[1].length};
        currentBlock = [line];
      }
    } else {
      currentBlock.push(line);
      let closeMatch = new RegExp(`^ {0,3}${activeFence.char}{${activeFence.length},}\\s*$`).exec(
        line
      );
      if (closeMatch) {
        blocks.push(currentBlock.join('\n'));
        activeFence = null;
        currentBlock = [];
      }
    }
  }
  if (activeFence && currentBlock.length > 0) {
    blocks.push(currentBlock.join('\n'));
  }
  return blocks.join('\n\n');
}

/**
 * Splits Markdown into heading-delimited sections (`##` / `###`) while respecting fenced code
 * blocks (` ``` ` / `~~~`) so `#` comments inside code samples are never mistaken for headings.
 */
export function splitMarkdownIntoHeadingSections(markdown, options = {}) {
  let {
    defaultTitle = 'Overview',
    firstH1Only = false,
    categoryForHeading = heading => classifyHeadingCategory(heading, ''),
    shouldIncludeSection = () => true
  } = options;

  let title = defaultTitle;
  let foundH1 = false;
  let sections = [];
  let currentHeading = 'Overview';
  let currentLevel = 2;
  let currentLines = [];

  const flushSection = () => {
    let body = currentLines.join('\n').trim();
    currentLines = [];
    if (!body) {
      return;
    }
    let category = categoryForHeading(currentHeading);
    if (!shouldIncludeSection({heading: currentHeading, level: currentLevel, category, body})) {
      return;
    }
    sections.push({
      id: slugifyHeading(currentHeading),
      category,
      heading: currentHeading,
      level: currentLevel,
      markdown: body,
      examplesMarkdown: extractFencedCodeBlocks(body)
    });
  };

  let activeFence = null;
  const updateFenceState = line => {
    let fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (!fenceMatch) {
      return false;
    }
    let marker = fenceMatch[1];
    if (!activeFence) {
      activeFence = {char: marker[0], length: marker.length};
      return true;
    }
    if (
      marker[0] === activeFence.char &&
      marker.length >= activeFence.length &&
      /^\s*$/.test(line.slice(fenceMatch[0].length))
    ) {
      activeFence = null;
      return true;
    }
    return false;
  };

  for (let line of markdown.split(/\r?\n/)) {
    if (updateFenceState(line) || activeFence) {
      currentLines.push(line);
      continue;
    }
    if (!firstH1Only || !foundH1) {
      let h1 = line.match(/^#\s+(.+)$/);
      if (h1) {
        title = h1[1].trim();
        foundH1 = true;
        continue;
      }
    }
    let hMatch = line.match(/^(#{2,3})\s+(.+)$/);
    if (hMatch) {
      flushSection();
      currentLevel = hMatch[1].length;
      currentHeading = hMatch[2].trim();
      continue;
    }
    currentLines.push(line);
  }
  flushSection();

  // Disambiguate duplicate section IDs at snapshot build time so selectors are unique.
  let counts = new Map();
  let occurrences = new Map();
  for (let sec of sections) {
    counts.set(sec.id, (counts.get(sec.id) ?? 0) + 1);
  }
  for (let sec of sections) {
    if ((counts.get(sec.id) ?? 0) > 1) {
      let occurrence = (occurrences.get(sec.id) ?? 0) + 1;
      occurrences.set(sec.id, occurrence);
      sec.id = `${sec.id}#${occurrence}`;
    }
  }

  return {title, sections};
}

/**
 * Converts MDX AST (from either s2-docs or pre-s2-docs legacy docs) into structured prose+code
 * sections and collects referenced TypeScript export names.
 */
export function parseMdxIntoStructuredDoc({
  ctx,
  rawMdx,
  filePath,
  slug,
  library,
  defaultPackageName,
  supportsSubpathExports
}) {
  let content = rawMdx.replace(LICENSE_COMMENT_REGEX, '');

  // Extract mid-file or top-of-file YAML frontmatter (`category`, `keywords`, `type`)
  let frontmatter = {keywords: [], category: null, type: null};
  let fmMatch = content.match(MID_FILE_FRONTMATTER_REGEX);
  if (fmMatch) {
    frontmatter = parseSimpleYamlFrontmatter(fmMatch[1]);
    content = content.replace(MID_FILE_FRONTMATTER_REGEX, '\n');
  }

  let esmMeta = parseEsmMetadata(content);
  let referencedExports = [];
  let seenExports = new Set();
  const recordExport = (name, pkgOverride) => {
    if (!name || seenExports.has(`${pkgOverride || defaultPackageName}:${name}`)) {
      return;
    }
    seenExports.add(`${pkgOverride || defaultPackageName}:${name}`);
    referencedExports.push({name, pkgName: pkgOverride || defaultPackageName});
  };

  // Detect `<PropTable component={docs.exports.X} />`, `<InterfaceType ... />`, `<FunctionAPI ... />`, `<ClassAPI ... />`, `<HeaderInfo componentNames={[...]} />`
  let propTableRe =
    /<(?:PropTable|FunctionJSDoc|ComponentJSDoc)\b[^>]*?(?:component|function)=\{([\w$]+)\.exports\.([\w$]+)\}/g;
  let m;
  while ((m = propTableRe.exec(content)) !== null) {
    let pkg = esmMeta.docsImports.get(m[1]) || defaultPackageName;
    recordExport(m[2], pkg);
  }
  let stateTableRe =
    /<StateTable\b[^>]*?properties=\{([\w$]+)\.exports\.([\w$]+)RenderProps\.properties\}/g;
  while ((m = stateTableRe.exec(content)) !== null) {
    let pkg = esmMeta.docsImports.get(m[1]) || defaultPackageName;
    recordExport(m[2], pkg);
  }
  let headerNamesRe = /componentNames=\{\[([^\]]+)\]\}/g;
  while ((m = headerNamesRe.exec(content)) !== null) {
    let names = m[1]
      .split(',')
      .map(s => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
    for (let n of names) {
      recordExport(n, defaultPackageName);
    }
  }

  // Also ensure the page's primary PascalCase / camelCase identifier is recorded if it matches an export
  let baseSlug = path.posix.basename(slug);

  // Strip `<details>...Show CSS...</details>` blocks in legacy MDX so CSS walls don't bloat usage tokens
  content = content.replace(/<details>\s*<summary[\s\S]*?Show CSS[\s\S]*?<\/details>/g, '');

  // Transform MDX AST into clean Markdown without inline PropTables (since API is structured in `exports` IR!)
  let pageDescription = esmMeta.description || '';
  let anatomyTagNames = new Set();

  const starterCodeNodes = expression => {
    const files = [...expression.matchAll(/['"]([^'"]+\.tsx)['"]/g)].map(match => match[1]);
    return files.flatMap(file => {
      const absolutePath = path.join(ctx.targetRoot, file);
      if (!fs.existsSync(absolutePath)) {
        return [];
      }
      const code = fs
        .readFileSync(absolutePath, 'utf8')
        .replace(/^\s*import\s+['"][^'"]+\.css['"];?\s*$/gm, '')
        .trim();
      return [
        {type: 'code', lang: 'tsx', meta: null, value: `// Starter wrapper (${file}):\n${code}`}
      ];
    });
  };

  const remarkCleanMdx = () => tree => {
    // Remove ESM imports/exports
    tree.children = tree.children.filter(n => n.type !== 'mdxjsEsm');

    visit(tree, (node, index, parent) => {
      if (!parent || typeof index !== 'number') {
        return;
      }

      if (node.type === 'link' && typeof node.url === 'string') {
        node.url = rewriteDocHrefToCliId(node.url, library, slug);
        return;
      }

      if (node.type === 'code') {
        let metaStr = node.meta || '';
        let codeVal = cleanCodeSnippet(inlinePlaygroundProps(node.value || '', metaStr));
        if (metaStr.includes('hidden')) {
          parent.children.splice(index, 1);
          return index;
        }
        if (/^\s*links=\{\{/.test(metaStr)) {
          for (let tagMatch of codeVal.matchAll(/<([A-Z][\w$]*)\b/g)) {
            anatomyTagNames.add(tagMatch[1]);
          }
        }
        node.value = codeVal;
        node.meta = '';
        return;
      }

      if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') {
        let elName = node.name || '';

        if (['FunctionAPI', 'FunctionAPIGroup', 'InterfaceType', 'ClassAPI'].includes(elName)) {
          for (const attr of node.attributes || []) {
            const expression =
              typeof attr.value === 'string' ? attr.value : attr.value?.value || '';
            for (const match of expression.matchAll(/([\w$]+)\.exports\.([\w$]+)/g)) {
              recordExport(match[2], esmMeta.docsImports.get(match[1]) || defaultPackageName);
            }
          }
        }

        if (elName === 'InstallCommand') {
          let pkg = (getJsxAttrString(node, 'pkg') || '').trim();
          if (pkg) {
            parent.children[index] = {
              type: 'code',
              lang: 'sh',
              meta: null,
              value: `npm install ${pkg}`
            };
            return;
          }
        }

        if (elName === 'Link') {
          let rawHref = (getJsxAttrString(node, 'href') || '').trim();
          let linkChildren = (node.children || []).filter(c => c.type !== 'mdxjsEsm');
          if (rawHref && linkChildren.length > 0) {
            parent.children[index] = {
              type: 'link',
              url: rewriteDocHrefToCliId(rawHref, library, slug),
              children: linkChildren
            };
            return;
          }
        }

        if (elName === 'VisualExample') {
          const files = node.attributes?.find(attr => attr.name === 'files');
          const fileNodes = starterCodeNodes(files?.value?.value || '');
          const replacementNodes =
            fileNodes.length > 0
              ? fileNodes
              : synthesizeVisualExampleNodes(node, defaultPackageName, supportsSubpathExports);
          parent.children.splice(index, 1, ...replacementNodes);
          return index;
        }

        if (elName === 'PageDescription') {
          let exprChild = node.children?.find(
            c => c.type === 'mdxFlowExpression' || c.type === 'mdxTextExpression'
          );
          let dm = exprChild?.value.match(/([\w$]+)\.exports\.([\w$]+)\.description/);
          let expIr = dm
            ? extractExportIR(
                ctx,
                esmMeta.docsImports.get(dm[1]) || defaultPackageName,
                dm[2],
                library
              )
            : null;
          if (expIr?.description) {
            pageDescription = pageDescription || expIr.description;
            parent.children[index] = {
              type: 'paragraph',
              children: [{type: 'text', value: expIr.description}]
            };
            return;
          }
          let textChildren = (node.children || []).filter(c => c.type !== 'mdxjsEsm');
          if (textChildren.length > 0) {
            parent.children.splice(index, 1, ...textChildren);
            return index;
          }
          parent.children.splice(index, 1);
          return index;
        }

        if (elName === 'InlineAlert') {
          let variantAttr = node.attributes?.find(a => a.name === 'variant');
          let label = variantAttr?.value === 'notice' ? 'Important' : 'Note';
          let blockChildren = [];
          const collectAlertNodes = nodes => {
            for (let child of nodes || []) {
              if (!child || child.type === 'mdxjsEsm') {
                continue;
              }
              if (
                (child.type === 'mdxJsxFlowElement' || child.type === 'mdxJsxTextElement') &&
                (child.name === 'Heading' || child.name === 'Content')
              ) {
                let inner = (child.children || []).filter(c => c.type !== 'mdxjsEsm');
                if (child.name === 'Heading' && inner.length > 0) {
                  let inlineNodes =
                    inner.length === 1 && inner[0].type === 'paragraph' ? inner[0].children : inner;
                  blockChildren.push({
                    type: 'paragraph',
                    children: [{type: 'strong', children: inlineNodes}]
                  });
                } else {
                  let startLen = blockChildren.length;
                  collectAlertNodes(inner);
                  // Ensure Content text doesn't get merged onto the Heading paragraph
                  if (startLen === blockChildren.length && inner.length > 0) {
                    blockChildren.push({type: 'paragraph', children: inner});
                  }
                }
              } else if (
                child.type === 'paragraph' &&
                child.children?.some(
                  c =>
                    (c.type === 'mdxJsxTextElement' || c.type === 'mdxJsxFlowElement') &&
                    (c.name === 'Heading' || c.name === 'Content')
                )
              ) {
                collectAlertNodes(child.children);
              } else if (
                child.type === 'paragraph' ||
                child.type === 'list' ||
                child.type === 'code' ||
                child.type === 'blockquote'
              ) {
                blockChildren.push(child);
              } else if (
                child.type === 'text' ||
                child.type === 'inlineCode' ||
                child.type === 'strong' ||
                child.type === 'emphasis' ||
                child.type === 'link'
              ) {
                if (child.type === 'text' && !child.value.trim()) {
                  continue;
                }
                let last = blockChildren[blockChildren.length - 1];
                let isHeadingPara =
                  last?.type === 'paragraph' &&
                  last.children.length === 1 &&
                  last.children[0].type === 'strong';
                if (last && last.type === 'paragraph' && !isHeadingPara) {
                  last.children.push(child);
                } else {
                  blockChildren.push({type: 'paragraph', children: [child]});
                }
              }
            }
          };
          collectAlertNodes(node.children);
          if (blockChildren.length > 0 && blockChildren[0].type === 'paragraph') {
            let firstChild = blockChildren[0].children[0];
            if (firstChild?.type === 'strong') {
              firstChild.children.unshift({type: 'text', value: `${label}: `});
            } else {
              blockChildren[0].children.unshift(
                {type: 'strong', children: [{type: 'text', value: `${label}:`}]},
                {type: 'text', value: ' '}
              );
            }
          } else {
            blockChildren.unshift({
              type: 'paragraph',
              children: [{type: 'strong', children: [{type: 'text', value: `${label}:`}]}]
            });
          }
          parent.children[index] = {
            type: 'blockquote',
            children: blockChildren
          };
          return;
        }

        if (elName === 'TypeLink') {
          let typeAttr = node.attributes?.find(a => a.name === 'type');
          let expr = typeAttr?.value?.value || '';
          let tm = expr.match(/\.exports\.([\w$]+)/);
          let typeLabel = tm ? tm[1] : 'object';
          parent.children[index] = {type: 'inlineCode', value: typeLabel};
          return;
        }

        if (elName === 'S2StyleProperties') {
          let propAttr = node.attributes?.find(a => a.name === 'properties');
          let expr = propAttr?.value?.value || '';
          let propsList = [...expr.matchAll(/['"]([\w-]+)['"]/g)].map(x => x[1]);
          if (propsList.length > 0) {
            let inlineChildren = [
              {type: 'text', value: 'Supported '},
              {type: 'inlineCode', value: 'styles'},
              {type: 'text', value: ' properties: '}
            ];
            for (let i = 0; i < propsList.length; i++) {
              if (i > 0) {
                inlineChildren.push({type: 'text', value: ', '});
              }
              inlineChildren.push({type: 'inlineCode', value: propsList[i]});
            }
            inlineChildren.push({type: 'text', value: '.'});
            parent.children[index] = {
              type: 'paragraph',
              children: inlineChildren
            };
            return;
          }
        }

        if (elName === 'ExampleSwitcher') {
          // Keep only the first example child inside ExampleSwitcher to avoid duplicating Vanilla CSS + Tailwind walls,
          // and inline referenced `.tsx` starter wrapper files (skipping `.css`) so agents see real `react-aria-components` primitives!
          let innerElements = (node.children || []).filter(c => c.type !== 'mdxjsEsm');
          let firstChild = innerElements[0];
          let replacements = firstChild ? [firstChild] : [];
          let filesAttrMatch =
            firstChild?.type === 'code' && typeof firstChild.meta === 'string'
              ? firstChild.meta.match(/files=\{\[([^\]]+)\]\}/)
              : null;
          replacements.push(...starterCodeNodes(filesAttrMatch?.[1] || ''));
          parent.children.splice(index, 1, ...replacements);
          return index;
        }

        // Remove interactive/API-table JSX nodes (`PropTable`, `StateTable`, `HeaderInfo`, `Anatomy`, `StarterKits`, etc.)
        // because structured API tables are rendered deterministically from `exports` IR!
        parent.children.splice(index, 1);
        return index;
      }

      if (node.type === 'mdxFlowExpression' || node.type === 'mdxTextExpression') {
        parent.children.splice(index, 1);
        return index;
      }
    });
  };

  let mdText = '';
  try {
    let processor = unified().use(remarkParse).use(remarkMdx).use(remarkCleanMdx);
    let tree = processor.parse({value: content, path: filePath});
    let transformed = processor.runSync(tree);
    mdText = toMarkdown(transformed, {
      fences: true,
      bullet: '-',
      listItemIndent: 'one',
      extensions: mdxToMarkdown.extensions
    });
  } catch {
    // Fallback regex strip if an exotic historical MDX construct fails strict remark-mdx parsing
    mdText = cleanCodeSnippet(
      content
        .replace(/^import\s+.*$/gm, '')
        .replace(/^export\s+.*$/gm, '')
        .replace(/<[A-Z][\w.]*(?:\s[^>]*)?\/>/g, '')
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (full, text, href) => {
          let rewritten = rewriteDocHrefToCliId(href, library, slug);
          return rewritten === href ? full : `[${text}](${rewritten})`;
        })
    );
  }

  let {title: pageTitle, sections} = splitMarkdownIntoHeadingSections(mdText, {
    defaultTitle: baseSlug,
    firstH1Only: false,
    categoryForHeading: heading => classifyHeadingCategory(heading, slug),
    shouldIncludeSection: ({heading, category, body}) => {
      // Skip empty API headings whose <PropTable> was extracted into `exports`
      if (category === 'api' && body.length < 20 && !body.includes('```')) {
        return false;
      }
      // Skip redundant starter CSS/Tailwind boilerplate sections on RAC component pages unless explicitly styling
      if (
        library === 'rac' &&
        (heading.toLowerCase() === 'tailwind example' || heading.endsWith('.css'))
      ) {
        return false;
      }
      return true;
    }
  });

  if (!pageDescription && sections.length > 0) {
    let firstPara = sections[0].markdown
      .split(/\n\n/)
      .map(s => s.trim())
      .find(s => s && !s.startsWith('```') && !s.startsWith('>') && !s.startsWith('|'));
    if (firstPara) {
      pageDescription = firstPara.replace(/\s+/g, ' ').slice(0, 280);
    }
  }

  // Extract structured exports from TypeScript in targetRoot
  if (
    /^[A-Za-z][\w$]*$/.test(baseSlug) &&
    baseSlug !== 'index' &&
    !referencedExports.some(ref => ref.name === baseSlug)
  ) {
    recordExport(baseSlug, defaultPackageName);
  }
  let exportsIR = [];
  // Public package each documented export is imported from (e.g. `useComboBoxState`, documented
  // via `docs:@react-stately/combobox`, comes from `react-stately`, not the page's `react-aria`).
  let exportImportSources = new Map();
  for (let ref of referencedExports) {
    let exp = extractExportIR(ctx, ref.pkgName, ref.name, library);
    if (exp) {
      exportsIR.push(exp);
      exportImportSources.set(
        exp.name,
        resolvePublicImportSource(ctx, exp.name, ref.pkgName, defaultPackageName)
      );
    }
  }

  let kind = 'component';
  if (/^use[A-Z]/.test(baseSlug)) {
    kind = 'hook';
  } else if (
    esmMeta.section?.toLowerCase() === 'guides' ||
    frontmatter.category === 'Concepts' ||
    /^[a-z]/.test(baseSlug)
  ) {
    kind = slug === 'style-macro' ? 'tokens' : 'guide';
  }

  // Extract canonical import statements from code examples in this targetRoot MDX (version-accurate!).
  // On component pages, keep documented exports PLUS essential companion sub-components used in the
  // page's API anatomy blocks (including child headings under `## API`) or its primary example's
  // package import (e.g. Dialog slots like ButtonGroup/Heading/Header/Content/Footer/CustomDialog,
  // or RAC Label/Group/Input/Button/Popover/ListBox/ModalOverlay/Dialog), while dropping unrelated
  // cross-component example imports (like Avatar in ComboBox).
  // On guide pages (e.g. `rac:styling`), only keep macro imports (`with {type: 'macro'}`) so
  // unrelated animation/example component imports are not scraped onto the guide header.
  let documentedExportNames = new Set(exportsIR.map(e => e.name));
  let allowedExportNames = new Set([...documentedExportNames, ...anatomyTagNames]);
  if (kind === 'component') {
    let apiSubtreeLevel = null;
    for (let sec of sections) {
      if (sec.category === 'api') {
        apiSubtreeLevel = sec.level;
      } else if (apiSubtreeLevel !== null && sec.level <= apiSubtreeLevel) {
        apiSubtreeLevel = null;
      }
      if (apiSubtreeLevel !== null) {
        for (let tagMatch of sec.markdown.matchAll(/<([A-Z][\w$]*)\b/g)) {
          anatomyTagNames.add(tagMatch[1]);
          allowedExportNames.add(tagMatch[1]);
        }
      }
    }
    let firstCodeBlock = sections[0]?.markdown.match(/```[a-z]*\n([\s\S]*?)```/)?.[1] || '';
    let primaryImportRe =
      /^import[ \t]+\{([^}]+)\}[ \t]+from[ \t]+['"]([^'"]+)['"](?:[ \t]+with[ \t]+\{[^}]+\})?;?$/gm;
    let pim;
    while ((pim = primaryImportRe.exec(firstCodeBlock)) !== null) {
      let [, specifiers, src] = pim;
      if (src === defaultPackageName || src === `${defaultPackageName}/${baseSlug}`) {
        for (let spec of specifiers.split(',')) {
          let mSpec = spec.trim().match(/^(?:type\s+)?([\w$]+)/);
          if (mSpec) {
            allowedExportNames.add(mSpec[1]);
          }
        }
      }
    }
  }

  let importsBySource = new Map();
  let bindingSources = new Map();
  let importStmtRe =
    /^import[ \t]+\{([^}]+)\}[ \t]+from[ \t]+['"]((?:@react-spectrum\/s2|react-aria-components|react-aria|react-stately|@internationalized\/[\w-]+)(?:\/[\w-]+)?)['"](?:[ \t]+(with[ \t]+\{[^}]+\}))?;?$/gm;
  let im;
  while ((im = importStmtRe.exec(mdText)) !== null) {
    let [, specifiers, source, rawWithClause] = im;
    let withClause = rawWithClause ? rawWithClause.replace(/\s+/g, ' ').trim() : '';
    if (kind === 'guide' && !withClause) {
      continue;
    }
    let isOwnSource =
      source === defaultPackageName || source === `${defaultPackageName}/${baseSlug}`;
    let sourceKey = withClause ? `${source}\0${withClause}` : source;
    if (importsBySource.size >= 6 && !importsBySource.has(sourceKey)) {
      continue;
    }
    let entry = importsBySource.get(sourceKey) || {source, withClause, bindings: new Map()};
    for (let specifier of specifiers.split(',')) {
      let binding = specifier.trim().replace(/\s+/g, ' ');
      let match = binding.match(/^(type )?([\w$]+)(?: as ([\w$]+))?$/);
      if (!match) {
        continue;
      }
      let [, typeOnly, imported] = match;
      if (!withClause) {
        if (isOwnSource) {
          if (allowedExportNames.size > 0 && !allowedExportNames.has(imported)) {
            continue;
          }
        } else if (!documentedExportNames.has(imported)) {
          // Only keep cross-subpath imports (e.g. AlertDialog, FullscreenDialog, CustomDialog on s2:Dialog)
          // when they are documented exports of this page, not incidental secondary example components (e.g. Avatar).
          continue;
        }
      }
      let canonicalBinding = `${typeOnly ? 'type ' : ''}${imported}`;
      let owner = bindingSources.get(imported);
      if (owner && owner !== sourceKey) {
        continue;
      }
      let previous = entry.bindings.get(imported);
      if (!previous || (!typeOnly && previous === `type ${canonicalBinding}`)) {
        entry.bindings.set(imported, canonicalBinding);
      }
      bindingSources.set(imported, sourceKey);
    }
    if (entry.bindings.size > 0) {
      importsBySource.set(sourceKey, entry);
    }
  }

  // On component pages (especially RAC pages whose examples import from vanilla-starter/*),
  // ensure documented exports and API-anatomy companion primitives actually exported by the package
  // are present in `## Imports` using verified subpath or root exports.
  if (kind === 'component' && (anatomyTagNames.size > 0 || documentedExportNames.size > 0)) {
    let pkgMeta = ctx.packagesByName?.get(defaultPackageName);
    if (pkgMeta) {
      let subpathSource =
        supportsSubpathExports && /^[A-Z]/.test(baseSlug)
          ? `${defaultPackageName}/${baseSlug}`
          : null;
      let subpathExports = new Set();
      if (subpathSource) {
        let subpathFile = path.join(pkgMeta.dir, 'exports', `${baseSlug}.ts`);
        let subpathSf =
          ctx.project.getSourceFile(subpathFile) ||
          ctx.project.addSourceFileAtPathIfExists(subpathFile);
        if (subpathSf) {
          for (let symName of subpathSf.getExportedDeclarations().keys()) {
            subpathExports.add(symName);
          }
        }
      }
      let rootExports = new Set();
      let rootSf =
        pkgMeta.entry &&
        (ctx.project.getSourceFile(pkgMeta.entry) ||
          ctx.project.addSourceFileAtPathIfExists(pkgMeta.entry));
      if (rootSf) {
        for (let symName of rootSf.getExportedDeclarations().keys()) {
          rootExports.add(symName);
        }
      }

      let companionCandidates = [...new Set([...documentedExportNames, ...anatomyTagNames])];
      for (let sym of companionCandidates) {
        if (bindingSources.has(sym)) {
          continue;
        }
        let targetSource =
          subpathSource && subpathExports.has(sym)
            ? subpathSource
            : rootExports.has(sym)
              ? defaultPackageName
              : null;
        if (!targetSource) {
          continue;
        }
        let entry = importsBySource.get(targetSource) || {
          source: targetSource,
          withClause: '',
          bindings: new Map()
        };
        entry.bindings.set(sym, sym);
        importsBySource.set(targetSource, entry);
        bindingSources.set(sym, targetSource);
      }
    }
  }

  let imports = [...importsBySource.values()].map(
    ({source, withClause, bindings}) =>
      `import {${[...bindings.values()].join(', ')}} from '${source}'${withClause ? ` ${withClause}` : ''};`
  );

  if (imports.length === 0 && exportsIR.length > 0 && kind !== 'guide') {
    // List the page's own export first, then group the rest by the package they are imported from.
    let mainNames = [...exportsIR]
      .sort((a, b) => Number(b.name === baseSlug) - Number(a.name === baseSlug))
      .slice(0, 4)
      .map(e => e.name);
    let namesBySource = new Map();
    for (let name of mainNames) {
      let source = exportImportSources.get(name) || defaultPackageName;
      if (source === defaultPackageName && supportsSubpathExports && /^[A-Z]/.test(baseSlug)) {
        source = `${defaultPackageName}/${baseSlug}`;
      }
      namesBySource.set(source, [...(namesBySource.get(source) || []), name]);
    }
    for (let [source, names] of namesBySource) {
      imports.push(`import {${names.join(', ')}} from '${source}';`);
    }
  }

  // Synthesize concise version-accurate composition rules
  let compositionRules = [];
  if (library === 's2' && exportsIR.some(e => e.exportKind === 'component')) {
    compositionRules.push(
      supportsSubpathExports
        ? `Import from component subpath \`${defaultPackageName}/${baseSlug}\` (or root \`${defaultPackageName}\`).`
        : `In ${defaultPackageName}@${ctx.packageVersions[defaultPackageName]}, import from root \`${defaultPackageName}\` (component subpath exports were introduced in a later minor release).`
    );
    if (exportsIR[0]?.props.some(p => p.name === 'label')) {
      compositionRules.push(
        'Pass the `label` prop directly to Spectrum 2 field components rather than nesting a child `<Label>` element; use `aria-label` or `aria-labelledby` only when no visible label exists.'
      );
    }
  } else if (library === 'rac' && exportsIR.some(e => e.exportKind === 'component')) {
    compositionRules.push(
      supportsSubpathExports
        ? `Import primitives from \`react-aria-components/${baseSlug}\` or \`react-aria-components\` and compose required child elements explicitly (for example \`<Label>\`, \`<Input>\`, \`<Button>\`, \`<Popover>\`, \`<ListBox>\`).`
        : `Import primitives from \`react-aria-components\` and compose required child elements explicitly (for example \`<Label>\`, \`<Input>\`, \`<Button>\`, \`<Popover>\`, \`<ListBox>\`).`
    );
  }

  let keywords = [
    ...new Set([
      ...frontmatter.keywords,
      ...esmMeta.tags,
      ...(esmMeta.section ? [esmMeta.section.toLowerCase()] : [])
    ])
  ];

  return {
    title: pageTitle,
    summary: pageDescription,
    kind,
    keywords,
    imports,
    compositionRules,
    sections,
    exports: exportsIR
  };
}

const KNOWN_GUIDE_SLUGS = new Set([
  'implementation-guidance',
  'component-decision-tree',
  'creating-custom-components',
  'figma-to-s2',
  'test-utils-guidance'
]);

function rewriteGuideTemplateLinks(markdown, library) {
  return markdown.replace(/\]\(([^)]+)\)/g, (full, rawTarget) => {
    let target = rawTarget.trim();
    if (target.startsWith('{{guidesBase}}')) {
      let rest = target.slice('{{guidesBase}}'.length);
      let [filePart, hashPart] = rest.split('#');
      let name = filePart.replace(/\.mdx?$/i, '');
      let hash = hashPart ? `#${hashPart}` : '';
      let prefix = KNOWN_GUIDE_SLUGS.has(name) ? `${library}:guide/${name}` : `${library}:${name}`;
      return `](${prefix}${hash})`;
    }
    if (target.startsWith('{{componentsBase}}')) {
      let rest = target.slice('{{componentsBase}}'.length);
      let [filePart, hashPart] = rest.split('#');
      let name = filePart.replace(/\.mdx?$/i, '');
      let hash = hashPart ? `#${hashPart}` : '';
      return `](${library}:${name}${hash})`;
    }
    if (target.startsWith('{{testingBase}}')) {
      let rest = target.slice('{{testingBase}}'.length);
      let [filePart, hashPart] = rest.split('#');
      let name = filePart.replace(/\/testing\.mdx?$/i, '').replace(/\.mdx?$/i, '');
      let hash = hashPart ? `#${hashPart}` : '';
      return `](${library}:${name}${hash})`;
    }
    return full;
  });
}

function humanizeGuideFallbackTitle(fallbackTitle) {
  if (!fallbackTitle || !fallbackTitle.includes('/')) {
    return fallbackTitle;
  }
  const base = fallbackTitle.replace(/^(?:guide|migration|audit)\//, '');
  const specialWords = new Map([
    ['s2', 'S2'],
    ['rac', 'RAC'],
    ['aria', 'ARIA'],
    ['api', 'API'],
    ['css', 'CSS'],
    ['to', 'to'],
    ['and', 'and'],
    ['of', 'of']
  ]);
  return base
    .split(/[-_/]+/)
    .filter(Boolean)
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (specialWords.has(lower) && (idx > 0 || !['to', 'and', 'of'].includes(lower))) {
        return specialWords.get(lower);
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function createMarkdownGuideEntry({
  id,
  slug,
  library,
  kind,
  packageName,
  packageVersion,
  rawMarkdown,
  fallbackTitle,
  sourceUrl,
  schemaVersion = 1
}) {
  let clean = rewriteGuideTemplateLinks(
    rawMarkdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim(),
    library
  );
  let {title, sections} = splitMarkdownIntoHeadingSections(clean, {
    defaultTitle: humanizeGuideFallbackTitle(fallbackTitle),
    firstH1Only: true,
    categoryForHeading: heading =>
      kind === 'guide' ? 'guide' : classifyHeadingCategory(heading, slug)
  });

  let summary =
    sections[0]?.markdown
      .split(/\n\n/)
      .map(s => s.trim())
      .find(
        s =>
          s &&
          !s.startsWith('#') &&
          !s.startsWith('```') &&
          !s.startsWith('|') &&
          !s.startsWith('-')
      )
      ?.replace(/\s+/g, ' ')
      .slice(0, 260) || `${title} (${packageName}@${packageVersion})`;

  return {
    schemaVersion,
    id,
    slug,
    library,
    kind,
    title,
    packageName,
    packageVersion,
    summary,
    keywords: [kind, library, ...slug.split(/[/-]/).filter(Boolean)],
    imports: [],
    compositionRules: [],
    sections,
    exports: [],
    sourceUrl
  };
}
