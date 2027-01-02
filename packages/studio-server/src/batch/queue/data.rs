use std::collections::{BTreeSet, HashSet};
use std::io;
use std::path::Path;

use super::QueueError;
use super::groups::{DrawnGroup, uses_menu};
use crate::batch::{
    Batch, BatchStatus, ImagePosition, ImageSettings, ImageState, PendingWork, Stage,
};
use crate::clients::Progress;
use crate::engine::Engine;
use crate::lora::{LoraMenu, MenuStore};
use crate::store::{BatchStore, ImageStore, NewBatchDefaults, PromptTemplateStore};

/// The worker works on one batch at a time, and this is the permission to do so. Only the worker
/// takes a turn, and not before it has left the last one, so an old turn never counts again.
#[derive(Debug, Clone, PartialEq)]
pub struct Turn {
    pub batch_id: String,
    pub engine: Engine,
}

/// Everything that changes together, behind the one lock of `BatchQueue`.
pub struct Data {
    pub batches: BatchStore,
    pub images: ImageStore,
    pub menus: MenuStore,
    pub templates: PromptTemplateStore,
    pub new_batch_defaults: NewBatchDefaults,
    /// The result of the last scan.
    pub loras: BTreeSet<String>,
    /// Ids of the batches that hold or wait for an engine, first in line first.
    pub queue: Vec<String>,
    pub turn: Option<Turn>,
    /// Of the image that is being drawn. Only here, because every save is flushed to the disk.
    pub progress: Option<Progress>,
    /// The user chose to go on with these batches below the warning values.
    pub ignored_warnings: HashSet<String>,
    /// Batches that an unreadable image record could belong to.
    uncertain_batches: HashSet<String>,
}

impl Data {
    /// Interrupts the batches that the last run of the server did not finish.
    pub fn open(data_dir: &Path, loras: BTreeSet<String>) -> io::Result<Self> {
        let mut batches = BatchStore::open(data_dir)?;
        let images = ImageStore::open(data_dir, batches.batches())?;
        batches.interrupt_after_restart();
        let mut uncertain_batches = HashSet::new();
        if !images.unreadable_files().is_empty() {
            let drawing = batches
                .batches()
                .iter()
                .filter(|batch| batch.status.pending_work() == Some(PendingWork::Images));
            uncertain_batches.extend(drawing.map(|batch| batch.id.clone()));
        }
        Ok(Self {
            batches,
            images,
            menus: MenuStore::open(data_dir)?,
            templates: PromptTemplateStore::open(data_dir)?,
            new_batch_defaults: NewBatchDefaults::open(data_dir),
            loras,
            queue: Vec::new(),
            turn: None,
            progress: None,
            ignored_warnings: HashSet::new(),
            uncertain_batches,
        })
    }

    /// Gives the turn to the first batch in line.
    pub fn start_turn(&mut self) -> Option<Turn> {
        if self.turn.is_some() {
            return None;
        }
        let batch = self.batches.get(self.queue.first()?).ok()?;
        let engine = match batch.status.pending_work()? {
            PendingWork::Prompts { .. } => Engine::Basalt,
            PendingWork::Images => Engine::ComfyUi,
        };
        self.turn = Some(Turn {
            batch_id: batch.id.clone(),
            engine,
        });
        self.turn.clone()
    }

    pub fn has_turn(&self, turn: &Turn) -> bool {
        self.turn.as_ref() == Some(turn)
    }

    /// Also takes the turn away, which ends the work of the worker on this batch.
    pub fn leave_queue(&mut self, batch_id: &str) {
        self.queue.retain(|id| id != batch_id);
        if self
            .turn
            .as_ref()
            .is_some_and(|turn| turn.batch_id == batch_id)
        {
            self.turn = None;
            self.progress = None;
        }
    }

    /// Saves the batch after its last piece of work. It keeps its place in the queue when it goes
    /// on with the images, and the worker then takes a new turn for the other engine.
    pub fn finish_work(&mut self, mut batch: Batch) -> Result<(), QueueError> {
        let batch_id = batch.id.clone();
        batch.status = match batch.status.pending_work() {
            Some(pending) if draws_after(&batch, &pending) => {
                batch.start_round(None);
                BatchStatus::Queued {
                    pending: PendingWork::Images,
                }
            }
            Some(PendingWork::Prompts { .. }) => BatchStatus::Review,
            _ => BatchStatus::Done,
        };
        let goes_on = batch.status.pending_work().is_some();
        self.batches.save(batch)?;
        if goes_on {
            self.turn = None;
        } else {
            self.leave_queue(&batch_id);
        }
        Ok(())
    }

