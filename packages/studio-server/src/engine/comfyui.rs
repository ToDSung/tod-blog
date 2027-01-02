use std::fs::{self, File};
use std::io;
use std::net::{Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use super::launch::{self, Launch};
use crate::config::ComfyuiConfig;
use crate::process::EngineCommand;

pub fn prepare(
    table: &ComfyuiConfig,
    data_dir: &Path,
    lora_dirs: &[PathBuf],
    output: File,
) -> io::Result<Launch> {
    let output_dir = output_dir(data_dir);
    fs::create_dir_all(&output_dir)?;
    let model_paths = model_paths(lora_dirs)?;
    let model_paths = launch::write_generated(data_dir, "comfyui-model-paths.json", &model_paths)?;
    let port = free_port()?;

    Ok(Launch {
        command: EngineCommand {
            program: table.python.clone(),
            arguments: vec![
                "main.py".into(),
                "--listen".into(),
                "127.0.0.1".into(),
                "--port".into(),
                port.to_string().into(),
                "--disable-auto-launch".into(),
                "--disable-all-custom-nodes".into(),
                "--disable-metadata".into(),
                "--output-directory".into(),
                output_dir.into(),
                "--extra-model-paths-config".into(),
                model_paths.into(),
            ],
            working_dir: table.dir.clone(),
            environment: launch::python_environment(),
            output,
        },
        port,
        key: None,
    })
}

/// ComfyUI writes its pictures here, until the store moves them.
pub fn output_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("comfyui-output")
}

/// ComfyUI opens the first file with the requested name, so `lora_dirs` must come before its own folders.
fn model_paths(lora_dirs: &[PathBuf]) -> io::Result<Value> {
    let mut studio = json!({ "is_default": true });
    let mut dirs = Vec::new();
    // ComfyUI puts each default folder in front of the previous one, which reverses the list again.
    for dir in lora_dirs.iter().rev() {
        let dir = dir.to_str().ok_or(io::ErrorKind::InvalidInput)?;
        dirs.push(dir.to_string());
    }
    if !dirs.is_empty() {
        studio["loras"] = dirs.join("\n").into();
    }
    Ok(json!({ "studio": studio }))
}

fn free_port() -> io::Result<u16> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    Ok(listener.local_addr()?.port())
}
