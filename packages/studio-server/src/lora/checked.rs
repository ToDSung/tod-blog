use std::ops::Deref;

use super::apply::AppliedLora;
use super::folders::{LoraFolderError, LoraFolders};

/// LoRAs that `LoraFolders` accepts. Only `check` makes one, so a job for ComfyUI cannot have
/// LoRAs that were not checked. Make it right before the job, because the folders can change.
#[derive(Debug, Clone, PartialEq)]
pub struct CheckedLoras(Vec<AppliedLora>);

impl CheckedLoras {
    pub fn check(loras: Vec<AppliedLora>, folders: &LoraFolders) -> Result<Self, LoraFolderError> {
        for lora in &loras {
            folders.check(&lora.lora)?;
        }
        Ok(Self(loras))
    }
}

impl Deref for CheckedLoras {
    type Target = [AppliedLora];

    fn deref(&self) -> &[AppliedLora] {
        &self.0
    }
}
