//! The contract between ts-doc's node kinds and the ones tsdiff reads.
//!
//! The kind table has an arm for each `ts_doc::NodeKind` variant and no `_`
//! arm, so a ts-doc bump that adds a kind doesn't compile until the table
//! names it. Its tags must equal `api_json::KINDS`, each tag must be ts-doc's
//! own, and a declaration in `SNIPPETS` must emit it through extraction, so a
//! bump that renames a kind, stops emitting one, or changes its fields so
//! tsdiff can't read them fails here.

mod common;

use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

use common::{ENTRY, PACKAGE};
use serde_json::Value;
use ts_doc::mock::MockBundleGraph;
use ts_doc::{Node, NodeKind};
use tsdiff::api_json::{ApiJson, KINDS};
use tsdiff::health::Health;
use tsdiff::link_ids::PackageResolver;
use tsdiff::ts_doc_adapter::serialize_output;

/// Declares `tag`, which maps each `NodeKind` variant to its serde tag, and
/// `TAGS`, every tag the table lists.
macro_rules! kind_table {
    ($($variant:ident => $tag:literal,)*) => {
        fn tag(kind: &NodeKind) -> &'static str {
            match kind {
                $(NodeKind::$variant { .. } => $tag,)*
            }
        }

        const TAGS: &[&str] = &[$($tag),*];
    };
}

// A new kind needs a row here, a tag in `KINDS` with its `TypeNode` variant, a
// sample, and a snippet.
kind_table! {
    Any => "any",
    Null => "null",
    Undefined => "undefined",
    Void => "void",
    Unknown => "unknown",
    Never => "never",
    This => "this",
    Symbol => "symbol",
    Identifier => "identifier",
    String => "string",
    Number => "number",
    Boolean => "boolean",
    Union => "union",
    Intersection => "intersection",
    Application => "application",
    TypeOperator => "typeOperator",
    Function => "function",
    Parameter => "parameter",
    Property => "property",
    Method => "method",
    Alias => "alias",
    Interface => "interface",
    Object => "object",
    Array => "array",
    Tuple => "tuple",
    Template => "template",
    TypeParameter => "typeParameter",
    Component => "component",
    Conditional => "conditional",
    IndexedAccess => "indexedAccess",
    Mapped => "mapped",
    Link => "link",
    Reference => "reference",
}

/// A node of each kind, for checking the table against ts-doc's serializer.
fn samples() -> Vec<NodeKind> {
    let any = || Rc::new(Node::from(NodeKind::Any));
    vec![
        NodeKind::Any,
        NodeKind::Null,
        NodeKind::Undefined,
        NodeKind::Void,
        NodeKind::Unknown,
        NodeKind::Never,
        NodeKind::This,
        NodeKind::Symbol,
        NodeKind::Identifier { name: "A".into() },
        NodeKind::String { value: None },
        NodeKind::Number { value: None },
        NodeKind::Boolean { value: None },
        NodeKind::Union { elements: vec![] },
        NodeKind::Intersection { types: vec![] },
        NodeKind::Application {
            base: any(),
            type_parameters: vec![],
        },
        NodeKind::TypeOperator {
            operator: "keyof".into(),
            value: any(),
        },
        NodeKind::Function {
            id: None,
            name: None,
            parameters: vec![],
            return_type: any(),
            type_parameters: vec![],
            examples: vec![],
            access: None,
        },
        NodeKind::Parameter {
            name: "a".into(),
            value: any(),
            optional: false,
            rest: false,
        },
        NodeKind::Property {
            name: "a".into(),
            index_type: None,
            value: any(),
            optional: false,
            access: None,
            selector: None,
            default: None,
        },
        NodeKind::Method {
            name: "m".into(),
            value: any(),
            access: None,
            default: None,
            is_static: false,
            is_abstract: false,
        },
        NodeKind::Alias {
            id: "a".into(),
            name: "A".into(),
            value: any(),
            type_parameters: vec![],
            access: None,
        },
        NodeKind::Interface {
            id: "i".into(),
            name: "I".into(),
            extends: vec![],
            properties: Default::default(),
            type_parameters: vec![],
            access: None,
        },
        NodeKind::Object {
            properties: None,
            access: None,
        },
        NodeKind::Array {
            element_type: any(),
        },
        NodeKind::Tuple { elements: vec![] },
        NodeKind::Template { elements: vec![] },
        NodeKind::TypeParameter {
            name: "T".into(),
            constraint: None,
            default: None,
        },
        NodeKind::Component {
            id: None,
            name: None,
            props: None,
            type_parameters: vec![],
            ref_type: None,
            examples: vec![],
            access: None,
        },
        NodeKind::Conditional {
            check_type: any(),
            extends_type: any(),
            true_type: any(),
            false_type: any(),
        },
        NodeKind::IndexedAccess {
            object_type: any(),
            index_type: any(),
        },
        NodeKind::Mapped {
            readonly: None,
            type_parameter: any(),
            type_annotation: any(),
        },
        NodeKind::Link { id: "i".into() },
        NodeKind::Reference {
            specifier: "ext".into(),
            imported: None,
            local: None,
        },
    ]
}

