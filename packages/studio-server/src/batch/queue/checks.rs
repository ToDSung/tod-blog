//! Whether a batch may enter the queue. The errors are texts for the user.

use super::QueueError;
use super::groups::{StageMenus, name_prompt};
use crate::batch::{
    BatchSettings, ImageRecord, ImageSettings, Prompt, StageSettings, Upscale, limits,
};
use crate::config::{Config, ModelSet};
use crate::lora::{LoraFolderError, LoraFolders, LoraMenu, MissingLoras, check_ranges};
use crate::template::{self, Template, WildcardSource};

const SECOND_STAGE: &str = "第二段的 ";

pub fn check_numbers(settings: &BatchSettings) -> Result<(), String> {
    check_prompt_count(settings)?;
    check_image_numbers(&settings.image)
}

/// Of the prompts that have their own settings.
pub fn check_prompt_numbers(prompts: &[Prompt]) -> Result<(), QueueError> {
    for (number, prompt) in (1..).zip(prompts) {
        if let Some(settings) = &prompt.settings {
            check_image_numbers(settings)
                .map_err(|problem| name_prompt(number, QueueError::invalid(problem)))?;
        }
    }
    Ok(())
}

fn check_prompt_count(settings: &BatchSettings) -> Result<(), String> {
    if settings.prompt_count == 0 {
        return Err("則數要是 1 以上的整數。".to_string());
    }
    Ok(())
}

/// The ranges of FR-7.2 and FR-10.2. A second stage that is off is not checked.
fn check_image_numbers(settings: &ImageSettings) -> Result<(), String> {
    for (label, side) in [("寬", settings.width), ("高", settings.height)] {
        if !limits::is_valid_side(side) {
            let (min, max) = (limits::SIDE.start(), limits::SIDE.end());
            let multiple = limits::SIDE_MULTIPLE;
            return Err(format!(
                "{label}要是 {min} 到 {max} 之間，而且是 {multiple} 的倍數。"
            ));
        }
    }
    if !limits::IMAGES_PER_PROMPT.contains(&settings.images_per_prompt) {
        let (min, max) = (
            limits::IMAGES_PER_PROMPT.start(),
            limits::IMAGES_PER_PROMPT.end(),
        );
        return Err(format!("每則張數要是 {min} 到 {max} 之間的整數。"));
    }
    check_stage_numbers(&settings.first_stage, "")?;

    let second = &settings.second_stage;
    if second.enabled {
        check_stage_numbers(&second.stage, SECOND_STAGE)?;
        if !(second.denoise > 0.0 && second.denoise <= 1.0) {
            return Err(format!("{SECOND_STAGE}denoise 要大於 0，最多 1。"));
        }
    }
    Ok(())
}

fn check_stage_numbers(stage: &StageSettings, prefix: &str) -> Result<(), String> {
    if !limits::STEPS.contains(&stage.steps) {
        let (min, max) = (limits::STEPS.start(), limits::STEPS.end());
        return Err(format!("{prefix}steps 要是 {min} 到 {max} 之間的整數。"));
    }
    if !limits::CFG.contains(&stage.cfg) {
        let (min, max) = (limits::CFG.start(), limits::CFG.end());
        return Err(format!("{prefix}CFG 要是 {min} 到 {max} 之間的數字。"));
    }
    Ok(())
}

pub fn check_settings(settings: &BatchSettings, config: &Config) -> Result<(), String> {
    check_prompt_count(settings)?;
    check_image_settings(&settings.image, config)
}

/// Everything that decides whether these settings can be drawn, except the LoRAs.
/// The config file can change, so a batch that passed once can fail later.
pub fn check_image_settings(settings: &ImageSettings, config: &Config) -> Result<(), String> {
    check_image_numbers(settings)?;
    let second = &settings.second_stage;
    let first_prefix = if second.enabled { "第一段的 " } else { "" };
    let first_set = check_stage_names(&settings.first_stage, config, first_prefix)?;
    if second.enabled {
        let second_set = check_stage_names(&second.stage, config, SECOND_STAGE)?;
        if !first_set.can_combine_with(second_set) {
            return Err(format!(
                "第二段的模型組合「{}」不能和第一段的「{}」搭配。",
                second_set.name, first_set.name
            ));
        }
        check_final_size(settings.width, settings.height, second.upscale)?;
    }
    Ok(())
}

