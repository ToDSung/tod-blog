use std::fs;

use reqwest::{Method, Response};
use tempfile::TempDir;

use crate::http::Api;
use crate::support::Studio;

/// A small export with the folder that Next writes next to `loras.html`.
fn export() -> TempDir {
    let folder = tempfile::tempdir().unwrap();
    let ui_dir = folder.path().join("out");
    fs::create_dir_all(ui_dir.join("_next/static")).unwrap();
    fs::create_dir_all(ui_dir.join("loras")).unwrap();
    for (name, text) in [
        ("out/index.html", "the batches"),
        ("out/loras.html", "the menus"),
        ("out/loras.txt", "page data"),
        ("out/_next/static/app.js", "code"),
        ("secret.txt", "secret"),
    ] {
        fs::write(folder.path().join(name), text).unwrap();
    }
    folder
}

async fn serve(studio: &Studio, export: &TempDir) -> Api {
    let ui_dir = export.path().join("out");
    Api::serve_with(studio, |config| config.ui_dir = Some(ui_dir)).await
}

fn header<'a>(response: &'a Response, name: &str) -> &'a str {
    response.headers()[name].to_str().unwrap()
}

#[tokio::test]
async fn pages_open_directly_with_query_parameters() {
    let (studio, export) = (Studio::new(), export());
    let api = serve(&studio, &export).await;

    for (path, text) in [
        ("/", "the batches"),
        ("/?batch=one&step=result", "the batches"),
        ("/loras", "the menus"),
        ("/loras?batch=one&menu=two", "the menus"),
    ] {
        let response = api.get_file(path).await;
        assert_eq!(response.status(), 200, "{path}");
        let content_type = header(&response, "content-type");
        assert!(content_type.starts_with("text/html"), "{content_type}");
        assert_eq!(header(&response, "cache-control"), "no-cache");
        assert_eq!(header(&response, "x-content-type-options"), "nosniff");
        let policy = header(&response, "content-security-policy");
        assert_eq!(policy, "frame-ancestors 'none'");
        assert_eq!(response.text().await.unwrap(), text);
    }
}

#[tokio::test]
async fn only_hashed_files_are_cached_forever() {
    let (studio, export) = (Studio::new(), export());
    let api = serve(&studio, &export).await;

    for (path, status, is_cached) in [
        ("/_next/static/app.js", 200, true),
        ("/_next/static/gone.js", 404, false),
        ("/loras.txt?_rsc=1", 200, false),
    ] {
        let response = api.get_file(path).await;
        assert_eq!(response.status(), status, "{path}");
        let cache_control = header(&response, "cache-control");
        assert_eq!(cache_control.contains("immutable"), is_cached, "{path}");
        assert_eq!(header(&response, "x-content-type-options"), "nosniff");
    }
}

#[tokio::test]
async fn paths_without_a_file_are_not_found() {
    let (studio, export) = (Studio::new(), export());
    let api = serve(&studio, &export).await;

    for path in [
        "/nowhere",
        "/loras/",
        "/_next/static",
        "/..%2Fsecret.txt",
        "/..%5Csecret.txt",
        "/C%3A%5CWindows%5Cwin.ini",
    ] {
        assert_eq!(api.get_file(path).await.status(), 404, "{path}");
    }
    let (status, answer) = api.get("/nowhere").await;
    assert_eq!(status, 404);
    assert_eq!(answer["message"], "找不到這個 API。");
}

#[tokio::test]
async fn without_ui_dir_there_is_only_the_api() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;

    assert_eq!(api.get_file("/").await.status(), 404);
    assert_eq!(api.get("/health").await.0, 200);
}

#[tokio::test]
async fn files_need_the_own_host_and_writes_the_own_origin() {
    let (studio, export) = (Studio::new(), export());
    let api = serve(&studio, &export).await;

    for path in ["/", "/loras", "/_next/static/app.js", "/nowhere"] {
        let url = format!("{}{path}", api.origin);
        let client = reqwest::Client::new();
        let foreign_host = client.get(&url).header("Host", "example.com").send().await;
        assert_eq!(foreign_host.unwrap().status(), 403, "{path}");
        let foreign_origin = client
            .request(Method::POST, &url)
            .header("Origin", "http://example.com")
            .send()
            .await;
        assert_eq!(foreign_origin.unwrap().status(), 403, "{path}");
    }
}
