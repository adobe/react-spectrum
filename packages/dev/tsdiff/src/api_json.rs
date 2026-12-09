//! Strongly-typed representation of the `api.json` format, which
//! [`crate::ts_doc_adapter`] writes from ts-doc's output. It also reads the
//! trees the legacy `parcel-transformer-docs` extractor wrote, which `compare`
//! still accepts.

use std::collections::HashMap;

use indexmap::IndexMap;
use serde::Deserialize;
use serde_json::Value;

use crate::meta::Meta;

/// Top-level api.json structure.
#[derive(Debug, Deserialize, Default)]
#[serde(from = "RawApiJson")]
pub struct ApiJson {
    pub exports: IndexMap<String, TypeNode>,
    pub links: IndexMap<String, TypeNode>,
    /// The full form of each shortened link id (see `link_ids`).
    pub full_ids: IndexMap<String, String>,
    /// Which extractor wrote the file, and what it found (see `meta`).
    /// `None` in a file from before extractor stamps.
    pub meta: Option<Meta>,
    /// The `access` of each export entry that has one. Unlike
    /// [`TypeNode::access`], it covers every kind of node, such as the
    /// object or link a const exports.
    pub export_access: HashMap<String, String>,
    /// The `bases` of each export entry that has them: the ids of the types
    /// its interfaces extend, which their members don't name.
    pub export_bases: HashMap<String, Vec<String>>,
    /// The `bases` of each link entry that has them, by link id.
    pub link_bases: HashMap<String, Vec<String>>,
}

#[derive(Deserialize)]
struct RawApiJson {
    #[serde(default)]
    exports: IndexMap<String, Export>,
    #[serde(default)]
    links: IndexMap<String, Link>,
    #[serde(default, rename = "fullIds")]
    full_ids: IndexMap<String, String>,
    #[serde(default)]
    meta: Option<Meta>,
}

/// An export entry, its `access` and its `bases`.
struct Export {
    node: TypeNode,
    access: Option<String>,
    bases: Vec<String>,
}

impl<'de> Deserialize<'de> for Export {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let mut value = Value::deserialize(deserializer)?;
        let bases = take_bases(&mut value).map_err(serde::de::Error::custom)?;
        let access = value
            .get("access")
            .and_then(Value::as_str)
            .map(str::to_string);
        let node = TypeNode::from_value(value).map_err(serde::de::Error::custom)?;
        Ok(Export {
            node,
            access,
            bases,
        })
    }
}

/// A link entry and its `bases`.
struct Link {
    node: TypeNode,
    bases: Vec<String>,
}

impl<'de> Deserialize<'de> for Link {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let mut value = Value::deserialize(deserializer)?;
        let bases = take_bases(&mut value).map_err(serde::de::Error::custom)?;
        let node = TypeNode::from_value(value).map_err(serde::de::Error::custom)?;
        Ok(Link { node, bases })
    }
}

/// Removes an entry's `bases`, which tsdiff's graph adds next to the node's
/// own fields, so an unsupported node's `raw` doesn't hold them.
fn take_bases(value: &mut Value) -> Result<Vec<String>, serde_json::Error> {
    match value.as_object_mut().and_then(|map| map.remove("bases")) {
        Some(bases) => serde_json::from_value(bases),
        None => Ok(Vec::new()),
    }
}

impl From<RawApiJson> for ApiJson {
    fn from(raw: RawApiJson) -> Self {
        let mut export_access = HashMap::new();
        let mut export_bases = HashMap::new();
        let exports = raw
            .exports
            .into_iter()
            .map(|(name, export)| {
                if let Some(access) = export.access {
                    export_access.insert(name.clone(), access);
                }
                if !export.bases.is_empty() {
                    export_bases.insert(name.clone(), export.bases);
                }
                (name, export.node)
            })
            .collect();
        let mut link_bases = HashMap::new();
        let links = raw
            .links
            .into_iter()
            .map(|(id, link)| {
                if !link.bases.is_empty() {
                    link_bases.insert(id.clone(), link.bases);
                }
                (id, link.node)
            })
            .collect();
        ApiJson {
            exports,
            links,
            full_ids: raw.full_ids,
            meta: raw.meta,
            export_access,
            export_bases,
            link_bases,
        }
    }
}

/// Every type node in the API JSON. Uses serde's internally-tagged enum
/// representation: `{ "type": "string", "value": "hello" }`.
///
/// `remote = "Self"` makes the derive emit an inherent `TypeNode::deserialize`
/// instead of the `Deserialize` impl, so the hand-written impl below can route
/// unmodelled kinds to [`TypeNode::Unsupported`] first.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", remote = "Self")]
pub enum TypeNode {
    // ── Primitives ──────────────────────────────────────────────────────
    Any,
    Null,
    Undefined,
    Void,
    /// TypeScript's `unknown` keyword.
    Unknown,
    Never,
    This,
    Symbol,

