use std::io;
use std::time::Duration;

use tokio::sync::{mpsc, oneshot, watch};
use tokio::time::{self, Instant};

use super::checks::PortOwner;
use super::critical::CriticalValues;
use super::manager::{Command, Connection, Reply, START_CANCELLED, StartRequest, Stops};
use super::run::{self, HealthWatch, Run, RunEvent};
use super::{
    Engine, EngineEnd, EngineState, HealthCheck, Ports, ProcessStarter, Resources, checks, launch,
};
use crate::config::Config;
use crate::monitor::MemorySample;
use crate::process::{EngineProcess, wait_until_empty};

const EXIT_TIMEOUT: Duration = Duration::from_secs(30);
const VRAM_TIMEOUT: Duration = Duration::from_secs(10);
const VRAM_POLL_INTERVAL: Duration = Duration::from_millis(200);
const SETTLED_VRAM_SAMPLES: usize = 3;
const MAX_VRAM_DIFFERENCE_MIB: u64 = 100;

/// What tests replace.
pub struct Dependencies<H> {
    pub starter: Box<dyn ProcessStarter>,
    pub health_check: H,
    pub resources: Box<dyn Resources>,
    /// Every sample that `monitor::start_reading` hands over.
    pub memory_samples: mpsc::UnboundedReceiver<MemorySample>,
}

/// The only owner of the engine. It handles one command after the other.
pub struct Supervisor<H> {
    pub config: Config,
    pub ports: Ports,
    pub dependencies: Dependencies<H>,
    pub commands: mpsc::UnboundedReceiver<Command>,
    pub stops: watch::Receiver<Stops>,
    pub state: watch::Sender<EngineState>,
    pub last_started: watch::Sender<Option<Engine>>,
    /// Exists while the state is `Starting`, `Running` or `Stopping`.
    pub run: Option<Run>,
    /// Processes that did not end. The state stays `Failed` until they are gone.
    pub leftover: Option<Box<dyn EngineProcess>>,
    /// A process outside of the job listened here. It could be an engine that still uses memory.
    pub stray_port: Option<u16>,
}

impl<H: HealthCheck> Supervisor<H> {
    pub async fn work(mut self) {
        loop {
            let resources = self.dependencies.resources.as_ref();
            tokio::select! {
                biased;
                Some(sample) = self.dependencies.memory_samples.recv() => {
                    self.check_critical_values(sample).await;
                }
                command = self.commands.recv() => match command {
                    Some(Command::Start(engine, request)) => self.start(engine, request).await,
                    Some(Command::Retry(request)) => self.retry(request),
                    Some(Command::Stop(reply)) => self.stop(reply).await,
                    Some(Command::Connect(engine, reply)) => {
                        let _ = reply.send(self.connection(engine));
                    }
                    Some(Command::Shutdown(reply)) => {
                        self.end_processes(&EngineEnd::Stopped).await;
                        let _ = reply.send(self.has_no_leftover());
                        return;
                    }
                    None => return,
                },
                event = run::next_event(&mut self.run, resources) => {
                    match event {
                        RunEvent::Healthy(confirm) => self.check_port_owner(confirm).await,
                        RunEvent::Failed(reason) => {
                            self.stop_engine(EngineEnd::Failed(reason)).await;
                        }
                    }
                }
            }
        }
    }

    async fn start(&mut self, engine: Engine, request: StartRequest) {
        // Before the switch, because a cancelled start must not end the engine that runs now.
        if self.is_cancelled(&request) {
            let _ = request.reply.send(Err(START_CANCELLED.to_string()));
            return;
        }
        if let Err(reason) = launch::check_table(engine, &self.config) {
            let _ = request.reply.send(Err(reason));
            return;
        }
        if let Some(run) = &self.run {
            if run.engine == engine {
                let _ = request.reply.send(Ok(()));
                return;
            }
            self.stop_engine(EngineEnd::Stopped).await;
        }
        let failure = match &*self.state.borrow() {
            EngineState::Failed { engine, reason } => Some(format!(
                "{engine} 處於失敗狀態，請先重試或停止。失敗原因：{reason}"
            )),
            _ => None,
        };
        match failure {
            Some(reason) => {
                let _ = request.reply.send(Err(reason));
            }
            None => self.start_from_stopped(engine, request),
        }
    }

    fn retry(&mut self, request: StartRequest) {
        let EngineState::Failed { engine, .. } = *self.state.borrow() else {
            let reason = "引擎沒有失敗，不需要重試。".to_string();
            let _ = request.reply.send(Err(reason));
            return;
        };
        match self.leave_failed() {
            Ok(()) => self.start_from_stopped(engine, request),
            Err(reason) => {
                let _ = request.reply.send(Err(reason));
            }
        }
    }

