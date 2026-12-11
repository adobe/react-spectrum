//! Drives `scripts/build-ref-api.sh` against throwaway git repos, with a stub
//! tsdiff and trivial install/build commands so it stays fast and offline.
#![cfg(unix)]

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use tempfile::TempDir;

/// Stands in for `stage-publish-workspace.mjs`: verifies the worktree was
/// installed and built, creates a staged temp dir recording the worktree path
/// and HEAD SHA, and prints the staged path to stdout.
const STAGE_STUB: &str = r#"#!/bin/sh
set -eu
wt=
while [ $# -gt 0 ]; do
  case $1 in
    --repo-root) wt=$2; shift ;;
  esac
  shift
done
if [ ! -e "$wt/installed" ] || [ ! -e "$wt/built" ]; then
  echo "stage-stub: $wt was not installed and built" >&2
  exit 1
fi
staged=$(mktemp -d "${TMPDIR:-/tmp}/staged.XXXXXX")
touch "$staged/staged"
printf '%s\n' "$wt" > "$staged/worktree"
git -C "$wt" rev-parse HEAD > "$staged/head"
printf '%s\n' "$staged"
"#;

/// Stands in for tsdiff: records its argv, verifies `--repo-root` is a staged
/// workspace, copies the staged HEAD and worktree paths, and creates `--output`.
const STUB: &str = r#"#!/bin/sh
printf '%s\n' "$@" > "$STUB_LOG"
while [ $# -gt 0 ]; do
  case $1 in
    --repo-root) root=$2 ;;
    --output) out=$2 ;;
  esac
  shift
done
if [ ! -e "$root/staged" ]; then
  echo "stub: $root was not staged" >&2
  exit 1
fi
cp "$root/head" "$STUB_LOG.head"
cp "$root/worktree" "$STUB_LOG.wt"
mkdir -p "$out"
"#;

fn script() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../scripts/build-ref-api.sh")
}

/// Keep the user's git config and any outer repo (e.g. when run from a git
/// hook) out of the fixture.
fn isolate<'a>(cmd: &'a mut Command, home: &Path) -> &'a mut Command {
    cmd.env("HOME", home)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
}

