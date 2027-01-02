use serde::{Deserialize, Serialize};

use crate::config::{ModelSet, Thresholds};
use crate::monitor::{GpuSample, MemorySample};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelSetView {
    id: String,
    name: String,
    text_encoder: String,
    vae: String,
    defaults: ModelSetDefaultsView,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModelSetDefaultsView {
    width: u32,
    height: u32,
    steps: u32,
    cfg: f64,
    sampler: String,
    scheduler: String,
}

impl ModelSetView {
    pub fn new(set: &ModelSet) -> Self {
        let defaults = &set.defaults;
        Self {
            id: set.id.clone(),
            name: set.name.clone(),
            text_encoder: set.text_encoder.clone(),
            vae: set.vae.clone(),
            defaults: ModelSetDefaultsView {
                width: defaults.width,
                height: defaults.height,
                steps: defaults.steps,
                cfg: defaults.cfg,
                sampler: defaults.sampler.clone(),
                scheduler: defaults.scheduler.clone(),
            },
        }
    }
}

/// A value is `None` when it could not be read.
#[derive(Serialize, Deserialize)]
pub struct ResourcesView {
    ram: GuardedMemory,
    commit: GuardedMemory,
    vram: Vram,
    gpu: GpuView,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GuardedMemory {
    available_mib: Option<u64>,
    warn_below_mib: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Vram {
    available_mib: Option<u64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GpuView {
    usage_percent: Option<u32>,
    temperature_c: Option<u32>,
}

impl ResourcesView {
    pub fn new(memory: MemorySample, gpu: GpuSample, thresholds: &Thresholds) -> Self {
        let memory = memory.ok();
        let gpu = gpu.ok();
        Self {
            ram: GuardedMemory {
                available_mib: memory.as_ref().map(|memory| memory.available_ram_mib),
                warn_below_mib: thresholds.warning_ram_mib,
            },
            commit: GuardedMemory {
                available_mib: memory.as_ref().map(|memory| memory.available_commit_mib),
                warn_below_mib: thresholds.warning_commit_mib,
            },
            vram: Vram {
                available_mib: gpu.as_ref().and_then(|gpu| gpu.available_vram_mib),
            },
            gpu: GpuView {
                usage_percent: gpu.as_ref().and_then(|gpu| gpu.usage_percent),
                temperature_c: gpu.as_ref().and_then(|gpu| gpu.temperature_c),
            },
        }
    }
}
