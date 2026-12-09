//! What extraction lost in each package: exports extracted as a bare `any`,
//! nodes of kinds tsdiff doesn't model, and syntax markers it didn't decode
//! (the graph's `syntax` module). `get-local-api` and
//! `get-published-api` report it and write it to `meta.health`. `compare`
//! reports each package where the branch lost more than the base, since
//! changes there can go unreported.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::api_json::{ApiJson, EnumMember, ParameterMap, TypeNode};
use crate::graph::SYNTAX_MARKER;

/// The default for `--max-any-ratio`.
pub const DEFAULT_MAX_ANY_RATIO: f64 = 0.5;

/// What extraction lost in a package, or in a run.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    /// Top-level exports.
    pub exports: usize,
    /// Top-level exports extracted as a bare `any`. Many of them suggest
    /// declarations whose imports didn't resolve.
    pub any_exports: usize,
    /// [`TypeNode::Unsupported`] nodes in `exports` and `links`, by kind. A
    /// node without a `type` has kind `""`.
    pub unsupported: BTreeMap<String, usize>,
    /// Names of syntax markers in `exports` and `links`, each a type whose
    /// syntax ts-doc dropped and tsdiff couldn't restore.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub syntax_markers: usize,
}

fn is_zero(count: &usize) -> bool {
    *count == 0
}

impl Health {
    /// Counts what extraction lost in `api`.
    pub fn of(api: &ApiJson) -> Health {
        let mut unsupported = BTreeMap::new();
        let mut syntax_markers = 0;
        for node in api.exports.values().chain(api.links.values()) {
            for_each_node(node, &mut |node| match node {
                TypeNode::Unsupported { kind, raw: _ } => {
                    *unsupported.entry(kind.clone()).or_insert(0) += 1;
                }
                TypeNode::Identifier { name } if name.starts_with(SYNTAX_MARKER) => {
                    syntax_markers += 1;
                }
                _ => {}
            });
        }
        Health {
            exports: api.exports.len(),
            any_exports: api
                .exports
                .values()
                .filter(|node| matches!(node, TypeNode::Any))
                .count(),
            unsupported,
            syntax_markers,
        }
    }

    /// Adds `other`'s counts to these.
    pub fn add(&mut self, other: &Health) {
        self.exports += other.exports;
        self.any_exports += other.any_exports;
        for (kind, count) in &other.unsupported {
            *self.unsupported.entry(kind.clone()).or_insert(0) += count;
        }
        self.syntax_markers += other.syntax_markers;
    }

    /// The share of exports extracted as `any`, or 0 without exports.
    pub fn any_ratio(&self) -> f64 {
        if self.exports == 0 {
            0.0
        } else {
            self.any_exports as f64 / self.exports as f64
        }
    }

    /// What extraction lost, for a package's warning, or `None` if nothing.
    pub fn losses(&self) -> Option<String> {
        let mut losses = Vec::new();
        if self.any_exports > 0 {
            losses.push(format!(
                "{} of {} exports extracted as `any`",
                self.any_exports, self.exports
            ));
        }
        if !self.unsupported.is_empty() {
            losses.push(describe_unsupported(&self.unsupported));
        }
        if self.syntax_markers > 0 {
            losses.push(describe_markers(self.syntax_markers));
        }
        (!losses.is_empty()).then(|| losses.join("; "))
    }

    /// The summary line of a run that extracted `packages` packages with
    /// these counts in total, where `dropped` exports of the declarations
    /// were missing from `api.json`. Syntax markers are only mentioned when
    /// there are some.
    pub fn summary(&self, packages: usize, max_any_ratio: f64, dropped: usize) -> String {
        let markers = if self.syntax_markers > 0 {
            format!(", {}", describe_markers(self.syntax_markers))
        } else {
            String::new()
        };
        format!(
            "health: {packages} package{}, {} export{}, {} extracted as `any` ({:.1}%; at most \
             {:.1}% allowed), {}{markers}, {dropped} export{} missing from api.json",
            if packages == 1 { "" } else { "s" },
            self.exports,
            if self.exports == 1 { "" } else { "s" },
            self.any_exports,
            self.any_ratio() * 100.0,
            max_any_ratio * 100.0,
            describe_unsupported(&self.unsupported),
            if dropped == 1 { "" } else { "s" },
        )
    }
}

/// E.g. "2 syntax markers left undecoded".
fn describe_markers(count: usize) -> String {
    let markers = if count == 1 { "marker" } else { "markers" };
    format!("{count} syntax {markers} left undecoded")
}

