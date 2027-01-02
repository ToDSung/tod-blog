//! Own settings for one prompt, and several rounds of images in one batch (FR-11).

use std::fs;

use studio_server::batch::queue::{ErrorKind, QueueError, Work};
use studio_server::batch::{
    BatchContent, BatchImage, BatchStatus, BatchView, ImageSettings, Prompt, PromptMode, Round,
    RoundGroup,
};
use studio_server::engine::Engine;

use crate::prepared::exclude_light;
use crate::support::{DUSK, INK, MIST, Studio, fixed};

fn edit_prompts(
    studio: &Studio,
    id: &str,
    change: impl FnOnce(&mut Vec<Prompt>),
) -> Result<(), QueueError> {
    let BatchView {
        mut prompts,
        settings,
        ..
    } = studio.batch(id);
    change(&mut prompts);
    studio
        .queue
        .save_batch(id, BatchContent { prompts, settings })
}

/// Gives the prompt its own copy of the settings of the batch, with this change.
fn set_own(studio: &Studio, id: &str, index: usize, change: impl FnOnce(&mut ImageSettings)) {
    let mut own = studio.batch(id).settings.image;
    change(&mut own);
    edit_prompts(studio, id, |prompts| prompts[index].settings = Some(own)).unwrap();
}

fn submit_only(studio: &Studio, id: &str, prompt_id: &str) -> Result<(), QueueError> {
    let prompt_ids = [prompt_id.to_string()];
    studio
        .queue
        .submit_batch(id, Work::Images, Some(&prompt_ids))
}

/// The prompt and the round of each image, in the order of the snapshot.
fn places(images: &[BatchImage]) -> Vec<(&str, u32)> {
    images
        .iter()
        .map(|image| (image.prompt_id.as_deref().unwrap(), image.round))
        .collect()
}

fn round(number: u32, groups: &[(&str, u32)]) -> Option<Round> {
    let groups = groups.iter().map(|(id, image_count)| RoundGroup {
        prompt_id: Some(id.to_string()),
        image_count: *image_count,
    });
    Some(Round {
        number,
        groups: groups.collect(),
    })
}

/// Two prompts with one image each, and a fixed seed.
async fn done_batch(studio: &Studio) -> String {
    let id = studio.review_batch(&["a lake", "a valley"]);
    let edited = studio.edit(&id, |settings| settings.image.sampling_seed = fixed(40));
    edited.unwrap();
    studio.drawn_image(&id).await;
    id
}

#[tokio::test(start_paused = true)]
async fn ac_68_every_image_uses_the_settings_of_its_prompt() {
    let studio = Studio::new();
    let [mist, dusk, ink] = [MIST, DUSK, INK].map(|lora| studio.menu(&[(lora, 0.5)]));
    let id = studio.review_batch(&["a lake", "a valley"]);
    studio
        .edit(&id, |settings| {
            settings.image.first_stage.menu_ids = vec![mist.clone()];
        })
        .unwrap();
    set_own(&studio, &id, 1, |own| {
        own.first_stage.model_set_id = "two".to_string();
        own.first_stage.menu_ids = vec![dusk.clone()];
        own.second_stage.enabled = true;
        own.second_stage.stage.model_set_id = "one".to_string();
        own.second_stage.stage.menu_ids = vec![ink.clone()];
        own.width = 512;
        own.images_per_prompt = 2;
    });

    studio.drawn_image(&id).await;

    let batch = studio.batch(&id);
    let menus = batch.applied_menus.as_ref().unwrap();
    let menu_ids: Vec<&str> = menus.iter().map(|menu| &menu.id[..]).collect();
    assert_eq!(menu_ids, [mist, dusk, ink]);
    assert_eq!(batch.round, round(1, &[("prompt-0", 1), ("prompt-1", 2)]));
    let expected = [("prompt-0", 1), ("prompt-1", 1), ("prompt-1", 1)];
    assert_eq!(places(&batch.images), expected);

    let jobs = studio.clients.jobs();
    assert_eq!(jobs.len(), 3);
    for (index, (job, image)) in jobs.iter().zip(&batch.images).enumerate() {
        let is_own = index > 0;
        let (text, set, lora, width) = if is_own {
            ("a valley", "two", DUSK, 512)
        } else {
            ("a lake", "one", MIST, 768)
        };
        let record = &image.record;
        assert_eq!((&job.prompt[..], job.width), (text, width));
        assert_eq!((&record.prompt[..], record.width), (text, width));
        let model = format!("{set}.safetensors");
        assert_eq!(job.first_stage.diffusion_model, model);
        assert_eq!(record.first_stage.model_set_id, set);
        assert_eq!(job.first_stage.loras.len(), 1);
        assert_eq!(job.first_stage.loras[0].lora, lora);
        assert_eq!(*job.first_stage.loras, record.first_stage.loras);
        assert_eq!(job.second_stage.is_some(), is_own);
        if let Some(second) = &job.second_stage {
            assert_eq!(second.stage.loras.len(), 1);
            assert_eq!(second.stage.loras[0].lora, INK);
        }
    }
}

