//! Strips rewrite-injected helper aliases and base-tracking members from ts-doc's packaged output.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use indexmap::IndexMap;
use serde::{Serialize, Serializer};
use swc_core::ecma::atoms::Atom;
use ts_doc::{Node, NodeKind, PackageOutput};

use super::rewrite::name_overloads;

macro_rules! children {
    ($kind:expr, $iter:ident, $values:ident) => {{
        let mut children = Vec::new();
        match $kind {
            NodeKind::Any
            | NodeKind::Null
            | NodeKind::Undefined
            | NodeKind::Void
            | NodeKind::Unknown
            | NodeKind::Never
            | NodeKind::This
            | NodeKind::Symbol
            | NodeKind::Identifier { .. }
            | NodeKind::String { .. }
            | NodeKind::Number { .. }
            | NodeKind::Boolean { .. }
            | NodeKind::Link { .. }
            | NodeKind::Reference { .. } => {}
            NodeKind::Union { elements }
            | NodeKind::Tuple { elements }
            | NodeKind::Template { elements } => children.extend(elements),
            NodeKind::Intersection { types } => children.extend(types),
            NodeKind::Application {
                base,
                type_parameters,
            } => {
                children.push(base);
                children.extend(type_parameters);
            }
            NodeKind::TypeOperator { value, .. }
            | NodeKind::Parameter { value, .. }
            | NodeKind::Method { value, .. } => children.push(value),
            NodeKind::Function {
                parameters,
                return_type,
                type_parameters,
                ..
            } => {
                children.extend(parameters);
                children.push(return_type);
                children.extend(type_parameters);
            }
            NodeKind::Property {
                index_type, value, ..
            } => {
                children.extend(index_type);
                children.push(value);
            }
            NodeKind::Alias {
                value,
                type_parameters,
                ..
            } => {
                children.push(value);
                children.extend(type_parameters);
            }
            NodeKind::Interface {
                extends,
                properties,
                type_parameters,
                ..
            } => {
                children.extend(extends);
                children.extend(properties.$values());
                children.extend(type_parameters);
            }
            NodeKind::Object { properties, .. } => children.extend(
                properties
                    .$iter()
                    .flat_map(|properties| properties.$values()),
            ),
            NodeKind::Array { element_type } => children.push(element_type),
            NodeKind::TypeParameter {
                constraint,
                default,
                ..
            } => {
                children.extend(constraint);
                children.extend(default);
            }
            NodeKind::Component {
                props,
                type_parameters,
                ref_type,
                ..
            } => {
                children.extend(props);
                children.extend(type_parameters);
                children.extend(ref_type);
            }
            NodeKind::Conditional {
                check_type,
                extends_type,
                true_type,
                false_type,
            } => children.extend([check_type, extends_type, true_type, false_type]),
            NodeKind::IndexedAccess {
                object_type,
                index_type,
            } => children.extend([object_type, index_type]),
            NodeKind::Mapped {
                type_parameter,
                type_annotation,
                ..
            } => children.extend([type_parameter, type_annotation]),
        }
        children
    }};
}

#[derive(Debug)]
pub(super) struct Helper {
    pub id: Atom,
    pub keeps_description: bool,
}

/// Packaged ts-doc output with synthetic aliases/base-markers stripped and specifier access attached.
pub struct Packaged {
    exports: IndexMap<Atom, Rc<Node>>,
    links: IndexMap<Atom, Rc<Node>>,
    access: HashMap<Atom, Atom>,
    export_bases: HashMap<Atom, Vec<Atom>>,
    link_bases: HashMap<Atom, Vec<Atom>>,
}

struct Alias {
    value: Rc<Node>,
    description: Option<Atom>,
    access: Option<Atom>,
}

impl Packaged {
    pub(super) fn new(
        output: PackageOutput,
        helpers: &[Helper],
        bases: &HashSet<Atom>,
    ) -> Packaged {
        let PackageOutput { exports, mut links } = output;
        let mut packaged = Packaged {
            exports,
            links: IndexMap::new(),
            access: HashMap::new(),
            export_bases: HashMap::new(),
            link_bases: HashMap::new(),
        };
        let helpers: HashMap<&Atom, &Helper> =
            helpers.iter().map(|helper| (&helper.id, helper)).collect();
        let mut aliases = HashMap::new();
        let mut order = Vec::new();
        links.retain(|id, node| {
            let Some(helper) = helpers.get(id) else {
                return true;
            };
            let NodeKind::Alias { value, access, .. } = &node.kind else {
                return true;
            };
            let description = node.description.clone();
            aliases.insert(
                id.clone(),
                Alias {
                    value: value.clone(),
                    description: description.filter(|_| helper.keeps_description),
                    access: access.clone(),
                },
            );
            order.push(id.clone());
            false
        });
        packaged.links = links;
        resolve_aliases(&mut aliases, &order);
        packaged.inline_aliases(&aliases);
        name_overloads(&mut packaged.exports);
        packaged.strip_bases(bases);
        packaged
    }

