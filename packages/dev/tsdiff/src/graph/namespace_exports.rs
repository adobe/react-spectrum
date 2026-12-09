//! Namespace re-exports (U16).
//!
//! ts-doc ignores `export * as ns from "x"`. [`namespace_exports`] rewrites
//! each one as `import * as ns from "x"; export { ns };`, the same export,
//! which ts-doc reads as an exported namespace import, and the graph's
//! `namespaces` module follows.
//!
//! The rewrite declares `ns` in the file, so it's left as it is when `ns`
//! can't be a binding, as a reserved word or a string name can't, or when the
//! file names `ns` anywhere else, where the binding could clash with or
//! shadow another. Export coverage reports those.

use std::collections::HashMap;

use swc_core::common::Span;
use swc_core::ecma::ast::{
    EsReserved, ExportSpecifier, Ident, Module, ModuleDecl, ModuleExportName, ModuleItem,
};
use swc_core::ecma::atoms::Atom;
use swc_core::ecma::visit::{Visit, VisitWith};

/// The `import` and `export {…}` that replace each top-level
/// `export * as ns from "x"` in `module` that can be rewritten, by the
/// statement's span.
pub(super) fn namespace_exports(module: &Module) -> Vec<(Span, String)> {
    let mut names = Names::default();
    module.visit_with(&mut names);
    module
        .body
        .iter()
        .filter_map(|item| {
            let ModuleItem::ModuleDecl(ModuleDecl::ExportNamed(export)) = item else {
                return None;
            };
            let [ExportSpecifier::Namespace(specifier)] = export.specifiers.as_slice() else {
                return None;
            };
            let ModuleExportName::Ident(name) = &specifier.name else {
                return None;
            };
            let src = export.src.as_ref()?.raw.as_ref()?;
            let bindable = !name.is_reserved()
                && !name.is_reserved_in_strict_mode(true)
                && !name.is_reserved_in_strict_bind();
            if !bindable || names.0.get(&name.sym) != Some(&1) {
                return None;
            }
            let name = &name.sym;
            Some((
                export.span,
                format!("import * as {name} from {src}; export {{ {name} }};"),
            ))
        })
        .collect()
}

/// How many times a module names each identifier, the namespace's own name
/// included.
#[derive(Default)]
struct Names(HashMap<Atom, usize>);

impl Visit for Names {
    fn visit_ident(&mut self, ident: &Ident) {
        *self.0.entry(ident.sym.clone()).or_default() += 1;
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
    fn namespace_re_exports_become_exported_namespace_imports() {
        assert_eq!(
            rewrite("export * as ns from './b';\nexport type * as types from \"./c\""),
            "import * as ns from './b'; export { ns };\n\
             import * as types from \"./c\"; export { types };"
        );
    }

    #[test]
    fn names_that_can_be_bindings_are_rewritten() {
        for name in [
            "string",
            "type",
            "as",
            "from",
            "of",
            "async",
            "global",
            "undefined",
        ] {
            let code = format!("export * as {name} from './b';");
            assert_eq!(
                rewrite(&code),
                format!("import * as {name} from './b'; export {{ {name} }};")
            );
        }
    }

    #[test]
    fn other_namespace_re_exports_are_left_alone() {
        for code in [
            "export * as default from './b';",
            "export * as class from './b';",
            "export * as await from './b';",
            "export * as eval from './b';",
            "export * as 'a-b' from './b';",
            "export * as ns from './b';\nexport declare const x: ns.T;",
            "export * as ns from './b';\nexport interface I { ns: string; }",
            "export * as ns from './b';\nexport * as ns from './c';",
            "export * from './b';",
        ] {
            assert_eq!(rewrite(code), code);
        }
    }
}