#[tokio::test(start_paused = true)]
async fn ac_69_changed_base_does_not_reach_a_prompt_with_its_own_settings() {
    let studio = Studio::new();
    let id = studio.review_batch(&["a lake", "a valley"]);
    set_own(&studio, &id, 1, |_| {});
    let own = studio.batch(&id).prompts[1].settings.clone();

    studio
        .edit(&id, |settings| {
            settings.image.width = 512;
            settings.image.first_stage.steps = 9;
        })
        .unwrap();

    let studio = studio.restart();
    assert_eq!(studio.batch(&id).prompts[0].settings, None);
    assert_eq!(studio.batch(&id).prompts[1].settings, own);
    studio.drawn_image(&id).await;
    let jobs = studio.clients.jobs().into_iter();
    let sent: Vec<(u32, u32)> = jobs.map(|job| (job.width, job.first_stage.steps)).collect();
    assert_eq!(sent, [(512, 9), (768, 5)]);
}

fn generate_draft(studio: &Studio, draws_by_itself: bool) -> String {
    studio.direct_draft(|settings| {
        settings.prompt_mode = PromptMode::Generate;
        settings.prompt_count = 2;
        settings.draw_after_prompts = draws_by_itself;
    })
}

fn submit_prompts(studio: &Studio, id: &str) -> Result<(), QueueError> {
    studio.queue.submit_batch(id, Work::Prompts, None)
}

#[tokio::test(start_paused = true)]
async fn ac_70_switch_goes_on_to_the_images_before_the_next_batch() {
    let studio = Studio::new();
    studio.clients.hold();
    let menu = studio.menu(&[(MIST, 1.0)]);
    let id = generate_draft(&studio, true);
    let edited = studio.edit(&id, |settings| {
        settings.image.first_stage.menu_ids = vec![menu.clone()];
        settings.image.images_per_prompt = 2;
    });
    edited.unwrap();
    submit_prompts(&studio, &id).unwrap();
    let next = studio.direct_draft(|settings| settings.user_prompt = "a river".to_string());
    studio.submit_images(&next);
    studio.queue.delete_menu(&menu).unwrap();
    studio.clients.release(7);

    studio.wait_until_done(&next).await;

    let batch = studio.batch(&id);
    assert_eq!(batch.status, BatchStatus::Done);
    assert_eq!(batch.images.len(), 4);
    let engines = [Engine::Basalt, Engine::ComfyUi];
    assert_eq!(studio.started_engines(), engines);
    let jobs = studio.clients.jobs();
    assert_eq!(jobs[4].prompt, "a river");
    // The copy of the menu is as old as the submission.
    assert_eq!(jobs[0].first_stage.loras[0].lora, MIST);
}

#[tokio::test(start_paused = true)]
async fn ac_70_without_the_switch_the_batch_waits_for_the_user() {
    let studio = Studio::new();
    let id = generate_draft(&studio, false);

    submit_prompts(&studio, &id).unwrap();
    studio.wait_until_review(&id).await;
    studio.recover(30).await;

    assert_eq!(studio.status(&id), BatchStatus::Review);
    assert_eq!(studio.batch(&id).round, None);
    assert!(studio.clients.jobs().is_empty());
    assert_eq!(studio.started_engines(), [Engine::Basalt]);
}

