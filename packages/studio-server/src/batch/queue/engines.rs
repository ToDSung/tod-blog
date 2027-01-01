use std::sync::atomic::Ordering;

use tokio::sync::watch;

use super::{BatchQueue, QueueError};
use crate::engine::{Engine, EngineState};

pub const ENGINE_STOPPED: &str = "引擎已停止";

/// The user starts and stops the engine only here, because a batch can be using it.
impl BatchQueue {
    pub fn engine_state(&self) -> EngineState {
        self.shared.engine.state()
    }

    pub fn subscribe_engine(&self) -> watch::Receiver<EngineState> {
        self.shared.engine.subscribe()
    }

    /// The last 200 lines of the engine that was started last.
    pub async fn engine_output(&self) -> Result<Vec<String>, QueueError> {
        self.shared.engine.output().await.map_err(|error| {
            tracing::error!("cannot read the engine output: {error}");
            QueueError::storage("無法讀取引擎輸出，原因寫在 server 的紀錄。")
        })
    }

    /// Starts the engine, or switches to it. Refused when a batch uses the other one.
    /// Returns when the engine is starting, running or refused.
    pub async fn start_engine(&self, engine: Engine) -> Result<(), QueueError> {
        self.change(|data| {
            if let Some(turn) = &data.turn
                && turn.engine != engine
            {
                let name = &data.batches.get(&turn.batch_id)?.name;
                return Err(QueueError::conflict(format!(
                    "「{name}」正在使用 {}，取消批次後才能切換引擎。",
                    turn.engine
                )));
            }
            self.begin_request();
            Ok(())
        })?;
        let manager = self.shared.engine.clone();
        self.finish_request(async move { manager.start(engine).await }, None)
            .await
    }

    /// Starts the failed engine again. The batches in the queue then continue.
    pub async fn retry_engine(&self) -> Result<(), QueueError> {
        self.begin_request();
        let manager = self.shared.engine.clone();
        self.finish_request(async move { manager.retry().await }, None)
            .await
    }

    /// Always works at once. Interrupts every batch in the queue, because the next one would
    /// start an engine again.
    pub async fn stop_engine(&self) -> Result<(), QueueError> {
        self.begin_request();
        let manager = self.shared.engine.clone();
        // The engine first, because a slow disk must not delay it.
        self.finish_request(async move { manager.stop().await }, Some(ENGINE_STOPPED))
            .await
    }

    fn begin_request(&self) {
        self.shared.engine_requests.fetch_add(1, Ordering::SeqCst);
    }

    /// In its own task, because a caller that goes away must not leave the count raised.
    async fn finish_request(
        &self,
        request: impl Future<Output = Result<(), String>> + Send + 'static,
        interruption: Option<&'static str>,
    ) -> Result<(), QueueError> {
        let queue = self.clone();
        let task = tokio::spawn(async move {
            let result = request.await;
            let count_down = move |queue: &BatchQueue| {
                queue.change(|data| {
                    if let Some(reason) = interruption {
                        data.interrupt_all(reason);
                    }
                    queue.shared.engine_requests.fetch_sub(1, Ordering::SeqCst);
                    Ok(())
                })
            };
            queue.on_blocking_thread(count_down).await?;
            result.map_err(QueueError::conflict)
        });
        task.await
            .expect("the request does not panic and is never aborted")
    }
}
