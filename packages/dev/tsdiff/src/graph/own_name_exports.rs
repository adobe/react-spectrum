//! Type aliases exported under their own name and renamed (U34).
//!
//! ts-doc names a declaration after each local `export {…}` specifier that
//! exports it, so the last of them names it, even when the declaration is
//! also exported under its own name. For a type alias `B` that
//! `export { B as Y }` exports too, the report then shows `B` as a reference,
//! `B: B`, with its body under `Y`, and adding, removing or reordering the
//! renamed export reports `B` as changed. The `export {…}` that the
//! `export_assignments` module writes for `export default B` or
//! `export = B` renames `B` the same way.
//!
//! [`own_name_exports`] exports each such alias under its own name again, in
//! an `export {…}` at the end of the file, so the last name ts-doc gives it is
//! its own. ts-doc keeps an export where it first exported it, so `api.json`
//! has the same exports, in the same order.
//!
//! Only a type alias that no other top-level statement declares or imports
//! is exported again. ts-doc's renaming doesn't change how the report shows
//! an interface, class or function, or an enum, which the `enums` module
//! rewrites as an interface. Exporting an enum that module leaves alone
//! again would add it, as ts-doc leaves it out, and exporting a const, or a
//! name with more than one declaration, again can change what ts-doc exports
//! under the name. An alias exported only under other names keeps the last
//! of them.
//!
//! The declarations that U25 exports implicitly are never renamed too: a
//! file with `export {…}`, `export default B` or `export = B` exports only
//! what it marks.

use std::collections::{HashMap, HashSet};

use swc_core::ecma::ast::{
    Decl, DefaultDecl, ExportDecl, ExportSpecifier, ImportSpecifier, Module, ModuleDecl,
    ModuleExportName, ModuleItem, Pat, Stmt, TsModuleName,
};
use swc_core::ecma::atoms::Atom;

use super::export_assignments::assigned_ident;

/// The `export {…}` to append to `code`, the text of `module`, that exports
/// each type alias the module docs describe under its own name again, in
/// declaration order, or `None` if there's no such alias. It starts on a new
/// line, since a declaration file often ends with a `//# sourceMappingURL`
/// comment and no newline.
pub(super) fn own_name_exports(module: &Module, code: &str) -> Option<String> {
    let mut declarations = HashMap::<&Atom, usize>::new();
    let mut own_name = HashSet::new();
    let mut renamed = HashSet::new();
    for item in &module.body {
        for name in declared_names(item) {
            *declarations.entry(name).or_default() += 1;
        }
        match item {
            ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl {
                decl: Decl::TsTypeAlias(alias),
                ..
            })) => {
                own_name.insert(&alias.id.sym);
            }
            ModuleItem::ModuleDecl(ModuleDecl::ExportNamed(named)) if named.src.is_none() => {
                for specifier in &named.specifiers {
                    let ExportSpecifier::Named(specifier) = specifier else {
                        continue;
                    };
                    let ModuleExportName::Ident(orig) = &specifier.orig else {
                        continue;
                    };
                    let exported = specifier.exported.as_ref().map(ModuleExportName::atom);
                    if exported.is_none_or(|exported| *exported == orig.sym) {
                        own_name.insert(&orig.sym);
                    } else {
                        renamed.insert(&orig.sym);
                    }
                }
            }
            _ => {
                if let Some((_, ident, _)) = assigned_ident(item) {
                    renamed.insert(&ident.sym);
                }
            }
        }
    }

    let names: Vec<&str> = module
        .body
        .iter()
        .filter_map(|item| match item {
            ModuleItem::Stmt(Stmt::Decl(Decl::TsTypeAlias(alias)))
            | ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl {
                decl: Decl::TsTypeAlias(alias),
                ..
            })) => Some(&alias.id.sym),
            _ => None,
        })
        .filter(|name| declarations[name] == 1 && own_name.contains(name) && renamed.contains(name))
        .map(|name| name.as_str())
        .collect();
    if names.is_empty() {
        return None;
    }
    let export = format!("export {{ {} }};", names.join(", "));
    Some(if code.ends_with('\n') {
        format!("{export}\n")
    } else {
        format!("\n{export}")
    })
}

