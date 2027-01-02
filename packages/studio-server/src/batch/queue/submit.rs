use serde::{Deserialize, Serialize};

use super::data::{Data, draws_after, working_status};
use super::edit::{EditScope, edit_scope, wrong_status};
use super::groups::{StageMenus, drawn_groups};
use super::{BatchQueue, QueueError, checks};
use crate::batch::{
    Batch, BatchSettings, BatchStatus, ImageRecord, ImageSettings, PendingWork, PromptMode,
};
use crate::engine::EngineState;
use crate::lora::LoraMenu;

/// What the user asks for with a submission.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Work {
    Prompts,
    Images,
}

/// How a batch gets into the queue and out of it.
impl BatchQueue {
    /// Writes the whole list of prompts, or draws a round with the menus as they are now.
    /// `prompt_ids` limits the round to these prompts.
    pub fn submit_batch(
        &self,
        batch_id: &str,
        work: Work,
        prompt_ids: Option<&[String]>,
    ) -> Result<(), QueueError> {
        self.change(|data| {
            let mut batch = data.batches.get(batch_id)?.clone();
            let scope = edit_scope(&batch);
            let is_allowed = match scope {
                EditScope::Everything => true,
                EditScope::Prompts => work == Work::Images,
                EditScope::Nothing => false,
            };
            if !is_allowed {
                return Err(wrong_status(&batch, "送出"));
            }
            if let Some(ids) = prompt_ids {
                check_prompt_ids(&batch, work, ids)?;
            }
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
                    batch.start_round(prompt_ids);
                    PendingWork::Images
                }
            };
            if pending == PendingWork::Images || draws_after(&batch, &pending) {
                batch.applied_menus = Some(data.copy_menus(&drawn_groups(&batch))?);
            }
            self.check_batch(&batch, &pending)?;
            let base = (scope == EditScope::Everything).then(|| batch.settings.image.clone());
            self.enqueue(data, batch, pending)?;
            if let Some(base) = base {
                self.remember_defaults(data, base);
            }
            Ok(())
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
            self.delete_incomplete_images(data, &batch)?;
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
                && (data.uncertain_image(batch_id).is_some() || self.keeps_images(data, &batch)?);
            if has_images {
                batch.status = BatchStatus::Cancelled;
            } else {
                batch.applied_menus = None;
                batch.round = None;
                batch.redrawn_record = None;
                for settings in batch.all_image_settings_mut() {
                    data.remove_deleted_menus(settings);
                }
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
        match pending {
            PendingWork::Prompts { .. } => {
                self.check_settings(settings)?;
                self.check_prompt(settings)?;
                if !draws_after(batch, pending) {
                    return Ok(());
                }
            }
            PendingWork::Images => {
                if let Some(record) = &batch.redrawn_record {
                    self.check_settings(settings)?;
                    return self.check_recorded_loras(record);
                }
                if settings.prompt_mode == PromptMode::Direct {
                    self.check_prompt(settings)?;
                }
            }
        }
        let menus = batch.applied_menus.as_deref().unwrap_or_default();
        for group in drawn_groups(batch) {
            self.check_group(group.settings, menus)
                .map_err(|problem| group.name_in(QueueError::invalid(problem)))?;
        }
        Ok(())
    }

    /// `applied_menus` can also have the menus of other groups.
    fn check_group(
        &self,
        settings: &ImageSettings,
        applied_menus: &[LoraMenu],
    ) -> Result<(), String> {
        checks::check_image_settings(settings, &self.shared.config)?;
        let menus = StageMenus::of(settings, applied_menus);
        let folders = &self.shared.lora_folders;
        checks::check_all_items(&menus, folders)?;
        checks::check_menu_numbers(&menus)?;
        let has_two_stages = settings.second_stage.enabled;
        checks::check_loras(checks::enabled_loras(&menus), has_two_stages, folders)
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

    /// Without a finished image, the records of this round that have no picture are deleted.
    fn keeps_images(&self, data: &mut Data, batch: &Batch) -> Result<bool, QueueError> {
        if !data.has_complete_image(&batch.id) {
            self.delete_incomplete_images(data, batch)?;
        }
        Ok(!data.images.images_of(&batch.id).is_empty())
    }

    /// Always counts as a change, because the records stay deleted when a later step fails.
    fn delete_incomplete_images(&self, data: &mut Data, batch: &Batch) -> Result<(), QueueError> {
        let Some(round) = &batch.round else {
            return Ok(());
        };
        let result = data.images.delete_incomplete(&batch.id, round.number);
        self.shared.changes.send_modify(|count| *count += 1);
        Ok(result?)
    }
}

fn check_prompt_ids(batch: &Batch, work: Work, ids: &[String]) -> Result<(), QueueError> {
    if work == Work::Prompts || batch.settings.prompt_mode == PromptMode::Direct {
        return Err(QueueError::invalid(
            "只有以產生的提示詞生圖時，才能選擇要畫哪幾則。",
        ));
    }
    if ids.is_empty() {
        return Err(QueueError::invalid("沒有選擇要畫的提示詞。"));
    }
    if ids.iter().any(|id| batch.prompt(id).is_none()) {
        return Err(QueueError::invalid("選擇的提示詞不在這個批次裡。"));
    }
    Ok(())
}
