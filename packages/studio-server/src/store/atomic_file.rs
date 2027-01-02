use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// Replaces the whole file. An interrupted write leaves the old file as it was.
/// Two writes to the same path must not run at the same time.
pub fn write(path: &Path, contents: &[u8]) -> io::Result<()> {
    let temporary_path = temporary_path(path);
    let result =
        write_and_flush(&temporary_path, contents).and_then(|()| fs::rename(&temporary_path, path));
    if result.is_err() {
        // The next write replaces a leftover, so only the first error matters.
        let _ = fs::remove_file(&temporary_path);
    }
    result.map_err(|error| {
        io::Error::new(
            error.kind(),
            format!("cannot write {}: {error}", path.display()),
        )
    })
}

/// In the same folder, because a rename cannot replace a file on another drive.
fn temporary_path(path: &Path) -> PathBuf {
    let mut temporary_path = path.as_os_str().to_owned();
    temporary_path.push(".tmp");
    PathBuf::from(temporary_path)
}

fn write_and_flush(path: &Path, contents: &[u8]) -> io::Result<()> {
    let mut file = File::create(path)?;
    file.write_all(contents)?;
    file.sync_all()
}

#[cfg(test)]
mod tests {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;

    use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;

    use super::*;

    #[test]
    fn write_creates_and_replaces() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("note.json");

        write(&path, b"a longer first text").unwrap();
        write(&path, b"second").unwrap();

        assert_eq!(fs::read(&path).unwrap(), b"second");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[test]
    fn replacement_never_writes_into_the_old_file() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("note.json");
        write(&path, b"old").unwrap();
        // Another name of the same file shows every write into it.
        let old_file = folder.path().join("old.json");
        fs::hard_link(&path, &old_file).unwrap();

        write(&path, b"new").unwrap();

        assert_eq!(fs::read(&old_file).unwrap(), b"old");
        assert_eq!(fs::read(&path).unwrap(), b"new");
    }

    #[test]
    fn interruption_before_the_rename_keeps_the_old_file() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("note.json");
        write(&path, b"old").unwrap();

        write_and_flush(&temporary_path(&path), b"half of the new te").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"old");

        write(&path, b"new").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"new");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[test]
    fn failed_rename_keeps_the_old_file() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("note.json");
        write(&path, b"old").unwrap();

        let reader = OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(&path)
            .unwrap();
        let message = write(&path, b"new").unwrap_err().to_string();
        drop(reader);

        assert!(message.contains("note.json"), "{message}");
        assert_eq!(fs::read(&path).unwrap(), b"old");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }
}
