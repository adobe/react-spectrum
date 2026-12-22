import {API, FileInfo} from 'jscodeshift';
import {parse} from '@babel/parser';
import {parse as recastParse} from 'recast';

type OverlayKind = 'Modal' | 'Popover';

const TEST_UTILS_PACKAGES = new Set(['@react-aria/test-utils', '@react-spectrum/test-utils']);

const GETTER_FOR_KIND: Record<OverlayKind, string> = {
  Modal: 'getModal',
  Popover: 'getPopover'
};

const TYPE_FOR_KIND: Record<OverlayKind, string> = {
  Modal: 'ModalTester',
  Popover: 'PopoverTester'
};

function isStringLiteral(node: any): node is {type: string; value: string} {
  return (
    (node?.type === 'StringLiteral' || node?.type === 'Literal') && typeof node.value === 'string'
  );
}

function isCallOf(node: any): boolean {
  return node?.type === 'CallExpression' || node?.type === 'OptionalCallExpression';
}

function isMemberOf(node: any): boolean {
  return node?.type === 'MemberExpression' || node?.type === 'OptionalMemberExpression';
}

function unwrapExpr(node: any): any {
  while (
    node?.type === 'AwaitExpression' ||
    node?.type === 'TSNonNullExpression' ||
    node?.type === 'TSAsExpression'
  ) {
    node = node.type === 'AwaitExpression' ? node.argument : node.expression;
  }
  return node;
}

function isCreateDialogTesterCall(node: any): boolean {
  if (!isCallOf(node)) {
    return false;
  }
  let callee = node.callee;
  let isCreateTester =
    (isMemberOf(callee) &&
      callee.property?.type === 'Identifier' &&
      callee.property.name === 'createTester') ||
    (callee?.type === 'Identifier' && callee.name === 'createTester');
  if (!isCreateTester) {
    return false;
  }
  let [patternArg] = node.arguments || [];
  return isStringLiteral(patternArg) && patternArg.value === 'Dialog';
}

function getPropertyKeyName(prop: any): string | null {
  if (prop?.type !== 'ObjectProperty' || prop.computed) {
    return null;
  }
  if (prop.key?.type === 'Identifier') {
    return prop.key.name;
  }
  if (isStringLiteral(prop.key)) {
    return prop.key.value;
  }
  return null;
}

/**
 * Determines whether a `createTester('Dialog', opts)` call can be unambiguously migrated to
 * `'Modal'` or `'Popover'`. Returns `null` when `overlayType` is dynamic or potentially supplied
 * via object spread so the caller can migrate it manually.
 */
function resolveDialogOverlayKind(callNode: any): {
  kind: OverlayKind;
  overlayProp?: any;
} | null {
  let optsArg = callNode.arguments?.[1];
  if (!optsArg) {
    return {kind: 'Modal'};
  }
  if (optsArg.type !== 'ObjectExpression') {
    return null;
  }

  let properties: any[] = optsArg.properties || [];
  let overlayIndex = -1;
  let overlayProp: any = undefined;
  let lastSpreadIndex = -1;

  for (let i = 0; i < properties.length; i++) {
    let prop = properties[i];
    if (prop.type === 'SpreadElement') {
      lastSpreadIndex = i;
    } else if (getPropertyKeyName(prop) === 'overlayType') {
      overlayIndex = i;
      overlayProp = prop;
    }
  }

  // A spread after `overlayType` (or any spread when `overlayType` isn't explicitly set) could
  // dynamically supply or override `overlayType`.
  if (lastSpreadIndex > overlayIndex) {
    return null;
  }

  if (!overlayProp) {
    return {kind: 'Modal'};
  }

  if (!isStringLiteral(overlayProp.value)) {
    return null;
  }

  if (overlayProp.value.value === 'popover') {
    return {kind: 'Popover', overlayProp};
  }
  if (overlayProp.value.value === 'modal') {
    return {kind: 'Modal', overlayProp};
  }
  return null;
}

