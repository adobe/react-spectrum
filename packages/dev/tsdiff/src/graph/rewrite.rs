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
//! Each const typed by another type's plain name, as in `declare const x: T`
//! or `declare const x: import("y").T`, is typed by a new alias of `T`
//! instead: ts-doc would otherwise give an interface, class or component `T`
//! the const's id and name, and the const's JSDoc. The alias takes the
//! const's JSDoc, and the graph's `synthetic` module removes it from ts-doc's
//! output. Only top-level consts are rewritten, and a const named like its
//! type keeps it.
//!
//! Implicitly exported declarations get `export` (the `implicit_exports`
//! module), `export default x` and `export = x` become `export {…}`, with the
//! access their JSDoc gives the export (the `export_assignments` module), and
//! `export * as ns from "x"` becomes an exported namespace import (the
//! `namespace_exports` module).
//!
//! The type syntax ts-doc reads as `any`, such as a type predicate or a
//! tuple's optional element, and a mapped type's `?`, which it drops, are
//! wrapped in references to markers, names the file doesn't use, which
//! carry the syntax through ts-doc (the `syntax` module).
//!
//! Every edit is computed from one parse of the original text and applied
//! together, and the result is parsed again to check it.
//!
//! ts-doc doesn't read the JSDoc of an `export {…}` specifier, so [`prepare`]
//! also reads the access it gives each export.

use std::collections::HashSet;

use anyhow::{anyhow, Result};
use swc_core::common::comments::{Comment, CommentKind, Comments, SingleThreadedComments};
use swc_core::common::{sync::Lrc, BytePos, FileName, SourceFile, SourceMap, Span, Spanned};
use swc_core::ecma::ast::{
    Decl, ExportSpecifier, Ident, Module, ModuleDecl, ModuleExportName, ModuleItem, NamedExport,
    Pat, Stmt, Str, TsEntityName, TsImportType, TsType, TsTypeQuery, TsTypeQueryExpr, TsTypeRef,
};
use swc_core::ecma::atoms::Atom;
use swc_core::ecma::parser::{parse_file_as_module, Syntax, TsSyntax};
use swc_core::ecma::visit::{Visit, VisitWith};
use ts_doc::{Type, API};

use super::export_assignments::{export_assignments, Assignment};
use super::implicit_exports::implicit_exports;
use super::namespace_exports::namespace_exports;
use super::syntax;

const IMPORT_PREFIX: &str = "__tsdiff_import_";
const REF_PREFIX: &str = "__tsdiff_ref_";

/// A declaration file's text, ready for `ts_doc::parse`.
#[derive(Debug)]
pub struct Prepared {
    pub code: String,
    /// `(binding, imported name)` for each binding [`restore_aliases`] renames.
    pub aliases: Vec<(String, String)>,
    /// The aliases the rewrite declared, which ts-doc's output must not show.
    pub helpers: Vec<Helper>,
    /// `(export, access)` for each `export {…}` specifier, or rewritten
    /// export assignment, whose JSDoc makes its export private or protected.
    pub export_access: Vec<(Atom, Atom)>,
    /// The prefix of the syntax markers in `code`, if it has any.
    pub syntax_prefix: Option<String>,
    pub warnings: Vec<String>,
}

/// A type alias the rewrite declared for a const.
#[derive(Debug, PartialEq, Eq)]
pub struct Helper {
    pub name: String,
    /// Whether the const's export keeps the description ts-doc gives the
    /// alias.
    pub keeps_description: bool,
}

