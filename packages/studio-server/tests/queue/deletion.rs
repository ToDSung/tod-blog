//! What the user deletes for good.

use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::Path;
use std::time::Duration;

use studio_server::batch::queue::{ErrorKind, Work};
use studio_server::batch::{BatchStatus, ImageState, PromptMode, ReferenceImage};
use tokio::time;

use crate::support::{Studio, is_paused};

const PICTURE: &[u8] = b"\x89PNG\r\n\x1a\n a lake";

/// The batches, images and reference images, with their content.
fn files(studio: &Studio) -> BTreeMap<String, Vec<u8>> {
    let mut files = BTreeMap::new();
    for folder in ["batches", "images", "references"] {
        for entry in fs::read_dir(studio.data_dir().join(folder)).unwrap() {
            let entry = entry.unwrap();
            let name = entry.file_name().into_string().unwrap();
            let content = fs::read(entry.path()).unwrap();
            files.insert(format!("{folder}/{name}"), content);
        }
    }
    files
}

fn names(studio: &Studio) -> Vec<String> {
    files(studio).into_keys().collect()
}

fn reference(studio: &Studio) -> ReferenceImage {
    studio.queue.save_reference("lake.png", PICTURE).unwrap()
}

/// A batch with two images, and with this reference image.
async fn done_batch(studio: &Studio, reference: Option<&ReferenceImage>) -> String {
    let id = studio.direct_draft(|settings| {
        settings.image.images_per_prompt = 2;
        settings.reference = reference.cloned();
    });
    studio.submit_images(&id);
    studio.wait_until_done(&id).await;
    id
}

fn has_batch(studio: &Studio, id: &str) -> bool {
    let batches = studio.queue.snapshot().batches;
    batches.iter().any(|batch| batch.id == id)
}

/// Nobody can delete the file while the returned one is open.
fn hold(path: &Path) -> File {
    let mut options = OpenOptions::new();
    options.read(true).share_mode(1).open(path).unwrap()
}

/// Neither the batch nor one of its images can be deleted, and every file stays as it is.
fn assert_kept(studio: &Studio, id: &str) {
    let before = files(studio);
    let error = studio.queue.delete_batch(id).unwrap_err();
    assert_eq!(error.kind, ErrorKind::Conflict);
    assert_images_kept(studio, id);
    assert!(has_batch(studio, id));
    assert_eq!(files(studio), before);
}

fn assert_images_kept(studio: &Studio, id: &str) {
    let before = files(studio);
    for image in studio.batch(id).images {
        let error = studio.queue.delete_image(&image.id).unwrap_err();
        assert_eq!(error.kind, ErrorKind::Conflict);
    }
    assert_eq!(files(studio), before);
}

#[tokio::test(start_paused = true)]
async fn ac_55_batch_with_work_to_do_keeps_everything() {
    let studio = Studio::new();
    studio.clients.hold();
    let drawing = studio.direct_draft(|settings| settings.image.images_per_prompt = 3);
    let queued = studio.direct_draft(|_| {});
    studio.submit_images(&drawing);
    studio.submit_images(&queued);
    studio.clients.release(1);
    studio.wait_for_jobs(2).await;
    assert_eq!(studio.batch(&drawing).images.len(), 1);
    assert!(matches!(
        studio.status(&drawing),
        BatchStatus::Generating { .. }
    ));
    assert_kept(&studio, &drawing);
    assert!(matches!(studio.status(&queued), BatchStatus::Queued { .. }));
    assert_kept(&studio, &queued);

    // Below the warning value.
    studio.sample(1_000);
    time::sleep(Duration::from_secs(5)).await;
    studio.clients.release(1);
    studio.wait_for_status(&drawing, is_paused).await;
    assert_eq!(studio.batch(&drawing).images.len(), 2);
    assert_kept(&studio, &drawing);

    let restarted = studio.restart();
    restarted.wait_until_interrupted(&drawing).await;
    assert_eq!(restarted.batch(&drawing).images.len(), 2);
    assert_images_kept(&restarted, &drawing);
}

#[tokio::test(start_paused = true)]
async fn ac_55_batch_that_writes_prompts_is_kept() {
    let studio = Studio::new();
    studio.clients.hold();
    let reference = reference(&studio);
    let id = studio.direct_draft(|settings| {
        settings.prompt_mode = PromptMode::Generate;
        settings.reference = Some(reference);
    });
    studio.queue.submit_batch(&id, Work::Prompts, None).unwrap();
    studio.wait_for_prompts(1).await;

    assert!(matches!(studio.status(&id), BatchStatus::Prompting { .. }));
    assert_kept(&studio, &id);
}

