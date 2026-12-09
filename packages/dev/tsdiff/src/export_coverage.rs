//! Finds the exports TypeScript sees in a package's declarations entry that
//! its `api.json` lacks, with the form of each one's declaration, since
//! ts-doc drops some forms without a trace. An enum, a namespace declaration
//! or a namespace import that `api.json` has only as a plain name is lacking
//! too, and so is an enum merged with a namespace declaration, as its node
//! lacks the namespace's members.
//!
//! It's a second opinion on [`TsdiffGraph`](crate::graph::TsdiffGraph): it
//! parses the declaration files itself and computes the exports as
//! TypeScript's checker does, sharing only the graph's [`Resolver`]. It
//! reads the files from disk, never the graph's rewritten text, so the names
//! the graph adds never appear.
//!
//! - A local export shadows an `export *` of the same name, `export *`
//!   doesn't bring in `default`, and a name that two `export *`s bring in
//!   from different declarations is ambiguous and left out.
//! - In a declaration file without `export {…}`, `export *`, `export =` or
//!   `export default` of an expression, every top-level declaration is
//!   exported, even without `export`.
//! - `export *` is followed into every declaration file the graph follows. A
//!   module it doesn't follow, such as an external one, adds nothing.
//! - `declare module '…'` and `declare global` blocks export nothing.
//! - A file that doesn't parse exports nothing. The graph fails its package.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use swc_core::common::{sync::Lrc, FileName, SourceMap};
use swc_core::ecma::ast::{
    Decl, DefaultDecl, ExportSpecifier, Expr, ImportSpecifier, Module as Ast, ModuleDecl,
    ModuleExportName, ModuleItem, Pat, Stmt, Str, TsModuleName, TsModuleRef,
};
use swc_core::ecma::atoms::Atom;
use swc_core::ecma::parser::{parse_file_as_module, Syntax, TsSyntax};

use crate::api_json::TypeNode;
use crate::graph::{Resolution, Resolver};

/// An export of a package that its `api.json` lacks. `export =` has the name
/// `export=`.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct DroppedExport {
    pub name: String,
    pub reason: DropReason,
}

/// The form of a dropped export's declaration.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DropReason {
    /// An `enum`.
    Enum,
    /// A namespace declaration, `declare namespace N {…}`.
    Namespace,
    /// `export * as ns from '…'`.
    ExportStarAs,
    /// `import * as ns from '…'`, exported.
    NamespaceImport,
    /// `export = x`.
    ExportEquals,
    /// `export default x`, of a name rather than a declaration.
    ExportDefaultName,
    /// A declaration exported because its file has no export statement.
    ImplicitExport,
    /// None of the above.
    Other,
}

impl fmt::Display for DropReason {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            DropReason::Enum => "enum",
            DropReason::Namespace => "namespace",
            DropReason::ExportStarAs => "`export * as`",
            DropReason::NamespaceImport => "`import * as`",
            DropReason::ExportEquals => "`export =`",
            DropReason::ExportDefaultName => "`export default` of a name",
            DropReason::ImplicitExport => "implicit export",
            DropReason::Other => "unclassified",
        })
    }
}

/// The exports of the declarations entry `entry` that an `api.json` with
/// `exports` lacks, sorted by name: those missing from `exports`, the enums,
/// namespace declarations and namespace imports it has only as a name, and
/// the enums merged with a namespace declaration, whose members it lacks,
/// as `namespace`. `types_from_source` holds `RepoConfig::types_from_source`
/// templates.
pub fn dropped_exports(
    entry: &Path,
    types_from_source: &[String],
    exports: &IndexMap<String, TypeNode>,
) -> Vec<DroppedExport> {
    let Ok(entry) = entry.canonicalize() else {
        return Vec::new();
    };
    let mut scan = Scan::new(types_from_source.to_vec());
    let root = scan.intern(entry);
    let table = scan.table(root);
    let mut dropped = Vec::new();
    for (name, slot) in table.iter() {
        let Slot::Entry(module) = *slot else {
            continue;
        };
        let node = exports.get(name.as_str());
        if node.is_some_and(|node| {
            !matches!(node, TypeNode::Identifier { .. } | TypeNode::Enum { .. })
        }) {
            continue;
        }
        let trace = scan.trace_own(module, name);
        let reason = match node {
            None => trace.reason(),
            Some(TypeNode::Identifier { .. }) if trace.is_opaque() => trace.reason(),
            Some(TypeNode::Enum { .. }) if trace.kinds.namespace => DropReason::Namespace,
            Some(_) => continue,
        };
        dropped.push(DroppedExport {
            name: name.to_string(),
            reason,
        });
    }
    dropped.sort();
    dropped
}

