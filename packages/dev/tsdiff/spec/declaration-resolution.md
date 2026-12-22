# Declaration Resolution and TypeScript Semantics Specification

This document specifies how `tsdiff` resolves package entries and import/export specifiers across `.d.ts` module graphs, which TypeScript declaration language constructs are supported, and the known limitations of declaration extraction.

## 1. Module and Package Resolution

`tsdiff` resolves TypeScript declaration files using TypeScript `bundler`-style module resolution with conditions `types`, `import`, and `default` (in the order written in `package.json#exports`).

### 1.1 Package Entry Lookup

Resolving the root declaration entry for a package directory behaves identically to resolving an import of the package by name (subpath `.`):

1. **Manifest check:** Read `package.json` in the package directory. If the manifest is unreadable or invalid JSON (or not a JSON object), resolution fails with an invalid-manifest diagnostic.
2. **`typesVersions` warning:** If `package.json` defines `typesVersions`, `tsdiff` emits a warning stating that `typesVersions` is ignored and proceeds with standard resolution.
3. **`exports` present:** If `package.json` defines an `exports` field, only `exports` is consulted for subpath `.` (legacy fields are not used as fallback).
4. **`exports` absent:** Fall back to directory lookup:
   - Check `typings`, else `types`, else `main` (ignoring empty strings). Resolve that target as a declaration file or directory index.
   - If not found, check `index.d.ts` in the package directory.
   - Distinguish two failure modes:
     - **Declared missing:** `typings`/`types` (or a `types` condition / explicit declaration path in `exports`) named a declaration file that does not exist on disk. This is an extraction error for the package.
     - **No declarations:** Neither `exports` nor legacy fields point to any declaration file (for example, CSS-only or subpath-only packages). Extraction skips the package cleanly.

### 1.2 `exports` Evaluation Rules

- **Key forms:**
  - If `exports` has no `.`-prefixed keys, it is treated as the target for subpath `.`.
  - If `exports` mixes subpath keys (starting with `.`) and condition keys, subpath `.` resolves `exports["."]` if present; any other subpath fails as an invalid `exports` map.
  - Exact subpath keys match first (for subpaths not containing `*` and not ending with `/`).
  - Wildcard patterns containing a single `*` are tried in order of specificity: longer prefix before `*` first, then longer total key length.
  - Subpaths matching no key fail as not exported.
- **Target values:**
  - **String:** Must start with `./` and must not traverse `.`, `..`, or `node_modules` segments (either in the target or in the wildcard substitution). Resolved to a declaration file directly or via script-to-declaration sibling mapping.
  - **Object (conditions):** Evaluated in key order, considering only `"types"`, `"import"`, and `"default"`. The first matching condition that resolves to an existing declaration file wins. Any path under `"types"` (or ending in a declaration extension) that is missing on disk produces a **declared missing** failure.
  - **Array (fallbacks):** Evaluated in order; first target resolving to an existing declaration file wins. Empty arrays fail as invalid.
  - **`null`:** Explicitly blocks the subpath.
  - Any other JSON type fails as invalid.

### 1.3 Relative and Bare Specifiers

- **Relative specifiers** (`.`, `..`, `./...`, `../...`):
  - If the specifier names a directory (ends with `/`, `.`, or `..`), perform directory lookup (`package.json` then `index.d.ts`).
  - Otherwise, attempt declaration file lookup first, then directory lookup.
- **Extension mapping:**
  - Declaration files: `.d.ts`, `.d.mts`, `.d.cts`.
  - Script-to-declaration sibling pairs:
    - `.js`, `.jsx`, `.ts`, `.tsx` → `.d.ts`
    - `.mjs`, `.mts` → `.d.mts`
    - `.cjs`, `.cts` → `.d.cts`
  - Extensionless paths probe `.d.ts`, `.d.mts`, `.d.cts` in that order.
- **Bare package specifiers:**
  - Split into package name (`pkg` or `@scope/pkg`) and subpath (`.` or `./rest`).
  - **Self-reference:** If the importing file lies inside a package whose `package.json#name` matches the specifier's package name and defines `exports`, resolve against that package's `exports`.
  - **`node_modules` walk:** Walk ancestor directories looking for `node_modules/<package_name>`.
  - **Subpath resolution:** If the target package defines `exports`, resolve via `exports` exclusively; otherwise resolve `./rest` directly inside the package directory as a file or directory.

### 1.4 External Boundaries

- **Node built-ins:** Bare Node built-in module names (with or without the `node:` prefix) are treated as external and never followed.
- **`@types/*` packages:** `@types/*` packages are treated as external boundaries; references to them remain plain type names rather than being expanded into the snapshot.
- **Package `#` imports:** Package-internal `#` subpath imports are not supported; encountering one produces a resolution diagnostic.
- **Unresolvable or declaration-less external packages:** Treated as external boundaries (references remain plain type names) with appropriate diagnostics when a referenced local or declared file is missing.

## 2. TypeScript Declaration Language Semantics

Every declaration file reachable in a package's module graph is parsed strictly.

### 2.1 Parsing and Encodings

- **Strict syntax validation:** Syntax errors in any reachable declaration file fail extraction for that package rather than producing a partial or silently degraded snapshot.
- **File encodings:** UTF-8 BOM, CRLF line endings, and non-ASCII identifiers and string literals are supported.

### 2.2 Declarations and Type Constructs

