//! `get-published-api` command: downloads the latest published versions of all
//! packages from npm and extracts their type API from `.d.ts` files.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};
use tempfile::TempDir;

use crate::config::RepoConfig;
use crate::extract::{
    extract_packages, resolve_toolchain_root, ExtractOpts, Extractor, PackageEntry,
};
use crate::npm::get_published_packages;
use crate::output_dir::clear_output_dir;
use crate::workspace::{manifest_json, run_npm_install, write_package_json, WORKSPACE_NAME};
use crate::workspaces::discover_names;

#[derive(Debug)]
pub struct GetPublishedOpts {
    /// Root of the repo (to discover which packages exist).
    pub repo_root: PathBuf,
    /// Where to write the extracted API files.
    pub output_dir: PathBuf,
    /// Explicit config file, overriding the `tsdiff.json` probe at the root.
    pub config: Option<PathBuf>,
    /// Repo supplying the parcel3 toolchain (defaults to `repo_root`). Only
    /// [`Extractor::Parcel3`] uses it.
    pub toolchain_root: Option<PathBuf>,
    /// Which extractor to run.
    pub extractor: Extractor,
    /// Install into this directory and keep it, instead of a temporary
    /// directory. A later run reuses the install only when it would write the
    /// same package.json; see `install_plan`.
    pub install_dir: Option<PathBuf>,
    /// Max concurrent npm registry requests.
    pub concurrency: usize,
    /// npm dist-tag to install (e.g. "latest", "nightly").
    pub tag: String,
    /// Print per-phase timing breakdown on completion.
    pub timing: bool,
    /// Report packages that fail to extract and continue, rather than
    /// aborting the run.
    pub allow_failures: bool,
}

/// Read the installed version of a package from `node_modules/<pkg>/package.json`.
///
/// Returns an error with full context if the file is missing or unreadable so
/// the caller can bail instead of silently falling back to "latest" — a silent
/// fallback would let React/ReactDOM type changes between the local and
/// published runs produce spurious diffs that look like our API changed.
fn local_installed_version(repo_root: &Path, package_name: &str) -> Result<String> {
    let pkg_json = repo_root
        .join("node_modules")
        .join(package_name)
        .join("package.json");
    let contents = std::fs::read_to_string(&pkg_json)
        .with_context(|| format!("reading {}", pkg_json.display()))?;
    let parsed: serde_json::Value = serde_json::from_str(&contents)
        .with_context(|| format!("parsing {}", pkg_json.display()))?;
    parsed["version"]
        .as_str()
        .map(|s| s.to_string())
        .ok_or_else(|| anyhow::anyhow!("no \"version\" field in {}", pkg_json.display()))
}

/// Recognise version specifiers that are NOT concrete semver: `workspace:*`,
/// `workspace:^1.2`, `*`, empty string, etc. When a package.json resolves to
/// one of these we can't hand it to `npm install` as-is — npm will bail with
/// ETARGET or (for `*`) accept it but install arbitrary versions. Callers
/// should resolve via the npm `latest` dist-tag instead, with a warning.
fn is_wildcard_version(version: &str) -> bool {
    let trimmed = version.trim();
    trimmed.is_empty() || trimmed == "*" || trimmed == "latest" || trimmed.starts_with("workspace:")
}

/// What to do with an `--install-dir`.
#[derive(Debug, PartialEq, Eq)]
enum InstallPlan {
    /// It holds a finished install of this run's manifest.
    Reuse,
    /// It's absent or empty.
    Install,
    /// It holds a previous tsdiff install of another manifest, or one without
    /// `node_modules`. [`remove_previous_install`] clears it first.
    Reinstall,
}

