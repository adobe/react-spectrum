//! Declaration-only module resolution. The rules, and where they deviate from
//! TypeScript's, are listed in the [`super`] module docs.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::fmt;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::rc::Rc;

use serde::de::{Deserialize, Deserializer, MapAccess, SeqAccess, Visitor};

use crate::config::render_template;

/// Where a specifier leads.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resolution {
    /// A declaration file, as a canonical path.
    Found(PathBuf),
    /// Resolves, but not to declarations (e.g. `react`, `node:fs`, `./x.css`).
    /// References into it stay plain names.
    External,
    /// Doesn't resolve.
    Missing(String),
    /// The declaration file a package names doesn't exist, for the given
    /// reason. A build creates it.
    DeclaredMissing(String),
    /// A package with a `source` entry whose inferred declarations aren't built.
    Unbuilt(String),
}

/// Why an `exports` target or a package's declarations didn't resolve.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Failure {
    /// Only non-declaration files (e.g. `react`'s `./index.js`).
    NoDeclarations,
    /// No `types`, `import` or `default` condition.
    NoCondition,
    /// A `null` target.
    Blocked,
    /// A malformed manifest or target.
    Invalid(String),
    /// A declaration file the package names, relative to the package.
    DeclaredMissing(String),
}

impl Failure {
    fn rank(&self) -> u8 {
        match self {
            Failure::NoDeclarations => 0,
            Failure::NoCondition => 1,
            Failure::Blocked => 2,
            Failure::Invalid(_) => 3,
            Failure::DeclaredMissing(_) => 4,
        }
    }

    /// The more informative of two failures; the first wins a tie.
    fn or(self, other: Failure) -> Failure {
        if other.rank() > self.rank() {
            other
        } else {
            self
        }
    }

    fn combine(previous: Option<Failure>, next: Failure) -> Option<Failure> {
        Some(match previous {
            Some(previous) => previous.or(next),
            None => next,
        })
    }

    fn into_resolution(self, subpath: &str) -> Resolution {
        let reason = match self {
            Failure::NoDeclarations => return Resolution::External,
            Failure::NoCondition => {
                format!("`exports` has no `types`, `import` or `default` condition for `{subpath}`")
            }
            Failure::Blocked => format!("`exports` maps `{subpath}` to null"),
            Failure::Invalid(reason) => reason,
            Failure::DeclaredMissing(path) => {
                return Resolution::DeclaredMissing(format!(
                    "its declaration file `{path}` does not exist"
                ))
            }
        };
        Resolution::Missing(reason)
    }
}

#[derive(Clone)]
enum Manifest {
    Absent,
    Invalid(String),
    Present(Rc<Json>),
}

/// Resolves specifiers to declaration files, caching every `package.json` it
/// reads.
pub struct Resolver {
    types_from_source: Vec<String>,
    manifests: HashMap<PathBuf, Manifest>,
    types_versions_warned: HashSet<PathBuf>,
    warnings: Vec<String>,
}

impl Resolver {
    /// `types_from_source` holds `RepoConfig::types_from_source` templates.
    pub fn new(types_from_source: Vec<String>) -> Self {
        Resolver {
            types_from_source,
            manifests: HashMap::new(),
            types_versions_warned: HashSet::new(),
            warnings: Vec::new(),
        }
    }

    /// Warnings collected since the last call.
    pub fn take_warnings(&mut self) -> Vec<String> {
        std::mem::take(&mut self.warnings)
    }

    /// Resolves `spec` as written in the declaration file `from`, which must
    /// be a canonical path.
    pub fn resolve(&mut self, from: &Path, spec: &str) -> Resolution {
        let dir = from.parent().unwrap_or_else(|| Path::new("/"));
        if is_relative(spec) || Path::new(spec).is_absolute() {
            return match self.resolve_path(&normalize(&dir.join(spec)), is_directory(spec)) {
                Ok(path) => found(&path),
                Err(Failure::NoDeclarations) => {
                    let path = dir.join(spec);
                    if path.is_file() && !is_script(&path) {
                        Resolution::External
                    } else {
                        Resolution::Missing("no declaration file found".into())
                    }
                }
                Err(failure) => failure.into_resolution("."),
            };
        }
        if spec.contains(':') {
            return Resolution::External;
        }
        if spec.starts_with('#') {
            return Resolution::Missing("package `imports` (`#…`) are not supported".into());
        }
        let Some((name, subpath)) = split_package_name(spec) else {
            return Resolution::Missing(format!("`{spec}` is not a valid package name"));
        };
        if let Some(path) = self.resolve_self_reference(dir, name, &subpath) {
            return found(&path);
        }
        let types_package = format!("@types/{}", name.trim_start_matches('@').replace('/', "__"));
        let mut typed_by_types_package = false;
        for ancestor in dir.ancestors() {
            if ancestor.file_name() == Some(OsStr::new("node_modules")) {
                continue;
            }
            let node_modules = ancestor.join("node_modules");
            let candidate = node_modules.join(name);
            if candidate.is_dir() {
                return match candidate.canonicalize() {
                    Ok(package_dir) => self.resolve_package(&package_dir, &subpath),
                    Err(e) => {
                        Resolution::Missing(format!("cannot read {}: {e}", candidate.display()))
                    }
                };
            }
            typed_by_types_package |= node_modules.join(&types_package).is_dir();
        }
        // `@types` packages are never followed, so a package typed only by
        // one is external, like an installed package without declarations.
        if typed_by_types_package || NODE_BUILTINS.contains(&name) {
            Resolution::External
        } else {
            Resolution::Missing(format!("package `{name}` is not installed"))
        }
    }