    Boolean {
        value: Option<bool>,
    },
    String {
        value: Option<String>,
    },
    Number {
        value: Option<serde_json::Number>,
    },

    // ── Composite types ─────────────────────────────────────────────────
    Union {
        elements: Vec<TypeNode>,
    },
    Intersection {
        types: Vec<TypeNode>,
    },
    Array {
        #[serde(rename = "elementType")]
        element_type: Box<TypeNode>,
    },
    Tuple {
        elements: Vec<TypeNode>,
    },
    Object {
        properties: Option<IndexMap<String, TypeNode>>,
        #[serde(default)]
        exact: bool,
    },

    // ── Generics / type-level constructs ────────────────────────────────
    Application {
        base: Box<TypeNode>,
        #[serde(rename = "typeParameters", default)]
        type_parameters: Vec<TypeNode>,
    },
    TypeParameter {
        name: String,
        constraint: Option<Box<TypeNode>>,
        default: Option<Box<TypeNode>>,
    },
    Conditional {
        #[serde(rename = "checkType")]
        check_type: Box<TypeNode>,
        #[serde(rename = "extendsType")]
        extends_type: Box<TypeNode>,
        #[serde(rename = "trueType")]
        true_type: Box<TypeNode>,
        #[serde(rename = "falseType")]
        false_type: Box<TypeNode>,
    },
    IndexedAccess {
        #[serde(rename = "objectType")]
        object_type: Box<TypeNode>,
        #[serde(rename = "indexType")]
        index_type: Box<TypeNode>,
    },
    /// `keyof T`, `infer U` and the like. tsdiff also decodes type
    /// predicates as type operators: `x is T` has operator `x is`, `asserts
    /// x is T` has `asserts x is`, and `asserts x` is `asserts` of `x`.
    TypeOperator {
        operator: String,
        value: Box<TypeNode>,
    },
    Mapped {
        #[serde(rename = "typeParameter")]
        type_parameter: Box<TypeNode>,
        #[serde(rename = "typeAnnotation")]
        type_annotation: Box<TypeNode>,
        #[serde(default, deserialize_with = "deserialize_mapped_modifier")]
        readonly: Option<MappedModifier>,
        /// The `?` modifier, which ts-doc drops and tsdiff carries through it
        /// (U5).
        #[serde(default, deserialize_with = "deserialize_mapped_modifier")]
        optional: Option<MappedModifier>,
    },
    Template {
        elements: Vec<TypeNode>,
    },

    // ── Named references ────────────────────────────────────────────────
    Identifier {
        name: String,
    },
    Link {
        id: Option<String>,
    },
    Reference {
        #[serde(default)]
        local: Option<String>,
        #[serde(default)]
        imported: Option<String>,
        #[serde(default)]
        specifier: Option<String>,
    },

    // ── Declarations ────────────────────────────────────────────────────
    Interface {
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        name: Option<String>,
        #[serde(default)]
        properties: IndexMap<String, TypeNode>,
        #[serde(rename = "typeParameters", default)]
        type_parameters: Vec<TypeNode>,
        #[serde(default)]
        extends: Vec<TypeNode>,
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        access: Option<String>,
    },
    Component {
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        name: Option<String>,
        props: Option<Box<TypeNode>>,
        #[serde(rename = "typeParameters", default)]
        type_parameters: Vec<TypeNode>,
        #[serde(rename = "ref", default)]
        ref_type: Option<Box<TypeNode>>,
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        access: Option<String>,
    },
    Function {
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        name: Option<String>,
        #[serde(default)]
        parameters: ParameterMap,
        #[serde(rename = "return", default)]
        return_type: Option<Box<TypeNode>>,
        #[serde(rename = "typeParameters", default)]
        type_parameters: Vec<TypeNode>,
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        access: Option<String>,
    },
    Alias {
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        name: Option<String>,
        value: Box<TypeNode>,
        #[serde(rename = "typeParameters", default)]
        type_parameters: Vec<TypeNode>,
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        access: Option<String>,
    },
    /// An enum, which ts-doc leaves out and extraction carries through it
    /// (U2; see `graph::enums`).
    Enum {
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        name: Option<String>,
        #[serde(rename = "const", default)]
        is_const: bool,
        #[serde(default)]
        members: Vec<EnumMember>,
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        access: Option<String>,
    },
    Property {
        name: String,
        #[serde(rename = "indexType", default)]
        index_type: Option<Box<TypeNode>>,
        value: Box<TypeNode>,
        #[serde(default)]
        optional: bool,
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        access: Option<String>,
        #[serde(default)]
        default: Option<serde_json::Value>,
        #[serde(flatten)]
        modifiers: Modifiers,
    },
    Method {
        /// Optional only for trees the legacy extractor wrote, which give a
        /// computed member key (e.g. `[Symbol.iterator]()`) a method node with
        /// no `name`. ts-doc always writes one.
        #[serde(default)]
        name: String,
        value: Box<TypeNode>,
        #[serde(default)]
        optional: bool,
        #[serde(default)]
        access: Option<String>,
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        default: Option<serde_json::Value>,
        #[serde(rename = "static", default)]
        is_static: bool,
        #[serde(rename = "abstract", default)]
        is_abstract: bool,
    },
    Parameter {
        #[serde(default)]
        name: Option<String>,
        value: Box<TypeNode>,
        #[serde(default)]
        optional: bool,
        #[serde(default)]
        rest: bool,
    },

