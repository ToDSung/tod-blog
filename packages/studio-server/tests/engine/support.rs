use std::ffi::OsString;
use std::fs;
use std::io;
use std::net::{Ipv4Addr, Ipv6Addr, TcpListener};
use std::os::windows::process::ExitStatusExt;
use std::path::{Path, PathBuf};
use std::process::ExitStatus;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;
use studio_server::config::Config;
use studio_server::engine::{
    Connection, Dependencies, Engine, EngineManager, EngineState, HealthCheck, Ports,
    ProcessStarter, Resources,
};
use studio_server::monitor::{Gpu, GpuSample, Memory, MemorySample};
use studio_server::process::{EngineCommand, EngineProcess};
use tempfile::TempDir;
use tokio::sync::mpsc;
use tokio::time::Instant;

pub const PLENTY_MIB: u64 = 100_000;

/// Below the ports that Windows gives to other tests, so that nothing takes them in between.
pub fn free_port() -> u16 {
    static NEXT: AtomicU16 = AtomicU16::new(21_000);
    loop {
        let port = NEXT.fetch_add(1, Ordering::Relaxed);
        if TcpListener::bind((Ipv4Addr::LOCALHOST, port)).is_ok()
            && TcpListener::bind((Ipv6Addr::LOCALHOST, port)).is_ok()
        {
            return port;
        }
    }
}

pub fn free_ports() -> Ports {
    Ports {
        basalt: free_port(),
        comfyui_default: free_port(),
    }
}

pub fn config(data_dir: &Path) -> Config {
    let text = format!(
        "data_dir = '{}'\n\
         lora_dirs = ['X:\\loras', 'X:\\more \u{6a21}\u{578b}']\n\
         [basalt]\nprogram = 'X:\\release\\bin\\basalt.exe'\nmodel = 'X:\\model'\n\
         [comfyui]\npython = 'X:\\venv\\python.exe'\ndir = 'X:\\comfyui'",
        data_dir.display()
    );
    toml::from_str(&text).unwrap()
}

/// Waits for a state, and fails with the current one after a minute.
pub async fn wait_for_state(manager: &EngineManager, expected: &EngineState) {
    let mut state = manager.subscribe();
    let wait = state.wait_for(|state| state == expected);
    if tokio::time::timeout(Duration::from_secs(60), wait)
        .await
        .is_err()
    {
        panic!(
            "expected {expected:?}, but the state is {:?}",
            manager.state()
        );
    }
}

/// Waits until the engine has failed and returns the reason.
pub async fn failure(manager: &EngineManager) -> String {
    let mut state = manager.subscribe();
    let is_failed = |state: &EngineState| matches!(state, EngineState::Failed { .. });
    let wait = state.wait_for(is_failed);
    match tokio::time::timeout(Duration::from_secs(200), wait).await {
        Ok(Ok(state)) => match &*state {
            EngineState::Failed { reason, .. } => reason.clone(),
            other => panic!("{other:?}"),
        },
        _ => panic!("the state is {:?}", manager.state()),
    }
}

/// The argument after `name`.
pub fn argument(arguments: &[OsString], name: &str) -> String {
    let index = arguments.iter().position(|item| item == name).unwrap();
    arguments[index + 1].to_str().unwrap().to_string()
}

/// The port that the command line or the config file of an engine names.
pub fn engine_port(arguments: &[OsString]) -> u16 {
    if arguments[0] != "serve" {
        return argument(arguments, "--port").parse().unwrap();
    }
    let config = fs::read_to_string(argument(arguments, "--config")).unwrap();
    let config: Value = serde_json::from_str(&config).unwrap();
    config["server"]["port"].as_u64().unwrap() as u16
}

pub fn listen(port: u16) -> TcpListener {
    TcpListener::bind((Ipv4Addr::LOCALHOST, port)).unwrap()
}

#[derive(Clone)]
pub struct FakeResources(pub Arc<Mutex<Values>>);

pub struct Values {
    pub memory: Result<(u64, u64), String>,
    /// Takes one value for each read until one is left, which is repeated.
    pub vram: Vec<Option<u64>>,
}

