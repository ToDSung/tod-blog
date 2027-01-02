use std::ffi::OsString;
use std::fs::{self, File};
use std::io;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use studio_server::process::{EngineCommand, EngineProcess, JobProcess, wait_until_empty};
use windows_sys::Win32::Foundation::{FILETIME, WAIT_OBJECT_0, WAIT_TIMEOUT};
use windows_sys::Win32::System::Threading::{
    GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
    WaitForSingleObject,
};

const LOG_FILE: &str = "engine.log";
const SERVER_FOLDER_VARIABLE: &str = "STUDIO_TEST_SERVER_FOLDER";
const PYTHON_VARIABLE: &str = "STUDIO_TEST_PYTHON";
/// Starts a second Python and a fake engine. All three print the same kind of line and end by themselves.
const PYTHON_LAYERS: &str = "
import ctypes, os, subprocess, sys, time
assert sys.prefix != sys.base_prefix, 'not in a venv'
assert 'WindowsApps' in sys.base_prefix, 'not from the Microsoft Store'
times = (ctypes.c_uint64 * 4)()
pointers = [ctypes.byref(times, 8 * index) for index in range(4)]
ctypes.WinDLL('kernel32').GetProcessTimes(ctypes.c_void_p(-1), *pointers)
print(f'layer=python pid={os.getpid()} created={times[0]}', flush=True)
if len(sys.argv) > 1:
    subprocess.Popen([sys.executable, __file__], stdout=sys.stdout)
    subprocess.Popen([sys.argv[1]], stdout=sys.stdout)
time.sleep(40)
";
const START_TIMEOUT: Duration = Duration::from_secs(20);
const STOP_TIMEOUT: Duration = Duration::from_secs(10);

fn start_fake_engine(folder: &Path, arguments: &[&str]) -> JobProcess {
    JobProcess::start(EngineCommand {
        program: env!("CARGO_BIN_EXE_fake-engine").into(),
        arguments: arguments.iter().map(OsString::from).collect(),
        working_dir: folder.to_path_buf(),
        environment: Vec::new(),
        output: File::create(folder.join(LOG_FILE)).unwrap(),
    })
    .unwrap()
}

fn start_three_layers(folder: &Path) -> JobProcess {
    start_fake_engine(folder, &["--layers", "3", "--own-job-layer", "2"])
}

/// Calls `read` until it returns a value.
fn wait_for<T>(what: &str, mut read: impl FnMut() -> Option<T>) -> T {
    let deadline = Instant::now() + START_TIMEOUT;
    loop {
        if let Some(value) = read() {
            return value;
        }
        assert!(Instant::now() < deadline, "timed out waiting for {what}");
        thread::sleep(Duration::from_millis(20));
    }
}

/// Waits until the log has `count` complete lines that start with `prefix`.
fn log_lines(folder: &Path, prefix: &str, count: usize) -> Vec<String> {
    wait_for(prefix, || {
        let log = fs::read_to_string(folder.join(LOG_FILE)).ok()?;
        let lines: Vec<String> = log
            .split_inclusive('\n')
            .filter(|line| line.starts_with(prefix) && line.ends_with('\n'))
            .map(|line| line.trim_end().to_string())
            .collect();
        (lines.len() == count).then_some(lines)
    })
}

/// The open handle keeps Windows from reusing the process ID.
struct Layer(OwnedHandle);

impl Layer {
    fn open(process_id: u32, creation_time: u64) -> Self {
        let access = PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION;
        // SAFETY: the call takes no pointers.
        let handle = unsafe { OpenProcess(access, 0, process_id) };
        assert!(!handle.is_null(), "{}", io::Error::last_os_error());
        // SAFETY: the handle is valid and nothing else owns it.
        let layer = Self(unsafe { OwnedHandle::from_raw_handle(handle) });
        assert_eq!(layer.creation_time(), creation_time);
        layer
    }

    fn creation_time(&self) -> u64 {
        let mut created = FILETIME::default();
        let [mut exited, mut kernel, mut user] = [FILETIME::default(); 3];
        // SAFETY: `self` keeps the handle open, and the pointers are valid.
        let succeeded = unsafe {
            GetProcessTimes(
                self.0.as_raw_handle(),
                &mut created,
                &mut exited,
                &mut kernel,
                &mut user,
            )
        };
        assert_ne!(succeeded, 0, "{}", io::Error::last_os_error());
        (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime)
    }

