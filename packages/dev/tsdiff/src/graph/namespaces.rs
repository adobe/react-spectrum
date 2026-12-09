//! Namespace imports (U16).
//!
//! ts-doc reads `import * as ns from "x"` as a reference with no imported
//! name, which its packager can't follow, so an exported `ns` and `typeof ns`
//! become the plain name `ns`, and a qualified name such as `ns.T` becomes the
//! plain name `ns.T`. [`expand`] replaces each namespace import of a
//! declaration file with an object type that has a property for each of the
//! file's exports, each a reference to that export, and each qualified name
//! `ns.T` with a reference to the export `T`.
//!
//! The object has no name, as a namespace's type hasn't, and lists the file's
//! types along with its values. A namespace import is left as it is when its
//! file has an `export =`, or when it reaches the importing file, since
//! ts-doc's packager doesn't end a cycle through an object type. `ns.T.U` and
//! `ns.T` for a `T` the file doesn't export stay plain names, and so does
//! `ns.T` as the type of an export itself, as in `export declare const x:
//! ns.T`, since ts-doc gives `x` that very type, which would then take `T`'s
//! id and name.

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use swc_core::ecma::atoms::Atom;
use ts_doc::{AssetId, Property, Type, API};

use super::Asset;

/// The specifier of a reference to an export of `module` through a
/// namespace, which resolves to `module`.
fn marker(module: AssetId) -> String {
    format!("\0__tsdiff_namespace_{module}")
}

/// Adds the specifier of each namespace import that a qualified name such as
/// `ns.T` uses to `api`'s dependencies, so the file it imports is read. ts-doc
/// adds it for most uses of `ns`, but not for `ns.T` in an interface's
/// `extends`.
pub(super) fn add_dependencies(api: &mut API) {
    let heads: HashSet<&str> = api
        .types
        .iter()
        .filter_map(|ty| match ty {
            Type::Identifier { name } => qualified(name).map(|(namespace, _)| namespace),
            _ => None,
        })
        .collect();
    let specifiers: Vec<Atom> = api
        .types
        .iter()
        .filter_map(|ty| match ty {
            Type::Reference {
                specifier,
                imported: None,
                local: Some(local),
            } if heads.contains(local.as_str()) => Some(specifier.clone()),
            _ => None,
        })
        .collect();
    api.dependencies.extend(specifiers);
}

/// Replaces the namespace imports and the qualified names through them that
/// ts-doc can't follow, in every asset.
pub(super) fn expand(assets: &mut [Asset]) {
    let mut reach = HashMap::new();
    for importer in 0..assets.len() {
        let mut objects = Vec::new();
        let mut namespaces: HashMap<Atom, Option<AssetId>> = HashMap::new();
        for (index, ty) in assets[importer].api.types.iter().enumerate() {
            let Type::Reference {
                specifier,
                imported: None,
                local: Some(local),
            } = ty
            else {
                continue;
            };
            let module = assets[importer]
                .resolutions
                .get(specifier.as_str())
                .copied()
                .filter(|&module| expandable(assets, &mut reach, importer, module));
            if let Some(module) = module {
                objects.push((index, module));
            }
            namespaces
                .entry(local.clone())
                .and_modify(|known| {
                    if *known != module {
                        *known = None;
                    }
                })
                .or_insert(module);
        }

        let exported = exported(&assets[importer].api);
        let mut names = Vec::new();
        for (index, ty) in assets[importer].api.types.iter().enumerate() {
            let Type::Identifier { name } = ty else {
                continue;
            };
            let Some((namespace, export)) = qualified(name) else {
                continue;
            };
            let Some(&Some(module)) = namespaces.get(&Atom::from(namespace)) else {
                continue;
            };
            let export = Atom::from(export);
            if !exported.contains(&index) && assets[module].api.exports.contains_key(&export) {
                names.push((index, module, export, name.clone()));
            }
        }

        for (index, module) in objects {
            let names: Vec<Atom> = assets[module].api.exports.keys().cloned().collect();
            let asset = &mut assets[importer];
            let specifier = marker(module);
            let properties: IndexMap<Atom, Property> = names
                .into_iter()
                .map(|name| {
                    let value = asset.api.add_type(Type::Reference {
                        specifier: specifier.as_str().into(),
                        imported: Some(name.clone()),
                        local: None,
                    });
                    let property = Property {
                        name: name.clone(),
                        index_type: None,
                        value,
                        optional: false,
                        is_method: false,
                        is_static: false,
                        is_abstract: false,
                        description: None,
                        access: None,
                        selector: None,
                        default: None,
                    };
                    (name, property)
                })
                .collect();
            asset.api.types[index] = Type::Object {
                properties,
                description: None,
                access: None,
            };
            asset.resolutions.insert(specifier, module);
        }

        for (index, module, export, name) in names {
            let asset = &mut assets[importer];
            let specifier = marker(module);
            asset.api.types[index] = Type::Reference {
                specifier: specifier.as_str().into(),
                imported: Some(export),
                local: Some(name),
            };
            asset.resolutions.insert(specifier, module);
        }
    }
}

/// `ns.T` split into `ns` and `T`, for a name with exactly one dot.
fn qualified(name: &str) -> Option<(&str, &str)> {
    name.split_once('.').filter(|(namespace, export)| {
        !namespace.is_empty() && !export.is_empty() && !export.contains('.')
    })
}

/// Whether a namespace import of `module` in `importer` can be expanded: the
/// module has no `export =` and doesn't reach the importer.
fn expandable(
    assets: &[Asset],
    reach: &mut HashMap<AssetId, HashSet<AssetId>>,
    importer: AssetId,
    module: AssetId,
) -> bool {
    !assets[module]
        .api
        .exports
        .contains_key(&Atom::from("export="))
        && !reach
            .entry(module)
            .or_insert_with(|| reachable(assets, module))
            .contains(&importer)
}

/// The entries `api` exports, past any `Type::Ref`.
fn exported(api: &API) -> HashSet<usize> {
    api.exports
        .values()
        .filter_map(|&id| {
            let mut id = id;
            for _ in 0..=api.types.len() {
                match &api.types[id.0 as usize] {
                    Type::Ref(next) => id = *next,
                    _ => return Some(id.0 as usize),
                }
            }
            None
        })
        .collect()
}

/// The assets `module` resolves a specifier to, directly or through others,
/// and `module` itself.
fn reachable(assets: &[Asset], module: AssetId) -> HashSet<AssetId> {
    let mut seen = HashSet::from([module]);
    let mut queue = vec![module];
    while let Some(next) = queue.pop() {
        for &target in assets[next].resolutions.values() {
            if seen.insert(target) {
                queue.push(target);
            }
        }
    }
    seen
}
