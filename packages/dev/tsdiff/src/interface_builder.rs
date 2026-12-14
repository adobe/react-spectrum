//! Reconstructs a simplified interface representation from the raw [`ApiJson`]
//! exports.

use std::collections::VecDeque;

use indexmap::IndexMap;
use serde_json::Value as JsonValue;

use crate::api_json::{is_access_private, ApiJson, Modifiers, TypeNode};
use crate::type_renderer::{link_name, render_type, LinkUses, RenderContext};

/// A single property in a rebuilt interface.
#[derive(Debug, Clone)]
pub struct PropertyData {
    pub optional: bool,
    pub default_val: Option<String>,
    /// The rendered type, or each visible signature's of an overloaded
    /// method, in declaration order.
    pub values: Vec<String>,
    pub modifiers: Modifiers,
}

/// A rebuilt interface/function/component export.
#[derive(Debug, Clone)]
pub enum RebuiltExport {
    /// A structured interface with named properties.
    Interface {
        type_params: Option<String>,
        extends: Option<String>,
        properties: IndexMap<String, PropertyData>,
    },
    /// A function export. Parameters are positional and their names can
    /// repeat (ts-doc names every destructured parameter `unknown`), so they
    /// stay a list in declaration order.
    Function {
        type_params: Option<String>,
        params: Vec<(String, PropertyData)>,
        return_type: String,
    },
    /// An overloaded function or component: each visible signature, in
    /// declaration order.
    Overloads(Vec<RebuiltExport>),
    /// An enum's visible members, each with its rendered value if it has
    /// one.
    Enum {
        is_const: bool,
        members: Vec<(String, Option<String>)>,
    },
    /// An untyped or unrecognized export.
    Untyped,
}

/// A rebuilt declaration and the links it uses.
#[derive(Debug, Clone)]
pub struct RebuiltItem {
    /// Display name.
    pub name: String,
    pub export: RebuiltExport,
    pub links: LinkUses,
}

impl RebuiltItem {
    /// The text the differ compares.
    pub fn format(&self) -> String {
        self.format_named(&self.name)
    }

    /// [`Self::format`] under another name, to compare a declaration with one
    /// exported under another name.
    pub fn format_named(&self, name: &str) -> String {
        format_interface(name, &self.export)
    }
}

/// Everything the differ compares in one [`ApiJson`].
#[derive(Debug, Default)]
pub struct RebuiltApi {
    /// Exports by display name.
    pub exports: IndexMap<String, RebuiltItem>,
    /// Link id → display name, for each export that other declarations can
    /// link to.
    pub exported_ids: IndexMap<String, String>,
    /// Declarations that aren't exported but are reachable from the exports
    /// through named links, by link id.
    pub referenced: IndexMap<String, RebuiltItem>,
    /// The api.json's `fullIds`.
    pub full_ids: IndexMap<String, String>,
}

impl RebuiltApi {
    /// The id of the declaration `id` that's the same in every api.json: its
    /// full form if `id` was shortened (see `link_ids`).
    pub fn identity<'a>(&'a self, id: &'a str) -> &'a str {
        self.full_ids.get(id).map_or(id, String::as_str)
    }

    /// Whether one of the exports is the declaration `identity`.
    pub fn exports_identity(&self, identity: &str) -> bool {
        self.exported_ids
            .keys()
            .any(|id| self.identity(id) == identity)
    }
}

/// Rebuild the exports of an [`ApiJson`] and the declarations they reference.
pub fn rebuild_api(json: &ApiJson) -> RebuiltApi {
    let mut api = RebuiltApi {
        full_ids: json.full_ids.clone(),
        ..RebuiltApi::default()
    };
    let mut ctx = RenderContext::new();

    for (key, node) in &json.exports {
        if is_hidden(json, key, node) {
            continue;
        }
        let export = rebuild_single(key, node, &json.links, &mut ctx);
        let name = export_name(key, node);
        let id = declaration_id(key, node, &json.links);
        if let Some(id) = id {
            api.exported_ids
                .entry(id.to_string())
                .or_insert_with(|| name.clone());
        }
        let mut links = ctx.take_links();
        let own = json.export_bases.get(key).into_iter().flatten();
        let linked = id
            .and_then(|id| json.link_bases.get(id))
            .into_iter()
            .flatten();
        add_bases(json, &mut links, own.chain(linked));
        api.exports.insert(
            name.clone(),
            RebuiltItem {
                name,
                export,
                links,
            },
        );
    }

    // Inlined links (component props) are already part of the text that
    // inlined them, so only named links are followed.
    let mut queue: VecDeque<String> = api
        .exports
        .values()
        .flat_map(|item| item.links.named.iter().cloned())
        .collect();
    while let Some(id) = queue.pop_front() {
        if api.exported_ids.contains_key(&id) || api.referenced.contains_key(&id) {
            continue;
        }
        let Some(node) = json.links.get(&id) else {
            continue;
        };
        let export = rebuild_single(link_name(&id), node, &json.links, &mut ctx);
        let mut links = ctx.take_links();
        add_bases(
            json,
            &mut links,
            json.link_bases.get(&id).into_iter().flatten(),
        );
        queue.extend(links.named.iter().cloned());
        let name = export_name(link_name(&id), node);
        api.referenced.insert(
            id,
            RebuiltItem {
                name,
                export,
                links,
            },
        );
    }

    api
}

/// Adds `bases` and the bases of each declaration a declaration inlined to
/// its named links, because ts-doc merges a base's members into an interface
/// without naming the base (see [`ApiJson::export_bases`]). A private or
/// protected base, such as a deprecated one, is left out, as its export is.
fn add_bases<'a>(json: &'a ApiJson, links: &mut LinkUses, bases: impl Iterator<Item = &'a String>) {
    let inlined = links
        .inlined
        .iter()
        .filter_map(|id| json.link_bases.get(id))
        .flatten();
    let bases: Vec<&String> = bases.chain(inlined).collect();
    for id in bases {
        let private = json
            .links
            .get(id)
            .is_some_and(|node| is_access_private(node.access()));
        if !private && !links.named.contains(id) {
            links.named.push(id.clone());
        }
    }
}

/// Whether the export `key` is left out of the API, as if it weren't
/// exported: its access is private or protected. ts-doc gives `@private` and
/// `@deprecated` exports private access, so deprecating an export reads as
/// removing it. A link export that is the declaration it links to has that
/// declaration's access, and an overloaded function is hidden when every
/// signature is.
fn is_hidden(json: &ApiJson, key: &str, node: &TypeNode) -> bool {
    let access = json.export_access.get(key).map(String::as_str);
    if is_access_private(access.or_else(|| node.access())) {
        return true;
    }
    if let Some(signatures) = node.overloads() {
        return signatures
            .iter()
            .all(|signature| is_access_private(signature.access()));
    }
    match node {
        TypeNode::Link { id: Some(id) } => json.links.get(id).is_some_and(|target| {
            is_linked_declaration(key, id, target) && is_access_private(target.access())
        }),
        _ => false,
    }
}

