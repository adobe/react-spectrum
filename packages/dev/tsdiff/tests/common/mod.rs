//! Harness for API tests.
//!
//! [`api`] writes the sources into a temporary package named [`PACKAGE`] and
//! extracts it as `get-local-api` extracts a package, then the real differ
//! compares the results. Tests need no `node_modules` or build output.
//! [`api_json`] returns the extracted text instead, for tests that write
//! `api.json` files. Each extraction also checks that no name tsdiff declares
//! while parsing reaches the output.
//!
//! Paths are absolute (`/index.d.ts`), rooted at the package directory, and
//! relative imports resolve between the given files. Each package imported
//! by a bare specifier is stubbed without declarations, so its names stay
//! plain identifiers, unless an override maps the specifier to one of the
//! files.
//!
//! [`raw`] packages ts-doc's `MockBundleGraph` instead, which is why this
//! module imports `ts_doc`; in `src/`, only `ts_doc_adapter` does.

#![allow(dead_code, unused_macros)]

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use serde_json::json;
use ts_doc::mock::MockBundleGraph;
use tsdiff::api_json::ApiJson;
use tsdiff::config::DisplayConfig;
use tsdiff::differ::{diff_package_with_config, format_output_with_config};
use tsdiff::graph::GraphOptions;
use tsdiff::link_ids::PackageResolver;
use tsdiff::ts_doc_adapter::extract_api_json;

/// The package name in diff reports.
pub const PACKAGE: &str = "@test/pkg";

/// The entry file for [`diff_dts`] and the assertion macros.
pub const ENTRY: &str = "/index.d.ts";

/// The API of `(path, source)` files, starting from the first, read from the
/// extracted `api.json` by `ApiJson::load`.
///
/// Panics if extraction fails, as on a syntax error, or if nothing is
/// exported. Use [`raw`] to inspect ts-doc's output, or `ApiJson::default()`
/// for a package without exports.
pub fn api(files: &[(&str, &str)]) -> ApiJson {
    api_with(files, &[])
}

/// [`api`], resolving each bare `(specifier, path)` override to one of the
/// files.
pub fn api_with(files: &[(&str, &str)], overrides: &[(&str, &str)]) -> ApiJson {
    let dir = tempfile::TempDir::new().expect("creating a directory for api.json");
    let path = dir.path().join("api.json");
    std::fs::write(&path, api_json(PACKAGE, files, overrides)).expect("writing api.json");
    let api = ApiJson::load(&path).unwrap_or_else(|e| panic!("{e:#}"));
    assert!(
        !api.exports.is_empty(),
        "ts-doc found no exports in {}; use `raw` to see its output",
        files[0].0
    );
    api
}

/// The `api.json` text extracted from `files` and `overrides`, as [`api_with`]
/// takes them, for a package named `name`. Unlike [`api_with`], it doesn't
/// check that ts-doc found any exports.
pub fn api_json(name: &str, files: &[(&str, &str)], overrides: &[(&str, &str)]) -> String {
    let package = tempfile::TempDir::new().expect("creating the package directory");
    let entry = write_package(package.path(), name, files, overrides);
    let (json, warnings) = extract_api_json(
        &entry,
        &GraphOptions::default(),
        &mut PackageResolver::default(),
    )
    .unwrap_or_else(|e| panic!("{e:#}"));
    for warning in &warnings {
        eprintln!("warn: {warning}");
    }
    assert_no_helper_names(&json, files);
    json
}

/// ts-doc's JSON for `files` from its `MockBundleGraph`, without
/// normalization or the export check.
pub fn raw(files: &[(&str, &str)]) -> serde_json::Value {
    let entry = files.first().expect("at least one file").0;
    let output = ts_doc::package(&MockBundleGraph::from_sources(files, entry));
    serde_json::to_value(output).expect("serializing ts-doc output")
}

/// The raw CI report for `base` → `branch`, without summary or propagation
/// collapsing so extraction/rendering tests can assert every node and edge.
pub fn diff(base: &ApiJson, branch: &ApiJson) -> String {
    let raw = DisplayConfig::raw();
    format_output_with_config(
        &[diff_package_with_config(PACKAGE, base, branch, true, &raw)],
        true,
        &raw,
    )
    .trim_matches('\n')
    .to_string()
}

/// [`diff`] for two versions of a single-file package.
pub fn diff_dts(base: &str, branch: &str) -> String {
    let report = diff(&api(&[(ENTRY, base)]), &api(&[(ENTRY, branch)]));
    assert_no_helper_names(&report, &[(ENTRY, base), (ENTRY, branch)]);
    report
}

