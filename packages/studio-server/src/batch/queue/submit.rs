use serde::{Deserialize, Serialize};

use super::data::{Data, working_status};
use super::edit::{require_editable, wrong_status};
use super::{BatchQueue, QueueError, checks};
use crate::batch::{Batch, BatchSettings, BatchStatus, ImageRecord, PendingWork, PromptMode};
use crate::engine::EngineState;

/// What the user asks for with a submission.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Work {
    Prompts,
    Images,
}

/// How a batch gets into the queue and out of it.
impl BatchQueue {
    /// Writes the whole list of prompts, or draws the images with the menus as they are now.
    pub fn submit_batch(&self, batch_id: &str, work: Work) -> Result<(), QueueError> {
        self.change(|data| {
            let mut batch = data.batches.get(batch_id)?.clone();
            require_editable(&batch, "送出")?;
            let mode = batch.settings.prompt_mode;
            if work == Work::Prompts && mode == PromptMode::Direct {
                return Err(QueueError::invalid("「直接使用」模式不產生提示詞。"));
            }
            let keeps_prompts = work == Work::Images && mode == PromptMode::Generate;
            if keeps_prompts && batch.prompts.is_empty() {
                return Err(QueueError::invalid(
                    "還沒有提示詞，先產生提示詞再開始生圖。",
                ));
            }
            if !keeps_prompts {
                batch.prompts.clear();
                batch.prompt_origins.clear();
            }
            let pending = match work {
                Work::Prompts => PendingWork::Prompts {
                    regenerating_id: None,
                },
                Work::Images => {
                    batch.applied_menus = Some(data.copy_menus(&batch.settings.image)?);
                    PendingWork::Images
                }
            };
            self.check_batch(&batch, &pending)?;
            self.enqueue(data, batch, pending)
        })
    }

    /// Writes one prompt again. The list stays as it is until the new text is there.
    pub fn regenerate_prompt(&self, batch_id: &str, prompt_id: &str) -> Result<(), QueueError> {
        self.change(|data| {
            let batch = data.batches.get(batch_id)?.clone();
            if batch.status != BatchStatus::Review {
                return Err(wrong_status(&batch, "重新產生提示詞"));
            }
            if !batch.prompts.iter().any(|prompt| prompt.id == prompt_id) {
                return Err(QueueError::not_found("找不到這則提示詞。"));
            }
            self.check_prompt(&batch.settings)?;
            let pending = PendingWork::Prompts {
                regenerating_id: Some(prompt_id.to_string()),
            };
            self.enqueue(data, batch, pending)
        })
    }

    /// Continues an interrupted batch. The finished prompts and images stay.
    pub fn resume_batch(&self, batch_id: &str) -> Result<(), QueueError> {
        self.change(|data| {
            let batch = data.batches.get(batch_id)?.clone();
            let BatchStatus::Interrupted { pending, .. } = batch.status.clone() else {
                return Err(wrong_status(&batch, "繼續"));
            };
            if let Some(path) = data.uncertain_image(batch_id) {
                return Err(QueueError::conflict(format!(
                    "無法讀取 {path}，它可能是這個批次的圖片。修好檔案並重新啟動 server 後再繼續。"
                )));
            }
            self.check_batch(&batch, &pending)?;
            self.require_usable_engine()?;
            self.delete_incomplete_images(data, batch_id)?;
            self.enqueue(data, batch, pending)
        })
    }

    /// Goes on below the warning values, for this batch only. The critical values still count.
    pub fn continue_paused_batch(&self, batch_id: &str) -> Result<(), QueueError> {
        self.change(|data| {
            let mut batch = data.batches.get(batch_id)?.clone();
            let BatchStatus::Paused { pending, .. } = batch.status else {
                return Err(wrong_status(&batch, "繼續"));
            };
            batch.status = working_status(pending);
            data.batches.save(batch)?;
            data.ignored_warnings.insert(batch_id.to_string());
            Ok(())
        })
    }

