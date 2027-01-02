use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use studio_server::batch::Stage;
use studio_server::batch::queue::Clients;
use studio_server::clients::{DrawEnd, ImageJob, JobError, Progress, PromptRequest};
use studio_server::engine::Connection;
use tokio::sync::Semaphore;

/// Stands in for basalt and ComfyUI. Every job waits for a permit when `hold` was called.
#[derive(Clone)]
pub struct FakeClients {
    output_dir: PathBuf,
    permits: Arc<Semaphore>,
    record: Arc<Mutex<Record>>,
}

#[derive(Default)]
struct Record {
    /// The user prompts, after their expansion.
    prompts: Vec<String>,
    /// The bytes of the reference image of each prompt.
    references: Vec<Option<Vec<u8>>>,
    jobs: Vec<ImageJob>,
    cancelled_jobs: usize,
    error: Option<JobError>,
    finishes_after_cancel: bool,
}

impl FakeClients {
    pub fn new(data_dir: &Path) -> Self {
        let output_dir = data_dir.join("comfyui-output");
        fs::create_dir_all(&output_dir).unwrap();
        Self {
            output_dir,
            permits: Arc::new(Semaphore::new(1_000)),
            record: Arc::default(),
        }
    }

    pub fn hold(&self) {
        self.permits.forget_permits(usize::MAX);
    }

    /// Lets this many jobs finish.
    pub fn release(&self, count: usize) {
        self.permits.add_permits(count);
    }

    /// Every later job ends with this error, when it has a permit.
    pub fn fail_with(&self, error: Option<JobError>) {
        self.record.lock().unwrap().error = error;
    }

    /// As when the image is finished at the moment of the cancellation.
    pub fn finish_after_cancel(&self) {
        self.record.lock().unwrap().finishes_after_cancel = true;
    }

    pub fn prompts(&self) -> Vec<String> {
        self.record.lock().unwrap().prompts.clone()
    }

    pub fn references(&self) -> Vec<Option<Vec<u8>>> {
        self.record.lock().unwrap().references.clone()
    }

    pub fn jobs(&self) -> Vec<ImageJob> {
        self.record.lock().unwrap().jobs.clone()
    }

    pub fn cancelled_jobs(&self) -> usize {
        self.record.lock().unwrap().cancelled_jobs
    }

    pub fn output_files(&self) -> usize {
        fs::read_dir(&self.output_dir).unwrap().count()
    }

    async fn permit(&self) -> Result<(), JobError> {
        self.permits.acquire().await.unwrap().forget();
        match self.record.lock().unwrap().error.clone() {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }

    fn write_picture(&self, number: usize) -> DrawEnd {
        let picture = self.output_dir.join(format!("{number}.png"));
        fs::write(&picture, "picture").unwrap();
        DrawEnd::Finished(picture)
    }
}

impl Clients for FakeClients {
    async fn write_prompt(
        &self,
        connection: &Connection,
        request: PromptRequest<'_>,
    ) -> Result<String, JobError> {
        assert!(connection.api_key.is_some(), "this is not basalt");
        let number = {
            let mut record = self.record.lock().unwrap();
            record.prompts.push(request.user_prompt.to_string());
            let bytes = request.reference.map(|file| file.bytes.clone());
            record.references.push(bytes);
            record.prompts.len()
        };
        self.permit().await?;
        Ok(format!("written landscape {number}"))
    }

    async fn draw(
        &self,
        connection: &Connection,
        job: &ImageJob,
        cancel: impl Future<Output = ()> + Send,
        mut on_progress: impl FnMut(Progress) + Send,
    ) -> Result<DrawEnd, JobError> {
        assert!(connection.api_key.is_none(), "this is not ComfyUI");
        let number = {
            let mut record = self.record.lock().unwrap();
            record.jobs.push(job.clone());
            record.jobs.len()
        };
        on_progress(Progress {
            stage: Stage::First,
            step: 2,
        });
        tokio::select! {
            biased;
            () = cancel => {
                let mut record = self.record.lock().unwrap();
                record.cancelled_jobs += 1;
                if !record.finishes_after_cancel {
                    return Ok(DrawEnd::Cancelled);
                }
            }
            permit = self.permit() => permit?,
        }
        Ok(self.write_picture(number))
    }
}
