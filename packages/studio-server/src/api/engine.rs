use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};

use crate::batch::queue::{BatchQueue, ErrorKind, QueueError};
use crate::engine::{Engine, EngineState};

#[derive(Serialize)]
struct Problem {
    message: String,
}

type Answer<T> = Result<Json<T>, (StatusCode, Json<Problem>)>;

#[derive(Deserialize)]
struct StartRequest {
    engine: Engine,
}

pub fn routes(queue: BatchQueue) -> Router {
    Router::new()
        .route("/", get(state))
        .route("/start", post(start))
        .route("/stop", post(stop))
        .route("/retry", post(retry))
        .route("/output", get(output))
        .with_state(queue)
}

async fn state(State(queue): State<BatchQueue>) -> Json<EngineState> {
    Json(queue.engine_state())
}

async fn start(
    State(queue): State<BatchQueue>,
    Json(request): Json<StartRequest>,
) -> Answer<EngineState> {
    state_after(queue.start_engine(request.engine).await, &queue)
}

async fn stop(State(queue): State<BatchQueue>) -> Answer<EngineState> {
    state_after(queue.stop_engine().await, &queue)
}

async fn retry(State(queue): State<BatchQueue>) -> Answer<EngineState> {
    state_after(queue.retry_engine().await, &queue)
}

async fn output(State(queue): State<BatchQueue>) -> Answer<Vec<String>> {
    queue.engine_output().await.map(Json).map_err(|error| {
        tracing::error!("cannot read the engine output: {error}");
        problem(StatusCode::INTERNAL_SERVER_ERROR, "讀不到引擎輸出。")
    })
}

fn state_after(result: Result<(), QueueError>, queue: &BatchQueue) -> Answer<EngineState> {
    match result {
        Ok(()) => Ok(Json(queue.engine_state())),
        Err(error) => Err(problem(status_of(error.kind), error.message)),
    }
}

fn status_of(kind: ErrorKind) -> StatusCode {
    match kind {
        ErrorKind::Invalid => StatusCode::BAD_REQUEST,
        ErrorKind::NotFound => StatusCode::NOT_FOUND,
        ErrorKind::Conflict => StatusCode::CONFLICT,
        ErrorKind::Storage => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

fn problem(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Problem>) {
    let message = message.into();
    (status, Json(Problem { message }))
}
