//! `export *` cycles: references resolved through them (U15), and the names
//! they merge.
//!
//! At ts-doc's pinned rev, `resolve_export` follows `export *` with no
//! resolve set, so a lookup that reaches a cycle's back-edge first overflows
//! the stack, which aborts the whole process. Each case therefore runs in a
//! child process: the test re-runs this binary filtered to itself, and the
//! child prints its outcome instead of asserting.

use std::io::Write;
use std::process::Command;

use serde_json::{json, Value};
use tempfile::TempDir;
use tsdiff::graph::{restore_parse_paths, GraphOptions, TsdiffGraph};

/// Set in a child process to the test it runs.
const CASE: &str = "TSDIFF_CYCLE_CASE";
const START: &str = "<<<tsdiff-cycle-outcome>>>";
const END: &str = "<<<end-tsdiff-cycle-outcome>>>";

const X: &str = "<root>/c.d.ts:X";
const C: (&str, &str) = ("c.d.ts", "export interface X { x: string; }");
const BACK_EDGE: (&str, &str) = ("b.d.ts", "export * from './a';");
const A_B_FIRST: (&str, &str) = ("a.d.ts", "export * from './b';\nexport * from './c';");
const A_C_FIRST: (&str, &str) = ("a.d.ts", "export * from './c';\nexport * from './b';");
const IMPORT_X: (&str, &str) = (
    "index.d.ts",
    "import { X } from './a';\nexport interface P { x: X }",
);
const RE_EXPORT_X: (&str, &str) = ("index.d.ts", "export { X } from './a';");

/// Writes `files` to a temp dir and packages its `index.d.ts`, as
/// `{exports, links, warnings}` with ids relative to `<root>`, or `{error}`.
fn outcome(files: &[(&str, &str)]) -> Value {
    let dir = TempDir::new().unwrap();
    let root = dir.path().canonicalize().unwrap();
    for (name, code) in files {
        std::fs::write(root.join(name), code).unwrap();
    }
    let graph = match TsdiffGraph::load(&root.join("index.d.ts"), &GraphOptions::default()) {
        Ok(graph) => graph,
        Err(error) => return json!({ "error": format!("{error:#}") }),
    };
    let packaged = serde_json::to_string(&ts_doc::package(&graph)).unwrap();
    let packaged = restore_parse_paths(&packaged).replace(root.to_str().unwrap(), "<root>");
    let mut outcome: Value = serde_json::from_str(&packaged).unwrap();
    outcome["warnings"] = json!(graph.warnings());
    outcome
}

/// [`outcome`], computed in a child process that runs only `test`, so a
/// stack overflow fails `test` rather than aborting the binary.
fn isolated(test: &str, files: &[(&str, &str)]) -> Value {
    if std::env::var(CASE).as_deref() == Ok(test) {
        println!("{START}{}{END}", outcome(files));
        std::io::stdout().flush().unwrap();
        std::process::exit(0);
    }
    let child = Command::new(std::env::current_exe().unwrap())
        .args([test, "--exact", "--nocapture", "--test-threads=1"])
        .env(CASE, test)
        .output()
        .unwrap();
    assert!(
        child.status.success(),
        "{test} crashed ({}):\n{}",
        child.status,
        String::from_utf8_lossy(&child.stderr)
    );
    let stdout = String::from_utf8_lossy(&child.stdout);
    let printed = stdout
        .split_once(START)
        .and_then(|(_, rest)| rest.split_once(END))
        .unwrap_or_else(|| panic!("{test} printed no outcome:\n{stdout}"))
        .0;
    serde_json::from_str(printed).unwrap()
}

fn assert_p_links_to_x(outcome: &Value) {
    assert_eq!(
        outcome["exports"]["P"]["properties"]["x"]["value"],
        json!({ "type": "link", "id": X }),
        "{outcome:#}"
    );
    assert_eq!(outcome["links"][X]["name"], "X", "{outcome:#}");
    assert_eq!(outcome["warnings"], json!([]), "{outcome:#}");
}

fn assert_exports_x(outcome: &Value) {
    assert_eq!(outcome["exports"]["X"]["id"], X, "{outcome:#}");
    assert_eq!(outcome["warnings"], json!([]), "{outcome:#}");
}

#[test]
fn import_through_cycle_b_first() {
    let outcome = isolated(
        "import_through_cycle_b_first",
        &[IMPORT_X, A_B_FIRST, BACK_EDGE, C],
    );
    assert_p_links_to_x(&outcome);
}

