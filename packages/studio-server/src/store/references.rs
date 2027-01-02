use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::json_folder::{is_id, new_id};
use super::{atomic_file, delete_file, with_path};
use crate::batch::ReferenceImage;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PictureFormat {
    Png,
    Jpeg,
    WebP,
}

impl PictureFormat {
    const ALL: [Self; 3] = [Self::Png, Self::Jpeg, Self::WebP];

    /// Looks at the first bytes, because a file name can be wrong.
    fn detect(bytes: &[u8]) -> Option<Self> {
        if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            Some(Self::Png)
        } else if bytes.starts_with(b"\xff\xd8\xff") {
            Some(Self::Jpeg)
        } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
            Some(Self::WebP)
        } else {
            None
        }
    }

    fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpg",
            Self::WebP => "webp",
        }
    }

    pub fn media_type(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::WebP => "image/webp",
        }
    }
}

#[derive(Debug, PartialEq)]
pub struct ReferenceFile {
    pub bytes: Vec<u8>,
    pub format: PictureFormat,
}

/// The UI shows these texts, so the cause and the full path of a failure go only to the log.
#[derive(Debug, PartialEq)]
pub enum ReferenceError {
    UnknownFormat,
    NotFound,
    NotSaved,
    Unreadable,
    NotDeleted,
}

impl fmt::Display for ReferenceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let text = match self {
            ReferenceError::UnknownFormat => "參考圖只接受 PNG、JPEG 或 WebP。",
            ReferenceError::NotFound => "找不到這張參考圖。",
            ReferenceError::NotSaved => "無法儲存參考圖，原因寫在 server 的紀錄。",
            ReferenceError::Unreadable => "無法讀取參考圖，原因寫在 server 的紀錄。",
            ReferenceError::NotDeleted => "無法刪除參考圖，原因寫在 server 的紀錄。",
        };
        write!(f, "{text}")
    }
}

impl std::error::Error for ReferenceError {}

/// The reference images in `<data_dir>/references/`.
pub struct ReferenceStore {
    dir: PathBuf,
}

impl ReferenceStore {
    pub fn open(data_dir: &Path) -> io::Result<Self> {
        let dir = data_dir.join("references");
        fs::create_dir_all(&dir).map_err(|error| with_path("cannot create", &dir, error))?;
        Ok(Self { dir })
    }

    /// `file_name` is only kept for display.
    pub fn save(&self, file_name: &str, bytes: &[u8]) -> Result<ReferenceImage, ReferenceError> {
        let format = PictureFormat::detect(bytes).ok_or(ReferenceError::UnknownFormat)?;
        let id = new_id();
        atomic_file::write(&self.path(&id, format), bytes).map_err(|error| {
            tracing::error!("{error}");
            ReferenceError::NotSaved
        })?;
        Ok(ReferenceImage {
            id,
            file_name: file_name.to_string(),
        })
    }

    pub fn read(&self, id: &str) -> Result<ReferenceFile, ReferenceError> {
        if !is_id(id) {
            return Err(ReferenceError::NotFound);
        }
        for format in PictureFormat::ALL {
            let path = self.path(id, format);
            match fs::read(&path) {
                Ok(bytes) => return Ok(ReferenceFile { bytes, format }),
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => {
                    tracing::error!("cannot read {}: {error}", path.display());
                    return Err(ReferenceError::Unreadable);
                }
            }
        }
        Err(ReferenceError::NotFound)
    }

    /// Does not check whether a batch uses the picture. A missing one is no failure.
    pub fn delete(&self, id: &str) -> Result<(), ReferenceError> {
        // The id comes from a batch file, which the user can have changed.
        if !is_id(id) {
            return Ok(());
        }
        for format in PictureFormat::ALL {
            delete_file(&self.path(id, format)).map_err(|error| {
                tracing::error!("{error}");
                ReferenceError::NotDeleted
            })?;
        }
        Ok(())
    }

    fn path(&self, id: &str, format: PictureFormat) -> PathBuf {
        self.dir.join(format!("{id}.{}", format.extension()))
    }
}