/// Lists `dropped`'s names, grouped by reason, e.g.
/// "`E` (enum); `A`, `B` (implicit export)".
pub fn describe(dropped: &[DroppedExport]) -> String {
    let mut by_reason: BTreeMap<DropReason, Vec<String>> = BTreeMap::new();
    for export in dropped {
        by_reason
            .entry(export.reason)
            .or_default()
            .push(format!("`{}`", export.name));
    }
    let groups: Vec<String> = by_reason
        .into_iter()
        .map(|(reason, names)| format!("{} ({reason})", names.join(", ")))
        .collect();
    groups.join("; ")
}

/// The line for `compare`'s health section naming the exports dropped on
/// the branch and not on the base, if any.
pub fn regression(base: &[DroppedExport], branch: &[DroppedExport]) -> Option<String> {
    let new: Vec<DroppedExport> = branch
        .iter()
        .filter(|export| !base.iter().any(|old| old.name == export.name))
        .cloned()
        .collect();
    (!new.is_empty()).then(|| format!("exports newly missing from api.json: {}", describe(&new)))
}

type ModuleId = usize;

/// A declaration file's top level.
#[derive(Default)]
struct Module {
    /// Its own exports, by exported name, with `default` and `export=`.
    exports: HashMap<Atom, Export>,
    /// The specifiers of its `export *`s.
    stars: Vec<Atom>,
    /// Its bindings, by local name.
    locals: HashMap<Atom, Binding>,
}

/// How a module exports a name itself.
enum Export {
    /// A binding exported with `export` or `export {…}`.
    Local(Atom),
    /// A declaration exported because the file has no export statement.
    Implicit(Atom),
    /// `export {name as …} from 'spec'`.
    Reexport { spec: Atom, name: Atom },
    /// `export * as … from 'spec'`.
    StarAs(Atom),
    /// `export default x`, with the name, or `None` for another expression.
    DefaultName(Option<Atom>),
    /// `export = x`, with the name, or `None` for another expression.
    Equals(Option<Atom>),
    /// `export default class …`, `function …` or `interface …`.
    DefaultDecl,
}

/// What a local name binds.
enum Binding {
    Declared(Kinds),
    /// `import {name as …} from 'spec'`. A default import imports `default`.
    Import {
        spec: Atom,
        name: Atom,
    },
    /// `import * as … from 'spec'`.
    ImportStar(Atom),
    /// `import … = …`.
    ImportEquals,
}

/// The kinds of the declarations that merge under one name.
#[derive(Debug, Default, Clone, Copy, PartialEq)]
struct Kinds {
    enum_: bool,
    namespace: bool,
    other: bool,
}

impl Kinds {
    const ENUM: Kinds = Kinds {
        enum_: true,
        namespace: false,
        other: false,
    };
    const NAMESPACE: Kinds = Kinds {
        enum_: false,
        namespace: true,
        other: false,
    };
    const OTHER: Kinds = Kinds {
        enum_: false,
        namespace: false,
        other: true,
    };
}

fn str_atom(value: &Str) -> Atom {
    value.value.to_atom_lossy().into_owned()
}

fn export_name(name: &ModuleExportName) -> Atom {
    name.atom().into_owned()
}

/// The name `export default` or `export =` exports, if the expression is one.
fn expr_name(expr: &Expr) -> Option<Atom> {
    match expr {
        Expr::Ident(ident) => Some(ident.sym.clone()),
        _ => None,
    }
}

impl Module {
    fn parse(path: &Path) -> Module {
        let Ok(code) = std::fs::read_to_string(path) else {
            return Module::default();
        };
        let code = code.strip_prefix('\u{feff}').unwrap_or(&code);
        let map = SourceMap::default();
        let file = map.new_source_file(
            Lrc::new(FileName::Custom(path.display().to_string())),
            code.to_string(),
        );
        let syntax = Syntax::Typescript(TsSyntax {
            dts: true,
            ..Default::default()
        });
        let mut errors = Vec::new();
        match parse_file_as_module(&file, syntax, Default::default(), None, &mut errors) {
            Ok(ast) if errors.is_empty() => Module::of(&ast),
            _ => Module::default(),
        }
    }

