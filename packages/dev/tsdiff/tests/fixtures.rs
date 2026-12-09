//! Fixture cases: each `tests/fixtures/<case>.txtar` holds a tiny repo per
//! side. The runner extracts both sides with the code `get-local-api` and
//! `get-published-api` run, compares them, and snapshots the CI report. It
//! fails if a name tsdiff declares while parsing reaches an `api.json` or the
//! report.
//!
//! A case is a txtar file: an optional leading comment, which becomes the
//! snapshot's one-line description, then files, each introduced by a
//! `-- <path> --` line.
//!
//! - Paths start with `base/` or `branch/`, and anything below is allowed,
//!   `dist/` and `node_modules/` included.
//! - An optional `-- case.json --` sets each side's layout:
//!   `{"base": "local" | "published", "branch": ...}`. Both default to
//!   `local`, and at most one side may be `published`.
//!   - `local` is a workspace repo. Without a root `package.json` it gets
//!     `{"private": true, "workspaces": ["packages/*"]}`, and
//!     `node_modules/<name>` links to each workspace package, as yarn's
//!     node-modules linker does.
//!   - `published` is packages as npm installs them: real directories under
//!     `node_modules/`. Like a real run, it extracts the local side's
//!     packages that exist there, with the local side's config.
//! - No `yarn.lock` or `packageManager` field, and no `tsdiff.json` that
//!   picks yarn: discovery would run it.
//!
//! See the README's Testing section for adding a case.
#![cfg(unix)]

mod common;

use std::collections::BTreeSet;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use anyhow::{bail, ensure, Context, Result};
use serde::Deserialize;
use tempfile::TempDir;
use tsdiff::commands::compare::{self, CompareOpts};
use tsdiff::commands::get_local::{self, GetLocalOpts};
use tsdiff::commands::get_published;
use tsdiff::config::{PackageManager, RepoConfig};
use tsdiff::health::HealthChecks;
use tsdiff::workspaces::{discover, discover_names};

/// The mtime of every materialized file, so the build freshness check never
/// sees a source newer than its declarations.
const MTIME: Duration = Duration::from_secs(1_700_000_000);

const DEFAULT_ROOT_MANIFEST: &str = "{\"private\": true, \"workspaces\": [\"packages/*\"]}\n";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Layout {
    #[default]
    Local,
    Published,
}

impl Layout {
    fn label(self) -> &'static str {
        match self {
            Layout::Local => "local",
            Layout::Published => "published",
        }
    }
}

/// `case.json`.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Layouts {
    #[serde(default)]
    base: Layout,
    #[serde(default)]
    branch: Layout,
}

#[derive(Debug, Default)]
struct Side {
    layout: Layout,
    /// Paths are relative to the side's root.
    files: Vec<(PathBuf, String)>,
}

#[derive(Debug)]
struct Case {
    description: String,
    base: Side,
    branch: Side,
}

/// Splits txtar `text` into its comment and files, as Go's
/// `golang.org/x/tools/txtar` does.
fn parse_txtar(text: &str) -> (String, Vec<(String, String)>) {
    let mut comment = String::new();
    let mut files: Vec<(String, String)> = Vec::new();
    for line in text.split_inclusive('\n') {
        if let Some(name) = marker(line) {
            files.push((name.to_string(), String::new()));
        } else if let Some((_, data)) = files.last_mut() {
            data.push_str(line);
        } else {
            comment.push_str(line);
        }
    }
    for (_, data) in &mut files {
        if !data.is_empty() && !data.ends_with('\n') {
            data.push('\n');
        }
    }
    (comment, files)
}

/// The file name in a `-- <name> --` line.
fn marker(line: &str) -> Option<&str> {
    let line = line.strip_suffix('\n').unwrap_or(line);
    let name = line.strip_prefix("-- ")?.strip_suffix(" --")?.trim();
    (!name.is_empty()).then_some(name)
}

/// Parses case `name`, rejecting anything the runner can't materialize as
/// written.
fn load_case(name: &str, text: &str) -> Result<Case> {
    parse_case(text).with_context(|| format!("fixture case `{name}`"))
}

fn parse_case(text: &str) -> Result<Case> {
    let (comment, files) = parse_txtar(text);
    let mut layouts = Layouts::default();
    let mut seen = BTreeSet::new();
    let (mut base, mut branch) = (Vec::new(), Vec::new());
    for (path, data) in files {
        ensure!(seen.insert(path.clone()), "duplicate file `{path}`");
        if path == "case.json" {
            layouts = serde_json::from_str(&data).context("parsing `case.json`")?;
            continue;
        }
        ensure!(
            path.split('/')
                .all(|s| !s.is_empty() && s != "." && s != ".."),
            "`{path}` must be a relative path without empty, `.` or `..` segments"
        );
        let (side, rel) = match path.split_once('/') {
            Some(("base", rel)) => (&mut base, rel),
            Some(("branch", rel)) => (&mut branch, rel),
            _ => bail!("`{path}` must start with `base/` or `branch/`"),
        };
        ensure!(
            rel != "yarn.lock",
            "`{path}`: a `yarn.lock` makes discovery run yarn"
        );
        if rel == "package.json" {
            let manifest: serde_json::Value =
                serde_json::from_str(&data).with_context(|| format!("parsing `{path}`"))?;
            ensure!(
                manifest.get("packageManager").is_none(),
                "`{path}`: a `packageManager` field can make discovery run yarn"
            );
        }
        side.push((PathBuf::from(rel), data));
    }
    ensure!(
        layouts.base == Layout::Local || layouts.branch == Layout::Local,
        "both sides are `published`; one must be `local` to supply the package names"
    );
    Ok(Case {
        description: comment.split_whitespace().collect::<Vec<_>>().join(" "),
        base: Side {
            layout: layouts.base,
            files: base,
        },
        branch: Side {
            layout: layouts.branch,
            files: branch,
        },
    })
}

