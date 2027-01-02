//! The acceptance criteria that name a status code.

use std::fs;

use serde_json::{Value, json};
use studio_server::batch::BatchStatus;

use crate::common::create_junction;
use crate::http::{Api, message};
use crate::prepared::{Prepared, exclude_light, prepare};
use crate::support::{DUSK, HIDDEN, MIST, Studio, menu_content};

fn images() -> Value {
    json!({ "work": "images" })
}

/// Submits the draft, draws the image again and resumes the interrupted batch.
async fn submit_redraw_and_resume(api: &Api, prepared: &Prepared) -> [(u16, Value); 3] {
    let submit = format!("/batches/{}/submit", prepared.draft);
    let redraw = format!("/images/{}/redraw", prepared.image);
    let resume = format!("/batches/{}/resume", prepared.interrupted);
    [
        api.post_json(&submit, images()).await,
        api.post(&redraw).await,
        api.post(&resume).await,
    ]
}

async fn assert_all_refused(prepared: &Prepared, reason: &str) {
    let api = Api::serve(&prepared.studio).await;
    let before = prepared.studio.queue.snapshot();
    for answer in submit_redraw_and_resume(&api, prepared).await {
        assert_eq!(answer.0, 400, "{answer:?}");
        assert!(message(&answer).contains(reason), "{answer:?}");
    }
    assert_eq!(prepared.studio.queue.snapshot(), before);
    assert!(prepared.studio.clients.jobs().is_empty());
}

#[tokio::test]
async fn ac_21_wrong_dynamic_prompt_is_refused_with_its_position() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;

    for (prompt, position) in [
        ("湖泊 {霧|雨", "第 4 個字"),
        ("湖泊 __missing__", "第 4 個字"),
        ("湖泊 __../secret__", "第 4 個字"),
    ] {
        let id = studio.direct_draft(|settings| {
            settings.dynamic_prompts = true;
            settings.user_prompt = prompt.to_string();
        });
        let path = format!("/batches/{id}/submit");
        let answer = api.post_json(&path, images()).await;

        assert_eq!(answer.0, 400, "{prompt}");
        assert!(message(&answer).contains(position), "{answer:?}");
        assert_eq!(studio.status(&id), BatchStatus::Draft);
    }
    assert!(studio.clients.jobs().is_empty());
}

#[tokio::test]
async fn ac_27_missing_files_are_listed() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let menu = studio.menu(&[(MIST, 1.0), (DUSK, 1.0)]);
    let id = studio.direct_draft(|settings| settings.image.first_stage.menu_ids = vec![menu]);
    for lora in [MIST, DUSK] {
        fs::remove_file(studio.folder.path().join("loras").join(lora)).unwrap();
    }

    let path = format!("/batches/{id}/submit");
    let answer = api.post_json(&path, images()).await;

    assert_eq!(answer.0, 400);
    assert!(message(&answer).contains(MIST), "{answer:?}");
    assert!(message(&answer).contains(DUSK), "{answer:?}");
    assert!(studio.clients.jobs().is_empty());
}

#[tokio::test]
async fn ac_28_excluded_files_are_not_listed_and_their_paths_are_400() {
    let studio = Studio::new();
    let loras = studio.folder.path().join("loras");
    create_junction(&loras.join("link"), &loras.join("excluded"));
    let api = Api::serve(&studio).await;
    let menu = studio.menu(&[(MIST, 1.0)]);

    assert_eq!(api.post("/loras/rescan").await.0, 204);
    let events = api.events().await.next().await.unwrap();
    let listed = events["loras"].to_string();
    assert!(listed.contains("mist"), "{listed}");
    assert!(!listed.contains("hidden"), "{listed}");

    let absolute = loras.join(HIDDEN).display().to_string();
    let before = studio.queue.snapshot();
    for lora in [HIDDEN, r"link\hidden.safetensors", &absolute] {
        let content = serde_json::to_value(menu_content(&[(lora, 1.0)])).unwrap();
        let answer = api.put(&format!("/menus/{menu}"), content).await;
        assert_eq!(answer.0, 400, "{lora}");
        assert!(!message(&answer).contains(":\\"), "{answer:?}");
    }
    assert_eq!(studio.queue.snapshot(), before);
}

#[tokio::test]
async fn ac_29_excluded_lora_refuses_redraw_restore_and_resume() {
    let mut prepared = prepare(1024).await;
    prepared.restart_with(exclude_light);

    assert_all_refused(&prepared, "排除的資料夾").await;

    let api = Api::serve(&prepared.studio).await;
    let (status, restored) = api
        .post(&format!("/images/{}/restore", prepared.image))
        .await;
    assert_eq!(status, 200);
    let batch_id = restored["batchId"].as_str().unwrap();
    let path = format!("/batches/{batch_id}/submit");
    let answer = api.post_json(&path, images()).await;
    assert_eq!(answer.0, 400);
    assert!(prepared.studio.clients.jobs().is_empty());
}

