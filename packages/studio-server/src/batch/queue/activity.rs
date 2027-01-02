use tokio::sync::watch;

use super::BatchQueue;
use crate::engine::EngineState;
use crate::monitor::Activity;

impl BatchQueue {
    /// What the resource log writes about the engine and the batches.
    pub fn follow_activity(&self) -> watch::Receiver<Activity> {
        let queue = self.clone();
        let mut changes = self.subscribe();
        let mut state = self.shared.engine.subscribe();
        let (sender, activity) = watch::channel(self.activity());
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    Ok(()) = changes.changed() => {}
                    Ok(()) = state.changed() => {}
                    else => return,
                }
                let _previous = sender.send_replace(queue.activity());
            }
        });
        activity
    }

    fn activity(&self) -> Activity {
        let engine_state = match self.shared.engine.state() {
            EngineState::Stopped => "stopped".to_string(),
            EngineState::Starting { engine } => format!("starting {engine}"),
            EngineState::Running { engine } => format!("running {engine}"),
            EngineState::Stopping { engine } => format!("stopping {engine}"),
            EngineState::Failed { engine, .. } => format!("failed {engine}"),
        };
        Activity {
            engine_state,
            running_batch: self.lock().turn.as_ref().map(|turn| turn.batch_id.clone()),
        }
    }
}
