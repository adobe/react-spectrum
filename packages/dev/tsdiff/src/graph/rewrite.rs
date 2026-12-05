//! swc validation of declaration files, and the in-memory rewrites that make
//! ts-doc read them as TypeScript does.
//!
//! Each `import("x").A`, which ts-doc reads as `any`, becomes a binding from a
//! type-only import prepended to the file, so ts-doc follows it like any other
//! import. The binding is `A` when that name is free, and otherwise a reserved
//! name that [`restore_aliases`] maps back to `A` after parsing. The exception
//! is `import("x").JSX.Element` when `JSX` is taken: it becomes plain
//! `JSX.Element`, the text ts-doc recognizes components by.
//!
//! Implicitly exported declarations get `export` (the `implicit_exports`
//! module).
//!
//! Every edit is computed from one parse of the original text and applied
//! together, and the result is parsed again to check it.

use std::collections::HashSet;

use anyhow::{anyhow, Result};
use swc_core::common::{sync::Lrc, BytePos, FileName, SourceFile, SourceMap, Spanned};
use swc_core::ecma::ast::{
    ExportSpecifier, Ident, Module, ModuleExportName, NamedExport, Str, TsEntityName, TsImportType,
    TsTypeQuery, TsTypeQueryExpr,
};
use swc_core::ecma::atoms::Atom;
use swc_core::ecma::parser::{parse_file_as_module, Syntax, TsSyntax};
use swc_core::ecma::visit::{Visit, VisitWith};
use ts_doc::{Type, API};

use super::implicit_exports::implicit_exports;

const RESERVED_PREFIX: &str = "__tsdiff_import_";

/// A declaration file's text, ready for `ts_doc::parse`.
#[derive(Debug)]
pub struct Prepared {
    pub code: String,
    /// `(binding, imported name)` for each binding [`restore_aliases`] renames.
    pub aliases: Vec<(String, String)>,
    pub warnings: Vec<String>,
}

/// Validates a declaration file and rewrites it for ts-doc, as the module
/// docs describe. `display` names the file in messages.
///
/// Any syntax error fails, including one swc recovers from, because ts-doc
/// silently reads a file it can't parse as empty.
pub fn prepare(display: &str, code: &str) -> Result<Prepared> {
    let code = code.strip_prefix('\u{feff}').unwrap_or(code);
    let (file, module) = parse(display, code)?;
    let mut collector = Collector::default();
    module.visit_with(&mut collector);
    let position = |lo: BytePos| position(code, &file, lo);
    if !collector.invalid.is_empty() {
        return Err(located(display, collector.invalid, position));
    }
    let warnings = collector
        .unsupported
        .iter()
        .map(|(lo, form)| {
            format!(
                "{display}{}: {form} is not supported; ts-doc reads it as `any`",
                position(*lo)
            )
        })
        .collect();

    let mut edits = Edits::default();
    let (header, aliases) = import_types(collector.sites, &collector.idents, &file, &mut edits);
    for lo in implicit_exports(&module) {
        edits.insert(offset(&file, lo), Order::Export, "export ");
    }
    if edits.is_empty() {
        return Ok(Prepared {
            code: code.to_string(),
            aliases,
            warnings,
        });
    }

    let rewritten = edits.apply(code);
    let code = match header {
        Some(header) => format!("{header}\n{rewritten}"),
        None => rewritten,
    };
    parse(display, &code)
        .map_err(|e| anyhow!("rewriting {display} for ts-doc produced invalid code: {e:#}"))?;
    Ok(Prepared {
        code,
        aliases,
        warnings,
    })
}

