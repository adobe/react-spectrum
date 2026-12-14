//! Extractor stamp and health metadata appended to each extracted `api.json`.

use std::collections::BTreeMap;
use std::fmt;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};

use crate::export_coverage::DroppedExport;
use crate::health::Health;
use crate::link_ids::append_member;
use crate::ts_doc_adapter::TS_DOC_REV;

/// Extraction schema version; bump whenever extraction output changes without a ts-doc rev bump.
pub const SCHEMA: u32 = 2;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    pub schema: u32,
    pub ts_doc: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "lenient"
    )]
    pub health: Option<Health>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "lenient"
    )]
    pub dropped_exports: Option<Vec<DroppedExport>>,
}

// Tolerate schema drift in informational fields; only the extractor stamp is required.
fn lenient<'de, D: Deserializer<'de>, T: DeserializeOwned>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value(value).ok())
}

impl Meta {
    pub fn current() -> Meta {
        Meta {
            schema: SCHEMA,
            ts_doc: TS_DOC_REV.to_string(),
            health: None,
            dropped_exports: None,
        }
    }

    pub fn stamp(&self) -> Stamp {
        Stamp {
            schema: self.schema,
            ts_doc: self.ts_doc.clone(),
        }
    }

    pub fn append_to(&self, json: &str) -> String {
        append_member(json, "meta", self)
    }
}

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

/// Maps each distinct extractor stamp (`None` = unstamped) to its first package by name.
#[derive(Debug, Default)]
pub struct SideStamps<'a>(BTreeMap<Option<Stamp>, &'a str>);

impl<'a> SideStamps<'a> {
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

#[derive(Debug, PartialEq)]
pub enum StampCheck {
    Match,
    Unstamped,
    Mismatch(String),
}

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
