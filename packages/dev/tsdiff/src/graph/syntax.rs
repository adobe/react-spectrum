//! Type syntax ts-doc drops, carried through it in generic type names.
//!
//! ts-doc reads a type predicate, a tuple's optional or rest element,
//! `bigint`, a bigint literal type and `infer` as `any`, drops a mapped
//! type's `?` modifier and a property's `static` and `readonly`, and reads a
//! type parameter that has a constraint as the constraint. Before ts-doc
//! parses a file, [`encode`] wraps each in a reference to a *marker*, a
//! generic type name the file doesn't use, with the syntax's parts as type
//! arguments: names as string literal types, and types as they are. ts-doc
//! reads a name it can't resolve as an identifier and keeps its arguments, so
//! the parts reach its output, and after packaging [`decode`] turns each
//! marker back into the node tsdiff reads. With `M_` for the marker prefix:
//!
//! | Syntax | Rewritten as | Decoded as |
//! | --- | --- | --- |
//! | `x is T`, `this is T` | `M_is<"x", T>` | `typeOperator` `x is` of `T` |
//! | `asserts x` | `M_asserts<"x">` | `typeOperator` `asserts` of `x` |
//! | `asserts x is T` | `M_asserts<"x", T>` | `typeOperator` `asserts x is` of `T` |
//! | `[T?]`, `[a?: T]` | `[M_optional<T>]` | an optional `parameter` without a name |
//! | `[...T]`, `[...a: T]` | `[M_rest<T>]` | a rest `parameter` without a name |
//! | `{ [K in X]?: T }` | `{ [K in X]: M_mapped<true, T> }` | the mapped type's `optional` |
//! | `bigint` | `M_bigint` | identifier `bigint` |
//! | `-12n` | `M_bigint<"-12n">` | identifier `-12n` |
//! | `infer U` | `M_infer<"U", infer U>` | `typeOperator` `infer` of `U` |
//! | `infer U extends C` | `M_infer<"U", infer U, C>` | `typeOperator` `infer` of type parameter `U extends C` |
//! | `<T extends C>` | `<T extends M_param<"T", C>>` | type parameter `T extends C` |
//! | `T` on a cycle, as in `<T extends Array<T>>` | `M_param<"T">` | identifier `T` |
//! | `static readonly x: T` | `static readonly x: M_modifiers<"static", "readonly", T>` | the property's `static` and `readonly` |
//! | `m?(): T` | after parsing, the method's value in `M_modifiers<"optional", …>` | the method's `optional` |
//! | `enum E { A = 1 }` | `interface E { M_enum: M_enum<"enum">; A: M_member<"E", "A", 1> }` | an `enum` node with its members |
//! | `E.A`, `E['b-c']` | the member's marker, which ts-doc resolves it to | identifier `E.A`, or `E['b-c']` |
//! | an enum member's `1 << 2` | `M_expression<"1 << 2">` | identifier `1 << 2` |
//! | `Omit<A, K>`, `Pick<A, K>` | `Omit<A, K, M_utility<"Omit">>` | the application with base identifier `Omit` |
//!
//! `+?` and `-?` give `M_mapped` `"+"` or `"-"`. `infer U` stays inside its
//! marker so that `U` stays declared.
//!
//! ts-doc replaces the name of `Omit` and `Pick` with the type it evaluates,
//! or with the first type argument's name when it can't, and keeps the type
//! arguments, so the name goes in a last one. Where ts-doc merges the type,
//! as a base or as props, it lists the members and drops the arguments,
//! marker included. A file that declares or imports a type named `Omit` or
//! `Pick`, at any depth, leaves that name unmarked, as ts-doc reads a
//! reference to its own as any other generic.
//!
//! ts-doc also reads a class property without a type annotation as `any`,
//! and a declaration file gives a `readonly` property of a literal or enum
//! member type a literal or enum member initializer instead. `encode` makes
//! the initializer its type: `x = "a"` becomes `x: "a"`, `x = -12n` becomes
//! `x: M_bigint<"-12n">`, and `x = E.A` becomes `x: E.A`. Other initializers
//! stay `any`. A const initialized by a bigint or an enum member is typed by
//! an alias of that type (the `rewrite` module). ts-doc reads a class setter
//! whose parameter is destructured as `any` too, so `encode` names the
//! parameter: `set s({ a }: T)` becomes `set s(M_value: T)`. ts-doc leaves
//! out an auto-accessor, as in `static accessor x: T`, so `encode` drops its
//! `accessor`, which leaves the property TypeScript reads it as:
//! `static x: T`.
//!
//! `M_modifiers` wraps the type of a `static` or `readonly` property or index
//! signature, and of a `static` accessor, which ts-doc reads as a property of
//! its type. A class property or accessor without a type annotation, other
//! than a property whose initializer is its type, gets the type
//! ts-doc reads it as, `any`, for the marker to wrap. Elsewhere, as in
//! `P['a']`, the marker decodes to its type. ts-doc reads `typeof a.b` as the
//! node of `b`'s type, marker included, so a member of that type without
//! modifiers gets a marker naming none, which keeps `b`'s off it. A marker
//! hides a member's type from `typeof`, though: ts-doc reads `typeof a.b.c`
//! as the name `a.b.c` when `b`'s type is in one. ts-doc keeps a method's
//! `static`. It parses a method's `?` too, but doesn't write it, so after
//! parsing [`mark_optional_methods`] wraps the value of each optional method,
//! with every signature of an overloaded one, in
//! `M_modifiers<"optional", …>`.
//!
//! ts-doc replaces a type parameter's uses in an exported interface, class,
//! type alias or component. With the constraint in a marker, each use becomes
//! the marker, which decodes to identifier `T`. A component's props that are
//! a type parameter, or a member of an intersection of them, decode to the
//! constraint instead, so its props stay listed. A type parameter that
//! reaches `Omit` or `Pick` keeps its constraint unwrapped: ts-doc evaluates
//! their type arguments, and the marker wouldn't survive that. A parameter
//! reaches them when its declaration passes it to them, in a type or a base,
//! or to a type parameter that reaches them of a generic type alias,
//! interface or class of the file, since ts-doc evaluates a generic that it
//! merges, as a base or as props, with its type arguments. A class's
//! `implements`, which ts-doc doesn't read, passes nothing.
//!
//! The `enums` module rewrites an enum as an interface of markers, which
//! ts-doc otherwise leaves out, and `decode` turns the interface back into an
//! `enum` node, with `const` from `M_enum`'s argument. The `encode` here
//! leaves an enum to that module.
//!
//! ts-doc also reads a type parameter's constraint and default at each of
//! its uses, so a parameter that its own constraint uses, directly or through
//! the constraints and defaults of other parameters in its list, runs it out
//! of stack. Each use on such a cycle becomes `M_param<"T">`, which names no
//! parameter, so ts-doc reads it as it is. ts-doc can't evaluate
//! `Omit<T, "a">` of such a use, which decodes to just that. Outside the
//! constraint, where `T` reads as the constraint (U9), it decodes to
//! `Omit<Omit<T, "a">, "a">`. An unmarked `Omit` of such a use decodes to
//! `T<T, "a">`.
//!
//! A file's prefix is [`PREFIX`], with as many more leading underscores as
//! keep any name the file declares, uses or imports, or gives an enum
//! member, from starting with it, so none of its names is read as a marker.
//! [`canonicalize`] then renames the markers in ts-doc's parse of the file to
//! [`SYNTAX_MARKER`] and their kind, which no TypeScript name can be, so
//! [`decode`] needs no prefix. A marker that `decode` can't place stays in the
//! output, and extraction health counts it.
//!
//! What's still lost: a tuple element's label, which ts-doc drops anyway,
//! the `@returns` description of a function returning a predicate, which
//! ts-doc only keeps on a type it doesn't rebuild, the `?` of a mapped type
//! without a type annotation, the name of a type parameter that reaches
//! `Omit` or `Pick`, at each of its uses, and the `readonly` of a property
//! signature without a type annotation. Generics of other files aren't
//! followed, so a class whose base from another file passes its type
//! parameter on to `Omit` or `Pick` keeps a marker.

use std::collections::{HashMap, HashSet};

use swc_core::common::{BytePos, Span, Spanned};
use swc_core::ecma::ast::{
    Accessibility, AutoAccessor, BigInt, Bool, Class, ClassDecl, ClassExpr, ClassMethod, ClassProp,
    ComputedPropName, Expr, Ident, ImportSpecifier, Key, Lit, MemberExpr, MemberProp, MethodKind,
    Module, ModuleItem, Number, Pat, PropName, Str, TruePlusMinus, TsEntityName, TsEnumDecl,
    TsExprWithTypeArgs, TsFnParam, TsGetterSignature, TsImportEqualsDecl, TsIndexSignature,
    TsInferType, TsInterfaceDecl, TsKeywordType, TsKeywordTypeKind, TsLit, TsLitType, TsMappedType,
    TsPropertySignature, TsSetterSignature, TsThisTypeOrIdent, TsTupleElement, TsType,
    TsTypeAliasDecl, TsTypeAnn, TsTypeParam, TsTypeParamDecl, TsTypeParamInstantiation,
    TsTypePredicate, TsTypeQueryExpr, TsTypeRef, UnaryExpr, UnaryOp,
};
use swc_core::ecma::atoms::Atom;
use swc_core::ecma::visit::{Visit, VisitWith};
use ts_doc::{Type, TypeId, API};

use super::json::Json;

/// What every marker's name in ts-doc's output starts with, followed by its
/// kind.
pub const SYNTAX_MARKER: &str = "__tsdiff_syntax#";

/// The marker prefix of a file whose names don't start with it.
pub(super) const PREFIX: &str = "__tsdiff_syntax_";

/// What a marker stands for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Kind {
    Is,
    Asserts,
    Optional,
    Rest,
    Mapped,
    Bigint,
    Infer,
    Param,
    Modifiers,
    Enum,
    Member,
    Expression,
    Utility,
}

impl Kind {
    const ALL: [Kind; 13] = [
        Kind::Is,
        Kind::Asserts,
        Kind::Optional,
        Kind::Rest,
        Kind::Mapped,
        Kind::Bigint,
        Kind::Infer,
        Kind::Param,
        Kind::Modifiers,
        Kind::Enum,
        Kind::Member,
        Kind::Expression,
        Kind::Utility,
    ];