/// Replaces each `import("x").A…` site with its binding. Returns the line of
/// imports that declare the bindings, unless there are no sites, and the
/// bindings [`restore_aliases`] renames.
fn import_types(
    mut sites: Vec<Site>,
    idents: &HashSet<Atom>,
    file: &SourceFile,
    edits: &mut Edits,
) -> (Option<String>, Vec<(String, String)>) {
    if sites.is_empty() {
        return (None, Vec::new());
    }
    sites.sort_by_key(|site| site.lo);
    let prefix = reserved_prefix(idents);
    let mut aliases: Vec<(String, String)> = Vec::new();
    let mut taken: HashSet<String> = HashSet::new();
    // (specifier, [(imported, binding)]) in first-use order.
    let mut imports: Vec<(&str, Vec<(&str, String)>)> = Vec::new();
    let mut bindings = Vec::with_capacity(sites.len());
    for site in &sites {
        let imported = site.imported.as_str();
        let index = match imports.iter().position(|(spec, _)| *spec == site.specifier) {
            Some(index) => index,
            None => {
                imports.push((&site.specifier, Vec::new()));
                imports.len() - 1
            }
        };
        let names = &mut imports[index].1;
        if let Some((_, binding)) = names.iter().find(|(name, _)| *name == imported) {
            bindings.push(binding.clone());
            continue;
        }
        let binding = if is_plain_type_name(imported, &prefix)
            && !idents.contains(&site.imported)
            && !taken.contains(imported)
        {
            imported.to_string()
        } else if site.jsx_element {
            // ts-doc keeps this text as a name unless the file's own `JSX`
            // has an `Element` member.
            bindings.push(imported.to_string());
            continue;
        } else {
            let alias = format!("{prefix}{}", aliases.len());
            aliases.push((alias.clone(), imported.to_string()));
            alias
        };
        taken.insert(binding.clone());
        names.push((imported, binding.clone()));
        bindings.push(binding);
    }

    for (site, binding) in sites.iter().zip(bindings) {
        edits.replace(offset(file, site.lo)..offset(file, site.hi), binding);
    }
    let header: Vec<String> = imports
        .iter()
        .filter(|(_, names)| !names.is_empty())
        .map(|(spec, names)| {
            let names: Vec<String> = names
                .iter()
                .map(|(imported, binding)| {
                    if imported == binding {
                        binding.clone()
                    } else {
                        format!("{imported} as {binding}")
                    }
                })
                .collect();
            let spec = serde_json::to_string(spec).expect("serializing a string");
            format!("import type {{ {} }} from {spec};", names.join(", "))
        })
        .collect();
    (Some(header.join(" ")), aliases)
}

/// Where an insertion goes among others at the same offset.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Order {
    Export,
    /// Replacements come after the insertions at their start.
    Replace,
}

/// Edits at byte offsets of a text, applied together.
#[derive(Default)]
struct Edits(Vec<Edit>);

struct Edit {
    lo: usize,
    hi: usize,
    order: Order,
    text: String,
}

impl Edits {
    fn insert(&mut self, at: usize, order: Order, text: impl Into<String>) {
        self.0.push(Edit {
            lo: at,
            hi: at,
            order,
            text: text.into(),
        });
    }

    fn replace(&mut self, range: std::ops::Range<usize>, text: impl Into<String>) {
        self.0.push(Edit {
            lo: range.start,
            hi: range.end,
            order: Order::Replace,
            text: text.into(),
        });
    }

    fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// `code` with every edit applied. Edits at the same offset keep the
    /// order they were added in within their [`Order`]. Replaced ranges
    /// don't overlap.
    fn apply(mut self, code: &str) -> String {
        self.0.sort_by_key(|edit| (edit.lo, edit.order));
        let mut out = String::with_capacity(code.len());
        let mut copied = 0;
        for edit in &self.0 {
            debug_assert!(edit.lo >= copied, "overlapping edits");
            out.push_str(&code[copied..edit.lo]);
            out.push_str(&edit.text);
            copied = edit.hi;
        }
        out.push_str(&code[copied..]);
        out
    }
}

/// Renames the reserved bindings [`prepare`] introduced back to the names
/// they import.
pub fn restore_aliases(api: &mut API, aliases: &[(String, String)]) {
    if aliases.is_empty() {
        return;
    }
    let rename = |name: &str| {
        aliases.iter().find_map(|(alias, imported)| {
            let rest = name.strip_prefix(alias.as_str())?;
            (rest.is_empty() || rest.starts_with('.')).then(|| format!("{imported}{rest}"))
        })
    };
    for ty in &mut api.types {
        match ty {
            // An unresolved reference is named by its local binding when it
            // has one, so drop the alias to fall back to the imported name.
            Type::Reference { local, .. } => {
                if local
                    .as_deref()
                    .is_some_and(|local| rename(local).is_some())
                {
                    *local = None;
                }
            }
            // `alias.B` stays a dotted identifier.
            Type::Identifier { name } => {
                if let Some(renamed) = rename(name) {
                    *name = renamed.into();
                }
            }
            _ => {}
        }
    }
}

