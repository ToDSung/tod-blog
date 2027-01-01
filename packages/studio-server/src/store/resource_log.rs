use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::{Date, LocalTime, with_path};

const KEPT_DAYS: i64 = 30;
const FILE_PREFIX: &str = "resources-";
const FILE_SUFFIX: &str = ".jsonl";

/// JSON Lines files in `<data_dir>/logs/`, one for each local day.
#[derive(Clone)]
pub struct ResourceLog {
    logs_dir: PathBuf,
    last_cleanup: Option<Date>,
}

impl ResourceLog {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            logs_dir: data_dir.join("logs"),
            last_cleanup: None,
        }
    }

    /// The record is on the disk when this returns. The first write of a day deletes old files.
    pub fn write(&mut self, time: LocalTime, record: &impl Serialize) -> io::Result<()> {
        fs::create_dir_all(&self.logs_dir)
            .map_err(|error| with_path("cannot create", &self.logs_dir, error))?;

        let mut line = serde_json::to_vec(record)?;
        line.push(b'\n');
        let path = self.logs_dir.join(file_name(time.date));
        let result = append(&path, &line);

        // Also after a failed write, because deleting files can free a full disk.
        if self.last_cleanup != Some(time.date) {
            self.last_cleanup = Some(time.date);
            if let Err(error) = delete_old_files(&self.logs_dir, time.date) {
                tracing::error!("cannot delete old resource logs: {error}");
            }
        }
        result.map_err(|error| with_path("cannot write", &path, error))
    }
}

fn append(path: &Path, line: &[u8]) -> io::Result<()> {
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(line)?;
    file.sync_all()
}

fn delete_old_files(logs_dir: &Path, today: Date) -> io::Result<()> {
    for entry in fs::read_dir(logs_dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(date) = name.to_str().and_then(date_in_file_name) else {
            continue;
        };
        if today.days_since(date) > KEPT_DAYS
            && let Err(error) = fs::remove_file(entry.path())
        {
            let error = with_path("cannot delete", &entry.path(), error);
            tracing::error!("{error}");
        }
    }
    Ok(())
}

fn file_name(date: Date) -> String {
    format!("{FILE_PREFIX}{date}{FILE_SUFFIX}")
}

/// Returns `None` for every name that `file_name` cannot produce.
fn date_in_file_name(name: &str) -> Option<Date> {
    let text = name.strip_prefix(FILE_PREFIX)?.strip_suffix(FILE_SUFFIX)?;
    let mut parts = text.split('-');
    let date = Date {
        year: parts.next()?.parse().ok()?,
        month: parts.next()?.parse().ok()?,
        day: parts.next()?.parse().ok()?,
    };
    (date.is_valid() && file_name(date) == name).then_some(date)
}
