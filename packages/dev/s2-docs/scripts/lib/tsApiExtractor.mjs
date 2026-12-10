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

import fs from 'node:fs';
import glob from 'fast-glob';
import path from 'node:path';
import {Project, SyntaxKind} from 'ts-morph';

const OMITTED_PROP_NAMES = new Set(['UNSAFE_className', 'UNSAFE_style', 'key', 'ref']);

const GENERIC_INHERITED_INTERFACES = new Set([
  'DOMProps',
  'AriaLabelingProps',
  'AriaValidationProps',
  'FocusableDOMProps',
  'FocusableProps',
  'GlobalDOMAttributes',
  'HelpTextProps',
  'HoverEvents',
  'InputDOMProps',
  'KeyboardEvents',
  'LabelableProps',
  'LinkDOMProps',
  'PressEvents',
  'RouterOptions',
  'SpectrumLabelableProps',
  'StyleProps',
  'TextInputDOMEvents',
  'TextInputDOMProps',
  'ValueBase'
]);

const CONTROLLED_STATE_TRIPLETS = [
  ['selectedKey', 'defaultSelectedKey', 'onSelectionChange'],
  ['selectedKeys', 'defaultSelectedKeys', 'onSelectionChange'],
  ['inputValue', 'defaultInputValue', 'onInputChange'],
  ['value', 'defaultValue', 'onChange'],
  ['isSelected', 'defaultSelected', 'onChange'],
  ['isOpen', 'defaultOpen', 'onOpenChange'],
  ['isExpanded', 'defaultExpanded', 'onExpandedChange'],
  ['expandedKeys', 'defaultExpandedKeys', 'onExpandedChange']
];

function cleanTypeString(raw) {
  if (!raw) {
    return 'unknown';
  }
  return raw
    .replace(/import\([^)]+\)\./g, '')
    .replace(/\bReact\.ReactNode\b/g, 'ReactNode')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Indexes all workspace packages inside `targetRoot` and constructs an isolated ts-morph Project
 * whose cross-package imports resolve strictly within `targetRoot` (never leaking HEAD workspace
 * symlinks).
 */
