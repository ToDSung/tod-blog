use std::mem;

use super::data::{Data, status_label};
use super::{BatchQueue, QueueError, checks};
use crate::batch::{
    Batch, BatchContent, BatchSettings, BatchStatus, ImageSettings, PromptMode,
    SecondStageSettings, Seed, StageSettings, Upscale,
};
use crate::config::{Config, ModelSet};
use crate::store::NewBatch;

/// What the user does with a batch that is not in the queue.
impl BatchQueue {
    /// Returns the id of the new batch.
    pub fn create_batch(&self) -> Result<String, QueueError> {
        self.change(|data| {
            let settings = self
                .new_batch_settings(data)
                .ok_or_else(|| QueueError::conflict("設定檔沒有模型組合，所以不能新增批次。"))?;
            Ok(data.batches.create(NewBatch::draft(settings))?)
        })
    }

    /// `None` without a model set.
    fn new_batch_settings(&self, data: &Data) -> Option<BatchSettings> {
        let mut settings = default_settings(&self.shared.config)?;
        if let Some(remembered) = data.new_batch_defaults.get() {
            settings.image = with_random_seeds(self.usable_defaults(remembered, settings.image));
            data.remove_deleted_menus(&mut settings.image);
        }
        Some(settings)
    }

    /// Takes the base of a batch that was submitted (FR-9.12).
    pub(super) fn remember_defaults(&self, data: &mut Data, base: ImageSettings) {
        // A submission can succeed with an unusable base, when every drawn group has its own.
        if checks::check_image_settings(&base, &self.shared.config).is_err() {
            return;
        }
        let base = with_random_seeds(base);
        let next = self.new_batch_settings(data);
        if next.is_none_or(|next| next.image != base) {
            data.new_batch_defaults.save(base);
        }
    }

    /// Replaces a first stage whose model set is gone. The UI repairs the second one (FR-10.7).
    fn usable_defaults(&self, saved: &ImageSettings, from_config: ImageSettings) -> ImageSettings {
        let mut settings = saved.clone();
        let first_stage = &mut settings.first_stage;
        if checks::find_model_set(&first_stage.model_set_id, &self.shared.config).is_err() {
            *first_stage = StageSettings {
                menu_ids: mem::take(&mut first_stage.menu_ids),
                ..from_config.first_stage
            };
            settings.width = from_config.width;
            settings.height = from_config.height;
        }
        settings
    }

    /// Possible in every status.
    pub fn rename_batch(&self, batch_id: &str, name: &str) -> Result<(), QueueError> {
        let name = name.trim();
        if name.is_empty() {
            return Err(QueueError::invalid("名稱不能是空白。"));
        }
        self.change(|data| {
            let mut batch = data.batches.get(batch_id)?.clone();
            batch.name = name.to_string();
            Ok(data.batches.save(batch)?)
        })
    }

    pub fn save_batch(&self, batch_id: &str, content: BatchContent) -> Result<(), QueueError> {
        self.change(|data| {
            let mut batch = data.batches.get(batch_id)?.clone();
            match edit_scope(&batch) {
                EditScope::Everything => {
                    checks::check_numbers(&content.settings).map_err(QueueError::invalid)?;
                    checks::check_prompt_numbers(&content.prompts)?;
                    batch.set_content(content);
                    data.remove_deleted_menus(&mut batch.settings.image);
                }
                EditScope::Prompts => {
                    if content.settings != batch.settings {
                        return Err(wrong_status(&batch, "修改基座"));
                    }
                    checks::check_prompt_numbers(&content.prompts)?;
                    batch.prompts = content.prompts;
                }
                EditScope::Nothing => return Err(wrong_status(&batch, "修改設定")),
            }
            for prompt in &mut batch.prompts {
                if let Some(settings) = &mut prompt.settings {
                    data.remove_deleted_menus(settings);
                }
            }
            Ok(data.batches.save(batch)?)
        })
    }
}

/// What the user can change in a batch (FR-9.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EditScope {
    Everything,
    /// The prompts and their own settings, to draw another round.
    Prompts,
    Nothing,
}

pub fn edit_scope(batch: &Batch) -> EditScope {
    match (&batch.status, batch.settings.prompt_mode) {
        (BatchStatus::Draft | BatchStatus::Review, _) => EditScope::Everything,
        (BatchStatus::Done | BatchStatus::Cancelled, PromptMode::Generate) => EditScope::Prompts,
        (BatchStatus::Done | BatchStatus::Cancelled, PromptMode::Direct)
        | (
            BatchStatus::Prompting { .. }
            | BatchStatus::Queued { .. }
            | BatchStatus::Generating { .. }
            | BatchStatus::Paused { .. }
            | BatchStatus::Interrupted { .. },
            _,
        ) => EditScope::Nothing,
    }
}

pub fn wrong_status(batch: &Batch, action: &str) -> QueueError {
    let status = status_label(batch);
    QueueError::conflict(format!("批次的狀態是「{status}」，不能{action}。"))
}

/// `None` without a model set.
fn default_settings(config: &Config) -> Option<BatchSettings> {
    let first = config.model_sets.first()?;
    let other = config
        .model_sets
        .iter()
        .find(|set| set.id != first.id && first.can_combine_with(set));
    Some(BatchSettings {
        prompt_mode: PromptMode::Generate,
        // basalt then gets the built-in one.
        system_prompt: String::new(),
        user_prompt: String::new(),
        reference: None,
        prompt_count: 4,
        dynamic_prompts: false,
        dynamic_seed: Seed::Random,
        draw_after_prompts: false,
        image: ImageSettings {
            first_stage: default_stage(first),
            second_stage: SecondStageSettings {
                enabled: other.is_some(),
                stage: default_stage(other.unwrap_or(first)),
                upscale: Upscale::Double,
                denoise: 0.5,
            },
            lora_seed: Seed::Random,
            negative_prompt: String::new(),
            width: first.defaults.width,
            height: first.defaults.height,
            sampling_seed: Seed::Random,
            images_per_prompt: 3,
        },
    })
}

/// A fixed seed, as a loaded batch has one, would draw about the same images in every new batch.
fn with_random_seeds(settings: ImageSettings) -> ImageSettings {
    ImageSettings {
        lora_seed: Seed::Random,
        sampling_seed: Seed::Random,
        ..settings
    }
}

fn default_stage(set: &ModelSet) -> StageSettings {
    StageSettings {
        model_set_id: set.id.clone(),
        menu_ids: Vec::new(),
        steps: set.defaults.steps,
        cfg: set.defaults.cfg,
        sampler: set.defaults.sampler.clone(),
        scheduler: set.defaults.scheduler.clone(),
    }
}
