use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::Value;
use studio_server::batch::queue::{BatchQueue, QueueError, Snapshot, Work};
use studio_server::batch::{
    BatchContent, BatchSettings, BatchStatus, BatchView, Prompt, PromptMode, Seed, SeedValue,
};
use studio_server::config::Config;
use studio_server::engine::Engine;
use studio_server::lora::{DrawScope, DrawSettings, LoraMenuContent, LoraMenuItem};
use studio_server::monitor::MemorySample;
use tempfile::TempDir;
use tokio::sync::mpsc;
use tokio::time;

use crate::engine_support::{self, PLENTY_MIB, World, memory};
use crate::fake_clients::FakeClients;

pub const MIST: &str = "mist.safetensors";
pub const INK: &str = "ink.safetensors";
pub const DUSK: &str = r"light\dusk.safetensors";
/// In `lora_exclude_dirs`.
pub const HIDDEN: &str = r"excluded\hidden.safetensors";

/// A queue on which the processes, the clients and the memory values are fake.
pub struct Studio {
    pub queue: BatchQueue,
    pub clients: FakeClients,
    pub world: World,
    pub folder: Arc<TempDir>,
    samples: mpsc::UnboundedSender<MemorySample>,
}

impl Studio {
    pub fn new() -> Self {
        Self::open(new_folder(), |_| {})
    }

    /// For tests with other dependencies.
    pub fn config() -> (Config, Arc<TempDir>) {
        let folder = new_folder();
        let mut config = engine_support::config(folder.path());
        complete_config(&mut config, folder.path());
        (config, folder)
    }

    /// The same data in a new server. The old one stays, but it must have no job that can finish.
    pub fn restart(&self) -> Self {
        self.restart_with(|_| {})
    }

    pub fn restart_with(&self, change: impl FnOnce(&mut Config)) -> Self {
        Self::open(self.folder.clone(), change)
    }

    fn open(folder: Arc<TempDir>, change: impl FnOnce(&mut Config)) -> Self {
        let mut copy = None;
        let world = World::with_config(|config| {
            complete_config(config, folder.path());
            change(config);
            copy = Some(config.clone());
        });
        world.send_normal_samples();
        let config = copy.unwrap();
        let clients = FakeClients::new(&config.data_dir);
        let (samples, memory_samples) = mpsc::unbounded_channel();
        let manager = world.manager.clone();
        let queue = BatchQueue::start(config, manager, clients.clone(), memory_samples).unwrap();
        Self {
            queue,
            clients,
            world,
            folder,
            samples,
        }
    }

    pub fn data_dir(&self) -> PathBuf {
        self.folder.path().join("data")
    }

    /// A sample for the warning values. `world.sample` is for the critical ones.
    pub fn sample(&self, ram: u64) {
        self.samples.send(Ok(memory(ram, PLENTY_MIB))).unwrap();
    }

    pub fn sample_commit(&self, commit: u64) {
        let sample = Ok(memory(PLENTY_MIB, commit));
        self.samples.send(sample).unwrap();
    }

    pub fn fail_to_read_memory(&self) {
        let sample = Err("no value".to_string());
        self.samples.send(sample).unwrap();
    }

    /// Normal samples, one each second.
    pub async fn recover(&self, seconds: u32) {
        for _ in 0..seconds {
            self.sample(PLENTY_MIB);
            time::sleep(Duration::from_secs(1)).await;
        }
    }

    pub fn batch(&self, id: &str) -> BatchView {
        let batches = self.queue.snapshot().batches;
        batches.into_iter().find(|batch| batch.id == id).unwrap()
    }

    pub fn status(&self, id: &str) -> BatchStatus {
        self.batch(id).status
    }

    /// Fails with the batches after 10 minutes of the test clock, or 30 real seconds.
    pub async fn wait_until(&self, is_expected: impl Fn(&Snapshot) -> bool) {
        let (started_at, really_started_at) = (time::Instant::now(), Instant::now());
        while !is_expected(&self.queue.snapshot()) {
            let is_in_time = started_at.elapsed() < Duration::from_secs(600)
                && really_started_at.elapsed() < Duration::from_secs(30);
            assert!(is_in_time, "{:#?}", self.queue.snapshot().batches);
            time::sleep(Duration::from_millis(5)).await;
        }
    }

    pub async fn wait_for_status(&self, id: &str, is_expected: impl Fn(&BatchStatus) -> bool) {
        self.wait_until(|snapshot| {
            let batch = snapshot.batches.iter().find(|batch| batch.id == id);
            is_expected(&batch.unwrap().status)
        })
        .await;
    }

    pub async fn wait_until_done(&self, id: &str) {
        self.wait_for_status(id, |status| *status == BatchStatus::Done)
            .await;
    }

    pub async fn wait_until_review(&self, id: &str) {
        self.wait_for_status(id, |status| *status == BatchStatus::Review)
            .await;
    }

    /// Returns the reason.
    pub async fn wait_until_interrupted(&self, id: &str) -> String {
        self.wait_for_status(id, |status| {
            matches!(status, BatchStatus::Interrupted { .. })
        })
        .await;
        reason_of(&self.status(id))
    }

    /// Waits until this many image jobs were sent since the start.
    pub async fn wait_for_jobs(&self, count: usize) {
        self.wait_until(|_| self.clients.jobs().len() >= count)
            .await;
    }

    pub async fn wait_for_prompts(&self, count: usize) {
        self.wait_until(|_| self.clients.prompts().len() >= count)
            .await;
    }

