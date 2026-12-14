//! Diff engine: compares two rebuilt interface sets and produces human-readable output.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use anyhow::Context;
use colored::*;
use indexmap::{IndexMap, IndexSet};
use similar::{ChangeTag, TextDiff};

use crate::api_json::ApiJson;
use crate::config::{DisplayConfig, ExternalReferencedMode, PackageDisplayMode};
use crate::interface_builder::{
    format_interface, rebuild_api, PropertyData, RebuiltApi, RebuiltExport, RebuiltItem,
};
use crate::type_renderer::link_name;

/// How a package as a whole changed between base and branch.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PackageChangeKind {
    Modified,
    Added,
    Removed,
}

/// Coarse compatibility classification for one changed declaration.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum ChangeKind {
    /// Removing declarations/members, changing types/signatures, or adding required members.
    Breaking,
    /// Adding declarations, optional properties, enum members, trailing optional params, or overloads.
    Additive,
}

/// Whether a declaration was added, removed, or modified.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryStatus {
    Added,
    Removed,
    Modified,
}

/// A single interface diff result.
#[derive(Debug, Clone)]
pub struct InterfaceDiff {
    /// `<package>:<ExportName>` for an export, or the link id of a
    /// referenced declaration, with its `<path>` if a side has several
    /// declarations with its package and name.
    pub qualified_name: String,
    /// The formatted diff text (with +/- lines).
    pub diff_text: String,
    /// Changed declarations this one uses, directly or indirectly.
    pub changed_by: Vec<String>,
    /// Exports that use this declaration, directly or indirectly.
    pub affects: Vec<String>,
    /// Whether this is a declaration the package uses but doesn't export.
    pub referenced: bool,
    /// Structural breaking-vs-additive classification.
    pub change_kind: ChangeKind,
    /// Whether this declaration was added, removed, or modified.
    pub status: EntryStatus,
    /// True when the declaration has unordered members (interface or enum).
    pub unordered: bool,
}

/// Result of diffing one package pair.
#[derive(Debug, Clone)]
pub struct PackageDiff {
    /// Display name like `@react-aria/button`
    pub package_name: String,
    pub change_kind: PackageChangeKind,
    pub diffs: Vec<InterfaceDiff>,
}

/// A declaration in the dependency graph. Exports sort before referenced
/// declarations, which is the report order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Node<'a> {
    /// An export, by display name.
    Export(&'a str),
    /// A referenced declaration, by the id it's reported as (see
    /// `display_id`).
    Referenced(&'a str),
}

type Graph<'a> = BTreeMap<Node<'a>, BTreeSet<Node<'a>>>;

/// Unpaired referenced ids of each side, by package and name.
type IdGroups<'a> = IndexMap<(&'a str, &'a str), (Vec<&'a str>, Vec<&'a str>)>;

/// Every compared package's declarations on one side, by identity (see
/// [`RebuiltApi::identity`]).
pub struct Declarations<'a> {
    by_identity: HashMap<&'a str, Vec<&'a RebuiltItem>>,
    /// The identities with each package and name.
    by_name: HashMap<(&'a str, &'a str), HashSet<&'a str>>,
}

impl<'a> Declarations<'a> {
    pub fn new(apis: impl IntoIterator<Item = &'a RebuiltApi>) -> Self {
        let mut by_identity: HashMap<_, Vec<_>> = HashMap::new();
        let mut by_name: HashMap<_, HashSet<_>> = HashMap::new();
        for api in apis {
            let exported = api
                .exported_ids
                .iter()
                .filter_map(|(id, name)| Some((id, api.exports.get(name)?)));
            for (id, item) in exported.chain(&api.referenced) {
                let identity = api.identity(id);
                by_identity.entry(identity).or_default().push(item);
                by_name
                    .entry(group_key(identity))
                    .or_default()
                    .insert(identity);
            }
        }
        Self {
            by_identity,
            by_name,
        }
    }

    /// The declaration `identity`, if this side has it.
    fn get(&self, identity: &str) -> Option<&'a RebuiltItem> {
        self.by_identity.get(identity)?.first().copied()
    }

    /// Whether this side has the declaration `identity` with `item`'s text,
    /// whatever name either is exported as. If this side doesn't have
    /// `identity`, any declaration with its package and name counts, since it
    /// may be the same one moved to another file.
    fn contains(&self, identity: &str, item: &RebuiltItem) -> bool {
        let name = link_name(identity);
        let text = item.format_named(name);
        let same = |other: &&RebuiltItem| other.format_named(name) == text;
        match self.by_identity.get(identity) {
            Some(items) => items.iter().any(same),
            None => self
                .by_name
                .get(&group_key(identity))
                .into_iter()
                .flatten()
                .flat_map(|other| &self.by_identity[other])
                .any(same),
        }
    }

    /// Whether this side has more than one declaration with `identity`'s
    /// package and name.
    fn is_ambiguous(&self, identity: &str) -> bool {
        self.by_name
            .get(&group_key(identity))
            .is_some_and(|identities| identities.len() > 1)
    }
}

/// Compare a base api.json against a branch api.json for a single package,
/// with no other packages to look its referenced declarations up in.
pub fn diff_package(
    package_name: &str,
    base_json: &ApiJson,
    branch_json: &ApiJson,
    is_ci: bool,
) -> PackageDiff {
    diff_package_with_config(
        package_name,
        base_json,
        branch_json,
        is_ci,
        &DisplayConfig::default(),
    )
}

/// Compare a base api.json against a branch api.json for a single package with
/// explicit display settings.
pub fn diff_package_with_config(
    package_name: &str,
    base_json: &ApiJson,
    branch_json: &ApiJson,
    is_ci: bool,
    display: &DisplayConfig,
) -> PackageDiff {
    let base = rebuild_api(base_json);
    let branch = rebuild_api(branch_json);
    diff_apis_with_config(
        package_name,
        &base,
        &branch,
        &Declarations::new([&base]),
        &Declarations::new([&branch]),
        is_ci,
        display,
    )
}

/// Compare a package's base and branch APIs using the default display settings.
pub fn diff_apis<'a>(
    package_name: &str,
    base: &'a RebuiltApi,
    branch: &'a RebuiltApi,
    base_decls: &Declarations,
    branch_decls: &Declarations,
    is_ci: bool,
) -> PackageDiff {
    diff_apis_with_config(
        package_name,
        base,
        branch,
        base_decls,
        branch_decls,
        is_ci,
        &DisplayConfig::default(),
    )
}

/// Compare a package's base and branch APIs.
///
/// Exports match by display name, and referenced declarations by identity
/// (see `pair_referenced`). A referenced declaration that only one side
/// uses is compared with the same declaration on the other side, from
/// `base_decls` or `branch_decls`. It isn't reported if the package exports
/// it on that side, which reports it as that export, or if it's unchanged
/// there: the package just started or stopped using it. Exports are sorted
/// by name and referenced declarations by id, so the output doesn't depend
/// on the order the compiler walked the exports.
pub fn diff_apis_with_config<'a>(
    package_name: &str,
    base: &'a RebuiltApi,
    branch: &'a RebuiltApi,
    base_decls: &Declarations<'a>,
    branch_decls: &Declarations<'a>,
    is_ci: bool,
    display: &DisplayConfig,
) -> PackageDiff {
    let pairs = pair_referenced(base, branch, base_decls, branch_decls);
    let display_ref = |api: &'a RebuiltApi, id: &'a str| {
        let identity = api.identity(id);
        display_id(id, identity, [base_decls, branch_decls])
    };

    struct Compared<'a> {
        base_text: String,
        branch_text: String,
        base_item: Option<&'a RebuiltItem>,
        branch_item: Option<&'a RebuiltItem>,
    }

    let mut base_canon = HashMap::new();
    let mut branch_canon = HashMap::new();
    let mut compared: BTreeMap<Node, Compared<'a>> = BTreeMap::new();
    for name in base.exports.keys().chain(branch.exports.keys()) {
        compared.entry(Node::Export(name)).or_insert_with(|| {
            let base_item = base.exports.get(name);
            let branch_item = branch.exports.get(name);
            Compared {
                base_text: base_item.map(RebuiltItem::format).unwrap_or_default(),
                branch_text: branch_item.map(RebuiltItem::format).unwrap_or_default(),
                base_item,
                branch_item,
            }
        });
    }
    for &(b, r) in &pairs {
        let canon = match (b, r) {
            (_, Some(r)) => display_ref(branch, r),
            (Some(b), None) => display_ref(base, b),
            (None, None) => continue,
        };
        if let Some(b) = b {
            base_canon.insert(b, canon);
        }
        if let Some(r) = r {
            branch_canon.insert(r, canon);
        }
        let pair_compared = match (b, r) {
            (Some(b), Some(r)) => {
                let base_item = &base.referenced[b];
                let branch_item = &branch.referenced[r];
                Some(Compared {
                    base_text: base_item.format(),
                    branch_text: branch_item.format(),
                    base_item: Some(base_item),
                    branch_item: Some(branch_item),
                })
            }
            (Some(b), None) => one_sided(base, b, branch, branch_decls).map(
                |(base_text, branch_text, branch_item)| Compared {
                    base_text,
                    branch_text,
                    base_item: Some(&base.referenced[b]),
                    branch_item,
                },
            ),
            (None, Some(r)) => one_sided(branch, r, base, base_decls).map(
                |(branch_text, base_text, base_item)| Compared {
                    base_text,
                    branch_text,
                    base_item,
                    branch_item: Some(&branch.referenced[r]),
                },
            ),
            (None, None) => None,
        };
        if let Some(entry) = pair_compared {
            compared.insert(Node::Referenced(canon), entry);
        }
    }

    let mut edges = Graph::new();
    add_edges(&mut edges, base, &base_canon);
    add_edges(&mut edges, branch, &branch_canon);
    let mut dependents = Graph::new();
    for (&from, tos) in &edges {
        for &to in tos {
            dependents.entry(to).or_default().insert(from);
        }
    }

    struct ChangedEntry {
        diff_text: String,
        change_kind: ChangeKind,
        status: EntryStatus,
        unordered: bool,
    }

    let mut changed: BTreeMap<Node, ChangedEntry> = BTreeMap::new();
    for (&node, entry) in &compared {
        if entry.base_text != entry.branch_text {
            let unordered = items_unordered(entry.base_item, entry.branch_item);
            let context = if unordered {
                display.context_lines
            } else {
                display.context_lines.max(POSITIONAL_DIFF_CONTEXT)
            };
            let diff_text = compute_diff(&entry.base_text, &entry.branch_text, is_ci, context);
            if !diff_text.is_empty() {
                let status = match (entry.base_text.is_empty(), entry.branch_text.is_empty()) {
                    (true, false) => EntryStatus::Added,
                    (false, true) => EntryStatus::Removed,
                    _ => EntryStatus::Modified,
                };
                let change_kind = classify_change(entry.base_item, entry.branch_item);
                changed.insert(
                    node,
                    ChangedEntry {
                        diff_text,
                        change_kind,
                        status,
                        unordered,
                    },
                );
            }
        }
    }

    let qualified = |node: Node| match node {
        Node::Export(name) => format!("{package_name}:{name}"),
        Node::Referenced(id) => id.to_string(),
    };
    let diffs = changed
        .iter()
        .map(|(&node, entry)| InterfaceDiff {
            qualified_name: qualified(node),
            diff_text: entry.diff_text.clone(),
            changed_by: reachable(node, &edges)
                .into_iter()
                .filter(|dep| changed.contains_key(dep))
                .map(qualified)
                .collect(),
            affects: reachable(node, &dependents)
                .into_iter()
                .filter(|dependent| matches!(dependent, Node::Export(_)))
                .map(qualified)
                .collect(),
            referenced: matches!(node, Node::Referenced(_)),
            change_kind: entry.change_kind,
            status: entry.status,
            unordered: entry.unordered,
        })
        .collect();

    PackageDiff {
        package_name: package_name.to_string(),
        change_kind: PackageChangeKind::Modified,
        diffs,
    }
}

