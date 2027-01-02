use std::fmt;
use std::fs::{self, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::json_folder::{JsonFolder, UnreadableFile, new_id};
use super::upgrade::{self, AnyImageFile};
use super::{delete_file, with_path};
use crate::batch::{Batch, BatchImage, ImagePosition, ImageRecord, ImageSettings, ImageState};
use crate::lora::LoraMenu;

const FILE_VERSION: u32 = 2;

/// The UI shows these texts, so the cause and the full path of a failure go only to the log.
#[derive(Debug, PartialEq)]
pub enum ImageError {
    NotFound,
    RecordNotSaved,
    PictureNotMoved,
    PictureMissing,
    PictureUnreadable,
    NotDeleted,
}

impl fmt::Display for ImageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let text = match self {
            ImageError::NotFound => "找不到這張圖的紀錄。",
            ImageError::RecordNotSaved => "無法儲存圖片的紀錄，原因寫在 server 的紀錄。",
            ImageError::PictureNotMoved => "無法把圖片移到 images 資料夾，原因寫在 server 的紀錄。",
            ImageError::PictureMissing => "找不到這張圖的圖片檔，它可能已被移動或刪除。",
            ImageError::PictureUnreadable => "無法讀取圖片，原因寫在 server 的紀錄。",
            ImageError::NotDeleted => "無法刪除圖片，原因寫在 server 的紀錄。",
        };
        write!(f, "{text}")
    }
}

impl std::error::Error for ImageError {}

/// The content of a record file.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageFile {
    pub batch_id: String,
    /// See `Round::number`.
    pub round: u32,
    /// `None` in the direct mode.
    #[serde(deserialize_with = "Option::deserialize")]
    pub prompt_id: Option<String>,
    #[serde(flatten)]
    pub position: ImagePosition,
    /// The settings that the image was drawn with, because those of the batch can change.
    pub settings: ImageSettings,
    /// The menus that `settings` names, as they were then.
    pub applied_menus: Vec<LoraMenu>,
    pub record: ImageRecord,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StoredImage {
    pub id: String,
    pub file: ImageFile,
    pub state: ImageState,
}

impl StoredImage {
    pub fn view(&self) -> BatchImage {
        BatchImage {
            id: self.id.clone(),
            prompt_id: self.file.prompt_id.clone(),
            round: self.file.round,
            record: self.file.record.clone(),
            state: self.state,
        }
    }
}

/// The pictures in `<data_dir>/images/`, each with a record that has the same name.
pub struct ImageStore {
    folder: JsonFolder,
    images: Vec<StoredImage>,
    unreadable: Vec<UnreadableFile>,
}

impl ImageStore {
    /// Fails only when the folder itself is unusable. `batches` complete the images of the
    /// previous version, which are then written again, because a batch can change later.
    pub fn open(data_dir: &Path, batches: &[Batch]) -> io::Result<Self> {
        let (folder, loaded) =
            JsonFolder::open_with(data_dir, "images", FILE_VERSION, upgrade::read_image)?;
        let mut images = Vec::new();
        for (id, file) in loaded.items {
            let file = match file {
                AnyImageFile::Current(file) => *file,
                AnyImageFile::V1(old) => {
                    let Some(batch) = batches.iter().find(|batch| batch.id == old.batch_id) else {
                        tracing::warn!("images/{id}.json belongs to no readable batch");
                        continue;
                    };
                    let file = old.upgrade(batch);
                    if let Err(error) = folder.write(&id, &file) {
                        tracing::error!("{error}");
                    }
                    file
                }
            };
            let state = picture_state(&folder.path(&id, "png"));
            images.push(StoredImage { id, file, state });
        }
        Ok(Self {
            folder,
            images,
            unreadable: loaded.unreadable,
        })
    }

    /// Each of these can belong to any batch. While there is one, do not resume a batch, because
    /// it could draw an image again, and do not treat a batch as one without images.
    pub fn unreadable_files(&self) -> &[UnreadableFile] {
        &self.unreadable
    }

