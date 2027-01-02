use std::fs;
use std::io::Read;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

/// Starts the server, expects it to exit with a failure code by itself, and returns its stderr.
fn stderr_of_refused_start(arguments: &[&str]) -> String {
    // The server deletes old key files in this folder when it starts by mistake.
    let temp_dir = tempfile::tempdir().unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_studio-server"))
        .args(arguments)
        .env("TEMP", temp_dir.path())
        .env("TMP", temp_dir.path())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    wait_for_exit(&mut child);

    let mut stderr = String::new();
    child
        .stderr
        .take()
        .unwrap()
        .read_to_string(&mut stderr)
        .unwrap();
    let status = child.wait().unwrap();
    assert!(!status.success(), "exit code was 0, stderr: {stderr}");
    stderr
}

fn wait_for_exit(child: &mut Child) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while child.try_wait().unwrap().is_none() {
        if Instant::now() > deadline {
            child.kill().unwrap();
            child.wait().unwrap();
            panic!("the server started instead of refusing");
        }
        thread::sleep(Duration::from_millis(20));
    }
}

/// Port 0 lets Windows pick a free port if the server starts by mistake.
fn stderr_with_config(folder: &Path, exclude_line: &str) -> String {
    let config_path = folder.join("studio.toml");
    let data_dir = folder.display();
    fs::write(
        &config_path,
        format!("port = 0\ndata_dir = '{data_dir}'\n{exclude_line}\n"),
    )
    .unwrap();

    let stderr = stderr_of_refused_start(&["--config", config_path.to_str().unwrap()]);
    assert!(stderr.contains("lora_exclude_dirs"), "{stderr}");
    assert!(
        stderr.contains(&config_path.display().to_string()),
        "{stderr}"
    );
    stderr
}

#[test]
fn ac_30_refuses_missing_exclude_dirs() {
    let folder = tempfile::tempdir().unwrap();
    let stderr = stderr_with_config(folder.path(), "");
    assert!(stderr.contains("missing or empty"), "{stderr}");
}

#[test]
fn ac_30_refuses_empty_exclude_dirs() {
    let folder = tempfile::tempdir().unwrap();
    let stderr = stderr_with_config(folder.path(), "lora_exclude_dirs = []");
    assert!(stderr.contains("missing or empty"), "{stderr}");
}

#[test]
fn ac_30_refuses_nonexistent_exclude_dir() {
    let folder = tempfile::tempdir().unwrap();
    let existing = folder.path().display().to_string();
    let nonexistent = folder.path().join("nowhere").display().to_string();

    let stderr = stderr_with_config(
        folder.path(),
        &format!("lora_exclude_dirs = ['{existing}', '{nonexistent}']"),
    );

    assert!(stderr.contains("does not exist"), "{stderr}");
    assert!(stderr.contains(&nonexistent), "{stderr}");
}

#[test]
fn refuses_a_ui_dir_without_a_build() {
    let folder = tempfile::tempdir().unwrap();
    let config_path = folder.path().join("studio.toml");
    let text = "port = 0\nlora_exclude_dirs = ['.']\nui_dir = 'out'\n";
    fs::write(&config_path, text).unwrap();

    let stderr = stderr_of_refused_start(&["--config", config_path.to_str().unwrap()]);

    assert!(stderr.contains("pnpm -F studio build"), "{stderr}");
}

#[cfg(not(debug_assertions))]
#[test]
fn release_build_refuses_fake_engines() {
    let stderr = stderr_of_refused_start(&["--fake-engines"]);
    assert!(
        stderr.contains("only available in a debug build"),
        "{stderr}"
    );
}

#[test]
fn print_resources_needs_no_config_file() {
    let folder = tempfile::tempdir().unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_studio-server"))
        .arg("--print-resources")
        .env("TEMP", folder.path())
        .env("TMP", folder.path())
        .current_dir(folder.path())
        .output()
        .unwrap();

    assert!(output.status.success(), "{output:?}");
    let stdout = String::from_utf8(output.stdout).unwrap();
    let lines: Vec<&str> = stdout.lines().collect();
    assert_eq!(lines.len(), 6, "{stdout}");
    assert!(lines[0].starts_with("Available RAM: "), "{stdout}");
    assert!(lines[0].ends_with(" MiB"), "{stdout}");
    assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
}
