use serde_json::json;
use std::fs;
use std::path::Path;
use std::process::Command;
use tempfile::TempDir;
use tsdiff::differ::{diff_package, discover_pairs, format_output};

const BASE_API_JSON: &str = r#"{
  "exports": {
    "@test/button:ButtonProps": {
      "type": "interface",
      "name": "ButtonProps",
      "properties": {
        "isDisabled": {
          "type": "property",
          "name": "isDisabled",
          "value": {"type": "boolean"},
          "optional": true
        }
      },
      "typeParameters": [],
      "extends": []
    }
  },
  "links": {}
}"#;

const BRANCH_API_JSON: &str = r#"{
  "exports": {
    "@test/button:ButtonProps": {
      "type": "interface",
      "name": "ButtonProps",
      "properties": {
        "isDisabled": {
          "type": "property",
          "name": "isDisabled",
          "value": {"type": "boolean"},
          "optional": true
        },
        "onPress": {
          "type": "property",
          "name": "onPress",
          "value": {
            "type": "function",
            "parameters": [],
            "return": {"type": "void"}
          },
          "optional": true
        }
      },
      "typeParameters": [],
      "extends": []
    }
  },
  "links": {}
}"#;

/// Build a temporary fixture directory pair:
///   base/<pkg>/package.json + base/<pkg>/dist/api.json
///   branch/<pkg>/package.json + branch/<pkg>/dist/api.json
///
/// Returns the TempDir (kept alive for the test's lifetime) plus the base and
/// branch paths.
fn make_fixture_dirs(
    pkg_name: &str,
    base_json: &str,
    branch_json: &str,
) -> (TempDir, std::path::PathBuf, std::path::PathBuf) {
    let dir = TempDir::new().unwrap();

    let pkg_slug = pkg_name.replace('/', "-").replace('@', "");

    for (subdir, api_json) in [("base", base_json), ("branch", branch_json)] {
        let pkg_dir = dir.path().join(subdir).join(&pkg_slug);
        fs::create_dir_all(pkg_dir.join("dist")).unwrap();
        fs::write(
            pkg_dir.join("package.json"),
            format!(r#"{{"name":"{pkg_name}"}}"#),
        )
        .unwrap();
        fs::write(pkg_dir.join("dist").join("api.json"), api_json).unwrap();
    }

    let base = dir.path().join("base");
    let branch = dir.path().join("branch");
    (dir, base, branch)
}

#[test]
fn discover_pairs_finds_both_fixture_packages() {
    let (_dir, base, branch) = make_fixture_dirs("@test/button", BASE_API_JSON, BRANCH_API_JSON);
    let pairs = discover_pairs(&base, &branch).unwrap();
    assert_eq!(pairs.len(), 1, "expected exactly one package pair");
    assert_eq!(pairs[0].package_name, "@test/button");
}

#[test]
fn compare_fixtures_detects_added_property() {
    let (_dir, base, branch) = make_fixture_dirs("@test/button", BASE_API_JSON, BRANCH_API_JSON);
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
    let (_dir, base, branch) = make_fixture_dirs("@test/button", BASE_API_JSON, BRANCH_API_JSON);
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
    let (_dir, base, branch) = make_fixture_dirs("@test/button", BASE_API_JSON, BASE_API_JSON);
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
    let (_dir, base, branch) = make_fixture_dirs("@test/button", BASE_API_JSON, BRANCH_API_JSON);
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
        BASE_API_JSON,
    );
    fs::create_dir_all(&branch).unwrap();

    let diffs: Vec<_> = discover_pairs(&base, &branch)
        .unwrap()
        .iter()
        .map(|pair| diff_package(&pair.package_name, &pair.base, &pair.branch, true))
        .collect();
    insta::assert_snapshot!(format_output(&diffs, true), @"

    ### @test/button

    #### @test/button:ButtonProps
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
        BASE_API_JSON,
    );
    write_package(
        &branch,
        "public",
        Some(r#"{"name":"@test/public","private":false}"#),
        BASE_API_JSON,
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
            BASE_API_JSON,
        );
        write_package(&branch, "button", package_json, BASE_API_JSON);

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
            BASE_API_JSON,
        );
    }
    fs::create_dir_all(&branch).unwrap();

    let Err(err) = discover_pairs(&base, &branch) else {
        panic!("expected an error");
    };
    assert!(format!("{err:#}").contains("@test/button"), "{err:#}");
}

