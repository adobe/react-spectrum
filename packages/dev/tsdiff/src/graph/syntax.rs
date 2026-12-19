//! Encode TypeScript syntax that ts-doc drops into marker type references and decode them after packaging.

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

pub const SYNTAX_MARKER: &str = "__tsdiff_syntax#";

pub(super) const PREFIX: &str = "__tsdiff_syntax_";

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

/// Returns marker edits (empty span = insert, non-empty = replace) in source order.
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

/// `Omit` and `Pick` when not shadowed by a local declaration or import.
fn utilities(module: &Module) -> HashSet<Atom> {
    let mut declared = DeclaredTypes::default();
    module.visit_with(&mut declared);
    ["Omit", "Pick"]
        .into_iter()
        .map(Atom::from)
        .filter(|name| !declared.0.contains(name))
        .collect()
}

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

// Trailing space prevents `>` from merging with a following `>` or `=`.
const CLOSE: &str = "> ";

struct Encoder<'a> {
    prefix: &'a str,
    edits: Vec<(Span, String)>,
    generics: Generics,
    utilities: HashSet<Atom>,
    // Type parameters reaching Omit/Pick whose constraints stay unwrapped.
    unwrapped: HashSet<Atom>,
    // Type parameters on a constraint/default cycle in the current parameter list.
    cyclic: HashSet<Atom>,
}

impl Encoder<'_> {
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

    fn wrap(&mut self, ty: &TsType, open: String) {
        self.insert(ty.span_lo(), open);
        ty.visit_with(self);
        self.insert(ty.span_hi(), CLOSE);
    }

    // Wrap `typeof a.b` in an empty modifiers marker so `b`'s modifiers do not leak onto this member.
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

    // ts-doc reads destructured setter parameter types as `any`, so give them a synthetic name.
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
        // Without an initializer, the property span ends after its `;`, if any.
        let (hi, end) = match value {
            Some(value) => (value.span_hi(), ""),
            None => (property.span_hi(), ";"),
        };
        self.replace(key.span_hi(), hi, format!("{optional}: {ty}{end}"));
    }
}

/// Formats a literal initializer as a type (bigints use a marker since ts-doc drops them).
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

    // Handled by `enums.rs`.
    fn visit_ts_enum_decl(&mut self, _: &TsEnumDecl) {}

    fn visit_class_prop(&mut self, prop: &ClassProp) {
        let modifiers = modifiers(prop.is_static, prop.readonly);
        let value = prop.value.as_deref();
        let ty = prop.type_ann.as_deref();
        self.class_property(prop, &prop.key, value, ty, &modifiers, prop.is_optional);
    }

    // ts-doc omits auto-accessors; rewrite as a property without `accessor`.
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
        // ts-doc keeps method `static` but treats accessors as properties.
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
        let any = format!("{}any{CLOSE}", self.open(Kind::Modifiers, &modifiers));
        match (method.kind, param) {
            // Getter without params/body ends after its `;`, if any.
            (MethodKind::Getter, None) if function.body.is_none() => {
                self.replace(
                    method.key.span_hi(),
                    method.span_hi(),
                    format!("(): {any};"),
                );
            }
            // Param span includes `?`; pattern span does not.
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
                // Insert after children so closing markers at the same offset stay ordered.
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

/// Collects type arguments flowing into `Omit`/`Pick` (directly or via tracked generics); skips class `implements`.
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

/// Per-generic bitmask of type parameters that reach `Omit` or `Pick`.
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

pub(super) fn quote(name: &str) -> String {
    serde_json::to_string(name).expect("serializing a string")
}

/// Parameters in `decl` participating in a constraint/default cycle (which overflows ts-doc's stack).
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

/// Rewrites file-specific marker prefixes to `SYNTAX_MARKER`.
pub(super) fn canonicalize(api: &mut API, prefix: &str) {
    for ty in &mut api.types {
        if let Type::Identifier { name } = ty {
            if let Some(kind) = name.strip_prefix(prefix).and_then(Kind::named) {
                *name = format!("{SYNTAX_MARKER}{}", kind.name()).into();
            }
        }
    }
}

/// Wraps optional method values in a modifiers marker (ts-doc parses `?` but omits it on output).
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

pub(super) fn decode(json: &mut Json) {
    // Unwrap markers that must be handled before children decode `param` to an identifier.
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
                // Keep marker bases intact for their enclosing application to decode.
                if !(key == "base" && marker_kind(value).is_some()) {
                    decode(value);
                }
            }
        }
        _ => return,
    }
    // Context-sensitive markers decode after children.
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

/// Reconstructs an `enum` node from the marker interface emitted by `enums.rs`.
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

fn is_identifier_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars.next().is_some_and(Ident::is_valid_start) && chars.all(Ident::is_valid_continue)
}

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

// When unmarked `Omit`/`Pick` wraps a cyclic param marker, ts-doc emits `M_param` as the base; restore the param name.
fn decode_omitted_cycle_use(application: &mut Json) {
    if let Some(name) = omitted_cycle_use(application).map(str::to_owned) {
        application.set("base", identifier(&name));
    }
}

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