    /// A node whose `type` isn't one of `KINDS`, kept so one unmodelled
    /// node degrades a single type instead of failing the whole package.
    /// `kind` is empty when the node has no `type` tag. Only the hand-written
    /// `Deserialize` impl below builds this variant.
    #[serde(skip)]
    Unsupported {
        kind: String,
        raw: serde_json::Value,
    },
}

/// Every `type` tag the derive accepts. Kept in sync with the variants by
/// `kinds_match_the_derived_variants`, and with ts-doc's node kinds by
/// `tests/node_kinds.rs`.
pub const KINDS: &[&str] = &[
    "any",
    "null",
    "undefined",
    "void",
    "unknown",
    "never",
    "this",
    "symbol",
    "boolean",
    "string",
    "number",
    "union",
    "intersection",
    "array",
    "tuple",
    "object",
    "application",
    "typeParameter",
    "conditional",
    "indexedAccess",
    "typeOperator",
    "mapped",
    "template",
    "identifier",
    "link",
    "reference",
    "interface",
    "component",
    "function",
    "alias",
    "enum",
    "property",
    "method",
    "parameter",
];

/// A member of an [`TypeNode::Enum`], in declaration order.
#[derive(Debug, Clone, Deserialize)]
pub struct EnumMember {
    pub name: String,
    /// Its initializer: a string or number literal, or an `identifier`
    /// with the source text of any other expression. `None` without one.
    #[serde(default)]
    pub value: Option<TypeNode>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub access: Option<String>,
}

/// A property's `static` and `readonly`. ts-doc drops them, and extraction
/// carries them through it (see `graph::syntax`), so a property node has
/// each key only when it's `true`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
pub struct Modifiers {
    #[serde(rename = "static", default)]
    pub is_static: bool,
    #[serde(default)]
    pub readonly: bool,
}

impl Modifiers {
    /// The modifiers as they're written before a member's name.
    pub fn prefix(self) -> &'static str {
        match (self.is_static, self.readonly) {
            (false, false) => "",
            (true, false) => "static ",
            (false, true) => "readonly ",
            (true, true) => "static readonly ",
        }
    }
}

/// A mapped type's `readonly` or `?` modifier.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MappedModifier {
    /// `readonly` / `?`, or the explicit `+readonly` / `+?`.
    Add,
    /// `-readonly` / `-?`.
    Remove,
}

/// Accepts the TS AST encoding: `true` or `"+"` adds the modifier, `"-"`
/// removes it, and `false`, `null`, or a missing field leave it unset.
fn deserialize_mapped_modifier<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<MappedModifier>, D::Error> {
    match Option::<Value>::deserialize(deserializer)? {
        None | Some(Value::Null) | Some(Value::Bool(false)) => Ok(None),
        Some(Value::Bool(true)) => Ok(Some(MappedModifier::Add)),
        Some(Value::String(s)) if s == "+" => Ok(Some(MappedModifier::Add)),
        Some(Value::String(s)) if s == "-" => Ok(Some(MappedModifier::Remove)),
        Some(other) => Err(serde::de::Error::custom(format!(
            "invalid mapped type modifier {other}, expected true, \"+\" or \"-\""
        ))),
    }
}

impl<'de> Deserialize<'de> for TypeNode {
    /// Route objects with an unmodelled or missing `type` tag to
    /// [`TypeNode::Unsupported`]. A malformed node of a known kind is still an
    /// error.
    ///
    /// ts-doc tags every node, but trees the legacy parcel-transformer-docs
    /// extractor wrote have tag-less ones: they export
    /// `@react-stately/datepicker`'s `SegmentType` as a bare
    /// `{"name": "SegmentType"}`.
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        TypeNode::from_value(value).map_err(serde::de::Error::custom)
    }
}

