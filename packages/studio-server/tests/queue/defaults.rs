use std::fs;

use studio_server::batch::queue::{ErrorKind, Work};
use studio_server::batch::{
    BatchContent, BatchSettings, BatchStatus, ImageSettings, PromptMode, Seed, Upscale,
};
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

/// Cancels before the worker runs, so that no job is left over.
fn submit(studio: &Studio, id: &str, work: Work) {
    studio.queue.submit_batch(id, work, None).unwrap();
    studio.queue.cancel_batch(id).unwrap();
}

/// What a new batch gets after this batch was submitted.
fn expected_of(studio: &Studio, id: &str) -> ImageSettings {
    ImageSettings {
        lora_seed: Seed::Random,
        sampling_seed: Seed::Random,
        ..studio.batch(id).settings.image
    }
}

fn remembered_settings(studio: &Studio) -> ImageSettings {
    let id = changed_batch(studio);
    submit(studio, &id, Work::Images);
    expected_of(studio, &id)
}

/// A new batch whose base no submission has changed.
fn unchanged_direct_batch(studio: &Studio) -> String {
    let id = studio.queue.create_batch().unwrap();
    studio
        .edit(&id, |settings| {
            settings.prompt_mode = PromptMode::Direct;
            settings.user_prompt = "a mountain lake".to_string();
        })
        .unwrap();
    id
}

#[tokio::test(start_paused = true)]
async fn ac_64_submitting_for_prompts_remembers_the_base() {
    let studio = Studio::new();
    let from_config = new_settings(&studio);
    let id = changed_batch(&studio);

    submit(&studio, &id, Work::Prompts);
    let expected = expected_of(&studio, &id);
    let studio = studio.restart();
    let id = studio.queue.create_batch().unwrap();

    let batch = studio.batch(&id);
    assert_eq!(batch.status, BatchStatus::Draft);
    assert!(batch.prompts.is_empty());
    assert_eq!(
        batch.settings,
        BatchSettings {
            image: expected,
            ..from_config
        }
    );
}

#[tokio::test(start_paused = true)]
async fn ac_64_drawing_directly_remembers_the_base() {
    let studio = Studio::new();
    let from_config = new_settings(&studio);
    let id = studio.direct_draft(|settings| settings.image.width = 512);

    submit(&studio, &id, Work::Images);
    let expected = expected_of(&studio, &id);
    let studio = studio.restart();

    assert_eq!(
        new_settings(&studio),
        BatchSettings {
            image: expected,
            ..from_config
        }
    );
}

#[tokio::test(start_paused = true)]
async fn fixed_seeds_are_not_remembered() {
    let studio = Studio::new();
    let id = unchanged_direct_batch(&studio);
    studio
        .edit(&id, |settings| {
            settings.image.lora_seed = fixed(2);
            settings.image.sampling_seed = fixed(3);
        })
        .unwrap();

    submit(&studio, &id, Work::Images);

    assert!(!studio.data_dir().join("new-batch.json").exists());
}

#[tokio::test(start_paused = true)]
async fn fixed_seeds_of_an_existing_file_are_random_in_a_new_batch() {
    let studio = Studio::new();
    remembered_settings(&studio);
    studio.replace_in_files(
        "",
        "\"samplingSeed\": {\n    \"mode\": \"random\"\n  }",
        "\"samplingSeed\": { \"mode\": \"fixed\", \"value\": \"3\" }",
    );
    let text = fs::read_to_string(studio.data_dir().join("new-batch.json")).unwrap();
    assert!(text.contains("fixed"), "{text}");

    let studio = studio.restart();

    assert_eq!(new_settings(&studio).image.sampling_seed, Seed::Random);
}

#[tokio::test(start_paused = true)]
async fn no_file_is_written_when_nothing_differs() {
    let studio = Studio::new();
    let id = unchanged_direct_batch(&studio);

    submit(&studio, &id, Work::Images);

    assert!(!studio.data_dir().join("new-batch.json").exists());
}

