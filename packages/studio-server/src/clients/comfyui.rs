use std::fs;
use std::future::pending;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::pin::pin;
use std::time::Duration;

use futures_util::StreamExt;
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio::time::{self, Instant, MissedTickBehavior};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

use super::workflow::{ImageJob, Workflow};
use super::{JobError, http_client, send_for_json};
use crate::batch::Stage;
use crate::engine::{Engine, comfyui_output_dir};
use crate::store::new_id;

const ENGINE: Engine = Engine::ComfyUi;
const POLL_INTERVAL: Duration = Duration::from_millis(250);
const END_REQUEST_INTERVAL: Duration = Duration::from_secs(1);
/// ComfyUI checks for an interrupt only between steps, and loading a model is one step.
const END_TIME_LIMIT: Duration = Duration::from_secs(120);
const ANSWER_TIMEOUT: Duration = Duration::from_secs(5);
/// ComfyUI checks the whole graph before it answers.
const SUBMIT_TIMEOUT: Duration = Duration::from_secs(60);
/// The same number as for the health checks, because a busy Python can miss a few requests.
const MAX_FAILED_POLLS: u32 = 5;
/// Fewer, because a program on this computer that refuses connections has ended.
const MAX_UNREACHABLE_POLLS: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    pub stage: Stage,
    /// Finished steps of this stage.
    pub step: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub enum DrawEnd {
    /// The picture in `comfyui-output`, ready for `ImageStore::add`. Also possible after a
    /// cancellation that came too late.
    Finished(PathBuf),
    /// ComfyUI no longer has the job.
    Cancelled,
}

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

enum JobState {
    WaitingOrRunning,
    /// The entry of the history.
    Ended(Value),
    /// Removed from the queue before it ran.
    Gone,
}

pub struct ComfyUiClient {
    http: reqwest::Client,
    base_url: String,
    output_dir: PathBuf,
}

impl ComfyUiClient {
    /// `base_url` comes from the `Connection` of the running engine.
    pub fn new(base_url: &str, data_dir: &Path) -> reqwest::Result<Self> {
        Ok(Self {
            http: http_client()?,
            base_url: base_url.to_string(),
            output_dir: comfyui_output_dir(data_dir),
        })
    }

    /// Draws one image, without a time limit. When `cancel` completes, or after an error, this ends
    /// the job and returns as soon as ComfyUI no longer has it, or with `JobStuck` after 2 minutes.
    /// Dropping the future leaves the job in ComfyUI, so drop it only after the engine has ended.
    pub async fn draw(
        &self,
        job: &ImageJob,
        cancel: impl Future<Output = ()> + Send,
        mut on_progress: impl FnMut(Progress) + Send,
    ) -> Result<DrawEnd, JobError> {
        // Our own id, so that a job whose answer got lost can still be removed.
        let job_id = new_job_id();
        let workflow = Workflow::new(job, &job_id);
        let mut cancel = pin!(cancel);
        let mut socket = tokio::select! {
            biased;
            () = &mut cancel => return Ok(DrawEnd::Cancelled),
            socket = self.open_socket(&job_id) => socket,
        };
        // Not cancelled halfway, because the job could enter the queue after its removal.
        match self.submit(&workflow, &job_id).await {
            Ok(()) => {}
            Err(error @ JobError::Refused(_)) => return Err(error),
            Err(error) => return self.end_after(error, &job_id).await,
        }

        let mut polls = time::interval(POLL_INTERVAL);
        polls.set_missed_tick_behavior(MissedTickBehavior::Delay);
        let mut failed_polls = 0;
        loop {
            tokio::select! {
                () = &mut cancel => return match self.end_job(&job_id).await? {
                    Some(entry) if is_success(&entry) => self.finish(&entry),
                    _ => Ok(DrawEnd::Cancelled),
                },
                progress = next_progress(&mut socket, &workflow, &job_id) => on_progress(progress),
                _ = polls.tick() => match self.state_of(&job_id).await {
                    Ok(JobState::WaitingOrRunning) => failed_polls = 0,
                    Ok(JobState::Ended(entry)) => return self.finish(&entry),
                    Ok(JobState::Gone) => {
                        tracing::error!("ComfyUI lost the job {job_id}");
                        return Err(JobError::ImageFailed);
                    }
                    Err(error) => {
                        failed_polls += 1;
                        if failed_polls == MAX_FAILED_POLLS {
                            return self.end_after(error, &job_id).await;
                        }
                    }
                },
            }
        }
    }

