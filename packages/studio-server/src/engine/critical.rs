use crate::config::Thresholds;
use crate::monitor::Memory;

const MAX_LOW_RAM_SAMPLES: u32 = 5;

/// Decides when low memory ends the engine.
#[derive(Default)]
pub struct CriticalValues {
    low_ram_samples: u32,
}

impl CriticalValues {
    /// Returns the reason when the engine must end.
    pub fn add(&mut self, memory: &Memory, thresholds: &Thresholds) -> Option<String> {
        let commit = memory.available_commit_mib;
        let critical_commit = thresholds.critical_commit_mib;
        // One sample is enough, because decoding a large image can use up the commit in two seconds.
        if commit < critical_commit {
            tracing::error!("available commit is {commit} MiB, below {critical_commit} MiB");
            return Some(format!(
                "可用 commit 只剩 {commit} MiB，低於危急值 {critical_commit} MiB，所以結束引擎"
            ));
        }

        let ram = memory.available_ram_mib;
        let critical_ram = thresholds.critical_ram_mib;
        if ram >= critical_ram {
            self.low_ram_samples = 0;
            return None;
        }
        self.low_ram_samples += 1;
        if self.low_ram_samples < MAX_LOW_RAM_SAMPLES {
            return None;
        }
        tracing::error!("available RAM is {ram} MiB, below {critical_ram} MiB for too long");
        Some(format!(
            "可用 RAM 連續 {MAX_LOW_RAM_SAMPLES} 次低於危急值 {critical_ram} MiB，最後一次是 {ram} MiB，所以結束引擎"
        ))
    }
}
