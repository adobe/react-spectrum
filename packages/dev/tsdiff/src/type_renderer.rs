//! Renders [`TypeNode`] values into human-readable type strings that look like TypeScript.
//!
//! This is the single source of truth, replacing the triplicated `processType` functions
//! in the original JS codebase.

use std::collections::{HashMap, HashSet};
use std::fmt::Write as _;

use crate::api_json::{MappedModifier, TypeNode};

/// Tracks state while rendering types: dependency links and indentation depth.
#[derive(Default)]
pub struct RenderContext {
    /// The fully-qualified name of the export currently being processed
    /// (e.g. `/@react-aria/button:ButtonProps`).
    pub current_export: String,
    /// Maps `exportName → [dependency names]`.
    pub dependencies: HashMap<String, Vec<String>>,
    /// Current indentation depth for nested objects.
    pub(crate) depth: usize,
}

impl RenderContext {
    pub fn new() -> Self {
        Self::default()
    }

    /// Record that `current_export` depends on `dep_name`.
    fn add_dependency(&mut self, dep_name: &str) {
        if self.current_export.is_empty() {
            return;
        }
        let deps = self
            .dependencies
            .entry(self.current_export.clone())
            .or_default();
        if !deps.contains(&dep_name.to_string()) {
            deps.push(dep_name.to_string());
        }
    }
}

