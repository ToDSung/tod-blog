use std::collections::BTreeSet;
use std::{fs, io};

use serde::{Deserialize, Serialize};

use super::data::Data;
use super::edit::with_random_seeds;
use super::groups::uses_menu;
use super::{BatchQueue, QueueError};
use crate::batch::{
    Batch, BatchSettings, BatchStatus, ImageSettings, PendingWork, PromptMode, Round, RoundGroup,
    Seed, StageRecord, StageSettings,
};
use crate::lora::LoraMenu;
use crate::store::{ImageError, ImageFile, NewBatch};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Restored {
    pub batch_id: String,
    /// The menus that the copied settings named and that no longer exist.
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
            let image = &data.images.get(image_id)?.file;
            let record = image.record.clone();
            let mut settings = settings_of(image, data.batches.get(&image.batch_id)?);
            settings.image.images_per_prompt = 1;
            let round = Round {
                number: 1,
                groups: vec![RoundGroup {
                    prompt_id: None,
                    image_count: 1,
                }],
            };
            let applied_menus = image.applied_menus.clone();
            self.check_settings(&settings)?;
            self.check_recorded_loras(&record)?;
            self.require_usable_engine()?;
            let batch_id = data.batches.create(NewBatch {
                status: BatchStatus::Queued {
                    pending: PendingWork::Images,
                },
                applied_menus: Some(applied_menus),
                round: Some(round),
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
            let image = &data.images.get(image_id)?.file;
            let mut settings = settings_of(image, data.batches.get(&image.batch_id)?);
            let deleted_menu_names =
                deleted_menu_names(data, &[&settings.image], &image.applied_menus);
            data.remove_deleted_menus(&mut settings.image);
            settings.image = with_random_seeds(settings.image);
            Ok(Restored {
                batch_id: data.batches.create(NewBatch::draft(settings))?,
                deleted_menu_names,
            })
        })
    }

    /// Copies what the user edits in a batch of any status, without its images (FR-9.11).
    pub fn duplicate_batch(&self, batch_id: &str) -> Result<Restored, QueueError> {
        self.change(|data| {
            let mut original = data.batches.get(batch_id)?.clone();
            if original.settings.prompt_mode == PromptMode::Direct {
                original.prompts.clear();
                original.prompt_origins.clear();
            }
            // The last round can lack the menus of a prompt that only an earlier one drew.
            let images = data.images.images_of(batch_id).into_iter().rev();
            let images = images.flat_map(|image| &image.file.applied_menus);
            let menus = original.applied_menus.iter().flatten().chain(images);
            let settings: Vec<&ImageSettings> = original.all_image_settings().collect();
            let deleted_menu_names = deleted_menu_names(data, &settings, menus);
            for settings in original.all_image_settings_mut() {
                data.remove_deleted_menus(settings);
            }
            let copy = NewBatch {
                name: Some(format!("{} 複本", original.name)),
                status: if original.prompts.is_empty() {
                    BatchStatus::Draft
                } else {
                    BatchStatus::Review
                },
                prompts: original.prompts,
                prompt_origins: original.prompt_origins,
                ..NewBatch::draft(original.settings)
            };
            Ok(Restored {
                batch_id: data.batches.create(copy)?,
                deleted_menu_names,
            })
        })
    }
}

/// `menus` are copies that still have the names. The first one of each menu counts.
fn deleted_menu_names<'a>(
    data: &Data,
    settings: &[&ImageSettings],
    menus: impl IntoIterator<Item = &'a LoraMenu>,
) -> Vec<String> {
    let mut reported = BTreeSet::new();
    let menus = menus.into_iter().filter(|menu| {
        let is_used = settings
            .iter()
            .any(|settings| uses_menu(settings, &menu.id));
        is_used && !data.has_menu(&menu.id) && reported.insert(&menu.id)
    });
    menus.map(|menu| menu.name.clone()).collect()
}

/// What the record does not have comes from the settings that the image was drawn with, and the
/// prompts and the reference image from the original batch.
fn settings_of(image: &ImageFile, original: &Batch) -> BatchSettings {
    let record = &image.record;
    let mut settings = original.settings.clone();
    settings.image = image.settings.clone();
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