    pub fn get(&self, id: &str) -> Result<&StoredImage, ImageError> {
        self.images
            .iter()
            .find(|image| image.id == id)
            .ok_or(ImageError::NotFound)
    }

    /// In the order in which they were planned. Check `unreadable_files` too, because those are left out.
    pub fn images_of(&self, batch_id: &str) -> Vec<&StoredImage> {
        let mut images: Vec<&StoredImage> = self
            .images
            .iter()
            .filter(|image| image.file.batch_id == batch_id)
            .collect();
        images.sort_by_key(|image| (image.file.round, image.file.position));
        images
    }

    /// Only for a complete image.
    pub fn picture_path(&self, id: &str) -> Result<PathBuf, ImageError> {
        match self.get(id)?.state {
            ImageState::Complete => Ok(self.folder.path(id, "png")),
            ImageState::Incomplete => Err(ImageError::NotFound),
        }
    }

    /// Writes the record, then moves the picture in, and returns the id of the image.
    /// When only the move fails, the image stays in the store as incomplete.
    pub fn add(&mut self, file: ImageFile, picture: &Path) -> Result<String, ImageError> {
        let id = new_id();
        self.folder.write(&id, &file).map_err(|error| {
            tracing::error!("{error}");
            ImageError::RecordNotSaved
        })?;
        self.images.push(StoredImage {
            id: id.clone(),
            file,
            state: ImageState::Incomplete,
        });

        flush_and_move(picture, &self.folder.path(&id, "png")).map_err(|error| {
            let error = with_path("cannot move the picture", picture, error);
            tracing::error!("{error}");
            ImageError::PictureNotMoved
        })?;
        if let Some(image) = self.images.last_mut() {
            image.state = ImageState::Complete;
        }
        Ok(id)
    }

    /// Deletes the records of this round without a picture, so that a resumed batch can draw them
    /// again. An image whose picture is there by now becomes complete instead.
    pub fn delete_incomplete(&mut self, batch_id: &str, round: u32) -> Result<(), ImageError> {
        let is_incomplete = |image: &StoredImage| {
            let file = &image.file;
            let is_drawn_here = file.batch_id == batch_id && file.round == round;
            is_drawn_here && image.state == ImageState::Incomplete
        };
        for image in &mut self.images {
            if is_incomplete(image) {
                image.state = picture_state(&self.folder.path(&image.id, "png"));
            }
        }

        let incomplete: Vec<String> = self
            .images
            .iter()
            .filter(|image| is_incomplete(image))
            .map(|image| image.id.clone())
            .collect();
        for id in incomplete {
            self.delete_record(&id)?;
        }
        Ok(())
    }

    /// Deletes the picture, then the record. In the other order, a failure would leave a picture
    /// that nothing shows.
    pub fn delete(&mut self, id: &str) -> Result<(), ImageError> {
        let path = self.folder.path(&self.get(id)?.id, "png");
        delete_file(&path).map_err(not_deleted)?;
        for image in &mut self.images {
            if image.id == id {
                image.state = ImageState::Incomplete;
            }
        }
        self.delete_record(id)
    }

    fn delete_record(&mut self, id: &str) -> Result<(), ImageError> {
        self.folder.delete(id).map_err(not_deleted)?;
        self.images.retain(|image| image.id != id);
        Ok(())
    }
}

fn not_deleted(error: io::Error) -> ImageError {
    tracing::error!("{error}");
    ImageError::NotDeleted
}

/// Incomplete only when the picture is surely missing, because such a record can be deleted.
fn picture_state(path: &Path) -> ImageState {
    match path.try_exists() {
        Ok(true) => ImageState::Complete,
        Ok(false) => ImageState::Incomplete,
        Err(error) => {
            tracing::error!("cannot check the picture {}: {error}", path.display());
            ImageState::Complete
        }
    }
}

/// Without the flush, a power cut after the rename can leave an empty picture.
fn flush_and_move(from: &Path, to: &Path) -> io::Result<()> {
    // Windows flushes only files that are open for writing.
    OpenOptions::new().write(true).open(from)?.sync_all()?;
    fs::rename(from, to)
}
