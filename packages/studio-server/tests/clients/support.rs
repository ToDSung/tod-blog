use std::ffi::OsStr;
use std::io::{BufRead, BufReader};
use std::process::{Child, ChildStdout, Command, Stdio};
use std::time::Duration;

use serde_json::Value;
use tokio::net::TcpSocket;

/// A real `fake-engine` process, which ends with this value.
pub struct FakeEngine {
    pub base_url: String,
    process: Child,
    /// Kept open, because the process fails when it writes to a closed pipe.
    _output: BufReader<ChildStdout>,
}

impl FakeEngine {
    pub fn start(arguments: &[&OsStr]) -> Self {
        let mut process = Command::new(env!("CARGO_BIN_EXE_fake-engine"))
            .args(arguments)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut output = BufReader::new(process.stdout.take().unwrap());
        let port = loop {
            let mut line = String::new();
            assert_ne!(output.read_line(&mut line).unwrap(), 0, "no port");
            if let Some(port) = line.trim().strip_prefix("port=") {
                break port.to_string();
            }
        };
        Self {
            base_url: format!("http://127.0.0.1:{port}"),
            process,
            _output: output,
        }
    }

    /// See `Behavior` in `fake-engine`.
    pub async fn behave(&self, behavior: Value) {
        let url = format!("{}/behavior", self.base_url);
        let request = reqwest::Client::new().post(url).json(&behavior);
        let status = request.send().await.unwrap().status();
        assert!(status.is_success(), "{status}");
    }

    /// The POST requests to this path, in order.
    pub async fn received(&self, path: &str) -> Vec<Value> {
        let answer = reqwest::get(format!("{}/received", self.base_url)).await;
        let requests: Vec<Value> = answer.unwrap().json().await.unwrap();
        let has_path = |request: &Value| request["path"] == path;
        requests.into_iter().filter(has_path).collect()
    }

    pub fn end(&mut self) {
        self.process.kill().unwrap();
        self.process.wait().unwrap();
    }
}

impl Drop for FakeEngine {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

/// An address on which nothing listens, as long as the socket is kept.
pub fn closed_address() -> (String, TcpSocket) {
    let socket = TcpSocket::new_v4().unwrap();
    socket.bind(([127, 0, 0, 1], 0).into()).unwrap();
    (format!("http://{}", socket.local_addr().unwrap()), socket)
}

/// Lets every time limit up to `duration` run out at once.
pub async fn skip_time(duration: Duration) {
    tokio::time::pause();
    tokio::time::advance(duration).await;
    tokio::time::resume();
}