/// Validates a declaration file and rewrites it for ts-doc, as the module
/// docs describe. `display` names the file in messages.
///
/// Any syntax error fails, including one swc recovers from, because ts-doc
/// silently reads a file it can't parse as empty.
pub fn prepare(display: &str, code: &str) -> Result<Prepared> {
    let code = code.strip_prefix('\u{feff}').unwrap_or(code);
    let (file, module, comments) = parse(display, code)?;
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

    // An imported name is only in `sites` when `import("x")` imports it.
    let names = collector.idents.iter();
    let syntax_prefix = reserved_prefix(
        syntax::PREFIX,
        names.chain(collector.sites.iter().map(|site| &site.imported)),
    );
    let mut edits = Edits::default();
    let (header, aliases) = import_types(collector.sites, &collector.idents, &file, &mut edits);
    let helpers = ref_aliases(&module, &comments, &collector.idents, &file, &mut edits);
    for lo in implicit_exports(&module) {
        edits.insert(offset(&file, lo), Order::Export, "export ");
    }
    let mut assignment_access = Vec::new();
    for Assignment { span, text, access } in export_assignments(&module, &comments) {
        edits.replace(offset(&file, span.lo)..offset(&file, span.hi), text);
        assignment_access.extend(access);
    }
    for (span, text) in namespace_exports(&module) {
        edits.replace(offset(&file, span.lo)..offset(&file, span.hi), text);
    }
    let markers = syntax::encode(&module, &syntax_prefix);
    let syntax_prefix = (!markers.is_empty()).then_some(syntax_prefix);
    for (span, text) in markers {
        let lo = offset(&file, span.lo);
        if span.lo == span.hi {
            edits.insert(lo, Order::Wrap, text);
        } else {
            edits.replace(lo..offset(&file, span.hi), text);
        }
    }
    let mut export_access = specifier_access(&module, &comments, code, &file);
    export_access.extend(assignment_access);
    if edits.is_empty() {
        return Ok(Prepared {
            code: code.to_string(),
            aliases,
            helpers,
            export_access,
            syntax_prefix,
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
        helpers,
        export_access,
        syntax_prefix,
        warnings,
    })
}

/// The private or protected access that each top-level `export {…}`
/// specifier's JSDoc gives its export. As in TypeScript, the JSDoc is every
/// comment between the `{` or `,` before the specifier and the specifier, and
/// a comment before the whole statement doesn't count. The tags are read as
/// ts-doc reads a declaration's.
fn specifier_access(
    module: &Module,
    comments: &SingleThreadedComments,
    code: &str,
    file: &SourceFile,
) -> Vec<(Atom, Atom)> {
    let mut access = Vec::new();
    for item in &module.body {
        let ModuleItem::ModuleDecl(ModuleDecl::ExportNamed(export)) = item else {
            continue;
        };
        for (i, specifier) in export.specifiers.iter().enumerate() {
            let ExportSpecifier::Named(specifier) = specifier else {
                continue;
            };
            let mut jsdoc = Vec::new();
            if i == 0 {
                // swc keeps the comments on the `{`'s line as its trailing
                // comments.
                let brace = (export.span.lo.0..specifier.span.lo.0)
                    .rev()
                    .map(BytePos)
                    .find(|&pos| comments.has_trailing(pos));
                let after_brace = |pos: &BytePos| {
                    code.get(..offset(file, *pos))
                        .is_some_and(|before| before.ends_with('{'))
                };
                if let Some(pos) = brace.filter(after_brace) {
                    jsdoc.extend(comments.get_trailing(pos).unwrap_or_default());
                }
            }
            jsdoc.extend(comments.get_leading(specifier.span.lo).unwrap_or_default());
            let Some(value) = jsdoc_access(&jsdoc) else {
                continue;
            };
            if value != "private" && value != "protected" {
                continue;
            }
            let name = match specifier.exported.as_ref().unwrap_or(&specifier.orig) {
                ModuleExportName::Ident(ident) => Some(ident.sym.clone()),
                ModuleExportName::Str(name) => name.value.as_atom().cloned(),
            };
            if let Some(name) = name {
                access.push((name, value));
            }
        }
    }
    access
}

/// The access that ts-doc reads from JSDoc `comments` (`jsdoc.rs`): the last
/// `@access <value>`, `@private`, `@deprecated`, `@public` or `@protected`
/// tag that starts a line.
pub(super) fn jsdoc_access(comments: &[Comment]) -> Option<Atom> {
    let mut access = None;
    for comment in comments {
        if comment.kind != CommentKind::Block || !comment.text.starts_with('*') {
            continue;
        }
        let lines: Vec<&str> = comment.text.lines().map(strip_comment_prefix).collect();
        for (i, line) in lines.iter().enumerate() {
            if !is_tag_line(line) {
                continue;
            }
            // A tag's value can continue on the lines up to the next tag.
            let end = lines[i + 1..]
                .iter()
                .position(|line| is_tag_line(line))
                .map_or(lines.len(), |n| i + 1 + n);
            let mut tokens = lines[i..end]
                .iter()
                .flat_map(|line| line.split_whitespace());
            access = match tokens.next() {
                Some("@access") => tokens.next().map(Atom::from).or(access),
                Some("@private" | "@deprecated") => Some("private".into()),
                Some("@public") => Some("public".into()),
                Some("@protected") => Some("protected".into()),
                _ => access,
            };
        }
    }
    access
}

fn strip_comment_prefix(line: &str) -> &str {
    let line = line.trim_start();
    let line = line.strip_prefix('*').unwrap_or(line);
    line.strip_prefix(' ').unwrap_or(line)
}

fn is_tag_line(line: &str) -> bool {
    line.trim_start().starts_with('@')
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
    let prefix = reserved_prefix(IMPORT_PREFIX, idents.iter());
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

/// Declares an alias for each top-level const typed by another type's plain
/// name, possibly parenthesized, and types the const by the alias. Returns
/// the aliases. Runs after [`import_types`], whose binding an
/// `import("x").A` alias refers to.
fn ref_aliases(
    module: &Module,
    comments: &SingleThreadedComments,
    idents: &HashSet<Atom>,
    file: &SourceFile,
    edits: &mut Edits,
) -> Vec<Helper> {
    let mut helpers = Vec::new();
    let mut prefix = None;
    for item in &module.body {
        let (lo, var) = match item {
            ModuleItem::Stmt(Stmt::Decl(Decl::Var(var))) => (var.span.lo, var),
            ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(export)) => match &export.decl {
                Decl::Var(var) => (export.span.lo, var),
                _ => continue,
            },
            _ => continue,
        };
        // Before the statement's comments, so its JSDoc stays on the const.
        let at = comments
            .get_leading(lo)
            .and_then(|leading| leading.iter().map(|comment| comment.span.lo).min())
            .unwrap_or(lo);
        for declarator in &var.decls {
            let Pat::Ident(binding) = &declarator.name else {
                continue;
            };
            let Some(annotation) = &binding.type_ann else {
                continue;
            };
            let value = match named(&annotation.type_ann) {
                Some(Named::Local(name)) if name.sym == binding.id.sym => continue,
                Some(Named::Local(name)) => name.sym.to_string(),
                Some(Named::Import(span)) => {
                    match edits.take_replacement(offset(file, span.lo)..offset(file, span.hi)) {
                        Some(binding) => binding,
                        None => continue,
                    }
                }
                None => continue,
            };
            let prefix = prefix.get_or_insert_with(|| reserved_prefix(REF_PREFIX, idents.iter()));
            let helper = format!("{prefix}{}", helpers.len());
            edits.insert(
                offset(file, at),
                Order::Alias,
                format!("type {helper} = {value};\n"),
            );
            let span = annotation.type_ann.span();
            edits.replace(offset(file, span.lo)..offset(file, span.hi), &helper);
            helpers.push(Helper {
                name: helper,
                keeps_description: true,
            });
        }
    }
    helpers
}

/// A type's plain name, without type arguments.
enum Named<'a> {
    /// A name in scope.
    Local(&'a Ident),
    /// `import("x").A`, which [`import_types`] replaces from this span.
    Import(Span),
}

/// The name `ty` is, possibly parenthesized.
fn named(ty: &TsType) -> Option<Named<'_>> {
    match ty {
        TsType::TsParenthesizedType(inner) => named(&inner.type_ann),
        TsType::TsTypeRef(TsTypeRef {
            type_name: TsEntityName::Ident(name),
            type_params: None,
            ..
        }) => Some(Named::Local(name)),
        TsType::TsImportType(TsImportType {
            span,
            qualifier: Some(TsEntityName::Ident(_)),
            type_args: None,
            ..
        }) => Some(Named::Import(*span)),
        _ => None,
    }
}

