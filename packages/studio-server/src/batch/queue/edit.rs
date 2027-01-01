use super::data::status_label;
use super::{BatchQueue, QueueError, checks};
use crate::batch::{
    Batch, BatchContent, BatchSettings, BatchStatus, PromptMode, SecondStageSettings, Seed,
    StageSettings, Upscale,
};
use crate::config::{Config, ModelSet};
use crate::store::NewBatch;

/// What the user does with a batch that is not in the queue.
impl BatchQueue {
    /// Returns the id of the new batch.
    pub fn create_batch(&self) -> Result<String, QueueError> {
        let settings = default_settings(&self.shared.config)
            .ok_or_else(|| QueueError::conflict("設定檔沒有模型組合，所以不能新增批次。"))?;
        self.change(|data| Ok(data.batches.create(NewBatch::draft(settings))?))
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
            require_editable(&batch, "修改設定")?;
            checks::check_numbers(&content.settings).map_err(QueueError::invalid)?;
            batch.set_content(content);
            data.remove_deleted_menus(&mut batch.settings);
            Ok(data.batches.save(batch)?)
        })
    }

    pub fn delete_batch(&self, batch_id: &str) -> Result<(), QueueError> {
        self.change(|data| {
            require_editable(data.batches.get(batch_id)?, "刪除")?;
            Ok(data.batches.delete(batch_id)?)
        })
    }
}

pub fn require_editable(batch: &Batch, action: &str) -> Result<(), QueueError> {
    match batch.status {
        BatchStatus::Draft | BatchStatus::Review => Ok(()),
        _ => Err(wrong_status(batch, action)),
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
    })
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
