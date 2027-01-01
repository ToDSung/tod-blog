mod job_process;
mod spawn;
mod venv;

pub use job_process::JobProcess;

use std::ffi::OsString;
use std::fs::File;
use std::io;
use std::path::PathBuf;
use std::process::ExitStatus;
use std::time::Duration;

use tokio::time::Instant;

const POLL_INTERVAL: Duration = Duration::from_millis(50);

pub struct EngineCommand {
    pub program: PathBuf,
    pub arguments: Vec<OsString>,
    pub working_dir: PathBuf,
    /// Added to the environment of the server.
    pub environment: Vec<(OsString, OsString)>,
    /// Receives both stdout and stderr.
    pub output: File,
}

/// A started engine with all of its child processes.
pub trait EngineProcess: Send + Sync {
    /// Asks Windows to end every process. They can still be running when this returns.
    fn terminate(&self) -> io::Result<()>;

    /// Includes the console host (`conhost.exe`) that Windows starts for the engine.
    fn active_processes(&self) -> io::Result<u32>;

    /// `false` also for a process that has ended.
    fn contains(&self, process_id: u32) -> io::Result<bool>;

    /// `None` while the main process runs. Its children can outlive it.
    fn exit_status(&mut self) -> io::Result<Option<ExitStatus>>;
}

/// Returns the number of processes that are left: 0, or more when the time ran out.
pub async fn wait_until_empty(process: &dyn EngineProcess, timeout: Duration) -> io::Result<u32> {
    let deadline = Instant::now() + timeout;
    loop {
        let remaining = process.active_processes()?;
        if remaining == 0 || Instant::now() >= deadline {
            return Ok(remaining);
        }
        tokio::time::sleep(POLL_INTERVAL).await;
    }
}