/// The declared name of a node that has one.
fn declared_name(node: &TypeNode) -> Option<&str> {
    match node {
        TypeNode::Component { name, .. }
        | TypeNode::Function { name, .. }
        | TypeNode::Interface { name, .. }
        | TypeNode::Alias { name, .. }
        | TypeNode::Enum { name, .. } => name.as_deref(),
        _ => None,
    }
}

/// Extract the display name for an export.
fn export_name(key: &str, node: &TypeNode) -> String {
    declared_name(node).unwrap_or(key).to_string()
}

/// The link id other declarations use to refer to this export. An
/// overloaded function's is its last signature's, which is ts-doc's
/// declaration.
fn declaration_id<'a>(
    key: &str,
    node: &'a TypeNode,
    links: &IndexMap<String, TypeNode>,
) -> Option<&'a str> {
    if let Some([.., last]) = node.overloads() {
        return declaration_id(key, last, links);
    }
    match node {
        TypeNode::Component { id, .. }
        | TypeNode::Function { id, .. }
        | TypeNode::Interface { id, .. }
        | TypeNode::Alias { id, .. }
        | TypeNode::Enum { id, .. } => id.as_deref(),
        TypeNode::Link { id: Some(id) } => links
            .get(id)
            .filter(|target| is_linked_declaration(key, id, target))
            .map(|_| id.as_str()),
        _ => None,
    }
}

/// Whether the link export `key` is the declaration `target` itself rather
/// than a value of that type (`export const x: Size`). ts-doc names a
/// renamed declaration after its export, unless the original name is
/// exported too; that rename then renders as a value of the original type.
fn is_linked_declaration(key: &str, id: &str, target: &TypeNode) -> bool {
    !matches!(target, TypeNode::Link { .. })
        && declared_name(target).unwrap_or_else(|| link_name(id)) == key
}

/// Follow a `link` node to the declaration it names in `links`.
///
/// Generic components (`Breadcrumbs<T>`) arrive as
/// `application(link(BreadcrumbsProps), [T])`; type arguments are dropped so
/// the props interface's parameters stay symbolic.
///
/// Only used for component props: links elsewhere intentionally keep rendering
/// as their bare name.
fn resolve_props<'a>(
    node: &'a TypeNode,
    links: &'a IndexMap<String, TypeNode>,
) -> Option<(&'a str, &'a TypeNode)> {
    let id = match node {
        TypeNode::Link { id: Some(id) } => id,
        TypeNode::Application { base, .. } => match base.as_ref() {
            TypeNode::Link { id: Some(id) } => id,
            _ => return None,
        },
        _ => return None,
    };
    Some((id, links.get(id)?))
}

/// Flatten a component's `props` type into `out`, following links, aliases and
/// intersections, and render the `extends` of each interface on the way into
/// `bases`. Each declaration with an id is recorded in `ctx` as inlined, which
/// includes the props interface ts-doc inlines itself for a component it
/// recognizes (a `JSX.Element` return). Returns `false` when the shape carries
/// no resolvable properties, so the caller can fall back to rendering it as a
/// single entry.
fn collect_component_props(
    node: &TypeNode,
    links: &IndexMap<String, TypeNode>,
    out: &mut IndexMap<String, PropertyData>,
    bases: &mut Vec<String>,
    ctx: &mut RenderContext,
    depth: usize,
) -> bool {
    // Links can legitimately chain (alias → alias); bound the walk so a
    // self-referential table can't hang the differ.
    if depth > 8 {
        return false;
    }

    match node {
        TypeNode::Interface {
            id,
            properties: iface_props,
            extends,
            ..
        } => {
            if let Some(id) = id {
                ctx.record_inlined(id);
            }
            collect_properties(iface_props, out, ctx);
            bases.extend(extends.iter().map(|base| render_type(base, ctx)));
            true
        }
        TypeNode::Object {
            properties: Some(obj_props),
            ..
        } => {
            collect_properties(obj_props, out, ctx);
            true
        }
        TypeNode::Alias { id, value, .. } => {
            if let Some(id) = id {
                ctx.record_inlined(id);
            }
            collect_component_props(value, links, out, bases, ctx, depth + 1)
        }
        // `Props & StyleProps`: inline every member.
        TypeNode::Intersection { types } => {
            let mut any = false;
            for member in types {
                any |= collect_component_props(member, links, out, bases, ctx, depth + 1);
            }
            any
        }
        TypeNode::Link { .. } | TypeNode::Application { .. } => {
            // `PropsWithoutRef<X>` only strips `ref`, which is rendered from the
            // component's ref type instead. Its base is a plain identifier, so
            // `resolve_props` cannot follow it — unwrap to `X` first, otherwise
            // every prop of the wrapped type is silently dropped.
            if let Some(inner) = unwrap_props_helper(node) {
                return collect_component_props(inner, links, out, bases, ctx, depth + 1);
            }
            match resolve_props(node, links) {
                Some((id, target)) => {
                    ctx.record_inlined(id);
                    collect_component_props(target, links, out, bases, ctx, depth + 1)
                }
                None => false,
            }
        }
        _ => false,
    }
}

/// `PropsWithoutRef<X>` / `PropsWithChildren<X>` -> `X`.
///
/// These are React utility types whose base is an unresolvable identifier, so
/// they have to be peeled before prop collection.
fn unwrap_props_helper(node: &TypeNode) -> Option<&TypeNode> {
    let TypeNode::Application {
        base,
        type_parameters,
    } = node
    else {
        return None;
    };
    let TypeNode::Identifier { name } = base.as_ref() else {
        return None;
    };
    let short = name.rsplit('.').next().unwrap_or(name);
    if !matches!(short, "PropsWithoutRef" | "PropsWithChildren") {
        return None;
    }
    type_parameters.first()
}