#[tokio::test]
async fn ac_43_settings_of_a_waiting_or_drawing_batch_are_409() {
    let studio = Studio::new();
    studio.clients.hold();
    let drawing = studio.direct_draft(|_| {});
    let waiting = studio.direct_draft(|_| {});
    studio.submit_images(&drawing);
    studio.submit_images(&waiting);
    studio.wait_for_jobs(1).await;
    let api = Api::serve(&studio).await;

    for id in [drawing, waiting] {
        let batch = studio.batch(&id);
        let mut settings = serde_json::to_value(&batch.settings).unwrap();
        settings["steps"] = json!(9);
        let body = json!({ "prompts": [], "settings": settings });
        let answer = api.put(&format!("/batches/{id}"), body).await;

        assert_eq!(answer.0, 409, "{answer:?}");
        assert!(!message(&answer).is_empty());
        assert_eq!(studio.batch(&id).settings, batch.settings);
    }
}

#[tokio::test]
async fn ac_50_excluded_lora_in_the_second_stage_is_refused() {
    let studio = Studio::new();
    let menu = studio.menu(&[(DUSK, 1.0)]);
    let id = studio.direct_draft(|settings| {
        settings.image.second_stage.enabled = true;
        settings.image.second_stage.stage.menu_ids = vec![menu];
    });
    let studio = studio.restart_with(exclude_light);
    let api = Api::serve(&studio).await;

    let path = format!("/batches/{id}/submit");
    let answer = api.post_json(&path, images()).await;

    assert_eq!(answer.0, 400);
    assert!(message(&answer).contains("排除的資料夾"), "{answer:?}");
    assert!(studio.clients.jobs().is_empty());
}

#[tokio::test]
async fn ac_51_sets_that_cannot_be_combined_or_are_removed_are_refused() {
    let mut prepared = prepare(1024).await;
    prepared.restart_with(|config| config.model_sets[1].vae = "changed".to_string());
    assert_all_refused(&prepared, "不能和第一段").await;

    for (index, reason) in [(0, "「one」已從設定檔移除"), (1, "「two」已從設定檔移除")]
    {
        prepared.restart_with(|config| {
            config.model_sets.remove(index);
        });
        assert_all_refused(&prepared, reason).await;
    }
}

#[tokio::test]
async fn ac_53_largest_final_size_is_accepted() {
    let mut prepared = prepare(1024).await;
    prepared.restart_with(|_| {});
    let api = Api::serve(&prepared.studio).await;

    for (status, answer) in submit_redraw_and_resume(&api, &prepared).await {
        assert!(status == 200 || status == 204, "{status} {answer}");
    }

    prepared.studio.wait_for_jobs(3).await;
}

#[tokio::test]
async fn ac_53_larger_final_size_is_refused() {
    let mut prepared = prepare(1024).await;
    for folder in ["batches", "images"] {
        let studio = &prepared.studio;
        studio.replace_in_files(folder, "\"width\": 1024", "\"width\": 1040");
    }
    prepared.restart_with(|_| {});

    assert_all_refused(&prepared, "2080 × 2560").await;
}

#[tokio::test]
async fn ac_67_sets_that_cannot_be_combined_do_not_become_the_defaults() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let good = studio.direct_draft(|settings| settings.image.width = 512);
    let wrong = studio.direct_draft(|settings| {
        settings.image.second_stage.enabled = true;
        settings.image.second_stage.stage.model_set_id = "other".to_string();
    });
    let save = async |id: &str| api.post(&format!("/batches/{id}/save-as-defaults")).await;
    assert_eq!(save(&good).await, (204, Value::Null));

    let answer = save(&wrong).await;

    assert_eq!(answer.0, 400, "{answer:?}");
    assert!(message(&answer).contains("不能和第一段"), "{answer:?}");
    assert_eq!(save("missing").await.0, 404);
    for studio in [&studio, &studio.restart()] {
        let id = studio.queue.create_batch().unwrap();
        let settings = studio.batch(&id).settings;
        assert_eq!(settings.image, studio.batch(&good).settings.image);
    }
}

#[tokio::test]
async fn submission_draws_only_the_named_prompts() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let direct = studio.direct_draft(|_| {});
    let id = studio.review_batch(&["a lake", "a valley"]);
    let submit = async |id: &str, body: Value| {
        let path = format!("/batches/{id}/submit");
        api.post_json(&path, body).await.0
    };

    for (id, body) in [
        (&id, json!({ "work": "images", "promptIds": [] })),
        (
            &id,
            json!({ "work": "images", "promptIds": ["prompt-0", "missing"] }),
        ),
        (&id, json!({ "work": "prompts", "promptIds": ["prompt-0"] })),
        (
            &direct,
            json!({ "work": "images", "promptIds": ["prompt-0"] }),
        ),
    ] {
        assert_eq!(submit(id, body.clone()).await, 400, "{body}");
    }
    assert_eq!(studio.status(&id), BatchStatus::Review);

    let one = json!({ "work": "images", "promptIds": ["prompt-1"] });
    assert_eq!(submit(&id, one).await, 204);
    studio.wait_until_done(&id).await;
    assert_eq!(studio.batch(&id).images.len(), 1);
    let all = json!({ "work": "images", "promptIds": null });
    assert_eq!(submit(&id, all).await, 204);
    studio.wait_until_done(&id).await;
    assert_eq!(studio.batch(&id).images.len(), 3);
}
