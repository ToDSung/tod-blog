//! The steps of the worker on the data. Each does nothing when the batch has lost its turn.

use std::fs;
use std::path::{Path, PathBuf};

use super::data::{Turn, working_status};
use super::plan::{self, ImagePosition, NextWork};
use super::{BatchQueue, QueueError};
use crate::batch::{Batch, BatchStatus, PendingWork, Prompt, PromptOrigin};
use crate::clients::{ImageJob, Progress};
use crate::store::{ImageFile, LocalTime, ReferenceFile, new_id};

pub enum Job {
    Prompt(PromptJob),
    Image(Box<ImageFile>, Box<ImageJob>),
}

pub struct PromptJob {
    pub system_prompt: String,
    /// After the expansion of dynamic prompts.
    pub user_prompt: String,
    pub reference: Option<ReferenceFile>,
    pub origin: PromptOrigin,
    /// See `NextWork::Prompt`.
    pub replaces: Option<String>,
}

impl BatchQueue {
    pub(super) fn has_turn(&self, turn: &Turn) -> bool {
        self.lock().has_turn(turn)
    }

    /// Finishes the batch when nothing is left, and then returns `None`.
    pub(super) fn next_work(&self, turn: &Turn) -> Result<Option<NextWork>, QueueError> {
        let next = {
            let data = self.lock();
            if !data.has_turn(turn) {
                return Ok(None);
            }
            let complete = data.complete_images(&turn.batch_id);
            plan::next_work(data.batches.get(&turn.batch_id)?, &complete)
        };
        if next != NextWork::Nothing {
            return Ok(Some(next));
        }
        self.change(|data| {
            if data.has_turn(turn) {
                let batch = data.batches.get(&turn.batch_id)?.clone();
                data.batches.save(finished(batch))?;
                data.leave_queue(&turn.batch_id);
            }
            Ok(None)
        })
    }

    /// Decides everything that is random, and checks the LoRAs.
    pub(super) fn prepare_job(
        &self,
        turn: &Turn,
        next: NextWork,
    ) -> Result<Option<Job>, QueueError> {
        let Some(batch) = self.show_as_working(turn)? else {
            return Ok(None);
        };
        // Without the lock, because reading the folders can take a while. Nobody can edit the
        // batch now, and a cancellation takes the turn away.
        match next {
            NextWork::Nothing => Ok(None),
            NextWork::Prompt { replaces } => Ok(Some(Job::Prompt(PromptJob {
                replaces,
                ..self.prepare_prompt(&batch)?
            }))),
            NextWork::Image(position) => self.prepare_image(&batch, position).map(Some),
        }
    }

    fn show_as_working(&self, turn: &Turn) -> Result<Option<Batch>, QueueError> {
        self.change(|data| {
            if !data.has_turn(turn) {
                return Ok(None);
            }
            let mut batch = data.batches.get(&turn.batch_id)?.clone();
            if let BatchStatus::Queued { pending } | BatchStatus::Paused { pending, .. } =
                batch.status
            {
                batch.status = working_status(pending);
                data.batches.save(batch.clone())?;
            }
            Ok(Some(batch))
        })
    }

    fn prepare_prompt(&self, batch: &Batch) -> Result<PromptJob, QueueError> {
        let settings = &batch.settings;
        let (user_prompt, dynamic_seed) = plan::expand_prompt(settings, &self.shared.wildcards)?;
        let reference = match &settings.reference {
            Some(reference) => Some(self.shared.references.read(&reference.id)?),
            None => None,
        };
        Ok(PromptJob {
            system_prompt: settings.system_prompt.clone(),
            user_prompt,
            reference,
            origin: PromptOrigin {
                dynamic_seed,
                template: settings.user_prompt.clone(),
            },
            replaces: None,
        })
    }