    async fn stop(&mut self, reply: Reply) {
        if let Some(run) = &self.run {
            self.set_state(EngineState::Stopping { engine: run.engine });
            let _ = reply.send(Ok(()));
            self.stop_engine(EngineEnd::Stopped).await;
        } else {
            let _ = reply.send(self.leave_failed());
        }
    }

    fn connection(&self, engine: Engine) -> Option<Connection> {
        if *self.state.borrow() != (EngineState::Running { engine }) {
            return None;
        }
        self.run.as_ref().map(|run| Connection {
            base_url: run.base_url.clone(),
            api_key: run.api_key.clone(),
            end: run.end.subscribe(),
        })
    }

    /// The stop itself can still wait in `commands`, behind this request.
    fn is_cancelled(&self, request: &StartRequest) -> bool {
        self.stops.borrow().count != request.stop_count
    }

    fn start_from_stopped(&mut self, engine: Engine, request: StartRequest) {
        let is_cancelled = self.is_cancelled(&request);
        let reply = request.reply;
        if is_cancelled {
            let _ = reply.send(Err(START_CANCELLED.to_string()));
            return;
        }
        let resources = self.dependencies.resources.as_ref();
        let thresholds = &self.config.thresholds;
        let check = checks::check_start(engine, self.ports, self.stray_port, resources, thresholds);
        if let Err(reason) = check {
            tracing::warn!("{engine} was not started, because a check before the start failed");
            let _ = reply.send(Err(reason));
            return;
        }
        self.stray_port = None;

        self.set_state(EngineState::Starting { engine });
        let _ = reply.send(Ok(()));
        match self.create_process(engine) {
            Ok(run) => self.run = Some(run),
            Err(error) => {
                tracing::error!("cannot start {engine}: {error}");
                // The text of the error can contain a path, so the user gets only its number.
                let code = match error.raw_os_error() {
                    Some(code) => format!("（Windows 錯誤代碼 {code}）"),
                    None => String::new(),
                };
                let table = engine.key();
                let reason = format!(
                    "無法啟動 {engine}{code}，請檢查 studio.toml 的 [{table}] 設定與 server 的紀錄"
                );
                self.set_state(EngineState::Failed { engine, reason });
            }
        }
    }

    fn create_process(&self, engine: Engine) -> io::Result<Run> {
        let launch = launch::prepare(engine, &self.config, self.ports)?;
        let _previous = self.last_started.send_replace(Some(engine));
        let process = self.dependencies.starter.start(launch.command)?;
        let (api_key, key_file) = launch.key.unzip();
        let base_url = format!("http://127.0.0.1:{}", launch.port);
        let started_at = Instant::now();
        let health_check = self.dependencies.health_check.clone();
        Ok(Run {
            engine,
            process,
            health: HealthWatch::start(engine, base_url.clone(), health_check),
            port: launch.port,
            base_url,
            api_key,
            key_file,
            started_at,
            is_ready: false,
            critical_values: CriticalValues::default(),
            end: watch::Sender::new(None),
            memory_read_at: started_at,
        })
    }

    /// An engine outside of the job would keep running after a stop, so it never gets to `Running`.
    async fn check_port_owner(&mut self, confirm: oneshot::Sender<()>) {
        let Some(run) = &self.run else {
            return;
        };
        let (engine, port) = (run.engine, run.port);
        match checks::port_owner(port, run.process.as_ref()) {
            Ok(PortOwner::Engine) => {
                let _ = confirm.send(());
                self.set_running();
            }
            Ok(PortOwner::OtherProcess(owner)) => {
                tracing::error!("{owner} listens on port {port}, outside of the job of {engine}");
                self.stray_port = Some(port);
                // It is not ended: another program could have taken the port after the check.
                let reason = format!(
                    "port {port} 由 {owner} 使用，但 Studio 無法控制這個行程，所以結束 {engine}。請先自行關閉這個行程，再重試"
                );
                self.stop_engine(EngineEnd::Failed(reason)).await;
            }
            Ok(PortOwner::Unknown) => {
                tracing::warn!("{engine} answers, but no process is found on port {port}");
            }
            Err(error) => {
                tracing::warn!("cannot find out which process uses port {port}: {error}");
            }
        }
    }

    fn set_running(&mut self) {
        if let Some(run) = &mut self.run {
            run.is_ready = true;
            if let Some(key_file) = &run.key_file {
                key_file.delete();
            }
            let engine = run.engine;
            self.set_state(EngineState::Running { engine });
        }
    }

    async fn check_critical_values(&mut self, sample: MemorySample) {
        let (Some(run), Ok(memory)) = (&mut self.run, sample) else {
            return;
        };
        // Samples wait here while an engine stops, and those say nothing about the next one.
        if memory.read_at < run.started_at {
            return;
        }
        if let Some(reason) = run.critical_values.add(&memory, &self.config.thresholds) {
            self.stop_engine(EngineEnd::Failed(reason)).await;
        }
    }

