use rand::rngs::ChaCha12Rng;
use rand::{Rng, SeedableRng};

/// Uses only the raw ChaCha output, because `rand` may change how its range methods use it.
pub struct SeededRandom(ChaCha12Rng);

impl SeededRandom {
    pub fn new(seed: u64) -> Self {
        let mut key = [0; 32];
        key[..8].copy_from_slice(&seed.to_le_bytes());
        Self(ChaCha12Rng::from_seed(key))
    }

    /// From 0 up to, but not including, `length`.
    pub fn index(&mut self, length: usize) -> usize {
        ((u128::from(self.0.next_u64()) * length as u128) >> 64) as usize
    }

    /// From 0 up to, but not including, 1.
    pub fn fraction(&mut self) -> f64 {
        const STEPS: u64 = 1 << 53;
        (self.0.next_u64() % STEPS) as f64 / STEPS as f64
    }
}
