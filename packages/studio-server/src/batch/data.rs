use std::collections::{BTreeMap, BTreeSet};
use std::iter;

use serde::{Deserialize, Serialize};

use super::record::{BatchImage, ImageRecord};
use super::round::{Round, RoundGroup};
use super::seed::SeedValue;
use super::settings::{BatchSettings, ImageSettings, PromptMode};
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
    /// The menus of every group as they were when image generation was requested, in the order of
    /// the library. Each stage uses those that its settings name. `None` until the request.
    #[serde(deserialize_with = "Option::deserialize")]
    pub applied_menus: Option<Vec<LoraMenu>>,
    /// The last one. `None` until the batch draws.
    #[serde(deserialize_with = "Option::deserialize")]
    pub round: Option<Round>,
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prompt {
    /// The UI makes the id of a prompt that it adds.
    pub id: String,
    pub text: String,
    /// `None` follows the settings of the batch.
    #[serde(deserialize_with = "Option::deserialize")]
    pub settings: Option<ImageSettings>,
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
    pub applied_menus: Option<Vec<MarkedLoraMenu>>,
    pub round: Option<Round>,
    pub images: Vec<BatchImage>,
}

impl Batch {
    /// Takes over what the user edited and keeps everything that only the server knows.
    pub fn set_content(&mut self, content: BatchContent) {
        self.prompts = content.prompts;
        self.settings = content.settings;
    }

    pub fn prompt(&self, id: &str) -> Option<&Prompt> {
        self.prompts.iter().find(|prompt| prompt.id == id)
    }

    /// Without a prompt, or for one that has no own settings, those of the batch.
    pub fn image_settings<'a>(&'a self, prompt: Option<&'a Prompt>) -> &'a ImageSettings {
        let own = prompt.and_then(|prompt| prompt.settings.as_ref());
        own.unwrap_or(&self.settings.image)
    }

    /// Those of the batch and of every prompt that has its own.
    pub fn all_image_settings(&self) -> impl Iterator<Item = &ImageSettings> {
        let own = self.prompts.iter().filter_map(|p| p.settings.as_ref());
        iter::once(&self.settings.image).chain(own)
    }

    pub fn all_image_settings_mut(&mut self) -> impl Iterator<Item = &mut ImageSettings> {
        let own = self.prompts.iter_mut().filter_map(|p| p.settings.as_mut());
        iter::once(&mut self.settings.image).chain(own)
    }

    /// Plans the images of these prompts, or of all of them.
    pub fn start_round(&mut self, prompt_ids: Option<&[String]>) {
        let group = |prompt: Option<&Prompt>| RoundGroup {
            prompt_id: prompt.map(|prompt| prompt.id.clone()),
            image_count: self.image_settings(prompt).images_per_prompt,
        };
        let is_drawn = |prompt: &&Prompt| prompt_ids.is_none_or(|ids| ids.contains(&prompt.id));
        let groups = match self.settings.prompt_mode {
            PromptMode::Direct => vec![group(None)],
            PromptMode::Generate => {
                let prompts = self.prompts.iter().filter(is_drawn);
                prompts.map(|prompt| group(Some(prompt))).collect()
            }
        };
        self.round = Some(Round {
            number: self.round.as_ref().map_or(0, |round| round.number) + 1,
            groups,
        });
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
        let mark = |menu: &LoraMenu| menu.mark_missing(existing_loras);
        BatchView {
            id: self.id.clone(),
            name: self.name.clone(),
            created_at: self.created_at.clone(),
            status: self.status.clone(),
            settings: self.settings.clone(),
            prompts: self.prompts.clone(),
            applied_menus: self
                .applied_menus
                .as_ref()
                .map(|menus| menus.iter().map(mark).collect()),
            round: self.round.clone(),
            images,
        }
    }
}