/// Pair the referenced declarations of two snapshots, by identity (see
/// [`RebuiltApi::identity`]).
///
/// A declaration on one side only stays unpaired if `base_decls` or
/// `branch_decls` has it on the other side: the package started or stopped
/// using it. Otherwise it may have moved to another file, or come from an
/// `api.json` without `fullIds`, so it falls back to the declarations on the
/// other side with the same package and name: first to an identical one,
/// then to the only one left.
fn pair_referenced<'a>(
    base: &'a RebuiltApi,
    branch: &'a RebuiltApi,
    base_decls: &Declarations,
    branch_decls: &Declarations,
) -> Vec<(Option<&'a str>, Option<&'a str>)> {
    let mut pairs = Vec::new();
    let mut groups = IdGroups::new();
    let mut unpaired: IndexMap<&str, &str> = branch
        .referenced
        .keys()
        .map(|id| (branch.identity(id), id.as_str()))
        .collect();

    for id in base.referenced.keys().map(String::as_str) {
        let identity = base.identity(id);
        if let Some(r) = unpaired.shift_remove(identity) {
            pairs.push((Some(id), Some(r)));
        } else if branch_decls.get(identity).is_some() {
            pairs.push((Some(id), None));
        } else {
            groups.entry(group_key(identity)).or_default().0.push(id);
        }
    }
    for (identity, id) in unpaired {
        if base_decls.get(identity).is_some() {
            pairs.push((None, Some(id)));
        } else {
            groups.entry(group_key(identity)).or_default().1.push(id);
        }
    }

    let (base, branch) = (&base.referenced, &branch.referenced);
    for (mut base_ids, mut branch_ids) in groups.into_values() {
        let base_texts: Vec<String> = base_ids.iter().map(|id| base[*id].format()).collect();
        let branch_texts: Vec<String> = branch_ids.iter().map(|id| branch[*id].format()).collect();
        let unique =
            |texts: &[String], text: &String| texts.iter().filter(|t| *t == text).count() == 1;
        let identical: Vec<(&str, &str)> = base_ids
            .iter()
            .zip(&base_texts)
            .filter(|(_, text)| unique(&base_texts, text) && unique(&branch_texts, text))
            .filter_map(|(b, text)| {
                let r = branch_texts.iter().position(|t| t == text)?;
                Some((*b, branch_ids[r]))
            })
            .collect();
        for (b, r) in identical {
            base_ids.retain(|id| *id != b);
            branch_ids.retain(|id| *id != r);
            pairs.push((Some(b), Some(r)));
        }
        if let ([b], [r]) = (base_ids.as_slice(), branch_ids.as_slice()) {
            pairs.push((Some(*b), Some(*r)));
        } else {
            pairs.extend(base_ids.into_iter().map(|b| (Some(b), None)));
            pairs.extend(branch_ids.into_iter().map(|r| (None, Some(r))));
        }
    }

    pairs
}

/// The text of the referenced declaration `id`, which only `api`'s side of a
/// package uses, and the same declaration's text (and item) on the `other` side,
/// if that side has it. `None` if `other` exports it, which reports it as that
/// export, or has it unchanged.
fn one_sided<'a>(
    api: &RebuiltApi,
    id: &str,
    other: &RebuiltApi,
    other_decls: &Declarations<'a>,
) -> Option<(String, String, Option<&'a RebuiltItem>)> {
    let identity = api.identity(id);
    let item = &api.referenced[id];
    if other.exports_identity(identity) || other_decls.contains(identity, item) {
        return None;
    }
    let other_item = other_decls.get(identity);
    let other_text = other_item
        .map(|other| other.format_named(&item.name))
        .unwrap_or_default();
    Some((item.format(), other_text, other_item))
}

/// The id to report the referenced declaration `identity`, written `id`, as:
/// `identity` if either side has several declarations with its package and
/// name, which `id` may not tell apart, and otherwise `id`.
fn display_id<'a>(id: &'a str, identity: &'a str, decls: [&Declarations; 2]) -> &'a str {
    if decls.iter().any(|decls| decls.is_ambiguous(identity)) {
        identity
    } else {
        id
    }
}

/// The package and name of a link id.
fn group_key(id: &str) -> (&str, &str) {
    (id.split(':').next().unwrap_or(id), link_name(id))
}

/// Add an edge from each declaration in `api` to each declaration it links
/// to. Links to declarations outside the graph are dropped.
fn add_edges<'a>(edges: &mut Graph<'a>, api: &'a RebuiltApi, canon: &HashMap<&str, &'a str>) {
    let resolve = |id: &str| match api.exported_ids.get(id) {
        Some(name) => Some(Node::Export(name.as_str())),
        None => canon.get(id).copied().map(Node::Referenced),
    };
    let exports = api
        .exports
        .iter()
        .map(|(name, item)| (Node::Export(name.as_str()), item));
    let referenced = api.referenced.iter().filter_map(|(id, item)| {
        let canon = canon.get(id.as_str()).copied()?;
        Some((Node::Referenced(canon), item))
    });
    for (from, item) in exports.chain(referenced) {
        for id in item.links.named.iter().chain(&item.links.inlined) {
            if let Some(to) = resolve(id) {
                edges.entry(from).or_default().insert(to);
            }
        }
    }
}

/// Every node reachable from `start`, excluding `start` itself.
fn reachable<'a>(start: Node<'a>, edges: &Graph<'a>) -> BTreeSet<Node<'a>> {
    let mut seen = BTreeSet::new();
    let mut stack = vec![start];
    while let Some(node) = stack.pop() {
        for &next in edges.get(&node).into_iter().flatten() {
            if seen.insert(next) {
                stack.push(next);
            }
        }
    }
    seen.remove(&start);
    seen
}

/// Minimum unchanged context lines preserved around positional constructs
/// (functions and overload lists), where neighboring lines establish parameter
/// position.
const POSITIONAL_DIFF_CONTEXT: usize = 2;

fn is_unordered(export: &RebuiltExport) -> bool {
    matches!(
        export,
        RebuiltExport::Interface { .. } | RebuiltExport::Enum { .. }
    )
}

fn items_unordered(base: Option<&RebuiltItem>, branch: Option<&RebuiltItem>) -> bool {
    match (base, branch) {
        (Some(b), Some(r)) => is_unordered(&b.export) && is_unordered(&r.export),
        (Some(b), None) => is_unordered(&b.export),
        (None, Some(r)) => is_unordered(&r.export),
        (None, None) => false,
    }
}

fn prop_eq(a: &PropertyData, b: &PropertyData) -> bool {
    a.optional == b.optional
        && a.default_val == b.default_val
        && a.values == b.values
        && a.modifiers == b.modifiers
}

fn classify_export_change(base: &RebuiltExport, branch: &RebuiltExport) -> ChangeKind {
    match (base, branch) {
        (
            RebuiltExport::Interface {
                type_params: b_tp,
                extends: b_ext,
                properties: b_props,
            },
            RebuiltExport::Interface {
                type_params: r_tp,
                extends: r_ext,
                properties: r_props,
            },
        ) => {
            if b_tp != r_tp || b_ext != r_ext {
                return ChangeKind::Breaking;
            }
            for (name, b_prop) in b_props {
                match r_props.get(name) {
                    Some(r_prop) if prop_eq(b_prop, r_prop) => {}
                    _ => return ChangeKind::Breaking,
                }
            }
            for (name, r_prop) in r_props {
                if !b_props.contains_key(name) && !r_prop.optional {
                    return ChangeKind::Breaking;
                }
            }
            ChangeKind::Additive
        }
        (
            RebuiltExport::Enum {
                is_const: b_const,
                members: b_members,
            },
            RebuiltExport::Enum {
                is_const: r_const,
                members: r_members,
            },
        ) => {
            if b_const != r_const {
                return ChangeKind::Breaking;
            }
            let r_map: HashMap<&str, &Option<String>> =
                r_members.iter().map(|(k, v)| (k.as_str(), v)).collect();
            for (name, val) in b_members {
                match r_map.get(name.as_str()) {
                    Some(r_val) if *r_val == val => {}
                    _ => return ChangeKind::Breaking,
                }
            }
            ChangeKind::Additive
        }
        (
            RebuiltExport::Function {
                type_params: b_tp,
                params: b_params,
                return_type: b_ret,
            },
            RebuiltExport::Function {
                type_params: r_tp,
                params: r_params,
                return_type: r_ret,
            },
        ) => {
            if b_tp != r_tp || b_ret != r_ret || r_params.len() < b_params.len() {
                return ChangeKind::Breaking;
            }
            for ((bn, bp), (rn, rp)) in b_params.iter().zip(r_params.iter()) {
                if bn != rn || !prop_eq(bp, rp) {
                    return ChangeKind::Breaking;
                }
            }
            if r_params[b_params.len()..]
                .iter()
                .all(|(_, p)| p.optional)
            {
                ChangeKind::Additive
            } else {
                ChangeKind::Breaking
            }
        }
        (RebuiltExport::Overloads(b_sigs), RebuiltExport::Overloads(r_sigs)) => {
            let r_formatted: HashSet<String> = r_sigs
                .iter()
                .map(|s| format_interface("", s))
                .collect();
            if b_sigs
                .iter()
                .all(|s| r_formatted.contains(&format_interface("", s)))
            {
                ChangeKind::Additive
            } else {
                ChangeKind::Breaking
            }
        }
        _ => ChangeKind::Breaking,
    }
}

fn classify_change(base: Option<&RebuiltItem>, branch: Option<&RebuiltItem>) -> ChangeKind {
    match (base, branch) {
        (None, Some(_)) => ChangeKind::Additive,
        (Some(_), None) => ChangeKind::Breaking,
        (Some(b), Some(r)) => classify_export_change(&b.export, &r.export),
        (None, None) => ChangeKind::Breaking,
    }
}

/// Compute a colored/marked diff between two formatted interface strings.
///
/// Unchanged lines that are far from any change are collapsed to `...` so the
/// output stays readable for large interfaces. The first line (interface header)
/// and last line (closing `}`) are always shown so the output is self-contained.
fn compute_diff(base: &str, branch: &str, is_ci: bool, context_lines: usize) -> String {
    let text_diff = TextDiff::from_lines(base, branch);

    let has_changes = text_diff
        .iter_all_changes()
        .any(|c| c.tag() != ChangeTag::Equal);

    if !has_changes {
        return String::new();
    }

    let all_lines: Vec<(ChangeTag, String)> = text_diff
        .iter_all_changes()
        .map(|change| {
            let line = change.to_string_lossy();
            let line = line.trim_end_matches('\n');
            let formatted = match change.tag() {
                ChangeTag::Delete => {
                    if is_ci {
                        format!("-{line}")
                    } else {
                        format!("-{line}").red().to_string()
                    }
                }
                ChangeTag::Insert => {
                    if is_ci {
                        format!("+{line}")
                    } else {
                        format!("+{line}").green().to_string()
                    }
                }
                ChangeTag::Equal => format!(" {line}"),
            };
            (change.tag(), formatted)
        })
        .collect();

    let n = all_lines.len();
    if n == 0 {
        return String::new();
    }

    // Decide which lines to keep: every changed line, `context_lines` around
    // it, plus always the first (interface header) and last (closing brace).
    let mut keep = vec![false; n];
    keep[0] = true;
    keep[n - 1] = true;
    for (i, line) in all_lines.iter().enumerate() {
        if line.0 != ChangeTag::Equal {
            let lo = i.saturating_sub(context_lines);
            let hi = (i + context_lines + 1).min(n);
            keep[lo..hi].fill(true);
        }
    }

    // Emit kept lines; collapse each contiguous run of omitted lines to "   ...".
    let mut result_lines: Vec<String> = Vec::new();
    let mut in_gap = false;
    for i in 0..n {
        if keep[i] {
            in_gap = false;
            result_lines.push(all_lines[i].1.clone());
        } else if !in_gap {
            result_lines.push("   ...".to_string());
            in_gap = true;
        }
    }

    if is_ci {
        format!("```diff\n{}\n```", result_lines.join("\n"))
    } else {
        result_lines.join("\n")
    }
}

// ── High-level comparison across all packages ───────────────────────────────

/// A paired set of api.json files for one package.
pub struct ApiPair {
    pub package_name: String,
    pub base: ApiJson,
    pub branch: ApiJson,
    /// Whether `base` was read from a file, rather than standing in as an
    /// empty API for a package only on the branch side.
    pub base_read: bool,
    /// Whether `branch` was read from a file, rather than standing in as an
    /// empty API for a package only on the base side.
    pub branch_read: bool,
}

/// Discover and pair api.json files from two directories.
///
/// Packages pair by name. A package only in `base` is compared with an empty
/// API, so every export shows as removed; one only in `branch` shows every
/// export as added, unless it's private and so won't be published.
pub fn discover_pairs(base_dir: &Path, branch_dir: &Path) -> anyhow::Result<Vec<ApiPair>> {
    let base_apis = find_api_jsons(base_dir)?;
    let branch_apis = find_api_jsons(branch_dir)?;

    let mut pairs = Vec::new();
    let mut matched_branch: HashSet<String> = HashSet::new();

    // Match base → branch
    for (name, base) in &base_apis {
        if let Some(branch) = branch_apis.get(name) {
            matched_branch.insert(name.clone());
            pairs.push(ApiPair {
                package_name: name.clone(),
                base: ApiJson::load(&base.path)?,
                branch: ApiJson::load(&branch.path)?,
                base_read: true,
                branch_read: true,
            });
        } else {
            // Package removed in branch
            pairs.push(ApiPair {
                package_name: name.clone(),
                base: ApiJson::load(&base.path)?,
                branch: ApiJson::default(),
                base_read: true,
                branch_read: false,
            });
        }
    }

    // New packages in branch
    for (name, branch) in &branch_apis {
        if !matched_branch.contains(name) && !branch.private {
            pairs.push(ApiPair {
                package_name: name.clone(),
                base: ApiJson::default(),
                branch: ApiJson::load(&branch.path)?,
                base_read: false,
                branch_read: true,
            });
        }
    }

    pairs.sort_by(|a, b| a.package_name.cmp(&b.package_name));
    Ok(pairs)
}