    pub(super) fn name(self) -> &'static str {
        match self {
            Kind::Is => "is",
            Kind::Asserts => "asserts",
            Kind::Optional => "optional",
            Kind::Rest => "rest",
            Kind::Mapped => "mapped",
            Kind::Bigint => "bigint",
            Kind::Infer => "infer",
            Kind::Param => "param",
            Kind::Modifiers => "modifiers",
            Kind::Enum => "enum",
            Kind::Member => "member",
            Kind::Expression => "expression",
            Kind::Utility => "utility",
        }
    }

    fn named(name: &str) -> Option<Kind> {
        Kind::ALL.into_iter().find(|kind| kind.name() == name)
    }
}

/// The edits that wrap the syntax ts-doc drops in markers named with
/// `prefix`. An empty span inserts its text, and any other span is replaced
/// by it. Edits at the same offset are in the order their texts go.
pub(super) fn encode(module: &Module, prefix: &str) -> Vec<(Span, String)> {
    let mut encoder = Encoder {
        prefix,
        edits: Vec::new(),
        generics: omit_pick_generics(module),
        utilities: utilities(module),
        unwrapped: HashSet::new(),
        cyclic: HashSet::new(),
    };
    module.visit_with(&mut encoder);
    encoder.edits
}

/// `Omit` and `Pick`, unless the module declares or imports the name, at any
/// depth, which ts-doc then reads as any other generic.
fn utilities(module: &Module) -> HashSet<Atom> {
    let mut declared = DeclaredTypes::default();
    module.visit_with(&mut declared);
    ["Omit", "Pick"]
        .into_iter()
        .map(Atom::from)
        .filter(|name| !declared.0.contains(name))
        .collect()
}

/// The names a module declares or imports that can name a generic type.
#[derive(Default)]
struct DeclaredTypes(HashSet<Atom>);

impl Visit for DeclaredTypes {
    fn visit_ts_type_alias_decl(&mut self, decl: &TsTypeAliasDecl) {
        self.0.insert(decl.id.sym.clone());
        decl.visit_children_with(self);
    }

    fn visit_ts_interface_decl(&mut self, decl: &TsInterfaceDecl) {
        self.0.insert(decl.id.sym.clone());
        decl.visit_children_with(self);
    }

    fn visit_class_decl(&mut self, decl: &ClassDecl) {
        self.0.insert(decl.ident.sym.clone());
        decl.visit_children_with(self);
    }

    fn visit_class_expr(&mut self, class: &ClassExpr) {
        self.0
            .extend(class.ident.as_ref().map(|ident| ident.sym.clone()));
        class.visit_children_with(self);
    }

    fn visit_import_specifier(&mut self, specifier: &ImportSpecifier) {
        self.0.insert(specifier.local().sym.clone());
    }

    fn visit_ts_import_equals_decl(&mut self, decl: &TsImportEqualsDecl) {
        self.0.insert(decl.id.sym.clone());
    }
}

/// Closes a marker's type arguments. The space keeps `>` from joining a
/// following `>` or `=`.
const CLOSE: &str = "> ";

struct Encoder<'a> {
    prefix: &'a str,
    edits: Vec<(Span, String)>,
    generics: Generics,
    /// The names of `Omit` and `Pick` that get a utility marker.
    utilities: HashSet<Atom>,
    /// The type parameters of the current declaration whose constraints stay
    /// as they are.
    unwrapped: HashSet<Atom>,
    /// The type parameters whose uses in the constraint or default being
    /// visited are on a cycle, and become a parameter marker with just the
    /// name.
    cyclic: HashSet<Atom>,
}

impl Encoder<'_> {
    /// The text that starts marker `kind`'s type arguments, followed by
    /// `names` as string literal types.
    fn open(&self, kind: Kind, names: &[&str]) -> String {
        let mut text = format!("{}{}<", self.prefix, kind.name());
        for name in names {
            text.push_str(&quote(name));
            text.push_str(", ");
        }
        text
    }

    fn insert(&mut self, at: BytePos, text: impl Into<String>) {
        self.edits.push((Span::new(at, at), text.into()));
    }

    fn replace(&mut self, lo: BytePos, hi: BytePos, text: impl Into<String>) {
        self.edits.push((Span::new(lo, hi), text.into()));
    }

    /// Makes `ty` the last type argument of a marker that `open` starts.
    fn wrap(&mut self, ty: &TsType, open: String) {
        self.insert(ty.span_lo(), open);
        ty.visit_with(self);
        self.insert(ty.span_hi(), CLOSE);
    }

    /// Visits a member whose type is `ty`, wrapping `ty` in a modifiers
    /// marker if the member has `modifiers` or `ty` is `typeof` a member.
    fn member<N: VisitWith<Self>>(
        &mut self,
        member: &N,
        ty: Option<&TsTypeAnn>,
        modifiers: &[&str],
    ) {
        match ty {
            Some(ann) if !modifiers.is_empty() || is_member_query(&ann.type_ann) => {
                let ty = &*ann.type_ann;
                self.insert(ty.span_lo(), self.open(Kind::Modifiers, modifiers));
                member.visit_children_with(self);
                self.insert(ty.span_hi(), CLOSE);
            }
            _ => member.visit_children_with(self),
        }
    }

    /// The type annotation of a class setter's parameter `pat`. ts-doc reads
    /// only a named parameter's, so a destructured one is named.
    fn setter_type<'p>(&mut self, pat: &'p Pat) -> Option<&'p TsTypeAnn> {
        let ann = match pat {
            Pat::Ident(ident) => return ident.type_ann.as_deref(),
            Pat::Object(object) => object.type_ann.as_deref(),
            Pat::Array(array) => array.type_ann.as_deref(),
            _ => return None,
        };
        let name = format!("{}value", self.prefix);
        match ann {
            Some(ann) => self.replace(pat.span_lo(), ann.type_ann.span_lo(), format!("{name}: ")),
            None => self.replace(pat.span_lo(), pat.span_hi(), name),
        }
        ann
    }

    /// Visits a class property or auto-accessor, giving it a type if it has
    /// none: its initializer's, if that's a literal or an enum member, or
    /// else, if it has `modifiers` for a marker to wrap, the `any` that
    /// ts-doc reads it as.
    fn class_property<N: VisitWith<Self> + Spanned>(
        &mut self,
        property: &N,
        key: &PropName,
        value: Option<&Expr>,
        ty: Option<&TsTypeAnn>,
        modifiers: &[&str],
        optional: bool,
    ) {
        if ty.is_some() {
            return self.member(property, ty, modifiers);
        }
        let ty = match value
            .and_then(|value| literal_type(self.prefix, value).or_else(|| enum_member_type(value)))
        {
            Some(ty) => ty,
            None if !modifiers.is_empty() => "any".to_string(),
            None => return property.visit_children_with(self),
        };
        let ty = if modifiers.is_empty() {
            ty
        } else {
            format!("{}{ty}{CLOSE}", self.open(Kind::Modifiers, modifiers))
        };
        key.visit_with(self);
        let optional = if optional { "?" } else { "" };
        // Without an initializer, the property ends after its `;`, if any.
        let (hi, end) = match value {
            Some(value) => (value.span_hi(), ""),
            None => (property.span_hi(), ";"),
        };
        self.replace(key.span_hi(), hi, format!("{optional}: {ty}{end}"));
    }
}

/// The literal type of literal `value`: a string, number, boolean or
/// bigint, or a negative number or bigint. A bigint's is in a marker that
/// starts with `prefix`, as ts-doc reads a bigint literal type as `any`.
pub(super) fn literal_type(prefix: &str, value: &Expr) -> Option<String> {
    let (sign, lit) = match value {
        Expr::Lit(lit) => ("", lit),
        Expr::Unary(UnaryExpr {
            op: UnaryOp::Minus,
            arg,
            ..
        }) => match &**arg {
            Expr::Lit(lit @ (Lit::Num(_) | Lit::BigInt(_))) => ("-", lit),
            _ => return None,
        },
        _ => return None,
    };
    match lit {
        Lit::Str(Str { raw: Some(raw), .. }) | Lit::Num(Number { raw: Some(raw), .. }) => {
            Some(format!("{sign}{raw}"))
        }
        Lit::Bool(Bool { value, .. }) => Some(value.to_string()),
        Lit::BigInt(BigInt { raw: Some(raw), .. }) => Some(format!(
            "{prefix}{}<{}>",
            Kind::Bigint.name(),
            quote(&format!("{sign}{raw}"))
        )),
        _ => None,
    }
}

/// The type that enum member reference `value` names: `E.A`, `N.E.A` or
/// `E['b-c']`. A declaration file allows no other member expression as an
/// initializer (TS1254).
pub(super) fn enum_member_type(value: &Expr) -> Option<String> {
    let Expr::Member(MemberExpr { obj, prop, .. }) = value else {
        return None;
    };
    let obj = entity_name(obj)?;
    match prop {
        MemberProp::Ident(name) => Some(format!("{obj}.{}", name.sym)),
        MemberProp::Computed(ComputedPropName { expr, .. }) => match &**expr {
            Expr::Lit(Lit::Str(Str { raw: Some(raw), .. })) => Some(format!("{obj}[{raw}]")),
            _ => None,
        },
        MemberProp::PrivateName(_) => None,
    }
}

/// `expr` as an entity name, as in `a` or `a.b.c`.
fn entity_name(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Ident(ident) => Some(ident.sym.to_string()),
        Expr::Member(MemberExpr {
            obj,
            prop: MemberProp::Ident(name),
            ..
        }) => Some(format!("{}.{}", entity_name(obj)?, name.sym)),
        _ => None,
    }
}

/// A member's modifiers that ts-doc drops, as a modifiers marker names them.
fn modifiers(is_static: bool, readonly: bool) -> Vec<&'static str> {
    let mut modifiers = Vec::new();
    if is_static {
        modifiers.push("static");
    }
    if readonly {
        modifiers.push("readonly");
    }
    modifiers
}