- **Exports and re-exports:**
  - Named exports (`export interface`, `export type`, `export class`, `export function`, `export const`, `export enum`, `export { ... }`).
  - `export * from "..."` expands all named exports from the target module while skipping `default`. Cyclic `export *` graphs terminate cleanly without duplicating exports.
  - Cyclic named re-exports (`export { A } from ...` forming a cycle back to `A`) fail extraction with a diagnostic rather than looping indefinitely.
  - `export * as ns from "..."` and `import * as ns from "..."` expand namespace members from reachable declaration files.
  - `export default <identifier>` and `export = <identifier>` are extracted when targeting an identifier declaration.
  - Export-less declaration files (script-mode `.d.ts` files with no top-level `import`/`export` statements) treat top-level declarations as implicit exports.
- **Enums:**
  - Regular `enum` and `const enum` declarations preserve their `const` modifier, member names, explicit initializers (string, number, or source expression), and member access/deprecation tags.
  - Enum member references (`E.Member`, `E["kebab-key"]`), `typeof E`, and `keyof typeof E` are preserved.
- **Functions, methods, and overloads:**
  - Overloaded functions and overloaded class/interface methods preserve every non-private overload signature in declaration order.
  - Optional methods (`foo?(): void`) preserve optionality.
  - Type predicates (`x is T`, `this is T`, `asserts x`, `asserts x is T`) are preserved as return types.
  - Destructured setter parameters on classes are preserved without failing extraction.
- **Interfaces, classes, and members:**
  - Property modifiers `readonly` and `static` are preserved; static and instance members sharing a name on a class are kept distinct.
  - Class `accessor` auto-accessor properties are represented as properties.
  - Class property initializers that are literals or enum member references resolve to their literal/member types.
  - Index signatures preserve their key type (`[key: string]: T`, `[key: number]: T`) and are keyed by key type so parameter-name renames do not create duplicate entries or spurious diffs where keys match.
- **Type expressions:**
  - Primitives, literal types (string, number, boolean, negative number literals, `bigint` and bigint literals), unions, intersections, arrays, tuples (including optional `?` and rest `...T[]` elements), inline objects, conditional types, `infer U` and `infer U extends C`, indexed access types, template literal types, `keyof`, `typeof`, `readonly`, and mapped types with `?`, `+?`, `-?`, `readonly`, and `-readonly` modifiers.
  - Generic type parameter names, constraints, and defaults are preserved, including when passed through `Omit<T, K>` and `Pick<T, K>`.
  - `import("module").TypeName` type queries resolve through the module graph like normal imports.
  - Typed `const` exports (`export const x: MyType`, `typeof Y`, primitive, literal, negative number, bigint, or enum member) preserve their declared type and their own JSDoc without overwriting the referenced type's metadata.
  - Cyclic type graphs—including recursive function types, mutually recursive references, and self-referential type parameter constraints—terminate safely without stack overflow.

### 2.3 Visibility and Deprecation Tags

- Exports, interface/class/object members, enum members, and individual overload signatures marked with `@deprecated`, `@private`, `@protected`, `@access private`, `@access protected`, or TypeScript `private`/`protected` modifiers are classified as hidden and omitted from the public API surface.
- JSDoc `@deprecated` / `@private` tags attached to named export specifiers (`export { /** @deprecated */ Foo }` or re-export specifiers) hide those exports.
- Deprecating an export reports it as removed in diffs; removing `@deprecated` reports it as added.

## 3. Known Limitations

The following TypeScript declaration patterns have known behavioral limitations:

- **Declaration merging:**
  - Duplicate `interface` declarations of the same name do not merge their properties; the last declaration wins.
  - Merging a `class` and an `interface` of the same name does not combine members; the last declaration wins.
  - Duplicate `enum` declarations keep the last declaration, and merging an `enum` with a `namespace` drops the namespace members.
  - Overloaded `export default function`, overloaded members with computed or numeric keys, and merged overload declarations keep only the last signature.
- **Namespace edge cases:**
  - Standalone `namespace` declarations, nested namespace chains (`ns.T.U`), namespace imports targeting `export =` modules, cyclic `import * as ns` graphs, `import X = N.Q` import-equals aliases, and namespaces whose member names collide with local bindings or reserved names may be dropped (and recorded by export coverage) or degrade.
- **Export forms:**
  - `export default` or `export =` targeting qualified names (e.g. `export default A.B`) rather than simple identifiers are dropped and reported by export coverage.
  - Local string-named exports (`export { foo as "a" }` or `export { "a" }`) and lone-surrogate UTF-16 string literals fail extraction with an error.
- **Module queries:**
  - `typeof import("x")` and bare `import("x")` (without `.Member`) degrade to `any` and emit a warning.
  - `typesVersions` in `package.json` is ignored (with a warning).
  - Package `#` subpath imports are not resolved.
- **Type semantics:**
  - Type arguments on external `extends` clauses (bases not resolved inside the declaration graph) are dropped, leaving the base name without type arguments.
  - An interface extending a class inherits the class's static members alongside its instance members.
  - A literal member named `static x` or `[string]` can collide with a `static`-prefixed member or an index signature of the same formatted key.
  - When a generic type parameter reaches `Omit` or `Pick` directly or through a same-file generic alias, the parameter's constraint may be rendered instead of the parameter name; cross-file generic `Omit`/`Pick` instantiations can leave an undecoded syntax marker (detected by extraction health).
  - Deeply nested generic type applications can exhibit super-linear extraction time.
  - A generic interface or type alias merged into another type can leak the type arguments from its first merged use into subsequent uses.
  - `typeof a.b` when `a` is an imported binding, or refers to the enclosing or a later-declared class, may fail to resolve to the member's type.
  - Wrapping component props through a type alias drops the alias's identity once props are normalized.
  - Tuple element labels are not preserved; only element types, optionality, and rest markers are kept.
  - Type predicate `@returns` JSDoc descriptions are dropped.
  - JSDoc comments placed inline immediately after `{`, `;`, or `}` on the same line are not attached to the following declaration; JSDoc comments should start on their own line.