#[tokio::test(start_paused = true)]
async fn regenerated_prompt_never_starts_the_images() {
    let studio = Studio::new();
    let id = studio.review_batch(&["a lake", "a valley"]);
    let edited = studio.edit(&id, |settings| settings.draw_after_prompts = true);
    edited.unwrap();

    studio.queue.regenerate_prompt(&id, "prompt-1").unwrap();
    studio.wait_until_review(&id).await;
    studio.recover(30).await;

    assert_eq!(studio.status(&id), BatchStatus::Review);
    assert!(studio.clients.jobs().is_empty());
}

#[tokio::test(start_paused = true)]
async fn cancel_before_the_first_image_drops_the_copied_menus() {
    let studio = Studio::new();
    studio.clients.hold();
    let menu = studio.menu(&[(MIST, 1.0)]);
    for (permits, expected) in [(0, BatchStatus::Draft), (2, BatchStatus::Review)] {
        let id = generate_draft(&studio, true);
        let edited = studio.edit(&id, |settings| {
            settings.image.first_stage.menu_ids = vec![menu.clone()];
        });
        edited.unwrap();
        let prompts = studio.clients.prompts().len();
        submit_prompts(&studio, &id).unwrap();
        studio.wait_for_prompts(prompts + 1).await;
        studio.clients.release(permits);
        if permits > 0 {
            studio.wait_for_jobs(1).await;
        }
        assert!(studio.batch(&id).applied_menus.is_some());

        studio.queue.cancel_batch(&id).unwrap();

        let batch = studio.batch(&id);
        assert_eq!(batch.status, expected);
        assert_eq!(batch.prompts.len(), permits);
        assert_eq!((batch.applied_menus, batch.round), (None, None));
    }
}

#[tokio::test(start_paused = true)]
async fn interrupted_prompts_still_go_on_to_the_images() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = generate_draft(&studio, true);
    submit_prompts(&studio, &id).unwrap();
    studio.clients.release(1);
    studio.wait_for_prompts(2).await;
    let studio = studio.restart();

    studio.queue.resume_batch(&id).unwrap();
    studio.wait_until_done(&id).await;

    assert_eq!(studio.clients.prompts().len(), 1);
    assert_eq!(studio.batch(&id).images.len(), 2);
}

#[tokio::test(start_paused = true)]
async fn ac_71_switch_checks_the_loras_before_the_prompts() {
    let studio = Studio::new();
    let menu = studio.menu(&[(MIST, 1.0)]);
    let id = generate_draft(&studio, true);
    let edited = studio.edit(&id, |settings| {
        settings.image.first_stage.menu_ids = vec![menu];
    });
    edited.unwrap();
    fs::remove_file(studio.folder.path().join("loras").join(MIST)).unwrap();
    let before = studio.batch(&id);

    let error = submit_prompts(&studio, &id).unwrap_err();

    assert_eq!(error.kind, ErrorKind::Invalid);
    assert_eq!(error.message, format!("缺少 LoRA 檔案：{MIST}。"));
    studio.recover(30).await;
    assert_eq!(studio.batch(&id), before);
    assert!(studio.clients.prompts().is_empty());
    assert!(studio.started_engines().is_empty());

    studio
        .edit(&id, |settings| settings.draw_after_prompts = false)
        .unwrap();
    submit_prompts(&studio, &id).unwrap();
    studio.wait_until_review(&id).await;
}

#[tokio::test(start_paused = true)]
async fn ac_72_one_changed_prompt_is_drawn_again_behind_the_other_images() {
    let studio = Studio::new();
    let id = done_batch(&studio).await;
    let before = studio.batch(&id).images;

    set_own(&studio, &id, 0, |own| {
        own.first_stage.steps = 9;
        own.images_per_prompt = 2;
    });
    submit_only(&studio, &id, "prompt-0").unwrap();
    studio.wait_until_done(&id).await;

    for studio in [&studio, &studio.restart()] {
        let batch = studio.batch(&id);
        assert_eq!(batch.round, round(2, &[("prompt-0", 2)]));
        assert_eq!(batch.images[..2], before);
        assert_eq!(places(&batch.images[2..]), [("prompt-0", 2); 2]);
        let new = batch.images[2..].iter().map(|image| &image.record);
        let new: Vec<_> = new
            .map(|record| (record.sampling_seed.get(), record.first_stage.steps))
            .collect();
        assert_eq!(new, [(40, 9), (41, 9)]);
    }
    assert_eq!(before[0].record.sampling_seed.get(), 40);
    assert_eq!(studio.clients.jobs().len(), 4);
}

