use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::{json, Value};
use tempfile::TempDir;
use tsdiff::differ::{diff_package, discover_pairs};
use tsdiff::extract::{
    extract_packages, run_ts_doc, ts_doc_available, ExtractOpts, Extractor, PackageEntry,
};

/// The default extractor's toolchain root. Nothing exists there, so a test
/// fails if that extractor consults it.
const NO_TOOLCHAIN: &str = "/nonexistent/tsdiff-toolchain";

fn repo_root() -> PathBuf {
    // Nearest ancestor of the crate dir holding `.git`, so moving the crate
    // within the monorepo doesn't break these tests.
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .find(|p| p.join(".git").exists())
        .expect("no `.git` ancestor above the crate directory")
        .to_path_buf()
}

/// `repo_root()` expressed relative to the crate dir, which is the working
/// directory for a test run.
///
/// The point of the test below is that a *relative* root works, so this must
/// stay relative rather than just using `repo_root()` — but the depth is
/// derived rather than written down, because a hardcoded `..` silently became
/// wrong the moment the crate moved under `packages/dev/`.
fn relative_repo_root() -> PathBuf {
    let crate_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let depth = crate_dir
        .strip_prefix(repo_root())
        .expect("crate dir must live under the repo root")
        .components()
        .count();
    if depth == 0 {
        return PathBuf::from(".");
    }
    std::iter::repeat_n("..", depth).collect()
}

/// The default extractor, plus parcel3 where its toolchain is installed.
fn extractors() -> Vec<Extractor> {
    if ts_doc_available(&repo_root()) {
        vec![Extractor::TsDoc, Extractor::Parcel3]
    } else {
        eprintln!("skipping parcel3: parcel3 / @parcel/transformer-ts-doc not installed");
        vec![Extractor::TsDoc]
    }
}

/// Options for `extractor` writing to `out`. parcel3 runs from this repo.
fn opts(extractor: Extractor, out: &Path) -> ExtractOpts {
    let toolchain_root = match extractor {
        Extractor::TsDoc => PathBuf::from(NO_TOOLCHAIN),
        Extractor::Parcel3 => repo_root(),
    };
    ExtractOpts {
        extractor,
        ..ExtractOpts::new(toolchain_root, out.to_path_buf())
    }
}

#[tokio::test]
async fn run_ts_doc_extracts_dts_with_cross_file_link() {
    let root = repo_root();
    if !ts_doc_available(&root) {
        eprintln!("skipping: parcel3 / @parcel/transformer-ts-doc not installed");
        return;
    }

    // Fixture package with a cross-file import.
    let fixture = TempDir::new().unwrap();
    std::fs::write(
        fixture.path().join("events.d.ts"),
        "export interface PressEvent { x: number; y: number; }\n",
    )
    .unwrap();
    std::fs::write(
        fixture.path().join("button.d.ts"),
        "import {PressEvent} from './events';\n\
         export interface ButtonProps {\n\
           variant?: 'primary' | 'secondary';\n\
           onPress?: (e: PressEvent) => void;\n\
         }\n",
    )
    .unwrap();

    let work = TempDir::new().unwrap();
    let json = run_ts_doc(
        &root,
        &root,
        work.path(),
        &fixture.path().join("button.d.ts"),
        "button",
    )
    .await
    .expect("run_ts_doc failed");

    let v: serde_json::Value = serde_json::from_str(&json).unwrap();
    let props = &v["exports"]["ButtonProps"];
    assert_eq!(props["type"], "interface");
    assert_eq!(props["properties"]["variant"]["value"]["type"], "union");
    // The cross-file PressEvent reference resolves to a link ending in ":PressEvent".
    let link_id = props["properties"]["onPress"]["value"]["parameters"][0]["value"]["id"]
        .as_str()
        .unwrap_or("");
    assert!(
        link_id.ends_with(":PressEvent"),
        "unexpected link id: {link_id}"
    );

    // And it deserializes into our model without hitting the Unknown fallback.
    let _api: tsdiff::api_json::ApiJson = serde_json::from_str(&json).unwrap();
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

#[tokio::test]
async fn extract_packages_writes_compare_layout_and_self_diffs_clean() {
    for extractor in extractors() {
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
        extract_packages(&entries, &opts(extractor, out.path()))
            .await
            .unwrap_or_else(|e| panic!("{extractor:?}: {e:#}"));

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
                "{extractor:?}: self-diff for {} should be empty",
                p.package_name
            );
        }
    }
}

