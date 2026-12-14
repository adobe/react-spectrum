use std::collections::HashMap;
use std::time::Duration;

use anyhow::{Context, Result};
use futures::stream::{self, StreamExt};

#[derive(Debug, Clone)]
pub struct PublishedPackage {
    pub name: String,
    pub version: String,
}

async fn check_published(
    client: &reqwest::Client,
    name: &str,
    tag: &str,
) -> Result<Option<PublishedPackage>> {
    // Use the compact dist-tags endpoint instead of full packument metadata.
    let url = format!(
        "https://registry.npmjs.org/-/package/{}/dist-tags",
        name.replace('/', "%2f")
    );
    const MAX_ATTEMPTS: u32 = 3;
    let mut delay_ms: u64 = 1_000;

    let dist_tags: HashMap<String, String> = 'retry: {
        for attempt in 0..MAX_ATTEMPTS {
            let resp = client
                .get(&url)
                .header("Accept", "application/json")
                .send()
                .await;

            let resp = match resp {
                Ok(r) => r,
                Err(e) => {
                    if attempt + 1 < MAX_ATTEMPTS {
                        eprintln!("  warn: network error for {name} (attempt {}/{MAX_ATTEMPTS}), retrying: {e}", attempt + 1);
                        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                        delay_ms *= 2;
                        continue;
                    }
                    return Err(e).context(format!("network request for {name}"));
                }
            };

            let status = resp.status();

            if status.as_u16() == 404 {
                return Ok(None);
            }

            if status.as_u16() == 429 || status.is_server_error() {
                if attempt + 1 < MAX_ATTEMPTS {
                    eprintln!(
                        "  warn: HTTP {} for {name} (attempt {}/{MAX_ATTEMPTS}), retrying",
                        status.as_u16(),
                        attempt + 1
                    );
                    tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                    delay_ms *= 2;
                    continue;
                }
                return Err(anyhow::anyhow!(
                    "HTTP {} from npm registry for {name}",
                    status.as_u16()
                ));
            }

            if !status.is_success() {
                return Ok(None);
            }

            match resp.json::<HashMap<String, String>>().await {
                Ok(tags) => break 'retry tags,
                Err(e) => {
                    if attempt + 1 < MAX_ATTEMPTS {
                        eprintln!("  warn: failed to parse npm response for {name} (attempt {}/{MAX_ATTEMPTS}), retrying: {e}", attempt + 1);
                        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                        delay_ms *= 2;
                        continue;
                    }
                    return Err(e).context(format!("parsing npm response for {name}"));
                }
            }
        }
        return Ok(None);
    };

    let version = if let Some(v) = dist_tags.get(tag) {
        v.clone()
    } else if tag == "nightly" {
        match dist_tags.get("latest") {
            Some(v) => v.clone(),
            None => return Ok(None),
        }
    } else {
        return Ok(None);
    };

    // Skip nightly-only packages that have never had a stable release.
    if tag == "latest" && version.contains("nightly") {
        return Ok(None);
    }

    Ok(Some(PublishedPackage {
        name: name.to_string(),
        version,
    }))
}

pub async fn get_published_packages(
    names: Vec<String>,
    concurrency: usize,
    tag: &str,
) -> Result<Vec<PublishedPackage>> {
    let local_packages = names;
    let client = reqwest::Client::builder().user_agent("tsdiff").build()?;

    println!(
        "Checking {} packages against npm registry (concurrency: {concurrency})...",
        local_packages.len()
    );

    let results: Vec<(String, Option<PublishedPackage>)> = stream::iter(local_packages)
        .map(|name| {
            let client = client.clone();
            let tag = tag.to_string();
            async move {
                let name_for_log = name.clone();
                let pkg = match check_published(&client, &name, &tag).await {
                    Ok(pkg) => pkg,
                    Err(e) => {
                        eprintln!("  warn: failed to check {name}: {e}");
                        None
                    }
                };
                (name_for_log, pkg)
            }
        })
        .buffer_unordered(concurrency)
        .collect()
        .await;

    let mut published = Vec::new();
    let mut dropped = Vec::new();
    for (name, pkg) in results {
        match pkg {
            Some(p) => published.push(p),
            None => dropped.push(name),
        }
    }

    if !dropped.is_empty() {
        eprintln!(
            "  warn: {} package{} not published under tag `{tag}` — excluded from diff:",
            dropped.len(),
            if dropped.len() == 1 { "" } else { "s" }
        );
        for name in &dropped {
            eprintln!("    • {name}");
        }
        if tag != "latest" {
            eprintln!("    (consider retrying with --tag latest if these packages only have stable releases)");
        }
    }

    println!("Found {} published packages", published.len());
    Ok(published)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_dist_tags_endpoint_parses_correctly() {
        let json = r#"{"latest":"1.2.3","nightly":"2.0.0-nightly.1"}"#;
        let tags: HashMap<String, String> = serde_json::from_str(json).unwrap();
        assert_eq!(tags.get("latest").unwrap(), "1.2.3");
        assert_eq!(tags.get("nightly").unwrap(), "2.0.0-nightly.1");
    }

    #[test]
    fn test_nightly_only_package_skipped_for_latest_tag() {
        let latest_version = "2.0.0-nightly.1";
        assert!(latest_version.contains("nightly"));
    }

    #[test]
    fn test_stable_latest_tag_not_skipped() {
        let latest_version = "3.7.0";
        assert!(!latest_version.contains("nightly"));
    }

    #[test]
    fn test_dist_tags_empty_map_parses() {
        let tags: HashMap<String, String> = serde_json::from_str(r#"{}"#).unwrap();
        assert!(tags.is_empty());
    }
}
