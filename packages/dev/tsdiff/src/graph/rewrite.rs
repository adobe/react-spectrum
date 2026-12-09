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
//! Each const typed by another type's plain name or by `typeof` a name, as in
//! `declare const x: T`, `declare const x: import("y").T` or
//! `declare const x: typeof f`, is typed by a new alias of that type instead:
//! ts-doc would otherwise give an interface, class, function or component the
//! const's id and name, and the const's JSDoc. ts-doc also drops the JSDoc of
//! a const typed by anything but a function, constructor or object type, and
//! of one initialized by a literal, so such a const with JSDoc gets an alias
//! too. So does a const initialized by a negative number, a bigint or an enum
//! member, which ts-doc reads as `any`; a bigint's alias is of its `syntax`
//! marker. The alias takes the const's JSDoc, and the graph's `synthetic`
//! module removes it from ts-doc's output. ts-doc doesn't declare a const
//! typed by a type's name, as each of these consts now is, so each `typeof`
//! that ts-doc reads as one of them becomes its alias: ts-doc scopes names by
//! swc's resolver, and so does the rewrite. [`link_specifier_consts`] links
//! each `export {…}` specifier of one to its alias after parsing. Only
//! top-level consts are rewritten, and a const named like its type keeps it.
//!
//! Implicitly exported declarations get `export` (the `implicit_exports`
//! module), `export default x` and `export = x` become `export {…}`, with the
//! access their JSDoc gives the export (the `export_assignments` module),
//! `export * as ns from "x"` becomes an exported namespace import (the
//! `namespace_exports` module), and a type alias exported both under its own
//! name and renamed is exported under its own name again, at the end (the
//! `own_name_exports` module).
//!
//! The type syntax ts-doc reads as `any`, such as a type predicate or a
//! tuple's optional element, and a mapped type's `?`, which it drops, are
//! wrapped in references to markers, names the file doesn't use, which
//! carry the syntax through ts-doc (the `syntax` module). An enum, which
//! ts-doc leaves out, becomes an interface whose members' types are markers,
//! and decodes back to an enum (the `enums` module).
//!
//! ts-doc keeps only the last signature of a name, so every other signature
//! of an overloaded function, method, call signature, construct signature or
//! class constructor gets a reserved name, and [`fold_overloads`] puts them
//! back together after parsing. An overloaded function also gets an alias of
//! a tuple of its signatures' `typeof`s, which finds them when they aren't
//! exported. Overloads of an `export default function`, of a member with a
//! computed or numeric key, or split across merged declarations keep only
//! their last signature.
//!
//! ts-doc keys a class's static and instance members by name alone, so a
//! static member and an instance member of the same name replace one
//! another. Each instance member named like a static member gets a reserved
//! name first, so its overloads are kept as well, and
//! [`restore_static_members`] gives it its name back and keys every static
//! member `static <name>`, as a static index signature is keyed. Classes in a
//! namespace or `declare global` keep their names.
//!
//! ts-doc keys an index signature by its parameter's name, so it replaces a
//! member, or another index signature, of that name. Each index signature's
//! parameter gets a reserved name, and [`restore_index_signatures`] keys it
//! by its key type in brackets, as `[string]` (`static [string]` for a static
//! one), and gives the parameter its name back. Index signatures in a
//! namespace or `declare global`, and parameters with escaped names, keep
//! theirs.
//!
//! ts-doc merges the members of an interface's bases into it and drops their
//! names, so each interface that extends another gets a member naming its
//! bases, `{name}: [A, B.C];`: each base, without type arguments, and each
//! type named in its type arguments, except the interface's own type
//! parameters. The graph's `synthetic` module removes the members and keeps
//! what they link to. Interfaces in a namespace or `declare global` get none.
//!
//! Every edit is computed from one parse of the original text and applied
//! together, and the result is parsed again to check it.
//!
//! ts-doc doesn't read the JSDoc of an `export {…}` specifier, so [`prepare`]
//! also reads the access it gives each export.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use anyhow::{anyhow, Result};
use indexmap::IndexMap;
use swc_core::common::comments::{Comment, CommentKind, Comments, SingleThreadedComments};
use swc_core::common::{
    sync::Lrc, BytePos, FileName, Globals, Mark, SourceFile, SourceMap, Span, Spanned,
    SyntaxContext, GLOBALS,
};
use swc_core::ecma::ast::{
    AutoAccessor, Class, ClassMember, Decl, ExportSpecifier, Expr, Ident, Key, Lit, MethodKind,
    Module, ModuleDecl, ModuleExportName, ModuleItem, NamedExport, ParamOrTsParamProp, Pat,
    PropName, Stmt, Str, TsEntityName, TsFnParam, TsImportType, TsIndexSignature, TsInterfaceBody,
    TsInterfaceDecl, TsModuleDecl, TsType, TsTypeElement, TsTypeLit, TsTypeParam, TsTypeQuery,
    TsTypeQueryExpr, TsTypeRef, UnaryExpr, UnaryOp,
};
use swc_core::ecma::atoms::Atom;
use swc_core::ecma::parser::{parse_file_as_module, Syntax, TsSyntax};
use swc_core::ecma::transforms::base::resolver;
use swc_core::ecma::visit::{Visit, VisitMutWith, VisitWith};
use ts_doc::{Node, NodeKind, Property, Type, TypeId, API};

use super::enums;
use super::export_assignments::{export_assignments, Assignment};
use super::implicit_exports::implicit_exports;
use super::namespace_exports::namespace_exports;
use super::own_name_exports::own_name_exports;
use super::reexports::deref;
use super::syntax;

const IMPORT_PREFIX: &str = "__tsdiff_import_";
const REF_PREFIX: &str = "__tsdiff_ref_";
const OVERLOAD_PREFIX: &str = "__tsdiff_overload_";
const MEMBER_PREFIX: &str = "__tsdiff_member_";
const BASES_PREFIX: &str = "__tsdiff_bases_";
const INDEX_PREFIX: &str = "__tsdiff_index_";