    /// Resolves `subpath` (`.` or `./…`) of the package in `package_dir`, a
    /// canonical path.
    pub fn resolve_package(&mut self, package_dir: &Path, subpath: &str) -> Resolution {
        let json = match self.manifest(package_dir) {
            Manifest::Invalid(reason) => return Resolution::Missing(reason),
            Manifest::Absent => None,
            Manifest::Present(json) => Some(json),
        };
        let exports = json
            .as_deref()
            .and_then(|json| json.get("exports"))
            .filter(|exports| exports.is_truthy());
        if let Some(exports) = exports {
            return match resolve_exports(package_dir, exports, subpath) {
                Ok(path) => found(&path),
                Err(failure) => failure.into_resolution(subpath),
            };
        }
        self.warn_types_versions(package_dir, json.as_deref());
        if subpath == "." {
            return self.resolve_package_main(package_dir, json.as_deref());
        }
        match self.resolve_path(
            &normalize(&package_dir.join(subpath)),
            is_directory(subpath),
        ) {
            Ok(path) => found(&path),
            Err(failure) => failure.into_resolution(subpath),
        }
    }

    /// `name`/`subpath` through the `exports` of the nearest package scope
    /// when that package is `name` itself.
    fn resolve_self_reference(&mut self, dir: &Path, name: &str, subpath: &str) -> Option<PathBuf> {
        let (scope, json) =
            dir.ancestors()
                .find_map(|ancestor| match self.manifest(ancestor) {
                    Manifest::Absent => None,
                    Manifest::Invalid(_) => Some(None),
                    Manifest::Present(json) => Some(Some((ancestor.to_path_buf(), json))),
                })??;
        if json.get("name")?.as_str()? != name {
            return None;
        }
        let exports = json.get("exports").filter(|exports| exports.is_truthy())?;
        resolve_exports(&scope, exports, subpath).ok()
    }

    /// A package's main declarations without `exports`: its directory lookup,
    /// then the `types_from_source` templates.
    fn resolve_package_main(&mut self, package_dir: &Path, json: Option<&Json>) -> Resolution {
        match load_directory(package_dir, json) {
            Ok(path) => return found(&path),
            Err(Failure::NoDeclarations) => {}
            Err(failure) => return failure.into_resolution("."),
        }
        let candidates = json
            .map(|json| source_candidates(json, &self.types_from_source))
            .unwrap_or_default();
        if let Some(path) = candidates
            .iter()
            .map(|rel| package_dir.join(rel))
            .find(|path| path.is_file())
        {
            return found(&path);
        }
        if candidates.is_empty() {
            Resolution::External
        } else {
            Resolution::Unbuilt(format!(
                "has no declarations at {}; build it first",
                candidates.join(" or ")
            ))
        }
    }

    /// A file, or a directory through its `package.json` or `index.d.ts`.
    /// A `directory` path skips the file lookup.
    fn resolve_path(&mut self, path: &Path, directory: bool) -> Result<PathBuf, Failure> {
        if let Some(path) = resolve_file(path).filter(|_| !directory) {
            return Ok(path);
        }
        if !path.is_dir() {
            return Err(Failure::NoDeclarations);
        }
        let json = match self.manifest(path) {
            Manifest::Invalid(reason) => return Err(Failure::Invalid(reason)),
            Manifest::Absent => None,
            Manifest::Present(json) => Some(json),
        };
        self.warn_types_versions(path, json.as_deref());
        load_directory(path, json.as_deref())
    }

    fn warn_types_versions(&mut self, dir: &Path, json: Option<&Json>) {
        let Some(json) = json else { return };
        if json.get("typesVersions").is_none()
            || !self.types_versions_warned.insert(dir.to_path_buf())
        {
            return;
        }
        let name = json
            .get("name")
            .and_then(Json::as_str)
            .map(str::to_owned)
            .unwrap_or_else(|| dir.display().to_string());
        self.warnings.push(format!(
            "`{name}` uses `typesVersions`, which tsdiff ignores; resolving its declarations without it"
        ));
    }

    fn manifest(&mut self, dir: &Path) -> Manifest {
        if let Some(manifest) = self.manifests.get(dir) {
            return manifest.clone();
        }
        let path = dir.join("package.json");
        let manifest = match fs::read_to_string(&path) {
            Ok(text) => match serde_json::from_str::<Json>(&text) {
                Ok(json @ Json::Object(_)) => Manifest::Present(Rc::new(json)),
                Ok(_) => Manifest::Invalid(format!("{} is not a JSON object", path.display())),
                Err(e) => Manifest::Invalid(format!("invalid {}: {e}", path.display())),
            },
            Err(e) if e.kind() == io::ErrorKind::NotFound || path.is_dir() => Manifest::Absent,
            Err(e) => Manifest::Invalid(format!("cannot read {}: {e}", path.display())),
        };
        self.manifests.insert(dir.to_path_buf(), manifest.clone());
        manifest
    }
}

fn found(path: &Path) -> Resolution {
    match path.canonicalize() {
        Ok(path) => Resolution::Found(path),
        Err(e) => Resolution::Missing(format!("cannot read {}: {e}", path.display())),
    }
}

