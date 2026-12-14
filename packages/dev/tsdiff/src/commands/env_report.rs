use std::collections::HashSet;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::Serialize;

use crate::config::RepoConfig;
use crate::extract::{find_types_entry, TypesEntry};
use crate::workspace::run_capture;
use crate::workspaces::{discover, Workspace};

#[derive(Debug)]
pub struct EnvReportOpts {
    pub repo_root: PathBuf,
    pub config: Option<PathBuf>,
    pub output: Option<PathBuf>,
}

#[derive(Serialize)]
struct EnvReport {
    generated_at: String,
    tools: ToolVersions,
    git: GitInfo,
    packages: Vec<PackageState>,
    summary: Summary,
}

#[derive(Serialize, Default)]
struct ToolVersions {
    node: Option<String>,
    npm: Option<String>,
    yarn: Option<String>,
    rustc: Option<String>,
    os: Option<String>,
}

#[derive(Serialize, Default)]
struct GitInfo {
    head_sha: Option<String>,
    branch: Option<String>,
    working_tree_changes: usize,
    working_tree_sample: Vec<String>,
}

#[derive(Serialize)]
struct PackageState {
    name: String,
    dir: String,
    private: bool,
    has_types_entry: bool,
    types_entry: Option<String>,
    types_entry_problem: Option<String>,
    types_entry_exists: bool,
    types_entry_mtime: Option<u64>,
    workspace_dep_resolution: Vec<WorkspaceDepResolution>,
}

#[derive(Serialize)]
struct WorkspaceDepResolution {
    dep_name: String,
    lookup_path: String,
    resolved_to: Option<String>,
    is_workspace_symlink: bool,
    resolved_types_exist: Option<bool>,
}

#[derive(Serialize)]
struct Summary {
    total_packages: usize,
    public_packages: usize,
    packages_with_types_entry: usize,
    packages_with_types_on_disk: usize,
    packages_missing_declared_types: usize,
    unresolved_workspace_deps: usize,
}

pub async fn execute(opts: EnvReportOpts) -> Result<()> {
    let repo_root = std::fs::canonicalize(&opts.repo_root)
        .context(format!("resolving repo root: {}", opts.repo_root.display()))?;
    let cfg = RepoConfig::load(&repo_root, opts.config.as_deref())?;

    println!("Collecting environment report from {}", repo_root.display());
    println!("{}", cfg.describe());

    let workspaces = discover(&cfg, true).await?;
    let workspace_names: HashSet<String> = workspaces.iter().map(|w| w.name.clone()).collect();

    let tools = collect_tool_versions(&repo_root).await;
    let git = collect_git_info(&repo_root).await;
    let packages = collect_package_states(&repo_root, &workspaces, &workspace_names)?;
    let summary = summarize(&packages);

    let report = EnvReport {
        generated_at: chrono_like_now(),
        tools,
        git,
        packages,
        summary,
    };

    let json = serde_json::to_string_pretty(&report)?;
    println!("\n===== env-report =====");
    println!("{}", short_summary(&report));
    println!("======================\n");

    if let Some(output_path) = opts.output {
        if let Some(parent) = output_path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .context(format!("creating {}", parent.display()))?;
            }
        }
        std::fs::write(&output_path, &json)
            .context(format!("writing {}", output_path.display()))?;
        println!("env-report written to {}", output_path.display());
    } else {
        println!("{}", json);
    }

    Ok(())
}

fn short_summary(r: &EnvReport) -> String {
    let t = &r.tools;
    let g = &r.git;
    let s = &r.summary;
    format!(
        "node={}  yarn={}  rustc={}\n\
         git HEAD={}  branch={}  dirty files={}\n\
         packages: {} total, {} public, {} with types entry, {} with types on disk, \
         {} missing declared types, {} unresolved workspace deps",
        t.node.as_deref().unwrap_or("?"),
        t.yarn.as_deref().unwrap_or("?"),
        t.rustc.as_deref().unwrap_or("?"),
        g.head_sha.as_deref().unwrap_or("?"),
        g.branch.as_deref().unwrap_or("?"),
        g.working_tree_changes,
        s.total_packages,
        s.public_packages,
        s.packages_with_types_entry,
        s.packages_with_types_on_disk,
        s.packages_missing_declared_types,
        s.unresolved_workspace_deps,
    )
}

async fn collect_tool_versions(repo_root: &Path) -> ToolVersions {
    ToolVersions {
        node: first_line(run_capture("node", &["--version"], repo_root).await.ok()),
        npm: first_line(run_capture("npm", &["--version"], repo_root).await.ok()),
        yarn: first_line(run_capture("yarn", &["--version"], repo_root).await.ok()),
        rustc: first_line(run_capture("rustc", &["--version"], repo_root).await.ok()),
        os: Some(format!(
            "{} {}",
            std::env::consts::OS,
            std::env::consts::ARCH
        )),
    }
}

