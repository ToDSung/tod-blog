//! A draft, an image and an interrupted batch that an earlier server accepted.

use std::fs;

use studio_server::batch::BatchStatus;
use studio_server::batch::queue::{ErrorKind, QueueError, Work};
use studio_server::config::Config;

use crate::common::create_junction;
use crate::support::{DUSK, HIDDEN, MIST, Studio, menu_content};

struct Prepared {
    studio: Studio,
    draft: String,
    image: String,
    interrupted: String,
}

/// All three use `light\dusk` in the second stage.
async fn prepare(width: u32) -> Prepared {
    let studio = Studio::new();
    let [first, second] = [MIST, DUSK].map(|lora| studio.menu(&[(lora, 1.0)]));
    let create = || {
        studio.direct_draft(|settings| {
            settings.width = width;
            settings.height = 1280;
            settings.first_stage.menu_ids = vec![first.clone()];
            settings.second_stage.enabled = true;
            settings.second_stage.stage.menu_ids = vec![second.clone()];
        })
    };
    let [draft, drawn, interrupted] = [create(), create(), create()];
    let image = studio.drawn_image(&drawn).await;
    studio.clients.hold();
    studio.submit_images(&interrupted);
    studio.wait_for_jobs(2).await;
    Prepared {
        studio,
        draft,
        image,
        interrupted,
    }
}

impl Prepared {
    fn restart_with(&mut self, change: impl FnOnce(&mut Config)) {
        self.studio = self.studio.restart_with(change);
    }

    fn submit_redraw_and_resume(&self) -> [Result<(), QueueError>; 3] {
        let queue = &self.studio.queue;
        [
            queue.submit_batch(&self.draft, Work::Images),
            queue.redraw_image(&self.image).map(|_| ()),
            queue.resume_batch(&self.interrupted),
        ]
    }

    async fn assert_all_refused(&self, reason: &str) {
        let before = self.studio.queue.snapshot();
        for result in self.submit_redraw_and_resume() {
            let error = result.unwrap_err();
            assert_eq!(error.kind, ErrorKind::Invalid, "{error}");
            assert!(error.message.contains(reason), "{error}");
        }
        assert_eq!(self.studio.queue.snapshot(), before);
        self.studio.recover(30).await;
        assert!(self.studio.clients.jobs().is_empty());
        assert!(self.studio.started_engines().is_empty());
    }
}

fn exclude_light(config: &mut Config) {
    let dir = config.lora_dirs[0].join("light");
    config.lora_exclude_dirs.push(dir);
}

#[tokio::test(start_paused = true)]
async fn ac_29_excluded_lora_refuses_redraw_restore_and_resume() {
    let mut prepared = prepare(1024).await;
    prepared.restart_with(exclude_light);

    prepared.assert_all_refused("排除的資料夾").await;

    let studio = &prepared.studio;
    let restored = studio.queue.restore_settings(&prepared.image).unwrap();
    let error = studio
        .queue
        .submit_batch(&restored.batch_id, Work::Images)
        .unwrap_err();
    assert_eq!(error.kind, ErrorKind::Invalid);
    assert!(error.message.contains("light"), "{error}");
    assert!(studio.clients.jobs().is_empty());
}

/// Makes `light\dusk` a file in the excluded folder.
fn swap_light_for_a_junction(studio: &Studio) {
    let loras = studio.folder.path().join("loras");
    fs::write(loras.join("excluded/dusk.safetensors"), "").unwrap();
    fs::rename(loras.join("light"), studio.folder.path().join("old")).unwrap();
    create_junction(&loras.join("light"), &loras.join("excluded"));
}

#[tokio::test(start_paused = true)]
async fn ac_29_and_ac_50_queued_redraw_is_checked_again_before_its_job() {
    for is_second in [false, true] {
        let studio = Studio::new();
        let menu = studio.menu(&[(DUSK, 1.0)]);
        let drawn = studio.direct_draft(|settings| {
            if is_second {
                settings.second_stage.enabled = true;
                settings.second_stage.stage.menu_ids = vec![menu];
            } else {
                settings.first_stage.menu_ids = vec![menu];
            }
        });
        let image = studio.drawn_image(&drawn).await;
        studio.clients.hold();
        let blocker = studio.direct_draft(|_| {});
        studio.submit_images(&blocker);
        studio.wait_for_jobs(2).await;
        let redraw = studio.queue.redraw_image(&image).unwrap();

        swap_light_for_a_junction(&studio);
        studio.clients.release(2);

        let reason = studio.wait_until_interrupted(&redraw).await;
        assert!(reason.contains("排除的資料夾"), "{reason}");
        assert_eq!(studio.status(&blocker), BatchStatus::Done);
        assert_eq!(studio.clients.jobs().len(), 2);
    }
}

