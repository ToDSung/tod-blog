use std::io;

use nvml_wrapper::Nvml;
use nvml_wrapper::enum_wrappers::device::TemperatureSensor;
use tokio::time::Instant;
use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

use super::{Failures, Gpu, GpuReader, GpuSample, Memory, MemoryReader, MemorySample};

const MIB: u64 = 1024 * 1024;

pub struct WindowsMemoryReader;

impl MemoryReader for WindowsMemoryReader {
    fn read(&self) -> MemorySample {
        let read_at = Instant::now();
        let status = memory_status().map_err(|error| error.to_string())?;
        Ok(Memory {
            read_at,
            available_ram_mib: status.ullAvailPhys / MIB,
            available_commit_mib: status.ullAvailPageFile / MIB,
        })
    }
}

fn memory_status() -> io::Result<MEMORYSTATUSEX> {
    let mut status = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: the pointer is valid, and `dwLength` holds the size of the struct.
    let succeeded = unsafe { GlobalMemoryStatusEx(&mut status) };
    if succeeded == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(status)
}

/// Reads the first NVIDIA GPU. Without one, every read is an error.
#[derive(Default)]
pub struct NvmlReader {
    nvml: Option<Nvml>,
    failures: Failures,
}

impl GpuReader for NvmlReader {
    fn read(&mut self) -> GpuSample {
        let read_at = Instant::now();
        let nvml = match self.nvml.take() {
            Some(nvml) => nvml,
            None => Nvml::init().map_err(|error| error.to_string())?,
        };
        let nvml = self.nvml.insert(nvml);
        let gpu = nvml.device_by_index(0).map_err(|error| error.to_string())?;

        let failures = &mut self.failures;
        let memory = failures.check("VRAM", gpu.memory_info());
        let usage = failures.check("GPU usage", gpu.utilization_rates());
        let temperature = gpu.temperature(TemperatureSensor::Gpu);
        Ok(Gpu {
            read_at,
            available_vram_mib: memory.as_ref().map(|memory| memory.free / MIB),
            total_vram_mib: memory.as_ref().map(|memory| memory.total / MIB),
            usage_percent: usage.map(|usage| usage.gpu),
            temperature_c: failures.check("GPU temperature", temperature),
        })
    }
}