/// Render a [`TypeNode`] to a display string.
pub fn render_type(node: &TypeNode, ctx: &mut RenderContext) -> String {
    match node {
        // ── Primitives ──────────────────────────────────────────────
        TypeNode::Any => "any".into(),
        TypeNode::Null => "null".into(),
        TypeNode::Undefined => "undefined".into(),
        TypeNode::Void => "void".into(),
        TypeNode::Unknown => "unknown".into(),
        TypeNode::Never => "never".into(),
        TypeNode::This => "this".into(),
        TypeNode::Symbol => "symbol".into(),

        TypeNode::Boolean { value: None } => "boolean".into(),
        TypeNode::Boolean { value: Some(v) } => v.to_string(),
        TypeNode::Number { value: None } => "number".into(),
        TypeNode::Number { value: Some(v) } => v.to_string(),
        TypeNode::String { value: None } => "string".into(),
        TypeNode::String { value: Some(v) } => quote_string(v),

        // ── Composite ───────────────────────────────────────────────
        // Member order doesn't change a union, so sort it to keep reorders out
        // of the diff. `null` and `undefined` go last, where people write them.
        TypeNode::Union { elements } => {
            let mut members = Vec::new();
            flatten_union(elements, &mut members);
            if members.is_empty() {
                return "never".into();
            }
            let mut rendered: Vec<(bool, String)> = members
                .into_iter()
                .map(|m| {
                    let nullish = matches!(m, TypeNode::Null | TypeNode::Undefined);
                    (nullish, render_operand(m, Precedence::Intersection, ctx))
                })
                .collect();
            rendered.sort();
            rendered
                .into_iter()
                .map(|(_, text)| text)
                .collect::<Vec<_>>()
                .join(" | ")
        }

        TypeNode::Intersection { types } => {
            let mut members = Vec::new();
            flatten_intersection(types, &mut members);
            if members.is_empty() {
                return "unknown".into();
            }
            members
                .into_iter()
                .map(|m| render_operand(m, Precedence::TypeOperator, ctx))
                .collect::<Vec<_>>()
                .join(" & ")
        }

        TypeNode::Array { element_type } => {
            format!("Array<{}>", render_type(element_type, ctx))
        }

        TypeNode::Tuple { elements } => {
            let inner = elements
                .iter()
                .map(|e| render_type(e, ctx))
                .collect::<Vec<_>>()
                .join(", ");
            format!("[{inner}]")
        }

        TypeNode::Object {
            properties: Some(props),
            exact,
        } => {
            let open = if *exact { "{\\" } else { "{" };
            if props.is_empty() {
                return "{}".into();
            }
            let mut lines = Vec::new();
            ctx.depth += 2;
            // Sort by key so inline object literals render deterministically —
            // the TS compiler can emit property order that depends on entry-file
            // order, which would otherwise produce spurious diff churn.
            let mut sorted: Vec<_> = props.iter().collect();
            sorted.sort_by(|(a, _), (b, _)| a.cmp(b));
            for (_, prop) in sorted {
                let indent = " ".repeat(ctx.depth);
                let line = render_property(prop, ctx);
                lines.push(format!("{indent}{line}"));
            }
            ctx.depth -= 2;
            let close_indent = " ".repeat(ctx.depth);
            let close = if *exact {
                format!("{close_indent}\\}}")
            } else {
                format!("{close_indent}}}")
            };
            format!("{open}\n{}\n{close}", lines.join("\n"))
        }
        TypeNode::Object {
            properties: None, ..
        } => "{}".into(),

        // ── Generics / type-level ───────────────────────────────────
        TypeNode::Application {
            base,
            type_parameters,
        } => {
            let base_name = match base.as_ref() {
                TypeNode::Identifier { name } => name.clone(),
                other => render_type(other, ctx),
            };
            let args = type_parameters
                .iter()
                .map(|t| render_type(t, ctx))
                .collect::<Vec<_>>()
                .join(", ");
            format!("{base_name}<{args}>")
        }

        TypeNode::TypeParameter {
            name,
            constraint,
            default,
        } => {
            let mut out = name.clone();
            if let Some(c) = constraint {
                out.push_str(&format!(" extends {}", render_type(c, ctx)));
            }
            if let Some(d) = default {
                out.push_str(&format!(" = {}", render_type(d, ctx)));
            }
            out
        }

        TypeNode::Conditional {
            check_type,
            extends_type,
            true_type,
            false_type,
        } => {
            let sep = match false_type.as_ref() {
                TypeNode::Conditional { .. } => " :\n",
                _ => " : ",
            };
            let check = render_operand(check_type, Precedence::Union, ctx);
            // Only a nested conditional is ambiguous after `extends`.
            let extends = match extends_type.as_ref() {
                TypeNode::Conditional { .. } => format!("({})", render_type(extends_type, ctx)),
                other => render_type(other, ctx),
            };
            format!(
                "{check} extends {extends} ? {}{}{}",
                render_type(true_type, ctx),
                sep,
                render_type(false_type, ctx),
            )
        }

        TypeNode::IndexedAccess {
            object_type,
            index_type,
        } => {
            format!(
                "{}[{}]",
                render_operand(object_type, Precedence::Primary, ctx),
                render_type(index_type, ctx),
            )
        }

        TypeNode::TypeOperator { operator, value } => {
            format!(
                "{operator} {}",
                render_operand(value, Precedence::TypeOperator, ctx)
            )
        }

        TypeNode::Mapped {
            type_parameter,
            type_annotation,
            readonly,
            optional,
        } => {
            let readonly = match readonly {
                Some(MappedModifier::Add) => "readonly ",
                Some(MappedModifier::Remove) => "-readonly ",
                None => "",
            };
            let optional = match optional {
                Some(MappedModifier::Add) => "?",
                Some(MappedModifier::Remove) => "-?",
                None => "",
            };
            // The key is a type parameter whose constraint is the `in` clause.
            let key = match type_parameter.as_ref() {
                TypeNode::TypeParameter {
                    name,
                    constraint: Some(constraint),
                    ..
                } => format!("{name} in {}", render_type(constraint, ctx)),
                other => render_type(other, ctx),
            };
            format!(
                "{{ {readonly}[{key}]{optional}: {} }}",
                render_type(type_annotation, ctx)
            )
        }

        TypeNode::Template { elements } => {
            let parts: Vec<String> = elements
                .iter()
                .map(|e| match e {
                    TypeNode::String { value: Some(v) } => v.clone(),
                    other => format!("${{{}}}", render_type(other, ctx)),
                })
                .collect();
            format!("`{}`", parts.join(""))
        }

        // ── Named references ────────────────────────────────────────
        TypeNode::Identifier { name } => name.clone(),

        TypeNode::Link { id } => {
            if let Some(id) = id {
                let name = id
                    .rfind(':')
                    .map(|i| &id[i + 1..])
                    .unwrap_or(id)
                    .to_string();
                ctx.add_dependency(&name);
                name
            } else {
                "unknown".into()
            }
        }

        TypeNode::Reference {
            local,
            imported,
            specifier,
        } => local
            .clone()
            .or_else(|| imported.clone())
            .or_else(|| specifier.clone())
            .unwrap_or_else(|| "unknown".into()),

        // ── Declarations (appear when flattening) ───────────────────
        TypeNode::Function {
            parameters,
            return_type,
            type_parameters,
            ..
        } => {
            let type_params = if type_parameters.is_empty() {
                String::new()
            } else {
                let rendered: Vec<String> = type_parameters
                    .iter()
                    .map(|t| render_type(t, ctx))
                    .collect();
                format!("<{}>", rendered.join(", "))
            };
            let params = parameters
                .iter_ordered()
                .into_iter()
                .map(|(key, p)| render_param(key, p, ctx))
                .collect::<Vec<_>>()
                .join(", ");
            let ret = return_type
                .as_ref()
                .map(|r| render_type(r, ctx))
                .unwrap_or_else(|| "void".into());
            format!("{type_params}({params}) => {ret}")
        }

        TypeNode::Parameter { .. } => render_param("", node, ctx),

        TypeNode::Property { .. } | TypeNode::Method { .. } => {
            // Properties/methods are rendered via render_property
            render_property(node, ctx)
        }

        TypeNode::Interface { .. } | TypeNode::Component { .. } | TypeNode::Alias { .. } => {
            // These are handled at the interface_builder level
            "UNTYPED".into()
        }

        TypeNode::Unsupported { kind, .. } if kind.is_empty() => {
            "/* unsupported: no type tag */".into()
        }
        TypeNode::Unsupported { kind, .. } => format!("/* unsupported: {kind} */"),
    }
}