    fn of(ast: &Ast) -> Module {
        let mut module = Module::default();
        let is_module = ast.body.iter().any(|item| match item {
            ModuleItem::ModuleDecl(ModuleDecl::TsNamespaceExport(_)) => false,
            ModuleItem::ModuleDecl(ModuleDecl::TsImportEquals(decl)) => {
                decl.is_export || matches!(decl.module_ref, TsModuleRef::TsExternalModuleRef(_))
            }
            ModuleItem::ModuleDecl(_) => true,
            ModuleItem::Stmt(_) => false,
        });
        if !is_module {
            return module;
        }
        let implicit = !ast.body.iter().any(|item| {
            matches!(
                item,
                ModuleItem::ModuleDecl(
                    ModuleDecl::ExportNamed(_)
                        | ModuleDecl::ExportAll(_)
                        | ModuleDecl::ExportDefaultExpr(_)
                        | ModuleDecl::TsExportAssignment(_)
                )
            )
        });
        for item in &ast.body {
            match item {
                ModuleItem::ModuleDecl(decl) => module.add(decl),
                ModuleItem::Stmt(Stmt::Decl(decl)) => {
                    for name in module.declare(decl) {
                        if implicit {
                            module
                                .exports
                                .entry(name.clone())
                                .or_insert(Export::Implicit(name));
                        }
                    }
                }
                ModuleItem::Stmt(_) => {}
            }
        }
        module
    }

    fn add(&mut self, decl: &ModuleDecl) {
        match decl {
            ModuleDecl::Import(import) => {
                let spec = str_atom(&import.src);
                for specifier in &import.specifiers {
                    let (local, binding) = match specifier {
                        ImportSpecifier::Named(named) => (
                            &named.local,
                            Binding::Import {
                                spec: spec.clone(),
                                name: named
                                    .imported
                                    .as_ref()
                                    .map_or_else(|| named.local.sym.clone(), export_name),
                            },
                        ),
                        ImportSpecifier::Default(default) => (
                            &default.local,
                            Binding::Import {
                                spec: spec.clone(),
                                name: "default".into(),
                            },
                        ),
                        ImportSpecifier::Namespace(namespace) => {
                            (&namespace.local, Binding::ImportStar(spec.clone()))
                        }
                    };
                    self.locals.insert(local.sym.clone(), binding);
                }
            }
            ModuleDecl::ExportDecl(export) => {
                for name in self.declare(&export.decl) {
                    self.exports.insert(name.clone(), Export::Local(name));
                }
            }
            ModuleDecl::ExportNamed(named) => {
                let spec = named.src.as_deref().map(str_atom);
                for specifier in &named.specifiers {
                    let (exported, export) = match (specifier, &spec) {
                        (ExportSpecifier::Named(named), spec) => {
                            let orig = export_name(&named.orig);
                            let exported = named.exported.as_ref().map(export_name);
                            let exported = exported.unwrap_or_else(|| orig.clone());
                            let export = match spec {
                                Some(spec) => Export::Reexport {
                                    spec: spec.clone(),
                                    name: orig,
                                },
                                None => Export::Local(orig),
                            };
                            (exported, export)
                        }
                        (ExportSpecifier::Namespace(namespace), Some(spec)) => {
                            (export_name(&namespace.name), Export::StarAs(spec.clone()))
                        }
                        (ExportSpecifier::Default(default), Some(spec)) => (
                            default.exported.sym.clone(),
                            Export::Reexport {
                                spec: spec.clone(),
                                name: "default".into(),
                            },
                        ),
                        (ExportSpecifier::Namespace(_) | ExportSpecifier::Default(_), None) => {
                            continue
                        }
                    };
                    self.exports.insert(exported, export);
                }
            }
            ModuleDecl::ExportDefaultDecl(default) => {
                let name = match &default.decl {
                    DefaultDecl::Class(class) => class.ident.as_ref(),
                    DefaultDecl::Fn(function) => function.ident.as_ref(),
                    DefaultDecl::TsInterfaceDecl(interface) => Some(&interface.id),
                };
                if let Some(name) = name {
                    self.declare_name(name.sym.clone(), Kinds::OTHER);
                }
                self.exports.insert("default".into(), Export::DefaultDecl);
            }
            ModuleDecl::ExportDefaultExpr(default) => {
                self.exports.insert(
                    "default".into(),
                    Export::DefaultName(expr_name(&default.expr)),
                );
            }
            ModuleDecl::ExportAll(all) => self.stars.push(str_atom(&all.src)),
            ModuleDecl::TsImportEquals(decl) => {
                let name = decl.id.sym.clone();
                self.locals.insert(name.clone(), Binding::ImportEquals);
                if decl.is_export {
                    self.exports.insert(name.clone(), Export::Local(name));
                }
            }
            ModuleDecl::TsExportAssignment(assignment) => {
                self.exports.insert(
                    "export=".into(),
                    Export::Equals(expr_name(&assignment.expr)),
                );
            }
            ModuleDecl::TsNamespaceExport(_) => {}
        }
    }

