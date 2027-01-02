use std::time::Duration;

use studio_server::batch::BatchStatus;
use studio_server::engine::EngineState;
use tokio::time;

use crate::engine_support::PLENTY_MIB;
use crate::support::{Studio, is_paused};

/// Below the warning value of 1,280 MiB and above the critical one of 768 MiB.
const LOW_RAM: u64 = 1_000;

/// A batch that was paused after its first image.
async fn paused_batch(studio: &Studio) -> String {
    studio.clients.hold();
    let id = studio.direct_draft(|settings| settings.image.images_per_prompt = 3);
    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;
    studio.sample(LOW_RAM);
    time::sleep(Duration::from_secs(5)).await;
    assert!(!is_paused(&studio.status(&id)), "paused in the middle");
    studio.clients.release(1);
    studio.wait_for_status(&id, is_paused).await;
    assert_eq!(studio.batch(&id).images.len(), 1);
    id
}

#[tokio::test(start_paused = true)]
async fn ac_13_low_ram_pauses_until_10_seconds_after_the_recovery() {
    let studio = Studio::new();
    let id = paused_batch(&studio).await;

    // The values from 0 to 9 seconds after the recovery, and then a new drop.
    studio.recover(10).await;
    assert!(is_paused(&studio.status(&id)));
    studio.sample(LOW_RAM);
    studio.recover(10).await;
    assert!(is_paused(&studio.status(&id)));
    assert_eq!(studio.clients.jobs().len(), 1);

    studio.sample(PLENTY_MIB);
    studio.wait_for_jobs(2).await;
    studio.clients.release(2);
    studio.wait_until_done(&id).await;
    assert_eq!(studio.started_engines().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn ac_14_user_can_go_on_with_this_batch_only() {
    let studio = Studio::new();
    let id = paused_batch(&studio).await;
    let next = studio.direct_draft(|_| {});
    studio.submit_images(&next);
    time::sleep(Duration::from_secs(61)).await;
    assert_eq!(studio.clients.jobs().len(), 1);

    studio.queue.continue_paused_batch(&id).unwrap();

    studio.wait_for_jobs(2).await;
    studio.clients.release(2);
    studio.wait_until_done(&id).await;
    studio.wait_for_status(&next, is_paused).await;
    assert_eq!(studio.clients.jobs().len(), 3);
}

#[tokio::test(start_paused = true)]
async fn ac_14_critical_values_still_end_the_engine() {
    let studio = Studio::new();
    let id = paused_batch(&studio).await;
    time::sleep(Duration::from_secs(61)).await;
    studio.queue.continue_paused_batch(&id).unwrap();
    studio.wait_for_jobs(2).await;

    studio.world.sample(PLENTY_MIB, 500);

    let reason = studio.wait_until_interrupted(&id).await;
    assert!(reason.contains("低於危急值"), "{reason}");
}

#[tokio::test(start_paused = true)]
async fn ac_15_five_critical_ram_values_interrupt_the_batch() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|_| {});
    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;
    // The values of the fake computer come in between, so every low one is sent at once.
    for _ in 0..4 {
        studio.world.sample(500, PLENTY_MIB);
    }
    time::sleep(Duration::from_secs(5)).await;
    assert!(matches!(studio.status(&id), BatchStatus::Generating { .. }));

    for _ in 0..5 {
        studio.world.sample(500, PLENTY_MIB);
    }

    let reason = studio.wait_until_interrupted(&id).await;
    assert!(reason.contains("可用 RAM 連續 5 次"), "{reason}");
    studio
        .wait_until(|_| matches!(studio.queue.engine_state(), EngineState::Failed { .. }))
        .await;
}

#[tokio::test(start_paused = true)]
async fn ac_52_one_critical_commit_value_interrupts_the_batch() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|_| {});
    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;

    studio.world.sample(PLENTY_MIB, 1_000);

    let reason = studio.wait_until_interrupted(&id).await;
    assert!(reason.contains("可用 commit 只剩 1000 MiB"), "{reason}");
    assert!(studio.batch(&id).images.is_empty());
}

#[tokio::test(start_paused = true)]
async fn ac_35_paused_batch_is_interrupted_after_a_restart() {
    let studio = Studio::new();
    let id = paused_batch(&studio).await;

    let studio = studio.restart();
    studio.recover(60).await;

    assert_eq!(studio.wait_until_interrupted(&id).await, "server 重新啟動");
    assert!(studio.started_engines().is_empty());
}

#[tokio::test(start_paused = true)]
async fn paused_batch_can_be_cancelled_and_is_interrupted_by_a_stop() {
    let studio = Studio::new();
    let id = paused_batch(&studio).await;
    studio.queue.cancel_batch(&id).unwrap();
    assert_eq!(studio.status(&id), BatchStatus::Cancelled);

    let next = studio.direct_draft(|_| {});
    studio.submit_images(&next);
    studio.wait_for_status(&next, is_paused).await;
    studio.queue.stop_engine().await.unwrap();
    assert_eq!(studio.wait_until_interrupted(&next).await, "引擎已停止");
    assert_eq!(studio.clients.jobs().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn ac_13_low_commit_pauses_too() {
    let studio = Studio::new();
    let id = studio.direct_draft(|_| {});
    studio.sample_commit(2_000);
    studio.submit_images(&id);

    studio.wait_for_status(&id, is_paused).await;

    assert!(studio.clients.jobs().is_empty());
    studio.recover(12).await;
    studio.wait_until_done(&id).await;
}

#[tokio::test(start_paused = true)]
async fn failed_reading_starts_the_10_seconds_again() {
    let studio = Studio::new();
    let id = paused_batch(&studio).await;

    studio.recover(8).await;
    studio.fail_to_read_memory();
    studio.recover(10).await;
    assert!(is_paused(&studio.status(&id)));

    studio.sample(PLENTY_MIB);
    studio.wait_for_jobs(2).await;
}

#[tokio::test(start_paused = true)]
async fn cancellation_ends_the_choice_to_go_on() {
    let studio = Studio::new();
    studio.clients.hold();
    studio.sample(LOW_RAM);
    let id = studio.direct_draft(|_| {});
    studio.submit_images(&id);
    studio.wait_for_status(&id, is_paused).await;
    studio.queue.continue_paused_batch(&id).unwrap();
    studio.wait_for_jobs(1).await;
    studio.queue.cancel_batch(&id).unwrap();
    assert_eq!(studio.status(&id), BatchStatus::Draft);

    studio.submit_images(&id);

    studio.wait_for_status(&id, is_paused).await;
    assert_eq!(studio.clients.jobs().len(), 1);
}
