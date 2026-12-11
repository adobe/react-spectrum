//! Breaks cycles in the type graph that ts-doc's packager can't stop on.
//!
//! `ts_doc::package` only turns a cycle into a `Link` when it re-enters a
//! `Type::Interface` or `Type::Alias` (`cycle_link` in ts-doc's packager). Any
//! other cycle — a self-referential function, a merged class/interface
//! overwritten by a function of the same name, an overloaded self-referential
//! function folded into an intersection, mutually recursive functions across
//! files, or a self-referential object — recurses until the stack overflows
//! (U49). `Type::Ref` loops hang `deref` too.
//!
//! [`break_cycles`] first breaks any `Type::Ref` loops, then runs a 3-color
//! DFS over non-interface, non-alias nodes (seeding from exports and through
//! interfaces/aliases without carrying active state across them, since ts-doc
//! already breaks cycles through interfaces and aliases). Each back-edge is
//! replaced with a fresh `Type::Identifier` carrying the target's name, or
//! `Type::Any` when the target is unnamed.

use std::collections::{HashMap, HashSet, VecDeque};

use swc_core::ecma::atoms::Atom;
use ts_doc::{AssetId, Type, TypeId, API};

use super::{reexports, Asset};

type Node = (AssetId, TypeId);

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    Active,
    Done,
}

#[derive(Clone, Copy)]
enum Slot {
    Single,
    Second,
    Third,
    Fourth,
    Vec(usize),
    TypeParam(usize),
    Param(usize),
    PropValue(usize),
    PropIndex(usize),
}

struct BackEdge {
    asset: AssetId,
    parent: TypeId,
    slot: Slot,
    name: Option<Atom>,
}

/// Breaks `Type::Ref` loops and cycles in the resolved type graph that don't
/// pass through a `Type::Interface` or `Type::Alias`.
pub(super) fn break_cycles(assets: &mut [Asset]) {
    break_ref_cycles(assets);

    let export_names = collect_export_names(assets);
    let mut state: HashMap<Node, State> = HashMap::new();
    let mut visited_barriers: HashSet<Node> = HashSet::new();
    let mut worklist: VecDeque<Node> = VecDeque::new();
    let mut back_edges: Vec<BackEdge> = Vec::new();

    // Seed from exports first (entry asset first) so exported roots such as
    // U14 overload intersections are entered before their member signatures.
    for (asset_id, asset) in assets.iter().enumerate() {
        for &id in asset.api.exports.values() {
            if let Some(node) = resolve(assets, asset_id, id) {
                worklist.push_back(node);
            }
        }
    }
    drain_worklist(
        assets,
        &export_names,
        &mut state,
        &mut visited_barriers,
        &mut worklist,
        &mut back_edges,
    );

    // Sweep any remaining slots so no untracked cycle can survive anywhere.
    for (asset_id, asset) in assets.iter().enumerate() {
        for index in 0..asset.api.types.len() {
            let id = TypeId(index as u32);
            if let Some(node) = resolve(assets, asset_id, id) {
                if !state.contains_key(&node) && !visited_barriers.contains(&node) {
                    worklist.push_back(node);
                    drain_worklist(
                        assets,
                        &export_names,
                        &mut state,
                        &mut visited_barriers,
                        &mut worklist,
                        &mut back_edges,
                    );
                }
            }
        }
    }

    for edge in back_edges {
        let replacement = match edge.name {
            Some(name) => Type::Identifier { name },
            None => Type::Any,
        };
        let api = &mut assets[edge.asset].api;
        let new_id = api.add_type(replacement);
        *child_mut(&mut api.types[edge.parent.0 as usize], edge.slot) = new_id;
    }
}

