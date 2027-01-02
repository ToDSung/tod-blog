use std::time::Duration;

use tokio::time;

use super::data::Turn;
use super::engines::ENGINE_STOPPED;
use super::plan::NextWork;
use super::results::{Job, PromptJob};
use super::{BatchQueue, Clients, QueueError};
use crate::clients::{DrawEnd, ImageJob, JobError, PromptRequest};
use crate::engine::{Connection, EngineEnd, EngineState};
use crate::store::ImageFile;

/// The engine manager notices an engine that ended by itself a moment after its requests fail.
const ENGINE_END_DELAY: Duration = Duration::from_secs(2);

/// Why a batch cannot go on, as a text for the user. Nothing is tried again before the user
/// decides.
struct Interruption(String);

impl From<EngineEnd> for Interruption {
    fn from(end: EngineEnd) -> Self {
        match end {
            // `stop_engine` interrupts the rest of the queue.
            EngineEnd::Stopped => Interruption(ENGINE_STOPPED.to_string()),
            EngineEnd::Failed(reason) => Interruption(reason),
        }
    }
}

impl From<QueueError> for Interruption {
    fn from(error: QueueError) -> Self {
        Interruption(error.message)
    }
}

/// The only task that uses an engine for a batch. Ends when the engine manager ends.
pub async fn work(queue: BatchQueue, clients: impl Clients) {
    while let Some(turn) = queue.next_turn().await {
        if let Err(interruption) = run_turn(&queue, &clients, &turn).await {
            let interrupt = move |queue: &BatchQueue| queue.interrupt(&turn, interruption);
            queue.on_blocking_thread(interrupt).await;
        }
    }
}

/// Works on one batch until it is finished, or until it loses its turn by a cancellation.
async fn run_turn(
    queue: &BatchQueue,
    clients: &impl Clients,
    turn: &Turn,
) -> Result<(), Interruption> {
    let Some(mut next) = next_work(queue, turn).await? else {
        return Ok(());
    };
    let connection = tokio::select! {
        biased;
        () = queue.turn_ended(turn) => None,
        connection = connect(queue, turn) => connection.map_err(Interruption)?,
    };
    let Some(connection) = connection else {
        return Ok(());
    };
    loop {
        wait_for_memory(queue, turn, &connection).await?;
        let job = {
            let turn = turn.clone();
            let prepare = move |queue: &BatchQueue| queue.prepare_job(&turn, next);
            queue.on_blocking_thread(prepare).await?
        };
        match job {
            None => return Ok(()),
            Some(Job::Prompt(job)) => write_prompt(queue, clients, turn, &connection, job).await?,
            Some(Job::Image(file, job)) => {
                draw_image(queue, clients, turn, &connection, *file, &job).await?;
            }
        }
        match next_work(queue, turn).await? {
            Some(work) => next = work,
            None => return Ok(()),
        }
    }
}

async fn next_work(queue: &BatchQueue, turn: &Turn) -> Result<Option<NextWork>, QueueError> {
    let turn = turn.clone();
    let next = move |queue: &BatchQueue| queue.next_work(&turn);
    queue.on_blocking_thread(next).await
}

/// Only once for each turn, because a second call would start an engine that the user stopped.
/// `None` when the batch has lost its turn.
async fn connect(queue: &BatchQueue, turn: &Turn) -> Result<Option<Connection>, String> {
    let engine = &queue.shared.engine;
    // Before `has_turn`: an earlier stop takes the turn away, and a later one changes the count.
    let stop_count = engine.stop_count();
    let mut changes = queue.subscribe();
    while queue.has_engine_request() {
        // Cannot fail, because `queue` keeps the sender.
        let _ = changes.changed().await;
    }
    if !queue.has_turn(turn) {
        return Ok(None);
    }
    tracing::info!("batch {} needs {}", turn.batch_id, turn.engine);
    engine.connect(turn.engine, stop_count).await.map(Some)
}

/// Returns when the next job may start. Shows the batch as paused in the meantime.
async fn wait_for_memory(
    queue: &BatchQueue,
    turn: &Turn,
    connection: &Connection,
) -> Result<(), Interruption> {
    let mut is_low = queue.shared.is_memory_low.clone();
    let mut changes = queue.subscribe();
    loop {
        changes.borrow_and_update();
        if !*is_low.borrow_and_update() || queue.ignores_warnings(turn) {
            return Ok(());
        }
        let paused_turn = turn.clone();
        queue
            .on_blocking_thread(move |queue| queue.show_as_paused(&paused_turn))
            .await;
        tokio::select! {
            biased;
            end = connection.ended() => return Err(end.into()),
            () = queue.turn_ended(turn) => return Ok(()),
            Ok(()) = is_low.changed() => {}
            Ok(()) = changes.changed() => {}
        }
    }
}

