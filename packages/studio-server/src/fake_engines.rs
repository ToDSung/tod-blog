//! `--fake-engines`: everything works as usual, except that `fake-engine` takes the place of basalt
//! and ComfyUI.

use std::error::Error;
use std::ffi::OsString;
use std::io;
use std::net::{Ipv4Addr, TcpListener};
use std::path::PathBuf;

use studio_server::config::{BasaltConfig, ComfyuiConfig, Config};
use studio_server::engine::{Dependencies, HttpHealthCheck, Ports, ProcessStarter, Resources};
use studio_server::monitor::{Gpu, GpuSample, Memory, MemorySample};
use studio_server::process::{EngineCommand, EngineProcess, JobProcess};
use tokio::sync::mpsc;
use tokio::time::Instant;

const PLENTY_MIB: u64 = u64::MAX;

/// Replaces the tables of the engines in `config`, which the user may have left out.
pub fn prepare(
    config: &mut Config,
) -> Result<(Ports, Dependencies<HttpHealthCheck>), Box<dyn Error>> {
    let program = std::env::current_exe()?.with_file_name("fake-engine.exe");
    if !program.is_file() {
        let path = program.display();
        return Err(format!("cannot find {path}; run `cargo build` first").into());
    }
    config.basalt = Some(BasaltConfig {
        program: program.clone(),
        model: "fake-model".into(),
    });
    config.comfyui = Some(ComfyuiConfig {
        python: program.clone(),
        dir: program.with_file_name(""),
    });

    let ports = Ports {
        basalt: free_port()?,
        // No program listens on port 0, so a ComfyUI of the user is no reason to refuse a start.
        comfyui_default: 0,
    };
    let dependencies = Dependencies {
        starter: Box::new(FakeEngineStarter {
            program,
            basalt_port: ports.basalt,
        }),
        health_check: HttpHealthCheck::new()?,
        resources: Box::new(PlentyOfMemory),
        memory_samples: mpsc::unbounded_channel().1,
    };
    Ok((ports, dependencies))
}

fn free_port() -> io::Result<u16> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    Ok(listener.local_addr()?.port())
}

/// The fake engines need almost no memory, so the thresholds must not stop them.
struct PlentyOfMemory;

impl Resources for PlentyOfMemory {
    fn memory(&self) -> MemorySample {
        Ok(Memory {
            read_at: Instant::now(),
            available_ram_mib: PLENTY_MIB,
            available_commit_mib: PLENTY_MIB,
        })
    }

    fn gpu(&self) -> GpuSample {
        Ok(Gpu {
            read_at: Instant::now(),
            available_vram_mib: Some(PLENTY_MIB),
            total_vram_mib: None,
            usage_percent: None,
            temperature_c: None,
        })
    }
}

struct FakeEngineStarter {
    program: PathBuf,
    basalt_port: u16,
}

impl ProcessStarter for FakeEngineStarter {
    fn start(&self, mut command: EngineCommand) -> io::Result<Box<dyn EngineProcess>> {
        command.arguments = arguments(&command.arguments, self.basalt_port);
        command.program = self.program.clone();
        command.working_dir = self.program.with_file_name("");
        // The Job Object of the process ends it with the server, also after a crash.
        command.arguments.push("--no-time-limit".into());
        Ok(Box::new(JobProcess::start(command)?))
    }
}

/// basalt gets its port in a file, and ComfyUI gets everything as arguments.
fn arguments(real: &[OsString], basalt_port: u16) -> Vec<OsString> {
    let is_basalt = real.first().is_some_and(|argument| argument == "serve");
    if is_basalt {
        return vec!["--port".into(), basalt_port.to_string().into()];
    }
    let mut arguments = Vec::new();
    for pair in real.windows(2) {
        if pair[0] == "--port" || pair[0] == "--output-directory" {
            arguments.extend_from_slice(pair);
        }
    }
    arguments
}
