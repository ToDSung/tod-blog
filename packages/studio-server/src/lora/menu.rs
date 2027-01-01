use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoraMenu {
    pub id: String,
    pub name: String,
    pub draw: DrawSettings,
    pub items: Vec<LoraMenuItem>,
}

/// What the user edits in a menu.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoraMenuContent {
    pub draw: DrawSettings,
    pub items: Vec<LoraMenuItem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawSettings {
    /// 0 draws nothing.
    pub count: u32,
    /// The two limits may be in either order.
    pub min_multiplier: f64,
    pub max_multiplier: f64,
    pub scope: DrawScope,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DrawScope {
    Own,
    OwnAndPrevious,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoraMenuItem {
    /// The UI makes this id.
    pub id: String,
    /// Enabled items always apply. Disabled items are the candidates for the random draw.
    pub enabled: bool,
    pub lora: String,
    pub weight: f64,
}

/// A menu as the UI shows it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkedLoraMenu {
    pub id: String,
    pub name: String,
    pub draw: DrawSettings,
    pub items: Vec<MarkedLoraMenuItem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkedLoraMenuItem {
    #[serde(flatten)]
    pub item: LoraMenuItem,
    pub file_missing: bool,
}

impl LoraMenu {
    pub fn mark_missing(&self, existing: &BTreeSet<String>) -> MarkedLoraMenu {
        let items = self.items.iter().map(|item| MarkedLoraMenuItem {
            item: item.clone(),
            file_missing: !existing.contains(&item.lora),
        });
        MarkedLoraMenu {
            id: self.id.clone(),
            name: self.name.clone(),
            draw: self.draw.clone(),
            items: items.collect(),
        }
    }
}
