use std::fs;
use std::path::Path;

use serde_json::{Value, json};
use studio_server::engine::Engine;

use crate::support::{Started, World, argument};

fn read_json(path: impl AsRef<Path>) -> Value {
    serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
}

fn assert_python_environment(started: &Started) {
    for (name, value) in [("PYTHONIOENCODING", "utf-8"), ("PYTHONUNBUFFERED", "1")] {
        let variable = (name.into(), value.into());
        assert!(started.environment.contains(&variable), "{name}");
    }
}

#[tokio::test(start_paused = true)]
async fn basalt_gets_its_config_file_and_key_file() {
    let world = World::new();
    world.manager.start(Engine::Basalt).await.unwrap();

    let started = world.started().remove(0);
    assert_eq!(started.program, Path::new("X:\\release\\bin\\basalt.exe"));
    assert_eq!(started.working_dir, Path::new("X:\\release"));
    assert_python_environment(&started);
    let config_path = world.data_dir.path().join("engines").join("basalt.json");
    let arguments = [
        "serve".into(),
        "--config".into(),
        config_path.clone().into_os_string(),
        "--api-key-file".into(),
        started.key_path().into_os_string(),
    ];
    assert_eq!(started.arguments, arguments);
    assert!(started.key_path().starts_with(std::env::temp_dir()));
    assert_eq!(
        read_json(config_path),
        json!({
            "version": 2,
            "models": [{
                "model": "X:\\model",
                "alias": "qwen4",
                "gpu": 0,
                "max-context": 32768,
                "kv": "int8",
                "vision": "dynamic",
                "ram-reserve-mib": 3072,
            }],
            "server": { "port": world.ports.basalt },
        })
    );
}

#[tokio::test(start_paused = true)]
async fn comfyui_gets_only_safe_arguments() {
    let world = World::new();
    world.manager.start(Engine::ComfyUi).await.unwrap();

    let started = world.started().remove(0);
    assert_eq!(started.program, Path::new("X:\\venv\\python.exe"));
    assert_eq!(started.working_dir, Path::new("X:\\comfyui"));
    assert_python_environment(&started);
    let data_dir = world.data_dir.path();
    let output_dir = data_dir.join("comfyui-output");
    assert!(output_dir.is_dir());
    let port = argument(&started.arguments, "--port");
    let model_paths = data_dir.join("engines").join("comfyui-model-paths.json");
    let arguments = [
        "main.py".into(),
        "--listen".into(),
        "127.0.0.1".into(),
        "--port".into(),
        port.clone().into(),
        "--disable-auto-launch".into(),
        "--disable-all-custom-nodes".into(),
        "--disable-metadata".into(),
        "--output-directory".into(),
        output_dir.into_os_string(),
        "--extra-model-paths-config".into(),
        model_paths.into_os_string(),
    ];
    assert_eq!(started.arguments, arguments);
    let connection = world.manager.connect(Engine::ComfyUi).await.unwrap();
    assert_eq!(connection.base_url, format!("http://127.0.0.1:{port}"));
    assert!(connection.api_key.is_none());
}

#[tokio::test(start_paused = true)]
async fn comfyui_searches_the_lora_dirs_before_its_own_folders() {
    let world = World::new();
    world.manager.start(Engine::ComfyUi).await.unwrap();

    let started = world.started().remove(0);
    let path = argument(&started.arguments, "--extra-model-paths-config");
    // ComfyUI puts each folder in front of the previous one, so the first of `lora_dirs` is last.
    let loras = "X:\\more \u{6a21}\u{578b}\nX:\\loras";
    assert_eq!(
        read_json(path),
        json!({ "studio": { "is_default": true, "loras": loras } })
    );
}

#[tokio::test(start_paused = true)]
async fn comfyui_gets_no_lora_key_without_lora_dirs() {
    let world = World::with_config(|config| config.lora_dirs.clear());
    world.manager.start(Engine::ComfyUi).await.unwrap();

    let started = world.started().remove(0);
    let path = argument(&started.arguments, "--extra-model-paths-config");
    assert_eq!(read_json(path), json!({ "studio": { "is_default": true } }));
}