/// E.g. "2 unsupported nodes (1 without a type tag, 1 `someFutureNode`)".
fn describe_unsupported(unsupported: &BTreeMap<String, usize>) -> String {
    let total: usize = unsupported.values().sum();
    let nodes = if total == 1 { "node" } else { "nodes" };
    if unsupported.is_empty() {
        return format!("{total} unsupported {nodes}");
    }
    let kinds: Vec<String> = unsupported
        .iter()
        .map(|(kind, count)| format!("{count} {}", kind_name(kind)))
        .collect();
    format!("{total} unsupported {nodes} ({})", kinds.join(", "))
}

fn kind_name(kind: &str) -> String {
    if kind.is_empty() {
        "without a type tag".to_string()
    } else {
        format!("`{kind}`")
    }
}

/// How the branch lost more than the base, one line each.
pub fn regressions(base: &Health, branch: &Health) -> Vec<String> {
    let mut lines = Vec::new();
    if branch.any_exports > base.any_exports {
        lines.push(format!(
            "exports extracted as `any`: {} → {}",
            base.any_exports, branch.any_exports
        ));
    }
    for (kind, &count) in &branch.unsupported {
        let before = base.unsupported.get(kind).copied().unwrap_or(0);
        if count > before {
            let nodes = if kind.is_empty() {
                "unsupported nodes without a type tag".to_string()
            } else {
                format!("unsupported `{kind}` nodes")
            };
            lines.push(format!("{nodes}: {before} → {count}"));
        }
    }
    if branch.syntax_markers > base.syntax_markers {
        lines.push(format!(
            "undecoded syntax markers: {} → {}",
            base.syntax_markers, branch.syntax_markers
        ));
    }
    lines
}

/// `compare`'s health section, listing each package's [`regressions`], or
/// nothing if no package has any. It follows the format of the report's
/// other sections.
pub fn format_section(packages: &[(String, Vec<String>)]) -> String {
    if packages.is_empty() {
        return String::new();
    }
    let mut out = String::from(
        "\n### Extraction health\n\ntsdiff extracted less of these packages' API on the \
         branch than on the base, so this report may miss changes in them.\n",
    );
    for (package, lines) in packages {
        out.push_str(&format!("\n#### {package}\n"));
        for line in lines {
            out.push_str(&format!("- {line}\n"));
        }
    }
    out.push_str("-----------------------------------\n");
    out
}

/// Parses a `--max-any-ratio` value: a number from 0 to 1.
pub fn parse_ratio(value: &str) -> Result<f64, String> {
    match value.parse::<f64>() {
        Ok(ratio) if (0.0..=1.0).contains(&ratio) => Ok(ratio),
        _ => Err("expected a ratio from 0 to 1".to_string()),
    }
}

/// The checks a run applies to what extraction lost.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HealthChecks {
    /// Fail the run if a larger share of its exports was extracted as `any`.
    pub max_any_ratio: f64,
    /// Fail the run if an export of a package's declarations is missing from
    /// its `api.json`, rather than warn.
    pub deny_dropped_exports: bool,
}

impl Default for HealthChecks {
    fn default() -> HealthChecks {
        HealthChecks {
            max_any_ratio: DEFAULT_MAX_ANY_RATIO,
            deny_dropped_exports: false,
        }
    }
}

