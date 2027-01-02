use std::fs::{self, File, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::Path;
use std::thread;
use std::time::Duration;

use studio_server::batch::BatchStatus;
use studio_server::batch::queue::{ErrorKind, Work};
use studio_server::engine::{Engine, EngineState};
use tokio::time;

use crate::engine_support::wait_for_state;
use crate::support::{MIST, Studio};

const COMFY_UI: Engine = Engine::ComfyUi;

/// Nothing can replace or delete the file while it is open like this.
fn lock_file(path: &Path) -> File {
    OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(path)
        .unwrap()
}

#[tokio::test(start_paused = true)]
async fn image_that_finishes_after_the_cancellation_is_dropped() {
    let studio = Studio::new();
    studio.clients.hold();
    studio.clients.finish_after_cancel();
    let id = studio.direct_draft(|_| {});
    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;

    studio.queue.cancel_batch(&id).unwrap();
    assert_eq!(studio.status(&id), BatchStatus::Draft);
    studio.submit_images(&id);
    studio.wait_for_jobs(2).await;

    assert!(studio.batch(&id).images.is_empty());
    assert_eq!(studio.clients.output_files(), 0);
    studio.clients.release(1);
    studio.wait_until_done(&id).await;
    assert_eq!(studio.batch(&id).images.len(), 1);
}

#[tokio::test(start_paused = true)]
async fn cancel_while_the_engine_starts_sends_nothing() {
    let studio = Studio::new();
    studio.world.never_ready();
    let id = studio.direct_draft(|_| {});
    studio.submit_images(&id);
    let starting = EngineState::Starting { engine: COMFY_UI };
    wait_for_state(&studio.world.manager, &starting).await;

    studio.queue.cancel_batch(&id).unwrap();
    studio.world.set_health(vec![Ok(())]);
    let running = EngineState::Running { engine: COMFY_UI };
    wait_for_state(&studio.world.manager, &running).await;
    time::sleep(Duration::from_secs(30)).await;

    assert_eq!(studio.status(&id), BatchStatus::Draft);
    assert!(studio.clients.jobs().is_empty());
    studio.submit_images(&id);
    studio.wait_until_done(&id).await;
    assert_eq!(studio.started_engines().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn stop_during_a_switch_starts_no_engine() {
    let studio = Studio::new();
    studio.world.run(Engine::Basalt).await;
    let basalt = studio.world.started()[0].process.clone();
    basalt.lock().unwrap().exit_delay = Some(Duration::from_secs(20));
    let ids = [(); 2].map(|()| studio.direct_draft(|_| {}));
    for id in &ids {
        studio.submit_images(id);
    }
    let stopping = EngineState::Stopping {
        engine: Engine::Basalt,
    };
    wait_for_state(&studio.world.manager, &stopping).await;

    studio.queue.stop_engine().await.unwrap();

    for id in &ids {
        studio.wait_until_interrupted(id).await;
    }
    wait_for_state(&studio.world.manager, &EngineState::Stopped).await;
    time::sleep(Duration::from_secs(60)).await;
    assert_eq!(studio.started_engines(), [Engine::Basalt]);
}

#[tokio::test(start_paused = true)]
async fn submitted_batch_is_either_complete_or_untouched_by_an_edit_or_a_deletion() {
    let studio = Studio::new();
    studio.clients.hold();
    let blocker = studio.direct_draft(|_| {});
    studio.submit_images(&blocker);
    for _ in 0..20 {
        let id = studio.direct_draft(|settings| settings.image.width = 512);
        let (submitted, edited, deleted) = thread::scope(|scope| {
            let submit = scope.spawn(|| studio.queue.submit_batch(&id, Work::Images, None));
            let edit = scope.spawn(|| {
                let batch = studio.queue.snapshot().batches;
                let mut batch = batch.into_iter().find(|batch| batch.id == id)?;
                batch.settings.image.width = 768;
                let content = studio_server::batch::BatchContent {
                    prompts: batch.prompts,
                    settings: batch.settings,
                };
                Some(studio.queue.save_batch(&id, content))
            });
            let delete = scope.spawn(|| studio.queue.delete_batch(&id));
            let results = (submit.join(), edit.join(), delete.join());
            (results.0.unwrap(), results.1.unwrap(), results.2.unwrap())
        });

        let batches = studio.queue.snapshot().batches;
        let batch = batches.into_iter().find(|batch| batch.id == id);
        // Only one of them can win.
        assert_ne!(submitted.is_ok(), deleted.is_ok());
        assert_eq!(batch.is_some(), submitted.is_ok());
        if let Some(batch) = batch {
            let is_edited = matches!(edited, Some(Ok(())));
            assert_eq!(
                batch.settings.image.width,
                if is_edited { 768 } else { 512 }
            );
            assert!(studio.queue.snapshot().queue.contains(&id));
        }
    }
}

#[tokio::test(start_paused = true)]
async fn failed_write_changes_nothing() {
    let studio = Studio::new();
    let id = studio.direct_draft(|_| {});
    let path = studio.data_dir().join(format!("batches/{id}.json"));
    let locked = lock_file(&path);
    let before = studio.queue.snapshot();

    let errors = [
        studio
            .queue
            .submit_batch(&id, Work::Images, None)
            .unwrap_err(),
        studio.queue.rename_batch(&id, "lakes").unwrap_err(),
        studio
            .edit(&id, |settings| settings.image.width = 512)
            .unwrap_err(),
        studio.queue.delete_batch(&id).unwrap_err(),
    ];

    for error in errors {
        assert_eq!(error.kind, ErrorKind::Storage);
        assert!(!error.message.contains(":\\"), "{error}");
    }
    assert_eq!(studio.queue.snapshot(), before);
    studio.recover(30).await;
    assert!(studio.started_engines().is_empty());
    drop(locked);
    studio.submit_images(&id);
    studio.wait_until_done(&id).await;
}

#[tokio::test(start_paused = true)]
async fn batch_that_cannot_be_written_is_interrupted_and_not_tried_again() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|_| {});
    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;
    let locked = lock_file(&studio.data_dir().join(format!("batches/{id}.json")));

    studio.clients.release(1);

    let reason = studio.wait_until_interrupted(&id).await;
    assert!(reason.contains("無法儲存批次"), "{reason}");
    time::sleep(Duration::from_secs(60)).await;
    assert_eq!(studio.clients.jobs().len(), 1);
    drop(locked);
    // The image was stored before, so nothing is left to draw.
    studio.queue.resume_batch(&id).unwrap();
    studio.wait_until_done(&id).await;
    assert_eq!(studio.clients.jobs().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn records_that_a_failed_resume_or_cancel_deleted_raise_the_revision() {
    for resumes in [true, false] {
        let studio = Studio::new();
        studio.clients.hold();
        let id = studio.direct_draft(|settings| settings.image.images_per_prompt = 2);
        studio.submit_images(&id);
        studio.clients.release(1);
        studio.wait_for_jobs(2).await;
        let image = studio.batch(&id).images[0].id.clone();
        fs::remove_file(studio.data_dir().join(format!("images/{image}.png"))).unwrap();
        let studio = studio.restart();
        assert_eq!(studio.batch(&id).images.len(), 1);
        let before = studio.queue.revision();
        let locked = lock_file(&studio.data_dir().join(format!("batches/{id}.json")));

        let result = if resumes {
            studio.queue.resume_batch(&id)
        } else {
            studio.queue.cancel_batch(&id)
        };

        drop(locked);
        assert_eq!(result.unwrap_err().kind, ErrorKind::Storage);
        assert!(studio.batch(&id).images.is_empty());
        assert!(studio.queue.revision() > before);
    }
}

#[tokio::test(start_paused = true)]
async fn record_without_its_picture_is_drawn_again_after_a_resume() {
    let studio = Studio::new();
    let menu = studio.menu(&[(MIST, 1.0)]);
    studio.clients.hold();
    let id = studio.direct_draft(|settings| {
        settings.image.images_per_prompt = 2;
        settings.image.first_stage.menu_ids = vec![menu];
    });
    studio.submit_images(&id);
    studio.clients.release(1);
    studio.wait_for_jobs(2).await;
    let image = studio.batch(&id).images[0].id.clone();
    fs::remove_file(studio.data_dir().join(format!("images/{image}.png"))).unwrap();

    let studio = studio.restart();
    assert_eq!(studio.batch(&id).images.len(), 1);
    studio.queue.resume_batch(&id).unwrap();
    studio.wait_until_done(&id).await;

    let images = studio.batch(&id).images;
    assert_eq!(images.len(), 2);
    assert!(images.iter().all(|stored| stored.id != image));
    assert_eq!(studio.clients.jobs().len(), 2);
}