fn first_line(s: Option<String>) -> Option<String> {
    s.and_then(|t| t.lines().next().map(|l| l.trim().to_string()))
        .filter(|s| !s.is_empty())
}

async fn collect_git_info(repo_root: &Path) -> GitInfo {
    let mut g = GitInfo {
        head_sha: first_line(
            run_capture("git", &["rev-parse", "HEAD"], repo_root)
                .await
                .ok(),
        ),
        branch: first_line(
            run_capture("git", &["rev-parse", "--abbrev-ref", "HEAD"], repo_root)
                .await
                .ok(),
        ),
        ..Default::default()
    };
    if let Ok(porcelain) = run_capture("git", &["status", "--porcelain"], repo_root).await {
        let lines: Vec<&str> = porcelain.lines().collect();
        g.working_tree_changes = lines.len();
        g.working_tree_sample = lines.iter().take(20).map(|l| l.to_string()).collect();
    }
    g
}

fn collect_package_states(
    repo_root: &Path,
    workspaces: &[Workspace],
    workspace_names: &HashSet<String>,
) -> Result<Vec<PackageState>> {
    let mut states = Vec::new();
    for ws in workspaces {
        if let Ok(state) = inspect_package(repo_root, &ws.location, workspace_names) {
            states.push(state);
        }
    }
    Ok(states)
}

fn inspect_package(
    repo_root: &Path,
    pkg_dir: &Path,
    workspace_names: &HashSet<String>,
) -> Result<PackageState> {
    let pkg_json_path = pkg_dir.join("package.json");
    let contents = std::fs::read_to_string(&pkg_json_path)
        .context(format!("reading {}", pkg_json_path.display()))?;
    let pkg: serde_json::Value = serde_json::from_str(&contents)?;
    let name = pkg
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("<unnamed>")
        .to_string();
    let private = pkg
        .get("private")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let (has_types_entry, entry) = types_entry(pkg_dir);
    let (types_entry, types_entry_mtime, types_entry_problem) = match entry {
        Ok(path) => {
            let mtime = std::fs::metadata(&path).ok().map(|m| mtime_secs(&m));
            let dir = pkg_dir
                .canonicalize()
                .unwrap_or_else(|_| pkg_dir.to_path_buf());
            let rel = path.strip_prefix(&dir).unwrap_or(&path);
            (Some(rel.to_string_lossy().into_owned()), mtime, None)
        }
        Err(reason) => (None, None, Some(reason)),
    };

    let workspace_dep_resolution =
        inspect_workspace_deps(&pkg, pkg_dir, repo_root, workspace_names);

    let rel_dir = pkg_dir
        .strip_prefix(repo_root)
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| pkg_dir.display().to_string());

    Ok(PackageState {
        name,
        dir: rel_dir,
        private,
        has_types_entry,
        types_entry_exists: types_entry.is_some(),
        types_entry,
        types_entry_problem,
        types_entry_mtime,
        workspace_dep_resolution,
    })
}

fn types_entry(dir: &Path) -> (bool, Result<PathBuf, String>) {
    match find_types_entry(dir).0 {
        TypesEntry::Found(path) => (true, Ok(path)),
        TypesEntry::Missing(reason) => (true, Err(reason)),
        TypesEntry::Absent(reason) => (false, Err(reason)),
    }
}

