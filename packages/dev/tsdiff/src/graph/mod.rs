//! The declaration files ts-doc packages, read from disk.
//!
//! [`TsdiffGraph::load`] reads a package's entry declaration file and every
//! declaration file it reaches, then `ts_doc::package` walks them through the
//! [`BundleGraph`] trait. Every dependency that resolves to a declaration file
//! is followed, wherever it lives. `.ts` and `.tsx` sources are never read.
//!
//! # Resolution
//!
//! Specifiers resolve to declaration files as TypeScript's `bundler`
//! resolution does, with the `types`, `import` and `default` conditions:
//!
//! - A relative or absolute path tries the file itself, then its declaration
//!   sibling (`.js`, `.jsx`, `.ts` and `.tsx` → `.d.ts`; `.mjs` and `.mts` →
//!   `.d.mts`; `.cjs` and `.cts` → `.d.cts`), then the path with `.d.ts`,
//!   `.d.mts` or `.d.cts` appended, then the directory's `package.json`
//!   (`typings`, `types`, `main`) or `index.d.ts`. A path ending in `/`, `.` or
//!   `..` is only looked up as a directory. Any other existing file, such as
//!   `./styles.css`, is external.
//! - A bare specifier first tries the importing package itself, through its
//!   `exports`, then the nearest `node_modules/<name>`, walking up from the
//!   importing file's real path. A symlinked workspace package therefore
//!   resolves its dependencies from where it lives, as with
//!   `preserveSymlinks: false`. Specifiers with a `:`, such as `node:fs`, are
//!   external.
//! - `exports` matches the exact subpath, then `*` patterns, most specific
//!   first. Conditions are tried in key order, falling through to the next
//!   when a target doesn't resolve, and a script target maps to its
//!   declaration sibling. A `null` target or a subpath `exports` doesn't list
//!   doesn't resolve, with no fallback to the package's files.
//! - Without `exports`, a package resolves through `typings`, `types` or
//!   `main` (as a file, then as a directory), then `index.d.ts`, then the
//!   [`GraphOptions::types_from_source`] templates applied to its `source`
//!   field.
//! - A package without declarations, a package typed only by `@types`, and a
//!   Node builtin that isn't installed are external: references into them stay
//!   plain names. `@types` packages are never read.
//!
//! Deviations from TypeScript:
//!
//! - `typesVersions` is ignored, with one warning per package that has it.
//! - `types@<range>` conditions, `exports` folder mappings (keys ending in
//!   `/`), package `imports` (`#…`) and `.d.<ext>.ts` files aren't supported.
//! - An `exports` that mixes subpath and condition keys only resolves `.`.
//! - The first `node_modules/<name>` directory found ends the lookup, even
//!   when it has no declarations.
//! - An invalid `package.json` and a package that isn't installed are errors,
//!   where TypeScript with `skipLibCheck` would read the import as `any`.
//! - The `types_from_source` fallback is tsdiff's own, for workspace packages
//!   that build declarations without declaring them.
//!
//! # Parsing
//!
//! swc parses each file first, and any syntax error, even one it recovers
//! from, fails the package, because ts-doc reads a file it can't parse as
//! empty. Then the file is rewritten in memory so ts-doc reads it as
//! TypeScript does (the `rewrite` module):
//!
//! - `import("x").Y` types become imports, so ts-doc follows them.
//! - A top-level const typed by another type's plain name, or by `typeof` a
//!   name, is typed by a new alias of it, so the const's id, name and JSDoc
//!   stay off that declaration. So is a const with JSDoc that ts-doc would
//!   drop, as for a union or a literal, so the JSDoc stays on the const.
//!   ts-doc doesn't declare such a const, so each `export {…}` specifier of
//!   one is linked to its alias after parsing. [`TsdiffGraph::package`]
//!   removes the aliases again (the `synthetic` module).
//! - In a module without export declarations or assignments, every top-level
//!   declaration is exported, as in TypeScript, so it gets `export` (the
//!   `implicit_exports` module).
//! - `export default x` becomes `export { x as default }`, and `export = x`
//!   becomes `export { x as "export=" }`, so ts-doc exports `x`. The
//!   assignment's JSDoc gives the export its access, as a specifier's does
//!   (the `export_assignments` module).
//! - `export * as ns from "x"` becomes `import * as ns from "x"` and
//!   `export { ns }`, an exported namespace import (the `namespace_exports`
//!   module).
//! - Type syntax ts-doc reads as `any` or drops, such as a type predicate,
//!   is wrapped in references to marker names, which [`decode_syntax`] turns
//!   back into the syntax in serialized output (the `syntax` module).
//! - Every signature of an overloaded function or member but the last is
//!   renamed, because ts-doc keeps only the last. After parsing they're
//!   folded back into the intersection of every signature, and
//!   [`TsdiffGraph::package`] names each signature of an export by it.
//! - An interface that extends another gets a member that names its bases,
//!   because ts-doc merges a base's members into the interface without its
//!   name. [`TsdiffGraph::package`] removes the members and lists what they
//!   link to as the `bases` of each export and link that had one, even
//!   through another interface or an `Omit`.
//!
//! ts-doc only parses paths ending in `.d.ts` as declarations, so a `.d.mts`
//! or `.d.cts` file is parsed as `<path>/__tsdiff_virtual__.d.ts`, which
//! [`restore_parse_paths`] undoes.
//!
//! ts-doc ignores the JSDoc of an `export {…}` specifier, so the `rewrite`
//! module reads the access it gives the export. [`TsdiffGraph::package`]
//! makes an entry export private or protected when a specifier on its
//! re-export chain is, as TypeScript deprecates a name imported through any
//! deprecated alias.
//!
//! # Errors and warnings
//!
//! Loading fails on a file it can't read, a non-UTF-8 path, a file named
//! `__tsdiff_virtual__.d.ts`, a syntax error, a specifier that doesn't
//! resolve, and a named re-export cycle. An unbuilt dependency whose
//! `package.json` names its declarations doesn't resolve. It warns, through
//! [`TsdiffGraph::warnings`], about an unbuilt dependency whose declarations
//! only the `types_from_source` templates name, an `export *` from an
//! external module, an imported name a module doesn't export, an `export *`
//! name conflict, `typesVersions`, and `import()` forms the rewrite doesn't
//! support.
//!
//! # Cycles
//!
//! ts-doc's packager doesn't terminate on some `export *` cycles, so every
//! `export *` is replaced by the named re-exports it stands for before
//! packaging, computed as TypeScript does (the `reexports` module). Named
//! re-export cycles are errors.
//!
//! # Namespaces
//!
//! ts-doc reads a namespace import, `import * as ns`, as a plain name. Before
//! packaging, each one of a declaration file becomes an object with a
//! property for each of the file's exports, and a qualified name through it,
//! `ns.T`, becomes a reference to the export `T` (the `namespaces` module).
//! One whose file reaches the importing file stays a name, since ts-doc's
//! packager doesn't end a cycle through an object. The file of a namespace
//! that only an interface's `extends` uses is read too, though ts-doc doesn't
//! list it as a dependency.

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