fn parse(display: &str, code: &str) -> Result<(Lrc<SourceFile>, Module)> {
    let map = SourceMap::default();
    let file = map.new_source_file(
        Lrc::new(FileName::Custom(display.to_string())),
        code.to_string(),
    );
    let syntax = Syntax::Typescript(TsSyntax {
        dts: true,
        ..Default::default()
    });
    let mut errors = Vec::new();
    match parse_file_as_module(&file, syntax, Default::default(), None, &mut errors) {
        Ok(module) if errors.is_empty() => return Ok((file, module)),
        Ok(_) => {}
        Err(fatal) => errors.push(fatal),
    }
    let problems = errors
        .iter()
        .map(|error| (error.span().lo, error.kind().msg().into_owned()))
        .collect();
    Err(located(display, problems, |lo| position(code, &file, lo)))
}

/// The first problem in source order, located in `display`, with a count of
/// the rest.
fn located(
    display: &str,
    mut problems: Vec<(BytePos, String)>,
    position: impl Fn(BytePos) -> String,
) -> anyhow::Error {
    problems.sort_by_key(|(lo, _)| *lo);
    let (lo, message) = &problems[0];
    let more = match problems.len() - 1 {
        0 => String::new(),
        n => format!(" (and {n} more)"),
    };
    anyhow!("{display}{}: {message}{more}", position(*lo))
}

/// `:line:column` of `lo` in `code`, both 1-based, or nothing for a position
/// outside the file.
fn position(code: &str, file: &SourceFile, lo: BytePos) -> String {
    let Some(before) =
        lo.0.checked_sub(file.start_pos.0)
            .and_then(|offset| code.get(..offset as usize))
    else {
        return String::new();
    };
    let line = before.matches('\n').count() + 1;
    let column = before.rsplit('\n').next().unwrap_or("").chars().count() + 1;
    format!(":{line}:{column}")
}

fn offset(file: &SourceFile, pos: BytePos) -> usize {
    (pos.0 - file.start_pos.0) as usize
}

/// A prefix no identifier in the file starts with.
fn reserved_prefix(idents: &HashSet<Atom>) -> String {
    let mut prefix = RESERVED_PREFIX.to_string();
    while idents
        .iter()
        .any(|ident| ident.starts_with(prefix.as_str()))
    {
        prefix.insert(0, '_');
    }
    prefix
}

/// Whether `name` can be bound as is: an ASCII identifier that starts with an
/// uppercase letter, `_` or `$`, so it's never a keyword.
fn is_plain_type_name(name: &str, reserved_prefix: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_uppercase() || c == '_' || c == '$')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
        && !name.starts_with(reserved_prefix)
}

/// `import("x").A…`, replaced from `lo` to the end of `A`.
struct Site {
    lo: BytePos,
    hi: BytePos,
    specifier: String,
    imported: Atom,
    /// The whole qualifier is `JSX.Element`.
    jsx_element: bool,
}

#[derive(Default)]
struct Collector {
    idents: HashSet<Atom>,
    sites: Vec<Site>,
    unsupported: Vec<(BytePos, String)>,
    /// Input that would make ts-doc panic.
    invalid: Vec<(BytePos, String)>,
}

impl Visit for Collector {
    fn visit_ident(&mut self, ident: &Ident) {
        self.idents.insert(ident.sym.clone());
    }

    fn visit_str(&mut self, s: &Str) {
        if s.value.as_atom().is_none() {
            self.invalid
                .push((s.span.lo, "a string contains a lone surrogate".into()));
        }
    }

    fn visit_named_export(&mut self, export: &NamedExport) {
        if export.src.is_none() {
            for specifier in &export.specifiers {
                if let ExportSpecifier::Named(named) = specifier {
                    if let ModuleExportName::Str(name) = &named.orig {
                        self.invalid.push((
                            name.span.lo,
                            "a string can only name an export re-exported with `from`".into(),
                        ));
                    }
                }
            }
        }
        export.visit_children_with(self);
    }

