//! `clear_on_exit` (FR-9.10). The deletion is final, so a file goes only when its name is surely
//! one that the server gave it.

use std::fs;
use std::io;
use std::path::Path;

use super::json_folder::is_id;
use super::{atomic_file, delete_file, with_path};

/// Lies in the data folder from the request to end the server until everything is deleted.
const MARKER: &str = "clearing-not-finished";

/// Whether the server itself gives files such a name.
type NameCheck = fn(&str) -> bool;

/// The folders to clear, each with the check for the names of the server.
/// The batches come first, so that none is left that has lost a part of its images.
const FOLDERS: [(&str, NameCheck); 4] = [
    ("batches", |name| is_item(name, &["json", "json.tmp"])),
    ("images", |name| is_item(name, &["json", "json.tmp", "png"])),
    ("references", |name| {
        let extensions = ["png", "jpg", "webp", "png.tmp", "jpg.tmp", "webp.tmp"];
        is_item(name, &extensions)
    }),
    ("comfyui-output", is_comfyui_picture),
];

/// Makes the next start finish the deletion when Windows ends the server before that.
pub fn mark_for_clearing(data_dir: &Path) -> io::Result<()> {
    atomic_file::write(&data_dir.join(MARKER), b"")
}

/// Deletes the batches, the images and the reference images. Call this only when no task
/// uses the data folder any more. After a failure the marker stays. It also stays when an engine
/// has not ended, because that one could still write a picture.
pub fn clear(data_dir: &Path, has_engine_ended: bool) -> io::Result<()> {
    clear_folders(data_dir)?;
    if !has_engine_ended {
        tracing::warn!("an engine has not ended, so the next start clears the data again");
        return Ok(());
    }
    delete_file(&data_dir.join(MARKER))
}

/// Call this at the start, before anything reads the data folder. Fails only when the marker
/// stays, because the next start would then delete what the user makes from now on.
pub fn finish_clearing(data_dir: &Path, clears_on_exit: bool) -> io::Result<()> {
    let marker = data_dir.join(MARKER);
    match fs::symlink_metadata(&marker) {
        Ok(metadata) if metadata.is_file() => {}
        Err(error) if error.kind() != io::ErrorKind::NotFound => {
            return Err(with_path("cannot check", &marker, error));
        }
        _ => return Ok(()),
    }
    if clears_on_exit {
        tracing::info!("finishing the deletion that clear_on_exit asked for at the last exit");
        if let Err(error) = clear_folders(data_dir) {
            tracing::error!("{error}");
        }
    } else {
        tracing::warn!("clear_on_exit is off now, so the unfinished deletion is given up");
    }
    delete_file(&marker)
}

/// Goes on after a failure, and then fails at the end.
fn clear_folders(data_dir: &Path) -> io::Result<()> {
    let mut first_error = None;
    for (name, is_own) in FOLDERS {
        if let Err(error) = clear_folder(&data_dir.join(name), is_own) {
            first_error.get_or_insert(error);
        }
    }
    first_error.map_or(Ok(()), Err)
}

fn clear_folder(dir: &Path, is_own: NameCheck) -> io::Result<()> {
    // `symlink_metadata` and `file_type` report a junction as a link, and not as a folder.
    match fs::symlink_metadata(dir) {
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => {
            tracing::warn!("did not clear {}, which is no real folder", dir.display());
            return Ok(());
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(with_path("cannot check", dir, error)),
    }

    let cannot_list = |error| with_path("cannot list", dir, error);
    let mut first_error = None;
    let mut count = 0;
    for entry in fs::read_dir(dir).map_err(cannot_list)? {
        let entry = entry.map_err(cannot_list)?;
        let is_file = entry.file_type().map_err(cannot_list)?.is_file();
        if !is_file || !entry.file_name().to_str().is_some_and(is_own) {
            continue;
        }
        match fs::remove_file(entry.path()) {
            Ok(()) => count += 1,
            Err(error) => {
                let error = with_path("cannot delete", &entry.path(), error);
                tracing::error!("{error}");
                first_error.get_or_insert(error);
            }
        }
    }
    tracing::info!("deleted {count} files in {}", dir.display());
    first_error.map_or(Ok(()), Err)
}

/// An id, then one of these extensions.
fn is_item(name: &str, extensions: &[&str]) -> bool {
    name.split_once('.')
        .is_some_and(|(id, extension)| is_id(id) && extensions.contains(&extension))
}

/// `SaveImage` adds a number of at least five digits to the id that the server asks for.
fn is_comfyui_picture(name: &str) -> bool {
    let Some((id, number)) = name
        .strip_suffix("_.png")
        .and_then(|name| name.split_once('_'))
    else {
        return false;
    };
    is_id(id) && number.len() >= 5 && number.bytes().all(|byte| byte.is_ascii_digit())
}