impl TypeNode {
    fn from_value(value: Value) -> Result<Self, serde_json::Error> {
        let unsupported = match &value {
            Value::Object(map) => match map.get("type") {
                None => Some(String::new()),
                Some(Value::String(kind)) if !KINDS.contains(&kind.as_str()) => Some(kind.clone()),
                _ => None,
            },
            _ => None,
        };
        if let Some(kind) = unsupported {
            return Ok(TypeNode::Unsupported { kind, raw: value });
        }
        // Inherent method generated by `remote = "Self"`, not the
        // `Deserialize` impl.
        TypeNode::deserialize(value)
    }

    /// The `access` of a member or declaration. ts-doc sets it to `private`
    /// for `@private` and `@deprecated`, and to `protected` for `@protected`.
    pub fn access(&self) -> Option<&str> {
        match self {
            TypeNode::Property { access, .. }
            | TypeNode::Method { access, .. }
            | TypeNode::Interface { access, .. }
            | TypeNode::Component { access, .. }
            | TypeNode::Function { access, .. }
            | TypeNode::Alias { access, .. }
            | TypeNode::Enum { access, .. } => access.as_deref(),
            _ => None,
        }
    }

    /// A property's modifiers, or a method's `static`.
    pub fn modifiers(&self) -> Modifiers {
        match self {
            TypeNode::Property { modifiers, .. } => *modifiers,
            TypeNode::Method { is_static, .. } => Modifiers {
                is_static: *is_static,
                readonly: false,
            },
            _ => Modifiers::default(),
        }
    }

    /// The signatures of an overloaded function export, in declaration
    /// order: an intersection of two or more functions or components with
    /// the same name, as tsdiff's graph encodes overloads (the
    /// `graph::rewrite` module). An intersection of function types, or
    /// `typeof f & typeof g`, isn't one.
    pub fn overloads(&self) -> Option<&[TypeNode]> {
        let signatures = signatures(self)?;
        let name = signature_name(&signatures[0])?;
        signatures
            .iter()
            .all(|signature| signature_name(signature) == Some(name))
            .then_some(signatures)
    }

    /// The signatures of an overloaded method, in declaration order: the
    /// intersection of two or more functions or components tsdiff's graph
    /// gives it.
    pub fn method_overloads(&self) -> Option<&[TypeNode]> {
        match self {
            TypeNode::Method { value, .. } => signatures(value),
            _ => None,
        }
    }
}

/// Whether `access` leaves a declaration or member out of the API: it's
/// private or protected, as ts-doc makes `@private` and `@deprecated` ones.
pub fn is_access_private(access: Option<&str>) -> bool {
    matches!(access, Some("private") | Some("protected"))
}

/// The members of an intersection of two or more functions or components.
fn signatures(node: &TypeNode) -> Option<&[TypeNode]> {
    match node {
        TypeNode::Intersection { types }
            if types.len() > 1
                && types.iter().all(|member| {
                    matches!(
                        member,
                        TypeNode::Function { .. } | TypeNode::Component { .. }
                    )
                }) =>
        {
            Some(types)
        }
        _ => None,
    }
}

fn signature_name(node: &TypeNode) -> Option<&str> {
    match node {
        TypeNode::Function { name, .. } | TypeNode::Component { name, .. } => name.as_deref(),
        _ => None,
    }
}

/// Parameters can come as either `[param, param, ...]` or `{ name: param, ... }`.
#[derive(Debug, Clone)]
pub enum ParameterMap {
    Map(IndexMap<String, TypeNode>),
    List(Vec<TypeNode>),
}

impl Default for ParameterMap {
    fn default() -> Self {
        Self::Map(IndexMap::new())
    }
}

impl ParameterMap {
    pub fn iter_ordered(&self) -> Vec<(&str, &TypeNode)> {
        match self {
            Self::Map(m) => m.iter().map(|(k, v)| (k.as_str(), v)).collect(),
            Self::List(l) => l
                .iter()
                .enumerate()
                .map(|(i, v)| {
                    // Try to extract the name from the parameter node
                    let name = match v {
                        TypeNode::Parameter { name: Some(n), .. } => n.as_str(),
                        _ => "",
                    };
                    let _ = i; // suppress unused warning
                    (name, v)
                })
                .collect(),
        }
    }
}

impl<'de> Deserialize<'de> for ParameterMap {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        use serde::de;

        struct Visitor;
        impl<'de> de::Visitor<'de> for Visitor {
            type Value = ParameterMap;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                write!(f, "an object or array of parameters")
            }
            fn visit_seq<A: de::SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                let mut list = Vec::new();
                while let Some(item) = seq.next_element()? {
                    list.push(item);
                }
                Ok(ParameterMap::List(list))
            }
            fn visit_map<A: de::MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut m = IndexMap::new();
                while let Some((k, v)) = map.next_entry()? {
                    m.insert(k, v);
                }
                Ok(ParameterMap::Map(m))
            }
        }

        d.deserialize_any(Visitor)
    }
}

