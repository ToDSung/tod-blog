use std::fs;

use studio_server::batch::queue::ErrorKind;
use studio_server::batch::{BatchStatus, ImageState, PromptMode, Seed, Stage};
use studio_server::clients::JobError;

use crate::support::{DUSK, INK, MIST, Studio, fixed, menu_content};

#[tokio::test(start_paused = true)]
async fn ac_34_cancelled_batch_keeps_its_images_and_sends_nothing_more() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|settings| settings.image.images_per_prompt = 4);
    studio.submit_images(&id);
    studio.clients.release(2);
    studio.wait_for_jobs(3).await;

    studio.queue.cancel_batch(&id).unwrap();

    assert_eq!(studio.status(&id), BatchStatus::Cancelled);
    studio.clients.release(10);
    studio.recover(30).await;
    assert_eq!(studio.clients.jobs().len(), 3);
    assert_eq!(studio.clients.cancelled_jobs(), 1);
    let images = studio.restart().batch(&id).images;
    assert_eq!(images.len(), 2);
    for image in images {
        assert_eq!(image.state, ImageState::Complete);
        let picture = studio.data_dir().join(format!("images/{}.png", image.id));
        assert!(picture.exists());
    }
}

#[tokio::test(start_paused = true)]
async fn ac_42_queued_batch_keeps_the_menus_of_its_submission() {
    let studio = Studio::new();
    studio.clients.hold();
    let first = studio.direct_draft(|_| {});
    studio.submit_images(&first);
    let menu = studio.menu(&[(MIST, 0.5)]);
    let id = studio.direct_draft(|settings| {
        settings.image.first_stage.menu_ids = vec![menu.clone()];
        settings.image.images_per_prompt = 2;
    });
    studio.submit_images(&id);

    studio
        .queue
        .save_menu(&menu, menu_content(&[(INK, 1.0)]))
        .unwrap();
    studio.clients.release(3);
    studio.wait_until_done(&id).await;

    for job in &studio.clients.jobs()[1..] {
        assert_eq!(job.first_stage.loras.len(), 1);
        assert_eq!(job.first_stage.loras[0].lora, MIST);
        assert_eq!(job.first_stage.loras[0].weight, 0.5);
    }
    for image in studio.batch(&id).images {
        assert_eq!(image.record.first_stage.loras[0].lora, MIST);
    }
}

#[tokio::test(start_paused = true)]
async fn ac_45_cancel_without_images_returns_to_the_editable_status() {
    let studio = Studio::new();
    studio.clients.hold();
    let menu = studio.menu(&[(MIST, 1.0)]);
    let draft = studio.direct_draft(|settings| settings.image.first_stage.menu_ids = vec![menu]);
    let review = studio.review_batch(&["a lake", "a valley"]);
    for (id, expected) in [(draft, BatchStatus::Draft), (review, BatchStatus::Review)] {
        let before = studio.batch(&id);
        let jobs = studio.clients.jobs().len();
        studio.submit_images(&id);
        studio.wait_for_jobs(jobs + 1).await;
        assert!(studio.batch(&id).applied_menus.is_some());

        studio.queue.cancel_batch(&id).unwrap();

        let batch = studio.batch(&id);
        assert_eq!(batch.status, expected);
        // Status, menus, prompts and settings are as before the submission.
        assert_eq!(batch, before);
    }
}

#[tokio::test(start_paused = true)]
async fn ac_35_batches_are_interrupted_after_a_restart_and_start_no_engine() {
    let studio = Studio::new();
    studio.clients.hold();
    let drawing = studio.direct_draft(|_| {});
    let queued = studio.direct_draft(|_| {});
    studio.submit_images(&drawing);
    studio.submit_images(&queued);
    studio.wait_for_jobs(1).await;

    let restarted = studio.restart();
    restarted.recover(60).await;

    for id in [&drawing, &queued] {
        assert_eq!(
            restarted.wait_until_interrupted(id).await,
            "server 重新啟動"
        );
    }
    assert!(restarted.queue.snapshot().queue.is_empty());
    assert!(restarted.started_engines().is_empty());
    restarted.queue.resume_batch(&queued).unwrap();
    restarted.wait_until_done(&queued).await;
}

#[tokio::test(start_paused = true)]
async fn records_have_everything_that_was_sent() {
    let studio = Studio::new();
    let menu = studio.menu(&[(DUSK, 0.8)]);
    let id = studio.review_batch(&["a lake", "a valley"]);
    studio
        .edit(&id, |settings| {
            settings.image.images_per_prompt = 2;
            settings.image.sampling_seed = fixed(100);
            settings.image.first_stage.menu_ids = vec![menu];
        })
        .unwrap();
    studio.submit_images(&id);
    studio.wait_until_done(&id).await;

    let images = studio.batch(&id).images;
    let jobs = studio.clients.jobs();
    let sent: Vec<(&str, u64)> = jobs
        .iter()
        .map(|job| (&job.prompt[..], job.seed.get()))
        .collect();
    let expected = [
        ("a lake", 100),
        ("a lake", 101),
        ("a valley", 100),
        ("a valley", 101),
    ];
    assert_eq!(sent, expected);
    for (image, job) in images.iter().zip(&jobs) {
        assert_eq!(image.record.prompt, job.prompt);
        assert_eq!(image.record.template, job.prompt);
        assert_eq!(image.record.sampling_seed, job.seed);
        assert_eq!(image.record.first_stage.loras, *job.first_stage.loras);
        assert_eq!(image.record.first_stage.model_set_name, "Set one");
        assert_eq!(job.first_stage.diffusion_model, "one.safetensors");
    }
}

