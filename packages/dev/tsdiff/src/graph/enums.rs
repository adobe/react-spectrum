//! Enums (U2).
//!
//! ts-doc reads neither an enum nor a reference to one, so `api.json` has no
//! exported enum, and a type that uses one reads it as a name. Before ts-doc
//! parses a file, [`encode`] rewrites each enum as an interface, which ts-doc
//! exports, links and resolves `E.A` through like any other. A property in
//! a marker, which the `syntax` module describes, says that it was an enum
//! and whether it was `const`, and each member's type is a marker with the
//! enum's name, the member's name and its initializer, so the `syntax`
//! module decodes the interface back to an `enum` node after packaging. With
//! `M_` for the marker prefix,
//!
//! ```ts
//! declare const enum E { A, 'b-c' = -1, D = 1 << 2 }
//! ```
//!
//! becomes
//!
//! ```ts
//! declare interface E { M_enum: M_enum<"const">; A: M_member<"E", "A">,
//!   'b-c': M_member<"E", "b-c", -1>, D: M_member<"E", "D", M_expression<"1 << 2">> }
//! ```
//!
//! An initializer that's a string or number literal, or a negative number,
//! is its literal type, and any other is its source text, on one line. The
//! interface keeps the enum's JSDoc and each member's, and the members a
//! namespace, `declare global` or `declare module` declares are rewritten too.
//! ts-doc reads `E.A` in the same file as the member's marker, which the
//! `syntax` module decodes to `E.A`, or `E['b-c']` for a name that isn't an
//! identifier. It reads `typeof E` as `E`.
//!
//! An enum with an initializer that has a type, a class or a function in it,
//! which a declaration file can't have, stays as it is, since other rewrites
//! of the file could edit inside the initializer. ts-doc leaves it out, and
//! export coverage reports it.

use swc_core::common::{BytePos, SourceFile, Span, Spanned};
use swc_core::ecma::ast::{
    ArrowExpr, Class, Function, Ident, Module, TsEnumDecl, TsEnumMemberId, TsType,
};
use swc_core::ecma::atoms::Atom;
use swc_core::ecma::visit::{Visit, VisitWith};

use super::rewrite::offset;
use super::syntax::{literal_type, quote, Kind};

/// The names of the enum members in `module` given as strings, which the
/// marker prefix must not start, as it names the property that marks an
/// enum.
pub(super) fn member_names(module: &Module) -> Vec<Atom> {
    let mut names = MemberNames::default();
    module.visit_with(&mut names);
    names.0
}

#[derive(Default)]
struct MemberNames(Vec<Atom>);

impl Visit for MemberNames {
    fn visit_ts_enum_decl(&mut self, decl: &TsEnumDecl) {
        for member in &decl.members {
            if let TsEnumMemberId::Str(name) = &member.id {
                self.0.extend(name.value.as_atom().cloned());
            }
        }
    }
}

/// The edits that rewrite each enum in `module`, which `file` holds as
/// `code`, as the module docs describe, with markers named with `prefix`. An
/// empty span inserts its text, and any other span is replaced by it.
pub(super) fn encode(
    module: &Module,
    code: &str,
    file: &SourceFile,
    prefix: &str,
) -> Vec<(Span, String)> {
    let mut encoder = Encoder {
        code,
        file,
        prefix,
        edits: Vec::new(),
    };
    module.visit_with(&mut encoder);
    encoder.edits
}

struct Encoder<'a> {
    code: &'a str,
    file: &'a SourceFile,
    prefix: &'a str,
    edits: Vec<(Span, String)>,
}

impl Visit for Encoder<'_> {
    fn visit_ts_enum_decl(&mut self, decl: &TsEnumDecl) {
        if let Some(edits) = self.rewrite(decl) {
            self.edits.extend(edits);
        }
    }
}

impl Encoder<'_> {
    fn rewrite(&self, decl: &TsEnumDecl) -> Option<Vec<(Span, String)>> {
        let unsafe_initializer = decl.members.iter().any(|member| {
            member.init.as_deref().is_some_and(|init| {
                let mut found = Unsafe(false);
                init.visit_with(&mut found);
                found.0
            })
        });
        if unsafe_initializer {
            return None;
        }
        let mut keyword = skip_trivia(self.code, offset(self.file, decl.span.lo));
        while let Some(word) = ["export", "declare"]
            .into_iter()
            .find(|word| starts_with_word(&self.code[keyword..], word))
        {
            keyword = skip_trivia(self.code, keyword + word.len());
        }
        let rest = &self.code[keyword..];
        let brace = skip_trivia(self.code, offset(self.file, decl.id.span.hi));
        if !(starts_with_word(rest, "const") || starts_with_word(rest, "enum"))
            || !self.code[brace..].starts_with('{')
        {
            return None;
        }

        let marker = |kind: Kind| format!("{}{}", self.prefix, kind.name());
        let enumeration = quote(&decl.id.sym);
        let flavor = quote(if decl.is_const { "const" } else { "enum" });
        let mut edits = vec![
            (
                Span::new(self.pos(keyword), decl.id.span.lo),
                "interface ".to_string(),
            ),
            (
                Span::new(self.pos(brace + 1), self.pos(brace + 1)),
                format!(" {0}: {0}<{flavor}>;", marker(Kind::Enum)),
            ),
        ];
        for member in &decl.members {
            let name = match &member.id {
                TsEnumMemberId::Ident(name) => name.sym.clone(),
                TsEnumMemberId::Str(name) => name.value.as_atom()?.clone(),
            };
            let mut args = format!("{enumeration}, {}", quote(&name));
            if let Some(init) = &member.init {
                let value = literal_type(self.prefix, init).unwrap_or_else(|| {
                    let source = &self.code
                        [offset(self.file, init.span_lo())..offset(self.file, init.span_hi())];
                    format!("{}<{}>", marker(Kind::Expression), quote(&one_line(source)))
                });
                args.push_str(", ");
                args.push_str(&value);
            }
            let hi = member
                .init
                .as_ref()
                .map_or(member.id.span_hi(), |init| init.span_hi());
            let text = format!(": {}<{args}>", marker(Kind::Member));
            edits.push((Span::new(member.id.span_hi(), hi), text));
        }
        Some(edits)
    }

    fn pos(&self, at: usize) -> BytePos {
        BytePos(self.file.start_pos.0 + at as u32)
    }
}