/// Whether `ty` is `typeof a.b`, which ts-doc reads as the node of member
/// `b`'s type, if `a`'s type has `b`.
fn is_member_query(ty: &TsType) -> bool {
    match ty {
        TsType::TsParenthesizedType(parenthesized) => is_member_query(&parenthesized.type_ann),
        TsType::TsTypeQuery(query) => matches!(
            query.expr_name,
            TsTypeQueryExpr::TsEntityName(TsEntityName::TsQualifiedName(_))
        ),
        _ => false,
    }
}

impl Visit for Encoder<'_> {
    fn visit_module_item(&mut self, item: &ModuleItem) {
        let mut arguments = OmitPickArguments::new(&self.generics);
        item.visit_with(&mut arguments);
        let names = arguments.names;
        let outer = std::mem::replace(&mut self.unwrapped, names);
        item.visit_children_with(self);
        self.unwrapped = outer;
    }

    // The `enums` module rewrites an enum. One it leaves as it is, ts-doc
    // leaves out.
    fn visit_ts_enum_decl(&mut self, _: &TsEnumDecl) {}

    fn visit_class_prop(&mut self, prop: &ClassProp) {
        let modifiers = modifiers(prop.is_static, prop.readonly);
        let value = prop.value.as_deref();
        let ty = prop.type_ann.as_deref();
        self.class_property(prop, &prop.key, value, ty, &modifiers, prop.is_optional);
    }

    // ts-doc leaves an auto-accessor out, so it becomes the property it
    // declares, its modifiers rewritten without `accessor`.
    fn visit_auto_accessor(&mut self, accessor: &AutoAccessor) {
        let Key::Public(key) = &accessor.key else {
            return;
        };
        let mut text = String::new();
        if let Some(accessibility) = accessor.accessibility {
            text.push_str(match accessibility {
                Accessibility::Public => "public ",
                Accessibility::Protected => "protected ",
                Accessibility::Private => "private ",
            });
        }
        for (set, modifier) in [
            (accessor.is_static, "static "),
            (accessor.is_abstract, "abstract "),
            (accessor.is_override, "override "),
        ] {
            if set {
                text.push_str(modifier);
            }
        }
        self.replace(accessor.span_lo(), key.span_lo(), text);
        let value = accessor.value.as_deref();
        let ty = accessor.type_ann.as_deref();
        let modifiers = modifiers(accessor.is_static, false);
        self.class_property(accessor, key, value, ty, &modifiers, false);
    }

    fn visit_class_method(&mut self, method: &ClassMethod) {
        // ts-doc keeps a method's `static`, and reads an accessor as a
        // property of its type.
        let function = &method.function;
        let param = function.params.first();
        let ty = match method.kind {
            MethodKind::Method => return method.visit_children_with(self),
            MethodKind::Getter => function.return_type.as_deref(),
            MethodKind::Setter => param.and_then(|param| self.setter_type(&param.pat)),
        };
        let modifiers = modifiers(method.is_static, false);
        self.member(method, ty, &modifiers);
        if ty.is_some() || modifiers.is_empty() {
            return;
        }
        // Without a type, ts-doc reads it as `any`, so the modifiers wrap
        // that.
        let any = format!("{}any{CLOSE}", self.open(Kind::Modifiers, &modifiers));
        match (method.kind, param) {
            // A getter without parameters or a body ends after its `;`, if
            // any.
            (MethodKind::Getter, None) if function.body.is_none() => {
                self.replace(
                    method.key.span_hi(),
                    method.span_hi(),
                    format!("(): {any};"),
                );
            }
            // The parameter's span ends after its `?`, if any; its pattern's
            // doesn't.
            (MethodKind::Setter, Some(param))
                if matches!(param.pat, Pat::Ident(_) | Pat::Object(_) | Pat::Array(_)) =>
            {
                self.insert(param.span_hi(), format!(": {any}"));
            }
            _ => {}
        }
    }

    fn visit_ts_property_signature(&mut self, signature: &TsPropertySignature) {
        let ty = signature.type_ann.as_deref();
        self.member(signature, ty, &modifiers(false, signature.readonly));
    }

    fn visit_ts_getter_signature(&mut self, signature: &TsGetterSignature) {
        self.member(signature, signature.type_ann.as_deref(), &[]);
    }

    fn visit_ts_setter_signature(&mut self, signature: &TsSetterSignature) {
        let ty = match &signature.param {
            TsFnParam::Ident(ident) => ident.type_ann.as_deref(),
            TsFnParam::Object(object) => object.type_ann.as_deref(),
            TsFnParam::Array(array) => array.type_ann.as_deref(),
            TsFnParam::Rest(_) => None,
        };
        self.member(signature, ty, &[]);
    }

    fn visit_ts_index_signature(&mut self, signature: &TsIndexSignature) {
        let modifiers = modifiers(signature.is_static, signature.readonly);
        self.member(signature, signature.type_ann.as_deref(), &modifiers);
    }

    fn visit_ts_type_param_decl(&mut self, decl: &TsTypeParamDecl) {
        for (param, cyclic) in decl.params.iter().zip(cyclic_uses(decl)) {
            // A use of an enclosing list's parameter on its cycle can be in a
            // list nested in its constraint.
            let outer = self.cyclic.clone();
            self.cyclic.extend(cyclic);
            match &param.constraint {
                Some(constraint) if !self.unwrapped.contains(&param.name.sym) => {
                    self.wrap(constraint, self.open(Kind::Param, &[&param.name.sym]))
                }
                constraint => constraint.visit_with(self),
            }
            param.default.visit_with(self);
            self.cyclic = outer;
        }
    }

    fn visit_ts_type_ref(&mut self, reference: &TsTypeRef) {
        match (&reference.type_name, &reference.type_params) {
            (TsEntityName::Ident(name), None) if self.cyclic.contains(&name.sym) => {
                let text = format!(
                    "{}{}<{}>",
                    self.prefix,
                    Kind::Param.name(),
                    quote(&name.sym)
                );
                self.replace(reference.span.lo, reference.span.hi, text);
            }
            (TsEntityName::Ident(name), Some(args))
                if args.params.len() == 2 && self.utilities.contains(&name.sym) =>
            {
                reference.visit_children_with(self);
                // After the children's edits, which can close a marker at the
                // same offset.
                let text = format!(
                    ", {}{}<{}>",
                    self.prefix,
                    Kind::Utility.name(),
                    quote(&name.sym)
                );
                self.insert(args.params[1].span_hi(), text);
            }
            _ => reference.visit_children_with(self),
        }
    }

    fn visit_ts_type_predicate(&mut self, predicate: &TsTypePredicate) {
        let name = match &predicate.param_name {
            TsThisTypeOrIdent::TsThisType(_) => "this",
            TsThisTypeOrIdent::Ident(ident) => &ident.sym,
        };
        let kind = if predicate.asserts {
            Kind::Asserts
        } else {
            Kind::Is
        };
        match &predicate.type_ann {
            Some(ann) => {
                let ty = &*ann.type_ann;
                let open = self.open(kind, &[name]);
                self.replace(predicate.span.lo, ty.span_lo(), open);
                ty.visit_with(self);
                self.insert(ty.span_hi(), CLOSE);
            }
            None => {
                let text = format!("{}{}<{}>", self.prefix, kind.name(), quote(name));
                self.replace(predicate.span.lo, predicate.span.hi, text);
            }
        }
    }

    fn visit_ts_tuple_element(&mut self, element: &TsTupleElement) {
        match &*element.ty {
            TsType::TsOptionalType(optional) => {
                let ty = &*optional.type_ann;
                self.insert(ty.span_lo(), self.open(Kind::Optional, &[]));
                ty.visit_with(self);
                self.replace(ty.span_hi(), optional.span.hi, CLOSE);
            }
            TsType::TsRestType(rest) => {
                let ty = &*rest.type_ann;
                self.replace(rest.span.lo, ty.span_lo(), self.open(Kind::Rest, &[]));
                ty.visit_with(self);
                self.insert(ty.span_hi(), CLOSE);
            }
            ty => match &element.label {
                Some(Pat::Ident(label)) if label.id.optional => {
                    self.wrap(ty, self.open(Kind::Optional, &[]))
                }
                Some(Pat::Rest(_)) => self.wrap(ty, self.open(Kind::Rest, &[])),
                _ => ty.visit_with(self),
            },
        }
    }

    fn visit_ts_mapped_type(&mut self, mapped: &TsMappedType) {
        mapped.type_param.visit_with(self);
        mapped.name_type.visit_with(self);
        let Some(ty) = &mapped.type_ann else {
            return;
        };
        let modifier = match mapped.optional {
            Some(TruePlusMinus::True) => "true",
            Some(TruePlusMinus::Plus) => "\"+\"",
            Some(TruePlusMinus::Minus) => "\"-\"",
            None => return ty.visit_with(self),
        };
        let open = format!("{}{modifier}, ", self.open(Kind::Mapped, &[]));
        self.wrap(ty, open);
    }

    fn visit_ts_keyword_type(&mut self, keyword: &TsKeywordType) {
        if keyword.kind == TsKeywordTypeKind::TsBigIntKeyword {
            let text = format!("{}{}", self.prefix, Kind::Bigint.name());
            self.replace(keyword.span.lo, keyword.span.hi, text);
        }
    }

    fn visit_ts_lit_type(&mut self, lit: &TsLitType) {
        let TsLit::BigInt(bigint) = &lit.lit else {
            return lit.visit_children_with(self);
        };
        let raw = match &bigint.raw {
            Some(raw) => raw.to_string(),
            None => format!("{}n", bigint.value),
        };
        let text = format!("{}{}<{}>", self.prefix, Kind::Bigint.name(), quote(&raw));
        self.replace(lit.span.lo, lit.span.hi, text);
    }

    fn visit_ts_infer_type(&mut self, infer: &TsInferType) {
        let name = &infer.type_param.name.sym;
        let open = self.open(Kind::Infer, &[name]);
        match &infer.type_param.constraint {
            None => {
                self.insert(infer.span.lo, open);
                self.insert(infer.span.hi, CLOSE);
            }
            Some(constraint) => {
                let text = format!("{open}infer {name}, ");
                self.replace(infer.span.lo, constraint.span_lo(), text);
                constraint.visit_with(self);
                self.insert(constraint.span_hi(), CLOSE);
            }
        }
    }
}

