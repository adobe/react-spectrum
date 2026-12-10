use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;

use indexmap::IndexMap;
use serde_json::{json, Value};
use tempfile::TempDir;
use tsdiff::commands::get_local::{self, GetLocalOpts};
use tsdiff::commands::get_published;
use tsdiff::config::RepoConfig;
use tsdiff::differ::{diff_package, discover_pairs};
use tsdiff::extract::{extract_packages, ExtractOpts, PackageEntry};
use tsdiff::health::HealthChecks;
use tsdiff::meta::SCHEMA;
use tsdiff::ts_doc_adapter::TS_DOC_REV;

/// Options writing to `out`.
fn opts(out: &Path) -> ExtractOpts {
    ExtractOpts::new(out.to_path_buf())
}

fn write_pkg(root: &Path, name: &str, dts: &str) -> PackageEntry {
    write_pkg_files(root, name, &[("index.d.ts", dts)])
}

/// A built package at `<root>/<name>` with `files` in `dist/types`, where
/// `index.d.ts` is its types entry.
fn write_pkg_files(root: &Path, name: &str, files: &[(&str, &str)]) -> PackageEntry {
    let dir = root.join(name);
    std::fs::create_dir_all(dir.join("dist/types")).unwrap();
    std::fs::write(
        dir.join("package.json"),
        format!(r#"{{"name":"{name}","types":"dist/types/index.d.ts"}}"#),
    )
    .unwrap();
    for (file, source) in files {
        std::fs::write(dir.join("dist/types").join(file), source).unwrap();
    }
    PackageEntry {
        name: name.to_string(),
        dir,
        private: false,
    }
}

/// Installs `<root>/node_modules/<name>` without declarations, as `react`
/// is installed, so names imported from it stay plain identifiers.
fn write_stub(root: &Path, name: &str) {
    let dir = root.join("node_modules").join(name);
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("package.json"), format!(r#"{{"name":"{name}"}}"#)).unwrap();
}

/// A repo at `<dir>/repo` whose one workspace package, `name`, declares
/// `dts`.
fn write_repo(dir: &Path, name: &str, dts: &str) -> PathBuf {
    let repo = dir.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    std::fs::write(
        repo.join("package.json"),
        r#"{"private": true, "workspaces": ["packages/*"]}"#,
    )
    .unwrap();
    write_pkg(&repo.join("packages"), name, dts);
    repo
}

/// `compare` checks the stamp that ends each `api.json`. The health beside
/// it records what extraction lost.
#[tokio::test]
async fn get_local_api_ends_each_api_json_with_its_meta() {
    let dir = TempDir::new().unwrap();
    let repo = write_repo(dir.path(), "foo", "export declare const foo: number;\n");
    let out = dir.path().join("out");

    get_local::execute(GetLocalOpts {
        repo_root: repo,
        output_dir: out.clone(),
        config: None,
        timing: false,
        allow_failures: false,
        health: HealthChecks::default(),
    })
    .await
    .unwrap();

    let text = std::fs::read_to_string(out.join("foo/dist/api.json")).unwrap();
    let api: IndexMap<String, Value> = serde_json::from_str(&text).unwrap();
    assert_eq!(
        api.keys().last().map(String::as_str),
        Some("meta"),
        "{text}"
    );
    assert_eq!(api["meta"]["schema"], json!(SCHEMA));
    assert_eq!(api["meta"]["tsDoc"], json!(TS_DOC_REV));
    assert_eq!(
        api["meta"]["health"],
        json!({"exports": 1, "anyExports": 0, "unsupported": {}})
    );
    assert_eq!(api["meta"]["droppedExports"], json!([]));
}

/// Exports extracted as a bare `any` suggest declarations that the build
/// didn't finish, so a run fails when more of them than `--max-any-ratio`
/// are.
#[test]
fn get_local_api_fails_when_too_many_exports_are_any() {
    let dir = TempDir::new().unwrap();
    let repo = write_repo(
        dir.path(),
        "foo",
        "export declare const broken: any;\nexport declare const ok: number;\n",
    );
    let out = dir.path().join("out");
    let run = |ratio: &str| {
        let output = Command::new(env!("CARGO_BIN_EXE_tsdiff"))
            .arg("get-local-api")
            .arg("--repo-root")
            .arg(&repo)
            .arg("--output")
            .arg(&out)
            .arg(format!("--max-any-ratio={ratio}"))
            .output()
            .unwrap();
        (output.status, String::from_utf8(output.stderr).unwrap())
    };

    let (status, stderr) = run("0.5");
    assert!(status.success(), "{stderr}");
    assert!(
        stderr.contains("  warn foo: 1 of 2 exports extracted as `any`\n"),
        "{stderr}"
    );
    assert!(
        stderr.ends_with(
            "health: 1 package, 2 exports, 1 extracted as `any` (50.0%; at most 50.0% \
             allowed), 0 unsupported nodes, 0 exports missing from api.json\n"
        ),
        "{stderr}"
    );
    let text = std::fs::read_to_string(out.join("foo/dist/api.json")).unwrap();
    let api: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(
        api["meta"]["health"],
        json!({"exports": 2, "anyExports": 1, "unsupported": {}})
    );

    let (status, stderr) = run("0.49");
    assert!(!status.success(), "{stderr}");
    assert!(
        stderr.contains(
            "1/2 (50.0%) of top-level exports resolved to 'any', more than --max-any-ratio \
             allows (49.0%)"
        ),
        "{stderr}"
    );

    for ratio in ["1.5", "-0.1", "NaN"] {
        let (status, stderr) = run(ratio);
        assert_eq!(status.code(), Some(2), "{ratio}: {stderr}");
        assert!(
            stderr.contains(&format!(
                "invalid value '{ratio}' for '--max-any-ratio <R>': expected a ratio from 0 to 1"
            )),
            "{stderr}"
        );
    }
}

/// `meta.droppedExports` of a package `pkg` whose `dist/types` holds
/// `files`, with `react` installed without declarations.
async fn dropped_exports(files: &[(&str, &str)]) -> Value {
    let dir = TempDir::new().unwrap();
    let entry = write_pkg_files(dir.path(), "pkg", files);
    write_stub(dir.path(), "react");
    let out = dir.path().join("out");
    extract_packages(&[entry], &opts(&out))
        .await
        .unwrap_or_else(|e| panic!("{e:#}"));
    let text = std::fs::read_to_string(out.join("pkg/dist/api.json")).unwrap();
    let api: Value = serde_json::from_str(&text).unwrap();
    api["meta"]["droppedExports"].clone()
}

/// U2: extraction keeps an enum, whether it's exported where it's declared
/// or by name.
#[tokio::test]
async fn an_enum_is_not_listed() {
    let dropped = dropped_exports(&[(
        "index.d.ts",
        "export declare enum E { A = 'a', B = 'b' }\ndeclare const enum K { A = 0 }\n\
         export { K };\nexport interface Ok { a: string; }",
    )]);
    assert_eq!(dropped.await, json!([]));
}

/// U2: an enum merged with a namespace declaration loses the namespace's
/// members, so it's listed as a namespace.
#[tokio::test]
async fn an_enum_merged_with_a_namespace_is_listed() {
    let dropped = dropped_exports(&[(
        "index.d.ts",
        "export declare enum E { A = 'a' }\n\
         export declare namespace E { const b: number; }\n\
         export interface Ok { a: string; }",
    )]);
    assert_eq!(dropped.await, json!([{"name": "E", "reason": "namespace"}]));
}

/// U16: exported namespace declarations are dropped and listed as `namespace`.
#[tokio::test]
async fn a_namespace_missing_from_api_json_is_listed() {
    let dropped = dropped_exports(&[(
        "index.d.ts",
        "export declare namespace N { interface I { a: string; } }\n\
         export interface Ok { a: string; }",
    )]);
    assert_eq!(dropped.await, json!([{"name": "N", "reason": "namespace"}]));
}

/// U22: extraction exports an assignment of an identifier, but not of a
/// qualified name. TypeScript names the export `export=`.
#[tokio::test]
async fn an_export_assignment_missing_from_api_json_is_listed() {
    let dropped = dropped_exports(&[(
        "index.d.ts",
        "declare namespace N { function f(a: string): void; }\nexport = N.f;",
    )]);
    assert_eq!(
        dropped.await,
        json!([{"name": "export=", "reason": "exportEquals"}])
    );
}

/// U16: extraction keeps a namespace declaration exported by name, and the
/// namespace of a module that imports the entry, only as a name.
#[tokio::test]
async fn exports_extracted_only_as_a_name_are_listed() {
    let dropped = dropped_exports(&[
        (
            "index.d.ts",
            "declare namespace N { const n: number; }\n\
             import * as cyclic from './b';\nexport { N, cyclic };\n\
             export * as star from './b';\nexport interface Ok { a: string; }",
        ),
        (
            "b.d.ts",
            "import type { Ok } from './index';\nexport type B = Ok;",
        ),
    ]);
    assert_eq!(
        dropped.await,
        json!([
            {"name": "N", "reason": "namespace"},
            {"name": "cyclic", "reason": "namespaceImport"},
            {"name": "star", "reason": "exportStarAs"},
        ])
    );
}

/// U22: extraction exports a default export of an identifier, but not of a
/// qualified name.
#[tokio::test]
async fn a_default_export_of_a_name_missing_from_api_json_is_listed() {
    let dropped = dropped_exports(&[(
        "index.d.ts",
        "declare namespace N { const x: number; }\nexport default N.x;\n\
         export interface K { k: string; }",
    )]);
    assert_eq!(
        dropped.await,
        json!([{"name": "default", "reason": "exportDefaultName"}])
    );
}

/// U22: `export =` and `export default` of an identifier are extracted, not
/// listed as dropped.
#[tokio::test]
async fn export_assignments_of_an_identifier_are_not_listed() {
    for source in [
        "declare function f(a: string): void;\nexport = f;",
        "declare const x: number;\nexport default x;\nexport interface K { k: string; }",
    ] {
        let dropped = dropped_exports(&[("index.d.ts", source)]).await;
        assert_eq!(dropped, json!([]), "{source}");
    }
}

/// U25: extraction exports what TypeScript exports implicitly, so export
/// coverage finds nothing missing.
#[tokio::test]
async fn implicit_exports_are_not_listed() {
    let dropped = dropped_exports(&[(
        "index.d.ts",
        "export interface S { s: string; }\ninterface T { t: string; }",
    )]);
    assert_eq!(dropped.await, json!([]));
}

/// Forms extraction handles, including namespaces. A namespace import of an
/// external module stays a name, like its other imports.
#[tokio::test]
async fn exports_in_api_json_are_not_listed() {
    let dropped = dropped_exports(&[
        (
            "index.d.ts",
            "export * from './a';\n\
             export { ReactNode } from 'react';\n\
             import * as ns from './b';\n\
             export { ns };\n\
             export * as star from './b';\n\
             import * as React from 'react';\n\
             export { React };\n\
             export default interface D { d: string; }\n\
             export declare const x: number;\n\
             export { x as y };",
        ),
        (
            "a.d.ts",
            "export interface A { a: string; }\nexport default interface Hidden {}",
        ),
        ("b.d.ts", "export interface B { b: string; }"),
    ]);
    assert_eq!(dropped.await, json!([]));
}

/// Missing exports are warnings unless `--deny-dropped-exports` makes them
/// errors, which fail the run after writing every `api.json`.
#[test]
fn deny_dropped_exports_fails_a_run_with_exports_missing_from_api_json() {
    let dir = TempDir::new().unwrap();
    let repo = write_repo(
        dir.path(),
        "foo",
        "export declare namespace N { interface I { a: string; } }\n\
         export declare const ok: number;\n",
    );
    let out = dir.path().join("out");
    let run = |args: &[&str]| {
        let output = Command::new(env!("CARGO_BIN_EXE_tsdiff"))
            .arg("get-local-api")
            .arg("--repo-root")
            .arg(&repo)
            .arg("--output")
            .arg(&out)
            .args(args)
            .output()
            .unwrap();
        (output.status, String::from_utf8(output.stderr).unwrap())
    };
    let summary = "health: 1 package, 1 export, 0 extracted as `any` (0.0%; at most 50.0% \
                   allowed), 0 unsupported nodes, 1 export missing from api.json\n";

    let (status, stderr) = run(&[]);
    assert!(status.success(), "{stderr}");
    assert!(
        stderr.contains("  warn foo: 1 export missing from api.json: `N` (namespace)\n"),
        "{stderr}"
    );
    assert!(stderr.ends_with(summary), "{stderr}");

    std::fs::remove_dir_all(&out).unwrap();
    let (status, stderr) = run(&["--deny-dropped-exports"]);
    assert!(!status.success(), "{stderr}");
    assert!(
        stderr.contains("  error foo: 1 export missing from api.json: `N` (namespace)\n"),
        "{stderr}"
    );
    assert!(stderr.contains(summary), "{stderr}");
    assert!(
        stderr.contains(
            "1 export of the declarations is missing from api.json (listed above), which \
             --deny-dropped-exports forbids."
        ),
        "{stderr}"
    );
    assert!(out.join("foo/dist/api.json").is_file());
}

#[tokio::test]
async fn extract_packages_writes_compare_layout_and_self_diffs_clean() {
    let pkgs_tmp = TempDir::new().unwrap();
    let entries = vec![
        write_pkg(
            pkgs_tmp.path(),
            "@fix/button",
            "export interface ButtonProps { isDisabled?: boolean; }\n",
        ),
        write_pkg(
            pkgs_tmp.path(),
            "@fix/toggle",
            "export interface ToggleProps { isSelected?: boolean; }\n",
        ),
    ];

    let out = TempDir::new().unwrap();
    extract_packages(&entries, &opts(out.path()))
        .await
        .unwrap_or_else(|e| panic!("{e:#}"));

    // Layout: <out>/<name>/dist/api.json + <out>/<name>/package.json
    assert!(out.path().join("@fix/button/dist/api.json").exists());
    assert!(out.path().join("@fix/button/package.json").exists());

    // Extract-vs-itself must diff clean through the real differ.
    let pairs = discover_pairs(out.path(), out.path()).unwrap();
    assert_eq!(pairs.len(), 2);
    for p in &pairs {
        let d = diff_package(&p.package_name, &p.base, &p.branch, true);
        assert!(
            d.diffs.is_empty(),
            "self-diff for {} should be empty",
            p.package_name
        );
    }
}

#[tokio::test]
async fn extract_packages_errors_on_empty_unless_allowed() {
    let out = TempDir::new().unwrap();
    let opts = ExtractOpts {
        check_build_freshness: false,
        allow_empty: false,
        ..opts(out.path())
    };
    assert!(extract_packages(&[], &opts).await.is_err());
    let opts_ok = ExtractOpts {
        allow_empty: true,
        ..opts
    };
    assert!(extract_packages(&[], &opts_ok).await.is_ok());
}

/// A declared-but-missing types entry is a legitimate skip normally (the
/// package may simply not be built yet), but under `check_build_freshness`
/// it's the most severe form of "build overdue" — it must bail loudly
/// instead of silently dropping the package from both sides of the diff.
#[tokio::test]
async fn extract_packages_freshness_bails_on_missing_declared_types() {
    // Declared by `types`, and by an `exports` `types` condition.
    for manifest in [
        r#"{"name":"@fix/incomplete","types":"dist/types/index.d.ts"}"#,
        r#"{"name":"@fix/incomplete","exports":{".":{"types":"./dist/types/index.d.ts","import":"./dist/index.mjs"}}}"#,
    ] {
        let pkgs_tmp = TempDir::new().unwrap();
        let dir = pkgs_tmp.path().join("@fix/incomplete");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("package.json"), manifest).unwrap();
        // Deliberately do NOT write dist/types/index.d.ts: the types entry is
        // declared in package.json, but the build never produced the file.
        let entries = vec![PackageEntry {
            name: "@fix/incomplete".to_string(),
            dir,
            private: false,
        }];

        let out = TempDir::new().unwrap();
        let result = extract_packages(
            &entries,
            &ExtractOpts {
                check_build_freshness: true,
                ..opts(out.path())
            },
        )
        .await;

        let err = result.expect_err(
            "expected extract_packages to bail on a missing declared types entry under freshness checking",
        );
        assert_eq!(
            err.to_string(),
            "Build incomplete for @fix/incomplete: its declaration file `dist/types/index.d.ts` does not exist. Run `the repo's build` before extracting.",
            "{manifest}"
        );
    }
}

/// A package that exports only subpaths, as `@spectrum-icons/*` do, has no
/// entry to extract. That isn't an incomplete build, so freshness checking
/// skips it rather than failing the run.
#[tokio::test]
async fn extract_packages_freshness_skips_a_package_without_a_root_export() {
    let pkgs_tmp = TempDir::new().unwrap();
    let dir = pkgs_tmp.path().join("@fix/icons");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("package.json"),
        r#"{"name":"@fix/icons","exports":{"./package.json":"./package.json","./*":{"types":"./*.d.ts","require":"./*.js"}}}"#,
    )
    .unwrap();
    std::fs::write(
        dir.join("Add.d.ts"),
        "export default function Add(): void;\n",
    )
    .unwrap();
    let entries = vec![PackageEntry {
        name: "@fix/icons".to_string(),
        dir,
        private: false,
    }];

    let out = TempDir::new().unwrap();
    extract_packages(
        &entries,
        &ExtractOpts {
            check_build_freshness: true,
            ..opts(out.path())
        },
    )
    .await
    .unwrap_or_else(|e| panic!("{e:#}"));
    assert!(!out.path().join("@fix/icons").exists());
}