/// An api.json file found by [`find_api_jsons`].
struct ApiFile {
    path: PathBuf,
    /// The package's `private` field.
    private: bool,
}

/// Find all api.json files under a directory, keyed by the name in the
/// `package.json` next to each `dist/`. A package whose name can't be read,
/// or that shares its name with another, is an error rather than a package
/// silently missing from the report.
fn find_api_jsons(dir: &Path) -> anyhow::Result<IndexMap<String, ApiFile>> {
    let mut result: IndexMap<String, ApiFile> = IndexMap::new();
    let pattern = dir.join("**").join("dist").join("api.json");
    let pattern_str = pattern.to_string_lossy();

    for entry in glob::glob(&pattern_str)? {
        let path = entry?;
        let manifest = path
            .ancestors()
            .nth(2)
            .expect("`<package>/dist/api.json` has a package directory")
            .join("package.json");
        let (name, private) = read_manifest(&manifest)
            .with_context(|| format!("reading the package name from {}", manifest.display()))?;
        if let Some(other) = result.get(&name) {
            anyhow::bail!(
                "{} and {} are both package {name}",
                other.path.display(),
                path.display()
            );
        }
        result.insert(name, ApiFile { path, private });
    }

    Ok(result)
}

/// The `name` and `private` fields of a `package.json`.
fn read_manifest(path: &Path) -> anyhow::Result<(String, bool)> {
    let manifest: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path)?)?;
    let name = manifest
        .get("name")
        .and_then(|name| name.as_str())
        .context("no string `name` field")?;
    let private = manifest
        .get("private")
        .and_then(|private| private.as_bool())
        .unwrap_or(false);
    Ok((name.to_string(), private))
}

// ── Output formatting ───────────────────────────────────────────────────────

/// Format the full comparison output using the default display settings.
pub fn format_output(package_diffs: &[PackageDiff], is_ci: bool) -> String {
    format_output_with_config(package_diffs, is_ci, &DisplayConfig::default())
}

/// Format the full comparison output according to `display`.
///
/// Each package with changed exports gets a section of them. Changed
/// declarations that packages use but don't export follow in one final
/// section, where a declaration that changed the same way in several packages
/// has a single entry listing the dependents from all of them.
pub fn format_output_with_config(
    package_diffs: &[PackageDiff],
    is_ci: bool,
    display: &DisplayConfig,
) -> String {
    let compared_packages: HashSet<&str> = package_diffs
        .iter()
        .map(|p| p.package_name.as_str())
        .collect();

    // 1. Partition added/removed packages when `new_packages == Summary`.
    let mut removed_pkgs: Vec<&PackageDiff> = Vec::new();
    let mut added_pkgs: Vec<&PackageDiff> = Vec::new();
    let mut active_pkgs: Vec<&PackageDiff> = Vec::new();

    for pkg in package_diffs {
        if display.new_packages == PackageDisplayMode::Summary {
            match pkg.change_kind {
                PackageChangeKind::Removed => {
                    if pkg.diffs.iter().any(|d| !d.referenced) {
                        removed_pkgs.push(pkg);
                    }
                    continue;
                }
                PackageChangeKind::Added => {
                    if pkg.diffs.iter().any(|d| !d.referenced) {
                        added_pkgs.push(pkg);
                    }
                    continue;
                }
                PackageChangeKind::Modified => {}
            }
        }
        active_pkgs.push(pkg);
    }

    // 2. Build export entries and index them by `(qualified_name, stripped_diff)`
    //    so duplicate referenced entries can be merged onto their owning export.
    struct ExportWork<'a> {
        package_name: &'a str,
        diff: &'a InterfaceDiff,
        dependents: Dependents<'a>,
        rendered_diff: String,
        change_kind: ChangeKind,
        collapsed: bool,
    }

    let mut exports: Vec<ExportWork<'_>> = Vec::new();
    let mut export_index: HashMap<(&str, String), Vec<usize>> = HashMap::new();

    for pkg in &active_pkgs {
        for diff in pkg.diffs.iter().filter(|d| !d.referenced) {
            let mut dependents = Dependents::new();
            add_dependents(&mut dependents, &pkg.package_name, &diff.affects);
            let idx = exports.len();
            let norm = strip_ansi(&diff.diff_text);
            export_index
                .entry((diff.qualified_name.as_str(), norm))
                .or_default()
                .push(idx);
            exports.push(ExportWork {
                package_name: &pkg.package_name,
                diff,
                dependents,
                rendered_diff: diff.diff_text.clone(),
                change_kind: diff.change_kind,
                collapsed: false,
            });
        }
    }

    // 3. Collect merged referenced entries across active packages, deduplicating
    //    any referenced entry whose `(id, diff)` matches an exported entry when
    //    `collapse_propagated` is enabled.
    struct RefWork<'a> {
        id: &'a str,
        diff_text: &'a str,
        rendered_diff: String,
        changed_by: Vec<&'a str>,
        affects: Dependents<'a>,
        change_kind: ChangeKind,
        status: EntryStatus,
        unordered: bool,
        external: bool,
        collapsed: bool,
    }

    #[derive(Default)]
    struct MergedRef<'a> {
        changed_by: BTreeSet<&'a str>,
        affects: Dependents<'a>,
        change_kind: Option<ChangeKind>,
        status: Option<EntryStatus>,
        unordered: bool,
    }

    let mut merged_refs: IndexMap<(&str, &str), MergedRef<'_>> = IndexMap::new();
    for pkg in &active_pkgs {
        for diff in pkg.diffs.iter().filter(|d| d.referenced) {
            if display.collapse_propagated {
                let norm = strip_ansi(&diff.diff_text);
                if let Some(indices) = export_index.get(&(diff.qualified_name.as_str(), norm)) {
                    for &idx in indices {
                        add_dependents(
                            &mut exports[idx].dependents,
                            &pkg.package_name,
                            &diff.affects,
                        );
                    }
                    continue;
                }
            }
            let merged = merged_refs
                .entry((diff.qualified_name.as_str(), diff.diff_text.as_str()))
                .or_default();
            merged
                .changed_by
                .extend(diff.changed_by.iter().map(String::as_str));
            add_dependents(&mut merged.affects, &pkg.package_name, &diff.affects);
            merged.change_kind = Some(match merged.change_kind {
                Some(ChangeKind::Breaking) => ChangeKind::Breaking,
                _ => diff.change_kind,
            });
            merged.status = Some(match merged.status {
                Some(EntryStatus::Modified) => EntryStatus::Modified,
                _ => diff.status,
            });
            merged.unordered = merged.unordered || diff.unordered;
        }
    }
    // Stable, so the diffs of one id stay in the order of their first package.
    merged_refs.sort_by(|(a, _), _, (b, _), _| a.cmp(b));

    let mut refs: Vec<RefWork<'_>> = merged_refs
        .into_iter()
        .map(|((id, diff_text), merged)| {
            let owner = id.split(':').next().unwrap_or(id);
            let external = !compared_packages.contains(owner);
            RefWork {
                id,
                diff_text,
                rendered_diff: diff_text.to_string(),
                changed_by: merged.changed_by.into_iter().collect(),
                affects: merged.affects,
                change_kind: merged.change_kind.unwrap_or(ChangeKind::Breaking),
                status: merged.status.unwrap_or(EntryStatus::Modified),
                unordered: merged.unordered,
                external,
                collapsed: false,
            }
        })
        .collect();

    // 4. Propagation collapse and residual diffing (cycle-safe).
    let mut propagated_counts: BTreeMap<&str, usize> = BTreeMap::new();
    if display.collapse_propagated {
        #[derive(Clone, Copy)]
        enum Candidate {
            Export(usize),
            Ref(usize),
        }

        let mut order: Vec<(usize, bool, &str, Candidate)> = Vec::new();
        for (i, e) in exports.iter().enumerate() {
            order.push((
                e.diff.changed_by.len(),
                false,
                e.diff.qualified_name.as_str(),
                Candidate::Export(i),
            ));
        }
        for (i, r) in refs.iter().enumerate() {
            // External entries omitted from the report cannot be ancestors or
            // meaningfully collapsed.
            if r.external && display.external_referenced == ExternalReferencedMode::Omit {
                continue;
            }
            order.push((r.changed_by.len(), true, r.id, Candidate::Ref(i)));
        }
        order.sort_by(|a, b| (a.0, a.1, a.2).cmp(&(b.0, b.1, b.2)));

        // Map `qualified_name` -> union of (deleted_lines, added_lines) across
        // already-kept entries whose diff is actually shown in the report.
        let mut kept_ancestors: HashMap<&str, (HashSet<String>, HashSet<String>)> = HashMap::new();

        for (_, _, _, candidate) in order {
            match candidate {
                Candidate::Export(i) => {
                    let (name, status, unordered, changed_by, diff_text, pkg_name) = {
                        let e = &exports[i];
                        (
                            e.diff.qualified_name.as_str(),
                            e.diff.status,
                            e.diff.unordered,
                            e.diff.changed_by.as_slice(),
                            e.diff.diff_text.as_str(),
                            e.package_name,
                        )
                    };
                    let mut anc_del = HashSet::new();
                    let mut anc_add = HashSet::new();
                    let mut has_kept_ancestor = false;
                    for dep in changed_by {
                        if let Some((d, a)) = kept_ancestors.get(dep.as_str()) {
                            has_kept_ancestor = true;
                            anc_del.extend(d.iter().cloned());
                            anc_add.extend(a.iter().cloned());
                        }
                    }

                    if status == EntryStatus::Modified && has_kept_ancestor {
                        match filter_propagation(diff_text, unordered, is_ci, &anc_del, &anc_add) {
                            PropagationOutcome::PurePropagation => {
                                exports[i].collapsed = true;
                                *propagated_counts.entry(pkg_name).or_insert(0) += 1;
                                // Its changed lines are already shown by an upstream ancestor.
                                let (del, add) = extract_changed_lines(diff_text);
                                let entry = kept_ancestors.entry(name).or_default();
                                entry.0.extend(del);
                                entry.1.extend(add);
                                continue;
                            }
                            PropagationOutcome::Partial {
                                residual_diff,
                                residual_kind,
                            } => {
                                exports[i].rendered_diff = residual_diff;
                                exports[i].change_kind = residual_kind;
                            }
                            PropagationOutcome::KeepFull => {}
                        }
                    }

                    let (del, add) = extract_changed_lines(diff_text);
                    let entry = kept_ancestors.entry(name).or_default();
                    entry.0.extend(del);
                    entry.1.extend(add);
                }
                Candidate::Ref(i) => {
                    let (id, status, unordered, external, diff_text) = {
                        let r = &refs[i];
                        (r.id, r.status, r.unordered, r.external, r.diff_text)
                    };
                    let mut anc_del = HashSet::new();
                    let mut anc_add = HashSet::new();
                    let mut has_kept_ancestor = false;
                    for dep in &refs[i].changed_by {
                        if let Some((d, a)) = kept_ancestors.get(dep) {
                            has_kept_ancestor = true;
                            anc_del.extend(d.iter().cloned());
                            anc_add.extend(a.iter().cloned());
                        }
                    }

                    if status == EntryStatus::Modified && has_kept_ancestor {
                        match filter_propagation(diff_text, unordered, is_ci, &anc_del, &anc_add) {
                            PropagationOutcome::PurePropagation => {
                                refs[i].collapsed = true;
                                let (del, add) = extract_changed_lines(diff_text);
                                let entry = kept_ancestors.entry(id).or_default();
                                entry.0.extend(del);
                                entry.1.extend(add);
                                continue;
                            }
                            PropagationOutcome::Partial {
                                residual_diff,
                                residual_kind,
                            } => {
                                refs[i].rendered_diff = residual_diff;
                                refs[i].change_kind = residual_kind;
                            }
                            PropagationOutcome::KeepFull => {}
                        }
                    }

                    // Only entries whose diff is visibly rendered can absorb
                    // downstream propagations.
                    let diff_visible = !external
                        || display.external_referenced == ExternalReferencedMode::Full
                        || (is_ci && display.external_referenced == ExternalReferencedMode::Summary);
                    if diff_visible {
                        let (del, add) = extract_changed_lines(diff_text);
                        let entry = kept_ancestors.entry(id).or_default();
                        entry.0.extend(del);
                        entry.1.extend(add);
                    }
                }
            }
        }
    }

    // 5. Group kept exports by package, compute per-package stats, and sort.
    struct PkgGroup<'a> {
        package_name: &'a str,
        entries: Vec<usize>,
        breaking: usize,
        additive: usize,
    }

    let mut pkg_groups: Vec<PkgGroup<'_>> = Vec::new();
    let mut pkg_pos: HashMap<&str, usize> = HashMap::new();
    for (idx, exp) in exports.iter().enumerate() {
        if exp.collapsed {
            continue;
        }
        let g = *pkg_pos.entry(exp.package_name).or_insert_with(|| {
            let p = pkg_groups.len();
            pkg_groups.push(PkgGroup {
                package_name: exp.package_name,
                entries: Vec::new(),
                breaking: 0,
                additive: 0,
            });
            p
        });
        pkg_groups[g].entries.push(idx);
        match exp.change_kind {
            ChangeKind::Breaking => pkg_groups[g].breaking += 1,
            ChangeKind::Additive => pkg_groups[g].additive += 1,
        }
    }

    if display.summary {
        for group in &mut pkg_groups {
            group.entries.sort_by(|&a, &b| {
                (
                    exports[a].change_kind,
                    exports[a].diff.qualified_name.as_str(),
                )
                    .cmp(&(
                        exports[b].change_kind,
                        exports[b].diff.qualified_name.as_str(),
                    ))
            });
        }
        pkg_groups.sort_by(|a, b| {
            (a.breaking == 0, a.package_name).cmp(&(b.breaking == 0, b.package_name))
        });
    }

    // Split kept referenced entries into internal and external.
    let mut internal_refs: Vec<usize> = Vec::new();
    let mut external_refs: Vec<usize> = Vec::new();
    for (i, r) in refs.iter().enumerate() {
        if r.collapsed {
            continue;
        }
        if r.external {
            match display.external_referenced {
                ExternalReferencedMode::Omit => {}
                ExternalReferencedMode::Full => internal_refs.push(i),
                ExternalReferencedMode::Summary => external_refs.push(i),
            }
        } else {
            internal_refs.push(i);
        }
    }
    if display.summary {
        internal_refs
            .sort_by(|&a, &b| (refs[a].change_kind, refs[a].id).cmp(&(refs[b].change_kind, refs[b].id)));
    }

    // Propagated-only packages: packages whose every changed export collapsed.
    let visible_pkg_names: HashSet<&str> = pkg_groups.iter().map(|g| g.package_name).collect();
    let propagated_only: Vec<(&str, usize)> = propagated_counts
        .into_iter()
        .filter(|(pkg, count)| *count > 0 && !visible_pkg_names.contains(pkg))
        .collect();

    // If nothing remains to report at all, return empty string (CI relies on this).
    if removed_pkgs.is_empty()
        && added_pkgs.is_empty()
        && pkg_groups.is_empty()
        && internal_refs.is_empty()
        && external_refs.is_empty()
    {
        return String::new();
    }

    // 6. Render sections: Summary -> Removed packages -> Modified packages ->
    //    New packages -> Referenced types -> External referenced types.
    let mut sections: Vec<String> = Vec::new();

    if display.summary {
        let mut summary_lines: Vec<String> = Vec::new();

        if !removed_pkgs.is_empty() {
            let list: Vec<String> = removed_pkgs
                .iter()
                .map(|p| {
                    let count = p.diffs.iter().filter(|d| !d.referenced).count();
                    format!("`{}` ({})", p.package_name, plural(count, "export"))
                })
                .collect();
            summary_lines.push(format!(
                "- **Removed packages ({}):** {}",
                removed_pkgs.len(),
                list.join(", ")
            ));
        }

        let breaking_pkgs: Vec<&PkgGroup<'_>> =
            pkg_groups.iter().filter(|g| g.breaking > 0).collect();
        if !breaking_pkgs.is_empty() {
            let list: Vec<String> = breaking_pkgs
                .iter()
                .map(|g| {
                    if g.additive > 0 {
                        format!(
                            "`{}` ({} breaking, {} additive)",
                            g.package_name, g.breaking, g.additive
                        )
                    } else {
                        format!("`{}` ({} breaking)", g.package_name, g.breaking)
                    }
                })
                .collect();
            summary_lines.push(format!(
                "- **Breaking changes ({}):** {}",
                plural(breaking_pkgs.len(), "package"),
                list.join(", ")
            ));
        }

        let additive_pkgs: Vec<&PkgGroup<'_>> =
            pkg_groups.iter().filter(|g| g.breaking == 0).collect();
        if !additive_pkgs.is_empty() {
            let list: Vec<String> = additive_pkgs
                .iter()
                .map(|g| format!("`{}` ({} additive)", g.package_name, g.additive))
                .collect();
            summary_lines.push(format!(
                "- **Additive changes ({}):** {}",
                plural(additive_pkgs.len(), "package"),
                list.join(", ")
            ));
        }

        if !propagated_only.is_empty() {
            let list: Vec<String> = propagated_only
                .iter()
                .map(|(pkg, count)| format!("`{pkg}` ({})", plural(*count, "export")))
                .collect();
            summary_lines.push(format!(
                "- **Propagated only ({}):** {}",
                plural(propagated_only.len(), "package"),
                list.join(", ")
            ));
        }

        if !added_pkgs.is_empty() {
            let list: Vec<String> = added_pkgs
                .iter()
                .map(|p| {
                    let count = p.diffs.iter().filter(|d| !d.referenced).count();
                    format!("`{}` ({})", p.package_name, plural(count, "export"))
                })
                .collect();
            summary_lines.push(format!(
                "- **New packages ({}):** {}",
                added_pkgs.len(),
                list.join(", ")
            ));
        }

        if !internal_refs.is_empty() || !external_refs.is_empty() {
            let mut parts = Vec::new();
            if !internal_refs.is_empty() {
                parts.push(format!("{} internal", internal_refs.len()));
            }
            if !external_refs.is_empty() {
                let ext_pkgs: BTreeSet<&str> = external_refs
                    .iter()
                    .map(|&i| refs[i].id.split(':').next().unwrap_or(refs[i].id))
                    .collect();
                parts.push(format!(
                    "{} external across {}",
                    external_refs.len(),
                    plural(ext_pkgs.len(), "package")
                ));
            }
            summary_lines.push(format!("- **Referenced types:** {}", parts.join(", ")));
        }

        if !summary_lines.is_empty() {
            sections.push(format!(
                "\n### Summary\n\n{}\n",
                summary_lines.join("\n")
            ));
        }
    }

    if !removed_pkgs.is_empty() {
        let entries: Vec<String> = removed_pkgs
            .iter()
            .map(|p| format_package_summary(p, true, is_ci))
            .collect();
        sections.push(format_section("Removed packages", &entries));
    }

    for group in &pkg_groups {
        let entries: Vec<String> = group
            .entries
            .iter()
            .map(|&idx| {
                let exp = &exports[idx];
                let badge = entry_badge(exp.diff.status, exp.change_kind, display.summary);
                let body = fold_diff_if_needed(&exp.rendered_diff, is_ci, display.max_lines_per_entry);
                format_entry(
                    &exp.diff.qualified_name,
                    badge,
                    &exp.diff.changed_by,
                    &body,
                    &format_dependents(&exp.dependents, is_ci),
                )
            })
            .collect();
        sections.push(format_section(group.package_name, &entries));
    }

    if !added_pkgs.is_empty() {
        let entries: Vec<String> = added_pkgs
            .iter()
            .map(|p| format_package_summary(p, false, is_ci))
            .collect();
        sections.push(format_section("New packages", &entries));
    }

    if !internal_refs.is_empty() {
        let entries: Vec<String> = internal_refs
            .iter()
            .map(|&idx| {
                let r = &refs[idx];
                let badge = entry_badge(r.status, r.change_kind, display.summary);
                let body = fold_diff_if_needed(&r.rendered_diff, is_ci, display.max_lines_per_entry);
                format_entry(
                    r.id,
                    badge,
                    &r.changed_by,
                    &body,
                    &format_dependents(&r.affects, is_ci),
                )
            })
            .collect();
        sections.push(format_section("Referenced types", &entries));
    }

    if !external_refs.is_empty() {
        let mut by_pkg: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
        for &idx in &external_refs {
            let owner = refs[idx].id.split(':').next().unwrap_or(refs[idx].id);
            by_pkg.entry(owner).or_default().push(idx);
        }
        let entries: Vec<String> = by_pkg
            .into_iter()
            .map(|(owner, indices)| {
                let mut combined_dependents: Dependents<'_> = Dependents::new();
                for &idx in &indices {
                    for (&pkg, names) in &refs[idx].affects {
                        combined_dependents
                            .entry(pkg)
                            .or_default()
                            .extend(names.iter().copied());
                    }
                }
                let type_names: Vec<&str> = indices
                    .iter()
                    .map(|&idx| link_name(refs[idx].id))
                    .collect();
                let dep_count: usize = combined_dependents.values().map(IndexSet::len).sum();
                let pkg_count = combined_dependents.len();
                if is_ci {
                    let mut inner = Vec::new();
                    for &idx in &indices {
                        let r = &refs[idx];
                        let badge = entry_badge(r.status, r.change_kind, display.summary);
                        let body = fold_diff_if_needed(
                            &r.rendered_diff,
                            is_ci,
                            display.max_lines_per_entry,
                        );
                        inner.push(format_entry(
                            r.id,
                            badge,
                            &r.changed_by,
                            &body,
                            &format_dependents(&r.affects, is_ci),
                        ));
                    }
                    let summary = if dep_count > 0 {
                        format!(
                            "<code>{owner}</code> ({}) — affects {} in {}",
                            plural(indices.len(), "type"),
                            plural(dep_count, "export"),
                            plural(pkg_count, "package"),
                        )
                    } else {
                        format!("<code>{owner}</code> ({})", plural(indices.len(), "type"))
                    };
                    format!(
                        "\n<details>\n  <summary>{summary}</summary>\n{}\n</details>",
                        inner.join("\n")
                    )
                } else {
                    let mut block = format!(
                        "\n#### {owner} ({}): {}",
                        plural(indices.len(), "type"),
                        type_names.join(", ")
                    );
                    if dep_count > 0 {
                        block.push_str(&format!(
                            "\naffects {} in {}\n",
                            plural(dep_count, "export"),
                            plural(pkg_count, "package"),
                        ));
                    }
                    block
                }
            })
            .collect();
        sections.push(format_section("External referenced types", &entries));
    }

    sections.join("\n")
}

