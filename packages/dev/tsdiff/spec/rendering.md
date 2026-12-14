# Rebuilding and Canonical Rendering Specification

This document specifies how `tsdiff` rebuilds an `api.json` snapshot into a normalized set of public declarations and referenced types, and how it renders types and declarations into canonical text for diffing.

## 1. Rebuilding an API Snapshot

Rebuilding transforms raw `api.json` exports and links into a normalized set of declarations consisting of:

- **Exports:** Public exported declarations keyed by display name (`<ExportName>`).
- **Referenced declarations:** Non-exported linked declarations reachable from public exports, keyed by stable link ID.
- **Dependency edges:** For each export and each referenced declaration, the set of link IDs it references (transitively usable by the diff impact graph).
- **Full-ID mapping:** Carried from `api.json#fullIds` for cross-snapshot pairing.

### 1.1 Visibility Filtering

Items whose `access` is `"private"` or `"protected"` (which includes `@deprecated`, `@private`, `@protected`, `@access private`/`protected`, and TS `private`/`protected` modifiers) are excluded at every level:

- Top-level exports marked private/protected are omitted entirely.
- Interface, class, object, and enum members marked private/protected are omitted.
- Individual overload signatures marked private/protected are omitted; if *all* signatures of an overloaded function or method are private/protected, the function or method itself is omitted.
- Private/protected base types or referenced declarations are not recorded as dependencies or collected into referenced declarations.

### 1.2 Referenced Declaration Collection

Starting from every visible top-level export, `tsdiff` traverses all named type links transitively:

- Any linked target that is visible, has a declaration in `links`, and is not itself already one of the package's top-level exports is rebuilt and added to the snapshot's `referenced` declarations.
- Links pointing to types whose declaration is absent from `links` (for example, external or `@types/*` types) remain plain type names and do not create referenced entries.
- Circular link graphs terminate cleanly without infinite recursion.

### 1.3 Component Prop Inlining

When rebuilding a `component` node:

- Its props type is unwrapped through `PropsWithoutRef<X>` and `PropsWithChildren<X>` wrappers.
- If the unwrapped props type is an interface, object literal, alias to an interface/object, link to one, or an intersection of such shapes, its properties are inlined into a single rebuilt interface (up to a bounded nesting depth of 8 to guard against recursive types).
- If the component has a `ref` type, a synthetic `ref` property is represented consistently alongside props when applicable.
- If props cannot be flattened to an interface (for example, a bare type parameter or union), the props type is rendered directly rather than dropped.

### 1.4 Export Shapes

Each visible declaration rebuilds into one of five canonical export forms:

| Source Declaration | Rebuilt Form | Behavior |
| --- | --- | --- |
| Interface, class, component, object literal (`export const X = { ... }`), or alias to an interface | `Interface` | Carries optional type parameters, optional `extends` list, and a sorted map of members (optionality, modifiers, rendered types, optional default). |
| `enum` / `const enum` | `Enum` | Carries `const` flag and visible members `(name, optional rendered value)`. |
| Single-signature function | `Function` | Carries optional type parameters, ordered parameter list, and rendered return type. |
| Multi-signature overloaded function | `Overloads` | Ordered list of `Function` blocks, one per visible signature. |
| Non-interface type alias or typed value (`export type T = A \| B`, `export const N: number`, link to non-declaration value) | `Interface` (single entry) | Rendered as a single-property interface containing `<name>: <rendered type>` so value and alias changes diff cleanly instead of collapsing to untyped. |
| Unlinked empty reference or unrenderable empty node | `Untyped` | Rendered as an explicit `UNTYPED` placeholder block. |

## 2. Canonical Type Rendering

All type expressions render to deterministic, human-readable TypeScript-like strings.

### 2.1 Primitives and Literals

- Primitive keywords render as `any`, `null`, `undefined`, `void`, `unknown`, `never`, `this`, `symbol`, `boolean`, `string`, `number`.
- Boolean and number literals render as their literal text (e.g. `true`, `42`, `-1`).
- String literals render enclosed in single quotes with control characters, backslashes, and single quotes escaped (`'foo\'bar'`).
- Template literal types render enclosed in backticks with literal chunks escaping backticks, backslashes, `${`, and control characters, and interpolated types as `${T}`.
- BigInt and bigint literals render as `bigint` or `<digits>n`.

