use std::path::PathBuf;

use anyhow::Result;
use serde::Serialize;

use crate::api_json::ApiJson;
use crate::config::{DisplayConfig, RepoConfig};
use crate::differ::{
    diff_apis_with_config, discover_pairs, format_output_with_config, ApiPair, Declarations,
    PackageChangeKind, PackageDiff,
};
use crate::export_coverage;
use crate::health::{self, Health};
use crate::interface_builder::rebuild_api;
use crate::meta::{check_stamps, SideStamps, StampCheck};

#[derive(Debug)]
pub struct CompareOpts {
    pub base_dir: PathBuf,
    pub branch_dir: PathBuf,
    pub repo_root: PathBuf,
    pub config: Option<PathBuf>,
    pub package_filter: Option<String>,
    pub interface_filter: Option<String>,
    pub is_ci: bool,
    pub verbose: bool,
    pub json: bool,
    pub timing: bool,
    pub allow_extractor_mismatch: bool,
}

pub async fn execute(opts: CompareOpts) -> Result<()> {
    print!("{}", report(&opts)?);
    Ok(())
}

fn check_extractors(pairs: &[ApiPair], allow_mismatch: bool) -> Result<()> {
    let base = SideStamps::new(
        pairs
            .iter()
            .filter(|pair| pair.base_read)
            .map(|pair| (pair.package_name.as_str(), pair.base.meta.as_ref())),
    );
    let branch = SideStamps::new(
        pairs
            .iter()
            .filter(|pair| pair.branch_read)
            .map(|pair| (pair.package_name.as_str(), pair.branch.meta.as_ref())),
    );
    match check_stamps(&base, &branch) {
        StampCheck::Match => {}
        StampCheck::Unstamped => eprintln!(
            "note: these API trees predate extractor stamps, so tsdiff can't check that \
             one extractor wrote both. If different extractors wrote them, some reported \
             changes may come from the extractors rather than the API."
        ),
        StampCheck::Mismatch(sides) if allow_mismatch => eprintln!(
            "warn: different extractors wrote these API trees, so some reported changes \
             may come from the extractors rather than the API:\n{sides}"
        ),
        StampCheck::Mismatch(sides) => anyhow::bail!(
            "different extractors wrote the base and branch API trees, and their \
             api.json files can differ where the API didn't change:\n{sides}\n\
             Extract both trees with the same tsdiff, or pass \
             --allow-extractor-mismatch to compare them anyway."
        ),
    }
    Ok(())
}

fn newly_dropped(pair: &ApiPair) -> Option<String> {
    let dropped = |read: bool, api: &ApiJson| {
        if read {
            api.meta.as_ref()?.dropped_exports.clone()
        } else {
            Some(Vec::new())
        }
    };
    let base = dropped(pair.base_read, &pair.base)?;
    let branch = dropped(pair.branch_read, &pair.branch)?;
    export_coverage::regression(&base, &branch)
}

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

    let display: DisplayConfig = RepoConfig::load(&opts.repo_root, opts.config.as_deref())?.display;

    let t_discover = std::time::Instant::now();
    let pairs = discover_pairs(&opts.base_dir, &opts.branch_dir)?;
    check_extractors(&pairs, opts.allow_extractor_mismatch)?;
    if pairs.is_empty() && !opts.json {
        return Ok("No API files found to compare.\n".to_string());
    }
    let discover_elapsed = t_discover.elapsed();

    if opts.verbose {
        eprintln!("Found {} package pairs to compare", pairs.len());
    }

    let is_ci = opts.is_ci && !opts.json;
    if opts.json {
        colored::control::set_override(false);
    }

    let mut all_diffs: Vec<PackageDiff> = Vec::new();
    let mut health_regressions = Vec::new();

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

        if !opts.json {
            let mut lines = health::regressions(&Health::of(&pair.base), &Health::of(&pair.branch));
            lines.extend(newly_dropped(pair));
            if !lines.is_empty() {
                health_regressions.push((pair.package_name.clone(), lines));
            }
        }

        let mut pkg_diff = diff_apis_with_config(
            &pair.package_name,
            base,
            branch,
            &base_decls,
            &branch_decls,
            is_ci,
            &display,
        );
        pkg_diff.change_kind = match (pair.base_read, pair.branch_read) {
            (false, true) => PackageChangeKind::Added,
            (true, false) => PackageChangeKind::Removed,
            _ => PackageChangeKind::Modified,
        };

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
        let mut api = format_output_with_config(&all_diffs, is_ci, &display);
        if api.is_empty() && !is_ci {
            api = "No API changes detected.\n".to_string();
        }
        // First, so that CI's truncation of a long report keeps it.
        let health = health::format_section(&health_regressions);
        if health.is_empty() || api.is_empty() {
            health + &api
        } else {
            format!("{health}\n{api}")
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JsonEntry<'a> {
    package: &'a str,
    kind: &'static str,
    name: &'a str,
    changed_by: &'a [String],
    affects: &'a [String],
    diff: &'a str,
}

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
