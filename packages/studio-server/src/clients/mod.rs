mod basalt;
mod comfyui;
mod workflow;

pub use basalt::{BasaltClient, PromptRequest};
pub use comfyui::{ComfyUiClient, DrawEnd, Progress};
pub use workflow::{ImageJob, SecondStageJob, StageJob};

use std::fmt;
use std::time::Duration;

use reqwest::{Client, RequestBuilder, StatusCode};
use serde_json::Value;

use crate::engine::Engine;

/// Why an engine did not finish a job. The UI shows these texts, so the cause goes only to the log.
#[derive(Debug, Clone, PartialEq)]
pub enum JobError {
    /// No answer at all. Usually the engine has ended, so the next job would fail too.
    Unreachable(Engine),
    /// The engine is there but did not answer in time. It may still accept another job.
    TimedOut(Engine),
    /// The engine answered with an error status. It may still accept another job.
    Refused(Engine),
    UnexpectedAnswer(Engine),
    EmptyPrompt,
    CutOffPrompt,
    ImageFailed,
    PictureNotFound,
    /// ComfyUI still has the job and does not end it, so every later job would wait behind it.
    /// Only stopping the engine helps. After every other error, the job is gone.
    JobStuck,
}

impl fmt::Display for JobError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            JobError::Unreachable(engine) => write!(f, "{engine} 沒有回應，可能已經結束。"),
            JobError::TimedOut(engine) => {
                write!(f, "{engine} 太久沒有回答，這件工作沒有完成。")
            }
            JobError::Refused(engine) => {
                write!(f, "{engine} 拒絕了這件工作，原因寫在 server 的紀錄。")
            }
            JobError::UnexpectedAnswer(engine) => {
                write!(f, "無法解讀 {engine} 的回應，原因寫在 server 的紀錄。")
            }
            JobError::EmptyPrompt => f.write_str("Qwen4 沒有寫出提示詞。"),
            JobError::CutOffPrompt => f.write_str(
                "Qwen4 寫的內容太長，沒有寫完。請在系統提示詞要求較短的提示詞，再試一次。",
            ),
            JobError::ImageFailed => {
                f.write_str("ComfyUI 沒有畫完這張圖，原因寫在 server 的紀錄。")
            }
            JobError::PictureNotFound => {
                f.write_str("ComfyUI 畫完了，但是找不到圖片檔，原因寫在 server 的紀錄。")
            }
            JobError::JobStuck => {
                f.write_str("ComfyUI 沒有結束這張圖，無法再畫下一張。請停止引擎。")
            }
        }
    }
}

impl std::error::Error for JobError {}

fn http_client() -> reqwest::Result<Client> {
    Client::builder()
        .connect_timeout(Duration::from_secs(5))
        // Shorter than the engines keep an idle connection, so a job never uses a closed one.
        .pool_idle_timeout(Duration::from_secs(1))
        // Without this, the variable HTTP_PROXY would send the jobs to another host.
        .no_proxy()
        .build()
}

async fn send_for_json(engine: Engine, request: RequestBuilder) -> Result<Value, JobError> {
    let no_answer = |error: reqwest::Error| {
        tracing::error!("{engine} does not answer: {error:?}");
        if error.is_timeout() && !error.is_connect() {
            JobError::TimedOut(engine)
        } else {
            JobError::Unreachable(engine)
        }
    };
    let response = request.send().await.map_err(no_answer)?;
    let status = response.status();
    let body = response.text().await.map_err(no_answer)?;
    if status != StatusCode::OK {
        let detail: String = body.chars().take(2_000).collect();
        tracing::error!("{engine} answered {status}: {detail}");
        return Err(JobError::Refused(engine));
    }
    serde_json::from_str(&body).map_err(|error| {
        tracing::error!("{engine} sent invalid JSON: {error}");
        JobError::UnexpectedAnswer(engine)
    })
}
