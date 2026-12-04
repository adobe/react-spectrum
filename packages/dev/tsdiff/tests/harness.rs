//! Self-tests for the in-memory harness in `tests/common`.

#[macro_use]
mod common;

use common::{api, api_with, diff, diff_dts, raw, ENTRY};
use tsdiff::api_json::TypeNode;

#[test]
fn api_follows_relative_imports_from_the_entry() {
    let api = api(&[
        (
            ENTRY,
            "export * from './button';\nexport interface Theme { dark: boolean }",
        ),
        (
            "/button.d.ts",
            "export interface ButtonProps { label: string }",
        ),
    ]);
    let mut names: Vec<_> = api.exports.keys().collect();
    names.sort();
    assert_eq!(names, ["ButtonProps", "Theme"]);
}

#[test]
fn api_with_resolves_bare_specifiers_to_files() {
    let files = [
        (ENTRY, "export { Base } from 'base-pkg';"),
        (
            "/base-pkg/index.d.ts",
            "export interface Base { inherited: string }",
        ),
    ];
    assert!(matches!(
        api(&files).exports["Base"],
        TypeNode::Identifier { .. }
    ));
    let api = api_with(&files, &[("base-pkg", "/base-pkg/index.d.ts")]);
    assert!(matches!(api.exports["Base"], TypeNode::Interface { .. }));
}

#[test]
fn api_normalizes_components_like_api_json_load() {
    let api = api(&[(
        ENTRY,
        "import { ReactElement } from 'react';\n\
         export interface ButtonProps { label: string }\n\
         export declare function Button(props: ButtonProps): ReactElement;",
    )]);
    assert!(matches!(api.exports["Button"], TypeNode::Component { .. }));
}

#[test]
#[should_panic(expected = "ts-doc found no exports")]
fn api_rejects_sources_without_exports() {
    api(&[(ENTRY, "interface Internal { a: string }")]);
}

#[test]
#[should_panic(expected = "index.d.ts:1:8:")]
fn api_rejects_sources_with_syntax_errors() {
    // ts-doc alone would return an empty API for the missing `}`.
    api(&[(ENTRY, "export interface Typo { a: string;")]);
}

#[test]
fn raw_returns_unnormalized_ts_doc_output() {
    let raw = raw(&[(
        ENTRY,
        "import { ReactElement } from 'react';\n\
         export declare function Button(): ReactElement;",
    )]);
    assert_eq!(raw["exports"]["Button"]["type"], "function");
    assert!(raw["links"].is_object());
}

#[test]
fn raw_accepts_sources_without_exports() {
    let raw = raw(&[(ENTRY, "interface Internal { a: string }")]);
    assert_eq!(raw["exports"], serde_json::json!({}));
}

#[test]
fn diff_is_empty_when_the_api_is_unchanged() {
    let base = api(&[(ENTRY, "export interface A { a: string }")]);
    let branch = api(&[(ENTRY, "export interface A {\n  a: string;\n}")]);
    assert_eq!(diff(&base, &branch), "");
}

#[test]
fn diff_dts_reports_a_change_in_ci_format() {
    let report = diff_dts(
        "export interface A { a: string }",
        "export interface A { a: number }",
    );
    assert!(report.contains("### @test/pkg\n"), "{report}");
    assert!(report.contains("```diff\n"), "{report}");
    assert!(!report.contains('\u{1b}'), "CI output has no ANSI colors");
}

#[test]
fn assert_api_diff_snapshots_the_report() {
    assert_api_diff!(
        base: "export interface A { a: string }",
        branch: "export interface A { a: number }",
        @"
    ### @test/pkg

    #### @test/pkg:A
    ```diff
     A {
    -  a: string
    +  a: number
     }
    ```
    -----------------------------------
    "
    );
}

#[test]
fn assert_api_diff_without_a_snapshot_accepts_any_change() {
    assert_api_diff!(
        base: "export interface A { a: string }",
        branch: "export interface A { a: number }",
    );
}

#[test]
#[should_panic(expected = "expected an API diff, got none")]
fn assert_api_diff_fails_when_nothing_changed() {
    assert_api_diff!(
        base: "export interface A { a: string }",
        branch: "export interface A { a: string }",
        @""
    );
}

#[test]
#[should_panic(expected = "expected no API diff")]
fn assert_no_api_diff_fails_on_a_change() {
    assert_no_api_diff!(
        base: "export interface A { a: string }",
        branch: "export interface A { a: number }",
    );
}
