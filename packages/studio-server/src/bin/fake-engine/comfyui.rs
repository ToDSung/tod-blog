use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::StreamExt;
use serde_json::{Map, Value, json};
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use tokio::time::sleep;
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::Message;

use crate::control::Control;

/// 8 by 10 pixels, the same shape as the default size of Z-Image.
const PICTURE: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x00\x08\x00\x00\x00\x0a\x08\
    \x00\x00\x00\x00\xac\xac\x40\x5c\x00\x00\x00\x2bIDAT\x78\xda\x63\xb0\x81\x02\x06\x1f\x28\x60\
    \x88\x81\x02\x86\x1c\x28\x60\xa8\x81\x02\x86\x1e\x28\x60\x98\x03\x05\x0c\x6b\xa0\x80\x61\x0f\
    \x14\x30\x9c\x81\x02\x00\xcd\xa5\x29\x41\xbe\x74\x24\xf4\x00\x00\x00\x00IEND\xae\x42\x60\x82";

const NODE_TYPES: [&str; 10] = [
    "CLIPLoader",
    "VAELoader",
    "CLIPTextEncode",
    "UNETLoader",
    "LoraLoaderModelOnly",
    "EmptyLatentImage",
    "LatentUpscaleBy",
    "KSampler",
    "VAEDecode",
    "SaveImage",
];

#[derive(Clone)]
pub struct ComfyUi {
    control: Control,
    output_directory: Option<PathBuf>,
    step_time: Duration,
    jobs: Arc<Mutex<Jobs>>,
}

#[derive(Default)]
struct Jobs {
    last_number: u64,
    waiting: VecDeque<Job>,
    running: Option<Job>,
    is_interrupted: bool,
    history: Map<String, Value>,
    /// By client id. Removing a sender closes its socket.
    sockets: HashMap<String, mpsc::UnboundedSender<Message>>,
    /// The output of every finished graph. Like ComfyUI, the same graph does not run again.
    cached_outputs: Vec<(Value, Value)>,
}

#[derive(Clone)]
struct Job {
    number: u64,
    id: String,
    client_id: String,
    graph: Value,
}

impl Job {
    fn queue_item(&self) -> Value {
        let extra = json!({ "client_id": self.client_id });
        json!([self.number, self.id, self.graph, extra, []])
    }
}