#[tokio::test(start_paused = true)]
async fn ac_29_resumed_redraw_is_checked() {
    let studio = Studio::new();
    let menu = studio.menu(&[(DUSK, 1.0)]);
    let drawn = studio.direct_draft(|settings| settings.first_stage.menu_ids = vec![menu]);
    let image = studio.drawn_image(&drawn).await;
    studio.clients.hold();
    let redraw = studio.queue.redraw_image(&image).unwrap();
    studio.wait_for_jobs(2).await;
    let studio = studio.restart_with(exclude_light);

    let error = studio.queue.resume_batch(&redraw).unwrap_err();

    assert_eq!(error.kind, ErrorKind::Invalid);
    assert!(error.message.contains("排除的資料夾"), "{error}");
}

#[tokio::test(start_paused = true)]
async fn ac_29_and_ac_50_excluded_item_that_is_off_refuses_submit_and_resume() {
    for is_second in [false, true] {
        let studio = Studio::new();
        let menu = studio.queue.create_menu().unwrap();
        let mut content = menu_content(&[(MIST, 1.0), (DUSK, 1.0)]);
        content.draw.count = 1;
        content.items[1].enabled = false;
        studio.queue.save_menu(&menu, content).unwrap();
        let create = || {
            studio.direct_draft(|settings| {
                settings.second_stage.enabled = true;
                let stage = if is_second {
                    &mut settings.second_stage.stage
                } else {
                    &mut settings.first_stage
                };
                stage.menu_ids = vec![menu.clone()];
            })
        };
        let [draft, interrupted] = [create(), create()];
        studio.clients.hold();
        studio.submit_images(&interrupted);
        studio.wait_for_jobs(1).await;
        let studio = studio.restart_with(exclude_light);

        for result in [
            studio.queue.submit_batch(&draft, Work::Images),
            studio.queue.resume_batch(&interrupted),
        ] {
            let error = result.unwrap_err();
            assert_eq!(error.kind, ErrorKind::Invalid);
            assert!(error.message.contains(DUSK), "{error}");
            assert!(error.message.contains("排除的資料夾"), "{error}");
        }
        // Not used while the switch is off.
        studio
            .edit(&draft, |settings| settings.second_stage.enabled = false)
            .unwrap();
        let result = studio.queue.submit_batch(&draft, Work::Images);
        assert_eq!(result.is_ok(), is_second);
    }
}

#[tokio::test(start_paused = true)]
async fn missing_item_that_is_off_is_only_left_out_of_the_draw() {
    let studio = Studio::new();
    let menu = studio.queue.create_menu().unwrap();
    let mut content = menu_content(&[(MIST, 1.0), (DUSK, 1.0)]);
    content.draw.count = 1;
    content.items[1].enabled = false;
    studio.queue.save_menu(&menu, content).unwrap();
    fs::remove_file(studio.folder.path().join("loras").join(DUSK)).unwrap();
    let id = studio.direct_draft(|settings| settings.first_stage.menu_ids = vec![menu]);

    studio.drawn_image(&id).await;

    let loras = &studio.clients.jobs()[0].first_stage.loras;
    assert_eq!(loras.len(), 1);
    assert_eq!(loras[0].lora, MIST);
}

#[tokio::test(start_paused = true)]
async fn ac_29_lora_that_becomes_excluded_during_a_batch_is_not_sent() {
    let studio = Studio::new();
    studio.clients.hold();
    let menu = studio.menu(&[(DUSK, 1.0)]);
    let id = studio.direct_draft(|settings| {
        settings.first_stage.menu_ids = vec![menu];
        settings.images_per_prompt = 2;
    });
    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;

    swap_light_for_a_junction(&studio);
    studio.clients.release(1);

    let reason = studio.wait_until_interrupted(&id).await;
    assert!(reason.contains("dusk"), "{reason}");
    assert_eq!(studio.clients.jobs().len(), 1);
    assert_eq!(studio.batch(&id).images.len(), 1);
}