/// A package's entry resolves as `import "<package>"` would, so the
/// declaration file next to an `exports` target is the entry.
#[tokio::test]
async fn extract_packages_resolves_the_entry_as_an_import_would() {
    let pkgs_tmp = TempDir::new().unwrap();
    let dir = pkgs_tmp.path().join("@fix/sibling");
    std::fs::create_dir_all(dir.join("dist")).unwrap();
    std::fs::write(
        dir.join("package.json"),
        r#"{"name":"@fix/sibling","exports":{".":"./dist/index.js"}}"#,
    )
    .unwrap();
    std::fs::write(
        dir.join("dist/index.d.ts"),
        "export interface SiblingProps { a?: number; }\n",
    )
    .unwrap();
    let entries = vec![PackageEntry {
        name: "@fix/sibling".to_string(),
        dir,
        private: false,
    }];

    let out = TempDir::new().unwrap();
    extract_packages(&entries, &opts(out.path()))
        .await
        .unwrap_or_else(|e| panic!("{e:#}"));

    let api = std::fs::read_to_string(out.path().join("@fix/sibling/dist/api.json"))
        .expect("the package was skipped");
    let v: Value = serde_json::from_str(&api).unwrap();
    assert_eq!(v["exports"]["SiblingProps"]["type"], "interface", "{api}");
}