/// The names that are type arguments of `Omit` or `Pick`, or of a generic in
/// `generics` where it passes them on to one, in a type or a base. A class's
/// `implements`, which ts-doc doesn't read, names none.
struct OmitPickArguments<'a> {
    generics: &'a Generics,
    names: HashSet<Atom>,
}

impl<'a> OmitPickArguments<'a> {
    fn new(generics: &'a Generics) -> Self {
        OmitPickArguments {
            generics,
            names: HashSet::new(),
        }
    }

    /// Collects the names among the type arguments `args` of `name`.
    fn reference(&mut self, name: &Atom, args: &TsTypeParamInstantiation) {
        let omit_or_pick = name == "Omit" || name == "Pick";
        let reaching = self.generics.get(name).map_or(&[][..], Vec::as_slice);
        for (position, arg) in args.params.iter().enumerate() {
            if !omit_or_pick && reaching.get(position) != Some(&true) {
                continue;
            }
            let mut arg = &**arg;
            while let TsType::TsParenthesizedType(parenthesized) = arg {
                arg = &*parenthesized.type_ann;
            }
            if let TsType::TsTypeRef(TsTypeRef {
                type_name: TsEntityName::Ident(arg),
                type_params: None,
                ..
            }) = arg
            {
                self.names.insert(arg.sym.clone());
            }
        }
    }
}

impl Visit for OmitPickArguments<'_> {
    fn visit_ts_type_ref(&mut self, reference: &TsTypeRef) {
        if let (TsEntityName::Ident(name), Some(args)) =
            (&reference.type_name, &reference.type_params)
        {
            self.reference(&name.sym, args);
        }
        reference.visit_children_with(self);
    }

    fn visit_ts_expr_with_type_args(&mut self, base: &TsExprWithTypeArgs) {
        if let (Expr::Ident(name), Some(args)) = (&*base.expr, &base.type_args) {
            self.reference(&name.sym, args);
        }
        base.visit_children_with(self);
    }

    fn visit_class(&mut self, class: &Class) {
        if let (Some(Expr::Ident(name)), Some(args)) =
            (class.super_class.as_deref(), &class.super_type_params)
        {
            self.reference(&name.sym, args);
        }
        class.decorators.visit_with(self);
        class.body.visit_with(self);
        class.super_class.visit_with(self);
        class.type_params.visit_with(self);
        class.super_type_params.visit_with(self);
    }
}

/// For each generic type alias, interface and class of a module, by name,
/// whether each of its type parameters reaches a type argument of `Omit` or
/// `Pick`, directly or through such generics. ts-doc evaluates a generic's
/// body with its type arguments when it merges the generic, as a base or as
/// props.
type Generics = HashMap<Atom, Vec<bool>>;

fn omit_pick_generics(module: &Module) -> Generics {
    let mut pass = OmitPickGenerics::default();
    loop {
        pass.changed = false;
        module.visit_with(&mut pass);
        if !pass.changed {
            return pass.generics;
        }
    }
}

/// A pass of [`omit_pick_generics`], which marks the type parameters that
/// reach `Omit` or `Pick` through the generics marked so far. A pass only
/// adds marks, so the passes end, also on a cycle of generics, when one
/// adds none.
#[derive(Default)]
struct OmitPickGenerics {
    generics: Generics,
    changed: bool,
}

impl OmitPickGenerics {
    fn declaration<N>(&mut self, name: &Atom, params: Option<&TsTypeParamDecl>, decl: &N)
    where
        N: for<'a> VisitWith<OmitPickArguments<'a>>,
    {
        let Some(params) = params else {
            return;
        };
        let mut arguments = OmitPickArguments::new(&self.generics);
        decl.visit_with(&mut arguments);
        let names = arguments.names;
        let reaching = self.generics.entry(name.clone()).or_default();
        if reaching.len() < params.params.len() {
            reaching.resize(params.params.len(), false);
        }
        for (reaches, param) in reaching.iter_mut().zip(&params.params) {
            if !*reaches && names.contains(&param.name.sym) {
                *reaches = true;
                self.changed = true;
            }
        }
    }
}

impl Visit for OmitPickGenerics {
    fn visit_ts_type_alias_decl(&mut self, decl: &TsTypeAliasDecl) {
        self.declaration(&decl.id.sym, decl.type_params.as_deref(), decl);
    }

    fn visit_ts_interface_decl(&mut self, decl: &TsInterfaceDecl) {
        self.declaration(&decl.id.sym, decl.type_params.as_deref(), decl);
    }

    fn visit_class_decl(&mut self, decl: &ClassDecl) {
        let params = decl.class.type_params.as_deref();
        self.declaration(&decl.ident.sym, params, &*decl.class);
    }
}

/// `name` as a string literal.
pub(super) fn quote(name: &str) -> String {
    serde_json::to_string(name).expect("serializing a string")
}

/// For each parameter in `decl`, the parameters in `decl` that its
/// constraint and default use on a cycle of such uses, as in
/// `<T extends Array<T>>` or `<T extends Array<U>, U = T>`. ts-doc reads a
/// parameter's constraint and default at each of its uses, so it never
/// finishes reading a cycle.
fn cyclic_uses(decl: &TsTypeParamDecl) -> Vec<HashSet<Atom>> {
    let uses: Vec<Vec<usize>> = decl
        .params
        .iter()
        .map(|param| {
            let mut names = NamesUsed::default();
            param.constraint.visit_with(&mut names);
            param.default.visit_with(&mut names);
            let used = |(_, other): &(usize, &TsTypeParam)| names.0.contains(&other.name.sym);
            decl.params
                .iter()
                .enumerate()
                .filter(used)
                .map(|(i, _)| i)
                .collect()
        })
        .collect();
    // Whether parameter `to` is `from` or used by it, directly or not.
    let reaches = |from: usize, to: usize| {
        let mut seen = vec![false; uses.len()];
        let mut next = vec![from];
        while let Some(at) = next.pop() {
            if at == to {
                return true;
            }
            if !std::mem::replace(&mut seen[at], true) {
                next.extend(&uses[at]);
            }
        }
        false
    };
    uses.iter()
        .enumerate()
        .map(|(user, used)| {
            used.iter()
                .filter(|&&used| reaches(used, user))
                .map(|&used| decl.params[used].name.sym.clone())
                .collect()
        })
        .collect()
}

/// The names used as a type without type arguments.
#[derive(Default)]
struct NamesUsed(HashSet<Atom>);

impl Visit for NamesUsed {
    fn visit_ts_type_ref(&mut self, reference: &TsTypeRef) {
        if let (TsEntityName::Ident(name), None) = (&reference.type_name, &reference.type_params) {
            self.0.insert(name.sym.clone());
        }
        reference.visit_children_with(self);
    }
}

/// Renames the markers named with `prefix` in ts-doc's parse of a file to
/// [`SYNTAX_MARKER`] and their kind.
pub(super) fn canonicalize(api: &mut API, prefix: &str) {
    for ty in &mut api.types {
        if let Type::Identifier { name } = ty {
            if let Some(kind) = name.strip_prefix(prefix).and_then(Kind::named) {
                *name = format!("{SYNTAX_MARKER}{}", kind.name()).into();
            }
        }
    }
}

/// Wraps the value of each optional method in ts-doc's parse of a file in a
/// modifiers marker naming `optional`, as the module docs describe.
pub(super) fn mark_optional_methods(api: &mut API) {
    for index in 0..api.types.len() {
        let (Type::Interface { properties, .. } | Type::Object { properties, .. }) =
            &api.types[index]
        else {
            continue;
        };
        let optional: Vec<(usize, TypeId)> = properties
            .values()
            .enumerate()
            .filter(|(_, property)| property.is_method && property.optional)
            .map(|(position, property)| (position, property.value))
            .collect();
        for (position, value) in optional {
            let base = api.add_type(Type::Identifier {
                name: format!("{SYNTAX_MARKER}{}", Kind::Modifiers.name()).into(),
            });
            let modifier = api.add_type(Type::String {
                value: Some("optional".into()),
            });
            let marker = api.add_type(Type::Application {
                base,
                type_parameters: vec![modifier, value],
            });
            if let Type::Interface { properties, .. } | Type::Object { properties, .. } =
                &mut api.types[index]
            {
                if let Some((_, property)) = properties.get_index_mut(position) {
                    property.value = marker;
                }
            }
        }
    }
}

/// Turns each marker in serialized ts-doc output back into the node it
/// stands for, as the module docs describe. A marker's description and
/// access move to the node.
pub(super) fn decode(json: &mut Json) {
    // These unwrap a parameter marker before its children decode it to the
    // parameter's name.
    match json.get("type").and_then(Json::as_str) {
        Some("typeParameter") => decode_own_constraint(json),
        Some("component") => decode_props(json),
        Some("property" | "method") => decode_modifiers(json),
        Some("interface") => decode_enum(json),
        Some("application") => {
            decode_utility(json);
            decode_omitted_cycle_use(json);
        }
        _ => {}
    }
    match json {
        Json::Array(items) => items.iter_mut().for_each(decode),
        Json::Object(members) => {
            for (key, value) in members {
                // A marker's name stays for its application to decode.
                if !(key == "base" && marker_kind(value).is_some()) {
                    decode(value);
                }
            }
        }
        _ => return,
    }
    // A marker only some parents can place is still a marker after its
    // children are decoded, so the parent decodes it here.
    match json.get("type").and_then(Json::as_str) {
        Some("tuple") => {
            if let Some(Json::Array(elements)) = json.get_mut("elements") {
                elements.iter_mut().for_each(decode_element);
            }
        }
        Some("mapped") => decode_mapped(json),
        _ => {}
    }
    if let Some((kind, args)) = marker(json) {
        if let Some(node) = decode_anywhere(kind, args) {
            replace(json, node);
        }
    }
}

/// A marker node's kind and type arguments.
fn marker(node: &Json) -> Option<(Kind, &[Json])> {
    match node.get("type")?.as_str()? {
        "identifier" => Some((marker_kind(node)?, &[])),
        "application" => {
            let kind = marker_kind(node.get("base")?)?;
            match node.get("typeParameters")? {
                Json::Array(args) => Some((kind, args)),
                _ => None,
            }
        }
        _ => None,
    }
}

