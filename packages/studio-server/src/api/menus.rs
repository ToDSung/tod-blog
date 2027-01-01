use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};

use super::answer::{Created, created, done};
use super::batches::NewName;
use crate::batch::queue::{BatchQueue, QueueError};
use crate::lora::LoraMenuContent;

type Done = Result<StatusCode, QueueError>;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuOrder {
    menu_ids: Vec<String>,
}

pub fn routes() -> Router<BatchQueue> {
    Router::new()
        .route("/menus", post(create))
        .route("/menus/order", put(reorder))
        .route("/menus/{menu_id}", put(save).delete(delete))
        .route("/menus/{menu_id}/name", put(rename))
        .route("/menus/{menu_id}/duplicate", post(duplicate))
        .route("/loras/rescan", post(rescan_loras))
}

async fn create(State(queue): State<BatchQueue>) -> Result<Json<Created>, QueueError> {
    created(queue, |queue| queue.create_menu()).await
}

async fn reorder(
    State(queue): State<BatchQueue>,
    Json(MenuOrder { menu_ids }): Json<MenuOrder>,
) -> Done {
    done(queue, move |queue| queue.reorder_menus(&menu_ids)).await
}

async fn save(
    State(queue): State<BatchQueue>,
    Path(menu_id): Path<String>,
    Json(content): Json<LoraMenuContent>,
) -> Done {
    done(queue, move |queue| queue.save_menu(&menu_id, content)).await
}

async fn delete(State(queue): State<BatchQueue>, Path(menu_id): Path<String>) -> Done {
    done(queue, move |queue| queue.delete_menu(&menu_id)).await
}

async fn rename(
    State(queue): State<BatchQueue>,
    Path(menu_id): Path<String>,
    Json(NewName { name }): Json<NewName>,
) -> Done {
    done(queue, move |queue| queue.rename_menu(&menu_id, &name)).await
}

async fn duplicate(
    State(queue): State<BatchQueue>,
    Path(menu_id): Path<String>,
) -> Result<Json<Created>, QueueError> {
    created(queue, move |queue| queue.duplicate_menu(&menu_id)).await
}

async fn rescan_loras(State(queue): State<BatchQueue>) -> Done {
    done(queue, |queue| queue.rescan_loras()).await
}
