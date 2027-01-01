use std::fs;
use std::net::Ipv4Addr;
use std::path::Path;
use std::sync::Mutex;

use serde_json::{Value, json};
use studio_server::api::{self, Events};
use studio_server::batch::queue::{BatchQueue, EngineClients};
use studio_server::engine::{Engine, EngineManager, EngineState};
use tokio::net::TcpListener;
use tokio::sync::mpsc;

use crate::processes::start_manager;
use crate::support::{FakeResources, World, config, wait_for_state};

struct Api {
    origin: String,
    client: reqwest::Client,
}

impl Api {
    async fn serve(manager: EngineManager, data_dir: &Path) -> Self {
        let clients = EngineClients {
            data_dir: data_dir.to_path_buf(),
        };
        let samples = mpsc::unbounded_channel().1;
        let config = config(data_dir);
        let queue = BatchQueue::start(config.clone(), manager, clients, samples).unwrap();
        let events = Events::start(&config, queue.clone(), FakeResources::plenty()).await;
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let router = api::router(port, None, queue, events);
        tokio::spawn(async move { axum::serve(listener, router).await });
        Self {
            origin: format!("http://127.0.0.1:{port}"),
            client: reqwest::Client::new(),
        }
    }

    async fn get(&self, path: &str) -> (u16, String) {
        let request = self.client.get(format!("{}{path}", self.origin));
        answer(request).await
    }

    /// Everything that the UI gets when it connects.
    async fn first_event(&self) -> (u16, String) {
        let request = self.client.get(format!("{}/api/events", self.origin));
        let mut response = request.send().await.unwrap();
        let mut body = Vec::new();
        while !body.ends_with(b"\n\n") {
            body.extend(response.chunk().await.unwrap().unwrap());
        }
        (response.status().as_u16(), String::from_utf8(body).unwrap())
    }

    async fn post(&self, path: &str, body: Option<Value>) -> (u16, String) {
        let request = self.client.post(format!("{}{path}", self.origin));
        let request = request.header("Origin", &self.origin);
        match body {
            Some(body) => answer(request.json(&body)).await,
            None => answer(request).await,
        }
    }
}

async fn answer(request: reqwest::RequestBuilder) -> (u16, String) {
    let response = request.send().await.unwrap();
    (response.status().as_u16(), response.text().await.unwrap())
}

fn parse((status, body): (u16, String)) -> (u16, Value) {
    (status, serde_json::from_str(&body).unwrap())
}

/// Every file below `dir`, with its content.
fn files(dir: &Path) -> Vec<(String, String)> {
    let mut files = Vec::new();
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            files.extend(self::files(&path));
        } else {
            let content = String::from_utf8_lossy(&fs::read(&path).unwrap()).into_owned();
            files.push((path.display().to_string(), content));
        }
    }
    files
}

#[tokio::test]
async fn ac_33_api_key_is_in_no_log_no_file_and_no_response() {
    let server_log = tempfile::NamedTempFile::new().unwrap();
    let subscriber = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::TRACE)
        .with_writer(Mutex::new(server_log.reopen().unwrap()))
        .finish();
    // Global, because tests without a subscriber on other threads can switch off a local one.
    tracing::subscriber::set_global_default(subscriber).unwrap();
    let engines = start_manager(&[]);
    let api = Api::serve(engines.manager.clone(), engines.data_dir.path()).await;
    let start = json!({ "engine": "basalt" });
    let mut responses = vec![api.post("/api/engine/start", Some(start.clone())).await];
    let running = EngineState::Running {
        engine: Engine::Basalt,
    };
    wait_for_state(&engines.manager, &running).await;
    for path in [
        "/api/engine",
        "/api/engine/output",
        "/api/health",
        "/api/prompt-files",
    ] {
        responses.push(api.get(path).await);
    }
    responses.push(api.first_event().await);
    responses.push(api.post("/api/engine/start", Some(start)).await);
    responses.push(api.post("/api/engine/retry", None).await);
    responses.push(api.post("/api/engine/stop", None).await);

    let (key_path, key) = engines.records.keys.lock().unwrap().remove(0);
    assert_eq!(key.len(), 64);
    assert!(!key_path.exists());
    let (_, output) = &responses[2];
    let lines: Vec<String> = serde_json::from_str(output).unwrap();
    let port_line = format!("port={}", engines.ports.basalt);
    assert!(lines.contains(&port_line), "{output}");
    for (status, body) in &responses {
        assert!(!body.is_empty(), "{status}");
        assert!(!body.contains(&key), "{body}");
    }
    wait_for_state(&engines.manager, &EngineState::Stopped).await;
    let server_log = fs::read(server_log.path()).unwrap();
    let server_log = String::from_utf8_lossy(&server_log);
    for message in [
        "basalt is starting",
        "basalt is running",
        "no engine is running",
    ] {
        assert!(server_log.contains(message), "{message} is missing");
    }
    assert!(!server_log.contains(&key), "the server log has the key");
    let files = files(engines.data_dir.path());
    assert!(files.iter().any(|(path, _)| path.ends_with("basalt.log")));
    for (path, content) in files {
        assert!(!content.contains(&key), "{path}");
    }
}

#[tokio::test]
async fn answers_show_the_state_that_the_engine_enters_first() {
    let engines = start_manager(&["--ready-after-ms", "60000"]);
    let api = Api::serve(engines.manager.clone(), engines.data_dir.path()).await;
    assert_eq!(
        parse(api.get("/api/engine").await),
        (200, json!({ "state": "stopped" }))
    );

    let body = json!({ "engine": "basalt" });
    let answer = parse(api.post("/api/engine/start", Some(body)).await);
    let starting = json!({ "state": "starting", "engine": "basalt" });
    assert_eq!(answer, (200, starting));

    let body = json!({ "engine": "comfyUi" });
    let answer = parse(api.post("/api/engine/start", Some(body)).await);
    let starting = json!({ "state": "starting", "engine": "comfyUi" });
    assert_eq!(answer, (200, starting));

    let answer = parse(api.post("/api/engine/stop", None).await);
    let stopping = json!({ "state": "stopping", "engine": "comfyUi" });
    assert_eq!(answer, (200, stopping));
    wait_for_state(&engines.manager, &EngineState::Stopped).await;

    let (status, lines) = parse(api.get("/api/engine/output").await);
    assert_eq!(status, 200);
    assert!(lines.is_array(), "{lines}");
}

#[tokio::test]
async fn refusals_are_409_with_a_message() {
    let world = World::with_config(|config| config.basalt = None);
    let api = Api::serve(world.manager.clone(), world.data_dir.path()).await;

    let body = json!({ "engine": "basalt" });
    let (status, answer) = parse(api.post("/api/engine/start", Some(body)).await);
    assert_eq!(status, 409);
    assert!(answer["message"].as_str().unwrap().contains("[basalt]"));

    let (status, answer) = parse(api.post("/api/engine/retry", None).await);
    assert_eq!(status, 409);
    assert!(answer["message"].as_str().unwrap().contains("不需要重試"));
}

#[tokio::test]
async fn failed_state_has_a_reason_without_local_paths() {
    let world = World::new();
    *world.start_error.lock().unwrap() = Some(2);
    let api = Api::serve(world.manager.clone(), world.data_dir.path()).await;
    let body = json!({ "engine": "comfyUi" });
    api.post("/api/engine/start", Some(body)).await;

    let (_, state) = parse(api.get("/api/engine").await);

    assert_eq!(state["state"], "failed");
    assert_eq!(state["engine"], "comfyUi");
    let reason = state["reason"].as_str().unwrap();
    assert!(!reason.contains(":\\"), "{reason}");
}
