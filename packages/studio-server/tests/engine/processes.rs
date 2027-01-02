//! Runs the real `fake-engine` with the real clock and real health checks.

use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use studio_server::engine::{
    Connection, Dependencies, Engine, EngineManager, EngineState, HttpHealthCheck, Ports,
    ProcessStarter,
};
use studio_server::process::{EngineCommand, EngineProcess, JobProcess};
use tempfile::TempDir;
use tokio::sync::mpsc;

use crate::support::{
    FakeResources, argument, config, engine_port, failure, free_ports, listen, memory,
    wait_for_state,
};

const PORT_VARIABLE: &str = "STUDIO_TEST_PORT";
const BASALT: Engine = Engine::Basalt;
const COMFY_UI: Engine = Engine::ComfyUi;

type SharedProcess = Arc<Mutex<JobProcess>>;

/// The clone in the test can count the processes after the supervisor dropped its own.
struct SharedHandle(SharedProcess);

impl EngineProcess for SharedHandle {
    fn terminate(&self) -> io::Result<()> {
        self.0.lock().unwrap().terminate()
    }

    fn active_processes(&self) -> io::Result<u32> {
        self.0.lock().unwrap().active_processes()
    }

    fn contains(&self, process_id: u32) -> io::Result<bool> {
        self.0.lock().unwrap().contains(process_id)
    }

    fn exit_status(&mut self) -> io::Result<Option<ExitStatus>> {
        self.0.lock().unwrap().exit_status()
    }
}

/// Which process listens on the port of the engine.
#[derive(Clone, Copy)]
enum Listener {
    MainProcess,
    Child,
    /// Only for the first engine. The next ones listen with their main process.
    OutsideOfTheJob,
}

#[derive(Clone, Default)]
pub struct Records {
    pub processes: Arc<Mutex<Vec<SharedProcess>>>,
    /// The processes of earlier engines that still ran when a new engine was created.
    overlaps: Arc<Mutex<Vec<u32>>>,
    pub keys: Arc<Mutex<Vec<(PathBuf, String)>>>,
    /// With its port.
    escaped: Arc<Mutex<Option<(Child, u16)>>>,
}

/// Starts `fake-engine` on the port that the real engine would use.
struct FakeEngineStarter {
    basalt_arguments: Vec<&'static str>,
    listener: Listener,
    records: Records,
}

impl ProcessStarter for FakeEngineStarter {
    fn start(&self, mut command: EngineCommand) -> io::Result<Box<dyn EngineProcess>> {
        let is_basalt = command.arguments[0] == "serve";
        let port_number = engine_port(&command.arguments);
        let port = port_number.to_string();
        if is_basalt {
            let path = PathBuf::from(argument(&command.arguments, "--api-key-file"));
            let key = fs::read_to_string(&path)?;
            self.records.keys.lock().unwrap().push((path, key));
        }
        command.program = env!("CARGO_BIN_EXE_fake-engine").into();
        command.working_dir = std::env::temp_dir();
        command.arguments = vec!["--port".into(), port.clone().into()];
        match self.listener {
            Listener::MainProcess => {}
            Listener::Child => {
                command.program = std::env::current_exe()?;
                let arguments = ["--exact", "processes::plays_the_launcher", "--ignored"];
                command.arguments = arguments.map(OsString::from).to_vec();
                command
                    .environment
                    .push((PORT_VARIABLE.into(), port.into()));
            }
            Listener::OutsideOfTheJob => {
                let mut escaped = self.records.escaped.lock().unwrap();
                if escaped.is_none() {
                    *escaped = Some((start_fake_engine(&port)?, port_number));
                    command.arguments = vec!["--port".into(), "0".into()];
                }
            }
        }
        if is_basalt {
            let extra = self.basalt_arguments.iter().map(OsString::from);
            command.arguments.extend(extra);
        }

        let mut processes = self.records.processes.lock().unwrap();
        for process in processes.iter() {
            let count = process.lock().unwrap().active_processes()?;
            self.records.overlaps.lock().unwrap().push(count);
        }
        let process = Arc::new(Mutex::new(JobProcess::start(command)?));
        processes.push(process.clone());
        Ok(Box::new(SharedHandle(process)))
    }
}

