pub mod atomic_file;
mod batches;
mod images;
mod json_folder;
mod local_time;
mod prompt_files;
mod prompt_templates;
mod references;
mod resource_log;

pub use batches::{BatchError, BatchStore, NewBatch};
pub use images::{ImageError, ImageFile, ImageStore, StoredImage};
pub use json_folder::UnreadableFile;
pub(crate) use json_folder::new_id;
pub use local_time::{Date, LocalTime};
pub use prompt_files::{PromptFile, PromptFileError, PromptFiles};
pub use prompt_templates::{
    PromptKind, PromptTemplate, PromptTemplateContent, PromptTemplateError, PromptTemplateStore,
};
pub use references::{PictureFormat, ReferenceError, ReferenceFile, ReferenceStore};
pub use resource_log::ResourceLog;

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;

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

fn with_path(problem: &str, path: &Path, error: io::Error) -> io::Error {
    io::Error::new(
        error.kind(),
        format!("{problem} {}: {error}", path.display()),
    )
}
