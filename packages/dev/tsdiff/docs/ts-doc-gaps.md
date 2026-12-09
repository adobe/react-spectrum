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
| U2 | Enums are left out of the exports. | Diagnosed: `meta.droppedExports` lists each as `enum`. | `known_gaps` f18; `extract_integration` `an_enum_missing_from_api_json_is_listed` |
| U3 | A type predicate (`x is T`) becomes `any`. | Tripwire only. | `known_gaps` f09 |
| U4 | Optional and rest tuple elements become `any`. | Tripwire only. | `known_gaps` f10, f11 |
| U5 | Mapped types don't record the `?` modifier, and mix `true` and `"-"` in how they record `readonly`. | `?`: tripwire only. `readonly`: worked around, since tsdiff reads every form. | `known_gaps` f12; `accuracy` f19 |
| U6 | A property's `readonly` isn't recorded. | Tripwire only. | `known_gaps` f13 |
| U7 | `bigint` becomes `any`. | Tripwire only. | `known_gaps` f14a |
| U8 | `infer U` becomes `any`. | Tripwire only. | `known_gaps` f14b |
| U9 | In an exported generic, a type parameter is replaced by its constraint, so `v: T` reads like `v: object`. | Tripwire only. | `known_gaps` f08 |
| U10 | ts-doc's output types, `Node` and `PackageOutput`, can't be deserialized, and their JSON has no schema. | Worked around: tsdiff reads `api.json` with its own serde types, and a contract test fails a ts-doc bump that adds, renames or stops emitting a node kind. | `node_kinds` |
| U11 | Only paths ending in `.d.ts` are parsed as declarations, so `.d.mts` and `.d.cts` files aren't. | Worked around: tsdiff parses them under a virtual `.d.ts` name, then restores their paths. | `graph` unit tests `each_file_is_one_asset_however_it_is_reached`, `the_virtual_file_name_is_reserved` |
| U12 | An import type, `import("x").A`, becomes `any`. | Worked around: tsdiff rewrites each into a binding from a type-only import. `typeof import("x")` and a bare `import("x")` still become `any`, with a warning. | `graph` and `graph::rewrite` unit tests |
| U13 | ts-doc has no tagged releases and isn't published to crates.io. | Worked around: `Cargo.toml` pins a git rev, `meta.tsDoc` records it in each `api.json`, and `compare` fails on trees from different revs unless given `--allow-extractor-mismatch`. | `ts_doc_adapter` and `meta` unit tests |
| U14 | Only the last overload of a function is kept. | Tripwire only. | `known_gaps` f28; `accuracy` f23 |
| U15 | Resolving a reference through an `export *` cycle overflows the stack, which aborts the process. | Worked around: tsdiff replaces each `export *` with the named re-exports TypeScript gives it, and fails on a cycle of named re-exports. | `graph_cycles`; `graph` unit test `named_re_export_cycles_fail` |
| U16 | `export * as ns` and exported namespace declarations are dropped. An exported `import * as ns`, and a qualified name such as `NS.Options`, stay opaque identifiers. | Diagnosed: `meta.droppedExports` lists the dropped ones as `exportStarAs` and `namespace`. The identifiers aren't diagnosed, and only the namespace import has a tripwire. | `known_gaps` f29a–f29c; `extract_integration` `a_namespace_missing_from_api_json_is_listed`, `a_namespace_reexport_missing_from_api_json_is_listed` |
| U17 | An `extends` base that isn't merged into the interface, such as one from another package, loses its type arguments. | Tripwire only. | `known_gaps` f30 |
| U18 | A component's props alias is replaced by its value, which drops the alias's id, so the component doesn't depend on it. | Tripwire only: tsdiff can't recover the id. | `known_gaps` f31 |
| U19 | An interface's `extends` bases are flattened into it, which drops their ids. A change to a base shows in each interface that extends it, but the report can't name the base as its cause. | Tripwire only. | `known_gaps` f32 |
| U20 | `export *` re-exports `default`, which TypeScript leaves out. | Worked around by U15's flattening. | `known_gaps` f33; `graph` unit test `export_star_skips_default` |
| U21 | A module's `export *` merge is cached while a cycle partner is still empty, so names that come through the cycle are lost. | Worked around by U15's flattening. | `known_gaps` f34; `graph_cycles` |
| U22 | `export default` of a name, and `export =`, are dropped. | Diagnosed: `meta.droppedExports` lists them as `exportDefaultName` and `exportEquals`. | `known_gaps` f35a, f35b; `extract_integration` `a_default_export_of_a_name_missing_from_api_json_is_listed`, `an_export_assignment_missing_from_api_json_is_listed` |
| U23 | ts-doc panics on a string literal type with a lone surrogate, and on a local `export {"a"}`. | Worked around: tsdiff fails the package with an error instead. | `known_gaps` f36a, f36b; `graph::rewrite` unit test `input_ts_doc_would_panic_on_is_rejected` |
| U24 | Packaging nested type applications takes time exponential in their depth: `Array<Array<…>>` 26 deep takes about 10 s. | Not handled: RSP isn't affected, and a timing test would be flaky. | none |
| U25 | In a declaration file without `export {…}`, `export *`, `export =` or `export default` of an expression, TypeScript exports every top-level declaration, but ts-doc exports only those marked `export`. | Worked around: tsdiff marks them `export` before ts-doc parses the file. | `known_gaps` f37; `accuracy` f37 and the u25 tests; `extract_integration` `implicit_exports_are_not_listed`; the `implicit-export-star` fixture; `graph::implicit_exports` and `export_coverage` unit tests |
| U26 | `@deprecated` and `@private` both set access to `"private"`. | By design (D13): tsdiff leaves out every export and member whose access is private or protected, so deprecating one is reported as removing it, un-deprecating it as adding it, and a change to it while deprecated isn't reported. Tags are read as ts-doc reads them, not as TypeScript 7 does. | `known_gaps` f38, f38b; `accuracy` f38–f38c, f39c and the u26 tests, three of them ignored: one as a documented divergence, two until U27's follow-ups; `component_normalizer` unit test `forward_ref_exotic_component_keeps_its_access` |
| U27 | A const typed by another type's name gives that type its JSDoc, and an interface, class or component also its id and name, so references to the type render as the const. | Worked around: tsdiff types each such top-level const by a new alias of its type instead, and removes the aliases from ts-doc's output. A const typed by `typeof`, and one exported by `export {…}`, are still affected. | `known_gaps` f39, f39c; `accuracy` f39, f39b and the u27 tests, two of them ignored |
| U28 | Of an interface declared more than once in a scope, only the last declaration is kept, losing the earlier ones' members and bases. | Fixed in ts-doc, not yet pinned. | `known_gaps` u28; `accuracy` u28, ignored until the bump |
| U29 | `@deprecated` on an export specifier, as in `export { /** @deprecated */ X as Old }`, is dropped. | Worked around: tsdiff reads each specifier's JSDoc itself, taking the comments TypeScript takes and reading their tags as ts-doc does, and hides that export and the exports that re-export it. | `known_gaps` u29; `accuracy` u29 tests; `graph::rewrite` unit test `export_specifiers_jsdoc_gives_their_access` |

## Gaps without an id

- ts-doc ignores `import X = N.Q`, so a reference to `X` stays an opaque
  identifier, like a qualified name (U16), and a change to `N.Q` isn't
  reported through it. tsdiff keeps `X` local, as TypeScript does (`accuracy`
  `u25_import_equals_alias_stays_local`), but nothing else compensates, and
  no tripwire pins it.
