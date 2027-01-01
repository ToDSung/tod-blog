use std::fs::File;
use std::io;
use std::path::Path;

use serde_json::json;

use super::api_key::{ApiKey, KeyFile};
use super::launch::{self, Launch};
use crate::config::BasaltConfig;
use crate::process::EngineCommand;

/// After the load, basalt takes a few more GB for a moment, and it exits when less than 1 GiB is left.
/// With a smaller reserve, each switch back to basalt also leaves less commit, because Windows pages
/// out other programs and basalt fills the RAM that this frees.
const RAM_RESERVE_MIB: u32 = 5120;

pub fn prepare(
    table: &BasaltConfig,
    data_dir: &Path,
    port: u16,
    output: File,
) -> io::Result<Launch> {
    let release_dir = table.program.parent().and_then(Path::parent);
    let release_dir = release_dir.ok_or(io::ErrorKind::NotFound)?;
    let config = json!({
        "version": 2,
        "models": [{
            "model": table.model,
            "alias": "qwen4",
            "gpu": 0,
            "max-context": 32768,
            "kv": "int8",
            "vision": "dynamic",
            "ram-reserve-mib": RAM_RESERVE_MIB,
        }],
        "server": { "port": port },
    });
    let config_path = launch::write_generated(data_dir, "basalt.json", &config)?;
    let key = ApiKey::random()?;
    let key_file = KeyFile::create(&key)?;

    Ok(Launch {
        command: EngineCommand {
            program: table.program.clone(),
            arguments: vec![
                "serve".into(),
                "--config".into(),
                config_path.into(),
                "--api-key-file".into(),
                key_file.path().into(),
            ],
            working_dir: release_dir.to_path_buf(),
            environment: launch::python_environment(),
            output,
        },
        port,
        key: Some((key, key_file)),
    })
}
