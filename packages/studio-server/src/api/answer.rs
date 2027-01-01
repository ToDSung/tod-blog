use axum::Json;
use axum::body::to_bytes;
use axum::extract::{Request, State};
use axum::http::{HeaderName, HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};

use crate::batch::queue::{BatchQueue, ErrorKind, QueueError};

/// See "寫入後的資料" in API.md.
const REVISION: HeaderName = HeaderName::from_static("studio-revision");

/// The body of every error.
#[derive(Serialize, Deserialize)]
pub struct Problem {
    message: String,
}

#[derive(Serialize, Deserialize)]
pub struct Created {
    id: String,
}

impl IntoResponse for QueueError {
    fn into_response(self) -> Response {
        let status = match self.kind {
            ErrorKind::Invalid => StatusCode::BAD_REQUEST,
            ErrorKind::NotFound => StatusCode::NOT_FOUND,
            ErrorKind::Conflict => StatusCode::CONFLICT,
            ErrorKind::Storage => StatusCode::INTERNAL_SERVER_ERROR,
        };
        problem(status, self.message)
    }
}

pub fn problem(status: StatusCode, message: impl Into<String>) -> Response {
    let message = message.into();
    (status, Json(Problem { message })).into_response()
}

/// Runs the work on a blocking thread and answers without a body.
pub async fn done(
    queue: BatchQueue,
    work: impl FnOnce(&BatchQueue) -> Result<(), QueueError> + Send + 'static,
) -> Result<StatusCode, QueueError> {
    queue.on_blocking_thread(work).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Runs the work on a blocking thread and answers with the id that it returns.
pub async fn created(
    queue: BatchQueue,
    work: impl FnOnce(&BatchQueue) -> Result<String, QueueError> + Send + 'static,
) -> Result<Json<Created>, QueueError> {
    let id = queue.on_blocking_thread(work).await?;
    Ok(Json(Created { id }))
}

/// Gives the refusals of axum the same form as the other errors, and adds the common headers.
pub async fn complete(State(queue): State<BatchQueue>, request: Request, next: Next) -> Response {
    let is_read = request.method().is_safe();
    let mut response = next.run(request).await;

    let status = response.status();
    let is_error = status.is_client_error() || status.is_server_error();
    if is_error && !is_json(&response) {
        response = describe_refusal(response).await;
    }
    let headers = response.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if !is_read {
        headers.insert(REVISION, queue.revision().into());
    }
    response
}

fn is_json(response: &Response) -> bool {
    let content_type = response.headers().get(header::CONTENT_TYPE);
    content_type.is_some_and(|value| value == "application/json")
}

async fn describe_refusal(response: Response) -> Response {
    let status = response.status();
    let reason = to_bytes(response.into_body(), 10_000)
        .await
        .unwrap_or_default();
    let reason = String::from_utf8_lossy(&reason);
    tracing::warn!("refused a request with {status}: {reason}");
    match status {
        StatusCode::METHOD_NOT_ALLOWED => problem(status, "這個 API 不接受這種請求方法。"),
        StatusCode::PAYLOAD_TOO_LARGE => {
            problem(status, "內容太大。參考圖最多 20 MiB，其他內容最多 2 MiB。")
        }
        _ if status.is_server_error() => {
            problem(status, "server 發生錯誤，原因寫在 server 的紀錄。")
        }
        _ => problem(
            StatusCode::BAD_REQUEST,
            "請求的格式不正確，原因寫在 server 的紀錄。",
        ),
    }
}
