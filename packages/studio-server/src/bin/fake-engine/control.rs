use std::sync::{Arc, Mutex, MutexGuard};

use axum::body::{Body, to_bytes};
use axum::extract::{Request, State};
use axum::http::{Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Map, Value, json};

/// What a test changes with `POST /behavior`. A new request replaces all of it.
#[derive(Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Behavior {
    /// Instead of the built-in prompts.
    pub chat_content: Option<String>,
    /// The answer was longer than `max_tokens`.
    pub chat_is_cut_off: bool,
    /// An error status for every chat.
    pub chat_status: Option<u16>,
    pub chat_delay_ms: u64,
    pub refuse_jobs: bool,
    pub fail_jobs: bool,
    pub refuse_sockets: bool,
    /// Closes the socket after the first step of a job.
    pub drop_sockets: bool,
    /// Time in which a job is running but still forgets an interrupt, as ComfyUI does.
    pub start_delay_ms: u64,
    /// A running job never ends, as after a crash of the thread that draws.
    pub hang_jobs: bool,
    /// The job is queued at once, but the answer to `/prompt` comes after this time.
    pub submit_answer_delay_ms: u64,
    /// This many of the next GET requests to `/queue` get status 500.
    pub failed_polls: u32,
    /// Replaces the fields of the picture in the history.
    pub picture: Map<String, Value>,
}

/// What the tests see and change.
#[derive(Clone, Default)]
pub struct Control {
    behavior: Arc<Mutex<Behavior>>,
    received: Arc<Mutex<Vec<Value>>>,
}

impl Control {
    pub fn behavior(&self) -> Behavior {
        self.lock_behavior().clone()
    }

    fn lock_behavior(&self) -> MutexGuard<'_, Behavior> {
        self.behavior.lock().unwrap()
    }

    /// Whether the next poll fails. Counts it.
    pub fn fails_poll(&self) -> bool {
        let mut behavior = self.lock_behavior();
        let fails = behavior.failed_polls > 0;
        behavior.failed_polls = behavior.failed_polls.saturating_sub(1);
        fails
    }

    /// `GET /received` lists every POST request that reached `router`.
    pub fn record_requests(self, router: Router) -> Router {
        let recorded = router.layer(middleware::from_fn_with_state(self.clone(), record));
        let own = Router::new()
            .route("/received", get(received))
            .route("/behavior", post(set_behavior))
            .with_state(self);
        recorded.merge(own)
    }
}

async fn received(State(control): State<Control>) -> Json<Vec<Value>> {
    Json(control.received.lock().unwrap().clone())
}

async fn set_behavior(State(control): State<Control>, Json(behavior): Json<Behavior>) {
    *control.lock_behavior() = behavior;
}

async fn record(State(control): State<Control>, request: Request, next: Next) -> Response {
    if request.method() != Method::POST {
        return next.run(request).await;
    }
    let (parts, body) = request.into_parts();
    let Ok(body) = to_bytes(body, usize::MAX).await else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let headers: Map<String, Value> = parts
        .headers
        .iter()
        .map(|(name, value)| {
            let value = String::from_utf8_lossy(value.as_bytes());
            (name.to_string(), json!(value))
        })
        .collect();
    control.received.lock().unwrap().push(json!({
        "method": parts.method.as_str(),
        "path": parts.uri.path(),
        "headers": headers,
        "json": serde_json::from_slice::<Value>(&body).unwrap_or_default(),
    }));
    next.run(Request::from_parts(parts, Body::from(body))).await
}
