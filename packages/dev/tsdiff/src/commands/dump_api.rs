use std::path::PathBuf;

use anyhow::{anyhow, Context, Result};

use crate::extract::WORKER_STACK_SIZE;
use crate::graph::GraphOptions;
use crate::link_ids::PackageResolver;
use crate::ts_doc_adapter::extract_api_json;

#[derive(Debug)]
pub struct DumpApiOpts {
    pub entry: PathBuf,
    pub repo_root: Option<PathBuf>,
}

pub fn execute(opts: DumpApiOpts) -> Result<()> {
    let options = GraphOptions {
        display_root: opts.repo_root,
    };
    let entry = opts.entry;
    let (json, warnings) = std::thread::Builder::new()
        .name("extract".to_string())
        .stack_size(WORKER_STACK_SIZE)
        .spawn(move || extract_api_json(&entry, &options, &mut PackageResolver::default()))
        .context("spawning the extraction thread")?
        .join()
        .map_err(|_| anyhow!("extraction panicked"))??;
    for warning in &warnings {
        eprintln!("warn: {warning}");
    }
    println!("{json}");
    Ok(())
}