    /// Records `decl`'s names as local declarations and returns them, except
    /// for `declare module '…'` and `declare global`, which bind no name.
    fn declare(&mut self, decl: &Decl) -> Vec<Atom> {
        let (names, kinds) = match decl {
            Decl::Class(class) => (vec![class.ident.sym.clone()], Kinds::OTHER),
            Decl::Fn(function) => (vec![function.ident.sym.clone()], Kinds::OTHER),
            Decl::Var(var) => (
                pattern_names(var.decls.iter().map(|d| &d.name)),
                Kinds::OTHER,
            ),
            Decl::Using(using) => (
                pattern_names(using.decls.iter().map(|d| &d.name)),
                Kinds::OTHER,
            ),
            Decl::TsInterface(interface) => (vec![interface.id.sym.clone()], Kinds::OTHER),
            Decl::TsTypeAlias(alias) => (vec![alias.id.sym.clone()], Kinds::OTHER),
            Decl::TsEnum(enum_) => (vec![enum_.id.sym.clone()], Kinds::ENUM),
            Decl::TsModule(module) => match &module.id {
                TsModuleName::Ident(name) if !module.global => {
                    (vec![name.sym.clone()], Kinds::NAMESPACE)
                }
                TsModuleName::Ident(_) | TsModuleName::Str(_) => (Vec::new(), Kinds::default()),
            },
        };
        for name in &names {
            self.declare_name(name.clone(), kinds);
        }
        names
    }

    fn declare_name(&mut self, name: Atom, kinds: Kinds) {
        let merged = match self.locals.get(&name) {
            Some(Binding::Declared(existing)) => Kinds {
                enum_: existing.enum_ || kinds.enum_,
                namespace: existing.namespace || kinds.namespace,
                other: existing.other || kinds.other,
            },
            _ => kinds,
        };
        self.locals.insert(name, Binding::Declared(merged));
    }
}

/// The names that variable declarations bind. Declaration files only allow
/// plain names.
fn pattern_names<'a>(patterns: impl Iterator<Item = &'a Pat>) -> Vec<Atom> {
    patterns
        .filter_map(|pattern| match pattern {
            Pat::Ident(binding) => Some(binding.id.sym.clone()),
            _ => None,
        })
        .collect()
}

/// Where a module's export of a name comes from.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Slot {
    /// The own export of this module.
    Entry(ModuleId),
    /// Two `export *`s bring in different declarations.
    Ambiguous,
}

type Table = HashMap<Atom, Slot>;

/// What an export resolves to.
#[derive(Debug, PartialEq)]
enum Identity {
    /// A module's local declaration.
    Declaration(ModuleId, Atom),
    /// A module's namespace object, from `import *` or `export * as`.
    Namespace(ModuleId),
    /// Something the scan can't follow.
    Unknown,
}

/// An export, followed to what it resolves to.
struct Trace {
    identity: Identity,
    /// The outermost form on the way that ts-doc may not extract.
    form: Option<DropReason>,
    kinds: Kinds,
}

impl Trace {
    fn unknown(form: Option<DropReason>) -> Trace {
        Trace {
            identity: Identity::Unknown,
            form,
            kinds: Kinds::default(),
        }
    }

    fn with_form(mut self, form: DropReason) -> Trace {
        self.form = Some(form);
        self
    }

    /// Whether `api.json` can have the export only as a name: an enum the
    /// graph doesn't rewrite, a namespace declaration or a module's namespace
    /// object.
    fn is_opaque(&self) -> bool {
        matches!(self.reason(), DropReason::Enum | DropReason::Namespace)
            || matches!(self.identity, Identity::Namespace(_))
    }

    /// An enum or namespace declaration, which ts-doc drops in any form, and
    /// the graph rewrites only an enum, before the form.
    fn reason(&self) -> DropReason {
        let Kinds {
            enum_,
            namespace,
            other,
        } = self.kinds;
        if enum_ && !other {
            DropReason::Enum
        } else if namespace && !other {
            DropReason::Namespace
        } else {
            self.form.unwrap_or(DropReason::Other)
        }
    }
}

