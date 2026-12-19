use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};

/// Removes `out`, refusing if it is or contains any of `roots`, cwd, or `$HOME`.
pub fn clear_output_dir(out: &Path, roots: &[&Path]) -> Result<()> {
    if !out.exists() {
        return Ok(());
    }
    let cwd = std::env::current_dir().ok();
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let keep = roots
        .iter()
        .copied()
        .chain(cwd.as_deref())
        .chain(home.as_deref());
    for path in keep {
        if is_or_contains(out, path) {
            bail!(
                "refusing to remove {}: it is or contains {}; choose another output dir",
                out.display(),
                path.display()
            );
        }
    }
    std::fs::remove_dir_all(out).context("removing existing output directory")
}

fn is_or_contains(dir: &Path, path: &Path) -> bool {
    let Ok(path) = path.canonicalize() else {
        return false;
    };
    path.ancestors().any(|ancestor| same_dir(dir, ancestor))
}

// Compare inodes to handle `..`, symlinks, and case-insensitive filesystems.
#[cfg(unix)]
fn same_dir(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (std::fs::metadata(a), std::fs::metadata(b)) {
        (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn same_dir(a: &Path, b: &Path) -> bool {
    matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clears_an_output_dir_inside_the_repo() {
        let dir = tempfile::TempDir::new().unwrap();
        let repo = dir.path();
        std::fs::write(repo.join("package.json"), "{}").unwrap();
        let out = repo.join("dist/branch-api");
        std::fs::create_dir_all(out.join("old")).unwrap();

        clear_output_dir(&out, &[repo]).unwrap();

        assert!(!out.exists());
        assert!(repo.join("package.json").exists());
    }
}