#[tokio::test]
async fn extract_packages_errors_on_empty_unless_allowed() {
    let root = repo_root();
    let out = TempDir::new().unwrap();
    let opts = ExtractOpts {
        check_build_freshness: false,
        allow_empty: false,
        ..ExtractOpts::new(root, out.path().to_path_buf())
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
    let pkgs_tmp = TempDir::new().unwrap();
    let dir = pkgs_tmp.path().join("@fix/incomplete");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("package.json"),
        r#"{"name":"@fix/incomplete","types":"dist/types/index.d.ts"}"#,
    )
    .unwrap();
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
            ..opts(Extractor::TsDoc, out.path())
        },
    )
    .await;

    let err = result.expect_err(
        "expected extract_packages to bail on a missing declared types entry under freshness checking",
    );
    assert!(
        err.to_string().contains("Build incomplete"),
        "unexpected error message: {err}"
    );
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
    for extractor in extractors() {
        let install = TempDir::new().unwrap();
        let entries = write_published_install(install.path());

        let out = TempDir::new().unwrap();
        extract_packages(&entries, &opts(extractor, out.path()))
            .await
            .unwrap_or_else(|e| {
                panic!("{extractor:?} failed on a published-style install layout: {e:#}")
            });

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
                "{extractor:?}: self-diff for {} should be empty",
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
            "{extractor:?}: MainProps.dep resolved to `any` instead of DepType:\n{main_json}"
        );
        assert!(
            dep_value_str.contains("DepType") || has_x_and_y_props,
            "{extractor:?}: MainProps.dep neither references nor inlines DepType:\n{main_json}"
        );
    }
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

/// ts-doc's ids embed each declaration's absolute file path, so base and
/// branch extracted from different directories would disagree on every id.
/// Both extractors rewrite them to `<package>:<Name>`.
#[tokio::test]
async fn extract_packages_link_ids_do_not_depend_on_the_checkout_dir() {
    for extractor in extractors() {
        let mut outputs = Vec::new();
        for _ in 0..2 {
            let install = TempDir::new().unwrap();
            let out = TempDir::new().unwrap();
            extract_packages(
                &write_published_install(install.path()),
                &opts(extractor, out.path()),
            )
            .await
            .unwrap_or_else(|e| panic!("{extractor:?}: {e:#}"));
            outputs
                .push(std::fs::read_to_string(out.path().join("@fix/main/dist/api.json")).unwrap());
        }

        assert_eq!(outputs[0], outputs[1], "{extractor:?}");
        let v: Value = serde_json::from_str(&outputs[0]).unwrap();
        assert_eq!(v["exports"]["MainProps"]["id"], "@fix/main:MainProps");
        assert_eq!(
            v["exports"]["MainProps"]["properties"]["dep"]["value"]["id"],
            "@fix/dep:DepType"
        );
        assert!(
            v["links"].get("@fix/dep:DepType").is_some(),
            "{extractor:?}: {}",
            outputs[0]
        );
    }
}

