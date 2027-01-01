use std::time::Duration;

use tokio::sync::{mpsc, watch};
use tokio::time::Instant;

use crate::config::Thresholds;
use crate::monitor::MemorySample;

/// How long the values must stay above the warning values before the queue continues.
const RECOVERY_TIME: Duration = Duration::from_secs(10);

/// Whether the queue must wait because of low memory (FR-6.3).
#[derive(Debug, PartialEq)]
enum WarningLevel {
    Normal,
    Low,
    Recovering { since: Instant },
}

impl WarningLevel {
    fn after(self, sample: &MemorySample, thresholds: &Thresholds) -> Self {
        let Ok(memory) = sample else {
            // Without a value, the recovery is not sure, so it starts again.
            return match self {
                WarningLevel::Normal => WarningLevel::Normal,
                _ => WarningLevel::Low,
            };
        };
        let is_low = memory.available_ram_mib < thresholds.warning_ram_mib
            || memory.available_commit_mib < thresholds.warning_commit_mib;
        match self {
            _ if is_low => WarningLevel::Low,
            WarningLevel::Normal => WarningLevel::Normal,
            WarningLevel::Low => WarningLevel::Recovering {
                since: memory.read_at,
            },
            WarningLevel::Recovering { since } if memory.read_at - since >= RECOVERY_TIME => {
                WarningLevel::Normal
            }
            WarningLevel::Recovering { since } => WarningLevel::Recovering { since },
        }
    }
}

/// Follows every sample, also during a job, so that a short drop counts for the next one.
pub fn watch_memory(
    mut samples: mpsc::UnboundedReceiver<MemorySample>,
    thresholds: Thresholds,
) -> watch::Receiver<bool> {
    let (sender, is_low) = watch::channel(false);
    tokio::spawn(async move {
        let mut level = WarningLevel::Normal;
        while let Some(sample) = samples.recv().await {
            level = level.after(&sample, &thresholds);
            let is_low_now = level != WarningLevel::Normal;
            sender.send_if_modified(|is_low| {
                let is_changed = *is_low != is_low_now;
                *is_low = is_low_now;
                is_changed
            });
        }
    });
    is_low
}
