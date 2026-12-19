//! Tripwires pinning upstream `ts-doc` behaviors that tsdiff works around or relies on.
//! A failure after a `ts-doc` bump means a workaround can be simplified or a relied-on behavior changed.

mod common;

use common::{api_value, raw, ENTRY};
use serde_json::json;

#[track_caller]
fn assert_same_raw(base: &str, branch: &str) {
    let base = raw(&[(ENTRY, base)]);
    assert_ne!(base["exports"], json!({}), "ts-doc found no exports");
    assert_eq!(
        base,
        raw(&[(ENTRY, branch)]),
        "ts-doc now tells these apart: move the case to accuracy.rs"
    );
}

fn export_names(files: &[(&str, &str)]) -> Vec<String> {
    let mut names: Vec<String> = raw(files)["exports"]
        .as_object()
        .expect("exports")
        .keys()
        .cloned()
        .collect();
    names.sort();
    names
}

#[track_caller]
fn assert_panics(source: &str) {
    let result = std::panic::catch_unwind(|| raw(&[(ENTRY, source)]));
    assert!(
        result.is_err(),
        "ts-doc no longer panics: drop the check in TsdiffGraph"
    );
}

#[test]
fn f08_generic_to_concrete_property_change_is_lost() {
    assert_same_raw(
        "export interface P<T extends object> { v: T; }",
        "export interface P<T extends object> { v: object; }",
    );
}

#[test]
fn f09_type_predicate_change_is_lost() {
    assert_same_raw(
        "export declare function isA(x: unknown): x is string;",
        "export declare function isA(x: unknown): x is number;",
    );
}

#[test]
fn f10_tuple_optional_element_change_is_lost() {
    assert_same_raw(
        "export interface P { t: [string, number?]; }",
        "export interface P { t: [string, boolean?]; }",
    );
}

#[test]
fn f11_tuple_rest_element_change_is_lost() {
    assert_same_raw(
        "export interface P { t: [string, ...number[]]; }",
        "export interface P { t: [string, ...boolean[]]; }",
    );
}

#[test]
fn f12_mapped_optional_modifier_change_is_lost() {
    assert_same_raw(
        "export interface P { m: { [K in 'a' | 'b']?: string }; }",
        "export interface P { m: { [K in 'a' | 'b']: string }; }",
    );
}

#[test]
fn f13_readonly_property_change_is_lost() {
    assert_same_raw(
        "export interface P { readonly a: string; }",
        "export interface P { a: string; }",
    );
}

#[test]
fn f14a_bigint_becomes_any() {
    let output = raw(&[(ENTRY, "export interface P { n: bigint; }")]);
    assert_eq!(
        output.pointer("/exports/P/properties/n/value"),
        Some(&json!({ "type": "any" }))
    );
}

#[test]
fn f14b_infer_becomes_any() {
    let output = raw(&[(
        ENTRY,
        "export interface P<T> { r: T extends Promise<infer U> ? U : never; }",
    )]);
    assert_eq!(
        output.pointer("/exports/P/properties/r/value/extendsType/typeParameters/0"),
        Some(&json!({ "type": "any" }))
    );
}

#[test]
fn f15_module_with_a_syntax_error_loses_its_exports() {
    let names = export_names(&[
        (
            ENTRY,
            "export * from './a';\nexport interface Ok { a: string; }",
        ),
        (
            "/a.d.ts",
            "export interface Broken { a: string;\nexport declare const = ;",
        ),
    ]);
    assert_eq!(names, ["Ok"]);
}

#[test]
fn f18_enum_export_is_dropped() {
    let names = export_names(&[(
        ENTRY,
        "export declare enum E { A = 'a', B = 'b' }\nexport interface Ok { a: string; }",
    )]);
    assert_eq!(names, ["Ok"]);
}

#[test]
fn f28_earlier_overload_change_is_lost() {
    assert_same_raw(
        "export declare function f(a: string): void;\nexport declare function f(a: number): void;",
        "export declare function f(a: boolean): void;\nexport declare function f(a: number): void;",
    );
}

#[test]
fn f29a_namespace_reexport_is_dropped() {
    let names = export_names(&[
        (
            ENTRY,
            "export * as ns from './b';\nexport interface Ok { a: string; }",
        ),
        ("/b.d.ts", "export interface B { b: string; }"),
    ]);
    assert_eq!(names, ["Ok"]);
}

#[test]
fn f29b_exported_namespace_import_is_opaque() {
    let package = |b: &str| {
        raw(&[
            (ENTRY, "import * as ns from './b';\nexport { ns };"),
            ("/b.d.ts", b),
        ])
    };
    let base = package("export interface B { b: string; }");
    assert_eq!(
        base["exports"]["ns"],
        json!({ "type": "identifier", "name": "ns" })
    );
    assert_eq!(base, package("export interface B { b: number; }"));
}