#[tokio::test(start_paused = true)]
async fn direct_prompt_is_expanded_for_every_image() {
    let studio = Studio::new();
    fs::write(
        studio.folder.path().join("wildcards/time.txt"),
        "dawn\ndusk",
    )
    .unwrap();
    let id = studio.direct_draft(|settings| {
        settings.user_prompt = "a lake at __time__".to_string();
        settings.dynamic_prompts = true;
        settings.image.images_per_prompt = 30;
    });

    studio.drawn_image(&id).await;

    let images = studio.batch(&id).images;
    let count = |text: &str| {
        images
            .iter()
            .filter(|image| image.record.prompt == text)
            .count()
    };
    let (dawn, dusk) = (count("a lake at dawn"), count("a lake at dusk"));
    assert_eq!(dawn + dusk, 30);
    assert!(dawn > 0 && dusk > 0);
    for image in &images {
        assert_eq!(image.record.template, "a lake at __time__");
        assert!(image.record.dynamic_seed.is_some());
    }
}

#[tokio::test(start_paused = true)]
async fn fixed_seeds_give_every_image_the_same_draw() {
    let studio = Studio::new();
    let menu = studio.queue.create_menu().unwrap();
    let mut content = menu_content(&[(MIST, 1.0), (INK, 1.0), (DUSK, 1.0)]);
    for item in &mut content.items {
        item.enabled = false;
    }
    content.draw.count = 1;
    content.draw.max_multiplier = 2.0;
    studio.queue.save_menu(&menu, content).unwrap();
    let draft = |seed: Seed| {
        studio.direct_draft(|settings| {
            settings.image.first_stage.menu_ids = vec![menu.clone()];
            settings.image.images_per_prompt = 10;
            settings.image.lora_seed = seed;
        })
    };

    for (seed, is_same) in [(fixed(7), true), (Seed::Random, false)] {
        let id = draft(seed);
        studio.drawn_image(&id).await;
        let images = studio.batch(&id).images;
        let first = &images[0].record.first_stage.loras;
        let all_same = images
            .iter()
            .all(|image| image.record.first_stage.loras == *first);
        assert_eq!(all_same, is_same);
        assert!(first[0].drawn);
    }
}

#[tokio::test(start_paused = true)]
async fn snapshot_shows_the_sampling_step_without_writing_it() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|_| {});
    studio.submit_images(&id);

    let expected = BatchStatus::Generating {
        sampling_step: 2,
        stage: Stage::First,
    };
    studio
        .wait_for_status(&id, |status| *status == expected)
        .await;

    let path = studio.data_dir().join(format!("batches/{id}.json"));
    let text = fs::read_to_string(path).unwrap();
    assert!(text.contains("\"samplingStep\": 0"), "{text}");
}

#[tokio::test(start_paused = true)]
async fn failed_image_interrupts_only_its_batch_and_can_be_resumed() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|settings| settings.image.images_per_prompt = 2);
    let next = studio.direct_draft(|_| {});
    studio.submit_images(&id);
    studio.submit_images(&next);
    studio.clients.release(1);
    studio.wait_for_jobs(2).await;
    studio.clients.fail_with(Some(JobError::ImageFailed));
    studio.clients.release(1);

    let reason = studio.wait_until_interrupted(&id).await;
    assert_eq!(reason, JobError::ImageFailed.to_string());
    studio.clients.fail_with(None);
    studio.clients.release(1);
    studio.wait_until_done(&next).await;
    assert_eq!(studio.batch(&id).images.len(), 1);

    studio.queue.resume_batch(&id).unwrap();
    studio.clients.release(1);
    studio.wait_until_done(&id).await;
    assert_eq!(studio.batch(&id).images.len(), 2);
    assert_eq!(studio.started_engines().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn stuck_job_stops_the_engine_and_the_next_batch_gets_a_new_one() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|_| {});
    let next = studio.direct_draft(|_| {});
    studio.submit_images(&id);
    studio.submit_images(&next);
    studio.wait_for_jobs(1).await;
    studio.clients.fail_with(Some(JobError::JobStuck));
    studio.clients.release(1);

    let reason = studio.wait_until_interrupted(&id).await;
    studio.clients.fail_with(None);
    studio.clients.release(1);

    assert!(reason.contains("已停止引擎"), "{reason}");
    studio.wait_until_done(&next).await;
    assert_eq!(studio.started_engines().len(), 2);
}

#[tokio::test(start_paused = true)]
async fn unreadable_record_keeps_a_batch_from_being_resumed_or_edited() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|settings| settings.image.images_per_prompt = 2);
    studio.submit_images(&id);
    studio.clients.release(1);
    studio.wait_for_jobs(2).await;
    let image = studio.batch(&id).images[0].id.clone();
    let path = studio.data_dir().join(format!("images/{image}.json"));
    fs::write(path, "broken").unwrap();

    let studio = studio.restart();
    let error = studio.queue.resume_batch(&id).unwrap_err();

    assert_eq!(error.kind, ErrorKind::Conflict);
    assert!(error.message.contains(&image), "{error}");
    studio.queue.cancel_batch(&id).unwrap();
    assert_eq!(studio.status(&id), BatchStatus::Cancelled);
    // A new batch cannot own the record.
    let new = studio.direct_draft(|settings| settings.prompt_mode = PromptMode::Direct);
    studio.submit_images(&new);
    studio.wait_until_done(&new).await;
}