/// Calls `visit` on `node`, then on each node inside it, parents first.
///
/// Its patterns name every field, so a new variant or field doesn't compile
/// until this decides whether to walk it.
pub fn for_each_node<'a>(node: &'a TypeNode, visit: &mut dyn FnMut(&'a TypeNode)) {
    visit(node);
    let mut walk = |child: &'a TypeNode| for_each_node(child, visit);
    match node {
        TypeNode::Any
        | TypeNode::Null
        | TypeNode::Undefined
        | TypeNode::Void
        | TypeNode::Unknown
        | TypeNode::Never
        | TypeNode::This
        | TypeNode::Symbol
        | TypeNode::Boolean { value: _ }
        | TypeNode::String { value: _ }
        | TypeNode::Number { value: _ }
        | TypeNode::Identifier { name: _ }
        | TypeNode::Link { id: _ }
        | TypeNode::Reference {
            local: _,
            imported: _,
            specifier: _,
        }
        | TypeNode::Unsupported { kind: _, raw: _ } => {}
        TypeNode::Union { elements }
        | TypeNode::Tuple { elements }
        | TypeNode::Template { elements } => elements.iter().for_each(walk),
        TypeNode::Intersection { types } => types.iter().for_each(walk),
        TypeNode::Array { element_type } => walk(element_type),
        TypeNode::Object {
            properties,
            exact: _,
        } => properties.iter().flat_map(|p| p.values()).for_each(walk),
        TypeNode::Application {
            base,
            type_parameters,
        } => {
            walk(base);
            type_parameters.iter().for_each(walk);
        }
        TypeNode::TypeParameter {
            name: _,
            constraint,
            default,
        } => constraint
            .as_deref()
            .into_iter()
            .chain(default.as_deref())
            .for_each(walk),
        TypeNode::Conditional {
            check_type,
            extends_type,
            true_type,
            false_type,
        } => [&**check_type, &**extends_type, &**true_type, &**false_type]
            .into_iter()
            .for_each(walk),
        TypeNode::IndexedAccess {
            object_type,
            index_type,
        } => {
            walk(object_type);
            walk(index_type);
        }
        TypeNode::TypeOperator { operator: _, value } => walk(value),
        TypeNode::Mapped {
            type_parameter,
            type_annotation,
            readonly: _,
            optional: _,
        } => {
            walk(type_parameter);
            walk(type_annotation);
        }
        TypeNode::Interface {
            id: _,
            name: _,
            properties,
            type_parameters,
            extends,
            description: _,
            access: _,
        } => properties
            .values()
            .chain(type_parameters)
            .chain(extends)
            .for_each(walk),
        TypeNode::Component {
            id: _,
            name: _,
            props,
            type_parameters,
            ref_type,
            description: _,
            access: _,
        } => props
            .as_deref()
            .into_iter()
            .chain(type_parameters)
            .chain(ref_type.as_deref())
            .for_each(walk),
        TypeNode::Function {
            id: _,
            name: _,
            parameters,
            return_type,
            type_parameters,
            description: _,
            access: _,
        } => {
            match parameters {
                ParameterMap::Map(parameters) => parameters.values().for_each(&mut walk),
                ParameterMap::List(parameters) => parameters.iter().for_each(&mut walk),
            }
            return_type
                .as_deref()
                .into_iter()
                .chain(type_parameters)
                .for_each(walk);
        }
        TypeNode::Alias {
            id: _,
            name: _,
            value,
            type_parameters,
            description: _,
            access: _,
        } => {
            walk(value);
            type_parameters.iter().for_each(walk);
        }
        TypeNode::Enum {
            id: _,
            name: _,
            is_const: _,
            members,
            description: _,
            access: _,
        } => members
            .iter()
            .filter_map(|member| {
                let EnumMember {
                    name: _,
                    value,
                    description: _,
                    access: _,
                } = member;
                value.as_ref()
            })
            .for_each(walk),
        TypeNode::Property {
            name: _,
            index_type,
            value,
            optional: _,
            description: _,
            access: _,
            default: _,
            modifiers: _,
        } => index_type
            .as_deref()
            .into_iter()
            .chain([&**value])
            .for_each(walk),
        TypeNode::Method {
            name: _,
            value,
            optional: _,
            access: _,
            description: _,
            default: _,
            is_static: _,
            is_abstract: _,
        } => walk(value),
        TypeNode::Parameter {
            name: _,
            value,
            optional: _,
            rest: _,
        } => walk(value),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn api(json: serde_json::Value) -> ApiJson {
        serde_json::from_value(json).unwrap()
    }

    #[test]
    fn counts_any_exports_and_unsupported_nodes_anywhere() {
        let api = api(serde_json::json!({
            "exports": {
                "A": {"type": "any"},
                "B": {"type": "number"},
                "C": {
                    "type": "interface",
                    "properties": {
                        "p": {
                            "type": "property",
                            "name": "p",
                            "value": {
                                "type": "union",
                                "elements": [{"type": "string"}, {"type": "future"}],
                            },
                        },
                    },
                    "typeParameters": [],
                    "extends": [],
                },
            },
            "links": {
                "x:L": {
                    "type": "function",
                    "parameters": [{
                        "type": "parameter",
                        "name": "a",
                        "value": {"name": "untagged"},
                    }],
                    "return": {"type": "array", "elementType": {"type": "future"}},
                    "typeParameters": [],
                },
                "x:M": {"type": "any"},
            },
        }));
        assert_eq!(
            Health::of(&api),
            Health {
                exports: 3,
                any_exports: 1,
                unsupported: [("".to_string(), 1), ("future".to_string(), 2)].into(),
                syntax_markers: 0,
            }
        );
    }

    #[test]
    fn counts_syntax_markers_left_undecoded() {
        let api = api(serde_json::json!({
            "exports": {
                "A": {
                    "type": "application",
                    "base": {"type": "identifier", "name": "__tsdiff_syntax#is"},
                    "typeParameters": [{"type": "string", "value": "x"}, {"type": "string"}],
                },
                "B": {"type": "identifier", "name": "__tsdiff_syntax_is"},
            },
            "links": {"x:L": {"type": "identifier", "name": "__tsdiff_syntax#bigint"}},
        }));
        assert_eq!(Health::of(&api).syntax_markers, 2);
    }

    #[test]
    fn the_walker_visits_every_node_parents_first() {
        let node: TypeNode = serde_json::from_value(serde_json::json!({
            "type": "conditional",
            "checkType": {"type": "typeParameter", "name": "T", "constraint": {"type": "string"}},
            "extendsType": {"type": "mapped",
                "typeParameter": {"type": "typeParameter", "name": "K"},
                "typeAnnotation": {"type": "indexedAccess",
                    "objectType": {"type": "this"},
                    "indexType": {"type": "typeOperator", "operator": "keyof", "value": {"type": "never"}}}},
            "trueType": {"type": "application",
                "base": {"type": "identifier", "name": "Array"},
                "typeParameters": [{"type": "tuple", "elements": [{"type": "null"}]}]},
            "falseType": {"type": "component",
                "props": {"type": "object", "properties": {"q": {"type": "method", "name": "q",
                    "value": {"type": "template", "elements": [{"type": "symbol"}]}}}},
                "typeParameters": [],
                "ref": {"type": "intersection", "types": [{"type": "void"}]}},
        }))
        .unwrap();
        let mut kinds = Vec::new();
        for_each_node(&node, &mut |node| {
            let json = format!("{node:?}");
            kinds.push(json.split([' ', '{']).next().unwrap().to_string());
        });
        assert_eq!(
            kinds,
            [
                "Conditional",
                "TypeParameter",
                "String",
                "Mapped",
                "TypeParameter",
                "IndexedAccess",
                "This",
                "TypeOperator",
                "Never",
                "Application",
                "Identifier",
                "Tuple",
                "Null",
                "Component",
                "Object",
                "Method",
                "Template",
                "Symbol",
                "Intersection",
                "Void",
            ]
        );
    }

    #[test]
    fn losses_name_what_extraction_lost() {
        assert_eq!(Health::default().losses(), None);
        let mut health = Health {
            exports: 3,
            any_exports: 1,
            unsupported: [("".to_string(), 1), ("future".to_string(), 2)].into(),
            syntax_markers: 0,
        };
        assert_eq!(
            health.losses().unwrap(),
            "1 of 3 exports extracted as `any`; 3 unsupported nodes (1 without a type tag, \
             2 `future`)"
        );
        assert_eq!(
            health.summary(2, 0.5, 1),
            "health: 2 packages, 3 exports, 1 extracted as `any` (33.3%; at most 50.0% \
             allowed), 3 unsupported nodes (1 without a type tag, 2 `future`), 1 export \
             missing from api.json"
        );
        health.syntax_markers = 2;
        assert_eq!(
            health.losses().unwrap(),
            "1 of 3 exports extracted as `any`; 3 unsupported nodes (1 without a type tag, \
             2 `future`); 2 syntax markers left undecoded"
        );
        assert_eq!(
            health.summary(2, 0.5, 1),
            "health: 2 packages, 3 exports, 1 extracted as `any` (33.3%; at most 50.0% \
             allowed), 3 unsupported nodes (1 without a type tag, 2 `future`), 2 syntax \
             markers left undecoded, 1 export missing from api.json"
        );
    }

    #[test]
    fn regressions_are_increases() {
        let base = Health {
            exports: 3,
            any_exports: 1,
            unsupported: [("a".to_string(), 2), ("b".to_string(), 1)].into(),
            syntax_markers: 0,
        };
        let branch = Health {
            exports: 9,
            any_exports: 1,
            unsupported: [("a".to_string(), 3), ("".to_string(), 1)].into(),
            syntax_markers: 1,
        };
        assert_eq!(
            regressions(&base, &branch),
            [
                "unsupported nodes without a type tag: 0 → 1",
                "unsupported `a` nodes: 2 → 3",
                "undecoded syntax markers: 0 → 1",
            ]
        );
        assert_eq!(
            regressions(&branch, &base),
            ["unsupported `b` nodes: 0 → 1"]
        );
        assert!(regressions(&base, &base).is_empty());
    }

    #[test]
    fn a_ratio_is_from_0_to_1() {
        assert_eq!(parse_ratio("0"), Ok(0.0));
        assert_eq!(parse_ratio("0.25"), Ok(0.25));
        assert_eq!(parse_ratio("1"), Ok(1.0));
        for value in ["-0.1", "1.01", "NaN", "inf", "half"] {
            assert!(parse_ratio(value).is_err(), "{value}");
        }
    }
}