/// One package's scan, which parses each declaration file at most once.
struct Scan {
    resolver: Resolver,
    paths: Vec<PathBuf>,
    ids: HashMap<PathBuf, ModuleId>,
    modules: Vec<Option<Rc<Module>>>,
    /// Each specifier's module, if it resolves to a declaration file.
    resolutions: HashMap<(ModuleId, Atom), Option<ModuleId>>,
    /// Each module's exports, or `None` while they're being computed.
    tables: HashMap<ModuleId, Option<Rc<Table>>>,
    /// The exports being traced, which a cycle can reach again.
    tracing: HashSet<(ModuleId, Atom)>,
}

impl Scan {
    fn new(types_from_source: Vec<String>) -> Scan {
        Scan {
            resolver: Resolver::new(types_from_source),
            paths: Vec::new(),
            ids: HashMap::new(),
            modules: Vec::new(),
            resolutions: HashMap::new(),
            tables: HashMap::new(),
            tracing: HashSet::new(),
        }
    }

    fn intern(&mut self, path: PathBuf) -> ModuleId {
        if let Some(&id) = self.ids.get(&path) {
            return id;
        }
        let id = self.paths.len();
        self.paths.push(path.clone());
        self.modules.push(None);
        self.ids.insert(path, id);
        id
    }

    fn module(&mut self, id: ModuleId) -> Rc<Module> {
        if let Some(module) = &self.modules[id] {
            return module.clone();
        }
        let module = Rc::new(Module::parse(&self.paths[id]));
        self.modules[id] = Some(module.clone());
        module
    }

    /// The module `spec` resolves to from module `from`, if it's a
    /// declaration file. The graph already warns about the rest.
    fn resolve(&mut self, from: ModuleId, spec: &Atom) -> Option<ModuleId> {
        let key = (from, spec.clone());
        if let Some(&resolved) = self.resolutions.get(&key) {
            return resolved;
        }
        let resolved = match self.resolver.resolve(&self.paths[from], spec) {
            Resolution::Found(path) => Some(self.intern(path)),
            Resolution::External
            | Resolution::Missing(_)
            | Resolution::DeclaredMissing(_)
            | Resolution::Unbuilt(_) => None,
        };
        self.resolver.take_warnings();
        self.resolutions.insert(key, resolved);
        resolved
    }

    /// Module `id`'s exports, as TypeScript's `getExportsOfModule` computes
    /// them, except that an ambiguous name is [`Slot::Ambiguous`].
    fn table(&mut self, id: ModuleId) -> Rc<Table> {
        match self.tables.get(&id) {
            Some(Some(table)) => return table.clone(),
            Some(None) => return Rc::default(),
            None => {}
        }
        self.tables.insert(id, None);
        let table = Rc::new(self.visit(id, &mut HashSet::new()).unwrap_or_default());
        self.tables.insert(id, Some(table.clone()));
        table
    }

    /// Module `id`'s exports, or `None` if this computation already visited
    /// it, which ends `export *` cycles.
    fn visit(&mut self, id: ModuleId, visited: &mut HashSet<ModuleId>) -> Option<Table> {
        if !visited.insert(id) {
            return None;
        }
        let module = self.module(id);
        let mut table: Table = module
            .exports
            .keys()
            .map(|name| (name.clone(), Slot::Entry(id)))
            .collect();
        let mut starred = Table::new();
        for spec in &module.stars {
            let Some(star) = self.resolve(id, spec) else {
                continue;
            };
            let Some(exports) = self.visit(star, visited) else {
                continue;
            };
            for (name, slot) in exports {
                if &*name == "default" || &*name == "export=" {
                    continue;
                }
                match starred.get(&name).copied() {
                    None => {
                        starred.insert(name, slot);
                    }
                    Some(existing) => {
                        if !self.same(existing, slot, &name) {
                            starred.insert(name, Slot::Ambiguous);
                        }
                    }
                }
            }
        }
        for (name, slot) in starred {
            table.entry(name).or_insert(slot);
        }
        Some(table)
    }

    /// Whether two slots export `name` from the same declaration. A slot
    /// that can't be followed counts as the same.
    fn same(&mut self, a: Slot, b: Slot, name: &Atom) -> bool {
        let (Slot::Entry(a), Slot::Entry(b)) = (a, b) else {
            return false;
        };
        if a == b {
            return true;
        }
        let a = self.trace_own(a, name).identity;
        let b = self.trace_own(b, name).identity;
        a == Identity::Unknown || b == Identity::Unknown || a == b
    }

