use std::fs;
use std::future::{pending, ready};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use studio_server::batch::{SeedValue, Stage, Upscale};
use studio_server::clients::{
    BasaltClient, ComfyUiClient, DrawEnd, ImageJob, JobError, Progress, PromptRequest,
    SecondStageJob, StageJob,
};
use studio_server::engine::{ApiKey, Engine};
use studio_server::lora::{AppliedLora, CheckedLoras, LoraFolders};
use studio_server::store::{PictureFormat, ReferenceFile};
use tempfile::TempDir;
use tokio::sync::oneshot;
use tokio::time::{sleep, timeout};

use crate::support::{FakeEngine, closed_address, skip_time};

const COMFY_UI: Engine = Engine::ComfyUi;

fn lora(name: &str, weight: f64) -> AppliedLora {
    AppliedLora {
        lora: name.to_string(),
        weight,
        drawn: false,
    }
}

/// Creates the files, because a job takes only LoRAs that passed the check.
fn checked(loras: Vec<AppliedLora>) -> CheckedLoras {
    let folder = tempfile::tempdir().unwrap();
    let dirs = ["loras", "excluded"].map(|name| folder.path().join(name));
    fs::create_dir(&dirs[1]).unwrap();
    for lora in &loras {
        let path = dirs[0].join(&lora.lora);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "").unwrap();
    }
    let [lora_dir, exclude_dir] = dirs;
    let folders = LoraFolders::new(vec![lora_dir], vec![exclude_dir]);
    CheckedLoras::check(loras, &folders).unwrap()
}

fn one_stage() -> ImageJob {
    ImageJob {
        prompt: "a mountain lake at sunrise".to_string(),
        negative_prompt: "people".to_string(),
        width: 768,
        height: 960,
        seed: SeedValue::try_from(SeedValue::MAX).unwrap(),
        text_encoder: "text.safetensors".to_string(),
        vae: "vae.safetensors".to_string(),
        first_stage: StageJob {
            diffusion_model: "first.safetensors".to_string(),
            loras: checked(vec![
                lora("light\\dusk.safetensors", 0.8),
                lora("clouds.safetensors", -0.3512),
                lora("light\\dusk.safetensors", 1.0),
            ]),
            steps: 3,
            cfg: 1.0,
            sampler: "euler".to_string(),
            scheduler: "simple".to_string(),
        },
        second_stage: None,
    }
}

fn two_stages(upscale: Upscale) -> ImageJob {
    ImageJob {
        second_stage: Some(SecondStageJob {
            stage: StageJob {
                diffusion_model: "second.safetensors".to_string(),
                loras: checked(vec![
                    lora("water.safetensors", 0.25),
                    lora("clouds.safetensors", 0.5),
                ]),
                steps: 2,
                cfg: 1.5,
                sampler: "heun".to_string(),
                scheduler: "beta".to_string(),
            },
            upscale,
            denoise: 0.45,
        }),
        ..one_stage()
    }
}

/// Needs so many steps that it only ends early.
fn endless() -> ImageJob {
    let mut job = one_stage();
    job.first_stage.steps = 100_000;
    job
}

struct World {
    data_dir: TempDir,
    engine: FakeEngine,
    client: Arc<ComfyUiClient>,
}

impl World {
    fn new() -> Self {
        Self::with_step_ms("20")
    }

    fn with_step_ms(step_ms: &str) -> Self {
        let data_dir = tempfile::tempdir().unwrap();
        let output_dir = data_dir.path().join("comfyui-output");
        fs::create_dir(&output_dir).unwrap();
        let engine = FakeEngine::start(&[
            "--step-ms".as_ref(),
            step_ms.as_ref(),
            "--output-directory".as_ref(),
            output_dir.as_os_str(),
        ]);
        let client = ComfyUiClient::new(&engine.base_url, data_dir.path()).unwrap();
        Self {
            data_dir,
            engine,
            client: Arc::new(client),
        }
    }

    async fn draw(&self, job: &ImageJob) -> Result<DrawEnd, JobError> {
        let drawing = self.client.draw(job, pending(), |_| {});
        let time_limit = Duration::from_secs(40);
        timeout(time_limit, drawing).await.expect("the draw hangs")
    }