#[test]
fn import_through_cycle_c_first() {
    let outcome = isolated(
        "import_through_cycle_c_first",
        &[IMPORT_X, A_C_FIRST, BACK_EDGE, C],
    );
    assert_p_links_to_x(&outcome);
}

#[test]
fn missing_name_through_cycle() {
    let entry = (
        "index.d.ts",
        "import { Missing } from './a';\nexport interface P { m: Missing }",
    );
    let cycle = isolated(
        "missing_name_through_cycle",
        &[entry, ("a.d.ts", "export * from './b';"), BACK_EDGE],
    );
    let plain = outcome(&[entry, ("a.d.ts", "export {};")]);
    assert_eq!(
        cycle["exports"]["P"]["properties"]["m"]["value"],
        json!({ "type": "identifier", "name": "Missing" }),
        "{cycle:#}"
    );
    assert_eq!(cycle["exports"], plain["exports"]);
    assert_eq!(cycle["links"], plain["links"]);
    assert_eq!(
        cycle["warnings"],
        json!(["a.d.ts has no export `Missing`, which index.d.ts imports"])
    );
    assert_eq!(plain["warnings"], cycle["warnings"]);
}

#[test]
fn named_reexport_cycle() {
    let outcome = isolated(
        "named_reexport_cycle",
        &[
            RE_EXPORT_X,
            ("a.d.ts", "export { X } from './b';"),
            ("b.d.ts", "export { X } from './a';"),
        ],
    );
    assert_eq!(
        outcome["error"],
        "circular re-export: a.d.ts:X → b.d.ts:X → a.d.ts:X"
    );
}

#[test]
fn entry_named_reexport_through_cycle_b_first() {
    let outcome = isolated(
        "entry_named_reexport_through_cycle_b_first",
        &[RE_EXPORT_X, A_B_FIRST, BACK_EDGE, C],
    );
    assert_exports_x(&outcome);
}

#[test]
fn entry_named_reexport_through_cycle_c_first() {
    let outcome = isolated(
        "entry_named_reexport_through_cycle_c_first",
        &[RE_EXPORT_X, A_C_FIRST, BACK_EDGE, C],
    );
    assert_exports_x(&outcome);
}

#[test]
fn import_via_back_edge_module() {
    let entry = (
        "index.d.ts",
        "export * from './a';\nimport { X } from './b';\nexport interface P { x: X }",
    );
    let outcome = isolated(
        "import_via_back_edge_module",
        &[entry, A_C_FIRST, BACK_EDGE, C],
    );
    assert_p_links_to_x(&outcome);
    assert_exports_x(&outcome);
}

#[test]
fn plain_export_star_cycle() {
    let entry = ("index.d.ts", "export * from './a';");
    let outcome = isolated("plain_export_star_cycle", &[entry, A_B_FIRST, BACK_EDGE, C]);
    assert_exports_x(&outcome);
    assert_eq!(
        outcome["exports"].as_object().unwrap().len(),
        1,
        "{outcome:#}"
    );
}

/// ts-doc caches each module's `export *` merge. When resolving `A`
/// processes `a` first, `b` is cached while `a` is still an empty
/// placeholder, so on its own ts-doc drops `A` from the entry's
/// `export * from './b'`.
#[test]
fn export_star_into_cycle_after_an_import() {
    let entry = (
        "index.d.ts",
        "import { A } from './a';\nexport interface P { a: A }\nexport * from './b';",
    );
    let outcome = isolated(
        "export_star_into_cycle_after_an_import",
        &[
            entry,
            (
                "a.d.ts",
                "export * from './b';\nexport interface A { x: string }",
            ),
            (
                "b.d.ts",
                "export * from './a';\nexport interface B { y: string }",
            ),
        ],
    );
    let names: Vec<&str> = outcome["exports"]
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(names, ["A", "B", "P"], "{outcome:#}");
    assert_eq!(
        outcome["exports"]["P"]["properties"]["a"]["value"],
        json!({ "type": "link", "id": "<root>/a.d.ts:A" }),
        "{outcome:#}"
    );
    assert_eq!(outcome["warnings"], json!([]), "{outcome:#}");
}

#[test]
fn named_and_star_reexport_cycle() {
    let outcome = isolated(
        "named_and_star_reexport_cycle",
        &[
            RE_EXPORT_X,
            ("a.d.ts", "export { X } from './b';"),
            BACK_EDGE,
        ],
    );
    assert_eq!(
        outcome["error"],
        "circular re-export: a.d.ts:X → b.d.ts:X → a.d.ts:X"
    );
}

