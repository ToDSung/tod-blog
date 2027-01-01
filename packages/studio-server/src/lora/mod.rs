use serde::{Deserialize, Serialize};

/// One LoRA as it is applied to one image.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AppliedLora {
    /// Path relative to the ComfyUI loras root.
    pub name: String,
    /// Final weight, after any random multiplier.
    pub strength: f64,
}