    fn inline_aliases(&mut self, aliases: &HashMap<Atom, Alias>) {
        if aliases.is_empty() {
            return;
        }
        for (name, node) in &mut self.exports {
            let alias = match &node.kind {
                NodeKind::Link { id } => aliases.get(id),
                _ => None,
            };
            let Some(alias) = alias else {
                inline(node, aliases);
                continue;
            };
            *node = alias.value.clone();
            let own = Rc::make_mut(node);
            make_own(own, name);
            own.description = alias.description.clone();
            if let Some(access) = &alias.access {
                set_access(&mut self.access, name, node, access);
            }
        }
        for node in self.links.values_mut() {
            inline(node, aliases);
        }
    }

    fn strip_bases(&mut self, names: &HashSet<Atom>) {
        if names.is_empty() {
            return;
        }
        strip_all(&mut self.exports, names, &mut self.export_bases);
        strip_all(&mut self.links, names, &mut self.link_bases);
    }

    pub(super) fn set_export_access(&mut self, export_access: &[(Atom, Atom)]) {
        for (name, access) in export_access {
            if let Some(node) = self.exports.get_mut(name) {
                set_access(&mut self.access, name, node, access);
            }
        }
    }
}

// Re-attribute an inlined `typeof` target node to the export that aliased it.
fn make_own(node: &mut Node, name: &Atom) {
    node.description = None;
    if let Some(access) = access_mut(&mut node.kind) {
        *access = None;
    }
    match &mut node.kind {
        NodeKind::Function { name: own, .. } | NodeKind::Component { name: own, .. } => {
            *own = Some(name.clone());
        }
        NodeKind::Intersection { types } => {
            for signature in types {
                if let NodeKind::Function { .. } | NodeKind::Component { .. } = signature.kind {
                    let signature = Rc::make_mut(signature);
                    signature.description = None;
                    if let Some(access) = access_mut(&mut signature.kind) {
                        *access = None;
                    }
                }
            }
        }
        _ => {}
    }
}

fn set_access(
    entry_access: &mut HashMap<Atom, Atom>,
    name: &Atom,
    node: &mut Rc<Node>,
    access: &Atom,
) {
    match access_mut(&mut Rc::make_mut(node).kind) {
        Some(field) => *field = Some(access.clone()),
        None => {
            entry_access.insert(name.clone(), access.clone());
        }
    }
}

impl Serialize for Packaged {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct Output<'a> {
            exports: IndexMap<&'a str, Entry<'a>>,
            links: IndexMap<&'a str, Entry<'a>>,
        }
        Output {
            exports: self
                .exports
                .iter()
                .map(|(name, node)| {
                    let entry = Entry {
                        node,
                        access: self.access.get(name).map(|access| access.as_str()),
                        bases: bases(&self.export_bases, name),
                    };
                    (name.as_str(), entry)
                })
                .collect(),
            links: self
                .links
                .iter()
                .map(|(id, node)| {
                    let entry = Entry {
                        node,
                        access: None,
                        bases: bases(&self.link_bases, id),
                    };
                    (id.as_str(), entry)
                })
                .collect(),
        }
        .serialize(serializer)
    }
}

fn bases<'a>(map: &'a HashMap<Atom, Vec<Atom>>, key: &Atom) -> &'a [Atom] {
    map.get(key).map_or(&[], Vec::as_slice)
}

struct Entry<'a> {
    node: &'a Node,
    access: Option<&'a str>,
    bases: &'a [Atom],
}

impl Serialize for Entry<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct WithFields<'a> {
            #[serde(flatten)]
            node: &'a Node,
            #[serde(skip_serializing_if = "Option::is_none")]
            access: Option<&'a str>,
            #[serde(skip_serializing_if = "<[Atom]>::is_empty")]
            bases: &'a [Atom],
        }
        if self.access.is_none() && self.bases.is_empty() {
            return self.node.serialize(serializer);
        }
        WithFields {
            node: self.node,
            access: self.access,
            bases: self.bases,
        }
        .serialize(serializer)
    }
}

// Resolve chained aliases in output order so self-referential const cycles deterministically become `any`.
fn resolve_aliases(aliases: &mut HashMap<Atom, Alias>, order: &[Atom]) {
    let mut resolved = HashMap::new();
    let mut visiting = HashSet::new();
    for id in order {
        resolve(id, aliases, &mut resolved, &mut visiting);
    }
    for (id, alias) in aliases.iter_mut() {
        if let Some(value) = resolved.remove(id) {
            alias.value = value;
        }
    }
}

fn resolve(
    id: &Atom,
    aliases: &HashMap<Atom, Alias>,
    resolved: &mut HashMap<Atom, Rc<Node>>,
    visiting: &mut HashSet<Atom>,
) -> Rc<Node> {
    if let Some(value) = resolved.get(id) {
        return value.clone();
    }
    if !visiting.insert(id.clone()) {
        return Rc::new(Node::new(NodeKind::Any));
    }
    let mut value = aliases[id].value.clone();
    resolve_links(&mut value, aliases, resolved, visiting);
    visiting.remove(id);
    resolved.insert(id.clone(), value.clone());
    value
}

