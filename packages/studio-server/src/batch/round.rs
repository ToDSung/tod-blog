use serde::{Deserialize, Serialize};

/// What one submission of image generation draws (FR-11.6). It does not change afterwards, also
/// when the user edits or deletes a prompt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Round {
    /// Counts from 1 in each batch.
    pub number: u32,
    /// In the order in which they are drawn.
    pub groups: Vec<RoundGroup>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoundGroup {
    /// `None` in the direct mode.
    #[serde(deserialize_with = "Option::deserialize")]
    pub prompt_id: Option<String>,
    pub image_count: u32,
}

/// The place of an image in its round. Both count from 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagePosition {
    /// In the groups of the round.
    pub group_index: u32,
    /// Among the images of the same group.
    pub image_index: u32,
}

impl Round {
    pub fn positions(&self) -> impl Iterator<Item = ImagePosition> {
        (0..).zip(&self.groups).flat_map(|(group_index, group)| {
            (0..group.image_count).map(move |image_index| ImagePosition {
                group_index,
                image_index,
            })
        })
    }
}