fn marker_kind(identifier: &Json) -> Option<Kind> {
    if identifier.get("type")?.as_str()? != "identifier" {
        return None;
    }
    let name = identifier.get("name")?.as_str()?;
    Kind::named(name.strip_prefix(SYNTAX_MARKER)?)
}

/// The node a marker that can be anywhere stands for.
fn decode_anywhere(kind: Kind, args: &[Json]) -> Option<Json> {
    let node = match (kind, args) {
        (Kind::Is, [name, ty]) => operator(&format!("{} is", literal(name)?), ty.clone()),
        (Kind::Asserts, [name]) => {
            let subject = match literal(name)? {
                "this" => Json::object([("type", Json::string("this"))]),
                name => identifier(name),
            };
            operator("asserts", subject)
        }
        (Kind::Asserts, [name, ty]) => {
            operator(&format!("asserts {} is", literal(name)?), ty.clone())
        }
        (Kind::Bigint, []) => identifier("bigint"),
        (Kind::Bigint, [raw]) => identifier(literal(raw)?),
        (Kind::Infer, [name, _]) => operator("infer", identifier(literal(name)?)),
        (Kind::Param, [name]) | (Kind::Param, [name, _]) => identifier(literal(name)?),
        (Kind::Modifiers, args) => modifiers_of(args)?.1.clone(),
        (Kind::Member, [enumeration, member, ..]) => {
            let (enumeration, member) = (literal(enumeration)?, literal(member)?);
            if is_identifier_name(member) {
                identifier(&format!("{enumeration}.{member}"))
            } else {
                Json::object([
                    ("type", Json::string("indexedAccess")),
                    ("objectType", identifier(enumeration)),
                    (
                        "indexType",
                        Json::object([
                            ("type", Json::string("string")),
                            ("value", Json::string(member)),
                        ]),
                    ),
                ])
            }
        }
        (Kind::Expression, [source]) => identifier(literal(source)?),
        (Kind::Infer, [name, _, constraint]) => {
            let parameter = Json::object([
                ("type", Json::string("typeParameter")),
                ("name", Json::string(literal(name)?)),
                ("constraint", constraint.clone()),
                ("default", Json::Null),
            ]);
            operator("infer", parameter)
        }
        _ => return None,
    };
    Some(node)
}

/// The modifiers a modifiers marker's arguments name, if any, and their
/// type.
fn modifiers_of(args: &[Json]) -> Option<(Vec<&'static str>, &Json)> {
    let (ty, names) = args.split_last()?;
    let modifiers = names
        .iter()
        .map(|name| match literal(name)? {
            "static" => Some("static"),
            "readonly" => Some("readonly"),
            "optional" => Some("optional"),
            _ => None,
        })
        .collect::<Option<Vec<_>>>()?;
    Some((modifiers, ty))
}

/// Unwraps the modifiers marker around a property's or a method's type, and
/// sets each modifier it names on it.
fn decode_modifiers(property: &mut Json) {
    let Some(value) = property.get_mut("value") else {
        return;
    };
    let Some((Kind::Modifiers, args)) = marker(value) else {
        return;
    };
    let Some((modifiers, ty)) = modifiers_of(args) else {
        return;
    };
    let ty = ty.clone();
    replace(value, ty);
    let description = property.remove("description");
    for modifier in modifiers {
        property.set(modifier, Json::Bool(true));
    }
    if let Some(description) = description {
        property.set("description", description);
    }
}

/// Turns an interface that the `enums` module rewrote from an enum back into
/// an `enum` node. One property's type is an enum marker, which it drops,
/// and every other's a member marker. The members' values are decoded after.
fn decode_enum(interface: &mut Json) {
    let Some(Json::Object(properties)) = interface.get("properties") else {
        return;
    };
    let mut flavor = None;
    let mut members = Vec::new();
    for (_, property) in properties {
        match property.get("value").and_then(marker) {
            Some((Kind::Enum, [value])) if flavor.is_none() => flavor = literal(value),
            Some((Kind::Member, [_, name, value @ ..])) if value.len() <= 1 => {
                let Some(name) = literal(name) else {
                    return;
                };
                let mut member = vec![("name", Json::string(name))];
                member.extend(value.first().map(|value| ("value", value.clone())));
                for field in ["access", "description"] {
                    member.extend(property.get(field).map(|value| (field, value.clone())));
                }
                members.push(Json::object(member));
            }
            _ => return,
        }
    }
    let is_const = match flavor {
        Some("const") => true,
        Some("enum") => false,
        _ => return,
    };
    let mut node = vec![("type", Json::string("enum"))];
    for field in ["id", "name"] {
        node.extend(interface.get(field).map(|value| (field, value.clone())));
    }
    node.push(("const", Json::Bool(is_const)));
    node.push(("members", Json::Array(members)));
    for field in ["access", "description"] {
        node.extend(interface.get(field).map(|value| (field, value.clone())));
    }
    *interface = Json::object(node);
}

/// Whether `name` can follow a `.`, as an enum member's name.
fn is_identifier_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars.next().is_some_and(Ident::is_valid_start) && chars.all(Ident::is_valid_continue)
}

/// Gives `Omit` or `Pick` back its name, which ts-doc replaces with the type
/// it evaluates, or with its first type argument's name when it can't, and
/// drops the utility marker that names it, its last type argument.
fn decode_utility(application: &mut Json) {
    let Some(Json::Array(args)) = application.get_mut("typeParameters") else {
        return;
    };
    let Some((Kind::Utility, [name])) = args.last().and_then(marker) else {
        return;
    };
    let Some(name) = literal(name).map(str::to_owned) else {
        return;
    };
    args.pop();
    application.set("base", identifier(&name));
}

/// Gives ts-doc's `Omit` or `Pick` of a use on a cycle the parameter's name
/// where ts-doc put the use's, if the utility has no marker, as when the
/// file declares its own elsewhere: ts-doc reads `Omit<M_param<"T">, "a">`
/// as `M_param<M_param<"T">, "a">`, as it reads `Omit` of any name it can't
/// read, and this decodes to `T<T, "a">`. It reads `Omit` of that with the
/// same name, so `Omit<Omit<…>, "a">` decodes to `T<T<T, "a">, "a">`.
fn decode_omitted_cycle_use(application: &mut Json) {
    if let Some(name) = omitted_cycle_use(application).map(str::to_owned) {
        application.set("base", identifier(&name));
    }
}

/// The name of the parameter that `node` is ts-doc's `Omit` or `Pick` of a
/// use on a cycle of, or of such an `Omit` or `Pick`.
fn omitted_cycle_use(node: &Json) -> Option<&str> {
    let (Kind::Param, [first, _]) = marker(node)? else {
        return None;
    };
    match marker(first)? {
        (Kind::Param, [name]) => literal(name),
        (Kind::Param, [_, _]) => omitted_cycle_use(first),
        _ => None,
    }
}

/// Unwraps the marker around a type parameter's own constraint.
fn decode_own_constraint(parameter: &mut Json) {
    let Some(name) = parameter.get("name").and_then(Json::as_str) else {
        return;
    };
    let name = name.to_owned();
    let Some(constraint) = parameter.get_mut("constraint") else {
        return;
    };
    let Some((Kind::Param, [own, ty])) = marker(constraint) else {
        return;
    };
    if literal(own) == Some(name.as_str()) {
        let ty = ty.clone();
        replace(constraint, ty);
    }
}

/// Decodes a component's props that are a type parameter, or a member of an
/// intersection of them, to the parameter's constraint.
fn decode_props(component: &mut Json) {
    let Some(props) = component.get_mut("props") else {
        return;
    };
    let unwrap = |node: &mut Json| {
        if let Some((Kind::Param, [_, ty])) = marker(node) {
            let ty = ty.clone();
            replace(node, ty);
        }
    };
    if props.get("type").and_then(Json::as_str) == Some("intersection") {
        if let Some(Json::Array(types)) = props.get_mut("types") {
            types.iter_mut().for_each(unwrap);
        }
    } else {
        unwrap(props);
    }
}

/// Decodes an optional or rest element of a tuple.
fn decode_element(element: &mut Json) {
    let Some((kind @ (Kind::Optional | Kind::Rest), [ty])) = marker(element) else {
        return;
    };
    let node = Json::object([
        ("type", Json::string("parameter")),
        ("value", ty.clone()),
        ("optional", Json::Bool(kind == Kind::Optional)),
        ("rest", Json::Bool(kind == Kind::Rest)),
    ]);
    replace(element, node);
}

/// Unwraps the type annotation of a mapped type with a `?` modifier, and
/// sets its `optional`.
fn decode_mapped(mapped: &mut Json) {
    let Some(annotation) = mapped.get_mut("typeAnnotation") else {
        return;
    };
    let Some((Kind::Mapped, [modifier, ty])) = marker(annotation) else {
        return;
    };
    let modifier = match (
        modifier.get("type").and_then(Json::as_str),
        modifier.get("value"),
    ) {
        (Some("boolean"), Some(Json::Bool(true))) => Json::Bool(true),
        (Some("string"), Some(Json::String(sign))) if sign == "+" || sign == "-" => {
            Json::String(sign.clone())
        }
        _ => return,
    };
    let ty = ty.clone();
    replace(annotation, ty);
    let description = mapped.remove("description");
    mapped.set("optional", modifier);
    if let Some(description) = description {
        mapped.set("description", description);
    }
}

/// Replaces a marker with `node`, moving its description and its access to
/// the end of `node`, where they're serialized.
fn replace(marker: &mut Json, mut node: Json) {
    for field in ["description", "access"] {
        if let Some(value) = marker.remove(field) {
            node.remove(field);
            node.set(field, value);
        }
    }
    *marker = node;
}

/// The value of a string literal type.
fn literal(node: &Json) -> Option<&str> {
    (node.get("type")?.as_str()? == "string")
        .then(|| node.get("value")?.as_str())
        .flatten()
}

fn operator(operator: &str, value: Json) -> Json {
    Json::object([
        ("type", Json::string("typeOperator")),
        ("operator", Json::string(operator)),
        ("value", value),
    ])
}

fn identifier(name: &str) -> Json {
    Json::object([
        ("type", Json::string("identifier")),
        ("name", Json::string(name)),
    ])
}

