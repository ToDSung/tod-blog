mod local_only;

use axum::routing::get;
use axum::{Json, Router, middleware};
use serde::Serialize;

#[derive(Serialize)]
struct Health {
    status: &'static str,
}

/// Builds every route. `port` is the port the server listens on.
pub fn router(port: u16) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .layer(middleware::from_fn_with_state(
            port,
            local_only::reject_foreign_requests,
        ))
}

async fn health() -> Json<Health> {
    Json(Health { status: "ok" })
}
