//! Export assignments of a name (U22).
//!
//! `export default x` and `export = x` export everything `x` names, as
//! `export { x as default }` does. ts-doc drops both, so
//! [`export_assignments`] rewrites each one of an identifier as that
//! `export {…}`. `export = x` becomes `export { x as "export=" }`, under
//! TypeScript's own name for the export, which export coverage uses too. A
//! file with `export =` can't have other exports, so the name is free.
//!
//! An assignment of a qualified name, `export = N.x`, stays as it is, and
//! export coverage reports it.

use swc_core::common::Span;
use swc_core::ecma::ast::{Expr, Module, ModuleDecl, ModuleItem};

/// The `export {…}` that replaces each top-level export assignment of an
/// identifier in `module`, by the assignment's span.
pub(super) fn export_assignments(module: &Module) -> Vec<(Span, String)> {
    module
        .body
        .iter()
        .filter_map(|item| {
            let (span, expr, exported) = match item {
                ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultExpr(default)) => {
                    (default.span, &default.expr, "default")
                }
                ModuleItem::ModuleDecl(ModuleDecl::TsExportAssignment(assignment)) => {
                    (assignment.span, &assignment.expr, "\"export=\"")
                }
                _ => return None,
            };
            let Expr::Ident(ident) = &**expr else {
                return None;
            };
            Some((span, format!("export {{ {} as {exported} }};", ident.sym)))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::super::rewrite::prepare;

    fn rewrite(code: &str) -> String {
        prepare("f.d.ts", code)
            .unwrap_or_else(|e| panic!("{e:#}"))
            .code
    }

    #[test]
    fn assignments_of_a_name_become_export_specifiers() {
        assert_eq!(
            rewrite("declare const x: number;\nexport default x;"),
            "declare const x: number;\nexport { x as default };"
        );
        assert_eq!(
            rewrite("declare function f(): void;\nexport = f\n"),
            "declare function f(): void;\nexport { f as \"export=\" };\n"
        );
    }

    #[test]
    fn other_assignments_are_left_alone() {
        for code in [
            "declare namespace N { const x: number; }\nexport default N.x;",
            "declare namespace N { const x: number; }\nexport = N.x;",
            "declare const x: number;\nexport default (x);",
            "declare module 'm' { const x: number; export = x; }",
            "export default interface I {}",
        ] {
            assert_eq!(rewrite(code), code);
        }
    }
}