#[tokio::test(start_paused = true)]
async fn ac_65_clearing_the_data_keeps_the_defaults() {
    let studio = Studio::new();
    let remembered = remembered_settings(&studio);

    mark_for_clearing(&studio.data_dir()).unwrap();
    clear(&studio.data_dir(), true).unwrap();
    let studio = studio.restart();

    assert!(studio.queue.snapshot().batches.is_empty());
    assert_eq!(new_settings(&studio).image, remembered);
}

#[tokio::test(start_paused = true)]
async fn ac_66_deleted_menu_is_not_in_a_new_batch() {
    let studio = Studio::new();
    let mut expected = remembered_settings(&studio);
    let deleted = expected.second_stage.stage.menu_ids.remove(0);

    studio.queue.delete_menu(&deleted).unwrap();

    assert_eq!(new_settings(&studio).image, expected);
}

#[tokio::test(start_paused = true)]
async fn ac_66_removed_model_set_is_replaced_by_the_first_one() {
    let studio = Studio::new();
    let mut expected = remembered_settings(&studio);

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
async fn ac_67_refused_submission_keeps_the_defaults() {
    let studio = Studio::new();
    let remembered = remembered_settings(&studio);
    let missing = studio.menu(&[(INK, 1.0)]);
    fs::remove_file(studio.folder.path().join("loras").join(INK)).unwrap();
    let id = studio.direct_draft(|settings| settings.image.first_stage.menu_ids = vec![missing]);

    let error = studio
        .queue
        .submit_batch(&id, Work::Images, None)
        .unwrap_err();

    assert_eq!(error.kind, ErrorKind::Invalid, "{error}");
    assert_eq!(new_settings(&studio).image, remembered);
}

#[tokio::test(start_paused = true)]
async fn ac_67_another_round_of_a_done_batch_keeps_the_defaults() {
    let studio = Studio::new();
    let done = studio.review_batch(&["a lake"]);
    studio.drawn_image(&done).await;
    let remembered = remembered_settings(&studio);

    studio.drawn_image(&done).await;

    assert_eq!(new_settings(&studio).image, remembered);
}

#[tokio::test(start_paused = true)]
async fn unusable_base_is_not_remembered_when_each_prompt_has_its_own_settings() {
    let studio = Studio::new();
    let id = studio.review_batch(&["a lake"]);
    let remembered = new_settings(&studio).image;
    let batch = studio.batch(&id);
    let (mut settings, mut prompts) = (batch.settings, batch.prompts);
    prompts[0].settings = Some(settings.image.clone());
    settings.image.second_stage.enabled = true;
    settings.image.second_stage.stage.model_set_id = "other".to_string();
    let content = BatchContent { prompts, settings };
    studio.queue.save_batch(&id, content).unwrap();

    submit(&studio, &id, Work::Images);

    assert_eq!(new_settings(&studio).image, remembered);
}

#[tokio::test(start_paused = true)]
async fn failed_write_does_not_fail_the_submission() {
    let studio = Studio::new();
    let from_config = new_settings(&studio);
    fs::create_dir(studio.data_dir().join("new-batch.json")).unwrap();
    let id = studio.direct_draft(|settings| settings.image.width = 512);

    studio.submit_images(&id);

    assert!(matches!(studio.status(&id), BatchStatus::Queued { .. }));
    assert_eq!(new_settings(&studio), from_config);
}

#[tokio::test(start_paused = true)]
async fn unreadable_defaults_stay_until_a_submission_differs() {
    let studio = Studio::new();
    let from_config = new_settings(&studio);
    let path = studio.data_dir().join("new-batch.json");
    for broken in ["broken", "{ \"version\": 1 }", "{ \"version\": 99 }"] {
        fs::write(&path, broken).unwrap();
        let studio = studio.restart();

        assert_eq!(new_settings(&studio), from_config);
        let unchanged = unchanged_direct_batch(&studio);
        submit(&studio, &unchanged, Work::Images);
        assert_eq!(fs::read_to_string(&path).unwrap(), broken);

        let remembered = remembered_settings(&studio);
        assert_eq!(new_settings(&studio.restart()).image, remembered);
    }
}