fn drain_worklist(
    assets: &[Asset],
    export_names: &HashMap<Node, Atom>,
    state: &mut HashMap<Node, State>,
    visited_barriers: &mut HashSet<Node>,
    worklist: &mut VecDeque<Node>,
    back_edges: &mut Vec<BackEdge>,
) {
    while let Some(node) = worklist.pop_front() {
        if is_barrier(assets, node) {
            if visited_barriers.insert(node) {
                for_each_barrier_child(&assets[node.0].api.types[node.1 .0 as usize], |child| {
                    if let Some(next) = resolve(assets, node.0, child) {
                        if !state.contains_key(&next) && !visited_barriers.contains(&next) {
                            worklist.push_back(next);
                        }
                    }
                });
            }
        } else if !state.contains_key(&node) {
            dfs(
                assets,
                node,
                export_names,
                state,
                visited_barriers,
                worklist,
                back_edges,
            );
        }
    }
}

fn dfs(
    assets: &[Asset],
    node: Node,
    export_names: &HashMap<Node, Atom>,
    state: &mut HashMap<Node, State>,
    visited_barriers: &mut HashSet<Node>,
    worklist: &mut VecDeque<Node>,
    back_edges: &mut Vec<BackEdge>,
) {
    state.insert(node, State::Active);
    let ty = &assets[node.0].api.types[node.1 .0 as usize];
    for_each_child(ty, |slot, child_id| {
        let Some(target) = resolve(assets, node.0, child_id) else {
            return;
        };
        if is_barrier(assets, target) {
            if !visited_barriers.contains(&target) {
                worklist.push_back(target);
            }
            return;
        }
        match state.get(&target) {
            Some(State::Active) => {
                back_edges.push(BackEdge {
                    asset: node.0,
                    parent: node.1,
                    slot,
                    name: name_for(assets, node.0, child_id, target, export_names),
                });
            }
            Some(State::Done) => {}
            None => dfs(
                assets,
                target,
                export_names,
                state,
                visited_barriers,
                worklist,
                back_edges,
            ),
        }
    });
    state.insert(node, State::Done);
}

/// Replaces any looping `Type::Ref` back-edge with `Type::Any` so `deref`
/// always terminates.
fn break_ref_cycles(assets: &mut [Asset]) {
    for asset in assets {
        let len = asset.api.types.len();
        let mut seen = vec![0u32; len];
        let mut mark = 0u32;
        for start in 0..len {
            if seen[start] != 0 || !matches!(asset.api.types[start], Type::Ref(_)) {
                continue;
            }
            mark += 1;
            let mut cur = start;
            while let Some(&Type::Ref(next)) = asset.api.types.get(cur) {
                let next = next.0 as usize;
                seen[cur] = mark;
                if next >= len || seen[next] == mark {
                    asset.api.types[cur] = Type::Any;
                    break;
                }
                if seen[next] != 0 {
                    break;
                }
                cur = next;
            }
        }
    }
}

/// Follows `Type::Ref` and resolved `Type::Reference` chains to the target
/// node, matching `ts_doc::packager::Packager::walk`.
fn resolve(assets: &[Asset], mut asset: AssetId, mut id: TypeId) -> Option<Node> {
    let mut seen = HashSet::new();
    loop {
        id = reexports::deref(&assets[asset].api, id).ok()?;
        if !seen.insert((asset, id)) {
            return None;
        }
        match &assets[asset].api.types[id.0 as usize] {
            Type::Reference {
                specifier,
                imported: Some(imported),
                ..
            } => {
                let target = *assets[asset].resolutions.get(specifier.as_str())?;
                let export_id = *assets[target].api.exports.get(imported)?;
                asset = target;
                id = export_id;
            }
            Type::Reference { .. } => return None,
            _ => return Some((asset, id)),
        }
    }
}

fn is_barrier(assets: &[Asset], node: Node) -> bool {
    matches!(
        assets[node.0].api.types[node.1 .0 as usize],
        Type::Interface { .. } | Type::Alias { .. }
    )
}

