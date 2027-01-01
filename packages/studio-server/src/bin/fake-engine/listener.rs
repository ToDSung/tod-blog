use std::io;
use std::net::SocketAddr;
use std::time::Duration;

use axum::serve::Listener;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;

use crate::comfyui::ComfyUi;

/// Hands the WebSocket connections to ComfyUI and all others to axum, because the WebSocket support
/// of axum needs a second version of tungstenite.
pub struct WebSocketSplitter {
    address: io::Result<SocketAddr>,
    connections: mpsc::UnboundedReceiver<(TcpStream, SocketAddr)>,
}

impl WebSocketSplitter {
    pub fn new(listener: TcpListener, comfyui: ComfyUi) -> Self {
        let address = listener.local_addr();
        let (sender, connections) = mpsc::unbounded_channel();
        tokio::spawn(async move {
            loop {
                let Ok((stream, peer)) = listener.accept().await else {
                    tokio::time::sleep(Duration::from_millis(10)).await;
                    continue;
                };
                // In its own task, because a connection can stay silent for a long time.
                tokio::spawn(split(stream, peer, sender.clone(), comfyui.clone()));
            }
        });
        Self {
            address,
            connections,
        }
    }
}

async fn split(
    stream: TcpStream,
    peer: SocketAddr,
    sender: mpsc::UnboundedSender<(TcpStream, SocketAddr)>,
    comfyui: ComfyUi,
) {
    let mut start = [0; 256];
    let length = stream.peek(&mut start).await.unwrap_or(0);
    let start = String::from_utf8_lossy(&start[..length]);
    let client_id = start
        .strip_prefix("GET /ws?clientId=")
        .and_then(|rest| rest.split(' ').next());
    match client_id {
        Some(client_id) => comfyui.serve_socket(client_id.to_string(), stream).await,
        None => {
            let _ = sender.send((stream, peer));
        }
    }
}

impl Listener for WebSocketSplitter {
    type Io = TcpStream;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (TcpStream, SocketAddr) {
        match self.connections.recv().await {
            Some(connection) => connection,
            None => std::future::pending().await,
        }
    }

    fn local_addr(&self) -> io::Result<SocketAddr> {
        match &self.address {
            Ok(address) => Ok(*address),
            Err(error) => Err(io::Error::new(error.kind(), error.to_string())),
        }
    }
}
