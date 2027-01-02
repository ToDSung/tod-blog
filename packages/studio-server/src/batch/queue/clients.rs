use std::path::PathBuf;

use crate::clients::{
    BasaltClient, ComfyUiClient, DrawEnd, ImageJob, JobError, Progress, PromptRequest,
};
use crate::engine::{Connection, Engine};

/// How the worker talks to a running engine. Tests replace it.
pub trait Clients: Send + Sync + 'static {
    /// Returns one prompt. Dropping the future closes the request.
    fn write_prompt(
        &self,
        connection: &Connection,
        request: PromptRequest<'_>,
    ) -> impl Future<Output = Result<String, JobError>> + Send;

    /// See `ComfyUiClient::draw` for `cancel` and for when the future may be dropped.
    fn draw(
        &self,
        connection: &Connection,
        job: &ImageJob,
        cancel: impl Future<Output = ()> + Send,
        on_progress: impl FnMut(Progress) + Send,
    ) -> impl Future<Output = Result<DrawEnd, JobError>> + Send;
}

/// The clients of basalt and ComfyUI.
pub struct EngineClients {
    pub data_dir: PathBuf,
}

impl Clients for EngineClients {
    async fn write_prompt(
        &self,
        connection: &Connection,
        request: PromptRequest<'_>,
    ) -> Result<String, JobError> {
        let Some(api_key) = connection.api_key.clone() else {
            tracing::error!("basalt is running without an API key");
            return Err(JobError::Refused(Engine::Basalt));
        };
        let client = BasaltClient::new(&connection.base_url, api_key)
            .map_err(|error| cannot_create_client(Engine::Basalt, &error))?;
        client.write_prompt(request).await
    }

    async fn draw(
        &self,
        connection: &Connection,
        job: &ImageJob,
        cancel: impl Future<Output = ()> + Send,
        on_progress: impl FnMut(Progress) + Send,
    ) -> Result<DrawEnd, JobError> {
        let client = ComfyUiClient::new(&connection.base_url, &self.data_dir)
            .map_err(|error| cannot_create_client(Engine::ComfyUi, &error))?;
        client.draw(job, cancel, on_progress).await
    }
}

fn cannot_create_client(engine: Engine, error: &reqwest::Error) -> JobError {
    tracing::error!("cannot create the HTTP client for {engine}: {error:?}");
    JobError::Unreachable(engine)
}
