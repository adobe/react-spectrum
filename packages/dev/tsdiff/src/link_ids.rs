//! Stable declaration ids for `api.json`.
//!
//! ts-doc names each declaration `<absolute file>:<Name>`. That id is a key
//! in `links`, the `id` of every `{"type": "link"}` reference, and the `id` of
//! declaration nodes such as `interface`, `alias`, `function` and `component`.
//! The file is the declaration file it was read from, wherever its package is:
//!
//! - a workspace checkout: `/repo/packages/react-stately/dist/types/src/calendar/types.d.ts:DateValue`
//! - a published install: `/tmp/x/node_modules/react-stately/dist/types/src/calendar/types.d.ts:DateValue`
//! - hand-written declarations: `/repo/packages/@react-types/shared/src/dom.d.ts:DOMProps`
//!
//! Raw ids therefore differ between checkouts, and so between base and branch.
//!
//! [`stabilize`] rewrites every id to `<package>:<Name>`, where `<package>` is
//! the `name` in the nearest `package.json` above the file. When one `api.json`
//! has several declarations with the same `<package>:<Name>`, each becomes
//! `<package>:<path>:<Name>`. `<path>` is the file relative to the package
//! root, without a leading `dist/types/` and without its extension, so it
//! names the source file the declarations were built from, as a hand-written
//! declaration file's path does: `react-stately:src/calendar/types:DateValue`.
//! The name always follows the last `:`.
//!
//! An id keeps its raw form when its file isn't an absolute path, has no named
//! `package.json` above it, or still ties with another declaration after
//! adding `<path>`.
//!
//! A declaration can therefore be `<package>:<Name>` in one `api.json` and have
//! a `<path>` in another, and `<package>:<Name>` can be a different declaration
//! in each. So [`stabilize`] also adds a top-level `fullIds` object that maps
//! each id it shortened to its `<package>:<path>:<Name>` form, which is the
//! same in every `api.json`.

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::Serialize;
use serde_json::Value;

/// Finds the package that owns a file, caching every directory it visits.
#[derive(Default)]
pub struct PackageResolver {
    owners: HashMap<PathBuf, Option<Owner>>,
}

#[derive(Clone)]
struct Owner {
    name: String,
    root: PathBuf,
}

impl PackageResolver {
    /// The owning package's name, and `file` relative to that package's root
    /// with `/` separators.
    fn resolve(&mut self, file: &Path) -> Option<(String, String)> {
        let owner = self.owner_of_dir(file.parent()?)?;
        let rel = file.strip_prefix(&owner.root).ok()?;
        let rel: Vec<_> = rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy())
            .collect();
        Some((owner.name, rel.join("/")))
    }

    fn owner_of_dir(&mut self, dir: &Path) -> Option<Owner> {
        let mut visited = Vec::new();
        let mut found = None;
        for ancestor in dir.ancestors() {
            if let Some(cached) = self.owners.get(ancestor) {
                found = cached.clone();
                break;
            }
            visited.push(ancestor.to_path_buf());
            if let Some(name) = package_name(&ancestor.join("package.json")) {
                found = Some(Owner {
                    name,
                    root: ancestor.to_path_buf(),
                });
                break;
            }
        }
        for dir in visited {
            self.owners.insert(dir, found.clone());
        }
        found
    }
}

/// The `name` field of a manifest. Nameless manifests, such as
/// `{"type": "module"}` stubs inside `dist/`, don't mark a package root.
fn package_name(manifest: &Path) -> Option<String> {
    let text = std::fs::read_to_string(manifest).ok()?;
    let manifest: Value = serde_json::from_str(&text).ok()?;
    manifest.get("name")?.as_str().map(str::to_owned)
}

/// Rewrites every declaration id in an `api.json` document and adds `fullIds`,
/// as described in the module docs. All other text, including formatting and
/// key order, is kept.
pub fn stabilize(json: &str, resolver: &mut PackageResolver) -> Result<String> {
    let doc: Value = serde_json::from_str(json).context("parsing api.json")?;
    anyhow::ensure!(doc.is_object(), "api.json isn't a JSON object");
    let mut ids = HashSet::new();
    if let Some(links) = doc.get("links").and_then(Value::as_object) {
        ids.extend(links.keys().map(String::as_str));
    }
    collect_ids(&doc, &mut ids);

    // (package, name) -> [(raw id, file relative to the package root)]
    let mut groups: HashMap<(String, &str), Vec<(&str, String)>> = HashMap::new();
    for id in ids {
        let Some((file, name)) = id.rsplit_once(':') else {
            continue;
        };
        let file = Path::new(file);
        if name.is_empty() || !file.is_absolute() {
            continue;
        }
        if let Some((package, rel)) = resolver.resolve(file) {
            groups.entry((package, name)).or_default().push((id, rel));
        }
    }

    let mut stable: HashMap<&str, String> = HashMap::new();
    let mut full_ids = BTreeMap::new();
    for ((package, name), decls) in &groups {
        if let [(id, rel)] = &decls[..] {
            let short = format!("{package}:{name}");
            full_ids.insert(
                short.clone(),
                format!("{package}:{}:{name}", layout_independent(rel)),
            );
            stable.insert(*id, short);
            continue;
        }
        let mut by_path: HashMap<&str, Vec<&str>> = HashMap::new();
        for (id, rel) in decls {
            by_path.entry(layout_independent(rel)).or_default().push(id);
        }
        for (path, ids) in by_path {
            if let [id] = ids[..] {
                stable.insert(id, format!("{package}:{path}:{name}"));
            }
        }
    }

    if stable.is_empty() {
        return Ok(json.to_owned());
    }
    let json = replace_strings(json, &stable);
    if full_ids.is_empty() {
        return Ok(json);
    }
    Ok(append_member(&json, "fullIds", &full_ids))
}

