use std::fs;

use studio_server::batch::BatchStatus;
use studio_server::batch::queue::{ErrorKind, Work};

use crate::support::{INK, MIST, Studio, menu_content, to_json};

#[tokio::test(start_paused = true)]
async fn ac_41_edited_draft_is_the_same_after_a_restart() {
    let studio = Studio::new();
    let id = studio.direct_draft(|settings| {
        settings.user_prompt = "a valley in autumn".to_string();
        settings.image.first_stage.steps = 9;
    });
    let before = studio.batch(&id);

    let studio = studio.restart();

    assert_eq!(studio.batch(&id), before);
    assert_eq!(before.status, BatchStatus::Draft);
    assert_eq!(before.settings.image.first_stage.steps, 9);
}

#[tokio::test(start_paused = true)]
async fn ac_43_batch_in_the_queue_cannot_be_edited_or_deleted() {
    let studio = Studio::new();
    studio.clients.hold();
    let drawing = studio.direct_draft(|_| {});
    let queued = studio.direct_draft(|_| {});
    studio.submit_images(&drawing);
    studio.submit_images(&queued);
    studio.wait_for_jobs(1).await;

    for (id, label) in [(&drawing, "生圖"), (&queued, "排隊")] {
        let before = studio.batch(id);

        let error = studio
            .edit(id, |settings| settings.image.width = 512)
            .unwrap_err();

        assert_eq!(error.kind, ErrorKind::Conflict);
        assert!(error.message.contains(label), "{error}");
        let error = studio.queue.delete_batch(id).unwrap_err();
        assert_eq!(error.kind, ErrorKind::Conflict);
        let error = studio
            .queue
            .submit_batch(id, Work::Images, None)
            .unwrap_err();
        assert_eq!(error.kind, ErrorKind::Conflict);
        assert_eq!(studio.batch(id), before);
    }
}

#[tokio::test(start_paused = true)]
async fn ac_44_deleted_menu_is_removed_from_the_drafts() {
    let studio = Studio::new();
    let [deleted, kept] = [MIST, INK].map(|lora| studio.menu(&[(lora, 1.0)]));
    let id = studio.direct_draft(|settings| {
        settings.image.first_stage.menu_ids = vec![deleted.clone(), kept.clone()];
        settings.image.second_stage.stage.menu_ids = vec![deleted.clone()];
    });
    let mut expected = studio.batch(&id).settings;

    studio.queue.delete_menu(&deleted).unwrap();

    expected.image.first_stage.menu_ids = vec![kept];
    expected.image.second_stage.stage.menu_ids = Vec::new();
    assert_eq!(studio.batch(&id).settings, expected);
    assert_eq!(studio.restart().batch(&id).settings, expected);
}

#[tokio::test(start_paused = true)]
async fn deleted_menu_stays_in_a_batch_that_has_a_copy() {
    let studio = Studio::new();
    let menu = studio.menu(&[(MIST, 1.0)]);
    let id =
        studio.direct_draft(|settings| settings.image.first_stage.menu_ids = vec![menu.clone()]);
    studio.drawn_image(&id).await;

    studio.queue.delete_menu(&menu).unwrap();

    let batch = studio.batch(&id);
    assert_eq!(batch.settings.image.first_stage.menu_ids, [menu]);
    assert_eq!(batch.applied_menus.unwrap()[0].items.len(), 1);
}

#[tokio::test(start_paused = true)]
async fn new_batch_uses_two_sets_that_can_be_combined() {
    let studio = Studio::new();

    let id = studio.queue.create_batch().unwrap();

    let settings = to_json(&studio.batch(&id).settings);
    assert_eq!(settings["modelSetId"], "one");
    assert_eq!(settings["secondStage"]["modelSetId"], "two");
    assert_eq!(settings["secondStage"]["enabled"], true);
    assert_eq!(settings["secondStage"]["denoise"], 0.5);

    let studio = studio.restart_with(|config| config.model_sets.truncate(1));
    let id = studio.queue.create_batch().unwrap();
    let settings = studio.batch(&id).settings;
    assert!(!settings.image.second_stage.enabled);
}

#[tokio::test(start_paused = true)]
async fn numbers_outside_their_range_are_not_saved() {
    let studio = Studio::new();
    let id = studio.direct_draft(|_| {});
    let before = studio.batch(&id);

    let error = studio
        .edit(&id, |settings| settings.image.width = 777)
        .unwrap_err();
    assert_eq!(error.kind, ErrorKind::Invalid);
    assert!(error.message.starts_with("寬要是 256 到 2048"), "{error}");

    let error = studio.edit(&id, |settings| {
        settings.image.second_stage.enabled = true;
        settings.image.second_stage.denoise = 0.0;
    });
    assert!(error.unwrap_err().message.contains("第二段的 denoise"));
    assert_eq!(studio.batch(&id), before);
    // A second stage that is off is kept as it is.
    studio
        .edit(&id, |settings| settings.image.second_stage.denoise = 0.0)
        .unwrap();
}

#[tokio::test(start_paused = true)]
async fn names_are_trimmed_and_not_blank() {
    let studio = Studio::new();
    let id = studio.direct_draft(|_| {});

    studio.queue.rename_batch(&id, " lakes ").unwrap();

    assert_eq!(studio.batch(&id).name, "lakes");
    let error = studio.queue.rename_batch(&id, "  ").unwrap_err();
    assert_eq!(error.kind, ErrorKind::Invalid);
    let error = studio.queue.rename_batch("missing", "x").unwrap_err();
    assert_eq!(error.kind, ErrorKind::NotFound);
}

#[tokio::test(start_paused = true)]
async fn unreadable_menu_is_kept_and_stops_the_submission() {
    let studio = Studio::new();
    let menu = studio.menu(&[(MIST, 1.0)]);
    let id =
        studio.direct_draft(|settings| settings.image.first_stage.menu_ids = vec![menu.clone()]);
    let path = studio.data_dir().join(format!("lora-menus/{menu}.json"));
    fs::write(path, "broken").unwrap();

    let studio = studio.restart();
    studio
        .edit(&id, |settings| settings.image.width = 512)
        .unwrap();

    assert_eq!(
        studio.batch(&id).settings.image.first_stage.menu_ids,
        [menu]
    );
    let error = studio
        .queue
        .submit_batch(&id, Work::Images, None)
        .unwrap_err();
    assert_eq!(error.kind, ErrorKind::Conflict);
    assert!(error.message.contains("lora-menus/"), "{error}");
    assert_eq!(studio.status(&id), BatchStatus::Draft);
}

#[tokio::test(start_paused = true)]
async fn menu_changes_are_in_the_snapshot() {
    let studio = Studio::new();
    let first = studio.menu(&[(MIST, 1.0)]);
    let copy = studio.queue.duplicate_menu(&first).unwrap();
    studio.queue.rename_menu(&copy, "weather").unwrap();
    studio
        .queue
        .reorder_menus(&[copy.clone(), first.clone()])
        .unwrap();

    let error = studio
        .queue
        .save_menu(&copy, menu_content(&[("gone.safetensors", 1.0)]))
        .unwrap_err();
    assert_eq!(error.kind, ErrorKind::Invalid);
    fs::write(studio.folder.path().join("loras/new.safetensors"), "").unwrap();
    studio.queue.rescan_loras().unwrap();

    let snapshot = studio.queue.snapshot();
    let names: Vec<&str> = snapshot.menus.iter().map(|menu| &menu.name[..]).collect();
    assert_eq!(names, ["weather", "新選單"]);
    assert!(snapshot.loras.contains(&"new.safetensors".to_string()));
}
