//! The pages that `packages/studio` exports.

use std::path::Path;

use axum::Router;
use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::Response;
use tower_http::services::{ServeDir, ServeFile};

/// Every build gives changed files in this folder another name.
const HASHED_FILES: &str = "/_next/static/";
const KEEP_FOREVER: &str = "public, max-age=31536000, immutable";

pub fn routes(ui_dir: &Path) -> Router {
    // Without the redirect to a folder, which would hide that there is no page.
    let files = ServeDir::new(ui_dir).append_index_html_on_directories(false);
    Router::new()
        .route_service("/", ServeFile::new(ui_dir.join("index.html")))
        .route_service("/loras", ServeFile::new(ui_dir.join("loras.html")))
        .fallback_service(files)
        .layer(middleware::from_fn(add_headers))
}

async fn add_headers(request: Request, next: Next) -> Response {
    let is_hashed = request.uri().path().starts_with(HASHED_FILES);
    let mut response = next.run(request).await;
    let is_found = response.status().is_success() || response.status() == StatusCode::NOT_MODIFIED;
    let cache_control = if is_hashed && is_found {
        KEEP_FOREVER
    } else {
        "no-cache"
    };
    let headers = response.headers_mut();
    for (name, value) in [
        (header::CACHE_CONTROL, cache_control),
        (header::CONTENT_SECURITY_POLICY, "frame-ancestors 'none'"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
    response
}
