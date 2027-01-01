use std::sync::Arc;
use std::thread;
use std::time::Duration;

use tokio::sync::watch;
use tokio::task;
use tokio::time::{self, MissedTickBehavior};

use super::{Failures, GpuReader, GpuSample, MemoryReader, MemorySample, Readings};

const READ_INTERVAL: Duration = Duration::from_secs(1);
const FIRST_GPU_TIMEOUT: Duration = Duration::from_secs(2);

/// Starts reading every second, and returns after the first values.
///
/// `on_memory_sample` gets every sample, failed ones included, before `Readings` shows it.
/// It must return quickly, because the next sample waits for it.
pub async fn start_reading(
    memory_reader: impl MemoryReader + 'static,
    gpu_reader: impl GpuReader + 'static,
    on_memory_sample: impl FnMut(&MemorySample) + Send + 'static,
) -> Readings {
    let not_read_yet = "nothing was read yet".to_string();
    let (memory_sender, mut memory) = watch::channel(Err(not_read_yet.clone()));
    let (gpu_sender, mut gpu) = watch::channel(Err(not_read_yet));
    tokio::spawn(read_memory(memory_reader, on_memory_sample, memory_sender));
    thread::spawn(move || read_gpu(gpu_reader, gpu_sender));

    // Without a first value, `Readings` returns the error that the channels start with.
    let _ = memory.changed().await;
    let _ = time::timeout(FIRST_GPU_TIMEOUT, gpu.changed()).await;
    Readings { memory, gpu }
}

async fn read_memory(
    reader: impl MemoryReader + 'static,
    mut on_sample: impl FnMut(&MemorySample),
    sender: watch::Sender<MemorySample>,
) {
    let reader = Arc::new(reader);
    let mut failures = Failures::default();
    let mut ticks = time::interval(READ_INTERVAL);
    ticks.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        ticks.tick().await;
        let reader = reader.clone();
        let sample = match task::spawn_blocking(move || reader.read()).await {
            Ok(sample) => sample,
            Err(panic) => Err(panic.to_string()),
        };
        failures.check("RAM and commit", sample.as_ref());
        on_sample(&sample);
        let _previous = sender.send_replace(sample);
    }
}

/// Runs on a plain thread, because tokio waits for its own threads at the end, also for one that hangs.
fn read_gpu(mut reader: impl GpuReader, sender: watch::Sender<GpuSample>) {
    while !sender.is_closed() {
        let _previous = sender.send_replace(reader.read());
        thread::sleep(READ_INTERVAL);
    }
}
