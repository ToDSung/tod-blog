//! The groups that a round draws: each prompt with its own settings or with those of the batch.

use super::QueueError;
use crate::batch::{Batch, ImageSettings, Prompt};
use crate::lora::LoraMenu;

/// Image settings that the current round draws with.
pub struct DrawnGroup<'a> {
    pub settings: &'a ImageSettings,
    /// Counts from 1. `None` for the settings of the batch.
    number: Option<usize>,
}

impl DrawnGroup<'_> {
    /// Names the group in the message for the user.
    pub fn name_in(&self, error: QueueError) -> QueueError {
        match self.number {
            Some(number) => name_prompt(number, error),
            None => error,
        }
    }
}

pub fn name_prompt(number: usize, error: QueueError) -> QueueError {
    QueueError {
        message: format!("第 {number} 則：{}", error.message),
        ..error
    }
}

/// Each settings once. Before the first round, those of the batch, because a list of prompts that
/// is not written yet follows them.
pub fn drawn_groups(batch: &Batch) -> Vec<DrawnGroup<'_>> {
    let base = DrawnGroup {
        settings: &batch.settings.image,
        number: None,
    };
    let Some(round) = &batch.round else {
        return vec![base];
    };
    let is_drawn = |prompt: &Prompt| {
        let mut groups = round.groups.iter();
        groups.any(|group| group.prompt_id.as_ref() == Some(&prompt.id))
    };
    let prompts: Vec<(usize, &Prompt)> = (1..)
        .zip(&batch.prompts)
        .filter(|(_, prompt)| is_drawn(prompt))
        .collect();
    let uses_base =
        prompts.is_empty() || prompts.iter().any(|(_, prompt)| prompt.settings.is_none());
    let own = prompts.into_iter().filter_map(|(number, prompt)| {
        Some(DrawnGroup {
            settings: prompt.settings.as_ref()?,
            number: Some(number),
        })
    });
    uses_base.then_some(base).into_iter().chain(own).collect()
}

/// The menus that apply to one image, in the order of the library.
pub struct StageMenus {
    pub first: Vec<LoraMenu>,
    /// Empty when the second stage is off.
    pub second: Vec<LoraMenu>,
}

impl StageMenus {
    pub fn of(settings: &ImageSettings, applied_menus: &[LoraMenu]) -> Self {
        let pick = |ids: &[String]| {
            let menus = applied_menus.iter().filter(|menu| ids.contains(&menu.id));
            menus.cloned().collect()
        };
        let second = &settings.second_stage;
        Self {
            first: pick(&settings.first_stage.menu_ids),
            second: if second.enabled {
                pick(&second.stage.menu_ids)
            } else {
                Vec::new()
            },
        }
    }
}

/// Whether a stage in use names the menu.
pub fn uses_menu(settings: &ImageSettings, menu_id: &str) -> bool {
    let has = |ids: &[String]| ids.iter().any(|id| id == menu_id);
    let second = &settings.second_stage;
    has(&settings.first_stage.menu_ids) || (second.enabled && has(&second.stage.menu_ids))
}