#[test]
fn f29c_namespace_declaration_is_dropped() {
    let names = export_names(&[(
        ENTRY,
        "export declare namespace N { interface I { a: string; } }\n\
         export interface Ok { a: string; }",
    )]);
    assert_eq!(names, ["Ok"]);
}

#[test]
fn u16_qualified_name_into_a_class_merged_with_a_namespace_is_its_static_member() {
    let api = api_value(&[(
        ENTRY,
        "declare class C { static readonly A: 1; }\n\
         declare namespace C { type A = string; }\n\
         export interface Q { a: C.A; }",
    )]);
    let a = &api["exports"]["Q"]["properties"]["a"];
    assert_eq!(a["value"], json!({ "type": "number", "value": 1 }));
    assert_eq!(a["static"], true);
    assert_eq!(a["readonly"], true);
}

#[test]
fn f30_external_base_type_argument_change_is_lost() {
    assert_same_raw(
        "import {Base} from 'ext';\nexport interface P extends Base<string> { x: string; }",
        "import {Base} from 'ext';\nexport interface P extends Base<number> { x: string; }",
    );
}

#[test]
fn u35_omit_of_an_unresolved_type_is_named_after_it() {
    let api = raw(&[(
        ENTRY,
        "import {Base} from 'ext';\nexport interface P { x: Omit<Base<string>, 'a'>; }",
    )]);
    let x = &api["exports"]["P"]["properties"]["x"]["value"];
    assert_eq!(x["type"], "application");
    assert_eq!(x["base"], json!({"type": "identifier", "name": "Base"}));
    assert_eq!(x["typeParameters"].as_array().map(Vec::len), Some(2));
}

#[test]
fn f31_component_props_alias_loses_its_id() {
    let api = raw(&[(
        ENTRY,
        "export type ButtonProps = { a: string; };\n\
         export declare function Button(props: ButtonProps): JSX.Element;",
    )]);
    let props = &api["exports"]["Button"]["props"];
    assert_eq!(props["type"], "object");
    assert_eq!(props.get("id"), None);
}

#[test]
fn f32_extended_interface_loses_its_base_id() {
    let api = raw(&[(
        ENTRY,
        "export interface Base { a: string; }\n\
         export interface P extends Base { x: string; }",
    )]);
    let p = &api["exports"]["P"];
    assert_eq!(p["extends"], json!([]));
    assert_eq!(p["properties"]["a"]["value"], json!({"type": "string"}));
    assert_eq!(api["links"], json!({}));
}

#[test]
fn u37_generic_link_has_its_first_uses_type_arguments() {
    let api = raw(&[(
        ENTRY,
        "export interface P extends Base<'x'> {}\n\
         export interface Q { base: Base<'y'>; }\n\
         interface Base<T extends string> { a?: T; }",
    )]);
    let base = &api["links"][format!("{ENTRY}:Base")];
    assert_eq!(
        base["properties"]["a"]["value"],
        json!({"type": "string", "value": "x"})
    );
}

#[test]
fn f33_export_star_reexports_default() {
    let names = export_names(&[
        (ENTRY, "export * from './a';"),
        (
            "/a.d.ts",
            "export default interface D { d: string; }\n\
             export interface Y { y: string; }",
        ),
    ]);
    assert_eq!(names, ["Y", "default"]);
}

#[test]
fn f34_export_star_cycle_entered_through_an_import_loses_names() {
    let names = export_names(&[
        (
            ENTRY,
            "import { A } from './a';\n\
             export interface P { a: A; }\n\
             export * from './b';",
        ),
        (
            "/a.d.ts",
            "export * from './b';\nexport interface A { a: string; }",
        ),
        (
            "/b.d.ts",
            "export * from './a';\nexport interface B { b: string; }",
        ),
    ]);
    assert_eq!(names, ["B", "P"]);
}

#[test]
fn f35a_default_export_of_an_identifier_is_dropped() {
    let names = export_names(&[(
        ENTRY,
        "declare const x: number;\nexport default x;\nexport interface K { k: string; }",
    )]);
    assert_eq!(names, ["K"]);
}

#[test]
fn f35b_export_assignment_is_dropped() {
    let output = raw(&[(ENTRY, "declare function f(a: string): void;\nexport = f;")]);
    assert_eq!(output["exports"], json!({}));
}