pub struct RealEngines {
    pub data_dir: TempDir,
    pub manager: EngineManager,
    pub ports: Ports,
    pub records: Records,
    pub samples: mpsc::UnboundedSender<studio_server::monitor::MemorySample>,
}

fn start_fake_engine(port: &str) -> io::Result<Child> {
    Command::new(env!("CARGO_BIN_EXE_fake-engine"))
        .args(["--port", port])
        .stdout(Stdio::null())
        .spawn()
}

pub fn start_manager(basalt_arguments: &[&'static str]) -> RealEngines {
    start_manager_with(basalt_arguments, Listener::MainProcess)
}

fn start_manager_with(basalt_arguments: &[&'static str], listener: Listener) -> RealEngines {
    let data_dir = tempfile::tempdir().unwrap();
    let ports = free_ports();
    let records = Records::default();
    let (samples, memory_samples) = mpsc::unbounded_channel();
    let dependencies = Dependencies {
        starter: Box::new(FakeEngineStarter {
            basalt_arguments: basalt_arguments.to_vec(),
            listener,
            records: records.clone(),
        }),
        health_check: HttpHealthCheck::new().unwrap(),
        resources: Box::new(FakeResources::plenty()),
        memory_samples,
    };
    let manager = EngineManager::new(config(data_dir.path()), ports, dependencies);
    RealEngines {
        data_dir,
        manager,
        ports,
        records,
        samples,
    }
}

impl RealEngines {
    async fn connect(&self, engine: Engine) -> Result<Connection, String> {
        let stop_count = self.manager.stop_count();
        self.manager.connect(engine, stop_count).await
    }

    pub async fn run(&self, engine: Engine) {
        self.manager.start(engine).await.unwrap();
        wait_for_state(&self.manager, &EngineState::Running { engine }).await;
    }

    /// Ignores the answer, because an engine that exits sends none.
    async fn send_to_basalt(&self, path: &str) {
        let port = self.ports.basalt;
        let _ = reqwest::get(format!("http://127.0.0.1:{port}{path}")).await;
    }

    fn active_processes(&self, index: usize) -> u32 {
        let processes = self.records.processes.lock().unwrap();
        processes[index].lock().unwrap().active_processes().unwrap()
    }
}

#[tokio::test]
async fn ac_06_switch_creates_comfyui_after_every_basalt_process_has_ended() {
    let engines = start_manager(&["--layers", "3", "--own-job-layer", "2"]);
    engines.run(BASALT).await;
    assert!(engines.active_processes(0) >= 1);

    engines.run(COMFY_UI).await;

    assert_eq!(*engines.records.overlaps.lock().unwrap(), [0]);
    engines.manager.shutdown().await;
    assert_eq!(engines.active_processes(1), 0);
}

#[tokio::test]
async fn ac_08_program_on_port_8188_blocks_basalt_and_keeps_running() {
    let engines = start_manager(&[]);
    let port = engines.ports.comfyui_default;
    let mut other = start_fake_engine(&port.to_string()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    while std::net::TcpStream::connect(("127.0.0.1", port)).is_err() {
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(20));
    }

    let refusal = engines.manager.start(BASALT).await.unwrap_err();

    let owner = format!("fake-engine.exe（PID {}）", other.id());
    assert!(refusal.contains(&owner), "{refusal}");
    assert!(refusal.contains(&port.to_string()), "{refusal}");
    assert_eq!(engines.manager.state(), EngineState::Stopped);
    assert!(other.try_wait().unwrap().is_none());
    other.kill().unwrap();
    other.wait().unwrap();
}

#[tokio::test]
async fn listener_outside_of_the_job_fails_the_engine_and_is_named() {
    for engine in [BASALT, COMFY_UI] {
        let engines = start_manager_with(&[], Listener::OutsideOfTheJob);

        let reason = engines.connect(engine).await.unwrap_err();

        let (mut escaped, _) = engines.records.escaped.lock().unwrap().take().unwrap();
        let owner = format!("fake-engine.exe（PID {}）", escaped.id());
        assert!(reason.contains(&owner), "{reason}");
        assert_eq!(
            engines.manager.state(),
            EngineState::Failed { engine, reason }
        );
        assert_eq!(engines.active_processes(0), 0);
        // It could belong to another program, so only the user may end it.
        assert!(escaped.try_wait().unwrap().is_none());
        escaped.kill().unwrap();
        escaped.wait().unwrap();
    }
}

#[tokio::test]
async fn no_engine_starts_while_a_listener_outside_of_the_job_remains() {
    for (engine, other) in [(BASALT, COMFY_UI), (COMFY_UI, BASALT)] {
        let engines = start_manager_with(&[], Listener::OutsideOfTheJob);
        engines.connect(engine).await.unwrap_err();

        let refusals = [
            engines.manager.retry().await.unwrap_err(),
            engines.manager.start(other).await.unwrap_err(),
            engines.manager.start(engine).await.unwrap_err(),
        ];

        let owner = {
            let mut escaped = engines.records.escaped.lock().unwrap();
            let (process, _) = escaped.as_mut().unwrap();
            assert!(process.try_wait().unwrap().is_none());
            process.kill().unwrap();
            process.wait().unwrap();
            format!("fake-engine.exe（PID {}）", process.id())
        };
        for refusal in refusals {
            assert_eq!(refusal.matches(&owner).count(), 1, "{refusal}");
        }
        engines.run(other).await;
        engines.manager.shutdown().await;
    }
}

#[tokio::test]
async fn port_of_a_listener_outside_of_the_job_is_forgotten_after_the_next_start() {
    let engines = start_manager_with(&[], Listener::OutsideOfTheJob);
    engines.connect(COMFY_UI).await.unwrap_err();
    engines.manager.stop().await.unwrap();
    let port = {
        let mut escaped = engines.records.escaped.lock().unwrap();
        let (process, port) = escaped.as_mut().unwrap();
        process.kill().unwrap();
        process.wait().unwrap();
        *port
    };
    engines.run(BASALT).await;

    let _unrelated = listen(port);

    engines.run(COMFY_UI).await;
    engines.manager.shutdown().await;
}

#[tokio::test]
async fn listener_in_a_child_process_of_the_job_is_accepted() {
    let engines = start_manager_with(&[], Listener::Child);

    engines.run(BASALT).await;

    assert!(engines.active_processes(0) >= 2);
    engines.manager.shutdown().await;
    assert_eq!(engines.active_processes(0), 0);
}

#[test]
#[ignore = "another test starts this in a separate process, as basalt starts its Python server"]
fn plays_the_launcher() {
    if let Ok(port) = std::env::var(PORT_VARIABLE) {
        start_fake_engine(&port).unwrap().wait().unwrap();
    }
}

#[tokio::test]
async fn ac_12_exit_of_the_main_process_leaves_no_process_in_the_job() {
    let engines = start_manager(&["--layers", "3"]);
    engines.run(BASALT).await;
    engines.send_to_basalt("/exit").await;

    let reason = failure(&engines.manager).await;

    assert!(reason.contains("結束代碼是 0"), "{reason}");
    assert_eq!(engines.active_processes(0), 0);
}

#[tokio::test]
async fn ac_12_basalt_that_unloads_its_model_fails() {
    let engines = start_manager(&[]);
    engines.run(BASALT).await;
    engines.send_to_basalt("/unload").await;

    let reason = failure(&engines.manager).await;

    assert!(reason.contains("模型沒有載入"), "{reason}");
    assert_eq!(engines.active_processes(0), 0);
}

#[tokio::test]
async fn ac_52_low_commit_ends_every_process_of_the_engine() {
    let engines = start_manager(&["--layers", "3"]);
    engines.run(BASALT).await;

    engines.samples.send(Ok(memory(100_000, 0))).unwrap();

    failure(&engines.manager).await;
    assert_eq!(engines.active_processes(0), 0);
}

#[tokio::test]
async fn output_of_the_engine_is_written_to_its_own_file() {
    let engines = start_manager(&[]);
    assert!(engines.manager.output().await.unwrap().is_empty());
    engines.run(BASALT).await;
    engines.run(COMFY_UI).await;

    let lines = engines.manager.output().await.unwrap();

    let log = |name: &str| {
        let path: &Path = engines.data_dir.path();
        fs::read_to_string(path.join("logs").join(name)).unwrap()
    };
    assert!(!lines.is_empty());
    assert_eq!(lines, log("comfyui.log").lines().collect::<Vec<_>>());
    let port_line = format!("port={}", engines.ports.basalt);
    assert!(log("basalt.log").contains(&port_line));
}