/// The name a `.d.mts` or `.d.cts` file is parsed under, inside its own path.
const VIRTUAL_NAME: &str = "__tsdiff_virtual__.d.ts";

/// How [`TsdiffGraph::load`] resolves packages and names files.
#[derive(Debug, Clone)]
pub struct GraphOptions {
    /// [`RepoConfig::types_from_source`](crate::config::RepoConfig::types_from_source):
    /// where a package with a `source` field and no declared types builds its
    /// declarations.
    pub types_from_source: Vec<String>,
    /// The directory that file names in errors and warnings are relative to.
    /// Defaults to the entry's directory.
    pub display_root: Option<PathBuf>,
}

impl Default for GraphOptions {
    fn default() -> Self {
        GraphOptions {
            types_from_source: crate::config::default_types_from_source(),
            display_root: None,
        }
    }
}

struct Asset {
    api: API,
    /// Each followed specifier in `api`, and the asset it resolves to.
    resolutions: HashMap<String, AssetId>,
    /// The access each `export {…}` specifier's JSDoc gives its export, for
    /// those it hides.
    specifier_access: HashMap<Atom, Atom>,
    /// The file's name in messages.
    display: String,
}

/// A package's declaration files, parsed and resolved, with the entry as
/// asset 0.
pub struct TsdiffGraph {
    assets: Vec<Asset>,
    warnings: Vec<String>,
    helpers: Vec<synthetic::Helper>,
    /// The names of the members the rewrite gave interfaces for their bases.
    bases: HashSet<Atom>,
    /// The entry's exports that an `export {…}` specifier's JSDoc hides, and
    /// the access it gives them.
    export_access: Vec<(Atom, Atom)>,
}

impl TsdiffGraph {
    /// Reads `entry` and every declaration file it reaches.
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
            resolver: Resolver::new(options.types_from_source.clone()),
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
        let export_access = reexports::specifier_access(&assets);
        Ok(TsdiffGraph {
            assets,
            warnings,
            helpers: loader.helpers,
            bases: loader.bases,
            export_access,
        })
    }

    /// Problems that don't stop packaging, in the order they were found.
    pub fn warnings(&self) -> &[String] {
        &self.warnings
    }

    /// ts-doc's output for the graph, without the aliases and members the
    /// rewrite declared, and with the access of export specifiers' JSDoc.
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
    /// Asset ids by canonical path.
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

    /// Parses asset `id` and interns the declaration files it depends on.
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
                    "cannot resolve `{specifier}` from {display}: {reason}; build the package first"
                ),
                Resolution::Unbuilt(reason) => self
                    .warnings
                    .push(format!("{display} imports `{specifier}`, which {reason}")),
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

/// Serialized ts-doc output with each syntax marker the rewrite added turned
/// back into the syntax it stands for (the `syntax` module).
pub fn decode_syntax(text: String) -> Result<String> {
    if !text.contains(SYNTAX_MARKER) {
        return Ok(text);
    }
    let mut output: json::Json = serde_json::from_str(&text).context("parsing ts-doc output")?;
    syntax::decode(&mut output);
    serde_json::to_string_pretty(&output).context("serializing ts-doc output")
}