fn write_file(path: &Path, data: &str) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, data).with_context(|| format!("writing {}", path.display()))?;
    File::options()
        .write(true)
        .open(path)?
        .set_modified(SystemTime::UNIX_EPOCH + MTIME)
        .with_context(|| format!("setting the mtime of {}", path.display()))
}

fn materialize(side: &Side, root: &Path) -> Result<()> {
    for (rel, data) in &side.files {
        write_file(&root.join(rel), data)?;
    }
    let manifest = root.join("package.json");
    if side.layout == Layout::Local && !manifest.exists() {
        write_file(&manifest, DEFAULT_ROOT_MANIFEST)?;
    }
    Ok(())
}

/// Loads a local side's config, which must not make discovery run yarn.
fn local_config(root: &Path) -> Result<RepoConfig> {
    let cfg = RepoConfig::load(root, None)?;
    ensure!(
        cfg.package_manager != PackageManager::Yarn,
        "the local side's package manager is yarn, so discovery would run it"
    );
    Ok(cfg)
}

/// Links `node_modules/<name>` to each workspace package with a relative
/// symlink, as yarn's node-modules linker does.
async fn link_workspaces(cfg: &RepoConfig) -> Result<()> {
    let canonical_root = cfg.repo_root.canonicalize()?;
    for ws in discover(cfg, true).await? {
        let link = cfg.repo_root.join("node_modules").join(&ws.name);
        ensure!(
            fs::symlink_metadata(&link).is_err(),
            "`node_modules/{}` already exists, but workspace package `{}` links there",
            ws.name,
            ws.name
        );
        let rel = ws.location.strip_prefix(&canonical_root)?;
        let up = "../".repeat(1 + ws.name.matches('/').count());
        fs::create_dir_all(link.parent().context("link parent")?)?;
        std::os::unix::fs::symlink(Path::new(&up).join(rel), &link)
            .with_context(|| format!("linking {}", link.display()))?;
    }
    Ok(())
}

/// The packages extracted under `out`, from `<out>/<name>/dist/api.json`.
fn extracted(out: &Path) -> Result<String> {
    let mut names = Vec::new();
    for api_json in api_jsons(out)? {
        let pkg = api_json
            .parent()
            .and_then(Path::parent)
            .context("api.json path")?;
        names.push(pkg.strip_prefix(out)?.to_string_lossy().into_owned());
    }
    names.sort();
    Ok(if names.is_empty() {
        "(none)".to_string()
    } else {
        names.join(", ")
    })
}

/// The `api.json` files extracted into `out`.
fn api_jsons(out: &Path) -> Result<Vec<PathBuf>> {
    let pattern = format!(
        "{}/**/dist/api.json",
        glob::Pattern::escape(&out.to_string_lossy())
    );
    Ok(glob::glob(&pattern)?.collect::<Result<_, _>>()?)
}

/// The `(path, contents)` of the files of `sides`, as the leak check takes
/// them.
fn sources<'a>(sides: &[&'a Side]) -> Vec<(&'a str, &'a str)> {
    sides
        .iter()
        .flat_map(|side| &side.files)
        .map(|(path, data)| (path.to_str().unwrap_or_default(), data.as_str()))
        .collect()
}