### 2.2 Composite Types and Ordering

- **Unions:** Nested unions are flattened. Members are sorted lexicographically, except `null` and `undefined` are always placed last (with `null` before `undefined`). An empty union renders as `never`.
- **Intersections:** Nested intersections are flattened while **preserving declaration order**. An empty intersection renders as `unknown`.
- **Arrays:** Render canonically as `Array<T>` (never `T[]`).
- **Tuples:** Render as `[A, B?, ...C]` preserving element order, optionality (`?`), and rest markers (`...`).
- **Inline objects:** Properties are sorted lexicographically by key and indented according to current nesting depth; an empty object renders as `{}`.
- **Type applications:** Render as `Base<Arg1, Arg2>` (or `Base` when arguments are empty).
- **Type parameters:** Render as `Name`, `Name extends Constraint`, `Name = Default`, or `Name extends Constraint = Default`. Declaration order of type parameter lists is **preserved** (never sorted), because parameter position is part of the public API.
- **Conditional types:** Render as `Check extends Extends ? TrueType : FalseType`.
- **Indexed access:** Render as `ObjectType[IndexType]`.
- **Mapped types:** Render as `{ [readonly/-readonly][K in KeyType as NameType][?/-?]: ValueType }`, omitting absent modifiers and `as` clauses.
- **Type operators:** Render as `<operator> <value>` (e.g. `keyof T`, `typeof X`, `readonly T`, `infer U`, `infer U extends C`).
- **Functions (inline):** Render as `<TypeParams>(param1: T1, param2?: T2, ...rest: T3) => ReturnType`.
- **Type predicates:** Render as `param is Type`, `this is Type`, `asserts param`, or `asserts param is Type`. No enclosing parentheses are added around the right-hand type of `is`.
- **Unsupported nodes:** Render as `/* unsupported: <kind> */` (or `/* unsupported */` when untagged).

### 2.3 Precedence and Parenthesization

To prevent ambiguity without inserting redundant parentheses, nested types are parenthesized only when a child has lower precedence than its surrounding context:

`Function / Conditional` < `Union` < `Intersection` < `TypeOperator` < `Primary`

For example, a union inside an intersection renders as `(A | B) & C`, and a function type inside a union renders as `(() => void) | null`, while an intersection inside a union renders without extra parens as `A & B | C`.

## 3. Canonical Declaration Formatting

Each rebuilt export formats into multi-line text used directly as input to line-level diffing:

### Interfaces, Classes, Components, and Single-Entry Exports

```text
Name <TypeParams> extends BaseA, BaseB {
  static readonly propA: string
  propA?: number = 42
  [key: string]: unknown
  methodName: (arg: string) => void
}
```

- **Header:** `Name`, followed by `<TypeParams>` if present, followed by `extends <bases>` if present, then ` {`.
- **`extends` list:** Sorted lexicographically and deduplicated.
- **Members:** Sorted lexicographically by member name; when both a static and an instance member share the same name, the static member appears before the instance member.
- **Member line format:** Two-space indent, optional modifier prefix (`static `, `readonly `, or `static readonly `), member name (or `[param: KeyType]` for index signatures), `?` if optional, `: <rendered type>`, and ` = <default>` if a non-null default is recorded.
- **Overloaded methods:** Emit one property line per visible overload signature in declaration order.
- **Empty interface:** `Name {\n}\n`.

### Functions and Overloads

```text
fnName <T> {
  paramA: T
  paramB?: number = 0
  ...rest: Array<string>
  returnVal: boolean
}
```

- Parameters appear in declaration order, followed by a final `  returnVal: <ReturnType>` line.
- An overloaded function formats each visible signature as its own consecutive block in declaration order.

### Enums

```text
enum Color {
  Blue = 'blue'
  Red = 'red'
}
```

- Header is `enum Name {` or `const enum Name {`.
- Members are sorted lexicographically by member name.
- Members with an initializer render `  Member = <value>`; members without an initializer render `  Member`.

### Untyped

```text
Name {
  UNTYPED
}
```
