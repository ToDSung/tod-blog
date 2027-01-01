mod activity;
mod api_key;
mod basalt;
mod checks;
mod comfyui;
mod critical;
mod health;
mod launch;
mod manager;
mod output;
mod ports;
mod run;
mod supervisor;

pub use activity::follow_activity;
pub use api_key::ApiKey;
pub(crate) use comfyui::output_dir as comfyui_output_dir;
pub use health::{HealthCheck, HttpHealthCheck};
pub use manager::{Connection, EngineManager};
pub use supervisor::Dependencies;

use std::fmt;
use std::io;

use serde::{Deserialize, Serialize};

use crate::monitor::{GpuSample, MemorySample, Readings};
use crate::process::{EngineCommand, EngineProcess, JobProcess};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Engine {
    Basalt,
    ComfyUi,
}

impl Engine {
    /// The name of the table in `studio.toml` and of the output file.
    fn key(self) -> &'static str {
        match self {
            Engine::Basalt => "basalt",
            Engine::ComfyUi => "comfyui",
        }
    }
}

impl fmt::Display for Engine {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Engine::Basalt => "basalt",
            Engine::ComfyUi => "ComfyUI",
        })
    }
}

/// Its JSON is `EngineState` in `packages/studio/api/types.ts`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum EngineState {
    Stopped,
    Starting { engine: Engine },
    Running { engine: Engine },
    Stopping { engine: Engine },
    Failed { engine: Engine, reason: String },
}

/// Why a running engine is gone.
#[derive(Debug, Clone, PartialEq)]
pub enum EngineEnd {
    /// By a request to stop or to switch.
    Stopped,
    Failed(String),
}

/// No engine starts while one of these is in use by another program.
#[derive(Debug, Clone, Copy)]
pub struct Ports {
    /// basalt listens here.
    pub basalt: u16,
    /// Only checked, because a ComfyUI that was started outside of Studio listens here.
    pub comfyui_default: u16,
}

impl Default for Ports {
    fn default() -> Self {
        Self {
            basalt: 8080,
            comfyui_default: 8188,
        }
    }
}

pub trait ProcessStarter: Send + Sync {
    fn start(&self, command: EngineCommand) -> io::Result<Box<dyn EngineProcess>>;
}

pub struct JobProcessStarter;

impl ProcessStarter for JobProcessStarter {
    fn start(&self, command: EngineCommand) -> io::Result<Box<dyn EngineProcess>> {
        Ok(Box::new(JobProcess::start(command)?))
    }
}

/// The latest values. A value that is too old is an error.
pub trait Resources: Send + Sync {
    fn memory(&self) -> MemorySample;
    fn gpu(&self) -> GpuSample;
}

impl Resources for Readings {
    fn memory(&self) -> MemorySample {
        self.memory()
    }

    fn gpu(&self) -> GpuSample {
        self.gpu()
    }
}