    fn finish(&self, entry: &Value) -> Result<DrawEnd, JobError> {
        if is_success(entry) {
            return self.find_picture(entry).map(DrawEnd::Finished);
        }
        log_failure(entry);
        Err(JobError::ImageFailed)
    }

    async fn end_after(&self, error: JobError, job_id: &str) -> Result<DrawEnd, JobError> {
        self.end_job(job_id).await?;
        Err(error)
    }

    /// Returns when ComfyUI no longer has the job, with its entry in the history if it ran.
    async fn end_job(&self, job_id: &str) -> Result<Option<Value>, JobError> {
        let ended = time::timeout(END_TIME_LIMIT, async {
            let mut next_request = Instant::now();
            let mut unreachable_polls = 0;
            loop {
                // Repeated, because ComfyUI forgets an interrupt that arrives while a job starts.
                if Instant::now() >= next_request {
                    self.request_end(job_id).await;
                    next_request = Instant::now() + END_REQUEST_INTERVAL;
                }
                match self.state_of(job_id).await {
                    Ok(JobState::Ended(entry)) => return Ok(Some(entry)),
                    Ok(JobState::Gone) => return Ok(None),
                    Err(error @ JobError::Unreachable(_)) => {
                        unreachable_polls += 1;
                        if unreachable_polls == MAX_UNREACHABLE_POLLS {
                            return Err(error);
                        }
                    }
                    Ok(JobState::WaitingOrRunning) | Err(_) => unreachable_polls = 0,
                }
                time::sleep(POLL_INTERVAL).await;
            }
        });
        ended.await.unwrap_or_else(|_| {
            tracing::error!("ComfyUI did not end the job {job_id} in time");
            Err(JobError::JobStuck)
        })
    }

    /// `None` when it fails, because the socket only brings the progress.
    async fn open_socket(&self, client_id: &str) -> Option<Socket> {
        let address = self.base_url.replacen("http", "ws", 1);
        let url = format!("{address}/ws?clientId={client_id}");
        match time::timeout(ANSWER_TIMEOUT, connect_async(url)).await {
            Ok(Ok((socket, _))) => Some(socket),
            Ok(Err(error)) => {
                tracing::warn!("no progress for this image: {error}");
                None
            }
            Err(_) => {
                tracing::warn!("no progress for this image: the WebSocket did not open in time");
                None
            }
        }
    }

    async fn submit(&self, workflow: &Workflow, job_id: &str) -> Result<(), JobError> {
        let request = self
            .http
            .post(format!("{}/prompt", self.base_url))
            .timeout(SUBMIT_TIMEOUT)
            .json(&json!({
                "prompt": workflow.graph(),
                "prompt_id": job_id,
                "client_id": job_id,
            }));
        send_for_json(ENGINE, request).await?;
        Ok(())
    }

    /// The queue first, because ComfyUI moves an ended job to the history in one step.
    async fn state_of(&self, job_id: &str) -> Result<JobState, JobError> {
        let queue = self.get("/queue").await?;
        let has_job = ["queue_running", "queue_pending"].iter().any(|list| {
            let items = queue[list].as_array();
            // An item is an array that starts with its number and its id.
            items.is_some_and(|items| items.iter().any(|item| item[1] == job_id))
        });
        if has_job {
            return Ok(JobState::WaitingOrRunning);
        }
        Ok(match self.history_entry(job_id).await? {
            Some(entry) => JobState::Ended(entry),
            None => JobState::Gone,
        })
    }

    async fn history_entry(&self, job_id: &str) -> Result<Option<Value>, JobError> {
        let mut history = self.get(&format!("/history/{job_id}")).await?;
        let entry = history.get_mut(job_id).map(Value::take);
        Ok(entry)
    }

    async fn get(&self, path: &str) -> Result<Value, JobError> {
        let request = self.http.get(format!("{}{path}", self.base_url));
        send_for_json(ENGINE, request.timeout(ANSWER_TIMEOUT)).await
    }

