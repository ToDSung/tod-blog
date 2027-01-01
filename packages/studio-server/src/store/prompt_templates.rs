use std::fmt;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::json_folder::{JsonFolder, UnreadableFile, new_id};

const FILE_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptTemplate {
    pub id: String,
    #[serde(flatten)]
    pub content: PromptTemplateContent,
}

/// What the user saves. The id is the name of the file, so the file does not repeat it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptTemplateContent {
    pub kind: PromptKind,
    pub name: String,
    pub text: String,
}

impl PromptTemplateContent {
    fn is_same_template(&self, other: &Self) -> bool {
        self.kind == other.kind && self.name == other.name
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PromptKind {
    System,
    User,
}

/// The UI shows these texts, so the cause and the full path of a failure go only to the log.
#[derive(Debug, PartialEq)]
pub enum PromptTemplateError {
    BlankName,
    NotSaved { name: String },
}

impl fmt::Display for PromptTemplateError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PromptTemplateError::BlankName => write!(f, "名稱不能是空白。"),
            PromptTemplateError::NotSaved { name } => {
                write!(f, "無法儲存範本「{name}」，原因寫在 server 的紀錄。")
            }
        }
    }
}

impl std::error::Error for PromptTemplateError {}

/// The templates in `<data_dir>/prompts/`, one file each.
pub struct PromptTemplateStore {
    folder: JsonFolder,
    templates: Vec<PromptTemplate>,
    unreadable: Vec<UnreadableFile>,
}

impl PromptTemplateStore {
    /// Fails only when the folder itself is unusable.
    pub fn open(data_dir: &Path) -> io::Result<Self> {
        let (folder, loaded) = JsonFolder::open(data_dir, "prompts", FILE_VERSION)?;
        let templates = loaded.items.into_iter();
        let mut store = Self {
            folder,
            templates: templates
                .map(|(id, content)| PromptTemplate { id, content })
                .collect(),
            unreadable: loaded.unreadable,
        };
        store.sort();
        store.set_duplicates_aside();
        Ok(store)
    }

    /// Reports the second of two files with the same kind and name, which can exist after a
    /// repair. Otherwise `save` would update only one of them.
    fn set_duplicates_aside(&mut self) {
        let mut kept: Vec<PromptTemplate> = Vec::new();
        for template in self.templates.drain(..) {
            let same = kept
                .iter()
                .find(|other| other.content.is_same_template(&template.content));
            match same {
                Some(other) => self.unreadable.push(UnreadableFile {
                    path: format!("prompts/{}.json", template.id),
                    reason: format!("種類與名稱和 prompts/{}.json 相同", other.id),
                }),
                None => kept.push(template),
            }
        }
        self.templates = kept;
    }

    /// Sorted by name.
    pub fn templates(&self) -> &[PromptTemplate] {
        &self.templates
    }

    pub fn unreadable_files(&self) -> &[UnreadableFile] {
        &self.unreadable
    }

    /// Replaces the template that has the same kind and name.
    pub fn save(&mut self, mut content: PromptTemplateContent) -> Result<(), PromptTemplateError> {
        content.name = content.name.trim().to_string();
        if content.name.is_empty() {
            return Err(PromptTemplateError::BlankName);
        }
        let position = self
            .templates
            .iter()
            .position(|template| template.content.is_same_template(&content));
        let id = match position {
            Some(position) => self.templates[position].id.clone(),
            None => new_id(),
        };

        self.folder.write(&id, &content).map_err(|error| {
            tracing::error!("{error}");
            PromptTemplateError::NotSaved {
                name: content.name.clone(),
            }
        })?;
        let template = PromptTemplate { id, content };
        match position {
            Some(position) => self.templates[position] = template,
            None => self.templates.push(template),
        }
        self.sort();
        Ok(())
    }

    fn sort(&mut self) {
        self.templates
            .sort_by(|a, b| (&a.content.name, &a.id).cmp(&(&b.content.name, &b.id)));
    }
}