/// A declaration file's text, ready for `ts_doc::parse`.
#[derive(Debug)]
pub struct Prepared {
    pub code: String,
    /// `(binding, imported name)` for each binding [`restore_aliases`] renames.
    pub aliases: Vec<(String, String)>,
    /// The aliases the rewrite declared, which ts-doc's output must not show.
    pub helpers: Vec<Helper>,
    /// `(const, alias)` for each const typed by one of [`Prepared::helpers`],
    /// for [`link_specifier_consts`].
    pub specifier_consts: Vec<(Atom, String)>,
    /// `(export, access)` for each `export {…}` specifier, or rewritten
    /// export assignment, whose JSDoc makes its export private or protected.
    pub export_access: Vec<(Atom, Atom)>,
    /// The prefix of the syntax markers in `code`, if it has any.
    pub syntax_prefix: Option<String>,
    /// The overload signatures the rewrite renamed, for [`fold_overloads`].
    pub overloads: Overloads,
    /// `(name, original)` for each class instance member the rewrite renamed
    /// because a static member has its name, for [`restore_static_members`].
    pub instance_members: Vec<(Atom, Atom)>,
    /// The index signatures whose parameter the rewrite renamed, for
    /// [`restore_index_signatures`].
    pub index_signatures: Vec<RenamedIndex>,
    /// The names of the members that name an interface's bases.
    pub bases: Vec<String>,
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

/// The overload signatures the rewrite renamed.
#[derive(Debug, Default)]
pub struct Overloads {
    pub sets: Vec<OverloadSet>,
    pub members: Vec<RenamedMember>,
}

/// An overloaded top-level function.
#[derive(Debug)]
pub struct OverloadSet {
    pub name: Atom,
    /// The new name of each signature but the last, which keeps `name`.
    pub renamed: Vec<Atom>,
    /// The alias of a tuple of each signature's `typeof`, in order.
    pub alias: String,
}

/// A renamed signature of an overloaded member.
#[derive(Debug)]
pub struct RenamedMember {
    pub name: Atom,
    /// The member's name in ts-doc: `""` for a call signature, and
    /// `"constructor"` for a construct signature or a class constructor.
    pub target: Atom,
    /// A class constructor, which ts-doc gives a `void` return type.
    pub constructor: bool,
}

/// An index signature whose parameter the rewrite renamed.
#[derive(Debug)]
pub struct RenamedIndex {
    pub name: Atom,
    /// The parameter's name in the file.
    pub original: Atom,
    /// The signature's key after parsing: its key type's text in brackets,
    /// after `static ` for a static one.
    pub key: Atom,
}

/// Validates a declaration file and rewrites it for ts-doc, as the module
/// docs describe. `display` names the file in messages, and `asset` makes
/// the names of the members that name bases unique across files.
///
/// Any syntax error fails, including one swc recovers from, because ts-doc
/// silently reads a file it can't parse as empty.
pub fn prepare(display: &str, code: &str, asset: usize) -> Result<Prepared> {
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
    let enum_members = enums::member_names(&module);
    let syntax_prefix = reserved_prefix(
        syntax::PREFIX,
        names
            .chain(collector.sites.iter().map(|site| &site.imported))
            .chain(&enum_members),
    );
    let mut edits = Edits::default();
    let (header, aliases) = import_types(collector.sites, &collector.idents, &file, &mut edits);
    let implicit = implicit_exports(&module);
    for &lo in &implicit {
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
    // A replacement rather than an insert, so it sorts after a syntax
    // marker's closing `>` at the end of the file.
    if let Some(text) = own_name_exports(&module, code) {
        edits.replace(code.len()..code.len(), text);
    }
    let mut markers = syntax::encode(&module, &syntax_prefix);
    markers.extend(enums::encode(&module, code, &file, &syntax_prefix));
    let mut marked = !markers.is_empty();
    for (span, text) in markers {
        let lo = offset(&file, span.lo);
        if span.lo == span.hi {
            edits.insert(lo, Order::Wrap, text);
        } else {
            edits.replace(lo..offset(&file, span.hi), text);
        }
    }
    let (overloads, instance_members) = overloads(&module, &implicit, code, &file, &mut edits);
    let index_signatures = index_signatures(&module, code, &file, &mut edits);
    let bases = base_members(&module, asset, code, &file, &mut edits);
    // Last, because it moves the edits within a const's type into its alias.
    let (helpers, specifier_consts) = ref_aliases(
        &module,
        &comments,
        &collector.idents,
        &syntax_prefix,
        &mut marked,
        code,
        &file,
        &mut edits,
    );
    let syntax_prefix = marked.then_some(syntax_prefix);
    let mut export_access = specifier_access(&module, &comments, code, &file);
    export_access.extend(assignment_access);
    if edits.is_empty() {
        return Ok(Prepared {
            code: code.to_string(),
            aliases,
            helpers,
            specifier_consts,
            export_access,
            syntax_prefix,
            overloads,
            instance_members,
            index_signatures,
            bases,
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
        specifier_consts,
        export_access,
        syntax_prefix,
        overloads,
        instance_members,
        index_signatures,
        bases,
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
        if !is_jsdoc(comment) {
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

/// Whether ts-doc reads `comment` as JSDoc: a block comment starting with
/// `/**`.
fn is_jsdoc(comment: &Comment) -> bool {
    comment.kind == CommentKind::Block && comment.text.starts_with('*')
}

/// Whether ts-doc reads JSDoc for the node at `pos`.
fn has_jsdoc(comments: &SingleThreadedComments, pos: BytePos) -> bool {
    comments
        .get_leading(pos)
        .is_some_and(|leading| leading.iter().any(is_jsdoc))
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
/// name or by `typeof` a name, possibly parenthesized, and types the const by
/// the alias. So does a const with JSDoc that ts-doc would drop, because the
/// const is typed by anything but a function, constructor or object type, or
/// initialized by a literal: its alias is of its type, with the edits within
/// it. So does a const initialized by a negative number, a bigint or an enum
/// member, which ts-doc reads as `any`: a bigint's alias is of a syntax marker
/// that starts with `syntax_prefix`, which sets `marked`. ts-doc doesn't
/// declare a const typed by an alias, so each `typeof` that ts-doc reads as
/// one of these consts becomes its alias (see [`const_queries`]). Returns the
/// aliases, and `(const, alias)` for each const. Runs after the other edits:
/// an `import("x").A` alias refers to [`import_types`]'s binding.
#[allow(clippy::too_many_arguments)]
fn ref_aliases(
    module: &Module,
    comments: &SingleThreadedComments,
    idents: &HashSet<Atom>,
    syntax_prefix: &str,
    marked: &mut bool,
    code: &str,
    file: &SourceFile,
    edits: &mut Edits,
) -> (Vec<Helper>, Vec<(Atom, String)>) {
    /// An alias's value, or where to read it once every `typeof` is replaced.
    enum Value {
        Text(String),
        /// The const's type, with the edits within it.
        Within,
        /// `typeof` the name.
        Query(Atom),
    }
    struct Planned {
        /// Where the alias is declared.
        at: BytePos,
        /// The range the alias's name replaces, and what precedes the name
        /// there.
        range: std::ops::Range<usize>,
        before: &'static str,
        value: Value,
        name: Atom,
        alias: String,
    }
    let mut planned = Vec::new();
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
            let documented = has_jsdoc(comments, lo) || has_jsdoc(comments, declarator.span.lo);
            let (range, before, value) = match (&binding.type_ann, &declarator.init) {
                (Some(annotation), _) => {
                    let span = annotation.type_ann.span();
                    let range = offset(file, span.lo)..offset(file, span.hi);
                    let value = match named(&annotation.type_ann) {
                        Some(Named::Local(name) | Named::Query(name))
                            if name.sym == binding.id.sym =>
                        {
                            continue
                        }
                        Some(Named::Local(name)) => Value::Text(name.sym.to_string()),
                        Some(Named::Query(name)) => Value::Query(name.sym.clone()),
                        Some(Named::Import(span)) => {
                            match edits
                                .take_replacement(offset(file, span.lo)..offset(file, span.hi))
                            {
                                Some(binding) => Value::Text(binding),
                                None => continue,
                            }
                        }
                        None if documented && !keeps_jsdoc(&annotation.type_ann) => Value::Within,
                        None => continue,
                    };
                    (range, "", value)
                }
                (None, Some(init))
                    if (documented && is_literal_type(init))
                        || is_negative(init)
                        || is_bigint(init)
                        || syntax::enum_member_type(init).is_some() =>
                {
                    let span = init.span();
                    let value = match syntax::literal_type(syntax_prefix, init) {
                        Some(marker) if is_bigint(init) => {
                            *marked = true;
                            marker
                        }
                        _ => code[offset(file, span.lo)..offset(file, span.hi)].to_string(),
                    };
                    let range = offset(file, binding.id.span.hi)..offset(file, span.hi);
                    (range, ": ", Value::Text(value))
                }
                (None, _) => continue,
            };
            let prefix = prefix.get_or_insert_with(|| reserved_prefix(REF_PREFIX, idents.iter()));
            planned.push(Planned {
                at,
                range,
                before,
                value,
                name: binding.id.sym.clone(),
                alias: format!("{prefix}{}", planned.len()),
            });
        }
    }

    let aliased: HashMap<Atom, String> = planned
        .iter()
        .map(|planned| (planned.name.clone(), planned.alias.clone()))
        .collect();
    for (span, alias) in const_queries(module, &aliased) {
        edits.replace(offset(file, span.lo)..offset(file, span.hi), alias);
    }

    let mut helpers = Vec::new();
    let mut consts = Vec::new();
    for planned in planned {
        let value = match planned.value {
            Value::Text(text) => text,
            Value::Query(name) if !aliased.contains_key(&name) => format!("typeof {name}"),
            Value::Within | Value::Query(_) => edits.take_within(code, planned.range.clone()),
        };
        edits.insert(
            offset(file, planned.at),
            Order::Alias,
            format!("type {} = {value};\n", planned.alias),
        );
        edits.replace(
            planned.range,
            format!("{}{}", planned.before, planned.alias),
        );
        consts.push((planned.name, planned.alias.clone()));
        helpers.push(Helper {
            name: planned.alias,
            keeps_description: true,
        });
    }
    (helpers, consts)
}

/// The span of each `typeof` that ts-doc reads as a const in `consts`, by
/// name, with the const's alias. ts-doc resolves names with swc's resolver,
/// so this does too: such a `typeof` names the const, without type
/// arguments, and the resolver binds the name at the top level.
fn const_queries(module: &Module, consts: &HashMap<Atom, String>) -> Vec<(Span, String)> {
    let mut queries = ConstQueries {
        consts,
        top_level: None,
        found: Vec::new(),
    };
    module.visit_with(&mut queries);
    if queries.found.is_empty() {
        return Vec::new();
    }
    let mut module = module.clone();
    GLOBALS.set(&Globals::new(), || {
        let top_level = Mark::new();
        module.visit_mut_with(&mut resolver(Mark::new(), top_level, true));
        let mut queries = ConstQueries {
            consts,
            top_level: Some(SyntaxContext::empty().apply_mark(top_level)),
            found: Vec::new(),
        };
        module.visit_with(&mut queries);
        queries.found
    })
}

/// Finds each `typeof` of a name in `consts` without type arguments, bound at
/// the top level when `top_level` is set.
struct ConstQueries<'a> {
    consts: &'a HashMap<Atom, String>,
    top_level: Option<SyntaxContext>,
    found: Vec<(Span, String)>,
}

impl Visit for ConstQueries<'_> {
    fn visit_ts_type_query(&mut self, query: &TsTypeQuery) {
        let (TsTypeQueryExpr::TsEntityName(TsEntityName::Ident(name)), None) =
            (&query.expr_name, &query.type_args)
        else {
            query.visit_children_with(self);
            return;
        };
        if let Some(alias) = self.consts.get(&name.sym) {
            if self
                .top_level
                .is_none_or(|top_level| name.ctxt == top_level)
            {
                self.found.push((query.span, alias.clone()));
            }
        }
    }
}

/// Whether ts-doc keeps the JSDoc of a const typed by `ty`: a function,
/// constructor or object type, possibly parenthesized.
fn keeps_jsdoc(ty: &TsType) -> bool {
    match ty {
        TsType::TsParenthesizedType(inner) => keeps_jsdoc(&inner.type_ann),
        TsType::TsFnOrConstructorType(_) | TsType::TsTypeLit(_) => true,
        _ => false,
    }
}

/// Whether ts-doc reads `init` as the type its text is: a string, number,
/// bigint, boolean, `null` or template literal.
fn is_literal_type(init: &Expr) -> bool {
    match init {
        Expr::Lit(Lit::Str(_) | Lit::Num(_) | Lit::Bool(_) | Lit::BigInt(_) | Lit::Null(_)) => true,
        Expr::Tpl(tpl) => tpl.exprs.is_empty(),
        _ => false,
    }
}

/// Whether `init` is a negative number, which ts-doc reads as `any` but as a
/// type reads as the number.
fn is_negative(init: &Expr) -> bool {
    matches!(
        init,
        Expr::Unary(UnaryExpr { op: UnaryOp::Minus, arg, .. })
            if matches!(**arg, Expr::Lit(Lit::Num(_) | Lit::BigInt(_)))
    )
}

/// Whether `init` is a bigint, possibly negative, which ts-doc reads as
/// `any`, as a value and as a type.
fn is_bigint(init: &Expr) -> bool {
    match init {
        Expr::Unary(UnaryExpr {
            op: UnaryOp::Minus,
            arg,
            ..
        }) => matches!(**arg, Expr::Lit(Lit::BigInt(_))),
        _ => matches!(init, Expr::Lit(Lit::BigInt(_))),
    }
}

/// A type's plain name, without type arguments.
enum Named<'a> {
    /// A name in scope.
    Local(&'a Ident),
    /// `typeof` a name in scope.
    Query(&'a Ident),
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
        TsType::TsTypeQuery(TsTypeQuery {
            expr_name: TsTypeQueryExpr::TsEntityName(TsEntityName::Ident(name)),
            type_args: None,
            ..
        }) => Some(Named::Query(name)),
        TsType::TsImportType(TsImportType {
            span,
            qualifier: Some(TsEntityName::Ident(_)),
            type_args: None,
            ..
        }) => Some(Named::Import(*span)),
        _ => None,
    }
}

/// Names for what the rewrite declares, from `base` with as many leading
/// underscores as make a prefix nothing in the file contains.
struct Names<'a> {
    code: &'a str,
    base: &'static str,
    prefix: Option<String>,
    count: usize,
}

impl<'a> Names<'a> {
    fn new(code: &'a str, base: &'static str) -> Self {
        Names {
            code,
            base,
            prefix: None,
            count: 0,
        }
    }

    /// A new name, with `kind` between the prefix and the count.
    fn next(&mut self, kind: &str) -> String {
        let (code, base) = (self.code, self.base);
        let prefix = self.prefix.get_or_insert_with(|| {
            let mut prefix = base.to_string();
            while code.contains(prefix.as_str()) {
                prefix.insert(0, '_');
            }
            prefix
        });
        let name = format!("{prefix}{kind}{}", self.count);
        self.count += 1;
        name
    }
}

/// Renames each overload signature but the last, because ts-doc keeps only
/// the last signature of a name, and returns what [`fold_overloads`] needs
/// to put them back together, with `(name, original)` for each class
/// instance member renamed because a static member has its name, for
/// [`restore_static_members`].
///
/// A top-level function's signatures are renamed when they're all exported
/// or all not, and an alias of a tuple of their `typeof`s is appended to the
/// file. `implicit` is where the file implicitly exports declarations.
fn overloads(
    module: &Module,
    implicit: &[BytePos],
    code: &str,
    file: &SourceFile,
    edits: &mut Edits,
) -> (Overloads, Vec<(Atom, Atom)>) {
    let mut names = Names::new(code, OVERLOAD_PREFIX);
    let mut groups: IndexMap<&Atom, Vec<(&Ident, bool)>> = IndexMap::new();
    for item in &module.body {
        let (decl, exported) = match item {
            ModuleItem::Stmt(Stmt::Decl(decl)) => {
                (decl, implicit.binary_search(&decl.span().lo).is_ok())
            }
            ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(export)) => (&export.decl, true),
            _ => continue,
        };
        if let Decl::Fn(function) = decl {
            groups
                .entry(&function.ident.sym)
                .or_default()
                .push((&function.ident, exported));
        }
    }
    let mut sets = Vec::new();
    for (name, signatures) in groups {
        let Some(((_, exported), rest)) = signatures.split_last() else {
            continue;
        };
        if rest.is_empty() || rest.iter().any(|(_, other)| other != exported) {
            continue;
        }
        let renamed: Vec<Atom> = rest
            .iter()
            .map(|(ident, _)| {
                let renamed = names.next("");
                edits.replace(
                    offset(file, ident.span.lo)..offset(file, ident.span.hi),
                    &renamed,
                );
                Atom::from(renamed)
            })
            .collect();
        let alias = names.next("s");
        let elements: Vec<String> = renamed
            .iter()
            .chain([name])
            .map(|signature| format!("typeof {signature}"))
            .collect();
        edits.insert(
            code.len(),
            // After the other edits at the end, such as a marker's close
            // after the last signature's type.
            Order::Replace,
            format!("\ntype {alias} = [{}];", elements.join(", ")),
        );
        sets.push(OverloadSet {
            name: name.clone(),
            renamed,
            alias,
        });
    }

    let mut members = MemberOverloads {
        code,
        file,
        names: &mut names,
        member_names: Names::new(code, MEMBER_PREFIX),
        edits,
        renamed: Vec::new(),
        separated: Vec::new(),
    };
    module.visit_with(&mut members);
    (
        Overloads {
            sets,
            members: members.renamed,
        },
        members.separated,
    )
}

/// Renames overloaded members, and each class instance member that a static
/// member has the name of, since ts-doc keys a body's members by name alone.
/// Such an instance member first gets a reserved name, one for each name.
/// Then a member's signatures are renamed when they're all methods, call
/// signatures, construct signatures or class constructors, and no other
/// member of the same body has their name. ts-doc never reads a namespace's
/// body.
struct MemberOverloads<'a, 'b> {
    code: &'a str,
    file: &'b SourceFile,
    names: &'b mut Names<'a>,
    member_names: Names<'a>,
    edits: &'b mut Edits,
    renamed: Vec<RenamedMember>,
    /// `(name, original)` for each instance member named like a static one.
    separated: Vec<(Atom, Atom)>,
}

/// A member of an interface, type literal or class, named as ts-doc names
/// its property.
struct Member {
    name: Atom,
    kind: MemberKind,
    /// A class property's, accessor's or method's `static`, and `None` for
    /// any other member.
    is_static: Option<bool>,
    /// Whether `name` is the reserved name of an instance member named like
    /// a static member, which replaces its key.
    moved: bool,
    /// What renaming it replaces.
    range: std::ops::Range<usize>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum MemberKind {
    /// A method of an interface, type literal or class.
    Method,
    /// `(…)`, whose name is inserted before it.
    Call,
    /// `new (…)`, whose `new` is replaced.
    Construct,
    /// A class constructor without parameter properties.
    Constructor,
    /// Anything else, which is never renamed for an overload.
    Other,
}

impl MemberOverloads<'_, '_> {
    /// Renames every overloaded member of a body, and every instance member
    /// named like a static member, unless `members` is `None` because
    /// ts-doc's names for them aren't known.
    fn rename(&mut self, members: Option<Vec<Member>>) {
        let Some(mut members) = members else {
            return;
        };
        self.separate(&mut members);
        let mut groups: IndexMap<Atom, Vec<Member>> = IndexMap::new();
        for member in members {
            groups.entry(member.name.clone()).or_default().push(member);
        }
        for (name, signatures) in groups {
            let Some((last, rest)) = signatures.split_last() else {
                continue;
            };
            let overloaded = !rest.is_empty()
                && last.kind != MemberKind::Other
                && rest.iter().all(|member| member.kind == last.kind);
            for member in rest {
                if overloaded {
                    let renamed = self.names.next("");
                    self.edits.replace(member.range.clone(), &renamed);
                    self.renamed.push(RenamedMember {
                        name: renamed.into(),
                        target: name.clone(),
                        constructor: member.kind == MemberKind::Constructor,
                    });
                } else if member.moved {
                    self.edits.replace(member.range.clone(), &*name);
                }
            }
            if last.moved {
                self.edits.replace(last.range.clone(), &*name);
            }
        }
    }

    /// Gives each instance member that a static member has the name of a
    /// reserved name, the same for each member of a name, and records it.
    fn separate(&mut self, members: &mut [Member]) {
        let statics: HashSet<Atom> = members
            .iter()
            .filter(|member| member.is_static == Some(true))
            .map(|member| member.name.clone())
            .collect();
        let mut separated: HashMap<Atom, Atom> = HashMap::new();
        for member in members {
            if member.is_static != Some(false) || !statics.contains(&member.name) {
                continue;
            }
            let name = separated
                .entry(member.name.clone())
                .or_insert_with(|| {
                    let name: Atom = self.member_names.next("").into();
                    self.separated.push((name.clone(), member.name.clone()));
                    name
                })
                .clone();
            member.name = name;
            member.moved = true;
        }
    }

    fn type_members(&self, elements: &[TsTypeElement]) -> Option<Vec<Member>> {
        let mut members = Vec::with_capacity(elements.len());
        for element in elements {
            let lo = offset(self.file, element.span().lo);
            let member = match element {
                TsTypeElement::TsCallSignatureDecl(_) => Member {
                    name: "".into(),
                    kind: if matches!(self.code.as_bytes().get(lo), Some(b'(' | b'<')) {
                        MemberKind::Call
                    } else {
                        MemberKind::Other
                    },
                    is_static: None,
                    moved: false,
                    range: lo..lo,
                },
                TsTypeElement::TsConstructSignatureDecl(_) => Member {
                    name: "constructor".into(),
                    kind: if self.code.get(lo..lo + 3) == Some("new") {
                        MemberKind::Construct
                    } else {
                        MemberKind::Other
                    },
                    is_static: None,
                    moved: false,
                    range: lo..lo + 3,
                },
                TsTypeElement::TsMethodSignature(method) => {
                    let plain = !method.computed
                        && matches!(&*method.key, Expr::Ident(_) | Expr::Lit(Lit::Str(_)));
                    self.keyed(&method.key, plain, MemberKind::Method)
                }
                TsTypeElement::TsPropertySignature(property) => {
                    self.keyed(&property.key, false, MemberKind::Other)
                }
                TsTypeElement::TsGetterSignature(getter) => {
                    self.keyed(&getter.key, false, MemberKind::Other)
                }
                TsTypeElement::TsSetterSignature(setter) => {
                    self.keyed(&setter.key, false, MemberKind::Other)
                }
                TsTypeElement::TsIndexSignature(index) => {
                    if renamed_param(index, self.code, self.file).is_some() {
                        continue;
                    }
                    let Some(TsFnParam::Ident(param)) = index.params.first() else {
                        return None;
                    };
                    Member {
                        name: param.id.sym.clone(),
                        kind: MemberKind::Other,
                        is_static: None,
                        moved: false,
                        range: lo..lo,
                    }
                }
            };
            members.push(member);
        }
        Some(members)
    }

    /// A type member named by `key`, as ts-doc's `expr_to_name` names it,
    /// which ignores whether the key is computed.
    fn keyed(&self, key: &Expr, plain: bool, kind: MemberKind) -> Member {
        let name = match key {
            Expr::Lit(Lit::Str(s)) => s.value.as_atom().cloned(),
            Expr::Lit(Lit::Num(n)) => Some(n.value.to_string().into()),
            Expr::Ident(ident) => Some(ident.sym.clone()),
            _ => Some("unknown".into()),
        };
        let span = key.span();
        Member {
            kind: if plain && name.is_some() {
                kind
            } else {
                MemberKind::Other
            },
            name: name.unwrap_or_else(|| "unknown".into()),
            is_static: None,
            moved: false,
            range: offset(self.file, span.lo)..offset(self.file, span.hi),
        }
    }

    fn class_members(&self, body: &[ClassMember]) -> Option<Vec<Member>> {
        let mut members = Vec::with_capacity(body.len());
        for member in body {
            let member = match member {
                ClassMember::Constructor(constructor) => {
                    let plain = constructor
                        .params
                        .iter()
                        .all(|param| matches!(param, ParamOrTsParamProp::Param(_)));
                    let name = match &constructor.key {
                        PropName::Ident(ident) => ident.sym.clone(),
                        _ => "constructor".into(),
                    };
                    self.class_keyed(
                        &constructor.key,
                        Some(name),
                        if plain {
                            MemberKind::Constructor
                        } else {
                            MemberKind::Other
                        },
                        None,
                    )
                }
                ClassMember::Method(method) => {
                    let plain = method.kind == MethodKind::Method
                        && matches!(method.key, PropName::Ident(_) | PropName::Str(_));
                    self.class_keyed(
                        &method.key,
                        prop_name(&method.key),
                        if plain {
                            MemberKind::Method
                        } else {
                            MemberKind::Other
                        },
                        Some(method.is_static),
                    )
                }
                ClassMember::ClassProp(property) => self.class_keyed(
                    &property.key,
                    prop_name(&property.key),
                    MemberKind::Other,
                    Some(property.is_static),
                ),
                // The `syntax` module makes an auto-accessor a property.
                ClassMember::AutoAccessor(AutoAccessor {
                    key: Key::Public(key),
                    is_static,
                    ..
                }) => self.class_keyed(key, prop_name(key), MemberKind::Other, Some(*is_static)),
                ClassMember::TsIndexSignature(index) => {
                    if renamed_param(index, self.code, self.file).is_some() {
                        continue;
                    }
                    let Some(TsFnParam::Ident(param)) = index.params.first() else {
                        return None;
                    };
                    let lo = offset(self.file, index.span.lo);
                    Member {
                        name: param.id.sym.clone(),
                        kind: MemberKind::Other,
                        is_static: None,
                        moved: false,
                        range: lo..lo,
                    }
                }
                // ts-doc skips the rest.
                _ => continue,
            };
            members.push(member);
        }
        Some(members)
    }

    fn class_keyed(
        &self,
        key: &PropName,
        name: Option<Atom>,
        kind: MemberKind,
        is_static: Option<bool>,
    ) -> Member {
        let span = key.span();
        Member {
            kind: if name.is_some() {
                kind
            } else {
                MemberKind::Other
            },
            is_static: name.is_some().then_some(is_static).flatten(),
            name: name.unwrap_or_else(|| "unknown".into()),
            moved: false,
            range: offset(self.file, span.lo)..offset(self.file, span.hi),
        }
    }
}

/// A class member's name, as ts-doc's `prop_name` names it.
fn prop_name(key: &PropName) -> Option<Atom> {
    match key {
        PropName::Ident(ident) => Some(ident.sym.clone()),
        PropName::Str(s) => s.value.as_atom().cloned(),
        PropName::Num(n) => Some(n.value.to_string().into()),
        PropName::BigInt(b) => Some(b.value.to_string().into()),
        PropName::Computed(_) => Some("unknown".into()),
    }
}

impl Visit for MemberOverloads<'_, '_> {
    fn visit_ts_interface_body(&mut self, body: &TsInterfaceBody) {
        let members = self.type_members(&body.body);
        self.rename(members);
        body.visit_children_with(self);
    }

    fn visit_ts_type_lit(&mut self, literal: &TsTypeLit) {
        let members = self.type_members(&literal.members);
        self.rename(members);
        literal.visit_children_with(self);
    }

    fn visit_class(&mut self, class: &Class) {
        let members = self.class_members(&class.body);
        self.rename(members);
        class.visit_children_with(self);
    }

    fn visit_ts_module_decl(&mut self, _: &TsModuleDecl) {}
}

/// Puts back together the overload signatures [`prepare`] renamed in the
/// file ts-doc parsed at `parse_path`: an overloaded function's type, and
/// each overloaded member's value, becomes the intersection of its
/// signatures in order, which the rest of tsdiff reads as overloads.
pub fn fold_overloads(api: &mut API, parse_path: &str, overloads: &Overloads) {
    for set in &overloads.sets {
        fold_set(api, parse_path, set);
    }
    fold_members(api, &overloads.members);
}

fn fold_set(api: &mut API, parse_path: &str, set: &OverloadSet) {
    if let Some((&target, renamed)) = set_slots(api, parse_path, set)
        .as_deref()
        .and_then(<[TypeId]>::split_last)
    {
        let (id, name) = match &api.types[target.0 as usize] {
            Type::Function { id, name, .. } | Type::Component { id, name, .. } => {
                (id.clone(), name.clone())
            }
            _ => unreachable!("checked by set_slots"),
        };
        for slot in renamed {
            if let Type::Function {
                id: slot_id,
                name: slot_name,
                ..
            }
            | Type::Component {
                id: slot_id,
                name: slot_name,
                ..
            } = &mut api.types[slot.0 as usize]
            {
                *slot_id = id.clone();
                *slot_name = name.clone();
            }
        }
        let last = api.add_type(api.types[target.0 as usize].clone());
        api.types[target.0 as usize] = Type::Intersection {
            types: renamed.iter().copied().chain([last]).collect(),
        };
    }

    // The export keeps the first signature's position.
    let renamed: HashSet<&Atom> = set.renamed.iter().collect();
    let Some(first) = api.exports.keys().position(|name| renamed.contains(name)) else {
        return;
    };
    if let Some(index) = api.exports.get_index_of(&set.name) {
        if index > first {
            api.exports.move_index(index, first);
        }
    }
    api.exports.retain(|name, _| !renamed.contains(name));
}

/// The types of `set`'s signatures in order, when they're distinct functions
/// or components.
fn set_slots(api: &API, parse_path: &str, set: &OverloadSet) -> Option<Vec<TypeId>> {
    let alias = format!("{parse_path}:{}", set.alias);
    let value = api.types.iter().find_map(|ty| match ty {
        Type::Alias { id, value, .. } if **id == *alias => Some(*value),
        _ => None,
    })?;
    let Type::Tuple { elements } = &api.types[deref(api, value).ok()?.0 as usize] else {
        return None;
    };
    let slots = elements
        .iter()
        .map(|&element| deref(api, element).ok())
        .collect::<Option<Vec<_>>>()?;
    let distinct: HashSet<TypeId> = slots.iter().copied().collect();
    (slots.len() == set.renamed.len() + 1
        && distinct.len() == slots.len()
        && slots
            .iter()
            .all(|slot| is_signature(&api.types[slot.0 as usize])))
    .then_some(slots)
}

fn is_signature(ty: &Type) -> bool {
    matches!(ty, Type::Function { .. } | Type::Component { .. })
}

fn fold_members(api: &mut API, members: &[RenamedMember]) {
    if members.is_empty() {
        return;
    }
    let renamed: HashMap<&Atom, &RenamedMember> = members
        .iter()
        .map(|member| (&member.name, member))
        .collect();
    for index in 0..api.types.len() {
        let (Type::Interface { properties, .. } | Type::Object { properties, .. }) =
            &mut api.types[index]
        else {
            continue;
        };
        if !properties.keys().any(|key| renamed.contains_key(key)) {
            continue;
        }
        let properties = std::mem::take(properties);
        let folded = fold_properties(api, properties, &renamed);
        if let Type::Interface { properties, .. } | Type::Object { properties, .. } =
            &mut api.types[index]
        {
            *properties = folded;
        }
    }
}

/// `properties` with each overloaded member's renamed signatures folded into
/// one member, at the first signature's position.
fn fold_properties(
    api: &mut API,
    properties: IndexMap<Atom, Property>,
    renamed: &HashMap<&Atom, &RenamedMember>,
) -> IndexMap<Atom, Property> {
    let mut groups: IndexMap<&Atom, Vec<&RenamedMember>> = IndexMap::new();
    for key in properties.keys() {
        if let Some(member) = renamed.get(key) {
            groups.entry(&member.target).or_default().push(member);
        }
    }
    let mut merged: HashMap<Atom, Property> = HashMap::new();
    for (target, signatures) in groups {
        if let Some(property) = merge_member(api, &properties, target, &signatures) {
            merged.insert(target.clone(), property);
        }
    }
    let folded: HashSet<Atom> = merged.keys().cloned().collect();
    let mut out = IndexMap::with_capacity(properties.len());
    for (key, property) in properties {
        if let Some(member) = renamed.get(&key) {
            if let Some(merged) = merged.remove(&member.target) {
                out.insert(member.target.clone(), merged);
            }
        } else if !folded.contains(&key) {
            out.insert(key, property);
        }
    }
    out
}

/// The member `target` with its `signatures` before its own, or `None` when
/// it isn't a method or a signature isn't a function.
///
/// Each signature's function gets its member's access and description, and
/// the member is hidden only when every signature is.
fn merge_member(
    api: &mut API,
    properties: &IndexMap<Atom, Property>,
    target: &Atom,
    signatures: &[&RenamedMember],
) -> Option<Property> {
    let last = properties
        .get(target)
        .filter(|property| property.is_method)?;
    let members: Vec<(&Property, bool)> = signatures
        .iter()
        .map(|member| Some((properties.get(&member.name)?, member.constructor)))
        .chain([Some((last, false))])
        .collect::<Option<_>>()?;
    let types = members
        .iter()
        .map(|(property, _)| deref(api, property.value).ok())
        .collect::<Option<Vec<_>>>()?;
    let distinct: HashSet<TypeId> = types.iter().copied().collect();
    if distinct.len() != types.len()
        || !types
            .iter()
            .all(|ty| is_signature(&api.types[ty.0 as usize]))
    {
        return None;
    }
    for (&(property, constructor), ty) in members.iter().zip(&types) {
        let void = constructor.then(|| api.add_type(Type::Void));
        match &mut api.types[ty.0 as usize] {
            Type::Function {
                access,
                description,
                return_type,
                ..
            } => {
                *access = property.access.clone();
                *description = property.description.clone();
                if let Some(void) = void {
                    *return_type = void;
                }
            }
            Type::Component {
                access,
                description,
                ..
            } => {
                *access = property.access.clone();
                *description = property.description.clone();
            }
            _ => {}
        }
    }
    let visible =
        |property: &Property| !matches!(property.access.as_deref(), Some("private" | "protected"));
    // `typeof` of the member has already read the last signature's node, so
    // that node becomes the intersection, as `fold_set` does for a function.
    let (&target, rest) = types.split_last()?;
    let copy = api.add_type(api.types[target.0 as usize].clone());
    api.types[target.0 as usize] = Type::Intersection {
        types: rest.iter().copied().chain([copy]).collect(),
    };
    let mut merged = last.clone();
    if !visible(last) && members.iter().any(|(property, _)| visible(property)) {
        merged.access = None;
    }
    Some(merged)
}

/// Names each signature of an overloaded export by the export, as ts-doc's
/// packager names a function export.
pub(super) fn name_overloads(exports: &mut IndexMap<Atom, Rc<Node>>) {
    for (export, node) in exports.iter_mut() {
        let NodeKind::Intersection { types } = &node.kind else {
            continue;
        };
        let names: Option<Vec<&Atom>> = types
            .iter()
            .map(|signature| match &signature.kind {
                NodeKind::Function { name, .. } | NodeKind::Component { name, .. } => name.as_ref(),
                _ => None,
            })
            .collect();
        let Some(names) = names else {
            continue;
        };
        if names.len() < 2 || names.iter().any(|name| *name != names[0]) || names[0] == export {
            continue;
        }
        let NodeKind::Intersection { types } = &mut Rc::make_mut(node).kind else {
            continue;
        };
        for signature in types {
            if let NodeKind::Function { name, .. } | NodeKind::Component { name, .. } =
                &mut Rc::make_mut(signature).kind
            {
                *name = Some(export.clone());
            }
        }
    }
}

/// Renames each index signature's parameter, as the module docs describe,
/// and returns what [`restore_index_signatures`] needs to key them by their
/// key types.
fn index_signatures(
    module: &Module,
    code: &str,
    file: &SourceFile,
    edits: &mut Edits,
) -> Vec<RenamedIndex> {
    let mut visitor = IndexSignatures {
        code,
        file,
        names: Names::new(code, INDEX_PREFIX),
        edits,
        renamed: Vec::new(),
    };
    module.visit_with(&mut visitor);
    visitor.renamed
}

struct IndexSignatures<'a, 'b> {
    code: &'a str,
    file: &'b SourceFile,
    names: Names<'a>,
    edits: &'b mut Edits,
    renamed: Vec<RenamedIndex>,
}

impl Visit for IndexSignatures<'_, '_> {
    fn visit_ts_index_signature(&mut self, index: &TsIndexSignature) {
        if let Some((range, key)) = renamed_param(index, self.code, self.file) {
            let original = Atom::from(&self.code[range.clone()]);
            let name = self.names.next("");
            self.edits.replace(range, &name);
            let key = offset(self.file, key.span_lo())..offset(self.file, key.span_hi());
            let key = &self.code[key];
            let key = if index.is_static {
                format!("static [{key}]")
            } else {
                format!("[{key}]")
            };
            self.renamed.push(RenamedIndex {
                name: name.into(),
                original,
                key: key.into(),
            });
        }
        index.visit_children_with(self);
    }

    fn visit_ts_module_decl(&mut self, _: &TsModuleDecl) {}
}

/// The range of the name of an index signature's parameter, and its key
/// type, when the rewrite renames the parameter: when it's a plain name with
/// a type.
fn renamed_param<'a>(
    index: &'a TsIndexSignature,
    code: &str,
    file: &SourceFile,
) -> Option<(std::ops::Range<usize>, &'a TsType)> {
    let Some(TsFnParam::Ident(param)) = index.params.first() else {
        return None;
    };
    let key = &param.type_ann.as_ref()?.type_ann;
    // swc's span of the name covers its type too.
    let lo = offset(file, param.id.span.lo);
    let range = lo..lo + param.id.sym.len();
    (code.get(range.clone()) == Some(param.id.sym.as_str())).then_some((range, key))
}

/// Keys each index signature that [`prepare`] renamed by its key type, and
/// gives its parameter back its name.
pub fn restore_index_signatures(api: &mut API, renamed: &[RenamedIndex]) {
    if renamed.is_empty() {
        return;
    }
    let renamed: HashMap<&Atom, &RenamedIndex> =
        renamed.iter().map(|index| (&index.name, index)).collect();
    for ty in &mut api.types {
        let (Type::Interface { properties, .. } | Type::Object { properties, .. }) = ty else {
            continue;
        };
        if !properties.keys().any(|key| renamed.contains_key(key)) {
            continue;
        }
        *properties = std::mem::take(properties)
            .into_iter()
            .map(|(key, mut property)| match renamed.get(&key) {
                Some(index) => {
                    property.name = index.original.clone();
                    (index.key.clone(), property)
                }
                None => (key, property),
            })
            .collect();
    }
}

/// Keys each static member of a class `static <name>`, as a static index
/// signature is keyed, and gives back the name of each instance member
/// [`prepare`] renamed because a static member has it, so neither replaces
/// the other. `renamed` is `(name, original)` for each.
pub fn restore_static_members(api: &mut API, renamed: &[(Atom, Atom)]) {
    let renamed: HashMap<&Atom, &Atom> = renamed
        .iter()
        .map(|(name, original)| (name, original))
        .collect();
    for ty in &mut api.types {
        // Only a class has static members, which ts-doc reads as an
        // interface.
        let Type::Interface { properties, .. } = ty else {
            continue;
        };
        if !properties
            .iter()
            .any(|(key, property)| property.is_static || renamed.contains_key(key))
        {
            continue;
        }
        *properties = std::mem::take(properties)
            .into_iter()
            .map(|(key, mut property)| match renamed.get(&key) {
                Some(&original) => {
                    property.name = original.clone();
                    (original.clone(), property)
                }
                None if property.is_static => (format!("static {key}").into(), property),
                None => (key, property),
            })
            .collect();
    }
}

/// Gives each top-level interface that extends another a first member
/// naming its bases, as the module docs describe, and returns the members'
/// names.
fn base_members(
    module: &Module,
    asset: usize,
    code: &str,
    file: &SourceFile,
    edits: &mut Edits,
) -> Vec<String> {
    let mut visitor = BaseMembers {
        code,
        file,
        kind: format!("{asset}_"),
        names: Names::new(code, BASES_PREFIX),
        members: Vec::new(),
        edits,
    };
    module.visit_with(&mut visitor);
    visitor.members
}

struct BaseMembers<'a> {
    code: &'a str,
    file: &'a SourceFile,
    /// The asset's index, which keeps the names unique across files.
    kind: String,
    names: Names<'a>,
    members: Vec<String>,
    edits: &'a mut Edits,
}

impl Visit for BaseMembers<'_> {
    fn visit_ts_interface_decl(&mut self, decl: &TsInterfaceDecl) {
        let mut own: HashSet<&str> = decl
            .type_params
            .iter()
            .flat_map(|params| &params.params)
            .map(|param| param.name.sym.as_str())
            .collect();
        own.insert(decl.id.sym.as_str());
        let (code, file) = (self.code, self.file);
        let mut bases: Vec<&str> = Vec::new();
        for base in &decl.extends {
            let mut spans = Vec::new();
            if matches!(&*base.expr, Expr::Ident(_) | Expr::Member(_)) {
                spans.push(base.expr.span());
            }
            let mut refs = TypeNames::default();
            base.type_args.visit_with(&mut refs);
            spans.extend(
                refs.names
                    .iter()
                    .filter(|(_, first)| !refs.params.contains(first))
                    .map(|(span, _)| *span),
            );
            for span in spans {
                let name = &code[offset(file, span.lo)..offset(file, span.hi)];
                let first = name.split('.').next().unwrap_or(name).trim();
                if !own.contains(first) && !bases.contains(&name) {
                    bases.push(name);
                }
            }
        }
        if bases.is_empty() {
            return;
        }
        let member = self.names.next(&self.kind);
        let text = format!("\n{member}: [{}];\n", bases.join(", "));
        // After the body's `{`, so no JSDoc precedes the member.
        let at = offset(file, decl.body.span.lo) + 1;
        self.edits.insert(at, Order::Member, text);
        self.members.push(member);
    }

