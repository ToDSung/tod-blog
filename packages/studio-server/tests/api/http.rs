use std::net::Ipv4Addr;
use std::time::Duration;

use reqwest::{Client, Method, RequestBuilder, Response};
use serde_json::{Map, Value};
use studio_server::api::{self, Events};
use studio_server::config::Config;
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use tokio::time;

use crate::engine_support::FakeResources;
use crate::support::Studio;

/// The server of a `Studio` over real HTTP.
pub struct Api {
    pub origin: String,
    pub resources: FakeResources,
    client: Client,
    stop: Option<oneshot::Sender<()>>,
    server: JoinHandle<()>,
}

impl Api {
    pub async fn serve(studio: &Studio) -> Self {
        Self::serve_with(studio, |_| {}).await
    }

    pub async fn serve_with(studio: &Studio, change: impl FnOnce(&mut Config)) -> Self {
        let (mut config, _folder) = Studio::config();
        change(&mut config);
        let resources = FakeResources::plenty();
        let events = Events::start(&config, studio.queue.clone(), resources.clone()).await;
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let router = api::router(
            port,
            config.ui_dir.as_deref(),
            studio.queue.clone(),
            events.clone(),
        );
        let (stop, stopped) = oneshot::channel();
        let server = tokio::spawn(async move {
            let stop = async move {
                // Without a call of `stop`, the server runs until the test ends.
                if stopped.await.is_err() {
                    std::future::pending::<()>().await;
                }
                events.close();
            };
            api::serve(listener, router, stop).await.unwrap();
        });
        Self {
            origin: format!("http://127.0.0.1:{port}"),
            resources,
            client: Client::new(),
            stop: Some(stop),
            server,
        }
    }

    pub fn request(&self, method: Method, path: &str) -> RequestBuilder {
        self.client
            .request(method, format!("{}/api{path}", self.origin))
            .header("Origin", &self.origin)
    }

    /// The status and the JSON of the answer, which is `null` without a body.
    pub async fn send(&self, method: Method, path: &str, body: Option<Value>) -> (u16, Value) {
        let mut request = self.request(method, path);
        if let Some(body) = body {
            request = request.json(&body);
        }
        read(request.send().await.unwrap()).await
    }

    pub async fn get(&self, path: &str) -> (u16, Value) {
        self.send(Method::GET, path, None).await
    }

    pub async fn post(&self, path: &str) -> (u16, Value) {
        self.send(Method::POST, path, None).await
    }

    pub async fn post_json(&self, path: &str, body: Value) -> (u16, Value) {
        self.send(Method::POST, path, Some(body)).await
    }

    pub async fn put(&self, path: &str, body: Value) -> (u16, Value) {
        self.send(Method::PUT, path, Some(body)).await
    }

    /// A file of the UI.
    pub async fn get_file(&self, path: &str) -> Response {
        let request = self.client.get(format!("{}{path}", self.origin));
        request.send().await.unwrap()
    }

    pub async fn events(&self) -> EventStream {
        let response = self.request(Method::GET, "/events").send().await.unwrap();
        assert_eq!(response.status(), 200);
        EventStream {
            response,
            unread: String::new(),
            data: Map::new(),
        }
    }

    /// As Ctrl+C does. Returns once the server has ended.
    pub async fn stop(&mut self) {
        self.stop.take().unwrap().send(()).unwrap();
        (&mut self.server).await.unwrap();
    }
}

pub async fn read(response: Response) -> (u16, Value) {
    let status = response.status().as_u16();
    let body = response.text().await.unwrap();
    let json = if body.is_empty() {
        Value::Null
    } else {
        serde_json::from_str(&body).unwrap_or_else(|_| panic!("no JSON: {body}"))
    };
    (status, json)
}

pub fn message((_, answer): &(u16, Value)) -> &str {
    answer["message"].as_str().unwrap()
}

/// Reads the events as the UI will do it.
pub struct EventStream {
    response: Response,
    unread: String,
    /// Everything so far, with the newest value of each part.
    pub data: Map<String, Value>,
}

impl EventStream {
    /// The next message, without the keep-alive comments. `None` at the end of the stream.
    pub async fn next(&mut self) -> Option<Map<String, Value>> {
        loop {
            while let Some((event, rest)) = self.unread.split_once("\n\n") {
                let data = event.lines().find_map(|line| line.strip_prefix("data: "));
                let message = data.map(|json| serde_json::from_str(json).unwrap());
                self.unread = rest.to_string();
                if let Some(message) = message {
                    let message: Map<String, Value> = message;
                    self.data.extend(message.clone());
                    return Some(message);
                }
            }
            let chunk = time::timeout(Duration::from_secs(20), self.response.chunk())
                .await
                .expect("nothing came for 20 seconds");
            let chunk = chunk.ok()??;
            self.unread.push_str(std::str::from_utf8(&chunk).unwrap());
        }
    }

    pub async fn wait_until(&mut self, is_expected: impl Fn(&Map<String, Value>) -> bool) {
        let wait = async {
            while self.data.is_empty() || !is_expected(&self.data) {
                self.next().await.expect("the stream ended");
            }
        };
        let is_in_time = time::timeout(Duration::from_secs(20), wait).await.is_ok();
        assert!(is_in_time, "{:#?}", self.data);
    }
}
