use std::io;
use std::path::PathBuf;

use tokio::sync::{mpsc, oneshot, watch};
use tokio::task;

use super::supervisor::{Dependencies, Supervisor};
use super::{ApiKey, Engine, EngineEnd, EngineState, HealthCheck, Ports, output};
use crate::config::Config;

const MANAGER_GONE: &str = "server 正在關閉，無法操作引擎。";
pub const START_CANCELLED: &str = "啟動已被停止。";

/// The error is a text for the user.
pub type Reply = oneshot::Sender<Result<(), String>>;

pub enum Command {
    Start(Engine, StartRequest),
    Retry(StartRequest),
    Stop(Reply),
    Connect(Engine, oneshot::Sender<Option<Connection>>),
    /// Ends the engine and the supervisor.
    Shutdown(oneshot::Sender<bool>),
}

pub struct StartRequest {
    /// `Stops::count` at the time of the request. A higher count cancels the start.
    pub stop_count: u64,
    pub reply: Reply,
}

/// Overtakes the commands, which wait while the supervisor ends an engine.
#[derive(Default)]
pub struct Stops {
    pub count: u64,
    pub is_shutting_down: bool,
}

/// How to reach a running engine.
#[derive(Debug, Clone)]
pub struct Connection {
    /// Without a slash at the end.
    pub base_url: String,
    /// Only basalt has one.
    pub api_key: Option<ApiKey>,
    pub(super) end: watch::Receiver<Option<EngineEnd>>,
}

impl Connection {
    /// Returns as soon as the engine behind this connection fails or is being stopped.
    pub async fn ended(&self) -> EngineEnd {
        let mut end = self.end.clone();
        match end.wait_for(Option::is_some).await.as_deref() {
            Ok(Some(end)) => end.clone(),
            _ => EngineEnd::Stopped,
        }
    }
}

/// Sends requests to the one task that owns the engine. A caller that goes away cancels nothing.
#[derive(Clone)]
pub struct EngineManager {
    data_dir: PathBuf,
    commands: mpsc::UnboundedSender<Command>,
    stops: watch::Sender<Stops>,
    state: watch::Receiver<EngineState>,
    last_started: watch::Receiver<Option<Engine>>,
}

impl EngineManager {
    /// The engine ends when every clone is dropped.
    pub fn new(config: Config, ports: Ports, dependencies: Dependencies<impl HealthCheck>) -> Self {
        let data_dir = config.data_dir.clone();
        let (commands, command_receiver) = mpsc::unbounded_channel();
        let (stops, stops_receiver) = watch::channel(Stops::default());
        let (state_sender, state) = watch::channel(EngineState::Stopped);
        let (last_started_sender, last_started) = watch::channel(None);
        let supervisor = Supervisor {
            config,
            ports,
            dependencies,
            commands: command_receiver,
            stops: stops_receiver,
            state: state_sender,
            last_started: last_started_sender,
            run: None,
            leftover: None,
            stray_port: None,
        };
        tokio::spawn(supervisor.work());
        Self {
            data_dir,
            commands,
            stops,
            state,
            last_started,
        }
    }

    pub fn state(&self) -> EngineState {
        self.state.borrow().clone()
    }

    pub fn subscribe(&self) -> watch::Receiver<EngineState> {
        self.state.clone()
    }

    /// Starts the engine, or switches to it. Returns when it is starting, running or refused.
    pub async fn start(&self, engine: Engine) -> Result<(), String> {
        self.request_start(self.stop_count(), |request| Command::Start(engine, request))
            .await
    }

    /// Starts the failed engine again. Returns when it is starting or refused.
    pub async fn retry(&self) -> Result<(), String> {
        self.request_start(self.stop_count(), Command::Retry).await
    }

    /// Also cancels every start that was requested before. Returns when the engine is stopping.
    /// `subscribe` shows when it is stopped.
    pub async fn stop(&self) -> Result<(), String> {
        self.stops.send_modify(|stops| stops.count += 1);
        let (reply, answer) = oneshot::channel();
        // When this fails, `reply` is dropped and `answer` returns the error.
        let _ = self.commands.send(Command::Stop(reply));
        let mut state = self.state.clone();
        tokio::select! {
            biased;
            result = answer => result.unwrap_or_else(|_| Err(MANAGER_GONE.to_string())),
            // During a switch the supervisor answers only after the old engine has ended.
            Ok(_) = state.wait_for(|state| matches!(state, EngineState::Stopping { .. })) => Ok(()),
        }
    }

    /// How often the engine was stopped, for `connect`.
    pub fn stop_count(&self) -> u64 {
        self.stops.borrow().count
    }

    /// Like `start`, but waits until the engine is running. Refused when a stop was requested
    /// since the caller read `stop_count`, also when that stop has already ended.
    pub async fn connect(&self, engine: Engine, stop_count: u64) -> Result<Connection, String> {
        self.request_start(stop_count, |request| Command::Start(engine, request))
            .await?;
        let mut state = self.state.clone();
        let is_settled = |state: &EngineState| match state {
            EngineState::Starting { engine: current }
            | EngineState::Stopping { engine: current } => *current != engine,
            _ => true,
        };
        let settled = match state.wait_for(is_settled).await {
            Ok(state) => state.clone(),
            Err(_) => return Err(MANAGER_GONE.to_string()),
        };
        if let EngineState::Failed { reason, .. } = settled {
            return Err(reason);
        }

        let (reply, answer) = oneshot::channel();
        let _ = self.commands.send(Command::Connect(engine, reply));
        match answer.await {
            Ok(Some(connection)) => Ok(connection),
            Ok(None) => Err(format!("{engine} 在就緒前已被停止。")),
            Err(_) => Err(MANAGER_GONE.to_string()),
        }
    }

    /// Ends the engine, and refuses every later request. Returns whether all processes have ended.
    pub async fn shutdown(&self) -> bool {
        self.stops.send_modify(|stops| {
            stops.count += 1;
            stops.is_shutting_down = true;
        });
        let (reply, answer) = oneshot::channel();
        let _ = self.commands.send(Command::Shutdown(reply));
        // An error means that the supervisor has already ended, and the engine with it.
        answer.await.unwrap_or(true)
    }

    /// The last 200 lines of the engine that was started last. Empty before the first start.
    pub async fn output(&self) -> io::Result<Vec<String>> {
        let Some(engine) = *self.last_started.borrow() else {
            return Ok(Vec::new());
        };
        let data_dir = self.data_dir.clone();
        task::spawn_blocking(move || output::read_last_lines(&data_dir, engine)).await?
    }

    async fn request_start(
        &self,
        stop_count: u64,
        command: impl FnOnce(StartRequest) -> Command,
    ) -> Result<(), String> {
        let mut stops = self.stops.subscribe();
        let (reply, answer) = oneshot::channel();
        let _ = self
            .commands
            .send(command(StartRequest { stop_count, reply }));
        tokio::select! {
            biased;
            result = answer => result.unwrap_or_else(|_| Err(MANAGER_GONE.to_string())),
            Ok(_) = stops.wait_for(|stops| stops.count != stop_count) => Err(START_CANCELLED.to_string()),
        }
    }
}
