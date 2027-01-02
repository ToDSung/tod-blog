use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::error::Category;

use super::{atomic_file, delete_file, with_path};

/// A file that the server leaves alone until the user repairs it and restarts the server.
#[derive(Debug, Clone, PartialEq)]
pub struct UnreadableFile {
    /// Relative to the data folder, so that the UI can show it.
    pub path: String,
    pub reason: String,
}

/// A folder with one JSON file for each item. The id of an item is the name of its file.
pub(super) struct JsonFolder {
    dir: PathBuf,
    version: u32,
}

pub(super) struct LoadedItems<T> {
    pub items: Vec<(String, T)>,
    pub unreadable: Vec<UnreadableFile>,
}

#[derive(Serialize, Deserialize)]
struct VersionedFile<T> {
    version: u32,
    #[serde(flatten)]
    content: T,
}

#[derive(Deserialize)]
struct FileVersion {
    version: u32,
}

impl JsonFolder {
    /// Creates the folder when it is missing and reads every file in it.
    pub fn open<T: DeserializeOwned>(
        data_dir: &Path,
        name: &str,
        version: u32,
    ) -> io::Result<(Self, LoadedItems<T>)> {
        let dir = data_dir.join(name);
        fs::create_dir_all(&dir).map_err(|error| with_path("cannot create", &dir, error))?;

        let mut loaded = LoadedItems {
            items: Vec::new(),
            unreadable: Vec::new(),
        };
        let cannot_list = |error| with_path("cannot list", &dir, error);
        for entry in fs::read_dir(&dir).map_err(cannot_list)? {
            let path = entry.map_err(cannot_list)?.path();
            let is_json = path
                .extension()
                .is_some_and(|extension| extension.eq_ignore_ascii_case("json"));
            if !is_json {
                continue;
            }
            match read_item(&path, version) {
                Ok(item) => loaded.items.push(item),
                Err(reason) => {
                    let file_name = path.file_name().unwrap_or_default().to_string_lossy();
                    loaded.unreadable.push(UnreadableFile {
                        path: format!("{name}/{file_name}"),
                        reason,
                    });
                }
            }
        }
        Ok((Self { dir, version }, loaded))
    }

    /// The id must come from `new_id` or from `open`.
    pub fn path(&self, id: &str, extension: &str) -> PathBuf {
        self.dir.join(format!("{id}.{extension}"))
    }

    pub fn write(&self, id: &str, content: &impl Serialize) -> io::Result<()> {
        write_versioned(&self.path(id, "json"), self.version, content)
    }

    pub fn delete(&self, id: &str) -> io::Result<()> {
        delete_file(&self.path(id, "json"))
    }
}

pub(crate) fn new_id() -> String {
    format!("{:032x}", rand::random::<u128>())
}

/// Accepts only what `new_id` makes, so an accepted id is safe as a part of a path.
pub(super) fn is_id(text: &str) -> bool {
    text.len() == 32
        && text
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

pub(super) fn write_versioned(
    path: &Path,
    version: u32,
    content: &impl Serialize,
) -> io::Result<()> {
    let file = VersionedFile { version, content };
    atomic_file::write(path, &serde_json::to_vec_pretty(&file)?)
}

/// Fails with a reason that the UI can show.
fn read_item<T: DeserializeOwned>(path: &Path, version: u32) -> Result<(String, T), String> {
    let id = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .filter(|stem| is_id(stem))
        .ok_or("檔名不是 server 產生的編號")?;
    Ok((id.to_string(), read_versioned(path, version)?))
}

/// Fails with a reason that the UI can show.
pub(super) fn read_versioned<T: DeserializeOwned>(path: &Path, version: u32) -> Result<T, String> {
    let json = fs::read(path).map_err(|error| {
        tracing::error!("cannot read {}: {error}", path.display());
        "檔案無法讀取"
    })?;
    let invalid = |error: serde_json::Error| {
        tracing::error!("invalid file {}: {error}", path.display());
        match error.classify() {
            // `flatten` makes serde report the wrong line for a wrong value.
            Category::Data => "內容缺少欄位，或欄位的值不正確".to_string(),
            _ => format!("第 {} 行不是正確的 JSON", error.line()),
        }
    };
    let found: FileVersion = serde_json::from_slice(&json).map_err(invalid)?;
    if found.version != version {
        return Err(format!("不支援版本 {}", found.version));
    }
    let file: VersionedFile<T> = serde_json::from_slice(&json).map_err(invalid)?;
    Ok(file.content)
}