    /// The graph of the last job that ComfyUI got.
    async fn last_graph(&self) -> Value {
        let received = self.engine.received("/prompt").await;
        received.last().unwrap()["json"]["prompt"].clone()
    }

    async fn queue(&self) -> Value {
        let url = format!("{}/queue", self.engine.base_url);
        reqwest::get(url).await.unwrap().json().await.unwrap()
    }

    async fn assert_next_job_runs_at_once(&self) {
        let empty = json!({ "queue_running": [], "queue_pending": [] });
        assert_eq!(self.queue().await, empty);
        finished(self.draw(&one_stage()).await);
    }

    async fn wait_until_running(&self) {
        while self.queue().await["queue_running"] == json!([]) {
            sleep(Duration::from_millis(5)).await;
        }
    }

    async fn wait_until_waiting(&self) {
        while self.queue().await["queue_pending"] == json!([]) {
            sleep(Duration::from_millis(5)).await;
        }
    }
}

/// Draws in the background. Sending on the returned channel cancels the image.
fn start_draw(
    world: &World,
    job: ImageJob,
) -> (
    oneshot::Sender<()>,
    tokio::task::JoinHandle<Result<DrawEnd, JobError>>,
) {
    let (cancel, cancelled) = oneshot::channel();
    let client = world.client.clone();
    let drawing = tokio::spawn(async move {
        let cancelled = async {
            cancelled.await.unwrap();
        };
        client.draw(&job, cancelled, |_| {}).await
    });
    (cancel, drawing)
}

async fn end_of(drawing: tokio::task::JoinHandle<Result<DrawEnd, JobError>>) -> DrawEnd {
    let time_limit = Duration::from_secs(20);
    let end = timeout(time_limit, drawing).await.expect("the draw hangs");
    end.unwrap().unwrap()
}

fn finished(end: Result<DrawEnd, JobError>) -> PathBuf {
    match end {
        Ok(DrawEnd::Finished(path)) => path,
        other => panic!("{other:?}"),
    }
}

fn assert_png(path: &Path) {
    assert!(fs::read(path).unwrap().starts_with(b"\x89PNG\r\n\x1a\n"));
}

fn nodes_of<'a>(graph: &'a Value, class_type: &str) -> Vec<&'a Value> {
    let nodes = graph.as_object().unwrap().values();
    nodes
        .filter(|node| node["class_type"] == class_type)
        .map(|node| &node["inputs"])
        .collect()
}

/// The type and the inputs of the node behind a link.
fn source<'a>(graph: &'a Value, link: &Value) -> (&'a str, &'a Value) {
    assert_eq!(link[1], 0);
    let node = &graph[link[0].as_str().unwrap()];
    (node["class_type"].as_str().unwrap(), &node["inputs"])
}

/// The sampler whose latent is decoded.
fn last_sampler(graph: &Value) -> &Value {
    let [save] = nodes_of(graph, "SaveImage")[..] else {
        panic!("{graph}");
    };
    let (decode_type, decode) = source(graph, &save["images"]);
    assert_eq!(decode_type, "VAEDecode");
    let (vae_type, vae) = source(graph, &decode["vae"]);
    assert_eq!(
        (vae_type, &vae["vae_name"]),
        ("VAELoader", &json!("vae.safetensors"))
    );
    let (sampler_type, sampler) = source(graph, &decode["samples"]);
    assert_eq!(sampler_type, "KSampler");
    sampler
}