export default function transformer(file: FileInfo, api: API): string {
  let j = api.jscodeshift.withParser({
    parse(source: string) {
      return recastParse(source, {
        parser: {
          parse(innerSource: string) {
            return parse(innerSource, {
              sourceType: 'module',
              plugins: [
                'jsx',
                'typescript',
                'importAssertions',
                'dynamicImport',
                'decorators-legacy',
                'classProperties',
                'classPrivateProperties',
                'classPrivateMethods',
                'exportDefaultFrom',
                'exportNamespaceFrom',
                'objectRestSpread',
                'optionalChaining',
                'nullishCoalescingOperator',
                'topLevelAwait'
              ],
              tokens: true,
              errorRecovery: true
            });
          }
        }
      });
    }
  });

  let root = j(file.source);
  let didChange = false;

  // Map each lexical binding (scope -> varName -> assignments sorted by source position) so
  // reusing `dialogTester` in separate tests (one Modal, one Popover) or reassigning it in order
  // rewrites `.getDialog()` accurately.
  type BindingAssignment = {pos: number; kind: OverlayKind};
  let scopeBindings = new WeakMap<object, Map<string, BindingAssignment[]>>();
  let rewrittenCalls = new WeakMap<object, OverlayKind>();
  let kindsUsed = new Set<OverlayKind>();

  function recordBinding(scope: any, name: string, pos: number, kind: OverlayKind) {
    let targetScope = scope?.lookup?.(name) || scope;
    if (!targetScope) {
      return;
    }
    let map = scopeBindings.get(targetScope);
    if (!map) {
      map = new Map();
      scopeBindings.set(targetScope, map);
    }
    let list = map.get(name);
    if (!list) {
      list = [];
      map.set(name, list);
    }
    list.push({pos, kind});
  }

  function lookupBindingKind(scope: any, name: string, refPos: number): OverlayKind | null {
    let targetScope = scope?.lookup?.(name);
    if (!targetScope) {
      return null;
    }
    let list = scopeBindings.get(targetScope)?.get(name);
    if (!list || list.length === 0) {
      return null;
    }
    let uniqueKinds = new Set(list.map(entry => entry.kind));
    if (uniqueKinds.size === 1) {
      return list[0].kind;
    }
    // When the same binding is reassigned to different overlay kinds, use the latest assignment
    // preceding this reference.
    let best: BindingAssignment | null = null;
    for (let entry of list) {
      if (entry.pos <= refPos && (!best || entry.pos >= best.pos)) {
        best = entry;
      }
    }
    return best ? best.kind : null;
  }

  // Pass 1: Rewrite createTester('Dialog', opts) → createTester('Modal' | 'Popover', opts)
  function processCreateTesterCall(path: any) {
    let node = path.node;
    if (!isCreateDialogTesterCall(node)) {
      return;
    }
    let resolved = resolveDialogOverlayKind(node);
    if (!resolved) {
      return;
    }

    let {kind, overlayProp} = resolved;
    node.arguments[0] = j.stringLiteral(kind);
    if (overlayProp && node.arguments[1]?.type === 'ObjectExpression') {
      node.arguments[1].properties = node.arguments[1].properties.filter(
        (prop: any) => prop !== overlayProp
      );
    }

    rewrittenCalls.set(node, kind);
    kindsUsed.add(kind);
    didChange = true;
  }

  root.find(j.CallExpression).forEach(path => {
    if (path.node.type !== 'CallExpression') {
      return;
    }
    processCreateTesterCall(path);
  });
  root.find(j.OptionalCallExpression).forEach(processCreateTesterCall);

  // Track variable declarations and assignments bound to rewritten createTester calls.
  let dialogTesterImportLocalNames = new Set<string>();
  root.find(j.ImportDeclaration).forEach(path => {
    let source = path.node.source?.value;
    if (typeof source !== 'string' || !TEST_UTILS_PACKAGES.has(source)) {
      return;
    }
    for (let spec of path.node.specifiers || []) {
      if (
        spec.type === 'ImportSpecifier' &&
        spec.imported?.type === 'Identifier' &&
        spec.imported.name === 'DialogTester'
      ) {
        let localName = spec.local?.type === 'Identifier' ? spec.local.name : spec.imported.name;
        dialogTesterImportLocalNames.add(localName);
      }
    }
  });

  let rewrittenTypeKinds = new Set<OverlayKind>();

  root.find(j.VariableDeclarator).forEach(path => {
    let id: any = path.node.id;
    if (id?.type !== 'Identifier') {
      return;
    }
    let call = unwrapExpr(path.node.init);
    let kind = call ? rewrittenCalls.get(call) : undefined;
    if (!kind) {
      return;
    }
    let pos = (path.node as any).start ?? 0;
    recordBinding(path.scope, id.name, pos, kind);

    // If explicitly annotated with `DialogTester`, narrow to `ModalTester` / `PopoverTester`.
    let typeAnnotation = id.typeAnnotation?.typeAnnotation;
    if (
      typeAnnotation?.type === 'TSTypeReference' &&
      typeAnnotation.typeName?.type === 'Identifier' &&
      dialogTesterImportLocalNames.has(typeAnnotation.typeName.name) &&
      typeAnnotation.typeName.name === 'DialogTester'
    ) {
      typeAnnotation.typeName = j.identifier(TYPE_FOR_KIND[kind]);
      rewrittenTypeKinds.add(kind);
      didChange = true;
    }
  });

  root.find(j.AssignmentExpression).forEach(path => {
    if (path.node.operator !== '=' || path.node.left?.type !== 'Identifier') {
      return;
    }
    let call = unwrapExpr(path.node.right);
    let kind = call ? rewrittenCalls.get(call) : undefined;
    if (!kind) {
      return;
    }
    let pos = (path.node as any).start ?? 0;
    recordBinding(path.scope, path.node.left.name, pos, kind);
  });

  // Pass 2: Rename `.getDialog()` / `?.getDialog()` on tracked testers and chained createTester calls.
  function renameGetDialogCall(path: any) {
    let callee = path.node.callee as any;
    if (
      !isMemberOf(callee) ||
      callee.computed ||
      callee.property?.type !== 'Identifier' ||
      callee.property.name !== 'getDialog'
    ) {
      return;
    }

    let obj = unwrapExpr(callee.object);
    let kind: OverlayKind | null = null;
    if (obj?.type === 'Identifier') {
      kind = lookupBindingKind(path.scope, obj.name, path.node.start ?? 0);
    } else if (obj && rewrittenCalls.has(obj)) {
      kind = rewrittenCalls.get(obj)!;
    }

    if (!kind) {
      return;
    }
    callee.property = j.identifier(GETTER_FOR_KIND[kind]);
    didChange = true;
  }

  root.find(j.CallExpression).forEach(path => {
    if (path.node.type !== 'CallExpression') {
      return;
    }
    renameGetDialogCall(path);
  });
  root.find(j.OptionalCallExpression).forEach(renameGetDialogCall);

  // Pass 3: Update `DialogTester` type imports/references when unambiguous.
  if (dialogTesterImportLocalNames.size > 0 && kindsUsed.size > 0) {
    let singleKind: OverlayKind | null = kindsUsed.size === 1 ? [...kindsUsed][0] : null;

    if (singleKind) {
      let targetTypeName = TYPE_FOR_KIND[singleKind];
      root.find(j.TSTypeReference).forEach(path => {
        if (
          path.node.typeName?.type === 'Identifier' &&
          dialogTesterImportLocalNames.has(path.node.typeName.name) &&
          path.node.typeName.name === 'DialogTester'
        ) {
          path.node.typeName = j.identifier(targetTypeName);
          rewrittenTypeKinds.add(singleKind!);
          didChange = true;
        }
      });
    }

    // Check if any `DialogTester` type references remain in the file.
    let remainingDialogTesterRefs = 0;
    root.find(j.TSTypeReference).forEach(path => {
      if (
        path.node.typeName?.type === 'Identifier' &&
        dialogTesterImportLocalNames.has(path.node.typeName.name)
      ) {
        remainingDialogTesterRefs++;
      }
    });

    root.find(j.ImportDeclaration).forEach(path => {
      let source = path.node.source?.value;
      if (typeof source !== 'string' || !TEST_UTILS_PACKAGES.has(source)) {
        return;
      }
      let specifiers = path.node.specifiers || [];
      let dialogSpecIndex = specifiers.findIndex(
        spec =>
          spec.type === 'ImportSpecifier' &&
          spec.imported?.type === 'Identifier' &&
          spec.imported.name === 'DialogTester'
      );
      if (dialogSpecIndex === -1) {
        return;
      }

      let dialogSpec = specifiers[dialogSpecIndex] as any;
      let isAliased =
        dialogSpec.local?.type === 'Identifier' && dialogSpec.local.name !== 'DialogTester';
      let isTypeSpecifier = dialogSpec.importKind === 'type';

      // For an aliased import (e.g. `DialogTester as MyTester`), only rewrite the imported name if
      // the file exclusively uses a single overlay kind.
      if (isAliased) {
        if (singleKind) {
          dialogSpec.imported = j.identifier(TYPE_FOR_KIND[singleKind]);
          didChange = true;
        }
        return;
      }

      let neededKinds = new Set<OverlayKind>(rewrittenTypeKinds);
      if (neededKinds.size === 0 && singleKind) {
        neededKinds.add(singleKind);
      }
      if (neededKinds.size === 0) {
        return;
      }

      let existingImported = new Set<string>();
      for (let spec of specifiers) {
        if (spec.type === 'ImportSpecifier' && spec.imported?.type === 'Identifier') {
          existingImported.add(spec.imported.name);
        }
      }

      let replacements: any[] = [];
      for (let kind of (['Modal', 'Popover'] as OverlayKind[]).filter(k => neededKinds.has(k))) {
        let typeName = TYPE_FOR_KIND[kind];
        if (!existingImported.has(typeName)) {
          let newSpec = j.importSpecifier(j.identifier(typeName));
          if (isTypeSpecifier) {
            (newSpec as any).importKind = 'type';
          }
          replacements.push(newSpec);
        }
      }

      if (remainingDialogTesterRefs === 0) {
        specifiers.splice(dialogSpecIndex, 1, ...replacements);
        didChange = true;
      } else if (replacements.length > 0) {
        specifiers.splice(dialogSpecIndex + 1, 0, ...replacements);
        didChange = true;
      }
    });
  }

  return didChange ? root.toSource({quote: 'single', objectCurlySpacing: false}) : file.source;
}
