use std::collections::HashSet;
use std::{fs, io};

use serde::{Deserialize, Serialize};

use super::data::Data;
use super::{BatchQueue, QueueError};
use crate::batch::{
    Batch, BatchSettings, BatchStatus, ImageRecord, PendingWork, PromptMode, Seed, StageRecord,
    StageSettings,
};
use crate::store::{ImageError, NewBatch};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Restored {
    pub batch_id: String,
    /// The menus of the original batch that no longer exist.
    pub deleted_menu_names: Vec<String>,
}

/// What the user does with a finished image.
impl BatchQueue {
    /// The content of the PNG file.
    pub fn read_picture(&self, image_id: &str) -> Result<Vec<u8>, QueueError> {
        let path = self.lock().images.picture_path(image_id)?;
        let picture = fs::read(&path).map_err(|error| {
            tracing::error!("cannot read {}: {error}", path.display());
            match error.kind() {
                io::ErrorKind::NotFound => ImageError::PictureMissing,
                _ => ImageError::PictureUnreadable,
            }
        })?;
        Ok(picture)
    }

    /// Draws the image again with exactly its record. Returns the id of the new batch.
    pub fn redraw_image(&self, image_id: &str) -> Result<String, QueueError> {
        self.change(|data| {
            let image = data.images.get(image_id)?;
            let record = image.file.record.clone();
            let original = data.batches.get(&image.file.batch_id)?;
            let mut settings = settings_of(&record, original);
            settings.image.images_per_prompt = 1;
            let applied_menus = original.applied_menus.clone();
            self.check_settings(&settings)?;
            self.check_recorded_loras(&record)?;
            self.require_usable_engine()?;
            let batch_id = data.batches.create(NewBatch {
                status: BatchStatus::Queued {
                    pending: PendingWork::Images,
                },
                applied_menus,
                redrawn_record: Some(record),
                ..NewBatch::draft(settings)
            })?;
            data.queue.push(batch_id.clone());
            Ok(batch_id)
        })
    }

    /// Makes a draft with the settings of the image (FR-9.8). They are checked when it is submitted.
    pub fn restore_settings(&self, image_id: &str) -> Result<Restored, QueueError> {
        self.change(|data| {
            let image = data.images.get(image_id)?;
            let original = data.batches.get(&image.file.batch_id)?;
            let mut settings = settings_of(&image.file.record, original);
            data.remove_deleted_menus(&mut settings.image);
            let deleted_menu_names = deleted_menu_names(data, original);
            Ok(Restored {
                batch_id: data.batches.create(NewBatch::draft(settings))?,
                deleted_menu_names,
            })
        })
    }

    /// Copies what the user edits in a batch of any status, without its images (FR-9.11).
    pub fn duplicate_batch(&self, batch_id: &str) -> Result<Restored, QueueError> {
        self.change(|data| {
            let original = data.batches.get(batch_id)?;
            let mut settings = original.settings.clone();
            data.remove_deleted_menus(&mut settings.image);
            let deleted_menu_names = deleted_menu_names(data, original);

            let keeps_prompts =
                settings.prompt_mode == PromptMode::Generate && !original.prompts.is_empty();
            let mut copy = NewBatch {
                name: Some(format!("{} 複本", original.name)),
                ..NewBatch::draft(settings)
            };
            if keeps_prompts {
                copy.status = BatchStatus::Review;
                copy.prompts = original.prompts.clone();
                copy.prompt_origins = original.prompt_origins.clone();
            }
            Ok(Restored {
                batch_id: data.batches.create(copy)?,
                deleted_menu_names,
            })
        })
    }
}

fn deleted_menu_names(data: &Data, original: &Batch) -> Vec<String> {
    // Both stages can have the same menu.
    let mut reported = HashSet::new();
    let mut names = Vec::new();
    if let Some(menus) = &original.applied_menus {
        for menu in menus.first.iter().chain(&menus.second) {
            if !data.has_menu(&menu.id) && reported.insert(&menu.id) {
                names.push(menu.name.clone());
            }
        }
    }
    names
}

/// The rest, such as the menus and the number of images, comes from the original batch.
fn settings_of(record: &ImageRecord, original: &Batch) -> BatchSettings {
    let mut settings = original.settings.clone();
    settings.prompt_mode = PromptMode::Direct;
    settings.user_prompt = record.prompt.clone();
    settings.dynamic_prompts = false;
    settings.image.negative_prompt = record.negative_prompt.clone();
    settings.image.width = record.width;
    settings.image.height = record.height;
    settings.image.lora_seed = Seed::Fixed {
        value: record.lora_seed,
    };
    settings.image.sampling_seed = Seed::Fixed {
        value: record.sampling_seed,
    };
    take_over(&mut settings.image.first_stage, &record.first_stage);
    let second_stage = &mut settings.image.second_stage;
    second_stage.enabled = record.second_stage.is_some();
    if let Some(second) = &record.second_stage {
        take_over(&mut second_stage.stage, &second.stage);
        second_stage.upscale = second.upscale;
        second_stage.denoise = second.denoise;
    }
    settings
}

fn take_over(stage: &mut StageSettings, record: &StageRecord) {
    stage.model_set_id = record.model_set_id.clone();
    stage.steps = record.steps;
    stage.cfg = record.cfg;
    stage.sampler = record.sampler.clone();
    stage.scheduler = record.scheduler.clone();
}
