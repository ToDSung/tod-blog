use std::future;
use std::time::Duration;

use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::JoinSet;
use tokio::time::{self, Instant};

use super::api_key::{ApiKey, KeyFile};
use super::critical::CriticalValues;
use super::{Engine, EngineEnd, HealthCheck, Resources};
use crate::process::EngineProcess;

pub const READY_TIMEOUT: Duration = Duration::from_secs(120);
const START_CHECK_INTERVAL: Duration = Duration::from_secs(1);
const RUNNING_CHECK_INTERVAL: Duration = Duration::from_secs(2);
const MAX_FAILED_CHECKS: u32 = 5;
const EXIT_POLL_INTERVAL: Duration = Duration::from_millis(200);
const MEMORY_POLL_INTERVAL: Duration = Duration::from_secs(1);
const MAX_TIME_WITHOUT_MEMORY: Duration = Duration::from_secs(10);

/// An engine from the creation of its process until the processes are ended.
pub struct Run {
    pub engine: Engine,
    pub process: Box<dyn EngineProcess>,
    pub port: u16,
    pub base_url: String,
    pub api_key: Option<ApiKey>,
    pub key_file: Option<KeyFile>,
    pub started_at: Instant,
    pub is_ready: bool,
    pub critical_values: CriticalValues,
    /// Tells the users of the engine that it is gone.
    pub end: watch::Sender<Option<EngineEnd>>,
    pub health: HealthWatch,
    pub memory_read_at: Instant,
}

pub enum RunEvent {
    /// The engine has passed a health check. Dropping the sender asks for another check.
    Healthy(oneshot::Sender<()>),
    Failed(String),
}

/// Waits forever without a run. Every command and memory sample drops this future, so a wait in it
/// must continue from values in `Run`. A health check cannot, so it runs in its own task.
pub async fn next_event(run: &mut Option<Run>, resources: &dyn Resources) -> RunEvent {
    let Some(run) = run else {
        return future::pending().await;
    };
    let engine = run.engine;
    tokio::select! {
        biased;
        reason = wait_for_exit(engine, run.process.as_mut()) => RunEvent::Failed(reason),
        reason = wait_for_lost_memory(resources, &mut run.memory_read_at) => RunEvent::Failed(reason),
        () = time::sleep_until(run.started_at + READY_TIMEOUT), if !run.is_ready => {
            let seconds = READY_TIMEOUT.as_secs();
            tracing::error!("{engine} was not ready after {seconds} s");
            RunEvent::Failed(format!("{engine} 在 {seconds} 秒內沒有就緒"))
        }
        event = run.health.events.recv() => event.unwrap_or_else(|| {
            tracing::error!("the health checks of {engine} have ended unexpectedly");
            RunEvent::Failed(format!("{engine} 的健康檢查意外中斷"))
        }),
    }
}

async fn wait_for_exit(engine: Engine, process: &mut dyn EngineProcess) -> String {
    loop {
        match process.exit_status() {
            Ok(None) => time::sleep(EXIT_POLL_INTERVAL).await,
            Ok(Some(status)) => {
                tracing::error!("{engine} ended by itself: {status}");
                let code = status.code().unwrap_or_default();
                return format!("{engine} 自行結束，結束代碼是 {code}，原因請查看引擎輸出");
            }
            Err(error) => {
                tracing::error!("cannot read the exit status of {engine}: {error}");
                return format!("無法確認 {engine} 是否仍在執行");
            }
        }
    }
}

/// Without memory values, nothing could protect the computer from running out of memory.
async fn wait_for_lost_memory(resources: &dyn Resources, read_at: &mut Instant) -> String {
    loop {
        if let Ok(memory) = resources.memory() {
            *read_at = memory.read_at;
        }
        if read_at.elapsed() >= MAX_TIME_WITHOUT_MEMORY {
            let seconds = MAX_TIME_WITHOUT_MEMORY.as_secs();
            tracing::error!("no RAM and commit values for {seconds} s");
            return format!(
                "連續 {seconds} 秒讀不到可用 RAM 與 commit，無法判斷記憶體是否不足，所以結束引擎"
            );
        }
        time::sleep(MEMORY_POLL_INTERVAL).await;
    }
}

/// The health checks of one run. Dropping it ends them.
pub struct HealthWatch {
    events: mpsc::UnboundedReceiver<RunEvent>,
    task: JoinSet<()>,
}

impl HealthWatch {
    pub fn start(engine: Engine, base_url: String, health_check: impl HealthCheck) -> Self {
        let (sender, events) = mpsc::unbounded_channel();
        let mut task = JoinSet::new();
        task.spawn(async move {
            wait_until_ready(engine, &base_url, &health_check, &sender).await;
            let reason = wait_for_failed_checks(engine, &base_url, &health_check).await;
            let _ = sender.send(RunEvent::Failed(reason));
        });
        Self { events, task }
    }

    pub fn stop(&mut self) {
        self.task.abort_all();
    }
}

async fn wait_until_ready(
    engine: Engine,
    base_url: &str,
    health_check: &impl HealthCheck,
    events: &mpsc::UnboundedSender<RunEvent>,
) {
    loop {
        let next_check = Instant::now() + START_CHECK_INTERVAL;
        if health_check.check(engine, base_url).await.is_ok() {
            let (confirm, confirmed) = oneshot::channel();
            let _ = events.send(RunEvent::Healthy(confirm));
            if confirmed.await.is_ok() {
                return;
            }
        }
        time::sleep_until(next_check).await;
    }
}

async fn wait_for_failed_checks(
    engine: Engine,
    base_url: &str,
    health_check: &impl HealthCheck,
) -> String {
    let mut failed_checks = 0;
    let mut next_check = Instant::now() + RUNNING_CHECK_INTERVAL;
    loop {
        time::sleep_until(next_check).await;
        next_check = Instant::now() + RUNNING_CHECK_INTERVAL;
        let Err(reason) = health_check.check(engine, base_url).await else {
            failed_checks = 0;
            continue;
        };
        failed_checks += 1;
        if failed_checks >= MAX_FAILED_CHECKS {
            tracing::error!("{engine} failed {MAX_FAILED_CHECKS} health checks in a row");
            return format!(
                "{engine} 連續 {MAX_FAILED_CHECKS} 次沒有通過健康檢查，最後一次是{reason}"
            );
        }
    }
}
