//! tsdiff: TypeScript API comparison tool for Yarn workspaces of
//! publish-ready packages.
//!
//! Compares the public TypeScript API surface of packages between two points
//! — published npm tarballs or a Yarn workspace staged with publish-ready
//! packages — and produces a human-readable diff. tsdiff never installs or
//! builds a repo itself; callers provide a Yarn workspace whose packages
//! already contain their publishable `.d.ts` declarations.
//!
//! Repo-agnostic: workspace discovery comes from Yarn / `package.json#workspaces`
//! (see `config.rs`), with an optional `tsdiff.json` at the workspace root for
//! exclusions or peer pins.
//!
//! # Commands
//!
//! - `inspect` — Show the resolved config and discovered packages for a workspace
//! - `get-published-api` — Download published packages from npm, extract `.d.ts` API
//! - `get-local-api` — Extract API from a Yarn workspace of publish-ready packages
//! - `env-report` — Collect environment and package resolution info for CI debugging
//! - `compare` — Diff two API snapshots and show changes
//! - `dump-api` — Print the `api.json` extracted from one `.d.ts` entry

use std::path::PathBuf;
use tsdiff::commands;
use tsdiff::health::{self, HealthChecks};

use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(
    name = "tsdiff",
    about = "TypeScript API comparison tool for JS/TS monorepos",
    version
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Show what the tool resolves for a workspace: config, discovered
    /// packages, and whether their declared `.d.ts` entries exist on disk.
    ///
    /// Read-only and fast — run this first when pointing the tool at a
    /// workspace for the first time.
    #[command(name = "inspect")]
    Inspect {
        /// Root of the Yarn workspace to inspect.
        #[arg(long, default_value = ".")]
        repo_root: PathBuf,

        /// Explicit config file (defaults to `tsdiff.json` at the repo root).
        #[arg(long)]
        config: Option<PathBuf>,

        /// Include `private: true` packages in the listing.
        #[arg(long)]
        include_private: bool,

        /// Output as JSON instead of a table.
        #[arg(long)]
        json: bool,
    },

    /// Download the published packages from npm and extract their type API.
    ///
    /// This installs each public package at the `--tag` dist-tag (`latest` by
    /// default), then extracts api.json files from its `.d.ts` files.
    #[command(name = "get-published-api")]
    GetPublishedApi {
        /// Root of the repo (used to discover package names).
        #[arg(long, default_value = ".")]
        repo_root: PathBuf,

        /// Output directory for the extracted API files.
        #[arg(long, short, default_value = "dist/base-api")]
        output: PathBuf,

        /// Explicit config file (defaults to `tsdiff.json` at the repo root).
        #[arg(long)]
        config: Option<PathBuf>,

        /// Max concurrent npm registry HTTP requests.
        #[arg(long, default_value_t = 20)]
        concurrency: usize,

        /// npm dist-tag to install (e.g. "latest", "nightly").
        #[arg(long, default_value = "latest")]
        tag: String,

        /// Install into this directory and keep it, instead of a temporary
        /// directory. The directory must be new, empty, or a previous install.
        /// A later run reuses the install when it would write the same
        /// package.json (the same packages, tag and pinned peers), and
        /// reinstalls otherwise. A dist-tag that moved to a new publish isn't
        /// detected: delete the directory to pick up new publishes.
        #[arg(long, hide = true)]
        install_dir: Option<PathBuf>,

        /// Report packages that fail to extract and carry on, instead of
        /// aborting. The failures are listed at the end; those packages are
        /// absent from the output, so a diff cannot see changes in them.
        #[arg(long)]
        allow_failures: bool,

        /// Fail if more than this share of the top-level exports, from 0 to
        /// 1, was extracted as a bare `any`, which suggests declarations whose
        /// imports didn't resolve.
        #[arg(long, value_name = "R", default_value_t = health::DEFAULT_MAX_ANY_RATIO, value_parser = health::parse_ratio)]
        max_any_ratio: f64,

        /// Fail if an export of a package's declarations is missing from its
        /// api.json, instead of warning. The api.json files are written
        /// either way.
        #[arg(long)]
        deny_dropped_exports: bool,

        /// Print a per-phase timing breakdown when the command finishes.
        #[arg(long)]
        timing: bool,
    },

    /// Extract the type API from a Yarn workspace of publish-ready packages.
    ///
    /// Expects each package's `package.json` (`types`, `typings`, `exports`,
    /// or `main`) to resolve to built `.d.ts` files on disk, just like an
    /// installed npm package. To extract another git ref, build and stage it
    /// into a publish-ready Yarn workspace first and point `--repo-root` at it.
    #[command(name = "get-local-api")]
    GetLocalApi {
        /// Root of the publish-ready Yarn workspace.
        #[arg(long, default_value = ".")]
        repo_root: PathBuf,

        /// Output directory for the extracted API files.
        #[arg(long, short, default_value = "dist/branch-api")]
        output: PathBuf,

        /// Explicit config file (defaults to `tsdiff.json` at the repo root).
        #[arg(long)]
        config: Option<PathBuf>,

        /// Report packages that fail to extract and carry on, instead of
        /// aborting. The failures are listed at the end; those packages are
        /// absent from the output, so a diff cannot see changes in them.
        #[arg(long)]
        allow_failures: bool,

        /// Fail if more than this share of the top-level exports, from 0 to
        /// 1, was extracted as a bare `any`, which suggests declarations whose
        /// imports didn't resolve.
        #[arg(long, value_name = "R", default_value_t = health::DEFAULT_MAX_ANY_RATIO, value_parser = health::parse_ratio)]
        max_any_ratio: f64,

        /// Fail if an export of a package's declarations is missing from its
        /// api.json, instead of warning. The api.json files are written
        /// either way.
        #[arg(long)]
        deny_dropped_exports: bool,

        /// Print a per-phase timing breakdown when the command finishes.
        #[arg(long)]
        timing: bool,
    },

    /// Collect environment + per-package state so CI and local runs can be
    /// diffed to pinpoint cross-package TS resolution failures.
    ///
    /// Reports tool versions, git state, each package's types-entry presence
    /// and mtimes, and where workspace dep symlinks resolve. Write it as a
    /// CI artifact and compare against a local run when the CI diff
    /// disagrees with local.
    #[command(name = "env-report")]
    EnvReport {
        /// Root of the repo.
        #[arg(long, default_value = ".")]
        repo_root: PathBuf,

        /// Explicit config file (defaults to `tsdiff.json` at the repo root).
        #[arg(long)]
        config: Option<PathBuf>,

        /// Write the report here. If omitted, dumps JSON to stdout.
        #[arg(long, short)]
        output: Option<PathBuf>,
    },

    /// Print the api.json extracted from one `.d.ts` entry.
    ///
    /// Shows what `get-local-api` writes for a package, without its `meta`
    /// member, with the declaration graph's warnings on stderr. For triage
    /// and for authoring test fixtures.
    #[command(name = "dump-api")]
    DumpApi {
        /// The `.d.ts` entry to extract.
        entry: PathBuf,

        /// Directory that warnings name files relative to.
        #[arg(long)]
        repo_root: Option<PathBuf>,
    },

    /// Compare two API snapshots and output a diff.
    ///
    /// By default, compares `dist/base-api` (published) against
    /// `dist/branch-api` (local). The output format looks like TypeScript
    /// interfaces with +/- diff markers.
    #[command(name = "compare")]
    Compare {
        /// Directory containing the base (published) API files.
        #[arg(long, default_value = "dist/base-api")]
        base_api_dir: PathBuf,

        /// Directory containing the branch (local) API files.
        #[arg(long, default_value = "dist/branch-api")]
        branch_api_dir: PathBuf,

        /// Root of the repo (used to locate an optional `tsdiff.json`).
        #[arg(long, default_value = ".")]
        repo_root: PathBuf,

        /// Explicit config file (defaults to `tsdiff.json` at the repo root).
        #[arg(long)]
        config: Option<PathBuf>,

        /// Only compare a specific package (substring match).
        #[arg(long)]
        package: Option<String>,

        /// Only compare a specific interface name.
        // Keep `--interface-filter` as a hidden alias for backwards compatibility.
        #[arg(
            long = "interface",
            alias = "interface-filter",
            value_name = "interface"
        )]
        interface_filter: Option<String>,

        /// Output GitHub-flavored markdown (for CI comments). Prints nothing
        /// when no API changed.
        #[arg(long)]
        ci: bool,

        /// Print extra debug information.
        #[arg(long, short)]
        verbose: bool,

        /// Output as JSON instead of text.
        #[arg(long)]
        json: bool,

        /// Print a per-phase timing breakdown when the command finishes.
        #[arg(long)]
        timing: bool,

        /// Compare trees whose `api.json` files different extractors wrote,
        /// with a warning, instead of failing. Their files can differ where
        /// the API didn't change.
        #[arg(long)]
        allow_extractor_mismatch: bool,
    },
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();

    match cli.command {
        Commands::Inspect {
            repo_root,
            config,
            include_private,
            json,
        } => {
            commands::inspect::execute(commands::inspect::InspectOpts {
                repo_root,
                config,
                include_private,
                json,
            })
            .await?;
        }

        Commands::GetPublishedApi {
            repo_root,
            output,
            config,
            concurrency,
            tag,
            install_dir,
            allow_failures,
            max_any_ratio,
            deny_dropped_exports,
            timing,
        } => {
            commands::get_published::execute(commands::get_published::GetPublishedOpts {
                repo_root,
                output_dir: output,
                config,
                install_dir,
                concurrency,
                tag,
                allow_failures,
                health: HealthChecks {
                    max_any_ratio,
                    deny_dropped_exports,
                },
                timing,
            })
            .await?;
        }

        Commands::GetLocalApi {
            repo_root,
            output,
            config,
            allow_failures,
            max_any_ratio,
            deny_dropped_exports,
            timing,
        } => {
            commands::get_local::execute(commands::get_local::GetLocalOpts {
                repo_root,
                output_dir: output,
                config,
                allow_failures,
                health: HealthChecks {
                    max_any_ratio,
                    deny_dropped_exports,
                },
                timing,
            })
            .await?;
        }

        Commands::EnvReport {
            repo_root,
            config,
            output,
        } => {
            commands::env_report::execute(commands::env_report::EnvReportOpts {
                repo_root,
                config,
                output,
            })
            .await?;
        }

        Commands::DumpApi { entry, repo_root } => {
            commands::dump_api::execute(commands::dump_api::DumpApiOpts { entry, repo_root })?;
        }

        Commands::Compare {
            base_api_dir,
            branch_api_dir,
            repo_root,
            config,
            package,
            interface_filter,
            ci,
            verbose,
            json,
            timing,
            allow_extractor_mismatch,
        } => {
            commands::compare::execute(commands::compare::CompareOpts {
                base_dir: base_api_dir,
                branch_dir: branch_api_dir,
                repo_root,
                config,
                package_filter: package,
                interface_filter,
                is_ci: ci,
                verbose,
                json,
                timing,
                allow_extractor_mismatch,
            })
            .await?;
        }
    }

    Ok(())
}
