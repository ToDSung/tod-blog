use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use serde_json::Value;
use studio_server::store::mark_for_clearing;
use tempfile::{NamedTempFile, TempDir};

/// Ends the server by force when it goes out of scope.
struct Server {
    process: Child,
    stderr_file: NamedTempFile,
    _temp_dir: TempDir,
}

impl Server {
    /// The working folder differs from the folder of the config file on purpose.
    fn start(config_path: &Path) -> Self {
        Self::start_with(config_path, tempfile::tempdir().unwrap())
    }

    /// The server deletes old key files in its temporary folder, so it never gets the real one.
    fn start_with(config_path: &Path, temp_dir: TempDir) -> Self {
        let stderr_file = NamedTempFile::new().unwrap();
        let process = Command::new(env!("CARGO_BIN_EXE_studio-server"))
            .arg("--config")
            .arg(config_path)
            .current_dir(temp_dir.path())
            .env("TEMP", temp_dir.path())
            .env("TMP", temp_dir.path())
            .stderr(stderr_file.reopen().unwrap())
            .spawn()
            .unwrap();
        Self {
            process,
            stderr_file,
            _temp_dir: temp_dir,
        }
    }

    fn stderr(&self) -> String {
        fs::read_to_string(self.stderr_file.path()).unwrap()
    }