    fn visit_ts_import_type(&mut self, import: &TsImportType) {
        self.visit_str(&import.arg);
        if let Some(specifier) = import.arg.value.as_atom() {
            match &import.qualifier {
                Some(qualifier) => {
                    let first = leftmost(qualifier);
                    self.sites.push(Site {
                        lo: import.span.lo,
                        hi: first.span.hi,
                        specifier: specifier.to_string(),
                        imported: first.sym.clone(),
                        jsx_element: is_jsx_element(qualifier),
                    });
                }
                None => self.unsupported.push((
                    import.span.lo,
                    format!("the module type `import({})`", quote(specifier)),
                )),
            }
        }
        // The qualifier names exports of the imported module, not bindings in
        // this file.
        import.type_args.visit_with(self);
    }

    fn visit_ts_type_query(&mut self, query: &TsTypeQuery) {
        let TsTypeQueryExpr::Import(import) = &query.expr_name else {
            query.visit_children_with(self);
            return;
        };
        self.visit_str(&import.arg);
        if let Some(specifier) = import.arg.value.as_atom() {
            self.unsupported.push((
                query.span.lo,
                format!("`typeof import({})`", quote(specifier)),
            ));
        }
        import.type_args.visit_with(self);
        query.type_args.visit_with(self);
    }
}

fn leftmost(name: &TsEntityName) -> &Ident {
    match name {
        TsEntityName::Ident(ident) => ident,
        TsEntityName::TsQualifiedName(qualified) => leftmost(&qualified.left),
    }
}

fn is_jsx_element(name: &TsEntityName) -> bool {
    matches!(name, TsEntityName::TsQualifiedName(qualified)
        if qualified.right.sym == "Element"
            && matches!(&qualified.left, TsEntityName::Ident(left) if left.sym == "JSX"))
}

