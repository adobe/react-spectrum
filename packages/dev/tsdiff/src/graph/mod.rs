//! Loads, rewrites, resolves, and packages declaration-file graphs for ts-doc.

mod cycles;
mod enums;
mod export_assignments;
mod implicit_exports;
mod json;
mod namespace_exports;
mod namespaces;
mod own_name_exports;
mod reexports;
mod resolve;
mod rewrite;
mod syntax;
mod synthetic;

use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use swc_core::ecma::atoms::Atom;
use ts_doc::{AssetId, BundleGraph, API};

pub use resolve::Resolution;
pub(crate) use resolve::Resolver;
pub use syntax::SYNTAX_MARKER;
pub use synthetic::Packaged;

// ts-doc only parses `.d.ts` paths as declarations; `.d.mts`/`.d.cts` use this virtual suffix.
const VIRTUAL_NAME: &str = "__tsdiff_virtual__.d.ts";

#[derive(Debug, Clone, Default)]
pub struct GraphOptions {
    /// Base directory for diagnostic paths; defaults to the entry file's directory.
    pub display_root: Option<PathBuf>,
}

struct Asset {
    api: API,
    resolutions: HashMap<String, AssetId>,
    specifier_access: HashMap<Atom, Atom>,
    display: String,
}

pub struct TsdiffGraph {
    assets: Vec<Asset>,
    warnings: Vec<String>,
    helpers: Vec<synthetic::Helper>,
    bases: HashSet<Atom>,
    export_access: Vec<(Atom, Atom)>,
}

impl TsdiffGraph {
    pub fn load(entry: &Path, options: &GraphOptions) -> Result<Self> {
        let entry = entry
            .canonicalize()
            .with_context(|| format!("cannot read {}", entry.display()))?;
        let name = entry.file_name().and_then(OsStr::to_str).unwrap_or("");
        if !resolve::is_declaration_file(name) {
            bail!("{} is not a declaration file", entry.display());
        }
        let display_root = match &options.display_root {
            Some(root) => root.canonicalize().unwrap_or_else(|_| root.clone()),
            None => entry.parent().map(Path::to_path_buf).unwrap_or_default(),
        };
        let mut loader = Loader {
            resolver: Resolver::new(),
            display_root,
            ids: HashMap::new(),
            paths: Vec::new(),
            warnings: Vec::new(),
            helpers: Vec::new(),
            bases: HashSet::new(),
        };
        loader.intern(entry);
        let mut assets = Vec::new();
        while assets.len() < loader.paths.len() {
            let asset = loader.read(assets.len())?;
            assets.push(asset);
        }
        let mut warnings = loader.warnings;
        reexports::flatten(&mut assets, &mut warnings);
        namespaces::expand(&mut assets);
        reexports::check_references(&assets, &mut warnings)?;
        cycles::break_cycles(&mut assets);
        let export_access = reexports::specifier_access(&assets);
        Ok(TsdiffGraph {
            assets,
            warnings,
            helpers: loader.helpers,
            bases: loader.bases,
            export_access,
        })
    }

    pub fn warnings(&self) -> &[String] {
        &self.warnings
    }

    pub fn package(&self) -> Packaged {
        let output = ts_doc::package(self);
        let mut packaged = Packaged::new(output, &self.helpers, &self.bases);
        packaged.set_export_access(&self.export_access);
        packaged
    }
}

impl BundleGraph for TsdiffGraph {
    fn entry(&self) -> AssetId {
        0
    }

    fn api(&self, asset: AssetId) -> &API {
        &self.assets[asset].api
    }

    fn resolve(&self, asset: AssetId, specifier: &str) -> Option<AssetId> {
        self.assets[asset].resolutions.get(specifier).copied()
    }
}

struct Loader {
    resolver: Resolver,
    display_root: PathBuf,
    ids: HashMap<PathBuf, AssetId>,
    paths: Vec<PathBuf>,
    warnings: Vec<String>,
    helpers: Vec<synthetic::Helper>,
    bases: HashSet<Atom>,
}

impl Loader {
    fn intern(&mut self, path: PathBuf) -> AssetId {
        if let Some(&id) = self.ids.get(&path) {
            return id;
        }
        let id = self.paths.len();
        self.ids.insert(path.clone(), id);
        self.paths.push(path);
        id
    }

    fn display(&self, path: &Path) -> String {
        path.strip_prefix(&self.display_root)
            .unwrap_or(path)
            .display()
            .to_string()
    }