    fn end_by_force(&mut self) {
        self.process.kill().unwrap();
        self.process.wait().unwrap();
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

/// Port 0 lets Windows pick a free port, so the tests can run at the same time.
fn write_config(folder: &Path, data_dir_line: &str) -> PathBuf {
    let config_path = folder.join("studio.toml");
    let exclude_dir = folder.display();
    fs::write(
        &config_path,
        format!("port = 0\n{data_dir_line}\nlora_exclude_dirs = ['{exclude_dir}']\n"),
    )
    .unwrap();
    config_path
}

/// All resource logs joined, so a test that runs over midnight still passes.
fn read_resource_logs(data_dir: &Path) -> String {
    let Ok(entries) = fs::read_dir(data_dir.join("logs")) else {
        return String::new();
    };
    let mut paths: Vec<PathBuf> = entries.map(|entry| entry.unwrap().path()).collect();
    paths.sort();
    paths
        .iter()
        .map(|path| fs::read_to_string(path).unwrap())
        .collect()
}

/// Returns as soon as the resource logs are longer than `length`.
fn wait_for_record(data_dir: &Path, length: usize) {
    let deadline = Instant::now() + Duration::from_secs(20);
    while read_resource_logs(data_dir).len() <= length {
        assert!(Instant::now() < deadline, "no resource record was written");
        thread::sleep(Duration::from_millis(1));
    }
}

#[test]
fn ac_16_record_survives_a_forced_end_directly_after_the_write() {
    let folder = tempfile::tempdir().unwrap();
    let data_dir = folder.path().join("data");
    let mut server = Server::start(&write_config(folder.path(), ""));
    wait_for_record(&data_dir, 0);

    server.end_by_force();

    let log = read_resource_logs(&data_dir);
    assert!(log.ends_with('\n'), "{log}");
    let record: Value = serde_json::from_str(log.lines().next().unwrap()).unwrap();
    assert!(record["availableRamMib"].as_u64().unwrap() > 0);
    assert!(record["availableCommitMib"].as_u64().unwrap() > 0);
    for name in [
        "availableVramMib",
        "totalVramMib",
        "gpuUsagePercent",
        "gpuTemperatureC",
    ] {
        let value = record.get(name).unwrap();
        assert!(value.is_u64() || value.is_null(), "{name}: {value}");
    }
    assert_eq!(record["engineState"], "stopped");
    assert_eq!(record["runningBatch"], Value::Null);
    let time = record["time"].as_str().unwrap();
    assert_eq!(time.len(), "2026-01-31T09:05:00+08:00".len(), "{time}");
}

#[test]
fn ac_47_default_data_folder_is_next_to_the_config_and_survives_a_second_start() {
    let folder = tempfile::tempdir().unwrap();
    let data_dir = folder.path().join("data");
    let config_path = write_config(folder.path(), "");

    let mut server = Server::start(&config_path);
    wait_for_record(&data_dir, 0);
    server.end_by_force();
    let gitignore_path = data_dir.join(".gitignore");
    assert_eq!(fs::read_to_string(&gitignore_path).unwrap(), "*");

    let image_path = data_dir.join("images").join("one.png");
    fs::create_dir_all(image_path.parent().unwrap()).unwrap();
    fs::write(&image_path, "image").unwrap();
    fs::write(&gitignore_path, "*\n!kept.txt\n").unwrap();
    let first_log = read_resource_logs(&data_dir);

    let mut server = Server::start(&config_path);
    wait_for_record(&data_dir, first_log.len());
    server.end_by_force();
    assert_eq!(
        fs::read_to_string(&gitignore_path).unwrap(),
        "*\n!kept.txt\n"
    );
    assert_eq!(fs::read_to_string(&image_path).unwrap(), "image");
    assert!(read_resource_logs(&data_dir).starts_with(&first_log));
}

#[test]
fn server_keeps_running_when_the_log_cannot_be_written() {
    let folder = tempfile::tempdir().unwrap();
    let data_dir = folder.path().join("data");
    fs::create_dir(&data_dir).unwrap();
    let logs_path = data_dir.join("logs");
    fs::write(&logs_path, "a file in place of the folder").unwrap();
    let mut server = Server::start(&write_config(folder.path(), ""));

    let problem = format!("cannot create {}", logs_path.display());
    let deadline = Instant::now() + Duration::from_secs(20);
    // The second message shows that the server did not end after the first one.
    while server.stderr().matches(&problem).count() < 2 {
        assert!(Instant::now() < deadline, "{}", server.stderr());
        thread::sleep(Duration::from_millis(20));
    }

    assert!(server.process.try_wait().unwrap().is_none());
}

#[test]
fn data_folder_that_cannot_be_created_is_named() {
    let folder = tempfile::tempdir().unwrap();
    let data_dir = folder.path().join("data");
    fs::write(&data_dir, "a file in place of the folder").unwrap();
    let mut server = Server::start(&write_config(folder.path(), ""));

    let deadline = Instant::now() + Duration::from_secs(20);
    let status = loop {
        if let Some(status) = server.process.try_wait().unwrap() {
            break status;
        }
        assert!(Instant::now() < deadline, "the server did not refuse");
        thread::sleep(Duration::from_millis(20));
    };

    assert!(!status.success());
    let stderr = server.stderr();
    assert!(stderr.contains(&data_dir.display().to_string()), "{stderr}");
}

#[test]
fn start_deletes_old_key_files() {
    let folder = tempfile::tempdir().unwrap();
    let temp_dir = tempfile::tempdir().unwrap();
    let name = format!("studio-server-{}.key", "0".repeat(64));
    let key_path = temp_dir.path().join(name);
    let hour = Duration::from_secs(3_600);
    let key_file = fs::File::create(&key_path).unwrap();
    key_file.set_modified(SystemTime::now() - hour).unwrap();
    drop(key_file);

    let _server = Server::start_with(&write_config(folder.path(), ""), temp_dir);

    // The first record is written after the cleanup.
    wait_for_record(&folder.path().join("data"), 0);
    assert!(!key_path.exists());
}

/// One file in each folder that `clear_on_exit` clears, as the server would name it.
fn write_private_files(data_dir: &Path) -> Vec<PathBuf> {
    let id = "0a1b2c3d4e5f60718293a4b5c6d7e8f9";
    let files = [
        format!("batches/{id}.json.tmp"),
        format!("images/{id}.png"),
        format!("references/{id}.png"),
        format!("comfyui-output/{id}_00001_.png"),
    ];
    let paths = files.map(|file| data_dir.join(file));
    for path in &paths {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "lake").unwrap();
    }
    paths.to_vec()
}

/// Starts the server with these files, and returns whether all of them, or none, are still there.
fn keeps_files(folder: &Path, config_path: &Path, prepare: impl Fn(&Path)) -> bool {
    let data_dir = folder.join("data");
    let paths = write_private_files(&data_dir);
    prepare(&data_dir);
    let log_length = read_resource_logs(&data_dir).len();
    let mut server = Server::start(config_path);
    wait_for_record(&data_dir, log_length);
    server.end_by_force();
    let kept = paths.iter().filter(|path| path.exists()).count();
    assert!(kept == 0 || kept == paths.len(), "{}", server.stderr());
    kept > 0
}

#[test]
fn ac_58_forced_end_deletes_nothing() {
    let folder = tempfile::tempdir().unwrap();
    let config_path = write_config(folder.path(), "clear_on_exit = true");
    for _ in 0..2 {
        assert!(keeps_files(folder.path(), &config_path, |_| {}));
    }
}

#[test]
fn ac_59_start_finishes_the_deletion_only_once() {
    let folder = tempfile::tempdir().unwrap();
    let config_path = write_config(folder.path(), "clear_on_exit = true");
    let mark = |data_dir: &Path| mark_for_clearing(data_dir).unwrap();

    assert!(!keeps_files(folder.path(), &config_path, mark));
    assert!(keeps_files(folder.path(), &config_path, |_| {}));
}

#[test]
fn ac_60_leftover_marker_deletes_nothing_without_the_setting() {
    let folder = tempfile::tempdir().unwrap();
    let mark = |data_dir: &Path| mark_for_clearing(data_dir).unwrap();
    let config_path = write_config(folder.path(), "");
    assert!(keeps_files(folder.path(), &config_path, mark));

    let config_path = write_config(folder.path(), "clear_on_exit = true");
    assert!(keeps_files(folder.path(), &config_path, |_| {}));
}

/// Each server gets its own free port.
#[test]
fn ac_61_second_server_with_the_same_data_folder_is_refused() {
    let [first_folder, second_folder] = [(); 2].map(|()| tempfile::tempdir().unwrap());
    let data_dir = first_folder.path().join("data");
    let paths = write_private_files(&data_dir);
    let read_files = || paths.iter().map(|path| fs::read(path).unwrap());
    let contents: Vec<Vec<u8>> = read_files().collect();
    let settings = format!("data_dir = '{}'\nclear_on_exit = true", data_dir.display());
    let mut first = Server::start(&write_config(first_folder.path(), &settings));
    wait_for_record(&data_dir, 0);
    // The second one would delete everything if it came as far as the check of the marker.
    mark_for_clearing(&data_dir).unwrap();

    let config_path = write_config(second_folder.path(), &settings);
    let mut second = Server::start(&config_path);
    let deadline = Instant::now() + Duration::from_secs(20);
    let status = loop {
        if let Some(status) = second.process.try_wait().unwrap() {
            break status;
        }
        assert!(Instant::now() < deadline, "the second server did not end");
        thread::sleep(Duration::from_millis(20));
    };

    assert!(!status.success());
    let message = format!(
        "another Studio server already uses the data folder {}; end it first",
        data_dir.display()
    );
    assert!(second.stderr().contains(&message), "{}", second.stderr());
    assert!(read_files().eq(contents));
    assert!(first.process.try_wait().unwrap().is_none());

    // The lock ends with its server, also after a forced end.
    first.end_by_force();
    let log_length = read_resource_logs(&data_dir).len();
    let _third = Server::start(&config_path);
    wait_for_record(&data_dir, log_length);
}
