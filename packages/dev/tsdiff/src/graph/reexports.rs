//! `export *` flattening and re-export chain checks.
//!
//! ts-doc's packager follows `export *` and named re-exports without
//! remembering where it has been, so a cycle overflows the stack, and a module
//! re-entered through an `export *` cycle contributes no names. [`flatten`]
//! replaces each `export *` with the named re-exports it stands for, computed
//! as TypeScript's `getExportsOfModule` does. [`check_references`] then rejects
//! named re-export cycles, which are the only cycles left.

use std::collections::{HashMap, HashSet};

use anyhow::{bail, Result};
use indexmap::IndexMap;
use swc_core::ecma::atoms::Atom;
use ts_doc::{AssetId, Type, TypeId, API};

use super::Asset;

/// The specifier of a flattened re-export, which resolves to `owner`.
fn marker(owner: AssetId) -> String {
    format!("\0tsdiff-asset:{owner}")
}

/// Replaces every `export *` with a named re-export of each name it brings in.
///
/// A module's own exports win over names from `export *`, and `default` is
/// never re-exported. When two `export *` bring in the same name from different
/// declarations, the first wins and the conflict is reported, as TypeScript
/// does.
pub(super) fn flatten(assets: &mut [Asset], warnings: &mut Vec<String>) {
    let star_modules: Vec<AssetId> = (0..assets.len())
        .filter(|&id| !assets[id].api.export_all.is_empty())
        .collect();
    let mut tables = HashMap::new();
    let mut conflicts = Vec::new();
    for &module in &star_modules {
        let table = exports_of(assets, module, &mut HashSet::new(), Some(&mut conflicts))
            .expect("a module is visited first by its own lookup");
        tables.insert(module, table);
    }

    let mut reported = HashSet::new();
    for conflict in conflicts {
        let first = final_target(assets, &tables, conflict.first, &conflict.name);
        let other = final_target(assets, &tables, conflict.other, &conflict.name);
        if first.is_none() || other.is_none() || first == other {
            continue;
        }
        if reported.insert((conflict.module, conflict.name.clone())) {
            warnings.push(format!(
                "{}: `export *` brings in `{}` from both {} and {}; using the one from {}, as TypeScript does",
                assets[conflict.module].display,
                conflict.name,
                assets[conflict.first].display,
                assets[conflict.other].display,
                assets[conflict.first].display,
            ));
        }
    }

    for module in star_modules {
        let asset = &mut assets[module];
        for (name, owner) in &tables[&module] {
            if *owner == module {
                continue;
            }
            let specifier = marker(*owner);
            let reference = Type::Reference {
                specifier: specifier.as_str().into(),
                imported: Some(name.clone()),
                local: None,
            };
            let id = asset.api.add_type(reference);
            asset.api.exports.insert(name.clone(), id);
            asset.resolutions.insert(specifier, *owner);
        }
        asset.api.export_all.clear();
    }
}

/// Two `export *` in `module` that bring in `name` from different modules.
struct Conflict {
    module: AssetId,
    name: Atom,
    first: AssetId,
    other: AssetId,
}

/// The exports of `module`, each mapped to the module that exports it by
/// name. `None` when `visited` already has `module`, which is how TypeScript
/// ends an `export *` cycle. Conflicts are collected for `module` only.
fn exports_of(
    assets: &[Asset],
    module: AssetId,
    visited: &mut HashSet<AssetId>,
    conflicts: Option<&mut Vec<Conflict>>,
) -> Option<IndexMap<Atom, AssetId>> {
    if !visited.insert(module) {
        return None;
    }
    let asset = &assets[module];
    let mut table: IndexMap<Atom, AssetId> = asset
        .api
        .exports
        .keys()
        .map(|name| (name.clone(), module))
        .collect();
    let mut nested: IndexMap<Atom, AssetId> = IndexMap::new();
    let mut conflicts = conflicts;
    for specifier in &asset.api.export_all {
        let Some(&target) = asset.resolutions.get(specifier.as_str()) else {
            continue;
        };
        let Some(exports) = exports_of(assets, target, visited, None) else {
            continue;
        };
        for (name, owner) in exports {
            if name == "default" {
                continue;
            }
            match nested.get(&name) {
                None => {
                    nested.insert(name, owner);
                }
                Some(&first) if first != owner && !table.contains_key(&name) => {
                    if let Some(conflicts) = conflicts.as_deref_mut() {
                        conflicts.push(Conflict {
                            module,
                            name,
                            first,
                            other: owner,
                        });
                    }
                }
                Some(_) => {}
            }
        }
    }
    for (name, owner) in nested {
        table.entry(name).or_insert(owner);
    }
    Some(table)
}