    fn read(&mut self, id: AssetId) -> Result<Asset> {
        let path = self.paths[id].clone();
        let display = self.display(&path);
        let Some(path_str) = path.to_str() else {
            bail!("{display}: tsdiff only reads UTF-8 paths");
        };
        if path.file_name() == Some(OsStr::new(VIRTUAL_NAME)) {
            bail!("{display}: tsdiff reserves the file name {VIRTUAL_NAME}");
        }
        let code = fs::read_to_string(&path).with_context(|| format!("cannot read {display}"))?;
        let prepared = rewrite::prepare(&display, &code, id)?;
        self.warnings.extend(prepared.warnings);
        self.bases
            .extend(prepared.bases.iter().map(|name| Atom::from(name.as_str())));
        let parse_path = if path_str.ends_with(".d.ts") {
            path_str.to_string()
        } else {
            format!("{path_str}/{VIRTUAL_NAME}")
        };
        self.helpers.extend(
            prepared
                .helpers
                .into_iter()
                .map(|helper| synthetic::Helper {
                    id: format!("{parse_path}:{}", helper.name).into(),
                    keeps_description: helper.keeps_description,
                }),
        );
        let mut api = ts_doc::parse(Path::new(&parse_path), prepared.code);
        rewrite::restore_aliases(&mut api, &prepared.aliases);
        if let Some(prefix) = &prepared.syntax_prefix {
            syntax::canonicalize(&mut api, prefix);
        }
        rewrite::fold_overloads(&mut api, &parse_path, &prepared.overloads);
        rewrite::restore_index_signatures(&mut api, &prepared.index_signatures);
        rewrite::restore_static_members(&mut api, &prepared.instance_members);
        syntax::mark_optional_methods(&mut api);
        rewrite::link_specifier_consts(&mut api, &parse_path, &prepared.specifier_consts);
        namespaces::add_dependencies(&mut api);

        let mut resolutions = HashMap::new();
        for specifier in &api.dependencies {
            match self.resolver.resolve(&path, specifier) {
                Resolution::Found(target) => {
                    let target = self.intern(target);
                    resolutions.insert(specifier.to_string(), target);
                }
                Resolution::External => {
                    if api.export_all.contains(specifier) {
                        self.warnings.push(format!(
                            "{display}: `export *` from `{specifier}` isn't followed, because it has no declarations"
                        ));
                    }
                }
                Resolution::Missing(reason) => {
                    bail!("cannot resolve `{specifier}` from {display}: {reason}")
                }
                Resolution::DeclaredMissing(reason) => bail!(
                    "cannot resolve `{specifier}` from {display}: {reason}; provide publish-ready packages with built declarations"
                ),
            }
        }
        self.warnings.extend(self.resolver.take_warnings());
        Ok(Asset {
            api,
            resolutions,
            specifier_access: prepared.export_access.into_iter().collect(),
            display,
        })
    }
}

pub fn decode_syntax(text: String) -> Result<String> {
    if !text.contains(SYNTAX_MARKER) {
        return Ok(text);
    }
    let mut output: json::Json = serde_json::from_str(&text).context("parsing ts-doc output")?;
    syntax::decode(&mut output);
    serde_json::to_string_pretty(&output).context("serializing ts-doc output")
}

/// Strips `VIRTUAL_NAME` from serialized ts-doc output so ids reference the real `.d.mts`/`.d.cts` paths.
pub fn restore_parse_paths(json: &str) -> String {
    json.replace(&format!("/{VIRTUAL_NAME}:"), ":")
}

pub fn resolve_package_entry(package_dir: &Path) -> (Resolution, Vec<String>) {
    let package_dir = match package_dir.canonicalize() {
        Ok(dir) => dir,
        Err(e) => {
            return (
                Resolution::Missing(format!("cannot read {}: {e}", package_dir.display())),
                Vec::new(),
            )
        }
    };
    let mut resolver = Resolver::new();
    let resolution = resolver.resolve_package(&package_dir, ".");
    (resolution, resolver.take_warnings())
}

#[cfg(test)]
pub(crate) mod test_util {
    use std::fs;
    use std::path::{Path, PathBuf};

    use tempfile::TempDir;

    pub struct TempRoot {
        dir: TempDir,
        path: PathBuf,
    }

    impl TempRoot {
        pub fn path(&self) -> &Path {
            &self.path
        }

        pub fn raw(&self) -> &Path {
            self.dir.path()
        }
    }