fn rebuild_single(
    key: &str,
    item: &TypeNode,
    links: &IndexMap<String, TypeNode>,
    ctx: &mut RenderContext,
) -> RebuiltExport {
    if let Some(signatures) = item.overloads() {
        let visible: Vec<&TypeNode> = signatures
            .iter()
            .filter(|signature| !is_access_private(signature.access()))
            .collect();
        // A declaration that's only linked to renders whatever its access.
        let signatures = if visible.is_empty() {
            signatures.iter().collect()
        } else {
            visible
        };
        let mut rebuilt: Vec<RebuiltExport> = signatures
            .into_iter()
            .map(|signature| rebuild_single(key, signature, links, ctx))
            .collect();
        return match rebuilt.len() {
            1 => rebuilt.pop().unwrap(),
            _ => RebuiltExport::Overloads(rebuilt),
        };
    }
    match item {
        TypeNode::Component {
            name,
            props,
            type_parameters,
            ..
        } => {
            let mut properties = IndexMap::new();
            let mut bases = Vec::new();
            let display_name = name.as_deref().unwrap_or(key);

            if let Some(props_node) = props.as_deref() {
                if !collect_component_props(props_node, links, &mut properties, &mut bases, ctx, 0)
                {
                    // Props we can't see into (e.g. a link into a package that
                    // isn't part of this extraction) render as a single entry.
                    if matches!(
                        props_node,
                        TypeNode::Link { .. } | TypeNode::Identifier { .. }
                    ) {
                        let val = render_type(props_node, ctx);
                        properties.insert(
                            display_name.to_string(),
                            PropertyData {
                                optional: false,
                                default_val: None,
                                values: vec![val],
                                modifiers: Modifiers::default(),
                            },
                        );
                    }
                }
            }

            RebuiltExport::Interface {
                type_params: format_type_params(type_parameters, ctx),
                extends: format_extends(bases),
                properties,
            }
        }

        TypeNode::Function {
            parameters,
            return_type,
            type_parameters,
            ..
        } => {
            let mut params = Vec::new();
            let saved_depth = ctx.depth;
            ctx.depth = 2;

            for (map_key, param) in parameters.iter_ordered() {
                if let TypeNode::Parameter {
                    name: param_name,
                    value,
                    optional,
                    rest,
                } = param
                {
                    let name = param_name
                        .as_deref()
                        .filter(|s| !s.is_empty())
                        .or_else(|| (!map_key.is_empty()).then_some(map_key))
                        .unwrap_or("arg");
                    let name = if *rest {
                        format!("...{name}")
                    } else {
                        name.to_string()
                    };
                    params.push((
                        name,
                        PropertyData {
                            optional: *optional,
                            default_val: None,
                            values: vec![render_type(value, ctx)],
                            modifiers: Modifiers::default(),
                        },
                    ));
                }
            }

            let return_type = match return_type {
                Some(ret) => render_type(ret, ctx),
                None => "undefined".into(),
            };
            ctx.depth = saved_depth;

            RebuiltExport::Function {
                type_params: format_type_params(type_parameters, ctx),
                params,
                return_type,
            }
        }

        TypeNode::Interface {
            properties: iface_props,
            type_parameters,
            extends,
            ..
        } => {
            let mut properties = IndexMap::new();
            collect_sorted_properties(iface_props, &mut properties, ctx);
            let bases = extends.iter().map(|e| render_type(e, ctx)).collect();

            RebuiltExport::Interface {
                type_params: format_type_params(type_parameters, ctx),
                extends: format_extends(bases),
                properties,
            }
        }

        TypeNode::Enum {
            is_const, members, ..
        } => RebuiltExport::Enum {
            is_const: *is_const,
            members: members
                .iter()
                .filter(|member| !is_access_private(member.access.as_deref()))
                .map(|member| {
                    let value = member.value.as_ref().map(|value| render_type(value, ctx));
                    (member.name.clone(), value)
                })
                .collect(),
        },

        TypeNode::Alias {
            value,
            type_parameters,
            name,
            ..
        } => {
            // If the alias resolves to an interface-like shape, rebuild it
            match value.as_ref() {
                TypeNode::Interface {
                    properties: iface_props,
                    type_parameters: inner_tp,
                    extends,
                    ..
                } => {
                    let mut properties = IndexMap::new();
                    collect_sorted_properties(iface_props, &mut properties, ctx);

                    let tp = if !type_parameters.is_empty() {
                        format_type_params(type_parameters, ctx)
                    } else {
                        format_type_params(inner_tp, ctx)
                    };

                    let bases = extends.iter().map(|e| render_type(e, ctx)).collect();

                    RebuiltExport::Interface {
                        type_params: tp,
                        extends: format_extends(bases),
                        properties,
                    }
                }
                _ => {
                    let saved_depth = ctx.depth;
                    ctx.depth = 2;
                    let val = render_type(value, ctx);
                    ctx.depth = saved_depth;
                    let mut properties = IndexMap::new();
                    properties.insert(
                        name.as_deref().unwrap_or(key).to_string(),
                        PropertyData {
                            optional: false,
                            default_val: None,
                            values: vec![val],
                            modifiers: Modifiers::default(),
                        },
                    );
                    RebuiltExport::Interface {
                        type_params: format_type_params(type_parameters, ctx),
                        extends: None,
                        properties,
                    }
                }
            }
        }

        TypeNode::Link { id: Some(id) } => match links.get(id) {
            Some(target) if is_linked_declaration(key, id, target) => {
                rebuild_single(key, target, links, ctx)
            }
            // A value of a linked type, or a link with no declaration here.
            _ => single_entry(key, render_type(item, ctx)),
        },
        TypeNode::Link { id: None } => RebuiltExport::Untyped,

        // `export const X = {...}` arrives as a bare object literal type. Flatten it
        // the same way an interface is flattened so its members are comparable.
        TypeNode::Object {
            properties: Some(obj_props),
            ..
        } => {
            let mut properties = IndexMap::new();
            collect_sorted_properties(obj_props, &mut properties, ctx);
            RebuiltExport::Interface {
                type_params: None,
                extends: None,
                properties,
            }
        }

        // Anything else still carries a renderable type (aliases to lib types,
        // tuples, `unknown`, unsupported kinds, ...). Emitting it as a single
        // entry keeps the value in the comparison instead of collapsing the
        // export to UNTYPED.
        other => {
            let saved_depth = ctx.depth;
            ctx.depth = 2;
            let rendered = render_type(other, ctx);
            ctx.depth = saved_depth;
            if rendered.is_empty() {
                return RebuiltExport::Untyped;
            }
            single_entry(key, rendered)
        }
    }
}

/// An export rendered as one `key: value` entry.
fn single_entry(key: &str, value: String) -> RebuiltExport {
    let mut properties = IndexMap::new();
    properties.insert(
        key.to_string(),
        PropertyData {
            optional: false,
            default_val: None,
            values: vec![value],
            modifiers: Modifiers::default(),
        },
    );
    RebuiltExport::Interface {
        type_params: None,
        extends: None,
        properties,
    }
}

fn collect_properties(
    props: &IndexMap<String, TypeNode>,
    out: &mut IndexMap<String, PropertyData>,
    ctx: &mut RenderContext,
) {
    // Sort by key so diff output is stable no matter what order the TS
    // compiler emitted properties in. Property ordering out of the compiler
    // depends on resolution order, which depends on entry-file order — so
    // two otherwise-identical api.jsons can reorder keys between runs.
    let mut sorted: Vec<_> = props.iter().collect();
    sorted.sort_by(|(a, _), (b, _)| a.cmp(b));
    for (_, prop) in sorted {
        add_property(prop, out, ctx);
    }
}

fn collect_sorted_properties(
    props: &IndexMap<String, TypeNode>,
    out: &mut IndexMap<String, PropertyData>,
    ctx: &mut RenderContext,
) {
    collect_properties(props, out, ctx);
}