fn resolve_links(
    node: &mut Rc<Node>,
    aliases: &HashMap<Atom, Alias>,
    resolved: &mut HashMap<Atom, Rc<Node>>,
    visiting: &mut HashSet<Atom>,
) {
    if let NodeKind::Link { id } = &node.kind {
        if aliases.contains_key(id) {
            let id = id.clone();
            *node = resolve(&id, aliases, resolved, visiting);
        }
        return;
    }
    if !links_to(node, aliases) {
        return;
    }
    for child in children!(&mut Rc::make_mut(node).kind, iter_mut, values_mut) {
        resolve_links(child, aliases, resolved, visiting);
    }
}

fn inline(node: &mut Rc<Node>, aliases: &HashMap<Atom, Alias>) {
    if let NodeKind::Link { id } = &node.kind {
        if let Some(alias) = aliases.get(id) {
            *node = alias.value.clone();
        }
        return;
    }
    if !links_to(node, aliases) {
        return;
    }
    for child in children!(&mut Rc::make_mut(node).kind, iter_mut, values_mut) {
        inline(child, aliases);
    }
}

fn links_to(node: &Node, aliases: &HashMap<Atom, Alias>) -> bool {
    match &node.kind {
        NodeKind::Link { id } => aliases.contains_key(id),
        kind => children!(kind, iter, values)
            .into_iter()
            .any(|child| links_to(child, aliases)),
    }
}

fn strip_all(
    nodes: &mut IndexMap<Atom, Rc<Node>>,
    names: &HashSet<Atom>,
    bases: &mut HashMap<Atom, Vec<Atom>>,
) {
    for (key, node) in nodes {
        let mut ids = Vec::new();
        strip(node, names, &mut ids);
        if !ids.is_empty() {
            bases.insert(key.clone(), ids);
        }
    }
}

fn strip(node: &mut Rc<Node>, names: &HashSet<Atom>, ids: &mut Vec<Atom>) {
    if !has_member(node, names) {
        return;
    }
    let kind = &mut Rc::make_mut(node).kind;
    if let Some(properties) = properties_mut(kind) {
        properties.retain(|key, value| {
            let keep = !names.contains(key);
            if !keep {
                link_ids(value, ids);
            }
            keep
        });
    }
    for child in children!(kind, iter_mut, values_mut) {
        strip(child, names, ids);
    }
}

fn has_member(node: &Node, names: &HashSet<Atom>) -> bool {
    let properties = match &node.kind {
        NodeKind::Interface { properties, .. } => Some(properties),
        NodeKind::Object { properties, .. } => properties.as_ref(),
        _ => None,
    };
    properties.is_some_and(|properties| properties.keys().any(|key| names.contains(key)))
        || children!(&node.kind, iter, values)
            .into_iter()
            .any(|child| has_member(child, names))
}

fn properties_mut(kind: &mut NodeKind) -> Option<&mut IndexMap<Atom, Rc<Node>>> {
    match kind {
        NodeKind::Interface { properties, .. } => Some(properties),
        NodeKind::Object { properties, .. } => properties.as_mut(),
        _ => None,
    }
}

fn link_ids(node: &Node, ids: &mut Vec<Atom>) {
    if let NodeKind::Link { id } = &node.kind {
        if !ids.contains(id) {
            ids.push(id.clone());
        }
        return;
    }
    for child in children!(&node.kind, iter, values) {
        link_ids(child, ids);
    }
}

pub(super) fn access_mut(kind: &mut NodeKind) -> Option<&mut Option<Atom>> {
    match kind {
        NodeKind::Function { access, .. }
        | NodeKind::Property { access, .. }
        | NodeKind::Method { access, .. }
        | NodeKind::Alias { access, .. }
        | NodeKind::Interface { access, .. }
        | NodeKind::Object { access, .. }
        | NodeKind::Component { access, .. } => Some(access),
        NodeKind::Any
        | NodeKind::Null
        | NodeKind::Undefined
        | NodeKind::Void
        | NodeKind::Unknown
        | NodeKind::Never
        | NodeKind::This
        | NodeKind::Symbol
        | NodeKind::Identifier { .. }
        | NodeKind::String { .. }
        | NodeKind::Number { .. }
        | NodeKind::Boolean { .. }
        | NodeKind::Union { .. }
        | NodeKind::Intersection { .. }
        | NodeKind::Application { .. }
        | NodeKind::TypeOperator { .. }
        | NodeKind::Parameter { .. }
        | NodeKind::Array { .. }
        | NodeKind::Tuple { .. }
        | NodeKind::Template { .. }
        | NodeKind::TypeParameter { .. }
        | NodeKind::Conditional { .. }
        | NodeKind::IndexedAccess { .. }
        | NodeKind::Mapped { .. }
        | NodeKind::Link { .. }
        | NodeKind::Reference { .. } => None,
    }
}