    pub fn temp_root() -> TempRoot {
        let dir = TempDir::new().expect("creating a temp dir");
        let path = dir
            .path()
            .canonicalize()
            .expect("canonicalizing a temp dir");
        TempRoot { dir, path }
    }

    pub fn write(root: &Path, rel: &str, contents: &str) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().expect("a file has a parent"))
            .expect("creating directories");
        fs::write(&path, contents).expect("writing a file");
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Value;
    use ts_doc::mock::MockBundleGraph;

    use super::test_util::{temp_root, write};
    use super::*;
    use crate::link_ids::PackageResolver;
    use crate::ts_doc_adapter::serialize_output;

    fn load(root: &Path, entry: &str) -> TsdiffGraph {
        TsdiffGraph::load(&root.join(entry), &GraphOptions::default())
            .unwrap_or_else(|e| panic!("loading {entry}: {e:#}"))
    }

    fn load_error(root: &Path, entry: &str) -> String {
        match TsdiffGraph::load(&root.join(entry), &GraphOptions::default()) {
            Ok(_) => panic!("loading {entry} should fail"),
            Err(e) => format!("{e:#}"),
        }
    }

    fn json(root: &Path, graph: &impl BundleGraph) -> String {
        let json = serde_json::to_string(&ts_doc::package(graph)).unwrap();
        restore_parse_paths(&json).replace(root.to_str().unwrap(), "<root>")
    }

    fn output(root: &Path, graph: &impl BundleGraph) -> Value {
        serde_json::from_str(&json(root, graph)).unwrap()
    }

    fn export_names(output: &Value) -> Vec<&str> {
        output["exports"]
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect()
    }

    fn stabilized(graph: &TsdiffGraph) -> String {
        serialize_output(graph, &mut PackageResolver::default()).unwrap()
    }

    fn react(root: &Path) {
        write(
            root,
            "node_modules/react/package.json",
            r#"{"name":"react","main":"index.js"}"#,
        );
        write(root, "node_modules/react/index.js", "");
    }

    #[test]
    fn each_file_is_one_asset_however_it_is_reached() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "index.d.ts",
            "import { A } from './a';\n\
             import { A as A2 } from './a.js';\n\
             import { B } from 'dep';\n\
             import { C } from './c';\n\
             import { D } from './d.cjs';\n\
             export interface P { a: A; a2: A2; b: B; c: C; d: D }",
        );
        write(root, "a.d.ts", "export interface A { a: string }");
        write(root, "c.d.mts", "export interface C { c: string }");
        write(root, "d.d.cts", "export interface D { d: string }");
        write(
            root,
            "node_modules/dep/package.json",
            r#"{"name":"dep","types":"index.d.ts"}"#,
        );
        write(
            root,
            "node_modules/dep/index.d.ts",
            "export { A as B } from '../../a.d.ts';",
        );

        let graph = load(root, "index.d.ts");
        assert_eq!(graph.assets.len(), 5);
        let output = output(root, &graph);
        let links: Vec<&str> = output["links"]
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        assert_eq!(
            links,
            ["<root>/a.d.ts:A", "<root>/c.d.mts:C", "<root>/d.d.cts:D"]
        );
        let properties = &output["exports"]["P"]["properties"];
        for (property, id) in [
            ("a", "<root>/a.d.ts:A"),
            ("a2", "<root>/a.d.ts:A"),
            ("b", "<root>/a.d.ts:A"),
            ("c", "<root>/c.d.mts:C"),
            ("d", "<root>/d.d.cts:D"),
        ] {
            assert_eq!(properties[property]["value"]["id"], id, "{property}");
        }
        assert!(graph.warnings().is_empty(), "{:?}", graph.warnings());
    }

    #[test]
    fn ids_are_the_same_from_any_root() {
        let one = temp_root();
        let two = temp_root();
        let texts: Vec<String> = [one.raw(), two.path()]
            .into_iter()
            .map(|root| {
                write(root, "package.json", r#"{"name":"pkg"}"#);
                write(
                    root,
                    "index.d.ts",
                    "import { B } from './b';\nexport interface A { b: B }",
                );
                write(root, "b.d.mts", "export interface B { x: string }");
                stabilized(&load(root, "index.d.ts"))
            })
            .collect();
        assert_eq!(texts[0], texts[1]);
        assert!(texts[0].contains(r#""pkg:B""#), "{}", texts[0]);
        for root in [one.raw(), one.path(), two.path()] {
            assert!(!texts[0].contains(root.to_str().unwrap()), "{}", texts[0]);
        }
        assert!(!texts[0].contains("/private/"), "{}", texts[0]);
        assert!(!texts[0].contains("__tsdiff"), "{}", texts[0]);
    }

    #[test]
    fn acyclic_graphs_package_as_with_the_mock_graph() {
        let root = temp_root();
        let root = root.path();
        let files = [
            (
                "index.d.ts",
                "export * from './a';\nexport * from './b';\nexport interface Own { a: A }\nimport { A } from './a';",
            ),
            (
                "a.d.ts",
                "export * from './c';\nimport { C } from './c';\nexport interface A { c: C }",
            ),
            ("b.d.ts", "export * from './c';\nexport type B = { n: number };"),
            (
                "c.d.ts",
                "export interface C { s: string }\nexport declare function f(c: C): void;",
            ),
        ];
        for (file, code) in files {
            write(root, file, code);
        }
        let paths: Vec<String> = files
            .iter()
            .map(|(file, _)| root.join(file).to_str().unwrap().to_string())
            .collect();
        let sources: Vec<(&str, &str)> = paths
            .iter()
            .zip(files)
            .map(|(path, (_, code))| (path.as_str(), code))
            .collect();
        let mock = MockBundleGraph::from_sources(&sources, &paths[0]);

        let graph = load(root, "index.d.ts");
        let expected = ts_doc::package(&mock);
        let order: Vec<&str> = expected.exports.keys().map(|name| name.as_ref()).collect();
        assert_eq!(order, ["Own", "A", "C", "f", "B"]);
        assert_eq!(json(root, &graph), json(root, &mock));
        assert!(graph.warnings().is_empty(), "{:?}", graph.warnings());
    }

    #[test]
    fn export_star_skips_default() {
        let root = temp_root();
        let root = root.path();
        write(root, "index.d.ts", "export * from './a';");
        write(
            root,
            "a.d.ts",
            "export default interface D { d: string }\nexport interface Y { y: string }",
        );
        assert_eq!(
            export_names(&output(root, &load(root, "index.d.ts"))),
            ["Y"]
        );
    }

    #[test]
    fn conflicting_export_stars_keep_the_first_and_warn() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "index.d.ts",
            "export * from './a';\nexport * from './b';",
        );
        write(root, "a.d.ts", "export interface X { a: string }");
        write(root, "b.d.ts", "export interface X { b: string }");
        let graph = load(root, "index.d.ts");
        let output = output(root, &graph);
        assert_eq!(export_names(&output), ["X"]);
        assert_eq!(output["exports"]["X"]["id"], "<root>/a.d.ts:X");
        assert_eq!(
            graph.warnings(),
            ["index.d.ts: `export *` brings in `X` from both a.d.ts and b.d.ts; using the one from a.d.ts, as TypeScript does"]
        );
    }

    #[test]
    fn a_module_s_own_exports_win_over_export_star() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "index.d.ts",
            "export * from './a';\nexport * from './b';\nexport interface X { own: string }",
        );
        write(root, "a.d.ts", "export interface X { a: string }");
        write(root, "b.d.ts", "export interface X { b: string }");
        let graph = load(root, "index.d.ts");
        assert_eq!(
            output(root, &graph)["exports"]["X"]["id"],
            "<root>/index.d.ts:X"
        );
        assert!(graph.warnings().is_empty(), "{:?}", graph.warnings());
    }

    #[test]
    fn unresolved_specifiers_fail_and_external_ones_stay_names() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "bare.d.ts",
            "import { X } from 'nope';\nexport interface P { x: X }",
        );
        assert_eq!(
            load_error(root, "bare.d.ts"),
            "cannot resolve `nope` from bare.d.ts: package `nope` is not installed"
        );
        write(root, "relative.d.ts", "export * from './missing';");
        assert_eq!(
            load_error(root, "relative.d.ts"),
            "cannot resolve `./missing` from relative.d.ts: no declaration file found"
        );

        react(root);
        write(
            root,
            "external.d.ts",
            "import { ReactNode } from 'react';\nexport interface P { children: ReactNode }",
        );
        let graph = load(root, "external.d.ts");
        assert_eq!(graph.assets.len(), 1);
        assert_eq!(
            output(root, &graph)["exports"]["P"]["properties"]["children"]["value"],
            serde_json::json!({"type": "identifier", "name": "ReactNode"})
        );
    }

    #[test]
    fn syntax_errors_fail_with_the_file_that_has_them() {
        let root = temp_root();
        let root = root.path();
        write(root, "index.d.ts", "export * from './f';");
        write(
            root,
            "f.d.ts",
            "export interface P {\n  x: string;\n}\nexport declare const y: ;",
        );
        let error = load_error(root, "index.d.ts");
        assert!(error.starts_with("f.d.ts:4:25: "), "{error}");
    }

    #[test]
    fn empty_modules_are_valid() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "index.d.ts",
            "export * from './a';\nexport * from './b';",
        );
        write(root, "a.d.ts", "export {};");
        write(root, "b.d.ts", "// Nothing here.\n");
        assert_eq!(
            export_names(&output(root, &load(root, "index.d.ts"))),
            [] as [&str; 0]
        );
    }

    #[test]
    fn import_types_link_to_their_declarations() {
        let root = temp_root();
        let root = root.path();
        write(root, "a.d.ts", "export interface A { a: string }");
        write(
            root,
            "index.d.ts",
            "interface A { local: string }\n\
             export interface P { a: import('./a').A; l: A }",
        );
        let output = output(root, &load(root, "index.d.ts"));
        let properties = &output["exports"]["P"]["properties"];
        assert_eq!(properties["a"]["value"]["id"], "<root>/a.d.ts:A");
        assert_eq!(properties["l"]["value"]["id"], "<root>/index.d.ts:A");
        assert!(!output.to_string().contains("__tsdiff"), "{output}");
    }

    #[test]
    fn import_type_jsx_elements_make_components() {
        let button_output = |code: &str| {
            let root = temp_root();
            let root = root.path();
            react(root);
            write(root, "index.d.ts", code);
            output(root, &load(root, "index.d.ts"))["exports"]["Button"].clone()
        };
        let button = "export declare function Button(props: { label: string }): import('react').JSX.Element;";
        let plain = button_output(button);
        assert_eq!(plain["type"], "component");
        let taken = format!("export type Tag = keyof JSX.IntrinsicElements;\n{button}");
        assert_eq!(button_output(&taken), plain);
    }

    #[cfg(unix)]
    #[test]
    fn workspace_and_published_layouts_give_the_same_output() {
        let app = "import { Dep } from 'dep';\nexport interface App { dep: Dep }";
        let dep = "export interface Dep { x: string }";

        let workspace = temp_root();
        let workspace = workspace.path();
        write(
            workspace,
            "packages/app/package.json",
            r#"{"name":"app","types":"dist/types/src/index.d.ts"}"#,
        );
        write(workspace, "packages/app/dist/types/src/index.d.ts", app);
        write(
            workspace,
            "packages/dep/package.json",
            r#"{"name":"dep","types":"dist/types/src/index.d.ts"}"#,
        );
        write(workspace, "packages/dep/dist/types/src/index.d.ts", dep);
        fs::create_dir_all(workspace.join("node_modules")).unwrap();
        std::os::unix::fs::symlink("../packages/dep", workspace.join("node_modules/dep")).unwrap();

        let published = temp_root();
        let published = published.path();
        for name in ["app", "dep"] {
            write(
                published,
                &format!("node_modules/{name}/package.json"),
                &format!(r#"{{"name":"{name}","types":"dist/types/src/index.d.ts"}}"#),
            );
        }
        write(published, "node_modules/app/dist/types/src/index.d.ts", app);
        write(published, "node_modules/dep/dist/types/src/index.d.ts", dep);

        let local = stabilized(&load(workspace, "packages/app/dist/types/src/index.d.ts"));
        let remote = stabilized(&load(
            published,
            "node_modules/app/dist/types/src/index.d.ts",
        ));
        assert_eq!(local, remote);
        assert!(local.contains(r#""dep:Dep""#), "{local}");
        assert!(!local.contains("decoy"), "{local}");
    }

    #[test]
    fn the_entry_must_be_a_declaration_file() {
        let root = temp_root();
        let root = root.path();
        write(root, "index.ts", "export interface A {}");
        let error = load_error(root, "index.ts");
        assert!(
            error.ends_with("index.ts is not a declaration file"),
            "{error}"
        );
    }

    #[test]
    fn the_virtual_file_name_is_reserved() {
        let root = temp_root();
        let root = root.path();
        write(root, "index.d.ts", "export * from './__tsdiff_virtual__';");
        write(root, "__tsdiff_virtual__.d.ts", "export interface A {}");
        assert_eq!(
            load_error(root, "index.d.ts"),
            "__tsdiff_virtual__.d.ts: tsdiff reserves the file name __tsdiff_virtual__.d.ts"
        );
    }

    #[test]
    fn external_stars_warn() {
        let root = temp_root();
        let root = root.path();
        react(root);
        write(
            root,
            "index.d.ts",
            "export interface P { x: string }\nexport * from 'react';",
        );
        let graph = load(root, "index.d.ts");
        assert_eq!(
            graph.warnings(),
            ["index.d.ts: `export *` from `react` isn't followed, because it has no declarations"]
        );
    }

    #[cfg(unix)]
    #[test]
    fn dependencies_with_missing_declared_types_fail() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "packages/app/dist/types/src/index.d.ts",
            "import { X } from 'dep';\nexport interface P { x: X }",
        );
        write(
            root,
            "packages/dep/package.json",
            r#"{"name":"dep","types":"dist/types/src/index.d.ts","exports":{".":{"types":"./dist/types/src/index.d.ts","import":"./dist/import.mjs"}}}"#,
        );
        fs::create_dir_all(root.join("node_modules")).unwrap();
        std::os::unix::fs::symlink("../packages/dep", root.join("node_modules/dep")).unwrap();
        assert_eq!(
            load_error(root, "packages/app/dist/types/src/index.d.ts"),
            "cannot resolve `dep` from index.d.ts: its declaration file `dist/types/src/index.d.ts` does not exist; provide publish-ready packages with built declarations"
        );
    }

    #[test]
    fn missing_imported_names_warn() {
        let root = temp_root();
        let root = root.path();
        write(root, "a.d.ts", "export interface A {}");
        write(
            root,
            "index.d.ts",
            "import { Nope } from './a';\nexport interface P { x: Nope }",
        );
        let graph = load(root, "index.d.ts");
        assert_eq!(
            graph.warnings(),
            ["a.d.ts has no export `Nope`, which index.d.ts imports"]
        );
        assert_eq!(
            output(root, &graph)["exports"]["P"]["properties"]["x"]["value"]["name"],
            "Nope"
        );
    }

    #[test]
    fn named_re_export_cycles_fail() {
        let root = temp_root();
        let root = root.path();
        write(root, "self.d.ts", "export { X } from './self';");
        assert_eq!(
            load_error(root, "self.d.ts"),
            "circular re-export: self.d.ts:X → self.d.ts:X"
        );
        write(root, "index.d.ts", "export { X } from './a';");
        write(root, "a.d.ts", "export { Y as X } from './b';");
        write(root, "b.d.ts", "export { X as Y } from './a';");
        assert_eq!(
            load_error(root, "index.d.ts"),
            "circular re-export: a.d.ts:X → b.d.ts:Y → a.d.ts:X"
        );
    }

    #[test]
    fn messages_name_files_relative_to_the_display_root() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "pkg/index.d.ts",
            "import { X } from 'nope';\nexport interface P { x: X }",
        );
        let options = GraphOptions {
            display_root: Some(root.to_path_buf()),
        };
        let error = TsdiffGraph::load(&root.join("pkg/index.d.ts"), &options)
            .err()
            .unwrap();
        assert_eq!(
            format!("{error:#}"),
            "cannot resolve `nope` from pkg/index.d.ts: package `nope` is not installed"
        );
    }

    #[test]
    fn package_entries_resolve_like_imports() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "pkg/package.json",
            r#"{"name":"pkg","exports":{".":{"types":"./dist/index.d.ts"}},"typesVersions":{}}"#,
        );
        write(root, "pkg/dist/index.d.ts", "export {};");
        assert_eq!(
            resolve_package_entry(&root.join("pkg")),
            (
                Resolution::Found(root.join("pkg/dist/index.d.ts")),
                Vec::new()
            )
        );

        write(
            root,
            "old/package.json",
            r#"{"name":"old","types":"index.d.ts","typesVersions":{"<5":{"*":["ts4/*"]}}}"#,
        );
        write(root, "old/index.d.ts", "export {};");
        let (resolution, warnings) = resolve_package_entry(&root.join("old"));
        assert_eq!(resolution, Resolution::Found(root.join("old/index.d.ts")));
        assert_eq!(
            warnings,
            ["`old` uses `typesVersions`, which tsdiff ignores; resolving its declarations without it"]
        );

        assert!(matches!(
            resolve_package_entry(&root.join("absent")).0,
            Resolution::Missing(_)
        ));
    }
}
