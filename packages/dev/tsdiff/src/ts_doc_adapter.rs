//! Runs the in-process ts-doc crate over a [`TsdiffGraph`] and serializes its
//! output as `api.json` text.
//!
//! This module and [`crate::graph`] are the only `src/` modules that use
//! `ts_doc`, so a crate bump is reconciled in them.

use std::path::Path;

use anyhow::{Context, Result};

use crate::graph::{GraphOptions, TsdiffGraph};
use crate::link_ids::{self, PackageResolver};

/// The ts-doc git revision pinned in `Cargo.toml`.
pub const TS_DOC_REV: &str = "c43d66804a32068fc9e28ca88c576cdd684ae220";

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
    let json = serialize_output(&graph, resolver)?;
    Ok((json, graph.warnings().to_vec()))
}

/// The `api.json` text for a [`TsdiffGraph`]: ts-doc's output, as
/// [`TsdiffGraph::package`] fixes it up, with the syntax the rewrite carried
/// through ts-doc decoded and real file paths in its ids, stabilized by
/// [`link_ids::stabilize`].
///
/// Every `api.json` tsdiff extracts in-process passes through here, so fixups
/// to ts-doc's output belong here too.
pub fn serialize_output(graph: &TsdiffGraph, resolver: &mut PackageResolver) -> Result<String> {
    let json =
        serde_json::to_string_pretty(&graph.package()).context("serializing ts-doc output")?;
    let json = crate::graph::decode_syntax(json)?;
    link_ids::stabilize(&crate::graph::restore_parse_paths(&json), resolver)
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
