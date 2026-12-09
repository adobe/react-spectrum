# ts-doc gaps

tsdiff extracts declarations with ts-doc, at the rev `Cargo.toml` pins. This
lists where ts-doc reads them differently from TypeScript, under the ids that
tests and comments use, with what tsdiff does about each gap and the tests
that pin it.

Each gap has one of these statuses:

- **Worked around:** tsdiff gets TypeScript's result, or fails with an error
  where ts-doc would silently lose part of the API or panic.
- **Diagnosed:** part of the API is still lost, but extraction says so, in
  `meta.droppedExports` or a warning.
- **Tripwire only:** nothing compensates, so the report can miss a change.
- **Fixed in ts-doc:** a ts-doc commit fixes it, which tsdiff doesn't pin yet.
- **By design:** tsdiff keeps ts-doc's behavior.
- **Not handled:** neither worked around nor tested, for the reason given.
- **Open:** undecided.

In the tests column, test files are in `tests/` and named without `.rs`, unit
tests are named by their module in `src/`, and ids such as `f15` and `u28`
start test names. A `known_gaps` test is a tripwire: it pins ts-doc's own
output, so it fails once a ts-doc bump fixes its gap (see
[Testing](../README.md#testing)). An ignored `accuracy` test gives what it
waits for as its reason.

| Gap | What ts-doc does | Status | Tests |
| --- | --- | --- | --- |
| U1 | A module that fails to parse loses its exports, with no error. | Worked around: tsdiff parses each file with swc first, and fails on any syntax error, even one swc recovers from. | `known_gaps` f15; `graph` and `graph::rewrite` unit tests |
| U2 | Enums are left out of the exports. | Diagnosed: `meta.droppedExports` lists each as `enum`, also one that `api.json` has only as a name. The graph warns about each import of an enum, as an import of a name its module doesn't export. | `known_gaps` f18; `extract_integration` `an_enum_missing_from_api_json_is_listed`, `exports_extracted_only_as_a_name_are_listed` |
| U3 | A type predicate (`x is T`) becomes `any`. | Worked around: before ts-doc parses a file, tsdiff wraps the syntax that U3–U9 and U31 lose in *markers*, generic type names the file doesn't use, which ts-doc keeps, then decodes them in ts-doc's output. Extraction health counts a marker left undecoded as `syntaxMarkers`. `x is T`, `this is T`, `asserts x` and `asserts x is T` are kept, but a predicate function's `@returns` description is lost. | `known_gaps` f09; `accuracy` f09 and the u3 tests; `graph::syntax` unit tests; `health` unit test `counts_syntax_markers_left_undecoded` |
| U4 | Optional and rest tuple elements become `any`. | Worked around with U3's markers. An element's label is still dropped. | `known_gaps` f10, f11; `accuracy` f10, f11 and the u4 tests |
| U5 | Mapped types don't record the `?` modifier, and mix `true` and `"-"` in how they record `readonly`. | Worked around: U3's markers carry `?`, `+?` and `-?`, except on a mapped type without a type annotation, and tsdiff reads every form of `readonly`. | `known_gaps` f12; `accuracy` f12, f19, `u5_mapped_optional_modifier_sign_is_reported` |
| U6 | A property's `readonly` isn't recorded. | Worked around with U3's markers: `api.json` gives a `readonly` property or index signature `"readonly": true`. A property with neither a type annotation nor an initializer keeps no modifier. | `known_gaps` f13; `accuracy` `u6_a_readonly_change_is_reported`, `u6_u31_a_propertys_modifiers_are_keys` |
| U7 | `bigint` becomes `any`. | Worked around with U3's markers, for bigint literal types too. A const's bigint initializer, as in `declare const x = 12n`, still becomes `any`. | `known_gaps` f14a; `accuracy` f14a |
| U8 | `infer U` becomes `any`. | Worked around with U3's markers, for `infer U extends C` too. | `known_gaps` f14b; `accuracy` f14b, `u8_infer_renders_as_written` |
| U9 | In an exported generic, a type parameter is replaced by its constraint, so `v: T` reads like `v: object`. | Worked around with U3's markers: each use of a type parameter reads as its name, and the parameter as `T extends C`. A component's props that are a type parameter read as its constraint, so they stay listed. A type parameter used as a type argument of `Omit` or `Pick` in the same declaration still reads as its constraint, since ts-doc evaluates those arguments. | `known_gaps` f08; `accuracy` f08 and the u9 tests; `graph::syntax` unit tests |
| U10 | ts-doc's output types, `Node` and `PackageOutput`, can't be deserialized, and their JSON has no schema. | Worked around: tsdiff reads `api.json` with its own serde types, and a contract test fails a ts-doc bump that adds, renames or stops emitting a node kind. | `node_kinds` |
| U11 | Only paths ending in `.d.ts` are parsed as declarations, so `.d.mts` and `.d.cts` files aren't. | Worked around: tsdiff parses them under a virtual `.d.ts` name, then restores their paths. | `graph` unit tests `each_file_is_one_asset_however_it_is_reached`, `the_virtual_file_name_is_reserved` |
| U12 | An import type, `import("x").A`, becomes `any`. | Worked around: tsdiff rewrites each into a binding from a type-only import. `typeof import("x")` and a bare `import("x")` still become `any`, with a warning. | `graph` and `graph::rewrite` unit tests |
| U13 | ts-doc has no tagged releases and isn't published to crates.io. | Worked around: `Cargo.toml` pins a git rev, `meta.tsDoc` records it in each `api.json`, and `compare` fails on trees from different revs unless given `--allow-extractor-mismatch`. | `ts_doc_adapter` and `meta` unit tests |
| U14 | Of an overloaded function or member, only the last signature is kept. | Worked around: tsdiff renames every other signature before ts-doc parses the file, and folds them back into an intersection of the signatures after, which the report shows as a block or line per signature. Overloads of an `export default function`, of a member with a computed or numeric key, or split across merged declarations still keep only their last. | `known_gaps` f28; `accuracy` f23 and the u14 tests; `graph::rewrite` unit tests |
| U15 | Resolving a reference through an `export *` cycle overflows the stack, which aborts the process. | Worked around: tsdiff replaces each `export *` with the named re-exports TypeScript gives it, and fails on a cycle of named re-exports. | `graph_cycles`; `graph` unit test `named_re_export_cycles_fail` |
| U16 | `export * as ns` and exported namespace declarations are dropped. An exported `import * as ns`, and a qualified name such as `NS.Options`, stay opaque identifiers. | Namespace imports and `export * as`: worked around. tsdiff rewrites `export * as ns` as an exported namespace import, replaces each namespace import of a declaration file with an object type that lists the file's exports, and each `ns.T` with a reference to `T`. `ns.T.U` and an export typed `ns.T` stay opaque identifiers, without a diagnosis. A namespace import of a file with `export =`, or of a file whose imports lead back to the importing file, stays a name, and so does an `export * as` whose name is a reserved word or a string, or names something else in the file; `meta.droppedExports` lists those as `namespaceImport` and `exportStarAs`. A deprecated `export * as ns` isn't hidden. Namespace declarations: open, and `meta.droppedExports` lists them as `namespace`. | `known_gaps` f29a–f29c; `accuracy` f29a, f29b and the u16 tests; `extract_integration` `a_namespace_missing_from_api_json_is_listed`, `exports_extracted_only_as_a_name_are_listed`; `graph::namespace_exports` unit tests |
| U17 | An `extends` base that isn't merged into the interface, such as one from another package, loses its type arguments. | Fixed in ts-doc ("Keep type arguments of unmerged interface bases"), not yet pinned. | `known_gaps` f30; `accuracy` the u17 tests, ignored until the bump |
| U18 | A component's props alias is replaced by its value, which drops the alias's id, so the component doesn't depend on it. | Fixed in ts-doc on the local branch `tsdiff/ts-doc-fixes`, not upstream yet: "Keep a props alias's id". tsdiff can't recover the id itself. After the bump, a component's `props` can be the alias's node. | `known_gaps` f31; `accuracy` u18, ignored until the bump |
| U19 | An interface's `extends` bases are flattened into it, which drops their ids. A change to a base shows in each interface that extends it, but the report can't name the base as its cause. | Tripwire only. | `known_gaps` f32 |
| U20 | `export *` re-exports `default`, which TypeScript leaves out. | Worked around by U15's flattening. | `known_gaps` f33; `graph` unit test `export_star_skips_default` |
| U21 | A module's `export *` merge is cached while a cycle partner is still empty, so names that come through the cycle are lost. | Worked around by U15's flattening. | `known_gaps` f34; `graph_cycles` |
| U22 | `export default` of a name, and `export =`, are dropped. | Worked around for an identifier: tsdiff rewrites `export default x` as `export { x as default }`, and `export = x` as `export { x as "export=" }`, TypeScript's name for that export, and carries the assignment's JSDoc, so a deprecated or `@private` assignment hides the export. Diagnosed for a qualified name, as in `export = N.x`, which stays dropped: `meta.droppedExports` lists it as `exportDefaultName` or `exportEquals`. | `known_gaps` f35a, f35b; `accuracy` f35a–f35c; `extract_integration` `a_default_export_of_a_name_missing_from_api_json_is_listed`, `an_export_assignment_missing_from_api_json_is_listed`, `export_assignments_of_an_identifier_are_not_listed`; `graph::export_assignments` unit tests |
| U23 | ts-doc panics on a string literal type with a lone surrogate, and on a local `export {"a"}`. | Worked around: tsdiff fails the package with an error instead. | `known_gaps` f36a, f36b; `graph::rewrite` unit test `input_ts_doc_would_panic_on_is_rejected` |
| U24 | Packaging nested type applications takes time exponential in their depth: `Array<Array<…>>` 26 deep takes about 10 s. | Not handled: RSP isn't affected, and a timing test would be flaky. | none |
| U25 | In a declaration file without `export {…}`, `export *`, `export =` or `export default` of an expression, TypeScript exports every top-level declaration, but ts-doc exports only those marked `export`. | Worked around: tsdiff marks them `export` before ts-doc parses the file. | `known_gaps` f37; `accuracy` f37 and the u25 tests; `extract_integration` `implicit_exports_are_not_listed`; the `implicit-export-star` fixture; `graph::implicit_exports` and `export_coverage` unit tests |
| U26 | `@deprecated` and `@private` both set access to `"private"`. | By design (D13): tsdiff leaves out every export and member whose access is private or protected, so deprecating one is reported as removing it, un-deprecating it as adding it, and a change to it while deprecated isn't reported. Tags are read as ts-doc reads them, not as TypeScript 7 does. | `known_gaps` f38, f38b; `accuracy` f38–f38c, f39c and the u26 tests, three of them ignored: one as a documented divergence, two until U27's follow-ups; `component_normalizer` unit test `forward_ref_exotic_component_keeps_its_access` |
| U27 | A const typed by another type's name gives that type its JSDoc, and an interface, class or component also its id and name, so references to the type render as the const. | Worked around: tsdiff types each such top-level const by a new alias of its type instead, and removes the aliases from ts-doc's output. A const typed by `typeof`, and one exported by `export {…}`, are still affected. | `known_gaps` f39, f39c; `accuracy` f39, f39b and the u27 tests, two of them ignored |
| U28 | Of an interface declared more than once in a scope, only the last declaration is kept, losing the earlier ones' members and bases. | Fixed in ts-doc on the local branch `tsdiff/ts-doc-fixes`, not upstream yet: "Merge interface declarations". The merged interface lists a base that both declarations extend twice, keeps only the last signature of a method overloaded across declarations, and takes a later declaration's description and access over an earlier one's, though TypeScript deprecates a merged interface only if every declaration is deprecated. | `known_gaps` u28; `accuracy` u28, ignored until the bump |
| U29 | `@deprecated` on an export specifier, as in `export { /** @deprecated */ X as Old }`, is dropped. | Worked around: tsdiff reads each specifier's JSDoc itself, taking the comments TypeScript takes and reading their tags as ts-doc does, and hides that export and the exports that re-export it. | `known_gaps` u29; `accuracy` u29 tests; `graph::rewrite` unit test `export_specifiers_jsdoc_gives_their_access` |
| U30 | A class property without a type annotation becomes `any`, even with a literal initializer, which is how a declaration file gives a `readonly` property a literal type, as in `static readonly type = "item"`. | Worked around: tsdiff makes a class property's literal initializer its type, so `= "item"` reads as `: "item"`. Another initializer still becomes `any`. | `known_gaps` u30; `accuracy` u30 tests; `graph::syntax` unit test `a_class_propertys_literal_initializer_becomes_its_type` |
| U31 | A property's `static` isn't recorded, though a method's is. | Worked around with U3's markers, as for U6: `api.json` gives a `static` property, index signature or accessor `"static": true`. The report shows `static` before a property, and before a method too. | `known_gaps` u31; `accuracy` `u31_a_static_change_is_reported`, `u6_u31_a_propertys_modifiers_are_keys` |
| U32 | `Omit` or `Pick` of a type whose keys it can't find, such as one it can't resolve or a union, is named after that type, under the `Omit` or `Pick` arguments: `Omit<Base<string>, 'a'>` reads as `Base<Base<string>, 'a'>`. | Fixed in ts-doc ("Keep Omit and Pick of types whose keys aren't known"), not yet pinned. | `known_gaps` u32; `accuracy` u32, ignored until the bump |

## Gaps without an id

- ts-doc ignores `import X = N.Q`, so a reference to `X` stays an opaque
  identifier, like a qualified name (U16), and a change to `N.Q` isn't
  reported through it. tsdiff keeps `X` local, as TypeScript does (`accuracy`
  `u25_import_equals_alias_stays_local`), but nothing else compensates, and
  no tripwire pins it.
- A type parameter whose constraint uses it, as in `T extends Array<T>` or
  `T extends Node<T>`, overflows ts-doc's stack, which aborts the process.
  RSP's extraction doesn't hit one. Not handled: a test would abort its test
  binary.
- A method signature's `?`, as in `m?(): void`, isn't recorded, since
  ts-doc's method node has no `optional`. Nothing compensates, and no
  tripwire pins it.
