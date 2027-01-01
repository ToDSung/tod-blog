use studio_server::batch::queue::ErrorKind;
use studio_server::batch::{BatchStatus, PromptMode, Seed};

use crate::support::{DUSK, INK, MIST, Studio, menu_content};

/// Two stages with a menu for each, and two images.
async fn drawn_batch(studio: &Studio) -> (String, [String; 2]) {
    let menus = [MIST, DUSK].map(|lora| studio.menu(&[(lora, 0.7)]));
    let id = studio.direct_draft(|settings| {
        settings.user_prompt = "a {lake|valley}".to_string();
        settings.dynamic_prompts = true;
        settings.images_per_prompt = 2;
        settings.first_stage.menu_ids = vec![menus[0].clone()];
        settings.first_stage.steps = 7;
        settings.second_stage.enabled = true;
        settings.second_stage.denoise = 0.4;
        settings.second_stage.stage.menu_ids = vec![menus[1].clone()];
    });
    studio.drawn_image(&id).await;
    (id, menus)
}

#[tokio::test(start_paused = true)]
async fn ac_36_redraw_uses_the_record_and_not_the_changed_menu() {
    let studio = Studio::new();
    let (original, menus) = drawn_batch(&studio).await;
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
    let (original, _) = drawn_batch(&studio).await;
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
    let studio = Studio::new();
    let (original, menus) = drawn_batch(&studio).await;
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
    let (sampling, lora) = (record.sampling_seed, record.lora_seed);
    assert_eq!(settings.sampling_seed, Seed::Fixed { value: sampling });
    assert_eq!(settings.lora_seed, Seed::Fixed { value: lora });
    assert_eq!(settings.images_per_prompt, 2);
    assert_eq!(settings.first_stage.steps, 7);
    assert_eq!(settings.first_stage.menu_ids, [menus[0].clone()]);
    assert!(settings.second_stage.enabled);
    assert_eq!(settings.second_stage.denoise, 0.4);
    assert!(settings.second_stage.stage.menu_ids.is_empty());
    // The name from the copy in the batch, because the menu is gone.
    assert_eq!(restored.deleted_menu_names, ["新選單"]);

    studio.submit_images(&restored.batch_id);
    studio.wait_until_done(&restored.batch_id).await;
    let first = &studio.batch(&restored.batch_id).images[0].record;
    assert_eq!(first.sampling_seed, sampling);
    assert_eq!(first.first_stage.loras, record.first_stage.loras);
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