#[test]
fn u49_self_referential_function_return_type() {
    let outcome = isolated(
        "u49_self_referential_function_return_type",
        &[(
            "index.d.ts",
            "export declare function Decimal(n: string): Decimal;",
        )],
    );
    assert_eq!(
        outcome["exports"]["Decimal"]["return"],
        json!({ "type": "identifier", "name": "Decimal" }),
        "{outcome:#}"
    );
}

#[test]
fn u49_merged_class_and_self_referential_function() {
    let outcome = isolated(
        "u49_merged_class_and_self_referential_function",
        &[(
            "index.d.ts",
            "export declare class Decimal { value: number; }\nexport declare function Decimal(n: string): Decimal;",
        )],
    );
    assert_eq!(
        outcome["exports"]["Decimal"]["type"],
        json!("function"),
        "{outcome:#}"
    );
    assert_eq!(
        outcome["exports"]["Decimal"]["return"],
        json!({ "type": "identifier", "name": "Decimal" }),
        "{outcome:#}"
    );
}

#[test]
fn u49_merged_interface_and_type_predicate_function() {
    let outcome = isolated(
        "u49_merged_interface_and_type_predicate_function",
        &[(
            "index.d.ts",
            "export interface TAny { kind: string; }\nexport declare function TAny(schema: unknown): schema is TAny;",
        )],
    );
    assert_eq!(
        outcome["exports"]["TAny"]["type"],
        json!("function"),
        "{outcome:#}"
    );
    assert_eq!(
        outcome["exports"]["TAny"]["return"]["typeParameters"][1],
        json!({ "type": "identifier", "name": "TAny" }),
        "{outcome:#}"
    );
}

#[test]
fn u49_overloaded_self_referential_function() {
    let outcome = isolated(
        "u49_overloaded_self_referential_function",
        &[(
            "index.d.ts",
            "export declare function Decimal(n: string): Decimal;\nexport declare function Decimal(n: number): Decimal;",
        )],
    );
    let types = outcome["exports"]["Decimal"]["types"].as_array().unwrap();
    assert_eq!(types.len(), 2, "{outcome:#}");
    for sig in types {
        assert_eq!(sig["type"], json!("function"), "{outcome:#}");
        assert_eq!(
            sig["return"],
            json!({ "type": "identifier", "name": "Decimal" }),
            "{outcome:#}"
        );
    }
}

#[test]
fn u49_cross_file_mutually_recursive_functions() {
    let outcome = isolated(
        "u49_cross_file_mutually_recursive_functions",
        &[
            (
                "index.d.ts",
                "import { b } from './b';\nexport declare function a(): typeof b;",
            ),
            (
                "b.d.ts",
                "import { a } from './index';\nexport declare function b(): typeof a;",
            ),
        ],
    );
    assert_eq!(
        outcome["exports"]["a"]["return"]["type"],
        json!("function"),
        "{outcome:#}"
    );
    assert_eq!(
        outcome["exports"]["a"]["return"]["return"],
        json!({ "type": "identifier", "name": "a" }),
        "{outcome:#}"
    );
}

#[test]
fn u49_self_referential_const_object() {
    let outcome = isolated(
        "u49_self_referential_const_object",
        &[(
            "index.d.ts",
            "export declare const node: { self: typeof node };",
        )],
    );
    assert_eq!(
        outcome["exports"]["node"]["properties"]["self"]["value"],
        json!({ "type": "identifier", "name": "node" }),
        "{outcome:#}"
    );
}

#[test]
fn u49_cycle_through_interface_keeps_function_and_link() {
    let outcome = isolated(
        "u49_cycle_through_interface_keeps_function_and_link",
        &[(
            "index.d.ts",
            "export declare function makeNode(): Node;\nexport interface Node { make: typeof makeNode; }",
        )],
    );
    assert_eq!(
        outcome["exports"]["makeNode"]["return"],
        json!({ "type": "link", "id": "<root>/index.d.ts:Node" }),
        "{outcome:#}"
    );
    assert_eq!(
        outcome["exports"]["Node"]["properties"]["make"]["value"]["type"],
        json!("function"),
        "{outcome:#}"
    );
    assert_eq!(
        outcome["exports"]["Node"]["properties"]["make"]["value"]["return"],
        json!({ "type": "link", "id": "<root>/index.d.ts:Node" }),
        "{outcome:#}"
    );
}
