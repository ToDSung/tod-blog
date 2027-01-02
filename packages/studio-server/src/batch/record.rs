use serde::{Deserialize, Serialize};

use super::seed::SeedValue;
use super::settings::Upscale;
use crate::lora::AppliedLora;

/// Everything that is needed to draw one image again.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageRecord {
    /// As it was sent, after the expansion of dynamic prompts.
    pub prompt: String,
    pub template: String,
    pub negative_prompt: String,
    #[serde(flatten)]
    pub first_stage: StageRecord,
    #[serde(deserialize_with = "Option::deserialize")]
    pub second_stage: Option<SecondStageRecord>,
    /// Of the first stage, as the height is.
    pub width: u32,
    pub height: u32,
    #[serde(deserialize_with = "Option::deserialize")]
    pub dynamic_seed: Option<SeedValue>,
    pub lora_seed: SeedValue,
    pub sampling_seed: SeedValue,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageRecord {
    pub model_set_id: String,
    /// For display. The config file can give the set another name later.
    pub model_set_name: String,
    pub steps: u32,
    pub cfg: f64,
    pub sampler: String,
    pub scheduler: String,
    pub loras: Vec<AppliedLora>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecondStageRecord {
    #[serde(flatten)]
    pub stage: StageRecord,
    pub upscale: Upscale,
    pub denoise: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchImage {
    pub id: String,
    /// The prompt can be changed or deleted by now. `None` in the direct mode.
    #[serde(deserialize_with = "Option::deserialize")]
    pub prompt_id: Option<String>,
    pub round: u32,
    pub record: ImageRecord,
    pub state: ImageState,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ImageState {
    Complete,
    /// The record was written but the picture was not.
    Incomplete,
}
