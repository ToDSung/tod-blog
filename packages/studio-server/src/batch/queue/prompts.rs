use serde::{Deserialize, Serialize};

use super::{BatchQueue, QueueError};
use crate::batch::{ReferenceImage, Seed};
use crate::store::{PromptFile, PromptTemplateContent, ReferenceFile};
use crate::template;

const PREVIEW_COUNT: usize = 5;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PromptPreview {
    Expanded {
        texts: Vec<String>,
    },
    /// `position` is the UTF-16 index of the first wrong character.
    Invalid {
        message: String,
        position: usize,
    },
}

/// What the user puts into the prompt settings of a batch.
impl BatchQueue {
    /// Replaces the template that has the same kind and name.
    pub fn save_template(&self, template: PromptTemplateContent) -> Result<(), QueueError> {
        self.change(|data| Ok(data.templates.save(template)?))
    }

    /// Only stores the file. A batch uses it once its settings name it.
    pub fn save_reference(
        &self,
        file_name: &str,
        bytes: &[u8],
    ) -> Result<ReferenceImage, QueueError> {
        Ok(self.shared.references.save(file_name, bytes)?)
    }

    pub fn read_reference(&self, reference_id: &str) -> Result<ReferenceFile, QueueError> {
        Ok(self.shared.references.read(reference_id)?)
    }

    pub fn list_prompt_files(&self) -> Vec<PromptFile> {
        self.shared.prompt_files.list()
    }

    pub fn read_prompt_file(&self, file_id: &str) -> Result<String, QueueError> {
        Ok(self.shared.prompt_files.read(file_id)?)
    }

    /// Expands the prompt as a batch with dynamic prompts does. Needs no engine.
    pub fn preview_prompts(&self, user_prompt: &str, seed: Seed) -> PromptPreview {
        match template::prepare(user_prompt, true, &self.shared.wildcards) {
            Ok(template) => {
                let expand = |_| template.expand(seed.value().get());
                PromptPreview::Expanded {
                    texts: (0..PREVIEW_COUNT).map(expand).collect(),
                }
            }
            Err(error) => PromptPreview::Invalid {
                message: error.message,
                position: error.position,
            },
        }
    }
}
