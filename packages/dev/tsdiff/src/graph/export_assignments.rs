//! Rewrites identifier `export default x` and `export = x` into `export { ... }` specifiers for ts-doc.

use swc_core::common::comments::{Comments, SingleThreadedComments};
use swc_core::common::Span;
use swc_core::ecma::ast::{Expr, Ident, Module, ModuleDecl, ModuleItem};
use swc_core::ecma::atoms::Atom;

use super::rewrite::jsdoc_access;

pub(super) struct Assignment {
    pub span: Span,
    pub text: String,
    /// `(export, access)` when JSDoc marks the assignment private or protected (ts-doc ignores JSDoc on `export { ... }`).
    pub access: Option<(Atom, Atom)>,
}

pub(super) fn export_assignments(
    module: &Module,
    comments: &SingleThreadedComments,
) -> Vec<Assignment> {
    module
        .body
        .iter()
        .filter_map(|item| {
            let (span, ident, export) = assigned_ident(item)?;
            let exported = match export {
                "export=" => "\"export=\"",
                export => export,
            };
            let jsdoc = comments.get_leading(span.lo).unwrap_or_default();
            let access = jsdoc_access(&jsdoc)
                .filter(|access| access == "private" || access == "protected")
                .map(|access| (Atom::from(export), access));
            Some(Assignment {
                span,
                text: format!("export {{ {} as {exported} }};", ident.sym),
                access,
            })
        })
        .collect()
}

pub(super) fn assigned_ident(item: &ModuleItem) -> Option<(Span, &Ident, &'static str)> {
    let (span, expr, export) = match item {
        ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultExpr(default)) => {
            (default.span, &default.expr, "default")
        }
        ModuleItem::ModuleDecl(ModuleDecl::TsExportAssignment(assignment)) => {
            (assignment.span, &assignment.expr, "export=")
        }
        _ => return None,
    };
    match &**expr {
        Expr::Ident(ident) => Some((span, ident, export)),
        _ => None,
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