export function createTargetWorkspaceContext(targetRoot, repoRoot) {
  let pkgJsonPaths = glob.sync('packages/**/package.json', {
    cwd: targetRoot,
    absolute: true,
    ignore: ['**/node_modules/**', '**/dist/**']
  });

  let packagesByName = new Map();
  let packageVersions = {};
  let tsPaths = {};

  for (let pkgJsonPath of pkgJsonPaths) {
    let pkgJson;
    try {
      pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    } catch {
      continue;
    }
    if (!pkgJson.name || !pkgJson.version) {
      continue;
    }

    let pkgDir = path.dirname(pkgJsonPath);
    let supportsSubpathExports = Boolean(pkgJson.exports && pkgJson.exports['./*'] !== undefined);
    let sourceEntry =
      (typeof pkgJson.exports?.['.'] === 'object' &&
        (pkgJson.exports['.']?.source || pkgJson.exports['.']?.types)) ||
      pkgJson.source ||
      (typeof pkgJson.types === 'string' && !pkgJson.types.startsWith('dist/')
        ? pkgJson.types
        : null) ||
      'src/index.ts';
    let resolvedEntry = path.resolve(
      pkgDir,
      Array.isArray(sourceEntry) ? sourceEntry[0] : sourceEntry
    );
    if (!fs.existsSync(resolvedEntry)) {
      let fallbacks = [
        path.join(pkgDir, 'exports/index.ts'),
        path.join(pkgDir, 'src/index.ts'),
        path.join(pkgDir, 'src/index.tsx'),
        path.join(pkgDir, 'src/index.d.ts'),
        path.join(pkgDir, 'index.ts'),
        path.join(pkgDir, 'index.d.ts')
      ];
      resolvedEntry = fallbacks.find(p => fs.existsSync(p)) || resolvedEntry;
    }

    packagesByName.set(pkgJson.name, {
      name: pkgJson.name,
      version: pkgJson.version,
      dir: pkgDir,
      entry: resolvedEntry,
      exportsField: pkgJson.exports || null,
      supportsSubpathExports,
      dependencies: pkgJson.dependencies || {}
    });

    if (!pkgJson.private) {
      packageVersions[pkgJson.name] = pkgJson.version;
    }

    if (fs.existsSync(resolvedEntry)) {
      tsPaths[pkgJson.name] = [resolvedEntry];
    }
    let subpathCandidates = [];
    if (fs.existsSync(path.join(pkgDir, 'exports'))) {
      subpathCandidates.push(path.join(pkgDir, 'exports/*'));
    }
    if (fs.existsSync(path.join(pkgDir, 'src'))) {
      subpathCandidates.push(path.join(pkgDir, 'src/*'));
    }
    subpathCandidates.push(path.join(pkgDir, '*'));
    tsPaths[`${pkgJson.name}/*`] = subpathCandidates;
  }

  // External type definitions resolved from repoRoot/node_modules (no yarn install needed in worktrees).
  let reactTypes = path.join(repoRoot, 'node_modules/@types/react/index.d.ts');
  if (fs.existsSync(reactTypes)) {
    tsPaths.react = [reactTypes];
    tsPaths['react/*'] = [path.join(repoRoot, 'node_modules/@types/react/*')];
  }
  let reactDomTypes = path.join(repoRoot, 'node_modules/@types/react-dom/index.d.ts');
  if (fs.existsSync(reactDomTypes)) {
    tsPaths['react-dom'] = [reactDomTypes];
  }
  let cssTypePath = path.join(repoRoot, 'node_modules/csstype/index.d.ts');
  if (fs.existsSync(cssTypePath)) {
    tsPaths.csstype = [cssTypePath];
  }
  let spectrumTokensDir = path.join(repoRoot, 'node_modules/@adobe/spectrum-tokens');
  if (fs.existsSync(spectrumTokensDir)) {
    tsPaths['@adobe/spectrum-tokens/*'] = [path.join(spectrumTokensDir, '*')];
  }

  let project = new Project({
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: false,
    compilerOptions: {
      target: 99,
      module: 99,
      moduleResolution: 100, // Bundler
      jsx: 1, // Preserve
      allowJs: true,
      resolveJsonModule: true,
      esModuleInterop: true,
      allowSyntheticDefaultImports: true,
      strict: true,
      skipLibCheck: true,
      baseUrl: targetRoot,
      paths: tsPaths,
      typeRoots: [path.join(repoRoot, 'node_modules/@types')]
    }
  });

  for (let dtsRel of ['lib/svg.d.ts', 'lib/css.d.ts', 'lib/viewTransitions.d.ts']) {
    let candidate = path.join(targetRoot, dtsRel);
    if (fs.existsSync(candidate)) {
      project.addSourceFileAtPathIfExists(candidate);
    }
  }

  return {
    targetRoot,
    repoRoot,
    packagesByName,
    packageVersions,
    project,
    exportCache: new Map()
  };
}

function getJsDocSummary(node) {
  if (!node || typeof node.getJsDocs !== 'function') {
    return {
      description: '',
      defaultValue: undefined,
      selector: undefined,
      deprecated: false,
      deprecationMessage: undefined,
      isPrivate: false
    };
  }
  let docs = node.getJsDocs();
  if (!docs || docs.length === 0) {
    return {
      description: '',
      defaultValue: undefined,
      selector: undefined,
      deprecated: false,
      deprecationMessage: undefined,
      isPrivate: false
    };
  }
  let doc = docs[docs.length - 1];
  let description = (doc.getDescription() || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let defaultValue;
  let selector;
  let deprecated = false;
  let deprecationMessage;
  let isPrivate = false;

  for (let tag of doc.getTags()) {
    let tagName = tag.getTagName();
    let text = (tag.getCommentText?.() || '').replace(/\s+/g, ' ').trim();
    if (tagName === 'default' && text) {
      defaultValue = text;
    } else if (tagName === 'selector' && text) {
      selector = text;
    } else if (tagName === 'deprecated') {
      deprecated = true;
      if (text) {
        deprecationMessage = text;
      }
    } else if (tagName === 'private' || tagName === 'internal') {
      isPrivate = true;
    }
  }

  return {description, defaultValue, selector, deprecated, deprecationMessage, isPrivate};
}

function resolveSymbolSourceFile(ctx, pkgName, symbolName) {
  let pkg = ctx.packagesByName.get(pkgName);
  if (!pkg) {
    return null;
  }

  let baseName = symbolName.replace(/(?:Props|RenderProps|Value)$/, '');
  let candidates = [
    path.join(pkg.dir, 'src', `${symbolName}.tsx`),
    path.join(pkg.dir, 'src', `${symbolName}.ts`),
    path.join(pkg.dir, 'exports', `${symbolName}.ts`),
    path.join(pkg.dir, 'src', `${baseName}.tsx`),
    path.join(pkg.dir, 'src', `${baseName}.ts`),
    path.join(pkg.dir, 'exports', `${baseName}.ts`),
    pkg.entry
  ];

  for (let candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      let sf = ctx.project.addSourceFileAtPathIfExists(candidate);
      if (sf) {
        let exported = sf.getExportedDeclarations();
        if (
          exported.has(symbolName) ||
          exported.has(`Spectrum${symbolName}Props`) ||
          exported.has(`${symbolName}Props`) ||
          sf.getInterface(symbolName) ||
          sf.getInterface(`${symbolName}Props`) ||
          sf.getTypeAlias(`${symbolName}Props`)
        ) {
          return sf;
        }
      }
    }
  }

  if (pkg.entry && fs.existsSync(pkg.entry)) {
    let entrySf = ctx.project.addSourceFileAtPathIfExists(pkg.entry);
    if (entrySf) {
      let exported = entrySf.getExportedDeclarations();
      let decls =
        exported.get(symbolName) ||
        exported.get(`${symbolName}Props`) ||
        exported.get(`Spectrum${symbolName}Props`);
      if (decls && decls.length > 0) {
        return decls[0].getSourceFile();
      }
    }
  }

  return null;
}