fn describe(out: &Output) -> String {
    format!(
        "status: {}\nstdout:\n{}\nstderr:\n{}",
        out.status,
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
}

struct Fixture {
    _dir: TempDir,
    base: PathBuf,
    /// `HOME` for git and the script; outside the repo's parent chain.
    home: PathBuf,
    /// Repo with two commits; the first is tagged `v1`.
    repo: PathBuf,
    /// The script's `TMPDIR`, where it creates its worktree and staged dir.
    tmp: PathBuf,
    stub: PathBuf,
    stage_stub: PathBuf,
    log: PathBuf,
}

impl Fixture {
    fn new() -> Fixture {
        let dir = TempDir::new().unwrap();
        // Canonical, so paths compare equal to what git and the script report
        // (macOS temp dirs sit behind the /var -> /private/var symlink).
        let base = dir.path().canonicalize().unwrap();
        let home = base.join("home");
        let repo = base.join("repo");
        let tmp = base.join("tmp");
        fs::create_dir_all(&home).unwrap();
        fs::create_dir_all(&repo).unwrap();
        fs::create_dir_all(&tmp).unwrap();
        let stub = base.join("tsdiff-stub");
        fs::write(&stub, STUB).unwrap();
        fs::set_permissions(&stub, fs::Permissions::from_mode(0o755)).unwrap();
        let stage_stub = base.join("stage-stub");
        fs::write(&stage_stub, STAGE_STUB).unwrap();
        fs::set_permissions(&stage_stub, fs::Permissions::from_mode(0o755)).unwrap();
        let f = Fixture {
            _dir: dir,
            log: base.join("stub-argv"),
            base,
            home,
            repo,
            tmp,
            stub,
            stage_stub,
        };

        f.git(&["init", "--quiet"]);
        f.git(&["config", "user.name", "tsdiff"]);
        f.git(&["config", "user.email", "tsdiff@example.com"]);
        fs::write(f.repo.join("package.json"), r#"{"name":"v1"}"#).unwrap();
        f.git(&["add", "package.json"]);
        f.git(&["commit", "--quiet", "-m", "v1"]);
        f.git(&["tag", "-a", "v1", "-m", "v1"]);
        fs::write(f.repo.join("package.json"), r#"{"name":"v2"}"#).unwrap();
        f.git(&["commit", "--quiet", "-am", "v2"]);
        f
    }

    fn git(&self, args: &[&str]) -> String {
        let out = isolate(Command::new("git").args(args), &self.home)
            .current_dir(&self.repo)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}\n{}", describe(&out));
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    /// Run the script from `cwd`. Install leaves an `installed` marker in the
    /// worktree; `build` is the build command.
    fn run(&self, cwd: &Path, args: &[&str], build: &str) -> Output {
        isolate(Command::new(script()).args(args), &self.home)
            .current_dir(cwd)
            .env("TSDIFF", &self.stub)
            .env("TSDIFF_REF_INSTALL", "touch installed")
            .env("TSDIFF_REF_BUILD", build)
            .env("TSDIFF_REF_STAGE", &self.stage_stub)
            .env("TMPDIR", &self.tmp)
            .env("STUB_LOG", &self.log)
            .output()
            .expect("failed to run scripts/build-ref-api.sh")
    }

    /// The stub's argv, or `None` if it never ran.
    fn stub_argv(&self) -> Option<Vec<String>> {
        let txt = fs::read_to_string(&self.log).ok()?;
        Some(txt.lines().map(str::to_string).collect())
    }

    fn stub_head(&self) -> String {
        let path = format!("{}.head", self.log.display());
        fs::read_to_string(path).unwrap().trim().to_string()
    }

    fn stub_worktree(&self) -> PathBuf {
        let path = format!("{}.wt", self.log.display());
        PathBuf::from(fs::read_to_string(path).unwrap().trim())
    }

    fn worktrees(&self) -> Vec<PathBuf> {
        self.git(&["worktree", "list", "--porcelain"])
            .lines()
            .filter_map(|l| l.strip_prefix("worktree "))
            .map(PathBuf::from)
            .collect()
    }

    fn tmp_entries(&self) -> Vec<PathBuf> {
        fs::read_dir(&self.tmp)
            .unwrap()
            .map(|e| e.unwrap().path())
            .collect()
    }
}

#[test]
fn unknown_ref_fails_before_creating_anything() {
    let f = Fixture::new();

    let out = f.run(&f.repo, &["no-such-ref", "api-out"], "touch built");

    assert!(!out.status.success(), "{}", describe(&out));
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("unknown git ref: no-such-ref"),
        "{}",
        describe(&out)
    );
    assert!(f.stub_argv().is_none(), "tsdiff must not run");
    assert!(!f.repo.join("api-out").exists());
    assert!(f.tmp_entries().is_empty(), "{:?}", f.tmp_entries());
    assert_eq!(f.worktrees(), vec![f.repo.clone()]);
}

#[test]
fn builds_the_ref_in_a_temporary_worktree_and_cleans_up() {
    let f = Fixture::new();
    // Run from a subdirectory: the relative output dir must resolve against
    // the caller's cwd, not the repo root or the worktree.
    let cwd = f.repo.join("sub");
    fs::create_dir(&cwd).unwrap();

    let out = f.run(
        &cwd,
        &[
            "v1",
            "api-out",
            "--",
            "--allow-failures",
            "--config",
            "x.json",
        ],
        "touch built",
    );

    assert!(out.status.success(), "{}", describe(&out));
    let argv = f.stub_argv().expect("tsdiff never ran");
    let output = cwd.join("api-out");
    assert_eq!(argv.len(), 8, "{argv:?}");
    assert_eq!(argv[..2], ["get-local-api", "--repo-root"]);
    assert_eq!(
        argv[3..],
        [
            "--output",
            output.to_str().unwrap(),
            "--allow-failures",
            "--config",
            "x.json"
        ]
    );
    let staged = PathBuf::from(&argv[2]);
    let wt = f.stub_worktree();
    assert_eq!(staged.parent(), Some(f.tmp.as_path()), "{argv:?}");
    assert_eq!(wt.parent(), Some(f.tmp.as_path()));
    assert_ne!(staged, wt);
    // tsdiff saw a staged workspace built from the tagged commit, not the repo's HEAD.
    assert_eq!(f.stub_head(), f.git(&["rev-parse", "v1^{commit}"]));
    assert!(output.is_dir());

    assert_eq!(f.worktrees(), vec![f.repo.clone()]);
    assert!(!staged.exists());
    assert!(!wt.exists());
    assert!(f.tmp_entries().is_empty(), "{:?}", f.tmp_entries());
}

#[test]
fn accepts_a_commit_sha() {
    let f = Fixture::new();
    // A full SHA, as `git merge-base` prints it.
    let sha = f.git(&["merge-base", "HEAD", "v1"]);

    let out = f.run(&f.repo, &[&sha, "api-out"], "touch built");

    assert!(out.status.success(), "{}", describe(&out));
    assert_eq!(f.stub_head(), sha);
    assert!(f.repo.join("api-out").is_dir());
    assert_eq!(f.worktrees(), vec![f.repo.clone()]);
    assert!(f.tmp_entries().is_empty(), "{:?}", f.tmp_entries());
}

#[test]
fn fetch_runs_before_the_ref_is_resolved() {
    let f = Fixture::new();
    // `origin/fetched` only exists once the repo has fetched from upstream.
    let upstream = f.base.join("upstream");
    let upstream = upstream.to_str().unwrap();
    f.git(&["clone", "--quiet", ".", upstream]);
    f.git(&["-C", upstream, "branch", "fetched", "v1"]);
    f.git(&["remote", "add", "origin", upstream]);

    let out = f.run(&f.repo, &["origin/fetched", "api-out"], "touch built");
    assert!(!out.status.success(), "{}", describe(&out));

    let out = f.run(
        &f.repo,
        &["--fetch", "origin/fetched", "api-out"],
        "touch built",
    );
    assert!(out.status.success(), "{}", describe(&out));
    assert_eq!(f.stub_head(), f.git(&["rev-parse", "v1^{commit}"]));
}

#[test]
fn failed_build_removes_the_old_output_and_the_worktree() {
    let f = Fixture::new();
    // An earlier run's output must not survive as a stale baseline that a
    // later `tsdiff compare` would silently use.
    let output = f.repo.join("api-out");
    fs::create_dir(&output).unwrap();
    fs::write(output.join("sentinel"), "").unwrap();

    let out = f.run(&f.repo, &["v1", "api-out"], "false");

    assert_eq!(out.status.code(), Some(1), "{}", describe(&out));
    assert!(f.stub_argv().is_none(), "tsdiff must not run");
    assert!(!output.exists(), "the old output survived");
    assert_eq!(f.worktrees(), vec![f.repo.clone()]);
    assert!(f.tmp_entries().is_empty(), "{:?}", f.tmp_entries());
}

#[test]
fn refuses_an_output_dir_whose_removal_would_take_the_repo_or_home() {
    let f = Fixture::new();
    fs::write(f.home.join("sentinel"), "").unwrap();
    // The repo, a parent of it, and `$HOME` spelled with a leading `//`, which
    // a string comparison would miss.
    let home = format!("/{}", f.home.display());

    for output in [".", "..", home.as_str()] {
        let out = f.run(&f.repo, &["v1", output], "touch built");

        assert_eq!(out.status.code(), Some(2), "{output}\n{}", describe(&out));
        assert!(
            String::from_utf8_lossy(&out.stderr).contains("refusing to remove"),
            "{output}\n{}",
            describe(&out)
        );
        assert!(f.stub_argv().is_none(), "{output}: tsdiff must not run");
        assert!(f.repo.join("package.json").exists());
        assert!(f.home.join("sentinel").exists());
        assert_eq!(f.worktrees(), vec![f.repo.clone()]);
        assert!(f.tmp_entries().is_empty(), "{:?}", f.tmp_entries());
    }
}

#[test]
fn keep_leaves_the_worktree_and_prints_its_path() {
    let f = Fixture::new();
    // Fetching from a remote that doesn't exist fails, which must only warn.
    let missing = f.base.join("no-such-remote");
    f.git(&["remote", "add", "origin", missing.to_str().unwrap()]);

    let out = f.run(
        &f.repo,
        &["--fetch", "--keep", "v1", "api-out"],
        "touch built",
    );

    assert!(out.status.success(), "{}", describe(&out));
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("warning: git fetch failed"),
        "{}",
        describe(&out)
    );
    let staged = PathBuf::from(&f.stub_argv().expect("tsdiff never ran")[2]);
    let wt = f.stub_worktree();
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert!(
        stdout.contains(&format!("kept worktree at {}", wt.display())),
        "{}",
        describe(&out)
    );
    assert!(
        stdout.contains(&format!("kept staged workspace at {}", staged.display())),
        "{}",
        describe(&out)
    );
    assert!(wt.join("built").exists());
    assert!(staged.join("staged").exists());
    assert_eq!(f.worktrees(), vec![f.repo.clone(), wt.clone()]);

    f.git(&["worktree", "remove", "--force", wt.to_str().unwrap()]);
    fs::remove_dir_all(&staged).unwrap();
    assert!(!wt.exists());
    assert!(!staged.exists());
    assert_eq!(f.worktrees(), vec![f.repo.clone()]);
}
