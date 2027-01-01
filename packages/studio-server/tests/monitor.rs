use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use serde_json::Value;
use studio_server::monitor::{
    self, Activity, Gpu, GpuReader, GpuSample, Memory, MemoryReader, MemorySample,
    WindowsMemoryReader,
};
use studio_server::store::ResourceLog;
use tokio::sync::watch;
use tokio::time::{self, Instant};

/// Reports the number of calls as the available RAM, and panics in the calls of `panics`.
#[derive(Default)]
struct CountingReader {
    calls: AtomicU64,
    panics: Vec<u64>,
}

impl MemoryReader for CountingReader {
    fn read(&self) -> MemorySample {
        let call = self.calls.fetch_add(1, Ordering::Relaxed) + 1;
        if self.panics.contains(&call) {
            panic!("this panic belongs to the test");
        }
        Ok(Memory {
            read_at: Instant::now(),
            available_ram_mib: call,
            available_commit_mib: 0,
        })
    }
}

struct NoGpu;

impl GpuReader for NoGpu {
    fn read(&mut self) -> GpuSample {
        Err("no GPU".to_string())
    }
}

/// Hangs from the second call on, until the sender of `release` is dropped.
struct HangingGpu {
    first_call: bool,
    release: mpsc::Receiver<()>,
}

impl GpuReader for HangingGpu {
    fn read(&mut self) -> GpuSample {
        if !self.first_call {
            let _ = self.release.recv();
        }
        self.first_call = false;
        Ok(Gpu {
            read_at: Instant::now(),
            available_vram_mib: Some(1),
            total_vram_mib: Some(2),
            usage_percent: Some(3),
            temperature_c: Some(4),
        })
    }
}

fn activity_channel() -> (watch::Sender<Activity>, watch::Receiver<Activity>) {
    watch::channel(Activity {
        engine_state: "stopped".to_string(),
        running_batch: None,
    })
}