    fn ends_within(&self, timeout: Duration) -> bool {
        // SAFETY: `self` keeps the handle open during the call.
        let result =
            unsafe { WaitForSingleObject(self.0.as_raw_handle(), timeout.as_millis() as u32) };
        match result {
            WAIT_OBJECT_0 => true,
            WAIT_TIMEOUT => false,
            _ => panic!("{}", io::Error::last_os_error()),
        }
    }
}

/// Opens every layer that the log lists, and checks that all of them are running.
fn running_layers(folder: &Path, count: usize) -> Vec<Layer> {
    let layers: Vec<Layer> = log_lines(folder, "layer=", count)
        .iter()
        .map(|line| {
            let (rest, creation_time) = line.split_once(" created=").unwrap();
            let (_, process_id) = rest.split_once(" pid=").unwrap();
            Layer::open(process_id.parse().unwrap(), creation_time.parse().unwrap())
        })
        .collect();
    for layer in &layers {
        assert!(!layer.ends_within(Duration::ZERO));
    }
    layers
}

#[tokio::test]
async fn ac_09_stop_ends_all_three_layers() {
    let folder = tempfile::tempdir().unwrap();
    let engine = start_three_layers(folder.path());
    let layers = running_layers(folder.path(), 3);
    assert!(engine.active_processes().unwrap() >= 3);

    engine.terminate().unwrap();

    assert_eq!(wait_until_empty(&engine, STOP_TIMEOUT).await.unwrap(), 0);
    for layer in &layers {
        assert!(layer.ends_within(Duration::from_secs(1)));
    }
}

#[test]
fn ac_10_forced_end_of_the_server_ends_all_three_layers() {
    let mut server = Command::new(std::env::current_exe().unwrap());
    server.env_remove(PYTHON_VARIABLE);
    check_forced_end_of(server);
}

fn check_forced_end_of(mut server: Command) {
    let folder = tempfile::tempdir().unwrap();
    let mut server = server
        .args(["--exact", "plays_the_server", "--ignored"])
        .env(SERVER_FOLDER_VARIABLE, folder.path())
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    let layers = running_layers(folder.path(), 3);

    server.kill().unwrap();

    let deadline = Instant::now() + Duration::from_secs(5);
    for layer in &layers {
        let time_left = deadline.saturating_duration_since(Instant::now());
        assert!(layer.ends_within(time_left));
    }
    server.wait().unwrap();
}

#[test]
#[ignore = "ac_10 starts this in a separate process and ends that process by force"]
fn plays_the_server() {
    let Some(folder) = std::env::var_os(SERVER_FOLDER_VARIABLE) else {
        return;
    };
    let folder = PathBuf::from(folder);
    let _engine = match std::env::var_os(PYTHON_VARIABLE) {
        Some(python) => start_three_python_layers(&folder, python.into()),
        None => start_three_layers(&folder),
    };
    thread::sleep(Duration::from_secs(60));
}

fn start_three_python_layers(folder: &Path, python: PathBuf) -> JobProcess {
    let script = folder.join("layers.py");
    fs::write(&script, PYTHON_LAYERS).unwrap();
    JobProcess::start(EngineCommand {
        program: python,
        arguments: vec![script.into(), env!("CARGO_BIN_EXE_fake-engine").into()],
        working_dir: folder.to_path_buf(),
        environment: Vec::new(),
        output: File::create(folder.join(LOG_FILE)).unwrap(),
    })
    .unwrap()
}

/// Only a venv on top of Python from the Microsoft Store shows the defect, and CI does not have it.
#[tokio::test]
#[ignore = "needs STUDIO_TEST_PYTHON, the python.exe of a venv on top of Store Python"]
async fn no_layer_of_store_python_survives() {
    let python = PathBuf::from(std::env::var_os(PYTHON_VARIABLE).unwrap());
    let folder = tempfile::tempdir().unwrap();
    let engine = start_three_python_layers(folder.path(), python);
    let layers = running_layers(folder.path(), 3);

    engine.terminate().unwrap();

    assert_eq!(wait_until_empty(&engine, STOP_TIMEOUT).await.unwrap(), 0);
    for layer in &layers {
        assert!(layer.ends_within(Duration::from_secs(1)));
    }

    check_forced_end_of(Command::new(std::env::current_exe().unwrap()));
}