/// `ButtonProps` uses `PressEvent`, which `@test/button` doesn't export.
const PRESS_BASE_API_JSON: &str = r#"{
  "exports": {
    "ButtonProps": {"type": "interface", "id": "@test/button:ButtonProps", "name": "ButtonProps",
      "extends": [], "typeParameters": [],
      "properties": {
        "lastPress": {"type": "property", "name": "lastPress", "optional": true,
          "value": {"type": "link", "id": "@test/shared:PressEvent"}}
      }}
  },
  "links": {
    "@test/shared:PressEvent": {"type": "interface", "id": "@test/shared:PressEvent", "name": "PressEvent",
      "extends": [], "typeParameters": [],
      "properties": {
        "pointerType": {"type": "property", "name": "pointerType", "value": {"type": "string"}}
      }}
  }
}"#;

/// [`PRESS_BASE_API_JSON`] with a property added to each declaration.
const PRESS_BRANCH_API_JSON: &str = r#"{
  "exports": {
    "ButtonProps": {"type": "interface", "id": "@test/button:ButtonProps", "name": "ButtonProps",
      "extends": [], "typeParameters": [],
      "properties": {
        "lastPress": {"type": "property", "name": "lastPress", "optional": true,
          "value": {"type": "link", "id": "@test/shared:PressEvent"}},
        "isDisabled": {"type": "property", "name": "isDisabled", "optional": true,
          "value": {"type": "boolean"}}
      }}
  },
  "links": {
    "@test/shared:PressEvent": {"type": "interface", "id": "@test/shared:PressEvent", "name": "PressEvent",
      "extends": [], "typeParameters": [],
      "properties": {
        "pointerType": {"type": "property", "name": "pointerType", "value": {"type": "string"}},
        "shiftKey": {"type": "property", "name": "shiftKey", "value": {"type": "boolean"}}
      }}
  }
}"#;

/// Run `tsdiff compare --json` plus `args`, with colors forced on, and parse
/// its output.
fn compare_json(base: &Path, branch: &Path, args: &[&str]) -> serde_json::Value {
    let out = Command::new(env!("CARGO_BIN_EXE_tsdiff"))
        .arg("compare")
        .arg("--base-api-dir")
        .arg(base)
        .arg("--branch-api-dir")
        .arg(branch)
        .arg("--json")
        .args(args)
        .env("CLICOLOR_FORCE", "1")
        .output()
        .unwrap();
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert!(
        out.status.success(),
        "{stdout}{}",
        String::from_utf8_lossy(&out.stderr)
    );
    serde_json::from_str(&stdout).unwrap_or_else(|err| panic!("{err}:\n{stdout}"))
}

#[test]
fn json_output_labels_each_kind_with_a_plain_diff() {
    let dir = temp_dir();
    let (base, branch) = (dir.path().join("base"), dir.path().join("branch"));
    let package_json = Some(r#"{"name":"@test/button"}"#);
    write_package(&base, "button", package_json, PRESS_BASE_API_JSON);
    write_package(&branch, "button", package_json, PRESS_BRANCH_API_JSON);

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
                "diff": " ButtonProps {\n+  isDisabled?: boolean\n   lastPress?: PressEvent\n }",
            },
            {
                "package": "@test/button",
                "kind": "referenced",
                "name": "@test/shared:PressEvent",
                "changedBy": [],
                "affects": ["@test/button:ButtonProps"],
                "diff": " PressEvent {\n   pointerType: string\n+  shiftKey: boolean\n }",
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