/// `get-published-api` points each `PackageEntry::dir` at an install's
/// `node_modules/<name>`, outside the repo. A bare cross-package import
/// (`import {DepType} from '@fix/dep'`) must resolve from that install root,
/// neither failing nor resolving against the repo's own `node_modules`.
///
/// Both packages exist only inside a throwaway install root, so a resolved
/// `DepType` can only have come from there.
#[tokio::test]
async fn extract_published_style_cross_package_resolves() {
    let install = TempDir::new().unwrap();
    let entries = write_published_install(install.path());

    let out = TempDir::new().unwrap();
    extract_packages(&entries, &opts(out.path()))
        .await
        .unwrap_or_else(|e| panic!("failed on a published-style install layout: {e:#}"));

    let dep_api = out.path().join("@fix/dep/dist/api.json");
    let main_api = out.path().join("@fix/main/dist/api.json");
    assert!(dep_api.exists(), "missing {}", dep_api.display());
    assert!(main_api.exists(), "missing {}", main_api.display());

    // Both packages must also self-diff clean through the real differ.
    let pairs = discover_pairs(out.path(), out.path()).unwrap();
    assert_eq!(pairs.len(), 2);
    for p in &pairs {
        let d = diff_package(&p.package_name, &p.base, &p.branch, true);
        assert!(
            d.diffs.is_empty(),
            "self-diff for {} should be empty",
            p.package_name
        );
    }

    // The crux: `MainProps.dep` must reference or inline `DepType`, not
    // come back as `any`.
    let main_json = std::fs::read_to_string(&main_api).unwrap();
    let v: Value = serde_json::from_str(&main_json).unwrap();
    let dep_value = &v["exports"]["MainProps"]["properties"]["dep"]["value"];
    let dep_value_str = serde_json::to_string_pretty(dep_value).unwrap();
    let has_x_and_y_props = dep_value
        .get("properties")
        .map(|p| p.get("x").is_some() && p.get("y").is_some())
        .unwrap_or(false);
    assert_ne!(
        dep_value["type"], "any",
        "MainProps.dep resolved to `any` instead of DepType:\n{main_json}"
    );
    assert!(
        dep_value_str.contains("DepType") || has_x_and_y_props,
        "MainProps.dep neither references nor inlines DepType:\n{main_json}"
    );
}