/// Where an insertion goes among others at the same offset.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Order {
    /// An alias goes before the `export` of the statement it's declared for.
    Alias,
    Export,
    /// A syntax marker's text goes before a replacement it wraps.
    Wrap,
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

    /// Removes the replacement of exactly `range`, and returns its text.
    fn take_replacement(&mut self, range: std::ops::Range<usize>) -> Option<String> {
        let index = self.0.iter().position(|edit| {
            edit.order == Order::Replace && edit.lo == range.start && edit.hi == range.end
        })?;
        Some(self.0.remove(index).text)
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

fn parse(display: &str, code: &str) -> Result<(Lrc<SourceFile>, Module, SingleThreadedComments)> {
    let map = SourceMap::default();
    let file = map.new_source_file(
        Lrc::new(FileName::Custom(display.to_string())),
        code.to_string(),
    );
    let syntax = Syntax::Typescript(TsSyntax {
        dts: true,
        ..Default::default()
    });
    let comments = SingleThreadedComments::default();
    let mut errors = Vec::new();
    match parse_file_as_module(
        &file,
        syntax,
        Default::default(),
        Some(&comments),
        &mut errors,
    ) {
        Ok(module) if errors.is_empty() => return Ok((file, module, comments)),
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

/// `base`, or `base` with more leading underscores, so that none of `names`,
/// the file's identifiers, starts with it.
fn reserved_prefix<'a>(base: &str, names: impl Iterator<Item = &'a Atom> + Clone) -> String {
    let mut prefix = base.to_string();
    while names.clone().any(|name| name.starts_with(prefix.as_str())) {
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
    fn consts_typed_by_a_plain_name_are_typed_by_an_alias() {
        let prepared = rewrite(
            "import { R } from './r';\n\
             interface I {}\n\
             /** Docs. */\n\
             export declare const a: I, b: (R), c: string;\n\
             // Line.\n\
             declare let l: I;\n\
             declare var v: import(\"./x\").Foo;",
        );
        assert_eq!(
            prepared.code,
            "import type { Foo } from \"./x\";\n\
             import { R } from './r';\n\
             export interface I {}\n\
             type __tsdiff_ref_0 = I;\n\
             type __tsdiff_ref_1 = R;\n\
             /** Docs. */\n\
             export declare const a: __tsdiff_ref_0, b: __tsdiff_ref_1, c: string;\n\
             type __tsdiff_ref_2 = I;\n\
             // Line.\n\
             export declare let l: __tsdiff_ref_2;\n\
             type __tsdiff_ref_3 = Foo;\n\
             export declare var v: __tsdiff_ref_3;"
        );
        assert_eq!(
            prepared.helpers,
            (0..4)
                .map(|n| Helper {
                    name: format!("__tsdiff_ref_{n}"),
                    keeps_description: true,
                })
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn other_consts_keep_their_types() {
        let code = "import * as NS from './ns';\n\
                    interface I {}\n\
                    declare const x: string;\n\
                    export declare const q: typeof x;\n\
                    export declare const n: NS.Options;\n\
                    export declare const g: Array<I>;\n\
                    export declare const u: I | undefined;\n\
                    export declare const o: { a: I };\n\
                    export declare const I: I;\n\
                    declare module \"m\" { const m: I; }\n\
                    declare global { const gl: I; }\n\
                    declare namespace N { const n: I; }\n\
                    export {};";
        let prepared = rewrite(code);
        assert_eq!(prepared.code, code);
        assert!(prepared.helpers.is_empty());

        let prepared = rewrite(
            "export declare const i: import(\"./x\").Box.Inner;\n\
             export declare const j: import(\"./x\").Foo<string>;",
        );
        assert_eq!(
            prepared.code,
            "import type { Box, Foo } from \"./x\";\n\
             export declare const i: Box.Inner;\n\
             export declare const j: Foo<string>;"
        );
        assert!(prepared.helpers.is_empty());
    }

    #[test]
    fn alias_names_avoid_the_files_identifiers() {
        let prepared =
            rewrite("interface I {}\nexport declare const a: I;\nexport type __tsdiff_ref_x = I;");
        assert_eq!(
            prepared.code,
            "export interface I {}\n\
             type ___tsdiff_ref_0 = I;\n\
             export declare const a: ___tsdiff_ref_0;\n\
             export type __tsdiff_ref_x = I;"
        );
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
            !names.iter().any(|name| name.contains(IMPORT_PREFIX)),
            "{names:?}"
        );
    }

    /// A specifier's JSDoc is the comments between the `{` or `,` before it
    /// and it, with ts-doc's tags.
    #[test]
    fn export_specifiers_jsdoc_gives_their_access() {
        let prepared = rewrite(
            "declare function f(): void;\ntype T = string;\n\
             export { /** @deprecated */ f as a, f as b /** @deprecated */, /** @private */ f as c };\n\
             export {\n\
             /**\n * @access\n * protected\n */\nf as d,\n\
             /** @protected */ f as \"e-f\",\n\
             /** @deprecated\n * @public */ f as g,\n\
             /* @deprecated */ f as h,\n\
             // @deprecated\nf as i,\n\
             /**/ f as j,\n\
             };\n\
             /** @deprecated */\nexport { f as k };\n\
             export type /** @deprecated */ { T as l };\n\
             export { /** @deprecated */ type T as default } from './x';",
        );
        let access: Vec<(&str, &str)> = prepared
            .export_access
            .iter()
            .map(|(name, access)| (name.as_str(), access.as_str()))
            .collect();
        assert_eq!(
            access,
            [
                ("a", "private"),
                ("c", "private"),
                ("d", "protected"),
                ("e-f", "protected"),
                ("default", "private"),
            ]
        );
    }
}