/// Checks everything of a stage except for its latent.
fn assert_stage(graph: &Value, sampler: &Value, stage: &StageJob, denoise: f64) {
    for (name, expected) in [
        ("seed", json!(SeedValue::MAX)),
        ("steps", json!(stage.steps)),
        ("cfg", json!(stage.cfg)),
        ("sampler_name", json!(stage.sampler)),
        ("scheduler", json!(stage.scheduler)),
    ] {
        assert_eq!(sampler[name], expected, "{name}");
    }
    assert_eq!(sampler["denoise"].as_f64(), Some(denoise));
    for (input, text) in [
        ("positive", "a mountain lake at sunrise"),
        ("negative", "people"),
    ] {
        let (class_type, encoder) = source(graph, &sampler[input]);
        assert_eq!(class_type, "CLIPTextEncode");
        assert_eq!(encoder["text"], text);
        let expected = json!({ "clip_name": "text.safetensors", "type": "qwen_image" });
        assert_eq!(
            source(graph, &encoder["clip"]),
            ("CLIPLoader", &expected),
            "{input}"
        );
    }

    let mut loras = Vec::new();
    let mut link = &sampler["model"];
    let model = loop {
        match source(graph, link) {
            ("LoraLoaderModelOnly", inputs) => {
                let name = inputs["lora_name"].as_str().unwrap();
                loras.push(lora(name, inputs["strength_model"].as_f64().unwrap()));
                link = &inputs["model"];
            }
            ("UNETLoader", inputs) => break inputs,
            (other, _) => panic!("{other}"),
        }
    };
    // The chain was followed from its end.
    loras.reverse();
    assert_eq!(loras, *stage.loras);
    let expected = json!({ "unet_name": stage.diffusion_model, "weight_dtype": "default" });
    assert_eq!(*model, expected);
}

fn assert_empty_latent(graph: &Value, link: &Value) {
    let expected = json!({ "width": 768, "height": 960, "batch_size": 1 });
    assert_eq!(source(graph, link), ("EmptyLatentImage", &expected));
}

#[tokio::test]
async fn one_stage_keeps_the_settings_and_the_order_and_weights_of_the_loras() {
    let world = World::new();
    let job = one_stage();

    let path = finished(world.draw(&job).await);

    assert!(path.starts_with(world.data_dir.path().join("comfyui-output")));
    assert_png(&path);
    let graph = world.last_graph().await;
    let sampler = last_sampler(&graph);
    assert_stage(&graph, sampler, &job.first_stage, 1.0);
    assert_empty_latent(&graph, &sampler["latent_image"]);
    assert_eq!(nodes_of(&graph, "KSampler").len(), 1);
    assert_eq!(nodes_of(&graph, "UNETLoader").len(), 1);
}

#[tokio::test]
async fn second_stage_samples_the_enlarged_latent_with_its_own_model_and_loras() {
    let world = World::new();
    let job = two_stages(Upscale::OneAndAHalf);
    let second_stage = job.second_stage.as_ref().unwrap();

    finished(world.draw(&job).await);

    let graph = world.last_graph().await;
    let second = last_sampler(&graph);
    assert_stage(&graph, second, &second_stage.stage, 0.45);
    let (class_type, upscale) = source(&graph, &second["latent_image"]);
    assert_eq!(class_type, "LatentUpscaleBy");
    assert_eq!(upscale["upscale_method"], "bicubic");
    assert_eq!(upscale["scale_by"], 1.5);
    let (class_type, first) = source(&graph, &upscale["samples"]);
    assert_eq!(class_type, "KSampler");
    assert_stage(&graph, first, &job.first_stage, 1.0);
    assert_empty_latent(&graph, &first["latent_image"]);
    assert_eq!(nodes_of(&graph, "CLIPLoader").len(), 1);
    assert_eq!(nodes_of(&graph, "CLIPTextEncode").len(), 2);
}

#[tokio::test]
async fn scale_1_has_no_upscale_node() {
    let world = World::new();
    let job = two_stages(Upscale::None);

    finished(world.draw(&job).await);

    let graph = world.last_graph().await;
    assert!(nodes_of(&graph, "LatentUpscaleBy").is_empty());
    let (class_type, first) = source(&graph, &last_sampler(&graph)["latent_image"]);
    assert_eq!(class_type, "KSampler");
    assert_stage(&graph, first, &job.first_stage, 1.0);
}

