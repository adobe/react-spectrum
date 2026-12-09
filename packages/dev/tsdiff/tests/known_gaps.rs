//! Tripwires for information that ts-doc loses at the pinned rev. Each test
//! pins today's lossy output, names the ts-doc gap (U1–U9, U14, U16–U23,
//! U25–U31, U33–U40, U42, U45–U48), and starts with its id in the tsdiff
//! accuracy review, or with the gap's id if the review has none. U32 has no
//! tripwire, since it aborts the process: `accuracy.rs` runs its cases in a
//! child process.
//!
//! When a ts-doc bump closes a gap, its test fails: move the case to
//! `accuracy.rs` as a test of the report. If `accuracy.rs` already has one,
//! ignored as "ts-doc bump: <gap>", delete the tripwire and un-ignore it.
//! f38 and f38b instead pin behavior that tsdiff relies on (U26): if one
//! fails, tsdiff must hide deprecated items itself.

mod common;

use common::{api_value, raw, ENTRY};
use serde_json::json;

/// Asserts that ts-doc's output doesn't tell `base` and `branch` apart.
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

/// The names that ts-doc exports from `files`, sorted.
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

/// Asserts that ts-doc panics on `source`.
#[track_caller]
fn assert_panics(source: &str) {
    let result = std::panic::catch_unwind(|| raw(&[(ENTRY, source)]));
    assert!(
        result.is_err(),
        "ts-doc no longer panics: drop the check in TsdiffGraph"
    );
}

/// U9: a type parameter of the export is replaced by its constraint.
#[test]
fn f08_generic_to_concrete_property_change_is_lost() {
    assert_same_raw(
        "export interface P<T extends object> { v: T; }",
        "export interface P<T extends object> { v: object; }",
    );
}

/// U3: type predicates become `any`.
#[test]
fn f09_type_predicate_change_is_lost() {
    assert_same_raw(
        "export declare function isA(x: unknown): x is string;",
        "export declare function isA(x: unknown): x is number;",
    );
}

/// U4: optional tuple elements become `any`.
#[test]
fn f10_tuple_optional_element_change_is_lost() {
    assert_same_raw(
        "export interface P { t: [string, number?]; }",
        "export interface P { t: [string, boolean?]; }",
    );
}

/// U4: rest tuple elements become `any`.
#[test]
fn f11_tuple_rest_element_change_is_lost() {
    assert_same_raw(
        "export interface P { t: [string, ...number[]]; }",
        "export interface P { t: [string, ...boolean[]]; }",
    );
}

/// U5: mapped types don't record the `?` modifier.
#[test]
fn f12_mapped_optional_modifier_change_is_lost() {
    assert_same_raw(
        "export interface P { m: { [K in 'a' | 'b']?: string }; }",
        "export interface P { m: { [K in 'a' | 'b']: string }; }",
    );
}

/// U6: properties don't record `readonly`.
#[test]
fn f13_readonly_property_change_is_lost() {
    assert_same_raw(
        "export interface P { readonly a: string; }",
        "export interface P { a: string; }",
    );
}

/// U7: `bigint` becomes `any`.
#[test]
fn f14a_bigint_becomes_any() {
    let output = raw(&[(ENTRY, "export interface P { n: bigint; }")]);
    assert_eq!(
        output.pointer("/exports/P/properties/n/value"),
        Some(&json!({ "type": "any" }))
    );
}

/// U8: `infer U` becomes `any`.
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

/// U1: a module that fails to parse loses its exports without an error.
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

/// U2: enums are left out of the exports. Worked around in tsdiff
/// (`graph::enums`); this pins ts-doc's own behavior.
#[test]
fn f18_enum_export_is_dropped() {
    let names = export_names(&[(
        ENTRY,
        "export declare enum E { A = 'a', B = 'b' }\nexport interface Ok { a: string; }",
    )]);
    assert_eq!(names, ["Ok"]);
}

/// U14: ts-doc keeps only the last signature of an overloaded function
/// (`define`, `parse.rs` ~75), so tsdiff renames the others and folds them
/// back together (`graph::rewrite`).
#[test]
fn f28_earlier_overload_change_is_lost() {
    assert_same_raw(
        "export declare function f(a: string): void;\nexport declare function f(a: number): void;",
        "export declare function f(a: boolean): void;\nexport declare function f(a: number): void;",
    );
}

/// U16: a namespace re-export (`export * as ns`) is dropped.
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

/// U16: an exported namespace import is an opaque identifier, so changes
/// inside the namespace are lost.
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

