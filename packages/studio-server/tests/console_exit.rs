//! A real Ctrl+C. Windows sends it to every process of a console, so the server and the process that
//! sends it get a console of their own, without a window.
#![cfg(debug_assertions)]

use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use reqwest::{Client, Method};
use serde_json::{Value, json};
use tokio::time;
use windows_sys::Win32::System::Console::{
    CTRL_C_EVENT, GenerateConsoleCtrlEvent, GetConsoleProcessList, SetConsoleCtrlHandler,
};
use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

/// The line for the config file. Only the tests below set it.
const SETTING_VARIABLE: &str = "STUDIO_TEST_EXIT_SETTING";
const TIMEOUT: Duration = Duration::from_secs(60);

fn run_in_own_console(setting: &str) {
    let output = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "presses_ctrl_c", "--ignored", "--nocapture"])
        .env(SETTING_VARIABLE, setting)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .unwrap();
    let text = String::from_utf8_lossy(&output.stdout) + String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "{text}");
    assert!(text.contains("checked the files"), "{text}");
}

#[test]
fn ac_57_ctrl_c_clears_the_data() {
    run_in_own_console("clear_on_exit = true");
}

#[test]
fn ac_60_ctrl_c_keeps_the_data_without_the_setting() {
    run_in_own_console("");
}

/// Ends the server by force when a check fails.
struct Server(Child);

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[tokio::test]
#[ignore = "the other tests start this in a separate process with its own console"]
async fn presses_ctrl_c() {
    let Ok(setting) = std::env::var(SETTING_VARIABLE) else {
        return;
    };
    let mut ids = [0; 4];
    // SAFETY: the array has the length that is given.
    let count = unsafe { GetConsoleProcessList(ids.as_mut_ptr(), ids.len() as u32) };
    assert_eq!(count, 1, "Ctrl+C would reach other programs");
    // The server inherits whether Ctrl+C is ignored, and the test runner could ignore it.
    // SAFETY: no handler is passed.
    assert_ne!(unsafe { SetConsoleCtrlHandler(None, 0) }, 0);

    let folder = tempfile::tempdir().unwrap();
    let data_dir = folder.path().join("data");
    let (mut server, origin) = start_server(folder.path(), &setting);
    draw_until_the_first_image(&origin).await;
    fs::write(data_dir.join("images/my lake.png"), "lake").unwrap();

    // SAFETY: no handler is passed. This process itself ignores the Ctrl+C that follows.
    assert_ne!(unsafe { SetConsoleCtrlHandler(None, 1) }, 0);
    // SAFETY: the function takes only numbers. Group 0 is every process of this console.
    assert_ne!(unsafe { GenerateConsoleCtrlEvent(CTRL_C_EVENT, 0) }, 0);
    let wait = async {
        loop {
            if let Some(status) = server.0.try_wait().unwrap() {
                return status;
            }
            time::sleep(Duration::from_millis(20)).await;
        }
    };
    let status = time::timeout(TIMEOUT, wait).await.expect("no exit");
    assert_eq!(status.code(), Some(0));

    let files = |folder: &str| {
        let entries = fs::read_dir(data_dir.join(folder)).unwrap();
        entries
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect::<Vec<_>>()
    };
    if setting.is_empty() {
        assert_eq!(files("batches").len(), 1);
        assert_eq!(files("references").len(), 1);
        let images = files("images");
        // A picture with its record, and the file of the user.
        assert!(images.len() >= 3, "{images:?}");
    } else {
        for folder in ["batches", "references", "comfyui-output"] {
            assert!(files(folder).is_empty(), "{folder}: {:?}", files(folder));
        }
        assert_eq!(files("images"), ["my lake.png"]);
    }
    for folder in ["lora-menus", "prompts", "logs"] {
        assert!(!files(folder).is_empty(), "{folder}");
    }
    assert!(data_dir.join("new-batch.json").exists());
    assert!(!data_dir.join("clearing-not-finished").exists());
    println!("checked the files");
}