impl ApiJson {
    pub fn load(path: &std::path::Path) -> anyhow::Result<Self> {
        use anyhow::Context;
        let data =
            std::fs::read_to_string(path).with_context(|| format!("reading {}", path.display()))?;
        let mut json: Self =
            serde_json::from_str(&data).with_context(|| format!("parsing {}", path.display()))?;
        // Applied to both sides of a comparison so the two stay symmetric.
        // It is a no-op for API JSON that already carries `component` nodes.
        crate::component_normalizer::normalize_components(&mut json);
        Ok(json)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_node(s: &str) -> TypeNode {
        serde_json::from_str(s).expect("failed to parse TypeNode")
    }

    /// A node with no `type` tag must degrade to `Unsupported` rather than
    /// failing the whole file. Trees the legacy extractor wrote have these (e.g.
    /// `@react-stately/datepicker`'s `SegmentType` is a bare `{"name": ...}`).
    #[test]
    fn test_missing_type_tag_is_unsupported() {
        let node = parse_node(r#"{"name":"SegmentType"}"#);
        assert!(
            matches!(&node, TypeNode::Unsupported { kind, raw } if kind.is_empty() && raw["name"] == "SegmentType"),
            "{node:?}"
        );
        assert!(matches!(parse_node("{}"), TypeNode::Unsupported { .. }));
    }

    /// A tag-less node nested inside a real file must not abort the parse of
    /// its siblings.
    #[test]
    fn test_missing_type_tag_does_not_abort_sibling_exports() {
        let api: ApiJson = serde_json::from_str(
            r#"{"exports":{
                 "SegmentType":{"name":"SegmentType"},
                 "Good":{"type":"interface","name":"Good","properties":{}}
               }}"#,
        )
        .expect("tag-less export should not fail the file");
        assert_eq!(api.exports.len(), 2);
        assert!(matches!(
            api.exports["SegmentType"],
            TypeNode::Unsupported { .. }
        ));
        assert!(matches!(api.exports["Good"], TypeNode::Interface { .. }));
    }