/// Materializes, extracts and compares `case`, returning the snapshot text.
async fn run(case: &Case) -> Result<String> {
    let roots = [TempDir::new()?, TempDir::new()?];
    let out = TempDir::new()?;
    let sides = [("base", &case.base), ("branch", &case.branch)];
    for ((_, side), root) in sides.iter().zip(&roots) {
        materialize(side, root.path())?;
    }
    let local_root = match case.base.layout {
        Layout::Local => roots[0].path(),
        Layout::Published => roots[1].path(),
    };
    let local_cfg = local_config(local_root)?;

    let mut extracted_lines = Vec::new();
    for ((label, side), root) in sides.iter().zip(&roots) {
        let out_dir = out.path().join(label);
        match side.layout {
            Layout::Local => {
                link_workspaces(&local_config(root.path())?).await?;
                get_local::execute(GetLocalOpts {
                    repo_root: root.path().to_path_buf(),
                    output_dir: out_dir.clone(),
                    config: None,
                    timing: false,
                    allow_failures: false,
                    health: HealthChecks::default(),
                })
                .await
                .with_context(|| format!("extracting {label}"))?;
            }
            Layout::Published => {
                let nm_dir = root.path().join("node_modules");
                let names: Vec<String> = discover_names(&local_cfg)
                    .await?
                    .into_iter()
                    .filter(|name| nm_dir.join(name).is_dir())
                    .collect();
                // As `get_local::execute` does, so an empty side still compares.
                fs::create_dir_all(&out_dir)?;
                get_published::extract_installed(
                    &local_cfg,
                    &names,
                    &nm_dir,
                    &out_dir,
                    false,
                    HealthChecks::default(),
                )
                .await
                .with_context(|| format!("extracting {label}"))?;
            }
        }
        extracted_lines.push(format!(
            "{label} ({}): {}",
            side.layout.label(),
            extracted(&out_dir)?
        ));
        for api_json in api_jsons(&out_dir)? {
            common::assert_no_helper_names(&fs::read_to_string(api_json)?, &sources(&[side]));
        }
    }

    colored::control::set_override(false);
    let report = compare::report(&CompareOpts {
        base_dir: out.path().join("base"),
        branch_dir: out.path().join("branch"),
        package_filter: None,
        interface_filter: None,
        is_ci: true,
        verbose: false,
        json: false,
        timing: false,
        allow_extractor_mismatch: false,
    })?;
    let snapshot = format!("{}\n\n{report}", extracted_lines.join("\n"));
    common::assert_no_helper_names(&snapshot, &sources(&[&case.base, &case.branch]));

    for dir in roots.iter().chain([&out]) {
        for path in [dir.path().to_path_buf(), dir.path().canonicalize()?] {
            ensure!(
                !snapshot.contains(&*path.to_string_lossy()),
                "the report contains the temp path {}:\n{snapshot}",
                path.display()
            );
        }
    }
    Ok(snapshot)
}

#[test]
fn report() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    insta::glob!("fixtures/*.txtar", |path| {
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .expect("case file name");
        let text = fs::read_to_string(path).expect("reading the case");
        let case = load_case(name, &text).unwrap_or_else(|e| panic!("{e:?}"));
        let snapshot = rt
            .block_on(run(&case))
            .with_context(|| format!("fixture case `{name}`"))
            .unwrap_or_else(|e| panic!("{e:?}"));
        let mut settings = insta::Settings::clone_current();
        settings.set_omit_expression(true);
        if !case.description.is_empty() {
            settings.set_description(case.description);
        }
        settings.bind(|| insta::assert_snapshot!(snapshot));
    });
}

/// The error for a case that must be rejected, which names the case.
fn rejection(text: &str) -> String {
    let err = load_case("bad-case", text).expect_err("the case should be rejected");
    let msg = format!("{err:#}");
    assert!(
        msg.contains("bad-case"),
        "the error doesn't name the case: {msg}"
    );
    msg
}

#[test]
fn rejects_duplicate_paths() {
    let msg = rejection("-- base/a.d.ts --\n-- base/a.d.ts --\n");
    assert!(msg.contains("duplicate file `base/a.d.ts`"), "{msg}");
    let msg = rejection("-- case.json --\n{}\n-- case.json --\n{}\n");
    assert!(msg.contains("duplicate file `case.json`"), "{msg}");
}

#[test]
fn rejects_paths_outside_the_sides() {
    for path in ["a.d.ts", "base", "shared/a.d.ts", "bases/a.d.ts"] {
        let msg = rejection(&format!("-- {path} --\n"));
        assert!(
            msg.contains("must start with `base/` or `branch/`"),
            "{path}: {msg}"
        );
    }
}

#[test]
fn rejects_absolute_and_non_normal_paths() {
    for path in [
        "/base/a.d.ts",
        "base/../a.d.ts",
        "branch/./a.d.ts",
        "./base/a.d.ts",
        "base//a.d.ts",
        "base/",
    ] {
        let msg = rejection(&format!("-- {path} --\n"));
        assert!(
            msg.contains("must be a relative path without empty, `.` or `..` segments"),
            "{path}: {msg}"
        );
    }
}

#[test]
fn rejects_what_makes_discovery_run_yarn() {
    let msg = rejection("-- base/yarn.lock --\n");
    assert!(msg.contains("`base/yarn.lock`"), "{msg}");
    let msg = rejection("-- branch/package.json --\n{\"packageManager\": \"yarn@4.1.0\"}\n");
    assert!(
        msg.contains("`branch/package.json`: a `packageManager` field"),
        "{msg}"
    );
}

#[test]
fn rejects_an_invalid_case_json() {
    let msg = rejection("-- case.json --\n{\"base\": \"local\", \"other\": 1}\n");
    assert!(msg.contains("unknown field `other`"), "{msg}");
    let msg = rejection("-- case.json --\n{\"base\": \"remote\"}\n");
    assert!(msg.contains("unknown variant `remote`"), "{msg}");
    let msg = rejection("-- case.json --\n{\"base\": \"published\", \"branch\": \"published\"}\n");
    assert!(msg.contains("both sides are `published`"), "{msg}");
}
