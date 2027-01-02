use std::fs;

use studio_server::batch::queue::ErrorKind;
use studio_server::batch::{BatchSettings, BatchStatus, ImageSettings, Upscale};
use studio_server::store::{clear, mark_for_clearing};

use crate::support::{DUSK, INK, MIST, Studio, fixed};

/// A batch in review whose settings all differ from those of the config file.
fn changed_batch(studio: &Studio) -> String {
    let [first, second] = [MIST, DUSK].map(|lora| studio.menu(&[(lora, 0.7)]));
    let reference = studio
        .queue
        .save_reference("lake.png", b"\x89PNG\r\n\x1a\n");
    let id = studio.review_batch(&["a lake at dawn"]);
    studio
        .edit(&id, |settings| {
            settings.system_prompt = "one sentence".to_string();
            settings.reference = Some(reference.unwrap());
            settings.prompt_count = 9;
            settings.dynamic_prompts = true;
            settings.dynamic_seed = fixed(1);
            let image = &mut settings.image;
            image.first_stage.model_set_id = "two".to_string();
            image.first_stage.menu_ids = vec![first];
            image.first_stage.steps = 9;
            image.first_stage.cfg = 1.5;
            image.first_stage.sampler = "heun".to_string();
            image.second_stage.enabled = true;
            image.second_stage.stage.model_set_id = "one".to_string();
            image.second_stage.stage.menu_ids = vec![second];
            image.second_stage.stage.steps = 7;
            image.second_stage.upscale = Upscale::OneAndAHalf;
            image.second_stage.denoise = 0.4;
            image.lora_seed = fixed(2);
            image.negative_prompt = "blurry".to_string();
            image.width = 1024;
            image.height = 1280;
            image.sampling_seed = fixed(3);
            image.images_per_prompt = 2;
        })
        .unwrap();
    id
}

fn new_settings(studio: &Studio) -> BatchSettings {
    let id = studio.queue.create_batch().unwrap();
    studio.batch(&id).settings
}

fn saved_image_settings(studio: &Studio) -> ImageSettings {
    let id = changed_batch(studio);
    studio.queue.save_as_defaults(&id).unwrap();
    studio.batch(&id).settings.image
}

#[tokio::test(start_paused = true)]
async fn ac_64_new_batch_has_the_saved_image_settings_after_a_restart() {
    let studio = Studio::new();
    let from_config = new_settings(&studio);
    let saved = saved_image_settings(&studio);

    let studio = studio.restart();
    let id = studio.queue.create_batch().unwrap();

    let batch = studio.batch(&id);
    assert_eq!(batch.status, BatchStatus::Draft);
    assert!(batch.prompts.is_empty());
    assert_eq!(
        batch.settings,
        BatchSettings {
            image: saved,
            ..from_config
        }
    );
}

#[tokio::test(start_paused = true)]
async fn ac_65_clearing_the_data_keeps_the_defaults() {
    let studio = Studio::new();
    let saved = saved_image_settings(&studio);

    mark_for_clearing(&studio.data_dir()).unwrap();
    clear(&studio.data_dir(), true).unwrap();
    let studio = studio.restart();

    assert!(studio.queue.snapshot().batches.is_empty());
    assert_eq!(new_settings(&studio).image, saved);
}

#[tokio::test(start_paused = true)]
async fn ac_66_deleted_menu_is_not_in_a_new_batch() {
    let studio = Studio::new();
    let mut expected = saved_image_settings(&studio);
    let deleted = expected.second_stage.stage.menu_ids.remove(0);

    studio.queue.delete_menu(&deleted).unwrap();

    assert_eq!(new_settings(&studio).image, expected);
}

#[tokio::test(start_paused = true)]
async fn ac_66_removed_model_set_is_replaced_by_the_first_one() {
    let studio = Studio::new();
    let mut expected = saved_image_settings(&studio);

    let studio = studio.restart_with(|config| {
        config.model_sets.retain(|set| set.id != "two");
        let defaults = &mut config.model_sets[0].defaults;
        (defaults.width, defaults.height) = (640, 512);
        (defaults.steps, defaults.cfg) = (12, 2.5);
    });

    let first_stage = &mut expected.first_stage;
    first_stage.model_set_id = "one".to_string();
    (first_stage.steps, first_stage.cfg) = (12, 2.5);
    first_stage.sampler = "euler".to_string();
    (expected.width, expected.height) = (640, 512);
    assert_eq!(new_settings(&studio).image, expected);
}

#[tokio::test(start_paused = true)]
async fn defaults_can_be_saved_while_the_batch_is_drawn() {
    let studio = Studio::new();
    let menu = studio.menu(&[(INK, 1.0)]);
    let id = studio.direct_draft(|settings| settings.image.first_stage.menu_ids = vec![menu]);
    studio.clients.hold();
    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;

    studio.queue.save_as_defaults(&id).unwrap();

    let settings = studio.batch(&id).settings.image;
    assert_eq!(new_settings(&studio).image, settings);
}

#[tokio::test(start_paused = true)]
async fn numbers_outside_their_range_do_not_become_the_defaults() {
    let studio = Studio::new();
    let id = studio.direct_draft(|settings| settings.image.width = 512);
    studio.replace_in_files("batches", "\"width\": 512", "\"width\": 777");
    let studio = studio.restart();

    let error = studio.queue.save_as_defaults(&id).unwrap_err();

    assert_eq!(error.kind, ErrorKind::Invalid);
    assert!(error.message.starts_with("寬要是 256 到 2048"), "{error}");
    assert!(!studio.data_dir().join("new-batch.json").exists());
}

#[tokio::test(start_paused = true)]
async fn unreadable_defaults_stay_until_the_user_saves_again() {
    let studio = Studio::new();
    let from_config = new_settings(&studio);
    let path = studio.data_dir().join("new-batch.json");
    for broken in ["broken", "{ \"version\": 1 }", "{ \"version\": 99 }"] {
        fs::write(&path, broken).unwrap();
        let studio = studio.restart();

        assert_eq!(new_settings(&studio), from_config);
        assert_eq!(fs::read_to_string(&path).unwrap(), broken);

        let saved = saved_image_settings(&studio);
        assert_eq!(new_settings(&studio.restart()).image, saved);
    }
}
