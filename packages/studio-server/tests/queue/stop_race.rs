//! A stop between the last check of the worker and its request to the engine manager.

use std::sync::Mutex;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;
use std::time::Duration;

use studio_server::batch::PromptMode;
use studio_server::batch::queue::Work;
use studio_server::engine::Engine;
use tokio::runtime::Builder;
use tracing::{Event, Subscriber};
use tracing_subscriber::layer::{Context, Layer, SubscriberExt};

use crate::support::Studio;

const THREAD_NAME: &str = "stop-race";
const LIMIT: Duration = Duration::from_secs(30);

/// Holds the thread of this test that writes the log line `batch ... needs ComfyUI`.
struct HoldWorker {
    reached: Sender<()>,
    go_on: Mutex<Receiver<()>>,
}

impl<S: Subscriber> Layer<S> for HoldWorker {
    fn on_event(&self, event: &Event<'_>, _: Context<'_, S>) {
        // The other tests in this process write to the same log.
        if thread::current().name() != Some(THREAD_NAME) {
            return;
        }
        let mut text = String::new();
        event.record(
            &mut |_: &tracing::field::Field, value: &dyn std::fmt::Debug| {
                text += &format!("{value:?}");
            },
        );
        if text.ends_with("needs ComfyUI") {
            self.reached.send(()).unwrap();
            self.go_on.lock().unwrap().recv_timeout(LIMIT).unwrap();
        }
    }
}

#[test]
fn stop_directly_before_the_start_for_a_batch_starts_no_engine() {
    let (reached_sender, reached) = channel();
    let (go_on, go_on_receiver) = channel();
    let log = tracing_subscriber::registry().with(HoldWorker {
        reached: reached_sender,
        go_on: Mutex::new(go_on_receiver),
    });
    tracing::subscriber::set_global_default(log).unwrap();
    // Another test could have reached the log line in the meantime, which turns it off.
    tracing::callsite::rebuild_interest_cache();
    let runtime = Builder::new_multi_thread()
        .worker_threads(4)
        .thread_name(THREAD_NAME)
        .enable_all()
        .build()
        .unwrap();
    runtime.block_on(async {
        let studio = Studio::new();
        let id = studio.direct_draft(|_| {});
        studio.submit_images(&id);
        reached.recv_timeout(LIMIT).unwrap();

        studio.queue.stop_engine().await.unwrap();
        assert_eq!(studio.wait_until_interrupted(&id).await, "引擎已停止");
        go_on.send(()).unwrap();

        // The worker takes this batch only after it has finished the one before.
        let next = studio.direct_draft(|settings| settings.prompt_mode = PromptMode::Generate);
        studio
            .queue
            .submit_batch(&next, Work::Prompts, None)
            .unwrap();
        studio.wait_until_review(&next).await;
        assert_eq!(studio.started_engines(), [Engine::Basalt]);
    });
}