    fn prepare_image(&self, batch: &Batch, position: ImagePosition) -> Result<Job, QueueError> {
        let shared = &self.shared;
        let existing = shared.lora_folders.scan();
        let existing = existing.map_err(|error| QueueError::invalid(error.to_string()))?;
        let record = plan::plan_image(
            batch,
            position,
            &existing,
            &shared.config,
            &shared.wildcards,
        )?;
        let job = plan::image_job(&record, &shared.config, &shared.lora_folders)?;
        let file = ImageFile {
            batch_id: batch.id.clone(),
            prompt_index: position.prompt_index,
            image_index: position.image_index,
            record,
        };
        Ok(Job::Image(Box::new(file), Box::new(job)))
    }

    pub(super) fn save_prompt(
        &self,
        turn: &Turn,
        text: String,
        origin: PromptOrigin,
        replaces: Option<String>,
    ) -> Result<(), QueueError> {
        self.change(|data| {
            if !data.has_turn(turn) {
                return Ok(());
            }
            let mut batch = data.batches.get(&turn.batch_id)?.clone();
            let is_regenerated = replaces.is_some();
            let id = replaces.unwrap_or_else(new_id);
            match batch.prompts.iter_mut().find(|prompt| prompt.id == id) {
                Some(prompt) => prompt.text = text,
                None => batch.prompts.push(Prompt {
                    id: id.clone(),
                    text,
                }),
            }
            batch.prompt_origins.insert(id, origin);

            let is_finished =
                is_regenerated || plan::next_work(&batch, &Default::default()) == NextWork::Nothing;
            if is_finished {
                batch = finished(batch);
            }
            data.batches.save(batch)?;
            if is_finished {
                data.leave_queue(&turn.batch_id);
            }
            Ok(())
        })
    }

    pub(super) fn save_image(
        &self,
        turn: &Turn,
        file: ImageFile,
        picture: PathBuf,
    ) -> Result<(), QueueError> {
        self.change(|data| {
            if !data.has_turn(turn) {
                delete_late_picture(&picture);
                return Ok(());
            }
            data.images.add(file, &picture)?;
            data.progress = None;
            let complete = data.complete_images(&turn.batch_id);
            let batch = data.batches.get(&turn.batch_id)?;
            if plan::next_work(batch, &complete) == NextWork::Nothing {
                let batch = finished(batch.clone());
                data.batches.save(batch)?;
                data.leave_queue(&turn.batch_id);
            }
            Ok(())
        })
    }

    pub(super) fn set_progress(&self, turn: &Turn, progress: Progress) {
        // `change` cannot fail here.
        let _ = self.change(|data| {
            if data.has_turn(turn) {
                data.progress = Some(progress);
            }
            Ok(())
        });
    }

    /// Keeps the engine. The status is only for the user, so a failed write does not matter.
    pub(super) fn show_as_paused(&self, turn: &Turn) {
        let is_shown = |batch: &Batch| matches!(batch.status, BatchStatus::Paused { .. });
        {
            let data = self.lock();
            let batch = data.batches.get(&turn.batch_id);
            if !data.has_turn(turn) || batch.is_ok_and(is_shown) {
                return;
            }
        }
        let _ = self.change(|data| {
            let mut batch = data.batches.get(&turn.batch_id)?.clone();
            if data.has_turn(turn)
                && let Some(pending) = batch.status.pending_work()
            {
                batch.status = BatchStatus::Paused {
                    since: LocalTime::now().to_string(),
                    pending,
                };
                data.batches.save(batch)?;
            }
            Ok(())
        });
    }
}

fn finished(mut batch: Batch) -> Batch {
    batch.status = match batch.status.pending_work() {
        Some(PendingWork::Prompts { .. }) => BatchStatus::Review,
        _ => BatchStatus::Done,
    };
    batch
}

/// It was finished after the cancellation, so it belongs to no batch.
fn delete_late_picture(picture: &Path) {
    if let Err(error) = fs::remove_file(picture) {
        tracing::warn!("cannot delete {}: {error}", picture.display());
    }
}