    /// A draft that draws one image of a lake with one stage and no LoRA.
    pub fn direct_draft(&self, change: impl FnOnce(&mut BatchSettings)) -> String {
        let id = self.queue.create_batch().unwrap();
        self.edit(&id, |settings| {
            settings.prompt_mode = PromptMode::Direct;
            settings.user_prompt = "a mountain lake".to_string();
            settings.image.images_per_prompt = 1;
            settings.image.second_stage.enabled = false;
            change(settings);
        })
        .unwrap();
        id
    }

    /// A batch in review with these prompts, one image for each, and one stage.
    pub fn review_batch(&self, prompts: &[&str]) -> String {
        let id = self.direct_draft(|settings| settings.prompt_mode = PromptMode::Generate);
        let prompts = prompts.iter().enumerate().map(|(index, text)| Prompt {
            id: format!("prompt-{index}"),
            text: text.to_string(),
            settings: None,
        });
        let settings = self.batch(&id).settings;
        let content = BatchContent {
            prompts: prompts.collect(),
            settings,
        };
        self.queue.save_batch(&id, content).unwrap();
        // Cancelled before the worker runs, which leaves a batch with prompts in review.
        self.submit_images(&id);
        self.queue.cancel_batch(&id).unwrap();
        assert_eq!(self.status(&id), BatchStatus::Review);
        id
    }

    pub fn edit(
        &self,
        id: &str,
        change: impl FnOnce(&mut BatchSettings),
    ) -> Result<(), QueueError> {
        let batch = self.batch(id);
        let mut settings = batch.settings;
        change(&mut settings);
        let prompts = batch.prompts;
        self.queue
            .save_batch(id, BatchContent { prompts, settings })
    }

    pub fn submit_images(&self, id: &str) {
        self.queue.submit_batch(id, Work::Images, None).unwrap();
    }

    /// A menu with these enabled LoRAs.
    pub fn menu(&self, loras: &[(&str, f64)]) -> String {
        let id = self.queue.create_menu().unwrap();
        self.queue.save_menu(&id, menu_content(loras)).unwrap();
        id
    }

    /// Draws a batch to its end and returns the id of its first image.
    pub async fn drawn_image(&self, batch_id: &str) -> String {
        self.submit_images(batch_id);
        self.wait_until_done(batch_id).await;
        self.batch(batch_id).images[0].id.clone()
    }

    pub fn started_engines(&self) -> Vec<Engine> {
        let started = self.world.started().into_iter();
        let engine = |is_basalt| {
            if is_basalt {
                Engine::Basalt
            } else {
                Engine::ComfyUi
            }
        };
        started
            .map(|started| engine(started.arguments[0] == "serve"))
            .collect()
    }

    /// Replaces a text in every file of this data folder, as an older server could have left it.
    pub fn replace_in_files(&self, folder: &str, from: &str, to: &str) {
        for entry in fs::read_dir(self.data_dir().join(folder)).unwrap() {
            let path = entry.unwrap().path();
            if path
                .extension()
                .is_some_and(|extension| extension == "json")
            {
                let text = fs::read_to_string(&path).unwrap();
                fs::write(&path, text.replace(from, to)).unwrap();
            }
        }
    }
}

fn new_folder() -> Arc<TempDir> {
    let folder = tempfile::tempdir().unwrap();
    for lora in [MIST, INK, DUSK, HIDDEN] {
        let path = folder.path().join("loras").join(lora);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }
    fs::create_dir(folder.path().join("wildcards")).unwrap();
    Arc::new(folder)
}

fn complete_config(config: &mut Config, folder: &Path) {
    config.data_dir = folder.join("data");
    config.lora_dirs = vec![folder.join("loras")];
    config.lora_exclude_dirs = vec![folder.join("loras").join("excluded")];
    config.wildcard_dirs = vec![folder.join("wildcards")];
    config.samplers = vec!["euler".to_string(), "heun".to_string()];
    config.schedulers = vec!["simple".to_string()];
    config.model_sets = [("one", "text"), ("two", "text"), ("other", "other-text")]
        .map(|(id, text_encoder)| {
            let text = format!(
                "id = '{id}'\nname = 'Set {id}'\ndiffusion_model = '{id}.safetensors'\n\
                 text_encoder = '{text_encoder}'\nvae = 'vae'\n\
                 defaults = {{ width = 768, height = 960, steps = 5, cfg = 1, \
                 sampler = 'euler', scheduler = 'simple' }}"
            );
            toml::from_str(&text).unwrap()
        })
        .to_vec();
}

pub fn menu_content(loras: &[(&str, f64)]) -> LoraMenuContent {
    let items = loras
        .iter()
        .enumerate()
        .map(|(index, (lora, weight))| LoraMenuItem {
            id: index.to_string(),
            enabled: true,
            lora: lora.to_string(),
            weight: *weight,
        });
    LoraMenuContent {
        draw: DrawSettings {
            count: 0,
            min_multiplier: 1.0,
            max_multiplier: 1.0,
            scope: DrawScope::Own,
        },
        items: items.collect(),
    }
}

pub fn fixed(seed: u64) -> Seed {
    Seed::Fixed {
        value: SeedValue::try_from(seed).unwrap(),
    }
}

pub fn reason_of(status: &BatchStatus) -> String {
    match status {
        BatchStatus::Interrupted { reason, .. } => reason.clone(),
        other => panic!("{other:?}"),
    }
}

pub fn is_paused(status: &BatchStatus) -> bool {
    matches!(status, BatchStatus::Paused { .. })
}

pub fn to_json(settings: &BatchSettings) -> Value {
    serde_json::to_value(settings).unwrap()
}