    /// In this order, because a job can start to run in between but never goes back to waiting.
    async fn request_end(&self, job_id: &str) {
        for (path, body) in [
            ("/queue", json!({ "delete": [job_id] })),
            ("/interrupt", json!({ "prompt_id": job_id })),
        ] {
            let request = self.http.post(format!("{}{path}", self.base_url));
            let request = request.timeout(ANSWER_TIMEOUT).json(&body);
            // The next poll shows whether the job is gone, and the request is repeated if not.
            if let Err(error) = request.send().await {
                tracing::warn!("cannot cancel the image yet: {error:?}");
            }
        }
    }

    fn find_picture(&self, entry: &Value) -> Result<PathBuf, JobError> {
        let outputs = entry["outputs"].as_object();
        let picture = outputs
            .into_iter()
            .flat_map(|outputs| outputs.values())
            .find_map(|output| output["images"].get(0));
        let Some(picture) = picture else {
            tracing::error!("ComfyUI finished a job without a picture");
            return Err(JobError::PictureNotFound);
        };
        picture_path(&self.output_dir, picture).map_err(|error| {
            tracing::error!("cannot use the picture {picture}: {error}");
            JobError::PictureNotFound
        })
    }
}

/// ComfyUI accepts only a UUID in lower case with hyphens.
fn new_job_id() -> String {
    let id = new_id();
    let parts = [&id[..8], &id[8..12], &id[12..16], &id[16..20], &id[20..]];
    parts.join("-")
}

fn is_success(entry: &Value) -> bool {
    entry["status"]["status_str"] == "success"
}

/// Never completes without a socket, so that only the history ends the job.
async fn next_progress(socket: &mut Option<Socket>, workflow: &Workflow, job_id: &str) -> Progress {
    while let Some(open_socket) = socket {
        match open_socket.next().await {
            Some(Ok(Message::Text(text))) => {
                if let Some(progress) = parse_progress(&text, workflow, job_id) {
                    return progress;
                }
            }
            Some(Ok(_)) => {}
            Some(Err(error)) => {
                tracing::warn!("no more progress for this image: {error}");
                *socket = None;
            }
            None => *socket = None,
        }
    }
    pending().await
}

fn parse_progress(text: &str, workflow: &Workflow, job_id: &str) -> Option<Progress> {
    let message: Value = serde_json::from_str(text).ok()?;
    let data = &message["data"];
    if message["type"] != "progress" || data["prompt_id"] != job_id {
        return None;
    }
    Some(Progress {
        stage: workflow.stage_of(data["node"].as_str()?)?,
        step: data["value"].as_u64()?.try_into().ok()?,
    })
}

fn picture_path(output_dir: &Path, picture: &Value) -> io::Result<PathBuf> {
    let invalid = |problem: &str| io::Error::new(io::ErrorKind::InvalidData, problem);
    let (Some(file_name), Some(subfolder)) =
        (picture["filename"].as_str(), picture["subfolder"].as_str())
    else {
        return Err(invalid("the name is missing"));
    };
    let name = Path::new(subfolder).join(file_name);
    // Checked before the disk is touched, because a name can also point to another computer.
    let is_plain = name
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    if picture["type"] != "output" || !is_plain {
        return Err(invalid("it is outside of the output folder"));
    }
    let path = output_dir.join(name);
    if !fs::canonicalize(&path)?.starts_with(fs::canonicalize(output_dir)?) {
        return Err(invalid("it is outside of the output folder"));
    }
    if !path.is_file() {
        return Err(invalid("it is not a file"));
    }
    Ok(path)
}

/// The messages also hold the traceback and the inputs, which are too long for the log.
fn log_failure(entry: &Value) {
    let messages = entry["status"]["messages"].as_array();
    let error = messages
        .into_iter()
        .flatten()
        .find(|message| message[0] == "execution_error")
        .map(|message| &message[1]);
    match error {
        Some(error) => tracing::error!(
            "ComfyUI failed in {}: {} {}",
            error["node_type"],
            error["exception_type"],
            error["exception_message"]
        ),
        None => tracing::error!("ComfyUI ended the job without finishing it"),
    }
}
