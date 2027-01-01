use axum::extract::{Request, State};
use axum::http::{Method, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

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
        return (StatusCode::FORBIDDEN, "Host is not allowed").into_response();
    }

    let is_read = request.method() == Method::GET || request.method() == Method::HEAD;
    if !is_read && !header_is_one_of(&request, header::ORIGIN, &allowed_origins) {
        return (StatusCode::FORBIDDEN, "Origin is missing or not allowed").into_response();
    }

    next.run(request).await
}

fn header_is_one_of(request: &Request, name: header::HeaderName, allowed: &[String]) -> bool {
    match request.headers().get(name) {
        Some(value) => allowed.iter().any(|item| value == item),
        None => false,
    }
}
