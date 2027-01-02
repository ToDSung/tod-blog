use std::collections::{BTreeSet, HashSet};
use std::fmt;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::menu::{DrawScope, LoraMenu, LoraMenuItem};
use crate::seeded_random::SeededRandom;

/// One LoRA as it is applied to one image.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppliedLora {
    /// Path relative to its folder in `lora_dirs`.
    pub lora: String,
    /// Final weight, after any random multiplier.
    pub weight: f64,
    pub drawn: bool,
}

/// LoRAs that have no file, each listed once.
#[derive(Debug, PartialEq)]
pub struct MissingLoras(pub Vec<String>);

impl fmt::Display for MissingLoras {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let names: Vec<&str> = self.0.iter().map(|name| shown_name(name)).collect();
        write!(f, "缺少 LoRA 檔案：{}。", names.join("、"))
    }
}

/// The UI shows the name, and a name that was not checked yet can be an absolute path.
pub(super) fn shown_name(name: &str) -> &str {
    if Path::new(name).has_root() || name.contains(':') {
        name.rsplit(['/', '\\']).next().unwrap_or_default()
    } else {
        name
    }
}

impl std::error::Error for MissingLoras {}

/// Applies the menus of one stage to one image. The same input always gives the same result.
pub fn apply_menus(
    menus: &[LoraMenu],
    seed: u64,
    existing: &BTreeSet<String>,
) -> Result<Vec<AppliedLora>, MissingLoras> {
    let enabled_items = || {
        menus
            .iter()
            .flat_map(|menu| &menu.items)
            .filter(|item| item.enabled)
    };
    reject_missing(enabled_items(), existing)?;

    let mut random = SeededRandom::new(seed);
    let mut used: HashSet<&str> = enabled_items().map(|item| item.lora.as_str()).collect();
    let mut applied = Vec::new();

    for (index, menu) in menus.iter().enumerate() {
        for item in menu.items.iter().filter(|item| item.enabled) {
            applied.push(AppliedLora {
                lora: item.lora.clone(),
                weight: item.weight,
                drawn: false,
            });
        }

        let sources = match menu.draw.scope {
            DrawScope::Own => &menus[index..=index],
            DrawScope::OwnAndPrevious => &menus[..=index],
        };
        let mut candidates: Vec<&LoraMenuItem> = sources
            .iter()
            .flat_map(|source| &source.items)
            .filter(|item| !item.enabled && item.weight != 0.0 && existing.contains(&item.lora))
            .collect();

        let lower = menu.draw.min_multiplier.min(menu.draw.max_multiplier);
        let upper = menu.draw.min_multiplier.max(menu.draw.max_multiplier);

        for _ in 0..menu.draw.count {
            candidates.retain(|item| !used.contains(item.lora.as_str()));
            if candidates.is_empty() {
                break;
            }
            let item = candidates[random.index(candidates.len())];
            let multiplier = lower + (upper - lower) * random.fraction();
            used.insert(&item.lora);
            applied.push(AppliedLora {
                lora: item.lora.clone(),
                weight: round_to_4_decimals(item.weight * multiplier),
                drawn: true,
            });
        }
    }
    Ok(applied)
}

/// Refuses when an item has no file, and lists every such LoRA.
pub(super) fn reject_missing<'a>(
    items: impl Iterator<Item = &'a LoraMenuItem>,
    existing: &BTreeSet<String>,
) -> Result<(), MissingLoras> {
    let mut missing: Vec<String> = Vec::new();
    for item in items {
        if !existing.contains(&item.lora) && !missing.contains(&item.lora) {
            missing.push(item.lora.clone());
        }
    }
    if missing.is_empty() {
        Ok(())
    } else {
        Err(MissingLoras(missing))
    }
}

fn round_to_4_decimals(value: f64) -> f64 {
    (value * 10_000.0).round() / 10_000.0
}
