use studio_server::batch::queue::ErrorKind;
use studio_server::batch::{BatchContent, BatchStatus, PromptMode, Seed};

use crate::support::{DUSK, INK, MIST, Studio, fixed, menu_content};

const PICTURE: &[u8] = b"\x89PNG\r\n\x1a\n a lake";

/// Two stages with a menu for each, and two images.
async fn drawn_batch(studio: &Studio, seed: Seed) -> (String, [String; 2]) {
    let menus = [MIST, DUSK].map(|lora| studio.menu(&[(lora, 0.7)]));
    let id = studio.direct_draft(|settings| {
        settings.user_prompt = "a {lake|valley}".to_string();
        settings.dynamic_prompts = true;
        settings.image.images_per_prompt = 2;
        settings.image.sampling_seed = seed;
        settings.image.lora_seed = seed;
        settings.image.first_stage.menu_ids = vec![menus[0].clone()];
        settings.image.first_stage.steps = 7;
        settings.image.second_stage.enabled = true;
        settings.image.second_stage.denoise = 0.4;
        settings.image.second_stage.stage.menu_ids = vec![menus[1].clone()];
    });
    studio.drawn_image(&id).await;
    (id, menus)
}

#[tokio::test(start_paused = true)]
async fn ac_36_redraw_uses_the_record_and_not_the_changed_menu() {
    let studio = Studio::new();
    let (original, menus) = drawn_batch(&studio, Seed::Random).await;
    let image = studio.batch(&original).images[1].clone();
    for menu in &menus {
        let content = menu_content(&[(INK, 1.0)]);
        studio.queue.save_menu(menu, content).unwrap();
    }

    let id = studio.queue.redraw_image(&image.id).unwrap();
    studio.wait_until_done(&id).await;

    let batch = studio.batch(&id);
    assert_eq!(batch.images.len(), 1);
    assert_eq!(batch.images[0].record, image.record);
    assert_eq!(batch.applied_menus, studio.batch(&original).applied_menus);
    let jobs = studio.clients.jobs();
    assert_eq!(jobs[2], jobs[1]);
    assert_eq!(studio.batch(&original).images.len(), 2);
}

#[tokio::test(start_paused = true)]
async fn cancelled_redraw_becomes_a_draft_with_the_settings_of_the_image() {
    let studio = Studio::new();
    let (original, _) = drawn_batch(&studio, Seed::Random).await;
    let image = studio.batch(&original).images[0].clone();
    studio.clients.hold();
    let id = studio.queue.redraw_image(&image.id).unwrap();
    studio.wait_for_jobs(3).await;

    studio.queue.cancel_batch(&id).unwrap();

    let batch = studio.batch(&id);
    assert_eq!(batch.status, BatchStatus::Draft);
    assert_eq!(batch.applied_menus, None);
    assert_eq!(batch.settings.user_prompt, image.record.prompt);
}

#[tokio::test(start_paused = true)]
async fn restored_settings_are_a_draft_as_fr_9_8_says() {
    for seed in [Seed::Random, fixed(7)] {
        check_restored_settings(seed).await;
    }
}

async fn check_restored_settings(original_seed: Seed) {
    let studio = Studio::new();
    let (original, menus) = drawn_batch(&studio, original_seed).await;
    let image = studio.batch(&original).images[1].clone();
    studio
        .queue
        .rename_menu(&menus[1], "evening light")
        .unwrap();
    studio.queue.delete_menu(&menus[1]).unwrap();

    let restored = studio.queue.restore_settings(&image.id).unwrap();

    let batch = studio.batch(&restored.batch_id);
    let settings = &batch.settings;
    let record = &image.record;
    assert_eq!(batch.status, BatchStatus::Draft);
    assert!(batch.images.is_empty());
    assert_eq!(settings.prompt_mode, PromptMode::Direct);
    assert_eq!(settings.user_prompt, record.prompt);
    assert!(!settings.dynamic_prompts);
    assert_eq!(settings.image.sampling_seed, Seed::Random);
    assert_eq!(settings.image.lora_seed, Seed::Random);
    assert_eq!(settings.image.images_per_prompt, 2);
    assert_eq!(settings.image.first_stage.steps, 7);
    assert_eq!(settings.image.first_stage.menu_ids, [menus[0].clone()]);
    assert!(settings.image.second_stage.enabled);
    assert_eq!(settings.image.second_stage.denoise, 0.4);
    assert!(settings.image.second_stage.stage.menu_ids.is_empty());
    // The name from the copy in the batch, because the menu is gone.
    assert_eq!(restored.deleted_menu_names, ["新選單"]);

    studio.submit_images(&restored.batch_id);
    studio.wait_until_done(&restored.batch_id).await;
    let first = &studio.batch(&restored.batch_id).images[0].record;
    assert_eq!(first.first_stage.loras, record.first_stage.loras);
}

