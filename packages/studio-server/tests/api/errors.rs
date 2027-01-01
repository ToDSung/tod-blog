use reqwest::{Method, RequestBuilder};
use serde_json::{Value, json};

use crate::http::{Api, message, read};
use crate::support::Studio;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

/// Checks the status, and that the text is for the user.
async fn assert_refused(request: RequestBuilder, status: u16) {
    let response = request.send().await.unwrap();
    assert_eq!(response.headers()["x-content-type-options"], "nosniff");
    let answer = read(response).await;
    assert_eq!(answer.0, status, "{answer:?}");
    let keys: Vec<&String> = answer.1.as_object().unwrap().keys().collect();
    assert_eq!(keys, ["message"]);
    let text = message(&answer);
    assert!(text.ends_with('。'), "{text}");
    assert!(!text.contains(":\\"), "{text}");
}

#[tokio::test]
async fn every_refusal_has_the_same_form() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let id = studio.direct_draft(|_| {});
    let name = format!("/batches/{id}/name");
    let put = |path: &str| api.request(Method::PUT, path);
    let with_type = |request: RequestBuilder| request.header("Content-Type", "application/json");

    for (request, status) in [
        (api.request(Method::GET, "/nowhere"), 404),
        (api.request(Method::GET, ""), 404),
        (api.request(Method::PATCH, "/health"), 405),
        (with_type(put(&name)).body("{ \"name\": "), 400),
        (put(&name).body("{ \"name\": \"lake\" }"), 400),
        (put(&name).json(&json!({ "title": "lake" })), 400),
        (put(&name).json(&json!({ "name": " " })), 400),
        (
            put("/batches/missing/name").json(&json!({ "name": "lake" })),
            404,
        ),
        (api.request(Method::DELETE, "/menus/missing"), 404),
        (api.request(Method::POST, "/images/missing/redraw"), 404),
        (api.request(Method::POST, "/references").body(PNG), 400),
        (with_type(put(&name)).body(vec![b' '; 3 * 1024 * 1024]), 413),
    ] {
        assert_refused(request, status).await;
    }
}

#[tokio::test]
async fn references_are_recognized_by_their_content_up_to_the_limit() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let upload = |bytes: Vec<u8>| {
        api.request(
            Method::POST,
            "/references?fileName=..%5C%E6%B9%96%E6%B3%8A.png",
        )
        .body(bytes)
    };

    let mut largest = PNG.to_vec();
    largest.resize(20 * 1024 * 1024, 0);
    let (status, reference) = read(upload(largest.clone()).send().await.unwrap()).await;
    assert_eq!(status, 200);
    assert_eq!(reference["fileName"], "..\\湖泊.png");
    let id = reference["id"].as_str().unwrap();
    let stored = studio.data_dir().join(format!("references/{id}.png"));
    assert_eq!(std::fs::read(stored).unwrap(), largest);

    assert_refused(upload(b"<svg></svg>".to_vec()), 400).await;
    largest.push(0);
    assert_refused(upload(largest), 413).await;
    let files = std::fs::read_dir(studio.data_dir().join("references")).unwrap();
    assert_eq!(files.count(), 1);
}

#[tokio::test]
async fn ids_are_never_used_as_a_path() {
    let studio = Studio::new();
    std::fs::create_dir(studio.folder.path().join("texts")).unwrap();
    std::fs::write(studio.folder.path().join("secret.txt"), "secret").unwrap();
    std::fs::write(studio.data_dir().join("secret.png"), "secret").unwrap();
    let texts = studio.folder.path().join("texts");
    let studio = studio.restart_with(|config| config.prompt_file_dirs = vec![texts]);
    let api = Api::serve(&studio).await;

    for path in [
        "/prompt-files/0%2F..%2Fsecret.txt",
        "/prompt-files/0%2F..%5Csecret.txt",
        "/prompt-files/C%3A%5CWindows%5Cwin.ini",
        "/images/..%2F..%2Fsecret.txt",
        "/images/..%5Cbatches",
        "/references/..%2Fsecret",
        "/references/..%5Csecret",
        "/references/0A1B2C3D4E5F60718293A4B5C6D7E8F9",
        "/references/0a1b2c3d4e5f60718293a4b5c6d7e8f9",
    ] {
        assert_refused(api.request(Method::GET, path), 404).await;
    }
    let (_, files): (u16, Value) = api.get("/prompt-files").await;
    assert_eq!(files, json!([]));
}