    /// Follows module `id`'s export of `name`, its own or through `export *`.
    fn trace_export(&mut self, id: ModuleId, name: &Atom) -> Trace {
        if self.module(id).exports.contains_key(name) {
            return self.trace_own(id, name);
        }
        match self.table(id).get(name) {
            Some(&Slot::Entry(module)) => self.trace_own(module, name),
            Some(Slot::Ambiguous) | None => Trace::unknown(None),
        }
    }

    /// Follows module `id`'s own export of `name`.
    fn trace_own(&mut self, id: ModuleId, name: &Atom) -> Trace {
        let key = (id, name.clone());
        if !self.tracing.insert(key.clone()) {
            return Trace::unknown(None);
        }
        let module = self.module(id);
        let trace = match module.exports.get(name) {
            Some(Export::Local(local)) => self.trace_local(id, local),
            Some(Export::Implicit(local)) => self
                .trace_local(id, local)
                .with_form(DropReason::ImplicitExport),
            Some(Export::Reexport { spec, name }) => match self.resolve(id, spec) {
                Some(module) => self.trace_export(module, name),
                None => Trace::unknown(None),
            },
            Some(Export::StarAs(spec)) => Trace {
                identity: match self.resolve(id, spec) {
                    Some(module) => Identity::Namespace(module),
                    None => Identity::Unknown,
                },
                form: Some(DropReason::ExportStarAs),
                kinds: Kinds::default(),
            },
            Some(Export::DefaultName(local)) => match local {
                Some(local) => self.trace_local(id, local),
                None => Trace::unknown(None),
            }
            .with_form(DropReason::ExportDefaultName),
            Some(Export::Equals(local)) => match local {
                Some(local) => self.trace_local(id, local),
                None => Trace::unknown(None),
            }
            .with_form(DropReason::ExportEquals),
            Some(Export::DefaultDecl) => Trace {
                identity: Identity::Declaration(id, name.clone()),
                form: None,
                kinds: Kinds::OTHER,
            },
            None => Trace::unknown(None),
        };
        self.tracing.remove(&key);
        trace
    }