impl FakeResources {
    pub fn plenty() -> Self {
        Self(Arc::new(Mutex::new(Values {
            memory: Ok((PLENTY_MIB, PLENTY_MIB)),
            vram: vec![Some(PLENTY_MIB)],
        })))
    }
}

impl Resources for FakeResources {
    fn memory(&self) -> MemorySample {
        let (ram, commit) = self.0.lock().unwrap().memory.clone()?;
        Ok(memory(ram, commit))
    }

    fn gpu(&self) -> GpuSample {
        let vram = &mut self.0.lock().unwrap().vram;
        let value = if vram.len() > 1 {
            vram.remove(0)
        } else {
            vram[0]
        };
        Ok(Gpu {
            read_at: Instant::now(),
            available_vram_mib: value,
            total_vram_mib: None,
            usage_percent: None,
            temperature_c: None,
        })
    }
}

pub fn memory(ram: u64, commit: u64) -> Memory {
    Memory {
        read_at: Instant::now(),
        available_ram_mib: ram,
        available_commit_mib: commit,
    }
}

/// What the supervisor did with one fake process.
#[derive(Clone)]
pub struct Started {
    pub at: Instant,
    pub program: PathBuf,
    pub arguments: Vec<OsString>,
    pub working_dir: PathBuf,
    pub environment: Vec<(OsString, OsString)>,
    pub key: Option<String>,
    pub process: Arc<Mutex<FakeProcess>>,
}

impl Started {
    pub fn key_path(&self) -> PathBuf {
        argument(&self.arguments, "--api-key-file").into()
    }
}

pub struct FakeProcess {
    pub terminated_at: Option<Instant>,
    /// From the termination until no process is left. `None` means never.
    pub exit_delay: Option<Duration>,
    /// The main process ended by itself and left a child.
    pub exit_code: Option<u32>,
    pub is_dropped: bool,
    /// Belongs to the test process, so `contains` counts that as a process of the engine.
    pub listener: Option<TcpListener>,
}

struct Handle(Arc<Mutex<FakeProcess>>);

impl Drop for Handle {
    fn drop(&mut self) {
        let mut process = self.0.lock().unwrap();
        process.is_dropped = true;
        process.listener = None;
    }
}

impl EngineProcess for Handle {
    fn terminate(&self) -> io::Result<()> {
        let mut process = self.0.lock().unwrap();
        process.terminated_at.get_or_insert_with(Instant::now);
        process.listener = None;
        Ok(())
    }

    fn contains(&self, process_id: u32) -> io::Result<bool> {
        Ok(process_id == std::process::id())
    }

    fn active_processes(&self) -> io::Result<u32> {
        let process = self.0.lock().unwrap();
        let is_gone = match (process.terminated_at, process.exit_delay) {
            (Some(terminated_at), Some(delay)) => terminated_at.elapsed() >= delay,
            _ => false,
        };
        Ok(if is_gone { 0 } else { 2 })
    }

    fn exit_status(&mut self) -> io::Result<Option<ExitStatus>> {
        let exit_code = self.0.lock().unwrap().exit_code;
        Ok(exit_code.map(ExitStatus::from_raw))
    }
}

struct FakeStarter {
    started: Arc<Mutex<Vec<Started>>>,
    exit_delay: Arc<Mutex<Option<Duration>>>,
    start_error: Arc<Mutex<Option<i32>>>,
}

impl ProcessStarter for FakeStarter {
    fn start(&self, command: EngineCommand) -> io::Result<Box<dyn EngineProcess>> {
        let has_key = command
            .arguments
            .iter()
            .any(|item| item == "--api-key-file");
        let key = has_key
            .then(|| fs::read_to_string(argument(&command.arguments, "--api-key-file")).unwrap());
        let process = Arc::new(Mutex::new(FakeProcess {
            terminated_at: None,
            exit_delay: *self.exit_delay.lock().unwrap(),
            exit_code: None,
            is_dropped: false,
            listener: Some(listen(engine_port(&command.arguments))),
        }));
        self.started.lock().unwrap().push(Started {
            at: Instant::now(),
            program: command.program,
            arguments: command.arguments,
            working_dir: command.working_dir,
            environment: command.environment,
            key,
            process: process.clone(),
        });
        if let Some(code) = *self.start_error.lock().unwrap() {
            return Err(io::Error::from_raw_os_error(code));
        }
        Ok(Box::new(Handle(process)))
    }
}

