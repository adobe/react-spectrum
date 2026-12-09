//! Changes the report must get right. Each test name starts with its id in
//! the tsdiff accuracy review (f01–f27, f37–f39c), or with the ts-doc gap's
//! id (u25–u28) for a gap found later; tests without an id come from the
//! review's code-reading items.
//!
//! `#[ignore]`d tests are known bugs. The reason names the tsdiff work item
//! that fixes the bug and removes the attribute, or, as "ts-doc bump: <gap>",
//! a ts-doc fix that tsdiff's pin doesn't include yet. Run them with
//! `cargo test --test accuracy -- --ignored`.
//!
//! Covered elsewhere: ts-doc's own gaps (f08–f15, f18, f28–f39c, U28) are
//! tripwires in `known_gaps.rs`; the tests here for f37–f39c check tsdiff's
//! workarounds for U25–U27. f20 is the `f20-symmetry` fixture. f15's syntax
//! errors fail extraction, and `export-coverage` reports the enum exports
//! dropped in f18.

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

/// ts-doc reports the change from f21 in `links`, so tsdiff has what it needs.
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

/// ts-doc keeps only the last overload, so only a change to it is visible.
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
    -  a: number
    +  a: boolean
       returnVal: void
     }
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

/// tsc's probes d and e: `export *` and `export default <expression>` turn
/// implicit exports off. So do `export {…}` and `export {…} from`.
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

/// tsc's probe f: an `export default` declaration keeps implicit exports on.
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

/// Every overload is exported, as TypeScript requires (TS2383), and ts-doc
/// keeps the last (U14).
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

/// Deprecating a member keeps it in the API, and the report shows it as
/// marked deprecated (U26, D13).
#[test]
#[ignore = "upstream-workarounds: U26"]
fn f38_deprecating_a_member_is_reported_as_marked() {
    let report = diff_dts(
        "export interface P { a?: string; b?: string; }",
        "export interface P {\n  /** @deprecated Use b. */\n  a?: string;\n  b?: string;\n}",
    );
    assert!(
        has_diff_line(&report, '+', &["a?: string", "deprecated"]),
        "`a` isn't reported as marked deprecated:\n{report}"
    );
    assert!(
        !has_diff_line(&report, '-', &["b?: string"]),
        "`b` didn't change:\n{report}"
    );
}

/// Changes to a deprecated interface's properties are reported (U26).
#[test]
#[ignore = "upstream-workarounds: U26"]
fn f38b_changing_a_deprecated_interface_is_reported() {
    let report = diff_dts(
        "/** @deprecated */\nexport interface P { a?: string; }",
        "/** @deprecated */\nexport interface P { a?: number; }",
    );
    assert!(has_diff_line(&report, '+', &["a?: number"]), "{report}");
}

/// Changes to a deprecated member are reported (U26).
#[test]
#[ignore = "upstream-workarounds: U26"]
fn f38c_changing_a_deprecated_member_is_reported() {
    let report = diff_dts(
        "export interface P {\n  /** @deprecated */\n  a?: string;\n}",
        "export interface P {\n  /** @deprecated */\n  a?: number;\n}",
    );
    assert!(has_diff_line(&report, '+', &["a?: number"]), "{report}");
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

/// Deprecating a const typed by an alias marks only the const (U26, U27).
#[test]
#[ignore = "upstream-workarounds: U26, U27"]
fn f39c_deprecating_a_const_typed_by_an_alias_marks_only_the_const() {
    let options = "export type Options = { a: string };";
    let report = diff_dts(
        &format!("{options}\nexport declare const defaults: Options;"),
        &format!("{options}\n/** @deprecated */\nexport declare const defaults: Options;"),
    );
    assert!(
        has_diff_line(&report, '+', &["defaults", "deprecated"]),
        "{report}"
    );
    assert!(
        report
            .lines()
            .filter(|line| line.starts_with('+') && line.to_lowercase().contains("deprecated"))
            .all(|line| line.contains("defaults")),
        "only `defaults` is deprecated:\n{report}"
    );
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

/// Consts typed by anything but another type's plain name are packaged as
/// ts-doc packages them, and so are those typed by an alias without JSDoc
/// (U27).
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

/// A const typed by `typeof` a class, function or component, as TypeScript
/// declares `export const Old = New`, leaves the target alone, as one typed
/// by an interface's name does (U27): making the const private doesn't change
/// the class, and each keeps its own id, description and access.
#[test]
#[ignore = "upstream-workarounds: U27 (typeof)"]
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
         /**\n * An alias.\n * @private\n */\n\
         export declare const k: typeof K, g: typeof f, C: typeof B;",
    )]);
    for name in ["K", "f", "B"] {
        let export = &json["exports"][name];
        assert_eq!(export["id"], format!("@test/pkg:{name}"), "{name}");
        assert_eq!(export["description"], format!("{name}."), "{name}");
        assert!(export["access"].is_null(), "{name}: {export}");
    }
}

/// A const typed by an interface and exported by `export {…}`, renamed or
/// not, links to it as one exported by its declaration does, so a change to
/// the interface is reported (U27).
#[test]
#[ignore = "upstream-workarounds: U27 (export specifier)"]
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
