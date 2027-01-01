use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use axum::extract::{DefaultBodyLimit, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use serde_json::{Value, json};

use crate::control::Control;

const PROMPTS: [&str; 4] = [
    "A mountain lake at sunrise, mist over the water, pine trees on both shores, soft golden light",
    "A lighthouse on a rocky coast under dark clouds, large waves, cold blue tones, wide angle",
    "A terraced rice field after rain, reflections of the evening sky, a wooden hut in the distance",
    "A snowy forest path at night, a stone lantern, warm light on fresh snow, falling flakes",
];

#[derive(Clone)]
struct Chat {
    control: Control,
    answers: Arc<AtomicUsize>,
}

pub fn routes(control: Control) -> Router {
    let answers = Arc::default();
    Router::new()
        .route("/v1/chat/completions", post(chat))
        // A reference image is larger than the default limit.
        .layer(DefaultBodyLimit::disable())
        .with_state(Chat { control, answers })
}

async fn chat(State(chat): State<Chat>, Json(request): Json<Value>) -> Response {
    let behavior = chat.control.behavior();
    if let Some(status) = behavior.chat_status {
        let status = StatusCode::from_u16(status).unwrap();
        let error = json!({ "error": { "message": "refused by the test" } });
        return (status, Json(error)).into_response();
    }
    tokio::time::sleep(Duration::from_millis(behavior.chat_delay_ms)).await;
    let index = chat.answers.fetch_add(1, Ordering::Relaxed);
    let content = match behavior.chat_content {
        Some(content) => content,
        None => PROMPTS[index % PROMPTS.len()].to_string(),
    };
    // basalt sends null for an answer without text.
    let content = Some(content).filter(|content| !content.is_empty());
    let finish_reason = if behavior.chat_is_cut_off {
        "length"
    } else {
        "stop"
    };
    Json(json!({
        "id": format!("chatcmpl-{index}"),
        "object": "chat.completion",
        "model": request["model"],
        "choices": [{
            "index": 0,
            "message": { "role": "assistant", "content": content },
            "finish_reason": finish_reason,
        }],
    }))
    .into_response()
}