/// A declaration that emits each kind ts-doc emits.
const SNIPPETS: &[(&str, &str)] = &[
    ("any", "export declare const a: any;"),
    ("null", "export declare const a: null;"),
    ("undefined", "export declare const a: undefined;"),
    ("void", "export declare function f(): void;"),
    ("unknown", "export declare const a: unknown;"),
    ("never", "export declare const a: never;"),
    ("this", "export interface I { self(): this }"),
    ("symbol", "export declare const a: symbol;"),
    ("boolean", "export declare const a: boolean;"),
    ("string", "export declare const a: string;"),
    ("number", "export declare const a: number;"),
    ("union", "export type A = string | number;"),
    ("intersection", "export type A = {a: string} & {b: number};"),
    ("array", "export type A = string[];"),
    ("tuple", "export type A = [string, number];"),
    ("object", "export type A = {a: string};"),
    ("application", "export type A = Promise<string>;"),
    ("typeParameter", "export type A<T> = T[];"),
    (
        "conditional",
        "export type A<T> = T extends string ? 1 : 2;",
    ),
    (
        "indexedAccess",
        "export interface I { a: string }\nexport type A<T extends I> = T['a'];",
    ),
    ("typeOperator", "export type A = readonly string[];"),
    ("mapped", "export type A<T> = {[K in keyof T]: T[K]};"),
    ("template", "export type A = `a${string}`;"),
    ("identifier", "export declare const a: HTMLElement;"),
    (
        "link",
        "export interface I { a: string }\nexport interface J { i: I }",
    ),
    ("interface", "export interface I { a: string }"),
    (
        "component",
        "export declare function Button(props: {a: string}): JSX.Element;",
    ),
    ("function", "export declare function f(): void;"),
    ("alias", "export type A = string;"),
    ("property", "export interface I { a: string }"),
    ("method", "export interface I { m(): void }"),
    ("parameter", "export declare function f(a: string): void;"),
];

/// Kinds that no declaration makes ts-doc emit at the pinned rev.
///
/// `reference`: ts-doc's packager replaces each imported name it can't
/// resolve with an `identifier` before it builds the node (`walk` in
/// `packager/mod.rs`); `unresolved_imports_are_not_references` checks it.
const NOT_EMITTED: &[&str] = &["reference"];

/// Declarations that import names ts-doc can't resolve: from a package without
/// declarations, and one that `/other.d.ts` doesn't export.
const UNRESOLVED_IMPORTS: &[&str] = &[
    "import {X} from 'ext';\nexport type A = X;",
    "import X from 'ext';\nexport type A = X;",
    "import * as NS from 'ext';\nexport type A = NS.X;",
    "export type A = import('ext').X;",
    "export {X} from 'ext';",
    "import {X} from 'ext';\nexport declare function f(): X;",
    "import {Missing} from './other';\nexport type A = Missing;",
];