#[tokio::test(start_paused = true)]
async fn ac_73_deleted_image_is_not_drawn_in_the_next_round() {
    let studio = Studio::new();
    let id = done_batch(&studio).await;
    let images = studio.batch(&id).images;
    studio.queue.delete_image(&images[0].id).unwrap();

    studio.submit_images(&id);
    studio.wait_until_done(&id).await;

    let batch = studio.batch(&id);
    let expected = [("prompt-1", 1), ("prompt-0", 2), ("prompt-1", 2)];
    assert_eq!(places(&batch.images), expected);
    assert_eq!(batch.images[0], images[1]);
    assert_eq!(studio.clients.jobs().len(), 4);
}

/// The first image of the second round is finished, and the second one is being drawn.
async fn half_drawn_second_round(studio: &Studio) -> String {
    let id = done_batch(studio).await;
    studio.clients.hold();
    studio.submit_images(&id);
    studio.clients.release(1);
    studio.wait_for_jobs(4).await;
    id
}

#[tokio::test(start_paused = true)]
async fn ac_74_cancelled_round_keeps_all_finished_images() {
    let studio = Studio::new();
    let id = half_drawn_second_round(&studio).await;
    studio.queue.cancel_batch(&id).unwrap();
    assert_eq!(studio.status(&id), BatchStatus::Cancelled);
    let expected = [("prompt-0", 1), ("prompt-1", 1), ("prompt-0", 2)];
    assert_eq!(places(&studio.batch(&id).images), expected);

    // Also before the first image of a round.
    studio.submit_images(&id);
    studio.wait_for_jobs(5).await;
    studio.queue.cancel_batch(&id).unwrap();

    assert_eq!(studio.status(&id), BatchStatus::Cancelled);
    assert_eq!(places(&studio.batch(&id).images), expected);
}

#[tokio::test(start_paused = true)]
async fn ac_74_resumed_round_draws_only_what_it_still_lacks() {
    let studio = Studio::new();
    let id = half_drawn_second_round(&studio).await;
    let before = studio.batch(&id).images;
    let studio = studio.restart();

    studio.queue.resume_batch(&id).unwrap();
    studio.wait_until_done(&id).await;

    let jobs = studio.clients.jobs();
    assert_eq!(jobs.len(), 1);
    assert_eq!(jobs[0].prompt, "a valley");
    let images = studio.batch(&id).images;
    assert_eq!(images[..3], before);
    assert_eq!(places(&images[3..]), [("prompt-1", 2)]);
}

#[tokio::test(start_paused = true)]
async fn ac_75_refusal_names_the_prompt_whose_settings_are_wrong() {
    let studio = Studio::new();
    let menu = studio.menu(&[(DUSK, 1.0)]);
    let id = studio.review_batch(&["a lake", "a valley"]);
    let studio = studio.restart_with(exclude_light);
    let refuse = |reason: &str, change: &dyn Fn(&mut ImageSettings)| {
        set_own(&studio, &id, 1, change);
        let before = studio.batch(&id);
        for result in [
            studio.queue.submit_batch(&id, Work::Images, None),
            submit_only(&studio, &id, "prompt-1"),
        ] {
            let error = result.unwrap_err();
            assert_eq!(error.kind, ErrorKind::Invalid);
            assert!(error.message.starts_with("第 2 則："), "{error}");
            assert!(error.message.contains(reason), "{error}");
        }
        assert_eq!(studio.batch(&id), before);
    };

    refuse("排除的資料夾", &|own| {
        own.first_stage.menu_ids = vec![menu.clone()];
    });
    refuse("排除的資料夾", &|own| {
        own.second_stage.enabled = true;
        own.second_stage.stage.menu_ids = vec![menu.clone()];
    });
    refuse("不能和第一段", &|own| {
        own.second_stage.enabled = true;
        own.second_stage.stage.model_set_id = "other".to_string();
    });
    refuse("超過上限", &|own| {
        own.second_stage.enabled = true;
        (own.width, own.height) = (2048, 2048);
    });

    studio.recover(30).await;
    assert!(studio.clients.jobs().is_empty());
    assert!(studio.started_engines().is_empty());
    // Only what this round draws is checked.
    submit_only(&studio, &id, "prompt-0").unwrap();
    studio.wait_until_done(&id).await;
}

