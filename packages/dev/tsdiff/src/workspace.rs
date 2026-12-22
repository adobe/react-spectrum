use std::path::Path;
use std::process::Stdio;

use anyhow::{bail, Context, Result};
use tokio::process::Command;

pub async fn run_npm_install(args: &[&str], cwd: &Path) -> Result<()> {
    println!("  $ npm {}", args.join(" "));
    let output = Command::new("npm")
        .args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::inherit())
        .stderr(Stdio::piped())
        .output()
        .await
        .context("failed to spawn `npm`")?;

    if output.status.success() {
        return Ok(());
    }

    let stderr = String::from_utf8_lossy(&output.stderr);
    eprint!("{stderr}");

    let unresolved = extract_unresolved_packages(&stderr);
    if !unresolved.is_empty() {
        eprintln!();
        eprintln!(
            "npm could not resolve the following package{}:",
            if unresolved.len() == 1 { "" } else { "s" }
        );
        for pkg in &unresolved {
            eprintln!("  • {pkg}");
        }
        eprintln!();
        eprintln!(
            "This usually means the package isn't published under the requested \
             dist-tag. Retry with `--tag next` or check `npm view <pkg> dist-tags` \
             for the available tags."
        );
    }

    bail!("`npm {}` exited with {}", args.join(" "), output.status);
}

fn extract_unresolved_packages(stderr: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for line in stderr.lines() {
        if line.contains("404") {
            if let Some(pkg) = extract_quoted_pkg_spec(line) {
                if !out.contains(&pkg) {
                    out.push(pkg);
                }
                continue;
            }
        }
        if line.contains("No matching version found for ") {
            if let Some(idx) = line.find("No matching version found for ") {
                let rest = &line[idx + "No matching version found for ".len()..];
                let pkg = rest.trim_end_matches('.').trim_end_matches(' ').to_string();
                if !pkg.is_empty() && !out.contains(&pkg) {
                    out.push(pkg);
                }
            }
        }
    }
    out
}

fn extract_quoted_pkg_spec(line: &str) -> Option<String> {
    for quote in ['\'', '"'] {
        if let Some(start) = line.find(quote) {
            if let Some(end) = line[start + 1..].find(quote) {
                let spec = &line[start + 1..start + 1 + end];
                if !spec.is_empty() && !spec.contains(' ') {
                    return Some(spec.to_string());
                }
            }
        }
    }
    None
}

pub async fn run_capture(cmd: &str, args: &[&str], cwd: &Path) -> Result<String> {
    let output = Command::new(cmd)
        .args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stderr(Stdio::inherit())
        .output()
        .await
        .context(format!("failed to spawn `{cmd}`"))?;

    if !output.status.success() {
        bail!("`{cmd} {}` exited with {}", args.join(" "), output.status);
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

pub const WORKSPACE_NAME: &str = "tsdiff-workspace";

/// Builds a minimal `package.json`; `serde_json` sorts keys so output is order-independent.
pub fn manifest_json(deps: &[(String, String)]) -> String {
    let mut pkg = serde_json::json!({
        "name": WORKSPACE_NAME,
        "version": "0.0.0",
        "private": true,
        "dependencies": {}
    });

    let dep_obj = pkg
        .get_mut("dependencies")
        .unwrap()
        .as_object_mut()
        .unwrap();
    for (name, version) in deps {
        dep_obj.insert(name.clone(), serde_json::Value::String(version.clone()));
    }

    serde_json::to_string_pretty(&pkg).expect("a JSON value always serializes")
}

pub fn write_package_json(dir: &Path, manifest: &str) -> Result<()> {
    let path = dir.join("package.json");
    std::fs::write(&path, manifest).with_context(|| format!("writing {}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_404_quoted_package_specs() {
        let stderr = "\
npm error code E404
npm error 404 Not Found - GET https://registry.npmjs.org/@react-aria%2fmissing - Not found
npm error 404
npm error 404  '@react-aria/missing@latest' is not in this registry.
";
        let pkgs = extract_unresolved_packages(stderr);
        assert!(
            pkgs.contains(&"@react-aria/missing@latest".to_string()),
            "expected @react-aria/missing@latest in {pkgs:?}"
        );
    }

    #[test]
    fn extracts_etarget_no_matching_version() {
        let stderr = "\
npm error code ETARGET
npm error notarget No matching version found for @scope/pkg@next.
";
        let pkgs = extract_unresolved_packages(stderr);
        assert!(
            pkgs.contains(&"@scope/pkg@next".to_string()),
            "expected @scope/pkg@next in {pkgs:?}"
        );
    }

    #[test]
    fn deduplicates_repeated_mentions() {
        let stderr = "\
npm error 404  'a@latest' is not in this registry.
npm error 404  'a@latest' is not in this registry.
";
        let pkgs = extract_unresolved_packages(stderr);
        assert_eq!(pkgs, vec!["a@latest".to_string()]);
    }

    #[test]
    fn returns_empty_when_no_patterns_match() {
        let stderr = "npm warn deprecated foo@1\nsomething went wrong\n";
        assert!(extract_unresolved_packages(stderr).is_empty());
    }
}
