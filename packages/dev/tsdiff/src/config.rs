use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

pub const CONFIG_FILE_NAMES: &[&str] = &["tsdiff.json", ".tsdiff.json"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PackageDisplayMode {
    #[default]
    Summary,
    Full,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExternalReferencedMode {
    #[default]
    Summary,
    Full,
    Omit,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct DisplayConfig {
    pub collapse_propagated: bool,
    pub new_packages: PackageDisplayMode,
    pub external_referenced: ExternalReferencedMode,
    /// Unchanged context lines for unordered members (positional constructs keep at least 2).
    pub context_lines: usize,
    /// Fold CI diff blocks longer than this in `<details>` (`0` disables folding).
    pub max_lines_per_entry: usize,
    pub summary: bool,
}

impl Default for DisplayConfig {
    fn default() -> Self {
        Self {
            collapse_propagated: true,
            new_packages: PackageDisplayMode::Summary,
            external_referenced: ExternalReferencedMode::Summary,
            context_lines: 0,
            max_lines_per_entry: 30,
            summary: true,
        }
    }
}

impl DisplayConfig {
    pub fn raw() -> Self {
        Self {
            collapse_propagated: false,
            new_packages: PackageDisplayMode::Full,
            external_referenced: ExternalReferencedMode::Full,
            context_lines: 2,
            max_lines_per_entry: 0,
            summary: false,
        }
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
struct ConfigFile {
    workspaces: Option<Vec<String>>,
    exclude: Option<Vec<String>>,
    pinned_peers: Option<Vec<String>>,
    allow_failures: Option<bool>,
    display: Option<DisplayConfig>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RepoConfig {
    pub repo_root: PathBuf,
    pub config_path: Option<PathBuf>,
    pub workspaces: Vec<String>,
    pub exclude: Vec<String>,
    pub pinned_peers: Vec<String>,
    pub allow_failures: bool,
    pub display: DisplayConfig,
}

impl RepoConfig {
    pub fn load(repo_root: &Path, explicit: Option<&Path>) -> Result<RepoConfig> {
        let (file, config_path): (ConfigFile, Option<PathBuf>) = match explicit {
            Some(path) => (read_config(path)?, Some(path.to_path_buf())),
            None => {
                let mut found: (ConfigFile, Option<PathBuf>) = (ConfigFile::default(), None);
                for name in CONFIG_FILE_NAMES {
                    let candidate = repo_root.join(name);
                    if candidate.is_file() {
                        found = (read_config(&candidate)?, Some(candidate));
                        break;
                    }
                }
                found
            }
        };

        let declared = file
            .workspaces
            .unwrap_or_else(|| default_workspaces(repo_root));
        let (mut workspaces, mut exclude) = split_negations(declared);
        if let Some(extra) = file.exclude {
            exclude.extend(extra);
        }
        if workspaces.is_empty() {
            workspaces.push(".".to_string());
        }

        Ok(RepoConfig {
            repo_root: repo_root.to_path_buf(),
            config_path,
            workspaces,
            exclude,
            pinned_peers: file.pinned_peers.unwrap_or_default(),
            allow_failures: file.allow_failures.unwrap_or(false),
            display: file.display.unwrap_or_default(),
        })
    }

    pub fn exclude_patterns(&self) -> Vec<glob::Pattern> {
        let mut out = Vec::with_capacity(self.exclude.len());
        for p in &self.exclude {
            match glob::Pattern::new(p) {
                Ok(pattern) => out.push(pattern),
                Err(e) => {
                    eprintln!("  warn: ignoring invalid exclude glob `{p}`: {e}");
                    continue;
                }
            }
            // Expand trailing `/**` to also match the bare directory prefix.
            if let Some(prefix) = p.strip_suffix("/**") {
                if !prefix.is_empty() {
                    if let Ok(pattern) = glob::Pattern::new(prefix) {
                        out.push(pattern);
                    }
                }
            }
        }
        out
    }

    pub fn describe(&self) -> String {
        format!(
            "Config: {} | workspaces: [{}]{}",
            self.config_path
                .as_ref()
                .map(|p| p.display().to_string())
                .unwrap_or_else(|| "defaults (no tsdiff.json)".to_string()),
            self.workspaces.join(", "),
            if self.exclude.is_empty() {
                String::new()
            } else {
                format!(" | excluding: [{}]", self.exclude.join(", "))
            }
        )
    }
}

fn read_config(path: &Path) -> Result<ConfigFile> {
    let txt = std::fs::read_to_string(path)
        .with_context(|| format!("reading config {}", path.display()))?;
    serde_json::from_str(&txt).with_context(|| format!("parsing config {}", path.display()))
}

fn split_negations(patterns: Vec<String>) -> (Vec<String>, Vec<String>) {
    let mut include = Vec::new();
    let mut exclude = Vec::new();
    for pattern in patterns {
        match pattern.strip_prefix('!') {
            Some(rest) => exclude.push(rest.to_string()),
            None => include.push(pattern),
        }
    }
    (include, exclude)
}

fn default_workspaces(repo_root: &Path) -> Vec<String> {
    if let Some(ws) = workspaces_from_package_json(repo_root) {
        if !ws.is_empty() {
            return ws;
        }
    }
    if let Some(ws) = workspaces_from_pnpm_yaml(repo_root) {
        if !ws.is_empty() {
            return ws;
        }
    }
    if repo_root.join("packages").is_dir() {
        return vec!["packages/*".to_string(), "packages/*/*".to_string()];
    }
    vec![".".to_string()]
}

fn workspaces_from_pnpm_yaml(repo_root: &Path) -> Option<Vec<String>> {
    let txt = std::fs::read_to_string(repo_root.join("pnpm-workspace.yaml")).ok()?;
    let mut in_packages = false;
    let mut entries = Vec::new();
    for raw in txt.lines() {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let is_indented = raw.starts_with(' ') || raw.starts_with('\t');
        if !is_indented {
            if let Some(rest) = trimmed.strip_prefix("packages:") {
                let rest = strip_yaml_comment(rest).trim();
                if let Some(inline) = rest.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
                    for part in inline.split(',') {
                        let item = unquote_yaml(part.trim());
                        if !item.is_empty() {
                            entries.push(item.to_string());
                        }
                    }
                    return Some(entries);
                }
                in_packages = true;
                continue;
            }
            if in_packages {
                break;
            }
            continue;
        }
        if !in_packages {
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix('-') {
            let rest = rest.trim();
            if rest.is_empty() {
                continue;
            }
            let item = unquote_yaml(strip_yaml_comment(rest).trim());
            if !item.is_empty() {
                entries.push(item.to_string());
            }
        }
    }
    if entries.is_empty() {
        None
    } else {
        Some(entries)
    }
}

fn strip_yaml_comment(s: &str) -> &str {
    let mut in_single = false;
    let mut in_double = false;
    let bytes = s.as_bytes();
    for i in 0..bytes.len() {
        match bytes[i] {
            b'\'' if !in_double => in_single = !in_single,
            b'"' if !in_single => in_double = !in_double,
            b'#' if !in_single && !in_double && (i == 0 || bytes[i - 1].is_ascii_whitespace()) => {
                return &s[..i];
            }
            _ => {}
        }
    }
    s
}

fn unquote_yaml(s: &str) -> &str {
    s.strip_prefix('\'')
        .and_then(|s| s.strip_suffix('\''))
        .or_else(|| s.strip_prefix('"').and_then(|s| s.strip_suffix('"')))
        .unwrap_or(s)
}

fn workspaces_from_package_json(repo_root: &Path) -> Option<Vec<String>> {
    let txt = std::fs::read_to_string(repo_root.join("package.json")).ok()?;
    let v: serde_json::Value = serde_json::from_str(&txt).ok()?;
    let ws = v.get("workspaces")?;
    let arr = ws
        .as_array()
        .or_else(|| ws.get("packages").and_then(|p| p.as_array()))?;
    Some(
        arr.iter()
            .filter_map(|s| s.as_str().map(|s| s.to_string()))
            .collect(),
    )
}

/// Matches `rel` or any ancestor so bare prefixes exclude their whole subtree.
pub fn is_excluded(rel: &Path, patterns: &[glob::Pattern]) -> bool {
    if patterns.is_empty() {
        return false;
    }
    let mut cur = Some(rel);
    while let Some(path) = cur {
        if path.as_os_str().is_empty() {
            break;
        }
        if patterns.iter().any(|p| p.matches_path(path)) {
            return true;
        }
        cur = path.parent();
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn patterns(globs: &[&str]) -> Vec<glob::Pattern> {
        let cfg = RepoConfig {
            exclude: globs.iter().map(|g| g.to_string()).collect(),
            ..RepoConfig::load(Path::new("/nonexistent"), None).unwrap()
        };
        cfg.exclude_patterns()
    }

    #[test]
    fn excludes_match_the_directory_and_everything_under_it() {
        let p = patterns(&["packages/dev/**"]);
        assert!(is_excluded(Path::new("packages/dev"), &p));
        assert!(is_excluded(Path::new("packages/dev/mcp"), &p));
        assert!(is_excluded(Path::new("packages/dev/mcp/s2"), &p));
        assert!(!is_excluded(Path::new("packages/@react-aria/button"), &p));
        assert!(!is_excluded(
            Path::new("packages/react-aria-components"),
            &p
        ));
    }

    #[test]
    fn a_bare_prefix_excludes_its_subtree_too() {
        let p = patterns(&["tools"]);
        assert!(is_excluded(Path::new("tools"), &p));
        assert!(is_excluded(Path::new("tools/codegen"), &p));
        assert!(!is_excluded(Path::new("toolsmith"), &p));
    }

    #[test]
    fn no_patterns_excludes_nothing() {
        assert!(!is_excluded(Path::new("packages/dev/mcp"), &[]));
    }

    #[test]
    fn negated_workspace_globs_become_exclusions() {
        let (include, exclude) = split_negations(vec![
            "packages/*".to_string(),
            "!packages/dev/**".to_string(),
        ]);
        assert_eq!(include, vec!["packages/*".to_string()]);
        assert_eq!(exclude, vec!["packages/dev/**".to_string()]);
    }

    #[test]
    fn workspaces_default_to_the_repos_own_declaration() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("package.json"),
            r#"{"name":"root","workspaces":["packages/*","packages/@*/*"]}"#,
        )
        .unwrap();
        assert_eq!(
            default_workspaces(dir.path()),
            vec!["packages/*".to_string(), "packages/@*/*".to_string()]
        );
    }

    #[test]
    fn workspaces_support_the_object_form() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("package.json"),
            r#"{"name":"root","workspaces":{"packages":["libs/*"],"nohoist":[]}}"#,
        )
        .unwrap();
        assert_eq!(default_workspaces(dir.path()), vec!["libs/*".to_string()]);
    }

    #[test]
    fn workspaces_fall_back_to_packages_dir_then_repo_root() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("package.json"), r#"{"name":"solo"}"#).unwrap();
        assert_eq!(default_workspaces(dir.path()), vec![".".to_string()]);

        std::fs::create_dir(dir.path().join("packages")).unwrap();
        assert_eq!(
            default_workspaces(dir.path()),
            vec!["packages/*".to_string(), "packages/*/*".to_string()]
        );
    }

    #[test]
    fn load_without_a_config_file_derives_everything() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("package.json"),
            r#"{"name":"root","workspaces":["packages/*"]}"#,
        )
        .unwrap();

        let cfg = RepoConfig::load(dir.path(), None).unwrap();
        assert!(cfg.config_path.is_none());
        assert_eq!(cfg.workspaces, vec!["packages/*".to_string()]);
        assert!(cfg.exclude.is_empty());
        assert!(cfg.pinned_peers.is_empty());
    }

    #[test]
    fn load_reads_tsdiff_json_from_the_repo_root() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("package.json"),
            r#"{"name":"root","workspaces":["packages/*"]}"#,
        )
        .unwrap();
        std::fs::write(
            dir.path().join("tsdiff.json"),
            r#"{"exclude":["packages/dev/**"],"pinnedPeers":["react"]}"#,
        )
        .unwrap();

        let cfg = RepoConfig::load(dir.path(), None).unwrap();
        assert_eq!(cfg.config_path, Some(dir.path().join("tsdiff.json")));
        assert_eq!(cfg.exclude, vec!["packages/dev/**".to_string()]);
        assert_eq!(cfg.pinned_peers, vec!["react".to_string()]);
    }

    #[test]
    fn allow_failures_defaults_off_and_is_readable_from_config() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("package.json"), r#"{"name":"root"}"#).unwrap();
        assert!(!RepoConfig::load(dir.path(), None).unwrap().allow_failures);

        std::fs::write(dir.path().join("tsdiff.json"), r#"{"allowFailures":true}"#).unwrap();
        assert!(RepoConfig::load(dir.path(), None).unwrap().allow_failures);
    }

    #[test]
    fn load_rejects_an_unknown_config_key() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("package.json"), r#"{"name":"root"}"#).unwrap();
        std::fs::write(dir.path().join("tsdiff.json"), r#"{"excludes":["x"]}"#).unwrap();
        assert!(RepoConfig::load(dir.path(), None).is_err());
    }

    #[test]
    fn workspaces_fall_back_to_pnpm_workspace_yaml() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("package.json"), r#"{"name":"root"}"#).unwrap();
        std::fs::write(
            dir.path().join("pnpm-workspace.yaml"),
            "# workspace config\npackages:\n  - 'packages/@scope/*'\n  - \"apps/web\" # inline comment\n  - '!packages/deprecated/**'\n\nautoInstallPeers: false\n",
        )
        .unwrap();

        let cfg = RepoConfig::load(dir.path(), None).unwrap();
        assert_eq!(
            cfg.workspaces,
            vec!["packages/@scope/*".to_string(), "apps/web".to_string()]
        );
        assert_eq!(cfg.exclude, vec!["packages/deprecated/**".to_string()]);
    }

    #[test]
    fn display_config_defaults_and_overrides() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("package.json"), r#"{"name":"root"}"#).unwrap();

        let cfg = RepoConfig::load(dir.path(), None).unwrap();
        assert_eq!(cfg.display, DisplayConfig::default());
        assert!(cfg.display.collapse_propagated);
        assert_eq!(cfg.display.new_packages, PackageDisplayMode::Summary);
        assert_eq!(
            cfg.display.external_referenced,
            ExternalReferencedMode::Summary
        );
        assert_eq!(cfg.display.context_lines, 0);
        assert_eq!(cfg.display.max_lines_per_entry, 30);
        assert!(cfg.display.summary);

        std::fs::write(
            dir.path().join("tsdiff.json"),
            r#"{"display":{"collapsePropagated":false,"newPackages":"full","externalReferenced":"omit","contextLines":2,"maxLinesPerEntry":0,"summary":false}}"#,
        )
        .unwrap();
        let cfg = RepoConfig::load(dir.path(), None).unwrap();
        assert!(!cfg.display.collapse_propagated);
        assert_eq!(cfg.display.new_packages, PackageDisplayMode::Full);
        assert_eq!(cfg.display.external_referenced, ExternalReferencedMode::Omit);
        assert_eq!(cfg.display.context_lines, 2);
        assert_eq!(cfg.display.max_lines_per_entry, 0);
        assert!(!cfg.display.summary);
    }

    #[test]
    fn display_config_rejects_unknown_keys() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("package.json"), r#"{"name":"root"}"#).unwrap();
        std::fs::write(
            dir.path().join("tsdiff.json"),
            r#"{"display":{"unknownOption":true}}"#,
        )
        .unwrap();
        assert!(RepoConfig::load(dir.path(), None).is_err());
    }
}
