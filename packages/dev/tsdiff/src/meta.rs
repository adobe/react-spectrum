//! The `meta` member that ends each `api.json` that `get-local-api` and
//! `get-published-api` write. Its stamp names the extractor that wrote the
//! file, which `compare` checks, since two extractors can write different
//! `api.json` files for the same declarations. The rest records what
//! extraction lost in the package, which `compare` only reports.

use std::collections::BTreeMap;
use std::fmt;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};

use crate::export_coverage::DroppedExport;
use crate::health::Health;
use crate::link_ids::append_member;
use crate::ts_doc_adapter::TS_DOC_REV;

/// The extraction schema. Bump it whenever extraction can write different
/// `api.json` text for the same declarations, except through a ts-doc bump,
/// which `tsDoc` records. See the README.
pub const SCHEMA: u32 = 2;

/// An `api.json`'s `meta` member.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    /// [`SCHEMA`] of the tsdiff that wrote the file.
    pub schema: u32,
    /// The ts-doc revision that extracted it.
    pub ts_doc: String,
    /// What extraction lost in the package.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "lenient"
    )]
    pub health: Option<Health>,
    /// The exports of the package's declarations that `api.json` lacks.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "lenient"
    )]
    pub dropped_exports: Option<Vec<DroppedExport>>,
}

/// Reads a member that only reports, or `None` if it doesn't parse, as when
/// another tsdiff wrote it differently. Only the stamp must parse.
fn lenient<'de, D: Deserializer<'de>, T: DeserializeOwned>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value(value).ok())
}

impl Meta {
    /// The stamp of this tsdiff.
    pub fn current() -> Meta {
        Meta {
            schema: SCHEMA,
            ts_doc: TS_DOC_REV.to_string(),
            health: None,
            dropped_exports: None,
        }
    }

    /// The extractor that wrote the file.
    pub fn stamp(&self) -> Stamp {
        Stamp {
            schema: self.schema,
            ts_doc: self.ts_doc.clone(),
        }
    }

    /// `json`, an `api.json` text, with this as its last member. The rest of
    /// the text is unchanged.
    pub fn append_to(&self, json: &str) -> String {
        append_member(json, "meta", self)
    }
}

/// Which extractor wrote an `api.json`.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Stamp {
    pub schema: u32,
    pub ts_doc: String,
}

impl fmt::Display for Stamp {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "schema {}, tsDoc {}", self.schema, self.ts_doc)
    }
}

/// The stamps of one tree's `api.json` files, each with the first package,
/// by name, that has it. `None` stands for files without a stamp.
#[derive(Debug, Default)]
pub struct SideStamps<'a>(BTreeMap<Option<Stamp>, &'a str>);

impl<'a> SideStamps<'a> {
    /// The stamps of `files`, given as package names and `meta` members.
    pub fn new(files: impl IntoIterator<Item = (&'a str, Option<&'a Meta>)>) -> SideStamps<'a> {
        let mut stamps = BTreeMap::new();
        for (package, meta) in files {
            let first = stamps.entry(meta.map(Meta::stamp)).or_insert(package);
            *first = (*first).min(package);
        }
        SideStamps(stamps)
    }
}

impl fmt::Display for SideStamps<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let describe = |stamp: &Option<Stamp>| match stamp {
            Some(stamp) => stamp.to_string(),
            None => "no stamp".to_string(),
        };
        match self.0.len() {
            0 => f.write_str("no api.json files"),
            1 => f.write_str(&describe(self.0.keys().next().unwrap())),
            _ => {
                let stamps: Vec<String> = self
                    .0
                    .iter()
                    .map(|(stamp, package)| format!("{} (e.g. {package})", describe(stamp)))
                    .collect();
                f.write_str(&stamps.join("; "))
            }
        }
    }
}

/// Whether the same extractor wrote two trees.
#[derive(Debug, PartialEq)]
pub enum StampCheck {
    /// Every file has the same stamp.
    Match,
    /// No file has a stamp: both trees predate stamps.
    Unstamped,
    /// The files don't all have the same stamp. Names each tree's stamps,
    /// one indented line per tree.
    Mismatch(String),
}

