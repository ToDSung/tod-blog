use tokio::sync::watch;

use super::EngineState;
use crate::monitor::Activity;

/// Translates every engine state for the resource log.
pub fn follow_activity(mut state: watch::Receiver<EngineState>) -> watch::Receiver<Activity> {
    let (sender, activity) = watch::channel(activity_in(&state.borrow()));
    tokio::spawn(async move {
        while state.changed().await.is_ok() {
            let _previous = sender.send_replace(activity_in(&state.borrow_and_update()));
        }
    });
    activity
}

fn activity_in(state: &EngineState) -> Activity {
    let engine_state = match state {
        EngineState::Stopped => "stopped".to_string(),
        EngineState::Starting { engine } => format!("starting {engine}"),
        EngineState::Running { engine } => format!("running {engine}"),
        EngineState::Stopping { engine } => format!("stopping {engine}"),
        EngineState::Failed { engine, .. } => format!("failed {engine}"),
    };
    Activity {
        engine_state,
        running_batch: None,
    }
}