/// The `type` tags of the nodes in an api.json's `exports` and `links`.
fn tags(json: &Value) -> BTreeSet<String> {
    fn walk(value: &Value, tags: &mut BTreeSet<String>) {
        match value {
            Value::Object(map) => {
                if let Some(Value::String(tag)) = map.get("type") {
                    tags.insert(tag.clone());
                }
                map.values().for_each(|value| walk(value, tags));
            }
            Value::Array(items) => items.iter().for_each(|value| walk(value, tags)),
            _ => {}
        }
    }
    let mut tags = BTreeSet::new();
    walk(&json["exports"], &mut tags);
    walk(&json["links"], &mut tags);
    tags
}

fn sorted<'a>(tags: impl IntoIterator<Item = &'a str>) -> Vec<&'a str> {
    let mut tags: Vec<_> = tags.into_iter().collect();
    tags.sort_unstable();
    tags
}

#[test]
fn the_table_has_ts_docs_tags_and_matches_kinds() {
    let samples = samples();
    for kind in &samples {
        let json = serde_json::to_value(kind).expect("serializing a node");
        assert_eq!(json["type"], tag(kind), "ts-doc's tag for {kind:?}");
    }
    assert_eq!(
        sorted(samples.iter().map(tag)),
        sorted(TAGS.iter().copied()),
        "samples() needs one node of each kind"
    );
    assert_eq!(
        sorted(TAGS.iter().copied()),
        sorted(KINDS.iter().copied()),
        "api_json::KINDS must list ts-doc's node kinds"
    );
}

/// Extracts each snippet as `get-local-api` does. Tags are read from the
/// extracted text, before `ApiJson::load` builds `component` nodes from
/// functions, so each one is ts-doc's.
#[test]
fn each_kind_is_extracted_and_read() {
    for (tag, source) in SNIPPETS {
        let text = common::api_json(PACKAGE, &[(ENTRY, source)], &[]);
        let json: Value = serde_json::from_str(&text).expect("api.json is JSON");
        assert!(
            tags(&json).contains(*tag),
            "{source:?} emitted no `{tag}` node:\n{json:#}"
        );
        let api: ApiJson =
            serde_json::from_str(&text).unwrap_or_else(|e| panic!("reading {source:?}: {e}"));
        assert_eq!(
            Health::of(&api).unsupported,
            BTreeMap::new(),
            "{source:?} has nodes tsdiff doesn't read:\n{json:#}"
        );
    }
    assert_eq!(
        sorted(
            SNIPPETS
                .iter()
                .map(|(tag, _)| *tag)
                .chain(NOT_EMITTED.iter().copied())
        ),
        sorted(KINDS.iter().copied()),
        "each kind needs one snippet, or a reason in NOT_EMITTED"
    );
}

#[test]
fn unresolved_imports_are_not_references() {
    for source in UNRESOLVED_IMPORTS {
        let files = [
            (ENTRY, *source),
            ("/other.d.ts", "export interface Other {}"),
        ];
        let output = ts_doc::package(&MockBundleGraph::from_sources(&files, ENTRY));
        let packaged = serialize_output(&output, &mut PackageResolver::default())
            .unwrap_or_else(|e| panic!("{e:#}"));
        for (path, text) in [
            ("MockBundleGraph", packaged),
            ("extraction", common::api_json(PACKAGE, &files, &[])),
        ] {
            let tags = tags(&serde_json::from_str(&text).expect("api.json is JSON"));
            assert!(!tags.is_empty(), "{path} found no exports in {source:?}");
            assert!(
                !tags.contains("reference"),
                "{path} emits `reference` for {source:?}: give it a snippet and \
                 remove it from NOT_EMITTED"
            );
        }
    }
}