async fn write_prompt(
    queue: &BatchQueue,
    clients: &impl Clients,
    turn: &Turn,
    connection: &Connection,
    job: PromptJob,
) -> Result<(), Interruption> {
    let request = PromptRequest {
        system_prompt: &job.system_prompt,
        user_prompt: &job.user_prompt,
        reference: job.reference.as_ref(),
    };
    let answer = tokio::select! {
        biased;
        () = queue.turn_ended(turn) => return Ok(()),
        answer = clients.write_prompt(connection, request) => answer,
        end = connection.ended() => return Err(end.into()),
    };
    match answer {
        Ok(text) => {
            let turn = turn.clone();
            let save =
                move |queue: &BatchQueue| queue.save_prompt(&turn, text, job.origin, job.replaces);
            Ok(queue.on_blocking_thread(save).await?)
        }
        Err(error) => Err(interruption_after(error, connection).await),
    }
}

async fn draw_image(
    queue: &BatchQueue,
    clients: &impl Clients,
    turn: &Turn,
    connection: &Connection,
    file: ImageFile,
    job: &ImageJob,
) -> Result<(), Interruption> {
    let report = |progress| queue.set_progress(turn, progress);
    let end = tokio::select! {
        biased;
        // Also after a cancellation, because ComfyUI must end the job before the next one.
        end = clients.draw(connection, job, queue.turn_ended(turn), report) => end,
        end = connection.ended() => return Err(end.into()),
    };
    match end {
        Ok(DrawEnd::Finished(picture)) => {
            let turn = turn.clone();
            let save = move |queue: &BatchQueue| queue.save_image(&turn, file, picture);
            Ok(queue.on_blocking_thread(save).await?)
        }
        Ok(DrawEnd::Cancelled) => Ok(()),
        Err(JobError::JobStuck) => {
            // The next batch would wait behind this job. It then starts a new ComfyUI.
            if let Err(reason) = queue.shared.engine.stop().await {
                tracing::error!("cannot stop ComfyUI with a stuck job: {reason}");
            }
            let reason = "ComfyUI 沒有結束這張圖，所以已停止引擎。";
            Err(Interruption(reason.to_string()))
        }
        Err(error) => Err(interruption_after(error, connection).await),
    }
}

/// Prefers the reason of the engine manager, which knows why the engine is gone.
async fn interruption_after(error: JobError, connection: &Connection) -> Interruption {
    if let JobError::Unreachable(_) = error
        && let Ok(end) = time::timeout(ENGINE_END_DELAY, connection.ended()).await
    {
        return end.into();
    }
    Interruption(error.to_string())
}

impl BatchQueue {
    /// Waits for a batch in the queue. After a failure of the engine, the queue waits until the
    /// user starts it again or stops it. `None` when the engine manager has ended.
    async fn next_turn(&self) -> Option<Turn> {
        let mut changes = self.subscribe();
        let mut state = self.shared.engine.subscribe();
        loop {
            changes.borrow_and_update();
            // A failing engine is `Stopping` first, so the queue waits for the end of that too.
            let is_usable = !matches!(
                *state.borrow_and_update(),
                EngineState::Failed { .. } | EngineState::Stopping { .. }
            );
            if is_usable && !self.has_engine_request() {
                let turn = self.lock().start_turn();
                if turn.is_some() {
                    self.shared.changes.send_modify(|count| *count += 1);
                    return turn;
                }
            }
            tokio::select! {
                Ok(()) = changes.changed() => {}
                result = state.changed() => result.ok()?,
            }
        }
    }

    /// Returns when the batch is cancelled, interrupted or finished.
    async fn turn_ended(&self, turn: &Turn) {
        let mut changes = self.subscribe();
        while self.has_turn(turn) {
            let _ = changes.changed().await;
        }
    }

    fn ignores_warnings(&self, turn: &Turn) -> bool {
        self.lock().ignored_warnings.contains(&turn.batch_id)
    }

    fn interrupt(&self, turn: &Turn, interruption: Interruption) {
        // `change` cannot fail here.
        let _ = self.change(|data| {
            if data.has_turn(turn) {
                data.interrupt(&turn.batch_id, &interruption.0);
            }
            Ok(())
        });
    }
}
