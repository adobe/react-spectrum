//! End-to-end API diff accuracy tests.
//!
//! Test names prefixed `u<N>_` correspond to gaps in `docs/ts-doc-gaps.md`;
//! `f<N>_` prefixes are historical case IDs kept for cross-reference with
//! `known_gaps.rs`.
//!
//! `#[ignore]`d tests use one of two reasons (run with
//! `cargo test --test accuracy -- --ignored`):
//! - `ts-doc bump: <gap>` — waiting on an upstream `ts-doc` fix.
//! - `documented divergence: <gap>` — intentional difference from TypeScript.
//!
//! Covered elsewhere: `ts-doc` lossiness tripwires live in `known_gaps.rs`,
//! and workspace/installed symlink symmetry is tested by the `f20-symmetry`
//! fixture.

#[macro_use]
mod common;

use std::collections::BTreeMap;
use std::path::Path;

use common::{api, api_value, diff, diff_dts, raw, ENTRY, PACKAGE};
use serde_json::json;
use tempfile::TempDir;
use tsdiff::api_json::{ApiJson, TypeNode};
use tsdiff::component_normalizer::normalize_components;
use tsdiff::differ::diff_package;
use tsdiff::link_ids::{stabilize, PackageResolver};

/// A package root on disk, which [`stable_api`] needs to name link ids.
fn package_root() -> TempDir {
    let dir = TempDir::new_in(env!("CARGO_TARGET_TMPDIR")).unwrap();
    let manifest = format!(r#"{{"name":"{PACKAGE}"}}"#);
    std::fs::write(dir.path().join("package.json"), manifest).unwrap();
    dir
}

/// [`api`] with link ids stabilized as `get-local-api` does. File paths are
/// relative to `root`, and the first file is the entry.
fn stable_api(root: &Path, files: &[(&str, &str)]) -> ApiJson {
    let paths: Vec<String> = files
        .iter()
        .map(|(path, _)| root.join(path).to_string_lossy().into_owned())
        .collect();
    let files: Vec<(&str, &str)> = paths
        .iter()
        .zip(files)
        .map(|(path, (_, source))| (path.as_str(), *source))
        .collect();
    let json = serde_json::to_string(&raw(&files)).unwrap();
    let json = stabilize(&json, &mut PackageResolver::default()).unwrap();
    let mut api: ApiJson = serde_json::from_str(&json).unwrap();
    normalize_components(&mut api);
    api
}

#[test]
fn f01_exported_type_alias_change_is_reported() {
    assert_api_diff!(
        base: "export type Mode = 'a' | 'b';",
        branch: "export type Mode = 'a' | 'c';",
        @"
    ### @test/pkg

    #### @test/pkg:Mode
    ```diff
     Mode {
    -  Mode: 'a' | 'b'
    +  Mode: 'a' | 'c'
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn f02_dependency_annotations_are_populated() {
    let base = api(&[(
        ENTRY,
        "export interface B { x: string; }\nexport interface A { b: B; }",
    )]);
    let branch = api(&[(
        ENTRY,
        "export interface B { x: number; }\nexport interface A { b: B; }",
    )]);
    let diff = diff_package(PACKAGE, &base, &branch, true);
    let b = diff
        .diffs
        .iter()
        .find(|d| d.qualified_name.ends_with(":B"))
        .expect("B changed");
    assert!(
        b.affects.iter().any(|name| name.ends_with(":A")),
        "{diff:#?}"
    );
}

#[test]
fn f03_optional_callback_param_change_is_reported() {
    assert_api_diff!(
        base: "export interface P { cb: (a: string, b: number) => void; }",
        branch: "export interface P { cb: (a: string, b?: number) => void; }",
    );
}

/// Generic parameters are part of a callback's signature.
#[test]
fn f03_callback_type_parameter_change_is_reported() {
    assert_api_diff!(
        base: "export interface P { cb: <T>(a: T) => void; }",
        branch: "export interface P { cb: <T extends string>(a: T) => void; }",
    );
}

#[test]
fn f04_boolean_literal_change_is_reported() {
    assert_api_diff!(
        base: "export interface P { flag: true; }",
        branch: "export interface P { flag: false; }",
    );
}

#[test]
fn f05_union_of_function_precedence_is_unambiguous() {
    assert_api_diff!(
        base: "export interface P { f: (() => void) | string; }",
        branch: "export interface P { f: () => void | string; }",
    );
}

#[test]
fn f05_type_operator_precedence_is_unambiguous() {
    assert_api_diff!(
        base: "interface A { a: 1 }\ninterface B { b: 1 }\nexport interface P { k: keyof (A | B); }",
        branch: "interface A { a: 1 }\ninterface B { b: 1 }\nexport interface P { k: keyof A | B; }",
    );
}

#[test]
fn f05_indexed_access_precedence_is_unambiguous() {
    assert_api_diff!(
        base: "interface A { x: 1 }\ninterface B { x: 2 }\nexport interface P { v: (A | B)['x']; }",
        branch: "interface A { x: 1 }\ninterface B { x: 2 }\nexport interface P { v: A | B['x']; }",
    );
}

/// One literal containing `' | '` must not read like a union of two.
#[test]
fn f05_string_literal_quotes_are_unambiguous() {
    assert_api_diff!(
        base: r#"export interface P { v: "a' | 'b"; }"#,
        branch: "export interface P { v: 'a' | 'b'; }",
    );
}

/// `object` excludes primitives and `{}` doesn't, so they must read
/// differently, as a property's type and as a type parameter's constraint.
#[test]
fn changing_object_to_an_empty_object_type_is_reported() {
    let report = diff_dts(
        "export interface P { v: object }",
        "export interface P { v: {} }",
    );
    assert!(has_diff_line(&report, '-', &["v: object"]), "{report}");
    assert!(has_diff_line(&report, '+', &["v: {}"]), "{report}");
    let report = diff_dts(
        "export interface P<T extends object> { v: T }",
        "export interface P<T extends {}> { v: T }",
    );
    assert!(
        has_diff_line(&report, '-', &["T extends object"]),
        "{report}"
    );
    assert!(has_diff_line(&report, '+', &["T extends {}"]), "{report}");
}

#[test]
fn f06_union_member_reorder_is_not_reported() {
    assert_no_api_diff!(
        base: "export interface P { v: 'a' | 'b'; }",
        branch: "export interface P { v: 'b' | 'a'; }",
    );
}

#[test]
fn f07_function_export_rest_param_change_is_reported() {
    assert_api_diff!(
        base: "export declare function f(...args: string[]): void;",
        branch: "export declare function f(args: string[]): void;",
    );
}

/// Arguments are positional, so swapping two parameters breaks callers.
#[test]
fn f07_function_export_param_reorder_is_reported() {
    assert_api_diff!(
        base: "export declare function f(a: string, b: number): void;",
        branch: "export declare function f(b: number, a: string): void;",
        @"
    ### @test/pkg

    #### @test/pkg:f
    ```diff
     f {
    +  b: number
       a: string
    -  b: number
       returnVal: void
     }
    ```
    -----------------------------------
    "
    );
}

/// ts-doc names every destructured parameter `unknown`, so parameters can't
/// be keyed by name.
#[test]
fn f07_function_export_destructured_params_are_all_compared() {
    assert_api_diff!(
        base: "export declare function f({ a }: { a: string }, [b]: string[]): void;",
        branch: "export declare function f({ a }: { a: number }, [b]: string[]): void;",
        @"
    ### @test/pkg

    #### @test/pkg:f
    ```diff
     f {
       unknown: {
    -  a: string
    +  a: number
     }
       unknown: Array<string>
       ...
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn f16_exported_const_type_change_is_reported() {
    assert_api_diff!(
        base: "export declare const x: string;",
        branch: "export declare const x: number;",
        @"
    ### @test/pkg

    #### @test/pkg:x
    ```diff
     x {
    -  x: string
    +  x: number
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn f17_exported_const_unknown_to_string_is_reported() {
    assert_api_diff!(
        base: "export declare const x: unknown;",
        branch: "export declare const x: string;",
        @"
    ### @test/pkg

    #### @test/pkg:x
    ```diff
     x {
    -  x: unknown
    +  x: string
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn f19_readonly_mapped_type_loads() {
    let loaded = api(&[(
        ENTRY,
        "export interface P { m: { readonly [K in 'a']: string }; }",
    )]);
    assert!(loaded.exports.contains_key("P"));
}

#[test]
fn f19_mapped_readonly_modifier_change_is_reported() {
    assert_api_diff!(
        base: "export interface P { m: { [K in 'a']: string }; }",
        branch: "export interface P { m: { readonly [K in 'a']: string }; }",
        @"
    ### @test/pkg

    #### @test/pkg:P
    ```diff
     P {
    -  m: { [K in 'a']: string }
    +  m: { readonly [K in 'a']: string }
     }
    ```
    -----------------------------------
    "
    );
    assert_api_diff!(
        base: "export interface P { m: { readonly [K in 'a']: string }; }",
        branch: "export interface P { m: { -readonly [K in 'a']: string }; }",
    );
}

#[test]
fn f21_non_exported_referenced_interface_change_is_reported() {
    assert_api_diff!(
        base: "interface Options { a: string; }\nexport interface P { opts: Options; }\nexport {};",
        branch: "interface Options { a: number; }\nexport interface P { opts: Options; }\nexport {};",
        @"
    ### Referenced types

    #### @test/pkg:Options
    ```diff
     Options {
    -  a: string
    +  a: number
     }
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    "
    );
}

/// Declarations are matched by their stable link id, so moving one to
/// another file isn't a change.
#[test]
fn f21_referenced_declaration_moved_to_another_file_is_not_reported() {
    let root = package_root();
    let base = stable_api(
        root.path(),
        &[
            (
                "index.d.ts",
                "import {Options} from './a';\nexport interface P { opts: Options; }",
            ),
            ("a.d.ts", "export interface Options { a: string; }"),
        ],
    );
    let branch = stable_api(
        root.path(),
        &[
            (
                "index.d.ts",
                "import {Options} from './b';\nexport interface P { opts: Options; }",
            ),
            ("b.d.ts", "export interface Options { a: string; }"),
        ],
    );
    assert!(
        base.links.contains_key("@test/pkg:Options"),
        "{:?}",
        base.links.keys()
    );
    assert_eq!(diff(&base, &branch), "");
}

/// A second `Options` moves both ids to the `<package>:<path>:<Name>` form.
/// The unchanged one still matches its old id by content.
#[test]
fn f21_referenced_declaration_matches_across_a_new_name_collision() {
    let root = package_root();
    let base = stable_api(
        root.path(),
        &[
            (
                "index.d.ts",
                "import {Options} from './a';\nexport interface P { opts: Options; }",
            ),
            ("a.d.ts", "export interface Options { a: string; }"),
        ],
    );
    let branch = stable_api(
        root.path(),
        &[
            (
                "index.d.ts",
                "import {Options} from './a';\nimport {Options as Other} from './b';\n\
                 export interface P { opts: Options; other: Other; }",
            ),
            ("a.d.ts", "export interface Options { a: string; }"),
            ("b.d.ts", "export interface Options { b: number; }"),
        ],
    );
    insta::assert_snapshot!(diff(&base, &branch), @"
    ### @test/pkg

    #### @test/pkg:P
    changed by:
     - @test/pkg:b:Options

    ```diff
     P {
       opts: Options
    +  other: Options
     }
    ```
    -----------------------------------


    ### Referenced types

    #### @test/pkg:b:Options
    ```diff
    +Options {
    +
    +  b: number
    +}
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    ");
}

/// When each side has one candidate with the same package and name, a
/// changed declaration still matches its old id.
#[test]
fn f21_referenced_declaration_matches_by_package_and_name() {
    let root = package_root();
    let base = stable_api(
        root.path(),
        &[
            (
                "index.d.ts",
                "import {Options as Internal} from './a';\nexport interface P { opts: Internal; }",
            ),
            ("a.d.ts", "export interface Options { a: string; }"),
        ],
    );
    let branch = stable_api(
        root.path(),
        &[
            (
                "index.d.ts",
                "import {Options as Internal} from './a';\nexport interface P { opts: Internal; }\n\
                 export interface Options { z: boolean; }",
            ),
            ("a.d.ts", "export interface Options { a: number; }"),
        ],
    );
    insta::assert_snapshot!(diff(&base, &branch), @"
    ### @test/pkg

    #### @test/pkg:Options
    ```diff
    +Options {
    +
    +  z: boolean
    +}
    ```
    -----------------------------------


    ### Referenced types

    #### @test/pkg:a:Options
    ```diff
     Options {
    -  a: string
    +  a: number
     }
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    ");
}

/// A referenced declaration that becomes exported is reported once, as an
/// added export.
#[test]
fn f21_referenced_declaration_becoming_exported_is_reported_once() {
    assert_api_diff!(
        base: "interface Options { a: string; }\nexport interface P { opts: Options; }\nexport {};",
        branch: "export interface Options { a: string; }\nexport interface P { opts: Options; }\nexport {};",
        @"
    ### @test/pkg

    #### @test/pkg:Options
    ```diff
    +Options {
    +
    +  a: string
    +}
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    "
    );
}

/// ts-doc records changes to unexported referenced interfaces in `links`, so
/// tsdiff has what it needs.
#[test]
fn f21_raw_links_capture_the_change() {
    let base = raw(&[(
        ENTRY,
        "interface Options { a: string; }\nexport interface P { opts: Options; }",
    )]);
    let branch = raw(&[(
        ENTRY,
        "interface Options { a: number; }\nexport interface P { opts: Options; }",
    )]);
    assert_ne!(base["links"], branch["links"]);
}

#[test]
fn f22_non_exported_referenced_alias_change_is_reported() {
    assert_api_diff!(
        base: "type Size = 'S' | 'M';\nexport interface P { size: Size; }\nexport {};",
        branch: "type Size = 'S' | 'L';\nexport interface P { size: Size; }\nexport {};",
        @"
    ### Referenced types

    #### @test/pkg:Size
    ```diff
     Size {
    -  Size: 'M' | 'S'
    +  Size: 'L' | 'S'
     }
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    "
    );
}

/// Each overload renders as its own block, in declaration order.
#[test]
fn f23_overload_change_is_reported() {
    assert_api_diff!(
        base: "export declare function f(a: string): void;\nexport declare function f(a: number): void;",
        branch: "export declare function f(a: string): void;\nexport declare function f(a: boolean): void;",
        @"
    ### @test/pkg

    #### @test/pkg:f
    ```diff
     f {
       ...
     }
     f {
    -  a: number
    +  a: boolean
       returnVal: void
     }
    ```
    -----------------------------------
    "
    );
}

/// ts-doc keeps only the last signature of an overloaded function (U14).
#[test]
fn u14_first_overload_change_is_reported() {
    assert_api_diff!(
        base: "export declare function f(a: string): void;\nexport declare function f(a: number): void;",
        branch: "export declare function f(a: boolean): void;\nexport declare function f(a: number): void;",
        @"
    ### @test/pkg

    #### @test/pkg:f
    ```diff
     f {
    -  a: string
    +  a: boolean
       returnVal: void
     }
       ...
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn u14_added_overload_is_reported() {
    assert_api_diff!(
        base: "export declare function f(a: number): string;",
        branch: "export declare function f(a: string): string;\nexport declare function f(a: number): string;",
        @"
    ### @test/pkg

    #### @test/pkg:f
    ```diff
     f {
    +  a: string
    +  returnVal: string
    +}
    +f {
    +
       a: number
       returnVal: string
     }
    ```
    -----------------------------------
    "
    );
}

/// Overloads that end the file keep every signature when the last one ends
/// in a type a syntax marker wraps and has no final `;`.
#[test]
fn u14_overloads_at_the_end_of_a_file_keep_every_signature() {
    let json = api_value(&[(
        ENTRY,
        "export declare function f(x: unknown): x is string;\n\
         export declare function f(x: number): x is number",
    )]);
    assert_eq!(json["exports"]["f"]["type"], "intersection", "{json}");
    assert_eq!(
        json["exports"]["f"]["types"].as_array().map(Vec::len),
        Some(2),
        "{json}"
    );
}

/// Overloads exported by `export { f }` and re-exported by another file
/// under another name keep every signature, each named by the export.
#[test]
fn u14_reexported_overloads_keep_every_signature() {
    let files = |last: &str| {
        [
            (ENTRY, "export { f as g } from './a';".to_string()),
            (
                "/a.d.ts",
                format!("declare function f(a: string): void;\ndeclare function f(a: {last}): void;\nexport {{ f }};"),
            ),
        ]
    };
    let api_of = |last: &str| {
        let files = files(last);
        let files: Vec<(&str, &str)> = files.iter().map(|(p, s)| (*p, s.as_str())).collect();
        api(&files)
    };
    let base = api_of("number");
    let Some(signatures) = base.exports["g"].overloads() else {
        panic!("{:?}", base.exports["g"]);
    };
    let names: Vec<_> = signatures
        .iter()
        .map(|signature| match signature {
            TypeNode::Function { name, .. } => name.as_deref(),
            other => panic!("{other:?}"),
        })
        .collect();
    assert_eq!(names, [Some("g"), Some("g")]);
    let report = diff(&base, &api_of("boolean"));
    insta::assert_snapshot!(report, @"
    ### @test/pkg

    #### @test/pkg:g
    ```diff
     g {
       ...
     }
     g {
    -  a: number
    +  a: boolean
       returnVal: void
     }
    ```
    -----------------------------------
    ");
}

/// A deprecated or `@private` signature is absent, as a deprecated export is
/// (U26), and so is a function whose every signature is.
#[test]
fn u14_deprecated_overload_is_removed() {
    assert_api_diff!(
        base: "export declare function f(a: string): void;\nexport declare function f(a: number): void;\nexport declare function g(a: string): void;\nexport declare function g(a: number): void;",
        branch: "export declare function f(a: string): void;\n/** @deprecated */\nexport declare function f(a: number): void;\n/** @private */\nexport declare function g(a: string): void;\n/** @deprecated */\nexport declare function g(a: number): void;",
        @"
    ### @test/pkg

    #### @test/pkg:f
    ```diff
     f {
       ...
       returnVal: void
     }
    -f {
    -
    -  a: number
    -  returnVal: void
    -}
    ```

    #### @test/pkg:g
    ```diff
    -g {
    -
    -  a: string
    -  returnVal: void
    -}
    -g {
    -
    -  a: number
    -  returnVal: void
    -}
    ```
    -----------------------------------
    "
    );
    assert_no_api_diff!(
        base: "/** @private */\nexport declare function f(a: string): void;\n/** @deprecated */\nexport declare function f(a: number): void;",
        branch: "/** @private */\nexport declare function f(a: string): void;\n/** @deprecated */\nexport declare function f(a: boolean): void;",
    );
}

/// `export { f as g }` names ts-doc's last signature `g`, and every other
/// signature follows it.
#[test]
fn u14_renamed_overloads_keep_the_export_name() {
    let api = api(&[(
        ENTRY,
        "declare function f(a: string): void;\ndeclare function f(a: number): void;\nexport { f as g };",
    )]);
    let names: Vec<_> = api.exports.keys().collect();
    assert_eq!(names, ["g"]);
    let Some(signatures) = api.exports["g"].overloads() else {
        panic!("{:?}", api.exports["g"]);
    };
    let names: Vec<_> = signatures
        .iter()
        .map(|signature| match signature {
            TypeNode::Function { name, .. } => name.as_deref(),
            other => panic!("{other:?}"),
        })
        .collect();
    assert_eq!(names, [Some("g"), Some("g")]);
}

/// Each signature of an overloaded component is a component.
#[test]
fn u14_overloaded_component_keeps_every_signature() {
    assert_api_diff!(
        base: "import { JSX } from 'react';\nexport declare function C(props: { a: string }): JSX.Element;\nexport declare function C(props: { b: number }): JSX.Element;",
        branch: "import { JSX } from 'react';\nexport declare function C(props: { a: boolean }): JSX.Element;\nexport declare function C(props: { b: boolean }): JSX.Element;",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  a: string
    +  a: boolean
     }
     C {
    -  b: number
    +  b: boolean
     }
    ```
    -----------------------------------
    "
    );
}

/// `typeof f & typeof g` isn't an overloaded function.
#[test]
fn u14_intersection_of_functions_is_not_overloaded() {
    let api = api(&[(
        ENTRY,
        "declare function f(a: string): void;\ndeclare function g(a: number): void;\nexport declare const h: typeof f & typeof g;",
    )]);
    assert!(matches!(api.exports["h"], TypeNode::Intersection { .. }));
    assert!(api.exports["h"].overloads().is_none());
}

#[test]
fn u14_interface_method_overload_change_is_reported() {
    assert_api_diff!(
        base: "export interface I { m(a: string): void; m(a: number): void; p: string; }",
        branch: "export interface I { m(a: boolean): void; m(a: number): void; p: string; }",
        @"
    ### @test/pkg

    #### @test/pkg:I
    ```diff
     I {
    -  m: (a: string) => void
    +  m: (a: boolean) => void
       m: (a: number) => void
       p: string
     }
    ```
    -----------------------------------
    "
    );
}

/// Call and construct signatures overload too.
#[test]
fn u14_call_and_construct_signature_changes_are_reported() {
    assert_api_diff!(
        base: "export interface F { (a: string): string; (a: number): number; new (a: string): F; new (a: number): F; }",
        branch: "export interface F { (a: string): boolean; (a: number): number; new (a: boolean): F; new (a: number): F; }",
        @"
    ### @test/pkg

    #### @test/pkg:F
    ```diff
     F {
    -  : (a: string) => string
    +  : (a: string) => boolean
       : (a: number) => number
    -  constructor: (a: string) => F
    +  constructor: (a: boolean) => F
       constructor: (a: number) => F
     }
    ```
    -----------------------------------
    "
    );
}

/// An object type's members render inline, one line per signature.
#[test]
fn u14_type_literal_overload_change_is_reported() {
    assert_api_diff!(
        base: "export type S = { (a: string): string; (a: number): number; };\nexport interface P { s: { m(a: string): void; m(a: number): void; }; }",
        branch: "export type S = { (a: boolean): string; (a: number): number; };\nexport interface P { s: { m(a: boolean): void; m(a: number): void; }; }",
        @"
    ### @test/pkg

    #### @test/pkg:P
    ```diff
     P {
       s: {
    -    m: (a: string) => void
    +    m: (a: boolean) => void
         m: (a: number) => void
       }
     }
    ```

    #### @test/pkg:S
    ```diff
     S {
       S: {
    -  : (a: string) => string
    +  : (a: boolean) => string
       : (a: number) => number
     }
     }
    ```
    -----------------------------------
    "
    );
}

/// Class methods and constructors overload too; a constructor returns
/// nothing.
#[test]
fn u14_class_overload_changes_are_reported() {
    assert_api_diff!(
        base: "export declare class C { constructor(a: string); constructor(a: number); m(a: string): void; m(a: number): void; }",
        branch: "export declare class C { constructor(a: boolean); constructor(a: number); m(a: boolean): void; m(a: number): void; }",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  constructor: (a: string) => void
    +  constructor: (a: boolean) => void
       constructor: (a: number) => void
    -  m: (a: string) => void
    +  m: (a: boolean) => void
       m: (a: number) => void
     }
    ```
    -----------------------------------
    "
    );
}

/// A deprecated, `@private` or `private` signature of a member is absent, and
/// so is a member whose every signature is.
#[test]
fn u14_private_member_overload_is_removed() {
    assert_api_diff!(
        base: "export declare class C {\n  m(a: string): void;\n  m(a: number): void;\n  n(a: string): void;\n  n(a: number): void;\n}\nexport interface I {\n  m(a: string): void;\n  m(a: number): void;\n}",
        branch: "export declare class C {\n  m(a: string): void;\n  private m(a: number): void;\n  /** @private */\n  n(a: string): void;\n  /** @deprecated */\n  n(a: number): void;\n}\nexport interface I {\n  /** @deprecated */\n  m(a: string): void;\n  m(a: number): void;\n}",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
       m: (a: string) => void
    -  m: (a: number) => void
    -  n: (a: string) => void
    -  n: (a: number) => void
     }
    ```

    #### @test/pkg:I
    ```diff
     I {
    -  m: (a: string) => void
       m: (a: number) => void
     }
    ```
    -----------------------------------
    "
    );
}

/// A class's static and instance methods of the same name each keep every
/// signature (U14, U39).
#[test]
fn u14_u39_static_and_instance_overloads_keep_every_signature() {
    assert_api_diff!(
        base: "export interface I {}",
        branch: "export interface I {}\nexport declare class C { static m(a: string): void; static m(a: number): void; m(a: boolean): void; }",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
    +C {
    +
    +  static m: (a: string) => void
    +  static m: (a: number) => void
    +  m: (a: boolean) => void
    +}
    ```
    -----------------------------------
    "
    );
}

#[test]
fn f24_class_method_change_is_reported() {
    assert_api_diff!(
        base: "export declare class C { m(a: string): void; p: string; }",
        branch: "export declare class C { m(a: number): void; p: string; }",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  m: (a: string) => void
    +  m: (a: number) => void
       p: string
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn f25_class_property_change_is_reported() {
    assert_api_diff!(
        base: "export declare class C { p: string; }",
        branch: "export declare class C { p: number; }",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  p: string
    +  p: number
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn f26_type_param_default_change_is_reported() {
    assert_api_diff!(
        base: "export interface P<T = string> { v: T; }",
        branch: "export interface P<T = number> { v: T; }",
        @"
    ### @test/pkg

    #### @test/pkg:P
    ```diff
    -P <T = string> {
    +P <T = number> {
       v: T
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn f27_control_function_return_type_change_is_reported() {
    assert_api_diff!(
        base: "export declare function g(): string;",
        branch: "export declare function g(): number;",
        @"
    ### @test/pkg

    #### @test/pkg:g
    ```diff
     g {
    -  returnVal: string
    +  returnVal: number
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn extends_reorder_is_not_reported() {
    assert_no_api_diff!(
        base: "import {A, B} from 'ext'; export interface P extends A, B { x: string; }",
        branch: "import {A, B} from 'ext'; export interface P extends B, A { x: string; }",
    );
}

/// The props interface isn't exported, so its bases only show on the component.
#[test]
fn component_props_extends_change_is_reported() {
    assert_api_diff!(
        base: "import {A, B} from 'ext'; import {ReactElement} from 'react';
interface InputProps extends A { isFoo?: boolean; }
export declare function Input(props: InputProps): ReactElement | null;
export {};",
        branch: "import {A, B} from 'ext'; import {ReactElement} from 'react';
interface InputProps extends B { isFoo?: boolean; }
export declare function Input(props: InputProps): ReactElement | null;
export {};",
        @"
    ### @test/pkg

    #### @test/pkg:Input
    ```diff
    -Input extends A {
    +Input extends B {
       isFoo?: boolean
     }
    ```
    -----------------------------------
    "
    );
}

/// U17: a base that isn't merged into the interface keeps its type arguments.
#[test]
#[ignore = "ts-doc bump: U17"]
fn u17_external_base_type_argument_change_is_reported() {
    assert_api_diff!(
        base: "import {Base} from 'ext'; export interface P extends Base<string> { x: string; }",
        branch: "import {Base} from 'ext'; export interface P extends Base<number> { x: string; }",
        @"
    ### @test/pkg

    #### @test/pkg:P
    ```diff
    -P extends Base<string> {
    +P extends Base<number> {
       x: string
     }
    ```
    -----------------------------------
    "
    );
}

/// U17 and U19: a declaration in a base's type arguments is a dependency of
/// the interface, though ts-doc drops the base's type arguments (U17).
#[test]
fn u17_change_to_a_base_type_argument_is_annotated() {
    assert_api_diff!(
        base: "export interface A { a: string; }\nexport interface P extends Partial<A> { x: string; }",
        branch: "export interface A { a: number; }\nexport interface P extends Partial<A> { x: string; }",
        @"
    ### @test/pkg

    #### @test/pkg:A
    ```diff
     A {
    -  a: string
    +  a: number
     }
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    "
    );
}

/// U17 and U35: `Omit` of a base that can't be resolved is kept as written.
#[test]
#[ignore = "ts-doc bump: U17, U35"]
fn u35_omit_of_an_external_base_change_is_reported() {
    assert_api_diff!(
        base: "import {Base} from 'ext'; export interface P extends Omit<Base<string>, 'a'> { x: string; }",
        branch: "import {Base} from 'ext'; export interface P extends Omit<Base<string>, 'b'> { x: string; }",
        @"
    ### @test/pkg

    #### @test/pkg:P
    ```diff
    -P extends Omit<Base<string>, 'a'> {
    +P extends Omit<Base<string>, 'b'> {
       x: string
     }
    ```
    -----------------------------------
    "
    );
}

/// U17: a generic base keeps the interface's type parameter as its argument.
#[test]
#[ignore = "ts-doc bump: U17"]
fn u17_generic_base_type_argument_change_is_reported() {
    assert_api_diff!(
        base: "export interface C<T> extends Iterable<T> { size: number; }",
        branch: "export interface C<T> extends Iterable<T[]> { size: number; }",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
    -C <T> extends Iterable<T> {
    +C <T> extends Iterable<Array<T>> {
       size: number
     }
    ```
    -----------------------------------
    "
    );
}

/// The report's heading for `export`, changed by exactly `bases`.
fn changed_by(export: &str, bases: &[&str]) -> String {
    let list: String = bases.iter().map(|base| format!(" - {base}\n")).collect();
    format!("#### {export}\nchanged by:\n{list}\n")
}

/// U19: an interface is "changed by" a change to its base, which ts-doc
/// flattens into it.
#[test]
fn u19_a_base_change_is_annotated() {
    let src = |ty: &str| {
        format!(
            "export interface Base {{ a: {ty}; }}\n\
             export interface P extends Base {{ x: string; }}"
        )
    };
    assert_api_diff!(
        base: &src("string"),
        branch: &src("number"),
        @"
    ### @test/pkg

    #### @test/pkg:Base
    ```diff
     Base {
    -  a: string
    +  a: number
     }
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>


    #### @test/pkg:P
    changed by:
     - @test/pkg:Base

    ```diff
     P {
    -  a: string
    +  a: number
       x: string
     }
    ```
    -----------------------------------
    "
    );
}

/// U19: a base the package doesn't export is a referenced type.
#[test]
fn u19_a_change_to_a_base_that_isnt_exported_is_annotated() {
    let src = |ty: &str| {
        format!(
            "interface Base {{ a: {ty}; }}\n\
             export interface P extends Base {{ x: string; }}\n\
             export {{}};"
        )
    };
    assert_api_diff!(
        base: &src("string"),
        branch: &src("number"),
        @"
    ### @test/pkg

    #### @test/pkg:P
    changed by:
     - @test/pkg:Base

    ```diff
     P {
    -  a: string
    +  a: number
       x: string
     }
    ```
    -----------------------------------


    ### Referenced types

    #### @test/pkg:Base
    ```diff
     Base {
    -  a: string
    +  a: number
     }
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    "
    );
}

/// U19: a base from another package.
#[test]
fn u19_a_change_to_a_base_from_another_package_is_annotated() {
    let api = |ty: &str| {
        let base = format!("export interface Base {{ a: {ty}; }}");
        common::api_with(
            &[
                (
                    ENTRY,
                    "import { Base } from 'base-pkg';\n\
                     export interface P extends Base { x: string; }",
                ),
                ("/base-pkg/index.d.ts", &base),
                ("/base-pkg/package.json", r#"{"name": "base-pkg"}"#),
            ],
            &[("base-pkg", "/base-pkg/index.d.ts")],
        )
    };
    insta::assert_snapshot!(diff(&api("string"), &api("number")), @"
    ### @test/pkg

    #### @test/pkg:P
    changed by:
     - base-pkg:Base

    ```diff
     P {
    -  a: string
    +  a: number
       x: string
     }
    ```
    -----------------------------------


    ### Referenced types

    #### base-pkg:Base
    ```diff
     Base {
    -  a: string
    +  a: number
     }
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    ");
}

/// U19: each base of a generic interface, of a base with type arguments, of
/// `Omit` and of a base's base is a dependency.
#[test]
fn u19_a_change_to_any_base_is_annotated() {
    let cases = [
        (
            "generic",
            "export interface Base<T> { a: T; b: string; }\n\
             export interface P<T> extends Base<T> { x: string; }",
            vec!["@test/pkg:Base"],
        ),
        (
            "argument",
            "export interface Base<T> { a: T; b: string; }\n\
             export interface P extends Base<number> { x: string; }",
            vec!["@test/pkg:Base"],
        ),
        (
            "omit",
            "export interface Base { a: string; b: string; }\n\
             export interface P extends Omit<Base, 'a'> { x: string; }",
            vec!["@test/pkg:Base"],
        ),
        (
            "chain",
            "export interface Base { b: string; }\n\
             export interface Mid extends Base { m: string; }\n\
             export interface P extends Mid { x: string; }",
            vec!["@test/pkg:Base", "@test/pkg:Mid"],
        ),
    ];
    for (case, base, bases) in cases {
        let report = diff_dts(base, &base.replace("b: string", "b: number"));
        let expected = changed_by("@test/pkg:P", &bases);
        assert!(
            report.contains(&expected),
            "{case}: {expected:?} in\n{report}"
        );
    }
}

/// U19: an interface extending a deprecated interface isn't changed by it,
/// as the deprecated interface's members aren't in the API (U26), but it's
/// changed by the bases it inherits through it.
#[test]
fn u19_a_deprecated_base_is_not_a_dependency() {
    assert_no_api_diff!(
        base: "/** @deprecated */\nexport interface Base { a: string; }\n\
               export interface P extends Base { x: string; }",
        branch: "/** @deprecated */\nexport interface Base { a: number; }\n\
                 export interface P extends Base { x: string; }",
    );
    let src = |ty: &str| {
        format!(
            "export interface Base {{ b: {ty}; }}\n\
             /** @deprecated */\n\
             export interface Mid extends Base {{ m: string; }}\n\
             export interface P extends Mid {{ x: string; }}"
        )
    };
    let report = diff_dts(&src("string"), &src("number"));
    let expected = changed_by("@test/pkg:P", &["@test/pkg:Base"]);
    assert!(report.contains(&expected), "{expected:?} in\n{report}");
}

/// U19: a component is changed by the bases of its props, whether ts-doc
/// links to the props or inlines them.
#[test]
fn u19_a_change_to_a_base_of_component_props_is_annotated() {
    for ret in ["ReactElement", "JSX.Element"] {
        let src = |ty: &str| {
            format!(
                "import {{ReactElement}} from 'react';\n\
                 export interface Base {{ a: {ty}; }}\n\
                 export interface ButtonProps extends Base {{ b: string; }}\n\
                 export declare function Button(props: ButtonProps): {ret};"
            )
        };
        let report = diff_dts(&src("string"), &src("number"));
        let expected = changed_by(
            "@test/pkg:Button",
            &["@test/pkg:Base", "@test/pkg:ButtonProps"],
        );
        assert!(
            report.contains(&expected),
            "{ret}: {expected:?} in\n{report}"
        );
    }
}

/// U19: with merged declarations of an interface, the bases of each are
/// dependencies.
#[test]
#[ignore = "ts-doc bump: U28"]
fn u19_a_change_to_a_base_of_a_merged_interface_is_annotated() {
    let src = |ty: &str| {
        format!(
            "export interface A {{ a: {ty}; }}\n\
             export interface B {{ b: string; }}\n\
             export interface P extends A {{ x: string; }}\n\
             export interface P extends B {{ y: string; }}"
        )
    };
    let report = diff_dts(&src("string"), &src("number"));
    let expected = changed_by("@test/pkg:P", &["@test/pkg:A"]);
    assert!(report.contains(&expected), "{expected:?} in\n{report}");
}

/// U37: a generic base is a referenced type as declared, so a new use of it
/// with other type arguments doesn't change it.
#[test]
#[ignore = "ts-doc bump: U37"]
fn u37_a_new_use_of_a_generic_base_does_not_change_it() {
    let base = "export interface P<U extends string> extends Base<U> {}\n\
                interface Base<T extends string> { a?: T; }\n\
                export {};";
    let branch = format!("export interface A extends Base<'z'> {{}}\n{base}");
    assert_api_diff!(
        base: base,
        branch: &branch,
        @"
    ### @test/pkg

    #### @test/pkg:A
    ```diff
    +A {
    +
    +  a?: 'z'
    +}
    ```
    -----------------------------------
    "
    );
}

/// A capitalized single-parameter function that doesn't return an element
/// isn't a component, so its return type stays in the report.
#[test]
fn capitalized_function_return_type_change_is_reported() {
    assert_api_diff!(
        base: "export declare function Format(value: number): string;",
        branch: "export declare function Format(value: number): number;",
        @"
    ### @test/pkg

    #### @test/pkg:Format
    ```diff
     Format {
       value: number
    -  returnVal: string
    +  returnVal: number
     }
    ```
    -----------------------------------
    "
    );
}

/// ts-doc inlines the props interface of a component it recognizes itself
/// (a `JSX.Element` return) instead of linking to it. The component must still
/// be "changed by" its props, as it is with a `ReactElement` return.
#[test]
fn inlined_component_props_change_is_annotated() {
    for ret in ["ReactElement", "JSX.Element"] {
        let src = |ty: &str| {
            format!(
                "import {{ReactElement}} from 'react';\n\
                 export interface ButtonProps {{ a: {ty}; }}\n\
                 export declare function Button(props: ButtonProps): {ret};"
            )
        };
        let (base, branch) = (src("string"), src("number"));
        let report = diff(
            &api(&[(ENTRY, base.as_str())]),
            &api(&[(ENTRY, branch.as_str())]),
        );
        assert!(
            report.contains("#### @test/pkg:Button\nchanged by:\n - @test/pkg:ButtonProps\n"),
            "{ret}:\n{report}"
        );
        assert!(
            report.contains("<li>@test/pkg: Button</li>"),
            "{ret}:\n{report}"
        );
    }
}

/// A declaration file without `export {…}`, `export *`, `export =` or
/// `export default` of an expression exports all of its top-level
/// declarations (U25).
#[test]
fn f37_implicitly_exported_declaration_change_is_reported() {
    assert_api_diff!(
        base: "export interface S { s: string; }\ninterface T { t: string; }",
        branch: "export interface S { s: string; }\ninterface T { t: number; }",
        @"
    ### @test/pkg

    #### @test/pkg:T
    ```diff
     T {
    -  t: string
    +  t: number
     }
    ```
    -----------------------------------
    "
    );
}

/// The export names of `files`, starting from the first.
fn export_names(files: &[(&str, &str)]) -> Vec<String> {
    api(files).exports.keys().cloned().collect()
}

/// `export *`, `export default <expression>`, `export {…}`, and
/// `export {…} from` turn implicit exports off.
#[test]
fn u25_export_declarations_turn_implicit_exports_off() {
    for export in [
        "export * from './other';",
        "declare const v: number;\nexport default v;",
        "export {};",
        "export { O } from './other';",
    ] {
        let src = |ty: &str| {
            format!("export interface S {{ s: string; }}\ninterface R {{ r: {ty}; }}\n{export}")
        };
        let (base, branch) = (src("string"), src("number"));
        let other = ("/other.d.ts", "export interface O {}");
        let report = diff(
            &api(&[(ENTRY, base.as_str()), other]),
            &api(&[(ENTRY, branch.as_str()), other]),
        );
        assert!(report.is_empty(), "{export}:\n{report}");
    }
}

/// An `export default` declaration keeps implicit exports on.
#[test]
fn u25_export_default_interface_keeps_implicit_exports() {
    assert_eq!(
        export_names(&[(
            ENTRY,
            "export default interface D {}\ninterface R { r: string; }"
        )]),
        ["default", "R"]
    );
}

/// Every overload is exported, as TypeScript requires (TS2383), as one
/// export.
#[test]
fn u25_overloads_are_exported() {
    let names = export_names(&[(
        ENTRY,
        "import { A } from 'a';\n\
         declare function f(a: A): void;\n\
         declare function f(a: string): void;",
    )]);
    assert_eq!(names, ["f"]);
}

/// Declarations inside `declare module` and `declare global` aren't exports
/// of the file.
#[test]
fn u25_module_blocks_are_not_exported() {
    let names = export_names(&[(
        ENTRY,
        "import { X } from 'ext';\n\
         interface R { x: X; }\n\
         declare module 'ext' { interface X { y: string; } }\n\
         declare global { interface Window { z: string; } }",
    )]);
    assert_eq!(names, ["R"]);
}

/// A file whose only imports are `import()` types is a script, so its
/// declarations aren't exported, though tsdiff turns those types into
/// imports (U12).
#[test]
fn u25_script_with_import_types_is_left_alone() {
    let names = export_names(&[
        (
            ENTRY,
            "export interface S { s: string; }\nexport * from './script';",
        ),
        ("/script.d.ts", "interface R { t: import('./t').T; }"),
        ("/t.d.ts", "export interface T {}"),
    ]);
    assert_eq!(names, ["S"]);
}

/// A non-exported `import X = N.Q` alias stays local, as in TypeScript.
#[test]
fn u25_import_equals_alias_stays_local() {
    let names = export_names(&[(
        ENTRY,
        "import { A } from 'a';\n\
         declare namespace N { interface Q { a: A; } }\n\
         import X = N.Q;\n\
         interface R { x: X; }",
    )]);
    assert_eq!(names, ["R"]);
}

/// Whether `report` has a `sign` (`-` or `+`) line that contains every one of
/// `parts`, ignoring case.
fn has_diff_line(report: &str, sign: char, parts: &[&str]) -> bool {
    report.lines().any(|line| {
        let line = line.to_lowercase();
        line.starts_with(sign) && parts.iter().all(|part| line.contains(&part.to_lowercase()))
    })
}

/// Whether `report` has a `sign` (`-` or `+`) line, not counting the lines
/// between entries.
fn has_sign(report: &str, sign: char) -> bool {
    report
        .lines()
        .any(|line| line.starts_with(sign) && !line.starts_with("---"))
}

/// Deprecating a member reports it as removed: ts-doc gives it private
/// access, and tsdiff leaves private members out (U26).
#[test]
fn f38_deprecating_a_member_is_reported_as_removing_it() {
    assert_api_diff!(
        base: "export interface P { a?: string; b?: string; }",
        branch: "export interface P {\n  /** @deprecated Use b. */\n  a?: string;\n  b?: string;\n}",
        @"
    ### @test/pkg

    #### @test/pkg:P
    ```diff
     P {
    -  a?: string
       b?: string
     }
    ```
    -----------------------------------
    "
    );
}

/// A deprecated interface isn't in the API, so changes to it aren't reported
/// (U26).
#[test]
fn f38b_changing_a_deprecated_interface_is_not_reported() {
    assert_no_api_diff!(
        base: "/** @deprecated */\nexport interface P { a?: string; }",
        branch: "/** @deprecated */\nexport interface P { a?: number; }",
    );
}

/// Nor is a deprecated member (U26).
#[test]
fn f38c_changing_a_deprecated_member_is_not_reported() {
    assert_no_api_diff!(
        base: "export interface P {\n  /** @deprecated */\n  a?: string;\n}",
        branch: "export interface P {\n  /** @deprecated */\n  a?: number;\n}",
    );
}

/// Adding a const typed by an interface adds only the const; the types that
/// reference the interface don't change (U27).
#[test]
fn f39_adding_a_const_typed_by_an_interface_adds_only_the_const() {
    let base = "export interface Options { a: string; }\nexport interface P { o: Options; }";
    let report = diff_dts(
        base,
        &format!("{base}\nexport declare const defaults: Options;"),
    );
    assert!(!report.contains("#### @test/pkg:P\n"), "{report}");
    assert!(
        has_diff_line(&report, '+', &["defaults", "Options"]),
        "{report}"
    );
}

/// A const's JSDoc doesn't apply to the interface it's typed by (U27).
#[test]
fn f39b_a_private_const_keeps_its_interface_visible() {
    let options = "export interface Options { a: string; }";
    let report = diff_dts(
        &format!("{options}\nexport declare const defaults: Options;"),
        &format!("{options}\n/** @private */\nexport declare const defaults: Options;"),
    );
    assert!(!has_diff_line(&report, '-', &["a: string"]), "{report}");
}

/// Deprecating a const typed by an alias removes only the const (U26, U27).
#[test]
fn f39c_deprecating_a_const_typed_by_an_alias_removes_only_the_const() {
    let options = "export type Options = { a: string };";
    assert_api_diff!(
        base: &format!("{options}\nexport declare const defaults: Options;"),
        branch: &format!("{options}\n/** @deprecated */\nexport declare const defaults: Options;"),
        @"
    ### @test/pkg

    #### @test/pkg:defaults
    ```diff
    -defaults {
    -
    -  defaults: Options
    -}
    ```
    -----------------------------------
    "
    );
}

/// Exports of each kind for the U26 tests: name, declaration, and the
/// declaration changed. ts-doc reads the JSDoc of every one of them.
const U26_EXPORTS: [(&str, &str, &str); 8] = [
    (
        "f",
        "export declare function f(a: string): void;",
        "export declare function f(a: number): void;",
    ),
    (
        "A",
        "export type A = 'a' | 'b';",
        "export type A = 'a' | 'c';",
    ),
    (
        "I",
        "export interface I { a: string; }",
        "export interface I { a: number; }",
    ),
    (
        "C",
        "export declare class C { a: string; }",
        "export declare class C { a: number; }",
    ),
    (
        "o",
        "export declare const o: { a: string };",
        "export declare const o: { a: number };",
    ),
    (
        "g",
        "export declare const g: (a: string) => void;",
        "export declare const g: (a: number) => void;",
    ),
    (
        "defaults",
        "export declare const defaults: Options;",
        "export declare const defaults: OtherOptions;",
    ),
    (
        "v",
        "export declare let v: { a: string };",
        "export declare let v: { a: number };",
    ),
];

/// The U26 export `name`, or its changed form, with the JSDoc `doc`, after
/// the interfaces `defaults` is typed by.
fn u26_source(name: &str, doc: &str, changed: bool) -> String {
    let (_, decl, changed_decl) = U26_EXPORTS.iter().find(|(n, ..)| *n == name).unwrap();
    let decl = if changed { changed_decl } else { decl };
    let options = if name == "defaults" {
        "export interface Options { a: string; }\nexport interface OtherOptions { a: number; }\n"
    } else {
        ""
    };
    format!("{options}{doc}{decl}")
}

/// Deprecating an export of any kind reports it as removed, and only it, and
/// `@private` and `@protected` exports are left out the same way (U26).
#[test]
fn u26_deprecating_an_export_reports_it_as_removed() {
    for tag in ["@deprecated", "@private", "@protected"] {
        for (name, ..) in U26_EXPORTS {
            let report = diff_dts(
                &u26_source(name, "", false),
                &u26_source(name, &format!("/** {tag} */\n"), false),
            );
            let heading = format!("#### @test/pkg:{name}\n");
            assert!(
                report.contains(&heading) && report.matches("#### ").count() == 1,
                "{tag} {name}:\n{report}"
            );
            assert!(!has_sign(&report, '+'), "{tag} {name}:\n{report}");
        }
    }
}

/// Un-deprecating an export reports it as added (U26).
#[test]
fn u26_undeprecating_an_export_reports_it_as_added() {
    for (name, ..) in U26_EXPORTS {
        let report = diff_dts(
            &u26_source(name, "/** @deprecated */\n", false),
            &u26_source(name, "", false),
        );
        assert!(
            report.contains(&format!("#### @test/pkg:{name}\n"))
                && report.matches("#### ").count() == 1,
            "{name}:\n{report}"
        );
        assert!(!has_sign(&report, '-'), "{name}:\n{report}");
    }
}

/// Changes to a deprecated export aren't reported (U26).
#[test]
fn u26_changing_a_deprecated_export_is_not_reported() {
    for (name, ..) in U26_EXPORTS {
        let doc = "/** @deprecated */\n";
        let report = diff_dts(&u26_source(name, doc, false), &u26_source(name, doc, true));
        assert!(report.is_empty(), "{name}:\n{report}");
    }
}

/// Deprecating a component reports it as removed, in both forms a function
/// component takes, and leaves its props interface alone (U26).
#[test]
fn u26_deprecating_a_component_reports_it_as_removed() {
    for ret in ["ReactElement | null", "JSX.Element"] {
        let src = |doc: &str| {
            format!(
                "import {{ReactElement}} from 'react';\n\
                 export interface ButtonProps {{ a: string; }}\n\
                 {doc}export declare function Button(props: ButtonProps): {ret};"
            )
        };
        let report = diff_dts(&src(""), &src("/** @deprecated */\n"));
        assert!(
            report.contains("#### @test/pkg:Button\n") && report.matches("#### ").count() == 1,
            "{ret}:\n{report}"
        );
        assert!(!has_sign(&report, '+'), "{ret}:\n{report}");
    }
}

/// A `ForwardRefExoticComponent` const is an `application` in `api.json`,
/// which doesn't model `access`; the export entry's access still hides it
/// (U26).
#[test]
fn u26_private_forward_ref_component_in_api_json_is_hidden() {
    let load = |access: &str| {
        let json = format!(
            r#"{{"exports":{{"Button":{{"type":"application",{access}
                "base":{{"type":"identifier","name":"ForwardRefExoticComponent"}},
                "typeParameters":[{{"type":"identifier","name":"ButtonProps"}}]}}}}}}"#
        );
        let mut api: ApiJson = serde_json::from_str(&json).unwrap();
        normalize_components(&mut api);
        api
    };
    let report = diff(&load(""), &load(r#""access":"private","#));
    assert!(report.contains("#### @test/pkg:Button\n"), "{report}");
    assert!(!has_sign(&report, '+'), "{report}");
}

/// A deprecated type that an export still uses stays in the API as a type
/// the package doesn't export: changes to an alias are reported, but a
/// deprecated interface's own members are private, so changes to them aren't
/// (U26).
#[test]
fn u26_a_deprecated_type_an_export_uses_is_referenced() {
    let alias = |value: &str| {
        format!(
            "/** @deprecated */\nexport type Mode = {value};\n\
             export interface P {{ mode: Mode; }}"
        )
    };
    assert_api_diff!(
        base: &alias("'a' | 'b'"),
        branch: &alias("'a' | 'c'"),
        @"
    ### Referenced types

    #### @test/pkg:Mode
    ```diff
     Mode {
    -  Mode: 'a' | 'b'
    +  Mode: 'a' | 'c'
     }
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    "
    );
    let interface = |value: &str| {
        format!(
            "/** @deprecated */\nexport interface Options {{ a: {value}; }}\n\
             export interface P {{ options: Options; }}"
        )
    };
    assert_no_api_diff!(base: &interface("string"), branch: &interface("number"));
}

/// Members that an interface inherits from a deprecated base are left out,
/// as ts-doc makes them private, like those of `@private`
/// `GlobalDOMAttributes` (U26), and the interface is changed by the base
/// (U19).
#[test]
fn u26_extending_a_deprecated_base_drops_its_members() {
    let src = |doc: &str| {
        format!(
            "{doc}export interface Base {{ a?: string; }}\n\
             export interface P extends Base {{ b?: string; }}"
        )
    };
    assert_api_diff!(
        base: &src(""),
        branch: &src("/** @deprecated */\n"),
        @"
    ### @test/pkg

    #### @test/pkg:Base
    ```diff
    -Base {
    -
    -  a?: string
    -}
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>


    #### @test/pkg:P
    changed by:
     - @test/pkg:Base

    ```diff
     P {
    -  a?: string
       b?: string
     }
    ```
    -----------------------------------
    "
    );
}

/// A value of a deprecated type is still in the API; only the type is
/// removed (U26).
#[test]
fn u26_a_value_of_a_deprecated_type_stays() {
    let src = |doc: &str| {
        format!(
            "{doc}export type Mode = 'a' | 'b';\n\
             export declare const mode: Mode;"
        )
    };
    assert_api_diff!(
        base: &src(""),
        branch: &src("/** @deprecated */\n"),
        @"
    ### @test/pkg

    #### @test/pkg:Mode
    ```diff
    -Mode {
    -
    -  Mode: 'a' | 'b'
    -}
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: mode</li>
       </ul>
    </details>

    -----------------------------------
    "
    );
}

/// A member of an object type literal is absent when deprecated or
/// `@private`, as an interface's is, whether the literal is an alias's value,
/// a property's type or a parameter's (U26).
#[test]
fn u26_deprecating_a_member_of_a_type_literal_reports_it_as_removed() {
    let src = |doc: &str, private: &str| {
        format!(
            "export type A = {{\n  {doc}x: string;\n  y: number;\n}};\n\
             export type E = {{\n  {doc}x: string;\n}};\n\
             export interface P {{\n  o: {{\n    {private}x: string;\n    y: number;\n  }};\n}}\n\
             export declare function f(o: {{\n  {doc}x: string;\n  y: number;\n}}): void;"
        )
    };
    assert_api_diff!(
        base: &src("", ""),
        branch: &src("/** @deprecated */\n  ", "/** @private */\n    "),
        @"
    ### @test/pkg

    #### @test/pkg:A
    ```diff
     A {
       A: {
    -  x: string
       y: number
     }
     }
    ```

    #### @test/pkg:E
    ```diff
     E {
    -  E: {
    -  x: string
    -}
    +  E: {}
     }
    ```

    #### @test/pkg:P
    ```diff
     P {
       o: {
    -    x: string
         y: number
       }
     }
    ```

    #### @test/pkg:f
    ```diff
     f {
       o: {
    -  x: string
       y: number
     }
       ...
     }
    ```
    -----------------------------------
    "
    );
}

/// A change to a deprecated member of a type literal isn't reported, and its
/// type isn't a dependency of the declaration (U26).
#[test]
fn u26_changing_a_deprecated_member_of_a_type_literal_is_not_reported() {
    let src = |ty: &str| {
        format!(
            "export type A = {{\n  /** @deprecated */\n  x: {ty};\n  y: number;\n}};\n\
             export declare function f(o: {{\n  /** @private */\n  x: {ty};\n}}): void;"
        )
    };
    assert_no_api_diff!(base: &src("string"), branch: &src("number"));
    let src = |ty: &str| {
        format!(
            "export interface Q {{ q: {ty}; }}\n\
             export type A = {{\n  /** @deprecated */\n  x: Q;\n  y: number;\n}};"
        )
    };
    let report = diff_dts(&src("string"), &src("number"));
    assert_eq!(headings(&report), ["Q"], "{report}");
    assert!(!report.contains("it changed"), "{report}");
}

/// A deprecated signature of a type literal's method is absent, and so is a
/// method whose every signature is (U14, U26).
#[test]
fn u26_a_deprecated_signature_of_a_type_literal_method_is_removed() {
    assert_api_diff!(
        base: "export type M = {\n  m(a: string): void;\n  m(a: number): void;\n  n(): void;\n};",
        branch: "export type M = {\n  m(a: string): void;\n  /** @deprecated */\n  m(a: number): void;\n  /** @deprecated */\n  n(): void;\n};",
        @"
    ### @test/pkg

    #### @test/pkg:M
    ```diff
     M {
       M: {
       m: (a: string) => void
    -  m: (a: number) => void
    -  n: () => void
     }
     }
    ```
    -----------------------------------
    "
    );
}

/// The `#### ` headings of `report`, without the package.
fn headings(report: &str) -> Vec<&str> {
    report
        .lines()
        .filter_map(|line| line.strip_prefix("#### @test/pkg:"))
        .collect()
}

/// Where ts-doc reads `@deprecated` differently from TypeScript 7.0, tsdiff
/// follows ts-doc (U26). Each case adds a comment that TypeScript reads as
/// deprecating `a`, or not, unlike ts-doc.
#[test]
#[ignore = "documented divergence: U26 (ts-doc's @deprecated rule)"]
fn u26_deprecated_is_read_as_typescript_reads_it() {
    let member = |doc: &str| format!("export interface P {{\n  {doc}\n  a?: string;\n}}");
    let cases = [
        (
            "m-mid-description",
            member(""),
            member("/** Description. @deprecated Use b. */"),
            true,
        ),
        (
            "m-after-tag",
            member(""),
            member("/** @since 1.0 @deprecated */"),
            true,
        ),
        (
            "m-after-link",
            member(""),
            member("/** See {@link P}. @deprecated */"),
            true,
        ),
        (
            "m-deprecated-public",
            member(""),
            member("/**\n   * @deprecated\n   * @public\n   */"),
            true,
        ),
        (
            "c-public-member",
            "export declare class C {\n  public a: string;\n}".to_string(),
            "export declare class C {\n  /** @deprecated */\n  public a: string;\n}".to_string(),
            true,
        ),
        (
            "m-fenced-example",
            member(""),
            member("/**\n   * @example\n   * ```ts\n   * @deprecated\n   * ```\n   */"),
            false,
        ),
        (
            "m-fenced-description",
            member(""),
            member("/**\n   * Example:\n   * ```ts\n   * @deprecated\n   * ```\n   */"),
            false,
        ),
    ];
    let wrong: Vec<String> = cases
        .iter()
        .filter_map(|(form, base, branch, deprecated)| {
            let report = diff_dts(base, branch);
            let removed = has_diff_line(&report, '-', &["a"]);
            (removed != *deprecated).then(|| format!("{form}:\n{report}"))
        })
        .collect();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// Deprecating a const typed by `typeof` a function removes only the const,
/// and deprecating the function removes only the function (U26), as each
/// keeps its own JSDoc (U27). So does deprecating every signature of an
/// overloaded function, a component or a class.
#[test]
fn u26_deprecating_a_typeof_const_or_its_function_removes_only_it() {
    let wrong: Vec<String> = [
        "{a}export declare function a(x: string): void;",
        "{a}export declare function a(x: string): void;\n\
         {a}export declare function a(x: number): string;",
        "{a}export declare function a(props: { x: string }): JSX.Element;",
        "{a}export declare class a { x: string; }",
    ]
    .iter()
    .flat_map(|target| {
        let src = |a: &str, b: &str| {
            format!(
                "{}\n{b}export declare const b: typeof a;",
                target.replace("{a}", a)
            )
        };
        let deprecated = "/** @deprecated */\n";
        [(src("", deprecated), "b"), (src(deprecated, ""), "a")]
            .into_iter()
            .filter_map(move |(branch, removed)| {
                let report = diff_dts(&src("", ""), &branch);
                (headings(&report) != [removed]).then(|| format!("{branch}\n{report}"))
            })
    })
    .collect();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// Deprecating a const that `export {…}` exports removes only the const, not
/// the interface or alias it's typed by (U26).
#[test]
fn u26_deprecating_a_const_exported_by_a_specifier_removes_only_it() {
    let wrong: Vec<String> = [
        "interface Options { a: string; }",
        "type Options = { a: string };",
    ]
    .iter()
    .filter_map(|options| {
        let src = |doc: &str| {
            format!(
                "{options}\n{doc}declare const defaults: Options;\n\
                 export {{ Options, defaults }};"
            )
        };
        let report = diff_dts(&src(""), &src("/** @deprecated */\n"));
        (headings(&report) != ["defaults"]).then(|| format!("{options}\n{report}"))
    })
    .collect();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// An export specifier's JSDoc applies to that export only (U29).
#[test]
fn u29_deprecating_an_export_specifier_removes_only_it() {
    let src = |doc: &str| {
        format!("declare function X(a: string): void;\nexport {{ {doc}X as Old, X as New }};")
    };
    let report = diff_dts(&src(""), &src("/** @deprecated */ "));
    assert_eq!(headings(&report), ["Old"], "{report}");
}

/// A deprecated specifier also hides the exports that re-export it, and a
/// re-exporting specifier's JSDoc applies to that re-export only (U29).
#[test]
fn u29_a_deprecated_specifier_hides_its_re_exports() {
    let a = |doc: &str| {
        format!("declare function X(a: string): void;\nexport {{ {doc}X as Old, X as New }};")
    };
    let named = |doc: &str| format!("export {{ Old, {doc}New as Newer, New }} from './a';");
    let star = || "export * from './a';".to_string();
    let deprecated = "/** @deprecated */ ";
    let cases = [
        ((named(""), a("")), (named(""), a(deprecated)), "Old"),
        ((star(), a("")), (star(), a(deprecated)), "Old"),
        ((named(""), a("")), (named(deprecated), a("")), "Newer"),
    ];
    for (base, branch, removed) in cases {
        let load = |(entry, a): &(String, String)| api(&[(ENTRY, entry), ("/a.d.ts", a)]);
        let report = diff(&load(&base), &load(&branch));
        assert_eq!(headings(&report), [removed], "{report}");
    }
}

/// A const typed by an interface links to it, with the const's description,
/// and the interface keeps its own id, name and description (U27).
#[test]
fn u27_a_const_typed_by_an_interface_links_to_it() {
    let json = api_value(&[(
        ENTRY,
        "/** Options. */\nexport interface Options { a: string; }\n\
         /** The defaults. */\nexport declare const defaults: Options;",
    )]);
    assert_eq!(
        json["exports"]["defaults"],
        json!({ "type": "link", "id": "@test/pkg:Options", "description": "The defaults." })
    );
    let options = &json["exports"]["Options"];
    assert_eq!(options["id"], "@test/pkg:Options");
    assert_eq!(options["name"], "Options");
    assert_eq!(options["description"], "Options.");
}

/// So does a const typed by a class, one declared with `let` or `var`, one
/// typed by a parenthesized name, and each declarator of a statement (U27).
#[test]
fn u27_every_declarator_links_to_its_type() {
    let json = api_value(&[(
        ENTRY,
        "export declare class K { k: string; }\n\
         export declare const k: K;\n\
         export interface C { c: string; }\n\
         export declare let x: C, y: (C);\n\
         export declare var z: C;",
    )]);
    for (name, target) in [("k", "K"), ("x", "C"), ("y", "C"), ("z", "C")] {
        let id = format!("@test/pkg:{target}");
        assert_eq!(
            json["exports"][name],
            json!({ "type": "link", "id": id }),
            "{name}"
        );
    }
    for name in ["K", "C"] {
        assert_eq!(json["exports"][name]["name"], name);
        assert_eq!(json["exports"][name]["id"], format!("@test/pkg:{name}"));
    }
}

/// A const typed by an imported interface links to it, like
/// `@adobe/react-spectrum`'s themes, and so does one typed by an
/// `import("x")` type (U27).
#[test]
fn u27_a_const_typed_by_an_imported_interface_links_to_it() {
    let json = api_value(&[
        (
            ENTRY,
            "import { Theme } from './theme';\nexport { Theme };\n\
             export declare let lightTheme: Theme;\n\
             export declare let darkTheme: import('./theme').Theme;",
        ),
        ("/theme.d.ts", "export interface Theme { a: string; }"),
    ]);
    let theme = &json["exports"]["Theme"];
    assert_eq!(theme["name"], "Theme");
    for name in ["lightTheme", "darkTheme"] {
        assert_eq!(
            json["exports"][name],
            json!({ "type": "link", "id": theme["id"] }),
            "{name}"
        );
    }
}

/// A const's JSDoc stays on the const, so the alias it's typed by keeps its
/// own description (U27).
#[test]
fn u27_an_alias_keeps_its_own_description() {
    let json = api_value(&[(
        ENTRY,
        "/** Options. */\nexport type Options = { a: string };\n\
         /** The defaults. */\nexport declare const defaults: Options;",
    )]);
    assert_eq!(
        json["links"]["@test/pkg:Options"]["description"],
        "Options."
    );
    assert_eq!(json["exports"]["defaults"]["description"], "The defaults.");
}

/// Consts typed by anything but another type's plain name or `typeof` a name
/// are packaged as ts-doc packages them, and so are those typed by an alias
/// without JSDoc (U27).
#[test]
fn u27_other_consts_are_unchanged() {
    let source = "export type Fn = (a: string) => void;\n\
                  export type Comp = (props: { a: string }) => JSX.Element;\n\
                  export declare const f: (a: string) => void;\n\
                  export declare const g: Fn;\n\
                  export declare const C: (props: { a: string }) => JSX.Element;\n\
                  export declare const D: Comp;\n\
                  export declare const E: React.FC<{ a: string }>;\n\
                  export interface Foo { a: string; }\n\
                  export declare const Foo: Foo;";
    let root = package_root();
    let expected = stable_api(root.path(), &[("index.d.ts", source)]);
    let actual = api(&[(ENTRY, source)]);
    let sorted = |nodes: &indexmap::IndexMap<String, _>| -> BTreeMap<String, String> {
        nodes
            .iter()
            .map(|(name, node): (&String, &TypeNode)| (name.clone(), format!("{node:#?}")))
            .collect()
    };
    assert_eq!(sorted(&actual.exports), sorted(&expected.exports));
    assert_eq!(sorted(&actual.links), sorted(&expected.links));
}

/// A class a const is typed by keeps its own id and description, and the
/// const has its own (U27).
#[test]
fn u27_a_class_keeps_its_own_id_and_description() {
    let json = api_value(&[(
        ENTRY,
        "/** K. */\nexport declare class K { k: string; }\n\
         /** The k. */\nexport declare const kk: K;",
    )]);
    assert_eq!(
        json["exports"]["kk"],
        json!({ "type": "link", "id": "@test/pkg:K", "description": "The k." })
    );
    assert_eq!(json["exports"]["K"]["id"], "@test/pkg:K");
    assert_eq!(json["exports"]["K"]["name"], "K");
    assert_eq!(json["exports"]["K"]["description"], "K.");
}

/// The input's names stay even when they look like the names the rewrite
/// declares, or are the very names another file's aliases get: aliases are
/// told apart by file, not by prefix.
#[test]
fn helper_names_never_replace_the_inputs() {
    let json = api_value(&[
        (
            ENTRY,
            "export * from './a';\nexport * from './b';\n\
             import type { __tsdiff_ref_0 } from './a';\n\
             export interface U { u: __tsdiff_ref_0; }",
        ),
        (
            "/a.d.ts",
            "export type __tsdiff_ref_0 = string;\nexport type __tsdiff_import_0 = number;",
        ),
        (
            "/b.d.ts",
            "export interface I { i: string; }\n\
             export declare const b: I, c: import('./a').__tsdiff_import_0;",
        ),
    ]);
    let exports = &json["exports"];
    assert_eq!(exports["b"], json!({ "type": "link", "id": "@test/pkg:I" }));
    assert_eq!(
        exports["c"],
        json!({ "type": "link", "id": "@test/pkg:__tsdiff_import_0" })
    );
    for (name, primitive) in [
        ("__tsdiff_ref_0", "string"),
        ("__tsdiff_import_0", "number"),
    ] {
        let id = format!("@test/pkg:{name}");
        assert_eq!(exports[name], json!({ "type": "link", "id": id }));
        assert_eq!(json["links"][&id]["name"], name);
        assert_eq!(
            json["links"][&id]["value"],
            json!({ "type": primitive }),
            "{name}"
        );
    }
    assert_eq!(
        exports["U"]["properties"]["u"]["value"],
        json!({ "type": "link", "id": "@test/pkg:__tsdiff_ref_0" })
    );
}

/// The rewrite's edits land at the right offsets in files with a BOM, CRLF
/// line endings and non-ASCII text: U12's `import()` bindings, U27's aliases
/// for each declarator, which also link the consts exported by specifier to
/// their types, U25's implicit exports (never of an alias) and U29's
/// specifier JSDoc, whose `@deprecated` makes the consts private (U26).
#[test]
fn edits_compose_in_files_with_a_bom_crlf_and_non_ascii_text() {
    let crlf = |text: &str| format!("\u{feff}{}", text.replace('\n', "\r\n"));
    let implicit = crlf(
        "/** Größe — ✓ */\nexport interface I { a: string; }\n\
         /** 日本語の説明 */\ndeclare const x: I, y: import('./x').X, z: number;\n\
         /** @deprecated Ça va. */\ndeclare const d: I, e: import('./x').X;\n",
    );
    let specifiers = crlf(
        "// Ünïcödé ✓\nimport type { I } from './a';\n\
         declare const p: I, q: import('./x').X;\n\
         export { p, /** @deprecated */ p as oldP, q };\n",
    );
    let json = api_value(&[
        (ENTRY, "export * from './a';\nexport * from './b';"),
        ("/a.d.ts", &implicit),
        ("/b.d.ts", &specifiers),
        ("/x.d.ts", "export interface X { b: number; }"),
    ]);
    let exports = json["exports"].as_object().unwrap();
    let access: BTreeMap<&str, Option<&str>> = exports
        .iter()
        .map(|(name, node)| (name.as_str(), node["access"].as_str()))
        .collect();
    let private = Some("private");
    assert_eq!(
        access,
        BTreeMap::from([
            ("I", None),
            ("x", None),
            ("y", None),
            ("z", None),
            ("d", private),
            ("e", private),
            ("p", None),
            ("oldP", private),
            ("q", None),
        ])
    );
    assert_eq!(exports["I"]["description"], "Größe — ✓");
    assert_eq!(
        exports["x"],
        json!({ "type": "link", "id": "@test/pkg:I", "description": "日本語の説明" })
    );
    for (name, target) in [
        ("x", "I"),
        ("d", "I"),
        ("y", "X"),
        ("e", "X"),
        ("p", "I"),
        ("oldP", "I"),
        ("q", "X"),
    ] {
        assert_eq!(exports[name]["id"], format!("@test/pkg:{target}"), "{name}");
    }
    assert_eq!(exports["z"]["type"], "number");
}

/// A const typed by `typeof` a class, function, overloaded function or
/// component, as TypeScript declares `export const Old = New`, leaves the
/// target alone, as one typed by an interface's name does (U27): making the
/// const private doesn't change the class, each target keeps its own id,
/// description and access, and each const has its own description and
/// access, with every signature.
#[test]
fn u27_a_const_typed_by_typeof_doesnt_take_over_its_target() {
    let class = "export declare class K { k: string; }";
    let report = diff_dts(
        &format!("{class}\nexport declare const k: typeof K;"),
        &format!("{class}\n/** @private */\nexport declare const k: typeof K;"),
    );
    assert!(!report.contains("#### @test/pkg:K\n"), "{report}");
    let json = api_value(&[(
        ENTRY,
        "/** K. */\nexport declare class K { k: string; }\n\
         /** f. */\nexport declare function f(a: string): void;\n\
         /** B. */\nexport declare function B(props: { a: string }): JSX.Element;\n\
         /** o. */\nexport declare function o(a: string): void;\n\
         /** o. */\nexport declare function o(a: number): string;\n\
         /**\n * An alias.\n * @private\n */\n\
         export declare const k: typeof K, g: typeof f, C: typeof B, p: typeof o;",
    )]);
    let exports = &json["exports"];
    for name in ["K", "f", "B"] {
        let export = &exports[name];
        assert_eq!(export["id"], format!("@test/pkg:{name}"), "{name}");
        assert_eq!(export["description"], format!("{name}."), "{name}");
        assert!(export["access"].is_null(), "{name}: {export}");
    }
    for name in ["k", "g", "C", "p"] {
        assert_eq!(exports[name]["description"], "An alias.", "{name}");
        assert_eq!(exports[name]["access"], "private", "{name}");
    }
    let signatures = |name: &str| exports[name]["types"].as_array().unwrap().clone();
    for (o, p) in signatures("o").iter().zip(&signatures("p")) {
        assert_eq!(o["description"], "o.");
        assert!(o["access"].is_null() && p["access"].is_null(), "{p}");
        assert!(p["description"].is_null(), "{p}");
        assert_eq!((&o["name"], &p["name"]), (&json!("o"), &json!("p")));
        assert_eq!(o["parameters"], p["parameters"]);
    }
    assert_eq!(signatures("p").len(), 2);
}

/// A const typed by an interface and exported by `export {…}`, renamed or
/// not, links to it as one exported by its declaration does, so a change to
/// the interface is reported (U27).
#[test]
fn u27_a_const_exported_by_specifier_links_to_its_interface() {
    let source = |a: &str| {
        format!(
            "/** Options. */\ninterface Options {{ a: {a}; }}\n\
             /** The defaults. */\ndeclare const defaults: Options;\n\
             /** Others. */\ndeclare const _others: Options;\n\
             export {{ defaults, _others as others }};"
        )
    };
    let json = api_value(&[(ENTRY, &source("string"))]);
    for (name, description) in [("defaults", "The defaults."), ("others", "Others.")] {
        assert_eq!(
            json["exports"][name],
            json!({ "type": "link", "id": "@test/pkg:Options", "description": description }),
            "{name}"
        );
    }
    let report = diff_dts(&source("string"), &source("number"));
    assert!(has_diff_line(&report, '+', &["a: number"]), "{report}");
}

/// Consts of the types whose JSDoc ts-doc drops, for the U36 tests: the
/// declaration, and the declaration changed. Each declares or exports `a`.
const U36_CONSTS: [(&str, &str); 18] = [
    (
        "export declare const a: string;",
        "export declare const a: number;",
    ),
    (
        "export declare const a: 'x' | 'y';",
        "export declare const a: 'x' | 'z';",
    ),
    (
        "export declare const a: typeof f | typeof g;",
        "export declare const a: typeof f;",
    ),
    (
        "export declare const a: Box<string>;",
        "export declare const a: Box<number>;",
    ),
    (
        "export declare const a: string[];",
        "export declare const a: number[];",
    ),
    (
        "export declare const a: [string, number];",
        "export declare const a: [string, string];",
    ),
    (
        "export declare const a: Box<string> & { b: string };",
        "export declare const a: Box<string> & { b: number };",
    ),
    (
        "export declare const a: keyof Item;",
        "export declare const a: keyof Box<string>;",
    ),
    (
        "export declare const a: Item['b'];",
        "export declare const a: Box<string>['v'];",
    ),
    (
        "export declare const a: Intl.NumberFormatOptions;",
        "export declare const a: Intl.DateTimeFormatOptions;",
    ),
    (
        "export declare const a = \"x\";",
        "export declare const a = \"y\";",
    ),
    ("export declare const a = 1;", "export declare const a = 2;"),
    (
        "export declare const a = `x`;",
        "export declare const a = `y`;",
    ),
    (
        "export declare const a = true;",
        "export declare const a = false;",
    ),
    (
        "export declare const a = -1;",
        "export declare const a = -2;",
    ),
    (
        "export declare const a: unique symbol;",
        "export declare const a: symbol;",
    ),
    (
        "declare const a: string | null;\nexport { a };",
        "declare const a: number | null;\nexport { a };",
    ),
    (
        "export declare const a = E.A;\ndeclare enum E { A = 0, B = 1 }",
        "export declare const a = E.B;\ndeclare enum E { A = 0, B = 1 }",
    ),
];

/// The U36 const `decl`, with the JSDoc `doc`, after the declarations it uses.
fn u36_source(doc: &str, decl: &str) -> String {
    format!(
        "declare function f(): string;\ndeclare function g(): number;\n\
         export interface Box<T> {{ v: T; }}\nexport interface Item {{ b: string; }}\n\
         {doc}{decl}"
    )
}

/// A const of any type keeps its JSDoc, even where ts-doc drops it: so
/// deprecating or making one private reports it as removed, un-deprecating
/// it reports it as added, and a change to it is reported unless it's
/// deprecated (U36).
#[test]
fn u36_a_const_of_any_type_keeps_its_jsdoc() {
    let mut wrong = Vec::new();
    for (decl, changed) in U36_CONSTS {
        for tag in ["@deprecated", "@private"] {
            let doc = format!("/** {tag} */\n");
            let removed = diff_dts(&u36_source("", decl), &u36_source(&doc, decl));
            if headings(&removed) != ["a"] || has_sign(&removed, '+') {
                wrong.push(format!("{tag} {decl}:\n{removed}"));
            }
            let hidden = diff_dts(&u36_source(&doc, decl), &u36_source(&doc, changed));
            if !hidden.is_empty() {
                wrong.push(format!("{tag} {decl} changed:\n{hidden}"));
            }
        }
        let added = diff_dts(
            &u36_source("/** @deprecated */\n", decl),
            &u36_source("", decl),
        );
        if headings(&added) != ["a"] || has_sign(&added, '-') {
            wrong.push(format!("un-deprecated {decl}:\n{added}"));
        }
        let doc = "/** The a. */\n";
        let report = diff_dts(&u36_source(doc, decl), &u36_source(doc, changed));
        if headings(&report) != ["a"] {
            wrong.push(format!("{decl} changed:\n{report}"));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// A const whose JSDoc ts-doc drops gains the JSDoc's description, and
/// otherwise has the type ts-doc gives it (U36).
#[test]
fn u36_a_const_gains_only_its_description() {
    for (decl, _) in U36_CONSTS {
        let plain = api_value(&[(ENTRY, &u36_source("", decl))]);
        let mut documented = api_value(&[(ENTRY, &u36_source("/** The a. */\n", decl))]);
        let description = documented["exports"]["a"]
            .as_object_mut()
            .and_then(|a| a.remove("description"));
        assert_eq!(description, Some(json!("The a.")), "{decl}");
        assert_eq!(documented, plain, "{decl}");
    }
}

/// A const initialized by a negative number has that number's type, which
/// ts-doc would read as `any` (U36).
#[test]
fn u36_a_const_initialized_by_a_negative_number_has_its_type() {
    let report = diff_dts(
        "export declare const a = -1;",
        "export declare const a = -2;",
    );
    assert!(has_diff_line(&report, '+', &["a: -2"]), "{report}");
}

/// A const exported by its declaration and by `export {…}` has its type
/// under each name, whether it's typed by an interface's name (U27) or by a
/// type whose JSDoc ts-doc drops (U36).
#[test]
fn u36_a_const_exported_twice_has_its_type_under_each_name() {
    for decl in [
        "export declare const a: Item;",
        "/** The a. */\nexport declare const a: Box<string>;",
    ] {
        let json = api_value(&[(
            ENTRY,
            &u36_source("", &format!("{decl}\nexport {{ a as b }};")),
        )]);
        let exports = &json["exports"];
        assert_eq!(exports["b"], exports["a"], "{decl}: {exports}");
    }
}

/// `typeof` a const typed by an interface's name (U27) or by a type whose
/// JSDoc ts-doc drops (U36) has the const's type, before or after the const
/// in its file and in one that imports it, so a change to the const is
/// reported where it's used. A parameter of the same name still shadows the
/// const.
#[test]
fn u36_typeof_a_const_has_its_type() {
    let uses = "export interface P { p: typeof a; }\n\
                export declare const t: typeof a;\n\
                /** The u. */\nexport declare const u: typeof a | null;\n\
                export declare function f(a: boolean): typeof a;";
    for (decl, changed) in [
        (
            "/** The a. */\nexport declare const a: string;",
            "/** The a. */\nexport declare const a: number;",
        ),
        (
            "export declare const a: Item;",
            "export declare const a: Other;",
        ),
    ] {
        let source = |decl: &str| {
            format!(
                "export interface Item {{ b: string; }}\n\
                 export interface Other {{ c: string; }}\n\
                 export interface E {{ e: typeof a; }}\n{decl}\n{uses}"
            )
        };
        let report = diff_dts(&source(decl), &source(changed));
        let mut changed = headings(&report);
        changed.sort_unstable();
        assert_eq!(changed, ["E", "P", "a", "t", "u"], "{decl}:\n{report}");
    }
    let index = "import { a } from './a';\n\
                 export interface P { p: typeof a; }\n\
                 export declare const t: typeof a;";
    let api_of = |ty: &str| {
        let a = format!("/** The a. */\nexport declare const a: {ty};");
        api(&[(ENTRY, index), ("/a.d.ts", &a)])
    };
    let report = diff(&api_of("string"), &api_of("number"));
    let mut changed = headings(&report);
    changed.sort_unstable();
    assert_eq!(changed, ["P", "t"], "{report}");
}

/// A const whose type refers to itself, directly, through another const or
/// within an object type, reads that reference as `any`, as TypeScript reads
/// all but the last (U36).
#[test]
fn u36_a_const_whose_type_refers_to_itself_reads_that_as_any() {
    let json = api_value(&[(
        ENTRY,
        "/** The a. */\nexport declare const a: string | typeof a;\n\
         /** The b. */\nexport declare const b: Array<{ x: typeof b }>;\n\
         export declare const c: typeof d;\n\
         export declare const d: typeof c;",
    )]);
    let exports = &json["exports"];
    let any = json!({ "type": "any" });
    assert_eq!(exports["a"]["elements"][1], any, "{exports}");
    assert_eq!(
        exports["b"]["typeParameters"][0]["properties"]["x"]["value"], any,
        "{exports}"
    );
    assert_eq!(exports["c"], any, "{exports}");
    assert_eq!(exports["d"], any, "{exports}");
}

/// The declarations of an interface in one scope merge, so a change to an
/// earlier one or to its base is reported (U28).
#[test]
#[ignore = "ts-doc bump: U28"]
fn u28_change_to_an_earlier_declaration_of_a_merged_interface_is_reported() {
    let source = |ty: &str| {
        format!(
            "interface Q {{ q: {ty}; }}\n\
             export interface P extends Q {{ a?: {ty}; }}\n\
             export interface P {{ b?: string; }}\n\
             export {{}};"
        )
    };
    let report = diff_dts(&source("string"), &source("number"));
    for member in ["a?: number", "q: number"] {
        assert!(has_diff_line(&report, '+', &[member]), "{report}");
    }
}

/// `export default x` exports what `x` declares, as `export { x as default }`
/// does, so a change to it is reported (U22).
#[test]
fn f35a_change_to_a_default_export_of_a_name_is_reported() {
    let source = |ty: &str| format!("declare function f(a: {ty}): void;\nexport default f;");
    let report = diff_dts(&source("string"), &source("number"));
    assert!(report.contains("#### @test/pkg:default\n"), "{report}");
    assert!(has_diff_line(&report, '+', &["a: number"]), "{report}");
}

/// `export = x` exports what `x` declares under TypeScript's name for the
/// export, `export=`, so a change to it is reported, and `x`'s own name isn't
/// exported (U22).
#[test]
fn f35b_change_to_an_export_assignment_is_reported() {
    let source = |ty: &str| {
        format!(
            "declare function plugin(options?: {{ prefix: {ty} }}): {{ handler: () => void }};\n\
             declare namespace plugin {{ const __isOptionsFunction: true; }}\n\
             export = plugin;"
        )
    };
    let json = api_value(&[(ENTRY, &source("string"))]);
    let names: Vec<&String> = json["exports"].as_object().unwrap().keys().collect();
    assert_eq!(names, ["export="]);
    assert_eq!(json["exports"]["export="]["name"], "export=");
    let report = diff_dts(&source("string"), &source("number"));
    assert!(report.contains("#### @test/pkg:export=\n"), "{report}");
    assert!(
        has_diff_line(&report, '+', &["prefix", "number"]),
        "{report}"
    );
}

/// A deprecated or `@private` `export default x` or `export = x` is left out
/// of the API, as a deprecated `export {…}` specifier is, and `x`'s own export
/// stays (U22, U26).
#[test]
fn f35c_deprecating_an_export_assignment_reports_it_as_removed() {
    for (assignment, export) in [("export default X;", "default"), ("export = X;", "export=")] {
        for tag in ["@deprecated", "@private"] {
            let source = |doc: &str| {
                let named = if export == "default" { "export " } else { "" };
                format!("{named}declare function X(a: string): void;\n{doc}{assignment}")
            };
            let report = diff_dts(&source(""), &source(&format!("/** {tag} */\n")));
            assert_eq!(headings(&report), [export], "{tag} {assignment}:\n{report}");
            assert!(!has_sign(&report, '+'), "{tag} {assignment}:\n{report}");
        }
    }
}

/// `export default x` of a const exports the const's type, as `export { x as
/// default }` does, with the const's JSDoc, and of a function the function
/// (U22, U27).
#[test]
fn u22_a_default_export_of_a_const_has_the_consts_type() {
    let default = |decl: &str| {
        let source = format!("export interface P {{ x: number }}\n{decl}\nexport default a;");
        api_value(&[(ENTRY, &source)])["exports"]["default"].clone()
    };
    let link = json!({ "type": "link", "id": "@test/pkg:P" });
    assert_eq!(default("declare const a: P;"), link);
    assert_eq!(
        default("declare const a: number;"),
        json!({ "type": "number" })
    );
    let documented = default("/** The a. */\ndeclare const a: P;");
    assert_eq!(documented["id"], link["id"]);
    assert_eq!(documented["description"], "The a.");
    let function = default("declare function a(): P;");
    assert_eq!(function["type"], "function");
    assert_eq!(function["return"], link);
}

/// A package whose entry is `entry`, with `b.d.ts` declaring `B` and `f` with
/// the type `ty`, for U16's namespace tests.
fn u16_package(entry: &str, ty: &str) -> ApiJson {
    let b = format!("export interface B {{ b: {ty}; }}\nexport declare function f(a: {ty}): void;");
    api(&[(ENTRY, entry), ("/b.d.ts", &b)])
}

/// `export * as ns` exports the module's exports as the members of `ns`, so
/// a change inside the namespace is reported (U16).
#[test]
fn f29a_change_inside_a_namespace_reexport_is_reported() {
    let entry = "export * as ns from './b';";
    let report = diff(&u16_package(entry, "string"), &u16_package(entry, "number"));
    assert!(report.contains("#### @test/pkg:ns\n"), "{report}");
    assert!(has_diff_line(&report, '+', &["a: number"]), "{report}");
    assert!(has_diff_line(&report, '+', &["b: number"]), "{report}");
}

/// An exported namespace import is the same namespace as `export * as`
/// (U16).
#[test]
fn f29b_change_inside_an_exported_namespace_import_is_reported() {
    let entry = "import * as ns from './b';\nexport { ns };";
    let report = diff(&u16_package(entry, "string"), &u16_package(entry, "number"));
    assert!(report.contains("#### @test/pkg:ns\n"), "{report}");
    assert!(has_diff_line(&report, '+', &["a: number"]), "{report}");
    assert!(has_diff_line(&report, '+', &["b: number"]), "{report}");
}

/// A qualified name through a namespace import, `ns.B` or `typeof ns.f`,
/// names what the module exports, as a named import does (U16).
#[test]
fn u16_qualified_names_through_a_namespace_import_are_followed() {
    let entry = "import * as ns from './b';\nexport interface P { b: ns.B; f: typeof ns.f; }";
    let report = diff(&u16_package(entry, "string"), &u16_package(entry, "number"));
    assert!(has_diff_line(&report, '+', &["a: number"]), "{report}");
    assert!(has_diff_line(&report, '+', &["b: number"]), "{report}");
}

/// A namespace whose module imports the namespace's own module stays an
/// opaque name, which export coverage reports, instead of recursing (U16).
#[test]
fn u16_a_namespace_of_a_module_that_imports_it_stays_a_name() {
    let json = api_value(&[
        (
            ENTRY,
            "export * as ns from './b';\nexport interface Ok { a: string; }",
        ),
        (
            "/b.d.ts",
            "import type { ns } from './index';\nexport declare function g(): typeof ns;",
        ),
    ]);
    assert_eq!(
        json["exports"]["ns"],
        json!({ "type": "identifier", "name": "ns" })
    );
    assert_eq!(json["exports"]["Ok"]["type"], "interface");
}

/// An interface extending a type through a namespace import gets the type's
/// members, as through a named import (U16).
#[test]
fn u16_an_interface_extending_through_a_namespace_import_gets_its_members() {
    let entry = "import * as ns from './b';\nexport interface P extends ns.B { p: string; }";
    let report = diff(&u16_package(entry, "string"), &u16_package(entry, "number"));
    assert!(has_diff_line(&report, '+', &["b: number"]), "{report}");
}

/// An export whose type is a qualified name stays that name, since ts-doc
/// gives the export that very type, which a reference would turn into the
/// type it names, with its id and name (U16).
#[test]
fn u16_an_export_typed_through_a_namespace_import_stays_a_name() {
    let json = api_value(&[
        (
            ENTRY,
            "import * as ns from './b';\nexport declare const x: ns.B;",
        ),
        ("/b.d.ts", "export interface B { b: string; }"),
    ]);
    assert_eq!(
        json["exports"]["x"],
        json!({ "type": "identifier", "name": "ns.B" })
    );
}

/// A type predicate is reported, and rendered as written (U3).
#[test]
fn f09_type_predicate_change_is_reported() {
    let report = diff_dts(
        "export declare function isA(x: unknown): x is string | null;",
        "export declare function isA(x: unknown): x is number;",
    );
    assert!(
        has_diff_line(&report, '-', &["returnVal: x is string | null"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["returnVal: x is number"]),
        "{report}"
    );
}

/// An assertion signature is reported, with or without a type (U3).
#[test]
fn u3_assertion_signature_change_is_reported() {
    let report = diff_dts(
        "export declare function check(x: unknown): asserts x;",
        "export declare function check(x: unknown): asserts x is string;",
    );
    assert!(
        has_diff_line(&report, '-', &["returnVal: asserts x"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["returnVal: asserts x is string"]),
        "{report}"
    );
}

/// A method's `this` predicate is reported (U3).
#[test]
fn u3_this_predicate_change_is_reported() {
    let report = diff_dts(
        "export declare class D { isE(): this is D; check(): asserts this; }",
        "export declare class D { isE(): this is string; check(): asserts this is D; }",
    );
    assert!(has_diff_line(&report, '-', &["this is D"]), "{report}");
    assert!(has_diff_line(&report, '+', &["this is string"]), "{report}");
    assert!(has_diff_line(&report, '-', &["asserts this"]), "{report}");
    assert!(
        has_diff_line(&report, '+', &["asserts this is D"]),
        "{report}"
    );
}

/// An optional tuple element is reported, and rendered with its `?` (U4).
#[test]
fn f10_tuple_optional_element_change_is_reported() {
    let report = diff_dts(
        "export interface P { t: [string, number?]; }",
        "export interface P { t: [string, boolean?]; }",
    );
    assert!(
        has_diff_line(&report, '-', &["t: [string, number?]"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["t: [string, boolean?]"]),
        "{report}"
    );
}

/// A rest tuple element is reported, and rendered with its `...` (U4).
#[test]
fn f11_tuple_rest_element_change_is_reported() {
    let report = diff_dts(
        "export interface P { t: [string, ...number[]]; }",
        "export interface P { t: [string, ...boolean[]]; }",
    );
    assert!(
        has_diff_line(&report, '-', &["t: [string, ...Array<number>]"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["t: [string, ...Array<boolean>]"]),
        "{report}"
    );
}

/// A labeled tuple element keeps its `?` or `...`, though not its label
/// (U4).
#[test]
fn u4_labeled_tuple_elements_keep_their_modifiers() {
    let report = diff_dts(
        "export interface P { t: [a: string, b?: number]; u: [a: string, ...r: number[]]; }",
        "export interface P { t: [a: string, b: number]; u: [a: string, r: number[]]; }",
    );
    assert!(
        has_diff_line(&report, '-', &["t: [string, number?]"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["t: [string, number]"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '-', &["u: [string, ...Array<number>]"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["u: [string, Array<number>]"]),
        "{report}"
    );
}

/// An optional or rest element's type is parenthesized when `?` or `...`
/// would bind to part of it (U4).
#[test]
fn u4_optional_union_element_is_parenthesized() {
    let report = diff_dts(
        "export interface P { t: [string]; }",
        "export interface P { t: [string, (number | null)?, ...(string[] | number[])]; }",
    );
    assert!(
        has_diff_line(
            &report,
            '+',
            &["t: [string, (number | null)?, ...(Array<number> | Array<string>)]"]
        ),
        "{report}"
    );
}

/// A mapped type's `?` modifier is reported (U5).
#[test]
fn f12_mapped_optional_modifier_change_is_reported() {
    let report = diff_dts(
        "export interface P { m: { [K in 'a' | 'b']?: string }; }",
        "export interface P { m: { [K in 'a' | 'b']: string }; }",
    );
    assert!(
        has_diff_line(&report, '-', &["m: { [K in 'a' | 'b']?: string }"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["m: { [K in 'a' | 'b']: string }"]),
        "{report}"
    );
}

/// `-?` and `+?` are different modifiers, and `+?` is `?` (U5).
#[test]
fn u5_mapped_optional_modifier_sign_is_reported() {
    let src = |modifier: &str| format!("export type R<T> = {{ [K in keyof T]{modifier}: T[K] }};");
    let report = diff_dts(&src("-?"), &src("+?"));
    assert!(has_diff_line(&report, '-', &["]-?: T[K] }"]), "{report}");
    assert!(has_diff_line(&report, '+', &["]?: T[K] }"]), "{report}");
    assert_no_api_diff!(base: &src("+?"), branch: &src("?"));
}

/// `bigint` and bigint literal types are reported (U7).
#[test]
fn f14a_bigint_change_is_reported() {
    let report = diff_dts(
        "export interface P { n: bigint; l: 12n; }",
        "export interface P { n: number; l: -12n; }",
    );
    assert!(has_diff_line(&report, '-', &["n: bigint"]), "{report}");
    assert!(has_diff_line(&report, '+', &["n: number"]), "{report}");
    assert!(has_diff_line(&report, '-', &["l: 12n"]), "{report}");
    assert!(has_diff_line(&report, '+', &["l: -12n"]), "{report}");
}

/// A const initialized by a bigint, also a negative one, has its type, as a
/// class property has (U30), whether or not it's documented, and a
/// documented one keeps its JSDoc (U7).
#[test]
fn u7_a_const_initialized_by_a_bigint_has_its_type() {
    for (doc, base, branch) in [
        ("", "12n", "13n"),
        ("/** Doc. */\n", "12n", "13n"),
        ("", "-12n", "-13n"),
    ] {
        let src = |init: &str| format!("{doc}export declare const big = {init};");
        let report = diff_dts(&src(base), &src(branch));
        assert!(
            has_diff_line(&report, '-', &[&format!("big: {base}")]),
            "{report}"
        );
        assert!(
            has_diff_line(&report, '+', &[&format!("big: {branch}")]),
            "{report}"
        );
    }
    let json = api_value(&[(ENTRY, "/** Doc. */\nexport declare const big = 12n;")]);
    assert_eq!(json["exports"]["big"]["description"], "Doc.", "{json}");
}

/// Deprecating a const of a bigint type reports it as removed (U26), whether
/// its type comes from its initializer or its annotation.
#[test]
fn u7_deprecating_a_bigint_const_reports_it_as_removed() {
    for declaration in ["big = 12n", "big: 12n", "big: bigint"] {
        let removed = diff_dts(
            &format!("export declare const {declaration};"),
            &format!("/** @deprecated */\nexport declare const {declaration};"),
        );
        assert!(
            headings(&removed) == ["big"] && !has_sign(&removed, '+'),
            "{declaration}: {removed}"
        );
    }
}

/// A change to an `infer` constraint is reported (U8).
#[test]
fn f14b_infer_constraint_change_is_reported() {
    let src = |ty: &str| {
        format!("export type R<T> = T extends Promise<infer U extends {ty}> ? U : never;")
    };
    let report = diff_dts(&src("string"), &src("number"));
    assert!(
        has_diff_line(
            &report,
            '-',
            &["T extends Promise<infer U extends string> ? U : never"]
        ),
        "{report}"
    );
    assert!(
        has_diff_line(
            &report,
            '+',
            &["T extends Promise<infer U extends number> ? U : never"]
        ),
        "{report}"
    );
}

/// `infer U` renders as written, also as an optional tuple element (U8).
#[test]
fn u8_infer_renders_as_written() {
    let report = diff_dts(
        "export type R<T> = T extends [infer U?] ? U : never;",
        "export type R<T> = T extends Promise<infer U> ? U : never;",
    );
    assert!(
        has_diff_line(&report, '-', &["T extends [(infer U)?] ? U : never"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["T extends Promise<infer U> ? U : never"]),
        "{report}"
    );
}

/// The names the rewrite carries syntax in avoid the file's names, declared
/// or imported, and a name like theirs stays what it is (U3).
#[test]
fn u3_syntax_names_avoid_the_files_names() {
    let predicate = json!({
        "type": "typeOperator",
        "operator": "x is",
        "value": { "type": "string" }
    });
    let json = api_value(&[(
        ENTRY,
        "type __tsdiff_syntax_is<A, B> = { a: A; b: B };\n\
         export declare function isA(x: unknown): x is string;\n\
         export declare function f(): __tsdiff_syntax_is<'x', string>;",
    )]);
    assert_eq!(json["exports"]["isA"]["return"], predicate);
    assert_eq!(json["exports"]["f"]["return"]["type"], "application");
    assert_eq!(json["exports"]["f"]["return"]["base"]["type"], "link");

    let json = api_value(&[
        (
            ENTRY,
            "export declare function isA(x: unknown): x is string;\n\
             export declare function f(): import('./b').__tsdiff_syntax_is;",
        ),
        (
            "/b.d.ts",
            "export interface __tsdiff_syntax_is { b: string; }",
        ),
    ]);
    assert_eq!(json["exports"]["isA"]["return"], predicate);
    assert_eq!(json["exports"]["f"]["return"]["type"], "link");
}

/// A property that changes from a constrained type parameter to its
/// constraint is reported (U9).
#[test]
fn f08_generic_to_concrete_property_change_is_reported() {
    let report = diff_dts(
        "export interface P<T extends object> { v: T; }",
        "export interface P<T extends object> { v: object; }",
    );
    assert!(has_diff_line(&report, '-', &["v: T"]), "{report}");
    assert!(has_diff_line(&report, '+', &["v: object"]), "{report}");
}

/// A type parameter with a default keeps its name, and so does a default
/// that names another parameter (U9).
#[test]
fn u9_type_parameter_defaults_keep_their_names() {
    let report = diff_dts(
        "export interface D<T extends string = 'a'> { v: T; }",
        "export interface D<T extends string = 'a'> { v: string; }",
    );
    assert!(has_diff_line(&report, '-', &["v: T"]), "{report}");
    assert!(has_diff_line(&report, '+', &["v: string"]), "{report}");
    let report = diff_dts(
        "export interface D<T extends {}, U extends {} = T> { u: U; }",
        "export interface D<T extends {}, U extends {} = {}> { u: U; }",
    );
    assert!(
        has_diff_line(&report, '-', &["U extends {} = T>"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["U extends {} = {}>"]),
        "{report}"
    );
}

/// An unconstrained type parameter stays unconstrained, and adding a
/// constraint changes only the parameter (U9).
#[test]
fn u9_adding_a_constraint_changes_only_the_parameter() {
    let json = api_value(&[(ENTRY, "export interface C<T> { v: T; }")]);
    assert_eq!(
        json["exports"]["C"]["typeParameters"][0]["constraint"],
        serde_json::Value::Null
    );
    let report = diff_dts(
        "export interface C<T> { v: T; }",
        "export interface C<T extends string> { v: T; }",
    );
    assert!(has_diff_line(&report, '-', &["C <T> {"]), "{report}");
    assert!(
        has_diff_line(&report, '+', &["C <T extends string> {"]),
        "{report}"
    );
    assert!(!has_diff_line(&report, '+', &["v:"]), "{report}");
}

/// A method's type parameter that shadows its interface's is the method's
/// (U9).
#[test]
fn u9_a_methods_type_parameter_shadows_its_interfaces() {
    let report = diff_dts(
        "export interface I<T extends string> { m<T extends number>(v: T): T; }",
        "export interface I<T extends string> { m<T extends number>(v: number): T; }",
    );
    assert!(
        has_diff_line(&report, '-', &["m: <T extends number>(v: T) => T"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["m: <T extends number>(v: number) => T"]),
        "{report}"
    );
}

/// A type parameter named like an exported type is a name, not a link to the
/// type, so a change to the type doesn't change the declaration (U9).
#[test]
fn u9_a_type_parameter_named_like_an_export_is_not_a_link() {
    for constraint in ["", " extends object"] {
        let src = |ty: &str| {
            format!(
                "export interface Item {{ a: {ty}; }}\n\
                 export interface N<Item{constraint}> {{ v: Item; }}"
            )
        };
        let json = api_value(&[(ENTRY, src("string").as_str())]);
        assert_eq!(
            json["exports"]["N"]["properties"]["v"]["value"],
            json!({ "type": "identifier", "name": "Item" }),
            "{constraint}"
        );
        let report = diff_dts(&src("string"), &src("number"));
        assert!(report.contains("#### @test/pkg:Item\n"), "{report}");
        assert!(!report.contains("#### @test/pkg:N\n"), "{report}");
    }
}

/// A generic component's props keep its type parameter's name (U9).
#[test]
fn u9_a_generic_components_props_keep_the_parameters_name() {
    let src = |ty: &str| {
        format!(
            "export interface BP<T extends object> {{ items: Iterable<{ty}>; }}\n\
             export declare function Box<T extends object>(props: BP<T>): JSX.Element;"
        )
    };
    let report = diff_dts(&src("T"), &src("object"));
    assert!(
        report.contains("#### @test/pkg:Box\nchanged by:\n - @test/pkg:BP\n"),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '-', &["items: Iterable<T>"]),
        "{report}"
    );
    assert!(
        has_diff_line(&report, '+', &["items: Iterable<object>"]),
        "{report}"
    );
}

/// A component's props that are a type parameter list its constraint's
/// props, and so do props that `Omit` from one (U9).
#[test]
fn u9_props_that_are_a_type_parameter_list_its_constraints() {
    let json = api_value(&[(
        ENTRY,
        "export interface BP { a: string; b: string; }\n\
         export declare function Box<P extends BP>(props: P): JSX.Element;\n\
         export declare function Box2<P extends BP>(props: P & { ref?: string }): JSX.Element;",
    )]);
    let link = json!({ "type": "link", "id": "@test/pkg:BP" });
    assert_eq!(json["exports"]["Box"]["props"], link);
    assert_eq!(json["exports"]["Box2"]["props"]["types"][0], link);

    let base = "export interface BP { a: string; b: string; }";
    let report = diff_dts(
        base,
        &format!(
            "{base}\nexport declare function Box<P extends BP>(props: Omit<P, 'b'>): JSX.Element;"
        ),
    );
    assert!(has_diff_line(&report, '+', &["a: string"]), "{report}");
    assert!(!has_diff_line(&report, '+', &["b: string"]), "{report}");
}

/// A class property's literal initializer is its type, so a change to it is
/// reported (U30).
#[test]
fn u30_a_class_propertys_literal_initializer_change_is_reported() {
    let cases = [
        ("\"a\"", "'b'", "t: 'a'", "t: 'b'"),
        ("1", "-2", "t: 1", "t: -2"),
        ("true", "false", "t: true", "t: false"),
        ("12n", "-12n", "t: 12n", "t: -12n"),
    ];
    for (base, branch, old, new) in cases {
        let src = |init: &str| format!("export declare class C {{ static readonly t = {init}; }}");
        let report = diff_dts(&src(base), &src(branch));
        assert!(has_diff_line(&report, '-', &[old]), "{report}");
        assert!(has_diff_line(&report, '+', &[new]), "{report}");
    }
}

/// A class property's other initializers stay as ts-doc reads them, as `any`
/// (U30). Tripwire: if this fails, update U30 in `docs/ts-doc-gaps.md`.
#[test]
fn u30_a_class_propertys_other_initializer_reads_as_any() {
    let json = api_value(&[(ENTRY, "export declare class C { static readonly k = `a`; }")]);
    assert_eq!(
        json["exports"]["C"]["properties"]["static k"]["value"],
        json!({ "type": "any" })
    );
}

/// A change to a property's `readonly` alone is reported, in an interface
/// and in an object type (U6).
#[test]
fn u6_a_readonly_change_is_reported() {
    assert_api_diff!(
        base: "export interface P { readonly a: string; o: { readonly b: number }; }",
        branch: "export interface P { a: string; o: { b: number }; }",
        @"
    ### @test/pkg

    #### @test/pkg:P
    ```diff
     P {
    -  readonly a: string
    +  a: string
       o: {
    -    readonly b: number
    +    b: number
       }
     }
    ```
    -----------------------------------
    "
    );
}

/// A change to a class member's `static` alone is reported, for a property,
/// a method and an accessor (U31).
#[test]
fn u31_a_static_change_is_reported() {
    assert_api_diff!(
        base: "export declare class C { static a: string; static m(): void; static get g(): number; static readonly type = 'c'; }",
        branch: "export declare class C { a: string; m(): void; get g(): number; static readonly type = 'c'; }",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  static a: string
    -  static g: number
    -  static m: () => void
    +  a: string
    +  g: number
    +  m: () => void
       static readonly type: 'c'
     }
    ```
    -----------------------------------
    "
    );
}

/// A property has `static` and `readonly` keys only when they're `true`
/// (U6, U31).
#[test]
fn u6_u31_a_propertys_modifiers_are_keys() {
    let json = api_value(&[(
        ENTRY,
        "export interface I { readonly a: string; b: string; }\n\
         export declare class C { static readonly type = 'c'; static m(): void; d: number; }",
    )]);
    assert_eq!(
        json["exports"]["I"]["properties"]["a"],
        json!({
            "type": "property",
            "name": "a",
            "indexType": null,
            "value": { "type": "string" },
            "optional": false,
            "default": null,
            "readonly": true,
        })
    );
    let c = &json["exports"]["C"]["properties"];
    assert_eq!(
        c["static type"]["value"],
        json!({ "type": "string", "value": "c" })
    );
    assert_eq!(
        (&c["static type"]["static"], &c["static type"]["readonly"]),
        (&json!(true), &json!(true))
    );
    assert_eq!(c["static m"]["static"], json!(true));
    for property in [&json["exports"]["I"]["properties"]["b"], &c["d"]] {
        let keys = property.as_object().unwrap();
        assert!(
            !keys.contains_key("static") && !keys.contains_key("readonly"),
            "{property}"
        );
    }
}

/// An index signature renders with its key type and modifiers, so a change
/// to its key type is reported (U38).
#[test]
fn u38_an_index_signatures_key_type_change_is_reported() {
    assert_api_diff!(
        base: "export interface I { [k: string]: number; }\n\
               export declare class C { static readonly [k: string]: number; }",
        branch: "export interface I { [k: number]: number; }\n\
                 export declare class C { static readonly [k: number]: number; }",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  static readonly [k: string]: number
    +  static readonly [k: number]: number
     }
    ```

    #### @test/pkg:I
    ```diff
     I {
    -  [k: string]: number
    +  [k: number]: number
     }
    ```
    -----------------------------------
    "
    );
}

/// Renaming an index signature's parameter is reported, as renaming a
/// function's parameter is, though neither changes the type (U38).
#[test]
fn u38_an_index_signatures_parameter_rename_is_reported() {
    assert_api_diff!(
        base: "export interface I { [k: string]: number; }",
        branch: "export interface I { [key: string]: number; }",
        @"
    ### @test/pkg

    #### @test/pkg:I
    ```diff
     I {
    -  [k: string]: number
    +  [key: string]: number
     }
    ```
    -----------------------------------
    "
    );
}

/// Index signatures with different key types, a member named like their
/// parameter, and a base's index signature are all kept, in an interface and
/// in an object type, and an index signature doesn't stop a method named
/// like its parameter from keeping its overloads (U38).
#[test]
fn u38_index_signatures_are_keyed_by_their_key_type() {
    assert_api_diff!(
        base: "export interface B { [k: string]: unknown; }",
        branch: "export interface B { [k: string]: unknown; }\n\
                 export interface I { [k: string]: unknown; [k: number]: 1; k: 2; o: { [k: string]: unknown; [k: number]: 1; k: 2 }; }\n\
                 export interface D extends B { k: 1; }\n\
                 export interface M { [k: string]: unknown; k(a: string): void; k(a: number): void; }",
        @"
    ### @test/pkg

    #### @test/pkg:D
    ```diff
    +D {
    +
    +  [k: string]: unknown
    +  k: 1
    +}
    ```

    #### @test/pkg:I
    ```diff
    +I {
    +
    +  [k: number]: 1
    +  [k: string]: unknown
    +  k: 2
    +  o: {
    +    [k: number]: 1
    +    [k: string]: unknown
    +    k: 2
    +  }
    +}
    ```

    #### @test/pkg:M
    ```diff
    +M {
    +
    +  [k: string]: unknown
    +  k: (a: string) => void
    +  k: (a: number) => void
    +}
    ```
    -----------------------------------
    "
    );
}

/// `api.json` keys an index signature by its key type, after `static` for a
/// static one, and gives it its parameter's name (U38).
#[test]
fn u38_an_index_signatures_key_is_its_key_type() {
    let json = api_value(&[(
        ENTRY,
        "export interface I { [k: string]: number; k: 1; [key: `a${string}`]: 2; }\n\
         export declare class C { static [k: string]: number; [k: string]: string; }",
    )]);
    let keys = |export: &str| -> Vec<String> {
        let properties = json["exports"][export]["properties"].as_object().unwrap();
        let mut keys: Vec<String> = properties.keys().cloned().collect();
        keys.sort();
        keys
    };
    assert_eq!(keys("I"), ["[`a${string}`]", "[string]", "k"]);
    assert_eq!(keys("C"), ["[string]", "static [string]"]);
    let index = &json["exports"]["I"]["properties"]["[string]"];
    assert_eq!(index["name"], "k");
    assert_eq!(index["indexType"], json!({ "type": "string" }));
}

/// A class's static and instance members of the same name are both kept and
/// compared apart, whichever comes first: properties, accessors, methods
/// with overloads, and index signatures (U39).
#[test]
fn u39_static_and_instance_members_of_the_same_name_are_compared_apart() {
    let src = |t: &str| {
        format!(
            "export declare class C {{\n\
             \x20 static readonly type: {t};\n\
             \x20 readonly type: string;\n\
             \x20 static get g(): {t};\n\
             \x20 get g(): string;\n\
             \x20 static m(a: {t}): void;\n\
             \x20 static m(a: boolean): void;\n\
             \x20 m(a: string): void;\n\
             }}\n\
             export declare class D {{\n\
             \x20 type: string;\n\
             \x20 static type: {t};\n\
             \x20 m(a: {t}): void;\n\
             \x20 m(a: string): void;\n\
             \x20 static m(a: boolean): void;\n\
             }}\n\
             export declare class E {{\n\
             \x20 static [k: string]: unknown;\n\
             \x20 [k: string]: {t};\n\
             }}"
        )
    };
    assert_api_diff!(
        base: &src("'a'"),
        branch: &src("'b'"),
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  static g: 'a'
    +  static g: 'b'
       g: string
    -  static m: (a: 'a') => void
    +  static m: (a: 'b') => void
       static m: (a: boolean) => void
       m: (a: string) => void
    -  static readonly type: 'a'
    +  static readonly type: 'b'
       readonly type: string
     }
    ```

    #### @test/pkg:D
    ```diff
     D {
       static m: (a: boolean) => void
    -  m: (a: 'a') => void
    +  m: (a: 'b') => void
       m: (a: string) => void
    -  static type: 'a'
    +  static type: 'b'
       type: string
     }
    ```

    #### @test/pkg:E
    ```diff
     E {
       static [k: string]: unknown
    -  [k: string]: 'a'
    +  [k: string]: 'b'
     }
    ```
    -----------------------------------
    "
    );
}

/// A static property or accessor without a type annotation, which ts-doc
/// reads as `any`, keeps its modifiers, so it's compared apart from an
/// instance member of its name too, whichever comes first (U39).
#[test]
fn u39_a_static_member_without_a_type_is_compared_apart() {
    let members = |t: &str| {
        [
            ("static r;", format!("r: {t};")),
            ("static o?;", format!("o: {t};")),
            ("static readonly ro;", format!("ro: {t};")),
            ("static get g();", format!("g: {t};")),
            ("static set s(v);", format!("s: {t};")),
        ]
    };
    let src = |t: &str| {
        let (mut c, mut d) = (String::new(), String::new());
        for (static_member, member) in members(t) {
            c.push_str(&format!("  {static_member}\n  {member}\n"));
            d.push_str(&format!("  {member}\n  {static_member}\n"));
        }
        format!("export declare class C {{\n{c}}}\nexport declare class D {{\n{d}}}")
    };
    assert_api_diff!(
        base: &src("1"),
        branch: &src("2"),
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
       static g: any
    -  g: 1
    +  g: 2
       static o?: any
    -  o: 1
    +  o: 2
       static r: any
    -  r: 1
    +  r: 2
       static readonly ro: any
    -  ro: 1
    +  ro: 2
       static s: any
    -  s: 1
    +  s: 2
     }
    ```

    #### @test/pkg:D
    ```diff
     D {
       static g: any
    -  g: 1
    +  g: 2
       static o?: any
    -  o: 1
    +  o: 2
       static r: any
    -  r: 1
    +  r: 2
       static readonly ro: any
    -  ro: 1
    +  ro: 2
       static s: any
    -  s: 1
    +  s: 2
     }
    ```
    -----------------------------------
    "
    );
}

/// `api.json` keys a static member `static <name>`, as it keys a static index
/// signature `static [string]`, and gives it its name (U39).
#[test]
fn u39_a_static_members_key_is_static_and_its_name() {
    let json = api_value(&[(
        ENTRY,
        "export declare class C {\n\
         \x20 static readonly type: 'c';\n\
         \x20 readonly type: string;\n\
         \x20 m(a: string): void;\n\
         \x20 m(a: number): void;\n\
         \x20 static m(): void;\n\
         \x20 static x: number;\n\
         \x20 y: number;\n\
         }",
    )]);
    let c = json["exports"]["C"]["properties"].as_object().unwrap();
    let mut keys: Vec<&str> = c.keys().map(String::as_str).collect();
    keys.sort();
    assert_eq!(
        keys,
        ["m", "static m", "static type", "static x", "type", "y"]
    );
    for (key, property) in c {
        assert_eq!(property["name"], key.trim_start_matches("static "), "{key}");
        assert_eq!(
            property["static"] == json!(true),
            key.starts_with("static "),
            "{key}"
        );
    }
    assert_eq!(c["m"]["value"]["type"], "intersection");
}

/// `typeof C.x` is the type of the static member `x`, as in TypeScript,
/// though an instance member has the same name (U39).
#[test]
fn u39_typeof_a_static_member_is_its_type() {
    let json = api_value(&[(
        ENTRY,
        "export declare class C { static readonly type: 'c'; readonly type: string; }\n\
         export interface P { t: typeof C.type; }",
    )]);
    assert_eq!(
        json["exports"]["P"]["properties"]["t"]["value"],
        json!({ "type": "string", "value": "c" })
    );
}

/// `typeof C.x` is the type of `x`, not its modifiers, so a member of that
/// type, wherever a member's type is, has only its own modifiers (U41).
#[test]
fn u41_a_member_of_type_typeof_another_has_only_its_own_modifiers() {
    let src = |t: &str| {
        format!(
            "export declare class C {{ static readonly type: {t}; }}\n\
             declare const o: {{ readonly a: {t} }};\n\
             export interface P {{ t: typeof C.type; u: typeof o.a; p: (typeof C.type); \
             readonly r: typeof C.type; get g(): typeof C.type; set s(v: typeof o.a); }}\n\
             export interface I {{ [k: string]: typeof C.type; }}\n\
             export type L = {{ t: typeof o.a; get g(): typeof C.type }};\n\
             export declare class K {{\n\
             \x20 x: typeof C.type;\n\
             \x20 static z: typeof o.a;\n\
             \x20 get g(): typeof C.type;\n\
             \x20 set s(v: typeof C.type);\n\
             }}"
        )
    };
    assert_api_diff!(
        base: &src("'c'"),
        branch: &src("'d'"),
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  static readonly type: 'c'
    +  static readonly type: 'd'
     }
    ```

    #### @test/pkg:I
    ```diff
     I {
    -  [k: string]: 'c'
    +  [k: string]: 'd'
     }
    ```

    #### @test/pkg:K
    ```diff
     K {
    -  g: 'c'
    -  s: 'c'
    -  x: 'c'
    -  static z: 'c'
    +  g: 'd'
    +  s: 'd'
    +  x: 'd'
    +  static z: 'd'
     }
    ```

    #### @test/pkg:L
    ```diff
     L {
       L: {
    -  g: 'c'
    -  t: 'c'
    +  g: 'd'
    +  t: 'd'
     }
     }
    ```

    #### @test/pkg:P
    ```diff
     P {
    -  g: 'c'
    -  p: 'c'
    -  readonly r: 'c'
    -  s: 'c'
    -  t: 'c'
    -  u: 'c'
    +  g: 'd'
    +  p: 'd'
    +  readonly r: 'd'
    +  s: 'd'
    +  t: 'd'
    +  u: 'd'
     }
    ```

    #### @test/pkg:o
    ```diff
     o {
    -  readonly a: 'c'
    +  readonly a: 'd'
     }
    ```
    -----------------------------------
    "
    );
}

/// `typeof a.b.c` is the name `a.b.c`, not `c`'s type, where the member `b`
/// has modifiers or is of type `typeof` a member: ts-doc can't see `b`'s type
/// through the marker tsdiff puts it in (U41). So a change to `c`'s type is
/// reported only where `a` is exported.
#[test]
fn u41_typeof_through_a_marked_member_is_its_name() {
    let json = api_value(&[(
        ENTRY,
        "declare const o: { readonly a: { c: 1 } };\n\
         declare const p: { a: { c: 1 } };\n\
         declare const q: { b: typeof p.a };\n\
         export interface P { x: typeof o.a.c; y: typeof p.a.c; z: typeof q.b.c; }",
    )]);
    let properties = &json["exports"]["P"]["properties"];
    assert_eq!(
        properties["x"]["value"],
        json!({ "type": "identifier", "name": "o.a.c" })
    );
    assert_eq!(
        properties["y"]["value"],
        json!({ "type": "number", "value": 1 })
    );
    assert_eq!(
        properties["z"]["value"],
        json!({ "type": "identifier", "name": "q.b.c" })
    );
}

/// An interface setter whose parameter is destructured and of type `typeof`
/// a member has only its own modifiers, as one with a named parameter does
/// (U41).
#[test]
fn u41_an_interface_setters_destructured_parameter_has_only_its_own_modifiers() {
    let src = |t: &str| {
        format!(
            "export declare class C {{ static readonly x: {{ a: {t} }}; }}\n\
             export interface P {{ set o({{ a }}: typeof C.x); }}\n\
             export type T = {{ set r([a]: typeof C.x) }};"
        )
    };
    assert_api_diff!(
        base: &src("1"),
        branch: &src("2"),
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
       static readonly x: {
    -    a: 1
    +    a: 2
       }
     }
    ```

    #### @test/pkg:P
    ```diff
     P {
       o: {
    -    a: 1
    +    a: 2
       }
     }
    ```

    #### @test/pkg:T
    ```diff
     T {
       T: {
       r: {
    -    a: 1
    +    a: 2
       }
     }
     }
    ```
    -----------------------------------
    "
    );
}

/// A derived class inherits its base's static or instance member of the name
/// its own member has, as in TypeScript (U39).
#[test]
fn u39_a_base_member_of_the_same_name_is_inherited() {
    let src = |t: &str| {
        format!(
            "export declare class B {{ readonly type: string; static s: number; }}\n\
             export declare class D extends B {{ static readonly type: {t}; s: string; }}"
        )
    };
    assert_api_diff!(
        base: &src("'c'"),
        branch: &src("'d'"),
        @"
    ### @test/pkg

    #### @test/pkg:D
    ```diff
     D {
       static s: number
       s: string
    -  static readonly type: 'c'
    +  static readonly type: 'd'
       readonly type: string
     }
    ```
    -----------------------------------
    "
    );
}

/// `Omit` and `Pick` keep their names, which ts-doc replaces by the type it
/// evaluates, so switching one for the other is reported (U43).
#[test]
fn u43_switching_omit_for_pick_is_reported() {
    let src = |utility: &str| {
        format!(
            "export interface B {{ a: string; b: number; }}\n\
             export interface P {{ o: {utility}<B, 'a'>; }}"
        )
    };
    assert_api_diff!(
        base: &src("Omit"),
        branch: &src("Pick"),
        @"
    ### @test/pkg

    #### @test/pkg:P
    ```diff
     P {
    -  o: Omit<B, 'a'>
    +  o: Pick<B, 'a'>
     }
    ```
    -----------------------------------
    "
    );
}

/// `Omit` and `Pick` keep their names in any type: nested, of `keyof` keys,
/// of a type ts-doc can't resolve or that is on a cycle, in an alias, in a
/// method, around an inferred type and inside a member's modifiers (U43).
#[test]
fn u43_omit_and_pick_keep_their_names_in_any_type() {
    let report = diff_dts(
        "export interface Z { z: 1; }",
        "import { Ext } from 'ext';\n\
         export interface B { a: string; b: number; c: boolean; }\n\
         export interface C { b: number; }\n\
         export type O = Omit<B, 'a'>;\n\
         export type K<T> = T extends Pick<B, infer K> ? K : never;\n\
         export interface P {\n\
         \x20 n: Omit<Pick<B, 'a' | 'b'>, keyof Pick<B, 'c'>>;\n\
         \x20 y: Omit<B, keyof C>;\n\
         \x20 e: Omit<Ext<string>, 'a'>;\n\
         \x20 readonly r: Pick<B, 'a'>;\n\
         \x20 m(x: Omit<B, 'a'>): Pick<B, 'b'>;\n\
         }\n\
         export interface A { o: Omit<A, 'x'>; x: string; }",
    );
    for line in [
        "O: Omit<B, 'a'>",
        "K: T extends Pick<B, infer K> ? K : never",
        "n: Omit<Pick<B, 'a' | 'b'>, keyof Pick<B, 'c'>>",
        "y: Omit<B, keyof C>",
        "e: Omit<Ext<string>, 'a'>",
        "readonly r: Pick<B, 'a'>",
        "m: (x: Omit<B, 'a'>) => Pick<B, 'b'>",
        "o: Omit<A, 'x'>",
    ] {
        assert!(has_diff_line(&report, '+', &[line]), "{line}:\n{report}");
    }
}

/// `Omit` and `Pick` that ts-doc merges, as an interface's base or as a
/// component's props, list the members they keep, so a change to one is
/// reported (U43).
#[test]
fn u43_omit_and_pick_merged_as_a_base_or_props_list_their_members() {
    let src = |a: &str| {
        format!(
            "import {{ JSX }} from 'react';\n\
             export interface B {{ a: {a}; b: number; c: boolean; }}\n\
             export interface E extends Omit<B, 'b'> {{ e: string; }}\n\
             export declare function C(props: Pick<B, 'a' | 'c'>): JSX.Element;"
        )
    };
    assert_api_diff!(
        base: &src("string"),
        branch: &src("number"),
        @"
    ### @test/pkg

    #### @test/pkg:B
    ```diff
     B {
    -  a: string
    +  a: number
       b: number
       c: boolean
     }
    ```
    <details>
      <summary>it changed (2 exports in 1 package)</summary>
       <ul>
         <li>@test/pkg: C, E</li>
       </ul>
    </details>


    #### @test/pkg:C
    changed by:
     - @test/pkg:B

    ```diff
     C {
    -  a: string
    +  a: number
       c: boolean
     }
    ```

    #### @test/pkg:E
    changed by:
     - @test/pkg:B

    ```diff
     E {
    -  a: string
    +  a: number
       c: boolean
       e: string
     }
    ```
    -----------------------------------
    "
    );
}

/// A file's own `Omit` or `Pick`, declared or imported, is a link to it, as
/// any other generic is, so a change to it is reported where it's used
/// (U43).
#[test]
fn u43_the_files_own_omit_or_pick_is_a_link() {
    let files = |omit: &str, pick: &str| {
        [
            (
                ENTRY,
                format!(
                    "import {{ Pick }} from './pick';\n\
                     export type Omit<T, K extends keyof T> = {{ [P in Exclude<keyof T, K>]: {omit} }};\n\
                     export interface B {{ a: string; b: number; }}\n\
                     export interface P {{ o: Omit<B, 'a'>; p: Pick<B, 'a'>; }}\n\
                     export {{ Pick }};"
                ),
            ),
            (
                "/pick.d.ts",
                format!("export type Pick<T, K extends keyof T> = {{ [P in K]: {pick} }};"),
            ),
        ]
    };
    let api_of = |omit: &str, pick: &str| {
        let files = files(omit, pick);
        let files: Vec<(&str, &str)> = files.iter().map(|(p, s)| (*p, s.as_str())).collect();
        api(&files)
    };
    let base = api_of("T[P]", "T[P]");
    for (branch, changed) in [
        (api_of("T[P] | null", "T[P]"), "Omit"),
        (api_of("T[P]", "T[P] | null"), "Pick"),
    ] {
        let report = diff(&base, &branch);
        assert_eq!(headings(&report), [changed], "{report}");
        assert!(report.contains("<li>@test/pkg: P</li>"), "{report}");
    }
    let report = diff(&api(&[(ENTRY, "export interface Z { z: 1; }")]), &base);
    for line in ["o: Omit<B, 'a'>", "p: Pick<B, 'a'>"] {
        assert!(has_diff_line(&report, '+', &[line]), "{line}:\n{report}");
    }
}

/// A class setter whose parameter is destructured has that parameter's type,
/// which ts-doc reads as `any`, and a static one keeps its modifiers, with or
/// without a type, so it's compared apart from an instance member of its
/// name, whichever comes first (U44).
#[test]
fn u44_a_class_setters_destructured_parameter_has_its_type() {
    let src = |t: &str| {
        format!(
            "export declare class C {{\n\
             \x20 set o({{ a }}: {{ a: {t} }});\n\
             \x20 set r([a]: [{t}]);\n\
             \x20 static set s({{ a }}: {{ a: {t} }});\n\
             \x20 s: {t};\n\
             \x20 static set u({{ a }});\n\
             \x20 u: {t};\n\
             }}\n\
             export declare class D {{\n\
             \x20 s: {t};\n\
             \x20 static set s([a]: [{t}]);\n\
             \x20 u: {t};\n\
             \x20 static set u([a]);\n\
             }}"
        )
    };
    assert_api_diff!(
        base: &src("1"),
        branch: &src("2"),
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
       o: {
    -    a: 1
    +    a: 2
       }
    -  r: [1]
    +  r: [2]
       static s: {
    -    a: 1
    +    a: 2
       }
    -  s: 1
    +  s: 2
       static u: any
    -  u: 1
    +  u: 2
     }
    ```

    #### @test/pkg:D
    ```diff
     D {
    -  static s: [1]
    -  s: 1
    +  static s: [2]
    +  s: 2
       static u: any
    -  u: 1
    +  u: 2
     }
    ```
    -----------------------------------
    "
    );
}

/// ts-doc replaces the props alias of a component it recognizes itself (a
/// `JSX.Element` return) by the alias's value, which drops its id (U18). The
/// component must still be "changed by" an alias, as it is by an interface.
#[test]
#[ignore = "ts-doc bump: U18"]
fn u18_inlined_component_props_alias_change_is_annotated() {
    for ret in ["ReactElement", "JSX.Element"] {
        let src = |ty: &str| {
            format!(
                "import {{ReactElement}} from 'react';\n\
                 export type ButtonProps = {{ a: {ty}; }};\n\
                 export declare function Button(props: ButtonProps): {ret};"
            )
        };
        let (base, branch) = (src("string"), src("number"));
        let report = diff(
            &api(&[(ENTRY, base.as_str())]),
            &api(&[(ENTRY, branch.as_str())]),
        );
        assert!(
            report.contains("#### @test/pkg:Button\nchanged by:\n - @test/pkg:ButtonProps\n"),
            "{ret}:\n{report}"
        );
        assert!(
            report.contains("<li>@test/pkg: Button</li>"),
            "{ret}:\n{report}"
        );
    }
}

/// ts-doc reads a type parameter's constraint and default at each of its
/// uses, so a parameter its own constraint uses, directly or through another
/// parameter's constraint or default, overflows its stack, which aborts the
/// process (U32). The cases run in a child process, so a crash fails only
/// this test.
#[test]
fn u32_type_parameter_on_a_cycle_keeps_its_constraint() {
    const TEST: &str = "u32_type_parameter_on_a_cycle_keeps_its_constraint";
    const CHILD: &str = "TSDIFF_U32_CHILD";
    if std::env::var_os(CHILD).is_none() {
        let child = std::process::Command::new(std::env::current_exe().unwrap())
            .args([TEST, "--exact", "--nocapture", "--test-threads=1"])
            .env(CHILD, "1")
            .output()
            .unwrap();
        let stdout = String::from_utf8_lossy(&child.stdout);
        assert!(
            child.status.success() && stdout.contains("1 passed"),
            "{TEST} failed ({}):\n{stdout}\n{}",
            child.status,
            String::from_utf8_lossy(&child.stderr)
        );
        return;
    }
    let declarations = [
        "export declare function f<{}>(x: T): void;",
        "export interface I<{}> { v: T; }",
        "export type A<{}> = { v: T };",
        "export declare class K<{}> { v: T; }",
        "export interface M { m<{}>(x: T): void; }",
    ];
    let constraints = [
        ("T extends Array<T>", "T extends ReadonlyArray<T>"),
        (
            "T extends Array<U>, U extends Array<T>",
            "T extends ReadonlyArray<U>, U extends Array<T>",
        ),
        (
            "T extends Array<U>, U = T",
            "T extends ReadonlyArray<U>, U = T",
        ),
    ];
    for declaration in declarations {
        for (base, branch) in constraints {
            let label = declaration.replace("{}", base);
            let report = diff_dts(&label, &declaration.replace("{}", branch));
            assert!(
                has_diff_line(&report, '-', &[&format!("<{base}>")]),
                "{label}:\n{report}"
            );
            assert!(
                has_diff_line(&report, '+', &[&format!("<{branch}>")]),
                "{label}:\n{report}"
            );
        }
    }
    // ts-doc can't evaluate `Omit` of a use on a cycle, which keeps its name
    // (U43).
    let omit = |key: &str| format!("export interface Q<P extends Omit<P, '{key}'>> {{ v: P; }}");
    let report = diff_dts(&omit("x"), &omit("y"));
    for (sign, key) in [('-', "x"), ('+', "y")] {
        assert!(
            has_diff_line(&report, sign, &[&format!("<P extends Omit<P, '{key}'>>")]),
            "{}:\n{report}",
            omit("x")
        );
    }
    // Such a parameter reaches `Omit` or `Pick`, so it reads as its
    // constraint at its uses (U9).
    for utility in ["Omit", "Pick"] {
        let q = |key: &str| {
            format!(
                "export interface Q<P extends {utility}<P, '{key}'>> {{ o: {utility}<P, '{key}'>; }}"
            )
        };
        let report = diff_dts(&q("x"), &q("y"));
        for (sign, key) in [('-', "x"), ('+', "y")] {
            for line in [
                format!("<P extends {utility}<P, '{key}'>>"),
                format!("o: {utility}<{utility}<P, '{key}'>, '{key}'>"),
            ] {
                assert!(
                    has_diff_line(&report, sign, &[&line]),
                    "{}: {line}:\n{report}",
                    q("x")
                );
            }
        }
    }
}

/// A type alias exported under its own name keeps it when it's also exported
/// renamed, as by `export type { B as Alias }` or by `export default B`, which
/// tsdiff rewrites as `export { B as default }`, whatever the order of the
/// exports (U34, which tsdiff works around by exporting B under its own name
/// again, last). So adding the renamed export reports only that export,
/// reordering the exports reports nothing, and a change to B is reported
/// under B. `api.json` has the same exports, in the same order.
#[test]
fn u34_declaration_exported_renamed_keeps_its_own_name() {
    let p = "export interface P { b: B; }\n";
    let with_export = |export: &str| format!("export type B = {{ x: string }};\n{export}{p}");
    for (export, name) in [
        ("export type { B as Alias };\n", "Alias"),
        ("export default B;\n", "default"),
    ] {
        let report = diff_dts(&with_export(""), &with_export(export));
        assert!(
            report.contains(&format!("#### @test/pkg:{name}\n")),
            "{report}"
        );
        assert!(
            has_diff_line(&report, '+', &[&format!("{name}: B")]),
            "{report}"
        );
        assert!(!report.contains("#### @test/pkg:B\n"), "{report}");
    }

    let order =
        |exports: &str| format!("type B = {{ x: string }};\nexport type {{ {exports} }};\n{p}");
    let report = diff_dts(&order("B, B as Alias"), &order("B as Alias, B"));
    assert!(report.is_empty(), "{report}");

    let source =
        |ty: &str| format!("type B = {{ x: {ty} }};\nexport type {{ B as Alias, B }};\n{p}");
    let report = diff_dts(&source("string"), &source("number"));
    assert!(report.contains("#### @test/pkg:B\n"), "{report}");
    assert!(has_diff_line(&report, '+', &["x: number"]), "{report}");
    assert!(report.contains("<li>@test/pkg: Alias, P</li>"), "{report}");

    let exports =
        |source: &str| -> Vec<String> { api(&[(ENTRY, source)]).exports.keys().cloned().collect() };
    assert_eq!(
        exports(&with_export("export type { B as Alias };\n")),
        ["B", "Alias", "P"]
    );
    assert_eq!(
        exports(&with_export("export default B;\n")),
        ["B", "default", "P"]
    );
    assert_eq!(exports(&order("B as Alias, B")), ["Alias", "B", "P"]);
}

/// An optional method keeps its `?`, which ts-doc's packager drops: in an
/// interface, a type literal, a class and an inline object type, and on each
/// signature of an overloaded method. So making a method optional is
/// reported (U33).
#[test]
fn u33_an_optional_method_keeps_its_question_mark() {
    assert_api_diff!(
        base: "export interface I { m(): void; }\n\
               export type T = { m(): void; };\n\
               export declare class C { m(): void; static s(): void; }\n\
               export declare function f(o: { m(): void }): void;\n\
               export interface O { m(a: string): void; m(a: number): void; }\n\
               export declare class D { m(a: string): void; m(a: number): void; }",
        branch: "export interface I { m?(): void; }\n\
                 export type T = { m?(): void; };\n\
                 export declare class C { m?(): void; static s?(): void; }\n\
                 export declare function f(o: { m?(): void }): void;\n\
                 export interface O { m?(a: string): void; m?(a: number): void; }\n\
                 export declare class D { m?(a: string): void; m?(a: number): void; }",
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  m: () => void
    -  static s: () => void
    +  m?: () => void
    +  static s?: () => void
     }
    ```

    #### @test/pkg:D
    ```diff
     D {
    -  m: (a: string) => void
    -  m: (a: number) => void
    +  m?: (a: string) => void
    +  m?: (a: number) => void
     }
    ```

    #### @test/pkg:I
    ```diff
     I {
    -  m: () => void
    +  m?: () => void
     }
    ```

    #### @test/pkg:O
    ```diff
     O {
    -  m: (a: string) => void
    -  m: (a: number) => void
    +  m?: (a: string) => void
    +  m?: (a: number) => void
     }
    ```

    #### @test/pkg:T
    ```diff
     T {
       T: {
    -  m: () => void
    +  m?: () => void
     }
     }
    ```

    #### @test/pkg:f
    ```diff
     f {
       o: {
    -  m: () => void
    +  m?: () => void
     }
       returnVal: void
     }
    ```
    -----------------------------------
    "
    );
}

/// A method an interface or a class inherits from its base keeps its `?`
/// (U33).
#[test]
fn u33_an_inherited_optional_method_keeps_its_question_mark() {
    let source = |opt: &str| {
        format!(
            "interface B {{ m{opt}(): void; }}\n\
             export interface I extends B {{ x: string; }}\n\
             declare class K {{ m{opt}(): void; }}\n\
             export declare class C extends K {{ x: string; }}"
        )
    };
    let report = diff_dts(&source(""), &source("?"));
    for entry in ["I", "C"] {
        let section = report
            .split("#### ")
            .find(|section| section.starts_with(&format!("@test/pkg:{entry}\n")))
            .unwrap_or_else(|| panic!("no {entry} entry in\n{report}"));
        assert!(has_diff_line(section, '-', &["m: () => void"]), "{report}");
        assert!(has_diff_line(section, '+', &["m?: () => void"]), "{report}");
    }
}

/// A method from any declaration of a merged interface keeps its `?` (U33,
/// with U28's merge).
#[test]
#[ignore = "ts-doc bump: U28"]
fn u33_a_merged_interfaces_optional_method_keeps_its_question_mark() {
    let source = |opt: &str| {
        format!(
            "export interface P {{ m{opt}(): void; }}\n\
             export interface P {{ n{opt}(): void; }}"
        )
    };
    let report = diff_dts(&source(""), &source("?"));
    for member in ["m?: () => void", "n?: () => void"] {
        assert!(has_diff_line(&report, '+', &[member]), "{report}");
    }
}

/// An enum is an export like any other, with its members and their values
/// sorted by name (U2). A computed value shows as its source text, and a
/// member without an initializer shows no value.
#[test]
fn u2_an_added_enum_is_reported_with_its_members() {
    assert_api_diff!(
        base: "export interface Ok { a: string; }",
        branch: "export interface Ok { a: string; }\n\
                 export declare enum E { D = 'd', A, B = -1, C = 0x10, H = 1 << 2 }",
        @"
    ### @test/pkg

    #### @test/pkg:E
    ```diff
    +enum E {
    +
    +  A
    +  B = -1
    +  C = 16
    +  D = 'd'
    +  H = 1 << 2
    +}
    ```
    -----------------------------------
    "
    );
}

/// A change to a member's value is reported, and reordering the members
/// isn't (U2).
#[test]
fn u2_a_changed_member_value_is_reported() {
    assert_api_diff!(
        base: "export declare enum E { A = 0, B = 'b' }",
        branch: "export declare enum E { B = 'c', A = 0 }",
        @"
    ### @test/pkg

    #### @test/pkg:E
    ```diff
     enum E {
       A = 0
    -  B = 'b'
    +  B = 'c'
     }
    ```
    -----------------------------------
    "
    );
    assert_no_api_diff!(
        base: "export declare enum E { A = 0, B = 1 }",
        branch: "export declare enum E { B = 1, A = 0 }",
    );
}

/// An added or removed member is reported (U2).
#[test]
fn u2_an_added_or_removed_member_is_reported() {
    let report = diff_dts(
        "export declare enum E { A = 0, B = 1 }",
        "export declare enum E { A = 0, C = 2 }",
    );
    assert!(has_diff_line(&report, '-', &["B = 1"]), "{report}");
    assert!(has_diff_line(&report, '+', &["C = 2"]), "{report}");
    assert!(!has_diff_line(&report, '-', &["A = 0"]), "{report}");
}

/// Making an enum `const` is reported: consumers that compile each file on
/// its own can't use an ambient const enum (U2).
#[test]
fn u2_making_an_enum_const_is_reported() {
    let report = diff_dts(
        "export declare enum E { A = 0 }",
        "export declare const enum E { A = 0 }",
    );
    assert!(has_diff_line(&report, '-', &["enum E {"]), "{report}");
    assert!(has_diff_line(&report, '+', &["const enum E {"]), "{report}");
    assert!(!has_diff_line(&report, '-', &["A = 0"]), "{report}");
}

/// A deprecated member is left out, as a deprecated property is, so
/// deprecating it reads as removing it (U2, U26).
#[test]
fn u2_deprecating_a_member_reads_as_removing_it() {
    let report = diff_dts(
        "export declare enum E { A = 0, B = 1 }",
        "export declare enum E { A = 0, /** @deprecated */ B = 1 }",
    );
    assert!(has_diff_line(&report, '-', &["B = 1"]), "{report}");
    assert!(!has_sign(&report, '+'), "{report}");
}

/// A deprecated enum is left out, as a deprecated interface is (U2, U26).
#[test]
fn u2_deprecating_an_enum_reads_as_removing_it() {
    let report = diff_dts(
        "export declare enum E { A = 0 }\nexport interface Ok { a: string; }",
        "/** @deprecated */\nexport declare enum E { A = 0 }\nexport interface Ok { a: string; }",
    );
    assert_eq!(headings(&report), ["E"], "{report}");
    assert!(has_diff_line(&report, '-', &["enum E {"]), "{report}");
    assert!(!has_sign(&report, '+'), "{report}");
}

/// An enum that an export uses, and doesn't export, is a referenced type, so
/// a change to it is reported with the exports that use it (U2).
#[test]
fn u2_a_change_to_an_enum_an_export_uses_is_reported() {
    assert_api_diff!(
        base: "declare enum E { A = 0 }\nexport interface P { e: E; }\nexport {};",
        branch: "declare enum E { A = 1 }\nexport interface P { e: E; }\nexport {};",
        @"
    ### Referenced types

    #### @test/pkg:E
    ```diff
     enum E {
    -  A = 0
    +  A = 1
     }
    ```
    <details>
      <summary>it changed (1 export in 1 package)</summary>
       <ul>
         <li>@test/pkg: P</li>
       </ul>
    </details>

    -----------------------------------
    "
    );
}

/// A type that names a member reads as that member, and one that names the
/// enum links to it (U2). `typeof` is dropped, as it is for any value.
#[test]
fn u2_a_type_naming_a_member_reads_as_the_member() {
    let report = diff_dts(
        "export declare enum E { A = 0, 'c-d' = 1 }\nexport interface P { a: E; }",
        "export declare enum E { A = 0, 'c-d' = 1 }\n\
         export interface P { a: E.A; b: typeof E['c-d']; }",
    );
    assert!(has_diff_line(&report, '-', &["a: E"]), "{report}");
    assert!(has_diff_line(&report, '+', &["a: E.A"]), "{report}");
    assert!(has_diff_line(&report, '+', &["b: E['c-d']"]), "{report}");
}

/// An enum's api.json node lists its members in declaration order, with
/// their values and JSDoc (U2).
#[test]
fn u2_an_enums_api_json_node_lists_its_members() {
    let json = api_value(&[(
        ENTRY,
        "/** Colors. */\n\
         export declare const enum E {\n  /** First. */\n  A = 0,\n  'b-c' = 'b',\n  C,\n  D = 1 + 1\n}",
    )]);
    assert_eq!(
        json["exports"]["E"],
        json!({
            "type": "enum",
            "id": "@test/pkg:E",
            "name": "E",
            "const": true,
            "members": [
                { "name": "A", "value": { "type": "number", "value": 0 }, "description": "First." },
                { "name": "b-c", "value": { "type": "string", "value": "b" } },
                { "name": "C" },
                { "name": "D", "value": { "type": "identifier", "name": "1 + 1" } },
            ],
            "description": "Colors.",
        }),
        "{json}"
    );
}

/// An enum exported under another name is reported under that name (U2).
#[test]
fn u2_an_enum_exported_renamed_is_reported_under_its_export_name() {
    let report = diff_dts(
        "declare enum E { A = 0 }\nexport { E as F };",
        "declare enum E { A = 1 }\nexport { E as F };",
    );
    assert_eq!(headings(&report), ["F"], "{report}");
    assert!(has_diff_line(&report, '-', &["A = 0"]), "{report}");
    assert!(has_diff_line(&report, '+', &["A = 1"]), "{report}");
}

/// Two declarations of an enum merge, as interfaces do (U2, U28).
#[test]
#[ignore = "ts-doc bump: U28"]
fn u2_an_enum_declared_twice_keeps_every_member() {
    let report = diff_dts(
        "export declare enum E { A = 0 }\nexport declare enum E { B = 1 }",
        "export declare enum E { A = 2 }\nexport declare enum E { B = 1 }",
    );
    assert_eq!(headings(&report), ["E"], "{report}");
    assert!(has_diff_line(&report, '-', &["A = 0"]), "{report}");
    assert!(has_diff_line(&report, '+', &["A = 2"]), "{report}");
}

/// A component's type parameter that a local generic alias passes to `Omit`
/// reads as its constraint, as it does when passed to `Omit` directly, so
/// the props keep the constraint's other members (U9).
#[test]
fn u9_a_type_parameter_omitted_through_a_local_alias_keeps_its_props() {
    let source = |props: &str| {
        format!(
            "import {{ JSX }} from 'react';\n\
             interface P {{ a: string; b: number }}\n\
             type O<X> = Omit<X, 'a'> & {{ z: number }};\n\
             export declare function C<T extends P>(props: {props}): JSX.Element;\n\
             export {{}};"
        )
    };
    let json = api_value(&[(ENTRY, &source("O<T>"))]);
    let constraint = api_value(&[(ENTRY, &source("O<P>"))]);
    assert_eq!(
        json["exports"]["C"]["props"],
        constraint["exports"]["C"]["props"]
    );
    assert_eq!(json["links"], constraint["links"]);

    let props = &json["exports"]["C"]["props"];
    let props = if props["type"] == "link" {
        &json["links"][props["id"].as_str().unwrap()]
    } else {
        props
    };
    let declared = props["value"]
        .to_string()
        .contains(r#"{"name":"X","type":"identifier"}"#);
    let props = props.to_string();
    assert!(props.contains(r#""name":"z""#), "{props}");
    assert!(!props.contains(r#""name":"a""#), "{props}");
    // The props are a link to `O`, which depends on U37. With the U37 fix,
    // it is `O` as declared, `Omit<X, 'a'>`. At the pinned rev, it is `O`
    // evaluated with this use's type arguments, `Omit<P, 'a'>`. That second
    // form goes away when the pin includes the U37 fix.
    assert!(
        declared || props.contains(r#"{"id":"@test/pkg:P","type":"link"}"#),
        "{props}"
    );
}

/// A type parameter that an interface or a class passes to `Omit` in a base,
/// directly or through a local generic interface or class it extends, reads
/// as its constraint, so the declaration keeps the constraint's other
/// members, and a member's `Omit` is of the constraint (U9).
#[test]
fn u9_a_type_parameter_omitted_in_a_base_keeps_its_members() {
    let source = |declaration: &str| {
        format!(
            "interface P {{ a: string; b: number }}\n\
             interface W<X> extends Omit<X, 'a'> {{ w: boolean }}\n\
             declare class B<X> {{ o: Omit<X, 'a'>; }}\n\
             export {declaration}\n\
             export {{}};"
        )
    };
    for (declaration, members) in [
        (
            "interface I<T extends P> extends Omit<T, 'a'> { i: string }",
            &["b", "i"][..],
        ),
        (
            "interface I<T extends P> extends W<T> { i: string }",
            &["b", "w", "i"][..],
        ),
        (
            "declare class I<T extends P> extends B<T> { i: string }",
            &["o", "i"][..],
        ),
    ] {
        let json = api_value(&[(ENTRY, &source(declaration))]);
        let i = json["exports"]["I"].to_string();
        for member in members {
            assert!(
                i.contains(&format!(r#""name":"{member}""#)),
                "{declaration}: {member}: {i}"
            );
        }
        assert!(!i.contains(r#""name":"a""#), "{declaration}: {i}");
        // `B`'s `o` is `Omit<P, 'a'>`.
        if let Some(o) = json["exports"]["I"]["properties"].get("o") {
            let omitted = &o["value"]["typeParameters"][0];
            assert_eq!(omitted["id"], "@test/pkg:P", "{declaration}: {i}");
        }
    }
}

/// A type alias exported only under other names takes the first of them in
/// code-point order, whatever the order of the exports, by a specifier or by
/// `export default B` (U34, which tsdiff works around by exporting the alias
/// under that name again, last). So reordering the exports reports nothing,
/// adding a later name reports only that export, and a change to the alias is
/// reported under its first name, which lists the others among the exports
/// the change affects. `api.json` has the same exports, in the same order.
#[test]
fn u34_declaration_exported_only_renamed_takes_its_first_name() {
    let source = |ty: &str, exports: &str| {
        format!("type B = {{ x: {ty} }};\n{exports}export interface P {{ b: B; }}\n")
    };
    for (base, branch) in [
        (
            "export type { B as X, B as Y };\n",
            "export type { B as Y, B as X };\n",
        ),
        (
            "export default B;\nexport type { B as Alias };\n",
            "export type { B as Alias };\nexport default B;\n",
        ),
    ] {
        let report = diff_dts(&source("string", base), &source("string", branch));
        assert!(report.is_empty(), "{report}");
    }

    let report = diff_dts(
        &source("string", "export type { B as X, B as Y };\n"),
        &source("string", "export type { B as X, B as Y, B as Z };\n"),
    );
    assert!(report.contains("#### @test/pkg:Z\n"), "{report}");
    for name in ["X", "Y", "P"] {
        assert!(
            !report.contains(&format!("#### @test/pkg:{name}\n")),
            "{report}"
        );
    }

    let exports = "export type { B as X, B as Y };\n";
    let report = diff_dts(&source("string", exports), &source("number", exports));
    assert!(report.contains("#### @test/pkg:X\n"), "{report}");
    assert!(!report.contains("#### @test/pkg:Y\n"), "{report}");
    assert!(has_diff_line(&report, '+', &["x: number"]), "{report}");
    assert!(report.contains("<li>@test/pkg: P, Y</li>"), "{report}");

    let exports = |exports: &str| -> Vec<String> {
        api(&[(ENTRY, &source("string", exports))])
            .exports
            .keys()
            .cloned()
            .collect()
    };
    assert_eq!(
        exports("export type { B as X, B as Y };\n"),
        ["X", "Y", "P"]
    );
    assert_eq!(
        exports("export type { B as Y, B as X };\n"),
        ["Y", "X", "P"]
    );
}

/// `typeof C.m` of an overloaded method is every signature, as `typeof g` of
/// an overloaded function is, so a change to any of them is reported where
/// it's used. ts-doc resolves `typeof C.m` to the node of the last
/// signature's type while parsing (U41), so `merge_member` folds the
/// signatures into that node, as `fold_set` does for a function.
#[test]
fn u14_u41_typeof_an_overloaded_method_has_every_signature() {
    let src = |t: &str| {
        format!(
            "export declare class C {{ static m(a: {t}): void; static m(a: number): void; }}\n\
             export interface I {{ sm: typeof C.m; }}\n\
             export declare const k: typeof C.m;"
        )
    };
    let json = api_value(&[(ENTRY, &src("string"))]);
    for value in [
        &json["exports"]["k"],
        &json["exports"]["I"]["properties"]["sm"]["value"],
    ] {
        assert_eq!(value["type"], "intersection", "{value}");
        assert_eq!(value["types"].as_array().map(Vec::len), Some(2), "{value}");
    }
    let report = diff_dts(&src("string"), &src("boolean"));
    assert!(
        has_diff_line(&report, '-', &["  sm: ", "a: string"])
            && has_diff_line(&report, '+', &["  sm: ", "a: boolean"]),
        "{report}"
    );
}

/// In TypeScript, a member named like one of tsdiff's reserved keys,
/// `static <name>` for a static member (U39) or `[<type>]` for an index
/// signature (U38), is a member of its own. In tsdiff it takes that key's
/// place, so only one of the two is kept. RSP names no member so.
#[test]
#[ignore = "documented divergence: U38, U39 (reserved keys)"]
fn u38_u39_a_member_named_like_a_reserved_key_is_kept_apart() {
    let json = api_value(&[(
        ENTRY,
        "export declare class C { static x: number; 'static x': string; }\n\
         export interface I { [k: string]: unknown; '[string]': 1; }",
    )]);
    for name in ["C", "I"] {
        let properties = &json["exports"][name]["properties"];
        assert_eq!(
            properties.as_object().map(|p| p.len()),
            Some(2),
            "{name}: {properties}"
        );
    }
}

/// An auto-accessor, which ts-doc leaves out, reads as the property it
/// declares, with its modifiers, so a change to one is reported, a static one
/// is compared apart from an instance member of its name (U39), and a
/// protected or private one stays hidden. A member named `accessor` is a
/// member like any other (U45).
#[test]
fn u45_an_auto_accessor_change_is_reported() {
    let src = |t: &str| {
        format!(
            "export declare abstract class C {{\n\
             \x20 accessor a: {t};\n\
             \x20 static accessor s: {t};\n\
             \x20 s: string;\n\
             \x20 abstract accessor b: {t};\n\
             \x20 protected accessor p: {t};\n\
             \x20 private accessor q;\n\
             \x20 accessor: {t};\n\
             }}"
        )
    };
    assert_api_diff!(
        base: &src("'a'"),
        branch: &src("'b'"),
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  a: 'a'
    -  accessor: 'a'
    -  b: 'a'
    -  static s: 'a'
    +  a: 'b'
    +  accessor: 'b'
    +  b: 'b'
    +  static s: 'b'
       s: string
     }
    ```
    -----------------------------------
    "
    );
}

/// A class property initialized by an enum member has the member as its
/// type, which ts-doc reads as `any`, so a change to the initializer is
/// reported (U48).
#[test]
fn u48_a_class_propertys_enum_member_initializer_is_its_type() {
    let src = |x: &str, y: &str| {
        format!(
            "export declare enum E {{ A = 0, B = 1, 'b-c' = 2 }}\n\
             export declare namespace N {{ enum F {{ X = \"x\" }} }}\n\
             export declare class C {{\n\
             \x20 static readonly x = {x};\n\
             \x20 readonly y = {y};\n\
             \x20 static readonly z = N.F.X;\n\
             }}"
        )
    };
    assert_api_diff!(
        base: &src("E.A", "E['b-c']"),
        branch: &src("E.B", "E.A"),
        @"
    ### @test/pkg

    #### @test/pkg:C
    ```diff
     C {
    -  static readonly x: E.A
    -  readonly y: E['b-c']
    +  static readonly x: E.B
    +  readonly y: E.A
       static readonly z: N.F.X
     }
    ```
    -----------------------------------
    "
    );
}

/// A const initialized by an enum member has the member as its type, which
/// ts-doc reads as `any`, so a change to the initializer is reported (U48).
#[test]
fn u48_a_const_initialized_by_an_enum_member_has_its_type() {
    let src = |x: &str| {
        format!(
            "export declare enum E {{ A = 0, B = 1, 'b-c' = 2 }}\n\
             export declare const x = {x};\n\
             export declare const y: typeof x;"
        )
    };
    assert_api_diff!(
        base: &src("E.A"),
        branch: &src("E['b-c']"),
        @"
    ### @test/pkg

    #### @test/pkg:x
    ```diff
     x {
    -  x: E.A
    +  x: E['b-c']
     }
    ```

    #### @test/pkg:y
    ```diff
     y {
    -  y: E.A
    +  y: E['b-c']
     }
    ```
    -----------------------------------
    "
    );
}

/// Type cycles that don't pass through an interface or alias — such as a
/// self-referential function, a merged class/interface overwritten by a
/// function of the same name, a type-predicate function returning `x is F`, or
/// an overloaded self-referential function — break their back-edges to plain
/// identifiers instead of overflowing ts-doc's packager stack (U49).
#[test]
fn u49_self_referential_function_keeps_its_signature() {
    const TEST: &str = "u49_self_referential_function_keeps_its_signature";
    const CHILD: &str = "TSDIFF_U49_CHILD";
    if std::env::var_os(CHILD).is_none() {
        let child = std::process::Command::new(std::env::current_exe().unwrap())
            .args([TEST, "--exact", "--nocapture", "--test-threads=1"])
            .env(CHILD, "1")
            .output()
            .unwrap();
        let stdout = String::from_utf8_lossy(&child.stdout);
        assert!(
            child.status.success() && stdout.contains("1 passed"),
            "{TEST} failed ({}):\n{stdout}\n{}",
            child.status,
            String::from_utf8_lossy(&child.stderr)
        );
        return;
    }

    let report = diff_dts(
        "export declare function Decimal(n: string): Decimal;",
        "export declare function Decimal(n: number): Decimal;",
    );
    assert!(has_diff_line(&report, '-', &["n: string"]), "{report}");
    assert!(has_diff_line(&report, '+', &["n: number"]), "{report}");

    let predicate = diff_dts(
        "export interface TAny { kind: string; }\n\
         export declare function TAny(schema: unknown): schema is TAny;",
        "export interface TAny { kind: string; }\n\
         export declare function TAny(schema: object): schema is TAny;",
    );
    assert!(
        has_diff_line(&predicate, '-', &["schema: unknown"]),
        "{predicate}"
    );
    assert!(
        has_diff_line(&predicate, '+', &["schema: object"]),
        "{predicate}"
    );
    assert!(
        predicate.contains("returnVal: schema is TAny"),
        "{predicate}"
    );
    assert!(!predicate.contains("M_is"), "{predicate}");

    let overloaded = diff_dts(
        "export declare function Decimal(n: string): Decimal;\n\
         export declare function Decimal(n: number): Decimal;",
        "export declare function Decimal(n: string): Decimal;\n\
         export declare function Decimal(n: boolean): Decimal;",
    );
    assert!(
        has_diff_line(&overloaded, '-', &["n: number"]),
        "{overloaded}"
    );
    assert!(
        has_diff_line(&overloaded, '+', &["n: boolean"]),
        "{overloaded}"
    );
    assert!(overloaded.contains("returnVal: Decimal"), "{overloaded}");
}