/// Removes the virtual names `.d.mts` and `.d.cts` files are parsed under from
/// serialized ts-doc output, so their ids name the real files.
pub fn restore_parse_paths(json: &str) -> String {
    json.replace(&format!("/{VIRTUAL_NAME}:"), ":")
}

/// The entry declaration file of the package in `package_dir`, as
/// `import "<package>"` from outside it would resolve, and any warnings.
pub fn resolve_package_entry(
    package_dir: &Path,
    options: &GraphOptions,
) -> (Resolution, Vec<String>) {
    let package_dir = match package_dir.canonicalize() {
        Ok(dir) => dir,
        Err(e) => {
            return (
                Resolution::Missing(format!("cannot read {}: {e}", package_dir.display())),
                Vec::new(),
            )
        }
    };
    let mut resolver = Resolver::new(options.types_from_source.clone());
    let resolution = resolver.resolve_package(&package_dir, ".");
    (resolution, resolver.take_warnings())
}

#[cfg(test)]
pub(crate) mod test_util {
    use std::fs;
    use std::path::{Path, PathBuf};

    use tempfile::TempDir;

    /// A temporary directory, removed on drop.
    pub struct TempRoot {
        dir: TempDir,
        path: PathBuf,
    }

    impl TempRoot {
        /// The canonical path, which is what resolution returns.
        pub fn path(&self) -> &Path {
            &self.path
        }

        /// The path as created, which can go through a symlink (`/var` on
        /// macOS).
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

    /// Writes `contents` to `root/rel`, creating its directories.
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

    /// The packaged output's JSON, in ts-doc's order, with ids relative to
    /// `root`.
    fn json(root: &Path, graph: &impl BundleGraph) -> String {
        let json = serde_json::to_string(&ts_doc::package(graph)).unwrap();
        restore_parse_paths(&json).replace(root.to_str().unwrap(), "<root>")
    }

    /// The packaged output, with ids relative to `root` and object keys sorted.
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
        // The file's own `JSX` takes the name.
        let taken = format!("export type Tag = keyof JSX.IntrinsicElements;\n{button}");
        assert_eq!(button_output(&taken), plain);
    }

    /// f20: a workspace package's dependencies resolve the same through a
    /// symlink as from a published install.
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
            r#"{"name":"app","source":"src/index.ts"}"#,
        );
        write(workspace, "packages/app/dist/types/src/index.d.ts", app);
        write(
            workspace,
            "packages/dep/package.json",
            r#"{"name":"dep","source":"src/index.ts"}"#,
        );
        write(workspace, "packages/dep/dist/types/src/index.d.ts", dep);
        write(
            workspace,
            "packages/dep/src/index.ts",
            "export interface Dep { decoy: number }",
        );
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
    fn unbuilt_dependencies_and_external_stars_warn() {
        let root = temp_root();
        let root = root.path();
        react(root);
        write(
            root,
            "node_modules/dep/package.json",
            r#"{"name":"dep","source":"src/index.ts"}"#,
        );
        write(
            root,
            "index.d.ts",
            "import { X } from 'dep';\nexport interface P { x: X }\nexport * from 'react';",
        );
        let graph = load(root, "index.d.ts");
        assert_eq!(
            graph.warnings(),
            [
                "index.d.ts imports `dep`, which has no declarations at dist/types/src/index.d.ts or dist/src/index.d.ts or src/index.d.ts; build it first",
                "index.d.ts: `export *` from `react` isn't followed, because it has no declarations",
            ]
        );
        assert_eq!(
            output(root, &graph)["exports"]["P"]["properties"]["x"]["value"]["name"],
            "X"
        );
    }

    /// RSP packages name their declarations, so an unbuilt one fails rather
    /// than warning.
    #[cfg(unix)]
    #[test]
    fn unbuilt_dependencies_that_name_their_declarations_fail() {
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
            r#"{"name":"dep","source":"src/index.ts","types":"dist/types/src/index.d.ts","exports":{".":{"types":"./dist/types/src/index.d.ts","import":"./dist/import.mjs"}}}"#,
        );
        fs::create_dir_all(root.join("node_modules")).unwrap();
        std::os::unix::fs::symlink("../packages/dep", root.join("node_modules/dep")).unwrap();
        assert_eq!(
            load_error(root, "packages/app/dist/types/src/index.d.ts"),
            "cannot resolve `dep` from index.d.ts: its declaration file `dist/types/src/index.d.ts` does not exist; build the package first"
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
            ..GraphOptions::default()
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
            resolve_package_entry(&root.join("pkg"), &GraphOptions::default()),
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
        let (resolution, warnings) =
            resolve_package_entry(&root.join("old"), &GraphOptions::default());
        assert_eq!(resolution, Resolution::Found(root.join("old/index.d.ts")));
        assert_eq!(
            warnings,
            ["`old` uses `typesVersions`, which tsdiff ignores; resolving its declarations without it"]
        );

        assert!(matches!(
            resolve_package_entry(&root.join("absent"), &GraphOptions::default()).0,
            Resolution::Missing(_)
        ));
    }
}
