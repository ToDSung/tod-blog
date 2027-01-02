use std::time::{Duration, Instant};

use reqwest::{Method, Response};
use serde_json::{Map, Value, json};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio::time;

use crate::http::Api;
use crate::support::Studio;

const PARTS: [&str; 13] = [
    "batches",
    "clearsOnExit",
    "engine",
    "loras",
    "menus",
    "modelSets",
    "progress",
    "queue",
    "resources",
    "revision",
    "samplers",
    "schedulers",
    "templates",
];

fn keys(message: &Map<String, Value>) -> Vec<&str> {
    message.keys().map(String::as_str).collect()
}

fn names(data: &Map<String, Value>) -> Vec<&str> {
    let batches = data["batches"].as_array().unwrap();
    let names = batches.iter().map(|batch| batch["name"].as_str().unwrap());
    names.collect()
}

fn revision_of(answer: &Response) -> u64 {
    let revision = &answer.headers()["studio-revision"];
    revision.to_str().unwrap().parse().unwrap()
}

#[tokio::test]
async fn first_message_has_everything_and_later_ones_only_what_changed() {
    let studio = Studio::new();
    let id = studio.direct_draft(|_| {});
    let api = Api::serve(&studio).await;
    let mut events = api.events().await;

    let first = events.next().await.unwrap();
    assert_eq!(keys(&first), PARTS);
    assert_eq!(first["progress"], Value::Null);
    assert_eq!(first["engine"], json!({ "state": "stopped" }));
    assert_eq!(first["resources"]["gpu"]["usagePercent"], Value::Null);

    let path = format!("/batches/{id}/name");
    let request = api.request(Method::PUT, &path);
    let response = request.json(&json!({ "name": "quiet lake" })).send().await;
    let revision = revision_of(&response.unwrap());

    let message = events.next().await.unwrap();
    assert_eq!(keys(&message), ["batches", "revision"]);
    assert!(message["revision"].as_u64().unwrap() >= revision);
    assert_eq!(names(&message), ["quiet lake"]);
}

#[tokio::test]
async fn engine_request_has_a_revision_that_comes_with_its_result() {
    let studio = Studio::new();
    studio.world.never_ready();
    let api = Api::serve(&studio).await;
    let mut events = api.events().await;
    events.next().await.unwrap();

    let start = api.request(Method::POST, "/engine/start");
    let start = start.json(&json!({ "engine": "basalt" }));
    let stop = api.request(Method::POST, "/engine/stop");
    // A stop can already have ended.
    for (request, state) in [(start, "starting"), (stop, "stop")] {
        let revision = revision_of(&request.send().await.unwrap());
        assert!(events.data["revision"].as_u64().unwrap() < revision);
        events
            .wait_until(|data| data["revision"].as_u64().unwrap() >= revision)
            .await;
        let engine = &events.data["engine"]["state"];
        assert!(engine.as_str().unwrap().starts_with(state), "{engine}");
    }
}

#[tokio::test]
async fn start_that_fails_twice_in_the_same_way_has_a_new_revision_each_time() {
    let studio = Studio::new();
    *studio.world.start_error.lock().unwrap() = Some(2);
    let api = Api::serve(&studio).await;
    let mut events = api.events().await;
    events.next().await.unwrap();

    let start = api.request(Method::POST, "/engine/start");
    let start = start.json(&json!({ "engine": "comfyUi" })).send();
    start.await.unwrap();
    events
        .wait_until(|data| data["engine"]["state"] == "failed")
        .await;
    let failed = events.data["engine"].clone();

    for _ in 0..2 {
        let retry = api.request(Method::POST, "/engine/retry").send().await;
        let revision = revision_of(&retry.unwrap());
        assert!(events.data["revision"].as_u64().unwrap() < revision);
        events
            .wait_until(|data| {
                data["revision"].as_u64().unwrap() >= revision && data["engine"] == failed
            })
            .await;
    }
}

#[tokio::test]
async fn revision_is_larger_after_a_restart() {
    let studio = Studio::new();
    studio.queue.create_batch().unwrap();
    let before = studio.queue.revision();
    time::sleep(Duration::from_millis(50)).await;

    let studio = studio.restart();

    assert!(studio.queue.revision() > before);
}

