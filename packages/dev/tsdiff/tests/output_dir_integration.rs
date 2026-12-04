//! `get-local-api` and `get-published-api` delete their `--output` dir first,
//! so they must refuse one whose removal would take the repo with it.

use std::fs;
use std::path::{Path, PathBuf};

use tempfile::TempDir;
use tsdiff::commands::get_local::{self, GetLocalOpts};
use tsdiff::commands::get_published::{self, GetPublishedOpts};
use tsdiff::extract::Extractor;

/// A built one-package repo, so `get-local-api` gets as far as clearing its
/// output dir.
fn built_repo(dir: &Path) -> PathBuf {
    let repo = dir.join("repo");
    let pkg = repo.join("packages/foo");
    fs::create_dir_all(pkg.join("dist")).unwrap();
    fs::write(
        repo.join("package.json"),
        r#"{"private": true, "workspaces": ["packages/*"]}"#,
    )
    .unwrap();
    fs::write(
        pkg.join("package.json"),
        r#"{"name": "@fix/foo", "version": "1.0.0", "types": "dist/index.d.ts"}"#,
    )
    .unwrap();
    fs::write(
        pkg.join("dist/index.d.ts"),
        "export declare const foo: number;\n",
    )
    .unwrap();
    repo
}

fn assert_refused(result: anyhow::Result<()>, repo: &Path) {
    assert!(
        repo.join("packages/foo/dist/index.d.ts").exists(),
        "the repo was deleted"
    );
    let err = format!("{:#}", result.expect_err("the output dir was accepted"));
    assert!(err.contains("refusing to remove"), "{err}");
}

#[tokio::test]
async fn get_local_api_refuses_an_output_dir_that_is_the_repo() {
    let dir = TempDir::new().unwrap();
    let repo = built_repo(dir.path());

    let result = get_local::execute(GetLocalOpts {
        repo_root: repo.clone(),
        // The repo, spelled so that comparing paths would miss it.
        output_dir: repo.join("packages/.."),
        config: None,
        toolchain_root: Some(repo.clone()),
        extractor: Extractor::default(),
        timing: false,
        allow_failures: false,
    })
    .await;

    assert_refused(result, &repo);
}

#[tokio::test]
async fn get_local_api_refuses_an_output_dir_that_is_the_toolchain_root() {
    let dir = TempDir::new().unwrap();
    let repo = built_repo(dir.path());
    let toolchain = built_repo(&dir.path().join("toolchain"));

    let result = get_local::execute(GetLocalOpts {
        repo_root: repo,
        output_dir: toolchain.clone(),
        config: None,
        // Named explicitly, so protected even though only parcel3 uses it.
        toolchain_root: Some(toolchain.clone()),
        extractor: Extractor::default(),
        timing: false,
        allow_failures: false,
    })
    .await;

    assert_refused(result, &toolchain);
}

#[tokio::test]
async fn get_published_api_refuses_an_output_dir_that_contains_the_repo() {
    let dir = TempDir::new().unwrap();
    let repo = built_repo(dir.path());

    let result = get_published::execute(GetPublishedOpts {
        repo_root: repo.clone(),
        output_dir: dir.path().to_path_buf(),
        config: None,
        toolchain_root: Some(repo.clone()),
        extractor: Extractor::default(),
        install_dir: None,
        concurrency: 1,
        tag: "latest".into(),
        timing: false,
        allow_failures: false,
    })
    .await;

    assert_refused(result, &repo);
}
