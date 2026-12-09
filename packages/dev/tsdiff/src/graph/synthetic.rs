//! Removes the aliases the rewrite declared (the `rewrite` module) from
//! ts-doc's packaged output.
//!
//! Each link to such an alias becomes the alias's value. The alias took the
//! JSDoc of the const it was declared for, so an export that linked to it
//! also takes its access and, unless the rewrite says otherwise, its
//! description. An export whose node has no `access` field gets one next to
//! the node's own fields. ts-doc reads `typeof x` as `x`, so a const typed by
//! `typeof x` is packaged as `x` is, and takes them too.

use std::collections::HashMap;
use std::rc::Rc;

use indexmap::IndexMap;
use serde::{Serialize, Serializer};
use swc_core::ecma::atoms::Atom;
use ts_doc::{Node, NodeKind, PackageOutput};

/// The child nodes of `$kind`, a `&NodeKind` or a `&mut NodeKind`. `$iter`
/// and `$values` are the methods that borrow an `Option` and a map's values
/// the same way.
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

/// An alias the rewrite declared, by the id ts-doc gives it.
#[derive(Debug)]
pub(super) struct Helper {
    pub id: Atom,
    /// Whether an export that links to the alias takes its description.
    pub keeps_description: bool,
}

/// ts-doc's output for a graph, without the aliases the rewrite declared,
/// and with the access of export specifiers' JSDoc. It serializes as ts-doc's
/// `PackageOutput` does.
pub struct Packaged {
    exports: IndexMap<Atom, Rc<Node>>,
    links: IndexMap<Atom, Rc<Node>>,
    /// The access of each export whose node can't hold one, by export name.
    access: HashMap<Atom, Atom>,
}

struct Alias {
    value: Rc<Node>,
    description: Option<Atom>,
    access: Option<Atom>,
}

impl Packaged {
    pub(super) fn new(output: PackageOutput, helpers: &[Helper]) -> Packaged {
        let PackageOutput { exports, mut links } = output;
        let mut packaged = Packaged {
            exports,
            links: IndexMap::new(),
            access: HashMap::new(),
        };
        let helpers: HashMap<&Atom, &Helper> =
            helpers.iter().map(|helper| (&helper.id, helper)).collect();
        let mut aliases = HashMap::new();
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
            false
        });
        packaged.links = links;
        if aliases.is_empty() {
            return packaged;
        }

        for (name, node) in &mut packaged.exports {
            let alias = match &node.kind {
                NodeKind::Link { id } => aliases.get(id),
                _ => None,
            };
            let Some(alias) = alias else {
                inline(node, &aliases);
                continue;
            };
            *node = alias.value.clone();
            if alias.description.is_some() {
                Rc::make_mut(node).description = alias.description.clone();
            }
            if let Some(access) = &alias.access {
                set_access(&mut packaged.access, name, node, access);
            }
        }
        for node in packaged.links.values_mut() {
            inline(node, &aliases);
        }
        packaged
    }

    /// Gives each named export its access, as `export {…}` specifiers' JSDoc
    /// gives it.
    pub(super) fn set_export_access(&mut self, export_access: &[(Atom, Atom)]) {
        for (name, access) in export_access {
            if let Some(node) = self.exports.get_mut(name) {
                set_access(&mut self.access, name, node, access);
            }
        }
    }
}

/// Sets the access of the export `name` on its node, copying the node if it's
/// shared, or in `entry_access` when the node can't hold one.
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
            links: IndexMap<&'a str, &'a Node>,
        }
        Output {
            exports: self
                .exports
                .iter()
                .map(|(name, node)| {
                    let access = self.access.get(name).map(|access| access.as_str());
                    (name.as_str(), Entry { node, access })
                })
                .collect(),
            links: self
                .links
                .iter()
                .map(|(id, node)| (id.as_str(), &**node))
                .collect(),
        }
        .serialize(serializer)
    }
}

/// An export's node, with the access its node can't hold.
struct Entry<'a> {
    node: &'a Node,
    access: Option<&'a str>,
}

impl Serialize for Entry<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct WithAccess<'a> {
            #[serde(flatten)]
            node: &'a Node,
            access: &'a str,
        }
        match self.access {
            Some(access) => WithAccess {
                node: self.node,
                access,
            }
            .serialize(serializer),
            None => self.node.serialize(serializer),
        }
    }
}

/// Replaces each link to an alias in `node` with the alias's value, copying
/// only the shared nodes on the way to one.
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

/// The `access` field of a node kind that has one.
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