#[tokio::test]
async fn ac_31_comfyui_gets_no_reference_image() {
    let world = World::new();
    let reference = ReferenceFile {
        bytes: b"\x89PNG\r\n\x1a\nreference".to_vec(),
        format: PictureFormat::Png,
    };
    let basalt = BasaltClient::new(&world.engine.base_url, ApiKey::random().unwrap()).unwrap();
    let request = PromptRequest {
        system_prompt: "",
        user_prompt: "describe this landscape",
        reference: Some(&reference),
    };
    let prompt = basalt.write_prompt(request).await.unwrap();
    let chats = world.engine.received("/v1/chat/completions").await;
    let url = &chats[0]["json"]["messages"][1]["content"][1]["image_url"]["url"];
    let data = url.as_str().unwrap().rsplit(',').next().unwrap();

    let job = ImageJob {
        prompt: prompt.clone(),
        ..two_stages(Upscale::Double)
    };
    finished(world.draw(&job).await);

    let received = world.engine.received("/prompt").await;
    let sent = received[0]["json"].to_string();
    assert!(sent.contains(&prompt), "{sent}");
    for part in ["LoadImage", "data:", data] {
        assert!(!sent.contains(part), "{part} is in {sent}");
    }
}

#[tokio::test]
async fn progress_has_the_step_and_the_stage() {
    let world = World::with_step_ms("1000");
    let reported = Arc::new(Mutex::new(Vec::new()));
    let job = two_stages(Upscale::Double);

    let report = |progress| reported.lock().unwrap().push(progress);
    finished(world.client.draw(&job, pending(), report).await);

    let progress = |stage, step| Progress { stage, step };
    let expected = [
        progress(Stage::First, 1),
        progress(Stage::First, 2),
        progress(Stage::First, 3),
        progress(Stage::Second, 1),
    ];
    // The image can be finished before the last step is read.
    assert_eq!(reported.lock().unwrap()[..expected.len()], expected);
}

#[tokio::test]
async fn image_is_finished_without_a_socket() {
    let world = World::new();
    for behavior in ["refuseSockets", "dropSockets"] {
        world.engine.behave(json!({ behavior: true })).await;

        let end = world.draw(&two_stages(Upscale::Double)).await;

        assert_png(&finished(end));
    }
}

#[tokio::test]
async fn same_job_gives_a_new_picture_after_the_first_one_was_moved() {
    let world = World::new();
    let first = finished(world.draw(&one_stage()).await);
    fs::rename(&first, world.data_dir.path().join("moved.png")).unwrap();

    let second = finished(world.draw(&one_stage()).await);

    assert_ne!(first, second);
    assert_png(&second);
}

#[tokio::test]
async fn refused_job_and_failed_job_are_different_errors() {
    let world = World::new();

    world.engine.behave(json!({ "refuseJobs": true })).await;
    let refused = world.draw(&one_stage()).await.unwrap_err();
    world.engine.behave(json!({ "failJobs": true })).await;
    let failed = world.draw(&one_stage()).await.unwrap_err();
    world.engine.behave(json!({})).await;
    let next = world.draw(&one_stage()).await;

    assert_eq!(refused, JobError::Refused(COMFY_UI));
    assert!(refused.to_string().contains("拒絕"), "{refused}");
    assert_eq!(failed, JobError::ImageFailed);
    for error in [refused, failed] {
        let text = error.to_string();
        assert!(!text.contains(":\\"), "{text}");
    }
    finished(next);
}

#[tokio::test]
async fn engine_that_is_gone_is_unreachable() {
    let data_dir = tempfile::tempdir().unwrap();
    let (address, _socket) = closed_address();
    let client = ComfyUiClient::new(&address, data_dir.path()).unwrap();

    let end = client.draw(&one_stage(), pending(), |_| {}).await;

    assert_eq!(end, Err(JobError::Unreachable(COMFY_UI)));
}

#[tokio::test]
async fn engine_that_ends_during_an_image_is_unreachable() {
    let mut world = World::new();
    let (_cancel, drawing) = start_draw(&world, endless());
    world.wait_until_running().await;

    world.engine.end();

    let end = timeout(Duration::from_secs(40), drawing).await;
    let end = end.expect("the draw hangs").unwrap();
    assert_eq!(end, Err(JobError::Unreachable(COMFY_UI)));
}

#[tokio::test]
async fn cancelled_before_the_start_sends_nothing() {
    let world = World::new();

    let end = world.client.draw(&one_stage(), ready(()), |_| {}).await;

    assert_eq!(end, Ok(DrawEnd::Cancelled));
    assert!(world.engine.received("/prompt").await.is_empty());
}