function extractTypeParameters(decl) {
  if (!decl || typeof decl.getTypeParameters !== 'function') {
    return [];
  }
  return decl.getTypeParameters().map(tp => ({
    name: tp.getName(),
    constraint: tp.getConstraint() ? cleanTypeString(tp.getConstraint().getText()) : undefined,
    defaultType: tp.getDefault() ? cleanTypeString(tp.getDefault().getText()) : undefined
  }));
}

const RAC_LABEL_CHILD_COMPONENT_RE = /(?:Field|Picker|Select|ComboBox|Slider|Group)$/;
const RAC_SELF_LABELED_GROUPS = new Set(['ButtonGroup', 'ToggleButtonGroup']);

function synthesizeConstraints(props, events, library, exportName = '') {
  let propNames = new Set(props.map(p => p.name));
  let eventNames = new Set(events.map(e => e.name));
  let constraints = [];

  for (let [controlled, uncontrolled, handler] of CONTROLLED_STATE_TRIPLETS) {
    if (propNames.has(controlled) && propNames.has(uncontrolled)) {
      let involved = [controlled, uncontrolled];
      if (eventNames.has(handler)) {
        involved.push(handler);
      }
      constraints.push({
        kind: 'controlled-pair',
        props: involved,
        description: `Pass either \`${controlled}\` (controlled${eventNames.has(handler) ? ` with \`${handler}\`` : ''}) or \`${uncontrolled}\` (uncontrolled), not both.`
      });
    }
  }

  if (propNames.has('items') && propNames.has('defaultItems')) {
    constraints.push({
      kind: 'mutual-exclusion',
      props: ['items', 'defaultItems'],
      description:
        'Use `items` for controlled dynamic collections or `defaultItems` for uncontrolled built-in filtering, not both.'
    });
  }

  if (propNames.has('label') || propNames.has('aria-label') || propNames.has('aria-labelledby')) {
    let namingProps = ['label', 'aria-label', 'aria-labelledby'].filter(p => propNames.has(p));
    if (namingProps.length >= 2) {
      let usesRacLabelChild =
        library === 'rac' &&
        !propNames.has('label') &&
        RAC_LABEL_CHILD_COMPONENT_RE.test(exportName) &&
        !RAC_SELF_LABELED_GROUPS.has(exportName);
      let description;
      if (propNames.has('label')) {
        description =
          'Every interactive control requires an accessible name: prefer a visible `label`, or provide `aria-label` / `aria-labelledby` when visually unlabeled.';
      } else if (usesRacLabelChild) {
        description =
          'Provide an accessible name via a child `<Label>`, `aria-label`, or `aria-labelledby`.';
      } else if (propNames.has('children')) {
        description =
          'Provide an accessible name via visible text content (`children`), `aria-label`, or `aria-labelledby`.';
      } else {
        description = 'Provide an accessible name via `aria-label` or `aria-labelledby`.';
      }
      constraints.push({
        kind: 'mutual-exclusion',
        props: namingProps,
        description
      });
    }
  }

  if (library === 's2' && propNames.has('styles')) {
    constraints.push({
      kind: 'style-restriction',
      props: ['styles'],
      description:
        'The `styles` prop on Spectrum 2 components accepts layout/positioning properties from `style({...})` (margins, sizing, flex/grid item placement), not internal colors or padding.'
    });
  }

  return constraints;
}

