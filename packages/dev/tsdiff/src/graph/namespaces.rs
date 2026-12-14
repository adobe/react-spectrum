//! Expands namespace imports (`import * as ns`) into object types and resolves `ns.T` references for ts-doc.

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use swc_core::ecma::atoms::Atom;
use ts_doc::{AssetId, Property, Type, API};

use super::Asset;

fn marker(module: AssetId) -> String {
    format!("\0__tsdiff_namespace_{module}")
}

/// Ensures namespace targets referenced via `ns.T` (e.g. in interface `extends`, which ts-doc omits) are loaded.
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
            // Leave direct export types (e.g. `export const x: ns.T`) unresolved so `x` keeps its own id and name.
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

fn qualified(name: &str) -> Option<(&str, &str)> {
    name.split_once('.').filter(|(namespace, export)| {
        !namespace.is_empty() && !export.is_empty() && !export.contains('.')
    })
}

// Skip `export =` modules and cycles back to `importer` (ts-doc won't terminate cycles through object types).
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
