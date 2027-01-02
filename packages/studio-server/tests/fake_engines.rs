//! `studio-server --fake-engines` as its own process.
#![cfg(debug_assertions)]

use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use reqwest::{Client, Method};
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::net::TcpStream;
use tokio::time;

struct Server {
    child: Child,
    origin: String,
    client: Client,
    folder: TempDir,
    log: Arc<Mutex<Vec<String>>>,
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Server {
    /// Without the tables of the engines, and with thresholds that refuse every real engine.
    fn start() -> Self {
        Self::start_with("", |_| {})
    }

    /// `prepare` gets the data folder before the server starts.
    fn start_with(setting: &str, prepare: impl FnOnce(&Path)) -> Self {
        let folder = tempfile::tempdir().unwrap();
        prepare(&folder.path().join("data"));
        fs::create_dir_all(folder.path().join("loras/excluded")).unwrap();
        let config = format!(
            "{setting}\nport = 0\ndata_dir = 'data'\nlora_dirs = ['loras']\n\
            lora_exclude_dirs = ['loras/excluded']\n\
            samplers = ['euler']\nschedulers = ['simple']\n\
            [thresholds]\nstart_ram_mib = 1000000000\nwarning_ram_mib = 1000000000\n\
            critical_ram_mib = 1000000000\n\
            [[model_sets]]\nid = 'soft'\nname = 'Soft'\ndiffusion_model = 'soft.safetensors'\n\
            text_encoder = 'text.safetensors'\nvae = 'vae.safetensors'\n\
            defaults = {{ width = 768, height = 960, steps = 5, cfg = 1, \
            sampler = 'euler', scheduler = 'simple' }}\n"
        );
        let config_path = folder.path().join("studio.toml");
        fs::write(&config_path, config).unwrap();
        let mut child = Command::new(env!("CARGO_BIN_EXE_studio-server"))
            .arg("--fake-engines")
            .arg("--config")
            .arg(&config_path)
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut lines = BufReader::new(child.stderr.take().unwrap()).lines();
        let origin = lines
            .by_ref()
            .map_while(Result::ok)
            .find_map(|line| Some(line.split_once("listening on ")?.1.to_string()))
            .expect("the server did not start");
        // A full pipe would block the server.
        let log = Arc::new(Mutex::new(Vec::new()));
        let writer = log.clone();
        thread::spawn(move || {
            for line in lines.map_while(Result::ok) {
                writer.lock().unwrap().push(line);
            }
        });
        Self {
            child,
            origin,
            client: Client::new(),
            folder,
            log,
        }
    }

    fn data_dir(&self) -> PathBuf {
        self.folder.path().join("data")
    }

    /// Everything after the line with the address.
    fn log(&self) -> String {
        self.log.lock().unwrap().join("\n")
    }

    async fn send(&self, method: Method, path: &str, body: Value) -> Vec<u8> {
        let request = self
            .client
            .request(method, format!("{}/api{path}", self.origin))
            .header("Origin", &self.origin)
            .json(&body);
        let response = request.send().await.unwrap();
        let status = response.status();
        let body = response.bytes().await.unwrap().to_vec();
        assert!(
            status.is_success(),
            "{path}: {}",
            String::from_utf8_lossy(&body)
        );
        body
    }

    async fn post(&self, path: &str, body: Value) -> Value {
        let body = self.send(Method::POST, path, body).await;
        serde_json::from_slice(&body).unwrap_or_default()
    }

    /// What a new client of the events gets.
    async fn data(&self) -> Value {
        let url = format!("{}/api/events", self.origin);
        let mut response = self.client.get(url).send().await.unwrap();
        let mut event = Vec::new();
        while !event.ends_with(b"\n\n") {
            event.extend(response.chunk().await.unwrap().unwrap());
        }
        let event = String::from_utf8(event).unwrap();
        let data = event.lines().find_map(|line| line.strip_prefix("data: "));
        serde_json::from_str(data.unwrap()).unwrap()
    }

    async fn wait_for_batch(&self, status: &str) -> Value {
        let wait = async {
            loop {
                let batch = self.data().await["batches"]
                    .get(0)
                    .cloned()
                    .unwrap_or_default();
                if batch["status"]["kind"] == status {
                    return batch;
                }
                time::sleep(Duration::from_millis(50)).await;
            }
        };
        let batch = time::timeout(Duration::from_secs(50), wait).await;
        batch.unwrap_or_else(|_| panic!("the batch did not become {status}"))
    }

    async fn engine_port(&self) -> u16 {
        let url = format!("{}/api/engine/output", self.origin);
        let response = self.client.get(url).send().await.unwrap();
        let lines: Vec<String> = response.json().await.unwrap();
        let port = lines.iter().find_map(|line| line.strip_prefix("port="));
        port.unwrap().parse().unwrap()
    }
}

#[tokio::test]
async fn batch_is_drawn_and_the_engine_ends_with_the_server() {
    let mut server = Server::start();
    let id = server.post("/batches", Value::Null).await["id"].take();
    let path = format!("/batches/{}", id.as_str().unwrap());
    let mut settings = server.wait_for_batch("draft").await["settings"].take();
    settings["userPrompt"] = json!("a mountain lake");
    settings["promptCount"] = json!(1);
    settings["imagesPerPrompt"] = json!(1);
    let content = json!({ "prompts": [], "settings": settings });
    server.send(Method::PUT, &path, content).await;

    let submit = format!("{path}/submit");
    server.post(&submit, json!({ "work": "prompts" })).await;
    server.wait_for_batch("review").await;
    server.post(&submit, json!({ "work": "images" })).await;
    let batch = server.wait_for_batch("done").await;

    let image = batch["images"][0]["id"].as_str().unwrap();
    let path = format!("/images/{image}");
    let picture = server.send(Method::GET, &path, Value::Null).await;
    assert!(picture.starts_with(b"\x89PNG"));

    let port = server.engine_port().await;
    assert!(TcpStream::connect(("127.0.0.1", port)).await.is_ok());
    // Ends at once, as in a crash, so the server itself stops nothing.
    server.child.kill().unwrap();
    server.child.wait().unwrap();
    let wait = async {
        while TcpStream::connect(("127.0.0.1", port)).await.is_ok() {
            time::sleep(Duration::from_millis(50)).await;
        }
    };
    let has_ended = time::timeout(Duration::from_secs(10), wait).await.is_ok();
    assert!(has_ended, "the fake engine is still there");
}

#[tokio::test]
async fn picture_with_an_unreadable_record_stays_and_is_named_in_the_log() {
    let name = "images/0a1b2c3d4e5f60718293a4b5c6d7e8f9";
    let server = Server::start_with("", |data_dir| {
        fs::create_dir_all(data_dir.join("images")).unwrap();
        fs::write(data_dir.join(format!("{name}.json")), "{").unwrap();
        fs::write(data_dir.join(format!("{name}.png")), "lake").unwrap();
    });
    let id = server.post("/batches", Value::Null).await["id"].take();
    let path = format!("/batches/{}", id.as_str().unwrap());

    server.send(Method::DELETE, &path, Value::Null).await;

    let expected = format!("{name}.json is unreadable and could belong to the deleted batch");
    let wait = async {
        while !server.log().contains(&expected) {
            time::sleep(Duration::from_millis(20)).await;
        }
    };
    let is_logged = time::timeout(Duration::from_secs(10), wait).await.is_ok();
    assert!(is_logged, "{}", server.log());
    assert!(server.data_dir().join(format!("{name}.png")).exists());
}