fn check_stage_names<'a>(
    stage: &StageSettings,
    config: &'a Config,
    prefix: &str,
) -> Result<&'a ModelSet, String> {
    let set = find_model_set(&stage.model_set_id, config)
        .map_err(|problem| format!("{}{problem}", prefix.trim_end()))?;
    for (label, name, list) in [
        ("sampler", &stage.sampler, &config.samplers),
        ("scheduler", &stage.scheduler, &config.schedulers),
    ] {
        if !list.contains(name) {
            return Err(format!("{prefix}{label}「{name}」不在設定檔的清單裡。"));
        }
    }
    Ok(set)
}

pub fn find_model_set<'a>(id: &str, config: &'a Config) -> Result<&'a ModelSet, String> {
    let set = config.model_sets.iter().find(|set| set.id == id);
    set.ok_or_else(|| format!("模型組合「{id}」已從設定檔移除。"))
}

fn check_final_size(width: u32, height: u32, upscale: Upscale) -> Result<(), String> {
    let final_width = f64::from(width) * upscale.factor();
    let final_height = f64::from(height) * upscale.factor();
    if final_width * final_height <= f64::from(limits::MAX_FINAL_PIXELS) {
        return Ok(());
    }
    Err(format!(
        "最後的尺寸是 {final_width} × {final_height}，超過上限（寬乘高 5,242,880 像素，相當於 2048 × 2560）。請降低放大倍率、寬或高。"
    ))
}

/// The user prompt, ready to be expanded.
pub fn prepare_prompt(
    settings: &BatchSettings,
    wildcards: &dyn WildcardSource,
) -> Result<Template, String> {
    template::prepare(&settings.user_prompt, settings.dynamic_prompts, wildcards)
        .map_err(|error| format!("使用者提示詞第 {} 個字：{error}。", error.position + 1))
}

/// The LoRAs that are applied for sure, for each stage.
pub fn enabled_loras(menus: &StageMenus) -> [Vec<&str>; 2] {
    [names_in(&menus.first), names_in(&menus.second)]
}

fn names_in(menus: &[LoraMenu]) -> Vec<&str> {
    let items = menus.iter().flat_map(|menu| &menu.items);
    let enabled = items.filter(|item| item.enabled);
    enabled.map(|item| item.lora.as_str()).collect()
}

pub fn recorded_loras(record: &ImageRecord) -> [Vec<&str>; 2] {
    let second = record
        .second_stage
        .iter()
        .flat_map(|second| &second.stage.loras);
    [
        record
            .first_stage
            .loras
            .iter()
            .map(|lora| lora.lora.as_str())
            .collect(),
        second.map(|lora| lora.lora.as_str()).collect(),
    ]
}

/// Refuses a LoRA outside of the allowed folders in any item, also in one that is off, because a
/// draw can choose it. One without a file is never drawn.
pub fn check_all_items(menus: &StageMenus, folders: &LoraFolders) -> Result<(), String> {
    let items = menus.first.iter().chain(&menus.second);
    for item in items.flat_map(|menu| &menu.items) {
        if let Err(
            error @ (LoraFolderError::Excluded { .. }
            | LoraFolderError::OutsideLoraDirs { .. }
            | LoraFolderError::NotLocal { .. }),
        ) = folders.check(&item.lora)
        {
            return Err(error.to_string());
        }
    }
    Ok(())
}

/// A menu file that is older than the ranges, or that was edited by hand, can have any number.
pub fn check_menu_numbers(menus: &StageMenus) -> Result<(), String> {
    for menu in menus.first.iter().chain(&menus.second) {
        check_ranges(&menu.draw, &menu.items)
            .map_err(|problem| format!("無法套用選單「{}」：{problem}", menu.name))?;
    }
    Ok(())
}

/// Refuses early. `CheckedLoras` checks again before every image.
pub fn check_loras(
    loras_of_stages: [Vec<&str>; 2],
    has_two_stages: bool,
    folders: &LoraFolders,
) -> Result<(), String> {
    let mut problems = Vec::new();
    for (loras, stage) in loras_of_stages.into_iter().zip(["第一段", "第二段"]) {
        let mut missing: Vec<String> = Vec::new();
        for lora in loras {
            match folders.check(lora) {
                Ok(()) => {}
                Err(LoraFolderError::NotFound { name }) => {
                    if !missing.contains(&name) {
                        missing.push(name);
                    }
                }
                Err(error) => return Err(error.to_string()),
            }
        }
        if !missing.is_empty() {
            let prefix = if has_two_stages { stage } else { "" };
            problems.push(format!("{prefix}{}", MissingLoras(missing)));
        }
    }
    if problems.is_empty() {
        Ok(())
    } else {
        Err(problems.concat())
    }
}