#[tokio::test(start_paused = true)]
async fn ac_75_excluded_lora_of_a_prompt_refuses_resume_and_redraw() {
    let studio = Studio::new();
    let menu = studio.menu(&[(DUSK, 1.0)]);
    let id = studio.review_batch(&["a lake", "a valley"]);
    set_own(&studio, &id, 1, |own| {
        own.first_stage.menu_ids = vec![menu];
        own.images_per_prompt = 2;
    });
    studio.clients.hold();
    studio.submit_images(&id);
    studio.clients.release(2);
    studio.wait_for_jobs(3).await;
    let studio = studio.restart_with(exclude_light);

    let error = studio.queue.resume_batch(&id).unwrap_err();
    assert_eq!(error.kind, ErrorKind::Invalid);
    assert!(error.message.starts_with("第 2 則："), "{error}");
    assert!(error.message.contains("排除的資料夾"), "{error}");
    let image = studio.batch(&id).images[1].id.clone();
    let error = studio.queue.redraw_image(&image).unwrap_err();
    assert!(error.message.contains("排除的資料夾"), "{error}");
    assert!(studio.clients.jobs().is_empty());
}

#[tokio::test(start_paused = true)]
async fn numbers_of_every_prompt_are_checked_before_they_are_saved() {
    let studio = Studio::new();
    let id = studio.review_batch(&["a lake", "a valley"]);
    let before = studio.batch(&id);
    let mut own = before.settings.image.clone();
    own.width = 777;

    let error = edit_prompts(&studio, &id, |prompts| prompts[1].settings = Some(own)).unwrap_err();

    assert_eq!(error.kind, ErrorKind::Invalid);
    assert!(error.message.starts_with("第 2 則：寬要是"), "{error}");
    assert_eq!(studio.batch(&id), before);
}

#[tokio::test(start_paused = true)]
async fn ac_77_deleted_menu_is_removed_from_the_settings_of_a_prompt() {
    let studio = Studio::new();
    let [deleted, kept] = [MIST, INK].map(|lora| studio.menu(&[(lora, 1.0)]));
    let id = studio.review_batch(&["a lake", "a valley"]);
    set_own(&studio, &id, 1, |own| {
        own.first_stage.menu_ids = vec![deleted.clone(), kept.clone()];
        own.second_stage.stage.menu_ids = vec![deleted.clone()];
        own.width = 512;
    });
    let mut expected = studio.batch(&id);

    studio.queue.delete_menu(&deleted).unwrap();

    let own = expected.prompts[1].settings.as_mut().unwrap();
    own.first_stage.menu_ids = vec![kept];
    own.second_stage.stage.menu_ids = Vec::new();
    assert_eq!(studio.batch(&id), expected);
    assert_eq!(studio.restart().batch(&id), expected);
}

#[tokio::test(start_paused = true)]
async fn next_round_uses_the_menus_as_they_are_then() {
    let studio = Studio::new();
    let [deleted, kept] = [MIST, INK].map(|lora| studio.menu(&[(lora, 1.0)]));
    let id = studio.review_batch(&["a lake"]);
    let edited = studio.edit(&id, |settings| {
        settings.image.first_stage.menu_ids = vec![deleted.clone(), kept];
    });
    edited.unwrap();
    studio.drawn_image(&id).await;
    studio.queue.delete_menu(&deleted).unwrap();

    studio.submit_images(&id);
    studio.wait_until_done(&id).await;

    let jobs = studio.clients.jobs().into_iter();
    let counts: Vec<usize> = jobs.map(|job| job.first_stage.loras.len()).collect();
    assert_eq!(counts, [2, 1]);
}

