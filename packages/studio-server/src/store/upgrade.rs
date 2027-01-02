//! Reads the files of version 1, from before a batch had rounds and prompts had settings (FR-11.9).

use serde::Deserialize;
use serde_json::{Value, json};

use super::images::ImageFile;
use super::json_folder::read_content;
use crate::batch::{Batch, ImagePosition, ImageRecord};

pub(super) fn read_batch(version: u32, json: &[u8]) -> Option<serde_json::Result<Batch>> {
    match version {
        1 => Some(read_content(json).and_then(|mut content: Value| {
            // A file without these fields stays as it is, and is then refused.
            let _ = upgrade_batch(&mut content);
            serde_json::from_value(content)
        })),
        2 => Some(read_content(json)),
        _ => None,
    }
}

fn upgrade_batch(batch: &mut Value) -> Option<()> {
    let settings = batch.get_mut("settings")?.as_object_mut()?;
    settings.insert("drawAfterPrompts".to_string(), json!(false));
    let image_count = settings.get("imagesPerPrompt")?.clone();

    let prompts = batch.get_mut("prompts")?.as_array_mut()?;
    for prompt in prompts.iter_mut() {
        let prompt = prompt.as_object_mut()?;
        prompt.insert("settings".to_string(), Value::Null);
    }
    // A batch that draws in the direct mode has no prompts.
    let ids = match prompts.as_slice() {
        [] => vec![Value::Null],
        prompts => prompts.iter().map(|prompt| prompt["id"].clone()).collect(),
    };
    let groups = ids
        .into_iter()
        .map(|id| json!({ "promptId": id, "imageCount": image_count }));
    let groups: Vec<Value> = groups.collect();

    let menus = batch.get_mut("appliedMenus")?;
    let has_drawn = !menus.is_null();
    if has_drawn {
        let first = menus.get("first")?.as_array()?.clone();
        let second = menus.get("second")?.as_array()?.clone();
        *menus = Value::Array(merge_menus(first, second));
    }
    batch["round"] = if has_drawn {
        json!({ "number": 1, "groups": groups })
    } else {
        Value::Null
    };
    Some(())
}

/// Both lists are parts of the library in its order, and so is the result.
fn merge_menus(mut first: Vec<Value>, second: Vec<Value>) -> Vec<Value> {
    let mut merged = Vec::new();
    for menu in second {
        match first.iter().position(|other| other["id"] == menu["id"]) {
            Some(position) => merged.extend(first.drain(..=position)),
            None => merged.push(menu),
        }
    }
    merged.extend(first);
    merged
}

pub(super) enum AnyImageFile {
    Current(Box<ImageFile>),
    V1(Box<ImageFileV1>),
}

pub(super) fn read_image(version: u32, json: &[u8]) -> Option<serde_json::Result<AnyImageFile>> {
    match version {
        1 => Some(read_content(json).map(|file| AnyImageFile::V1(Box::new(file)))),
        2 => Some(read_content(json).map(|file| AnyImageFile::Current(Box::new(file)))),
        _ => None,
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ImageFileV1 {
    pub batch_id: String,
    prompt_index: u32,
    image_index: u32,
    record: ImageRecord,
}

impl ImageFileV1 {
    pub fn upgrade(self, batch: &Batch) -> ImageFile {
        let prompt = batch.prompts.get(self.prompt_index as usize);
        ImageFile {
            batch_id: self.batch_id,
            round: 1,
            prompt_id: prompt.map(|prompt| prompt.id.clone()),
            position: ImagePosition {
                group_index: self.prompt_index,
                image_index: self.image_index,
            },
            settings: batch.settings.image.clone(),
            applied_menus: batch.applied_menus.clone().unwrap_or_default(),
            record: self.record,
        }
    }
}
