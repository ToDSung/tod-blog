use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use super::record::{BatchImage, ImageRecord};
use super::seed::SeedValue;
use super::settings::BatchSettings;
use super::status::BatchStatus;
use crate::lora::{LoraMenu, MarkedLoraMenu};

/// A batch as its file stores it. Its images belong to it through their own records.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    /// The name of the file, so the file does not repeat it.
    #[serde(skip)]
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub status: BatchStatus,
    pub settings: BatchSettings,
    pub prompts: Vec<Prompt>,
    /// By the id of the prompt, only for generated ones. An entry stays when the user edits or
    /// deletes its prompt, because the UI can bring a deleted prompt back. Generating one prompt
    /// again replaces its entry, and generating the whole list again replaces all of them.
    pub prompt_origins: BTreeMap<String, PromptOrigin>,
    /// `None` until image generation is requested.
    #[serde(deserialize_with = "Option::deserialize")]
    pub applied_menus: Option<AppliedMenus>,
    /// Only in a batch that draws an earlier image again. Its LoRAs are used instead of the menus.
    #[serde(deserialize_with = "Option::deserialize")]
    pub redrawn_record: Option<ImageRecord>,
}

/// How a prompt was made, for the record of its images.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptOrigin {
    /// `None` when dynamic prompts were off.
    #[serde(deserialize_with = "Option::deserialize")]
    pub dynamic_seed: Option<SeedValue>,
    /// The user prompt before its expansion.
    pub template: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prompt {
    /// The UI makes the id of a prompt that it adds.
    pub id: String,
    pub text: String,
}

/// The menus as they were when image generation was requested, in order.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppliedMenus {
    pub first: Vec<LoraMenu>,
    /// Empty when the second stage is off.
    pub second: Vec<LoraMenu>,
}

/// What the user edits in a batch.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchContent {
    pub prompts: Vec<Prompt>,
    pub settings: BatchSettings,
}

/// A batch as the UI shows it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchView {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub status: BatchStatus,
    pub settings: BatchSettings,
    pub prompts: Vec<Prompt>,
    pub applied_menus: Option<MarkedAppliedMenus>,
    pub images: Vec<BatchImage>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkedAppliedMenus {
    pub first: Vec<MarkedLoraMenu>,
    pub second: Vec<MarkedLoraMenu>,
}

impl Batch {
    /// Takes over what the user edited and keeps everything that only the server knows.
    pub fn set_content(&mut self, content: BatchContent) {
        self.prompts = content.prompts;
        self.settings = content.settings;
    }

    /// A prompt that the user added is its own template.
    pub fn origin_of(&self, prompt: &Prompt) -> PromptOrigin {
        match self.prompt_origins.get(&prompt.id) {
            Some(origin) => origin.clone(),
            None => PromptOrigin {
                dynamic_seed: None,
                template: prompt.text.clone(),
            },
        }
    }

    pub fn view(&self, images: Vec<BatchImage>, existing_loras: &BTreeSet<String>) -> BatchView {
        let mark = |menus: &[LoraMenu]| {
            menus
                .iter()
                .map(|menu| menu.mark_missing(existing_loras))
                .collect()
        };
        BatchView {
            id: self.id.clone(),
            name: self.name.clone(),
            created_at: self.created_at.clone(),
            status: self.status.clone(),
            settings: self.settings.clone(),
            prompts: self.prompts.clone(),
            applied_menus: self.applied_menus.as_ref().map(|menus| MarkedAppliedMenus {
                first: mark(&menus.first),
                second: mark(&menus.second),
            }),
            images,
        }
    }
}
