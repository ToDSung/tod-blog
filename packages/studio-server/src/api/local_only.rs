use axum::extract::{Request, State};
use axum::http::{Method, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

use super::answer::problem;

// Other websites in the browser can reach a local port, so listening on 127.0.0.1 is not enough.
pub async fn reject_foreign_requests(
    State(port): State<u16>,
    request: Request,
    next: Next,
) -> Response {
    let allowed_hosts = [format!("127.0.0.1:{port}"), format!("localhost:{port}")];
    let allowed_origins = [
        format!("http://127.0.0.1:{port}"),
        format!("http://localhost:{port}"),
    ];

    if !header_is_one_of(&request, header::HOST, &allowed_hosts) {
        return refuse("只能從本機的 Studio 網址使用。");
    }

    let is_read = request.method() == Method::GET || request.method() == Method::HEAD;
    if !is_read && !header_is_one_of(&request, header::ORIGIN, &allowed_origins) {
        return refuse("只接受 Studio 介面送出的修改。");
    }

    next.run(request).await
}

fn refuse(message: &str) -> Response {
    let nosniff = [(header::X_CONTENT_TYPE_OPTIONS, "nosniff")];
    (nosniff, problem(StatusCode::FORBIDDEN, message)).into_response()
}

fn header_is_one_of(request: &Request, name: header::HeaderName, allowed: &[String]) -> bool {
    match request.headers().get(name) {
        Some(value) => allowed.iter().any(|item| value == item),
        None => false,
    }
}
