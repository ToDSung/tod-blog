use std::ops::RangeInclusive;

/// Of the width and the height of the first stage.
pub const SIDE: RangeInclusive<u32> = 256..=2048;
/// Z-Image shrinks the picture 8 times and then joins 2 by 2 cells.
pub const SIDE_MULTIPLE: u32 = 16;
pub const STEPS: RangeInclusive<u32> = 1..=100;
pub const CFG: RangeInclusive<f64> = 0.0..=100.0;
pub const IMAGES_PER_PROMPT: RangeInclusive<u32> = 1..=100;
/// Of two stages together. The largest size that was drawn on the real GPU (FR-10.2).
pub const MAX_FINAL_PIXELS: u32 = 2048 * 2560;

pub fn is_valid_side(side: u32) -> bool {
    SIDE.contains(&side) && side.is_multiple_of(SIDE_MULTIPLE)
}