    pub fn interrupt(&mut self, batch_id: &str, reason: &str) {
        self.batches.interrupt(batch_id, reason);
        self.leave_queue(batch_id);
    }

    pub fn interrupt_all(&mut self, reason: &str) {
        for batch_id in self.queue.clone() {
            self.interrupt(&batch_id, reason);
        }
    }

    /// The finished images of the current round.
    pub fn complete_images(&self, batch: &Batch) -> HashSet<ImagePosition> {
        let round = batch.round.as_ref().map(|round| round.number);
        let images = self.images.images_of(&batch.id).into_iter();
        images
            .filter(|image| image.state == ImageState::Complete && Some(image.file.round) == round)
            .map(|image| image.file.position)
            .collect()
    }

    /// Of any round.
    pub fn has_complete_image(&self, batch_id: &str) -> bool {
        let mut images = self.images.images_of(batch_id).into_iter();
        images.any(|image| image.state == ImageState::Complete)
    }

    /// The unreadable image record that could belong to this batch.
    pub fn uncertain_image(&self, batch_id: &str) -> Option<&str> {
        if !self.uncertain_batches.contains(batch_id) {
            return None;
        }
        let file = self.images.unreadable_files().first()?;
        Some(&file.path)
    }

    /// An unreadable menu counts too, because the user can still repair it.
    pub fn has_menu(&self, id: &str) -> bool {
        self.menus.menus().any(|menu| menu.id == id)
            || self.menus.unreadable_menus().any(|menu| menu.id == id)
    }

    pub fn remove_deleted_menus(&self, settings: &mut ImageSettings) {
        let first = &mut settings.first_stage.menu_ids;
        first.retain(|id| self.has_menu(id));
        let second = &mut settings.second_stage.stage.menu_ids;
        second.retain(|id| self.has_menu(id));
    }

    /// The menus of the stages in use, as they are now.
    pub fn copy_menus(&self, groups: &[DrawnGroup<'_>]) -> Result<Vec<LoraMenu>, QueueError> {
        for group in groups {
            let mut unreadable = self.menus.unreadable_menus();
            if let Some(menu) = unreadable.find(|menu| uses_menu(group.settings, &menu.id)) {
                return Err(group.name_in(QueueError::conflict(format!(
                    "套用的選單檔 lora-menus/{}.json 無法使用：{}。修好檔案並重新啟動 server 後再送出。",
                    menu.id, menu.reason
                ))));
            }
        }
        let is_used = |menu: &&LoraMenu| {
            let mut groups = groups.iter();
            groups.any(|group| uses_menu(group.settings, &menu.id))
        };
        Ok(self.menus.menus().filter(is_used).cloned().collect())
    }
}

/// Whether the batch draws by itself after this work (FR-11.7).
pub fn draws_after(batch: &Batch, pending: &PendingWork) -> bool {
    match pending {
        PendingWork::Prompts { regenerating_id } => {
            regenerating_id.is_none() && batch.settings.draw_after_prompts
        }
        PendingWork::Images => false,
    }
}

/// What the batch does while it has the turn and is not paused.
pub fn working_status(pending: PendingWork) -> BatchStatus {
    match pending {
        PendingWork::Prompts { regenerating_id } => BatchStatus::Prompting { regenerating_id },
        PendingWork::Images => BatchStatus::Generating {
            sampling_step: 0,
            stage: Stage::First,
        },
    }
}

/// For the error about a status that does not allow an action.
pub fn status_label(batch: &Batch) -> &'static str {
    match batch.status {
        BatchStatus::Draft => "編輯中",
        BatchStatus::Prompting { .. } => "產生提示詞",
        BatchStatus::Review => "待確認",
        BatchStatus::Queued { .. } => "排隊",
        BatchStatus::Generating { .. } => "生圖",
        BatchStatus::Paused { .. } => "暫停",
        BatchStatus::Interrupted { .. } => "中斷",
        BatchStatus::Done => "完成",
        BatchStatus::Cancelled => "取消",
    }
}