#[cfg(test)]
mod tests {
    use super::super::rewrite::prepare;
    use super::*;

    #[test]
    fn each_syntax_is_wrapped_in_a_marker() {
        let cases = [
            (
                "(x: unknown) => x is string",
                r#"(x: unknown) => __tsdiff_syntax_is<"x", string> "#,
            ),
            (
                "(x: unknown) => asserts x",
                r#"(x: unknown) => __tsdiff_syntax_asserts<"x">"#,
            ),
            (
                "(x: unknown) => asserts x is string",
                r#"(x: unknown) => __tsdiff_syntax_asserts<"x", string> "#,
            ),
            (
                "{ m(): this is C }",
                r#"{ m(): __tsdiff_syntax_is<"this", C>  }"#,
            ),
            (
                "[string, number?, ...boolean[]]",
                "[string, __tsdiff_syntax_optional<number> , __tsdiff_syntax_rest<boolean[]> ]",
            ),
            (
                "[a: string, b?: number, ...c: boolean[]]",
                "[a: string, b?: __tsdiff_syntax_optional<number> , \
                 ...c: __tsdiff_syntax_rest<boolean[]> ]",
            ),
            (
                "{ [K in 'a']?: string }",
                "{ [K in 'a']?: __tsdiff_syntax_mapped<true, string>  }",
            ),
            (
                "{ [K in 'a']-?: string }",
                r#"{ [K in 'a']-?: __tsdiff_syntax_mapped<"-", string>  }"#,
            ),
            (
                "bigint | -12n",
                r#"__tsdiff_syntax_bigint | __tsdiff_syntax_bigint<"-12n">"#,
            ),
            (
                "T extends [infer U, infer V extends string] ? U : V",
                r#"T extends [__tsdiff_syntax_infer<"U", infer U> , __tsdiff_syntax_infer<"V", infer V, string> ] ? U : V"#,
            ),
            (
                "T extends [(infer U extends bigint)?] ? U : never",
                r#"T extends [__tsdiff_syntax_optional<(__tsdiff_syntax_infer<"U", infer U, __tsdiff_syntax_bigint> )> ] ? U : never"#,
            ),
            // Markers that nest or meet.
            (
                "[bigint?, ...bigint[]]",
                "[__tsdiff_syntax_optional<__tsdiff_syntax_bigint> , \
                 __tsdiff_syntax_rest<__tsdiff_syntax_bigint[]> ]",
            ),
            (
                "[a?: bigint, ...b: bigint[]]",
                "[a?: __tsdiff_syntax_optional<__tsdiff_syntax_bigint> , \
                 ...b: __tsdiff_syntax_rest<__tsdiff_syntax_bigint[]> ]",
            ),
            (
                "(x: unknown) => x is bigint",
                r#"(x: unknown) => __tsdiff_syntax_is<"x", __tsdiff_syntax_bigint> "#,
            ),
            (
                "{ m(): asserts this }",
                r#"{ m(): __tsdiff_syntax_asserts<"this"> }"#,
            ),
            (
                "{ [K in 'a']+?: bigint }",
                r#"{ [K in 'a']+?: __tsdiff_syntax_mapped<"+", __tsdiff_syntax_bigint>  }"#,
            ),
        ];
        for (ty, expected) in cases {
            let prepared = prepare("f.d.ts", &format!("export type A<T> = {ty};"), 0)
                .unwrap_or_else(|error| panic!("{ty}: {error}"));
            assert_eq!(prepared.syntax_prefix.as_deref(), Some(PREFIX), "{ty}");
            assert_eq!(prepared.code, format!("export type A<T> = {expected};"));
        }
        let prepared = prepare("f.d.ts", "export type A = [string];", 0).unwrap();
        assert_eq!(prepared.syntax_prefix, None);
    }

    #[test]
    fn a_constrained_type_parameter_is_wrapped_in_a_marker() {
        let cases = [
            (
                "export interface I<T extends object, U = T> { v: T; }",
                r#"export interface I<T extends __tsdiff_syntax_param<"T", object> , U = T> { v: T; }"#,
            ),
            (
                "export interface I<T extends {}, U extends {} = T> {}",
                r#"export interface I<T extends __tsdiff_syntax_param<"T", {}> , U extends __tsdiff_syntax_param<"U", {}>  = T> {}"#,
            ),
            (
                "export type A<T extends\n  | 'a'\n  | 'b'> = T;",
                "export type A<T extends\n  __tsdiff_syntax_param<\"T\", | 'a'\n  | 'b'> > = T;",
            ),
            (
                "export type F = <U extends string>(u: U) => U;",
                r#"export type F = <U extends __tsdiff_syntax_param<"U", string> >(u: U) => U;"#,
            ),
            (
                "export declare class C<T extends object> { m<U extends T>(u: U): U; }",
                r#"export declare class C<T extends __tsdiff_syntax_param<"T", object> > { m<U extends __tsdiff_syntax_param<"U", T> >(u: U): U; }"#,
            ),
        ];
        for (code, expected) in cases {
            let prepared =
                prepare("f.d.ts", code, 0).unwrap_or_else(|error| panic!("{code}: {error}"));
            assert_eq!(prepared.code, expected);
        }
    }

    #[test]
    fn a_use_on_a_cycle_of_type_parameters_is_a_marker_with_its_name() {
        let cases = [
            (
                "export interface I<T extends Array<T>> { v: T; }",
                r#"export interface I<T extends __tsdiff_syntax_param<"T", Array<__tsdiff_syntax_param<"T">>> > { v: T; }"#,
            ),
            // Through another parameter's constraint or default.
            (
                "export declare function f<T extends Array<U>, U extends Array<T>>(t: T): U;",
                r#"export declare function f<T extends __tsdiff_syntax_param<"T", Array<__tsdiff_syntax_param<"U">>> , U extends __tsdiff_syntax_param<"U", Array<__tsdiff_syntax_param<"T">>> >(t: T): U;"#,
            ),
            (
                "export interface I<T extends Array<U>, U = T> {}",
                r#"export interface I<T extends __tsdiff_syntax_param<"T", Array<__tsdiff_syntax_param<"U">>> , U = __tsdiff_syntax_param<"T">> {}"#,
            ),
            // In a list in the constraint.
            (
                "export type F<T extends <U extends T>(u: U) => T> = T;",
                r#"export type F<T extends __tsdiff_syntax_param<"T", <U extends __tsdiff_syntax_param<"U", __tsdiff_syntax_param<"T">> >(u: U) => __tsdiff_syntax_param<"T">> > = T;"#,
            ),
            // A parameter in `Omit` keeps its constraint unwrapped.
            (
                "export interface Q<P extends Omit<P, 'x'>> { o: Omit<P, 'x'>; }",
                r#"export interface Q<P extends Omit<__tsdiff_syntax_param<"P">, 'x', __tsdiff_syntax_utility<"Omit">>> { o: Omit<P, 'x', __tsdiff_syntax_utility<"Omit">>; }"#,
            ),
            // Off a cycle, a use stays.
            (
                "export interface I<T extends Array<string>, U extends Array<T>> {}",
                r#"export interface I<T extends __tsdiff_syntax_param<"T", Array<string>> , U extends __tsdiff_syntax_param<"U", Array<T>> > {}"#,
            ),
        ];
        for (code, expected) in cases {
            let prepared =
                prepare("f.d.ts", code, 0).unwrap_or_else(|error| panic!("{code}: {error}"));
            assert_eq!(prepared.code, expected);
        }
    }

    #[test]
    fn a_class_propertys_literal_initializer_becomes_its_type() {
        let prepared = prepare(
            "f.d.ts",
            "export declare class C { static readonly t = \"a\"; readonly n = -1; b = true; \
             x = 12n; y = -12n; o? = 'o'; k = `k`; u: 1; }",
            0,
        )
        .unwrap();
        assert_eq!(
            prepared.code,
            r#"export declare class C { static readonly t: __tsdiff_syntax_modifiers<"static", "readonly", "a"> ; readonly n: __tsdiff_syntax_modifiers<"readonly", -1> ; b: true; x: __tsdiff_syntax_bigint<"12n">; y: __tsdiff_syntax_bigint<"-12n">; o?: 'o'; k = `k`; u: 1; }"#
        );
        let code = "export declare const c = \"a\";";
        assert_eq!(prepare("f.d.ts", code, 0).unwrap().syntax_prefix, None);
    }