fn add_property(
    prop: &TypeNode,
    out: &mut IndexMap<String, PropertyData>,
    ctx: &mut RenderContext,
) {
    match prop {
        TypeNode::Property {
            name,
            index_type,
            value,
            optional,
            default,
            access,
            ..
        } => {
            if is_access_private(access.as_deref()) {
                return;
            }
            // Set depth to 2 to match property indentation ("  ") so inline objects nest correctly
            let saved_depth = ctx.depth;
            ctx.depth = 2;
            let key = match index_type {
                Some(index_type) => format!("[{name}: {}]", render_type(index_type, ctx)),
                None => name.clone(),
            };
            let rendered = render_type(value, ctx);
            ctx.depth = saved_depth;
            out.insert(
                member_key(key, prop.modifiers()),
                PropertyData {
                    optional: *optional,
                    default_val: format_json_default(default),
                    values: vec![rendered],
                    modifiers: prop.modifiers(),
                },
            );
        }
        TypeNode::Method {
            name,
            value,
            optional,
            default,
            access,
            ..
        } => {
            if is_access_private(access.as_deref()) {
                return;
            }
            let signatures = match prop.method_overloads() {
                Some(signatures) => signatures
                    .iter()
                    .filter(|signature| !is_access_private(signature.access()))
                    .collect(),
                None => vec![value.as_ref()],
            };
            if signatures.is_empty() {
                return;
            }
            let saved_depth = ctx.depth;
            ctx.depth = 2;
            let values = signatures
                .into_iter()
                .map(|signature| render_type(signature, ctx))
                .collect();
            ctx.depth = saved_depth;
            out.insert(
                member_key(name.clone(), prop.modifiers()),
                PropertyData {
                    optional: *optional,
                    default_val: format_json_default(default),
                    values,
                    modifiers: prop.modifiers(),
                },
            );
        }
        _ => {}
    }
}

/// A member's key among a rebuilt interface's properties: a static member's
/// is `static ` and its name, so a class's static and instance members of
/// the same name are both kept.
fn member_key(name: String, modifiers: Modifiers) -> String {
    if modifiers.is_static {
        format!("static {name}")
    } else {
        name
    }
}

/// The name a member's key shows, without the `static ` of [`member_key`],
/// which its modifiers show.
fn member_name<'a>(key: &'a str, prop: &PropertyData) -> &'a str {
    match key.strip_prefix("static ") {
        Some(name) if prop.modifiers.is_static => name,
        _ => key,
    }
}

fn format_json_default(val: &Option<JsonValue>) -> Option<String> {
    match val {
        None | Some(JsonValue::Null) => None,
        Some(JsonValue::String(s)) => Some(s.clone()),
        Some(v) => Some(v.to_string()),
    }
}

fn format_type_params(params: &[TypeNode], ctx: &mut RenderContext) -> Option<String> {
    if params.is_empty() {
        return None;
    }
    // Keep declaration order, not sorted: type parameter position is part of
    // the API (`AsyncListOptions<T, C>` and `AsyncListOptions<C, T>` differ
    // for callers passing explicit type arguments), so sorting would print the
    // wrong signature and hide reorderings from the diff.
    let rendered: Vec<String> = params.iter().map(|p| render_type(p, ctx)).collect();
    Some(format!("<{}>", rendered.join(", ")))
}

/// `extends A, B` for rendered base types, or `None` when there are none.
///
/// Sorted and deduplicated: members inherited from two bases must agree, so
/// base order can only change the order of inherited call signatures. ts-doc
/// has already merged the bases it resolved to interfaces into the properties.
fn format_extends(mut bases: Vec<String>) -> Option<String> {
    if bases.is_empty() {
        return None;
    }
    bases.sort();
    bases.dedup();
    Some(format!("extends {}", bases.join(", ")))
}

// ── Formatting for diff output ──────────────────────────────────────────────

fn format_header(name: &str, type_params: Option<&str>, extends: Option<&str>) -> String {
    let mut header = name.to_string();
    for part in [type_params, extends].into_iter().flatten() {
        header.push(' ');
        header.push_str(part);
    }
    header.push_str(" {\n");
    header
}