#[tokio::test(start_paused = true)]
async fn finished_batch_keeps_its_base_settings() {
    let studio = Studio::new();
    let id = done_batch(&studio).await;
    let direct = studio.direct_draft(|_| {});
    studio.drawn_image(&direct).await;
    let before = studio.queue.snapshot();

    for error in [
        studio
            .edit(&id, |settings| settings.image.width = 512)
            .unwrap_err(),
        studio
            .edit(&id, |settings| settings.draw_after_prompts = true)
            .unwrap_err(),
        studio.edit(&direct, |_| {}).unwrap_err(),
        submit_prompts(&studio, &id).unwrap_err(),
        studio
            .queue
            .submit_batch(&direct, Work::Images, None)
            .unwrap_err(),
        studio.queue.regenerate_prompt(&id, "prompt-0").unwrap_err(),
    ] {
        assert_eq!(error.kind, ErrorKind::Conflict, "{error}");
    }
    assert_eq!(studio.queue.snapshot(), before);
}

#[tokio::test(start_paused = true)]
async fn images_outlive_the_prompts_that_drew_them() {
    let studio = Studio::new();
    let id = done_batch(&studio).await;
    let before = studio.batch(&id).images;

    edit_prompts(&studio, &id, |prompts| {
        prompts.remove(0);
        prompts[0].text = "a canyon".to_string();
        prompts.push(Prompt {
            id: "added".to_string(),
            text: "a beach".to_string(),
            settings: None,
        });
    })
    .unwrap();
    studio.submit_images(&id);
    studio.wait_until_done(&id).await;

    let images = studio.batch(&id).images;
    assert_eq!(images[..2], before);
    assert_eq!(places(&images[2..]), [("prompt-1", 2), ("added", 2)]);
    let jobs = studio.clients.jobs();
    let sent: Vec<&str> = jobs.iter().map(|job| &job.prompt[..]).collect();
    assert_eq!(sent, ["a lake", "a valley", "a canyon", "a beach"]);
}

/// FR-9.8 also holds after the prompt is gone and another round has replaced the menus.
#[tokio::test(start_paused = true)]
async fn redraw_and_restore_use_the_settings_of_the_image() {
    let studio = Studio::new();
    let [deleted, kept] = [MIST, DUSK].map(|lora| studio.menu(&[(lora, 0.7)]));
    studio.queue.rename_menu(&deleted, "morning").unwrap();
    let id = studio.review_batch(&["a lake", "a valley"]);
    set_own(&studio, &id, 1, |own| {
        own.first_stage.menu_ids = vec![deleted.clone(), kept.clone()];
        own.first_stage.steps = 9;
        own.images_per_prompt = 2;
    });
    studio.drawn_image(&id).await;
    let image = studio.batch(&id).images[1].clone();
    edit_prompts(&studio, &id, |prompts| prompts.truncate(1)).unwrap();
    studio.queue.delete_menu(&deleted).unwrap();
    studio.submit_images(&id);
    studio.wait_until_done(&id).await;
    let studio = studio.restart();

    let redrawn = studio.queue.redraw_image(&image.id).unwrap();
    studio.wait_until_done(&redrawn).await;
    let redrawn = studio.batch(&redrawn);
    assert_eq!(redrawn.images.len(), 1);
    assert_eq!(redrawn.images[0].record, image.record);

    for image in [&image.id, &redrawn.images[0].id] {
        let restored = studio.queue.restore_settings(image).unwrap();
        assert_eq!(restored.deleted_menu_names, ["morning"]);
        let settings = studio.batch(&restored.batch_id).settings.image;
        assert_eq!(settings.first_stage.menu_ids, std::slice::from_ref(&kept));
        assert_eq!(settings.first_stage.steps, 9);
    }
    let restored = studio.queue.restore_settings(&image.id).unwrap();
    let settings = studio.batch(&restored.batch_id).settings.image;
    assert_eq!(settings.images_per_prompt, 2);
}