fn quote(specifier: &str) -> String {
    serde_json::to_string(specifier).expect("serializing a string")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rewrite(code: &str) -> Prepared {
        prepare("f.d.ts", code).unwrap_or_else(|e| panic!("{e:#}"))
    }

    fn error(code: &str) -> String {
        format!("{:#}", prepare("f.d.ts", code).unwrap_err())
    }

    #[test]
    fn import_types_become_imported_bindings() {
        let prepared = rewrite(
            "export type A = import(\"./x\").Foo;\nexport type B = import('./x').Foo | import(\"y\").Bar;",
        );
        assert_eq!(
            prepared.code,
            "import type { Foo } from \"./x\"; import type { Bar } from \"y\";\n\
             export type A = Foo;\nexport type B = Foo | Bar;"
        );
        assert!(prepared.aliases.is_empty());
        assert!(prepared.warnings.is_empty());
    }

    #[test]
    fn nested_names_and_type_arguments_are_kept() {
        let prepared = rewrite(
            "export declare function f(): import(\"react\").JSX.Element;\n\
             export type C = import(\"./x\").Box.Inner<import(\"./y\").Item<string>, T>;",
        );
        assert_eq!(
            prepared.code,
            "import type { JSX } from \"react\"; import type { Box } from \"./x\"; import type { Item } from \"./y\";\n\
             export declare function f(): JSX.Element;\n\
             export type C = Box.Inner<Item<string>, T>;"
        );
    }

    #[test]
    fn taken_names_get_reserved_bindings() {
        let prepared = rewrite(
            "import * as React from 'react';\n\
             interface Foo {}\n\
             declare const __tsdiff_import_x: string;\n\
             export type A = import(\"./x\").Foo | import(\"./y\").Foo | import(\"react\").React;\n\
             export type B = import(\"./x\").Foo | import(\"./x\").default | import(\"./x\").lower;",
        );
        assert_eq!(
            prepared.code.lines().next().unwrap(),
            "import type { Foo as ___tsdiff_import_0, default as ___tsdiff_import_3, lower as ___tsdiff_import_4 } from \"./x\"; \
             import type { Foo as ___tsdiff_import_1 } from \"./y\"; \
             import type { React as ___tsdiff_import_2 } from \"react\";"
        );
        assert!(prepared.code.ends_with(
            "export type A = ___tsdiff_import_0 | ___tsdiff_import_1 | ___tsdiff_import_2;\n\
             export type B = ___tsdiff_import_0 | ___tsdiff_import_3 | ___tsdiff_import_4;"
        ));
        assert_eq!(
            prepared.aliases,
            [
                ("___tsdiff_import_0", "Foo"),
                ("___tsdiff_import_1", "Foo"),
                ("___tsdiff_import_2", "React"),
                ("___tsdiff_import_3", "default"),
                ("___tsdiff_import_4", "lower"),
            ]
            .map(|(a, b)| (a.to_string(), b.to_string()))
        );
    }

    #[test]
    fn comments_and_strings_are_untouched() {
        let code = "/** Returns `import(\"react\").ReactNode`. */\n\
                    export type S = 'import(\"react\").ReactNode';\n\
                    // import(\"react\").X\n\
                    export type T = import(\"react\").ReactNode;";
        let prepared = rewrite(code);
        assert_eq!(
            prepared.code,
            "import type { ReactNode } from \"react\";\n\
             /** Returns `import(\"react\").ReactNode`. */\n\
             export type S = 'import(\"react\").ReactNode';\n\
             // import(\"react\").X\n\
             export type T = ReactNode;"
        );
    }

    #[test]
    fn unsupported_forms_are_reported_and_left_alone() {
        let code = "export type A = typeof import(\"./x\");\nexport type B =\n  import('./x');";
        let prepared = rewrite(code);
        assert_eq!(prepared.code, code);
        assert_eq!(
            prepared.warnings,
            [
                "f.d.ts:1:17: `typeof import(\"./x\")` is not supported; ts-doc reads it as `any`",
                "f.d.ts:3:3: the module type `import(\"./x\")` is not supported; ts-doc reads it as `any`",
            ]
        );
    }

    #[test]
    fn a_byte_order_mark_is_dropped() {
        let prepared = rewrite("\u{feff}export type A = import(\"./x\").Foo;");
        assert_eq!(
            prepared.code,
            "import type { Foo } from \"./x\";\nexport type A = Foo;"
        );
    }

    #[test]
    fn syntax_errors_fail_with_their_location() {
        let error =
            error("export declare function f(): void;\nexport declare function g(: string): void;");
        assert!(
            error.starts_with("f.d.ts:2:27: Unexpected token `:`."),
            "{error}"
        );
    }

    #[test]
    fn recovered_syntax_errors_fail_too() {
        let code =
            "export declare function f(): void;\nexport declare function g(): void { return; }";
        assert!(
            !ts_doc::parse(std::path::Path::new("/f.d.ts"), code.to_string())
                .exports
                .is_empty()
        );
        assert_eq!(
            error(code),
            "f.d.ts:2:35: An implementation cannot be declared in ambient contexts"
        );
    }

    #[test]
    fn input_ts_doc_would_panic_on_is_rejected() {
        assert_eq!(
            error("export type S = \"\\uD800\";"),
            "f.d.ts:1:17: a string contains a lone surrogate"
        );
        assert_eq!(
            error("import { A } from \"\\uDC00\";\nexport type B = A;"),
            "f.d.ts:1:19: a string contains a lone surrogate"
        );
        assert!(error("declare const a: string;\nexport { \"a\" };").starts_with("f.d.ts:2:10: "));
    }

    #[test]
    fn an_empty_module_is_valid() {
        assert_eq!(rewrite("export {};").code, "export {};");
        assert_eq!(rewrite("// nothing\n").code, "// nothing\n");
    }

    #[test]
    fn aliases_are_restored_after_parsing() {
        let prepared = rewrite(
            "declare const Box: unknown;\n\
             export type C = import(\"./x\").Box.Inner;\n\
             export type R = import(\"./x\").Box;",
        );
        let mut api = ts_doc::parse(std::path::Path::new("/f.d.ts"), prepared.code);
        restore_aliases(&mut api, &prepared.aliases);
        let names: Vec<String> = api
            .types
            .iter()
            .filter_map(|ty| match ty {
                Type::Identifier { name } => Some(name.to_string()),
                Type::Reference {
                    imported, local, ..
                } => Some(format!("ref {imported:?} {local:?}")),
                _ => None,
            })
            .collect();
        assert!(names.contains(&"Box.Inner".to_string()), "{names:?}");
        assert!(
            names.contains(&"ref Some(\"Box\") None".to_string()),
            "{names:?}"
        );
        assert!(
            !names.iter().any(|name| name.contains(RESERVED_PREFIX)),
            "{names:?}"
        );
    }
}