/// Format a single property as display lines, one per value.
pub fn format_prop(name: &str, prop: &PropertyData) -> String {
    let opt = if prop.optional { "?" } else { "" };
    let def = match &prop.default_val {
        Some(d) => format!(" = {d}"),
        None => String::new(),
    };
    let modifiers = prop.modifiers.prefix();
    prop.values
        .iter()
        .map(|value| format!("  {modifiers}{name}{opt}: {value}{def}"))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Format an entire interface for diffing. The format is:
/// ```text
/// Name <TypeParams> extends Foo {
///   propA?: string
///   propB: number = 42
/// }
/// ```
/// A function export lists its parameters in order, then `returnVal`, and an
/// overloaded one has a block per signature. An enum's header is `enum Name {`
/// or `const enum Name {`, and each member's line is `A = value`, or `A`
/// without an initializer.
pub fn format_interface(name: &str, export: &RebuiltExport) -> String {
    match export {
        RebuiltExport::Interface {
            type_params,
            extends,
            properties,
        } => {
            let header = format_header(name, type_params.as_deref(), extends.as_deref());
            // Sort by name so that merely reordering members in the source does not
            // register as an API change, with a static member before an
            // instance member of its name.
            let mut entries: Vec<(&str, &PropertyData)> = properties
                .iter()
                .map(|(k, v)| (member_name(k, v), v))
                .collect();
            entries.sort_by_key(|&(name, v)| (name, !v.modifiers.is_static));
            let props: Vec<String> = entries
                .into_iter()
                .map(|(name, v)| format_prop(name, v))
                .collect();
            if props.is_empty() {
                format!("{header}}}\n")
            } else {
                format!("{header}{}\n}}\n", props.join("\n"))
            }
        }
        RebuiltExport::Function {
            type_params,
            params,
            return_type,
        } => {
            let header = format_header(name, type_params.as_deref(), None);
            let mut lines: Vec<String> = params.iter().map(|(k, v)| format_prop(k, v)).collect();
            lines.push(format!("  returnVal: {return_type}"));
            format!("{header}{}\n}}\n", lines.join("\n"))
        }
        RebuiltExport::Overloads(signatures) => signatures
            .iter()
            .map(|signature| format_interface(name, signature))
            .collect(),
        RebuiltExport::Enum { is_const, members } => {
            let keyword = if *is_const { "const enum" } else { "enum" };
            // Sorted, as an interface's members are.
            let mut members: Vec<&(String, Option<String>)> = members.iter().collect();
            members.sort_by(|a, b| a.0.cmp(&b.0));
            let lines: Vec<String> = members
                .into_iter()
                .map(|(member, value)| match value {
                    Some(value) => format!("  {member} = {value}"),
                    None => format!("  {member}"),
                })
                .collect();
            let header = format!("{keyword} {name} {{\n");
            if lines.is_empty() {
                format!("{header}}}\n")
            } else {
                format!("{header}{}\n}}\n", lines.join("\n"))
            }
        }
        RebuiltExport::Untyped => {
            format!("{name} {{\n  UNTYPED\n}}\n")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api_json::{ApiJson, ParameterMap, TypeNode};
    use crate::type_renderer::RenderContext;
    use indexmap::IndexMap;

    fn make_property(
        name: &str,
        optional: bool,
        access: Option<&str>,
        value: TypeNode,
    ) -> TypeNode {
        TypeNode::Property {
            name: name.into(),
            index_type: None,
            value: Box::new(value),
            optional,
            description: None,
            access: access.map(str::to_string),
            default: None,
            modifiers: Modifiers::default(),
        }
    }

    fn make_iface(props: Vec<(&str, TypeNode)>) -> TypeNode {
        let mut map = IndexMap::new();
        for (name, ty) in props {
            map.insert(name.into(), make_property(name, false, None, ty));
        }
        TypeNode::Interface {
            id: None,
            name: Some("MyInterface".into()),
            properties: map,
            type_parameters: vec![],
            extends: vec![],
            description: None,
            access: None,
        }
    }

    fn rebuild(node: TypeNode) -> (String, RebuiltExport) {
        let mut exports = IndexMap::new();
        exports.insert("TheExport".into(), node);
        let json = ApiJson {
            exports,
            links: IndexMap::new(),
            ..Default::default()
        };
        let (name, item) = rebuild_api(&json).exports.pop().unwrap();
        (name, item.export)
    }

    fn link(id: &str) -> TypeNode {
        TypeNode::Link {
            id: Some(id.into()),
        }
    }

    fn alias(id: &str, value: TypeNode) -> TypeNode {
        TypeNode::Alias {
            id: Some(id.into()),
            name: Some(id.rsplit(':').next().unwrap().into()),
            value: Box::new(value),
            type_parameters: vec![],
            description: None,
            access: None,
        }
    }

    fn api_json(exports: Vec<(&str, TypeNode)>, links: Vec<TypeNode>) -> ApiJson {
        let links = links
            .into_iter()
            .map(|node| {
                let TypeNode::Alias { id: Some(id), .. } = &node else {
                    panic!("links are aliases here");
                };
                (id.clone(), node)
            })
            .collect();
        ApiJson {
            exports: exports
                .into_iter()
                .map(|(key, node)| (key.to_string(), node))
                .collect(),
            links,
            ..Default::default()
        }
    }

    // ── rebuild_api ───────────────────────────────────────────────────────

    #[test]
    fn test_link_export_renders_its_declaration() {
        let json = api_json(
            vec![("Mode", link("pkg:Mode"))],
            vec![alias("pkg:Mode", TypeNode::String { value: None })],
        );
        let api = rebuild_api(&json);
        assert_eq!(api.exports["Mode"].format(), "Mode {\n  Mode: string\n}\n");
        assert_eq!(api.exported_ids["pkg:Mode"], "Mode");
        assert!(api.referenced.is_empty());
    }

    #[test]
    fn test_link_export_of_another_name_is_a_value_of_that_type() {
        // `export declare const x: Size`, where `Size` isn't exported.
        let json = api_json(
            vec![("x", link("pkg:Size"))],
            vec![alias("pkg:Size", TypeNode::String { value: None })],
        );
        let api = rebuild_api(&json);
        assert_eq!(api.exports["x"].format(), "x {\n  x: Size\n}\n");
        assert!(api.exported_ids.is_empty());
        assert_eq!(
            api.referenced["pkg:Size"].format(),
            "Size {\n  Size: string\n}\n"
        );
    }

    #[test]
    fn test_referenced_declarations_are_followed_transitively_once() {
        let json = api_json(
            vec![("P", alias("pkg:P", link("pkg:A")))],
            vec![
                alias("pkg:A", link("pkg:B")),
                alias(
                    "pkg:B",
                    TypeNode::Union {
                        elements: vec![link("pkg:A"), link("pkg:P"), link("other:Missing")],
                    },
                ),
            ],
        );
        let api = rebuild_api(&json);
        let referenced: Vec<&str> = api.referenced.keys().map(String::as_str).collect();
        assert_eq!(referenced, ["pkg:A", "pkg:B"]);
        assert_eq!(
            api.referenced["pkg:B"].links.named,
            ["pkg:A", "pkg:P", "other:Missing"]
        );
    }

    #[test]
    fn test_component_props_link_is_recorded_as_inlined() {
        let mut props = IndexMap::new();
        props.insert(
            "size".to_string(),
            TypeNode::Property {
                name: "size".into(),
                value: Box::new(link("pkg:Size")),
                optional: false,
                default: None,
                access: None,
                index_type: None,
                description: None,
                modifiers: Modifiers::default(),
            },
        );
        let props_iface = TypeNode::Interface {
            id: Some("pkg:Props".into()),
            name: Some("Props".into()),
            extends: vec![],
            properties: props,
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let component = TypeNode::Component {
            id: None,
            name: Some("C".into()),
            props: Some(Box::new(link("pkg:Props"))),
            type_parameters: vec![],
            ref_type: None,
            description: None,
            access: None,
        };
        let mut links = IndexMap::new();
        links.insert("pkg:Props".to_string(), props_iface);
        let json = ApiJson {
            exports: [("C".to_string(), component)].into_iter().collect(),
            links,
            ..Default::default()
        };
        let api = rebuild_api(&json);
        let uses = &api.exports["C"].links;
        assert_eq!(uses.inlined, ["pkg:Props"]);
        assert_eq!(uses.named, ["pkg:Size"]);
        assert!(api.referenced.is_empty());
    }

    #[test]
    fn test_component_props_alias_with_id_is_recorded_as_inlined() {
        // ts-doc unwraps an alias at `props` to its value today (U18).
        let component = TypeNode::Component {
            id: None,
            name: Some("C".into()),
            props: Some(Box::new(alias("pkg:Props", link("pkg:Base")))),
            type_parameters: vec![],
            ref_type: None,
            description: None,
            access: None,
        };
        let base = TypeNode::Object {
            properties: Some(IndexMap::new()),
            exact: false,
        };
        let json = api_json(vec![("C", component)], vec![alias("pkg:Base", base)]);
        let api = rebuild_api(&json);
        assert_eq!(api.exports["C"].links.inlined, ["pkg:Props", "pkg:Base"]);
    }

    // ── Interface ─────────────────────────────────────────────────────────

    #[test]
    fn test_interface_properties_sorted_alphabetically() {
        let node = make_iface(vec![
            ("zebra", TypeNode::String { value: None }),
            ("alpha", TypeNode::Number { value: None }),
            ("middle", TypeNode::Boolean { value: None }),
        ]);
        let (_, rebuilt) = rebuild(node);
        if let RebuiltExport::Interface { properties, .. } = rebuilt {
            let keys: Vec<&str> = properties.keys().map(String::as_str).collect();
            assert_eq!(keys, ["alpha", "middle", "zebra"]);
        } else {
            panic!("expected Interface");
        }
    }

    #[test]
    fn test_interface_filters_private_properties() {
        let mut props = IndexMap::new();
        props.insert(
            "pub".into(),
            make_property("pub", false, None, TypeNode::String { value: None }),
        );
        props.insert(
            "sec".into(),
            make_property(
                "sec",
                false,
                Some("private"),
                TypeNode::String { value: None },
            ),
        );
        props.insert(
            "pro".into(),
            make_property(
                "pro",
                false,
                Some("protected"),
                TypeNode::String { value: None },
            ),
        );

        let node = TypeNode::Interface {
            id: None,
            name: None,
            properties: props,
            type_parameters: vec![],
            extends: vec![],
            description: None,
            access: None,
        };
        let (_, rebuilt) = rebuild(node);
        if let RebuiltExport::Interface { properties, .. } = rebuilt {
            assert!(properties.contains_key("pub"));
            assert!(!properties.contains_key("sec"));
            assert!(!properties.contains_key("pro"));
        }
    }

    #[test]
    fn test_interface_with_external_extends() {
        let node = TypeNode::Interface {
            id: None,
            name: None,
            properties: IndexMap::new(),
            type_parameters: vec![],
            extends: vec![TypeNode::Identifier {
                name: "HTMLAttributes".into(),
            }],
            description: None,
            access: None,
        };
        let (_, rebuilt) = rebuild(node);
        if let RebuiltExport::Interface { extends, .. } = rebuilt {
            assert_eq!(extends.as_deref(), Some("extends HTMLAttributes"));
        }
    }

    // ── Component ─────────────────────────────────────────────────────────

    #[test]
    fn test_component_extracts_inline_props() {
        let mut prop_map = IndexMap::new();
        prop_map.insert(
            "label".into(),
            make_property("label", false, None, TypeNode::String { value: None }),
        );

        let node = TypeNode::Component {
            id: None,
            name: Some("Button".into()),
            props: Some(Box::new(TypeNode::Interface {
                id: None,
                name: None,
                properties: prop_map,
                type_parameters: vec![],
                extends: vec![],
                description: None,
                access: None,
            })),
            type_parameters: vec![],
            ref_type: None,
            description: None,
            access: None,
        };
        let (_, rebuilt) = rebuild(node);
        if let RebuiltExport::Interface { properties, .. } = rebuilt {
            assert!(properties.contains_key("label"));
        }
    }

    #[test]
    fn test_component_extends_every_props_interface_base_once_sorted() {
        let iface = |bases: &[&str]| TypeNode::Interface {
            id: None,
            name: None,
            properties: IndexMap::new(),
            type_parameters: vec![],
            extends: bases
                .iter()
                .map(|name| TypeNode::Identifier {
                    name: (*name).into(),
                })
                .collect(),
            description: None,
            access: None,
        };
        let node = TypeNode::Component {
            id: None,
            name: Some("Button".into()),
            props: Some(Box::new(TypeNode::Intersection {
                types: vec![iface(&["Z", "Y"]), iface(&["Y"])],
            })),
            type_parameters: vec![],
            ref_type: None,
            description: None,
            access: None,
        };
        let (_, rebuilt) = rebuild(node);
        let RebuiltExport::Interface { extends, .. } = rebuilt else {
            panic!("expected an interface");
        };
        assert_eq!(extends.as_deref(), Some("extends Y, Z"));
    }

    // ── Function ──────────────────────────────────────────────────────────

    #[test]
    fn test_function_parameters_plus_return_val() {
        let mut params = IndexMap::new();
        params.insert(
            "input".into(),
            TypeNode::Parameter {
                name: Some("input".into()),
                value: Box::new(TypeNode::String { value: None }),
                optional: false,
                rest: false,
            },
        );
        let node = TypeNode::Function {
            id: None,
            name: Some("myFn".into()),
            parameters: ParameterMap::Map(params),
            return_type: Some(Box::new(TypeNode::Boolean { value: None })),
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let (_, rebuilt) = rebuild(node);
        let RebuiltExport::Function {
            params,
            return_type,
            ..
        } = rebuilt
        else {
            panic!("expected a function, got {rebuilt:?}");
        };
        assert_eq!(params.len(), 1);
        assert_eq!(params[0].0, "input");
        assert_eq!(return_type, "boolean");
    }

    #[test]
    fn test_function_params_keep_declaration_order_and_duplicates() {
        let param = |name: &str, value: TypeNode, optional, rest| TypeNode::Parameter {
            name: Some(name.into()),
            value: Box::new(value),
            optional,
            rest,
        };
        let node = TypeNode::Function {
            id: None,
            name: Some("f".into()),
            parameters: ParameterMap::List(vec![
                param("unknown", TypeNode::String { value: None }, false, false),
                param("b", TypeNode::Number { value: None }, true, false),
                param("unknown", TypeNode::Boolean { value: None }, false, false),
                param("a", TypeNode::Any, false, true),
            ]),
            return_type: Some(Box::new(TypeNode::Void)),
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let (name, rebuilt) = rebuild(node);
        assert_eq!(
            format_interface(&name, &rebuilt),
            "f {\n  unknown: string\n  b?: number\n  unknown: boolean\n  ...a: any\n  returnVal: void\n}\n"
        );
    }

    #[test]
    fn test_function_without_return_type_gets_undefined() {
        let node = TypeNode::Function {
            id: None,
            name: None,
            parameters: ParameterMap::Map(IndexMap::new()),
            return_type: None,
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let (_, rebuilt) = rebuild(node);
        let RebuiltExport::Function { return_type, .. } = rebuilt else {
            panic!("expected a function, got {rebuilt:?}");
        };
        assert_eq!(return_type, "undefined");
    }

    // ── Alias ─────────────────────────────────────────────────────────────

    #[test]
    fn test_alias_wrapping_interface_is_structured() {
        let mut inner_props = IndexMap::new();
        inner_props.insert(
            "x".into(),
            make_property("x", false, None, TypeNode::Number { value: None }),
        );

        let node = TypeNode::Alias {
            id: None,
            name: Some("MyAlias".into()),
            value: Box::new(TypeNode::Interface {
                id: None,
                name: None,
                properties: inner_props,
                type_parameters: vec![],
                extends: vec![],
                description: None,
                access: None,
            }),
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let (_, rebuilt) = rebuild(node);
        if let RebuiltExport::Interface { properties, .. } = rebuilt {
            assert!(properties.contains_key("x"));
        }
    }

    #[test]
    fn test_alias_wrapping_primitive_is_interface_with_name_key() {
        let node = TypeNode::Alias {
            id: None,
            name: Some("MyAlias".into()),
            value: Box::new(TypeNode::String { value: None }),
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let (_, rebuilt) = rebuild(node);
        if let RebuiltExport::Interface { properties, .. } = rebuilt {
            // key should be the alias name
            assert!(properties.contains_key("MyAlias"));
            assert_eq!(properties["MyAlias"].values, ["string"]);
        }
    }

    // ── format_prop ────────────────────────────────────────────────────────

    #[test]
    fn test_format_prop_required_no_default() {
        let prop = PropertyData {
            optional: false,
            default_val: None,
            values: vec!["string".into()],
            modifiers: Modifiers::default(),
        };
        assert_eq!(format_prop("name", &prop), "  name: string");
    }

    #[test]
    fn test_format_prop_optional_no_default() {
        let prop = PropertyData {
            optional: true,
            default_val: None,
            values: vec!["number".into()],
            modifiers: Modifiers::default(),
        };
        assert_eq!(format_prop("count", &prop), "  count?: number");
    }

    #[test]
    fn test_format_prop_with_default() {
        let prop = PropertyData {
            optional: true,
            default_val: Some("42".into()),
            values: vec!["number".into()],
            modifiers: Modifiers::default(),
        };
        assert_eq!(format_prop("count", &prop), "  count?: number = 42");
    }

    // ── format_interface ──────────────────────────────────────────────────

    #[test]
    fn test_format_interface_basic() {
        let mut properties = IndexMap::new();
        properties.insert(
            "foo".into(),
            PropertyData {
                optional: true,
                default_val: None,
                values: vec!["string".into()],
                modifiers: Modifiers::default(),
            },
        );
        let export = RebuiltExport::Interface {
            type_params: None,
            extends: None,
            properties,
        };
        let out = format_interface("MyInterface", &export);
        assert!(out.starts_with("MyInterface {"));
        assert!(out.contains("foo?: string"));
        assert!(out.ends_with("}\n"));
    }

    #[test]
    fn test_format_interface_with_type_params_and_extends() {
        let export = RebuiltExport::Interface {
            type_params: Some("<T>".into()),
            extends: Some("extends Base".into()),
            properties: IndexMap::new(),
        };
        let out = format_interface("MyInterface", &export);
        assert!(out.starts_with("MyInterface <T> extends Base {"));
    }

    #[test]
    fn test_format_interface_untyped() {
        let out = format_interface("Mystery", &RebuiltExport::Untyped);
        assert!(out.contains("UNTYPED"));
        assert!(out.contains("Mystery"));
    }

    #[test]
    fn test_format_interface_sorts_properties() {
        let mut properties = IndexMap::new();
        for name in ["zeta", "alpha", "middle"] {
            properties.insert(
                name.to_string(),
                PropertyData {
                    optional: false,
                    default_val: None,
                    values: vec!["string".into()],
                    modifiers: Modifiers::default(),
                },
            );
        }
        let out = format_interface(
            "Unsorted",
            &RebuiltExport::Interface {
                type_params: None,
                extends: None,
                properties,
            },
        );
        let order: Vec<&str> = out
            .lines()
            .filter_map(|l| l.strip_prefix("  "))
            .filter_map(|l| l.split(&['?', ':'][..]).next())
            .collect();
        assert_eq!(order, vec!["alpha", "middle", "zeta"]);
    }

    #[test]
    fn test_reordering_properties_is_not_a_diff() {
        let build = |names: [&str; 3]| {
            let mut properties = IndexMap::new();
            for n in names {
                properties.insert(
                    n.to_string(),
                    PropertyData {
                        optional: false,
                        default_val: None,
                        values: vec!["number".into()],
                        modifiers: Modifiers::default(),
                    },
                );
            }
            format_interface(
                "Same",
                &RebuiltExport::Interface {
                    type_params: None,
                    extends: None,
                    properties,
                },
            )
        };
        assert_eq!(build(["a", "b", "c"]), build(["c", "a", "b"]));
    }

    #[test]
    fn test_props_without_ref_is_unwrapped_when_collecting_props() {
        // `@react-spectrum/card:Card` is
        // `ForwardRefExoticComponent<ItemProps<P> & PropsWithoutRef<P> & RefAttributes<T>>`.
        // `PropsWithoutRef`'s base is a bare identifier, so without unwrapping it
        // every prop of `P` is dropped.
        let mut props = IndexMap::new();
        props.insert(
            "isQuiet".to_string(),
            TypeNode::Property {
                name: "isQuiet".into(),
                value: Box::new(TypeNode::Boolean { value: None }),
                optional: true,
                default: None,
                access: None,
                index_type: None,
                description: None,
                modifiers: Modifiers::default(),
            },
        );
        let target = TypeNode::Interface {
            id: Some("pkg:SpectrumCardProps".into()),
            name: Some("SpectrumCardProps".into()),
            extends: vec![],
            properties: props,
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let mut links = IndexMap::new();
        links.insert("pkg:SpectrumCardProps".to_string(), target);

        let node = TypeNode::Application {
            base: Box::new(TypeNode::Identifier {
                name: "PropsWithoutRef".into(),
            }),
            type_parameters: vec![TypeNode::Link {
                id: Some("pkg:SpectrumCardProps".into()),
            }],
        };

        let mut out = IndexMap::new();
        let mut ctx = RenderContext::new();
        let collected =
            collect_component_props(&node, &links, &mut out, &mut Vec::new(), &mut ctx, 0);
        assert!(collected, "PropsWithoutRef<P> should resolve to P");
        assert!(out.contains_key("isQuiet"), "got {out:?}");
    }

    #[test]
    fn test_object_export_is_flattened() {
        // `export const ToastQueue = {...}` arrives as a bare object literal.
        let mut props = IndexMap::new();
        props.insert(
            "info".to_string(),
            TypeNode::Property {
                name: "info".into(),
                value: Box::new(TypeNode::String { value: None }),
                optional: false,
                default: None,
                access: None,
                index_type: None,
                description: None,
                modifiers: Modifiers::default(),
            },
        );
        let node = TypeNode::Object {
            properties: Some(props),
            exact: false,
        };
        let links = IndexMap::new();
        let mut ctx = RenderContext::new();
        let out = rebuild_single("ToastQueue", &node, &links, &mut ctx);
        match out {
            RebuiltExport::Interface { ref properties, .. } => {
                assert!(properties.contains_key("info"), "got {properties:?}");
            }
            other => panic!("expected flattened interface, got {other:?}"),
        }
    }

    #[test]
    fn test_unhandled_node_renders_value_instead_of_untyped() {
        // A top-level export whose type is an identifier we cannot resolve should
        // still report the type name rather than collapsing to UNTYPED.
        let node = TypeNode::Identifier {
            name: "ValidityState".into(),
        };
        let links = IndexMap::new();
        let mut ctx = RenderContext::new();
        let out = rebuild_single("VALID_VALIDITY_STATE", &node, &links, &mut ctx);
        let rendered = format_interface("VALID_VALIDITY_STATE", &out);
        assert!(!rendered.contains("UNTYPED"), "got {rendered}");
        assert!(rendered.contains("ValidityState"), "got {rendered}");
    }

    #[test]
    fn test_unknown_keyword_export_renders_its_type() {
        let links = IndexMap::new();
        let mut ctx = RenderContext::new();
        let out = rebuild_single("x", &TypeNode::Unknown, &links, &mut ctx);
        assert_eq!(format_interface("x", &out), "x {\n  x: unknown\n}\n");
    }

    #[test]
    fn test_unsupported_export_names_its_kind() {
        let node = TypeNode::Unsupported {
            kind: "someFutureNode".into(),
            raw: serde_json::json!({ "type": "someFutureNode" }),
        };
        let links = IndexMap::new();
        let mut ctx = RenderContext::new();
        let out = rebuild_single("x", &node, &links, &mut ctx);
        assert_eq!(
            format_interface("x", &out),
            "x {\n  x: /* unsupported: someFutureNode */\n}\n"
        );
    }

    #[test]
    fn test_format_interface_has_no_blank_line_after_header() {
        let mut props = IndexMap::new();
        props.insert(
            "a".into(),
            PropertyData {
                optional: false,
                default_val: None,
                values: vec!["string".into()],
                modifiers: Modifiers::default(),
            },
        );
        assert_eq!(
            format_interface(
                "Props",
                &RebuiltExport::Interface {
                    type_params: None,
                    extends: None,
                    properties: props,
                }
            ),
            "Props {\n  a: string\n}\n"
        );

        let func = RebuiltExport::Function {
            type_params: None,
            params: vec![(
                "props".into(),
                PropertyData {
                    optional: false,
                    default_val: None,
                    values: vec!["CalendarMonthPickerProps".into()],
                    modifiers: Modifiers::default(),
                },
            )],
            return_type: "CalendarMonthPickerAria".into(),
        };
        assert_eq!(
            format_interface("useCalendarMonthPicker", &func),
            "useCalendarMonthPicker {\n  props: CalendarMonthPickerProps\n  returnVal: CalendarMonthPickerAria\n}\n"
        );

        assert_eq!(
            format_interface(
                "Direction",
                &RebuiltExport::Enum {
                    is_const: false,
                    members: vec![("Up".into(), Some("'up'".into()))],
                }
            ),
            "enum Direction {\n  Up = 'up'\n}\n"
        );
        assert_eq!(
            format_interface(
                "Flags",
                &RebuiltExport::Enum {
                    is_const: true,
                    members: vec![("None".into(), Some("0".into()))],
                }
            ),
            "const enum Flags {\n  None = 0\n}\n"
        );
        assert_eq!(
            format_interface("Opaque", &RebuiltExport::Untyped),
            "Opaque {\n  UNTYPED\n}\n"
        );
    }

    #[test]
    fn test_format_interface_empty_interface_and_enum() {
        assert_eq!(
            format_interface(
                "Empty",
                &RebuiltExport::Interface {
                    type_params: None,
                    extends: None,
                    properties: IndexMap::new(),
                }
            ),
            "Empty {\n}\n"
        );
        assert_eq!(
            format_interface(
                "EmptyEnum",
                &RebuiltExport::Enum {
                    is_const: false,
                    members: vec![],
                }
            ),
            "enum EmptyEnum {\n}\n"
        );
    }

    #[test]
    fn test_inline_object_indentation_in_function_alias_and_value_export() {
        let inline_obj = || {
            let mut props = IndexMap::new();
            props.insert(
                "a".into(),
                make_property("a", false, None, TypeNode::String { value: None }),
            );
            TypeNode::Object {
                properties: Some(props),
                exact: false,
            }
        };

        let links = IndexMap::new();
        let mut ctx = RenderContext::new();

        // Top-level function with inline object param and return type.
        let func = TypeNode::Function {
            id: None,
            name: Some("f".into()),
            parameters: ParameterMap::List(vec![TypeNode::Parameter {
                name: Some("opts".into()),
                value: Box::new(inline_obj()),
                optional: false,
                rest: false,
            }]),
            return_type: Some(Box::new(inline_obj())),
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let rebuilt_fn = rebuild_single("f", &func, &links, &mut ctx);
        assert_eq!(
            format_interface("f", &rebuilt_fn),
            "f {\n  opts: {\n    a: string\n  }\n  returnVal: {\n    a: string\n  }\n}\n"
        );

        // Non-interface type alias containing an inline object.
        let alias = TypeNode::Alias {
            id: None,
            name: Some("MaybeObj".into()),
            value: Box::new(TypeNode::Union {
                elements: vec![inline_obj(), TypeNode::Null],
            }),
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let rebuilt_alias = rebuild_single("MaybeObj", &alias, &links, &mut ctx);
        assert_eq!(
            format_interface("MaybeObj", &rebuilt_alias),
            "MaybeObj {\n  MaybeObj: {\n    a: string\n  } | null\n}\n"
        );

        // Value export (fallback branch) containing an inline object.
        let arr = TypeNode::Array {
            element_type: Box::new(inline_obj()),
        };
        let rebuilt_arr = rebuild_single("items", &arr, &links, &mut ctx);
        assert_eq!(
            format_interface("items", &rebuilt_arr),
            "items {\n  items: Array<{\n    a: string\n  }>\n}\n"
        );
    }

    #[test]
    fn test_function_empty_param_name_falls_back_to_map_key_or_arg() {
        let links = IndexMap::new();
        let mut ctx = RenderContext::new();

        let mut map = IndexMap::new();
        map.insert(
            "fallbackKey".into(),
            TypeNode::Parameter {
                name: Some(String::new()),
                value: Box::new(TypeNode::String { value: None }),
                optional: false,
                rest: false,
            },
        );
        let from_map = TypeNode::Function {
            id: None,
            name: Some("f".into()),
            parameters: ParameterMap::Map(map),
            return_type: Some(Box::new(TypeNode::Void)),
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let rebuilt = rebuild_single("f", &from_map, &links, &mut ctx);
        assert_eq!(
            format_interface("f", &rebuilt),
            "f {\n  fallbackKey: string\n  returnVal: void\n}\n"
        );

        let from_list = TypeNode::Function {
            id: None,
            name: Some("g".into()),
            parameters: ParameterMap::List(vec![TypeNode::Parameter {
                name: Some(String::new()),
                value: Box::new(TypeNode::Number { value: None }),
                optional: false,
                rest: false,
            }]),
            return_type: Some(Box::new(TypeNode::Void)),
            type_parameters: vec![],
            description: None,
            access: None,
        };
        let rebuilt = rebuild_single("g", &from_list, &links, &mut ctx);
        assert_eq!(
            format_interface("g", &rebuilt),
            "g {\n  arg: number\n  returnVal: void\n}\n"
        );
    }
}
