use std::fmt;
use std::io;
use std::path::{Path, PathBuf};

use super::json_folder::{read_versioned, write_versioned};
use crate::batch::ImageSettings;

const FILE_NAME: &str = "new-batch.json";
const FILE_VERSION: u32 = 1;

/// The UI shows this text, so the cause and the full path go only to the log.
#[derive(Debug, PartialEq)]
pub struct DefaultsNotSaved;

impl fmt::Display for DefaultsNotSaved {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "無法儲存新批次的預設值，原因寫在 server 的紀錄。")
    }
}

impl std::error::Error for DefaultsNotSaved {}

/// What the user saved for new batches, in `<data_dir>/new-batch.json`.
pub struct NewBatchDefaults {
    path: PathBuf,
    settings: Option<ImageSettings>,
}

impl NewBatchDefaults {
    /// Leaves an unreadable file alone until the next `save`.
    pub fn open(data_dir: &Path) -> Self {
        let path = data_dir.join(FILE_NAME);
        let settings = match path.symlink_metadata() {
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            _ => read_versioned(&path, FILE_VERSION)
                .inspect_err(|reason| {
                    tracing::warn!("new batches do not use {}: {reason}", path.display());
                })
                .ok(),
        };
        Self { path, settings }
    }

    /// `None` until the user saves some.
    pub fn get(&self) -> Option<&ImageSettings> {
        self.settings.as_ref()
    }

    pub fn save(&mut self, settings: ImageSettings) -> Result<(), DefaultsNotSaved> {
        write_versioned(&self.path, FILE_VERSION, &settings).map_err(|error| {
            tracing::error!("{error}");
            DefaultsNotSaved
        })?;
        self.settings = Some(settings);
        Ok(())
    }
}