fn collect_export_names(assets: &[Asset]) -> HashMap<Node, Atom> {
    let mut names: HashMap<Node, Atom> = HashMap::new();
    for (asset_id, asset) in assets.iter().enumerate() {
        for (name, &id) in &asset.api.exports {
            let Ok(target) = reexports::deref(&asset.api, id) else {
                continue;
            };
            if matches!(asset.api.types[target.0 as usize], Type::Reference { .. }) {
                continue;
            }
            let entry = names.entry((asset_id, target));
            match entry {
                std::collections::hash_map::Entry::Vacant(slot) => {
                    slot.insert(name.clone());
                }
                std::collections::hash_map::Entry::Occupied(mut slot)
                    if slot.get().as_str() == "default" && name.as_str() != "default" =>
                {
                    slot.insert(name.clone());
                }
                _ => {}
            }
        }
    }
    names
}

fn name_for(
    assets: &[Asset],
    parent_asset: AssetId,
    child_id: TypeId,
    target: Node,
    export_names: &HashMap<Node, Atom>,
) -> Option<Atom> {
    let target_api: &API = &assets[target.0].api;
    match &target_api.types[target.1 .0 as usize] {
        Type::Function {
            name: Some(name), ..
        }
        | Type::Component {
            name: Some(name), ..
        } => return Some(name.clone()),
        Type::TypeParameter { name, .. }
        | Type::Interface { name, .. }
        | Type::Alias { name, .. } => return Some(name.clone()),
        // U14 folds overloaded functions/components into an intersection of
        // signatures carrying the declaration's name.
        Type::Intersection { types } => {
            if let Some(&first) = types.first() {
                if let Ok(first) = reexports::deref(target_api, first) {
                    match &target_api.types[first.0 as usize] {
                        Type::Function {
                            name: Some(name), ..
                        }
                        | Type::Component {
                            name: Some(name), ..
                        } => return Some(name.clone()),
                        _ => {}
                    }
                }
            }
        }
        _ => {}
    }
    if let Some(name) = export_names.get(&target) {
        return Some(name.clone());
    }
    if let Ok(raw) = reexports::deref(&assets[parent_asset].api, child_id) {
        if let Type::Reference {
            imported, local, ..
        } = &assets[parent_asset].api.types[raw.0 as usize]
        {
            return imported.clone().or_else(|| local.clone());
        }
    }
    None
}

fn for_each_barrier_child(ty: &Type, mut f: impl FnMut(TypeId)) {
    match ty {
        Type::Interface {
            extends,
            properties,
            type_parameters,
            ..
        } => {
            for &id in type_parameters {
                f(id);
            }
            for &id in extends {
                f(id);
            }
            for prop in properties.values() {
                if let Some(index) = prop.index_type {
                    f(index);
                }
                f(prop.value);
            }
        }
        Type::Alias {
            value,
            type_parameters,
            ..
        } => {
            for &id in type_parameters {
                f(id);
            }
            f(*value);
        }
        _ => {}
    }
}

