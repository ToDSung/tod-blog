use axum::extract::{Path, State};
use axum::http::{StatusCode, header};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};

use super::answer::{Created, created, done};
use crate::batch::queue::{BatchQueue, QueueError, Restored};

/// A deleted picture must not stay in the cache of the browser.
pub const NEVER_CACHE: &str = "no-store";

pub fn routes() -> Router<BatchQueue> {
    Router::new()
        .route("/images/{image_id}", get(picture).delete(delete))
        .route("/images/{image_id}/redraw", post(redraw))
        .route("/images/{image_id}/restore", post(restore))
}

async fn picture(
    State(queue): State<BatchQueue>,
    Path(image_id): Path<String>,
) -> Result<impl IntoResponse, QueueError> {
    let read = move |queue: &BatchQueue| queue.read_picture(&image_id);
    let bytes = queue.on_blocking_thread(read).await?;
    let headers = [
        (header::CONTENT_TYPE, "image/png"),
        (header::CACHE_CONTROL, NEVER_CACHE),
    ];
    Ok((headers, bytes))
}

async fn delete(
    State(queue): State<BatchQueue>,
    Path(image_id): Path<String>,
) -> Result<StatusCode, QueueError> {
    done(queue, move |queue| queue.delete_image(&image_id)).await
}

async fn redraw(
    State(queue): State<BatchQueue>,
    Path(image_id): Path<String>,
) -> Result<Json<Created>, QueueError> {
    created(queue, move |queue| queue.redraw_image(&image_id)).await
}

async fn restore(
    State(queue): State<BatchQueue>,
    Path(image_id): Path<String>,
) -> Result<Json<Restored>, QueueError> {
    let restore = move |queue: &BatchQueue| queue.restore_settings(&image_id);
    queue.on_blocking_thread(restore).await.map(Json)
}
