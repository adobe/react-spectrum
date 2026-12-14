mod common;

use common::{api_json, ENTRY};
use serde_json::json;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tempfile::TempDir;
use tsdiff::differ::{diff_package, discover_pairs, format_output};
use tsdiff::export_coverage::{DropReason, DroppedExport};
use tsdiff::meta::{Meta, SCHEMA};
use tsdiff::ts_doc_adapter::TS_DOC_REV;

/// `@test/button`'s `index.d.ts` on the base.
const BASE_DTS: &str = "export interface ButtonProps { isDisabled?: boolean }";

/// [`BASE_DTS`] with `onPress` added.
const BRANCH_DTS: &str =
    "export interface ButtonProps { isDisabled?: boolean; onPress?: () => void }";

/// The `api.json` of `@test/button`, whose `index.d.ts` is `source`.
fn button_api(source: &str) -> String {
    api_json("@test/button", &[(ENTRY, source)], &[])
}

/// `base/button` and `branch/button` packages named `@test/button`, whose
/// `index.d.ts` is `base_dts` on the base and `branch_dts` on the branch.
/// Returns the directory that holds them, then the base and branch paths.
fn make_fixture_dirs(base_dts: &str, branch_dts: &str) -> (TempDir, PathBuf, PathBuf) {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    let package_json = Some(r#"{"name":"@test/button"}"#);
    write_package(&base, "button", package_json, &button_api(base_dts));
    write_package(&branch, "button", package_json, &button_api(branch_dts));
    (dir, base, branch)
}

#[test]
fn discover_pairs_finds_both_fixture_packages() {
    let (_dir, base, branch) = make_fixture_dirs(BASE_DTS, BRANCH_DTS);
    let pairs = discover_pairs(&base, &branch).unwrap();
    assert_eq!(pairs.len(), 1, "expected exactly one package pair");
    assert_eq!(pairs[0].package_name, "@test/button");
}

#[test]
fn compare_fixtures_detects_added_property() {
    let (_dir, base, branch) = make_fixture_dirs(BASE_DTS, BRANCH_DTS);
    let pairs = discover_pairs(&base, &branch).unwrap();

    let pair = &pairs[0];
    let pkg_diff = diff_package(&pair.package_name, &pair.base, &pair.branch, true);

    assert_eq!(
        pkg_diff.diffs.len(),
        1,
        "expected exactly one changed export"
    );
    let diff = &pkg_diff.diffs[0];
    assert_eq!(diff.qualified_name, "@test/button:ButtonProps");
    assert!(
        diff.diff_text.contains("onPress?:"),
        "expected onPress in diff output"
    );
    assert!(
        diff.diff_text.contains('+'),
        "expected + marker for new property"
    );
}

#[test]
fn compare_fixtures_shows_no_diff_for_unchanged_property() {
    let (_dir, base, branch) = make_fixture_dirs(BASE_DTS, BRANCH_DTS);
    let pairs = discover_pairs(&base, &branch).unwrap();

    let pair = &pairs[0];
    let pkg_diff = diff_package(&pair.package_name, &pair.base, &pair.branch, true);

    assert_eq!(pkg_diff.diffs.len(), 1);
    let diff_text = &pkg_diff.diffs[0].diff_text;
    assert!(
        !diff_text.contains("-isDisabled"),
        "unchanged property should not be marked deleted"
    );
    assert!(
        !diff_text.contains("+isDisabled"),
        "unchanged property should not be marked added"
    );
}

#[test]
fn compare_identical_json_produces_no_diffs() {
    let (_dir, base, branch) = make_fixture_dirs(BASE_DTS, BASE_DTS);
    let pairs = discover_pairs(&base, &branch).unwrap();

    let pair = &pairs[0];
    let pkg_diff = diff_package(&pair.package_name, &pair.base, &pair.branch, true);
    assert!(
        pkg_diff.diffs.is_empty(),
        "identical API should yield no diffs"
    );
}

#[test]
fn format_output_contains_package_name_in_header() {
    let (_dir, base, branch) = make_fixture_dirs(BASE_DTS, BRANCH_DTS);
    let pairs = discover_pairs(&base, &branch).unwrap();

    let pair = &pairs[0];
    let pkg_diff = diff_package(&pair.package_name, &pair.base, &pair.branch, true);
    let output = format_output(&[pkg_diff], true);

    assert!(
        output.contains("### @test/button"),
        "output should contain the package header"
    );
    assert!(
        output.contains("#### @test/button:ButtonProps"),
        "output should contain the export header"
    );
}

/// A directory for one test's `base` and `branch` trees.
fn temp_dir() -> TempDir {
    TempDir::new_in(env!("CARGO_TARGET_TMPDIR")).unwrap()
}

/// Write `<root>/<dir>/dist/api.json`, plus `<root>/<dir>/package.json` unless
/// `package_json` is `None`.
fn write_package(root: &Path, dir: &str, package_json: Option<&str>, api_json: &str) {
    let pkg_dir = root.join(dir);
    fs::create_dir_all(pkg_dir.join("dist")).unwrap();
    if let Some(package_json) = package_json {
        fs::write(pkg_dir.join("package.json"), package_json).unwrap();
    }
    fs::write(pkg_dir.join("dist").join("api.json"), api_json).unwrap();
}

#[test]
fn removed_package_lists_every_export_as_removed() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    write_package(
        &base,
        "button",
        Some(r#"{"name":"@test/button"}"#),
        &button_api(BASE_DTS),
    );
    fs::create_dir_all(&branch).unwrap();

    let diffs: Vec<_> = discover_pairs(&base, &branch)
        .unwrap()
        .iter()
        .map(|pair| diff_package(&pair.package_name, &pair.base, &pair.branch, true))
        .collect();
    insta::assert_snapshot!(format_output(&diffs, true), @"

    ### Summary

    - **Breaking changes (1 package):** `@test/button` (1 breaking)


    ### @test/button

    #### @test/button:ButtonProps (removed)
    ```diff
    -ButtonProps {
    -
    -  isDisabled?: boolean
    -}
    ```
    -----------------------------------
    ");
}

#[test]
fn new_private_package_is_skipped() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    fs::create_dir_all(&base).unwrap();
    write_package(
        &branch,
        "private",
        Some(r#"{"name":"@test/private","private":true}"#),
        &button_api(BASE_DTS),
    );
    write_package(
        &branch,
        "public",
        Some(r#"{"name":"@test/public","private":false}"#),
        &button_api(BASE_DTS),
    );

    let names: Vec<String> = discover_pairs(&base, &branch)
        .unwrap()
        .into_iter()
        .map(|pair| pair.package_name)
        .collect();
    assert_eq!(names, ["@test/public"]);
}

#[test]
fn api_json_without_a_package_name_is_an_error() {
    for (case, package_json) in [
        ("missing", None),
        ("invalid", Some("{")),
        ("nameless", Some(r#"{"private":false}"#)),
        ("non-string name", Some(r#"{"name":1}"#)),
    ] {
        let dir = temp_dir();
        let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
        write_package(
            &base,
            "button",
            Some(r#"{"name":"@test/button"}"#),
            &button_api(BASE_DTS),
        );
        write_package(&branch, "button", package_json, &button_api(BASE_DTS));

        let Err(err) = discover_pairs(&base, &branch) else {
            panic!("{case} package.json: expected an error");
        };
        let manifest = branch.join("button").join("package.json");
        assert!(
            format!("{err:#}").contains(&manifest.display().to_string()),
            "{case} package.json: {err:#}"
        );
    }
}

#[test]
fn two_packages_with_the_same_name_are_an_error() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    for slug in ["a", "b"] {
        write_package(
            &base,
            slug,
            Some(r#"{"name":"@test/button"}"#),
            &button_api(BASE_DTS),
        );
    }
    fs::create_dir_all(&branch).unwrap();

    let Err(err) = discover_pairs(&base, &branch) else {
        panic!("expected an error");
    };
    assert!(format!("{err:#}").contains("@test/button"), "{err:#}");
}

/// The `api.json` of `@test/button`, whose `index.d.ts` is `button`, when it
/// imports `PressEvent` from `@test/shared`, whose `index.d.ts` is `shared`.
fn press_api(button: &str, shared: &str) -> String {
    const SHARED: &str = "/node_modules/@test/shared/index.d.ts";
    let button = format!("import {{ PressEvent }} from '@test/shared';\n{button}");
    api_json(
        "@test/button",
        &[(ENTRY, &button), (SHARED, shared)],
        &[("@test/shared", SHARED)],
    )
}

/// What a `tsdiff compare` run printed.
struct Run {
    success: bool,
    stdout: String,
    stderr: String,
}

/// `tsdiff compare` plus `args`.
fn compare_command(base: &Path, branch: &Path, args: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_tsdiff"));
    command
        .arg("compare")
        .arg("--base-api-dir")
        .arg(base)
        .arg("--branch-api-dir")
        .arg(branch)
        .args(args);
    command
}

/// Run `command`.
fn run(command: &mut Command) -> Run {
    let out = command.output().unwrap();
    Run {
        success: out.status.success(),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    }
}

/// Run `tsdiff compare` plus `args`, asserting that it succeeds.
fn compare_ok(base: &Path, branch: &Path, args: &[&str]) -> Run {
    let run = run(&mut compare_command(base, branch, args));
    assert!(run.success, "{}{}", run.stdout, run.stderr);
    run
}

/// Run `tsdiff compare --json` plus `args`, with colors forced on, and parse
/// its output.
fn compare_json(base: &Path, branch: &Path, args: &[&str]) -> serde_json::Value {
    let run = run(
        compare_command(base, branch, &[&["--json"], args].concat()).env("CLICOLOR_FORCE", "1")
    );
    assert!(run.success, "{}{}", run.stdout, run.stderr);
    serde_json::from_str(&run.stdout).unwrap_or_else(|err| panic!("{err}:\n{}", run.stdout))
}

/// Run `tsdiff compare` plus `args` and return its stdout.
fn compare_text(base: &Path, branch: &Path, args: &[&str]) -> String {
    compare_ok(base, branch, args).stdout
}

/// CI treats a non-empty report as API changes: `api-comment.js` posts it and
/// the weekly workflow commits it.
#[test]
fn ci_output_is_empty_when_nothing_changed() {
    let (_dir, base, branch) = make_fixture_dirs(BASE_DTS, BASE_DTS);

    assert_eq!(compare_text(&base, &branch, &["--ci"]), "");
    assert_eq!(
        compare_text(&base, &branch, &[]),
        "No API changes detected.\n"
    );
}

#[test]
fn json_output_labels_each_kind_with_a_plain_diff() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    let package_json = Some(r#"{"name":"@test/button"}"#);
    // `ButtonProps` uses `PressEvent`, which `@test/button` doesn't export.
    let base_api = press_api(
        "export interface ButtonProps { lastPress?: PressEvent }",
        "export interface PressEvent { pointerType: string }",
    );
    let branch_api = press_api(
        "export interface ButtonProps { lastPress?: PressEvent; isDisabled?: boolean }",
        "export interface PressEvent { pointerType: string; shiftKey: boolean }",
    );
    write_package(&base, "button", package_json, &base_api);
    write_package(&branch, "button", package_json, &branch_api);

    let report = compare_json(&base, &branch, &["--ci", "--verbose"]);
    assert_eq!(
        report,
        json!([
            {
                "package": "@test/button",
                "kind": "export",
                "name": "@test/button:ButtonProps",
                "changedBy": ["@test/shared:PressEvent"],
                "affects": [],
                "diff": " ButtonProps {\n+  isDisabled?: boolean\n   ...\n }",
            },
            {
                "package": "@test/button",
                "kind": "referenced",
                "name": "@test/shared:PressEvent",
                "changedBy": [],
                "affects": ["@test/button:ButtonProps"],
                "diff": " PressEvent {\n   ...\n+  shiftKey: boolean\n }",
            },
        ])
    );
}

#[test]
fn json_output_without_packages_is_an_empty_list() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    fs::create_dir_all(&base).unwrap();
    fs::create_dir_all(&branch).unwrap();

    assert_eq!(compare_json(&base, &branch, &[]), json!([]));
}

/// `api.json` text with `meta` appended, as `get-local-api` writes it.
fn stamped(api_json: &str, meta: &Meta) -> String {
    meta.append_to(api_json)
}

/// The stamp of an older extractor, with this tsdiff's schema.
fn old_ts_doc() -> Meta {
    Meta {
        schema: SCHEMA,
        ts_doc: "0".repeat(40),
        health: None,
        dropped_exports: None,
    }
}

/// `base/button` and `branch/button`, as [`make_fixture_dirs`] writes them,
/// with `base_meta` and `branch_meta` as their stamps.
fn make_stamped_dirs(
    base_meta: Option<&Meta>,
    branch_meta: Option<&Meta>,
) -> (TempDir, PathBuf, PathBuf) {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    let package_json = Some(r#"{"name":"@test/button"}"#);
    let stamp = |api: String, meta: Option<&Meta>| match meta {
        Some(meta) => stamped(&api, meta),
        None => api,
    };
    let base_api = stamp(button_api(BASE_DTS), base_meta);
    let branch_api = stamp(button_api(BRANCH_DTS), branch_meta);
    write_package(&base, "button", package_json, &base_api);
    write_package(&branch, "button", package_json, &branch_api);
    (dir, base, branch)
}

#[test]
fn trees_with_the_same_stamp_compare() {
    let current = Meta::current();
    let (_dir, base, branch) = make_stamped_dirs(Some(&current), Some(&current));

    let run = compare_ok(&base, &branch, &["--ci"]);
    assert!(run.stdout.contains("+  onPress?:"), "{}", run.stdout);
    assert_eq!(run.stderr, "");
}

#[test]
fn trees_from_different_extractors_are_an_error_in_every_mode() {
    let current = Meta::current();
    let newer_schema = Meta {
        schema: SCHEMA + 1,
        ..Meta::current()
    };
    for (base_meta, base_stamp) in [
        (
            old_ts_doc(),
            format!("schema {SCHEMA}, tsDoc {}", "0".repeat(40)),
        ),
        (
            newer_schema,
            format!("schema {}, tsDoc {TS_DOC_REV}", SCHEMA + 1),
        ),
    ] {
        let (_dir, base, branch) = make_stamped_dirs(Some(&base_meta), Some(&current));
        for args in [&[][..], &["--ci"], &["--json"]] {
            let run = run(&mut compare_command(&base, &branch, args));
            assert!(!run.success, "{args:?} compared:\n{}", run.stdout);
            assert_eq!(run.stdout, "", "{args:?}");
            for expected in [
                format!("base:   {base_stamp}\n"),
                format!("branch: schema {SCHEMA}, tsDoc {TS_DOC_REV}\n"),
                "--allow-extractor-mismatch".to_string(),
            ] {
                assert!(run.stderr.contains(&expected), "{args:?}: {}", run.stderr);
            }
        }
    }
}

#[test]
fn allow_extractor_mismatch_compares_with_a_warning() {
    let (_dir, base, branch) = make_stamped_dirs(Some(&old_ts_doc()), Some(&Meta::current()));

    let run = compare_ok(&base, &branch, &["--ci", "--allow-extractor-mismatch"]);
    assert!(run.stdout.contains("+  onPress?:"), "{}", run.stdout);
    assert!(run.stderr.starts_with("warn: "), "{}", run.stderr);
    assert!(
        run.stderr
            .contains(&format!("branch: schema {SCHEMA}, tsDoc {TS_DOC_REV}\n")),
        "{}",
        run.stderr
    );
}

#[test]
fn unstamped_trees_compare_with_a_note() {
    let (_dir, base, branch) = make_stamped_dirs(None, None);

    for args in [&[][..], &["--ci"], &["--json"]] {
        let run = compare_ok(&base, &branch, args);
        assert!(run.stdout.contains("onPress?:"), "{args:?}: {}", run.stdout);
        let notes: Vec<&str> = run.stderr.lines().collect();
        assert_eq!(notes.len(), 1, "{args:?}: {}", run.stderr);
        assert!(notes[0].starts_with("note: "), "{args:?}: {}", run.stderr);
    }
}

#[test]
fn a_stamped_tree_against_an_unstamped_one_is_an_error() {
    let (_dir, base, branch) = make_stamped_dirs(None, Some(&Meta::current()));

    let run = run(&mut compare_command(&base, &branch, &["--ci"]));
    assert!(!run.success, "{}", run.stdout);
    assert!(run.stderr.contains("base:   no stamp\n"), "{}", run.stderr);
}

/// A package on one side only is compared with an empty API, which no file
/// was read for, so it has no stamp to check.
#[test]
fn a_package_on_one_side_only_has_no_stamp_to_check() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    let current = Meta::current();
    let package = |name: &str, source: &str| {
        let api = api_json(name, &[(ENTRY, source)], &[]);
        (format!(r#"{{"name":"{name}"}}"#), stamped(&api, &current))
    };
    for (root, dir, name, source) in [
        (&base, "button", "@test/button", BASE_DTS),
        (
            &base,
            "old",
            "@test/old",
            "export interface Old { a: string }",
        ),
        (&branch, "button", "@test/button", BASE_DTS),
        (
            &branch,
            "new",
            "@test/new",
            "export interface New { a: string }",
        ),
    ] {
        let (package_json, api) = package(name, source);
        write_package(root, dir, Some(&package_json), &api);
    }

    let run = compare_ok(&base, &branch, &["--ci"]);
    assert!(run.stdout.contains("@test/old"), "{}", run.stdout);
    assert!(run.stdout.contains("@test/new"), "{}", run.stdout);
    assert_eq!(run.stderr, "");
}

/// Each side's stamps are named with one example package per stamp.
#[test]
fn a_tree_with_mixed_stamps_is_an_error() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    let current = Meta::current();
    for (name, base_meta) in [("@test/a", Some(&current)), ("@test/b", None)] {
        let api = api_json(name, &[(ENTRY, BASE_DTS)], &[]);
        let package_json = format!(r#"{{"name":"{name}"}}"#);
        let dir = &name["@test/".len()..];
        let base_api = match base_meta {
            Some(meta) => stamped(&api, meta),
            None => api.clone(),
        };
        write_package(&base, dir, Some(&package_json), &base_api);
        write_package(&branch, dir, Some(&package_json), &stamped(&api, &current));
    }

    let run = run(&mut compare_command(&base, &branch, &[]));
    assert!(!run.success, "{}", run.stdout);
    let current = format!("schema {SCHEMA}, tsDoc {TS_DOC_REV}");
    for expected in [
        format!("base:   no stamp (e.g. @test/b); {current} (e.g. @test/a)\n"),
        format!("branch: {current}\n"),
    ] {
        assert!(run.stderr.contains(&expected), "{}", run.stderr);
    }
}

/// `api_json` with `nodes` added to its `section`, `exports` or `links`. For
/// nodes of kinds tsdiff doesn't model, which extraction doesn't produce.
fn with_nodes(api_json: &str, section: &str, nodes: &[(&str, serde_json::Value)]) -> String {
    let mut api: serde_json::Value = serde_json::from_str(api_json).unwrap();
    for (name, node) in nodes {
        api[section][*name] = node.clone();
    }
    serde_json::to_string_pretty(&api).unwrap()
}

/// [`BASE_DTS`] with an export that ts-doc extracts as a bare `any`.
fn with_any_export(source: &str) -> String {
    format!("{source}\nexport declare const Broken: any;")
}

/// Exports of kinds tsdiff doesn't model: an unknown one and one without a
/// `type`.
fn unsupported_exports() -> [(&'static str, serde_json::Value); 2] {
    [
        ("Future", json!({"type": "someFutureNode"})),
        ("Untagged", json!({"name": "Untagged"})),
    ]
}

/// Writes `@test/button` with `base_api` and `branch_api` into new `base` and
/// `branch` trees.
fn make_button_dirs(base_api: &str, branch_api: &str) -> (TempDir, PathBuf, PathBuf) {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    let package_json = Some(r#"{"name":"@test/button"}"#);
    write_package(&base, "button", package_json, base_api);
    write_package(&branch, "button", package_json, branch_api);
    (dir, base, branch)
}

/// CI truncates a long report from the end, so the health section comes
/// first.
#[test]
fn health_regressions_come_first_in_the_report() {
    let branch_api = with_nodes(
        &button_api(&with_any_export(BRANCH_DTS)),
        "exports",
        &unsupported_exports(),
    );
    let (_dir, base, branch) = make_button_dirs(&button_api(BASE_DTS), &branch_api);

    let [ci, text] = [&["--ci"][..], &[]].map(|args| {
        let report = compare_text(&base, &branch, args);
        let (health, api) = report
            .split_once("\n\n### Summary\n")
            .unwrap_or_else(|| panic!("{args:?}: {report}"));
        assert!(api.contains("onPress?:"), "{args:?}: {report}");
        health.to_string()
    });
    assert_eq!(text, ci);
    insta::assert_snapshot!(ci, @"

    ### Extraction health

    tsdiff extracted less of these packages' API on the branch than on the base, so this report may miss changes in them.

    #### @test/button
    - exports extracted as `any`: 0 → 1
    - unsupported nodes without a type tag: 0 → 1
    - unsupported `someFutureNode` nodes: 0 → 1
    -----------------------------------
    ");
}

#[test]
fn health_that_did_not_regress_has_no_section() {
    let unhealthy = with_nodes(
        &button_api(&with_any_export(BASE_DTS)),
        "exports",
        &unsupported_exports(),
    );

    // The branch fixed them.
    let (_dir, base, branch) = make_button_dirs(&unhealthy, &button_api(BASE_DTS));
    for args in [&[][..], &["--ci"]] {
        let report = compare_text(&base, &branch, args);
        assert!(report.contains("-Broken"), "{args:?}: {report}");
        assert!(!report.contains("Extraction health"), "{args:?}: {report}");
    }

    // Both sides have them, and the API didn't change.
    let (_dir, base, branch) = make_button_dirs(&unhealthy, &unhealthy);
    assert_eq!(compare_text(&base, &branch, &["--ci"]), "");
    assert_eq!(
        compare_text(&base, &branch, &[]),
        "No API changes detected.\n"
    );
}

/// A regression can hide changes, so it's reported even when no API changed.
#[test]
fn a_health_regression_without_an_api_change_is_reported() {
    // An unsupported node in a declaration that no export uses.
    let branch_api = with_nodes(
        &button_api(BASE_DTS),
        "links",
        &[("@test/button:Unused", json!({"type": "someFutureNode"}))],
    );
    let (_dir, base, branch) = make_button_dirs(&button_api(BASE_DTS), &branch_api);

    let report = compare_text(&base, &branch, &["--ci"]);
    assert!(report.starts_with("\n### Extraction health\n"), "{report}");
    assert!(
        report.ends_with(
            "- unsupported `someFutureNode` nodes: 0 → 1\n-----------------------------------\n"
        ),
        "{report}"
    );
    assert_eq!(
        compare_text(&base, &branch, &[]),
        format!("{report}\nNo API changes detected.\n")
    );
    // `--json` lists API changes only.
    assert_eq!(compare_json(&base, &branch, &[]), json!([]));
}

#[test]
fn health_regressions_respect_the_package_filter() {
    let branch_api = with_nodes(&button_api(BASE_DTS), "exports", &unsupported_exports());
    let (_dir, base, branch) = make_button_dirs(&button_api(BASE_DTS), &branch_api);

    let report = compare_text(&base, &branch, &["--ci", "--package", "button"]);
    assert!(report.contains("#### @test/button\n"), "{report}");
    assert_eq!(
        compare_text(&base, &branch, &["--ci", "--package", "menu"]),
        ""
    );
}

/// A package on one side only counts as having none of them on the other.
#[test]
fn a_new_package_with_unsupported_nodes_is_a_regression() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    let unhealthy = |name: &str| {
        let api = api_json(name, &[(ENTRY, BASE_DTS)], &[]);
        with_nodes(&api, "exports", &unsupported_exports()[..1])
    };
    write_package(
        &base,
        "old",
        Some(r#"{"name":"@test/old"}"#),
        &unhealthy("@test/old"),
    );
    write_package(
        &branch,
        "new",
        Some(r#"{"name":"@test/new"}"#),
        &unhealthy("@test/new"),
    );

    let report = compare_text(&base, &branch, &["--ci"]);
    let (health, _) = report.split_once("\n\n### Summary\n").unwrap();
    assert!(
        health.ends_with(
            "\n#### @test/new\n- unsupported `someFutureNode` nodes: 0 → 1\n\
             -----------------------------------\n"
        ),
        "{report}"
    );
    assert!(!health.contains("@test/old"), "{report}");
}

/// [`Meta::current`], listing `dropped` as missing from `api.json`.
fn dropping(dropped: &[(&str, DropReason)]) -> Meta {
    let dropped = dropped.iter().map(|&(name, reason)| DroppedExport {
        name: name.to_string(),
        reason,
    });
    Meta {
        dropped_exports: Some(dropped.collect()),
        ..Meta::current()
    }
}

#[test]
fn exports_newly_missing_from_api_json_are_a_health_regression() {
    let base_meta = dropping(&[("A", DropReason::Enum)]);
    let branch_meta = dropping(&[
        ("A", DropReason::Enum),
        ("B", DropReason::Namespace),
        ("C", DropReason::Namespace),
    ]);
    let (_dir, base, branch) = make_button_dirs(
        &stamped(&button_api(BASE_DTS), &base_meta),
        &stamped(&button_api(BASE_DTS), &branch_meta),
    );

    insta::assert_snapshot!(compare_text(&base, &branch, &["--ci"]), @"

    ### Extraction health

    tsdiff extracted less of these packages' API on the branch than on the base, so this report may miss changes in them.

    #### @test/button
    - exports newly missing from api.json: `B`, `C` (namespace)
    -----------------------------------
    ");
}

#[test]
fn exports_missing_on_both_sides_are_not_a_regression() {
    let both = dropping(&[("A", DropReason::Enum)]);
    let (_dir, base, branch) = make_button_dirs(
        &stamped(&button_api(BASE_DTS), &both),
        &stamped(&button_api(BASE_DTS), &both),
    );
    assert_eq!(compare_text(&base, &branch, &["--ci"]), "");

    // The branch fixed one.
    let (_dir, base, branch) = make_button_dirs(
        &stamped(&button_api(BASE_DTS), &both),
        &stamped(&button_api(BASE_DTS), &dropping(&[])),
    );
    assert_eq!(compare_text(&base, &branch, &["--ci"]), "");
}

/// A tree from an extractor that didn't list missing exports can't say which
/// are new.
#[test]
fn missing_exports_are_compared_only_when_both_sides_list_them() {
    let unlisted = Meta {
        dropped_exports: None,
        ..Meta::current()
    };
    let (_dir, base, branch) = make_button_dirs(
        &stamped(&button_api(BASE_DTS), &unlisted),
        &stamped(&button_api(BASE_DTS), &dropping(&[("A", DropReason::Enum)])),
    );
    assert_eq!(compare_text(&base, &branch, &["--ci"]), "");
}

/// A package on one side only has none missing on the other.
#[test]
fn a_new_package_with_missing_exports_is_a_regression() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    fs::create_dir_all(&base).unwrap();
    let api = api_json("@test/new", &[(ENTRY, BASE_DTS)], &[]);
    write_package(
        &branch,
        "new",
        Some(r#"{"name":"@test/new"}"#),
        &stamped(&api, &dropping(&[("E", DropReason::Enum)])),
    );

    let report = compare_text(&base, &branch, &["--ci"]);
    let (health, _) = report.split_once("\n\n### Summary\n").unwrap();
    assert!(
        health.ends_with(
            "\n#### @test/new\n- exports newly missing from api.json: `E` (enum)\n\
             -----------------------------------\n"
        ),
        "{report}"
    );
}

#[test]
fn compare_respects_display_config_from_tsdiff_json() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    fs::create_dir_all(&base).unwrap();
    write_package(
        &branch,
        "new",
        Some(r#"{"name":"@test/new"}"#),
        &button_api(BASE_DTS),
    );

    // Default config summarizes new packages and includes a Summary heading.
    let default_report = compare_text(&base, &branch, &["--ci"]);
    assert!(default_report.contains("### Summary"), "{default_report}");
    assert!(default_report.contains("### New packages"), "{default_report}");
    assert!(!default_report.contains("```diff"), "{default_report}");

    // Custom config disables summary and switches newPackages to full.
    let cfg_path = dir.path().join("tsdiff.json");
    fs::write(
        &cfg_path,
        r#"{"display":{"summary":false,"newPackages":"full"}}"#,
    )
    .unwrap();
    let cfg_str = cfg_path.to_str().unwrap();
    let custom_report = compare_text(&base, &branch, &["--ci", "--config", cfg_str]);
    assert!(!custom_report.contains("### Summary"), "{custom_report}");
    assert!(custom_report.contains("### @test/new"), "{custom_report}");
    assert!(custom_report.contains("```diff"), "{custom_report}");
}