fn for_each_child(ty: &Type, mut f: impl FnMut(Slot, TypeId)) {
    match ty {
        Type::Union { elements } | Type::Tuple { elements } | Type::Template { elements } => {
            for (i, &id) in elements.iter().enumerate() {
                f(Slot::Vec(i), id);
            }
        }
        Type::Intersection { types } => {
            for (i, &id) in types.iter().enumerate() {
                f(Slot::Vec(i), id);
            }
        }
        Type::Application {
            base,
            type_parameters,
        } => {
            f(Slot::Single, *base);
            for (i, &id) in type_parameters.iter().enumerate() {
                f(Slot::TypeParam(i), id);
            }
        }
        Type::TypeOperator { value, .. } => f(Slot::Single, *value),
        Type::Array { element_type } => f(Slot::Single, *element_type),
        Type::Function {
            parameters,
            return_type,
            type_parameters,
            ..
        } => {
            for (i, &id) in type_parameters.iter().enumerate() {
                f(Slot::TypeParam(i), id);
            }
            for (i, param) in parameters.iter().enumerate() {
                f(Slot::Param(i), param.value);
            }
            f(Slot::Single, *return_type);
        }
        Type::Component {
            props,
            type_parameters,
            ref_type,
            ..
        } => {
            for (i, &id) in type_parameters.iter().enumerate() {
                f(Slot::TypeParam(i), id);
            }
            if let Some(props) = *props {
                f(Slot::Single, props);
            }
            if let Some(ref_type) = *ref_type {
                f(Slot::Second, ref_type);
            }
        }
        Type::Object { properties, .. } => {
            for (i, prop) in properties.values().enumerate() {
                if let Some(index) = prop.index_type {
                    f(Slot::PropIndex(i), index);
                }
                f(Slot::PropValue(i), prop.value);
            }
        }
        Type::Conditional {
            check_type,
            extends_type,
            true_type,
            false_type,
        } => {
            f(Slot::Single, *check_type);
            f(Slot::Second, *extends_type);
            f(Slot::Third, *true_type);
            f(Slot::Fourth, *false_type);
        }
        Type::IndexedAccess {
            object_type,
            index_type,
        } => {
            f(Slot::Single, *object_type);
            f(Slot::Second, *index_type);
        }
        Type::Mapped {
            type_parameter,
            type_annotation,
            ..
        } => {
            f(Slot::Single, *type_parameter);
            f(Slot::Second, *type_annotation);
        }
        Type::TypeParameter {
            constraint,
            default,
            ..
        } => {
            if let Some(constraint) = *constraint {
                f(Slot::Single, constraint);
            }
            if let Some(default) = *default {
                f(Slot::Second, default);
            }
        }
        Type::Any
        | Type::Null
        | Type::Undefined
        | Type::Void
        | Type::Unknown
        | Type::Never
        | Type::This
        | Type::Symbol
        | Type::ObjectKeyword
        | Type::Identifier { .. }
        | Type::String { .. }
        | Type::Number { .. }
        | Type::Boolean { .. }
        | Type::Interface { .. }
        | Type::Alias { .. }
        | Type::Link { .. }
        | Type::Reference { .. }
        | Type::Ref(_) => {}
    }
}

