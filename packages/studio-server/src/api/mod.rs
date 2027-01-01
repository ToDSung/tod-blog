//! The HTTP API. `API.md` describes every endpoint.

mod answer;
#[cfg(test)]
mod api_md;
mod batches;
mod body;
mod engine;
mod events;
mod images;
mod local_only;
mod menus;
mod prompts;
mod serve;
mod ui;
mod views;

pub use events::Events;
pub use serve::serve;

use std::path::Path;

use axum::routing::get;
use axum::{Json, Router, middleware};
use serde::{Deserialize, Serialize};

use crate::batch::queue::{BatchQueue, QueueError};

#[derive(Serialize, Deserialize)]
struct Health {
    status: String,
}

/// Builds every route. `port` is the port the server listens on. Without `ui_dir`, there is only
/// the API.
pub fn router(port: u16, ui_dir: Option<&Path>, queue: BatchQueue, events: Events) -> Router {
    let api = Router::new()
        .route("/health", get(health))
        .merge(engine::routes())
        .merge(batches::routes())
        .merge(prompts::routes())
        .merge(menus::routes())
        .merge(images::routes())
        .with_state(queue.clone())
        .route("/events", get(events::stream).with_state(events))
        .fallback(async || QueueError::not_found("找不到這個 API。"))
        .layer(middleware::from_fn(body::read_to_end))
        .layer(middleware::from_fn_with_state(queue, answer::complete));
    Router::new()
        .nest("/api", api)
        .merge(ui_dir.map(ui::routes).unwrap_or_default())
        .layer(middleware::from_fn_with_state(
            port,
            local_only::reject_foreign_requests,
        ))
}

async fn health() -> Json<Health> {
    Json(Health {
        status: "ok".to_string(),
    })
}