/// Adds `"<key>": <value>` as the last member of the top-level object in
/// `json`, indented like `serde_json::to_string_pretty`.
pub(crate) fn append_member<T: Serialize + ?Sized>(json: &str, key: &str, value: &T) -> String {
    let end = json.trim_end();
    let body = end.strip_suffix('}').unwrap_or(end).trim_end();
    let comma = if body.ends_with('{') { "" } else { "," };
    let value = serde_json::to_string_pretty(value)
        .expect("an api.json member serializes")
        .replace('\n', "\n  ");
    format!(
        "{body}{comma}\n  {}: {value}\n}}{}",
        Value::String(key.to_owned()),
        &json[end.len()..]
    )
}

fn collect_ids<'a>(value: &'a Value, ids: &mut HashSet<&'a str>) {
    match value {
        Value::Object(map) => {
            if let Some(Value::String(id)) = map.get("id") {
                ids.insert(id);
            }
            map.values().for_each(|v| collect_ids(v, ids));
        }
        Value::Array(items) => items.iter().for_each(|v| collect_ids(v, ids)),
        _ => {}
    }
}

/// `rel` without a leading `dist/types/` or its extension, so a built
/// declaration file names the source file it was built from.
fn layout_independent(rel: &str) -> &str {
    let rel = rel.strip_prefix("dist/types/").unwrap_or(rel);
    [".d.ts", ".d.mts", ".d.cts", ".tsx", ".ts", ".mts", ".cts"]
        .iter()
        .find_map(|ext| rel.strip_suffix(ext))
        .unwrap_or(rel)
}