fn child_mut(ty: &mut Type, slot: Slot) -> &mut TypeId {
    match (ty, slot) {
        (
            Type::Union { elements } | Type::Tuple { elements } | Type::Template { elements },
            Slot::Vec(i),
        ) => &mut elements[i],
        (Type::Intersection { types }, Slot::Vec(i)) => &mut types[i],
        (Type::Application { base, .. }, Slot::Single) => base,
        (
            Type::Application {
                type_parameters, ..
            },
            Slot::TypeParam(i),
        ) => &mut type_parameters[i],
        (Type::TypeOperator { value, .. }, Slot::Single) => value,
        (Type::Array { element_type }, Slot::Single) => element_type,
        (
            Type::Function {
                type_parameters, ..
            },
            Slot::TypeParam(i),
        ) => &mut type_parameters[i],
        (Type::Function { parameters, .. }, Slot::Param(i)) => &mut parameters[i].value,
        (Type::Function { return_type, .. }, Slot::Single) => return_type,
        (
            Type::Component {
                type_parameters, ..
            },
            Slot::TypeParam(i),
        ) => &mut type_parameters[i],
        (Type::Component { props, .. }, Slot::Single) => props.as_mut().expect("props present"),
        (Type::Component { ref_type, .. }, Slot::Second) => {
            ref_type.as_mut().expect("ref_type present")
        }
        (Type::Object { properties, .. }, Slot::PropIndex(i)) => properties
            .get_index_mut(i)
            .expect("property index in bounds")
            .1
            .index_type
            .as_mut()
            .expect("index_type present"),
        (Type::Object { properties, .. }, Slot::PropValue(i)) => {
            &mut properties
                .get_index_mut(i)
                .expect("property index in bounds")
                .1
                .value
        }
        (Type::Conditional { check_type, .. }, Slot::Single) => check_type,
        (Type::Conditional { extends_type, .. }, Slot::Second) => extends_type,
        (Type::Conditional { true_type, .. }, Slot::Third) => true_type,
        (Type::Conditional { false_type, .. }, Slot::Fourth) => false_type,
        (Type::IndexedAccess { object_type, .. }, Slot::Single) => object_type,
        (Type::IndexedAccess { index_type, .. }, Slot::Second) => index_type,
        (Type::Mapped { type_parameter, .. }, Slot::Single) => type_parameter,
        (
            Type::Mapped {
                type_annotation, ..
            },
            Slot::Second,
        ) => type_annotation,
        (Type::TypeParameter { constraint, .. }, Slot::Single) => {
            constraint.as_mut().expect("constraint present")
        }
        (Type::TypeParameter { default, .. }, Slot::Second) => {
            default.as_mut().expect("default present")
        }
        _ => unreachable!("slot came from for_each_child on the same Type variant"),
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use indexmap::IndexMap;
    use swc_core::ecma::atoms::Atom;
    use ts_doc::{Property, Type, TypeId, API};

    use super::{break_cycles, Asset};

    fn asset(api: API) -> Asset {
        Asset {
            api,
            resolutions: HashMap::new(),
            specifier_access: HashMap::new(),
            display: "index.d.ts".into(),
        }
    }

    #[test]
    fn ref_cycle_is_broken_to_any() {
        let mut api = API::default();
        api.types.push(Type::Ref(TypeId(1)));
        api.types.push(Type::Ref(TypeId(0)));
        api.exports.insert("loop".into(), TypeId(0));
        let mut assets = [asset(api)];
        break_cycles(&mut assets);
        assert!(matches!(assets[0].api.types[1], Type::Any));
    }

    #[test]
    fn unnamed_object_cycle_falls_back_to_any() {
        let mut api = API::default();
        let mut props = IndexMap::new();
        props.insert(
            "self".into(),
            Property {
                name: "self".into(),
                index_type: None,
                value: TypeId(0),
                optional: false,
                is_method: false,
                is_static: false,
                is_abstract: false,
                description: None,
                access: None,
                selector: None,
                default: None,
            },
        );
        api.types.push(Type::Object {
            properties: props,
            description: None,
            access: None,
        });
        let mut assets = [asset(api)];
        break_cycles(&mut assets);
        let Type::Object { properties, .. } = &assets[0].api.types[0] else {
            panic!("expected object");
        };
        let replacement = properties[&Atom::from("self")].value;
        assert!(matches!(
            assets[0].api.types[replacement.0 as usize],
            Type::Any
        ));
    }

    #[test]
    fn application_type_argument_cycle_breaks_at_argument() {
        let mut api = API::default();
        // 0: Interface Box
        api.types.push(Type::Interface {
            id: "index.d.ts:Box".into(),
            name: "Box".into(),
            extends: vec![],
            properties: IndexMap::new(),
            type_parameters: vec![],
            description: None,
            access: None,
        });
        // 1: Application Box<f>
        api.types.push(Type::Application {
            base: TypeId(0),
            type_parameters: vec![TypeId(2)],
        });
        // 2: Function f(): Box<f>
        api.types.push(Type::Function {
            id: Some("index.d.ts:f".into()),
            name: Some("f".into()),
            parameters: vec![],
            return_type: TypeId(1),
            type_parameters: vec![],
            description: None,
            return_description: None,
            access: None,
            examples: vec![],
        });
        api.exports.insert("Box".into(), TypeId(0));
        api.exports.insert("f".into(), TypeId(2));
        let mut assets = [asset(api)];
        break_cycles(&mut assets);
        let Type::Application {
            type_parameters, ..
        } = &assets[0].api.types[1]
        else {
            panic!("expected application");
        };
        let arg = type_parameters[0];
        assert!(matches!(
            &assets[0].api.types[arg.0 as usize],
            Type::Identifier { name } if name == "f"
        ));
    }
}