#[tokio::test]
async fn cancelling_a_running_image_ends_it_before_the_next_one() {
    let world = World::new();
    let (cancel, drawing) = start_draw(&world, endless());
    world.wait_until_running().await;

    cancel.send(()).unwrap();

    assert_eq!(end_of(drawing).await, DrawEnd::Cancelled);
    world.assert_next_job_runs_at_once().await;
}

#[tokio::test]
async fn cancelling_a_waiting_image_keeps_the_running_one() {
    let world = World::new();
    let (cancel_first, first) = start_draw(&world, endless());
    world.wait_until_running().await;
    let (cancel_second, second) = start_draw(&world, one_stage());
    world.wait_until_waiting().await;

    cancel_second.send(()).unwrap();

    assert_eq!(end_of(second).await, DrawEnd::Cancelled);
    let queue = world.queue().await;
    assert_eq!(queue["queue_pending"], json!([]));
    assert_eq!(queue["queue_running"].as_array().unwrap().len(), 1);
    assert!(!first.is_finished());
    cancel_first.send(()).unwrap();
    assert_eq!(end_of(first).await, DrawEnd::Cancelled);
}

#[tokio::test]
async fn cancelling_while_the_image_starts_still_ends_it() {
    let world = World::new();
    world.engine.behave(json!({ "startDelayMs": 4_000 })).await;
    let (cancel, drawing) = start_draw(&world, endless());
    world.wait_until_running().await;

    cancel.send(()).unwrap();

    assert_eq!(end_of(drawing).await, DrawEnd::Cancelled);
    assert!(world.engine.received("/interrupt").await.len() > 1);
    assert_eq!(world.queue().await["queue_running"], json!([]));
}

#[tokio::test]
async fn job_whose_submission_timed_out_is_removed() {
    let world = World::new();
    let slow_answer = json!({ "submitAnswerDelayMs": 50_000 });
    world.engine.behave(slow_answer).await;
    let (_cancel, drawing) = start_draw(&world, endless());
    world.wait_until_running().await;
    world.engine.behave(json!({})).await;

    skip_time(Duration::from_secs(61)).await;

    let end = timeout(Duration::from_secs(20), drawing).await;
    let end = end.expect("the draw hangs").unwrap();
    assert_eq!(end, Err(JobError::TimedOut(COMFY_UI)));
    world.assert_next_job_runs_at_once().await;
}

#[tokio::test]
async fn job_whose_state_cannot_be_read_is_removed() {
    let world = World::new();
    world.engine.behave(json!({ "failedPolls": 5 })).await;

    let end = world.draw(&endless()).await;

    assert_eq!(end, Err(JobError::Refused(COMFY_UI)));
    world.assert_next_job_runs_at_once().await;
}

#[tokio::test]
async fn job_that_comfyui_cannot_end_is_reported_as_stuck() {
    let world = World::new();
    world.engine.behave(json!({ "hangJobs": true })).await;
    let (cancel, drawing) = start_draw(&world, one_stage());
    world.wait_until_running().await;
    cancel.send(()).unwrap();
    while world.engine.received("/interrupt").await.is_empty() {
        sleep(Duration::from_millis(5)).await;
    }

    skip_time(Duration::from_secs(121)).await;

    let end = timeout(Duration::from_secs(20), drawing).await;
    let error = end.expect("the draw hangs").unwrap().unwrap_err();
    assert_eq!(error, JobError::JobStuck);
    assert!(error.to_string().contains("停止引擎"), "{error}");
}

#[tokio::test]
async fn picture_outside_of_the_output_folder_is_refused() {
    let world = World::new();
    let outside = world.data_dir.path().join("outside.png");
    fs::write(&outside, "another file").unwrap();
    let cases = [
        json!({ "filename": "..\\outside.png" }),
        json!({ "filename": "outside.png", "subfolder": ".." }),
        json!({ "filename": outside }),
        json!({ "filename": "\\\\127.0.0.1\\share\\outside.png" }),
        json!({ "type": "temp" }),
        json!({ "filename": "missing.png" }),
        json!({ "filename": "" }),
    ];

    for picture in cases {
        world.engine.behave(json!({ "picture": picture })).await;
        let end = world.draw(&one_stage()).await;
        assert_eq!(end, Err(JobError::PictureNotFound), "{picture}");
    }
}
