use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};

use super::answer::done;
use super::body::MAX_UPLOAD_BYTES;
use super::images::NEVER_CACHE;
use crate::batch::queue::{BatchQueue, PromptPreview, QueueError};
use crate::batch::{ReferenceImage, Seed};
use crate::store::PromptTemplateContent;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewRequest {
    dynamic_seed: Seed,
    user_prompt: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReferenceName {
    file_name: String,
}

pub fn routes() -> Router<BatchQueue> {
    let limit = DefaultBodyLimit::max(MAX_UPLOAD_BYTES);
    Router::new()
        .route("/prompts/preview", post(preview))
        .route("/templates", put(save_template))
        .route("/references", post(save_reference).layer(limit))
        .route("/references/{reference_id}", get(reference))
}

async fn preview(
    State(queue): State<BatchQueue>,
    Json(request): Json<PreviewRequest>,
) -> Json<PromptPreview> {
    let preview =
        move |queue: &BatchQueue| queue.preview_prompts(&request.user_prompt, request.dynamic_seed);
    Json(queue.on_blocking_thread(preview).await)
}

async fn save_template(
    State(queue): State<BatchQueue>,
    Json(template): Json<PromptTemplateContent>,
) -> Result<StatusCode, QueueError> {
    done(queue, move |queue| queue.save_template(template)).await
}

async fn save_reference(
    State(queue): State<BatchQueue>,
    Query(ReferenceName { file_name }): Query<ReferenceName>,
    bytes: Bytes,
) -> Result<Json<ReferenceImage>, QueueError> {
    let save = move |queue: &BatchQueue| queue.save_reference(&file_name, &bytes);
    queue.on_blocking_thread(save).await.map(Json)
}

async fn reference(
    State(queue): State<BatchQueue>,
    Path(reference_id): Path<String>,
) -> Result<impl IntoResponse, QueueError> {
    let read = move |queue: &BatchQueue| queue.read_reference(&reference_id);
    let file = queue.on_blocking_thread(read).await?;
    let headers = [
        (header::CONTENT_TYPE, file.format.media_type()),
        (header::CACHE_CONTROL, NEVER_CACHE),
    ];
    Ok((headers, file.bytes))
}
