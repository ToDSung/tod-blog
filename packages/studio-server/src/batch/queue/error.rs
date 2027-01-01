use std::fmt;

use crate::lora::MenuError;
use crate::store::{BatchError, ImageError, PromptFileError, PromptTemplateError, ReferenceError};

/// Decides the HTTP status.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorKind {
    /// 400
    Invalid,
    /// 404
    NotFound,
    /// 409: possible, but not in the current state.
    Conflict,
    /// 500
    Storage,
}

/// The message is for the user.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueueError {
    pub kind: ErrorKind,
    pub message: String,
}

impl QueueError {
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::Invalid, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::NotFound, message)
    }

    pub fn conflict(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::Conflict, message)
    }

    pub fn storage(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::Storage, message)
    }

    fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

impl fmt::Display for QueueError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for QueueError {}

impl From<BatchError> for QueueError {
    fn from(error: BatchError) -> Self {
        let kind = match error {
            BatchError::NotFound => ErrorKind::NotFound,
            BatchError::NotSaved { .. } | BatchError::NotDeleted { .. } => ErrorKind::Storage,
        };
        Self::new(kind, error.to_string())
    }
}

impl From<ImageError> for QueueError {
    fn from(error: ImageError) -> Self {
        let kind = match error {
            ImageError::NotFound | ImageError::PictureMissing => ErrorKind::NotFound,
            ImageError::RecordNotSaved
            | ImageError::PictureNotMoved
            | ImageError::PictureUnreadable
            | ImageError::NotDeleted => ErrorKind::Storage,
        };
        Self::new(kind, error.to_string())
    }
}

impl From<MenuError> for QueueError {
    fn from(error: MenuError) -> Self {
        let kind = match error {
            MenuError::NotFound { .. } => ErrorKind::NotFound,
            MenuError::BlankName | MenuError::MissingLoras(_) | MenuError::OutOfRange(_) => {
                ErrorKind::Invalid
            }
            MenuError::ListChanged | MenuError::OrderFileUnreadable { .. } => ErrorKind::Conflict,
            MenuError::NotSaved { .. }
            | MenuError::NotDeleted { .. }
            | MenuError::OrderNotSaved => ErrorKind::Storage,
        };
        Self::new(kind, error.to_string())
    }
}

impl From<ReferenceError> for QueueError {
    fn from(error: ReferenceError) -> Self {
        let kind = match error {
            ReferenceError::NotFound => ErrorKind::NotFound,
            ReferenceError::UnknownFormat => ErrorKind::Invalid,
            ReferenceError::NotSaved | ReferenceError::Unreadable | ReferenceError::NotDeleted => {
                ErrorKind::Storage
            }
        };
        Self::new(kind, error.to_string())
    }
}

impl From<PromptTemplateError> for QueueError {
    fn from(error: PromptTemplateError) -> Self {
        let kind = match error {
            PromptTemplateError::BlankName => ErrorKind::Invalid,
            PromptTemplateError::NotSaved { .. } => ErrorKind::Storage,
        };
        Self::new(kind, error.to_string())
    }
}

impl From<PromptFileError> for QueueError {
    fn from(error: PromptFileError) -> Self {
        let kind = match error {
            PromptFileError::NotFound => ErrorKind::NotFound,
            PromptFileError::NotUtf8 { .. } => ErrorKind::Invalid,
            PromptFileError::Unreadable { .. } => ErrorKind::Storage,
        };
        Self::new(kind, error.to_string())
    }
}
