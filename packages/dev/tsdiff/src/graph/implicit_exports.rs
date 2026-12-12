//! Implicitly exported declarations (U25).
//!
//! A declaration file that is a module and has no `export {…}`, `export *`,
//! `export =` or `export default <expression>` exports every top-level
//! declaration, with or without `export` (TypeScript's
//! `setExportContextFlag`). ts-doc only exports declarations marked `export`,
//! so [`implicit_exports`] finds where to add it.
//!
//! A file is a module when it has an import or an export, as TypeScript's
//! `isExternalModule` decides: `import("x")` types and `export as namespace`
//! don't count, and neither does `import X = N.Q`. Imports, `declare module
//! "x"`, `declare global` and everything inside them stay as they are.

use swc_core::common::{BytePos, Spanned};
use swc_core::ecma::ast::{Decl, Module, ModuleDecl, ModuleItem, Stmt, TsModuleName, TsModuleRef};

/// Where `export ` goes before each implicitly exported declaration of
/// `module`, in source order.
pub(super) fn implicit_exports(module: &Module) -> Vec<BytePos> {
    if !is_module(module) || has_export_declarations(module) {
        return Vec::new();
    }
    module
        .body
        .iter()
        .filter_map(|item| match item {
            ModuleItem::Stmt(Stmt::Decl(decl)) if is_exportable(decl) => Some(decl.span().lo),
            _ => None,
        })
        .collect()
}

fn is_module(module: &Module) -> bool {
    module.body.iter().any(|item| match item {
        ModuleItem::ModuleDecl(ModuleDecl::TsImportEquals(import)) => {
            import.is_export || matches!(import.module_ref, TsModuleRef::TsExternalModuleRef(_))
        }
        ModuleItem::ModuleDecl(ModuleDecl::TsNamespaceExport(_)) => false,
        ModuleItem::ModuleDecl(_) => true,
        ModuleItem::Stmt(_) => false,
    })
}

fn has_export_declarations(module: &Module) -> bool {
    module.body.iter().any(|item| {
        matches!(
            item,
            ModuleItem::ModuleDecl(
                ModuleDecl::ExportNamed(_)
                    | ModuleDecl::ExportAll(_)
                    | ModuleDecl::TsExportAssignment(_)
                    | ModuleDecl::ExportDefaultExpr(_)
            )
        )
    })
}