/// Finds a type, a class or a function in an initializer.
struct Unsafe(bool);

impl Visit for Unsafe {
    fn visit_ts_type(&mut self, _: &TsType) {
        self.0 = true;
    }

    fn visit_class(&mut self, _: &Class) {
        self.0 = true;
    }

    fn visit_function(&mut self, _: &Function) {
        self.0 = true;
    }

    fn visit_arrow_expr(&mut self, _: &ArrowExpr) {
        self.0 = true;
    }
}

/// The offset of the first character of `code` at or after `at` that isn't
/// whitespace or in a comment.
fn skip_trivia(code: &str, mut at: usize) -> usize {
    loop {
        let rest = &code[at..];
        let trimmed = rest.trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
        at += rest.len() - trimmed.len();
        if let Some(comment) = trimmed.strip_prefix("//") {
            let end = comment
                .find(['\n', '\r', '\u{2028}', '\u{2029}'])
                .unwrap_or(comment.len());
            at += 2 + end;
        } else if let Some(comment) = trimmed.strip_prefix("/*") {
            at += 2 + comment.find("*/").map_or(comment.len(), |end| end + 2);
        } else {
            return at;
        }
    }
}

fn starts_with_word(text: &str, word: &str) -> bool {
    text.strip_prefix(word)
        .is_some_and(|rest| !rest.starts_with(Ident::is_valid_continue))
}

/// `source` with its lines trimmed and joined by spaces.
fn one_line(source: &str) -> String {
    source
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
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
    fn an_enum_becomes_an_interface_of_markers() {
        assert_eq!(
            rewrite(
                "/** Docs. */\n\
                 export declare enum E {\n  /** First. */\n  A,\n  'b-c' = -1,\n  D = 0x10,\n  \
                 F = 'f',\n  G = 1 <<\n    2,\n}\n"
            ),
            "/** Docs. */\n\
             export declare interface E { __tsdiff_syntax_enum: __tsdiff_syntax_enum<\"enum\">;\n  \
             /** First. */\n  A: __tsdiff_syntax_member<\"E\", \"A\">,\n  \
             'b-c': __tsdiff_syntax_member<\"E\", \"b-c\", -1>,\n  \
             D: __tsdiff_syntax_member<\"E\", \"D\", 0x10>,\n  \
             F: __tsdiff_syntax_member<\"E\", \"F\", 'f'>,\n  \
             G: __tsdiff_syntax_member<\"E\", \"G\", __tsdiff_syntax_expression<\"1 << 2\">>,\n}\n"
        );
    }

    #[test]
    fn the_keyword_is_found_wherever_the_declaration_starts() {
        let marker = "__tsdiff_syntax_enum";
        for (code, header) in [
            ("export enum E {}", "export interface E"),
            ("export const enum E {}", "export interface E"),
            ("declare const enum E {}", "declare interface E"),
            (
                "export declare const enum E {}",
                "export declare interface E",
            ),
            (
                "declare /* a */ const /* b */ enum /* c */ E {}",
                "declare /* a */ interface E",
            ),
            (
                "export declare namespace N { enum E {} }",
                "export declare namespace N { interface E",
            ),
            (
                "declare global { const enum E {} }\nexport {};",
                "declare global { interface E",
            ),
        ] {
            let flavor = if code.contains("const") {
                "const"
            } else {
                "enum"
            };
            let rewritten = rewrite(code);
            let expected = format!("{header} {{ {marker}: {marker}<\"{flavor}\">;");
            assert!(rewritten.starts_with(&expected), "{code}\n{rewritten}");
        }
    }

    #[test]
    fn the_marker_prefix_avoids_member_names() {
        let code = rewrite("export declare enum E { '__tsdiff_syntax_enum' = 1 }");
        assert!(
            code.starts_with("export declare interface E { ___tsdiff_syntax_enum: "),
            "{code}"
        );
    }

    #[test]
    fn an_enum_with_a_type_in_an_initializer_is_left_alone() {
        for code in [
            "export declare enum E { A = (1 as number) }",
            "export declare enum E { A = (() => 1)() }",
        ] {
            assert_eq!(rewrite(code), code);
        }
    }
}