/// Decides how to use `dir` for an install of `manifest`, the text from
/// [`manifest_json`], without changing anything.
///
/// Reuses an install only when its package.json is `manifest` byte for byte:
/// the same packages, tag and pinned peers. Installs only into a directory
/// that is absent, empty, or a previous tsdiff install, and refuses any other,
/// so a repo's own packages can't stand in for the published ones.
fn install_plan(dir: &Path, manifest: &str) -> Result<InstallPlan> {
    let refuse = |why: &str| {
        anyhow!(
            "refusing to use --install-dir {}: it {why}. Pass an empty or new directory.",
            dir.display()
        )
    };
    let pkg_path = dir.join("package.json");
    let existing = match std::fs::read(&pkg_path) {
        Ok(existing) => existing,
        Err(e) if e.kind() == ErrorKind::NotFound => {
            return match std::fs::read_dir(dir) {
                Err(e) if e.kind() == ErrorKind::NotFound => Ok(InstallPlan::Install),
                Err(e) => Err(e).with_context(|| format!("reading {}", dir.display())),
                Ok(mut entries) => match entries.next() {
                    None => Ok(InstallPlan::Install),
                    Some(_) => Err(refuse("isn't empty and has no package.json")),
                },
            };
        }
        Err(e) => return Err(e).with_context(|| format!("reading {}", pkg_path.display())),
    };
    if existing == manifest.as_bytes() && dir.join("node_modules").is_dir() {
        return Ok(InstallPlan::Reuse);
    }
    let ours = serde_json::from_slice::<serde_json::Value>(&existing)
        .is_ok_and(|pkg| pkg["name"] == WORKSPACE_NAME);
    if ours {
        Ok(InstallPlan::Reinstall)
    } else {
        Err(refuse("has a package.json that tsdiff didn't write"))
    }
}

/// Removes a previous install's `node_modules` and `package-lock.json` from
/// `dir`, so a stale lock can't pin old versions. Nothing else is touched, and
/// a symlinked `node_modules` is unlinked, not followed.
fn remove_previous_install(dir: &Path) -> Result<()> {
    for name in ["node_modules", "package-lock.json"] {
        let path = dir.join(name);
        let removed = match std::fs::symlink_metadata(&path) {
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            Err(e) => Err(e),
            Ok(meta) if meta.is_dir() => std::fs::remove_dir_all(&path),
            Ok(_) => std::fs::remove_file(&path),
        };
        removed.with_context(|| format!("removing {}", path.display()))?;
    }
    Ok(())
}

