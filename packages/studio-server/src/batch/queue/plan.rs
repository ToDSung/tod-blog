//! What comes next in a batch, and what one image needs. Nothing here knows an engine.

use std::collections::{BTreeSet, HashSet};

use super::QueueError;
use super::checks::{self, find_model_set};
use super::groups::{StageMenus, uses_menu};
use crate::batch::{
    Batch, BatchSettings, ImagePosition, ImageRecord, ImageSettings, PendingWork, Prompt, Round,
    SecondStageRecord, Seed, SeedValue, StageRecord, StageSettings,
};
use crate::clients::{ImageJob, SecondStageJob, StageJob};
use crate::config::Config;
use crate::lora::{AppliedLora, CheckedLoras, LoraFolders, LoraMenu, apply_menus};
use crate::template::WildcardSource;

#[derive(Debug, Clone, PartialEq)]
pub enum NextWork {
    /// `replaces` is the id of the prompt to write again. `None` adds one to the list.
    Prompt {
        replaces: Option<String>,
    },
    Image(ImagePosition),
    Nothing,
}

/// `complete` has the finished images of the current round.
pub fn next_work(batch: &Batch, complete: &HashSet<ImagePosition>) -> NextWork {
    match batch.status.pending_work() {
        None => NextWork::Nothing,
        Some(PendingWork::Prompts { regenerating_id }) => {
            let is_list_complete = batch.prompts.len() >= batch.settings.prompt_count as usize;
            if regenerating_id.is_none() && is_list_complete {
                return NextWork::Nothing;
            }
            NextWork::Prompt {
                replaces: regenerating_id,
            }
        }
        Some(PendingWork::Images) => {
            let mut planned = batch.round.iter().flat_map(Round::positions);
            let missing = planned.find(|position| !complete.contains(position));
            missing.map_or(NextWork::Nothing, NextWork::Image)
        }
    }
}

/// One image of the current round, before anything random is decided.
pub struct PlannedImage<'a> {
    pub round: u32,
    pub position: ImagePosition,
    /// `None` in the direct mode.
    pub prompt: Option<&'a Prompt>,
    pub settings: &'a ImageSettings,
    /// Those that `settings` uses.
    pub applied_menus: Vec<LoraMenu>,
}

impl<'a> PlannedImage<'a> {
    /// `None` when the round has no such image, or its prompt is gone.
    pub fn new(batch: &'a Batch, position: ImagePosition) -> Option<Self> {
        let round = batch.round.as_ref()?;
        let group = round.groups.get(position.group_index as usize)?;
        let prompt = match &group.prompt_id {
            Some(id) => Some(batch.prompt(id)?),
            None => None,
        };
        let settings = batch.image_settings(prompt);
        let menus = batch.applied_menus.iter().flatten();
        let menus = menus.filter(|menu| uses_menu(settings, &menu.id));
        Some(Self {
            round: round.number,
            position,
            prompt,
            settings,
            applied_menus: menus.cloned().collect(),
        })
    }
}

/// Decides everything that is random in an image. `existing_loras` are the files to draw from.
pub fn plan_image(
    batch: &Batch,
    image: &PlannedImage<'_>,
    existing_loras: &BTreeSet<String>,
    config: &Config,
    wildcards: &dyn WildcardSource,
) -> Result<ImageRecord, QueueError> {
    if let Some(record) = &batch.redrawn_record {
        return Ok(record.clone());
    }
    let (text, template, dynamic_seed) = match image.prompt {
        Some(prompt) => {
            let origin = batch.origin_of(prompt);
            (prompt.text.clone(), origin.template, origin.dynamic_seed)
        }
        None => {
            let (text, dynamic_seed) = expand_prompt(&batch.settings, wildcards)?;
            (text, batch.settings.user_prompt.clone(), dynamic_seed)
        }
    };

    let settings = image.settings;
    let lora_seed = settings.lora_seed.value();
    let record_stage = |stage: &StageSettings, menus: &[LoraMenu]| {
        let loras = apply_menus(menus, lora_seed.get(), existing_loras)
            .map_err(|missing| QueueError::invalid(missing.to_string()))?;
        stage_record(stage, loras, config)
    };
    let menus = StageMenus::of(settings, &image.applied_menus);
    let second = &settings.second_stage;
    Ok(ImageRecord {
        prompt: text,
        template,
        negative_prompt: settings.negative_prompt.clone(),
        first_stage: record_stage(&settings.first_stage, &menus.first)?,
        second_stage: if second.enabled {
            Some(SecondStageRecord {
                stage: record_stage(&second.stage, &menus.second)?,
                upscale: second.upscale,
                denoise: second.denoise,
            })
        } else {
            None
        },
        width: settings.width,
        height: settings.height,
        dynamic_seed,
        lora_seed,
        sampling_seed: match settings.sampling_seed {
            Seed::Fixed { value } => value.for_image(image.position.image_index),
            Seed::Random => SeedValue::random(),
        },
    })
}

/// Expands the user prompt once. The seed is `None` when dynamic prompts are off.
pub fn expand_prompt(
    settings: &BatchSettings,
    wildcards: &dyn WildcardSource,
) -> Result<(String, Option<SeedValue>), QueueError> {
    let template = checks::prepare_prompt(settings, wildcards).map_err(QueueError::invalid)?;
    let seed = settings.dynamic_seed.value();
    let text = template.expand(seed.get());
    Ok((text, settings.dynamic_prompts.then_some(seed)))
}

fn stage_record(
    stage: &StageSettings,
    loras: Vec<AppliedLora>,
    config: &Config,
) -> Result<StageRecord, QueueError> {
    let set = find_model_set(&stage.model_set_id, config).map_err(QueueError::invalid)?;
    Ok(StageRecord {
        model_set_id: set.id.clone(),
        model_set_name: set.name.clone(),
        steps: stage.steps,
        cfg: stage.cfg,
        sampler: stage.sampler.clone(),
        scheduler: stage.scheduler.clone(),
        loras,
    })
}

/// The job for ComfyUI that draws exactly this record. Checks every LoRA (FR-5.11).
pub fn image_job(
    record: &ImageRecord,
    config: &Config,
    folders: &LoraFolders,
) -> Result<ImageJob, QueueError> {
    let first = &record.first_stage;
    let first_set = find_model_set(&first.model_set_id, config).map_err(QueueError::invalid)?;
    let second_stage = match &record.second_stage {
        Some(second) => Some(SecondStageJob {
            stage: stage_job(&second.stage, config, folders)?,
            upscale: second.upscale,
            denoise: second.denoise,
        }),
        None => None,
    };
    Ok(ImageJob {
        prompt: record.prompt.clone(),
        negative_prompt: record.negative_prompt.clone(),
        width: record.width,
        height: record.height,
        seed: record.sampling_seed,
        text_encoder: first_set.text_encoder.clone(),
        vae: first_set.vae.clone(),
        first_stage: stage_job(first, config, folders)?,
        second_stage,
    })
}

fn stage_job(
    stage: &StageRecord,
    config: &Config,
    folders: &LoraFolders,
) -> Result<StageJob, QueueError> {
    let set = find_model_set(&stage.model_set_id, config).map_err(QueueError::invalid)?;
    let loras = CheckedLoras::check(stage.loras.clone(), folders)
        .map_err(|error| QueueError::invalid(error.to_string()))?;
    Ok(StageJob {
        diffusion_model: set.diffusion_model.clone(),
        loras,
        steps: stage.steps,
        cfg: stage.cfg,
        sampler: stage.sampler.clone(),
        scheduler: stage.scheduler.clone(),
    })
}