/// How tightly a type binds, loosest first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Precedence {
    /// Function and conditional types.
    Function,
    Union,
    Intersection,
    /// `keyof T`, `readonly T`, `unique symbol`.
    TypeOperator,
    /// Everything else, including `T[K]` and `Array<T>`.
    Primary,
}

fn precedence(node: &TypeNode) -> Precedence {
    match node {
        TypeNode::Function { .. } | TypeNode::Conditional { .. } => Precedence::Function,
        TypeNode::Union { elements } if elements.len() == 1 => precedence(&elements[0]),
        TypeNode::Union { elements } if elements.len() > 1 => Precedence::Union,
        TypeNode::Intersection { types } if types.len() == 1 => precedence(&types[0]),
        TypeNode::Intersection { types } if types.len() > 1 => Precedence::Intersection,
        TypeNode::TypeOperator { .. } => Precedence::TypeOperator,
        _ => Precedence::Primary,
    }
}

/// Render `node` as an operand that must bind at least as tightly as `min`,
/// parenthesizing it if it doesn't.
fn render_operand(node: &TypeNode, min: Precedence, ctx: &mut RenderContext) -> String {
    let rendered = render_type(node, ctx);
    if precedence(node) < min {
        format!("({rendered})")
    } else {
        rendered
    }
}

/// `A | (B | C)` is `A | B | C`, so nested unions are compared flat.
fn flatten_union<'a>(elements: &'a [TypeNode], out: &mut Vec<&'a TypeNode>) {
    for element in elements {
        match element {
            TypeNode::Union { elements } => flatten_union(elements, out),
            other => out.push(other),
        }
    }
}

fn flatten_intersection<'a>(types: &'a [TypeNode], out: &mut Vec<&'a TypeNode>) {
    for member in types {
        match member {
            TypeNode::Intersection { types } => flatten_intersection(types, out),
            other => out.push(other),
        }
    }
}

/// Quote a string literal type with the escapes a TypeScript reader expects,
/// so its text can't be mistaken for other syntax.
fn quote_string(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('\'');
    for c in value.chars() {
        match c {
            '\'' => out.push_str("\\'"),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() || c == '\u{2028}' || c == '\u{2029}' => {
                let _ = write!(out, "\\u{:04X}", u32::from(c));
            }
            c => out.push(c),
        }
    }
    out.push('\'');
    out
}

/// Render a function parameter as `name?: Type` or `...name: Type`. `key` is
/// the parameter's key in the legacy map form, used when the node is unnamed.
fn render_param(key: &str, node: &TypeNode, ctx: &mut RenderContext) -> String {
    let (name, value, optional, rest) = match node {
        TypeNode::Parameter {
            name,
            value,
            optional,
            rest,
        } => (
            name.as_deref().unwrap_or(key),
            value.as_ref(),
            *optional,
            *rest,
        ),
        other => (key, other, false, false),
    };
    let ty = render_type(value, ctx);
    if name.is_empty() {
        return ty;
    }
    let rest = if rest { "..." } else { "" };
    let optional = if optional { "?" } else { "" };
    format!("{rest}{name}{optional}: {ty}")
}

/// Render a property/method node as a single line: `name?: Type = default`
fn render_property(node: &TypeNode, ctx: &mut RenderContext) -> String {
    match node {
        TypeNode::Property {
            name,
            index_type,
            value,
            optional,
            default,
            ..
        } => {
            let name_part = if let Some(idx) = index_type {
                format!("[{}: {}]", name, render_type(idx, ctx))
            } else {
                name.clone()
            };
            let opt = if *optional { "?" } else { "" };
            let val = render_type(value, ctx);
            let def = format_default(default);
            format!("{name_part}{opt}: {val}{def}")
        }
        TypeNode::Method {
            name,
            value,
            optional,
            default,
            ..
        } => {
            let opt = if *optional { "?" } else { "" };
            let val = render_type(value, ctx);
            let def = format_default(default);
            format!("{name}{opt}: {val}{def}")
        }
        _ => render_type(node, ctx),
    }
}

