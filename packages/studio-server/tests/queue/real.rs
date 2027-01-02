//! The real engine manager, processes and clients against `fake-engine`.

use std::io;
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use studio_server::api::{self, Events};
use studio_server::batch::queue::{BatchQueue, EngineClients, Work};
use studio_server::batch::{BatchContent, BatchSettings, BatchStatus, BatchView, PromptMode};
use studio_server::engine::{
    Dependencies, Engine, EngineManager, HttpHealthCheck, Ports, ProcessStarter,
};
use studio_server::process::{EngineCommand, EngineProcess, JobProcess};
use tempfile::TempDir;
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tokio::time;

use crate::engine_support::{FakeResources, engine_port, free_ports};
use crate::support::{DUSK, MIST, Studio, menu_content};

type StartedEngines = Arc<Mutex<Vec<(Engine, u16)>>>;

struct FakeEngineStarter {
    output_dir: PathBuf,
    started: StartedEngines,
}

impl ProcessStarter for FakeEngineStarter {
    fn start(&self, mut command: EngineCommand) -> io::Result<Box<dyn EngineProcess>> {
        let engine = if command.arguments[0] == "serve" {
            Engine::Basalt
        } else {
            Engine::ComfyUi
        };
        let port = engine_port(&command.arguments);
        self.started.lock().unwrap().push((engine, port));
        command.program = env!("CARGO_BIN_EXE_fake-engine").into();
        command.working_dir = std::env::temp_dir();
        command.arguments = vec![
            "--port".into(),
            port.to_string().into(),
            "--output-directory".into(),
            self.output_dir.clone().into(),
        ];
        Ok(Box::new(JobProcess::start(command)?))
    }
}

struct RealStudio {
    queue: BatchQueue,
    manager: EngineManager,
    started: StartedEngines,
    data_dir: PathBuf,
    _folder: Arc<TempDir>,
}

impl RealStudio {
    fn new() -> Self {
        let (config, folder) = Studio::config();
        let started = StartedEngines::default();
        let data_dir = config.data_dir.clone();
        let dependencies = Dependencies {
            starter: Box::new(FakeEngineStarter {
                output_dir: data_dir.join("comfyui-output"),
                started: started.clone(),
            }),
            health_check: HttpHealthCheck::new().unwrap(),
            resources: Box::new(FakeResources::plenty()),
            memory_samples: mpsc::unbounded_channel().1,
        };
        let ports: Ports = free_ports();
        let manager = EngineManager::new(config.clone(), ports, dependencies);
        let clients = EngineClients {
            data_dir: data_dir.clone(),
        };
        let samples = mpsc::unbounded_channel().1;
        let queue = BatchQueue::start(config, manager.clone(), clients, samples).unwrap();
        Self {
            queue,
            manager,
            started,
            data_dir,
            _folder: folder,
        }
    }

    fn batch(&self, id: &str) -> BatchView {
        let batches = self.queue.snapshot().batches;
        batches.into_iter().find(|batch| batch.id == id).unwrap()
    }

    fn draft(&self, change: impl FnOnce(&mut BatchSettings)) -> String {
        let id = self.queue.create_batch().unwrap();
        let mut settings = self.batch(&id).settings;
        settings.user_prompt = "a mountain lake".to_string();
        settings.image.images_per_prompt = 1;
        change(&mut settings);
        let content = BatchContent {
            prompts: Vec::new(),
            settings,
        };
        self.queue.save_batch(&id, content).unwrap();
        id
    }

    async fn wait_for(&self, id: &str, is_expected: impl Fn(&BatchView) -> bool) {
        let wait = async {
            while !is_expected(&self.batch(id)) {
                time::sleep(Duration::from_millis(10)).await;
            }
        };
        let is_in_time = time::timeout(Duration::from_secs(50), wait).await.is_ok();
        assert!(is_in_time, "{:#?}", self.batch(id));
    }

    async fn wait_for_status(&self, id: &str, status: BatchStatus) {
        self.wait_for(id, |batch| batch.status == status).await;
    }

    fn started_engines(&self) -> Vec<Engine> {
        let started = self.started.lock().unwrap();
        started.iter().map(|(engine, _)| *engine).collect()
    }

    /// The graphs that the running ComfyUI got.
    async fn graphs(&self) -> Vec<Value> {
        let (_, port) = *self.started.lock().unwrap().last().unwrap();
        let answer = reqwest::get(format!("http://127.0.0.1:{port}/received")).await;
        let received: Vec<Value> = answer.unwrap().json().await.unwrap();
        let jobs = received
            .into_iter()
            .filter(|post| post["path"] == "/prompt");
        jobs.map(|post| post["json"]["prompt"].clone()).collect()
    }
}

fn nodes<'a>(graph: &'a Value, class_type: &str) -> Vec<&'a Value> {
    let nodes = graph.as_object().unwrap().values();
    nodes
        .filter(|node| node["class_type"] == class_type)
        .collect()
}

/// The node that an input comes from.
fn source<'a>(graph: &'a Value, node: &Value, input: &str) -> &'a Value {
    &graph[node["inputs"][input][0].as_str().unwrap()]
}