    /// Ends the work on a batch. What is left decides the next status (FR-7.5).
    pub fn cancel_batch(&self, batch_id: &str) -> Result<(), QueueError> {
        self.change(|data| {
            let mut batch = data.batches.get(batch_id)?.clone();
            let Some(pending) = batch.status.pending_work() else {
                return Err(wrong_status(&batch, "取消"));
            };
            let has_images = pending == PendingWork::Images
                && (data.uncertain_image(batch_id).is_some()
                    || self.keeps_images(data, batch_id)?);
            if has_images {
                batch.status = BatchStatus::Cancelled;
            } else {
                batch.applied_menus = None;
                batch.redrawn_record = None;
                data.remove_deleted_menus(&mut batch.settings.image);
                batch.status = if batch.prompts.is_empty() {
                    BatchStatus::Draft
                } else {
                    BatchStatus::Review
                };
            }
            data.batches.save(batch)?;
            data.leave_queue(batch_id);
            data.ignored_warnings.remove(batch_id);
            Ok(())
        })
    }

    /// Submit and resume share this. A redraw checks the same with its record.
    fn check_batch(&self, batch: &Batch, pending: &PendingWork) -> Result<(), QueueError> {
        let settings = &batch.settings;
        self.check_settings(settings)?;
        match pending {
            PendingWork::Prompts { .. } => self.check_prompt(settings),
            PendingWork::Images => {
                if let Some(record) = &batch.redrawn_record {
                    return self.check_recorded_loras(record);
                }
                if settings.prompt_mode == PromptMode::Direct {
                    self.check_prompt(settings)?;
                }
                let Some(menus) = &batch.applied_menus else {
                    return Ok(());
                };
                let folders = &self.shared.lora_folders;
                checks::check_all_items(menus, folders).map_err(QueueError::invalid)?;
                checks::check_menu_numbers(menus).map_err(QueueError::invalid)?;
                let loras = checks::enabled_loras(menus);
                let has_two_stages = settings.image.second_stage.enabled;
                checks::check_loras(loras, has_two_stages, folders).map_err(QueueError::invalid)
            }
        }
    }

    pub(super) fn check_settings(&self, settings: &BatchSettings) -> Result<(), QueueError> {
        checks::check_settings(settings, &self.shared.config).map_err(QueueError::invalid)
    }

    pub(super) fn check_recorded_loras(&self, record: &ImageRecord) -> Result<(), QueueError> {
        let loras = checks::recorded_loras(record);
        let has_two_stages = record.second_stage.is_some();
        checks::check_loras(loras, has_two_stages, &self.shared.lora_folders)
            .map_err(QueueError::invalid)
    }

    fn check_prompt(&self, settings: &BatchSettings) -> Result<(), QueueError> {
        checks::prepare_prompt(settings, &self.shared.wildcards)
            .map(|_| ())
            .map_err(QueueError::invalid)
    }

    /// A failed engine starts again only after a retry or a stop, so the batch would wait forever.
    pub(super) fn require_usable_engine(&self) -> Result<(), QueueError> {
        match self.shared.engine.state() {
            EngineState::Failed { .. } => Err(QueueError::conflict(
                "引擎失敗，按下「重試」或「停止」後再送出。",
            )),
            _ => Ok(()),
        }
    }

    fn enqueue(
        &self,
        data: &mut Data,
        mut batch: Batch,
        pending: PendingWork,
    ) -> Result<(), QueueError> {
        self.require_usable_engine()?;
        let batch_id = batch.id.clone();
        batch.status = BatchStatus::Queued { pending };
        data.batches.save(batch)?;
        data.queue.push(batch_id);
        Ok(())
    }

    /// Without a finished image, the records that have no picture are deleted.
    fn keeps_images(&self, data: &mut Data, batch_id: &str) -> Result<bool, QueueError> {
        if data.complete_images(batch_id).is_empty() {
            self.delete_incomplete_images(data, batch_id)?;
        }
        Ok(!data.complete_images(batch_id).is_empty())
    }

    /// Always counts as a change, because the records stay deleted when a later step fails.
    fn delete_incomplete_images(&self, data: &mut Data, batch_id: &str) -> Result<(), QueueError> {
        let result = data.images.delete_incomplete(batch_id);
        self.shared.changes.send_modify(|count| *count += 1);
        Ok(result?)
    }
}
