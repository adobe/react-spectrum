//! Extracts each package's `api.json` by running ts-doc in-process over a
//! [`TsdiffGraph`](crate::graph::TsdiffGraph), on worker threads.

use std::any::Any;
use std::collections::BTreeMap;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackageEntry {
    pub name: String,
    pub dir: PathBuf,
    pub private: bool,
}

use anyhow::{anyhow, bail, Context, Result};

use crate::api_json::ApiJson;
use crate::config::RepoConfig;
use crate::export_coverage::{self, DroppedExport};
use crate::graph::{self, GraphOptions, Resolution};
use crate::health::{Health, HealthChecks};
use crate::link_ids::PackageResolver;
use crate::meta::Meta;
use crate::ts_doc_adapter;

#[derive(Debug, Clone)]
pub struct ExtractOpts {
    pub output_dir: PathBuf,
    /// Succeed on an empty package set instead of erroring.
    pub allow_empty: bool,
    /// Keep going when an individual package fails to extract, reporting them
    /// all at the end instead of aborting on the first. Off by default: in a
    /// workspace whose packages are known to work, a failure is a real
    /// regression and should stop the run. Turn it on for a workspace where
    /// some package reliably defeats the extractor, so the other N-1 still
    /// diff.
    pub allow_failures: bool,
    /// The checks applied to what extraction lost.
    pub health: HealthChecks,
}

impl ExtractOpts {
    /// The required path plus repo-neutral defaults. Callers override the
    /// rest with struct-update syntax, so adding a field here doesn't churn
    /// every call site.
    pub fn new(output_dir: PathBuf) -> ExtractOpts {
        ExtractOpts {
            output_dir,
            allow_empty: false,
            allow_failures: false,
            health: HealthChecks::default(),
        }
    }

    /// Adopt a specific workspace's config.
    pub fn with_config(mut self, cfg: &RepoConfig) -> ExtractOpts {
        self.allow_failures = cfg.allow_failures;
        self
    }

    /// Force failure tolerance on, for a CLI `--allow-failures` that has to
    /// win over a config file that omits (and therefore disables) it. Never
    /// turns it back off, so a workspace that declares the need keeps it.
    pub fn allowing_failures(mut self, yes: bool) -> ExtractOpts {
        self.allow_failures |= yes;
        self
    }
}

/// Whether a package has declarations to extract.
enum Prepared {
    /// The declarations entry to extract, and warnings from resolving it.
    Ready(PathBuf, Vec<String>),
    /// Nothing to extract, for the given reason.
    Skip(String),
}

/// A package's declarations entry.
pub(crate) enum TypesEntry {
    /// Present on disk, at this canonical path.
    Found(PathBuf),
    /// Declared in `package.json`, but missing on disk.
    Missing(String),
    /// Nothing to extract, for the given reason.
    Absent(String),
}

/// Finds the declarations entry of the package in `dir` as an import of the
/// package would, with any warnings from resolving it.
pub(crate) fn find_types_entry(dir: &Path) -> (TypesEntry, Vec<String>) {
    let (resolution, warnings) = graph::resolve_package_entry(dir);
    let entry = match resolution {
        Resolution::Found(path) => TypesEntry::Found(path),
        Resolution::External => TypesEntry::Absent("no types entry".to_string()),
        Resolution::Missing(reason) => TypesEntry::Absent(reason),
        Resolution::DeclaredMissing(reason) => TypesEntry::Missing(reason),
    };
    (entry, warnings)
}

/// Finds `entry`'s declarations entry. Declared-but-missing declarations fail;
/// packages with no root types entry are skipped.
fn prepare(entry: &PackageEntry) -> Result<Prepared> {
    let (found, warnings) = find_types_entry(&entry.dir);
    match found {
        TypesEntry::Found(path) => Ok(Prepared::Ready(path, warnings)),
        TypesEntry::Missing(reason) => bail!(
            "Missing declarations for {}: {reason}. Provide a Yarn workspace of publish-ready packages.",
            entry.name
        ),
        TypesEntry::Absent(reason) => Ok(Prepared::Skip(reason)),
    }
}

/// A package's `api.json` text, with what the run reports about it.
struct Extracted {
    json: String,
    warnings: Vec<String>,
    health: Health,
    dropped: Vec<DroppedExport>,
}