#[tokio::test]
async fn sampling_step_is_sent_without_the_batches() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|_| {});
    let api = Api::serve(&studio).await;
    let mut events = api.events().await;
    studio.submit_images(&id);

    let progress = json!({ "batchId": id, "samplingStep": 2, "stage": "first" });
    events.wait_until(|data| data["progress"] == progress).await;
    let status = json!({ "kind": "generating", "samplingStep": 0, "stage": "first" });
    assert_eq!(events.data["batches"][0]["status"], status);

    studio.clients.release(1);
    events
        .wait_until(|data| data["batches"][0]["status"]["kind"] == "done")
        .await;
    assert_eq!(events.data["progress"], Value::Null);
}

#[tokio::test]
async fn changes_that_come_close_together_are_combined() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let mut events = api.events().await;
    events.next().await.unwrap();

    for _ in 0..20 {
        studio.queue.create_batch().unwrap();
    }

    let mut messages = 0;
    while names(&events.data).len() < 20 {
        events.next().await.unwrap();
        messages += 1;
    }
    assert!(messages < 10, "{messages} messages");
}

#[tokio::test]
async fn every_client_and_every_new_connection_gets_the_same_data() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let mut first = api.events().await;
    let mut second = api.events().await;
    first.next().await.unwrap();
    second.next().await.unwrap();

    studio.queue.create_batch().unwrap();
    for events in [&mut first, &mut second] {
        events.wait_until(|data| names(data).len() == 1).await;
    }
    drop(first);
    studio.queue.create_batch().unwrap();
    second.wait_until(|data| names(data).len() == 2).await;

    let again = api.events().await.next().await.unwrap();
    assert_eq!(keys(&again), PARTS);
    assert_eq!(again["batches"], second.data["batches"]);
}

#[tokio::test]
async fn failed_readings_are_null() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let mut events = api.events().await;
    events.next().await.unwrap();

    {
        let mut values = api.resources.0.lock().unwrap();
        values.memory = Err("no value".to_string());
        values.vram = vec![None];
    }

    events
        .wait_until(|data| data["resources"]["ram"]["availableMib"].is_null())
        .await;
    let resources = &events.data["resources"];
    assert_eq!(resources["commit"]["availableMib"], Value::Null);
    assert_eq!(resources["vram"]["availableMib"], Value::Null);
    assert!(resources["ram"]["warnBelowMib"].is_u64());
}

/// Connects to the events and reads nothing.
async fn connect_silently(api: &Api) -> TcpStream {
    let host = api.origin.strip_prefix("http://").unwrap();
    let mut stream = TcpStream::connect(host).await.unwrap();
    let request = format!("GET /api/events HTTP/1.1\r\nHost: {host}\r\n\r\n");
    stream.write_all(request.as_bytes()).await.unwrap();
    stream
}

#[tokio::test]
async fn client_that_reads_nothing_holds_up_neither_the_others_nor_the_end() {
    let studio = Studio::new();
    // More than the buffers of a connection hold.
    let long_prompt = "a mountain lake ".repeat(100_000);
    let id = studio.direct_draft(|settings| settings.user_prompt = long_prompt);
    let mut api = Api::serve(&studio).await;
    let _silent = connect_silently(&api).await;
    let mut events = api.events().await;

    for round in 0..5 {
        let name = format!("lake {round}");
        studio.queue.rename_batch(&id, &name).unwrap();
        events.wait_until(|data| names(data) == [&name]).await;
    }

    let started_at = Instant::now();
    time::timeout(Duration::from_secs(10), api.stop())
        .await
        .expect("the server did not end");
    assert!(started_at.elapsed() < Duration::from_secs(6));
}

#[tokio::test]
async fn end_of_the_server_ends_the_streams() {
    let studio = Studio::new();
    let mut api = Api::serve(&studio).await;
    let mut events = api.events().await;
    events.next().await.unwrap();

    let started_at = Instant::now();
    api.stop().await;

    assert!(started_at.elapsed() < Duration::from_secs(2));
    while events.next().await.is_some() {}
}

#[tokio::test]
async fn first_message_says_whether_the_data_is_cleared_on_exit() {
    let studio = Studio::new();
    for clears in [false, true] {
        let api = Api::serve_with(&studio, |config| config.clear_on_exit = clears).await;
        let first = api.events().await.next().await.unwrap();
        assert_eq!(first["clearsOnExit"], json!(clears));
    }
}