    fn visit_ts_module_decl(&mut self, _: &TsModuleDecl) {}
}

/// The types named in a base's type arguments, each as its name's span and
/// leftmost identifier, and the type parameters declared there, as by a
/// mapped type or `infer`. A `typeof` or `import()` type names none.
#[derive(Default)]
struct TypeNames {
    names: Vec<(Span, String)>,
    params: HashSet<String>,
}

impl Visit for TypeNames {
    fn visit_ts_type_ref(&mut self, node: &TsTypeRef) {
        let first = leftmost(&node.type_name).sym.to_string();
        self.names.push((node.type_name.span(), first));
        node.visit_children_with(self);
    }

    fn visit_ts_type_param(&mut self, param: &TsTypeParam) {
        self.params.insert(param.name.sym.to_string());
        param.visit_children_with(self);
    }

    fn visit_ts_type_query(&mut self, _: &TsTypeQuery) {}

    fn visit_ts_import_type(&mut self, _: &TsImportType) {}
}

/// Where an insertion goes among others at the same offset.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Order {
    /// An alias goes before the `export` of the statement it's declared for.
    Alias,
    Export,
    /// A member goes before a replacement of the member after it.
    Member,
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

    /// Removes the edits within `range` of `code`, except insertions at its
    /// end other than a syntax marker's, and returns that range's text with
    /// them applied. A marker at the end closes one that opens within, since
    /// none wraps a const's whole type.
    fn take_within(&mut self, code: &str, range: std::ops::Range<usize>) -> String {
        let (within, others) = std::mem::take(&mut self.0).into_iter().partition(|edit| {
            range.start <= edit.lo
                && (edit.lo < range.end || edit.order == Order::Wrap)
                && edit.hi <= range.end
        });
        self.0 = others;
        let mut within = Edits(within);
        for edit in &mut within.0 {
            edit.lo -= range.start;
            edit.hi -= range.start;
        }
        within.apply(&code[range])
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

/// Points each `export {…}` specifier of a const in `consts`, `(const,
/// alias)` from [`Prepared::specifier_consts`], at the alias [`prepare`]
/// typed the const by, in the file ts-doc parsed at `parse_path`. ts-doc
/// doesn't declare a const typed by another type's name, so it reads such a
/// specifier as an identifier it can't resolve.
pub fn link_specifier_consts(api: &mut API, parse_path: &str, consts: &[(Atom, String)]) {
    if consts.is_empty() {
        return;
    }
    let consts: HashMap<String, &Atom> = consts
        .iter()
        .map(|(name, alias)| (format!("{parse_path}:{alias}"), name))
        .collect();
    let aliases: HashMap<&Atom, TypeId> = api
        .types
        .iter()
        .enumerate()
        .filter_map(|(index, ty)| match ty {
            Type::Alias { id, .. } => Some((*consts.get(&**id)?, TypeId(index as u32))),
            _ => None,
        })
        .collect();
    for slot in api.exports.values_mut() {
        if let Type::Identifier { name } = &api.types[slot.0 as usize] {
            if let Some(&alias) = aliases.get(name) {
                *slot = alias;
            }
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

pub(super) fn offset(file: &SourceFile, pos: BytePos) -> usize {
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
        prepare("f.d.ts", code, 0).unwrap_or_else(|e| panic!("{e:#}"))
    }

    fn error(code: &str) -> String {
        format!("{:#}", prepare("f.d.ts", code, 0).unwrap_err())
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
             export declare const a: I, b: (R);\n\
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
             export declare const a: __tsdiff_ref_0, b: __tsdiff_ref_1;\n\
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
    fn consts_typed_by_typeof_a_name_are_typed_by_an_alias() {
        let prepared = rewrite(
            "declare function f(): void;\n\
             /** Docs. */\n\
             export declare const a: typeof f, b: (typeof f);\n\
             declare const c: typeof f;\n\
             export { c as d };",
        );
        assert_eq!(
            prepared.code,
            "declare function f(): void;\n\
             type __tsdiff_ref_0 = typeof f;\n\
             type __tsdiff_ref_1 = typeof f;\n\
             /** Docs. */\n\
             export declare const a: __tsdiff_ref_0, b: __tsdiff_ref_1;\n\
             type __tsdiff_ref_2 = typeof f;\n\
             declare const c: __tsdiff_ref_2;\n\
             export { c as d };"
        );
        assert_eq!(prepared.helpers.len(), 3);
        assert_eq!(
            prepared.specifier_consts,
            [("a", 0), ("b", 1), ("c", 2)]
                .map(|(name, n)| (name.into(), format!("__tsdiff_ref_{n}")))
        );
    }

    #[test]
    fn documented_consts_of_other_types_are_typed_by_an_alias() {
        let prepared = rewrite(
            "declare function o(): void;\n\
             declare function o(x: string): void;\n\
             /** Docs. */\n\
             export declare const a: import(\"./x\").Foo<string> | { f(): void; f(x: string): void }, \
             b: () => void, c: ({});\n\
             export declare const d: string, /** Docs. */ e: string[];\n\
             /** @private */\n\
             declare const f = \"x\", g = -1, h: string;\n\
             export { f, o };\n\
             /** Docs. */\n\
             export declare const i = 1, j = -1, k: string | number",
        );
        assert_eq!(
            prepared.code,
            "import type { Foo } from \"./x\";\n\
             declare function __tsdiff_overload_0(): void;\n\
             declare function o(x: string): void;\n\
             type __tsdiff_ref_0 = Foo<string> | { __tsdiff_overload_2(): void; f(x: string): void };\n\
             /** Docs. */\n\
             export declare const a: __tsdiff_ref_0, b: () => void, c: ({});\n\
             type __tsdiff_ref_1 = string[];\n\
             export declare const d: string, /** Docs. */ e: __tsdiff_ref_1;\n\
             type __tsdiff_ref_2 = \"x\";\n\
             type __tsdiff_ref_3 = -1;\n\
             type __tsdiff_ref_4 = string;\n\
             /** @private */\n\
             declare const f: __tsdiff_ref_2, g: __tsdiff_ref_3, h: __tsdiff_ref_4;\n\
             export { f, o };\n\
             type __tsdiff_ref_5 = 1;\n\
             type __tsdiff_ref_6 = -1;\n\
             type __tsdiff_ref_7 = string | number;\n\
             /** Docs. */\n\
             export declare const i: __tsdiff_ref_5, j: __tsdiff_ref_6, k: __tsdiff_ref_7\n\
             type __tsdiff_overload_s1 = [typeof __tsdiff_overload_0, typeof o];"
        );
        assert_eq!(
            prepared.specifier_consts,
            [
                ("a", 0),
                ("e", 1),
                ("f", 2),
                ("g", 3),
                ("h", 4),
                ("i", 5),
                ("j", 6),
                ("k", 7)
            ]
            .map(|(name, n)| (name.into(), format!("__tsdiff_ref_{n}")))
        );
    }

    #[test]
    fn a_const_initialized_by_an_enum_member_is_typed_by_an_alias() {
        let prepared =
            rewrite("export declare const a = E.A, b = N.E[\"b-c\"], c = E[`A`], d = E.A.B();");
        assert_eq!(
            prepared.code,
            "type __tsdiff_ref_0 = E.A;\n\
             type __tsdiff_ref_1 = N.E[\"b-c\"];\n\
             export declare const a: __tsdiff_ref_0, b: __tsdiff_ref_1, c = E[`A`], d = E.A.B();"
        );
    }

    #[test]
    fn a_marker_closing_at_the_end_of_a_consts_type_moves_into_its_alias() {
        let prepared = rewrite(
            "/** Docs. */\n\
             export declare const c: 1 extends 1 ? 1 : (x: unknown) => x is string;",
        );
        assert_eq!(
            prepared.code,
            "type __tsdiff_ref_0 = 1 extends 1 ? 1 : (x: unknown) => __tsdiff_syntax_is<\"x\", string> ;\n\
             /** Docs. */\n\
             export declare const c: __tsdiff_ref_0;"
        );
    }

    #[test]
    fn other_consts_keep_their_types() {
        let code = "import * as NS from './ns';\n\
                    interface I {}\n\
                    declare const x: string;\n\
                    export declare const q: typeof NS.x;\n\
                    export declare const r: typeof x<string>;\n\
                    export declare const s: typeof s;\n\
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

    #[test]
    fn overloaded_functions_are_renamed_but_the_last() {
        let prepared = rewrite(
            "export declare function f(a: string): void;\n\
             /** Docs. */\n\
             export declare function f(a: number): void;\n\
             declare function g(): void;\n\
             declare function g(a: string): void;\n\
             declare function g(a: number): void;\n\
             export { g as h };",
        );
        assert_eq!(
            prepared.code,
            "export declare function __tsdiff_overload_0(a: string): void;\n\
             /** Docs. */\n\
             export declare function f(a: number): void;\n\
             declare function __tsdiff_overload_2(): void;\n\
             declare function __tsdiff_overload_3(a: string): void;\n\
             declare function g(a: number): void;\n\
             export { g as h };\n\
             type __tsdiff_overload_s1 = [typeof __tsdiff_overload_0, typeof f];\n\
             type __tsdiff_overload_s4 = [typeof __tsdiff_overload_2, typeof __tsdiff_overload_3, typeof g];"
        );
        let sets: Vec<(&str, Vec<&str>, &str)> = prepared
            .overloads
            .sets
            .iter()
            .map(|set| {
                (
                    set.name.as_str(),
                    set.renamed.iter().map(Atom::as_str).collect(),
                    set.alias.as_str(),
                )
            })
            .collect();
        assert_eq!(
            sets,
            [
                ("f", vec!["__tsdiff_overload_0"], "__tsdiff_overload_s1"),
                (
                    "g",
                    vec!["__tsdiff_overload_2", "__tsdiff_overload_3"],
                    "__tsdiff_overload_s4"
                ),
            ]
        );
    }

    #[test]
    fn implicitly_exported_overloads_are_renamed() {
        let prepared = rewrite(
            "import { A } from './a';\n\
             declare function f(a: A): void;\n\
             declare function f(a: number): void;",
        );
        assert_eq!(
            prepared.code,
            "import { A } from './a';\n\
             export declare function __tsdiff_overload_0(a: A): void;\n\
             export declare function f(a: number): void;\n\
             type __tsdiff_overload_s1 = [typeof __tsdiff_overload_0, typeof f];"
        );
    }

    #[test]
    fn overloaded_members_are_renamed_but_the_last() {
        let prepared = rewrite(
            "export interface I {\n\
             \x20 m(a: string): void;\n\
             \x20 'm'(a: number): void;\n\
             \x20 <T>(a: T): void;\n\
             \x20 (a: string): void;\n\
             \x20 new (a: string): I;\n\
             \x20 new (a: number): I;\n\
             \x20 o: { (a: string): void; (a: number): void };\n\
             }\n\
             export declare class C {\n\
             \x20 constructor(a: string);\n\
             \x20 constructor(a: number);\n\
             \x20 static s(a: string): void;\n\
             \x20 static s(a: number): void;\n\
             \x20 'q'(a: string): void;\n\
             \x20 q(a: number): void;\n\
             }",
        );
        assert_eq!(
            prepared.code,
            "export interface I {\n\
             \x20 __tsdiff_overload_0(a: string): void;\n\
             \x20 'm'(a: number): void;\n\
             \x20 __tsdiff_overload_1<T>(a: T): void;\n\
             \x20 (a: string): void;\n\
             \x20 __tsdiff_overload_2 (a: string): I;\n\
             \x20 new (a: number): I;\n\
             \x20 o: { __tsdiff_overload_3(a: string): void; (a: number): void };\n\
             }\n\
             export declare class C {\n\
             \x20 __tsdiff_overload_4(a: string);\n\
             \x20 constructor(a: number);\n\
             \x20 static __tsdiff_overload_5(a: string): void;\n\
             \x20 static s(a: number): void;\n\
             \x20 __tsdiff_overload_6(a: string): void;\n\
             \x20 q(a: number): void;\n\
             }"
        );
        let members: Vec<(&str, &str, bool)> = prepared
            .overloads
            .members
            .iter()
            .map(|member| {
                (
                    member.name.as_str(),
                    member.target.as_str(),
                    member.constructor,
                )
            })
            .collect();
        assert_eq!(
            members,
            [
                ("__tsdiff_overload_0", "m", false),
                ("__tsdiff_overload_1", "", false),
                ("__tsdiff_overload_2", "constructor", false),
                ("__tsdiff_overload_3", "", false),
                ("__tsdiff_overload_4", "constructor", true),
                ("__tsdiff_overload_5", "s", false),
                ("__tsdiff_overload_6", "q", false),
            ]
        );
    }

    /// Signatures are only renamed when they're all exported or all not, or
    /// when ts-doc would give each the same name and kind of property, and
    /// never in a namespace.
    #[test]
    fn other_same_named_declarations_are_left_alone() {
        let code = "declare function f(a: string): void;\n\
                    export declare function f(a: number): void;\n\
                    export declare function g(): void;\n\
                    export declare class C {\n\
                    \x20 [Symbol.iterator](): void;\n\
                    \x20 [Symbol.iterator](a: string): void;\n\
                    \x20 0(a: string): void;\n\
                    \x20 0(a: number): void;\n\
                    \x20 get p(): string;\n\
                    \x20 set p(v: string);\n\
                    }\n\
                    export interface I {\n\
                    \x20 n: () => void;\n\
                    \x20 n(a: string): void;\n\
                    }\n\
                    export declare namespace N {\n\
                    \x20 function h(a: string): void;\n\
                    \x20 function h(a: number): void;\n\
                    \x20 interface J {\n\
                    \x20   m(a: string): void;\n\
                    \x20   m(a: number): void;\n\
                    \x20 }\n\
                    }\n\
                    export {};";
        let prepared = rewrite(code);
        assert_eq!(prepared.code, code);
        assert!(prepared.overloads.sets.is_empty());
        assert!(prepared.overloads.members.is_empty());
    }

    /// Every index signature's parameter is renamed, unless it's in a
    /// namespace or its name is escaped, and a method named like it can
    /// then be renamed.
    #[test]
    fn index_signature_parameters_are_renamed() {
        let prepared = rewrite(
            "export interface I {\n\
             \x20 [k: string]: unknown;\n\
             \x20 [key: `a${string}`]: 2;\n\
             \x20 k(a: string): void;\n\
             \x20 k(a: number): void;\n\
             }\n\
             export declare class C { static [k: string]: number; }\n\
             export type T = { [\\u006b: string]: unknown };\n\
             export declare namespace N {\n\
             \x20 interface J { [k: string]: unknown; }\n\
             }",
        );
        assert_eq!(
            prepared.code,
            "export interface I {\n\
             \x20 [__tsdiff_index_0: string]: unknown;\n\
             \x20 [__tsdiff_index_1: `a${string}`]: 2;\n\
             \x20 __tsdiff_overload_0(a: string): void;\n\
             \x20 k(a: number): void;\n\
             }\n\
             export declare class C { static [__tsdiff_index_2: string]: \
             __tsdiff_syntax_modifiers<\"static\", number> ; }\n\
             export type T = { [\\u006b: string]: unknown };\n\
             export declare namespace N {\n\
             \x20 interface J { [k: string]: unknown; }\n\
             }"
        );
        let renamed: Vec<(&str, &str, &str)> = prepared
            .index_signatures
            .iter()
            .map(|index| {
                (
                    index.name.as_str(),
                    index.original.as_str(),
                    index.key.as_str(),
                )
            })
            .collect();
        assert_eq!(
            renamed,
            [
                ("__tsdiff_index_0", "k", "[string]"),
                ("__tsdiff_index_1", "key", "[`a${string}`]"),
                ("__tsdiff_index_2", "k", "static [string]"),
            ]
        );
        assert_eq!(prepared.overloads.members.len(), 1);
        assert_eq!(prepared.overloads.members[0].target, "k");
    }

    /// A class instance member named like a static member gets a reserved
    /// name, one for each name, which its overloads target. A constructor,
    /// and a class in a namespace or `declare global`, are left alone.
    #[test]
    fn instance_members_named_like_static_members_are_renamed() {
        let prepared = rewrite(
            "export declare class C {\n\
             \x20 constructor(a: string);\n\
             \x20 static type: string;\n\
             \x20 type: string;\n\
             \x20 m(a: string): void;\n\
             \x20 m(a: number): void;\n\
             \x20 static m(): void;\n\
             \x20 static g(): void;\n\
             \x20 get g(): number;\n\
             \x20 set g(v: number);\n\
             }\n\
             export declare namespace N {\n\
             \x20 class D { static t(): void; t: number; }\n\
             }\n\
             declare global {\n\
             \x20 class G { static t(): void; t: number; }\n\
             }",
        );
        assert_eq!(
            prepared.code,
            "export declare class C {\n\
             \x20 constructor(a: string);\n\
             \x20 static type: __tsdiff_syntax_modifiers<\"static\", string> ;\n\
             \x20 __tsdiff_member_0: string;\n\
             \x20 __tsdiff_overload_0(a: string): void;\n\
             \x20 __tsdiff_member_1(a: number): void;\n\
             \x20 static m(): void;\n\
             \x20 static g(): void;\n\
             \x20 get __tsdiff_member_2(): number;\n\
             \x20 set __tsdiff_member_2(v: number);\n\
             }\n\
             export declare namespace N {\n\
             \x20 class D { static t(): void; t: number; }\n\
             }\n\
             declare global {\n\
             \x20 class G { static t(): void; t: number; }\n\
             }"
        );
        let separated: Vec<(&str, &str)> = prepared
            .instance_members
            .iter()
            .map(|(name, original)| (name.as_str(), original.as_str()))
            .collect();
        assert_eq!(
            separated,
            [
                ("__tsdiff_member_0", "type"),
                ("__tsdiff_member_1", "m"),
                ("__tsdiff_member_2", "g"),
            ]
        );
        let members: Vec<(&str, &str)> = prepared
            .overloads
            .members
            .iter()
            .map(|member| (member.name.as_str(), member.target.as_str()))
            .collect();
        assert_eq!(members, [("__tsdiff_overload_0", "__tsdiff_member_1")]);
    }

    #[test]
    fn overload_names_avoid_the_files_text() {
        let prepared = rewrite(
            "// __tsdiff_overload_\n\
             export declare function f(a: string): void;\n\
             export declare function f(a: number): void;",
        );
        assert_eq!(
            prepared.code,
            "// __tsdiff_overload_\n\
             export declare function ___tsdiff_overload_0(a: string): void;\n\
             export declare function f(a: number): void;\n\
             type ___tsdiff_overload_s1 = [typeof ___tsdiff_overload_0, typeof f];"
        );
    }

    #[test]
    fn interfaces_name_their_bases_in_a_first_member() {
        let prepared = prepare(
            "f.d.ts",
            "export interface A extends B, C.D<E, F<G>> { x: string }\n\
             export interface H<T> extends Omit<T, 'a'>, I<T, J> {}\n\
             export default interface K extends L {/** Doc. */ m(a: string): void; m(a: number): void}\n\
             export interface M extends N<M> {}\n\
             export interface V {}",
            3,
        )
        .unwrap_or_else(|e| panic!("{e:#}"));
        assert_eq!(
            prepared.code,
            "export interface A extends B, C.D<E, F<G>> {\n\
             __tsdiff_bases_3_0: [B, C.D, E, F, G];\n x: string }\n\
             export interface H<T> extends Omit<T, 'a'>, I<T, J> {\n\
             __tsdiff_bases_3_1: [Omit, I, J];\n}\n\
             export default interface K extends L {\n\
             __tsdiff_bases_3_2: [L];\n\
             /** Doc. */ __tsdiff_overload_0(a: string): void; m(a: number): void}\n\
             export interface M extends N<M> {\n\
             __tsdiff_bases_3_3: [N];\n}\n\
             export interface V {}"
        );
        assert_eq!(
            prepared.bases,
            [
                "__tsdiff_bases_3_0",
                "__tsdiff_bases_3_1",
                "__tsdiff_bases_3_2",
                "__tsdiff_bases_3_3"
            ]
        );
    }

    /// A base's type arguments name no type parameter, whether the
    /// interface's or one they declare, and nothing in `typeof` or
    /// `import()`.
    #[test]
    fn base_members_leave_out_type_parameters() {
        let prepared = rewrite(
            "export interface A<T> extends B<{ [K in keyof C]: K }, T, D extends [infer E] ? E : never> {}\n\
             export interface F extends G<typeof h, import('i').J> {}",
        );
        assert_eq!(
            prepared.code,
            "import type { J } from \"i\";\n\
             export interface A<T> extends B<{ [K in keyof C]: K }, T, \
             D extends [__tsdiff_syntax_infer<\"E\", infer E> ] ? E : never> {\n\
             __tsdiff_bases_0_0: [B, C, D];\n}\n\
             export interface F extends G<typeof h, J> {\n\
             __tsdiff_bases_0_1: [G];\n}"
        );
    }

    #[test]
    fn base_members_skip_namespaces() {
        let code = "export declare namespace N {\n\
                    \x20 interface A extends B {}\n\
                    }\n\
                    declare global {\n\
                    \x20 interface Window extends B {}\n\
                    }\n\
                    declare module 'm' {\n\
                    \x20 interface C extends B {}\n\
                    }\n\
                    export interface B {}";
        let prepared = rewrite(code);
        assert_eq!(prepared.code, code);
        assert!(prepared.bases.is_empty());
    }

    #[test]
    fn base_member_names_avoid_the_files_text() {
        let prepared = rewrite(
            "// __tsdiff_bases_\n\
             export interface A extends B {}\n\
             export interface B {}",
        );
        assert_eq!(prepared.bases, ["___tsdiff_bases_0_0"]);
    }

    fn folded(code: &str) -> API {
        let prepared = rewrite(code);
        let mut api = ts_doc::parse(std::path::Path::new("/f.d.ts"), prepared.code);
        fold_overloads(&mut api, "/f.d.ts", &prepared.overloads);
        api
    }

    /// `(id, name, access, return type)` of each signature in `ty`, an
    /// intersection of functions.
    fn signatures(api: &API, ty: TypeId) -> Vec<(String, String, String, String)> {
        let Type::Intersection { types } = &api.types[ty.0 as usize] else {
            panic!("{:?}", api.types[ty.0 as usize]);
        };
        let text = |value: &Option<Atom>| value.as_deref().unwrap_or("-").to_string();
        types
            .iter()
            .map(|&signature| match &api.types[signature.0 as usize] {
                Type::Function {
                    id,
                    name,
                    access,
                    return_type,
                    ..
                } => (
                    text(id),
                    text(name),
                    text(access),
                    format!("{:?}", api.types[return_type.0 as usize]),
                ),
                other => panic!("{other:?}"),
            })
            .collect()
    }

    #[test]
    fn overloaded_functions_fold_into_an_intersection() {
        let api = folded(
            "export declare function a(): void;\n\
             export declare function f(a: string): void;\n\
             export declare function b(): void;\n\
             /** @deprecated */\n\
             export declare function f(a: number): void;\n\
             declare function g(): void;\n\
             declare function g(a: string): void;\n\
             export { g as h };",
        );
        let exports: Vec<&str> = api.exports.keys().map(Atom::as_str).collect();
        assert_eq!(exports, ["a", "f", "b", "h"]);
        let signature = |name: &str, access: &str| {
            (
                format!("/f.d.ts:{name}"),
                name.to_string(),
                access.to_string(),
                "Void".to_string(),
            )
        };
        assert_eq!(
            signatures(&api, api.exports[&Atom::from("f")]),
            [signature("f", "-"), signature("f", "private")]
        );
        // ts-doc names a function after its export.
        let renamed = (
            "/f.d.ts:g".to_string(),
            "h".to_string(),
            "-".to_string(),
            "Void".to_string(),
        );
        assert_eq!(
            signatures(&api, deref(&api, api.exports[&Atom::from("h")]).unwrap()),
            [renamed.clone(), renamed]
        );
    }

    #[test]
    fn overloaded_members_fold_into_an_intersection() {
        let api = folded(
            "export interface I {\n\
             \x20 /** First. */\n\
             \x20 m(a: string): void;\n\
             \x20 p: string;\n\
             \x20 /** @private */\n\
             \x20 m(a: number): void;\n\
             }\n\
             export declare class C {\n\
             \x20 /** @deprecated */\n\
             \x20 constructor(a: string);\n\
             \x20 /** @deprecated */\n\
             \x20 constructor(a: number);\n\
             }",
        );
        let Type::Interface { properties, .. } =
            &api.types[api.exports[&Atom::from("I")].0 as usize]
        else {
            panic!("{:?}", api.types[api.exports[&Atom::from("I")].0 as usize]);
        };
        let keys: Vec<&str> = properties.keys().map(Atom::as_str).collect();
        assert_eq!(keys, ["m", "p"]);
        assert_eq!(properties[&Atom::from("m")].access, None);
        assert_eq!(
            signatures(&api, properties[&Atom::from("m")].value),
            [
                ("-".into(), "-".into(), "-".into(), "Void".into()),
                ("-".into(), "-".into(), "private".into(), "Void".into()),
            ]
        );
        let Type::Function { description, .. } =
            &api.types[match &api.types[properties[&Atom::from("m")].value.0 as usize] {
                Type::Intersection { types } => types[0].0 as usize,
                other => panic!("{other:?}"),
            }]
        else {
            panic!("not a function");
        };
        assert_eq!(description.as_deref(), Some("First."));

        let Type::Interface { properties, .. } =
            &api.types[api.exports[&Atom::from("C")].0 as usize]
        else {
            panic!("{:?}", api.types[api.exports[&Atom::from("C")].0 as usize]);
        };
        let keys: Vec<&str> = properties.keys().map(Atom::as_str).collect();
        assert_eq!(keys, ["constructor"]);
        assert_eq!(
            properties[&Atom::from("constructor")].access.as_deref(),
            Some("private")
        );
        assert_eq!(
            signatures(&api, properties[&Atom::from("constructor")].value),
            [
                ("-".into(), "-".into(), "private".into(), "Void".into()),
                ("-".into(), "-".into(), "private".into(), "Void".into()),
            ]
        );
    }
}