    #[test]
    fn a_members_modifiers_are_wrapped_in_a_marker() {
        let cases = [
            (
                "export interface I { readonly a: string; b: number; readonly [k: string]: string; }",
                r#"export interface I { readonly a: __tsdiff_syntax_modifiers<"readonly", string> ; b: number; readonly [__tsdiff_index_0: string]: __tsdiff_syntax_modifiers<"readonly", string> ; }"#,
            ),
            (
                "export type T = { readonly a?: bigint };",
                r#"export type T = { readonly a?: __tsdiff_syntax_modifiers<"readonly", __tsdiff_syntax_bigint>  };"#,
            ),
            (
                "export declare class C { static a: string; static readonly b: number; \
                 readonly c?: T; static [k: string]: unknown; }",
                r#"export declare class C { static a: __tsdiff_syntax_modifiers<"static", string> ; static readonly b: __tsdiff_syntax_modifiers<"static", "readonly", number> ; readonly c?: __tsdiff_syntax_modifiers<"readonly", T> ; static [__tsdiff_index_0: string]: __tsdiff_syntax_modifiers<"static", unknown> ; }"#,
            ),
            // Accessors are properties of their type, and the initializers
            // ts-doc reads as `any` are `any`.
            (
                "export declare class C { static get g(): string; static set s(v: number); \
                 get h(): string; static k = `k`; }",
                r#"export declare class C { static get g(): __tsdiff_syntax_modifiers<"static", string> ; static set s(v: __tsdiff_syntax_modifiers<"static", number> ); get h(): string; static k: __tsdiff_syntax_modifiers<"static", any> ; }"#,
            ),
            // So are a property and an accessor without a type, whether or
            // not a `;` ends them.
            (
                "export declare class C { static r; readonly [k]; private static p; \
                 static set s(v); static set t(v?); static set u({ a }?); get h(); }",
                r#"export declare class C { static r: __tsdiff_syntax_modifiers<"static", any> ; readonly [k]: __tsdiff_syntax_modifiers<"readonly", any> ; private static p: __tsdiff_syntax_modifiers<"static", any> ; static set s(v: __tsdiff_syntax_modifiers<"static", any> ); static set t(v?: __tsdiff_syntax_modifiers<"static", any> ); static set u(__tsdiff_syntax_value?: __tsdiff_syntax_modifiers<"static", any> ); get h(); }"#,
            ),
            (
                "export declare class C { static o?\n static get g()\n }",
                "export declare class C { static o?: __tsdiff_syntax_modifiers<\"static\", any> ;\n \
                 static get g(): __tsdiff_syntax_modifiers<\"static\", any> ;\n }",
            ),
            // A member's type that is `typeof` a member is in a marker naming
            // none.
            (
                "export interface P { t: typeof C.t; u: (typeof o.a); v: typeof o; w: T<typeof o.a>; }",
                r#"export interface P { t: __tsdiff_syntax_modifiers<typeof C.t> ; u: __tsdiff_syntax_modifiers<(typeof o.a)> ; v: typeof o; w: T<typeof o.a>; }"#,
            ),
            (
                "export type T = { get g(): typeof C.t; set s(v: typeof C.t); get h(): C; };",
                r#"export type T = { get g(): __tsdiff_syntax_modifiers<typeof C.t> ; set s(v: __tsdiff_syntax_modifiers<typeof C.t> ); get h(): C; };"#,
            ),
        ];
        for (code, expected) in cases {
            let prepared =
                prepare("f.d.ts", code, 0).unwrap_or_else(|error| panic!("{code}: {error}"));
            assert_eq!(prepared.code, expected);
        }
        // ts-doc keeps a method's `static`, and a getter with a `this`
        // parameter is left as it is.
        let code = "export declare class C { static m(): void; static get g(this: C); }";
        let prepared = prepare("f.d.ts", code, 0).unwrap();
        assert!(!prepared.code.contains("modifiers"), "{}", prepared.code);
    }

