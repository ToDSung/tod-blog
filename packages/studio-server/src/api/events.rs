//! The stream that keeps the data of the UI up to date.

use std::collections::BTreeMap;
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::response::IntoResponse;
use axum::response::sse::{Event, KeepAlive, Sse};
use futures_util::stream;
use serde::{Deserialize, Serialize};
use tokio::sync::watch;
use tokio::task::AbortHandle;
use tokio::time::{self, MissedTickBehavior};

use super::views::{ModelSetView, ResourcesView};
use crate::batch::queue::BatchQueue;
use crate::batch::{BatchStatus, BatchView, Stage};
use crate::config::{Config, Thresholds};
use crate::engine::Resources;

/// Changes that are closer together become one message.
const MIN_INTERVAL: Duration = Duration::from_millis(100);
const RESOURCES_INTERVAL: Duration = Duration::from_secs(1);
const KEEP_ALIVE_INTERVAL: Duration = Duration::from_secs(5);
/// How long the browser waits before it connects again.
const RETRY_DELAY: Duration = Duration::from_secs(1);

/// What the UI shows at one moment.
#[derive(Clone)]
struct Published {
    /// See `BatchQueue::revision`.
    revision: u64,
    /// The JSON of each top-level part of `StudioData`, by its name.
    parts: BTreeMap<&'static str, Arc<str>>,
}

/// The sampling step of the batch that is drawn now.
#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchProgress {
    batch_id: String,
    sampling_step: u32,
    stage: Stage,
}

/// One task reads the data for all clients, and each client takes the newest when it is ready.
/// So a slow client skips data instead of holding anything up.
#[derive(Clone)]
pub struct Events {
    published: watch::Receiver<Published>,
    publisher: AbortHandle,
}

impl Events {
    /// Returns when the first data is there.
    pub async fn start(
        config: &Config,
        queue: BatchQueue,
        resources: impl Resources + 'static,
    ) -> Self {
        let model_sets: Vec<_> = config.model_sets.iter().map(ModelSetView::new).collect();
        let (revision, mut parts) = read_queue(&queue).await;
        parts.extend([
            ("clearsOnExit", to_json(&config.clear_on_exit)),
            ("modelSets", to_json(&model_sets)),
            ("samplers", to_json(&config.samplers)),
            ("schedulers", to_json(&config.schedulers)),
            ("engine", to_json(&queue.engine_state())),
            ("resources", read_resources(&resources, &config.thresholds)),
        ]);
        let first = Published {
            revision,
            parts: parts.into_iter().collect(),
        };
        let (sender, published) = watch::channel(first);
        let thresholds = config.thresholds.clone();
        let publisher = tokio::spawn(publish(sender, queue, resources, thresholds));
        Self {
            published,
            publisher: publisher.abort_handle(),
        }
    }

    /// Ends every open stream, because the server waits for its connections before it ends.
    pub fn close(&self) {
        self.publisher.abort();
    }
}

async fn publish(
    sender: watch::Sender<Published>,
    queue: BatchQueue,
    resources: impl Resources,
    thresholds: Thresholds,
) {
    let mut published = sender.borrow().clone();
    let mut changes = queue.subscribe();
    let mut engine_changes = queue.subscribe_engine();
    let mut ticks = time::interval(RESOURCES_INTERVAL);
    ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            Ok(()) = changes.changed() => {}
            Ok(()) = engine_changes.changed() => {}
            _ = ticks.tick() => {}
        }
        if queue.revision() != published.revision {
            let (revision, parts) = read_queue(&queue).await;
            published.revision = revision;
            published.parts.extend(parts);
        }
        // After the revision, so that the data is never older than the revision says.
        let engine = to_json(&queue.engine_state());
        let resources = read_resources(&resources, &thresholds);
        published
            .parts
            .extend([("engine", engine), ("resources", resources)]);
        let _previous = sender.send_replace(published.clone());
        time::sleep(MIN_INTERVAL).await;
    }
}

/// On a blocking thread, because the lock of the queue is held during a write to the disk.
async fn read_queue(queue: &BatchQueue) -> (u64, Vec<(&'static str, Arc<str>)>) {
    let read = |queue: &BatchQueue| {
        let revision = queue.revision();
        let mut snapshot = queue.snapshot();
        let progress = take_progress(&mut snapshot.batches);
        let parts = vec![
            ("batches", to_json(&snapshot.batches)),
            ("loras", to_json(&snapshot.loras)),
            ("menus", to_json(&snapshot.menus)),
            ("progress", to_json(&progress)),
            ("queue", to_json(&snapshot.queue)),
            ("templates", to_json(&snapshot.templates)),
        ];
        (revision, parts)
    };
    queue.on_blocking_thread(read).await
}

/// Moves the step out of the batches. They can be long, and would be sent again for every step.
fn take_progress(batches: &mut [BatchView]) -> Option<BatchProgress> {
    for batch in batches {
        if let BatchStatus::Generating {
            sampling_step,
            stage,
        } = &mut batch.status
        {
            let progress = BatchProgress {
                batch_id: batch.id.clone(),
                sampling_step: *sampling_step,
                stage: *stage,
            };
            *sampling_step = 0;
            *stage = Stage::First;
            return Some(progress);
        }
    }
    None
}

fn read_resources(resources: &impl Resources, thresholds: &Thresholds) -> Arc<str> {
    let view = ResourcesView::new(resources.memory(), resources.gpu(), thresholds);
    to_json(&view)
}

fn to_json(value: &impl Serialize) -> Arc<str> {
    let json = serde_json::to_string(value).expect("these types always have a JSON form");
    json.into()
}

impl Published {
    /// Everything when nothing was sent before, and otherwise the parts that are different.
    fn message_after(&self, sent: Option<&Published>) -> Option<String> {
        let mut fields = vec![format!("\"revision\":{}", self.revision)];
        for (name, json) in &self.parts {
            if sent.is_none_or(|sent| sent.parts.get(name) != Some(json)) {
                fields.push(format!("\"{name}\":{json}"));
            }
        }
        let is_same_revision = sent.is_some_and(|sent| sent.revision == self.revision);
        if is_same_revision && fields.len() == 1 {
            return None;
        }
        Some(format!("{{{}}}", fields.join(",")))
    }
}

/// What one client has got so far.
struct Client {
    published: watch::Receiver<Published>,
    sent: Option<Published>,
}

impl Client {
    /// `None` when the server ends.
    async fn next_event(&mut self) -> Option<Event> {
        loop {
            if self.sent.is_some() {
                self.published.changed().await.ok()?;
            }
            let current = self.published.borrow_and_update().clone();
            let message = current.message_after(self.sent.as_ref());
            self.sent = Some(current);
            if let Some(message) = message {
                return Some(Event::default().retry(RETRY_DELAY).data(message));
            }
        }
    }
}

pub async fn stream(State(events): State<Events>) -> impl IntoResponse {
    let client = Client {
        published: events.published,
        sent: None,
    };
    let stream = stream::unfold(client, async |mut client| {
        let event = client.next_event().await?;
        Some((Ok::<_, Infallible>(event), client))
    });
    Sse::new(stream).keep_alive(KeepAlive::new().interval(KEEP_ALIVE_INTERVAL))
}