// Preserves `description` and `access` at the end of the replacement node.
fn replace(marker: &mut Json, mut node: Json) {
    for field in ["description", "access"] {
        if let Some(value) = marker.remove(field) {
            node.remove(field);
            node.set(field, value);
        }
    }
    *marker = node;
}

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
            (
                "export declare function f<T extends Array<U>, U extends Array<T>>(t: T): U;",
                r#"export declare function f<T extends __tsdiff_syntax_param<"T", Array<__tsdiff_syntax_param<"U">>> , U extends __tsdiff_syntax_param<"U", Array<__tsdiff_syntax_param<"T">>> >(t: T): U;"#,
            ),
            (
                "export interface I<T extends Array<U>, U = T> {}",
                r#"export interface I<T extends __tsdiff_syntax_param<"T", Array<__tsdiff_syntax_param<"U">>> , U = __tsdiff_syntax_param<"T">> {}"#,
            ),
            (
                "export type F<T extends <U extends T>(u: U) => T> = T;",
                r#"export type F<T extends __tsdiff_syntax_param<"T", <U extends __tsdiff_syntax_param<"U", __tsdiff_syntax_param<"T">> >(u: U) => __tsdiff_syntax_param<"T">> > = T;"#,
            ),
            (
                "export interface Q<P extends Omit<P, 'x'>> { o: Omit<P, 'x'>; }",
                r#"export interface Q<P extends Omit<__tsdiff_syntax_param<"P">, 'x', __tsdiff_syntax_utility<"Omit">>> { o: Omit<P, 'x', __tsdiff_syntax_utility<"Omit">>; }"#,
            ),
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
            (
                "export declare class C { static get g(): string; static set s(v: number); \
                 get h(): string; static k = `k`; }",
                r#"export declare class C { static get g(): __tsdiff_syntax_modifiers<"static", string> ; static set s(v: __tsdiff_syntax_modifiers<"static", number> ); get h(): string; static k: __tsdiff_syntax_modifiers<"static", any> ; }"#,
            ),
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
        let code = "export interface I extends Omit<B, keyof Pick<C, 'c'>> {}";
        let prepared = prepare("f.d.ts", code, 0).unwrap();
        assert!(
            prepared.code.starts_with(
                r#"export interface I extends Omit<B, keyof Pick<C, 'c', __tsdiff_syntax_utility<"Pick">>> {"#
            ),
            "{}",
            prepared.code
        );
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
        assert_eq!(decoded(&modifiers_marker(&["static"], string)), string);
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

    fn param(name: &str, ty: &str) -> String {
        format!(
            r#"{{"type":"application","base":{{"type":"identifier","name":"__tsdiff_syntax#param"}},"typeParameters":[{{"type":"string","value":"{name}"}},{ty}]}}"#
        )
    }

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
        assert_eq!(decoded(&t), name);
        assert_eq!(decoded(&param_use("T")), name);
        assert_eq!(
            decoded(&format!(
                r#"{{"type":"typeParameter","name":"T","constraint":{t},"default":null}}"#
            )),
            r#"{"type":"typeParameter","name":"T","constraint":{"type":"object"},"default":null}"#
        );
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
        let omit = |base: &str, arg: &str| {
            format!(
                r#"{{"type":"application","base":{base},"typeParameters":[{arg},{{"type":"string","value":"x"}}]}}"#
            )
        };
        let marker = r#"{"type":"identifier","name":"__tsdiff_syntax#param"}"#;
        assert_eq!(decoded(&omit(marker, &param_use("T"))), omit(name, name));
        assert_eq!(
            decoded(&omit(marker, &omit(marker, &param_use("T")))),
            omit(name, &omit(name, name))
        );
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
        let link = r#"{"type":"link","id":"B"}"#;
        let evaluated = r#"{"type":"interface","id":"B","name":"B","properties":{}}"#;
        assert_eq!(
            decoded(&application(evaluated, &[link, x, &utility("Omit")])),
            application(omit, &[link, x])
        );
        let marker = r#"{"type":"identifier","name":"__tsdiff_syntax#param"}"#;
        let name = r#"{"type":"identifier","name":"T"}"#;
        let inner = application(marker, &[&param_use("T"), x, &utility("Omit")]);
        assert_eq!(decoded(&inner), application(omit, &[name, x]));
        assert_eq!(
            decoded(&application(marker, &[&inner, x, &utility("Omit")])),
            application(omit, &[&application(omit, &[name, x]), x])
        );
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
            r#"{"type":"union","elements":[{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#optional"},"typeParameters":[{"type":"string"}]}]}"#,
            r#"{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#is"},"typeParameters":[{"type":"string","value":"x"}]}"#,
            r#"{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#asserts"},"typeParameters":[{"type":"string"}]}"#,
            r#"{"type":"application","base":{"type":"identifier","name":"__tsdiff_syntax#param"},"typeParameters":[{"type":"object"},{"type":"string"}]}"#,
            r#"{"type":"identifier","name":"__tsdiff_syntax#unknown"}"#,
        ] {
            assert_eq!(decoded(json), json);
        }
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
