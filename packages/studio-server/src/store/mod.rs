pub mod atomic_file;
mod batches;
mod clearing;
mod images;
mod json_folder;
mod local_time;
mod new_batch_defaults;
mod prompt_templates;
mod references;
mod resource_log;
mod upgrade;

pub use batches::{BatchError, BatchStore, NewBatch};
pub use clearing::{clear, finish_clearing, mark_for_clearing};
pub use images::{ImageError, ImageFile, ImageStore, StoredImage};
pub use json_folder::UnreadableFile;
pub(crate) use json_folder::new_id;
pub use local_time::{Date, LocalTime};
pub use new_batch_defaults::{DefaultsNotSaved, NewBatchDefaults};
pub use prompt_templates::{
    PromptKind, PromptTemplate, PromptTemplateContent, PromptTemplateError, PromptTemplateStore,
};
pub use references::{PictureFormat, ReferenceError, ReferenceFile, ReferenceStore};
pub use resource_log::ResourceLog;

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::path::Path;

use windows_sys::Win32::Foundation::ERROR_SHARING_VIOLATION;

const LOCK_FILE: &str = "server.lock";

/// Creates the data folder, with a `.gitignore` that keeps git from listing any of its files.
pub fn create_data_dir(data_dir: &Path) -> io::Result<()> {
    fs::create_dir_all(data_dir)
        .map_err(|error| with_path("cannot create the data folder", data_dir, error))?;

    let gitignore_path = data_dir.join(".gitignore");
    match File::create_new(&gitignore_path).and_then(|mut file| file.write_all(b"*")) {
        Err(error) if error.kind() != io::ErrorKind::AlreadyExists => {
            Err(with_path("cannot create", &gitignore_path, error))
        }
        _ => Ok(()),
    }
}

/// No other server can use the data folder while the returned file is open. Windows closes it
/// after a crash too, so a leftover file locks nothing.
pub fn lock_data_dir(data_dir: &Path) -> io::Result<File> {
    let path = data_dir.join(LOCK_FILE);
    let mut options = OpenOptions::new();
    options
        .write(true)
        .create(true)
        .truncate(true)
        .share_mode(0);
    options.open(&path).map_err(|error| {
        if error.raw_os_error() == Some(ERROR_SHARING_VIOLATION as i32) {
            let message = format!(
                "another Studio server already uses the data folder {}; end it first",
                data_dir.display()
            );
            return io::Error::new(error.kind(), message);
        }
        with_path("cannot open", &path, error)
    })
}

/// A missing file counts as deleted, so that a deletion that stopped half-way can run again.
fn delete_file(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => {
            Err(with_path("cannot delete", path, error))
        }
        _ => Ok(()),
    }
}

fn with_path(problem: &str, path: &Path, error: io::Error) -> io::Error {
    io::Error::new(
        error.kind(),
        format!("{problem} {}: {error}", path.display()),
    )
}
