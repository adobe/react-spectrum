//! Changes the report must get right. Each test name starts with its id in
//! the tsdiff accuracy review (f01–f27).
//!
//! `#[ignore]`d tests are known tsdiff bugs; the reason names the work item
//! that fixes the bug and removes the attribute. Run them with
//! `cargo test --test accuracy -- --ignored`.
//!
//! Covered elsewhere: ts-doc's own gaps (f08–f15, f18) are tripwires in
//! `known_gaps.rs`. f20 needs real package directories, so it belongs to
//! `fixture-runner`. Diagnostics for the exports dropped in f15 and f18 belong
//! to `export-coverage`.

#[macro_use]
mod common;

use common::{api, raw, ENTRY, PACKAGE};
use tsdiff::differ::diff_package;

#[test]
#[ignore = "fixed by links-and-deps"]
fn f01_exported_type_alias_change_is_reported() {
    assert_api_diff!(
        base: "export type Mode = 'a' | 'b';",
        branch: "export type Mode = 'a' | 'c';",
    );
}

#[test]
#[ignore = "fixed by links-and-deps"]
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
#[ignore = "fixed by links-and-deps"]
fn f21_non_exported_referenced_interface_change_is_reported() {
    assert_api_diff!(
        base: "interface Options { a: string; }\nexport interface P { opts: Options; }",
        branch: "interface Options { a: number; }\nexport interface P { opts: Options; }",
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
#[ignore = "fixed by links-and-deps"]
fn f22_non_exported_referenced_alias_change_is_reported() {
    assert_api_diff!(
        base: "type Size = 'S' | 'M';\nexport interface P { size: Size; }",
        branch: "type Size = 'S' | 'L';\nexport interface P { size: Size; }",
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
