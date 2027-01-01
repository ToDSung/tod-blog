use axum::body::Body;
use axum::extract::Request;
use axum::http::StatusCode;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use futures_util::StreamExt;

/// The limit of an upload. axum has a lower one for the other bodies.
/// The message about a body that is too large names both.
pub const MAX_UPLOAD_BYTES: usize = 20 * 1024 * 1024;

/// Reads the body to its end, also when it is too large. Windows resets a connection that is
/// closed with unread bytes, and the client would then lose the answer.
pub async fn read_to_end(request: Request, next: Next) -> Response {
    let (head, body) = request.into_parts();
    let mut chunks = body.into_data_stream();
    let mut bytes = Vec::new();
    let mut is_too_large = false;
    while let Some(chunk) = chunks.next().await {
        let Ok(chunk) = chunk else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        is_too_large = is_too_large || bytes.len() + chunk.len() > MAX_UPLOAD_BYTES;
        if is_too_large {
            bytes = Vec::new();
        } else {
            bytes.extend_from_slice(&chunk);
        }
    }
    if is_too_large {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    }
    next.run(Request::from_parts(head, Body::from(bytes))).await
}
