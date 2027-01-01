//! What the UI does with each endpoint.

use std::fs;

use reqwest::Method;
use serde_json::{Value, json};
use studio_server::batch::BatchStatus;

use crate::http::{Api, message};
use crate::support::{MIST, Studio, is_paused, menu_content};

fn id_of((status, answer): (u16, Value)) -> String {
    assert_eq!(status, 200, "{answer}");
    answer["id"].as_str().unwrap().to_string()
}

fn assert_done(answer: (u16, Value)) {
    assert_eq!(answer, (204, Value::Null));
}

#[tokio::test]
async fn batch_goes_from_the_prompts_to_the_picture() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let id = id_of(api.post("/batches").await);
    let batch = format!("/batches/{id}");
    let mut settings = serde_json::to_value(studio.batch(&id).settings).unwrap();
    settings["userPrompt"] = json!("a mountain lake");
    settings["promptCount"] = json!(1);
    settings["imagesPerPrompt"] = json!(1);

    let content = json!({ "prompts": [], "settings": settings });
    assert_done(api.put(&batch, content).await);
    let work = json!({ "work": "prompts" });
    assert_done(api.post_json(&format!("{batch}/submit"), work).await);
    studio.wait_until_review(&id).await;
    let prompt = studio.batch(&id).prompts[0].id.clone();
    assert_done(
        api.post(&format!("{batch}/prompts/{prompt}/regenerate"))
            .await,
    );
    studio.wait_for_prompts(2).await;
    studio.wait_until_review(&id).await;
    let work = json!({ "work": "images" });
    assert_done(api.post_json(&format!("{batch}/submit"), work).await);
    studio.wait_until_done(&id).await;

    let image = studio.batch(&id).images[0].id.clone();
    let request = api.request(Method::GET, &format!("/images/{image}"));
    let response = request.send().await.unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()["content-type"], "image/png");
    assert_eq!(response.headers()["cache-control"], "no-store");
    assert_eq!(response.headers()["x-content-type-options"], "nosniff");
    assert_eq!(response.text().await.unwrap(), "picture");

    let redraw = id_of(api.post(&format!("/images/{image}/redraw")).await);
    studio.wait_until_done(&redraw).await;
    let (status, restored) = api.post(&format!("/images/{image}/restore")).await;
    assert_eq!((status, &restored["deletedMenuNames"]), (200, &json!([])));
    let draft = restored["batchId"].as_str().unwrap();
    assert_eq!(studio.status(draft), BatchStatus::Draft);
    assert_done(
        api.send(Method::DELETE, &format!("/batches/{draft}"), None)
            .await,
    );
}

#[tokio::test]
async fn picture_that_was_moved_away_is_404_without_its_path() {
    let studio = Studio::new();
    let id = studio.direct_draft(|_| {});
    let image = studio.drawn_image(&id).await;
    fs::remove_file(studio.data_dir().join(format!("images/{image}.png"))).unwrap();
    let api = Api::serve(&studio).await;

    let answer = api.get(&format!("/images/{image}")).await;

    assert_eq!(answer.0, 404);
    assert!(message(&answer).contains("圖片檔"), "{answer:?}");
}

#[tokio::test]
async fn batch_can_be_paused_continued_cancelled_and_resumed() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.direct_draft(|settings| settings.images_per_prompt = 3);
    studio.submit_images(&id);
    studio.wait_for_jobs(1).await;
    let api = Api::serve(&studio).await;

    studio.sample(1);
    studio.clients.release(1);
    studio.wait_for_status(&id, is_paused).await;
    assert_done(api.post(&format!("/batches/{id}/continue")).await);
    studio.wait_for_jobs(2).await;
    assert_eq!(api.post("/engine/stop").await.0, 200);
    studio.wait_until_interrupted(&id).await;
    assert_done(api.post(&format!("/batches/{id}/resume")).await);
    studio.wait_for_jobs(3).await;
    assert_done(api.post(&format!("/batches/{id}/cancel")).await);
    let is_cancelled = |status: &BatchStatus| *status == BatchStatus::Cancelled;
    studio.wait_for_status(&id, is_cancelled).await;
}

#[tokio::test]
async fn menus_are_created_edited_ordered_and_deleted() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let menu = id_of(api.post("/menus").await);
    let path = format!("/menus/{menu}");
    let content = serde_json::to_value(menu_content(&[(MIST, 0.5)])).unwrap();

    assert_done(api.put(&path, content).await);
    let name = json!({ "name": "soft light" });
    assert_done(api.put(&format!("{path}/name"), name).await);
    let copy = id_of(api.post(&format!("{path}/duplicate")).await);
    let order = json!({ "menuIds": [copy, menu] });
    assert_done(api.put("/menus/order", order).await);

    let menus = studio.queue.snapshot().menus;
    let menus = serde_json::to_value(menus).unwrap();
    assert_eq!(menus[0]["id"], json!(copy));
    assert_eq!(menus[1]["name"], "soft light");
    assert_eq!(menus[1]["items"][0]["lora"], MIST);

    assert_done(api.send(Method::DELETE, &path, None).await);
    assert_eq!(studio.queue.snapshot().menus.len(), 1);
}

