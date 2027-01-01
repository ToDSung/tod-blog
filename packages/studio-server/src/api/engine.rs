use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};

use crate::engine::{Engine, EngineManager, EngineState};

#[derive(Serialize)]
struct Problem {
    message: String,
}

type Answer<T> = Result<Json<T>, (StatusCode, Json<Problem>)>;

#[derive(Deserialize)]
struct StartRequest {
    engine: Engine,
}

pub fn routes(manager: EngineManager) -> Router {
    Router::new()
        .route("/", get(state))
        .route("/start", post(start))
        .route("/stop", post(stop))
        .route("/retry", post(retry))
        .route("/output", get(output))
        .with_state(manager)
}

async fn state(State(manager): State<EngineManager>) -> Json<EngineState> {
    Json(manager.state())
}

async fn start(
    State(manager): State<EngineManager>,
    Json(request): Json<StartRequest>,
) -> Answer<EngineState> {
    state_after(manager.start(request.engine).await, &manager)
}

async fn stop(State(manager): State<EngineManager>) -> Answer<EngineState> {
    state_after(manager.stop().await, &manager)
}

async fn retry(State(manager): State<EngineManager>) -> Answer<EngineState> {
    state_after(manager.retry().await, &manager)
}

async fn output(State(manager): State<EngineManager>) -> Answer<Vec<String>> {
    manager.output().await.map(Json).map_err(|error| {
        tracing::error!("cannot read the engine output: {error}");
        problem(StatusCode::INTERNAL_SERVER_ERROR, "讀不到引擎輸出。")
    })
}

fn state_after(result: Result<(), String>, manager: &EngineManager) -> Answer<EngineState> {
    match result {
        Ok(()) => Ok(Json(manager.state())),
        Err(message) => Err(problem(StatusCode::CONFLICT, message)),
    }
}

fn problem(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Problem>) {
    let message = message.into();
    (status, Json(Problem { message }))
}
