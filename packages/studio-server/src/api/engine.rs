use axum::extract::State;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};

use crate::batch::queue::{BatchQueue, QueueError};
use crate::engine::{Engine, EngineState};

type Answer<T> = Result<Json<T>, QueueError>;

#[derive(Serialize, Deserialize)]
pub struct StartRequest {
    engine: Engine,
}

pub fn routes() -> Router<BatchQueue> {
    Router::new()
        .route("/engine", get(state))
        .route("/engine/start", post(start))
        .route("/engine/stop", post(stop))
        .route("/engine/retry", post(retry))
        .route("/engine/output", get(output))
}

async fn state(State(queue): State<BatchQueue>) -> Json<EngineState> {
    Json(queue.engine_state())
}

async fn start(
    State(queue): State<BatchQueue>,
    Json(request): Json<StartRequest>,
) -> Answer<EngineState> {
    queue.start_engine(request.engine).await?;
    Ok(Json(queue.engine_state()))
}

async fn stop(State(queue): State<BatchQueue>) -> Answer<EngineState> {
    queue.stop_engine().await?;
    Ok(Json(queue.engine_state()))
}

async fn retry(State(queue): State<BatchQueue>) -> Answer<EngineState> {
    queue.retry_engine().await?;
    Ok(Json(queue.engine_state()))
}

async fn output(State(queue): State<BatchQueue>) -> Answer<Vec<String>> {
    queue.engine_output().await.map(Json)
}
