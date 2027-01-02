use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};

use super::answer::{Created, created, done};
use crate::batch::BatchContent;
use crate::batch::queue::{BatchQueue, QueueError, Restored, Work};

type Done = Result<StatusCode, QueueError>;

#[derive(Serialize, Deserialize)]
pub struct NewName {
    pub name: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Submission {
    work: Work,
    /// Only for images. `None` or a missing key draws every prompt.
    prompt_ids: Option<Vec<String>>,
}

pub fn routes() -> Router<BatchQueue> {
    Router::new()
        .route("/batches", post(create))
        .route("/batches/{batch_id}", put(save).delete(delete))
        .route("/batches/{batch_id}/name", put(rename))
        .route("/batches/{batch_id}/duplicate", post(duplicate))
        .route(
            "/batches/{batch_id}/save-as-defaults",
            post(save_as_defaults),
        )
        .route("/batches/{batch_id}/submit", post(submit))
        .route("/batches/{batch_id}/cancel", post(cancel))
        .route("/batches/{batch_id}/resume", post(resume))
        .route("/batches/{batch_id}/continue", post(continue_paused))
        .route(
            "/batches/{batch_id}/prompts/{prompt_id}/regenerate",
            post(regenerate),
        )
}

async fn create(State(queue): State<BatchQueue>) -> Result<Json<Created>, QueueError> {
    created(queue, |queue| queue.create_batch()).await
}

async fn duplicate(
    State(queue): State<BatchQueue>,
    Path(batch_id): Path<String>,
) -> Result<Json<Restored>, QueueError> {
    let duplicate = move |queue: &BatchQueue| queue.duplicate_batch(&batch_id);
    queue.on_blocking_thread(duplicate).await.map(Json)
}

async fn save(
    State(queue): State<BatchQueue>,
    Path(batch_id): Path<String>,
    Json(content): Json<BatchContent>,
) -> Done {
    done(queue, move |queue| queue.save_batch(&batch_id, content)).await
}

async fn delete(State(queue): State<BatchQueue>, Path(batch_id): Path<String>) -> Done {
    done(queue, move |queue| queue.delete_batch(&batch_id)).await
}

async fn rename(
    State(queue): State<BatchQueue>,
    Path(batch_id): Path<String>,
    Json(NewName { name }): Json<NewName>,
) -> Done {
    done(queue, move |queue| queue.rename_batch(&batch_id, &name)).await
}

async fn save_as_defaults(State(queue): State<BatchQueue>, Path(batch_id): Path<String>) -> Done {
    done(queue, move |queue| queue.save_as_defaults(&batch_id)).await
}

async fn submit(
    State(queue): State<BatchQueue>,
    Path(batch_id): Path<String>,
    Json(Submission { work, prompt_ids }): Json<Submission>,
) -> Done {
    let submit =
        move |queue: &BatchQueue| queue.submit_batch(&batch_id, work, prompt_ids.as_deref());
    done(queue, submit).await
}

async fn cancel(State(queue): State<BatchQueue>, Path(batch_id): Path<String>) -> Done {
    done(queue, move |queue| queue.cancel_batch(&batch_id)).await
}

async fn resume(State(queue): State<BatchQueue>, Path(batch_id): Path<String>) -> Done {
    done(queue, move |queue| queue.resume_batch(&batch_id)).await
}

async fn continue_paused(State(queue): State<BatchQueue>, Path(batch_id): Path<String>) -> Done {
    done(queue, move |queue| queue.continue_paused_batch(&batch_id)).await
}

async fn regenerate(
    State(queue): State<BatchQueue>,
    Path((batch_id, prompt_id)): Path<(String, String)>,
) -> Done {
    done(queue, move |queue| {
        queue.regenerate_prompt(&batch_id, &prompt_id)
    })
    .await
}