    #[test]
    fn some_type_parameters_stay_unwrapped() {
        for code in [
            "export type A<T> = { [K in keyof T]: T[K] };",
            "export interface Q<P extends B> { o: Omit<P, 'x'>; }",
            "export interface Q<K extends 'a'> { p: Pick<B, (K)>; }",
            "export interface Q<P extends B> extends Omit<P, 'x'> {}",
            // Through the file's generics, which ts-doc evaluates with their
            // type arguments as bases and as props, in any order and on a
            // cycle.
            "type O<X> = { o: Omit<X, 'x'> }; export interface Q<P extends B> { o: O<P>; }",
            "interface W<X> extends Pick<X, 'x'> {} export interface Q<P extends B> extends W<P> {}",
            "declare class K<X> { o: Omit<X, 'x'>; } \
             export declare class L<P extends B> extends K<P> {}",
            "type O<X> = R<X>; interface R<Y> { r: O<Y> | Omit<Y, 'x'>; } \
             export interface Q<P extends B> { o: O<P>; }",
        ] {
            let prepared = prepare("f.d.ts", code, 0).unwrap();
            assert!(!prepared.code.contains("syntax_param"), "{}", prepared.code);
        }
        // Each declaration has its own, also in a namespace.
        let code = "export interface Q<P extends B> { o: Omit<P, 'x'>; }\n\
                    export declare namespace N {\n\
                    interface R<P extends B> { p: Pick<P, 'x'>; }\n\
                    interface S<P extends B> { v: P; }\n\
                    }";
        let prepared = prepare("f.d.ts", code, 0).unwrap();
        assert_eq!(
            prepared.code,
            code.replace(
                "S<P extends B>",
                r#"S<P extends __tsdiff_syntax_param<"P", B> >"#
            )
            .replace(
                "Omit<P, 'x'>",
                r#"Omit<P, 'x', __tsdiff_syntax_utility<"Omit">>"#
            )
            .replace(
                "Pick<P, 'x'>",
                r#"Pick<P, 'x', __tsdiff_syntax_utility<"Pick">>"#
            )
        );
        // A generic's parameter that doesn't reach `Omit`, and a class's
        // `implements`, which ts-doc doesn't read.
        for code in [
            "type O<X, Y> = Omit<X, 'x'> & Y; export interface Q<P extends B> { o: O<B, P>; }",
            "export declare class Q<P extends B> implements Omit<P, 'x'> {}",
        ] {
            let prepared = prepare("f.d.ts", code, 0).unwrap();
            assert!(
                prepared
                    .code
                    .contains(r#"Q<P extends __tsdiff_syntax_param<"P", B> >"#),
                "{}",
                prepared.code
            );
        }
    }

    #[test]
    fn omit_and_pick_name_themselves_in_a_last_type_argument() {
        let cases = [
            (
                "export type A = Omit<B, 'a'> | Pick<B, 'b',>;",
                r#"export type A = Omit<B, 'a', __tsdiff_syntax_utility<"Omit">> | Pick<B, 'b', __tsdiff_syntax_utility<"Pick">,>;"#,
            ),
            // Nested, and after a marker that closes at the same offset.
            (
                "export type A = Omit<B, Pick<C, 'c'>> | Omit<B, keyof Pick<C, 'c'>>;",
                r#"export type A = Omit<B, Pick<C, 'c', __tsdiff_syntax_utility<"Pick">>, __tsdiff_syntax_utility<"Omit">> | Omit<B, keyof Pick<C, 'c', __tsdiff_syntax_utility<"Pick">>, __tsdiff_syntax_utility<"Omit">>;"#,
            ),
            (
                "export type A<T> = T extends Pick<B, infer K> ? K : never;",
                r#"export type A<T> = T extends Pick<B, __tsdiff_syntax_infer<"K", infer K> , __tsdiff_syntax_utility<"Pick">> ? K : never;"#,
            ),
        ];
        for (code, expected) in cases {
            let prepared =
                prepare("f.d.ts", code, 0).unwrap_or_else(|error| panic!("{code}: {error}"));
            assert_eq!(prepared.code, expected);
        }
        // A base isn't a type reference, but its type arguments are.
        let code = "export interface I extends Omit<B, keyof Pick<C, 'c'>> {}";
        let prepared = prepare("f.d.ts", code, 0).unwrap();
        assert!(
            prepared.code.starts_with(
                r#"export interface I extends Omit<B, keyof Pick<C, 'c', __tsdiff_syntax_utility<"Pick">>> {"#
            ),
            "{}",
            prepared.code
        );
        // A name the file declares or imports, at any depth, another number
        // of type arguments, and a qualified name.
        for code in [
            "type Omit<T, K> = T; export type A = Omit<B, 'a'>;",
            "import { Pick } from 'p'; export type A = Pick<B, 'a'>;",
            "import type { P as Pick } from 'p'; export type A = Pick<B, 'a'>;",
            "declare namespace N { interface Omit<T, K> {} } export type A = Omit<B, 'a'>;",
            "export default class Pick<T, K> {} export type A = Pick<B, 'a'>;",
            "export type A = Omit<B> | Omit<B, 'a', 'b'> | R.Omit<B, 'a'>;",
        ] {
            let prepared = prepare("f.d.ts", code, 0).unwrap();
            assert_eq!(prepared.syntax_prefix, None, "{}", prepared.code);
        }
        // Only the declared name.
        let code = "export type Omit<T, K> = T; export type A = Omit<B, 'a'> | Pick<B, 'b'>;";
        let prepared = prepare("f.d.ts", code, 0).unwrap();
        assert_eq!(
            prepared.code,
            code.replace("'b'>", r#"'b', __tsdiff_syntax_utility<"Pick">>"#)
        );
    }

    #[test]
    fn the_prefix_avoids_the_files_names() {
        let code = "import { __tsdiff_syntax_x } from 'x'; export type A = bigint;";
        let prepared = prepare("f.d.ts", code, 0).unwrap();
        assert_eq!(prepared.syntax_prefix.as_deref(), Some("___tsdiff_syntax_"));
        let code = "export type A = [import('x').__tsdiff_syntax_x, bigint];";
        let prepared = prepare("f.d.ts", code, 0).unwrap();
        assert_eq!(prepared.syntax_prefix.as_deref(), Some("___tsdiff_syntax_"));
    }

    /// `json` with its markers decoded, compact.
    fn decoded(json: &str) -> String {
        let mut json: Json = serde_json::from_str(json).unwrap();
        decode(&mut json);
        serde_json::to_string(&json).unwrap()
    }

    #[test]
    fn a_markers_description_moves_to_the_end_of_its_node() {
        assert_eq!(
            decoded(
                r#"{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#bigint"},"typeParameters":[{"type":"string","value":"1n"}],"description":"d"}"#
            ),
            r#"{"type":"identifier","name":"1n","description":"d"}"#
        );
        assert_eq!(
            decoded(
                r#"{"type":"mapped","typeParameter":{"type":"typeParameter","name":"K"},"typeAnnotation":{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#mapped"},"typeParameters":[{"type":"string","value":"+"},{"type":"string"}]},"description":"d"}"#
            ),
            r#"{"type":"mapped","typeParameter":{"type":"typeParameter","name":"K"},"typeAnnotation":{"type":"string"},"optional":"+","description":"d"}"#
        );
    }

    /// The JSON of a modifiers marker naming `modifiers` around `ty`.
    fn modifiers_marker(modifiers: &[&str], ty: &str) -> String {
        let mut args: Vec<String> = modifiers
            .iter()
            .map(|modifier| format!(r#"{{"type":"string","value":"{modifier}"}}"#))
            .collect();
        args.push(ty.to_string());
        format!(
            r#"{{"type":"application","base":{{"type":"identifier","name":"__tsdiff_syntax#modifiers"}},"typeParameters":[{}]}}"#,
            args.join(",")
        )
    }

    #[test]
    fn a_modifiers_marker_decodes_to_its_propertys_modifiers() {
        let property = |value: &str, rest: &str| {
            format!(
                r#"{{"type":"property","name":"a","indexType":null,"value":{value},"optional":false,"default":null{rest}}}"#
            )
        };
        let string = r#"{"type":"string"}"#;
        assert_eq!(
            decoded(&property(
                &modifiers_marker(&["static", "readonly"], string),
                r#","description":"d""#
            )),
            property(
                string,
                r#","static":true,"readonly":true,"description":"d""#
            )
        );
        let bigint = r#"{"type":"identifier","name":"__tsdiff_syntax#bigint"}"#;
        assert_eq!(
            decoded(&property(&modifiers_marker(&["readonly"], bigint), "")),
            property(
                r#"{"type":"identifier","name":"bigint"}"#,
                r#","readonly":true"#
            )
        );
        // Elsewhere, as in `P['a']`, it's its type.
        assert_eq!(decoded(&modifiers_marker(&["static"], string)), string);
        // One that names none, around the marker of the member a `typeof`
        // names, keeps that member's modifiers off the property.
        assert_eq!(
            decoded(&property(
                &modifiers_marker(&[], &modifiers_marker(&["static"], string)),
                ""
            )),
            property(string, "")
        );
    }

    #[test]
    fn a_modifiers_marker_decodes_to_its_methods_optional() {
        let method = |value: &str, rest: &str| {
            format!(
                r#"{{"type":"method","name":"m","value":{value},"default":null,"static":false,"abstract":false{rest}}}"#
            )
        };
        let function = r#"{"type":"function","parameters":[],"return":{"type":"void"}}"#;
        assert_eq!(
            decoded(&method(
                &modifiers_marker(&["optional"], function),
                r#","description":"d""#
            )),
            method(function, r#","optional":true,"description":"d""#)
        );
    }

    /// The JSON of marker `param` for type parameter `name` with constraint
    /// `ty`.
    fn param(name: &str, ty: &str) -> String {
        format!(
            r#"{{"type":"application","base":{{"type":"identifier","name":"__tsdiff_syntax#param"}},"typeParameters":[{{"type":"string","value":"{name}"}},{ty}]}}"#
        )
    }

    /// The JSON of marker `param` for a use of type parameter `name` on a
    /// cycle.
    fn param_use(name: &str) -> String {
        format!(
            r#"{{"type":"application","base":{{"type":"identifier","name":"__tsdiff_syntax#param"}},"typeParameters":[{{"type":"string","value":"{name}"}}]}}"#
        )
    }

    #[test]
    fn a_parameter_marker_decodes_to_its_name_or_its_constraint() {
        let object = r#"{"type":"object"}"#;
        let t = param("T", object);
        let name = r#"{"type":"identifier","name":"T"}"#;
        // A use, on a cycle or not, and a parameter's own constraint.
        assert_eq!(decoded(&t), name);
        assert_eq!(decoded(&param_use("T")), name);
        assert_eq!(
            decoded(&format!(
                r#"{{"type":"typeParameter","name":"T","constraint":{t},"default":null}}"#
            )),
            r#"{"type":"typeParameter","name":"T","constraint":{"type":"object"},"default":null}"#
        );
        // `<U extends T = T>`, with `U` wrapped or not.
        for constraint in [param("U", &t), t.clone()] {
            assert_eq!(
                decoded(&format!(
                    r#"{{"type":"typeParameter","name":"U","constraint":{constraint},"default":{t}}}"#
                )),
                format!(
                    r#"{{"type":"typeParameter","name":"U","constraint":{name},"default":{name}}}"#
                )
            );
        }
        // `<T extends Cmp<T>>`.
        let cmp = |arg: &str| {
            format!(
                r#"{{"type":"application","base":{{"type":"link","id":"Cmp"}},"typeParameters":[{arg}]}}"#
            )
        };
        assert_eq!(
            decoded(&format!(
                r#"{{"type":"typeParameter","name":"T","constraint":{},"default":null}}"#,
                param("T", &cmp(&param_use("T")))
            )),
            format!(
                r#"{{"type":"typeParameter","name":"T","constraint":{},"default":null}}"#,
                cmp(name)
            )
        );
        // ts-doc's `Omit<T, "x">` of a use on a cycle without a utility
        // marker, which it reads as it reads `Omit` of a name it can't read.
        let omit = |base: &str, arg: &str| {
            format!(
                r#"{{"type":"application","base":{base},"typeParameters":[{arg},{{"type":"string","value":"x"}}]}}"#
            )
        };
        let marker = r#"{"type":"identifier","name":"__tsdiff_syntax#param"}"#;
        assert_eq!(decoded(&omit(marker, &param_use("T"))), omit(name, name));
        // `Omit` of that, which ts-doc gives the innermost name too.
        assert_eq!(
            decoded(&omit(marker, &omit(marker, &param_use("T")))),
            omit(name, &omit(name, name))
        );
        // `Omit` of any other parameter marker stays one.
        assert_eq!(decoded(&omit(marker, &t)), omit(marker, name));
    }

    #[test]
    fn a_utility_marker_names_its_application() {
        let utility = |name: &str| {
            format!(
                r#"{{"type":"application","base":{{"type":"identifier","name":"__tsdiff_syntax#utility"}},"typeParameters":[{{"type":"string","value":"{name}"}}]}}"#
            )
        };
        let application = |base: &str, args: &[&str]| {
            format!(
                r#"{{"type":"application","base":{base},"typeParameters":[{}]}}"#,
                args.join(",")
            )
        };
        let x = r#"{"type":"string","value":"x"}"#;
        let omit = r#"{"type":"identifier","name":"Omit"}"#;
        // ts-doc's evaluated `Omit<B, "x">`.
        let link = r#"{"type":"link","id":"B"}"#;
        let evaluated = r#"{"type":"interface","id":"B","name":"B","properties":{}}"#;
        assert_eq!(
            decoded(&application(evaluated, &[link, x, &utility("Omit")])),
            application(omit, &[link, x])
        );
        // `Omit` of a use on a cycle, and of that.
        let marker = r#"{"type":"identifier","name":"__tsdiff_syntax#param"}"#;
        let name = r#"{"type":"identifier","name":"T"}"#;
        let inner = application(marker, &[&param_use("T"), x, &utility("Omit")]);
        assert_eq!(decoded(&inner), application(omit, &[name, x]));
        assert_eq!(
            decoded(&application(marker, &[&inner, x, &utility("Omit")])),
            application(omit, &[&application(omit, &[name, x]), x])
        );
        // A marker that names no string literal type stays.
        let other = application(
            evaluated,
            &[
                link,
                x,
                &application(
                    r#"{"type":"identifier","name":"__tsdiff_syntax#utility"}"#,
                    &[link],
                ),
            ],
        );
        assert_eq!(decoded(&other), other);
    }

    #[test]
    fn a_components_props_decode_to_the_parameters_constraint() {
        let link = r#"{"type":"link","id":"BP"}"#;
        let p = param("P", link);
        let object = r#"{"type":"object","properties":{}}"#;
        assert_eq!(
            decoded(&format!(r#"{{"type":"component","props":{p}}}"#)),
            format!(r#"{{"type":"component","props":{link}}}"#)
        );
        assert_eq!(
            decoded(&format!(
                r#"{{"type":"component","props":{{"type":"intersection","types":[{p},{object}]}}}}"#
            )),
            format!(
                r#"{{"type":"component","props":{{"type":"intersection","types":[{link},{object}]}}}}"#
            )
        );
        // Deeper, a use is the parameter's name.
        let props = |arg: &str| {
            format!(
                r#"{{"type":"component","props":{{"type":"application","base":{link},"typeParameters":[{arg}]}}}}"#
            )
        };
        assert_eq!(
            decoded(&props(&p)),
            props(r#"{"type":"identifier","name":"P"}"#)
        );
    }

    #[test]
    fn a_marker_out_of_place_stays() {
        for json in [
            // An optional element outside a tuple.
            r#"{"type":"union","elements":[{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#optional"},"typeParameters":[{"type":"string"}]}]}"#,
            // A predicate without its type.
            r#"{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#is"},"typeParameters":[{"type":"string","value":"x"}]}"#,
            // A name that isn't a string literal type.
            r#"{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#asserts"},"typeParameters":[{"type":"string"}]}"#,
            r#"{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#param"},"typeParameters":[{"type":"object"},{"type":"string"}]}"#,
            r#"{"type":"identifier","name":"__tsdiff_syntax#unknown"}"#,
        ] {
            assert_eq!(decoded(json), json);
        }
        // A modifiers marker that names another word.
        let string = r#"{"type":"string"}"#;
        let marker = modifiers_marker(&["abstract"], string);
        assert_eq!(decoded(&marker), marker);
        let property = format!(r#"{{"type":"property","name":"a","value":{marker}}}"#);
        assert_eq!(decoded(&property), property);
    }

    #[test]
    fn an_auto_accessor_becomes_the_property_it_declares() {
        let prepared = prepare(
            "f.d.ts",
            "export declare abstract class C { accessor a: string; static accessor s: number; \
             protected abstract accessor p: T; private static accessor q; static\n accessor r: 1; \
             accessor: string; }\nexport declare class D { accessor(): void; }",
            0,
        )
        .unwrap();
        assert_eq!(
            prepared.code,
            "export declare abstract class C { a: string; static s: __tsdiff_syntax_modifiers<\"static\", number> ; \
             protected abstract p: T; private static q: __tsdiff_syntax_modifiers<\"static\", any> ; \
             static r: __tsdiff_syntax_modifiers<\"static\", 1> ; accessor: string; }\n\
             export declare class D { accessor(): void; }"
        );
    }

    #[test]
    fn a_class_propertys_enum_member_initializer_becomes_its_type() {
        let prepared = prepare(
            "f.d.ts",
            "export declare class C { static readonly a = E.A; readonly b = N.E['b-c']; \
             c = E[\"c\"]; d = E[`d`]; e = (E.A); f = E[0]; g = f().a; h = this.h; }",
            0,
        )
        .unwrap();
        assert_eq!(
            prepared.code,
            "export declare class C { static readonly a: __tsdiff_syntax_modifiers<\"static\", \"readonly\", E.A> ; \
             readonly b: __tsdiff_syntax_modifiers<\"readonly\", N.E['b-c']> ; \
             c: E[\"c\"]; d = E[`d`]; e = (E.A); f = E[0]; g = f().a; h = this.h; }"
        );
    }
}
