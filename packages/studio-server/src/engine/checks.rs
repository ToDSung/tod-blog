use std::io;

use super::{Engine, Ports, Resources, ports};
use crate::config::Thresholds;
use crate::process::EngineProcess;

pub enum PortOwner {
    Engine,
    /// The name and the PID, for the user.
    OtherProcess(String),
    Unknown,
}

/// Finds out whether only processes of the engine listen on its port.
pub fn port_owner(port: u16, engine: &dyn EngineProcess) -> io::Result<PortOwner> {
    let mut owner = PortOwner::Unknown;
    for listener in ports::listeners()? {
        if listener.port != port {
            continue;
        }
        let process_id = listener.process_id;
        if engine.contains(process_id)? {
            owner = PortOwner::Engine;
            continue;
        }
        return Ok(match ports::process_name(process_id)? {
            Some(name) => PortOwner::OtherProcess(format!("{name}（PID {process_id}）")),
            None => PortOwner::Unknown,
        });
    }
    Ok(owner)
}

/// Returns every reason why the engine must not start now, as one text for the user.
pub fn check_start(
    engine: Engine,
    ports: Ports,
    stray_port: Option<u16>,
    resources: &dyn Resources,
    thresholds: &Thresholds,
) -> Result<(), String> {
    let mut problems = port_problems(ports, stray_port);
    problems.extend(resource_problems(resources, thresholds));
    if problems.is_empty() {
        return Ok(());
    }
    Err(format!("無法啟動 {engine}：{}。", problems.join("；")))
}

fn port_problems(ports: Ports, stray_port: Option<u16>) -> Vec<String> {
    let listeners = match ports::listeners() {
        Ok(listeners) => listeners,
        Err(error) => {
            tracing::error!("cannot list the ports in use: {error}");
            return vec!["無法確認 port 是否已被使用".to_string()];
        }
    };
    let mut problems = Vec::new();
    let fixed_ports = [ports.basalt, ports.comfyui_default];
    let stray_port = stray_port.filter(|port| !fixed_ports.contains(port));
    for port in fixed_ports.into_iter().chain(stray_port) {
        // One program can listen on IPv4 and IPv6, so only the first match is named.
        let Some(listener) = listeners.iter().find(|listener| listener.port == port) else {
            continue;
        };
        let process_id = listener.process_id;
        let name = match ports::process_name(process_id) {
            Ok(Some(name)) => name,
            Ok(None) => "名稱不明的程式".to_string(),
            Err(error) => {
                tracing::error!("cannot read the name of process {process_id}: {error}");
                "名稱不明的程式".to_string()
            }
        };
        problems.push(format!(
            "port {port} 已被 {name}（PID {process_id}）使用，請先關閉該程式"
        ));
    }
    problems
}

fn resource_problems(resources: &dyn Resources, thresholds: &Thresholds) -> Vec<String> {
    let memory = resources.memory();
    if let Err(error) = &memory {
        tracing::error!("cannot check RAM and commit before the start: {error}");
    }
    let gpu = resources.gpu();
    if let Err(error) = &gpu {
        tracing::error!("cannot check VRAM before the start: {error}");
    }
    let ram = memory.as_ref().ok().map(|memory| memory.available_ram_mib);
    let commit = memory.ok().map(|memory| memory.available_commit_mib);
    let vram = gpu.ok().and_then(|gpu| gpu.available_vram_mib);

    let values = [
        ("RAM", ram, thresholds.start_ram_mib),
        ("commit", commit, thresholds.start_commit_mib),
        ("VRAM", vram, thresholds.start_vram_mib),
    ];
    let mut problems = Vec::new();
    for (name, available, threshold) in values {
        match available {
            None => problems.push(format!("讀不到可用 {name}，無法確認是否足夠")),
            Some(available) if available < threshold => problems.push(format!(
                "可用 {name} 是 {available} MiB，低於啟動門檻 {threshold} MiB"
            )),
            Some(_) => {}
        }
    }
    problems
}