/**
 * Extracts structured TypeScript API metadata (props, events, renderProps, generics, signatures,
 * constraints) for an exported component, hook, function, interface, or class inside `targetRoot`.
 */
export function extractExportIR(ctx, pkgName, exportName, library) {
  let cacheKey = `${pkgName}::${exportName}`;
  if (ctx.exportCache.has(cacheKey)) {
    return ctx.exportCache.get(cacheKey);
  }

  let sf = resolveSymbolSourceFile(ctx, pkgName, exportName);
  if (!sf) {
    ctx.exportCache.set(cacheKey, null);
    return null;
  }

  let exportedMap = sf.getExportedDeclarations();
  let primaryDecls = exportedMap.get(exportName) || [];
  let primaryDecl =
    primaryDecls[0] ||
    sf.getInterface(exportName) ||
    sf.getFunction(exportName) ||
    sf.getClass(exportName) ||
    sf.getVariableDeclaration(exportName) ||
    sf.getTypeAlias(exportName);

  // Locate component Props declaration if exportName is a component or Props interface
  let propsDeclNames = exportName.endsWith('Props')
    ? [exportName]
    : [`Spectrum${exportName}Props`, `${exportName}Props`];

  let propsDecl = null;
  for (let pName of propsDeclNames) {
    propsDecl =
      sf.getInterface(pName) || sf.getTypeAlias(pName) || exportedMap.get(pName)?.[0] || null;
    if (propsDecl) {
      break;
    }
  }

  let description = '';
  if (primaryDecl) {
    let docInfo = getJsDocSummary(primaryDecl);
    if (!docInfo.description && primaryDecl.getKind() === SyntaxKind.VariableDeclaration) {
      let stmt = primaryDecl.getFirstAncestorByKind(SyntaxKind.VariableStatement);
      docInfo = getJsDocSummary(stmt);
    }
    description = docInfo.description;
  }
  if (!description && propsDecl) {
    description = getJsDocSummary(propsDecl).description;
  }

  let exportKind = 'component';
  if (/^use[A-Z]/.test(exportName)) {
    exportKind = 'hook';
  } else if (primaryDecl?.getKind() === SyntaxKind.ClassDeclaration) {
    exportKind = 'class';
  } else if (
    primaryDecl?.getKind() === SyntaxKind.InterfaceDeclaration ||
    exportName.endsWith('Props')
  ) {
    exportKind = 'interface';
  } else if (primaryDecl?.getKind() === SyntaxKind.TypeAliasDeclaration) {
    exportKind = 'type';
  } else if (!propsDecl && /^[a-z]/.test(exportName)) {
    exportKind = 'function';
  }

  let typeParameters = extractTypeParameters(propsDecl || primaryDecl);
  let typeText;
  if (exportKind === 'type' && primaryDecl?.getKind() === SyntaxKind.TypeAliasDeclaration) {
    let typeNode = primaryDecl.getTypeNode?.();
    if (typeNode) {
      typeText = cleanTypeString(typeNode.getText());
    }
  }
  let callSignatures = [];

  if ((exportKind === 'hook' || exportKind === 'function') && primaryDecl) {
    let fnType = primaryDecl.getType();
    for (let sig of fnType.getCallSignatures()) {
      let params = sig.getParameters().map(paramSym => {
        let pDecl = paramSym.getDeclarations()?.[0];
        let pType = pDecl ? cleanTypeString(pDecl.getType().getText(pDecl)) : 'unknown';
        let optional = Boolean(pDecl?.hasQuestionToken?.());
        let pDoc = getJsDocSummary(pDecl);
        return {
          name: paramSym.getName(),
          type: pType,
          optional,
          description: pDoc.description
        };
      });
      let returnType = cleanTypeString(sig.getReturnType().getText(primaryDecl));
      let sigStr = `${exportName}(${params.map(p => `${p.name}${p.optional ? '?' : ''}: ${p.type}`).join(', ')}): ${returnType}`;
      callSignatures.push({
        signature: sigStr,
        parameters: params,
        returnType
      });
    }

    // If hook takes an options object as its first parameter, also extract its properties as props/events!
    if (!propsDecl && callSignatures.length > 0 && callSignatures[0].parameters.length > 0) {
      let firstSig = primaryDecl.getType().getCallSignatures()[0];
      let firstParam = firstSig?.getParameters()?.[0]?.getDeclarations()?.[0];
      let paramTypeSymbol =
        firstParam?.getType()?.getSymbol() || firstParam?.getType()?.getAliasSymbol();
      let paramDecl = paramTypeSymbol?.getDeclarations()?.[0];
      if (paramDecl) {
        propsDecl = paramDecl;
      }
    }
  }

  let props = [];
  let events = [];
  let slots = new Set();

  if (exportKind === 'class' && primaryDecl?.getKind() === SyntaxKind.ClassDeclaration) {
    const isHiddenMember = decl =>
      Boolean(
        decl.hasModifier?.(SyntaxKind.PrivateKeyword) ||
        decl.hasModifier?.(SyntaxKind.ProtectedKeyword)
      );

    // 1. Constructors -> callSignatures
    const seenCtorSigs = new Set();
    for (let ctor of primaryDecl.getConstructors()) {
      if (isHiddenMember(ctor)) {
        continue;
      }
      let overloads = typeof ctor.getOverloads === 'function' ? ctor.getOverloads() : [];
      let ctorDecls = overloads.length > 0 ? overloads : [ctor];
      for (let cDecl of ctorDecls) {
        let cDoc = getJsDocSummary(cDecl);
        if (cDoc.isPrivate) {
          continue;
        }
        let params = cDecl.getParameters().map(pDecl => {
          let pTypeNode = pDecl.getTypeNode?.();
          let pType = pTypeNode
            ? cleanTypeString(pTypeNode.getText())
            : cleanTypeString(pDecl.getType().getText(pDecl));
          let pDoc = getJsDocSummary(pDecl);
          return {
            name: pDecl.getName(),
            type: pType,
            optional: Boolean(pDecl.isOptional?.() || pDecl.hasQuestionToken?.()),
            description: pDoc.description
          };
        });
        let sigStr = `new ${exportName}(${params.map(p => `${p.name}${p.optional ? '?' : ''}: ${p.type}`).join(', ')}): ${exportName}`;
        if (!seenCtorSigs.has(sigStr)) {
          seenCtorSigs.add(sigStr);
          callSignatures.push({
            signature: sigStr,
            parameters: params,
            returnType: exportName
          });
        }
      }
    }

    // 2. Public properties, parameter properties, and getters -> props
    const seenMemberNames = new Set();
    const addClassMember = item => {
      if (!item.name || item.name.startsWith('#') || seenMemberNames.has(item.name)) {
        return;
      }
      seenMemberNames.add(item.name);
      props.push(item);
    };

    for (let propDecl of primaryDecl.getProperties()) {
      let name = propDecl.getName();
      if (isHiddenMember(propDecl) || name.startsWith('#')) {
        continue;
      }
      let docInfo = getJsDocSummary(propDecl);
      if (docInfo.isPrivate) {
        continue;
      }
      let typeNode = propDecl.getTypeNode?.();
      let typeText = typeNode
        ? cleanTypeString(typeNode.getText())
        : cleanTypeString(propDecl.getType().getText(propDecl));
      addClassMember({
        name,
        type: typeText,
        required: false,
        defaultValue: docInfo.defaultValue,
        description: docInfo.description,
        deprecated: docInfo.deprecated || undefined,
        deprecationMessage: docInfo.deprecationMessage
      });
    }

    for (let ctor of primaryDecl.getConstructors()) {
      if (isHiddenMember(ctor)) {
        continue;
      }
      for (let paramDecl of ctor.getParameters()) {
        if (!paramDecl.isParameterProperty?.() || isHiddenMember(paramDecl)) {
          continue;
        }
        let docInfo = getJsDocSummary(paramDecl);
        if (docInfo.isPrivate) {
          continue;
        }
        let typeNode = paramDecl.getTypeNode?.();
        let typeText = typeNode
          ? cleanTypeString(typeNode.getText())
          : cleanTypeString(paramDecl.getType().getText(paramDecl));
        addClassMember({
          name: paramDecl.getName(),
          type: typeText,
          required: false,
          defaultValue: docInfo.defaultValue,
          description: docInfo.description,
          deprecated: docInfo.deprecated || undefined,
          deprecationMessage: docInfo.deprecationMessage
        });
      }
    }

    for (let getterDecl of primaryDecl.getGetAccessors()) {
      let name = getterDecl.getName();
      if (isHiddenMember(getterDecl) || name.startsWith('#')) {
        continue;
      }
      let docInfo = getJsDocSummary(getterDecl);
      if (docInfo.isPrivate) {
        continue;
      }
      let retNode = getterDecl.getReturnTypeNode?.();
      let typeText = retNode
        ? cleanTypeString(retNode.getText())
        : cleanTypeString(getterDecl.getReturnType().getText(getterDecl));
      addClassMember({
        name,
        type: typeText,
        required: false,
        defaultValue: docInfo.defaultValue,
        description: docInfo.description,
        deprecated: docInfo.deprecated || undefined,
        deprecationMessage: docInfo.deprecationMessage
      });
    }

    // 3. Public methods -> props (with function signature type)
    for (let methodDecl of primaryDecl.getMethods()) {
      let name = methodDecl.getName();
      if (isHiddenMember(methodDecl) || name.startsWith('#')) {
        continue;
      }
      let docInfo = getJsDocSummary(methodDecl);
      if (docInfo.isPrivate) {
        continue;
      }
      let overloads =
        typeof methodDecl.getOverloads === 'function' ? methodDecl.getOverloads() : [];
      let methodDecls = overloads.length > 0 ? overloads : [methodDecl];
      let formatMethodSig = mDecl => {
        let params = mDecl.getParameters().map(pDecl => {
          let pTypeNode = pDecl.getTypeNode?.();
          let pType = pTypeNode
            ? cleanTypeString(pTypeNode.getText())
            : cleanTypeString(pDecl.getType().getText(pDecl));
          let prefix = pDecl.isRestParameter?.() ? '...' : '';
          let optional = pDecl.isOptional?.() || pDecl.hasQuestionToken?.() ? '?' : '';
          return `${prefix}${pDecl.getName()}${optional}: ${pType}`;
        });
        let retNode = mDecl.getReturnTypeNode?.();
        let retType = retNode
          ? cleanTypeString(retNode.getText())
          : cleanTypeString(mDecl.getReturnType().getText(mDecl));
        return `(${params.join(', ')}) => ${retType}`;
      };
      let signatures = [...new Set(methodDecls.map(formatMethodSig))];
      let overloadDoc =
        docInfo.description ||
        methodDecls.map(d => getJsDocSummary(d).description).find(Boolean) ||
        '';
      let isDeprecated = docInfo.deprecated || methodDecls.some(d => getJsDocSummary(d).deprecated);
      let depMsg =
        docInfo.deprecationMessage ||
        methodDecls.map(d => getJsDocSummary(d).deprecationMessage).find(Boolean);
      addClassMember({
        name,
        type: signatures.join(' | '),
        required: false,
        defaultValue: undefined,
        description: overloadDoc,
        deprecated: isDeprecated || undefined,
        deprecationMessage: depMsg
      });
    }
  }

  let targetPropsDecl = propsDecl || (exportKind === 'interface' ? primaryDecl : null);
  if (targetPropsDecl) {
    let ownInterfaceName = targetPropsDecl.getName?.() || `${exportName}Props`;
    let propType = targetPropsDecl.getType();
    for (let sym of propType.getProperties()) {
      let name = sym.getName();
      if (OMITTED_PROP_NAMES.has(name)) {
        continue;
      }
      let decl = sym.getDeclarations()?.[0];
      if (!decl) {
        continue;
      }
      let docInfo = getJsDocSummary(decl);
      if (docInfo.isPrivate) {
        continue;
      }

      let declaringParent =
        decl.getFirstAncestorByKind(SyntaxKind.InterfaceDeclaration)?.getName() ||
        decl.getFirstAncestorByKind(SyntaxKind.TypeAliasDeclaration)?.getName() ||
        undefined;

      // Skip ultra-noisy HTML GlobalDOMAttributes (`onCopyCapture`, `aria-flowto`, etc.) while keeping core labeling/id/slot/className/style
      if (
        declaringParent === 'GlobalDOMAttributes' ||
        declaringParent === 'DOMAttributes' ||
        declaringParent === 'HTMLAttributes' ||
        declaringParent === 'AriaAttributes'
      ) {
        if (!['id', 'slot', 'aria-label', 'aria-labelledby', 'aria-describedby'].includes(name)) {
          continue;
        }
      }

      let inheritedFrom =
        declaringParent &&
        declaringParent !== ownInterfaceName &&
        declaringParent !== `Spectrum${exportName}Props` &&
        declaringParent !== `${exportName}Props`
          ? declaringParent
          : undefined;

      let typeNode = decl.getTypeNode?.();
      let propTypeText = typeNode
        ? cleanTypeString(typeNode.getText())
        : cleanTypeString(sym.getTypeAtLocation(targetPropsDecl).getText(targetPropsDecl));

      let required = !(decl.hasQuestionToken?.() ?? true);
      if (name === 'slot') {
        slots.add('slot');
      }

      let item = {
        name,
        type: propTypeText,
        required,
        defaultValue: docInfo.defaultValue,
        description: docInfo.description,
        inheritedFrom:
          inheritedFrom && GENERIC_INHERITED_INTERFACES.has(inheritedFrom)
            ? inheritedFrom
            : undefined,
        deprecated: docInfo.deprecated || undefined,
        deprecationMessage: docInfo.deprecationMessage
      };

      if (/^on[A-Z]/.test(name)) {
        events.push(item);
      } else {
        props.push(item);
      }
    }
  }

  // Sort active component-specific props first (required first, then alphabetical), inherited & deprecated after
  const sortMembers = (a, b) => {
    let aDeprecated = a.deprecated ? 1 : 0;
    let bDeprecated = b.deprecated ? 1 : 0;
    if (aDeprecated !== bDeprecated) {
      return aDeprecated - bDeprecated;
    }
    let aInherited = a.inheritedFrom ? 1 : 0;
    let bInherited = b.inheritedFrom ? 1 : 0;
    if (aInherited !== bInherited) {
      return aInherited - bInherited;
    }
    if (a.required !== b.required) {
      return a.required ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  };
  props.sort(sortMembers);
  events.sort(sortMembers);

  // Extract RenderProps if `${exportName}RenderProps` exists in the same source file or package
  let renderProps = [];
  let renderPropsName = `${exportName}RenderProps`;
  let renderPropsSf = resolveSymbolSourceFile(ctx, pkgName, renderPropsName) || sf;
  let renderPropsIface = renderPropsSf?.getInterface(renderPropsName);
  if (renderPropsIface) {
    for (let sym of renderPropsIface.getType().getProperties()) {
      let decl = sym.getDeclarations()?.[0];
      if (!decl) {
        continue;
      }
      let docInfo = getJsDocSummary(decl);
      if (docInfo.isPrivate) {
        continue;
      }
      let rType = decl.getTypeNode?.()
        ? cleanTypeString(decl.getTypeNode().getText())
        : cleanTypeString(sym.getTypeAtLocation(renderPropsIface).getText(renderPropsIface));
      renderProps.push({
        name: sym.getName(),
        type: rType,
        selector: docInfo.selector,
        description: docInfo.description,
        deprecated: docInfo.deprecated || undefined,
        deprecationMessage: docInfo.deprecationMessage
      });
    }
    renderProps.sort((a, b) => {
      let aDeprecated = a.deprecated ? 1 : 0;
      let bDeprecated = b.deprecated ? 1 : 0;
      if (aDeprecated !== bDeprecated) {
        return aDeprecated - bDeprecated;
      }
      return a.name.localeCompare(b.name);
    });
  }

  if (
    !primaryDecl &&
    !propsDecl &&
    props.length === 0 &&
    events.length === 0 &&
    callSignatures.length === 0 &&
    renderProps.length === 0
  ) {
    ctx.exportCache.set(cacheKey, null);
    return null;
  }

  let constraints = synthesizeConstraints(props, events, library, exportName);
  let result = {
    name: exportName,
    exportKind,
    description,
    typeParameters,
    ...(typeText ? {typeText} : {}),
    callSignatures,
    props,
    events,
    renderProps,
    slots: [...slots],
    constraints
  };

  ctx.exportCache.set(cacheKey, result);
  return result;
}