/// The type of the message in the history, and its content.
type Failure = (&'static str, Value);

impl ComfyUi {
    pub fn start(control: Control, output_directory: Option<PathBuf>, step_time: Duration) -> Self {
        let comfyui = Self {
            control,
            output_directory,
            step_time,
            jobs: Arc::default(),
        };
        tokio::spawn(comfyui.clone().work());
        comfyui
    }

    pub fn routes(self) -> Router {
        Router::new()
            .route("/prompt", post(submit))
            .route("/history/{prompt_id}", get(history))
            .route("/queue", get(queue).post(delete))
            .route("/interrupt", post(interrupt))
            .with_state(self)
    }

    pub async fn serve_socket(self, client_id: String, stream: TcpStream) {
        if self.control.behavior().refuse_sockets {
            return;
        }
        let Ok(socket) = accept_async(stream).await else {
            return;
        };
        let (sender, messages) = mpsc::unbounded_channel();
        let _ = sender.send(Message::text(
            json!({ "type": "status", "data": { "sid": client_id } }).to_string(),
        ));
        self.lock().sockets.insert(client_id, sender);
        let messages = futures_util::stream::unfold(messages, async |mut messages| {
            let message = messages.recv().await?;
            Some((Ok(message), messages))
        });
        let (sink, _) = socket.split();
        let _ = messages.forward(sink).await;
    }

    fn lock(&self) -> MutexGuard<'_, Jobs> {
        self.jobs.lock().unwrap()
    }

    async fn work(self) {
        loop {
            let job = {
                let mut jobs = self.lock();
                jobs.running = jobs.waiting.pop_front();
                jobs.running.clone()
            };
            let Some(job) = job else {
                sleep(Duration::from_millis(2)).await;
                continue;
            };
            let result = self.run(&job).await;
            let (status, messages, outputs) = match result {
                Ok(outputs) => ("success", json!([]), outputs),
                Err(message) => ("error", json!([message]), json!({})),
            };
            let entry = json!({
                "prompt": job.queue_item(),
                "outputs": outputs,
                "status": {
                    "status_str": status,
                    "completed": status == "success",
                    "messages": messages,
                },
            });
            let mut jobs = self.lock();
            jobs.running = None;
            jobs.history.insert(job.id, entry);
        }
    }

    async fn run(&self, job: &Job) -> Result<Value, Failure> {
        let behavior = self.control.behavior();
        sleep(Duration::from_millis(behavior.start_delay_ms)).await;
        {
            let mut jobs = self.lock();
            jobs.is_interrupted = false;
            let cached = jobs.cached_outputs.iter();
            let mut cached = cached.filter(|(graph, _)| *graph == job.graph);
            if let Some((_, outputs)) = cached.next() {
                return Ok(outputs.clone());
            }
        }

        if behavior.hang_jobs {
            std::future::pending::<()>().await;
        }
        let mut outputs = Map::new();
        for (id, node) in in_order(&job.graph) {
            let inputs = &node["inputs"];
            match node["class_type"].as_str() {
                Some("KSampler") => self.sample(job, id, inputs).await?,
                Some("SaveImage") => {
                    let prefix = inputs["filename_prefix"].as_str().unwrap_or_default();
                    let mut picture = self.save(prefix);
                    for (key, value) in &behavior.picture {
                        picture[key] = value.clone();
                    }
                    outputs.insert(id.clone(), json!({ "images": [picture] }));
                }
                _ => {}
            }
        }
        let outputs = Value::Object(outputs);
        let cached = (job.graph.clone(), outputs.clone());
        self.lock().cached_outputs.push(cached);
        Ok(outputs)
    }

    async fn sample(&self, job: &Job, node_id: &str, inputs: &Value) -> Result<(), Failure> {
        let steps = inputs["steps"].as_u64().unwrap_or_default();
        for step in 1..=steps {
            sleep(self.step_time).await;
            let behavior = self.control.behavior();
            let mut jobs = self.lock();
            if jobs.is_interrupted {
                let data = json!({ "prompt_id": job.id, "node_id": node_id });
                return Err(("execution_interrupted", data));
            }
            if behavior.fail_jobs {
                let data = json!({
                    "prompt_id": job.id,
                    "node_id": node_id,
                    "node_type": "KSampler",
                    "exception_type": "RuntimeError",
                    "exception_message": "failed by the test in X:\\comfyui\\samplers.py",
                });
                return Err(("execution_error", data));
            }
            if let Some(socket) = jobs.sockets.get(&job.client_id) {
                let data = json!({
                    "value": step, "max": steps, "prompt_id": job.id, "node": node_id,
                });
                let progress = json!({ "type": "progress", "data": data });
                let _ = socket.send(Message::text(progress.to_string()));
                let _ = socket.send(Message::binary(b"\0\0\0\x01\0\0\0\x01preview".as_slice()));
            }
            if behavior.drop_sockets {
                jobs.sockets.clear();
            }
        }
        Ok(())
    }

    fn save(&self, prefix: &str) -> Value {
        let file_name = format!("{prefix}_00001_.png");
        if let Some(directory) = &self.output_directory {
            fs::write(directory.join(&file_name), PICTURE).unwrap();
        }
        json!({ "filename": file_name, "subfolder": "", "type": "output" })
    }

    fn enqueue(&self, sent_id: Option<&str>, request: &Value) -> (String, u64) {
        let mut jobs = self.lock();
        jobs.last_number += 1;
        let number = jobs.last_number;
        let id = match sent_id {
            Some(id) => id.to_string(),
            None => format!("00000000-0000-4000-8000-{number:012}"),
        };
        jobs.waiting.push_back(Job {
            number,
            id: id.clone(),
            client_id: request["client_id"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
            graph: request["prompt"].clone(),
        });
        (id, number)
    }

    fn problem_of(&self, graph: &Value) -> Option<String> {
        if self.output_directory.is_none() {
            return Some("fake-engine has no --output-directory".to_string());
        }
        if self.control.behavior().refuse_jobs {
            return Some("refused by the test".to_string());
        }
        let Some(nodes) = graph.as_object().filter(|nodes| !nodes.is_empty()) else {
            return Some("the prompt has no nodes".to_string());
        };
        for (id, node) in nodes {
            let class_type = node["class_type"].as_str().unwrap_or_default();
            if !NODE_TYPES.contains(&class_type) {
                return Some(format!("node {id} has the unknown type '{class_type}'"));
            }
            let inputs = node["inputs"].as_object().into_iter().flatten();
            for (name, input) in inputs {
                let is_broken =
                    |link: &Vec<Value>| link[0].as_str().is_none_or(|id| !nodes.contains_key(id));
                if input.as_array().is_some_and(is_broken) {
                    return Some(format!("the input {name} of node {id} has no source"));
                }
            }
        }
        None
    }
}

fn in_order(graph: &Value) -> Vec<(&String, &Value)> {
    let mut nodes: Vec<_> = graph.as_object().into_iter().flatten().collect();
    nodes.sort_by_key(|(id, _)| id.parse::<u32>().unwrap_or(u32::MAX));
    nodes
}

async fn submit(State(comfyui): State<ComfyUi>, Json(request): Json<Value>) -> Response {
    let graph = &request["prompt"];
    if let Some(problem) = comfyui.problem_of(graph) {
        let error = json!({
            "type": "invalid_prompt", "message": problem, "details": "", "extra_info": {},
        });
        let answer = json!({ "error": error, "node_errors": {} });
        return (StatusCode::BAD_REQUEST, Json(answer)).into_response();
    }
    let sent_id = request.get("prompt_id").and_then(Value::as_str);
    if sent_id.is_some_and(|id| !is_job_id(id)) {
        let error = json!({
            "type": "invalid_prompt_id",
            "message": "prompt_id must be a valid UUID",
            "details": "",
            "extra_info": {},
        });
        let answer = json!({ "error": error, "node_errors": {} });
        return (StatusCode::BAD_REQUEST, Json(answer)).into_response();
    }
    let delay = Duration::from_millis(comfyui.control.behavior().submit_answer_delay_ms);
    let (id, number) = comfyui.enqueue(sent_id, &request);
    sleep(delay).await;
    Json(json!({ "prompt_id": id, "number": number, "node_errors": {} })).into_response()
}

/// A UUID in lower case with hyphens, the only form that ComfyUI accepts.
fn is_job_id(id: &str) -> bool {
    let is_hex = |part: &str| {
        let mut bytes = part.bytes();
        bytes.all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
    };
    let parts: Vec<&str> = id.split('-').collect();
    let lengths: Vec<usize> = parts.iter().map(|part| part.len()).collect();
    lengths == [8, 4, 4, 4, 12] && parts.into_iter().all(is_hex)
}

async fn history(State(comfyui): State<ComfyUi>, Path(prompt_id): Path<String>) -> Json<Value> {
    match comfyui.lock().history.get(&prompt_id) {
        Some(entry) => Json(json!({ prompt_id: entry })),
        None => Json(json!({})),
    }
}

async fn queue(State(comfyui): State<ComfyUi>) -> Response {
    if comfyui.control.fails_poll() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let jobs = comfyui.lock();
    let running: Vec<Value> = jobs.running.iter().map(Job::queue_item).collect();
    let pending: Vec<Value> = jobs.waiting.iter().map(Job::queue_item).collect();
    Json(json!({ "queue_running": running, "queue_pending": pending })).into_response()
}

async fn delete(State(comfyui): State<ComfyUi>, Json(request): Json<Value>) {
    let ids = request["delete"].as_array();
    let is_deleted = |job: &Job| ids.is_some_and(|ids| ids.iter().any(|id| *id == job.id));
    comfyui.lock().waiting.retain(|job| !is_deleted(job));
}

async fn interrupt(State(comfyui): State<ComfyUi>, Json(request): Json<Value>) {
    let mut jobs = comfyui.lock();
    let is_running = jobs
        .running
        .as_ref()
        .is_some_and(|job| request["prompt_id"] == job.id);
    if is_running {
        jobs.is_interrupted = true;
    }
}
