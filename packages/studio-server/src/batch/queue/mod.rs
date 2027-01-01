//! Everything that a batch does between the click of the user and the finished image.
//!
//! - `edit`, `menus` and `prompts`: what the user changes.
//! - `deletion`: what the user deletes for good.
//! - `submit` and `history`: how a batch gets into the queue and out of it.
//! - `worker`: takes the first batch in the queue and does one piece of work at a time.

mod activity;
mod checks;
mod clients;
mod data;
mod deletion;
mod edit;
mod engines;
mod error;
mod history;
mod menus;
mod plan;
mod prompts;
mod results;
mod snapshot;
mod submit;
mod warning;
mod worker;

pub use clients::{Clients, EngineClients};
pub use error::{ErrorKind, QueueError};
pub use history::Restored;
pub use prompts::PromptPreview;
pub use snapshot::Snapshot;
pub use submit::Work;

use std::io;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use tokio::sync::{mpsc, watch};
use tokio::task;

use crate::config::Config;
use crate::engine::EngineManager;
use crate::lora::LoraFolders;
use crate::monitor::MemorySample;
use crate::store::{PromptFiles, ReferenceStore};
use crate::template::WildcardFiles;
use data::Data;

/// The batches, their images, the menus and the queue. A change of several of them is one step.
///
/// The functions that are not async write to the disk, so call them on a blocking thread.
#[derive(Clone)]
pub struct BatchQueue {
    shared: Arc<Shared>,
}

struct Shared {
    config: Config,
    engine: EngineManager,
    lora_folders: LoraFolders,
    wildcards: WildcardFiles,
    references: ReferenceStore,
    prompt_files: PromptFiles,
    /// Never held across an await.
    data: Mutex<Data>,
    /// Requests of the user to start, retry or stop an engine. The worker uses no engine in the
    /// meantime. Outside of the lock, so that a slow disk cannot delay a stop.
    engine_requests: AtomicU32,
    /// Counts the changes of `data`.
    changes: watch::Sender<u64>,
    is_memory_low: watch::Receiver<bool>,
}

/// The time in milliseconds, so that the numbers also grow from one start of the server to the next.
fn first_revision() -> u64 {
    let since_1970 = SystemTime::now().duration_since(UNIX_EPOCH);
    since_1970.map_or(0, |duration| duration.as_millis() as u64)
}

impl BatchQueue {
    /// Opens the stores and starts the worker. `memory_samples` are all samples of
    /// `monitor::start_reading`. Fails only when a data folder is unusable.
    pub fn start(
        config: Config,
        engine: EngineManager,
        clients: impl Clients,
        memory_samples: mpsc::UnboundedReceiver<MemorySample>,
    ) -> io::Result<Self> {
        let lora_folders =
            LoraFolders::new(config.lora_dirs.clone(), config.lora_exclude_dirs.clone());
        // The list stays empty until the user repairs the folders and scans again.
        let loras = lora_folders.scan().unwrap_or_else(|error| {
            tracing::error!("cannot list the LoRAs: {error}");
            Default::default()
        });
        let queue = Self {
            shared: Arc::new(Shared {
                data: Mutex::new(Data::open(&config.data_dir, loras)?),
                references: ReferenceStore::open(&config.data_dir)?,
                prompt_files: PromptFiles::new(config.prompt_file_dirs.clone()),
                wildcards: WildcardFiles::new(config.wildcard_dirs.clone()),
                lora_folders,
                is_memory_low: warning::watch_memory(memory_samples, config.thresholds.clone()),
                engine_requests: AtomicU32::new(0),
                changes: watch::Sender::new(first_revision()),
                engine,
                config,
            }),
        };
        tokio::spawn(worker::work(queue.clone(), clients));
        Ok(queue)
    }

    /// Changes with every change of `snapshot`.
    pub fn subscribe(&self) -> watch::Receiver<u64> {
        self.shared.changes.subscribe()
    }

    /// Grows with every change. Read it before the data, which then has every change up to it.
    pub fn revision(&self) -> u64 {
        *self.shared.changes.borrow()
    }

    fn lock(&self) -> MutexGuard<'_, Data> {
        self.shared.data.lock().unwrap()
    }

    fn has_engine_request(&self) -> bool {
        self.shared.engine_requests.load(Ordering::SeqCst) > 0
    }

    /// Tells everyone about the change, unless it failed.
    fn change<T>(
        &self,
        change: impl FnOnce(&mut Data) -> Result<T, QueueError>,
    ) -> Result<T, QueueError> {
        let result = change(&mut self.lock());
        if result.is_ok() {
            self.shared.changes.send_modify(|count| *count += 1);
        }
        result
    }

    /// For async callers, because a slow disk must not block the threads of other tasks.
    pub async fn on_blocking_thread<T: Send + 'static>(
        &self,
        work: impl FnOnce(&Self) -> T + Send + 'static,
    ) -> T {
        let queue = self.clone();
        task::spawn_blocking(move || work(&queue))
            .await
            .expect("the work does not panic and is never aborted")
    }
}