    /// Computed member keys (`[Symbol.iterator]()`) reach us as method nodes
    /// with no `name`; they must not fail the file.
    #[test]
    fn test_method_without_name_parses() {
        let node = parse_node(r#"{"type":"method","value":{"type":"function"},"static":false}"#);
        assert!(matches!(node, TypeNode::Method { ref name, .. } if name.is_empty()));
    }

    // ── Primitives ─────────────────────────────────────────────────────────

    #[test]
    fn test_primitive_unit_variants() {
        assert!(matches!(parse_node(r#"{"type":"any"}"#), TypeNode::Any));
        assert!(matches!(parse_node(r#"{"type":"null"}"#), TypeNode::Null));
        assert!(matches!(
            parse_node(r#"{"type":"undefined"}"#),
            TypeNode::Undefined
        ));
        assert!(matches!(parse_node(r#"{"type":"void"}"#), TypeNode::Void));
        assert!(matches!(
            parse_node(r#"{"type":"unknown"}"#),
            TypeNode::Unknown
        ));
        assert!(matches!(parse_node(r#"{"type":"never"}"#), TypeNode::Never));
        assert!(matches!(parse_node(r#"{"type":"this"}"#), TypeNode::This));
        assert!(matches!(
            parse_node(r#"{"type":"symbol"}"#),
            TypeNode::Symbol
        ));
    }

    #[test]
    fn test_boolean_variants() {
        assert!(matches!(
            parse_node(r#"{"type":"boolean"}"#),
            TypeNode::Boolean { value: None }
        ));
        assert!(matches!(
            parse_node(r#"{"type":"boolean","value":true}"#),
            TypeNode::Boolean { value: Some(true) }
        ));
        assert!(matches!(
            parse_node(r#"{"type":"boolean","value":false}"#),
            TypeNode::Boolean { value: Some(false) }
        ));
    }

    #[test]
    fn test_string_variants() {
        assert!(matches!(
            parse_node(r#"{"type":"string"}"#),
            TypeNode::String { value: None }
        ));
        let node = parse_node(r#"{"type":"string","value":"hello"}"#);
        assert!(matches!(node, TypeNode::String { value: Some(ref v) } if v == "hello"));
    }

    #[test]
    fn test_number_variants() {
        assert!(matches!(
            parse_node(r#"{"type":"number"}"#),
            TypeNode::Number { value: None }
        ));
        let node = parse_node(r#"{"type":"number","value":42}"#);
        assert!(matches!(node, TypeNode::Number { value: Some(_) }));
    }

    // ── Composite types ────────────────────────────────────────────────────

    #[test]
    fn test_union() {
        let node = parse_node(r#"{"type":"union","elements":[{"type":"string"},{"type":"null"}]}"#);
        assert!(matches!(node, TypeNode::Union { elements } if elements.len() == 2));
    }

    #[test]
    fn test_intersection() {
        let node =
            parse_node(r#"{"type":"intersection","types":[{"type":"any"},{"type":"never"}]}"#);
        assert!(matches!(node, TypeNode::Intersection { types } if types.len() == 2));
    }

    #[test]
    fn test_array() {
        let node = parse_node(r#"{"type":"array","elementType":{"type":"string"}}"#);
        assert!(
            matches!(node, TypeNode::Array { element_type } if matches!(*element_type, TypeNode::String { .. }))
        );
    }

    #[test]
    fn test_tuple() {
        let node =
            parse_node(r#"{"type":"tuple","elements":[{"type":"string"},{"type":"number"}]}"#);
        assert!(matches!(node, TypeNode::Tuple { elements } if elements.len() == 2));
    }

    #[test]
    fn test_object_with_properties() {
        let json = r#"{"type":"object","properties":{"x":{"type":"property","name":"x","value":{"type":"number"}}}}"#;
        let node = parse_node(json);
        assert!(matches!(
            node,
            TypeNode::Object {
                properties: Some(_),
                exact: false
            }
        ));
    }

    #[test]
    fn test_object_no_properties() {
        let node = parse_node(r#"{"type":"object"}"#);
        assert!(matches!(
            node,
            TypeNode::Object {
                properties: None,
                ..
            }
        ));
    }

    // ── Generic / type-level ───────────────────────────────────────────────

    #[test]
    fn test_application() {
        let json = r#"{"type":"application","base":{"type":"identifier","name":"Promise"},"typeParameters":[{"type":"string"}]}"#;
        let node = parse_node(json);
        assert!(matches!(node, TypeNode::Application { .. }));
    }

    #[test]
    fn test_type_parameter() {
        let json = r#"{"type":"typeParameter","name":"T","constraint":{"type":"string"}}"#;
        let node = parse_node(json);
        assert!(
            matches!(node, TypeNode::TypeParameter { name, constraint: Some(_), .. } if name == "T")
        );
    }

    #[test]
    fn test_conditional() {
        let json = r#"{
            "type": "conditional",
            "checkType": {"type":"any"},
            "extendsType": {"type":"string"},
            "trueType": {"type":"string"},
            "falseType": {"type":"never"}
        }"#;
        assert!(matches!(parse_node(json), TypeNode::Conditional { .. }));
    }

    #[test]
    fn test_indexed_access() {
        let json = r#"{"type":"indexedAccess","objectType":{"type":"identifier","name":"T"},"indexType":{"type":"string","value":"key"}}"#;
        assert!(matches!(parse_node(json), TypeNode::IndexedAccess { .. }));
    }

    #[test]
    fn test_type_operator() {
        let json = r#"{"type":"typeOperator","operator":"keyof","value":{"type":"identifier","name":"Props"}}"#;
        assert!(
            matches!(parse_node(json), TypeNode::TypeOperator { operator, .. } if operator == "keyof")
        );
    }

    fn mapped_modifiers(fields: &str) -> (Option<MappedModifier>, Option<MappedModifier>) {
        let json = format!(
            r#"{{"type":"mapped","typeParameter":{{"type":"typeParameter","name":"K"}},"typeAnnotation":{{"type":"string"}}{fields}}}"#
        );
        match parse_node(&json) {
            TypeNode::Mapped {
                readonly, optional, ..
            } => (readonly, optional),
            other => panic!("expected Mapped, got {other:?}"),
        }
    }

    #[test]
    fn test_mapped_modifiers() {
        use MappedModifier::{Add, Remove};
        assert_eq!(mapped_modifiers(""), (None, None));
        assert_eq!(mapped_modifiers(r#","readonly":null"#), (None, None));
        assert_eq!(mapped_modifiers(r#","readonly":false"#), (None, None));
        assert_eq!(mapped_modifiers(r#","readonly":true"#), (Some(Add), None));
        assert_eq!(mapped_modifiers(r#","readonly":"+""#), (Some(Add), None));
        assert_eq!(mapped_modifiers(r#","readonly":"-""#), (Some(Remove), None));
        assert_eq!(mapped_modifiers(r#","optional":true"#), (None, Some(Add)));
        assert_eq!(mapped_modifiers(r#","optional":"+""#), (None, Some(Add)));
        assert_eq!(mapped_modifiers(r#","optional":"-""#), (None, Some(Remove)));
    }

    #[test]
    fn test_mapped_modifier_rejects_other_values() {
        for bad in [r#""readonly""#, "1", "{}"] {
            let json = format!(
                r#"{{"type":"mapped","typeParameter":{{"type":"typeParameter","name":"K"}},"typeAnnotation":{{"type":"string"}},"readonly":{bad}}}"#
            );
            let err = serde_json::from_str::<TypeNode>(&json).unwrap_err();
            assert!(err.to_string().contains("mapped type modifier"), "{err}");
        }
    }

    #[test]
    fn test_template() {
        let json = r#"{"type":"template","elements":[{"type":"string","value":"prefix-"}]}"#;
        assert!(matches!(parse_node(json), TypeNode::Template { elements } if elements.len() == 1));
    }

    // ── Named references ───────────────────────────────────────────────────

    #[test]
    fn test_identifier() {
        let node = parse_node(r#"{"type":"identifier","name":"ReactNode"}"#);
        assert!(matches!(node, TypeNode::Identifier { name } if name == "ReactNode"));
    }

    #[test]
    fn test_link_with_id() {
        let node = parse_node(r#"{"type":"link","id":"@pkg:SomeType"}"#);
        assert!(matches!(node, TypeNode::Link { id: Some(ref s) } if s == "@pkg:SomeType"));
    }

    #[test]
    fn test_link_no_id() {
        let node = parse_node(r#"{"type":"link"}"#);
        assert!(matches!(node, TypeNode::Link { id: None }));
    }

    #[test]
    fn parses_reference_node() {
        let node = parse_node(
            r#"{"type":"reference","local":"Foo","imported":"Foo","specifier":"@scope/pkg"}"#,
        );
        match node {
            TypeNode::Reference {
                local,
                imported,
                specifier,
            } => {
                assert_eq!(local.as_deref(), Some("Foo"));
                assert_eq!(imported.as_deref(), Some("Foo"));
                assert_eq!(specifier.as_deref(), Some("@scope/pkg"));
            }
            other => panic!("expected Reference, got {other:?}"),
        }
    }

    #[test]
    fn unrecognized_kind_is_unsupported() {
        match parse_node(r#"{"type":"someFutureNode","foo":123}"#) {
            TypeNode::Unsupported { kind, raw } => {
                assert_eq!(kind, "someFutureNode");
                assert_eq!(raw["foo"], 123);
            }
            other => panic!("expected Unsupported, got {other:?}"),
        }
    }

    /// The legacy extractor's `keyof` and `infer` kinds aren't emitted by
    /// ts-doc (`keyof` is a `typeOperator`; `infer` becomes `any`).
    #[test]
    fn legacy_keyof_and_infer_kinds_are_unsupported() {
        let keyof = parse_node(r#"{"type":"keyof","keyof":{"type":"any"}}"#);
        assert!(matches!(keyof, TypeNode::Unsupported { ref kind, .. } if kind == "keyof"));
        let infer = parse_node(r#"{"type":"infer","value":"R"}"#);
        assert!(matches!(infer, TypeNode::Unsupported { ref kind, .. } if kind == "infer"));
    }

    #[test]
    fn unsupported_child_keeps_its_parent() {
        let node = parse_node(r#"{"type":"array","elementType":{"type":"someFutureNode"}}"#);
        assert!(
            matches!(&node, TypeNode::Array { element_type } if matches!(**element_type, TypeNode::Unsupported { .. })),
            "{node:?}"
        );
    }

    #[test]
    fn malformed_known_kind_is_an_error() {
        let err = serde_json::from_str::<TypeNode>(r#"{"type":"array"}"#).unwrap_err();
        assert!(err.to_string().contains("elementType"), "{err}");
    }

    /// A tag the derive accepts but `KINDS` lacks would silently become
    /// `Unsupported`; a tag `KINDS` lists but the derive lacks would error.
    #[test]
    fn kinds_match_the_derived_variants() {
        // Inherent method generated by `remote = "Self"`: it lists every tag
        // it accepts in its unknown-variant error.
        let err = TypeNode::deserialize(serde_json::json!({ "type": "-" }))
            .unwrap_err()
            .to_string();
        let accepted = err
            .split("expected one of ")
            .nth(1)
            .unwrap_or_else(|| panic!("unexpected error: {err}"));
        let mut derived: Vec<&str> = accepted.split(", ").map(|s| s.trim_matches('`')).collect();
        let mut kinds = KINDS.to_vec();
        derived.sort_unstable();
        kinds.sort_unstable();
        assert_eq!(derived, kinds);
    }

    // ── Declarations ──────────────────────────────────────────────────────

    #[test]
    fn test_interface() {
        let json = r#"{
            "type": "interface",
            "name": "ButtonProps",
            "properties": {
                "isDisabled": {
                    "type": "property",
                    "name": "isDisabled",
                    "value": {"type": "boolean"},
                    "optional": true
                }
            },
            "typeParameters": [],
            "extends": []
        }"#;
        let node = parse_node(json);
        assert!(
            matches!(node, TypeNode::Interface { name: Some(ref n), .. } if n == "ButtonProps")
        );
        if let TypeNode::Interface { properties, .. } = node {
            assert!(properties.contains_key("isDisabled"));
        }
    }

    #[test]
    fn test_component() {
        let json =
            r#"{"type":"component","name":"Button","props":{"type":"interface","properties":{}}}"#;
        let node = parse_node(json);
        assert!(matches!(node, TypeNode::Component { name: Some(ref n), .. } if n == "Button"));
    }

    #[test]
    fn test_function_with_map_parameters() {
        let json = r#"{
            "type": "function",
            "name": "myFn",
            "parameters": {
                "x": {"type":"parameter","name":"x","value":{"type":"string"}}
            },
            "return": {"type":"void"}
        }"#;
        let node = parse_node(json);
        if let TypeNode::Function { parameters, .. } = node {
            assert!(matches!(parameters, ParameterMap::Map(_)));
            assert_eq!(parameters.iter_ordered().len(), 1);
        } else {
            panic!("expected Function variant");
        }
    }

    #[test]
    fn test_function_with_list_parameters() {
        let json = r#"{
            "type": "function",
            "parameters": [
                {"type":"parameter","name":"a","value":{"type":"number"}},
                {"type":"parameter","name":"b","value":{"type":"string"}}
            ]
        }"#;
        let node = parse_node(json);
        if let TypeNode::Function { parameters, .. } = node {
            assert!(matches!(parameters, ParameterMap::List(_)));
            assert_eq!(parameters.iter_ordered().len(), 2);
        } else {
            panic!("expected Function variant");
        }
    }

    #[test]
    fn test_alias() {
        let json =
            r#"{"type":"alias","name":"MyAlias","value":{"type":"string"},"typeParameters":[]}"#;
        let node = parse_node(json);
        assert!(matches!(node, TypeNode::Alias { name: Some(ref n), .. } if n == "MyAlias"));
    }

    #[test]
    fn test_property() {
        let json = r#"{"type":"property","name":"foo","value":{"type":"string"},"optional":true}"#;
        let node = parse_node(json);
        assert!(
            matches!(node, TypeNode::Property { ref name, optional: true, .. } if name == "foo")
        );
    }

    #[test]
    fn test_method() {
        let json = r#"{"type":"method","name":"onClick","value":{"type":"function","parameters":[]},"optional":false}"#;
        let node = parse_node(json);
        assert!(
            matches!(node, TypeNode::Method { ref name, optional: false, .. } if name == "onClick")
        );
    }

    #[test]
    fn test_parameter() {
        let json = r#"{"type":"parameter","name":"value","value":{"type":"string"},"optional":false,"rest":false}"#;
        let node = parse_node(json);
        assert!(
            matches!(node, TypeNode::Parameter { name: Some(ref n), optional: false, rest: false, .. } if n == "value")
        );
    }

    // ── ParameterMap ──────────────────────────────────────────────────────

    #[test]
    fn test_parameter_map_iter_ordered_list_uses_param_name() {
        let json = r#"{"type":"function","parameters":[{"type":"parameter","name":"arg1","value":{"type":"string"}}]}"#;
        if let TypeNode::Function { parameters, .. } = parse_node(json) {
            let ordered = parameters.iter_ordered();
            assert_eq!(ordered[0].0, "arg1");
        }
    }

    #[test]
    fn test_parameter_map_iter_ordered_map_uses_key() {
        let json = r#"{"type":"function","parameters":{"myParam":{"type":"parameter","value":{"type":"number"}}}}"#;
        if let TypeNode::Function { parameters, .. } = parse_node(json) {
            let ordered = parameters.iter_ordered();
            assert_eq!(ordered[0].0, "myParam");
        }
    }

    // ── ApiJson ────────────────────────────────────────────────────────────

    #[test]
    fn test_api_json_defaults() {
        let json: ApiJson = serde_json::from_str(r#"{}"#).unwrap();
        assert!(json.exports.is_empty());
        assert!(json.links.is_empty());
    }

    #[test]
    fn test_api_json_load_from_file() {
        use std::io::Write;
        let mut f = tempfile::NamedTempFile::new().unwrap();
        let content = r#"{"exports":{"Foo":{"type":"any"}},"links":{"Bar":{"type":"string"}}}"#;
        f.write_all(content.as_bytes()).unwrap();
        let loaded = ApiJson::load(f.path()).unwrap();
        assert!(loaded.exports.contains_key("Foo"));
        assert!(loaded.links.contains_key("Bar"));
    }

    #[test]
    fn test_api_json_load_nonexistent_returns_error() {
        let result = ApiJson::load(std::path::Path::new("/nonexistent/path/api.json"));
        assert!(result.is_err());
    }
}