#[tokio::test(start_paused = true)]
async fn ac_54_reference_stays_until_the_last_batch_with_it_is_deleted() {
    let studio = Studio::new();
    let reference = reference(&studio);
    let first = done_batch(&studio, Some(&reference)).await;
    let second = done_batch(&studio, Some(&reference)).await;
    let path = format!("references/{}.png", reference.id);

    studio.queue.delete_batch(&first).unwrap();

    assert!(!has_batch(&studio, &first));
    assert!(names(&studio).contains(&path));
    assert_eq!(studio.batch(&second).images.len(), 2);
    // A batch, two pictures with a record each, and the reference image.
    assert_eq!(names(&studio).len(), 6);

    studio.queue.delete_batch(&second).unwrap();

    assert!(names(&studio).is_empty(), "{:?}", names(&studio));
    assert!(studio.restart().queue.snapshot().batches.is_empty());
}

#[tokio::test(start_paused = true)]
async fn reference_stays_while_an_unreadable_batch_could_use_it() {
    let studio = Studio::new();
    let reference = reference(&studio);
    let broken = studio.direct_draft(|settings| settings.reference = Some(reference.clone()));
    let deleted = studio.direct_draft(|settings| settings.reference = Some(reference.clone()));
    let path = studio.data_dir().join(format!("batches/{broken}.json"));
    fs::write(path, "{").unwrap();
    let restarted = studio.restart();

    restarted.queue.delete_batch(&deleted).unwrap();

    let expected = [
        format!("batches/{broken}.json"),
        format!("references/{}.png", reference.id),
    ];
    assert_eq!(names(&restarted), expected);
}

#[tokio::test(start_paused = true)]
async fn ac_56_deleted_image_is_gone_and_the_others_stay() {
    let studio = Studio::new();
    let id = done_batch(&studio, None).await;
    let other = done_batch(&studio, None).await;
    let image = studio.batch(&id).images[0].id.clone();
    let mut expected = files(&studio);
    expected.remove(&format!("images/{image}.png")).unwrap();
    expected.remove(&format!("images/{image}.json")).unwrap();
    let mut expected_batch = studio.batch(&id);
    expected_batch.images.remove(0);
    let other_batch = studio.batch(&other);

    studio.queue.delete_image(&image).unwrap();

    for studio in [&studio, &studio.restart()] {
        assert_eq!(files(studio), expected);
        assert_eq!(studio.batch(&id), expected_batch);
        assert_eq!(studio.batch(&other), other_batch);
        let error = studio.queue.read_picture(&image).unwrap_err();
        assert_eq!(error.kind, ErrorKind::NotFound);
        let error = studio.queue.delete_image(&image).unwrap_err();
        assert_eq!(error.kind, ErrorKind::NotFound);
    }
}

#[tokio::test(start_paused = true)]
async fn batch_stays_without_its_last_image_and_draws_nothing() {
    let studio = Studio::new();
    let id = done_batch(&studio, None).await;
    for image in studio.batch(&id).images {
        studio.queue.delete_image(&image.id).unwrap();
    }

    let restarted = studio.restart();
    restarted.recover(60).await;

    assert_eq!(restarted.status(&id), BatchStatus::Done);
    assert!(restarted.batch(&id).images.is_empty());
    assert!(restarted.started_engines().is_empty());
    restarted.queue.delete_batch(&id).unwrap();
    assert!(names(&restarted).is_empty());
}

#[tokio::test(start_paused = true)]
async fn interrupted_and_cancelled_batches_are_deleted_with_their_images() {
    let studio = Studio::new();
    studio.clients.hold();
    let [cancelled, interrupted] =
        [(); 2].map(|()| studio.direct_draft(|settings| settings.image.images_per_prompt = 2));
    studio.submit_images(&cancelled);
    studio.clients.release(1);
    studio.wait_for_jobs(2).await;
    studio.queue.cancel_batch(&cancelled).unwrap();
    assert_eq!(studio.status(&cancelled), BatchStatus::Cancelled);
    studio.submit_images(&interrupted);
    studio.wait_for_jobs(3).await;
    studio.clients.release(1);
    studio.wait_for_jobs(4).await;
    let restarted = studio.restart();
    restarted.wait_until_interrupted(&interrupted).await;
    assert_eq!(restarted.batch(&interrupted).images.len(), 1);
    assert_eq!(restarted.batch(&cancelled).images.len(), 1);

    restarted.queue.delete_batch(&cancelled).unwrap();
    restarted.queue.delete_batch(&interrupted).unwrap();

    assert!(names(&restarted).is_empty(), "{:?}", names(&restarted));
}