/// Optional badge appended to an entry heading when `show_summary` is enabled.
fn entry_badge(status: EntryStatus, change_kind: ChangeKind, show_summary: bool) -> Option<&'static str> {
    if !show_summary {
        return None;
    }
    match (status, change_kind) {
        (EntryStatus::Removed, _) => Some("removed"),
        (EntryStatus::Added, _) => Some("added"),
        (EntryStatus::Modified, ChangeKind::Breaking) => Some("breaking"),
        (EntryStatus::Modified, ChangeKind::Additive) => None,
    }
}

/// Compact summary block for a newly added or removed package.
fn format_package_summary(pkg: &PackageDiff, removed: bool, is_ci: bool) -> String {
    let prefix = format!("{}:", pkg.package_name);
    let mut names: Vec<&str> = pkg
        .diffs
        .iter()
        .filter(|d| !d.referenced)
        .map(|d| d.qualified_name.strip_prefix(&prefix).unwrap_or(&d.qualified_name))
        .collect();
    names.sort_unstable();
    let count = names.len();
    let verb = if removed { " removed" } else { "" };
    if is_ci {
        let code_names: Vec<String> = names.iter().map(|n| format!("`{n}`")).collect();
        let summary_label = if removed {
            format!("Removed exports ({count})")
        } else {
            format!("Exports ({count})")
        };
        format!(
            "\n#### `{}` ({}{verb})\n<details>\n  <summary>{summary_label}</summary>\n\n{}\n</details>",
            pkg.package_name,
            plural(count, "export"),
            code_names.join(", ")
        )
    } else {
        format!(
            "\n#### {} ({}{verb})\n{}",
            pkg.package_name,
            plural(count, "export"),
            names.join(", ")
        )
    }
}