/// A published-tarball install under `install`: `node_modules/@fix/dep`, and
/// `node_modules/@fix/main`, whose `MainProps.dep` imports `DepType` from
/// `@fix/dep` by bare specifier.
fn write_published_install(install: &Path) -> Vec<PackageEntry> {
    write_install(
        install,
        &[
            ("@fix/dep", "export interface DepType { x: number; y: number; }\n"),
            (
                "@fix/main",
                "import {DepType} from '@fix/dep';\nexport interface MainProps { dep: DepType; label: string; }\n",
            ),
        ],
    )
}

/// `(name, index.d.ts)` packages installed under `install/node_modules`.
fn write_install(install: &Path, packages: &[(&str, &str)]) -> Vec<PackageEntry> {
    packages
        .iter()
        .map(|(name, dts)| {
            let dir = install.join("node_modules").join(name);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(
                dir.join("package.json"),
                format!(r#"{{"name":"{name}","types":"index.d.ts"}}"#),
            )
            .unwrap();
            std::fs::write(dir.join("index.d.ts"), dts).unwrap();
            PackageEntry {
                name: name.to_string(),
                dir,
                private: false,
            }
        })
        .collect()
}

/// A package whose declarations import from `react` and `react-dom`, as most
/// of react-spectrum's do.
const USES_REACT: (&str, &str) = (
    "@fix/ui",
    "import React, {ReactNode} from 'react';\n\
     import type {Root} from 'react-dom/client';\n\
     export interface Props { children: ReactNode; node: React.ReactElement; }\n\
     export declare function mount(): Root;\n",
);

/// Writes `(package, file, text)` files under `install/node_modules`.
fn write_files(install: &Path, files: &[(&str, &str, &str)]) {
    for (package, file, text) in files {
        let path = install.join("node_modules").join(package).join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
}

/// Extracts `name` from `install` as `get-published-api` does after
/// installing, returning its `api.json` or the run's error.
async fn extract_from_install(install: &Path, name: &str) -> Result<String, String> {
    let out = TempDir::new().unwrap();
    get_published::extract_installed(
        &RepoConfig::load(install, None).unwrap(),
        &[name.to_string()],
        &install.join("node_modules"),
        out.path(),
        false,
        HealthChecks::default(),
    )
    .await
    .map_err(|e| format!("{e:#}"))?;
    Ok(std::fs::read_to_string(out.path().join(name).join("dist/api.json")).unwrap())
}

/// `get-published-api` installs the `pinnedPeers` (react-spectrum's are
/// `react`, `react-dom` and their `@types`) beside the tarballs, but no
/// declarations of theirs are read: `react` ships none, and `@types` packages
/// aren't followed. Names imported from them stay plain identifiers, so the
/// output is the same at any React version, or with only the `@types`
/// packages installed, whatever their files hold.
#[tokio::test]
async fn react_peers_extract_the_same_at_any_version_or_from_types_alone() {
    let react_19: &[(&str, &str, &str)] = &[
        (
            "react",
            "package.json",
            r#"{"name":"react","version":"19.1.0","exports":{".":{"react-server":"./react.react-server.js","default":"./index.js"}}}"#,
        ),
        ("react", "index.js", ""),
        (
            "react-dom",
            "package.json",
            r#"{"name":"react-dom","version":"19.1.0","exports":{".":"./index.js","./client":"./client.js"}}"#,
        ),
        ("react-dom", "client.js", ""),
        (
            "@types/react",
            "package.json",
            r#"{"name":"@types/react","types":"index.d.ts"}"#,
        ),
        (
            "@types/react",
            "index.d.ts",
            "export type ReactNode = string;\n",
        ),
        (
            "@types/react-dom",
            "package.json",
            r#"{"name":"@types/react-dom","types":"index.d.ts"}"#,
        ),
        (
            "@types/react-dom",
            "client.d.ts",
            "export interface Root {}\n",
        ),
    ];
    let react_17: &[(&str, &str, &str)] = &[
        (
            "react",
            "package.json",
            r#"{"name":"react","version":"17.0.2","main":"index.js"}"#,
        ),
        ("react", "index.js", ""),
        (
            "react-dom",
            "package.json",
            r#"{"name":"react-dom","version":"17.0.2","main":"index.js"}"#,
        ),
        ("react-dom", "index.js", ""),
    ];
    let unreadable_types_only: &[(&str, &str, &str)] = &[
        ("@types/react", "package.json", "not json"),
        ("@types/react", "index.d.ts", "export type {"),
        ("@types/react-dom", "package.json", "not json"),
        ("@types/react-dom", "client.d.ts", "export type {"),
    ];
    let mut outputs = Vec::new();
    for peers in [react_19, react_17, unreadable_types_only] {
        let install = TempDir::new().unwrap();
        write_install(install.path(), &[USES_REACT]);
        write_files(install.path(), peers);
        outputs.push(
            extract_from_install(install.path(), USES_REACT.0)
                .await
                .unwrap_or_else(|e| panic!("{e}")),
        );
    }

    for output in &outputs[1..] {
        assert_eq!(&outputs[0], output);
    }
    let v: Value = serde_json::from_str(&outputs[0]).unwrap();
    assert_eq!(
        v["exports"]["Props"]["properties"]["children"]["value"],
        json!({"type": "identifier", "name": "ReactNode"})
    );
    assert_eq!(
        v["exports"]["mount"]["return"],
        json!({"type": "identifier", "name": "Root"})
    );
}

/// What the peers' presence and versions can change: a package fails to
/// extract when it imports a peer installed neither as itself nor as its
/// `@types` package, or a subpath the installed version's `exports` doesn't
/// list.
#[tokio::test]
async fn react_peer_imports_fail_when_not_installed_or_not_exported() {
    let install = TempDir::new().unwrap();
    write_install(install.path(), &[USES_REACT]);
    let err = extract_from_install(install.path(), USES_REACT.0)
        .await
        .unwrap_err();
    assert!(
        err.contains("cannot resolve `react` from")
            && err.contains("package `react` is not installed"),
        "{err}"
    );

    write_files(
        install.path(),
        &[
            ("react", "package.json", r#"{"name":"react"}"#),
            (
                "react-dom",
                "package.json",
                r#"{"name":"react-dom","exports":{".":"./index.js"}}"#,
            ),
        ],
    );
    let err = extract_from_install(install.path(), USES_REACT.0)
        .await
        .unwrap_err();
    assert!(
        err.contains("cannot resolve `react-dom/client` from")
            && err.contains("`exports` does not export `./client`"),
        "{err}"
    );
}

/// ts-doc's ids embed each declaration's absolute file path, so base and
/// branch extracted from different directories would disagree on every id.
/// Extraction rewrites them to `<package>:<Name>`.
#[tokio::test]
async fn extract_packages_link_ids_do_not_depend_on_the_checkout_dir() {
    let mut outputs = Vec::new();
    for _ in 0..2 {
        let install = TempDir::new().unwrap();
        let out = TempDir::new().unwrap();
        extract_packages(&write_published_install(install.path()), &opts(out.path()))
            .await
            .unwrap_or_else(|e| panic!("{e:#}"));
        outputs.push(std::fs::read_to_string(out.path().join("@fix/main/dist/api.json")).unwrap());
    }

    assert_eq!(outputs[0], outputs[1]);
    let v: Value = serde_json::from_str(&outputs[0]).unwrap();
    assert_eq!(v["exports"]["MainProps"]["id"], "@fix/main:MainProps");
    assert_eq!(
        v["exports"]["MainProps"]["properties"]["dep"]["value"]["id"],
        "@fix/dep:DepType"
    );
    assert!(
        v["links"].get("@fix/dep:DepType").is_some(),
        "{}",
        outputs[0]
    );
}

/// The CLI passes relative paths: `--repo-root .` (CI uses `..`), which makes
/// every package dir relative, and a relative `--output` (default
/// `dist/branch-api`). Extraction must cope with both.
///
/// The test runs from the crate dir, and everything it writes lives under the
/// gitignored `target/`.
#[tokio::test]
async fn extract_packages_works_with_relative_cli_paths() {
    let rel = PathBuf::from(format!("target/reltest-extract-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&rel);
    let entry = write_pkg(
        &rel.join("pkgs"),
        "@fix/relthing",
        "export interface RelThing { a: number; }\n",
    );
    let out = rel.join("out");
    let result = extract_packages(&[entry], &opts(&out)).await;

    let produced = out.join("@fix/relthing/dist/api.json");
    let produced_exists = produced.exists();
    let _ = std::fs::remove_dir_all(&rel); // clean up regardless of outcome

    result.unwrap_or_else(|e| panic!("{e:#}"));
    assert!(
        produced_exists,
        "expected api.json at {}",
        produced.display()
    );
}

/// `tsc` spells a type from a module that isn't imported as an
/// `import("react").Foo` type query, and one that is as `React.Foo` behind an
/// import. Both must come back as real component types, never `any`, or every
/// prop of the component is silently dropped.
#[tokio::test]
async fn import_type_queries_survive_extraction() {
    let decl = |ty: &str, name: &str| {
        format!(
            "export interface P {{ a?: number }}\n\
             export declare const {name}: {ty}.ForwardRefExoticComponent<P & {ty}.RefAttributes<HTMLDivElement>>;\n"
        )
    };
    let pkgs_tmp = TempDir::new().unwrap();
    write_stub(pkgs_tmp.path(), "react");
    let entries = vec![
        write_pkg(
            pkgs_tmp.path(),
            "@fix/query",
            &decl("import(\"react\")", "Query"),
        ),
        write_pkg(
            pkgs_tmp.path(),
            "@fix/namespace",
            &format!(
                "import type * as React from 'react';\n{}",
                decl("React", "Namespace")
            ),
        ),
    ];

    let out = TempDir::new().unwrap();
    extract_packages(&entries, &opts(out.path()))
        .await
        .unwrap_or_else(|e| panic!("{e:#}"));

    for (package, name) in [("@fix/query", "Query"), ("@fix/namespace", "Namespace")] {
        let api = std::fs::read_to_string(out.path().join(package).join("dist/api.json")).unwrap();
        let v: Value = serde_json::from_str(&api).unwrap();
        let node = &v["exports"][name];
        assert_ne!(node["type"], "any", "{package} was erased to `any`: {node}");
        assert!(
            node.to_string().contains("ForwardRefExoticComponent"),
            "{package} lost its component type: {node}"
        );
    }
}

/// The full pipeline for a forwardRef component as `tsc` emits it when the
/// source has no `React` binding in scope: `.d.ts` with `import("react")`
/// type queries -> `api.json` -> component normalization -> rendered diff.
/// The props must reach the diff text; a type query erased to `any` would
/// drop them while the extraction still succeeded.
#[tokio::test]
async fn forward_ref_component_props_survive_from_dts_to_diff_output() {
    let component_dts = |extra_prop: &str| {
        format!(
            "export interface ButtonProps {{ isDisabled?: boolean; {extra_prop} }}\n\
             export declare const Button: import(\"react\").ForwardRefExoticComponent<\
             ButtonProps & import(\"react\").RefAttributes<HTMLButtonElement>>;\n"
        )
    };

    // Extract the same package twice: once as-is, once with an added prop.
    let mut out_dirs = Vec::new();
    let mut pkg_tmps = Vec::new();
    for dts in [component_dts(""), component_dts("isFoo?: boolean;")] {
        let pkgs_tmp = TempDir::new().unwrap();
        write_stub(pkgs_tmp.path(), "react");
        let entries = vec![write_pkg(pkgs_tmp.path(), "@fix/button", &dts)];
        let out = TempDir::new().unwrap();
        extract_packages(&entries, &opts(out.path()))
            .await
            .unwrap_or_else(|e| panic!("{e:#}"));
        out_dirs.push(out);
        pkg_tmps.push(pkgs_tmp);
    }

    // The emitted api.json must not have collapsed the component to `any`.
    let api_json =
        std::fs::read_to_string(out_dirs[0].path().join("@fix/button/dist/api.json")).unwrap();
    let parsed: serde_json::Value = serde_json::from_str(&api_json).unwrap();
    assert_ne!(
        parsed["exports"]["Button"]["type"], "any",
        "the import() type query was erased: {api_json}"
    );

    let pairs = discover_pairs(out_dirs[0].path(), out_dirs[1].path()).unwrap();
    assert_eq!(pairs.len(), 1);
    let diff = diff_package(
        &pairs[0].package_name,
        &pairs[0].base,
        &pairs[0].branch,
        true,
    );

    let button = diff
        .diffs
        .iter()
        .find(|d| d.qualified_name == "@fix/button:Button")
        .unwrap_or_else(|| {
            panic!(
                "Button missing from the report: {:?}",
                diff.diffs
                    .iter()
                    .map(|d| &d.qualified_name)
                    .collect::<Vec<_>>()
            )
        });

    assert!(
        !button.diff_text.contains("UNTYPED"),
        "Button lost its type:\n{}",
        button.diff_text
    );
    assert!(
        button.diff_text.contains("isFoo"),
        "the added prop should reach the diff:\n{}",
        button.diff_text
    );
    // The untouched prop proves props were really collected, not just the one
    // that changed.
    assert!(
        button.diff_text.contains("isDisabled"),
        "existing props should be rendered as context:\n{}",
        button.diff_text
    );
}

/// Every file under `dir`, by its path relative to `dir`.
fn read_tree(dir: &Path) -> BTreeMap<PathBuf, String> {
    let mut files = BTreeMap::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(next) = pending.pop() {
        for entry in std::fs::read_dir(&next).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                pending.push(path);
            } else {
                let contents = std::fs::read_to_string(&path).unwrap();
                files.insert(path.strip_prefix(dir).unwrap().to_path_buf(), contents);
            }
        }
    }
    files
}

/// Workers take packages in whatever order they free up, and each keeps its
/// own resolver cache, so two runs spread the packages differently. The
/// bytes written must not change.
#[tokio::test]
async fn extract_packages_writes_the_same_bytes_every_run() {
    let packages: Vec<(String, String)> = (0..12)
        .map(|i| {
            let dts = match i {
                0 => "export interface T0 { v: number; }\n".to_string(),
                _ => format!(
                    "import {{ T{p} }} from '@fix/p{p}';\nexport interface T{i} {{ prev: T{p}; }}\n",
                    p = i - 1
                ),
            };
            (format!("@fix/p{i}"), dts)
        })
        .collect();
    let install = TempDir::new().unwrap();
    let entries = write_install(
        install.path(),
        &packages
            .iter()
            .map(|(name, dts)| (name.as_str(), dts.as_str()))
            .collect::<Vec<_>>(),
    );

    let mut trees = Vec::new();
    for _ in 0..2 {
        let out = TempDir::new().unwrap();
        extract_packages(&entries, &opts(out.path()))
            .await
            .unwrap_or_else(|e| panic!("{e:#}"));
        trees.push(read_tree(out.path()));
    }

    assert_eq!(trees[0].len(), 2 * entries.len());
    assert!(
        trees[0][Path::new("@fix/p11/dist/api.json")].contains("\"@fix/p10:T10\""),
        "{:#?}",
        trees[0]
    );
    assert_eq!(trees[0], trees[1]);
}

/// Set in a child process to the test it runs.
const CASE: &str = "TSDIFF_EXTRACT_CASE";
const START: &str = "<<<tsdiff-extract-outcome>>>";
const END: &str = "<<<end-tsdiff-extract-outcome>>>";

/// A package name and its `dist/types` files.
type Package<'a> = (&'a str, &'a [(&'a str, &'a str)]);

const BEFORE: Package<'static> = (
    "@fix/before",
    &[("index.d.ts", "export interface Before { a: string; }")],
);
const AFTER: Package<'static> = (
    "@fix/after",
    &[("index.d.ts", "export interface After { a: string; }")],
);

/// `X` reached through an `export *` cycle between `a` and `b`, which on its
/// own ts-doc's pinned rev follows until the stack overflows.
const STAR_CYCLE: Package<'static> = (
    "@fix/star-cycle",
    &[
        ("index.d.ts", "export { X } from './a';"),
        ("a.d.ts", "export * from './b';\nexport * from './c';"),
        ("b.d.ts", "export * from './a';"),
        ("c.d.ts", "export interface X { x: string; }"),
    ],
);