fn format_default(default: &Option<serde_json::Value>) -> String {
    match default {
        Some(serde_json::Value::Null) => String::new(),
        Some(v) => {
            let s = match v {
                serde_json::Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            format!(" = {s}")
        }
        None => String::new(),
    }
}

/// Follow a chain of dependency names to find which changed dependencies
/// caused this export to change.
pub fn follow_dependencies(
    name: &str,
    deps: &HashMap<String, Vec<String>>,
    all_changed: &HashSet<String>,
) -> Vec<String> {
    let mut visited = HashSet::new();
    let mut result = Vec::new();
    fn visit(
        name: &str,
        deps: &HashMap<String, Vec<String>>,
        all_changed: &HashSet<String>,
        visited: &mut HashSet<String>,
        result: &mut Vec<String>,
    ) {
        if !visited.insert(name.to_string()) {
            return;
        }
        if let Some(dep_names) = deps.get(name) {
            for dep in dep_names {
                if all_changed.contains(dep) {
                    result.push(dep.clone());
                }
                visit(dep, deps, all_changed, visited, result);
            }
        }
    }
    visit(name, deps, all_changed, &mut visited, &mut result);
    result
}

/// Invert the dependency graph: from `A depends on [B, C]` to `B is depended on by [A]`.
pub fn invert_dependencies(deps: &HashMap<String, Vec<String>>) -> HashMap<String, Vec<String>> {
    let mut inverted: HashMap<String, Vec<String>> = HashMap::new();
    for (key, values) in deps {
        for val in values {
            inverted.entry(val.clone()).or_default().push(key.clone());
        }
    }
    inverted
}

/// Follow inverted dependencies to find all exports affected by a change.
pub fn follow_inverted_dependencies(
    name: &str,
    inv_deps: &HashMap<String, Vec<String>>,
) -> Vec<String> {
    let mut visited = HashSet::new();
    let mut result = Vec::new();
    fn visit(
        name: &str,
        inv_deps: &HashMap<String, Vec<String>>,
        visited: &mut HashSet<String>,
        result: &mut Vec<String>,
    ) {
        if !visited.insert(name.to_string()) {
            return;
        }
        if let Some(affected) = inv_deps.get(name) {
            for dep in affected {
                result.push(dep.clone());
                visit(dep, inv_deps, visited, result);
            }
        }
    }
    visit(name, inv_deps, &mut visited, &mut result);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api_json::{ParameterMap, TypeNode};
    use indexmap::IndexMap;

    fn ctx() -> RenderContext {
        RenderContext::new()
    }

    fn render(node: &TypeNode) -> String {
        render_type(node, &mut ctx())
    }

    fn render_json(json: &str) -> String {
        render(&serde_json::from_str(json).unwrap())
    }

    fn id(name: &str) -> String {
        format!(r#"{{"type":"identifier","name":"{name}"}}"#)
    }

    fn union(members: &[&str]) -> String {
        format!(r#"{{"type":"union","elements":[{}]}}"#, members.join(","))
    }

    fn intersection(members: &[&str]) -> String {
        format!(
            r#"{{"type":"intersection","types":[{}]}}"#,
            members.join(",")
        )
    }

    fn function(params: &str, ret: &str) -> String {
        format!(r#"{{"type":"function","parameters":[{params}],"return":{ret}}}"#)
    }

    // ── Primitives ─────────────────────────────────────────────────────────

    #[test]
    fn test_primitive_unit_variants() {
        assert_eq!(render(&TypeNode::Any), "any");
        assert_eq!(render(&TypeNode::Null), "null");
        assert_eq!(render(&TypeNode::Undefined), "undefined");
        assert_eq!(render(&TypeNode::Void), "void");
        assert_eq!(render(&TypeNode::Unknown), "unknown");
        assert_eq!(render(&TypeNode::Never), "never");
        assert_eq!(render(&TypeNode::This), "this");
        assert_eq!(render(&TypeNode::Symbol), "symbol");
    }

    #[test]
    fn test_boolean_literals_render_their_value() {
        assert_eq!(render(&TypeNode::Boolean { value: None }), "boolean");
        assert_eq!(render(&TypeNode::Boolean { value: Some(true) }), "true");
        assert_eq!(render(&TypeNode::Boolean { value: Some(false) }), "false");
    }

    #[test]
    fn test_string_with_and_without_value() {
        assert_eq!(render(&TypeNode::String { value: None }), "string");
        assert_eq!(
            render(&TypeNode::String {
                value: Some("hello".into())
            }),
            "'hello'"
        );
    }

    #[test]
    fn test_string_literal_is_escaped() {
        let quoted = |v: &str| {
            render(&TypeNode::String {
                value: Some(v.into()),
            })
        };
        assert_eq!(quoted("a' | 'b"), r"'a\' | \'b'");
        assert_eq!(quoted(r"C:\dir"), r"'C:\\dir'");
        assert_eq!(quoted("a\nb\tc\r"), r"'a\nb\tc\r'");
        assert_eq!(quoted("\0\u{1b}\u{2028}"), r"'\u0000\u001B\u2028'");
        assert_eq!(quoted("é \"x\" `y`"), "'é \"x\" `y`'");
    }

    #[test]
    fn test_number_with_and_without_value() {
        assert_eq!(render(&TypeNode::Number { value: None }), "number");
        assert_eq!(
            render(&TypeNode::Number {
                value: Some(serde_json::Number::from(42))
            }),
            "42"
        );
    }

    // ── Composite ──────────────────────────────────────────────────────────

    #[test]
    fn test_union() {
        let node = TypeNode::Union {
            elements: vec![
                TypeNode::String { value: None },
                TypeNode::Null,
                TypeNode::Undefined,
            ],
        };
        assert_eq!(render(&node), "string | null | undefined");
    }

    #[test]
    fn test_union_is_sorted_with_nullish_last() {
        let a = union(&[
            r#"{"type":"undefined"}"#,
            &id("B"),
            r#"{"type":"null"}"#,
            &id("A"),
        ]);
        assert_eq!(render_json(&a), "A | B | null | undefined");
    }

    #[test]
    fn test_nested_union_is_flattened() {
        let nested = union(&[&id("C"), &union(&[&id("B"), &id("A")])]);
        assert_eq!(render_json(&nested), "A | B | C");
    }

    #[test]
    fn test_empty_union_and_intersection() {
        assert_eq!(render_json(&union(&[])), "never");
        assert_eq!(render_json(&intersection(&[])), "unknown");
    }

    #[test]
    fn test_intersection() {
        let node = TypeNode::Intersection {
            types: vec![
                TypeNode::Identifier { name: "A".into() },
                TypeNode::Identifier { name: "B".into() },
            ],
        };
        assert_eq!(render(&node), "A & B");
    }

    // ── Precedence ─────────────────────────────────────────────────────────

    #[test]
    fn test_union_operand_of_type_operator_is_parenthesized() {
        let keyof =
            |v: &str| format!(r#"{{"type":"typeOperator","operator":"keyof","value":{v}}}"#);
        assert_eq!(
            render_json(&keyof(&union(&[&id("A"), &id("B")]))),
            "keyof (A | B)"
        );
        assert_eq!(
            render_json(&union(&[&keyof(&id("A")), &id("B")])),
            "B | keyof A"
        );
        assert_eq!(render_json(&keyof(&keyof(&id("A")))), "keyof keyof A");
    }

    #[test]
    fn test_indexed_access_object_is_parenthesized() {
        let access = |object: &str| {
            format!(
                r#"{{"type":"indexedAccess","objectType":{object},"indexType":{{"type":"string","value":"x"}}}}"#
            )
        };
        assert_eq!(
            render_json(&access(&union(&[&id("A"), &id("B")]))),
            "(A | B)['x']"
        );
        assert_eq!(
            render_json(&access(
                r#"{"type":"typeOperator","operator":"keyof","value":{"type":"identifier","name":"A"}}"#
            )),
            "(keyof A)['x']"
        );
        assert_eq!(render_json(&access(&id("A"))), "A['x']");
    }

    #[test]
    fn test_function_in_union_or_intersection_is_parenthesized() {
        let f = function("", r#"{"type":"string"}"#);
        assert_eq!(
            render_json(&union(&[&f, r#"{"type":"null"}"#])),
            "(() => string) | null"
        );
        assert_eq!(
            render_json(&intersection(&[&f, &id("A")])),
            "(() => string) & A"
        );
    }

    #[test]
    fn test_intersection_and_union_nesting() {
        let ab = intersection(&[&id("A"), &id("B")]);
        assert_eq!(render_json(&union(&[&ab, &id("C")])), "A & B | C");
        let cd = union(&[&id("C"), &id("D")]);
        assert_eq!(render_json(&intersection(&[&id("A"), &cd])), "A & (C | D)");
        let single = union(&[&id("A")]);
        assert_eq!(render_json(&intersection(&[&single, &id("B")])), "A & B");
    }

    #[test]
    fn test_conditional_operands_are_parenthesized_when_ambiguous() {
        let conditional = |check: &str, extends: &str| {
            format!(
                r#"{{"type":"conditional","checkType":{check},"extendsType":{extends},"trueType":{{"type":"string"}},"falseType":{{"type":"never"}}}}"#
            )
        };
        let f = function("", r#"{"type":"void"}"#);
        assert_eq!(
            render_json(&conditional(&f, &id("X"))),
            "(() => void) extends X ? string : never"
        );
        assert_eq!(
            render_json(&conditional(&id("T"), &f)),
            "T extends () => void ? string : never"
        );
        let inner = conditional(&id("T"), &id("U"));
        assert_eq!(
            render_json(&conditional(&id("T"), &inner)),
            "T extends (T extends U ? string : never) ? string : never"
        );
        assert_eq!(
            render_json(&conditional(&inner, &id("U"))),
            "(T extends U ? string : never) extends U ? string : never"
        );
        assert_eq!(
            render_json(&conditional(&union(&[&id("A"), &id("B")]), &id("U"))),
            "A | B extends U ? string : never"
        );
    }

    #[test]
    fn test_array() {
        let node = TypeNode::Array {
            element_type: Box::new(TypeNode::String { value: None }),
        };
        assert_eq!(render(&node), "Array<string>");
    }

    #[test]
    fn test_tuple() {
        let node = TypeNode::Tuple {
            elements: vec![
                TypeNode::String { value: None },
                TypeNode::Number { value: None },
            ],
        };
        assert_eq!(render(&node), "[string, number]");
    }

    #[test]
    fn test_empty_object() {
        assert_eq!(
            render(&TypeNode::Object {
                properties: None,
                exact: false
            }),
            "{}"
        );
        assert_eq!(
            render(&TypeNode::Object {
                properties: Some(IndexMap::new()),
                exact: false
            }),
            "{}"
        );
    }

    #[test]
    fn test_object_with_property() {
        let mut props = IndexMap::new();
        props.insert(
            "x".into(),
            TypeNode::Property {
                name: "x".into(),
                index_type: None,
                value: Box::new(TypeNode::Number { value: None }),
                optional: false,
                description: None,
                access: None,
                default: None,
            },
        );
        let node = TypeNode::Object {
            properties: Some(props),
            exact: false,
        };
        let result = render(&node);
        assert_eq!(result, "{\n  x: number\n}");
    }

    // ── Generics ───────────────────────────────────────────────────────────

    #[test]
    fn test_application() {
        let node = TypeNode::Application {
            base: Box::new(TypeNode::Identifier {
                name: "Promise".into(),
            }),
            type_parameters: vec![TypeNode::String { value: None }],
        };
        assert_eq!(render(&node), "Promise<string>");
    }

    #[test]
    fn test_type_parameter_simple() {
        assert_eq!(
            render(&TypeNode::TypeParameter {
                name: "T".into(),
                constraint: None,
                default: None
            }),
            "T"
        );
    }

    #[test]
    fn test_type_parameter_with_constraint() {
        let node = TypeNode::TypeParameter {
            name: "T".into(),
            constraint: Some(Box::new(TypeNode::String { value: None })),
            default: None,
        };
        assert_eq!(render(&node), "T extends string");
    }

    #[test]
    fn test_type_parameter_with_default() {
        let node = TypeNode::TypeParameter {
            name: "T".into(),
            constraint: None,
            default: Some(Box::new(TypeNode::String { value: None })),
        };
        assert_eq!(render(&node), "T = string");
    }

    #[test]
    fn test_conditional_simple_false_type() {
        let node = TypeNode::Conditional {
            check_type: Box::new(TypeNode::Any),
            extends_type: Box::new(TypeNode::String { value: None }),
            true_type: Box::new(TypeNode::String { value: None }),
            false_type: Box::new(TypeNode::Never),
        };
        assert_eq!(render(&node), "any extends string ? string : never");
    }

    #[test]
    fn test_indexed_access() {
        let node = TypeNode::IndexedAccess {
            object_type: Box::new(TypeNode::Identifier {
                name: "Props".into(),
            }),
            index_type: Box::new(TypeNode::String {
                value: Some("key".into()),
            }),
        };
        assert_eq!(render(&node), "Props['key']");
    }

    #[test]
    fn test_type_operator() {
        let node = TypeNode::TypeOperator {
            operator: "readonly".into(),
            value: Box::new(TypeNode::Array {
                element_type: Box::new(TypeNode::String { value: None }),
            }),
        };
        assert_eq!(render(&node), "readonly Array<string>");
    }

    fn mapped(readonly: Option<MappedModifier>, optional: Option<MappedModifier>) -> TypeNode {
        TypeNode::Mapped {
            type_parameter: Box::new(TypeNode::TypeParameter {
                name: "K".into(),
                constraint: Some(Box::new(TypeNode::TypeOperator {
                    operator: "keyof".into(),
                    value: Box::new(TypeNode::Identifier { name: "T".into() }),
                })),
                default: None,
            }),
            type_annotation: Box::new(TypeNode::String { value: None }),
            readonly,
            optional,
        }
    }

    #[test]
    fn test_mapped() {
        assert_eq!(render(&mapped(None, None)), "{ [K in keyof T]: string }");
    }

    #[test]
    fn test_mapped_modifiers() {
        use MappedModifier::{Add, Remove};
        assert_eq!(
            render(&mapped(Some(Add), Some(Add))),
            "{ readonly [K in keyof T]?: string }"
        );
        assert_eq!(
            render(&mapped(Some(Remove), Some(Remove))),
            "{ -readonly [K in keyof T]-?: string }"
        );
    }

    #[test]
    fn test_template_with_literal_and_interpolation() {
        let node = TypeNode::Template {
            elements: vec![
                TypeNode::String {
                    value: Some("prefix-".into()),
                },
                TypeNode::Identifier { name: "T".into() },
                TypeNode::String {
                    value: Some("-suffix".into()),
                },
            ],
        };
        assert_eq!(render(&node), "`prefix-${T}-suffix`");
    }

    // ── Named references ───────────────────────────────────────────────────

    #[test]
    fn test_identifier() {
        assert_eq!(
            render(&TypeNode::Identifier {
                name: "ReactNode".into()
            }),
            "ReactNode"
        );
    }

    #[test]
    fn test_link_with_colon_extracts_short_name() {
        let node = TypeNode::Link {
            id: Some("@react-aria/button:ButtonProps".into()),
        };
        assert_eq!(render(&node), "ButtonProps");
    }

    #[test]
    fn test_link_without_colon_uses_full_id() {
        let node = TypeNode::Link {
            id: Some("MyType".into()),
        };
        assert_eq!(render(&node), "MyType");
    }

    #[test]
    fn test_link_no_id_renders_unknown() {
        assert_eq!(render(&TypeNode::Link { id: None }), "unknown");
    }

    #[test]
    fn test_link_records_dependency_on_current_export() {
        let node = TypeNode::Link {
            id: Some("@pkg:ButtonProps".into()),
        };
        let mut ctx = RenderContext::new();
        ctx.current_export = "ComboBoxProps".into();
        render_type(&node, &mut ctx);
        let deps = ctx.dependencies.get("ComboBoxProps").unwrap();
        assert!(deps.contains(&"ButtonProps".to_string()));
    }

    #[test]
    fn test_link_does_not_record_dependency_without_current_export() {
        let node = TypeNode::Link {
            id: Some("@pkg:ButtonProps".into()),
        };
        let mut ctx = RenderContext::new();
        render_type(&node, &mut ctx);
        assert!(ctx.dependencies.is_empty());
    }

    #[test]
    fn test_link_deduplicates_dependencies() {
        let node = TypeNode::Link {
            id: Some("@pkg:ButtonProps".into()),
        };
        let mut ctx = RenderContext::new();
        ctx.current_export = "A".into();
        render_type(&node, &mut ctx);
        render_type(&node, &mut ctx); // same dep twice
        let deps = ctx.dependencies.get("A").unwrap();
        assert_eq!(deps.iter().filter(|d| *d == "ButtonProps").count(), 1);
    }

    #[test]
    fn test_unsupported_names_its_kind() {
        let node = TypeNode::Unsupported {
            kind: "someFutureNode".into(),
            raw: serde_json::json!({ "type": "someFutureNode" }),
        };
        assert_eq!(render(&node), "/* unsupported: someFutureNode */");
        let untagged = TypeNode::Unsupported {
            kind: String::new(),
            raw: serde_json::json!({}),
        };
        assert_eq!(render(&untagged), "/* unsupported: no type tag */");
    }

    #[test]
    fn renders_reference_by_local_name() {
        let node = TypeNode::Reference {
            local: Some("Foo".into()),
            imported: Some("Bar".into()),
            specifier: Some("@scope/pkg".into()),
        };
        assert_eq!(render(&node), "Foo");
    }

    // ── Function / Parameter ───────────────────────────────────────────────

    #[test]
    fn test_function_with_parameters_and_return() {
        let mut params = IndexMap::new();
        params.insert(
            "x".into(),
            TypeNode::Parameter {
                name: Some("x".into()),
                value: Box::new(TypeNode::String { value: None }),
                optional: false,
                rest: false,
            },
        );
        let node = TypeNode::Function {
            id: None,
            name: None,
            parameters: ParameterMap::Map(params),
            return_type: Some(Box::new(TypeNode::Void)),
            type_parameters: vec![],
            description: None,
            access: None,
        };
        assert_eq!(render(&node), "(x: string) => void");
    }

    #[test]
    fn test_function_renders_type_parameters_and_modifiers() {
        let json = r#"{
            "type": "function",
            "typeParameters": [
                {"type":"typeParameter","name":"T","constraint":{"type":"string"}},
                {"type":"typeParameter","name":"U"}
            ],
            "parameters": [
                {"type":"parameter","name":"a","value":{"type":"identifier","name":"T"}},
                {"type":"parameter","name":"b","value":{"type":"number"},"optional":true},
                {"type":"parameter","name":"rest","value":{"type":"array","elementType":{"type":"identifier","name":"U"}},"rest":true}
            ],
            "return": {"type":"identifier","name":"T"}
        }"#;
        assert_eq!(
            render_json(json),
            "<T extends string, U>(a: T, b?: number, ...rest: Array<U>) => T"
        );
    }

    #[test]
    fn test_function_in_map_form_uses_keys_for_unnamed_params() {
        let mut params = IndexMap::new();
        params.insert("x".into(), TypeNode::String { value: None });
        params.insert(
            "y".into(),
            TypeNode::Parameter {
                name: None,
                value: Box::new(TypeNode::Number { value: None }),
                optional: true,
                rest: false,
            },
        );
        let node = TypeNode::Function {
            id: None,
            name: None,
            parameters: ParameterMap::Map(params),
            return_type: None,
            type_parameters: vec![],
            description: None,
            access: None,
        };
        assert_eq!(render(&node), "(x: string, y?: number) => void");
    }

    #[test]
    fn test_function_no_params_no_return_type_renders_void() {
        let node = TypeNode::Function {
            id: None,
            name: None,
            parameters: ParameterMap::Map(IndexMap::new()),
            return_type: None,
            type_parameters: vec![],
            description: None,
            access: None,
        };
        assert_eq!(render(&node), "() => void");
    }

    #[test]
    fn test_parameter_renders_name_and_type() {
        let param = |name: Option<&str>, optional, rest| {
            render(&TypeNode::Parameter {
                name: name.map(Into::into),
                value: Box::new(TypeNode::Number { value: None }),
                optional,
                rest,
            })
        };
        assert_eq!(param(Some("x"), false, false), "x: number");
        assert_eq!(param(Some("x"), true, false), "x?: number");
        assert_eq!(param(Some("x"), false, true), "...x: number");
        assert_eq!(param(None, false, false), "number");
    }

    // ── Dependency graph functions ─────────────────────────────────────────

    #[test]
    fn test_follow_dependencies_direct_match() {
        let mut deps = HashMap::new();
        deps.insert("A".into(), vec!["B".into()]);

        let mut changed = HashSet::new();
        changed.insert("B".into());

        let result = follow_dependencies("A", &deps, &changed);
        assert!(result.contains(&"B".to_string()));
    }

    #[test]
    fn test_follow_dependencies_no_changed_match() {
        let mut deps = HashMap::new();
        deps.insert("A".into(), vec!["B".into()]);

        let changed = HashSet::new(); // nothing changed

        let result = follow_dependencies("A", &deps, &changed);
        assert!(result.is_empty());
    }

    #[test]
    fn test_follow_dependencies_transitive_chain() {
        let mut deps = HashMap::new();
        deps.insert("A".into(), vec!["B".into()]);
        deps.insert("B".into(), vec!["C".into()]);

        let mut changed = HashSet::new();
        changed.insert("C".into());

        let result = follow_dependencies("A", &deps, &changed);
        assert!(result.contains(&"C".to_string()));
    }

    #[test]
    fn test_follow_dependencies_cycle_does_not_loop() {
        let mut deps = HashMap::new();
        deps.insert("A".into(), vec!["B".into()]);
        deps.insert("B".into(), vec!["A".into()]);

        let mut changed = HashSet::new();
        changed.insert("A".into());

        // Should terminate without infinite loop
        let result = follow_dependencies("A", &deps, &changed);
        let _ = result; // just checking it terminates
    }

    #[test]
    fn test_invert_dependencies() {
        let mut deps = HashMap::new();
        deps.insert("A".into(), vec!["B".into(), "C".into()]);
        deps.insert("X".into(), vec!["B".into()]);

        let inv = invert_dependencies(&deps);
        let b_affected = inv.get("B").unwrap();
        assert!(b_affected.contains(&"A".to_string()));
        assert!(b_affected.contains(&"X".to_string()));
        let c_affected = inv.get("C").unwrap();
        assert!(c_affected.contains(&"A".to_string()));
    }

    #[test]
    fn test_follow_inverted_dependencies_transitive() {
        let mut inv = HashMap::new();
        inv.insert("B".into(), vec!["A".into()]);
        inv.insert("A".into(), vec!["Root".into()]);

        let result = follow_inverted_dependencies("B", &inv);
        assert!(result.contains(&"A".to_string()));
        assert!(result.contains(&"Root".to_string()));
    }

    #[test]
    fn test_follow_inverted_dependencies_cycle_terminates() {
        let mut inv = HashMap::new();
        inv.insert("A".into(), vec!["B".into()]);
        inv.insert("B".into(), vec!["A".into()]);

        let result = follow_inverted_dependencies("A", &inv);
        assert!(result.contains(&"B".to_string()));
        // Should terminate, not panic
    }
}
