use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum Seed {
    Random,
    Fixed { value: SeedValue },
}

impl Seed {
    pub fn value(self) -> SeedValue {
        match self {
            Seed::Random => SeedValue::random(),
            Seed::Fixed { value } => value,
        }
    }
}

/// At most `MAX`, the largest seed that the UI accepts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "u64", into = "u64")]
pub struct SeedValue(u64);

impl SeedValue {
    /// JavaScript is exact up to 2^53 - 1, and the 100 images of a prompt count up from the seed.
    pub const MAX: u64 = (1 << 53) - 1 - 99;

    pub fn random() -> Self {
        Self(rand::random_range(0..=Self::MAX))
    }

    pub fn get(self) -> u64 {
        self.0
    }

    /// The sampling seed of one image of a prompt. Continues at 0 after `MAX`, so that the
    /// seed of every record is also a valid setting.
    pub fn for_image(self, image_index: u32) -> Self {
        Self((self.0 + u64::from(image_index)) % (Self::MAX + 1))
    }
}

impl From<SeedValue> for u64 {
    fn from(seed: SeedValue) -> u64 {
        seed.0
    }
}

impl TryFrom<u64> for SeedValue {
    type Error = String;

    fn try_from(value: u64) -> Result<Self, String> {
        if value <= Self::MAX {
            Ok(Self(value))
        } else {
            Err(format!("a seed must be at most {}", Self::MAX))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_seeds_that_the_ui_accepts_are_valid() {
        // `MAX_SEED` in packages/studio/components/SeedField.tsx.
        let largest = 9_007_199_254_740_892_u64;

        assert_eq!(
            SeedValue::try_from(largest).map(SeedValue::get),
            Ok(largest)
        );
        assert!(SeedValue::try_from(largest + 1).is_err());
        assert!(serde_json::from_str::<SeedValue>("9007199254740892").is_ok());
        assert!(serde_json::from_str::<SeedValue>("9007199254740893").is_err());
    }

    #[test]
    fn images_count_up_and_stay_valid() {
        let seed = |value| SeedValue::try_from(value).unwrap();

        assert_eq!(seed(7).for_image(0), seed(7));
        assert_eq!(seed(7).for_image(3), seed(10));
        assert_eq!(seed(SeedValue::MAX).for_image(2), seed(1));
    }

    #[test]
    fn random_seeds_are_valid_and_differ() {
        let seeds: Vec<u64> = (0..1000).map(|_| SeedValue::random().get()).collect();

        assert!(seeds.iter().all(|seed| *seed <= SeedValue::MAX));
        assert!(seeds.iter().any(|seed| *seed != seeds[0]));
    }
}
