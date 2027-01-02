use serde::{Deserialize, Serialize};

use super::seed::Seed;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchSettings {
    pub prompt_mode: PromptMode,
    pub system_prompt: String,
    pub user_prompt: String,
    // Without this attribute, serde reads a missing key as `None`. The same holds in every file here.
    #[serde(deserialize_with = "Option::deserialize")]
    pub reference: Option<ReferenceImage>,
    pub prompt_count: u32,
    pub dynamic_prompts: bool,
    pub dynamic_seed: Seed,
    /// Not used in the direct mode, which has no prompts to write.
    pub draw_after_prompts: bool,
    #[serde(flatten)]
    pub image: ImageSettings,
}

/// How the images are drawn. The defaults for new batches and the settings of one prompt have the
/// same content.
/// The first stage is always used, so its values stand next to the shared ones in the JSON.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageSettings {
    #[serde(flatten)]
    pub first_stage: StageSettings,
    pub second_stage: SecondStageSettings,
    pub lora_seed: Seed,
    pub negative_prompt: String,
    pub width: u32,
    pub height: u32,
    pub sampling_seed: Seed,
    pub images_per_prompt: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PromptMode {
    Generate,
    Direct,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceImage {
    pub id: String,
    /// The name that the user's file had. Only for display, never part of a path.
    pub file_name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageSettings {
    pub model_set_id: String,
    /// Unordered: menus always apply in the order of the library.
    pub menu_ids: Vec<String>,
    pub steps: u32,
    pub cfg: f64,
    pub sampler: String,
    pub scheduler: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecondStageSettings {
    /// When off, the other values are kept but not used.
    pub enabled: bool,
    #[serde(flatten)]
    pub stage: StageSettings,
    pub upscale: Upscale,
    pub denoise: f64,
}

/// A number in the JSON.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "f64", into = "f64")]
pub enum Upscale {
    None,
    OneAndAHalf,
    Double,
}

impl Upscale {
    pub fn factor(self) -> f64 {
        match self {
            Upscale::None => 1.0,
            Upscale::OneAndAHalf => 1.5,
            Upscale::Double => 2.0,
        }
    }
}

impl From<Upscale> for f64 {
    fn from(upscale: Upscale) -> f64 {
        upscale.factor()
    }
}

impl TryFrom<f64> for Upscale {
    type Error = String;

    fn try_from(factor: f64) -> Result<Self, String> {
        [Upscale::None, Upscale::OneAndAHalf, Upscale::Double]
            .into_iter()
            .find(|upscale| upscale.factor() == factor)
            .ok_or_else(|| format!("upscale must be 1, 1.5 or 2, not {factor}"))
    }
}
