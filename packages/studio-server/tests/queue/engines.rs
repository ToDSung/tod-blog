use std::time::Duration;

use studio_server::batch::queue::{ErrorKind, Work};
use studio_server::batch::{BatchStatus, PromptMode};
use studio_server::engine::{Engine, EngineState};
use tokio::time;

use crate::engine_support::{failure, wait_for_state};
use crate::support::{Studio, is_paused};

const BASALT: Engine = Engine::Basalt;
const COMFY_UI: Engine = Engine::ComfyUi;

fn is_queued(status: &BatchStatus) -> bool {
    matches!(status, BatchStatus::Queued { .. })
}

#[tokio::test(start_paused = true)]
async fn manual_switch_is_refused_while_a_batch_uses_the_engine() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|_| {});
    studio.queue.rename_batch(&id, "quiet lakes").unwrap();
    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;

    let error = studio.queue.start_engine(BASALT).await.unwrap_err();

    assert_eq!(error.kind, ErrorKind::Conflict);
    assert!(error.message.contains("「quiet lakes」"), "{error}");
    assert!(error.message.contains("ComfyUI"), "{error}");
    studio.queue.start_engine(COMFY_UI).await.unwrap();
    studio.clients.release(1);
    studio.wait_until_done(&id).await;
    studio.queue.start_engine(BASALT).await.unwrap();
    assert_eq!(studio.started_engines(), [COMFY_UI, BASALT]);
}

#[tokio::test(start_paused = true)]
async fn manual_switch_is_refused_while_the_engine_starts_for_a_batch() {
    let studio = Studio::new();
    studio.world.never_ready();
    let id = studio.direct_draft(|_| {});
    studio.submit_images(&id);
    let starting = EngineState::Starting { engine: COMFY_UI };
    wait_for_state(&studio.world.manager, &starting).await;

    let error = studio.queue.start_engine(BASALT).await.unwrap_err();

    assert_eq!(error.kind, ErrorKind::Conflict);
    assert!(is_queued(&studio.status(&id)));
}

#[tokio::test(start_paused = true)]
async fn stop_interrupts_the_running_and_every_queued_batch() {
    let studio = Studio::new();
    studio.clients.hold();
    let ids = [(); 3].map(|()| studio.direct_draft(|_| {}));
    for id in &ids {
        studio.submit_images(id);
    }
    studio.wait_for_jobs(1).await;

    studio.queue.stop_engine().await.unwrap();

    for id in &ids {
        assert_eq!(studio.wait_until_interrupted(id).await, "引擎已停止");
    }
    time::sleep(Duration::from_secs(300)).await;
    assert_eq!(studio.queue.engine_state(), EngineState::Stopped);
    assert_eq!(studio.started_engines().len(), 1);
    assert_eq!(studio.clients.jobs().len(), 1);
    assert!(studio.queue.snapshot().queue.is_empty());
}

#[tokio::test(start_paused = true)]
async fn refused_start_interrupts_the_batch_with_the_reason() {
    let studio = Studio::new();
    studio.world.resources.0.lock().unwrap().vram = vec![Some(10)];
    let id = studio.direct_draft(|_| {});

    studio.submit_images(&id);

    let reason = studio.wait_until_interrupted(&id).await;
    assert!(reason.contains("無法啟動 ComfyUI"), "{reason}");
    assert!(studio.started_engines().is_empty());
}

#[tokio::test(start_paused = true)]
async fn queued_batches_wait_until_the_failed_engine_is_started_again() {
    let studio = Studio::new();
    studio.clients.hold();
    let [failed, waiting] = [(); 2].map(|()| studio.direct_draft(|_| {}));
    studio.submit_images(&failed);
    studio.submit_images(&waiting);
    studio.wait_for_jobs(1).await;
    // The queue must also wait while the processes of the failed engine end.
    let process = studio.world.started()[0].process.clone();
    process.lock().unwrap().exit_delay = Some(Duration::from_secs(20));
    process.lock().unwrap().exit_code = Some(7);

    let reason = studio.wait_until_interrupted(&failed).await;
    assert!(reason.contains("結束代碼是 7"), "{reason}");
    failure(&studio.world.manager).await;
    time::sleep(Duration::from_secs(60)).await;
    assert!(is_queued(&studio.status(&waiting)));
    let refused = studio.queue.resume_batch(&failed).unwrap_err();
    assert_eq!(refused.kind, ErrorKind::Conflict);

    studio.queue.retry_engine().await.unwrap();
    studio.clients.release(1);
    studio.wait_until_done(&waiting).await;
    assert!(matches!(
        studio.status(&failed),
        BatchStatus::Interrupted { .. }
    ));
}

#[tokio::test(start_paused = true)]
async fn queue_switches_to_the_engine_that_the_next_batch_needs() {
    let studio = Studio::new();
    let images = studio.direct_draft(|_| {});
    let prompts = studio.direct_draft(|settings| settings.prompt_mode = PromptMode::Generate);
    studio.submit_images(&images);
    studio
        .queue
        .submit_batch(&prompts, Work::Prompts, None)
        .unwrap();

    studio.wait_until_review(&prompts).await;

    assert_eq!(studio.started_engines(), [COMFY_UI, BASALT]);
    assert_eq!(studio.status(&images), BatchStatus::Done);
}

#[tokio::test(start_paused = true)]
async fn low_memory_of_the_old_engine_does_not_stop_a_switch() {
    let studio = Studio::new();
    studio.world.run(BASALT).await;
    studio.sample(1_000);
    time::sleep(Duration::from_secs(1)).await;
    let id = studio.direct_draft(|_| {});
    studio.submit_images(&id);

    studio.wait_for_status(&id, is_paused).await;

    assert_eq!(studio.started_engines(), [BASALT, COMFY_UI]);
    studio.recover(12).await;
    studio.wait_until_done(&id).await;
}

#[tokio::test(start_paused = true)]
async fn resource_log_gets_the_engine_state_and_the_running_batch() {
    let studio = Studio::new();
    studio.clients.hold();
    let mut activity = studio.queue.follow_activity();
    assert_eq!(activity.borrow().engine_state, "stopped");
    assert_eq!(activity.borrow().running_batch, None);
    let id = studio.direct_draft(|_| {});

    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;
    let is_drawing = |activity: &studio_server::monitor::Activity| {
        activity.engine_state == "running ComfyUI" && activity.running_batch.as_ref() == Some(&id)
    };
    activity.wait_for(is_drawing).await.unwrap();

    studio.clients.release(1);
    let is_idle = |activity: &studio_server::monitor::Activity| activity.running_batch.is_none();
    activity.wait_for(is_idle).await.unwrap();
}
