//! Runs the in-process ts-doc crate over a [`TsdiffGraph`] and serializes its
//! output as `api.json` text.
//!
//! This module and [`crate::graph`] are the only `src/` modules that use
//! `ts_doc`, so a crate bump is reconciled in them.

use std::path::Path;

use anyhow::{Context, Result};
use ts_doc::PackageOutput;

use crate::api_json::ApiJson;
use crate::graph::{GraphOptions, TsdiffGraph};
use crate::link_ids::{self, PackageResolver};

/// The ts-doc git revision pinned in `Cargo.toml`.
pub const TS_DOC_REV: &str = "c43d66804a32068fc9e28ca88c576cdd684ae220";

/// Converts a packaged ts-doc graph into an [`ApiJson`].
///
/// The output round-trips through `serde_json::Value`, so this accepts and
/// rejects exactly what reading the same output from an `api.json` file
/// would. Component normalization is not applied here; like
/// [`ApiJson::load`], callers that compare APIs apply it.
pub fn package_to_api_json(output: &PackageOutput) -> Result<ApiJson> {
    let value = serde_json::to_value(output).context("serializing ts-doc output")?;
    serde_json::from_value(value).context("ts-doc output does not match the api.json schema")
}

/// Packages the declarations graph rooted at `dts`, returning its `api.json`
/// text and the graph's warnings.
///
/// Extraction, `dump-api` and the test harness all run this, so tests see
/// exactly what tsdiff writes.
pub fn extract_api_json(
    dts: &Path,
    options: &GraphOptions,
    resolver: &mut PackageResolver,
) -> Result<(String, Vec<String>)> {
    let graph = TsdiffGraph::load(dts, options)?;
    let json = serialize_output(&ts_doc::package(&graph), resolver)?;
    Ok((json, graph.warnings().to_vec()))
}

/// The `api.json` text for a packaged [`TsdiffGraph`]: real file paths in its
/// ids, stabilized by [`link_ids::stabilize`].
///
/// Every `api.json` tsdiff extracts in-process passes through here, so fixups
/// to ts-doc's output belong here too.
pub fn serialize_output(output: &PackageOutput, resolver: &mut PackageResolver) -> Result<String> {
    let json = serde_json::to_string_pretty(output).context("serializing ts-doc output")?;
    link_ids::stabilize(&crate::graph::restore_parse_paths(&json), resolver)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api_json::TypeNode;
    use ts_doc::mock::MockBundleGraph;

    /// The `source` of the `ts-doc` entry in `Cargo.lock`.
    fn locked_ts_doc_source() -> String {
        let lock = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.lock"))
            .expect("reading Cargo.lock");
        lock.split("[[package]]")
            .find(|block| block.contains("\nname = \"ts-doc\"\n"))
            .and_then(|block| {
                block
                    .lines()
                    .find_map(|line| line.strip_prefix("source = "))
            })
            .expect("no ts-doc source in Cargo.lock")
            .trim_matches('"')
            .to_string()
    }

    #[test]
    fn ts_doc_rev_matches_cargo_lock() {
        assert_eq!(
            locked_ts_doc_source(),
            format!(
                "git+https://github.com/parcel-bundler/storybook?rev={TS_DOC_REV}#{TS_DOC_REV}"
            ),
            "update TS_DOC_REV together with the ts-doc rev in Cargo.toml"
        );
    }

    #[test]
    fn converts_mock_graph_to_api_json() {
        let graph = MockBundleGraph::from_sources(
            &[("/i.d.ts", "export interface A { x: string }")],
            "/i.d.ts",
        );
        let api = package_to_api_json(&ts_doc::package(&graph)).unwrap();

        assert_eq!(api.exports.keys().collect::<Vec<_>>(), ["A"]);
        let TypeNode::Interface {
            name, properties, ..
        } = &api.exports["A"]
        else {
            panic!("expected an interface, got {:?}", api.exports["A"]);
        };
        assert_eq!(name.as_deref(), Some("A"));
        let TypeNode::Property { value, .. } = &properties["x"] else {
            panic!("expected a property, got {:?}", properties["x"]);
        };
        assert!(matches!(**value, TypeNode::String { value: None }));
    }
}