#[tokio::test]
async fn wait_that_runs_out_keeps_the_job_usable() {
    let folder = tempfile::tempdir().unwrap();
    let engine = start_three_layers(folder.path());
    let layers = running_layers(folder.path(), 3);

    let remaining = wait_until_empty(&engine, Duration::from_millis(200))
        .await
        .unwrap();

    assert!(remaining >= 3);
    for layer in &layers {
        assert!(!layer.ends_within(Duration::ZERO));
    }
    engine.terminate().unwrap();
    assert_eq!(wait_until_empty(&engine, STOP_TIMEOUT).await.unwrap(), 0);
}

#[tokio::test]
async fn exit_code_is_reported_while_the_children_still_run() {
    let folder = tempfile::tempdir().unwrap();
    let arguments = "--layers 3 --exit-after-ms 2000 --exit-code 7";
    let arguments: Vec<&str> = arguments.split(' ').collect();
    let mut engine = start_fake_engine(folder.path(), &arguments);
    log_lines(folder.path(), "layer=", 3);

    let status = wait_for("the exit", || engine.exit_status().unwrap());

    assert_eq!(status.code(), Some(7));
    assert!(engine.active_processes().unwrap() >= 2);
    engine.terminate().unwrap();
    assert_eq!(wait_until_empty(&engine, STOP_TIMEOUT).await.unwrap(), 0);
}

#[test]
fn child_cannot_break_away() {
    let folder = tempfile::tempdir().unwrap();
    let mut engine = start_fake_engine(folder.path(), &["--layers", "2", "--break-away"]);

    let status = wait_for("the exit", || engine.exit_status().unwrap());

    assert!(!status.success());
    let log = fs::read_to_string(folder.path().join(LOG_FILE)).unwrap();
    let access_denied = "code: 5,";
    assert!(log.contains(access_denied), "{log}");
}

#[test]
fn missing_program_is_an_error() {
    let folder = tempfile::tempdir().unwrap();

    let result = JobProcess::start(EngineCommand {
        program: folder.path().join("nowhere.exe"),
        arguments: Vec::new(),
        working_dir: folder.path().to_path_buf(),
        environment: Vec::new(),
        output: File::create(folder.path().join(LOG_FILE)).unwrap(),
    });

    assert_eq!(result.err().unwrap().kind(), io::ErrorKind::NotFound);
}

#[test]
fn engine_gets_its_folder_environment_and_output_file() {
    let folder = tempfile::tempdir().unwrap();

    let _engine = JobProcess::start(EngineCommand {
        program: env!("CARGO_BIN_EXE_fake-engine").into(),
        arguments: vec!["--print-variable".into(), "STUDIO_TEST".into()],
        working_dir: folder.path().to_path_buf(),
        environment: vec![("STUDIO_TEST".into(), "value".into())],
        output: File::create(folder.path().join(LOG_FILE)).unwrap(),
    })
    .unwrap();

    // The fake engine prints the folder to stdout and the variable to stderr.
    let folder_line = format!("folder={}", folder.path().display());
    assert_eq!(log_lines(folder.path(), "folder=", 1), [folder_line]);
    let variable_line = "STUDIO_TEST=value";
    assert_eq!(log_lines(folder.path(), "STUDIO_TEST=", 1), [variable_line]);
}

async fn get(port: u16, path: &str) -> (u16, String) {
    let response = reqwest::get(format!("http://127.0.0.1:{port}{path}"))
        .await
        .unwrap();
    (response.status().as_u16(), response.text().await.unwrap())
}

#[tokio::test]
async fn fake_engine_answers_health_checks() {
    let loaded = (200, r#"{"loaded":true}"#);
    let not_loaded = (200, r#"{"loaded":false}"#);
    let refused = (503, "");
    let stats = (200, "{}");
    let cases = [
        ("", loaded, stats),
        ("--ready-after-ms=50000", not_loaded, refused),
        ("--unload-after-ms=0", not_loaded, stats),
        ("--unload-after-ms=50000", loaded, stats),
        ("--refuse-after-ms=0", refused, refused),
        ("--refuse-after-ms=50000", loaded, stats),
    ];

    for (argument, health, system_stats) in cases {
        let folder = tempfile::tempdir().unwrap();
        let arguments: Vec<&str> = argument.split_whitespace().collect();
        let _engine = start_fake_engine(folder.path(), &arguments);
        let port_line = log_lines(folder.path(), "port=", 1).remove(0);
        let port = port_line["port=".len()..].parse().unwrap();

        let (status, body) = get(port, "/health").await;
        assert_eq!((status, body.as_str()), health, "{argument}");
        let (status, body) = get(port, "/system_stats").await;
        assert_eq!((status, body.as_str()), system_stats, "{argument}");
    }
}