/// Strip ANSI color escapes so propagation matching works identically in CI and
/// colored terminal output.
fn strip_ansi(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        if c == '\x1b' && chars.as_str().starts_with('[') {
            chars.next();
            for ch in chars.by_ref() {
                if ('@'..='~').contains(&ch) {
                    break;
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Extract normalized (`-` / `+`) changed lines from a diff block.
fn extract_changed_lines(diff_text: &str) -> (HashSet<String>, HashSet<String>) {
    let mut deleted = HashSet::new();
    let mut added = HashSet::new();
    for raw in diff_text.lines() {
        let clean = strip_ansi(raw);
        if clean.starts_with("```") {
            continue;
        }
        if clean.starts_with('-') {
            deleted.insert(clean);
        } else if clean.starts_with('+') {
            added.insert(clean);
        }
    }
    (deleted, added)
}

/// Best-effort member key for pairing `- prop: A` / `+ prop: B` lines within an
/// unordered interface or enum diff so a modified member isn't half-stripped.
fn member_key(stripped_line: &str) -> Option<String> {
    let body = stripped_line
        .strip_prefix('+')
        .or_else(|| stripped_line.strip_prefix('-'))?;
    let body = body.strip_prefix("  ")?;
    let (is_static, body) = match body.strip_prefix("static ") {
        Some(rest) => (true, rest),
        None => (false, body),
    };
    let body = body.strip_prefix("readonly ").unwrap_or(body);
    let qualify = |key: &str| {
        if is_static {
            format!("static {key}")
        } else {
            key.to_string()
        }
    };
    // Interface property: `name?: ...` or `name: ...`
    if let Some((head, _)) = body.split_once(':') {
        let key = head.strip_suffix('?').unwrap_or(head).trim();
        if !key.is_empty() && !key.contains(' ') {
            return Some(qualify(key));
        }
    }
    // Enum member: `Name = ...` or `Name`
    if let Some((head, _)) = body.split_once(" = ") {
        let key = head.trim();
        if !key.is_empty() && !key.contains(' ') {
            return Some(qualify(key));
        }
    }
    let trimmed = body.trim();
    if !trimmed.is_empty() && !trimmed.contains(' ') && !trimmed.ends_with('{') && trimmed != "}" {
        return Some(qualify(trimmed));
    }
    None
}

enum PropagationOutcome {
    PurePropagation,
    Partial {
        residual_diff: String,
        residual_kind: ChangeKind,
    },
    KeepFull,
}

/// Compare `diff_text`'s changed lines against kept upstream ancestors' changed
/// lines to decide whether this entry is a pure propagation, a partial
/// propagation with residual lines, or completely independent.
fn filter_propagation(
    diff_text: &str,
    unordered: bool,
    is_ci: bool,
    ancestor_deleted: &HashSet<String>,
    ancestor_added: &HashSet<String>,
) -> PropagationOutcome {
    let mut has_fence = false;
    let mut raw_lines: Vec<&str> = Vec::new();
    for line in diff_text.lines() {
        let clean = strip_ansi(line);
        if clean.starts_with("```") {
            has_fence = true;
            continue;
        }
        raw_lines.push(line);
    }
    if raw_lines.is_empty() {
        return PropagationOutcome::KeepFull;
    }

    let cleaned: Vec<String> = raw_lines.iter().map(|l| strip_ansi(l)).collect();

    // Collect every changed line and group by member key so modified properties
    // (`- prop: A` + `+ prop: B`) are evaluated together as a unit.
    let mut groups: IndexMap<String, Vec<usize>> = IndexMap::new();
    let mut changed_count = 0usize;
    let mut header_changed = false;
    for (idx, line) in cleaned.iter().enumerate() {
        let is_changed = line.starts_with('-') || line.starts_with('+');
        if !is_changed {
            continue;
        }
        changed_count += 1;
        if idx == 0 || idx + 1 == cleaned.len() {
            header_changed = true;
        }
        let key = member_key(line)
            .map(|k| format!("m:{k}"))
            .unwrap_or_else(|| format!("u:{idx}"));
        groups.entry(key).or_default().push(idx);
    }

    if changed_count == 0 {
        return PropagationOutcome::KeepFull;
    }

    let mut inherited_indices: HashSet<usize> = HashSet::new();
    let mut residual_indices: HashSet<usize> = HashSet::new();

    for indices in groups.values() {
        let all_inherited = indices.iter().all(|&idx| {
            let line = &cleaned[idx];
            if line.starts_with('-') {
                ancestor_deleted.contains(line)
            } else {
                ancestor_added.contains(line)
            }
        });
        if all_inherited {
            inherited_indices.extend(indices);
        } else {
            residual_indices.extend(indices);
        }
    }

    if inherited_indices.is_empty() {
        return PropagationOutcome::KeepFull;
    }
    if residual_indices.is_empty() {
        return PropagationOutcome::PurePropagation;
    }
    if !unordered || header_changed {
        return PropagationOutcome::KeepFull;
    }

    // Rebuild an unordered diff containing only the header, residual changed
    // lines, `   ...` placeholders where unchanged/inherited lines were elided,
    // and the closing brace.
    let n = raw_lines.len();
    let mut out_lines: Vec<String> = Vec::new();
    let mut in_gap = false;
    for (i, line) in raw_lines.iter().enumerate() {
        let keep = i == 0 || i + 1 == n || residual_indices.contains(&i);
        if keep {
            in_gap = false;
            out_lines.push((*line).to_string());
        } else if !in_gap {
            out_lines.push("   ...".to_string());
            in_gap = true;
        }
    }

    let residual_diff = if has_fence || is_ci {
        format!("```diff\n{}\n```", out_lines.join("\n"))
    } else {
        out_lines.join("\n")
    };

    // Reclassify based on residual lines alone: if every residual line is an
    // added optional member (`+  foo?: ...`) or added enum member (`+  A = ...`
    // or `+  A`), it's additive; otherwise breaking.
    let all_additive = residual_indices.iter().all(|&idx| {
        let line = &cleaned[idx];
        let Some(body) = line.strip_prefix("+  ") else {
            return false;
        };
        if body.starts_with(' ') || body == "}" {
            return false;
        }
        let colon = body.find(':');
        let eq = body.find(" = ");
        match (colon, eq) {
            (Some(c), Some(e)) if e < c => true,
            (Some(c), _) => body[..c].ends_with('?'),
            (None, _) => true,
        }
    });
    let residual_kind = if all_additive {
        ChangeKind::Additive
    } else {
        ChangeKind::Breaking
    };

    PropagationOutcome::Partial {
        residual_diff,
        residual_kind,
    }
}

/// In CI mode, fold oversized diff blocks into a collapsible `<details>`.
fn fold_diff_if_needed(diff_text: &str, is_ci: bool, max_lines: usize) -> String {
    if !is_ci || max_lines == 0 {
        return diff_text.to_string();
    }
    let mut total = 0usize;
    let mut added = 0usize;
    let mut removed = 0usize;
    for line in diff_text.lines() {
        if line.starts_with("```") {
            continue;
        }
        total += 1;
        if line.starts_with('+') {
            added += 1;
        } else if line.starts_with('-') {
            removed += 1;
        }
    }
    if total <= max_lines {
        return diff_text.to_string();
    }
    format!(
        "<details>\n  <summary>Show diff ({}: +{added}/-{removed})</summary>\n\n{diff_text}\n\n</details>",
        plural(total, "line")
    )
}

/// Dependent export names, by package in report order.
type Dependents<'a> = IndexMap<&'a str, IndexSet<&'a str>>;

/// Add `affects`, the qualified names of exports of `package`, to
/// `dependents`.
fn add_dependents<'a>(dependents: &mut Dependents<'a>, package: &'a str, affects: &'a [String]) {
    let prefix = format!("{package}:");
    for name in affects {
        let name = name.strip_prefix(&prefix).unwrap_or(name);
        dependents.entry(package).or_default().insert(name);
    }
}

/// A `###` section of entries, closed by a rule.
fn format_section(title: &str, entries: &[String]) -> String {
    format!(
        "\n### {title}\n{}\n-----------------------------------\n",
        entries.join("\n")
    )
}

/// An entry: its heading, the changed declarations it uses, its diff, and
/// then `dependents`.
fn format_entry(
    name: &str,
    badge: Option<&str>,
    changed_by: &[impl AsRef<str>],
    diff_text: &str,
    dependents: &str,
) -> String {
    let mut entry = match badge {
        Some(badge) => format!("\n#### {name} ({badge})\n"),
        None => format!("\n#### {name}\n"),
    };
    if !changed_by.is_empty() {
        entry.push_str("changed by:\n");
        for dep in changed_by {
            entry.push_str(&format!(" - {}\n", dep.as_ref()));
        }
        entry.push('\n');
    }

    // Remove extra blank lines inside diffs while preserving blank lines
    // required inside `<details>` around fenced code blocks.
    let cleaned: String = if diff_text.starts_with("<details>") {
        diff_text.to_string()
    } else {
        diff_text
            .lines()
            .filter(|l| !l.trim().is_empty() || l.starts_with("```"))
            .collect::<Vec<_>>()
            .join("\n")
    };
    entry.push_str(&cleaned);
    entry.push_str(dependents);
    entry
}

/// The list of an entry's dependents, one item per package, or nothing if
/// there are none.
fn format_dependents(dependents: &Dependents<'_>, is_ci: bool) -> String {
    let mut block = String::new();
    if dependents.is_empty() {
        return block;
    }
    let exports = dependents.values().map(IndexSet::len).sum();
    let heading = format!(
        "it changed ({} in {})",
        plural(exports, "export"),
        plural(dependents.len(), "package")
    );
    let items = dependents.iter().map(|(package, names)| {
        let names: Vec<&str> = names.iter().copied().collect();
        format!("{package}: {}", names.join(", "))
    });
    if is_ci {
        block.push_str(&format!(
            "\n<details>\n  <summary>{heading}</summary>\n   <ul>\n"
        ));
        for item in items {
            block.push_str(&format!("     <li>{item}</li>\n"));
        }
        block.push_str("   </ul>\n</details>\n");
    } else {
        block.push_str(&format!("\n{heading}:\n"));
        for item in items {
            block.push_str(&format!(" - {item}\n"));
        }
    }
    block
}

/// `count` and `noun`, with an `s` unless `count` is 1.
fn plural(count: usize, noun: &str) -> String {
    let s = if count == 1 { "" } else { "s" };
    format!("{count} {noun}{s}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api_json::{ApiJson, ParameterMap, TypeNode};
    use indexmap::IndexMap;

    fn prop_node(name: &str, optional: bool, value: TypeNode) -> TypeNode {
        TypeNode::Property {
            name: name.into(),
            index_type: None,
            value: Box::new(value),
            optional,
            description: None,
            access: None,
            default: None,
            modifiers: Default::default(),
        }
    }

    /// Build an Interface node. Pass `iface_name = None` to let the map key
    /// become the display name (used for new/removed export tests).
    fn iface_with_props(props: Vec<(&str, bool, TypeNode)>) -> TypeNode {
        iface_named(Some("ButtonProps"), props)
    }

    fn iface_named(iface_name: Option<&str>, props: Vec<(&str, bool, TypeNode)>) -> TypeNode {
        let mut map = IndexMap::new();
        for (n, opt, ty) in props {
            map.insert(n.into(), prop_node(n, opt, ty));
        }
        TypeNode::Interface {
            id: None,
            name: iface_name.map(str::to_string),
            properties: map,
            type_parameters: vec![],
            extends: vec![],
            description: None,
            access: None,
        }
    }

    fn api(key: &str, node: TypeNode) -> ApiJson {
        let mut exports = IndexMap::new();
        exports.insert(key.into(), node);
        ApiJson {
            exports,
            links: IndexMap::new(),
            ..Default::default()
        }
    }

    fn void_fn() -> TypeNode {
        TypeNode::Function {
            id: None,
            name: None,
            parameters: ParameterMap::Map(IndexMap::new()),
            return_type: Some(Box::new(TypeNode::Void)),
            type_parameters: vec![],
            description: None,
            access: None,
        }
    }

    // ── diff_package ───────────────────────────────────────────────────────

    #[test]
    fn test_identical_apis_produce_no_diffs() {
        let node = iface_with_props(vec![(
            "isDisabled",
            true,
            TypeNode::Boolean { value: None },
        )]);
        let base = api("@pkg:ButtonProps", node.clone());
        let branch = api("@pkg:ButtonProps", node);
        let result = diff_package("@pkg", &base, &branch, true);
        assert!(
            result.diffs.is_empty(),
            "expected no diffs for identical APIs"
        );
    }

    #[test]
    fn test_added_property_shows_plus_line() {
        let base = api(
            "@pkg:ButtonProps",
            iface_with_props(vec![(
                "isDisabled",
                true,
                TypeNode::Boolean { value: None },
            )]),
        );
        let branch = api(
            "@pkg:ButtonProps",
            iface_with_props(vec![
                ("isDisabled", true, TypeNode::Boolean { value: None }),
                ("onPress", true, void_fn()),
            ]),
        );
        let result = diff_package("@pkg", &base, &branch, true);
        assert_eq!(result.diffs.len(), 1);
        assert!(
            result.diffs[0].diff_text.contains("onPress?:"),
            "expected onPress in diff"
        );
        assert!(
            result.diffs[0].diff_text.contains('+'),
            "expected + marker for addition"
        );
    }

    #[test]
    fn test_removed_property_shows_minus_line() {
        let base = api(
            "@pkg:ButtonProps",
            iface_with_props(vec![
                ("isDisabled", true, TypeNode::Boolean { value: None }),
                ("onPress", true, void_fn()),
            ]),
        );
        let branch = api(
            "@pkg:ButtonProps",
            iface_with_props(vec![(
                "isDisabled",
                true,
                TypeNode::Boolean { value: None },
            )]),
        );
        let result = diff_package("@pkg", &base, &branch, true);
        assert_eq!(result.diffs.len(), 1);
        assert!(
            result.diffs[0].diff_text.contains("onPress?:"),
            "expected onPress in diff"
        );
        assert!(
            result.diffs[0].diff_text.contains('-'),
            "expected - marker for removal"
        );
    }

    #[test]
    fn test_changed_type_shows_both_old_and_new() {
        let base = api(
            "@pkg:Props",
            iface_with_props(vec![("value", false, TypeNode::String { value: None })]),
        );
        let branch = api(
            "@pkg:Props",
            iface_with_props(vec![("value", false, TypeNode::Number { value: None })]),
        );
        let result = diff_package("@pkg", &base, &branch, true);
        assert_eq!(result.diffs.len(), 1);
        let text = &result.diffs[0].diff_text;
        assert!(
            text.contains("-  value: string"),
            "expected old type removed"
        );
        assert!(text.contains("+  value: number"), "expected new type added");
    }

    #[test]
    fn test_new_export_in_branch_shows_as_added() {
        let base = ApiJson::default();
        // Use name: None so export_name() uses the map key "NewExport"
        let branch = api(
            "@pkg:NewExport",
            iface_named(
                None,
                vec![("label", false, TypeNode::String { value: None })],
            ),
        );
        let result = diff_package("@pkg", &base, &branch, true);
        assert_eq!(result.diffs.len(), 1);
        assert!(result.diffs[0].diff_text.contains('+'));
        assert!(result.diffs[0].qualified_name.contains("NewExport"));
    }

    #[test]
    fn test_reordered_exports_produce_no_diff() {
        // Two api.jsons identical except export order must not diff.
        let mut base_exports = IndexMap::new();
        base_exports.insert(
            "AProps".into(),
            iface_named(
                Some("AProps"),
                vec![("a", false, TypeNode::String { value: None })],
            ),
        );
        base_exports.insert(
            "ZProps".into(),
            iface_named(
                Some("ZProps"),
                vec![("z", false, TypeNode::Number { value: None })],
            ),
        );
        let base = ApiJson {
            exports: base_exports,
            links: IndexMap::new(),
            ..Default::default()
        };

        let mut branch_exports = IndexMap::new();
        branch_exports.insert(
            "ZProps".into(),
            iface_named(
                Some("ZProps"),
                vec![("z", false, TypeNode::Number { value: None })],
            ),
        );
        branch_exports.insert(
            "AProps".into(),
            iface_named(
                Some("AProps"),
                vec![("a", false, TypeNode::String { value: None })],
            ),
        );
        let branch = ApiJson {
            exports: branch_exports,
            links: IndexMap::new(),
            ..Default::default()
        };

        let result = diff_package("@pkg", &base, &branch, true);
        assert!(
            result.diffs.is_empty(),
            "expected no diffs when only export order differs, got: {:?}",
            result
                .diffs
                .iter()
                .map(|d| &d.qualified_name)
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn test_reordered_properties_produce_no_diff() {
        // An interface with the same properties in different orders must not diff.
        let base = api(
            "@pkg:Props",
            iface_named(
                Some("Props"),
                vec![
                    ("zulu", false, TypeNode::String { value: None }),
                    ("alpha", false, TypeNode::Number { value: None }),
                ],
            ),
        );
        let branch = api(
            "@pkg:Props",
            iface_named(
                Some("Props"),
                vec![
                    ("alpha", false, TypeNode::Number { value: None }),
                    ("zulu", false, TypeNode::String { value: None }),
                ],
            ),
        );
        let result = diff_package("@pkg", &base, &branch, true);
        assert!(
            result.diffs.is_empty(),
            "expected no diffs when only property order differs"
        );
    }

    #[test]
    fn test_removed_export_in_branch_shows_as_deleted() {
        // Use name: None so export_name() uses the map key "OldExport"
        let base = api(
            "@pkg:OldExport",
            iface_named(
                None,
                vec![("label", false, TypeNode::String { value: None })],
            ),
        );
        let branch = ApiJson::default();
        let result = diff_package("@pkg", &base, &branch, true);
        assert_eq!(result.diffs.len(), 1);
        assert!(result.diffs[0].diff_text.contains('-'));
        assert!(result.diffs[0].qualified_name.contains("OldExport"));
    }

    #[test]
    fn test_ci_mode_wraps_in_code_fence() {
        let base = api(
            "@pkg:Props",
            iface_with_props(vec![("x", false, TypeNode::String { value: None })]),
        );
        let branch = api(
            "@pkg:Props",
            iface_with_props(vec![("x", false, TypeNode::Number { value: None })]),
        );
        let result = diff_package("@pkg", &base, &branch, true);
        let text = &result.diffs[0].diff_text;
        assert!(
            text.starts_with("```diff\n"),
            "CI output should start with code fence"
        );
        assert!(
            text.ends_with("```"),
            "CI output should end with code fence"
        );
    }

    #[test]
    fn test_large_interface_elides_unchanged_middle() {
        // Build an interface with many props where only one in the middle changes.
        let mut base_props: Vec<(&str, bool, TypeNode)> = Vec::new();
        let mut branch_props: Vec<(&str, bool, TypeNode)> = Vec::new();
        for i in 0..10_u32 {
            let name = Box::leak(format!("prop{i}").into_boxed_str()) as &str;
            base_props.push((name, true, TypeNode::String { value: None }));
            // Change prop5 from string to number
            let ty = if i == 5 {
                TypeNode::Number { value: None }
            } else {
                TypeNode::String { value: None }
            };
            branch_props.push((name, true, ty));
        }
        let base = api("@pkg:BigProps", iface_with_props(base_props));
        let branch = api("@pkg:BigProps", iface_with_props(branch_props));
        let result = diff_package("@pkg", &base, &branch, false);
        let text = &result.diffs[0].diff_text;

        // Changed line must be present
        assert!(
            text.contains("-  prop5?: string"),
            "expected removal of prop5 string"
        );
        assert!(
            text.contains("+  prop5?: number"),
            "expected addition of prop5 number"
        );

        // Distant unchanged lines must be collapsed
        assert!(
            text.contains("..."),
            "expected ellipsis for collapsed context"
        );
        assert!(
            !text.contains("prop0"),
            "prop0 is far from the change and should be elided"
        );
        assert!(
            !text.contains("prop9"),
            "prop9 is far from the change and should be elided"
        );

        // First and last lines of the interface must always be present.
        // iface_with_props hard-codes the internal name as "ButtonProps".
        let lines: Vec<&str> = text.lines().collect();
        assert!(
            lines.first().unwrap().contains("ButtonProps {"),
            "first line must be the interface header"
        );
        assert_eq!(
            lines.last().unwrap().trim(),
            "}",
            "last line must be the closing brace"
        );
    }

    #[test]
    fn test_non_ci_mode_no_code_fence() {
        let base = api(
            "@pkg:Props",
            iface_with_props(vec![("x", false, TypeNode::String { value: None })]),
        );
        let branch = api(
            "@pkg:Props",
            iface_with_props(vec![("x", false, TypeNode::Number { value: None })]),
        );
        let result = diff_package("@pkg", &base, &branch, false);
        let text = &result.diffs[0].diff_text;
        assert!(
            !text.contains("```diff"),
            "non-CI output should not have markdown fences"
        );
    }

    // ── format_output ──────────────────────────────────────────────────────

    #[test]
    fn test_format_output_empty_diffs_produces_empty_string() {
        let pkg = PackageDiff {
            package_name: "@pkg".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![],
        };
        assert!(format_output(&[pkg], false).is_empty());
    }

    #[test]
    fn test_format_output_includes_package_and_export_headers() {
        let diff = InterfaceDiff {
            qualified_name: "@pkg:Props".into(),
            diff_text: "```diff\n-old\n+new\n```".into(),
            changed_by: vec![],
            affects: vec![],
            referenced: false,
            change_kind: ChangeKind::Breaking,
            status: EntryStatus::Modified,
            unordered: true,
        };
        let pkg = PackageDiff {
            package_name: "@pkg".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![diff],
        };
        let out = format_output(&[pkg], true);
        assert!(out.contains("### @pkg"), "missing package header");
        assert!(out.contains("#### @pkg:Props"), "missing export header");
    }

    #[test]
    fn test_format_output_ci_affects_renders_html_details() {
        let diff = InterfaceDiff {
            qualified_name: "@pkg:Props".into(),
            diff_text: "```diff\n-old\n+new\n```".into(),
            changed_by: vec![],
            affects: vec!["@pkg:OtherProps".into(), "@pkg:MoreProps".into()],
            referenced: false,
            change_kind: ChangeKind::Breaking,
            status: EntryStatus::Modified,
            unordered: true,
        };
        let pkg = PackageDiff {
            package_name: "@pkg".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![diff],
        };
        let out = format_output(&[pkg], true);
        assert!(
            out.contains(
                "<details>\n  <summary>it changed (2 exports in 1 package)</summary>\n   <ul>\n     \
                 <li>@pkg: OtherProps, MoreProps</li>\n   </ul>\n</details>\n"
            ),
            "{out}"
        );
    }

    #[test]
    fn test_format_output_non_ci_affects_renders_plain_text() {
        let diff = InterfaceDiff {
            qualified_name: "@pkg:Props".into(),
            diff_text: "-old\n+new".into(),
            changed_by: vec![],
            affects: vec!["@pkg:OtherProps".into()],
            referenced: false,
            change_kind: ChangeKind::Breaking,
            status: EntryStatus::Modified,
            unordered: true,
        };
        let pkg = PackageDiff {
            package_name: "@pkg".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![diff],
        };
        let out = format_output(&[pkg], false);
        assert!(
            out.contains("it changed (1 export in 1 package):\n - @pkg: OtherProps\n"),
            "{out}"
        );
        assert!(!out.contains("<details>"), "non-CI should not use HTML");
    }

    #[test]
    fn test_format_output_lists_referenced_declarations_after_the_packages() {
        let diff = |name: &str, changed_by: &[&str], affects: &[&str], referenced| InterfaceDiff {
            qualified_name: name.into(),
            diff_text: "-old\n+new".into(),
            changed_by: changed_by.iter().map(|s| s.to_string()).collect(),
            affects: affects.iter().map(|s| s.to_string()).collect(),
            referenced,
            change_kind: ChangeKind::Breaking,
            status: EntryStatus::Modified,
            unordered: true,
        };
        let packages = [
            PackageDiff {
                package_name: "@b".into(),
                change_kind: PackageChangeKind::Modified,
                diffs: vec![
                    diff("@b:P", &["@s:A"], &[], false),
                    diff("@s:A", &["@s:Z"], &["@b:P", "@b:Q"], true),
                ],
            },
            PackageDiff {
                package_name: "@a".into(),
                change_kind: PackageChangeKind::Modified,
                diffs: vec![diff("@s:A", &["@s:Y", "@s:Z"], &["@a:R"], true)],
            },
        ];
        let raw_cfg = DisplayConfig {
            collapse_propagated: false,
            external_referenced: ExternalReferencedMode::Full,
            summary: false,
            ..DisplayConfig::default()
        };
        assert_eq!(
            format_output_with_config(&packages, false, &raw_cfg),
            [
                "",
                "### @b",
                "",
                "#### @b:P",
                "changed by:",
                " - @s:A",
                "",
                "-old",
                "+new",
                "-----------------------------------",
                "",
                "",
                "### Referenced types",
                "",
                "#### @s:A",
                "changed by:",
                " - @s:Y",
                " - @s:Z",
                "",
                "-old",
                "+new",
                "it changed (3 exports in 2 packages):",
                " - @b: P, Q",
                " - @a: R",
                "",
                "-----------------------------------",
                "",
            ]
            .join("\n")
        );
    }

    // ── Referenced declarations ────────────────────────────────────────────

    fn link(id: &str) -> TypeNode {
        TypeNode::Link {
            id: Some(id.into()),
        }
    }

    /// An interface declared as `id`, with required properties.
    fn decl(id: &str, props: Vec<(&str, TypeNode)>) -> TypeNode {
        let mut node = iface_named(
            Some(link_name(id)),
            props.into_iter().map(|(n, ty)| (n, false, ty)).collect(),
        );
        if let TypeNode::Interface { id: slot, .. } = &mut node {
            *slot = Some(id.into());
        }
        node
    }

    fn api_with_links(exports: Vec<TypeNode>, links: Vec<TypeNode>) -> ApiJson {
        let by = |nodes: Vec<TypeNode>, key: fn(&str) -> &str| {
            nodes
                .into_iter()
                .map(|node| {
                    let TypeNode::Interface { id: Some(id), .. } = &node else {
                        panic!("expected a declared interface");
                    };
                    (key(id).to_string(), node)
                })
                .collect()
        };
        ApiJson {
            exports: by(exports, link_name),
            links: by(links, |id| id),
            ..Default::default()
        }
    }

    fn string() -> TypeNode {
        TypeNode::String { value: None }
    }

    fn number() -> TypeNode {
        TypeNode::Number { value: None }
    }

    fn boolean() -> TypeNode {
        TypeNode::Boolean { value: None }
    }

    #[test]
    fn test_referenced_id_changing_form_is_not_a_diff() {
        let side = |id: &str| {
            api_with_links(
                vec![decl("pkg:P", vec![("o", link(id))])],
                vec![decl(id, vec![("a", string())])],
            )
        };
        let result = diff_package("pkg", &side("pkg:Options"), &side("pkg:a:Options"), true);
        assert!(result.diffs.is_empty(), "{result:#?}");
    }

    #[test]
    fn test_referenced_pairing_prefers_identical_then_the_only_candidate() {
        let item = |id: &str, prop: &str| {
            let json = api_with_links(vec![decl(id, vec![(prop, string())])], vec![]);
            rebuild_api(&json).exports.pop().unwrap().1
        };
        let side = |items: Vec<(&str, RebuiltItem)>| RebuiltApi {
            referenced: items
                .into_iter()
                .map(|(id, item)| (id.to_string(), item))
                .collect(),
            ..RebuiltApi::default()
        };
        let base = side(vec![
            ("pkg:Options", item("pkg:Options", "a")),
            ("pkg:x:Size", item("pkg:x:Size", "s")),
        ]);
        let branch = side(vec![
            ("pkg:a:Options", item("pkg:a:Options", "a")),
            ("pkg:b:Options", item("pkg:b:Options", "b")),
            ("pkg:Size", item("pkg:Size", "changed")),
        ]);
        let decls = |api| Declarations::new([api]);
        assert_eq!(
            pair_referenced(&base, &branch, &decls(&base), &decls(&branch)),
            [
                (Some("pkg:Options"), Some("pkg:a:Options")),
                (None, Some("pkg:b:Options")),
                (Some("pkg:x:Size"), Some("pkg:Size")),
            ]
        );
    }

    #[test]
    fn test_dependents_are_found_through_unchanged_and_cyclic_declarations() {
        // P (exported, links to itself) → A → B → A. B changes, and so does P.
        let side = |p_extra: TypeNode, b_x: TypeNode| {
            api_with_links(
                vec![decl(
                    "pkg:P",
                    vec![("a", link("pkg:A")), ("me", link("pkg:P")), ("y", p_extra)],
                )],
                vec![
                    decl("pkg:A", vec![("b", link("pkg:B"))]),
                    decl("pkg:B", vec![("a", link("pkg:A")), ("x", b_x)]),
                ],
            )
        };
        let result = diff_package(
            "pkg",
            &side(string(), string()),
            &side(number(), number()),
            true,
        );
        let summary: Vec<_> = result
            .diffs
            .iter()
            .map(|d| {
                (
                    d.qualified_name.as_str(),
                    d.referenced,
                    d.changed_by.clone(),
                    d.affects.clone(),
                )
            })
            .collect();
        assert_eq!(
            summary,
            [
                ("pkg:P", false, vec!["pkg:B".to_string()], vec![]),
                ("pkg:B", true, vec![], vec!["pkg:P".to_string()]),
            ]
        );
    }

    // ── Referenced declarations across packages ────────────────────────────

    /// Diff `package`, whose `exports` each have an `o` property linking to
    /// `@s:Options`, declared as `{a: <base>}` and then `{a: <branch>}`.
    fn options_user(
        package: &str,
        exports: &[&str],
        base: TypeNode,
        branch: TypeNode,
    ) -> PackageDiff {
        let side = |ty: TypeNode| {
            let exports = exports
                .iter()
                .map(|name| {
                    decl(
                        &format!("{package}:{name}"),
                        vec![("o", link("@s:Options"))],
                    )
                })
                .collect();
            api_with_links(exports, vec![decl("@s:Options", vec![("a", ty)])])
        };
        diff_package(package, &side(base), &side(branch), true)
    }

    /// A CI-mode `Options` entry changing `a: string` to `a: <ty>`, with its
    /// dependents' summary and items.
    fn options_entry(ty: &str, summary: &str, items: &[&str]) -> String {
        let items: String = items
            .iter()
            .map(|item| format!("     <li>{item}</li>\n"))
            .collect();
        format!(
            "\n#### @s:Options\n```diff\n Options {{\n-  a: string\n+  a: {ty}\n }}\n```\n\
             <details>\n  <summary>it changed ({summary})</summary>\n   <ul>\n{items}   </ul>\n\
             </details>\n"
        )
    }

    fn referenced_section(entries: &[String]) -> String {
        format!(
            "\n### Referenced types\n{}\n-----------------------------------\n",
            entries.join("\n")
        )
    }

    #[test]
    fn test_format_output_lists_a_shared_referenced_change_once() {
        let packages = [
            options_user("@a", &["P"], string(), number()),
            options_user("@b", &["Q", "R"], string(), number()),
        ];
        // Raw mode keeps the legacy flat Referenced types section.
        assert_eq!(
            format_output_with_config(&packages, true, &DisplayConfig::raw()),
            referenced_section(&[options_entry(
                "number",
                "3 exports in 2 packages",
                &["@a: P", "@b: Q, R"]
            )])
        );
        // Default mode groups external `@s` once inside External referenced types.
        let out = format_output(&packages, true);
        assert!(out.contains("### Summary"), "{out}");
        assert!(out.contains("### External referenced types"), "{out}");
        assert!(
            out.contains("<summary><code>@s</code> (1 type) — affects 3 exports in 2 packages</summary>"),
            "{out}"
        );
        assert_eq!(out.matches("#### @s:Options").count(), 1, "{out}");
    }

    #[test]
    fn test_format_output_lists_each_distinct_referenced_change() {
        let packages = [
            options_user("@a", &["P"], string(), number()),
            options_user("@b", &["Q"], string(), boolean()),
        ];
        assert_eq!(
            format_output_with_config(&packages, true, &DisplayConfig::raw()),
            referenced_section(&[
                options_entry("number", "1 export in 1 package", &["@a: P"]),
                options_entry("boolean", "1 export in 1 package", &["@b: Q"]),
            ])
        );
        let out = format_output(&packages, true);
        assert!(
            out.contains("<summary><code>@s</code> (2 types) — affects 2 exports in 2 packages</summary>"),
            "{out}"
        );
        assert_eq!(out.matches("#### @s:Options").count(), 2, "{out}");
    }

    #[test]
    fn test_format_output_deduplicates_export_and_referenced_by_default() {
        let side = |ty| api_with_links(vec![decl("@s:Options", vec![("a", ty)])], vec![]);
        let packages = [
            options_user("@a", &["P"], string(), number()),
            diff_package("@s", &side(string()), &side(number()), true),
        ];
        // Default mode merges `@a: P` onto `@s:Options` once and omits the duplicate
        // Referenced types entry.
        let out = format_output(&packages, true);
        assert_eq!(out.matches("#### @s:Options").count(), 1, "{out}");
        assert!(out.contains("<li>@a: P</li>"), "{out}");
        assert!(!out.contains("### Referenced types"), "{out}");

        // Raw mode preserves separate Export and Referenced types entries.
        let export = "\n### @s\n\n#### @s:Options\n```diff\n Options {\n-  a: string\n+  a: number\n }\n```\n\
                      -----------------------------------\n";
        let referenced =
            referenced_section(&[options_entry("number", "1 export in 1 package", &["@a: P"])]);
        assert_eq!(
            format_output_with_config(&packages, true, &DisplayConfig::raw()),
            format!("{export}\n{referenced}")
        );
    }

    #[test]
    fn test_pure_propagation_collapses_chain_and_reports_propagated_only_package() {
        let mut base_a = ApiJson::default();
        base_a.exports.insert(
            "Base".into(),
            iface_named(Some("Base"), vec![("a", false, string())]),
        );
        let mut branch_a = ApiJson::default();
        branch_a.exports.insert(
            "Base".into(),
            iface_named(Some("Base"), vec![("a", false, number())]),
        );

        let pkg_a = diff_package("@pkg/a", &base_a, &branch_a, true);

        // `@pkg/b:Child` only changes because it inherits `a` from `@pkg/a:Base`.
        let mut pkg_b = PackageDiff {
            package_name: "@pkg/b".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![InterfaceDiff {
                qualified_name: "@pkg/b:Child".into(),
                diff_text: "```diff\n Child {\n-  a: string\n+  a: number\n }\n```".into(),
                affects: vec![],
                changed_by: vec!["@pkg/a:Base".into()],
                referenced: false,
                change_kind: ChangeKind::Breaking,
                status: EntryStatus::Modified,
                unordered: true,
            }],
        };
        // `@pkg/b:GrandChild` only lists `@pkg/b:Child` in `changed_by` (1-hop chain).
        pkg_b.diffs.push(InterfaceDiff {
            qualified_name: "@pkg/b:GrandChild".into(),
            diff_text: "```diff\n GrandChild {\n-  a: string\n+  a: number\n }\n```".into(),
            affects: vec![],
            changed_by: vec!["@pkg/b:Child".into()],
            referenced: false,
            change_kind: ChangeKind::Breaking,
            status: EntryStatus::Modified,
            unordered: true,
        });

        let out = format_output(&[pkg_a, pkg_b], true);
        assert!(out.contains("### @pkg/a"), "{out}");
        assert!(!out.contains("### @pkg/b"), "pure-propagation package should collapse:\n{out}");
        assert!(
            out.contains("- **Propagated only (1 package):** `@pkg/b` (2 exports)"),
            "{out}"
        );
    }

    #[test]
    fn test_partial_propagation_shows_residual_only_and_reclassifies_additive() {
        let base_pkg = PackageDiff {
            package_name: "@pkg/base".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![InterfaceDiff {
                qualified_name: "@pkg/base:Base".into(),
                diff_text: "```diff\n Base {\n-  shared: string\n+  shared: number\n }\n```".into(),
                affects: vec!["@pkg/child:Child".into()],
                changed_by: vec![],
                referenced: false,
                change_kind: ChangeKind::Breaking,
                status: EntryStatus::Modified,
                unordered: true,
            }],
        };
        // `Child` inherits `shared` breaking change AND adds its own optional `extra?: boolean`.
        let child_pkg = PackageDiff {
            package_name: "@pkg/child".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![InterfaceDiff {
                qualified_name: "@pkg/child:Child".into(),
                diff_text: "```diff\n Child {\n+  extra?: boolean\n-  shared: string\n+  shared: number\n }\n```".into(),
                affects: vec![],
                changed_by: vec!["@pkg/base:Base".into()],
                referenced: false,
                change_kind: ChangeKind::Breaking,
                status: EntryStatus::Modified,
                unordered: true,
            }],
        };

        let out = format_output(&[base_pkg, child_pkg], true);
        assert!(out.contains("#### @pkg/child:Child\n"), "residual optional prop is additive (no breaking badge):\n{out}");
        assert!(out.contains("+  extra?: boolean"), "{out}");
        // Inherited `shared` lines should only appear once (under `@pkg/base:Base`).
        assert_eq!(out.matches("-  shared: string").count(), 1, "{out}");
        assert_eq!(out.matches("+  shared: number").count(), 1, "{out}");
        assert!(
            out.contains("- **Additive changes (1 package):** `@pkg/child` (1 additive)"),
            "{out}"
        );
    }

    #[test]
    fn test_mutual_cycle_in_changed_by_keeps_at_least_one_entry() {
        let pkg = PackageDiff {
            package_name: "@pkg/cycle".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![
                InterfaceDiff {
                    qualified_name: "@pkg/cycle:A".into(),
                    diff_text: "```diff\n A {\n-  x: string\n+  x: number\n }\n```".into(),
                    affects: vec!["@pkg/cycle:B".into()],
                    changed_by: vec!["@pkg/cycle:B".into()],
                    referenced: false,
                    change_kind: ChangeKind::Breaking,
                    status: EntryStatus::Modified,
                    unordered: true,
                },
                InterfaceDiff {
                    qualified_name: "@pkg/cycle:B".into(),
                    diff_text: "```diff\n B {\n-  x: string\n+  x: number\n }\n```".into(),
                    affects: vec!["@pkg/cycle:A".into()],
                    changed_by: vec!["@pkg/cycle:A".into()],
                    referenced: false,
                    change_kind: ChangeKind::Breaking,
                    status: EntryStatus::Modified,
                    unordered: true,
                },
            ],
        };
        let out = format_output(&[pkg], true);
        assert!(out.contains("#### @pkg/cycle:A (breaking)"), "{out}");
        assert!(!out.contains("#### @pkg/cycle:B"), "{out}");
    }

    #[test]
    fn test_new_and_removed_packages_respect_package_display_mode() {
        let added = PackageDiff {
            package_name: "@pkg/new".into(),
            change_kind: PackageChangeKind::Added,
            diffs: vec![InterfaceDiff {
                qualified_name: "@pkg/new:Widget".into(),
                diff_text: "```diff\n+Widget {\n+  a: string\n+}\n```".into(),
                affects: vec![],
                changed_by: vec![],
                referenced: false,
                change_kind: ChangeKind::Additive,
                status: EntryStatus::Added,
                unordered: true,
            }],
        };
        let removed = PackageDiff {
            package_name: "@pkg/old".into(),
            change_kind: PackageChangeKind::Removed,
            diffs: vec![InterfaceDiff {
                qualified_name: "@pkg/old:Legacy".into(),
                diff_text: "```diff\n-Legacy {\n-  a: string\n-}\n```".into(),
                affects: vec![],
                changed_by: vec![],
                referenced: false,
                change_kind: ChangeKind::Breaking,
                status: EntryStatus::Removed,
                unordered: true,
            }],
        };

        let summary_out = format_output(&[added.clone(), removed.clone()], true);
        assert!(summary_out.contains("### Removed packages"), "{summary_out}");
        assert!(summary_out.contains("### New packages"), "{summary_out}");
        assert!(summary_out.contains("`Legacy`"), "{summary_out}");
        assert!(summary_out.contains("`Widget`"), "{summary_out}");
        assert!(!summary_out.contains("```diff"), "summary mode omits full diff blocks:\n{summary_out}");
        assert!(
            summary_out.find("### Removed packages").unwrap()
                < summary_out.find("### New packages").unwrap(),
            "removed packages should appear before new packages:\n{summary_out}"
        );

        let full_cfg = DisplayConfig {
            new_packages: PackageDisplayMode::Full,
            ..DisplayConfig::default()
        };
        let full_out = format_output_with_config(&[added, removed], true, &full_cfg);
        assert!(full_out.contains("### @pkg/old"), "{full_out}");
        assert!(full_out.contains("### @pkg/new"), "{full_out}");
        assert!(full_out.contains("```diff"), "{full_out}");
    }

    #[test]
    fn test_external_referenced_modes_summary_full_omit() {
        let packages = [options_user("@a", &["P"], string(), number())];

        let omit_cfg = DisplayConfig {
            external_referenced: ExternalReferencedMode::Omit,
            ..DisplayConfig::default()
        };
        assert_eq!(format_output_with_config(&packages, true, &omit_cfg), "");

        let full_cfg = DisplayConfig {
            external_referenced: ExternalReferencedMode::Full,
            ..DisplayConfig::default()
        };
        let full_out = format_output_with_config(&packages, true, &full_cfg);
        assert!(full_out.contains("### Referenced types"), "{full_out}");
        assert!(!full_out.contains("### External referenced types"), "{full_out}");

        // Non-CI Summary mode lists external types compactly without diff fences.
        let cli_out = format_output(&packages, false);
        assert!(cli_out.contains("### External referenced types"), "{cli_out}");
        assert!(cli_out.contains("#### @s (1 type): Options"), "{cli_out}");
    }

    #[test]
    fn test_context_lines_zero_for_interfaces_but_keeps_context_for_functions() {
        // Interface with 5 properties; middle one changes.
        let base_iface = api(
            "Props",
            iface_named(
                Some("Props"),
                vec![
                    ("a", false, string()),
                    ("b", false, string()),
                    ("c", false, string()),
                    ("d", false, string()),
                    ("e", false, string()),
                ],
            ),
        );
        let branch_iface = api(
            "Props",
            iface_named(
                Some("Props"),
                vec![
                    ("a", false, string()),
                    ("b", false, string()),
                    ("c", false, number()),
                    ("d", false, string()),
                    ("e", false, string()),
                ],
            ),
        );
        let iface_diff = diff_package("@p", &base_iface, &branch_iface, true);
        let text = &iface_diff.diffs[0].diff_text;
        assert!(text.contains("-  c: string"), "{text}");
        assert!(text.contains("+  c: number"), "{text}");
        assert!(!text.contains("b: string"), "unordered interface should elide unchanged context:\n{text}");
        assert!(!text.contains("d: string"), "{text}");
        assert!(text.contains("   ..."), "{text}");

        // Function with 5 positional parameters; middle one changes -> keeps >= 2 context lines.
        let make_fn = |mid: TypeNode| {
            let mut params = IndexMap::new();
            for (name, ty) in [
                ("a", string()),
                ("b", string()),
                ("c", mid),
                ("d", string()),
                ("e", string()),
            ] {
                params.insert(
                    name.into(),
                    TypeNode::Parameter {
                        name: Some(name.into()),
                        value: Box::new(ty),
                        optional: false,
                        rest: false,
                    },
                );
            }
            api(
                "fn",
                TypeNode::Function {
                    id: None,
                    name: Some("fn".into()),
                    parameters: ParameterMap::Map(params),
                    return_type: Some(Box::new(TypeNode::Void)),
                    type_parameters: vec![],
                    description: None,
                    access: None,
                },
            )
        };
        let fn_diff = diff_package("@p", &make_fn(string()), &make_fn(number()), true);
        let fn_text = &fn_diff.diffs[0].diff_text;
        assert!(fn_text.contains("b: string"), "positional function should retain context:\n{fn_text}");
        assert!(fn_text.contains("d: string"), "positional function should retain context:\n{fn_text}");
    }

    #[test]
    fn test_max_lines_per_entry_folds_oversized_ci_diff_only() {
        let mut lines = vec!["```diff".to_string(), " Big {".to_string()];
        for i in 0..10 {
            lines.push(format!("+  p{i}?: string"));
        }
        lines.push(" }".to_string());
        lines.push("```".to_string());
        let pkg = PackageDiff {
            package_name: "@pkg/big".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![InterfaceDiff {
                qualified_name: "@pkg/big:Big".into(),
                diff_text: lines.join("\n"),
                affects: vec![],
                changed_by: vec![],
                referenced: false,
                change_kind: ChangeKind::Additive,
                status: EntryStatus::Modified,
                unordered: true,
            }],
        };
        let cfg = DisplayConfig {
            max_lines_per_entry: 5,
            ..DisplayConfig::default()
        };
        let ci_out = format_output_with_config(std::slice::from_ref(&pkg), true, &cfg);
        assert!(
            ci_out.contains("<details>\n  <summary>Show diff (12 lines: +10/-0)</summary>\n\n```diff"),
            "{ci_out}"
        );
        // Non-CI never emits `<details>`.
        let cli_out = format_output_with_config(std::slice::from_ref(&pkg), false, &cfg);
        assert!(!cli_out.contains("<details>"), "{cli_out}");
    }

    #[test]
    fn test_summary_orders_breaking_before_additive() {
        let additive_pkg = PackageDiff {
            package_name: "@pkg/aaa".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![InterfaceDiff {
                qualified_name: "@pkg/aaa:Good".into(),
                diff_text: "```diff\n Good {\n+  x?: string\n }\n```".into(),
                affects: vec![],
                changed_by: vec![],
                referenced: false,
                change_kind: ChangeKind::Additive,
                status: EntryStatus::Modified,
                unordered: true,
            }],
        };
        let breaking_pkg = PackageDiff {
            package_name: "@pkg/zzz".into(),
            change_kind: PackageChangeKind::Modified,
            diffs: vec![
                InterfaceDiff {
                    qualified_name: "@pkg/zzz:AddFirst".into(),
                    diff_text: "```diff\n AddFirst {\n+  y?: string\n }\n```".into(),
                    affects: vec![],
                    changed_by: vec![],
                    referenced: false,
                    change_kind: ChangeKind::Additive,
                    status: EntryStatus::Modified,
                    unordered: true,
                },
                InterfaceDiff {
                    qualified_name: "@pkg/zzz:BreakSecond".into(),
                    diff_text: "```diff\n BreakSecond {\n-  z: string\n }\n```".into(),
                    affects: vec![],
                    changed_by: vec![],
                    referenced: false,
                    change_kind: ChangeKind::Breaking,
                    status: EntryStatus::Modified,
                    unordered: true,
                },
            ],
        };

        let out = format_output(&[additive_pkg, breaking_pkg], true);
        assert!(
            out.find("### @pkg/zzz").unwrap() < out.find("### @pkg/aaa").unwrap(),
            "breaking package should precede additive package:\n{out}"
        );
        assert!(
            out.find("#### @pkg/zzz:BreakSecond (breaking)").unwrap()
                < out.find("#### @pkg/zzz:AddFirst").unwrap(),
            "breaking entry should precede additive entry within a package:\n{out}"
        );
    }

    #[test]
    fn test_added_and_removed_exports_have_no_blank_line_after_header() {
        let mut params = IndexMap::new();
        params.insert(
            "props".into(),
            TypeNode::Parameter {
                name: Some("props".into()),
                value: Box::new(TypeNode::Identifier {
                    name: "CalendarMonthPickerProps".into(),
                }),
                optional: false,
                rest: false,
            },
        );
        let hook = TypeNode::Function {
            id: None,
            name: Some("useCalendarMonthPicker".into()),
            parameters: ParameterMap::Map(params),
            return_type: Some(Box::new(TypeNode::Identifier {
                name: "CalendarMonthPickerAria".into(),
            })),
            type_parameters: vec![],
            description: None,
            access: None,
        };

        let empty = ApiJson::default();
        let with_hook = api("useCalendarMonthPicker", hook);

        let added = diff_package("@pkg", &empty, &with_hook, true);
        assert_eq!(
            added.diffs[0].diff_text,
            [
                "```diff",
                "+useCalendarMonthPicker {",
                "+  props: CalendarMonthPickerProps",
                "+  returnVal: CalendarMonthPickerAria",
                "+}",
                "```",
            ]
            .join("\n")
        );

        let removed = diff_package("@pkg", &with_hook, &empty, true);
        assert_eq!(
            removed.diffs[0].diff_text,
            [
                "```diff",
                "-useCalendarMonthPicker {",
                "-  props: CalendarMonthPickerProps",
                "-  returnVal: CalendarMonthPickerAria",
                "-}",
                "```",
            ]
            .join("\n")
        );
    }

    #[test]
    fn test_empty_interface_adding_and_removing_only_property_has_no_blank_diff_lines() {
        let empty_iface = api("Empty", iface_named(Some("Empty"), vec![]));
        let one_prop = api(
            "Empty",
            iface_named(Some("Empty"), vec![("a", true, string())]),
        );

        let added_prop = diff_package("@pkg", &empty_iface, &one_prop, true);
        assert_eq!(
            added_prop.diffs[0].diff_text,
            "```diff\n Empty {\n+  a?: string\n }\n```"
        );

        let removed_prop = diff_package("@pkg", &one_prop, &empty_iface, true);
        assert_eq!(
            removed_prop.diffs[0].diff_text,
            "```diff\n Empty {\n-  a?: string\n }\n```"
        );
    }

    #[test]
    fn test_fold_diff_if_needed_preserves_space_colon_in_diff_body() {
        let diff = [
            "```diff",
            " Conditional {",
            "-  a: T extends 'x' ? 1 : 2",
            "+  a: T extends 'x' ? 1 : 3",
            "+  b?: 'label : value'",
            " }",
            "```",
        ]
        .join("\n");
        let folded = fold_diff_if_needed(&diff, true, 2);
        assert!(
            folded.contains("<summary>Show diff (5 lines: +2/-1)</summary>"),
            "{folded}"
        );
        assert!(
            folded.contains("-  a: T extends 'x' ? 1 : 2"),
            "conditional ` : ` should not be rewritten:\n{folded}"
        );
        assert!(
            folded.contains("+  a: T extends 'x' ? 1 : 3"),
            "conditional ` : ` should not be rewritten:\n{folded}"
        );
        assert!(
            folded.contains("+  b?: 'label : value'"),
            "literal ` : ` should not be rewritten:\n{folded}"
        );
    }

    #[test]
    fn test_propagation_keeps_static_and_instance_members_distinct() {
        let ancestor_deleted: HashSet<String> = ["-  value: string".to_string()].into();
        let ancestor_added: HashSet<String> = ["+  value: number".to_string()].into();
        let diff = [
            "```diff",
            " Widget {",
            "-  static value: boolean",
            "+  static value: string",
            "-  value: string",
            "+  value: number",
            " }",
            "```",
        ]
        .join("\n");
        match filter_propagation(&diff, true, true, &ancestor_deleted, &ancestor_added) {
            PropagationOutcome::Partial {
                residual_diff,
                residual_kind,
            } => {
                assert_eq!(residual_kind, ChangeKind::Breaking);
                assert!(
                    residual_diff.contains("-  static value: boolean"),
                    "{residual_diff}"
                );
                assert!(
                    residual_diff.contains("+  static value: string"),
                    "{residual_diff}"
                );
                assert!(
                    !residual_diff.contains("-  value: string"),
                    "{residual_diff}"
                );
                assert!(
                    !residual_diff.contains("+  value: number"),
                    "{residual_diff}"
                );
            }
            _ => panic!("expected partial propagation isolating static member"),
        }
    }

    #[test]
    fn test_propagation_residual_enum_member_with_colon_is_additive() {
        let ancestor_deleted: HashSet<String> = HashSet::new();
        let ancestor_added: HashSet<String> = ["+  A = 'a'".to_string()].into();
        let diff = [
            "```diff",
            " enum Endpoints {",
            "+  A = 'a'",
            "+  Url = 'https://example.com'",
            " }",
            "```",
        ]
        .join("\n");
        match filter_propagation(&diff, true, true, &ancestor_deleted, &ancestor_added) {
            PropagationOutcome::Partial {
                residual_diff,
                residual_kind,
            } => {
                assert_eq!(residual_kind, ChangeKind::Additive);
                assert!(
                    residual_diff.contains("+  Url = 'https://example.com'"),
                    "{residual_diff}"
                );
            }
            _ => panic!("expected partial propagation with additive enum member"),
        }
    }
}
