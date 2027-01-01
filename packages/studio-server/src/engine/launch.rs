use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::api_key::{ApiKey, KeyFile};
use super::{Engine, Ports, basalt, comfyui, output};
use crate::config::Config;
use crate::process::EngineCommand;

/// Everything that is ready before the process of an engine is created.
pub struct Launch {
    pub command: EngineCommand,
    /// The engine listens here, on 127.0.0.1.
    pub port: u16,
    pub key: Option<(ApiKey, KeyFile)>,
}

/// Returns the reason when `studio.toml` has no table for the engine.
pub fn check_table(engine: Engine, config: &Config) -> Result<(), String> {
    let has_table = match engine {
        Engine::Basalt => config.basalt.is_some(),
        Engine::ComfyUi => config.comfyui.is_some(),
    };
    if has_table {
        return Ok(());
    }
    let table = engine.key();
    Err(format!(
        "無法啟動 {engine}：studio.toml 沒有 [{table}] 設定。請加上設定並重新啟動 server。"
    ))
}

/// Writes the generated files and opens the output file.
pub fn prepare(engine: Engine, config: &Config, ports: Ports) -> io::Result<Launch> {
    let missing_table = || io::Error::other("the table is missing in the config file");
    let output = output::create(&config.data_dir, engine)?;
    match engine {
        Engine::Basalt => {
            let table = config.basalt.as_ref().ok_or_else(missing_table)?;
            basalt::prepare(table, &config.data_dir, ports.basalt, output)
        }
        Engine::ComfyUi => {
            let table = config.comfyui.as_ref().ok_or_else(missing_table)?;
            comfyui::prepare(table, &config.data_dir, &config.lora_dirs, output)
        }
    }
}

/// Writes `<data_dir>/engines/<name>` and returns its path.
pub fn write_generated(
    data_dir: &Path,
    name: &str,
    content: &serde_json::Value,
) -> io::Result<PathBuf> {
    let dir = data_dir.join("engines");
    fs::create_dir_all(&dir)?;
    let path = dir.join(name);
    fs::write(&path, content.to_string())?;
    Ok(path)
}

/// Without these, Python buffers its output and encodes it with the code page of Windows.
pub fn python_environment() -> Vec<(OsString, OsString)> {
    vec![
        ("PYTHONIOENCODING".into(), "utf-8".into()),
        ("PYTHONUNBUFFERED".into(), "1".into()),
    ]
}
