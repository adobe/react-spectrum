//! `inspect` command: print what the tool resolved for a repo without
//! extracting anything.
//!
//! This is the bring-up aid for pointing the checker at an unfamiliar repo:
//! it answers "which packages did you find, which declarations would each
//! extract from, and are they built?" in one read-only pass, before
//! committing to a long extraction.

use std::path::{Path, PathBuf};

use anyhow::Result;
use serde::Serialize;

use crate::config::RepoConfig;
use crate::extract::{find_types_entry, TypesEntry};
use crate::ts_doc_adapter::TS_DOC_REV;
use crate::workspaces::discover;

#[derive(Debug)]
pub struct InspectOpts {
    pub repo_root: PathBuf,
    pub config: Option<PathBuf>,
    /// Include `private: true` packages in the listing.
    pub include_private: bool,
    /// Emit JSON instead of the human-readable table.
    pub json: bool,
}

#[derive(Serialize)]
struct InspectReport {
    repo_root: String,
    /// The ts-doc revision tsdiff extracts with.
    ts_doc_rev: &'static str,
    config: RepoConfig,
    packages: Vec<PackageInfo>,
    summary: Summary,
}

#[derive(Serialize)]
struct PackageInfo {
    name: String,
    location: String,
    private: bool,
    types: Types,
}

/// What extraction would find for a package.
#[derive(Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
enum Types {
    /// The declarations entry, relative to the package directory.
    Built { entry: String },
    /// Why the declarations aren't built yet.
    Unbuilt { reason: String },
    /// Why there's nothing to extract.
    Absent { reason: String },
}

#[derive(Serialize)]
struct Summary {
    total: usize,
    with_types_entry: usize,
    built: usize,
}

pub async fn execute(opts: InspectOpts) -> Result<()> {
    let repo_root =
        std::fs::canonicalize(&opts.repo_root).unwrap_or_else(|_| opts.repo_root.clone());
    let cfg = RepoConfig::load(&repo_root, opts.config.as_deref())?;

    let packages: Vec<PackageInfo> = discover(&cfg, opts.include_private)
        .await?
        .into_iter()
        .map(|w| {
            let types = match find_types_entry(&w.location, &cfg.types_from_source).0 {
                TypesEntry::Built(path) => Types::Built {
                    entry: relative_to(&path, &w.location),
                },
                TypesEntry::Unbuilt { reason, .. } => Types::Unbuilt { reason },
                TypesEntry::Absent(reason) => Types::Absent { reason },
            };
            PackageInfo {
                name: w.name,
                location: w
                    .location
                    .strip_prefix(&repo_root)
                    .unwrap_or(w.location.as_path())
                    .display()
                    .to_string(),
                private: w.private,
                types,
            }
        })
        .collect();

    let summary = Summary {
        total: packages.len(),
        with_types_entry: packages
            .iter()
            .filter(|p| !matches!(p.types, Types::Absent { .. }))
            .count(),
        built: packages
            .iter()
            .filter(|p| matches!(p.types, Types::Built { .. }))
            .count(),
    };

    let report = InspectReport {
        repo_root: repo_root.display().to_string(),
        ts_doc_rev: TS_DOC_REV,
        config: cfg,
        packages,
        summary,
    };

    if opts.json {
        println!("{}", serde_json::to_string_pretty(&report)?);
        return Ok(());
    }

    println!("Repo root:       {}", report.repo_root);
    println!("ts-doc rev:      {}", report.ts_doc_rev);
    println!("{}", report.config.describe());
    println!();

    if report.packages.is_empty() {
        println!(
            "No packages found. Set `workspaces` in tsdiff.json at the repo root \
             if this repo's layout isn't declared in package.json."
        );
        return Ok(());
    }

    println!("{:<44} {:<8} TYPES ENTRY", "PACKAGE", "BUILT");
    for p in &report.packages {
        let (built, entry) = match &p.types {
            Types::Built { entry } => ("yes", entry),
            Types::Unbuilt { reason } => ("NO", reason),
            Types::Absent { reason } => ("n/a", reason),
        };
        let name = if p.private {
            format!("{} (private)", p.name)
        } else {
            p.name.clone()
        };
        println!("{name:<44} {built:<8} {entry}");
    }

    println!();
    println!(
        "{} packages, {} with a types entry, {} built.",
        report.summary.total, report.summary.with_types_entry, report.summary.built
    );
    if report.summary.built < report.summary.with_types_entry {
        println!(
            "Run `{}` to build the rest before `get-local-api`.",
            report.config.package_manager.build_hint()
        );
    }

    Ok(())
}

/// `path` relative to the package directory `dir`, which may not be
/// canonical.
fn relative_to(path: &Path, dir: &Path) -> String {
    dir.canonicalize()
        .ok()
        .and_then(|dir| path.strip_prefix(dir).ok())
        .unwrap_or(path)
        .display()
        .to_string()
}