#[tokio::test]
async fn four_prompts_are_written_and_drawn_with_one_start_of_each_engine() {
    let studio = RealStudio::new();
    let id = studio.draft(|settings| settings.prompt_count = 4);

    studio.queue.submit_batch(&id, Work::Prompts, None).unwrap();
    studio.wait_for_status(&id, BatchStatus::Review).await;
    assert_eq!(studio.batch(&id).prompts.len(), 4);
    studio.queue.submit_batch(&id, Work::Images, None).unwrap();
    studio.wait_for_status(&id, BatchStatus::Done).await;

    assert_eq!(studio.started_engines(), [Engine::Basalt, Engine::ComfyUi]);
    let batch = studio.batch(&id);
    assert_eq!(batch.images.len(), 4);
    for (image, prompt) in batch.images.iter().zip(&batch.prompts) {
        assert_eq!(image.record.prompt, prompt.text);
        assert_eq!(image.record.template, "a mountain lake");
        let picture = studio.data_dir.join(format!("images/{}.png", image.id));
        assert!(picture.exists());
    }
    studio.manager.shutdown().await;
}

#[tokio::test]
async fn ac_48_and_ac_49_workflow_has_the_stages_that_are_in_use() {
    let studio = RealStudio::new();
    let [first_menu, second_menu] = [MIST, DUSK].map(|lora| {
        let menu = studio.queue.create_menu().unwrap();
        let content = menu_content(&[(lora, 0.5)]);
        studio.queue.save_menu(&menu, content).unwrap();
        menu
    });
    for is_enabled in [true, false] {
        let id = studio.draft(|settings| {
            settings.prompt_mode = PromptMode::Direct;
            settings.image.first_stage.menu_ids = vec![first_menu.clone()];
            settings.image.second_stage.stage.menu_ids = vec![second_menu.clone()];
            settings.image.second_stage.enabled = is_enabled;
        });
        studio.queue.submit_batch(&id, Work::Images, None).unwrap();
        studio.wait_for_status(&id, BatchStatus::Done).await;
    }

    let graphs = studio.graphs().await;
    let (two_stages, one_stage) = (&graphs[0], &graphs[1]);
    let samplers = nodes(two_stages, "KSampler");
    assert_eq!(samplers.len(), 2);
    let find_sampler = |lora: &str| {
        let has_lora =
            |sampler: &&&Value| source(two_stages, sampler, "model")["inputs"]["lora_name"] == lora;
        *samplers.iter().find(has_lora).unwrap()
    };
    let (first, second) = (find_sampler(MIST), find_sampler(DUSK));
    for (sampler, model) in [(first, "one.safetensors"), (second, "two.safetensors")] {
        let lora = source(two_stages, sampler, "model");
        let loader = source(two_stages, lora, "model");
        assert_eq!(loader["inputs"]["unet_name"], model);
    }
    let upscaled = source(two_stages, second, "latent_image");
    assert_eq!(upscaled["class_type"], "LatentUpscaleBy");
    assert_eq!(source(two_stages, upscaled, "samples"), first);

    assert_eq!(nodes(one_stage, "KSampler").len(), 1);
    let loaders = nodes(one_stage, "UNETLoader");
    assert_eq!(loaders.len(), 1);
    assert_eq!(loaders[0]["inputs"]["unet_name"], "one.safetensors");
    studio.manager.shutdown().await;
}

#[tokio::test]
async fn switch_over_http_is_refused_during_an_image_and_cancel_ends_the_job() {
    let studio = RealStudio::new();
    let id = studio.draft(|settings| {
        settings.prompt_mode = PromptMode::Direct;
        settings.image.images_per_prompt = 100;
        settings.image.first_stage.steps = 100;
    });
    studio.queue.rename_batch(&id, "quiet lakes").unwrap();
    studio.queue.submit_batch(&id, Work::Images, None).unwrap();
    let is_sampling = |batch: &BatchView| matches!(batch.status, BatchStatus::Generating { sampling_step, .. } if sampling_step > 0);
    studio.wait_for(&id, is_sampling).await;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let (config, _) = Studio::config();
    let events = Events::start(&config, studio.queue.clone(), FakeResources::plenty()).await;
    let router = api::router(port, None, studio.queue.clone(), events);
    tokio::spawn(async move { axum::serve(listener, router).await });
    let origin = format!("http://127.0.0.1:{port}");

    let request = reqwest::Client::new()
        .post(format!("{origin}/api/engine/start"))
        .header("Origin", &origin)
        .json(&json!({ "engine": "basalt" }));
    let response = request.send().await.unwrap();

    assert_eq!(response.status(), 409);
    let answer: Value = response.json().await.unwrap();
    let message = answer["message"].as_str().unwrap();
    assert!(message.contains("「quiet lakes」"), "{message}");

    studio.queue.cancel_batch(&id).unwrap();
    let short = studio.draft(|settings| settings.prompt_mode = PromptMode::Direct);
    studio
        .queue
        .submit_batch(&short, Work::Images, None)
        .unwrap();
    studio.wait_for_status(&short, BatchStatus::Done).await;
    assert_eq!(studio.started_engines(), [Engine::ComfyUi]);
    studio.manager.shutdown().await;
}
