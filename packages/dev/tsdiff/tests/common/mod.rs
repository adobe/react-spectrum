//! In-memory harness for API tests.
//!
//! Sources go through ts-doc's `MockBundleGraph`, `ts_doc_adapter`, and the
//! real differ, so tests need no `node_modules` or build output. Building the
//! mock graph is why this module imports `ts_doc`; in `src/`, only
//! `ts_doc_adapter` does.
//!
//! Paths are absolute (`/index.d.ts`); relative imports resolve between the
//! given files, and bare specifiers stay unresolved unless overridden.

#![allow(dead_code, unused_macros)]

use ts_doc::mock::MockBundleGraph;
use ts_doc::PackageOutput;
use tsdiff::api_json::ApiJson;
use tsdiff::component_normalizer::normalize_components;
use tsdiff::differ::{diff_package, format_output};
use tsdiff::ts_doc_adapter::package_to_api_json;

/// The package name in diff reports.
pub const PACKAGE: &str = "@test/pkg";

/// The entry file for [`diff_dts`] and the assertion macros.
pub const ENTRY: &str = "/index.d.ts";

/// The API of `(path, source)` files, starting from the first, normalized
/// like `ApiJson::load`.
///
/// Panics if nothing is exported, because ts-doc returns an empty API when a
/// file fails to parse. Use [`raw`] to inspect such output, or
/// `ApiJson::default()` for a package without exports.
pub fn api(files: &[(&str, &str)]) -> ApiJson {
    api_with(files, &[])
}

/// [`api`], resolving each bare `(specifier, path)` override to one of the
/// files.
pub fn api_with(files: &[(&str, &str)], overrides: &[(&str, &str)]) -> ApiJson {
    let mut api = package_to_api_json(&package(files, overrides)).unwrap_or_else(|e| {
        panic!("{e:#}");
    });
    assert!(
        !api.exports.is_empty(),
        "ts-doc found no exports in {}; check the sources for syntax errors",
        files[0].0
    );
    normalize_components(&mut api);
    api
}

/// ts-doc's JSON for `files`, without normalization or the export check.
pub fn raw(files: &[(&str, &str)]) -> serde_json::Value {
    serde_json::to_value(package(files, &[])).expect("serializing ts-doc output")
}

/// The CI report for `base` → `branch`, as posted on PRs, without its
/// surrounding blank lines; empty when the APIs match.
pub fn diff(base: &ApiJson, branch: &ApiJson) -> String {
    format_output(&[diff_package(PACKAGE, base, branch, true)], true)
        .trim_matches('\n')
        .to_string()
}

/// [`diff`] for two versions of a single-file package.
pub fn diff_dts(base: &str, branch: &str) -> String {
    diff(&api(&[(ENTRY, base)]), &api(&[(ENTRY, branch)]))
}

fn package(files: &[(&str, &str)], overrides: &[(&str, &str)]) -> PackageOutput {
    let entry = files.first().expect("at least one file").0;
    let graph = overrides.iter().fold(
        MockBundleGraph::from_sources(files, entry),
        |graph, (specifier, path)| graph.with_override(specifier, path),
    );
    ts_doc::package(&graph)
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