impl Extracted {
    /// Validates `json` against [`ApiJson`], which reads a node of a kind it
    /// doesn't model as `Unsupported` rather than failing, and appends its
    /// `meta` with the package's health and the exports that `dropped` finds
    /// missing from it.
    fn new(
        name: &str,
        json: String,
        warnings: Vec<String>,
        dropped: impl FnOnce(&ApiJson) -> Vec<DroppedExport>,
    ) -> Result<Extracted> {
        let api: ApiJson = serde_json::from_str(&json)
            .with_context(|| format!("parsing extracted api.json for {name}"))?;
        let health = Health::of(&api);
        let dropped = dropped(&api);
        let meta = Meta {
            health: Some(health.clone()),
            dropped_exports: Some(dropped.clone()),
            ..Meta::current()
        };
        Ok(Extracted {
            json: meta.append_to(&json),
            warnings,
            health,
            dropped,
        })
    }
}

/// What became of one package.
enum Outcome {
    Extracted(Extracted),
    /// Nothing to extract, for the given reason.
    Skipped(String),
}

/// Writes each package's outcome and tallies the run.
struct Report<'a> {
    opts: &'a ExtractOpts,
    /// Packages extracted, their health in total, and the exports of their
    /// declarations missing from their `api.json`.
    extracted: usize,
    health: Health,
    dropped: usize,
    failures: Vec<String>,
}