fn is_exportable(decl: &Decl) -> bool {
    match decl {
        Decl::Class(_)
        | Decl::Fn(_)
        | Decl::Var(_)
        | Decl::TsInterface(_)
        | Decl::TsTypeAlias(_)
        | Decl::TsEnum(_) => true,
        Decl::TsModule(module) => !module.global && matches!(module.id, TsModuleName::Ident(_)),
        Decl::Using(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::super::rewrite::prepare;

    fn rewrite(code: &str) -> String {
        prepare("f.d.ts", code, 0)
            .unwrap_or_else(|e| panic!("{e:#}"))
            .code
    }

    #[test]
    fn every_kind_of_top_level_declaration_is_exported() {
        let code = "import { R } from './r';\n\
                    /** Docs. */\n\
                    interface I { r: R }\n\
                    declare interface J {}\n\
                    type T = I;\n\
                    declare type U = I;\n\
                    declare const c: I[], d: string;\n\
                    declare let l: number;\n\
                    declare var v: number;\n\
                    declare function f(a: string): void;\n\
                    declare function f(a: number): void;\n\
                    declare class C {}\n\
                    declare abstract class A {}\n\
                    declare enum E { A }\n\
                    declare const enum K { A }\n\
                    declare namespace N { const n: number; }\n\
                    declare module M { const m: number; }\n\
                    export interface X {}";
        assert_eq!(
            rewrite(code),
            "import { R } from './r';\n\
             /** Docs. */\n\
             export interface I { r: R }\n\
             export declare interface J {}\n\
             export type T = I;\n\
             export declare type U = I;\n\
             export declare const c: I[], d: string;\n\
             export declare let l: number;\n\
             export declare var v: number;\n\
             export declare function __tsdiff_overload_0(a: string): void;\n\
             export declare function f(a: number): void;\n\
             export declare class C {}\n\
             export declare abstract class A {}\n\
             export declare interface E { __tsdiff_syntax_enum: __tsdiff_syntax_enum<\"enum\">; \
             A: __tsdiff_syntax_member<\"E\", \"A\"> }\n\
             export declare interface K { __tsdiff_syntax_enum: __tsdiff_syntax_enum<\"const\">; \
             A: __tsdiff_syntax_member<\"K\", \"A\"> }\n\
             export declare namespace N { const n: number; }\n\
             export declare module M { const m: number; }\n\
             export interface X {}\n\
             type __tsdiff_overload_s1 = [typeof __tsdiff_overload_0, typeof f];"
        );
    }

    #[test]
    fn export_default_declarations_keep_implicit_exports() {
        assert_eq!(
            rewrite("export default interface D {}\ninterface R {}"),
            "export default interface D {}\nexport interface R {}"
        );
        assert_eq!(
            rewrite("export default function f(): void;\ninterface R {}"),
            "export default function f(): void;\nexport interface R {}"
        );
    }

    #[test]
    fn export_declarations_and_assignments_turn_implicit_exports_off() {
        for export in [
            "export {};",
            "export { R as S };",
            "export { X } from './x';",
            "export * from './x';",
            "export * as ns from './x';",
            "export = R;",
            "export default R;",
        ] {
            let head = "import { X } from './x';\ninterface R {}\n";
            assert!(
                rewrite(&format!("{head}{export}")).starts_with(head),
                "{export}"
            );
        }
    }

    #[test]
    fn scripts_are_left_alone() {
        for code in [
            "interface R {}\ndeclare const r: R;",
            // `import()` types don't make a file a module.
            "interface R { x: import('./x').X }",
            "declare namespace N { interface Q {} }\nimport X = N.Q;\ninterface R { x: X }",
            "interface R {}\nexport as namespace Lib;",
        ] {
            assert!(!rewrite(code).contains("export interface R"), "{code}");
        }
    }

    #[test]
    fn imports_and_module_blocks_are_not_exported() {
        let code = "import { A } from './a';\n\
                    import X = N.Q;\n\
                    import Y = require('./y');\n\
                    declare module './other' { interface O {} }\n\
                    declare module 'pkg' { interface P {} }\n\
                    declare global { interface G {} }\n\
                    declare namespace N { interface Q {} }";
        assert_eq!(
            rewrite(code),
            "import { A } from './a';\n\
             import X = N.Q;\n\
             import Y = require('./y');\n\
             declare module './other' { interface O {} }\n\
             declare module 'pkg' { interface P {} }\n\
             declare global { interface G {} }\n\
             export declare namespace N { interface Q {} }"
        );
    }

    #[test]
    fn an_import_equals_require_makes_a_module() {
        assert_eq!(
            rewrite("import Y = require('./y');\ninterface R {}"),
            "import Y = require('./y');\nexport interface R {}"
        );
        assert_eq!(
            rewrite("export import Z = N.Q;\ndeclare namespace N { interface Q {} }"),
            "export import Z = N.Q;\nexport declare namespace N { interface Q {} }"
        );
    }

    #[test]
    fn files_are_classified_before_import_types_are_rewritten() {
        assert_eq!(
            rewrite("export type A = import('./x').X;\ninterface R {}"),
            "import type { X } from \"./x\";\nexport type A = X;\nexport interface R {}"
        );
        // The header that replaces `import()` doesn't make a script a module.
        assert_eq!(
            rewrite("interface R { x: import('./x').X }"),
            "import type { X } from \"./x\";\ninterface R { x: X }"
        );
    }
}