/// `X` re-exported around a loop that never reaches a declaration.
const NAMED_CYCLE: Package<'static> = (
    "@fix/named-cycle",
    &[
        ("index.d.ts", "export { X } from './a';"),
        ("a.d.ts", "export { X } from './b';"),
        ("b.d.ts", "export { X } from './a';"),
    ],
);

/// Extracts `packages` from a temp repo as `{error, written}`: the run's
/// error, if any, and each `api.json` written, by package name.
async fn extract_repo(packages: &[Package<'_>], allow_failures: bool) -> Value {
    let repo = TempDir::new().unwrap();
    let entries: Vec<_> = packages
        .iter()
        .map(|(name, files)| write_pkg_files(repo.path(), name, files))
        .collect();
    let out = TempDir::new().unwrap();
    let result = extract_packages(
        &entries,
        &ExtractOpts {
            allow_failures,
            ..opts(out.path())
        },
    )
    .await;
    let written: serde_json::Map<String, Value> = entries
        .iter()
        .filter_map(|entry| {
            let api = std::fs::read_to_string(out.path().join(&entry.name).join("dist/api.json"));
            Some((
                entry.name.clone(),
                serde_json::from_str(&api.ok()?).unwrap(),
            ))
        })
        .collect();
    json!({ "error": result.err().map(|e| format!("{e:#}")), "written": written })
}

/// [`extract_repo`], run in a child process that runs only `test`, so a
/// stack overflow from a regressed cycle check fails `test` rather than
/// aborting this binary.
async fn isolated(test: &str, packages: &[Package<'_>], allow_failures: bool) -> Value {
    if std::env::var(CASE).as_deref() == Ok(test) {
        println!(
            "{START}{}{END}",
            extract_repo(packages, allow_failures).await
        );
        std::io::stdout().flush().unwrap();
        std::process::exit(0);
    }
    let child = Command::new(std::env::current_exe().unwrap())
        .args([test, "--exact", "--nocapture", "--test-threads=1"])
        .env(CASE, test)
        .output()
        .unwrap();
    assert!(
        child.status.success(),
        "{test} crashed ({}):\n{}",
        child.status,
        String::from_utf8_lossy(&child.stderr)
    );
    let stdout = String::from_utf8_lossy(&child.stdout);
    let printed = stdout
        .split_once(START)
        .and_then(|(_, rest)| rest.split_once(END))
        .unwrap_or_else(|| panic!("{test} printed no outcome:\n{stdout}"))
        .0;
    serde_json::from_str(printed).unwrap()
}

/// The packages an [`extract_repo`] outcome wrote, sorted.
fn written(outcome: &Value) -> Vec<&str> {
    let mut names: Vec<_> = outcome["written"]
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    names.sort_unstable();
    names
}

#[tokio::test]
async fn export_star_cycle_package_extracts() {
    let outcome = isolated(
        "export_star_cycle_package_extracts",
        &[BEFORE, STAR_CYCLE, AFTER],
        false,
    )
    .await;
    assert_eq!(outcome["error"], Value::Null, "{outcome:#}");
    assert_eq!(
        written(&outcome),
        ["@fix/after", "@fix/before", "@fix/star-cycle"]
    );
    assert_eq!(
        outcome["written"]["@fix/star-cycle"]["exports"]["X"]["id"], "@fix/star-cycle:X",
        "{outcome:#}"
    );
}

#[tokio::test]
async fn named_reexport_cycle_fails_only_its_package_under_allow_failures() {
    let outcome = isolated(
        "named_reexport_cycle_fails_only_its_package_under_allow_failures",
        &[BEFORE, NAMED_CYCLE, AFTER],
        true,
    )
    .await;
    assert_eq!(outcome["error"], Value::Null, "{outcome:#}");
    assert_eq!(written(&outcome), ["@fix/after", "@fix/before"]);
}

#[tokio::test]
async fn named_reexport_cycle_fails_a_strict_run_naming_its_package() {
    let outcome = isolated(
        "named_reexport_cycle_fails_a_strict_run_naming_its_package",
        &[BEFORE, NAMED_CYCLE, AFTER],
        false,
    )
    .await;
    assert_eq!(
        outcome["error"],
        "extracting @fix/named-cycle: circular re-export: \
         dist/types/a.d.ts:X → dist/types/b.d.ts:X → dist/types/a.d.ts:X",
        "{outcome:#}"
    );
}