pub async fn execute(opts: GetPublishedOpts) -> Result<()> {
    let t_total = std::time::Instant::now();
    let cfg = RepoConfig::load(&opts.repo_root, opts.config.as_deref())?;
    println!("{}", cfg.describe());
    let toolchain_root = match opts.extractor {
        Extractor::Parcel3 => Some(resolve_toolchain_root(
            opts.toolchain_root.as_deref(),
            &opts.repo_root,
        )),
        Extractor::TsDoc => None,
    };

    // Clean output directory
    let protected: Vec<&Path> = std::iter::once(opts.repo_root.as_path())
        .chain(toolchain_root.as_deref())
        .chain(opts.toolchain_root.as_deref())
        .chain(opts.install_dir.as_deref())
        .collect();
    clear_output_dir(&opts.output_dir, &protected)?;

    // 1. Discover the repo's publishable workspace package names.
    let t_discover = std::time::Instant::now();
    let names = discover_names(&cfg).await?;
    println!("Discovered {} public packages", names.len());
    if names.is_empty() {
        anyhow::bail!(
            "No workspace packages found under {}. Check the `workspaces` globs \
             (currently [{}]) — set them explicitly in tsdiff.json if this repo \
             has an unusual layout.",
            opts.repo_root.display(),
            cfg.workspaces.join(", ")
        );
    }

    // 2. Query npm to find which of them are published.
    let published = get_published_packages(names, opts.concurrency, &opts.tag).await?;
    if published.is_empty() {
        anyhow::bail!("No published packages found");
    }
    let discover_elapsed = t_discover.elapsed();

    // 2. Install from npm into a temp workspace, or into --install-dir.
    let tmp;
    let install_dir = match &opts.install_dir {
        Some(dir) => dir.as_path(),
        None => {
            tmp = TempDir::new().context("creating temp directory")?;
            tmp.path()
        }
    };
    println!("Working in {}", install_dir.display());

    let tag = &opts.tag;
    let mut deps: Vec<(String, String)> = published
        .iter()
        .map(|p| (p.name.clone(), tag.clone()))
        .collect();

    // Pinned peers (for a React repo: react + @types/react) are needed so the
    // TS checker can resolve JSX.Element, ReactNode, etc. Pin them to the SAME
    // versions the local repo uses, to avoid false diffs from external type
    // definition changes between versions. Failing loudly here beats silently
    // installing "latest" — an external types change between runs would look
    // like our API changed. Configure via `pinnedPeers` in tsdiff.json.
    for peer in &cfg.pinned_peers {
        let peer = peer.as_str();
        if !deps.iter().any(|(n, _)| n == peer) {
            let version = local_installed_version(&opts.repo_root, peer).with_context(|| {
                format!(
                    "could not resolve local version of `{peer}` — \
                     this must be installed in the monorepo's node_modules/ \
                     so the published run uses matching React types"
                )
            })?;
            // If the local version is non-concrete (e.g. `workspace:*` got
            // copied in by mistake), fall through to npm latest. This should
            // never happen for external React types, but we'd rather tell
            // the user what we're doing than silently install a wildcard.
            let resolved = if is_wildcard_version(&version) {
                println!(
                    "  warn: local version of {peer} is `{version}` — resolving via npm `latest` instead"
                );
                "latest".to_string()
            } else {
                version
            };
            println!("  Pinning {peer}@{resolved} (matching local)");
            deps.push((peer.to_string(), resolved));
        }
    }

    let manifest = manifest_json(&deps);
    let plan = match &opts.install_dir {
        Some(dir) => install_plan(dir, &manifest)?,
        None => InstallPlan::Install,
    };
    let nm_dir = install_dir.join("node_modules");
    let t_install = std::time::Instant::now();
    if plan == InstallPlan::Reuse {
        println!("Reusing the install in {}", install_dir.display());
    } else {
        if plan == InstallPlan::Reinstall {
            println!(
                "Replacing the previous install in {}",
                install_dir.display()
            );
            remove_previous_install(install_dir)?;
        }
        std::fs::create_dir_all(install_dir)
            .with_context(|| format!("creating {}", install_dir.display()))?;
        write_package_json(install_dir, &manifest)?;

        println!("Installing {} packages from npm...", deps.len());
        run_npm_install(
            &["install", "--no-audit", "--no-fund", "--ignore-scripts"],
            install_dir,
        )
        .await?;
    }
    let install_elapsed = t_install.elapsed();

    // 3. Extract each installed package's .d.ts.
    let t_extract = std::time::Instant::now();
    let names: Vec<String> = published.iter().map(|p| p.name.clone()).collect();
    extract_installed(
        &cfg,
        &names,
        &nm_dir,
        &opts.output_dir,
        opts.extractor,
        toolchain_root,
        opts.allow_failures,
    )
    .await?;
    let extract_elapsed = t_extract.elapsed();

    println!("\nPublished API extracted to {}", opts.output_dir.display());
    if opts.timing {
        println!(
            "Timing: discover={:.2}s install={:.2}s extract={:.2}s total={:.2}s",
            discover_elapsed.as_secs_f64(),
            install_elapsed.as_secs_f64(),
            extract_elapsed.as_secs_f64(),
            t_total.elapsed().as_secs_f64(),
        );
    }
    Ok(())
}