#[tokio::test(start_paused = true)]
async fn ac_50_excluded_lora_in_the_second_stage_is_refused() {
    let studio = Studio::new();
    let menu = studio.menu(&[(MIST, 1.0)]);
    let studio = {
        studio.replace_in_files("lora-menus", MIST, &HIDDEN.replace('\\', "\\\\"));
        studio.restart()
    };
    let id = studio.direct_draft(|settings| {
        settings.second_stage.enabled = true;
        settings.second_stage.stage.menu_ids = vec![menu];
    });

    let error = studio.queue.submit_batch(&id, Work::Images).unwrap_err();

    assert_eq!(error.kind, ErrorKind::Invalid);
    assert!(error.message.contains("lora_exclude_dirs"), "{error}");
    studio.recover(30).await;
    assert!(studio.clients.jobs().is_empty());
    assert_eq!(studio.status(&id), BatchStatus::Draft);
    // Not used while the switch is off.
    studio
        .edit(&id, |settings| settings.second_stage.enabled = false)
        .unwrap();
    studio.drawn_image(&id).await;
}

#[tokio::test(start_paused = true)]
async fn ac_51_sets_that_cannot_be_combined_are_refused() {
    let mut prepared = prepare(1024).await;
    prepared.restart_with(|config| config.model_sets[1].vae = "changed".to_string());

    prepared.assert_all_refused("不能和第一段").await;
}

#[tokio::test(start_paused = true)]
async fn ac_51_removed_set_of_either_stage_is_refused() {
    for (index, reason) in [
        (0, "第一段的模型組合「one」已從設定檔移除"),
        (1, "第二段的模型組合「two」已從設定檔移除"),
    ] {
        let mut prepared = prepare(1024).await;
        prepared.restart_with(|config| {
            config.model_sets.remove(index);
        });

        prepared.assert_all_refused(reason).await;
    }
}

#[tokio::test(start_paused = true)]
async fn ac_53_largest_final_size_is_accepted() {
    let mut prepared = prepare(1024).await;
    prepared.restart_with(|_| {});

    for result in prepared.submit_redraw_and_resume() {
        result.unwrap();
    }

    let studio = &prepared.studio;
    let is_done = |status: &BatchStatus| *status == BatchStatus::Done;
    studio
        .wait_until(|snapshot| snapshot.batches.iter().all(|batch| is_done(&batch.status)))
        .await;
    assert_eq!(studio.clients.jobs().len(), 3);
}

#[tokio::test(start_paused = true)]
async fn ac_53_larger_final_size_is_refused() {
    let mut prepared = prepare(1024).await;
    for folder in ["batches", "images"] {
        let studio = &prepared.studio;
        studio.replace_in_files(folder, "\"width\": 1024", "\"width\": 1040");
    }
    prepared.restart_with(|_| {});

    prepared.assert_all_refused("2080 × 2560").await;
}

#[tokio::test(start_paused = true)]
async fn missing_loras_are_listed_for_each_stage() {
    let prepared = prepare(1024).await;
    for lora in [MIST, DUSK] {
        fs::remove_file(prepared.studio.folder.path().join("loras").join(lora)).unwrap();
    }

    let error = prepared
        .studio
        .queue
        .submit_batch(&prepared.draft, Work::Images)
        .unwrap_err();

    assert_eq!(error.kind, ErrorKind::Invalid);
    let expected = format!("第一段缺少 LoRA 檔案：{MIST}。第二段缺少 LoRA 檔案：{DUSK}。");
    assert_eq!(error.message, expected);
}

#[tokio::test(start_paused = true)]
async fn sampler_that_is_no_longer_listed_is_refused() {
    let mut prepared = prepare(1024).await;
    prepared.restart_with(|config| config.samplers = vec!["heun".to_string()]);

    prepared.assert_all_refused("sampler「euler」").await;
}