#[tokio::test(start_paused = true)]
async fn deletion_that_stops_half_way_is_shown_and_can_be_repeated() {
    let studio = Studio::new();
    let reference = reference(&studio);
    let id = done_batch(&studio, Some(&reference)).await;
    let images = studio.batch(&id).images;
    let revision = studio.queue.revision();
    let picture = format!("images/{}.png", images[1].id);
    let held = hold(&studio.data_dir().join(&picture));

    let error = studio.queue.delete_batch(&id).unwrap_err();

    assert_eq!(error.kind, ErrorKind::Storage);
    assert!(!error.message.contains(":\\"), "{error}");
    assert!(studio.queue.revision() > revision);
    let restarted = studio.restart();
    for studio in [&studio, &restarted] {
        assert!(studio.wait_until_interrupted(&id).await.contains("刪除"));
        assert_eq!(studio.batch(&id).images, images[1..]);
    }
    let reference = format!("references/{}.png", reference.id);
    assert!(names(&restarted).contains(&reference));

    drop(held);
    restarted.queue.delete_batch(&id).unwrap();

    assert!(names(&restarted).is_empty(), "{:?}", names(&restarted));
}

#[tokio::test(start_paused = true)]
async fn image_that_is_only_half_deleted_can_be_deleted_again() {
    let studio = Studio::new();
    let id = done_batch(&studio, None).await;
    let image = studio.batch(&id).images[0].id.clone();
    let held = hold(&studio.data_dir().join(format!("images/{image}.json")));

    let error = studio.queue.delete_image(&image).unwrap_err();

    assert_eq!(error.kind, ErrorKind::Storage);
    assert_eq!(studio.batch(&id).images[0].state, ImageState::Incomplete);
    drop(held);
    studio.queue.delete_image(&image).unwrap();
    assert_eq!(studio.batch(&id).images.len(), 1);
    assert_eq!(names(&studio).len(), 3);
}

#[tokio::test(start_paused = true)]
async fn redrawn_and_restored_batches_keep_the_reference() {
    let studio = Studio::new();
    let reference = reference(&studio);
    let original = done_batch(&studio, Some(&reference)).await;
    let image = studio.batch(&original).images[0].id.clone();

    let redrawn = studio.queue.redraw_image(&image).unwrap();
    let restored = studio.queue.restore_settings(&image).unwrap().batch_id;
    studio.wait_until_done(&redrawn).await;
    studio.queue.delete_batch(&original).unwrap();

    for id in [&redrawn, &restored] {
        let kept = studio.batch(id).settings.reference;
        assert_eq!(kept.as_ref(), Some(&reference));
    }
    let file = studio.queue.read_reference(&reference.id).unwrap();
    assert_eq!(file.bytes, PICTURE);
}

#[tokio::test(start_paused = true)]
async fn batch_is_deleted_when_its_new_status_cannot_be_written() {
    let studio = Studio::new();
    let id = done_batch(&studio, None).await;
    // A folder in place of the temporary file refuses every write, as a full disk does.
    let blocker = studio.data_dir().join(format!("batches/{id}.json.tmp"));
    fs::create_dir(&blocker).unwrap();

    studio.queue.delete_batch(&id).unwrap();

    assert!(!has_batch(&studio, &id));
    fs::remove_dir(blocker).unwrap();
    assert!(names(&studio).is_empty(), "{:?}", names(&studio));
}

#[tokio::test(start_paused = true)]
async fn draft_that_cannot_be_deleted_keeps_its_reference() {
    let studio = Studio::new();
    let reference = reference(&studio);
    let id = studio.direct_draft(|settings| settings.reference = Some(reference.clone()));
    let held = hold(&studio.data_dir().join(format!("batches/{id}.json")));

    studio.queue.delete_batch(&id).unwrap_err();

    assert!(studio.queue.read_reference(&reference.id).is_ok());
    assert_eq!(studio.status(&id), BatchStatus::Draft);
    drop(held);
    studio.queue.delete_batch(&id).unwrap();
    assert!(names(&studio).is_empty(), "{:?}", names(&studio));
}