/// Extracts the packages `names`, installed from npm into `nm_dir`, to
/// `output_dir` with `cfg`'s conventions, as `get-published-api` does after
/// installing. Imports resolve from the install, and freshness isn't checked:
/// published tarballs are immutable. Only [`Extractor::Parcel3`] uses
/// `toolchain_root`, which defaults to the repo root.
pub async fn extract_installed(
    cfg: &RepoConfig,
    names: &[String],
    nm_dir: &Path,
    output_dir: &Path,
    extractor: Extractor,
    toolchain_root: Option<PathBuf>,
    allow_failures: bool,
) -> Result<()> {
    let entries: Vec<PackageEntry> = names
        .iter()
        .map(|name| PackageEntry {
            name: name.clone(),
            dir: nm_dir.join(name),
            private: false,
        })
        .collect();
    extract_packages(
        &entries,
        &ExtractOpts {
            extractor,
            ..ExtractOpts::new(
                toolchain_root.unwrap_or_else(|| cfg.repo_root.clone()),
                output_dir.to_path_buf(),
            )
            .with_config(cfg)
            .allowing_failures(allow_failures)
        },
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(tag: &str) -> String {
        manifest_json(&[
            ("react-aria".to_string(), tag.to_string()),
            ("react".to_string(), "19.1.0".to_string()),
        ])
    }

    /// What a finished install of `manifest` leaves behind.
    fn installed(dir: &Path, manifest: &str) {
        std::fs::write(dir.join("package.json"), manifest).unwrap();
        std::fs::write(dir.join("package-lock.json"), "{}").unwrap();
        std::fs::create_dir_all(dir.join("node_modules/react-aria")).unwrap();
    }

    fn refusal(dir: &Path) -> String {
        let err = install_plan(dir, &manifest("latest")).unwrap_err();
        let msg = format!("{err:#}");
        assert!(msg.contains(&dir.display().to_string()), "{msg}");
        assert!(msg.contains("Pass an empty or new directory"), "{msg}");
        msg
    }

    #[test]
    fn install_dir_with_the_same_manifest_is_reused() {
        let dir = TempDir::new().unwrap();
        installed(dir.path(), &manifest("latest"));
        let plan = install_plan(dir.path(), &manifest("latest")).unwrap();
        assert_eq!(plan, InstallPlan::Reuse);
    }

    #[test]
    fn install_dir_with_another_tag_is_reinstalled() {
        let dir = TempDir::new().unwrap();
        installed(dir.path(), &manifest("latest"));
        let plan = install_plan(dir.path(), &manifest("nightly")).unwrap();
        assert_eq!(plan, InstallPlan::Reinstall);
    }

    #[test]
    fn install_dir_with_the_same_manifest_but_no_node_modules_is_reinstalled() {
        let dir = TempDir::new().unwrap();
        installed(dir.path(), &manifest("latest"));
        std::fs::remove_dir_all(dir.path().join("node_modules")).unwrap();
        let plan = install_plan(dir.path(), &manifest("latest")).unwrap();
        assert_eq!(plan, InstallPlan::Reinstall);
    }

    #[test]
    fn absent_or_empty_install_dir_gets_a_fresh_install() {
        let dir = TempDir::new().unwrap();
        let absent = dir.path().join("new");
        assert_eq!(
            install_plan(&absent, &manifest("latest")).unwrap(),
            InstallPlan::Install
        );
        assert_eq!(
            install_plan(dir.path(), &manifest("latest")).unwrap(),
            InstallPlan::Install
        );
    }

    #[test]
    fn install_dir_with_a_foreign_package_json_is_refused() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("package.json"),
            r#"{"name": "react-spectrum-monorepo", "private": true}"#,
        )
        .unwrap();
        std::fs::create_dir(dir.path().join("node_modules")).unwrap();
        let msg = refusal(dir.path());
        assert!(
            msg.contains("package.json that tsdiff didn't write"),
            "{msg}"
        );
    }

    #[test]
    fn non_empty_install_dir_without_package_json_is_refused() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("notes.txt"), "").unwrap();
        let msg = refusal(dir.path());
        assert!(msg.contains("isn't empty and has no package.json"), "{msg}");
    }

    #[test]
    fn removing_a_previous_install_keeps_everything_but_node_modules_and_the_lock() {
        let dir = TempDir::new().unwrap();
        installed(dir.path(), &manifest("latest"));
        std::fs::write(dir.path().join("notes.txt"), "").unwrap();
        remove_previous_install(dir.path()).unwrap();
        let mut left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        assert_eq!(left, ["notes.txt", "package.json"]);
    }

    #[cfg(unix)]
    #[test]
    fn removing_a_previous_install_unlinks_a_symlinked_node_modules_without_following_it() {
        let dir = TempDir::new().unwrap();
        let elsewhere = dir.path().join("elsewhere");
        std::fs::create_dir_all(elsewhere.join("react-aria")).unwrap();
        let install = dir.path().join("install");
        std::fs::create_dir(&install).unwrap();
        std::os::unix::fs::symlink(&elsewhere, install.join("node_modules")).unwrap();
        remove_previous_install(&install).unwrap();
        assert!(!install.join("node_modules").exists());
        assert!(elsewhere.join("react-aria").is_dir());
    }

    #[test]
    fn wildcard_version_detects_star_and_workspace_forms() {
        assert!(is_wildcard_version("*"));
        assert!(is_wildcard_version("workspace:*"));
        assert!(is_wildcard_version("workspace:^1.2.3"));
        assert!(is_wildcard_version("workspace:~1.0.0"));
        assert!(is_wildcard_version(""));
        assert!(is_wildcard_version("  "));
        assert!(is_wildcard_version("latest"));
    }

    #[test]
    fn wildcard_version_accepts_concrete_semver() {
        assert!(!is_wildcard_version("1.2.3"));
        assert!(!is_wildcard_version("^1.2.3"));
        assert!(!is_wildcard_version("~1.2.3"));
        assert!(!is_wildcard_version("18.0.0-beta.1"));
    }
}