fn mtime_secs(m: &std::fs::Metadata) -> u64 {
    m.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn inspect_workspace_deps(
    pkg: &serde_json::Value,
    pkg_dir: &Path,
    repo_root: &Path,
    workspace_names: &HashSet<String>,
) -> Vec<WorkspaceDepResolution> {
    let mut out = Vec::new();
    let canonical_root =
        std::fs::canonicalize(repo_root).unwrap_or_else(|_| repo_root.to_path_buf());
    for field in ["dependencies", "peerDependencies"] {
        let Some(deps) = pkg.get(field).and_then(|v| v.as_object()) else {
            continue;
        };
        for (dep_name, _version) in deps {
            if !workspace_names.contains(dep_name) {
                continue;
            }
            // Walk upward because Yarn workspaces hoist dependencies to the root node_modules.
            let (lookup_path, resolved) = resolve_node_style(pkg_dir, dep_name);
            let is_workspace_symlink = resolved
                .as_ref()
                .map(|p| {
                    p.starts_with(&canonical_root)
                        && !p.components().any(|c| c.as_os_str() == "node_modules")
                })
                .unwrap_or(false);
            let resolved_types_exist = resolved.as_ref().and_then(|r| {
                let (has_types_entry, entry) = types_entry(r);
                has_types_entry.then_some(entry.is_ok())
            });
            out.push(WorkspaceDepResolution {
                dep_name: dep_name.clone(),
                lookup_path,
                resolved_to: resolved.map(|p| p.display().to_string()),
                is_workspace_symlink,
                resolved_types_exist,
            });
        }
    }
    out
}

fn resolve_node_style(start_dir: &Path, dep_name: &str) -> (String, Option<std::path::PathBuf>) {
    let first = start_dir.join("node_modules").join(dep_name);
    let mut cur = start_dir;
    loop {
        let candidate = cur.join("node_modules").join(dep_name);
        if candidate.join("package.json").exists() {
            if let Ok(real) = std::fs::canonicalize(&candidate) {
                return (first.display().to_string(), Some(real));
            }
        }
        match cur.parent() {
            Some(p) => cur = p,
            None => return (first.display().to_string(), None),
        }
    }
}

fn summarize(packages: &[PackageState]) -> Summary {
    let total_packages = packages.len();
    let public_packages = packages.iter().filter(|p| !p.private).count();
    let packages_with_types_entry = packages.iter().filter(|p| p.has_types_entry).count();
    let packages_with_types_on_disk = packages.iter().filter(|p| p.types_entry_exists).count();
    let packages_missing_declared_types = packages
        .iter()
        .filter(|p| p.name != "<unnamed>" && p.has_types_entry && !p.types_entry_exists)
        .count();
    let unresolved_workspace_deps = packages
        .iter()
        .flat_map(|p| p.workspace_dep_resolution.iter())
        .filter(|d| d.resolved_to.is_none())
        .count();
    Summary {
        total_packages,
        public_packages,
        packages_with_types_entry,
        packages_with_types_on_disk,
        packages_missing_declared_types,
        unresolved_workspace_deps,
    }
}

fn chrono_like_now() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("unix:{secs}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::TempDir::new().unwrap();
        for (path, contents) in files {
            let path = dir.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, contents).unwrap();
        }
        dir
    }

    #[test]
    fn the_types_entry_is_the_file_extraction_reads() {
        // Conditions apply in key order, so `import` wins over the later `types`.
        let dir = tree(&[
            (
                "package.json",
                r#"{"name": "x", "exports": {".": {"import": {"types": "./a.d.ts"}, "types": "./b.d.ts"}}}"#,
            ),
            ("a.d.ts", ""),
            ("b.d.ts", ""),
        ]);
        let (TypesEntry::Found(read), _) = find_types_entry(dir.path()) else {
            panic!("extraction found no types entry");
        };
        assert_eq!(read, dir.path().canonicalize().unwrap().join("a.d.ts"));

        let state = inspect_package(dir.path(), dir.path(), &HashSet::new()).unwrap();
        assert!(state.has_types_entry);
        assert_eq!(state.types_entry.as_deref(), Some("a.d.ts"));
        assert_eq!(state.types_entry_problem, None);
        assert!(state.types_entry_exists);
        assert!(state.types_entry_mtime.is_some());
    }

    #[test]
    fn a_types_entry_that_is_missing_is_reported_with_the_reason() {
        let cases = [
            (
                r#"{"name": "x", "types": "./dist/types/src/index.d.ts"}"#,
                true,
                "its declaration file `dist/types/src/index.d.ts` does not exist",
            ),
            (
                r#"{"name": "x", "main": "index.js"}"#,
                false,
                "no types entry",
            ),
        ];
        for (manifest, declared, problem) in cases {
            let dir = tree(&[("package.json", manifest)]);
            let state = inspect_package(dir.path(), dir.path(), &HashSet::new()).unwrap();
            assert_eq!(state.has_types_entry, declared, "{manifest}");
            assert_eq!(state.types_entry, None);
            assert!(!state.types_entry_exists);
            assert_eq!(state.types_entry_problem.as_deref(), Some(problem));
            let summary = summarize(&[state]);
            assert_eq!(
                summary.packages_missing_declared_types,
                usize::from(declared),
                "{manifest}"
            );
        }
    }

    #[test]
    fn workspace_deps_types_are_found_as_extraction_finds_them() {
        let root = tree(&[
            (
                "pkg/package.json",
                r#"{"name": "pkg", "dependencies": {"ready": "1", "missing": "1", "untyped": "1"}}"#,
            ),
            (
                "node_modules/ready/package.json",
                r#"{"name": "ready", "types": "./dist/index.d.ts"}"#,
            ),
            ("node_modules/ready/dist/index.d.ts", ""),
            (
                "node_modules/missing/package.json",
                r#"{"name": "missing", "types": "./dist/index.d.ts"}"#,
            ),
            (
                "node_modules/untyped/package.json",
                r#"{"name": "untyped", "main": "index.js"}"#,
            ),
        ]);
        let pkg_dir = root.path().join("pkg");
        let manifest = std::fs::read_to_string(pkg_dir.join("package.json")).unwrap();
        let pkg = serde_json::from_str(&manifest).unwrap();
        let names = ["ready", "missing", "untyped"].map(String::from).into();
        let deps = inspect_workspace_deps(&pkg, &pkg_dir, root.path(), &names);
        let found: Vec<_> = deps
            .iter()
            .map(|dep| (dep.dep_name.as_str(), dep.resolved_types_exist))
            .collect();
        assert_eq!(
            found,
            [
                ("missing", Some(false)),
                ("ready", Some(true)),
                ("untyped", None),
            ]
        );
    }
}
