use std::net::Ipv4Addr;

use studio_server::api;
use studio_server::batch::queue::{BatchQueue, EngineClients};
use studio_server::config::Config;
use studio_server::engine::{
    Dependencies, EngineManager, HttpHealthCheck, JobProcessStarter, Ports, Resources,
};
use studio_server::monitor::{GpuSample, MemorySample};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;

/// The checks before a start refuse every engine.
struct NoResources;

impl Resources for NoResources {
    fn memory(&self) -> MemorySample {
        Err("no values".to_string())
    }

    fn gpu(&self) -> GpuSample {
        Err("no values".to_string())
    }
}

async fn start_server() -> u16 {
    let dependencies = Dependencies {
        starter: Box::new(JobProcessStarter),
        health_check: HttpHealthCheck::new().unwrap(),
        resources: Box::new(NoResources),
        memory_samples: mpsc::unbounded_channel().1,
    };
    // Kept until the process ends, because every test uses its server to the end.
    let data_dir = tempfile::tempdir().unwrap().keep();
    let mut config: Config = toml::from_str("").unwrap();
    config.data_dir = data_dir.clone();
    let manager = EngineManager::new(config.clone(), Ports::default(), dependencies);
    let samples = mpsc::unbounded_channel().1;
    let queue = BatchQueue::start(config, manager, EngineClients { data_dir }, samples).unwrap();

    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move { axum::serve(listener, api::router(port, queue)).await });
    port
}

/// Writes the request by hand, because an HTTP client always adds a `Host` header.
async fn send(port: u16, request_line: &str, headers: &[String]) -> String {
    let mut request = format!("{request_line} HTTP/1.1\r\nConnection: close\r\n");
    for header in headers {
        request.push_str(header);
        request.push_str("\r\n");
    }
    request.push_str("\r\n");

    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port))
        .await
        .unwrap();
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut response = String::new();
    stream.read_to_string(&mut response).await.unwrap();
    response
}

async fn status(port: u16, request_line: &str, headers: &[String]) -> u16 {
    let response = send(port, request_line, headers).await;
    response.split(' ').nth(1).unwrap().parse().unwrap()
}

#[tokio::test]
async fn ac_32_accepts_own_host() {
    let port = start_server().await;

    for host in ["127.0.0.1", "localhost"] {
        let response = send(port, "GET /api/health", &[format!("Host: {host}:{port}")]).await;
        assert!(response.starts_with("HTTP/1.1 200"), "{response}");
        assert!(response.ends_with(r#"{"status":"ok"}"#), "{response}");
    }
}

#[tokio::test]
async fn ac_32_rejects_foreign_host() {
    let port = start_server().await;

    for host in [
        format!("example.com:{port}"),
        format!("127.0.0.1.example.com:{port}"),
        "127.0.0.1".to_string(),
        format!("127.0.0.1:{}", port ^ 1),
    ] {
        let headers = [format!("Host: {host}")];
        assert_eq!(
            status(port, "GET /api/health", &headers).await,
            403,
            "{host}"
        );
    }
}

#[tokio::test]
async fn ac_32_rejects_missing_host() {
    let port = start_server().await;

    assert_eq!(status(port, "GET /api/health", &[]).await, 403);
}

#[tokio::test]
async fn ac_32_rejects_write_without_own_origin() {
    let port = start_server().await;
    let host = format!("Host: 127.0.0.1:{port}");

    for method in ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"] {
        let request_line = format!("{method} /api/health");
        assert_eq!(
            status(port, &request_line, std::slice::from_ref(&host)).await,
            403,
            "{method} without Origin"
        );
        for origin in [
            "http://example.com".to_string(),
            "null".to_string(),
            format!("https://127.0.0.1:{port}"),
            format!("http://127.0.0.1:{}", port ^ 1),
        ] {
            let headers = [host.clone(), format!("Origin: {origin}")];
            assert_eq!(
                status(port, &request_line, &headers).await,
                403,
                "{method} from {origin}"
            );
        }
    }
}

#[tokio::test]
async fn ac_32_covers_the_engine_routes() {
    let port = start_server().await;
    let host = format!("Host: 127.0.0.1:{port}");
    let origin = format!("Origin: http://127.0.0.1:{port}");
    let foreign_origin = "Origin: http://example.com".to_string();

    for path in ["start", "stop", "retry"] {
        let request_line = format!("POST /api/engine/{path}");
        for headers in [
            vec![host.clone()],
            vec![host.clone(), foreign_origin.clone()],
        ] {
            assert_eq!(status(port, &request_line, &headers).await, 403, "{path}");
        }
    }
    assert_eq!(
        status(port, "POST /api/engine/stop", &[host, origin]).await,
        200
    );
}

#[tokio::test]
async fn ac_32_accepts_write_with_own_origin() {
    let port = start_server().await;

    for origin in ["127.0.0.1", "localhost"] {
        let headers = [
            format!("Host: 127.0.0.1:{port}"),
            format!("Origin: http://{origin}:{port}"),
        ];
        // 405 comes from the router, so the request got past the check.
        assert_eq!(status(port, "POST /api/health", &headers).await, 405);
    }
}

#[tokio::test]
async fn ac_32_covers_unknown_routes() {
    let port = start_server().await;
    let own_host = format!("Host: 127.0.0.1:{port}");
    let foreign_host = "Host: example.com".to_string();

    assert_eq!(status(port, "GET /nowhere", &[foreign_host]).await, 403);
    assert_eq!(
        status(port, "POST /nowhere", std::slice::from_ref(&own_host)).await,
        403
    );
    assert_eq!(status(port, "GET /nowhere", &[own_host]).await, 404);
}