/// Replaces each JSON string token whose value is a key of `map`. `json` must
/// be valid JSON, so every unescaped `"` delimits a string.
fn replace_strings(json: &str, map: &HashMap<&str, String>) -> String {
    let bytes = json.as_bytes();
    let mut out = String::with_capacity(json.len());
    let (mut copied, mut pos) = (0, 0);
    while let Some(offset) = bytes[pos..].iter().position(|&b| b == b'"') {
        let start = pos + offset;
        let mut end = start + 1;
        let mut escaped = false;
        while bytes[end] != b'"' {
            if bytes[end] == b'\\' {
                escaped = true;
                end += 1;
            }
            end += 1;
        }
        let value = if escaped {
            serde_json::from_str::<String>(&json[start..=end])
                .ok()
                .map(Cow::Owned)
        } else {
            Some(Cow::Borrowed(&json[start + 1..end]))
        };
        if let Some(replacement) = value.and_then(|v| map.get(v.as_ref())) {
            out.push_str(&json[copied..start]);
            out.push_str(&Value::String(replacement.clone()).to_string());
            copied = end + 1;
        }
        pos = end + 1;
    }
    out.push_str(&json[copied..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn write_manifest(dir: &Path, manifest: &str) {
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join("package.json"), manifest).unwrap();
    }

    /// Lays out `main`, `stately` and `dep` under `root`, as a workspace
    /// (`packages/<name>`) or a published install (`node_modules/<name>`), each
    /// with its declarations in `dist/types/src/*.d.ts`, and returns an
    /// api.json whose ids point into them. `stately` declares `DateValue`
    /// twice.
    fn fixture(root: &Path, published: bool) -> String {
        let parent = if published {
            "node_modules"
        } else {
            "packages"
        };
        let mut file = HashMap::new();
        for name in ["main", "stately", "dep"] {
            let dir = root.join(parent).join(name);
            write_manifest(&dir, &format!(r#"{{"name":"{name}"}}"#));
            file.insert(name, format!("{}/dist/types/src", dir.display()));
        }
        // A nameless manifest between a file and its package root.
        write_manifest(Path::new(&file["dep"]), r#"{"type":"module"}"#);

        let main = format!("{}/Main.d.ts:MainProps", file["main"]);
        let calendar = format!("{}/calendar/types.d.ts:DateValue", file["stately"]);
        let datepicker = format!("{}/datepicker/types.d.ts:DateValue", file["stately"]);
        let dep = format!("{}/index.d.ts:Dep", file["dep"]);
        serde_json::to_string_pretty(&serde_json::json!({
            "exports": {"MainProps": {"type": "interface", "id": main, "name": "MainProps", "properties": {
                "start": {"type": "property", "name": "start", "value": {"type": "link", "id": calendar}},
                "end": {"type": "property", "name": "end", "value": {"type": "link", "id": datepicker}},
                "dep": {"type": "property", "name": "dep", "value": {"type": "link", "id": dep}},
            }}},
            "links": {
                calendar.clone(): {"type": "alias", "id": calendar, "name": "DateValue", "value": {"type": "string"}},
                datepicker.clone(): {"type": "alias", "id": datepicker, "name": "DateValue", "value": {"type": "number"}},
                dep.clone(): {"type": "interface", "id": dep, "name": "Dep", "properties": {}},
            },
        }))
        .unwrap()
    }

    fn ids(json: &str) -> Vec<String> {
        let doc: Value = serde_json::from_str(json).unwrap();
        let mut ids = HashSet::new();
        ids.extend(doc["links"].as_object().unwrap().keys().map(String::as_str));
        collect_ids(&doc, &mut ids);
        let mut ids: Vec<_> = ids.into_iter().map(str::to_owned).collect();
        ids.sort();
        ids
    }

    #[test]
    fn same_packages_in_different_directories_get_identical_ids() {
        let (a, b, npm) = (
            TempDir::new().unwrap(),
            TempDir::new().unwrap(),
            TempDir::new().unwrap(),
        );
        let mut resolver = PackageResolver::default();
        let a_out = stabilize(&fixture(a.path(), false), &mut resolver).unwrap();
        let b_out = stabilize(&fixture(b.path(), false), &mut resolver).unwrap();
        let npm_out = stabilize(&fixture(npm.path(), true), &mut resolver).unwrap();
        assert_eq!(a_out, b_out);
        assert_eq!(a_out, npm_out);
        assert!(ids(&a_out).contains(&"main:MainProps".to_owned()));
    }

    #[test]
    fn same_name_in_one_package_adds_the_layout_independent_path() {
        let root = TempDir::new().unwrap();
        let out = stabilize(&fixture(root.path(), true), &mut PackageResolver::default()).unwrap();
        assert_eq!(
            ids(&out),
            [
                "dep:Dep",
                "main:MainProps",
                "stately:src/calendar/types:DateValue",
                "stately:src/datepicker/types:DateValue",
            ]
        );
    }

    #[test]
    fn cross_package_reference_names_the_owning_package() {
        let root = TempDir::new().unwrap();
        let out = stabilize(
            &fixture(root.path(), false),
            &mut PackageResolver::default(),
        )
        .unwrap();
        let doc: Value = serde_json::from_str(&out).unwrap();
        let dep = &doc["exports"]["MainProps"]["properties"]["dep"]["value"]["id"];
        assert_eq!(dep, "dep:Dep");
        assert_eq!(doc["links"]["dep:Dep"]["id"], "dep:Dep");
    }

    #[test]
    fn leaves_other_strings_and_formatting_alone() {
        let root = TempDir::new().unwrap();
        write_manifest(&root.path().join("pkg"), r#"{"name":"pkg"}"#);
        let raw = format!("{}/pkg/dist/types/src/a.d.ts:A", root.path().display());
        let input = format!(
            "{{\n  \"exports\": {{\"A\": {{\"type\": \"interface\", \"id\": \"{raw}\",\n    \
             \"description\": \"See \\\"{raw}\\\"\", \"extends\": [{{\"type\": \"link\", \"id\": \"@pkg:Base\"}}]}}}},\n  \
             \"links\": {{\"/no-such-tsdiff-root/x.ts:X\": {{\"type\": \"any\"}}}}\n}}\n"
        );
        let out = stabilize(&input, &mut PackageResolver::default()).unwrap();
        let replaced = input.replacen(&format!("\"{raw}\""), "\"pkg:A\"", 1);
        let full_ids = ",\n  \"fullIds\": {\n    \"pkg:A\": \"pkg:src/a:A\"\n  }\n}\n";
        assert_eq!(out, replaced.replacen("\n}\n", full_ids, 1));
        assert_eq!(
            stabilize(&out, &mut PackageResolver::default()).unwrap(),
            out
        );
    }

    #[test]
    fn full_ids_map_each_shortened_id_to_its_path() {
        let root = TempDir::new().unwrap();
        let out = stabilize(&fixture(root.path(), true), &mut PackageResolver::default()).unwrap();
        let doc: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(
            doc["fullIds"],
            serde_json::json!({
                "dep:Dep": "dep:src/index:Dep",
                "main:MainProps": "main:src/Main:MainProps",
            })
        );
    }
}