/// A finished batch with two prompts from Qwen4, a reference image, and a menu for each stage.
async fn done_batch_with_prompts(studio: &Studio) -> (String, [String; 2]) {
    let reference = studio.queue.save_reference("lake.png", PICTURE).unwrap();
    let menus = [MIST, DUSK].map(|lora| studio.menu(&[(lora, 0.7)]));
    let id = studio.review_batch(&["a lake at dawn", "a lake at dusk"]);
    studio
        .edit(&id, |settings| {
            settings.reference = Some(reference);
            settings.image.first_stage.menu_ids = vec![menus[0].clone()];
            settings.image.second_stage.enabled = true;
            settings.image.second_stage.stage.menu_ids = vec![menus[1].clone()];
        })
        .unwrap();
    studio.submit_images(&id);
    studio.wait_until_done(&id).await;
    (id, menus)
}

#[tokio::test(start_paused = true)]
async fn ac_62_copy_keeps_the_prompts_and_names_the_deleted_menu() {
    let studio = Studio::new();
    let (id, menus) = done_batch_with_prompts(&studio).await;
    studio.queue.rename_batch(&id, "lakes").unwrap();
    let mut content = BatchContent {
        prompts: studio.batch(&id).prompts,
        settings: studio.batch(&id).settings,
    };
    let mut own = content.settings.image.clone();
    own.width = 512;
    content.prompts[1].settings = Some(own.clone());
    studio.queue.save_batch(&id, content).unwrap();
    studio
        .queue
        .rename_menu(&menus[1], "evening light")
        .unwrap();
    studio.queue.delete_menu(&menus[1]).unwrap();
    let original = studio.batch(&id);

    let copied = studio.queue.duplicate_batch(&id).unwrap();

    // The name from the copy in the batch, because the menu is gone.
    assert_eq!(copied.deleted_menu_names, ["新選單"]);
    let copy = studio.batch(&copied.batch_id);
    let time = &copy.created_at[11..16];
    assert_eq!(copy.name.split_once(' ').unwrap().1, time);
    assert_eq!(copy.status, BatchStatus::Review);
    own.second_stage.stage.menu_ids.clear();
    let mut prompts = original.prompts.clone();
    prompts[1].settings = Some(own);
    assert_eq!(copy.prompts.len(), 2);
    assert_eq!(copy.prompts, prompts);
    assert_eq!(copy.round, None);
    assert!(copy.images.is_empty());
    assert_eq!(copy.applied_menus, None);
    let mut settings = original.settings.clone();
    settings.image.second_stage.stage.menu_ids.clear();
    assert_eq!(copy.settings, settings);
    assert!(copy.settings.reference.is_some());
    assert_eq!(copy.settings.image.first_stage.menu_ids, [menus[0].clone()]);

    assert_eq!(studio.batch(&id), original);
    assert_eq!(original.images.len(), 2);
    for image in &original.images {
        studio.queue.read_picture(&image.id).unwrap();
    }
}

#[tokio::test(start_paused = true)]
async fn ac_63_copy_outlives_the_original_and_a_restart() {
    let studio = Studio::new();
    let (id, _) = done_batch_with_prompts(&studio).await;
    let copy_id = studio.queue.duplicate_batch(&id).unwrap().batch_id;
    let copy = studio.batch(&copy_id);

    studio.queue.delete_batch(&id).unwrap();
    let restarted = studio.restart();

    assert_eq!(restarted.queue.snapshot().batches.len(), 1);
    assert_eq!(restarted.batch(&copy_id), copy);
    let reference = copy.settings.reference.unwrap();
    let file = restarted.queue.read_reference(&reference.id).unwrap();
    assert_eq!(file.bytes, PICTURE);
}

#[tokio::test(start_paused = true)]
async fn copy_of_a_direct_batch_is_a_draft_without_the_old_prompts() {
    let studio = Studio::new();
    let id = studio.review_batch(&["a lake at dawn"]);
    studio
        .edit(&id, |settings| settings.prompt_mode = PromptMode::Direct)
        .unwrap();
    studio.submit_images(&id);
    studio.wait_until_done(&id).await;

    let copied = studio.queue.duplicate_batch(&id).unwrap();

    let copy = studio.batch(&copied.batch_id);
    assert_eq!(copy.status, BatchStatus::Draft);
    assert!(copy.prompts.is_empty());
    assert_eq!(copy.settings, studio.batch(&id).settings);
}

#[tokio::test(start_paused = true)]
async fn batch_that_does_not_exist_cannot_be_copied() {
    let studio = Studio::new();

    let error = studio.queue.duplicate_batch("missing").unwrap_err();

    assert_eq!(error.kind, ErrorKind::NotFound);
    assert!(studio.queue.snapshot().batches.is_empty());
}

#[tokio::test(start_paused = true)]
async fn image_that_does_not_exist_is_not_found() {
    let studio = Studio::new();
    for error in [
        studio.queue.redraw_image("missing").unwrap_err(),
        studio.queue.restore_settings("missing").unwrap_err(),
    ] {
        assert_eq!(error.kind, ErrorKind::NotFound);
    }
}