impl<'a> Report<'a> {
    fn new(opts: &'a ExtractOpts) -> Report<'a> {
        Report {
            opts,
            extracted: 0,
            health: Health::default(),
            dropped: 0,
            failures: Vec::new(),
        }
    }

    /// Writes or reports one package. Its error ends the run unless
    /// `allow_failures` is set, so it is returned.
    fn record(&mut self, entry: &PackageEntry, outcome: Result<Outcome>) -> Result<()> {
        let extracted = match outcome {
            Ok(Outcome::Extracted(extracted)) => extracted,
            Ok(Outcome::Skipped(reason)) => {
                eprintln!("  skip {} ({reason})", entry.name);
                return Ok(());
            }
            Err(e) if self.opts.allow_failures => {
                eprintln!("  ✗ {} — {e:#}", entry.name);
                self.failures.push(entry.name.clone());
                return Ok(());
            }
            Err(e) => return Err(e),
        };
        for warning in &extracted.warnings {
            eprintln!("  warn {}: {warning}", entry.name);
        }
        if let Some(losses) = extracted.health.losses() {
            eprintln!("  warn {}: {losses}", entry.name);
        }
        if !extracted.dropped.is_empty() {
            let level = if self.opts.health.deny_dropped_exports {
                "error"
            } else {
                "warn"
            };
            let count = extracted.dropped.len();
            eprintln!(
                "  {level} {}: {count} export{} missing from api.json: {}",
                entry.name,
                if count == 1 { "" } else { "s" },
                export_coverage::describe(&extracted.dropped)
            );
        }
        self.extracted += 1;
        self.health.add(&extracted.health);
        self.dropped += extracted.dropped.len();

        let out_base = self.opts.output_dir.join(&entry.name);
        std::fs::create_dir_all(out_base.join("dist"))
            .with_context(|| format!("writing output for {}", entry.name))?;
        std::fs::write(out_base.join("dist").join("api.json"), &extracted.json)
            .with_context(|| format!("writing output for {}", entry.name))?;
        std::fs::write(
            out_base.join("package.json"),
            serde_json::to_string_pretty(&serde_json::json!({
                "name": entry.name,
                "private": entry.private,
            }))?,
        )
        .with_context(|| format!("writing output for {}", entry.name))?;
        println!("  ✓ {}", entry.name);
        Ok(())
    }

    /// Summarizes the run's health, lists the packages that failed, and
    /// fails a run where too many top-level exports resolved to `any`, or
    /// where exports are missing from `api.json` and `deny_dropped_exports`
    /// is set.
    fn finish(self) -> Result<()> {
        let max_any_ratio = self.opts.health.max_any_ratio;
        eprintln!(
            "{}",
            self.health
                .summary(self.extracted, max_any_ratio, self.dropped)
        );
        if !self.failures.is_empty() {
            eprintln!();
            eprintln!(
                "!! {} package(s) failed to extract and are ABSENT from {}:",
                self.failures.len(),
                self.opts.output_dir.display()
            );
            for name in &self.failures {
                eprintln!("!!   {name}");
            }
            eprintln!(
                "!! A diff produced from this directory cannot report changes in those packages."
            );
            eprintln!();
        }

        let ratio = self.health.any_ratio();
        if ratio > max_any_ratio {
            bail!(
                "{}/{} ({:.1}%) of top-level exports resolved to 'any', more than \
                 --max-any-ratio allows ({:.1}%), so the declarations are likely broken. Check \
                 that the build resolved every import and emitted every declaration file.",
                self.health.any_exports,
                self.health.exports,
                ratio * 100.0,
                max_any_ratio * 100.0
            );
        }
        if self.opts.health.deny_dropped_exports && self.dropped > 0 {
            bail!(
                "{} export{} of the declarations {} missing from api.json (listed above), \
                 which --deny-dropped-exports forbids.",
                self.dropped,
                if self.dropped == 1 { "" } else { "s" },
                if self.dropped == 1 { "is" } else { "are" },
            );
        }
        Ok(())
    }
}

/// Stack size for extraction threads. swc and ts-doc recurse over syntax
/// trees and type graphs, which in large packages such as S2 runs far deeper
/// than a spawned thread's default stack allows.
pub(crate) const WORKER_STACK_SIZE: usize = 128 << 20;

/// Extract `api.json` for every package into the `compare`-compatible tree:
/// `<output_dir>/<name>/dist/api.json` + `<output_dir>/<name>/package.json`.
pub async fn extract_packages(entries: &[PackageEntry], opts: &ExtractOpts) -> Result<()> {
    if entries.is_empty() {
        if opts.allow_empty {
            println!("No packages discovered (allow_empty set) — nothing to extract.");
            return Ok(());
        }
        bail!(
            "No packages discovered. Check the `workspaces` globs for this repo \
             (set them in tsdiff.json if its layout is unusual), or pass allow_empty."
        );
    }
    let (entries, opts) = (entries.to_vec(), opts.clone());
    let (done, result) = tokio::sync::oneshot::channel();
    // Not `spawn_blocking`: if the OS refuses tokio a thread, it leaves the
    // task queued for the runtime's workers, which never take it, so
    // extraction would hang instead of failing.
    std::thread::Builder::new()
        .name("extract".to_string())
        .spawn(move || {
            let workers = std::thread::available_parallelism().map_or(1, |n| n.get());
            let outcome = extract_in_process(&entries, &opts, workers, extract_package);
            let _ = done.send(outcome);
        })
        .context("spawning the extraction thread")?;
    result.await.context("the extraction thread panicked")?
}

/// Extracts one package in-process.
fn extract_package(
    entry: &PackageEntry,
    _opts: &ExtractOpts,
    resolver: &mut PackageResolver,
) -> Result<Outcome> {
    let (types_abs, mut warnings) = match prepare(entry)? {
        Prepared::Ready(types_abs, warnings) => (types_abs, warnings),
        Prepared::Skip(reason) => return Ok(Outcome::Skipped(reason)),
    };
    let options = GraphOptions {
        display_root: Some(entry.dir.clone()),
    };
    let (json, graph_warnings) = ts_doc_adapter::extract_api_json(&types_abs, &options, resolver)
        .with_context(|| format!("extracting {}", entry.name))?;
    for warning in graph_warnings {
        if !warnings.contains(&warning) {
            warnings.push(warning);
        }
    }
    Extracted::new(&entry.name, json, warnings, |api| {
        export_coverage::dropped_exports(&types_abs, &api.exports)
    })
    .map(Outcome::Extracted)
}

/// Runs `extract` for every package on up to `workers` threads, and writes
/// and reports the outcomes in `entries` order.
fn extract_in_process<F>(
    entries: &[PackageEntry],
    opts: &ExtractOpts,
    workers: usize,
    extract: F,
) -> Result<()>
where
    F: Fn(&PackageEntry, &ExtractOpts, &mut PackageResolver) -> Result<Outcome> + Sync,
{
    let mut report = Report::new(opts);
    run_workers(
        entries,
        workers,
        |entry, resolver| extract(entry, opts, resolver),
        |entry, outcome| report.record(entry, outcome),
    )?;
    report.finish()
}

/// Runs `extract` for each entry on up to `workers` threads with
/// [`WORKER_STACK_SIZE`] stacks, and passes the outcomes to `record` in
/// `entries` order. A panic becomes its entry's error. Once `record` fails,
/// no further entries start and its error is returned.
fn run_workers<E, R>(
    entries: &[PackageEntry],
    workers: usize,
    extract: E,
    mut record: R,
) -> Result<()>
where
    E: Fn(&PackageEntry, &mut PackageResolver) -> Result<Outcome> + Sync,
    R: FnMut(&PackageEntry, Result<Outcome>) -> Result<()>,
{
    let next = AtomicUsize::new(0);
    let stop = AtomicBool::new(false);
    let (sender, outcomes) = mpsc::channel();
    std::thread::scope(|scope| {
        for n in 0..workers.min(entries.len()).max(1) {
            let (next, stop, extract, sender) = (&next, &stop, &extract, sender.clone());
            std::thread::Builder::new()
                .name(format!("extract-{n}"))
                .stack_size(WORKER_STACK_SIZE)
                .spawn_scoped(scope, move || {
                    // Only a cache, so each worker keeps its own.
                    let mut resolver = PackageResolver::default();
                    while !stop.load(Ordering::Relaxed) {
                        let index = next.fetch_add(1, Ordering::Relaxed);
                        let Some(entry) = entries.get(index) else {
                            break;
                        };
                        let outcome =
                            catch_unwind(AssertUnwindSafe(|| extract(entry, &mut resolver)))
                                .unwrap_or_else(|payload| {
                                    resolver = PackageResolver::default();
                                    Err(anyhow!("panicked: {}", panic_message(payload.as_ref()))
                                        .context(format!("extracting {}", entry.name)))
                                });
                        if sender.send((index, outcome)).is_err() {
                            break;
                        }
                    }
                })
                .context("spawning an extraction thread")?;
        }
        drop(sender);

        let mut finished = BTreeMap::new();
        let mut cursor = 0;
        for (index, outcome) in outcomes {
            finished.insert(index, outcome);
            while let Some(outcome) = finished.remove(&cursor) {
                if let Err(e) = record(&entries[cursor], outcome) {
                    stop.store(true, Ordering::Relaxed);
                    return Err(e);
                }
                cursor += 1;
            }
        }
        Ok(())
    })
}

fn panic_message(payload: &(dyn Any + Send)) -> &str {
    payload
        .downcast_ref::<&str>()
        .copied()
        .or_else(|| payload.downcast_ref::<String>().map(String::as_str))
        .unwrap_or("a non-string payload")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries(names: &[&str]) -> Vec<PackageEntry> {
        names
            .iter()
            .map(|name| PackageEntry {
                name: name.to_string(),
                dir: PathBuf::from(name),
                private: false,
            })
            .collect()
    }

    #[test]
    fn workers_record_in_order_and_turn_a_panic_into_its_package_error() {
        let mut recorded = Vec::new();
        run_workers(
            &entries(&["a", "b", "c"]),
            3,
            |entry, _| match entry.name.as_str() {
                // Finishes last, so the others wait for it to be recorded.
                "a" => {
                    std::thread::sleep(std::time::Duration::from_millis(50));
                    Ok(Outcome::Skipped(String::new()))
                }
                "b" => panic!("boom"),
                _ => Ok(Outcome::Skipped(String::new())),
            },
            |entry, outcome| {
                let error = outcome.err().map(|e| format!("{e:#}"));
                recorded.push((entry.name.clone(), error));
                Ok(())
            },
        )
        .unwrap();

        let names: Vec<_> = recorded.iter().map(|(name, _)| name.as_str()).collect();
        assert_eq!(names, ["a", "b", "c"]);
        assert_eq!(recorded[0].1, None);
        assert_eq!(
            recorded[1].1.as_deref(),
            Some("extracting b: panicked: boom")
        );
        assert_eq!(recorded[2].1, None);
    }

    #[test]
    fn a_failed_package_is_left_out_only_under_allow_failures() {
        let extract = |entry: &PackageEntry, _: &ExtractOpts, _: &mut PackageResolver| {
            if entry.name == "b" {
                bail!("cannot extract b");
            }
            Extracted::new(&entry.name, "{}".to_string(), Vec::new(), |_| Vec::new())
                .map(Outcome::Extracted)
        };
        let packages = entries(&["a", "b", "c"]);
        let written = |out: &Path, name: &str| out.join(name).join("dist/api.json").is_file();

        let out = tempfile::TempDir::new().unwrap();
        let opts = ExtractOpts::new(out.path().into()).allowing_failures(true);
        extract_in_process(&packages, &opts, 2, extract).unwrap();
        assert!(written(out.path(), "a"));
        assert!(!written(out.path(), "b"));
        assert!(written(out.path(), "c"));

        let out = tempfile::TempDir::new().unwrap();
        let opts = ExtractOpts::new(out.path().into());
        let err = extract_in_process(&packages, &opts, 2, extract).unwrap_err();
        assert_eq!(format!("{err:#}"), "cannot extract b");
        // The run stops at the failure, as a sequential run would.
        assert!(written(out.path(), "a"));
        assert!(!written(out.path(), "c"));
    }

    /// A package in a temp dir with `manifest` and `export {};` at each of
    /// `declarations`.
    fn package(manifest: &str, declarations: &[&str]) -> (tempfile::TempDir, PackageEntry) {
        let dir = tempfile::TempDir::new().unwrap();
        std::fs::write(dir.path().join("package.json"), manifest).unwrap();
        for file in declarations {
            let path = dir.path().join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "export {};\n").unwrap();
        }
        let entry = PackageEntry {
            name: "x".to_string(),
            dir: dir.path().to_path_buf(),
            private: false,
        };
        (dir, entry)
    }

