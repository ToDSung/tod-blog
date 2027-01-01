use std::fmt;
use std::ops::RangeInclusive;

use super::apply::shown_name;
use super::menu::{DrawSettings, LoraMenuItem};

/// For a weight and for a multiplier, so their product stays in the -100 to 100 of ComfyUI.
const RANGE: RangeInclusive<f64> = -10.0..=10.0;

/// Names the number of the menu that is out of range.
#[derive(Debug, PartialEq)]
pub struct NumberOutOfRange {
    label: String,
}

impl fmt::Display for NumberOutOfRange {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (min, max) = (RANGE.start(), RANGE.end());
        write!(f, "{}要是 {min} 到 {max} 之間的數字。", self.label)
    }
}

impl std::error::Error for NumberOutOfRange {}

pub fn check_ranges(draw: &DrawSettings, items: &[LoraMenuItem]) -> Result<(), NumberOutOfRange> {
    for item in items {
        if !RANGE.contains(&item.weight) {
            let label = format!("LoRA「{}」的權重", shown_name(&item.lora));
            return Err(NumberOutOfRange { label });
        }
    }
    for (label, multiplier) in [
        ("權重倍率下限", draw.min_multiplier),
        ("權重倍率上限", draw.max_multiplier),
    ] {
        if !RANGE.contains(&multiplier) {
            let label = label.to_string();
            return Err(NumberOutOfRange { label });
        }
    }
    Ok(())
}