/// Compares the stamps of the files read from the base and branch trees.
pub fn check_stamps(base: &SideStamps, branch: &SideStamps) -> StampCheck {
    let mut stamps: Vec<&Option<Stamp>> = base.0.keys().chain(branch.0.keys()).collect();
    stamps.sort();
    stamps.dedup();
    match stamps[..] {
        [] | [Some(_)] => StampCheck::Match,
        [None] => StampCheck::Unstamped,
        _ => StampCheck::Mismatch(format!("  base:   {base}\n  branch: {branch}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::export_coverage::DropReason;

    fn meta(schema: u32, ts_doc: &str) -> Meta {
        Meta {
            schema,
            ts_doc: ts_doc.to_string(),
            health: None,
            dropped_exports: None,
        }
    }

    fn check(base: &[(&str, Option<&Meta>)], branch: &[(&str, Option<&Meta>)]) -> StampCheck {
        check_stamps(
            &SideStamps::new(base.iter().copied()),
            &SideStamps::new(branch.iter().copied()),
        )
    }

    #[test]
    fn trees_with_one_stamp_match() {
        let (a, a2) = (meta(1, "a"), meta(1, "a"));
        assert_eq!(
            check(&[("x", Some(&a)), ("y", Some(&a2))], &[("x", Some(&a))]),
            StampCheck::Match
        );
        assert_eq!(check(&[("x", Some(&a))], &[]), StampCheck::Match);
        assert_eq!(check(&[], &[]), StampCheck::Match);
    }

    #[test]
    fn trees_without_stamps_are_unstamped() {
        assert_eq!(
            check(&[("x", None), ("y", None)], &[("x", None)]),
            StampCheck::Unstamped
        );
        assert_eq!(check(&[], &[("x", None)]), StampCheck::Unstamped);
    }

    #[test]
    fn a_mismatch_names_each_trees_stamps() {
        let (a, b, newer) = (meta(1, "a"), meta(1, "b"), meta(2, "a"));
        let mismatch = |sides: &str| StampCheck::Mismatch(sides.to_string());
        assert_eq!(
            check(&[("x", Some(&a))], &[("x", Some(&b))]),
            mismatch("  base:   schema 1, tsDoc a\n  branch: schema 1, tsDoc b")
        );
        assert_eq!(
            check(&[("x", Some(&a))], &[("x", Some(&newer))]),
            mismatch("  base:   schema 1, tsDoc a\n  branch: schema 2, tsDoc a")
        );
        assert_eq!(
            check(&[("x", None)], &[("x", Some(&a))]),
            mismatch("  base:   no stamp\n  branch: schema 1, tsDoc a")
        );
        // One example package per stamp: the first by name.
        assert_eq!(
            check(
                &[("z", Some(&a)), ("y", None), ("x", None), ("w", Some(&a))],
                &[]
            ),
            mismatch(
                "  base:   no stamp (e.g. x); schema 1, tsDoc a (e.g. w)\n  branch: no api.json files"
            )
        );
    }

    #[test]
    fn append_to_adds_meta_as_the_last_member() {
        let json = "{\n  \"exports\": {}\n}";
        assert_eq!(
            meta(1, "a").append_to(json),
            "{\n  \"exports\": {},\n  \"meta\": {\n    \"schema\": 1,\n    \"tsDoc\": \"a\"\n  }\n}"
        );
    }

    #[test]
    fn members_that_only_report_are_read_leniently() {
        let read = |json: serde_json::Value| serde_json::from_value::<Meta>(json).unwrap();
        let health = Health {
            exports: 2,
            any_exports: 1,
            unsupported: [("future".to_string(), 1)].into(),
            syntax_markers: 0,
        };
        assert_eq!(
            read(serde_json::json!({"schema": 1, "tsDoc": "a", "health": {
                "exports": 2, "anyExports": 1, "unsupported": {"future": 1}
            }, "droppedExports": [{"name": "E", "reason": "enum"}]})),
            Meta {
                health: Some(health),
                dropped_exports: Some(vec![DroppedExport {
                    name: "E".to_string(),
                    reason: DropReason::Enum,
                }]),
                ..meta(1, "a")
            }
        );
        for health in [
            serde_json::json!({"exports": "two"}),
            serde_json::Value::Null,
        ] {
            assert_eq!(
                read(serde_json::json!({"schema": 1, "tsDoc": "a", "health": health})),
                meta(1, "a")
            );
        }
        assert_eq!(
            read(
                serde_json::json!({"schema": 1, "tsDoc": "a", "droppedExports": [
                    {"name": "E", "reason": "aFutureReason"}
                ]})
            ),
            meta(1, "a")
        );
        assert_eq!(
            read(serde_json::json!({"schema": 1, "tsDoc": "a"})),
            meta(1, "a")
        );
    }
}
