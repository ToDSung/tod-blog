pub mod atomic_file;
mod json_folder;
mod local_time;
mod resource_log;

pub(crate) use json_folder::new_id;
pub use local_time::{Date, LocalTime};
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