    /// Follows module `id`'s local binding `local`.
    fn trace_local(&mut self, id: ModuleId, local: &Atom) -> Trace {
        let module = self.module(id);
        match module.locals.get(local) {
            Some(Binding::Declared(kinds)) => Trace {
                identity: Identity::Declaration(id, local.clone()),
                form: None,
                kinds: *kinds,
            },
            Some(Binding::Import { spec, name }) => match self.resolve(id, spec) {
                Some(module) => self.trace_export(module, name),
                None => Trace::unknown(None),
            },
            Some(Binding::ImportStar(spec)) => Trace {
                identity: match self.resolve(id, spec) {
                    Some(module) => Identity::Namespace(module),
                    None => Identity::Unknown,
                },
                form: Some(DropReason::NamespaceImport),
                kinds: Kinds::default(),
            },
            Some(Binding::ImportEquals) | None => Trace::unknown(None),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::graph::test_util::{temp_root, write};

    /// Every export of `files`' `index.d.ts`, with its reason.
    fn exports(files: &[(&str, &str)]) -> Vec<(String, DropReason)> {
        let root = temp_root();
        for (path, contents) in files {
            write(root.path(), path, contents);
        }
        dropped_exports(&root.path().join("index.d.ts"), &[], &IndexMap::new())
            .into_iter()
            .map(|export| (export.name, export.reason))
            .collect()
    }

    fn names(files: &[(&str, &str)]) -> Vec<String> {
        exports(files).into_iter().map(|(name, _)| name).collect()
    }

    #[test]
    fn own_exports_shadow_star_exports_which_skip_default() {
        assert_eq!(
            exports(&[
                (
                    "index.d.ts",
                    "export * from './a';\nexport declare const A: number;"
                ),
                (
                    "a.d.ts",
                    "export declare enum A {}\nexport interface B {}\n\
                     export default interface D {}"
                ),
            ]),
            [
                ("A".to_string(), DropReason::Other),
                ("B".to_string(), DropReason::Other)
            ]
        );
    }

    #[test]
    fn a_name_two_stars_bring_from_different_declarations_is_left_out() {
        assert_eq!(
            names(&[
                (
                    "index.d.ts",
                    "export * from './a';\nexport * from './b';\nexport * from './c';"
                ),
                (
                    "a.d.ts",
                    "export interface X {}\nexport * from './shared';\nexport { Z } from './z';"
                ),
                (
                    "b.d.ts",
                    "export interface X {}\nexport * from './shared';\nimport { Z } from './z';\n\
                     export { Z };"
                ),
                ("c.d.ts", "export interface C {}"),
                ("shared.d.ts", "export interface Y {}"),
                ("z.d.ts", "export interface Z {}"),
            ]),
            ["C", "Y", "Z"]
        );
    }

    #[test]
    fn stars_follow_declaration_files_only_and_terminate_on_cycles() {
        assert_eq!(
            names(&[
                (
                    "index.d.ts",
                    "export * from 'node:fs';\nexport * from './missing';\nexport * from './a';\n\
                     export * from 'dep';"
                ),
                ("a.d.ts", "export * from './b';\nexport interface A {}"),
                ("b.d.ts", "export * from './a';\nexport type * from './c';"),
                ("c.d.ts", "export interface C {}"),
                (
                    "node_modules/dep/package.json",
                    r#"{"types": "index.d.ts"}"#
                ),
                ("node_modules/dep/index.d.ts", "export interface Dep {}"),
            ]),
            ["A", "C", "Dep"]
        );
    }

    #[test]
    fn a_file_without_export_statements_exports_its_declarations() {
        assert_eq!(
            exports(&[
                ("index.d.ts", "export * from './implicit';"),
                (
                    "implicit.d.ts",
                    "import { X } from './x';\ninterface I {}\ndeclare const c: number, d: X;\n\
                     declare function f(): void;\ndeclare class K {}\ntype T = 1;\n\
                     declare enum E {}\ndeclare namespace N {}\nimport L = N;\n\
                     export interface S {}\n\
                     declare global { interface G {} }\ndeclare module 'm' { interface M {} }"
                ),
                ("x.d.ts", "export interface X {}"),
            ]),
            [
                ("E".to_string(), DropReason::Enum),
                ("I".to_string(), DropReason::ImplicitExport),
                ("K".to_string(), DropReason::ImplicitExport),
                ("N".to_string(), DropReason::Namespace),
                ("S".to_string(), DropReason::Other),
                ("T".to_string(), DropReason::ImplicitExport),
                ("c".to_string(), DropReason::ImplicitExport),
                ("d".to_string(), DropReason::ImplicitExport),
                ("f".to_string(), DropReason::ImplicitExport),
            ]
        );
    }

    #[test]
    fn only_some_export_statements_turn_off_implicit_exports() {
        for statement in [
            "export {};",
            "export * from './x';",
            "export * as x from './x';",
            "declare const y: number;\nexport default y;",
        ] {
            let index = format!("interface I {{}}\n{statement}");
            assert!(
                !names(&[("index.d.ts", &index), ("x.d.ts", "")]).contains(&"I".to_string()),
                "{statement}"
            );
        }
        assert_eq!(
            exports(&[(
                "index.d.ts",
                "interface I {}\nexport default interface D {}\nexport as namespace G;"
            )]),
            [
                ("I".to_string(), DropReason::ImplicitExport),
                ("default".to_string(), DropReason::Other)
            ]
        );
        assert_eq!(
            exports(&[(
                "index.d.ts",
                "interface I {}\ndeclare function f(): void;\nexport = f;"
            )]),
            [("export=".to_string(), DropReason::ExportEquals)]
        );
    }

    #[test]
    fn a_script_exports_nothing() {
        assert!(names(&[
            ("index.d.ts", "export * from './script';"),
            (
                "script.d.ts",
                "interface I {}\nimport X = N.M;\nexport as namespace G;"
            ),
        ])
        .is_empty());
    }

    #[test]
    fn each_export_is_classified_by_its_declaration_then_its_form() {
        assert_eq!(
            exports(&[
                (
                    "index.d.ts",
                    "export declare enum E {}\nexport declare namespace N.M {}\n\
                     export * as S from './s';\ndeclare const d: number;\nexport default d;\n\
                     import { F, G } from './s';\nexport { F, G as H };\n\
                     export { I } from './implicit';\nimport X = require('x');\nexport { X };\n\
                     declare function o(): void;\ndeclare namespace o {}\nexport { o };"
                ),
                (
                    "s.d.ts",
                    "export declare enum F {}\nexport declare enum F2 {}\n\
                     export { F2 as G };"
                ),
                ("implicit.d.ts", "import './x';\ninterface I {}"),
                ("x.d.ts", ""),
            ]),
            [
                ("E".to_string(), DropReason::Enum),
                ("F".to_string(), DropReason::Enum),
                ("H".to_string(), DropReason::Enum),
                ("I".to_string(), DropReason::ImplicitExport),
                ("N".to_string(), DropReason::Namespace),
                ("S".to_string(), DropReason::ExportStarAs),
                ("X".to_string(), DropReason::Other),
                ("default".to_string(), DropReason::ExportDefaultName),
                ("o".to_string(), DropReason::Other),
            ]
        );
    }

    #[test]
    fn kept_exports_are_not_dropped() {
        let root = temp_root();
        write(
            root.path(),
            "index.d.ts",
            "export interface A {}\nexport declare enum B {}",
        );
        let exports = IndexMap::from([("A".to_string(), TypeNode::Any)]);
        assert_eq!(
            dropped_exports(&root.path().join("index.d.ts"), &[], &exports),
            [DroppedExport {
                name: "B".to_string(),
                reason: DropReason::Enum
            }]
        );
    }

    /// An enum, a namespace declaration or a module's namespace object is
    /// dropped if `api.json` has it only as a name, which is what ts-doc
    /// makes of one it can't read.
    #[test]
    fn opaque_exports_kept_only_as_a_name_are_dropped() {
        let root = temp_root();
        write(
            root.path(),
            "index.d.ts",
            "declare enum E {}\ndeclare namespace N {}\nimport * as ns from './a';\n\
             import * as R from 'react';\ndeclare const x: E;\n\
             export { E, N, ns, R, x };\nexport * as star from './a';\n\
             export * as kept from './a';",
        );
        write(root.path(), "a.d.ts", "export interface A {}");
        let name = |name: &str| TypeNode::Identifier {
            name: name.to_string(),
        };
        let exports = IndexMap::from([
            ("E".to_string(), name("E")),
            ("N".to_string(), name("N")),
            ("ns".to_string(), name("ns")),
            ("R".to_string(), name("R")),
            ("x".to_string(), name("E")),
            ("star".to_string(), name("star")),
            ("kept".to_string(), TypeNode::Any),
        ]);
        let dropped: Vec<_> = dropped_exports(&root.path().join("index.d.ts"), &[], &exports)
            .into_iter()
            .map(|export| (export.name, export.reason))
            .collect();
        assert_eq!(
            dropped,
            [
                ("E".to_string(), DropReason::Enum),
                ("N".to_string(), DropReason::Namespace),
                ("ns".to_string(), DropReason::NamespaceImport),
                ("star".to_string(), DropReason::ExportStarAs),
            ]
        );
    }

    /// An enum in `api.json` isn't dropped, unless a namespace declaration
    /// merges with it, whose members the enum node lacks.
    #[test]
    fn an_enum_merged_with_a_namespace_is_dropped_as_a_namespace() {
        let root = temp_root();
        write(
            root.path(),
            "index.d.ts",
            "export declare enum E {}\nexport declare enum M {}\n\
             export declare namespace M { const m: number; }",
        );
        let enumeration = || TypeNode::Enum {
            id: None,
            name: None,
            is_const: false,
            members: Vec::new(),
            description: None,
            access: None,
        };
        let exports = IndexMap::from([
            ("E".to_string(), enumeration()),
            ("M".to_string(), enumeration()),
        ]);
        assert_eq!(
            dropped_exports(&root.path().join("index.d.ts"), &[], &exports),
            [DroppedExport {
                name: "M".to_string(),
                reason: DropReason::Namespace
            }]
        );
    }

    #[test]
    fn describe_groups_names_by_reason() {
        let dropped = |name: &str, reason| DroppedExport {
            name: name.to_string(),
            reason,
        };
        assert_eq!(
            describe(&[
                dropped("A", DropReason::ImplicitExport),
                dropped("B", DropReason::Enum),
                dropped("C", DropReason::ImplicitExport),
                dropped("export=", DropReason::ExportEquals),
            ]),
            "`B` (enum); `export=` (`export =`); `A`, `C` (implicit export)"
        );
    }

    #[test]
    fn a_regression_names_the_exports_only_the_branch_lacks() {
        let dropped = |name: &str, reason| DroppedExport {
            name: name.to_string(),
            reason,
        };
        let base = [
            dropped("A", DropReason::Enum),
            dropped("B", DropReason::Enum),
        ];
        assert_eq!(regression(&base, &base[..1]), None);
        assert_eq!(
            regression(
                &base,
                &[
                    dropped("A", DropReason::Namespace),
                    dropped("C", DropReason::Other)
                ]
            )
            .unwrap(),
            "exports newly missing from api.json: `C` (unclassified)"
        );
    }
}