/// The CLI passes relative paths: `--repo-root .` (CI uses `..`), which makes
/// every package dir relative, and a relative `--output` (default
/// `dist/branch-api`). Both extractors must cope. parcel3 runs with its work
/// dir as cwd, so a relative toolchain root once made its `node_modules`
/// symlink loop on itself (ELOOP), and a relative output dir got doubled.
///
/// The test runs from the crate dir, so the repo root is some number of `..`
/// above it, and everything it writes lives under the gitignored `target/`.
#[tokio::test]
async fn extract_packages_works_with_relative_cli_paths() {
    for extractor in extractors() {
        let rel = PathBuf::from(format!(
            "target/reltest-extract-{}-{extractor:?}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&rel);
        let entry = write_pkg(
            &rel.join("pkgs"),
            "@fix/relthing",
            "export interface RelThing { a: number; }\n",
        );
        let out = rel.join("out");
        let toolchain_root = match extractor {
            Extractor::TsDoc => PathBuf::from(NO_TOOLCHAIN),
            Extractor::Parcel3 => relative_repo_root(),
        };
        let result = extract_packages(
            &[entry],
            &ExtractOpts {
                extractor,
                ..ExtractOpts::new(toolchain_root, out.clone())
            },
        )
        .await;

        let produced = out.join("@fix/relthing/dist/api.json");
        let produced_exists = produced.exists();
        let _ = std::fs::remove_dir_all(&rel); // clean up regardless of outcome

        result.unwrap_or_else(|e| panic!("{extractor:?} with relative paths: {e:#}"));
        assert!(
            produced_exists,
            "{extractor:?}: expected api.json at {}",
            produced.display()
        );
    }
}

/// `@parcel/transformer-ts-doc` cannot resolve an `import("react").Foo` type
/// query and erases the whole declaration to `any`, which silently drops every
/// prop of the components `tsc` spells that way. `run_ts_doc` works around it
/// by staging a mirror in which those queries are rewritten to `React.Foo`
/// behind a namespace import.
///
/// This pins that workaround: both spellings must come back as real component
/// types, never `any`.
#[tokio::test]
async fn import_type_queries_survive_extraction() {
    let root = repo_root();
    if !ts_doc_available(&root) {
        return;
    }

    // Must live inside the repo so that `react` resolves from node_modules.
    let fixture = TempDir::new_in(&root).unwrap();
    std::fs::write(
        fixture.path().join("package.json"),
        r#"{"name":"import-query-fixture"}"#,
    )
    .unwrap();

    let decl = |ty: &str, name: &str| {
        format!(
            "export interface P {{ a?: number }}\n\
             export declare const {name}: {ty}.ForwardRefExoticComponent<P & {ty}.RefAttributes<HTMLDivElement>>;\n"
        )
    };

    std::fs::write(
        fixture.path().join("erased.d.ts"),
        decl("import(\"react\")", "Erased"),
    )
    .unwrap();
    std::fs::write(
        fixture.path().join("rewritten.d.ts"),
        format!(
            "import type * as React from 'react';\n{}",
            decl("React", "Rewritten")
        ),
    )
    .unwrap();

    let work = TempDir::new().unwrap();
    let export_of = |file: &str, name: &str| {
        let path = fixture.path().join(format!("{file}.d.ts"));
        let root = root.clone();
        let work = work.path().to_path_buf();
        let name = name.to_string();
        async move {
            let json = run_ts_doc(&root, &root, &work, &path, &name).await.unwrap();
            let v: serde_json::Value = serde_json::from_str(&json).unwrap();
            v["exports"][&name].clone()
        }
    };

    for (file, name) in [("erased", "Erased"), ("rewritten", "Rewritten")] {
        let node = export_of(file, name).await;
        assert_ne!(
            node["type"], "any",
            "{file}.d.ts was erased to `any` by the transformer: {node}"
        );
        assert!(
            serde_json::to_string(&node)
                .unwrap()
                .contains("ForwardRefExoticComponent"),
            "{file}.d.ts lost its component type: {node}"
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
        extract_packages(&entries, &opts(Extractor::TsDoc, out.path()))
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
        extract_packages(&entries, &opts(Extractor::TsDoc, out.path()))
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
            ..opts(Extractor::TsDoc, out.path())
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