fn start_server(folder: &Path, setting: &str) -> (Server, String) {
    fs::create_dir_all(folder.join("loras/excluded")).unwrap();
    let config = format!(
        "{setting}\nport = 0\nlora_dirs = ['loras']\nlora_exclude_dirs = ['loras/excluded']\n\
         samplers = ['euler']\nschedulers = ['simple']\n\
         [[model_sets]]\nid = 'soft'\nname = 'Soft'\ndiffusion_model = 'soft.safetensors'\n\
         text_encoder = 'text.safetensors'\nvae = 'vae.safetensors'\n\
         defaults = {{ width = 768, height = 960, steps = 5, cfg = 1, \
         sampler = 'euler', scheduler = 'simple' }}\n"
    );
    let config_path = folder.join("studio.toml");
    fs::write(&config_path, config).unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_studio-server"))
        .arg("--fake-engines")
        .arg("--config")
        .arg(&config_path)
        // The server deletes old key files in its temporary folder.
        .env("TEMP", folder)
        .env("TMP", folder)
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stderr = BufReader::new(child.stderr.take().unwrap());
    let server = Server(child);
    let origin = loop {
        let mut line = String::new();
        assert_ne!(stderr.read_line(&mut line).unwrap(), 0, "no start");
        if let Some((_, origin)) = line.split_once("listening on ") {
            break origin.trim().to_string();
        }
    };
    // A full pipe would block the server.
    std::thread::spawn(move || stderr.read_to_end(&mut Vec::new()));
    (server, origin)
}

/// Returns while the server draws the next image, so that it has work to end.
async fn draw_until_the_first_image(origin: &str) {
    let client = Client::new();
    let request = |method: Method, path: &str| {
        let url = format!("{origin}/api{path}");
        client.request(method, url).header("Origin", origin)
    };
    let send = async |request: reqwest::RequestBuilder| -> Value {
        let response = request.send().await.unwrap().error_for_status().unwrap();
        serde_json::from_str(&response.text().await.unwrap()).unwrap_or_default()
    };
    let batch = async || loop {
        let mut response = request(Method::GET, "/events").send().await.unwrap();
        let mut event = Vec::new();
        while !event.ends_with(b"\n\n") {
            event.extend(response.chunk().await.unwrap().unwrap());
        }
        let event = String::from_utf8(event).unwrap();
        let data = event.lines().find_map(|line| line.strip_prefix("data: "));
        let mut data: Value = serde_json::from_str(data.unwrap()).unwrap();
        if data["batches"][0].is_object() {
            break data["batches"][0].take();
        }
        time::sleep(Duration::from_millis(20)).await;
    };

    let upload = request(Method::POST, "/references?fileName=lake.png");
    let reference = send(upload.body(b"\x89PNG\r\n\x1a\n lake".as_slice())).await;
    send(request(Method::POST, "/menus")).await;
    let template = json!({ "kind": "user", "name": "lake", "text": "a lake" });
    send(request(Method::PUT, "/templates").json(&template)).await;
    send(request(Method::POST, "/batches")).await;
    let mut draft = batch().await;
    let path = format!("/batches/{}", draft["id"].as_str().unwrap());
    let mut settings = draft["settings"].take();
    settings["promptMode"] = json!("direct");
    settings["userPrompt"] = json!("a mountain lake");
    settings["imagesPerPrompt"] = json!(8);
    settings["reference"] = reference;
    let content = json!({ "prompts": [], "settings": settings });
    send(request(Method::PUT, &path).json(&content)).await;
    send(request(Method::POST, &format!("{path}/save-as-defaults"))).await;
    let work = json!({ "work": "images" });
    send(request(Method::POST, &format!("{path}/submit")).json(&work)).await;

    let wait = async {
        while batch().await["images"][0]["state"] != "complete" {
            time::sleep(Duration::from_millis(20)).await;
        }
    };
    time::timeout(TIMEOUT, wait).await.expect("no image");
    assert_eq!(batch().await["status"]["kind"], "generating");
}