/// Panics if `output` names something tsdiff declared while parsing: an
/// identifier containing `__tsdiff_` that none of `files` has. [`api_json`]
/// checks every `api.json`, `fullIds` included, and [`diff_dts`] its report;
/// [`diff`] renders only what `api.json` has. The fixture runner checks each
/// case's `api.json` files and report.
pub fn assert_no_helper_names(output: &str, files: &[(&str, &str)]) {
    let declared: BTreeSet<&str> = files
        .iter()
        .flat_map(|(_, source)| helper_like_names(source))
        .collect();
    let leaked: BTreeSet<&str> = helper_like_names(output)
        .filter(|name| !declared.contains(name))
        .collect();
    assert!(
        leaked.is_empty(),
        "tsdiff's own names {leaked:?} leaked into:\n{output}"
    );
}

/// The identifiers in `text` that contain `__tsdiff_`.
fn helper_like_names(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '$'))
        .filter(|word| word.contains("__tsdiff_"))
}

/// Writes `files` into a package named `name` at `root`, with a
/// `node_modules` stub for each package they import, and returns the entry.
fn write_package(
    root: &Path,
    name: &str,
    files: &[(&str, &str)],
    overrides: &[(&str, &str)],
) -> PathBuf {
    let write = |path: &str, contents: &str| {
        let path = root.join(path.trim_start_matches('/'));
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    };
    write("package.json", &json!({ "name": name }).to_string());
    for (path, source) in files {
        write(path, source);
    }
    let mut stubs: BTreeMap<String, serde_json::Value> = imported_packages(files)
        .into_iter()
        .map(|name| (name.clone(), json!({ "name": name })))
        .collect();
    for (specifier, path) in overrides {
        // From `node_modules/<specifier>` back up to the package root.
        let up = "../".repeat(1 + specifier.split('/').count());
        let types = format!("{up}{}", path.trim_start_matches('/'));
        stubs.insert(
            specifier.to_string(),
            json!({ "name": specifier, "types": types }),
        );
    }
    for (name, manifest) in stubs {
        write(
            &format!("node_modules/{name}/package.json"),
            &manifest.to_string(),
        );
    }
    let entry = files.first().expect("at least one file").0;
    root.join(entry.trim_start_matches('/'))
}

/// The packages `files` import by bare specifier, found lexically: each
/// quoted string after `from`, `import` or `require`. A false match only adds
/// an unused stub.
fn imported_packages(files: &[(&str, &str)]) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    for line in files.iter().flat_map(|(_, source)| source.lines()) {
        let mut rest = line;
        while let Some(start) = rest.find(['\'', '"']) {
            let quote = &rest[start..=start];
            let Some(len) = rest[start + 1..].find(quote) else {
                break;
            };
            let keyword = rest[..start].trim_end().trim_end_matches('(').trim_end();
            if ["from", "import", "require"]
                .iter()
                .any(|k| keyword.ends_with(k))
            {
                names.extend(package_name(&rest[start + 1..start + 1 + len]));
            }
            rest = &rest[start + len + 2..];
        }
    }
    names
}

/// The package a bare specifier names: `react` for `react/jsx-runtime`,
/// `@scope/name` for `@scope/name/sub`.
fn package_name(specifier: &str) -> Option<String> {
    if specifier.is_empty() || specifier.starts_with(['.', '/', '#']) || specifier.contains(':') {
        return None;
    }
    let mut segments = specifier.split('/');
    let first = segments.next()?;
    if first.starts_with('@') {
        Some(format!("{first}/{}", segments.next()?))
    } else {
        Some(first.to_string())
    }
}

/// Asserts that two versions of a single-file package have different APIs
/// and, given an inline snapshot, that the [`diff_dts`] report matches it.
///
/// `assert_api_diff!(base: "...", branch: "...", @"")` fails with the actual
/// report; `cargo insta review` writes it into the `@""` literal.
macro_rules! assert_api_diff {
    (base: $base:expr, branch: $branch:expr $(,)?) => {{
        let report = $crate::common::diff_dts($base, $branch);
        assert!(!report.is_empty(), "expected an API diff, got none");
    }};
    (base: $base:expr, branch: $branch:expr, @$snapshot:literal $(,)?) => {{
        let report = $crate::common::diff_dts($base, $branch);
        assert!(!report.is_empty(), "expected an API diff, got none");
        insta::assert_snapshot!(report, @$snapshot);
    }};
}

/// Asserts that two versions of a single-file package have the same API.
macro_rules! assert_no_api_diff {
    (base: $base:expr, branch: $branch:expr $(,)?) => {{
        let report = $crate::common::diff_dts($base, $branch);
        assert!(report.is_empty(), "expected no API diff, got:\n{report}");
    }};
}

/// The `api.json` [`api`] reads for `files`, as JSON, for fields `ApiJson`
/// doesn't model, such as descriptions.
pub fn api_value(files: &[(&str, &str)]) -> serde_json::Value {
    serde_json::from_str(&api_json(PACKAGE, files, &[])).expect("parsing api.json")
}