/// U16: an exported namespace declaration is dropped (`visit_export_decl`
/// has no `Decl::TsModule` arm).
#[test]
fn f29c_namespace_declaration_is_dropped() {
    let names = export_names(&[(
        ENTRY,
        "export declare namespace N { interface I { a: string; } }\n\
         export interface Ok { a: string; }",
    )]);
    assert_eq!(names, ["Ok"]);
}

/// U16: in a type, `C.A`, where a class `C` merges with a namespace that
/// declares a type `A`, reads as the class's static member `A`, not as the
/// namespace's type: ts-doc reads no namespace declaration, and finds `A`
/// among the class's members (`ToType for TsEntityName`, `ty.rs` ~1203). It
/// also keeps the member's modifiers, since that member's type is tsdiff's
/// modifiers marker (U31). This pins tsdiff's output; RSP has no such name.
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

/// U17: an `extends` base that isn't merged as an interface loses its type
/// arguments (`merge_interface` keeps the unwrapped base).
#[test]
fn f30_external_base_type_argument_change_is_lost() {
    assert_same_raw(
        "import {Base} from 'ext';\nexport interface P extends Base<string> { x: string; }",
        "import {Base} from 'ext';\nexport interface P extends Base<number> { x: string; }",
    );
}

/// U35: `Omit` or `Pick` of a type whose keys ts-doc can't find, such as one
/// it can't resolve, is named after that type (`merge::filter_keys` returns
/// the unwrapped type, which keeps the `Omit` arguments).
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

/// U18: for a component that ts-doc recognizes (a `JSX.Element` return), a
/// props alias is replaced by its value, which drops the alias's id, so the
/// component doesn't depend on the alias.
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

/// U19: an interface base is flattened into the interface that extends it
/// (`merge_interface`, `packager/merge.rs` ~14–55), which drops the base's id.
/// So tsdiff gives the interface a member that names its bases
/// (`graph::rewrite`), which the report names as its dependencies.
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

/// U37: `nodes` keeps the first version of a type it's given (`finish`,
/// `packager/mod.rs` ~313–323), and a generic base merged into an interface
/// is walked with that interface's type arguments, so the base's link has
/// them.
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

/// U20: `export *` brings in `default`, which TypeScript leaves out
/// (`ensure_processed`, `packager/mod.rs` ~121–130). TsdiffGraph's
/// flattening leaves it out.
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

/// U21: `ensure_processed` (`packager/mod.rs` ~88–133) caches a module's
/// `export *` merge while a cycle partner is still an empty placeholder, so
/// `b` loses `A` and so does the entry, which TypeScript exports as
/// `A, B, P`. TsdiffGraph's flattening keeps `A` (`graph_cycles.rs`).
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

/// U22: `export default` of an identifier is dropped (`parse.rs` has no
/// `ExportDefaultExpr` visitor).
#[test]
fn f35a_default_export_of_an_identifier_is_dropped() {
    let names = export_names(&[(
        ENTRY,
        "declare const x: number;\nexport default x;\nexport interface K { k: string; }",
    )]);
    assert_eq!(names, ["K"]);
}

/// U22: `export =` is dropped (`parse.rs` has no `TsExportAssignment`
/// visitor).
#[test]
fn f35b_export_assignment_is_dropped() {
    let output = raw(&[(ENTRY, "declare function f(a: string): void;\nexport = f;")]);
    assert_eq!(output["exports"], json!({}));
}