    #[test]
    fn prepare_skips_a_package_without_declarations() {
        let (_dir, entry) = package(r#"{"name": "x", "main": "dist/main.js"}"#, &[]);
        let Prepared::Skip(reason) = prepare(&entry).unwrap() else {
            panic!("the package was not skipped");
        };
        assert_eq!(reason, "no types entry");
    }

    #[test]
    fn prepare_errors_on_declared_but_missing_declarations() {
        let (_dir, entry) = package(r#"{"name": "x", "types": "dist/index.d.ts"}"#, &[]);
        let err = prepare(&entry).err().expect("expected error");
        assert!(
            err.to_string().contains(
                "Missing declarations for x: its declaration file `dist/index.d.ts` does not exist"
            ),
            "{err}"
        );
    }

    #[test]
    fn extraction_reports_warnings_from_resolving_the_entry() {
        let (_dir, entry) = package(
            r#"{"name": "x", "types": "index.d.ts", "typesVersions": {"*": {"*": ["ts4/*"]}}}"#,
            &["index.d.ts"],
        );
        let out = tempfile::TempDir::new().unwrap();
        let opts = ExtractOpts::new(out.path().into());
        let outcome = extract_package(&entry, &opts, &mut PackageResolver::default()).unwrap();
        let Outcome::Extracted(extracted) = outcome else {
            panic!("the package was skipped");
        };
        assert_eq!(
            extracted.warnings,
            ["`x` uses `typesVersions`, which tsdiff ignores; resolving its declarations without it"]
        );
    }

    /// Extraction finishes while tokio's blocking pool is busy, as it must
    /// when the OS refuses the pool a thread (see `extract_packages`).
    #[test]
    fn extraction_doesnt_wait_for_tokios_blocking_pool() {
        let (_dir, entry) = package(r#"{"name": "x", "types": "index.d.ts"}"#, &["index.d.ts"]);
        let out = tempfile::TempDir::new().unwrap();
        let opts = ExtractOpts::new(out.path().into());
        let runtime = tokio::runtime::Builder::new_current_thread()
            .max_blocking_threads(1)
            .enable_all()
            .build()
            .unwrap();
        let (release, held) = mpsc::channel::<()>();
        runtime.block_on(async {
            let holder = tokio::task::spawn_blocking(move || held.recv());
            let extraction = extract_packages(std::slice::from_ref(&entry), &opts);
            tokio::time::timeout(std::time::Duration::from_secs(30), extraction)
                .await
                .expect("extraction waited for the blocking pool")
                .unwrap();
            release.send(()).unwrap();
            holder.await.unwrap().unwrap();
        });
        assert!(out.path().join("x/dist/api.json").is_file());
    }
}
