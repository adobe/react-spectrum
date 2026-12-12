//! Diff engine: compares two rebuilt interface sets and produces human-readable output.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use anyhow::Context;
use colored::*;
use indexmap::{IndexMap, IndexSet};
use similar::{ChangeTag, TextDiff};

use crate::api_json::ApiJson;
use crate::interface_builder::{rebuild_api, RebuiltApi, RebuiltItem};
use crate::type_renderer::link_name;

/// A single interface diff result.
#[derive(Debug)]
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
}

/// Result of diffing one package pair.
#[derive(Debug)]
pub struct PackageDiff {
    /// Display name like `@react-aria/button`
    pub package_name: String,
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
    let base = rebuild_api(base_json);
    let branch = rebuild_api(branch_json);
    diff_apis(
        package_name,
        &base,
        &branch,
        &Declarations::new([&base]),
        &Declarations::new([&branch]),
        is_ci,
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
pub fn diff_apis<'a>(
    package_name: &str,
    base: &'a RebuiltApi,
    branch: &'a RebuiltApi,
    base_decls: &Declarations,
    branch_decls: &Declarations,
    is_ci: bool,
) -> PackageDiff {
    let pairs = pair_referenced(base, branch, base_decls, branch_decls);
    let display = |api: &'a RebuiltApi, id: &'a str| {
        let identity = api.identity(id);
        display_id(id, identity, [base_decls, branch_decls])
    };

    let mut base_canon = HashMap::new();
    let mut branch_canon = HashMap::new();
    let mut texts: BTreeMap<Node, (String, String)> = BTreeMap::new();
    for name in base.exports.keys().chain(branch.exports.keys()) {
        let text = |item: Option<&RebuiltItem>| item.map(RebuiltItem::format).unwrap_or_default();
        texts
            .entry(Node::Export(name))
            .or_insert_with(|| (text(base.exports.get(name)), text(branch.exports.get(name))));
    }
    for &(b, r) in &pairs {
        let canon = match (b, r) {
            (_, Some(r)) => display(branch, r),
            (Some(b), None) => display(base, b),
            (None, None) => continue,
        };
        if let Some(b) = b {
            base_canon.insert(b, canon);
        }
        if let Some(r) = r {
            branch_canon.insert(r, canon);
        }
        let pair_texts = match (b, r) {
            (Some(b), Some(r)) => {
                Some((base.referenced[b].format(), branch.referenced[r].format()))
            }
            (Some(b), None) => one_sided(base, b, branch, branch_decls),
            (None, Some(r)) => one_sided(branch, r, base, base_decls).map(|(r, b)| (b, r)),
            (None, None) => None,
        };
        if let Some(pair_texts) = pair_texts {
            texts.insert(Node::Referenced(canon), pair_texts);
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

    let mut changed: BTreeMap<Node, String> = BTreeMap::new();
    for (&node, (base_text, branch_text)) in &texts {
        if base_text != branch_text {
            let diff_text = compute_diff(base_text, branch_text, is_ci);
            if !diff_text.is_empty() {
                changed.insert(node, diff_text);
            }
        }
    }

    let qualified = |node: Node| match node {
        Node::Export(name) => format!("{package_name}:{name}"),
        Node::Referenced(id) => id.to_string(),
    };
    let diffs = changed
        .iter()
        .map(|(&node, diff_text)| InterfaceDiff {
            qualified_name: qualified(node),
            diff_text: diff_text.clone(),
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
        })
        .collect();

    PackageDiff {
        package_name: package_name.to_string(),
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
/// package uses, and the same declaration's text on the `other` side, if that
/// side has it. `None` if `other` exports it, which reports it as that
/// export, or has it unchanged.
fn one_sided(
    api: &RebuiltApi,
    id: &str,
    other: &RebuiltApi,
    other_decls: &Declarations,
) -> Option<(String, String)> {
    let identity = api.identity(id);
    let item = &api.referenced[id];
    if other.exports_identity(identity) || other_decls.contains(identity, item) {
        return None;
    }
    let other_text = other_decls
        .get(identity)
        .map(|other| other.format_named(&item.name))
        .unwrap_or_default();
    Some((item.format(), other_text))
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

/// How many unchanged lines to preserve on each side of a change.
const DIFF_CONTEXT: usize = 2;

/// Compute a colored/marked diff between two formatted interface strings.
///
/// Unchanged lines that are far from any change are collapsed to `...` so the
/// output stays readable for large interfaces. The first line (interface header)
/// and last line (closing `}`) are always shown so the output is self-contained.
fn compute_diff(base: &str, branch: &str, is_ci: bool) -> String {
    let text_diff = TextDiff::from_lines(base, branch);

    let has_changes = text_diff
        .iter_all_changes()
        .any(|c| c.tag() != ChangeTag::Equal);

    if !has_changes {
        return String::new();
    }

    // Collect all (tag, formatted_line) pairs, dropping blank Equal lines
    // (the blank line inserted between the interface header and its properties).
    let all_lines: Vec<(ChangeTag, String)> = text_diff
        .iter_all_changes()
        .filter_map(|change| {
            let line = change.to_string_lossy();
            let line = line.trim_end_matches('\n');
            if line.is_empty() && change.tag() == ChangeTag::Equal {
                return None;
            }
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
            Some((change.tag(), formatted))
        })
        .collect();

    let n = all_lines.len();
    if n == 0 {
        return String::new();
    }

    // Decide which lines to keep: every changed line, DIFF_CONTEXT lines around
    // it, plus always the first (interface header) and last (closing brace).
    let mut keep = vec![false; n];
    keep[0] = true;
    keep[n - 1] = true;
    for (i, line) in all_lines.iter().enumerate() {
        if line.0 != ChangeTag::Equal {
            let lo = i.saturating_sub(DIFF_CONTEXT);
            let hi = (i + DIFF_CONTEXT + 1).min(n);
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

/// Format the full comparison output.
///
/// Each package with changed exports gets a section of them. Changed
/// declarations that packages use but don't export follow in one final
/// section, where a declaration that changed the same way in several packages
/// has a single entry listing the dependents from all of them.
pub fn format_output(package_diffs: &[PackageDiff], is_ci: bool) -> String {
    let mut sections = Vec::new();

    for pkg in package_diffs {
        let entries: Vec<String> = pkg
            .diffs
            .iter()
            .filter(|diff| !diff.referenced)
            .map(|diff| {
                let mut dependents = Dependents::new();
                add_dependents(&mut dependents, &pkg.package_name, &diff.affects);
                format_entry(
                    &diff.qualified_name,
                    &diff.changed_by,
                    &diff.diff_text,
                    &format_dependents(&dependents, is_ci),
                )
            })
            .collect();
        if !entries.is_empty() {
            sections.push(format_section(&pkg.package_name, &entries));
        }
    }

    let referenced = format_referenced(package_diffs, is_ci);
    if !referenced.is_empty() {
        sections.push(format_section("Referenced types", &referenced));
    }

    sections.join("\n")
}

/// The entries of the final section, one per referenced declaration id and
/// diff, ordered by id and then by the first package with that diff.
fn format_referenced(package_diffs: &[PackageDiff], is_ci: bool) -> Vec<String> {
    /// What the packages with the same diff of a declaration report about it.
    #[derive(Default)]
    struct Merged<'a> {
        changed_by: BTreeSet<&'a str>,
        affects: Dependents<'a>,
    }

    let mut entries: IndexMap<(&str, &str), Merged> = IndexMap::new();
    for pkg in package_diffs {
        for diff in pkg.diffs.iter().filter(|diff| diff.referenced) {
            let merged = entries
                .entry((diff.qualified_name.as_str(), diff.diff_text.as_str()))
                .or_default();
            merged
                .changed_by
                .extend(diff.changed_by.iter().map(String::as_str));
            add_dependents(&mut merged.affects, &pkg.package_name, &diff.affects);
        }
    }
    // Stable, so the diffs of one id stay in the order of their first package.
    entries.sort_by(|(a, _), _, (b, _), _| a.cmp(b));

    entries
        .iter()
        .map(|(&(id, diff_text), merged)| {
            let changed_by: Vec<&str> = merged.changed_by.iter().copied().collect();
            let dependents = format_dependents(&merged.affects, is_ci);
            format_entry(id, &changed_by, diff_text, &dependents)
        })
        .collect()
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
    changed_by: &[impl AsRef<str>],
    diff_text: &str,
    dependents: &str,
) -> String {
    let mut entry = format!("\n#### {name}\n");
    if !changed_by.is_empty() {
        entry.push_str("changed by:\n");
        for dep in changed_by {
            entry.push_str(&format!(" - {}\n", dep.as_ref()));
        }
        entry.push('\n');
    }

    // Remove extra blank lines from the diff for readability
    let cleaned: String = diff_text
        .lines()
        .filter(|l| !l.trim().is_empty() || l.starts_with("```"))
        .collect::<Vec<_>>()
        .join("\n");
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
        };
        let pkg = PackageDiff {
            package_name: "@pkg".into(),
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
        };
        let pkg = PackageDiff {
            package_name: "@pkg".into(),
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
        };
        let pkg = PackageDiff {
            package_name: "@pkg".into(),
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
        };
        let packages = [
            PackageDiff {
                package_name: "@b".into(),
                diffs: vec![
                    diff("@b:P", &["@s:A"], &[], false),
                    diff("@s:A", &["@s:Z"], &["@b:P", "@b:Q"], true),
                ],
            },
            PackageDiff {
                package_name: "@a".into(),
                diffs: vec![diff("@s:A", &["@s:Y", "@s:Z"], &["@a:R"], true)],
            },
        ];
        assert_eq!(
            format_output(&packages, false),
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
        assert_eq!(
            format_output(&packages, true),
            referenced_section(&[options_entry(
                "number",
                "3 exports in 2 packages",
                &["@a: P", "@b: Q, R"]
            )])
        );
    }

    #[test]
    fn test_format_output_lists_each_distinct_referenced_change() {
        let packages = [
            options_user("@a", &["P"], string(), number()),
            options_user("@b", &["Q"], string(), boolean()),
        ];
        assert_eq!(
            format_output(&packages, true),
            referenced_section(&[
                options_entry("number", "1 export in 1 package", &["@a: P"]),
                options_entry("boolean", "1 export in 1 package", &["@b: Q"]),
            ])
        );
    }

    #[test]
    fn test_format_output_keeps_an_export_apart_from_its_references() {
        let side = |ty| api_with_links(vec![decl("@s:Options", vec![("a", ty)])], vec![]);
        let packages = [
            options_user("@a", &["P"], string(), number()),
            diff_package("@s", &side(string()), &side(number()), true),
        ];
        let export = "\n### @s\n\n#### @s:Options\n```diff\n Options {\n-  a: string\n+  a: number\n }\n```\n\
                      -----------------------------------\n";
        let referenced =
            referenced_section(&[options_entry("number", "1 export in 1 package", &["@a: P"])]);
        assert_eq!(
            format_output(&packages, true),
            format!("{export}\n{referenced}")
        );
    }
}