/// U23: a string literal type with a lone surrogate panics (`ty.rs:825`
/// unwraps `try_into_atom`). TsdiffGraph rejects the package instead.
#[test]
fn f36a_lone_surrogate_string_literal_panics() {
    assert_panics(r#"export type S = "\uD800";"#);
}

/// U23: a local `export {"a"}` panics (`parse.rs:288` is `unreachable!()`).
/// TsdiffGraph rejects the package instead.
#[test]
fn f36b_local_string_export_name_panics() {
    assert_panics(r#"export {"a"};"#);
}

/// U25: a declaration file without `export {…}`, `export *`, `export =` or
/// `export default` of an expression exports all of its top-level
/// declarations, as `@react-types/shared`'s `style.d.ts` does, but ts-doc only
/// exports the ones marked `export` (`visit_export_decl`, `parse.rs` ~180).
#[test]
fn f37_implicit_export_of_a_declaration_file_is_dropped() {
    let names = export_names(&[(
        ENTRY,
        "export interface S { s: string; }\ninterface T { t: string; }",
    )]);
    assert_eq!(names, ["S"]);
}

/// U26: `@deprecated` sets a member's access to private (`jsdoc.rs:111`).
/// tsdiff relies on this: it hides private members, so deprecating a member
/// reads as removing it.
#[test]
fn f38_deprecated_member_is_private() {
    let api = raw(&[(
        ENTRY,
        "export interface P {\n  /** @deprecated */\n  a?: string;\n}",
    )]);
    assert_eq!(api["exports"]["P"]["properties"]["a"]["access"], "private");
}

/// U26: a `@deprecated` interface is private too, and `add_docs` (`ty.rs`)
/// marks its own properties private. tsdiff relies on both: it hides private
/// exports and members, so deprecating the interface reads as removing it.
#[test]
fn f38b_deprecated_interface_hides_its_properties() {
    let api = raw(&[(
        ENTRY,
        "/** @deprecated */\nexport interface P {\n  a?: string;\n}",
    )]);
    assert_eq!(api["exports"]["P"]["access"], "private");
    assert_eq!(api["exports"]["P"]["properties"]["a"]["access"], "private");
}

/// U27: a const typed by an interface takes over the interface's node
/// (`VarDeclarator::to_type`, `ty.rs` ~597–608). The interface gets the
/// const's id, so references to it render as the const, and the const's
/// JSDoc applies to the interface too. So tsdiff types the const by a new
/// alias of the interface instead (`graph::rewrite`).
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

/// U27: a const typed by an alias leaves the alias's id alone, but the
/// const's JSDoc still applies to the alias. tsdiff works around this as for
/// f39.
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

/// U28: the declarations of an interface in one scope merge, but ts-doc keeps
/// only the last (`Context::define`, `parse.rs`), losing the earlier ones'
/// members and bases.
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

/// U27: a const typed by `typeof` a function gets the function's own node
/// (`VarDeclarator::to_type`, `ty.rs` ~597–608), so the const's JSDoc applies
/// to the function too: deprecating the const makes both private. So tsdiff
/// types the const by a new alias of `typeof a` instead (`graph::rewrite`),
/// whose copy of the function takes the const's JSDoc (`graph::synthetic`).
#[test]
fn u27_typeof_const_gives_its_function_its_docs() {
    let api = raw(&[(
        ENTRY,
        "export declare function a(x: string): void;\n\
         /** @deprecated */\nexport declare const b: typeof a;",
    )]);
    assert_eq!(api["exports"]["a"]["access"], "private");
}

/// U27: ts-doc doesn't declare a const typed by a type's name
/// (`Context::define`, `parse.rs` ~75), so an `export {…}` specifier of one
/// exports a name it can't resolve. So tsdiff links the export to the alias
/// it types the const by (`graph::rewrite`).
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

/// U29: ts-doc never reads an export specifier's JSDoc (`visit_named_export`,
/// `parse.rs` ~252), so tsdiff reads the access it gives the export itself
/// (`graph::rewrite`).
#[test]
fn u29_export_specifier_jsdoc_is_dropped() {
    let src = |doc: &str| {
        format!("declare function X(a: string): void;\nexport {{ {doc}X as Old, X as New }};")
    };
    assert_same_raw(&src(""), &src("/** @deprecated */ "));
}

/// U30: a class property's initializer becomes `any`: ts-doc reads only its
/// type annotation (`ToProperty for ClassProp`, `property.rs` ~214).
#[test]
fn u30_class_property_initializer_is_lost() {
    assert_same_raw(
        "export declare class C { static readonly t = 'a'; }",
        "export declare class C { static readonly t = 'b'; }",
    );
}

/// U31: a property's `static` is dropped: the packager writes `static` for
/// methods only (`walk_property`, `packager/mod.rs` ~619–640).
#[test]
fn u31_static_property_change_is_lost() {
    assert_same_raw(
        "export declare class C { static a: string; }",
        "export declare class C { a: string; }",
    );
}

/// U36: ts-doc keeps JSDoc only on a function, component, alias, interface
/// or object type (`Type::add_docs`, `ty.rs` ~274), so a const typed by
/// anything else, such as a primitive, a union or a generic like
/// `ForwardRefExoticComponent<P>`, or initialized by a literal, loses its
/// JSDoc. So tsdiff types such a const by a new alias of its type
/// (`graph::rewrite`).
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

/// U36: ts-doc reads a const initialized by a negative number as `any`
/// (`Expr::to_type`, `ty.rs` ~712), so tsdiff types it by an alias of the
/// number too.
#[test]
fn u36_negative_number_init_is_any() {
    assert_same_raw(
        "export declare const a = -1;",
        "export declare const a = -2;",
    );
}

/// U38: ts-doc keys an index signature by its parameter's name
/// (`ToProperty for TsIndexSignature`, `property.rs` ~194), so it collides
/// with a member or another index signature of that name, or loses to one in
/// a derived interface. So tsdiff renames each index signature's parameter
/// before ts-doc parses it, and keys it by its key type after
/// (`graph::rewrite`).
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

/// U39: ts-doc keys a class's members by name alone (`ToType for Class`,
/// `ty.rs` ~447), so of a static and an instance member of the same name
/// only the last is kept. Worked around in tsdiff (`graph::rewrite`); this
/// pins ts-doc's own behavior.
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

/// U39: an interface extending a class, and `Omit` of a class, get its static
/// members, which TypeScript leaves out of its instance type: the packager
/// merges and filters a class's members by key alone (`merge_interface` and
/// `filter_keys`, `packager/merge.rs` ~14 and ~79). tsdiff keys a static
/// member `static <name>`, so `Omit` never names one, but it keeps them.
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

/// U40: a JSDoc comment that follows a `{`, `;` or `}` on its line is dropped
/// with its tags: swc stores it as that token's trailing comment, and ts-doc
/// reads only a declaration's leading comments (`parse_jsdoc`, `jsdoc.rs`
/// ~33). Not worked around, since tsc writes each JSDoc comment on its own
/// line.
#[test]
fn u40_same_line_jsdoc_is_dropped() {
    assert_same_raw(
        "export interface I { /** @deprecated */ a: string; /** b */ b: string; }\n\
         export interface J {} /** k */ export interface K {}",
        "export interface I { a: string; b: string; }\n\
         export interface J {} export interface K {}",
    );
}

/// U42: `typeof a.b`, where `a` is imported, is the name `a.b`, with no link:
/// ts-doc resolves an import only when packaging, so while parsing,
/// `ToType for TsEntityName` (`ty.rs` ~1203) finds no member `b` of it. A
/// change to `b`'s type is lost unless the package exports `a`.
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

/// U34: a local `export { B as Alias }` names B's declaration `Alias`
/// (`visit_named_export`, `parse.rs` ~298), even when B is exported under its
/// own name too, so the last of the two exports names it. Worked around in
/// tsdiff, which exports such a type alias under its own name again, last
/// (`graph::own_name_exports`); this pins ts-doc's own behavior.
#[test]
fn u34_renamed_export_renames_a_declaration_exported_under_its_own_name() {
    let api = raw(&[(
        ENTRY,
        "export type B = { x: string };\nexport type { B as Alias };",
    )]);
    assert_eq!(api["links"]["/index.d.ts:B"]["name"], "Alias");
}

/// U34: of the names a declaration is exported under, if none is its own, the
/// last names it (`visit_named_export`, `parse.rs` ~298). Worked around in
/// tsdiff, which exports such a type alias again under the first of those
/// names in code-point order, last (`graph::own_name_exports`); this pins
/// ts-doc's own behavior.
#[test]
fn u34_last_of_several_renamed_exports_names_a_declaration() {
    let api = raw(&[(
        ENTRY,
        "type B = { x: string };\nexport type { B as X, B as Y };",
    )]);
    assert_eq!(api["links"]["/index.d.ts:B"]["name"], "Y");
}

/// U33: a method's `?` is dropped: the packager's method node has no
/// `optional` (`walk_property`, `packager/mod.rs` ~654–664). Worked around in
/// tsdiff (`graph::syntax`); this pins ts-doc's own behavior.
#[test]
fn u33_optional_method_change_is_lost() {
    assert_same_raw(
        "export interface I { m?(): void; }",
        "export interface I { m(): void; }",
    );
}

/// U45: an auto-accessor, as in `accessor a: string`, is dropped: `ToType for
/// Class` (`ty.rs` ~484–488) maps only properties, methods, index signatures
/// and constructors. Worked around in tsdiff (`graph::syntax`); this pins
/// ts-doc's own behavior.
#[test]
fn u45_auto_accessor_is_dropped() {
    assert_same_raw(
        "export declare class C { accessor a: string; static accessor s: number; }",
        "export declare class C {}",
    );
}

/// U46: of a class and an interface of the same name, which TypeScript merges,
/// only the last declaration is kept: `Context::define` (`parse.rs` ~75)
/// replaces the earlier one, as for U28, whose fix merges only interfaces.
/// Tripwire only: RSP has none.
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

/// U47: `typeof a.b` is the name `a.b`, with no link, where `a` is the class
/// whose body has it, or is declared later in the file: `ToType for
/// TsEntityName` (`ty.rs` ~1203) looks `b` up in `a` as it reads the use, and
/// `ToType for ClassDecl` (`ty.rs` ~420) reads a class's body before it
/// declares the class. Tripwire only: RSP has none.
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

/// U48: a class property or const initialized by an enum member is `any`:
/// ts-doc reads a class property's type annotation only (`ToProperty for
/// ClassProp`, `property.rs` ~214), and a member expression as `any` (`ToType
/// for Expr`, `ty.rs` ~734). Worked around in tsdiff (`graph::syntax`, and
/// `graph::rewrite` for a const); this pins ts-doc's own behavior.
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