/// TypeScript's `exports` lookup for `subpath`, with the `types`, `import`
/// and `default` conditions.
fn resolve_exports(package_dir: &Path, exports: &Json, subpath: &str) -> Result<PathBuf, Failure> {
    let (has_subpaths, has_conditions) = match exports {
        Json::Object(entries) => (
            entries.iter().any(|(key, _)| key.starts_with('.')),
            entries.iter().any(|(key, _)| !key.starts_with('.')),
        ),
        _ => (false, true),
    };
    if has_subpaths && has_conditions {
        if let (".", Some(target)) = (subpath, exports.get(".")) {
            return resolve_target(package_dir, target, None, false);
        }
        return Err(Failure::Invalid(
            "`exports` mixes subpath and condition keys".into(),
        ));
    }
    if subpath == "." && !has_subpaths {
        return resolve_target(package_dir, exports, None, false);
    }
    let not_exported = || Failure::Invalid(format!("`exports` does not export `{subpath}`"));
    let Json::Object(entries) = exports else {
        return Err(not_exported());
    };
    if !subpath.contains('*') && !subpath.ends_with('/') {
        if let Some(target) = exports.get(subpath) {
            return resolve_target(package_dir, target, None, false);
        }
    }
    let mut patterns: Vec<&(String, Json)> = entries
        .iter()
        .filter(|(key, _)| key.matches('*').count() == 1)
        .collect();
    patterns.sort_by(|(a, _), (b, _)| compare_pattern_keys(a, b));
    for (key, target) in patterns {
        let (prefix, suffix) = key.split_once('*').unwrap_or((key, ""));
        if subpath.len() >= prefix.len() + suffix.len()
            && subpath.starts_with(prefix)
            && subpath.ends_with(suffix)
        {
            let matched = &subpath[prefix.len()..subpath.len() - suffix.len()];
            return resolve_target(package_dir, target, Some(matched), false);
        }
    }
    Err(not_exported())
}

/// Most specific pattern first: longer prefix, then longer key.
fn compare_pattern_keys(a: &str, b: &str) -> Ordering {
    let base = |key: &str| key.find('*').map_or(key.len(), |star| star + 1);
    base(b).cmp(&base(a)).then(b.len().cmp(&a.len()))
}

fn resolve_target(
    package_dir: &Path,
    target: &Json,
    star: Option<&str>,
    under_types: bool,
) -> Result<PathBuf, Failure> {
    match target {
        Json::String(target) => resolve_target_path(package_dir, target, star, under_types),
        Json::Object(conditions) => {
            let mut failure = None;
            for (condition, target) in conditions {
                if !matches!(condition.as_str(), "types" | "import" | "default") {
                    continue;
                }
                let under_types = under_types || condition == "types";
                match resolve_target(package_dir, target, star, under_types) {
                    Ok(path) => return Ok(path),
                    Err(next) => failure = Failure::combine(failure, next),
                }
            }
            Err(failure.unwrap_or(Failure::NoCondition))
        }
        Json::Array(targets) => {
            let mut failure = None;
            for target in targets {
                match resolve_target(package_dir, target, star, under_types) {
                    Ok(path) => return Ok(path),
                    Err(next) => failure = Failure::combine(failure, next),
                }
            }
            Err(failure.unwrap_or_else(|| Failure::Invalid("an `exports` target is empty".into())))
        }
        Json::Null => Err(Failure::Blocked),
        _ => Err(Failure::Invalid(
            "an `exports` target is not a string, object, array or null".into(),
        )),
    }
}

fn resolve_target_path(
    package_dir: &Path,
    target: &str,
    star: Option<&str>,
    under_types: bool,
) -> Result<PathBuf, Failure> {
    let Some(rest) = target.strip_prefix("./") else {
        return Err(Failure::Invalid(format!(
            "`exports` target `{target}` does not start with `./`"
        )));
    };
    let escapes = |s: &str| {
        s.split('/')
            .any(|part| matches!(part, "." | ".." | "node_modules"))
    };
    if escapes(rest) || star.is_some_and(escapes) {
        return Err(Failure::Invalid(format!(
            "`exports` target `{target}` leaves the package"
        )));
    }
    let rel = match star {
        Some(star) => rest.replace('*', star),
        None => rest.to_string(),
    };
    let path = package_dir.join(&rel);
    let name = path.file_name().and_then(OsStr::to_str).unwrap_or("");
    let declaration = if is_declaration_file(name) {
        Some(path.clone())
    } else {
        declaration_sibling(name).map(|sibling| path.with_file_name(sibling))
    };
    match declaration {
        Some(path) if path.is_file() => Ok(path),
        _ if under_types || is_declaration_file(name) => {
            let expected = declaration
                .as_deref()
                .and_then(|path| path.strip_prefix(package_dir).ok())
                .map_or(rel, |path| path.to_string_lossy().into_owned());
            Err(Failure::DeclaredMissing(expected))
        }
        _ => Err(Failure::NoDeclarations),
    }
}

/// TypeScript's directory lookup: `typings`, else `types`, else `main`, then
/// `index.d.ts`.
fn load_directory(dir: &Path, json: Option<&Json>) -> Result<PathBuf, Failure> {
    let types = json.and_then(|json| {
        non_empty_field(json, "typings").or_else(|| non_empty_field(json, "types"))
    });
    let field = types.or_else(|| json.and_then(|json| non_empty_field(json, "main")));
    if let Some(field) = field {
        let target = normalize(&dir.join(field));
        if let Some(path) = resolve_file(&target).or_else(|| index_file(&target)) {
            return Ok(path);
        }
    }
    if let Some(path) = index_file(dir) {
        return Ok(path);
    }
    match types {
        Some(types) => Err(Failure::DeclaredMissing(
            types.trim_start_matches("./").to_string(),
        )),
        None => Err(Failure::NoDeclarations),
    }
}

/// `path` as a declaration file: itself if it is one, else the declaration
/// sibling of a script, else `path` with a declaration extension appended.
fn resolve_file(path: &Path) -> Option<PathBuf> {
    let name = path.file_name()?.to_str()?;
    if is_declaration_file(name) {
        return path.is_file().then(|| path.to_path_buf());
    }
    if let Some(sibling) = declaration_sibling(name) {
        let sibling = path.with_file_name(sibling);
        if sibling.is_file() {
            return Some(sibling);
        }
    }
    [".d.ts", ".d.mts", ".d.cts"]
        .iter()
        .map(|ext| path.with_file_name(format!("{name}{ext}")))
        .find(|candidate| candidate.is_file())
}

