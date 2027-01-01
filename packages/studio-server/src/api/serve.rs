use std::future::{self, IntoFuture};
use std::io;
use std::time::Duration;

use axum::Router;
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio::time;

/// For the answers that are still being sent.
const CLOSE_TIMEOUT: Duration = Duration::from_secs(3);

/// Serves until `stop` returns. A client that reads nothing delays the end only for a short time.
pub async fn serve(
    listener: TcpListener,
    router: Router,
    stop: impl Future<Output = ()> + Send + 'static,
) -> io::Result<()> {
    let (sender, stopped) = oneshot::channel();
    let server = axum::serve(listener, router).with_graceful_shutdown(async move {
        stop.await;
        let _ = sender.send(());
    });
    let timeout = async {
        if stopped.await.is_err() {
            future::pending::<()>().await;
        }
        time::sleep(CLOSE_TIMEOUT).await;
    };
    tokio::select! {
        result = server.into_future() => result,
        () = timeout => {
            tracing::warn!("closed the connections that were still open");
            Ok(())
        }
    }
}
