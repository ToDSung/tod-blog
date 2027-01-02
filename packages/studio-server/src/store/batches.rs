use std::collections::BTreeMap;
use std::fmt;
use std::io;
use std::path::Path;

use super::LocalTime;
use super::json_folder::{JsonFolder, UnreadableFile, new_id};
use super::upgrade;
use crate::batch::{
    Batch, BatchSettings, BatchStatus, ImageRecord, PendingWork, Prompt, PromptOrigin, Round,
};
use crate::lora::LoraMenu;

const FILE_VERSION: u32 = 2;

/// The UI shows these texts, so the cause and the full path of a failure go only to the log.
#[derive(Debug, PartialEq)]
pub enum BatchError {
    NotFound,
    NotSaved { name: String },
    NotDeleted { name: String },
}

impl fmt::Display for BatchError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            BatchError::NotFound => write!(f, "找不到這個批次。"),
            BatchError::NotSaved { name } => {
                write!(f, "無法儲存批次「{name}」，原因寫在 server 的紀錄。")
            }
            BatchError::NotDeleted { name } => {
                write!(f, "無法刪除批次「{name}」，原因寫在 server 的紀錄。")
            }
        }
    }
}

impl std::error::Error for BatchError {}

/// The store adds the id and the time.
pub struct NewBatch {
    /// `None` takes the default name, which is the time.
    pub name: Option<String>,
    pub settings: BatchSettings,
    pub status: BatchStatus,
    pub prompts: Vec<Prompt>,
    pub prompt_origins: BTreeMap<String, PromptOrigin>,
    pub applied_menus: Option<Vec<LoraMenu>>,
    pub round: Option<Round>,
    pub redrawn_record: Option<ImageRecord>,
}

impl NewBatch {
    pub fn draft(settings: BatchSettings) -> Self {
        Self {
            name: None,
            settings,
            status: BatchStatus::Draft,
            prompts: Vec::new(),
            prompt_origins: BTreeMap::new(),
            applied_menus: None,
            round: None,
            redrawn_record: None,
        }
    }
}

/// The batches in `<data_dir>/batches/`, one file each.
pub struct BatchStore {
    folder: JsonFolder,
    batches: Vec<Batch>,
    unreadable: Vec<UnreadableFile>,
}

impl BatchStore {
    /// Fails only when the folder itself is unusable.
    pub fn open(data_dir: &Path) -> io::Result<Self> {
        let (folder, loaded) =
            JsonFolder::open_with(data_dir, "batches", FILE_VERSION, upgrade::read_batch)?;
        let mut batches: Vec<Batch> = loaded
            .items
            .into_iter()
            .map(|(id, batch)| Batch { id, ..batch })
            .collect();
        batches.sort_by(|a, b| (&b.created_at, &b.id).cmp(&(&a.created_at, &a.id)));
        Ok(Self {
            folder,
            batches,
            unreadable: loaded.unreadable,
        })
    }

    /// Newest first.
    pub fn batches(&self) -> &[Batch] {
        &self.batches
    }

    pub fn unreadable_files(&self) -> &[UnreadableFile] {
        &self.unreadable
    }

    pub fn get(&self, id: &str) -> Result<&Batch, BatchError> {
        self.position(id).map(|position| &self.batches[position])
    }

    /// Returns the id of the new batch.
    pub fn create(&mut self, new: NewBatch) -> Result<String, BatchError> {
        // The milliseconds keep the order of batches that are created in the same second.
        let (now, millisecond) = LocalTime::now_with_millisecond();
        let batch = Batch {
            id: new_id(),
            name: new.name.unwrap_or_else(|| {
                format!(
                    "{}/{} {:02}:{:02}",
                    now.date.month, now.date.day, now.hour, now.minute
                )
            }),
            created_at: now.to_string_with(millisecond),
            status: new.status,
            settings: new.settings,
            prompts: new.prompts,
            prompt_origins: new.prompt_origins,
            applied_menus: new.applied_menus,
            round: new.round,
            redrawn_record: new.redrawn_record,
        };
        let id = batch.id.clone();
        self.write(&batch)?;
        self.batches.insert(0, batch);
        Ok(id)
    }

    /// Replaces the batch that has the same id. Does not check whether its status allows a change.
    pub fn save(&mut self, batch: Batch) -> Result<(), BatchError> {
        let position = self.position(&batch.id)?;
        self.write(&batch)?;
        self.batches[position] = batch;
        Ok(())
    }

    /// Leaves the images and the reference image alone.
    pub fn delete(&mut self, id: &str) -> Result<(), BatchError> {
        let position = self.position(id)?;
        self.folder.delete(id).map_err(|error| {
            tracing::error!("{error}");
            BatchError::NotDeleted {
                name: self.batches[position].name.clone(),
            }
        })?;
        self.batches.remove(position);
        Ok(())
    }

    /// Call this once at the start, when no engine works on a batch any more.
    pub fn interrupt_after_restart(&mut self) {
        for position in 0..self.batches.len() {
            self.interrupt_at(position, "server 重新啟動");
        }
    }

    /// Only a batch with pending work changes, and it does so even when the write fails, because
    /// it must not continue by itself. The next start then interrupts it again.
    pub fn interrupt(&mut self, id: &str, reason: &str) {
        if let Ok(position) = self.position(id) {
            self.interrupt_at(position, reason);
        }
    }

    /// Shows that the batch has lost a part of its images. Also when the write fails, because the
    /// user deletes batches to get space on a full disk.
    pub fn mark_partly_deleted(&mut self, id: &str, reason: &str) -> Result<(), BatchError> {
        let position = self.position(id)?;
        self.batches[position].status = BatchStatus::Interrupted {
            reason: reason.to_string(),
            pending: PendingWork::Images,
        };
        // `write` logs the failure.
        let _ = self.write(&self.batches[position]);
        Ok(())
    }

    fn interrupt_at(&mut self, position: usize, reason: &str) {
        let batch = &mut self.batches[position];
        if matches!(batch.status, BatchStatus::Interrupted { .. }) {
            return;
        }
        let Some(pending) = batch.status.pending_work() else {
            return;
        };
        batch.status = BatchStatus::Interrupted {
            reason: reason.to_string(),
            pending,
        };
        // `write` logs the failure.
        let _ = self.write(&self.batches[position]);
    }

    fn position(&self, id: &str) -> Result<usize, BatchError> {
        self.batches
            .iter()
            .position(|batch| batch.id == id)
            .ok_or(BatchError::NotFound)
    }

    fn write(&self, batch: &Batch) -> Result<(), BatchError> {
        self.folder.write(&batch.id, batch).map_err(|error| {
            tracing::error!("{error}");
            BatchError::NotSaved {
                name: batch.name.clone(),
            }
        })
    }
}
