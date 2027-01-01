use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// A text file that the user can load as a prompt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptFile {
    /// The position of the folder in `prompt_file_dirs`, then `/` and the name.
    pub id: String,
    /// Relative to the folder, with `/` between the parts.
    pub name: String,
}

/// The UI shows these texts, so the cause and the full path of a failure go only to the log.
#[derive(Debug, PartialEq)]
pub enum PromptFileError {
    NotFound,
    NotUtf8 { name: String },
    Unreadable { name: String },
}

impl fmt::Display for PromptFileError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PromptFileError::NotFound => write!(f, "找不到這個文字檔。"),
            PromptFileError::NotUtf8 { name } => write!(
                f,
                "文字檔「{name}」不是 UTF-8 編碼，請另存成 UTF-8 再載入。"
            ),
            PromptFileError::Unreadable { name } => {
                write!(f, "無法讀取文字檔「{name}」，原因寫在 server 的紀錄。")
            }
        }
    }
}

impl std::error::Error for PromptFileError {}

/// The `.txt` files below `prompt_file_dirs`. The server never changes them.
pub struct PromptFiles {
    dirs: Vec<PathBuf>,
}

impl PromptFiles {
    pub fn new(dirs: Vec<PathBuf>) -> Self {
        Self { dirs }
    }

    /// Lists only what `read` accepts. Leaves out a folder that cannot be opened.
    pub fn list(&self) -> Vec<PromptFile> {
        let mut files = Vec::new();
        for (index, dir) in self.dirs.iter().enumerate() {
            let mut names = Vec::new();
            self.collect_names(dir, "", &mut Vec::new(), &mut names);
            names.sort();
            files.extend(names.into_iter().map(|name| PromptFile {
                id: format!("{index}/{name}"),
                name,
            }));
        }
        files
    }

    pub fn read(&self, id: &str) -> Result<String, PromptFileError> {
        let (index, name) = id.split_once('/').ok_or(PromptFileError::NotFound)?;
        let dir = index
            .parse::<usize>()
            .ok()
            .and_then(|index| self.dirs.get(index))
            .ok_or(PromptFileError::NotFound)?;
        if !is_plain_name(name) || !is_text_file(name) {
            return Err(PromptFileError::NotFound);
        }
        let path = self
            .resolve(&dir.join(name))
            .filter(|path| path.is_file())
            .ok_or(PromptFileError::NotFound)?;

        let bytes = fs::read(&path).map_err(|error| {
            tracing::error!("cannot read {}: {error}", path.display());
            PromptFileError::Unreadable { name: name.into() }
        })?;
        let text =
            String::from_utf8(bytes).map_err(|_| PromptFileError::NotUtf8 { name: name.into() })?;
        Ok(text.strip_prefix('\u{feff}').unwrap_or(&text).to_string())
    }

    /// Returns the real path when it is inside the folders, because a junction can lead out.
    fn resolve(&self, path: &Path) -> Option<PathBuf> {
        let real_path = path.canonicalize().ok()?;
        self.dirs
            .iter()
            .filter_map(|dir| dir.canonicalize().ok())
            .any(|dir| real_path.starts_with(dir))
            .then_some(real_path)
    }

    /// `ancestors` are real paths and stop a junction from looping.
    fn collect_names(
        &self,
        dir: &Path,
        prefix: &str,
        ancestors: &mut Vec<PathBuf>,
        names: &mut Vec<String>,
    ) {
        let Some(real_dir) = self.resolve(dir) else {
            tracing::warn!("skipped the prompt file folder {}", dir.display());
            return;
        };
        if ancestors.contains(&real_dir) {
            return;
        }
        let entries = match fs::read_dir(&real_dir) {
            Ok(entries) => entries,
            Err(error) => {
                tracing::warn!("cannot list {}: {error}", real_dir.display());
                return;
            }
        };

        ancestors.push(real_dir);
        for path in entries.flatten().map(|entry| entry.path()) {
            let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            let name = format!("{prefix}{file_name}");
            if path.is_dir() {
                self.collect_names(&path, &format!("{name}/"), ancestors, names);
            } else if is_text_file(&name) && self.resolve(&path).is_some() {
                names.push(name);
            }
        }
        ancestors.pop();
    }
}

/// Accepts only the form that `list` returns. A colon would start a drive or a data stream.
fn is_plain_name(name: &str) -> bool {
    !name.contains(['\\', ':']) && name.split('/').all(|part| !matches!(part, "" | "." | ".."))
}

fn is_text_file(name: &str) -> bool {
    Path::new(name)
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("txt"))
}