fn index_file(dir: &Path) -> Option<PathBuf> {
    let index = dir.join("index.d.ts");
    index.is_file().then_some(index)
}

/// The `types_from_source` templates rendered against the package's `source`
/// entry: `src/index.ts` with `dist/types/{stem}.d.ts` gives
/// `dist/types/src/index.d.ts`.
fn source_candidates(json: &Json, templates: &[String]) -> Vec<String> {
    let Some(source) = non_empty_field(json, "source") else {
        return Vec::new();
    };
    let source = source.trim_start_matches("./");
    let Some(stem) = [".tsx", ".ts", ".mts", ".cts"]
        .iter()
        .find_map(|ext| source.strip_suffix(ext))
    else {
        return Vec::new();
    };
    templates
        .iter()
        .map(|template| render_template(template, stem))
        .collect()
}

fn non_empty_field<'a>(json: &'a Json, key: &str) -> Option<&'a str> {
    json.get(key)?.as_str().filter(|value| !value.is_empty())
}

fn is_relative(spec: &str) -> bool {
    spec == "." || spec == ".." || spec.starts_with("./") || spec.starts_with("../")
}

/// Whether a specifier can only name a directory, as `./dir/` and `..` do.
fn is_directory(spec: &str) -> bool {
    spec.ends_with('/') || matches!(spec.rsplit('/').next(), Some(".") | Some(".."))
}

/// Splits a bare specifier into its package name and `exports` subpath:
/// `@scope/pkg/a/b` gives `@scope/pkg` and `./a/b`.
fn split_package_name(spec: &str) -> Option<(&str, String)> {
    let segments = if spec.starts_with('@') { 2 } else { 1 };
    let mut end = 0;
    for segment in 0..segments {
        let start = if segment == 0 { 0 } else { end + 1 };
        let len = spec.get(start..)?.find('/').unwrap_or(spec.len() - start);
        if len == 0 {
            return None;
        }
        end = start + len;
    }
    let (name, rest) = spec.split_at(end);
    Some((name, format!(".{rest}")))
}

/// Lexically resolves `.` and `..` components.
pub(crate) fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

pub(crate) fn is_declaration_file(name: &str) -> bool {
    [".d.ts", ".d.mts", ".d.cts"]
        .iter()
        .any(|ext| name.ends_with(ext))
}

/// The declaration file name TypeScript pairs with a script file name.
fn declaration_sibling(name: &str) -> Option<String> {
    const PAIRS: &[(&str, &str)] = &[
        (".js", ".d.ts"),
        (".jsx", ".d.ts"),
        (".ts", ".d.ts"),
        (".tsx", ".d.ts"),
        (".mjs", ".d.mts"),
        (".mts", ".d.mts"),
        (".cjs", ".d.cts"),
        (".cts", ".d.cts"),
    ];
    PAIRS.iter().find_map(|(script, declaration)| {
        let stem = name.strip_suffix(script)?;
        (!stem.is_empty()).then(|| format!("{stem}{declaration}"))
    })
}

fn is_script(path: &Path) -> bool {
    path.file_name()
        .and_then(OsStr::to_str)
        .is_some_and(|name| is_declaration_file(name) || declaration_sibling(name).is_some())
}

const NODE_BUILTINS: &[&str] = &[
    "assert",
    "async_hooks",
    "buffer",
    "child_process",
    "cluster",
    "console",
    "constants",
    "crypto",
    "dgram",
    "diagnostics_channel",
    "dns",
    "domain",
    "events",
    "fs",
    "http",
    "http2",
    "https",
    "inspector",
    "module",
    "net",
    "os",
    "path",
    "perf_hooks",
    "process",
    "punycode",
    "querystring",
    "readline",
    "repl",
    "stream",
    "string_decoder",
    "sys",
    "timers",
    "tls",
    "trace_events",
    "tty",
    "url",
    "util",
    "v8",
    "vm",
    "wasi",
    "worker_threads",
    "zlib",
];

/// A JSON value that keeps object keys in document order, which `exports`
/// condition matching depends on. A repeated key keeps its first position and
/// its last value, as `JSON.parse` does.
#[derive(Debug, Clone, PartialEq)]
enum Json {
    Null,
    Bool(bool),
    Number,
    String(String),
    Array(Vec<Json>),
    Object(Vec<(String, Json)>),
}

impl Json {
    fn get(&self, key: &str) -> Option<&Json> {
        match self {
            Json::Object(entries) => entries
                .iter()
                .find_map(|(k, value)| (k == key).then_some(value)),
            _ => None,
        }
    }

    fn as_str(&self) -> Option<&str> {
        match self {
            Json::String(value) => Some(value),
            _ => None,
        }
    }

    fn is_truthy(&self) -> bool {
        match self {
            Json::Null | Json::Bool(false) => false,
            Json::String(value) => !value.is_empty(),
            _ => true,
        }
    }
}

impl<'de> Deserialize<'de> for Json {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(JsonVisitor)
    }
}

struct JsonVisitor;