/// Where `name` in `module` finally leads, following named re-exports and the
/// `export *` tables. `None` for a missing name or a cycle, which
/// [`check_references`] reports.
fn final_target(
    assets: &[Asset],
    tables: &HashMap<AssetId, IndexMap<Atom, AssetId>>,
    module: AssetId,
    name: &Atom,
) -> Option<Target> {
    let mut seen = HashSet::new();
    let (mut module, mut name) = (module, name.clone());
    loop {
        if !seen.insert((module, name.clone())) {
            return None;
        }
        let asset = &assets[module];
        let Some(&id) = asset.api.exports.get(&name) else {
            let owner = *tables.get(&module)?.get(&name)?;
            module = owner;
            continue;
        };
        let id = deref(&asset.api, id).ok()?;
        match &asset.api.types[id.0 as usize] {
            Type::Reference {
                specifier,
                imported,
                ..
            } => match (asset.resolutions.get(specifier.as_str()), imported) {
                (Some(&target), Some(imported)) => {
                    module = target;
                    name = imported.clone();
                }
                _ => return Some(Target::Unfollowed(specifier.clone(), imported.clone())),
            },
            _ => return Some(Target::Declaration(module, id)),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Target {
    Declaration(AssetId, TypeId),
    /// A name in a module tsdiff doesn't follow.
    Unfollowed(Atom, Option<Atom>),
}

/// Rejects named re-export cycles, which would send ts-doc's packager into
/// unbounded recursion, and warns about imported names that don't exist.
pub(super) fn check_references(assets: &[Asset], warnings: &mut Vec<String>) -> Result<()> {
    let mut states: HashMap<(AssetId, Atom), State> = HashMap::new();
    let mut reported = HashSet::new();
    for (from, asset) in assets.iter().enumerate() {
        for ty in &asset.api.types {
            let Type::Reference {
                specifier,
                imported: Some(imported),
                ..
            } = ty
            else {
                continue;
            };
            let Some(&target) = asset.resolutions.get(specifier.as_str()) else {
                continue;
            };
            follow(
                assets,
                &mut states,
                from,
                (target, imported.clone()),
                &mut |missing| {
                    if reported.insert(missing.clone()) {
                        warnings.push(missing);
                    }
                },
            )?;
        }
    }
    Ok(())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    /// On the chain being followed.
    Active,
    /// Known to end.
    Done,
}

/// Follows the re-export chain from `start`, which `from` refers to.
fn follow(
    assets: &[Asset],
    states: &mut HashMap<(AssetId, Atom), State>,
    mut from: AssetId,
    start: (AssetId, Atom),
    warn: &mut impl FnMut(String),
) -> Result<()> {
    let mut chain: Vec<(AssetId, Atom)> = Vec::new();
    let mut current = start;
    let result = loop {
        match states.get(&current) {
            Some(State::Done) => break Ok(()),
            Some(State::Active) => {
                let first = chain
                    .iter()
                    .position(|state| *state == current)
                    .expect("an active state is on the chain");
                let cycle: Vec<String> = chain[first..]
                    .iter()
                    .chain([&current])
                    .map(|(module, name)| format!("{}:{name}", assets[*module].display))
                    .collect();
                break Err(cycle.join(" → "));
            }
            None => {}
        }
        states.insert(current.clone(), State::Active);
        chain.push(current.clone());
        let (module, name) = &current;
        let asset = &assets[*module];
        let Some(&id) = asset.api.exports.get(name) else {
            warn(format!(
                "{} has no export `{name}`, which {} imports",
                asset.display, assets[from].display
            ));
            break Ok(());
        };
        let id = match deref(&asset.api, id) {
            Ok(id) => id,
            Err(()) => {
                bail!("{}: the export `{name}` refers to itself", asset.display)
            }
        };
        match &asset.api.types[id.0 as usize] {
            Type::Reference {
                specifier,
                imported: Some(imported),
                ..
            } => match asset.resolutions.get(specifier.as_str()) {
                Some(&target) => {
                    from = *module;
                    current = (target, imported.clone());
                }
                None => break Ok(()),
            },
            _ => break Ok(()),
        }
    };
    for state in chain {
        states.insert(state, State::Done);
    }
    result.map_err(|cycle| anyhow::anyhow!("circular re-export: {cycle}"))
}

/// The access that `export {…}` specifiers' JSDoc gives each of the entry's
/// exports, for those it hides: the first private or protected specifier on
/// the export's re-export chain. Runs after [`flatten`], so the chain also
/// passes through `export *`.
pub(super) fn specifier_access(assets: &[Asset]) -> Vec<(Atom, Atom)> {
    let chain_access = |name: &Atom| {
        let mut seen = HashSet::new();
        let (mut module, mut name) = (0, name.clone());
        while seen.insert((module, name.clone())) {
            let asset = &assets[module];
            if let Some(access) = asset.specifier_access.get(&name) {
                return Some(access.clone());
            }
            let id = deref(&asset.api, *asset.api.exports.get(&name)?).ok()?;
            let Type::Reference {
                specifier,
                imported: Some(imported),
                ..
            } = &asset.api.types[id.0 as usize]
            else {
                return None;
            };
            module = *asset.resolutions.get(specifier.as_str())?;
            name = imported.clone();
        }
        None
    };
    assets[0]
        .api
        .exports
        .keys()
        .filter_map(|name| Some((name.clone(), chain_access(name)?)))
        .collect()
}

/// Follows `Type::Ref` links. `Err` when they loop.
pub(super) fn deref(api: &API, mut id: TypeId) -> Result<TypeId, ()> {
    for _ in 0..=api.types.len() {
        match api.types.get(id.0 as usize) {
            Some(Type::Ref(next)) => id = *next,
            Some(_) => return Ok(id),
            None => return Err(()),
        }
    }
    Err(())
}