#[derive(Clone)]
struct FakeHealth {
    answers: Arc<Mutex<Vec<Result<(), String>>>>,
    delay: Arc<Mutex<Duration>>,
}

impl HealthCheck for FakeHealth {
    async fn check(&self, _: Engine, _: &str) -> Result<(), String> {
        let delay = *self.delay.lock().unwrap();
        tokio::time::sleep(delay).await;
        let mut answers = self.answers.lock().unwrap();
        if answers.len() > 1 {
            answers.remove(0)
        } else {
            answers[0].clone()
        }
    }
}

/// An engine manager on which every process, health check and value is fake.
pub struct World {
    pub data_dir: TempDir,
    pub manager: EngineManager,
    pub ports: Ports,
    pub resources: FakeResources,
    pub exit_delay: Arc<Mutex<Option<Duration>>>,
    pub start_error: Arc<Mutex<Option<i32>>>,
    started: Arc<Mutex<Vec<Started>>>,
    health: FakeHealth,
    samples: mpsc::UnboundedSender<MemorySample>,
}

impl World {
    pub fn new() -> Self {
        Self::with_config(|_| {})
    }

    pub fn with_config(change: impl FnOnce(&mut Config)) -> Self {
        let data_dir = tempfile::tempdir().unwrap();
        let mut config = config(data_dir.path());
        change(&mut config);
        let ports = free_ports();
        let resources = FakeResources::plenty();
        let started = Arc::default();
        let exit_delay = Arc::new(Mutex::new(Some(Duration::ZERO)));
        let start_error = Arc::default();
        let health = FakeHealth {
            answers: Arc::new(Mutex::new(vec![Ok(())])),
            delay: Arc::default(),
        };
        let (samples, memory_samples) = mpsc::unbounded_channel();
        let dependencies = Dependencies {
            starter: Box::new(FakeStarter {
                started: Arc::clone(&started),
                exit_delay: exit_delay.clone(),
                start_error: Arc::clone(&start_error),
            }),
            health_check: health.clone(),
            resources: Box::new(resources.clone()),
            memory_samples,
        };
        Self {
            data_dir,
            manager: EngineManager::new(config, ports, dependencies),
            ports,
            resources,
            exit_delay,
            start_error,
            started,
            health,
            samples,
        }
    }

    /// The last answer is repeated.
    pub fn set_health(&self, answers: Vec<Result<(), String>>) {
        *self.health.answers.lock().unwrap() = answers;
    }

    pub fn set_health_delay(&self, delay: Duration) {
        *self.health.delay.lock().unwrap() = delay;
    }

    /// Hands over a sample every second, as `monitor::start_reading` does.
    pub fn send_normal_samples(&self) {
        let samples = self.samples.clone();
        tokio::spawn(async move {
            while samples.send(Ok(memory(PLENTY_MIB, PLENTY_MIB))).is_ok() {
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        });
    }

    pub fn never_ready(&self) {
        self.set_health(vec![Err("沒有回應".to_string())]);
    }

    pub fn sample(&self, ram: u64, commit: u64) {
        self.samples.send(Ok(memory(ram, commit))).unwrap();
    }

    pub fn started(&self) -> Vec<Started> {
        self.started.lock().unwrap().clone()
    }

    pub async fn connect(&self, engine: Engine) -> Result<Connection, String> {
        let stop_count = self.manager.stop_count();
        self.manager.connect(engine, stop_count).await
    }

    pub async fn run(&self, engine: Engine) {
        self.manager.start(engine).await.unwrap();
        wait_for_state(&self.manager, &EngineState::Running { engine }).await;
    }
}