    /// Leaves the state at `Stopped` or `Failed`.
    async fn stop_engine(&mut self, end: EngineEnd) {
        let Some(engine) = self.end_processes(&end).await else {
            return;
        };
        tokio::select! {
            () = wait_for_settled_vram(self.dependencies.resources.as_ref()) => {}
            // No other engine will start, so nothing needs the VRAM.
            _ = self.stops.wait_for(|stops| stops.is_shutting_down) => {}
        }
        // Dropping the run closes the handle of the job.
        self.run = None;
        self.set_state(match end {
            EngineEnd::Stopped => EngineState::Stopped,
            EngineEnd::Failed(reason) => EngineState::Failed { engine, reason },
        });
    }

    /// Returns the engine when all of its processes have ended.
    async fn end_processes(&mut self, end: &EngineEnd) -> Option<Engine> {
        let engine = self.run.as_ref()?.engine;
        self.set_state(EngineState::Stopping { engine });
        let run = self.run.as_mut()?;
        run.health.stop();
        let _previous = run.end.send_replace(Some(end.clone()));
        if let Err(error) = run.process.terminate() {
            tracing::error!("cannot end {engine}: {error}");
        }
        let remaining = wait_until_empty(run.process.as_ref(), EXIT_TIMEOUT).await;
        run.key_file = None;

        let seconds = EXIT_TIMEOUT.as_secs();
        let problem = match remaining {
            Ok(0) => return Some(engine),
            Ok(count) => {
                tracing::error!("{engine} still has {count} processes after {seconds} s");
                format!("{engine} 在 {seconds} 秒後仍有 {count} 個行程沒有結束")
            }
            Err(error) => {
                tracing::error!("cannot count the processes of {engine}: {error}");
                format!("無法確認 {engine} 的行程是否已結束")
            }
        };
        let reason = match end {
            EngineEnd::Stopped => problem,
            EngineEnd::Failed(reason) => format!("{reason}；{problem}"),
        };
        self.leftover = self.run.take().map(|run| run.process);
        self.set_state(EngineState::Failed { engine, reason });
        None
    }

    fn has_no_leftover(&self) -> bool {
        self.leftover
            .as_ref()
            .is_none_or(|process| matches!(process.active_processes(), Ok(0)))
    }

    /// Does nothing in `Stopped`. The error says why the state stays `Failed`.
    fn leave_failed(&mut self) -> Result<(), String> {
        if let Some(process) = &self.leftover {
            match process.active_processes() {
                Ok(0) => self.leftover = None,
                Ok(count) => {
                    // A second request to Windows can end what the first one did not.
                    if let Err(error) = process.terminate() {
                        tracing::error!("cannot end the remaining processes: {error}");
                    }
                    return Err(format!(
                        "上一個引擎仍有 {count} 個行程沒有結束，請稍後再試。"
                    ));
                }
                Err(error) => {
                    tracing::error!("cannot count the remaining processes: {error}");
                    return Err("無法確認上一個引擎的行程是否已結束，請稍後再試。".to_string());
                }
            }
        }
        self.set_state(EngineState::Stopped);
        Ok(())
    }

    fn set_state(&self, state: EngineState) {
        self.state.send_if_modified(|current| {
            if *current == state {
                return false;
            }
            match &state {
                EngineState::Stopped => tracing::info!("no engine is running"),
                EngineState::Starting { engine } => tracing::info!("{engine} is starting"),
                EngineState::Running { engine } => tracing::info!("{engine} is running"),
                EngineState::Stopping { engine } => tracing::info!("{engine} is stopping"),
                EngineState::Failed { engine, .. } => tracing::error!("{engine} has failed"),
            }
            *current = state;
            true
        });
    }
}

/// Other programs change the VRAM too, so this gives up after a while.
async fn wait_for_settled_vram(resources: &dyn Resources) {
    let ended_at = Instant::now();
    let mut last_read_at = None;
    let mut samples = Vec::new();
    while ended_at.elapsed() < VRAM_TIMEOUT {
        if let Ok(gpu) = resources.gpu()
            && gpu.read_at >= ended_at
            && last_read_at != Some(gpu.read_at)
        {
            last_read_at = Some(gpu.read_at);
            match gpu.available_vram_mib {
                Some(available) => samples.push(available),
                None => samples.clear(),
            }
            if let Some(latest) = samples.last_chunk::<SETTLED_VRAM_SAMPLES>()
                && let (Some(lowest), Some(highest)) = (latest.iter().min(), latest.iter().max())
                && highest - lowest <= MAX_VRAM_DIFFERENCE_MIB
            {
                return;
            }
        }
        time::sleep(VRAM_POLL_INTERVAL).await;
    }
    tracing::warn!("the available VRAM did not settle in {VRAM_TIMEOUT:?}");
}