#[test]
fn f36a_lone_surrogate_string_literal_panics() {
    assert_panics(r#"export type S = "\uD800";"#);
}

#[test]
fn f36b_local_string_export_name_panics() {
    assert_panics(r#"export {"a"};"#);
}

#[test]
fn f37_implicit_export_of_a_declaration_file_is_dropped() {
    let names = export_names(&[(
        ENTRY,
        "export interface S { s: string; }\ninterface T { t: string; }",
    )]);
    assert_eq!(names, ["S"]);
}

// Relied on by tsdiff to hide deprecated members.
#[test]
fn f38_deprecated_member_is_private() {
    let api = raw(&[(
        ENTRY,
        "export interface P {\n  /** @deprecated */\n  a?: string;\n}",
    )]);
    assert_eq!(api["exports"]["P"]["properties"]["a"]["access"], "private");
}

// Relied on by tsdiff to hide deprecated interfaces and their properties.
#[test]
fn f38b_deprecated_interface_hides_its_properties() {
    let api = raw(&[(
        ENTRY,
        "/** @deprecated */\nexport interface P {\n  a?: string;\n}",
    )]);
    assert_eq!(api["exports"]["P"]["access"], "private");
    assert_eq!(api["exports"]["P"]["properties"]["a"]["access"], "private");
}

#[test]
fn f39_const_typed_by_an_interface_takes_its_node() {
    let api = raw(&[(
        ENTRY,
        "export interface Options { a: string; }\n/** @private */\nexport declare const defaults: Options;",
    )]);
    let options = &api["exports"]["Options"];
    assert_eq!(options["id"], "/index.d.ts:defaults");
    assert_eq!(options["properties"]["a"]["access"], "private");
}

#[test]
fn f39c_const_typed_by_an_alias_gives_it_its_docs() {
    let api = raw(&[(
        ENTRY,
        "export type Options = { a: string };\n/** @private */\nexport declare const defaults: Options;",
    )]);
    let options = &api["links"]["/index.d.ts:Options"];
    assert_eq!(options["name"], "Options");
    assert_eq!(options["access"], "private");
}

#[test]
fn u28_merged_interface_keeps_only_its_last_declaration() {
    let api = raw(&[(
        ENTRY,
        "interface Q { q: string; }\n\
         export interface P extends Q { a?: string; }\n\
         export interface P { b?: string; }",
    )]);
    let members: Vec<&String> = api["exports"]["P"]["properties"]
        .as_object()
        .expect("properties")
        .keys()
        .collect();
    assert_eq!(members, ["b"]);
}

#[test]
fn u27_typeof_const_gives_its_function_its_docs() {
    let api = raw(&[(
        ENTRY,
        "export declare function a(x: string): void;\n\
         /** @deprecated */\nexport declare const b: typeof a;",
    )]);
    assert_eq!(api["exports"]["a"]["access"], "private");
}

#[test]
fn u27_const_exported_by_a_specifier_is_unresolved() {
    let api = raw(&[(
        ENTRY,
        "export interface I { a: string; }\ndeclare const p: I;\nexport { p };",
    )]);
    assert_eq!(
        api["exports"]["p"],
        json!({ "type": "identifier", "name": "p" })
    );
}

#[test]
fn u29_export_specifier_jsdoc_is_dropped() {
    let src = |doc: &str| {
        format!("declare function X(a: string): void;\nexport {{ {doc}X as Old, X as New }};")
    };
    assert_same_raw(&src(""), &src("/** @deprecated */ "));
}

#[test]
fn u30_class_property_initializer_is_lost() {
    assert_same_raw(
        "export declare class C { static readonly t = 'a'; }",
        "export declare class C { static readonly t = 'b'; }",
    );
}

#[test]
fn u31_static_property_change_is_lost() {
    assert_same_raw(
        "export declare class C { static a: string; }",
        "export declare class C { a: string; }",
    );
}

#[test]
fn u36_const_jsdoc_is_dropped() {
    for decl in [
        "export declare const a: string | null;",
        "export declare const a: Set<string>;",
        "export declare const a = 1;",
    ] {
        assert_same_raw(decl, &format!("/** @deprecated */\n{decl}"));
    }
}

#[test]
fn u36_negative_number_init_is_any() {
    assert_same_raw(
        "export declare const a = -1;",
        "export declare const a = -2;",
    );
}

#[test]
fn u38_index_signatures_are_keyed_by_their_parameter() {
    let api = raw(&[(
        ENTRY,
        "export interface P { [k: string]: unknown; [k: number]: 1; }",
    )]);
    let properties = api["exports"]["P"]["properties"]
        .as_object()
        .expect("properties");
    assert_eq!(properties.keys().collect::<Vec<_>>(), ["k"]);
    assert_eq!(properties["k"]["indexType"], json!({ "type": "number" }));
}

#[test]
fn u39_static_and_instance_members_of_the_same_name_collide() {
    let api = raw(&[(
        ENTRY,
        "export declare class C { static readonly type: string; readonly type: number; }",
    )]);
    let properties = api["exports"]["C"]["properties"]
        .as_object()
        .expect("properties");
    assert_eq!(properties.keys().collect::<Vec<_>>(), ["type"]);
    assert_eq!(properties["type"]["value"], json!({ "type": "number" }));
}

#[test]
fn u39_a_classs_static_members_are_in_its_instance_type() {
    let api = raw(&[(
        ENTRY,
        "export declare class C { static s(): void; n: 2; }\n\
         export type O = Omit<C, 'n'>;\n\
         export interface I extends C { i: 3; }",
    )]);
    let omitted = &api["links"]["/index.d.ts:O"]["value"]["base"]["properties"];
    assert_eq!(
        omitted
            .as_object()
            .expect("properties")
            .keys()
            .collect::<Vec<_>>(),
        ["s"]
    );
    assert_eq!(omitted["s"]["static"], true);
    let extending = &api["exports"]["I"]["properties"];
    assert_eq!(
        extending
            .as_object()
            .expect("properties")
            .keys()
            .collect::<Vec<_>>(),
        ["i", "n", "s"]
    );
    assert_eq!(extending["s"]["static"], true);
}

// swc attaches same-line JSDoc as a trailing comment on the preceding token.
#[test]
fn u40_same_line_jsdoc_is_dropped() {
    assert_same_raw(
        "export interface I { /** @deprecated */ a: string; /** b */ b: string; }\n\
         export interface J {} /** k */ export interface K {}",
        "export interface I { a: string; b: string; }\n\
         export interface J {} export interface K {}",
    );
}

#[test]
fn u42_typeof_a_member_of_an_import_is_its_name() {
    let package = |t: &str| {
        let c = format!(
            "export declare class C {{ static x: {t}; }}\n\
             export declare const o: {{ a: {t} }};"
        );
        raw(&[
            (
                ENTRY,
                "import { C, o } from './c';\n\
                 export interface P { t: typeof C.x; u: typeof o.a; }",
            ),
            ("/c.d.ts", c.as_str()),
        ])
    };
    let base = package("'c'");
    let properties = &base["exports"]["P"]["properties"];
    assert_eq!(
        properties["t"]["value"],
        json!({ "type": "identifier", "name": "C.x" })
    );
    assert_eq!(
        properties["u"]["value"],
        json!({ "type": "identifier", "name": "o.a" })
    );
    assert_eq!(base, package("'d'"));
}

#[test]
fn u34_renamed_export_renames_a_declaration_exported_under_its_own_name() {
    let api = raw(&[(
        ENTRY,
        "export type B = { x: string };\nexport type { B as Alias };",
    )]);
    assert_eq!(api["links"]["/index.d.ts:B"]["name"], "Alias");
}

#[test]
fn u34_last_of_several_renamed_exports_names_a_declaration() {
    let api = raw(&[(
        ENTRY,
        "type B = { x: string };\nexport type { B as X, B as Y };",
    )]);
    assert_eq!(api["links"]["/index.d.ts:B"]["name"], "Y");
}

#[test]
fn u33_optional_method_change_is_lost() {
    assert_same_raw(
        "export interface I { m?(): void; }",
        "export interface I { m(): void; }",
    );
}

#[test]
fn u45_auto_accessor_is_dropped() {
    assert_same_raw(
        "export declare class C { accessor a: string; static accessor s: number; }",
        "export declare class C {}",
    );
}

#[test]
fn u46_class_merged_with_an_interface_keeps_only_its_last_declaration() {
    let class = "export declare class C { a: string; static s: number; }";
    let interface = "export interface C { b: number; }";
    for (code, kept) in [
        (format!("{class}\n{interface}"), vec!["b"]),
        (format!("{interface}\n{class}"), vec!["a", "s"]),
    ] {
        let api = raw(&[(ENTRY, code.as_str())]);
        let properties = api["exports"]["C"]["properties"]
            .as_object()
            .expect("properties")
            .keys()
            .collect::<Vec<_>>();
        assert_eq!(properties, kept, "{code}");
    }
}

#[test]
fn u47_typeof_a_member_of_a_later_declaration_is_its_name() {
    let api = raw(&[(
        ENTRY,
        "export declare class C { static x: number; y: typeof C.x; }\n\
         export interface I { d: typeof D.x; o: typeof o.a; }\n\
         export declare class D { static x: number; }\n\
         export declare const o: { a: string };",
    )]);
    let name = |name: &str| json!({ "type": "identifier", "name": name });
    assert_eq!(api["exports"]["C"]["properties"]["y"]["value"], name("C.x"));
    let properties = &api["exports"]["I"]["properties"];
    assert_eq!(properties["d"]["value"], name("D.x"));
    assert_eq!(properties["o"]["value"], name("o.a"));
}

#[test]
fn u48_enum_member_initializer_is_lost() {
    let src = |member: &str| {
        format!(
            "export declare enum E {{ A = 0, B = 1 }}\n\
             export declare class C {{ static readonly x = E.{member}; }}\n\
             export declare const k = E.{member};"
        )
    };
    assert_same_raw(&src("A"), &src("B"));
}