fn records(data_dir: &Path) -> Vec<Value> {
    let mut paths: Vec<_> = fs::read_dir(data_dir.join("logs"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    paths.sort();
    let text: String = paths
        .iter()
        .map(|path| fs::read_to_string(path).unwrap())
        .collect();
    text.lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

#[tokio::test(start_paused = true)]
async fn every_memory_sample_is_handed_over_once_a_second() {
    let (sender, samples) = mpsc::channel();
    let start = Instant::now();
    let readings = monitor::start_reading(CountingReader::default(), NoGpu, move |sample| {
        let ram = sample.as_ref().unwrap().available_ram_mib;
        sender.send((ram, start.elapsed().as_secs())).unwrap();
    })
    .await;

    // Nobody looks at the readings in the meantime, like a consumer that is busy.
    time::sleep_until(start + Duration::from_millis(9_500)).await;

    let samples: Vec<(u64, u64)> = samples.try_iter().collect();
    let expected: Vec<(u64, u64)> = (1..=10).map(|call| (call, call - 1)).collect();
    assert_eq!(samples, expected);
    assert_eq!(readings.memory().unwrap().available_ram_mib, 10);
}

#[tokio::test(start_paused = true)]
async fn a_record_with_the_current_activity_is_written_every_5_seconds() {
    let data_dir = tempfile::tempdir().unwrap();
    let (activity_sender, activity) = activity_channel();
    let readings = monitor::start_reading(CountingReader::default(), NoGpu, |_| {}).await;
    monitor::start_logging(ResourceLog::new(data_dir.path()), readings, activity);

    time::sleep(Duration::from_millis(4_500)).await;
    assert_eq!(records(data_dir.path()).len(), 1);

    activity_sender.send_replace(Activity {
        engine_state: "running".to_string(),
        running_batch: Some("batch-1".to_string()),
    });
    time::sleep(Duration::from_millis(6_000)).await;

    let records = records(data_dir.path());
    assert_eq!(records.len(), 3);
    assert_eq!(records[0]["engineState"], "stopped");
    assert_eq!(records[1]["engineState"], "running");
    assert_eq!(records[1]["runningBatch"], "batch-1");
    let ram = |index: usize| records[index]["availableRamMib"].as_u64().unwrap();
    assert!(ram(1) >= ram(0) + 4);
}

#[tokio::test(start_paused = true)]
async fn logging_continues_after_a_failed_write() {
    let data_dir = tempfile::tempdir().unwrap();
    let logs_path = data_dir.path().join("logs");
    fs::write(&logs_path, "a file in place of the folder").unwrap();
    let (_activity_sender, activity) = activity_channel();
    let readings = monitor::start_reading(CountingReader::default(), NoGpu, |_| {}).await;
    monitor::start_logging(ResourceLog::new(data_dir.path()), readings, activity);
    time::sleep(Duration::from_millis(500)).await;

    fs::remove_file(&logs_path).unwrap();
    time::sleep(Duration::from_secs(5)).await;

    assert_eq!(records(data_dir.path()).len(), 1);
}

#[tokio::test(start_paused = true)]
async fn a_gpu_that_hangs_does_not_stop_the_memory_readings() {
    let data_dir = tempfile::tempdir().unwrap();
    let (_activity_sender, activity) = activity_channel();
    let (_release_sender, release) = mpsc::channel();
    let gpu_reader = HangingGpu {
        first_call: true,
        release,
    };
    let readings = monitor::start_reading(CountingReader::default(), gpu_reader, |_| {}).await;
    // The GPU has a real thread, and blocking this one keeps the paused clock from moving on.
    for _ in 0..1_000 {
        if readings.gpu().is_ok() {
            break;
        }
        thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(readings.gpu().unwrap().available_vram_mib, Some(1));
    let ram_before = readings.memory().unwrap().available_ram_mib;

    time::sleep(Duration::from_secs(10)).await;
    monitor::start_logging(
        ResourceLog::new(data_dir.path()),
        readings.clone(),
        activity,
    );
    time::sleep(Duration::from_millis(500)).await;

    let error = readings.gpu().unwrap_err();
    assert!(error.contains("old"), "{error}");
    let ram = readings.memory().unwrap().available_ram_mib;
    assert!(ram >= ram_before + 10, "{ram} after {ram_before}");
    let record = records(data_dir.path()).remove(0);
    assert!(record["availableRamMib"].is_u64(), "{record}");
    for name in [
        "availableVramMib",
        "totalVramMib",
        "gpuUsagePercent",
        "gpuTemperatureC",
    ] {
        assert_eq!(record[name], Value::Null, "{name}");
    }
}

#[tokio::test(start_paused = true)]
async fn a_memory_reader_that_panics_gives_an_error_and_is_called_again() {
    let data_dir = tempfile::tempdir().unwrap();
    let (_activity_sender, activity) = activity_channel();
    let (sender, samples) = mpsc::channel();
    let reader = CountingReader {
        panics: (5..=8).collect(),
        ..CountingReader::default()
    };
    let start = Instant::now();
    let readings = monitor::start_reading(reader, NoGpu, move |sample| {
        sender.send(sample.is_ok()).unwrap();
    })
    .await;

    time::sleep_until(start + Duration::from_millis(5_500)).await;
    let error = readings.memory().unwrap_err();
    assert!(error.contains("panic"), "{error}");
    monitor::start_logging(
        ResourceLog::new(data_dir.path()),
        readings.clone(),
        activity,
    );

    time::sleep_until(start + Duration::from_millis(9_500)).await;
    assert_eq!(readings.memory().unwrap().available_ram_mib, 10);
    assert_eq!(records(data_dir.path())[0]["availableRamMib"], Value::Null);
    let samples: Vec<bool> = samples.try_iter().collect();
    let expected: Vec<bool> = (1..=10).map(|call| !(5..=8).contains(&call)).collect();
    assert_eq!(samples, expected);
}

#[tokio::test]
async fn missing_gpu_leaves_the_memory_values() {
    let readings = monitor::start_reading(WindowsMemoryReader, NoGpu, |_| {}).await;

    let memory = readings.memory().unwrap();
    assert!(memory.available_ram_mib > 0);
    assert!(memory.available_commit_mib > 0);
    assert_eq!(readings.gpu(), Err("no GPU".to_string()));
}