#[tokio::test]
async fn preview_shows_five_texts_or_the_position_of_the_error() {
    let studio = Studio::new();
    fs::write(studio.folder.path().join("wildcards/sky.txt"), "clear\n").unwrap();
    let api = Api::serve(&studio).await;
    let preview = |prompt: &str| {
        let body = json!({ "dynamicSeed": { "mode": "random" }, "userPrompt": prompt });
        api.post_json("/prompts/preview", body)
    };

    let texts = vec!["a clear lake"; 5];
    let expanded = json!({ "kind": "expanded", "texts": texts });
    assert_eq!(preview("a __sky__ lake").await, (200, expanded));
    let (status, invalid) = preview("🌄 {lake").await;
    assert_eq!((status, &invalid["kind"]), (200, &json!("invalid")));
    assert_eq!(invalid["position"], 3);
    assert!(studio.started_engines().is_empty());
}

#[tokio::test]
async fn prompt_files_and_templates_are_read_and_saved() {
    let studio = Studio::new();
    let texts = studio.folder.path().join("texts");
    fs::create_dir_all(texts.join("notes")).unwrap();
    fs::write(texts.join("notes/湖泊 1.txt"), "a mountain lake").unwrap();
    let studio = studio.restart_with(|config| config.prompt_file_dirs = vec![texts]);
    let api = Api::serve(&studio).await;

    let (_, files) = api.get("/prompt-files").await;
    assert_eq!(files[0]["name"], "notes/湖泊 1.txt");
    assert_eq!(files[0]["id"], "0/notes/湖泊 1.txt");
    let path = "/prompt-files/0%2Fnotes%2F%E6%B9%96%E6%B3%8A%201.txt";
    let text = json!({ "text": "a mountain lake" });
    assert_eq!(api.get(path).await, (200, text));

    let template = json!({ "kind": "user", "name": "lake", "text": "a lake" });
    assert_done(api.put("/templates", template).await);
    let mut events = api.events().await;
    events
        .wait_until(|data| data["templates"][0]["name"] == "lake")
        .await;
}

#[tokio::test]
async fn reference_is_served_with_its_own_type() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let pictures: [(&[u8], &str); 3] = [
        (b"\x89PNG\r\n\x1a\n lake", "image/png"),
        (b"\xff\xd8\xff lake", "image/jpeg"),
        (b"RIFF1234WEBP lake", "image/webp"),
    ];
    for (bytes, media_type) in pictures {
        let id = studio.queue.save_reference("lake", bytes).unwrap().id;
        let request = api.request(Method::GET, &format!("/references/{id}"));
        let response = request.send().await.unwrap();
        assert_eq!(response.status(), 200);
        assert_eq!(response.headers()["content-type"], media_type);
        assert_eq!(response.headers()["x-content-type-options"], "nosniff");
        assert_eq!(response.headers()["cache-control"], "no-store");
        assert_eq!(response.bytes().await.unwrap(), bytes);
    }
}

#[tokio::test]
async fn image_and_batch_are_deleted() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    let id = studio.direct_draft(|_| {});
    let image = studio.drawn_image(&id).await;
    let image = format!("/images/{image}");
    let batch = format!("/batches/{id}");

    assert_done(api.send(Method::DELETE, &image, None).await);
    assert_eq!(api.get(&image).await.0, 404);
    assert_eq!(api.send(Method::DELETE, &image, None).await.0, 404);
    assert!(studio.batch(&id).images.is_empty());
    assert_done(api.send(Method::DELETE, &batch, None).await);
    assert_eq!(api.send(Method::DELETE, &batch, None).await.0, 404);
}

#[tokio::test]
async fn image_of_a_batch_that_is_drawn_is_refused() {
    let studio = Studio::new();
    let api = Api::serve(&studio).await;
    studio.clients.hold();
    let id = studio.direct_draft(|settings| settings.images_per_prompt = 2);
    studio.submit_images(&id);
    studio.clients.release(1);
    studio.wait_for_jobs(2).await;
    let image = studio.batch(&id).images[0].id.clone();

    for path in [format!("/images/{image}"), format!("/batches/{id}")] {
        assert_eq!(api.send(Method::DELETE, &path, None).await.0, 409);
    }
    assert!(studio.queue.read_picture(&image).is_ok());
}
