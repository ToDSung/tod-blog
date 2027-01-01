mod failures;
mod logging;
mod sampling;
mod system_reader;

pub use logging::{Activity, start_logging};
pub use sampling::start_reading;
pub use system_reader::{NvmlReader, WindowsMemoryReader};

use std::fmt;
use std::time::Duration;

use serde::Serialize;
use tokio::sync::watch;
use tokio::time::Instant;

use failures::Failures;

/// Values are read every second, so older ones mean that reading hangs or has stopped.
const MAX_AGE: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, PartialEq)]
pub struct Memory {
    pub read_at: Instant,
    pub available_ram_mib: u64,
    pub available_commit_mib: u64,
}

/// A value is `None` when this GPU does not report it.
#[derive(Debug, Clone, PartialEq)]
pub struct Gpu {
    pub read_at: Instant,
    pub available_vram_mib: Option<u64>,
    pub total_vram_mib: Option<u64>,
    pub usage_percent: Option<u32>,
    pub temperature_c: Option<u32>,
}

/// The error says why there are no values.
pub type MemorySample = Result<Memory, String>;
pub type GpuSample = Result<Gpu, String>;

pub trait MemoryReader: Send + Sync {
    fn read(&self) -> MemorySample;
}

pub trait GpuReader: Send {
    /// May block for any time: it runs on its own thread.
    fn read(&mut self) -> GpuSample;
}

/// The latest values. Values that are too old are returned as an error.
#[derive(Clone)]
pub struct Readings {
    memory: watch::Receiver<MemorySample>,
    gpu: watch::Receiver<GpuSample>,
}

impl Readings {
    pub fn memory(&self) -> MemorySample {
        let memory = self.memory.borrow().clone()?;
        check_age(memory.read_at)?;
        Ok(memory)
    }

    pub fn gpu(&self) -> GpuSample {
        let gpu = self.gpu.borrow().clone()?;
        check_age(gpu.read_at)?;
        Ok(gpu)
    }
}

fn check_age(read_at: Instant) -> Result<(), String> {
    let age = read_at.elapsed();
    if age > MAX_AGE {
        return Err(format!("the last values are {} s old", age.as_secs()));
    }
    Ok(())
}

/// Memory and GPU values side by side, for the log and for `--print-resources`.
#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    available_ram_mib: Option<u64>,
    available_commit_mib: Option<u64>,
    available_vram_mib: Option<u64>,
    total_vram_mib: Option<u64>,
    gpu_usage_percent: Option<u32>,
    gpu_temperature_c: Option<u32>,
}

impl Summary {
    fn new(memory: MemorySample, gpu: GpuSample, failures: &mut Failures) -> Self {
        let mut summary = Self::default();
        if let Some(memory) = failures.check("current RAM and commit", memory) {
            summary.available_ram_mib = Some(memory.available_ram_mib);
            summary.available_commit_mib = Some(memory.available_commit_mib);
        }
        if let Some(gpu) = failures.check("the GPU", gpu) {
            summary.available_vram_mib = gpu.available_vram_mib;
            summary.total_vram_mib = gpu.total_vram_mib;
            summary.gpu_usage_percent = gpu.usage_percent;
            summary.gpu_temperature_c = gpu.temperature_c;
        }
        summary
    }
}

impl fmt::Display for Summary {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mib = |value| with_unit(value, "MiB");
        writeln!(f, "Available RAM: {}", mib(self.available_ram_mib))?;
        writeln!(f, "Available commit: {}", mib(self.available_commit_mib))?;
        writeln!(f, "Available VRAM: {}", mib(self.available_vram_mib))?;
        writeln!(f, "Total VRAM: {}", mib(self.total_vram_mib))?;
        writeln!(f, "GPU usage: {}", with_unit(self.gpu_usage_percent, "%"))?;
        write!(
            f,
            "GPU temperature: {}",
            with_unit(self.gpu_temperature_c, "°C")
        )
    }
}

fn with_unit(value: Option<impl fmt::Display>, unit: &str) -> String {
    match value {
        Some(value) => format!("{value} {unit}"),
        None => "not available".to_string(),
    }
}

/// Reads everything a single time, for `--print-resources`.
pub fn read_once() -> Summary {
    Summary::new(
        WindowsMemoryReader.read(),
        NvmlReader::default().read(),
        &mut Failures::default(),
    )
}

#[cfg(test)]
mod tests {
    use tokio::time;

    use super::*;

    #[test]
    fn display_has_units_and_names_missing_values() {
        let summary = Summary {
            available_ram_mib: Some(1),
            available_commit_mib: Some(2),
            gpu_usage_percent: Some(3),
            gpu_temperature_c: Some(4),
            ..Summary::default()
        };

        let expected = [
            "Available RAM: 1 MiB",
            "Available commit: 2 MiB",
            "Available VRAM: not available",
            "Total VRAM: not available",
            "GPU usage: 3 %",
            "GPU temperature: 4 °C",
        ];
        assert_eq!(summary.to_string(), expected.join("\n"));
    }

    #[tokio::test(start_paused = true)]
    async fn values_that_are_too_old_become_an_error() {
        let memory = Memory {
            read_at: Instant::now(),
            available_ram_mib: 1,
            available_commit_mib: 2,
        };
        let gpu = Gpu {
            read_at: Instant::now(),
            available_vram_mib: Some(3),
            total_vram_mib: Some(4),
            usage_percent: Some(5),
            temperature_c: Some(6),
        };
        // The senders are gone, as after a task or thread that has ended.
        let readings = Readings {
            memory: watch::channel(Ok(memory.clone())).1,
            gpu: watch::channel(Ok(gpu.clone())).1,
        };

        time::advance(MAX_AGE).await;
        assert_eq!(readings.memory(), Ok(memory));
        assert_eq!(readings.gpu(), Ok(gpu));

        time::advance(Duration::from_secs(1)).await;
        let too_old = "the last values are 4 s old".to_string();
        assert_eq!(readings.memory(), Err(too_old.clone()));
        assert_eq!(readings.gpu(), Err(too_old));
    }
}
