use axum::extract::{Path, State};
use axum::http::header;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};

use super::answer::{Created, created};
use crate::batch::queue::{BatchQueue, QueueError, Restored};

/// The picture of an id never changes.
const KEEP_FOREVER: &str = "private, max-age=31536000, immutable";

pub fn routes() -> Router<BatchQueue> {
    Router::new()
        .route("/images/{image_id}", get(picture))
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
        (header::CACHE_CONTROL, KEEP_FOREVER),
    ];
    Ok((headers, bytes))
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
