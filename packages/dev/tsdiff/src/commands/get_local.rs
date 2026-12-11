//! `get-local-api` command: extracts the type API from a Yarn workspace of
//! publish-ready packages (each with its built `.d.ts` declarations on disk).

use std::path::PathBuf;

use anyhow::{Context, Result};

use crate::config::RepoConfig;
use crate::extract::{extract_packages, find_types_entry, ExtractOpts, PackageEntry, TypesEntry};
use crate::health::HealthChecks;
use crate::output_dir::clear_output_dir;
use crate::workspaces::discover;

#[derive(Debug)]
pub struct GetLocalOpts {
    /// Root of the Yarn workspace to extract.
    pub repo_root: PathBuf,
    /// Where to write the extracted API files.
    pub output_dir: PathBuf,
    /// Explicit config file, overriding the `tsdiff.json` probe at the root.
    pub config: Option<PathBuf>,
    /// Print per-phase timing breakdown on completion.
    pub timing: bool,
    /// Report packages that fail to extract and continue, rather than
    /// aborting the run.
    pub allow_failures: bool,
    /// The checks applied to what extraction lost.
    pub health: HealthChecks,
}

pub async fn execute(opts: GetLocalOpts) -> Result<()> {
    let t_total = std::time::Instant::now();
    let cfg = RepoConfig::load(&opts.repo_root, opts.config.as_deref())?;
    println!("{}", cfg.describe());

    let t_discover = std::time::Instant::now();
    let entries: Vec<PackageEntry> = discover(&cfg, false)
        .await?
        .into_iter()
        .map(|w| PackageEntry {
            name: w.name,
            dir: w.location,
            private: w.private,
        })
        .collect();
    let discover_elapsed = t_discover.elapsed();
    println!("Discovered {} public packages", entries.len());

    if entries.is_empty() {
        anyhow::bail!(
            "No workspace packages found under {}. Check the `workspaces` globs \
             (currently [{}]) — set them explicitly in tsdiff.json if this workspace \
             has an unusual layout.",
            opts.repo_root.display(),
            cfg.workspaces.join(", ")
        );
    }

    if !any_types_entry_found(&entries) {
        anyhow::bail!(
            "No built declarations found for any of the {} discovered packages. \
             `get-local-api` expects a Yarn workspace of publish-ready packages with built `.d.ts` files.",
            entries.len()
        );
    }

    clear_output_dir(&opts.output_dir, &[opts.repo_root.as_path()])?;
    std::fs::create_dir_all(&opts.output_dir).context("creating output directory")?;

    let t_extract = std::time::Instant::now();
    extract_packages(
        &entries,
        &ExtractOpts {
            health: opts.health,
            ..ExtractOpts::new(opts.output_dir.clone())
                .with_config(&cfg)
                .allowing_failures(opts.allow_failures)
        },
    )
    .await?;
    let extract_elapsed = t_extract.elapsed();

    println!("\nLocal API extracted to {}", opts.output_dir.display());
    if opts.timing {
        println!(
            "Timing: discover={:.2}s extract={:.2}s total={:.2}s",
            discover_elapsed.as_secs_f64(),
            extract_elapsed.as_secs_f64(),
            t_total.elapsed().as_secs_f64(),
        );
    }
    Ok(())
}

/// True when at least one discovered package has its declarations entry on disk.
fn any_types_entry_found(entries: &[PackageEntry]) -> bool {
    entries
        .iter()
        .any(|entry| matches!(find_types_entry(&entry.dir).0, TypesEntry::Found(_)))
}
