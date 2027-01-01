use reqwest::Method;

use crate::http::{Api, read};
use crate::support::Studio;

/// The endpoints in the headings of `API.md`.
fn documented_endpoints() -> Vec<(Method, String)> {
    let headings = include_str!("../../API.md")
        .lines()
        .filter_map(|line| line.strip_prefix("### `")?.strip_suffix('`'));
    headings
        .map(|endpoint| {
            let (method, path) = endpoint.split_once(" /api").unwrap();
            (method.parse().unwrap(), path.to_string())
        })
        .collect()
}

#[tokio::test]
async fn every_documented_endpoint_exists() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let endpoints = documented_endpoints();
    assert_eq!(endpoints.len(), 33);

    for (method, path) in endpoints {
        let response = api.request(method.clone(), &path).send().await.unwrap();
        assert_ne!(response.status(), 405, "{method} {path}");
        if response.status() == 404 {
            let (_, answer) = read(response).await;
            assert_ne!(answer["message"], "找不到這個 API。", "{method} {path}");
        }
    }
}
