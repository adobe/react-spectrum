//! `compare` command: reads two directories of `api.json` files and reports
//! every API change as text, CI markdown or JSON.

use std::path::PathBuf;

use anyhow::Result;
use serde::Serialize;

use crate::differ::{diff_apis, discover_pairs, format_output, Declarations, PackageDiff};
use crate::interface_builder::rebuild_api;

#[derive(Debug)]
pub struct CompareOpts {
    /// Directory containing the "base" (published / main) API files.
    pub base_dir: PathBuf,
    /// Directory containing the "branch" (local / PR) API files.
    pub branch_dir: PathBuf,
    /// Only diff this package (optional filter).
    pub package_filter: Option<String>,
    /// Only diff this interface (optional filter).
    pub interface_filter: Option<String>,
    /// Output GitHub-compatible markdown, and nothing when no API changed.
    pub is_ci: bool,
    /// Print extra debug info.
    pub verbose: bool,
    /// Output as JSON instead of text. Overrides `is_ci`.
    pub json: bool,
    /// Print per-phase timing breakdown on completion.
    pub timing: bool,
}

pub async fn execute(opts: CompareOpts) -> Result<()> {
    print!("{}", report(&opts)?);
    Ok(())
}

/// What `compare` prints to stdout: the report, or a line saying there was
/// nothing to compare or nothing changed. With `is_ci`, nothing changed is an
/// empty report, which CI treats as no API changes. `verbose` and `timing`
/// diagnostics go to stderr.
pub fn report(opts: &CompareOpts) -> Result<String> {
    let t_total = std::time::Instant::now();
    if !opts.base_dir.exists() {
        anyhow::bail!(
            "Base API directory not found: {}. \
             Run `get-published-api` or `get-local-api` first.",
            opts.base_dir.display()
        );
    }
    if !opts.branch_dir.exists() {
        anyhow::bail!(
            "Branch API directory not found: {}. \
             Run `get-local-api` first.",
            opts.branch_dir.display()
        );
    }

    let t_discover = std::time::Instant::now();
    let pairs = discover_pairs(&opts.base_dir, &opts.branch_dir)?;
    if pairs.is_empty() && !opts.json {
        return Ok("No API files found to compare.\n".to_string());
    }
    let discover_elapsed = t_discover.elapsed();

    // Diagnostics go to stderr so they never mix with `--json` output.
    if opts.verbose {
        eprintln!("Found {} package pairs to compare", pairs.len());
    }

    // JSON carries plain diff text: no colors and no markdown fence.
    let is_ci = opts.is_ci && !opts.json;
    if opts.json {
        colored::control::set_override(false);
    }

    let mut all_diffs: Vec<PackageDiff> = Vec::new();

    let t_diff = std::time::Instant::now();
    // Filtered-out packages are rebuilt too: referenced declarations are
    // looked up in every package.
    let apis: Vec<_> = pairs
        .iter()
        .map(|pair| (rebuild_api(&pair.base), rebuild_api(&pair.branch)))
        .collect();
    let base_decls = Declarations::new(apis.iter().map(|(base, _)| base));
    let branch_decls = Declarations::new(apis.iter().map(|(_, branch)| branch));
    for (pair, (base, branch)) in pairs.iter().zip(&apis) {
        if let Some(ref filter) = opts.package_filter {
            if !pair.package_name.contains(filter.as_str()) {
                continue;
            }
        }

        if opts.verbose {
            eprintln!("Diffing {}...", pair.package_name);
        }

        let mut pkg_diff = diff_apis(
            &pair.package_name,
            base,
            branch,
            &base_decls,
            &branch_decls,
            is_ci,
        );

        // Apply interface filter
        if let Some(ref iface_filter) = opts.interface_filter {
            pkg_diff.diffs.retain(|d| {
                d.qualified_name
                    .rsplit(':')
                    .next()
                    .map(|n| n == iface_filter.as_str())
                    .unwrap_or(false)
            });
        }

        all_diffs.push(pkg_diff);
    }
    let diff_elapsed = t_diff.elapsed();

    let t_format = std::time::Instant::now();
    let output = if opts.json {
        format!(
            "{}\n",
            serde_json::to_string_pretty(&json_report(&all_diffs))?
        )
    } else {
        let output = format_output(&all_diffs, is_ci);
        if output.is_empty() && !is_ci {
            "No API changes detected.\n".to_string()
        } else {
            output
        }
    };
    let format_elapsed = t_format.elapsed();

    if opts.timing {
        eprintln!(
            "Timing: discover={:.2}s diff={:.2}s format={:.2}s total={:.2}s",
            discover_elapsed.as_secs_f64(),
            diff_elapsed.as_secs_f64(),
            format_elapsed.as_secs_f64(),
            t_total.elapsed().as_secs_f64(),
        );
    }

    Ok(output)
}

/// One changed declaration of one package in `--json` output.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JsonEntry<'a> {
    package: &'a str,
    /// `export`, or `referenced` for a declaration the package uses but
    /// doesn't export.
    kind: &'static str,
    /// `<package>:<ExportName>` for an export, or the declaration's link id.
    name: &'a str,
    changed_by: &'a [String],
    affects: &'a [String],
    diff: &'a str,
}

/// Every changed declaration, package by package. Unlike the text report,
/// a declaration that changed in several packages has an entry in each.
fn json_report(diffs: &[PackageDiff]) -> Vec<JsonEntry<'_>> {
    diffs
        .iter()
        .flat_map(|pkg| {
            pkg.diffs.iter().map(|diff| JsonEntry {
                package: &pkg.package_name,
                kind: if diff.referenced {
                    "referenced"
                } else {
                    "export"
                },
                name: &diff.qualified_name,
                changed_by: &diff.changed_by,
                affects: &diff.affects,
                diff: &diff.diff_text,
            })
        })
        .collect()
}