/// The names a top-level item declares, or imports.
fn declared_names(item: &ModuleItem) -> Vec<&Atom> {
    match item {
        ModuleItem::Stmt(Stmt::Decl(decl))
        | ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl { decl, .. })) => match decl {
            Decl::Class(class) => vec![&class.ident.sym],
            Decl::Fn(function) => vec![&function.ident.sym],
            Decl::Var(var) => var
                .decls
                .iter()
                .filter_map(|declarator| match &declarator.name {
                    Pat::Ident(binding) => Some(&binding.id.sym),
                    _ => None,
                })
                .collect(),
            Decl::TsInterface(interface) => vec![&interface.id.sym],
            Decl::TsTypeAlias(alias) => vec![&alias.id.sym],
            Decl::TsEnum(enumeration) => vec![&enumeration.id.sym],
            Decl::TsModule(namespace) => match &namespace.id {
                TsModuleName::Ident(id) => vec![&id.sym],
                TsModuleName::Str(_) => Vec::new(),
            },
            Decl::Using(_) => Vec::new(),
        },
        ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(default)) => match &default.decl {
            DefaultDecl::Class(class) => class.ident.iter().map(|id| &id.sym).collect(),
            DefaultDecl::Fn(function) => function.ident.iter().map(|id| &id.sym).collect(),
            DefaultDecl::TsInterfaceDecl(interface) => vec![&interface.id.sym],
        },
        ModuleItem::ModuleDecl(ModuleDecl::Import(import)) => import
            .specifiers
            .iter()
            .map(|specifier| match specifier {
                ImportSpecifier::Named(specifier) => &specifier.local.sym,
                ImportSpecifier::Default(specifier) => &specifier.local.sym,
                ImportSpecifier::Namespace(specifier) => &specifier.local.sym,
            })
            .collect(),
        ModuleItem::ModuleDecl(ModuleDecl::TsImportEquals(import)) => vec![&import.id.sym],
        _ => Vec::new(),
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
    fn an_alias_exported_under_its_own_name_and_renamed_is_exported_again() {
        for code in [
            "export type B = { x: string };\nexport type { B as Alias };\n",
            "type B = { x: string };\nexport { B as Alias, B };\n",
            "type B = { x: string };\nexport { B as B, B as \"Alias\" };\n",
        ] {
            assert_eq!(rewrite(code), format!("{code}export {{ B }};\n"));
        }
        assert_eq!(
            rewrite("export type C = 1;\nexport type B = 2;\nexport { B as X, C as Y };\n"),
            "export type C = 1;\nexport type B = 2;\nexport { B as X, C as Y };\n\
             export { C, B };\n"
        );
    }

    #[test]
    fn export_assignments_rename_an_alias() {
        assert_eq!(
            rewrite("export type B = 1;\nexport default B;\n"),
            "export type B = 1;\nexport { B as default };\nexport { B };\n"
        );
        assert_eq!(
            rewrite("export type B = 1;\nexport = B;"),
            "export type B = 1;\nexport { B as \"export=\" };\nexport { B };"
        );
    }

    #[test]
    fn the_export_goes_on_a_new_line() {
        assert_eq!(
            rewrite("export type B = 1;\nexport { B as A };\n//# sourceMappingURL=f.d.ts.map"),
            "export type B = 1;\nexport { B as A };\n//# sourceMappingURL=f.d.ts.map\n\
             export { B };"
        );
        // After the `>` of a marker that ends the file.
        let code = rewrite(
            "export type B = 1;\nexport { B as A };\n\
             export declare function f(x: unknown): x is string",
        );
        assert!(code.ends_with(" string> \nexport { B };"), "{code}");
    }

    #[test]
    fn other_exports_are_left_alone() {
        for code in [
            // Exported only renamed.
            "type B = 1;\nexport { B as X, B as Y };\n",
            // Not a type alias.
            "export interface B {}\nexport { B as A };\n",
            "export declare class B {}\nexport { B as A };\n",
            "export declare function B(): void;\nexport { B as A };\n",
            "export declare const B: number;\nexport { B as A };\n",
            "import { B } from './b';\nexport { B, B as A };\n",
            // Declared more than once.
            "export type B = 1;\nexport declare const B: number;\nexport { B as A };\n",
            "export type B = 1;\nexport declare namespace B { const x: number; }\n\
             export { B as A };\n",
            // Not renamed: the specifier exports another module's `B`, and
            // ts-doc drops the assignment, which `export_assignments` leaves
            // alone.
            "export type B = 1;\nexport { B as A } from './b';\n",
            "export type B = 1;\nexport default (B);\n",
        ] {
            assert_eq!(rewrite(code), code);
        }
        // An enum, which the `enums` module rewrites as an interface.
        let code = rewrite("export declare enum B { A }\nexport { B as A };\n");
        assert!(code.ends_with("> }\nexport { B as A };\n"), "{code}");
    }
}
