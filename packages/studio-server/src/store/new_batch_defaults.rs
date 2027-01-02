use std::io;
use std::path::{Path, PathBuf};

use super::json_folder::{read_versioned, write_versioned};
use crate::batch::ImageSettings;

const FILE_NAME: &str = "new-batch.json";
const FILE_VERSION: u32 = 1;

/// The image settings that new batches start with, in `<data_dir>/new-batch.json`.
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

    /// `None` until the first `save`.
    pub fn get(&self) -> Option<&ImageSettings> {
        self.settings.as_ref()
    }

    /// A failed write only goes to the log, and the old settings stay.
    pub fn save(&mut self, settings: ImageSettings) {
        match write_versioned(&self.path, FILE_VERSION, &settings) {
            Ok(()) => self.settings = Some(settings),
            Err(error) => tracing::error!("{error}"),
        }
    }
}
