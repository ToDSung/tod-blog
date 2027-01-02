use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

pub trait WildcardSource {
    /// Returns the whole text of the file that `__name__` stands for.
    fn read(&self, name: &str) -> Result<String, WildcardError>;
}

#[derive(Debug)]
pub enum WildcardError {
    NotFound,
    NotUtf8,
    Unreadable(io::Error),
}

impl WildcardError {
    pub(super) fn message(&self, name: &str) -> String {
        match self {
            WildcardError::NotFound => format!("找不到 wildcard 檔案「{name}」"),
            WildcardError::NotUtf8 => format!("wildcard 檔案「{name}」不是 UTF-8 編碼"),
            WildcardError::Unreadable(source) => {
                tracing::error!("cannot read the wildcard file {name}: {source}");
                format!("無法讀取 wildcard 檔案「{name}」，原因寫在 server 的紀錄")
            }
        }
    }
}

/// Reads `<name>.txt` from the first folder that has it.
pub struct WildcardFiles {
    dirs: Vec<PathBuf>,
}

impl WildcardFiles {
    pub fn new(dirs: Vec<PathBuf>) -> Self {
        Self { dirs }
    }

    /// Compares real paths, because a junction can lead out of the folders.
    fn find_inside_dirs(&self, file_name: &str) -> Option<PathBuf> {
        let real_dirs: Vec<PathBuf> = self
            .dirs
            .iter()
            .filter_map(|dir| dir.canonicalize().ok())
            .collect();
        real_dirs
            .iter()
            .filter_map(|dir| dir.join(file_name).canonicalize().ok())
            .find(|path| path.is_file() && real_dirs.iter().any(|dir| path.starts_with(dir)))
    }
}

impl WildcardSource for WildcardFiles {
    fn read(&self, name: &str) -> Result<String, WildcardError> {
        if !is_plain_relative(name) {
            return Err(WildcardError::NotFound);
        }
        let path = self
            .find_inside_dirs(&format!("{name}.txt"))
            .ok_or(WildcardError::NotFound)?;
        let bytes = fs::read(path).map_err(WildcardError::Unreadable)?;
        let text = String::from_utf8(bytes).map_err(|_| WildcardError::NotUtf8)?;
        Ok(text.strip_prefix('\u{feff}').unwrap_or(&text).to_string())
    }
}

/// Also keeps a name such as `//server/share/x` from reaching the network.
fn is_plain_relative(name: &str) -> bool {
    !name.is_empty()
        && Path::new(name)
            .components()
            .all(|component| matches!(component, Component::Normal(_)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ac_21_real_path_outside_the_folders_is_not_found() {
        let folder = tempfile::tempdir().unwrap();
        let wildcard_dir = folder.path().join("wildcards");
        fs::create_dir(&wildcard_dir).unwrap();
        fs::write(wildcard_dir.join("inside.txt"), "晨霧").unwrap();
        let outside = folder.path().join("outside.txt");
        fs::write(&outside, "秘密").unwrap();
        let files = WildcardFiles::new(vec![wildcard_dir]);

        assert!(files.find_inside_dirs("inside.txt").is_some());
        // tests/template_files.rs covers a junction, which these two names do not.
        assert_eq!(files.find_inside_dirs("../outside.txt"), None);
        assert_eq!(files.find_inside_dirs(outside.to_str().unwrap()), None);
    }
}