impl<'de> Visitor<'de> for JsonVisitor {
    type Value = Json;

    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a JSON value")
    }

    fn visit_unit<E>(self) -> Result<Json, E> {
        Ok(Json::Null)
    }

    fn visit_bool<E>(self, value: bool) -> Result<Json, E> {
        Ok(Json::Bool(value))
    }

    fn visit_i64<E>(self, _: i64) -> Result<Json, E> {
        Ok(Json::Number)
    }

    fn visit_u64<E>(self, _: u64) -> Result<Json, E> {
        Ok(Json::Number)
    }

    fn visit_f64<E>(self, _: f64) -> Result<Json, E> {
        Ok(Json::Number)
    }

    fn visit_str<E>(self, value: &str) -> Result<Json, E> {
        Ok(Json::String(value.to_owned()))
    }

    fn visit_string<E>(self, value: String) -> Result<Json, E> {
        Ok(Json::String(value))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Json, A::Error> {
        let mut items = Vec::new();
        while let Some(item) = seq.next_element()? {
            items.push(item);
        }
        Ok(Json::Array(items))
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Json, A::Error> {
        let mut entries: Vec<(String, Json)> = Vec::new();
        while let Some((key, value)) = map.next_entry::<String, Json>()? {
            match entries.iter_mut().find(|(k, _)| *k == key) {
                Some(entry) => entry.1 = value,
                None => entries.push((key, value)),
            }
        }
        Ok(Json::Object(entries))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::graph::test_util::{temp_root, write};

    /// Resolves `spec` from `<root>/<from>` and describes the result relative
    /// to `root`.
    fn resolve(root: &Path, from: &str, spec: &str) -> String {
        let mut resolver = Resolver::new(crate::config::default_types_from_source());
        describe(root, resolver.resolve(&root.join(from), spec))
    }

    fn describe(root: &Path, resolution: Resolution) -> String {
        match resolution {
            Resolution::Found(path) => path
                .strip_prefix(root)
                .unwrap_or_else(|_| panic!("{} is outside the root", path.display()))
                .to_string_lossy()
                .into_owned(),
            Resolution::External => "external".into(),
            Resolution::Missing(reason) => format!("missing: {reason}"),
            Resolution::DeclaredMissing(reason) => format!("declared missing: {reason}"),
            Resolution::Unbuilt(reason) => format!("unbuilt: {reason}"),
        }
    }

    fn package(root: &Path, name: &str, manifest: &str, files: &[&str]) {
        write(root, &format!("node_modules/{name}/package.json"), manifest);
        for file in files {
            write(root, &format!("node_modules/{name}/{file}"), "export {};");
        }
    }

    #[test]
    fn relative_imports_try_each_declaration_extension_then_index() {
        let root = temp_root();
        let root = root.path();
        for file in [
            "a.d.ts",
            "b.d.mts",
            "c.d.cts",
            "dir/index.d.ts",
            "dir.d.ts",
            "x.y.d.ts",
        ] {
            write(root, file, "export {};");
        }
        assert_eq!(resolve(root, "i.d.ts", "./a"), "a.d.ts");
        assert_eq!(resolve(root, "i.d.ts", "./b"), "b.d.mts");
        assert_eq!(resolve(root, "i.d.ts", "./c"), "c.d.cts");
        assert_eq!(resolve(root, "i.d.ts", "./dir"), "dir.d.ts");
        assert_eq!(resolve(root, "i.d.ts", "./dir/"), "dir/index.d.ts");
        assert_eq!(resolve(root, "i.d.ts", "./x.y"), "x.y.d.ts");
        assert_eq!(resolve(root, "dir/sub/i.d.ts", "../../a"), "a.d.ts");
        assert_eq!(resolve(root, "dir/sub/i.d.ts", ".."), "dir/index.d.ts");
    }

    #[test]
    fn script_extensions_map_to_their_declarations() {
        let root = temp_root();
        let root = root.path();
        for file in ["a.d.ts", "b.d.mts", "c.d.cts", "d.d.ts"] {
            write(root, file, "export {};");
        }
        assert_eq!(resolve(root, "i.d.ts", "./a.js"), "a.d.ts");
        assert_eq!(resolve(root, "i.d.ts", "./b.mjs"), "b.d.mts");
        assert_eq!(resolve(root, "i.d.ts", "./c.cjs"), "c.d.cts");
        assert_eq!(resolve(root, "i.d.ts", "./d.ts"), "d.d.ts");
        assert_eq!(resolve(root, "i.d.ts", "./a.d.ts"), "a.d.ts");
    }

    #[test]
    fn unresolved_relative_imports_are_missing_unless_they_name_an_asset() {
        let root = temp_root();
        let root = root.path();
        write(root, "only.js", "");
        write(root, "styles.css", "");
        assert_eq!(
            resolve(root, "i.d.ts", "./nope"),
            "missing: no declaration file found"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "./only.js"),
            "missing: no declaration file found"
        );
        assert_eq!(resolve(root, "i.d.ts", "./styles.css"), "external");
    }

    #[test]
    fn exports_conditions_match_in_key_order_and_fall_through() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "order",
            r#"{"exports": {"default": "./d.d.ts", "types": "./t.d.ts"}}"#,
            &["d.d.ts", "t.d.ts"],
        );
        package(
            root,
            "fallthrough",
            r#"{"exports": {"require": "./r.d.ts", "types": "./gone.d.ts", "import": "./i.js"}}"#,
            &["r.d.ts", "i.d.ts"],
        );
        package(
            root,
            "nested",
            r#"{"exports": {".": [{"node": "./n.d.ts"}, {"import": {"types": "./t.d.ts"}}]}}"#,
            &["n.d.ts", "t.d.ts"],
        );
        assert_eq!(
            resolve(root, "i.d.ts", "order"),
            "node_modules/order/d.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "fallthrough"),
            "node_modules/fallthrough/i.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "nested"),
            "node_modules/nested/t.d.ts"
        );
    }

    #[test]
    fn exports_null_and_unmatched_subpaths_never_fall_back() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "blocked",
            r#"{"types": "./index.d.ts", "exports": {".": "./index.d.ts", "./hidden": null}}"#,
            &["index.d.ts", "hidden.d.ts", "other.d.ts"],
        );
        assert_eq!(
            resolve(root, "i.d.ts", "blocked/hidden"),
            "missing: `exports` maps `./hidden` to null"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "blocked/other"),
            "missing: `exports` does not export `./other`"
        );
    }

    #[test]
    fn exports_patterns_prefer_the_most_specific_key() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "wild",
            r#"{"exports": {
                "./*": "./all/*.d.ts",
                "./a/*.js": "./js/*.d.ts",
                "./a/*": "./a/*.d.ts",
                "./empty*": "./e/index*.d.ts",
                "./private/*": null
            }}"#,
            &["all/x.d.ts", "js/y.d.ts", "a/z.d.ts", "e/index.d.ts"],
        );
        assert_eq!(
            resolve(root, "i.d.ts", "wild/x"),
            "node_modules/wild/all/x.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "wild/a/y.js"),
            "node_modules/wild/js/y.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "wild/a/z"),
            "node_modules/wild/a/z.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "wild/empty"),
            "node_modules/wild/e/index.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "wild/private/x"),
            "missing: `exports` maps `./private/x` to null"
        );
        assert!(resolve(root, "i.d.ts", "wild/../x").starts_with("missing:"));
    }

    #[test]
    fn pattern_keys_sort_like_typescript() {
        let mut keys = vec!["./*", "./a/*.js", "./a/*", "./ab*"];
        keys.sort_by(|a, b| compare_pattern_keys(a, b));
        assert_eq!(keys, ["./a/*.js", "./a/*", "./ab*", "./*"]);
    }

    #[test]
    fn exports_sugar_strings_and_mixed_keys() {
        let root = temp_root();
        let root = root.path();
        package(root, "sugar", r#"{"exports": "./s.d.ts"}"#, &["s.d.ts"]);
        package(
            root,
            "conditions",
            r#"{"exports": {"types": "./c.d.ts"}}"#,
            &["c.d.ts"],
        );
        package(
            root,
            "mixed",
            r#"{"exports": {".": "./m.d.ts", "types": "./t.d.ts"}}"#,
            &["m.d.ts", "t.d.ts"],
        );
        assert_eq!(
            resolve(root, "i.d.ts", "sugar"),
            "node_modules/sugar/s.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "sugar/x"),
            "missing: `exports` does not export `./x`"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "conditions"),
            "node_modules/conditions/c.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "mixed"),
            "node_modules/mixed/m.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "mixed/x"),
            "missing: `exports` mixes subpath and condition keys"
        );
    }

    #[test]
    fn exports_edge_shapes_are_missing() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "bare-target",
            r#"{"exports": "dist/x.d.ts"}"#,
            &["dist/x.d.ts"],
        );
        package(
            root,
            "require-only",
            r#"{"exports": {"require": "./r.d.ts"}}"#,
            &["r.d.ts"],
        );
        package(root, "empty-array", r#"{"exports": {".": []}}"#, &[]);
        package(root, "number", r#"{"exports": {".": 1}}"#, &[]);
        let missing = |spec| resolve(root, "i.d.ts", spec);
        assert_eq!(
            missing("bare-target"),
            "missing: `exports` target `dist/x.d.ts` does not start with `./`"
        );
        assert_eq!(
            missing("require-only"),
            "missing: `exports` has no `types`, `import` or `default` condition for `.`"
        );
        assert_eq!(
            missing("empty-array"),
            "missing: an `exports` target is empty"
        );
        assert_eq!(
            missing("number"),
            "missing: an `exports` target is not a string, object, array or null"
        );
    }

    #[test]
    fn declared_declarations_that_do_not_exist_are_missing() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "react-aria-components",
            r#"{
                "source": "exports/index.ts",
                "types": "./dist/types/exports/index.d.ts",
                "exports": {".": {
                    "source": "./exports/index.ts",
                    "types": "./dist/types/exports/index.d.ts",
                    "import": "./dist/exports/index.mjs",
                    "require": "./dist/exports/index.cjs"
                }}
            }"#,
            &["exports/index.ts"],
        );
        assert_eq!(
            resolve(root, "i.d.ts", "react-aria-components"),
            "declared missing: its declaration file `dist/types/exports/index.d.ts` does not exist"
        );
    }

    #[test]
    fn packages_without_declarations_are_external() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "node_modules/react/package.json",
            r#"{"main": "index.js", "exports": {".": {"react-server": "./server.js", "default": "./index.js"}, "./jsx-runtime": "./jsx-runtime.js"}}"#,
        );
        write(root, "node_modules/react/index.js", "");
        write(
            root,
            "node_modules/plain/package.json",
            r#"{"main": "lib.js"}"#,
        );
        write(
            root,
            "node_modules/lodash/package.json",
            r#"{"main": "lodash.js"}"#,
        );
        write(root, "node_modules/lodash/debounce.js", "");
        assert_eq!(resolve(root, "i.d.ts", "react"), "external");
        assert_eq!(resolve(root, "i.d.ts", "react/jsx-runtime"), "external");
        assert_eq!(resolve(root, "i.d.ts", "plain"), "external");
        assert_eq!(resolve(root, "i.d.ts", "lodash/debounce"), "external");
        assert_eq!(resolve(root, "i.d.ts", "node:fs"), "external");
        assert_eq!(resolve(root, "i.d.ts", "fs/promises"), "external");
        write(root, "node_modules/@types/estree/index.d.ts", "export {};");
        write(
            root,
            "node_modules/@types/scope__typed/index.d.ts",
            "export {};",
        );
        assert_eq!(resolve(root, "i.d.ts", "estree"), "external");
        assert_eq!(resolve(root, "i.d.ts", "@scope/typed"), "external");
        assert_eq!(
            resolve(root, "i.d.ts", "left-pad"),
            "missing: package `left-pad` is not installed"
        );
    }

    #[test]
    fn unplugin_resolves_the_declaration_beside_its_import_target() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "unplugin",
            r#"{
                "types": "./dist/index.d.ts",
                "exports": {
                    ".": {"import": "./dist/index.js", "require": "./dist/index.cjs"},
                    "./dist/*": "./dist/*"
                }
            }"#,
            &["dist/index.d.ts", "dist/index.d.cts"],
        );
        assert_eq!(
            resolve(root, "i.d.ts", "unplugin"),
            "node_modules/unplugin/dist/index.d.ts"
        );
    }

    #[test]
    fn spectrum_icons_pattern_exports() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "@spectrum-icons/workflow",
            r#"{"exports": {
                "./package.json": "./package.json",
                "./*": {"types": "./*.d.ts", "import": "./*.module.mjs", "require": "./*.js"}
            }}"#,
            &["Add.d.ts"],
        );
        assert_eq!(
            resolve(root, "i.d.ts", "@spectrum-icons/workflow/Add"),
            "node_modules/@spectrum-icons/workflow/Add.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "@spectrum-icons/workflow/Gone"),
            "declared missing: its declaration file `Gone.d.ts` does not exist"
        );
    }

    #[test]
    fn manifests_without_exports_use_typings_types_main_then_index() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "typings",
            r#"{"typings": "./a.d.ts", "types": "./b.d.ts"}"#,
            &["a.d.ts", "b.d.ts"],
        );
        package(
            root,
            "types",
            r#"{"types": "lib/b.d.ts", "main": "m.js"}"#,
            &["lib/b.d.ts", "m.d.ts"],
        );
        package(
            root,
            "main",
            r#"{"main": "./dist/main.js"}"#,
            &["dist/main.d.ts"],
        );
        package(
            root,
            "types-dir",
            r#"{"types": "./dist"}"#,
            &["dist/index.d.ts"],
        );
        package(root, "index", r#"{}"#, &["index.d.ts"]);
        package(root, "name-only", r#"{"name": "x"}"#, &["index.d.ts"]);
        package(
            root,
            "types-gone",
            r#"{"types": "./gone.d.ts", "main": "m.js"}"#,
            &["m.d.ts"],
        );
        let r = |spec| resolve(root, "i.d.ts", spec);
        assert_eq!(r("typings"), "node_modules/typings/a.d.ts");
        assert_eq!(r("types"), "node_modules/types/lib/b.d.ts");
        assert_eq!(r("main"), "node_modules/main/dist/main.d.ts");
        assert_eq!(r("types-dir"), "node_modules/types-dir/dist/index.d.ts");
        assert_eq!(r("index"), "node_modules/index/index.d.ts");
        assert_eq!(r("name-only"), "node_modules/name-only/index.d.ts");
        assert_eq!(
            r("types-gone"),
            "declared missing: its declaration file `gone.d.ts` does not exist"
        );
    }

    #[test]
    fn subpaths_without_exports_resolve_files_and_nested_packages() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "deep",
            r#"{"main": "index.js"}"#,
            &["index.d.ts", "lib/a.d.ts"],
        );
        write(
            root,
            "node_modules/deep/nested/package.json",
            r#"{"types": "./n.d.ts"}"#,
        );
        write(root, "node_modules/deep/nested/n.d.ts", "export {};");
        assert_eq!(
            resolve(root, "i.d.ts", "deep/lib/a"),
            "node_modules/deep/lib/a.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "deep/lib/a.js"),
            "node_modules/deep/lib/a.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "deep/nested"),
            "node_modules/deep/nested/n.d.ts"
        );
    }

    #[test]
    fn source_only_packages_use_the_types_from_source_templates() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "built",
            r#"{"main": "dist/main.js", "source": "src/index.ts"}"#,
            &["dist/types/src/index.d.ts"],
        );
        // Only the second template's output exists.
        package(
            root,
            "built-to-dist",
            r#"{"source": "src/index.ts"}"#,
            &["dist/src/index.d.ts"],
        );
        package(
            root,
            "unbuilt",
            r#"{"main": "dist/main.js", "source": "./src/index.tsx"}"#,
            &[],
        );
        assert_eq!(
            resolve(root, "i.d.ts", "built"),
            "node_modules/built/dist/types/src/index.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "built-to-dist"),
            "node_modules/built-to-dist/dist/src/index.d.ts"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "unbuilt"),
            "unbuilt: has no declarations at dist/types/src/index.d.ts or dist/src/index.d.ts or src/index.d.ts; build it first"
        );
    }

    #[test]
    fn declared_types_win_over_the_types_from_source_templates() {
        let root = temp_root();
        let root = root.path();
        let manifest = r#"{"source": "src/index.ts", "types": "./dist/types/custom.d.ts"}"#;
        package(
            root,
            "declared",
            manifest,
            &["dist/types/custom.d.ts", "dist/types/src/index.d.ts"],
        );
        package(
            root,
            "declared-unbuilt",
            manifest,
            &["dist/types/src/index.d.ts"],
        );
        assert_eq!(
            resolve(root, "i.d.ts", "declared"),
            "node_modules/declared/dist/types/custom.d.ts"
        );
        // A missing declared file is reported, not replaced by a template's output.
        assert_eq!(
            resolve(root, "i.d.ts", "declared-unbuilt"),
            "declared missing: its declaration file `dist/types/custom.d.ts` does not exist"
        );
    }

    #[test]
    fn types_versions_is_ignored_with_one_warning_per_package() {
        let root = temp_root();
        let root = root.path();
        package(
            root,
            "versioned",
            r#"{"name": "versioned", "types": "./index.d.ts", "typesVersions": {"*": {"*": ["ts4/*"]}}}"#,
            &["index.d.ts", "sub.d.ts", "ts4/index.d.ts"],
        );
        let mut resolver = Resolver::new(Vec::new());
        let from = root.join("i.d.ts");
        assert_eq!(
            describe(root, resolver.resolve(&from, "versioned")),
            "node_modules/versioned/index.d.ts"
        );
        assert_eq!(
            describe(root, resolver.resolve(&from, "versioned/sub")),
            "node_modules/versioned/sub.d.ts"
        );
        assert_eq!(
            resolver.take_warnings(),
            ["`versioned` uses `typesVersions`, which tsdiff ignores; resolving its declarations without it"]
        );
    }

    #[test]
    fn the_nearest_package_directory_is_terminal() {
        let root = temp_root();
        let root = root.path();
        package(root, "dep", r#"{"types": "./outer.d.ts"}"#, &["outer.d.ts"]);
        write(
            root,
            "packages/a/node_modules/dep/package.json",
            r#"{"types": "./gone.d.ts"}"#,
        );
        write(
            root,
            "packages/b/node_modules/dep/package.json",
            r#"{"types": "./inner.d.ts"}"#,
        );
        write(root, "packages/b/node_modules/dep/inner.d.ts", "export {};");
        assert_eq!(
            resolve(root, "packages/a/src/i.d.ts", "dep"),
            "declared missing: its declaration file `gone.d.ts` does not exist"
        );
        assert_eq!(
            resolve(root, "packages/b/src/i.d.ts", "dep"),
            "packages/b/node_modules/dep/inner.d.ts"
        );
        assert_eq!(
            resolve(root, "packages/c/i.d.ts", "dep"),
            "node_modules/dep/outer.d.ts"
        );
        // A directory named `node_modules` is never searched for `node_modules/node_modules`.
        assert_eq!(
            resolve(root, "node_modules/x/i.d.ts", "dep"),
            "node_modules/dep/outer.d.ts"
        );
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_packages_resolve_to_their_real_paths() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "packages/a/package.json",
            r#"{"name": "a", "types": "./dist/a.d.ts"}"#,
        );
        write(root, "packages/a/dist/a.d.ts", "export {};");
        fs::create_dir_all(root.join("node_modules")).unwrap();
        std::os::unix::fs::symlink(root.join("packages/a"), root.join("node_modules/a")).unwrap();
        assert_eq!(
            resolve(root, "packages/b/i.d.ts", "a"),
            "packages/a/dist/a.d.ts"
        );
    }

    #[test]
    fn packages_can_import_themselves_through_exports() {
        let root = temp_root();
        let root = root.path();
        write(
            root,
            "packages/self/package.json",
            r#"{"name": "@x/self", "exports": {".": "./index.d.ts", "./sub": {"types": "./sub.d.ts"}}}"#,
        );
        write(root, "packages/self/index.d.ts", "export {};");
        write(root, "packages/self/sub.d.ts", "export {};");
        write(
            root,
            "packages/plain/package.json",
            r#"{"name": "plain", "types": "./index.d.ts"}"#,
        );
        write(root, "packages/plain/index.d.ts", "export {};");
        assert_eq!(
            resolve(root, "packages/self/lib/i.d.ts", "@x/self"),
            "packages/self/index.d.ts"
        );
        assert_eq!(
            resolve(root, "packages/self/lib/i.d.ts", "@x/self/sub"),
            "packages/self/sub.d.ts"
        );
        // Self-reference needs `exports`.
        assert_eq!(
            resolve(root, "packages/plain/i.d.ts", "plain"),
            "missing: package `plain` is not installed"
        );
    }

    #[test]
    fn invalid_manifests_and_specifiers_are_missing() {
        let root = temp_root();
        let root = root.path();
        write(root, "node_modules/broken/package.json", "{");
        assert!(resolve(root, "i.d.ts", "broken").starts_with("missing: invalid "));
        assert_eq!(
            resolve(root, "i.d.ts", "#internal"),
            "missing: package `imports` (`#…`) are not supported"
        );
        assert_eq!(
            resolve(root, "i.d.ts", "@scope"),
            "missing: `@scope` is not a valid package name"
        );
    }

    #[test]
    fn json_keeps_key_order_and_the_last_duplicate_value() {
        let json: Json =
            serde_json::from_str(r#"{"b": 1, "a": {"y": null, "x": [true]}, "b": "last"}"#)
                .unwrap();
        let Json::Object(entries) = &json else {
            panic!()
        };
        let keys: Vec<_> = entries.iter().map(|(k, _)| k.as_str()).collect();
        assert_eq!(keys, ["b", "a"]);
        assert_eq!(json.get("b"), Some(&Json::String("last".into())));
        let Some(Json::Object(inner)) = json.get("a") else {
            panic!()
        };
        assert_eq!(inner[0].0, "y");
    }

    #[test]
    fn package_names_split_from_their_subpaths() {
        assert_eq!(split_package_name("pkg"), Some(("pkg", ".".into())));
        assert_eq!(split_package_name("pkg/a/b"), Some(("pkg", "./a/b".into())));
        assert_eq!(split_package_name("@s/pkg"), Some(("@s/pkg", ".".into())));
        assert_eq!(
            split_package_name("@s/pkg/a"),
            Some(("@s/pkg", "./a".into()))
        );
        assert_eq!(split_package_name("@s"), None);
        assert_eq!(split_package_name("@s/"), None);
    }
}
