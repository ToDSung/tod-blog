//! Files from before FR-11, written by hand as that server wrote them (AC-76).

use std::fs;

use serde_json::{Value, json};
use studio_server::batch::queue::Work;
use studio_server::batch::{BatchContent, BatchStatus};

use crate::support::{DUSK, INK, MIST, Studio, reason_of};

const BATCH: &str = "00000000000000000000000000000001";
const DIRECT: &str = "00000000000000000000000000000002";

fn menu(id: &str, lora: &str) -> Value {
    json!({
        "id": id,
        "name": format!("menu {id}"),
        "draw": { "count": 0, "minMultiplier": 1.0, "maxMultiplier": 1.0, "scope": "own" },
        "items": [{ "id": "1", "enabled": true, "lora": lora, "weight": 0.5 }]
    })
}

fn stage(menu_ids: &[&str]) -> Value {
    json!({
        "modelSetId": "one",
        "menuIds": menu_ids,
        "steps": 5,
        "cfg": 1.0,
        "sampler": "euler",
        "scheduler": "simple"
    })
}

fn merged(mut json: Value, fields: Value) -> Value {
    let Value::Object(fields) = fields else {
        panic!("{fields}");
    };
    json.as_object_mut().unwrap().extend(fields);
    json
}

/// The library has the menus a, b and c, in this order.
fn settings(mode: &str) -> Value {
    let second_stage = merged(
        stage(&["c", "a"]),
        json!({ "enabled": true, "upscale": 1.0, "denoise": 0.5 }),
    );
    merged(
        stage(&["b", "c"]),
        json!({
            "promptMode": mode,
            "systemPrompt": "",
            "userPrompt": "a river",
            "reference": null,
            "promptCount": 2,
            "dynamicPrompts": false,
            "dynamicSeed": { "mode": "random" },
            "secondStage": second_stage,
            "loraSeed": { "mode": "random" },
            "negativePrompt": "",
            "width": 768,
            "height": 960,
            "samplingSeed": { "mode": "fixed", "value": 7 },
            "imagesPerPrompt": 2
        }),
    )
}

fn write_batch(studio: &Studio, id: &str, mode: &str, prompts: Value, status: Value) {
    let [a, b, c] = [("a", MIST), ("b", DUSK), ("c", INK)].map(|(id, lora)| menu(id, lora));
    let batch = json!({
        "version": 1,
        "name": id,
        "createdAt": "2026-12-31T20:10:00.000+08:00",
        "status": status,
        "settings": settings(mode),
        "prompts": prompts,
        "promptOrigins": {},
        "appliedMenus": { "first": [b, c.clone()], "second": [a, c] },
        "redrawnRecord": null
    });
    let path = studio.data_dir().join(format!("batches/{id}.json"));
    fs::write(path, batch.to_string()).unwrap();
}

/// `number` is the end of the id of the image.
fn write_image(studio: &Studio, number: u32, batch: &str, place: (u32, u32), prompt: &str) {
    let (prompt_index, image_index) = place;
    let lora = |lora| json!({ "lora": lora, "weight": 0.5, "drawn": false });
    let record_stage = |loras| {
        json!({
            "modelSetId": "one",
            "modelSetName": "Set one",
            "steps": 5,
            "cfg": 1.0,
            "sampler": "euler",
            "scheduler": "simple",
            "loras": loras
        })
    };
    let second_stage = merged(
        record_stage(json!([lora(MIST), lora(INK)])),
        json!({ "upscale": 1.0, "denoise": 0.5 }),
    );
    let record = merged(
        record_stage(json!([lora(DUSK), lora(INK)])),
        json!({
            "prompt": prompt,
            "template": prompt,
            "negativePrompt": "",
            "secondStage": second_stage,
            "width": 768,
            "height": 960,
            "dynamicSeed": null,
            "loraSeed": 3,
            "samplingSeed": 7 + image_index
        }),
    );
    let image = json!({
        "version": 1,
        "batchId": batch,
        "promptIndex": prompt_index,
        "imageIndex": image_index,
        "record": record
    });
    let path = studio.data_dir().join(format!("images/{number:032x}.json"));
    fs::write(&path, image.to_string()).unwrap();
    fs::write(path.with_extension("png"), "picture").unwrap();
}

fn prompts() -> Value {
    json!([{ "id": "first", "text": "a lake" }, { "id": "second", "text": "a valley" }])
}

fn places(studio: &Studio, id: &str) -> Vec<(Option<String>, u32, u64)> {
    let images = studio.batch(id).images.into_iter();
    images
        .map(|image| {
            let seed = image.record.sampling_seed.get();
            (image.prompt_id, image.round, seed)
        })
        .collect()
}

fn place(prompt_id: &str, round: u32, seed: u64) -> (Option<String>, u32, u64) {
    (Some(prompt_id.to_string()), round, seed)
}

#[tokio::test(start_paused = true)]
async fn ac_76_finished_batch_of_the_old_version_can_draw_another_round() {
    let studio = Studio::new();
    write_batch(
        &studio,
        BATCH,
        "generate",
        prompts(),
        json!({ "kind": "done" }),
    );
    for (number, place, prompt) in [
        (1, (1, 1), "a valley"),
        (2, (1, 0), "a valley"),
        (3, (0, 1), "a lake"),
        (4, (0, 0), "a lake"),
    ] {
        write_image(&studio, number, BATCH, place, prompt);
    }

    let studio = studio.restart();

    let batch = studio.batch(BATCH);
    assert_eq!(batch.status, BatchStatus::Done);
    assert!(batch.prompts.iter().all(|prompt| prompt.settings.is_none()));
    assert!(!batch.settings.draw_after_prompts);
    let menus = batch.applied_menus.clone().unwrap();
    let menu_ids: Vec<&str> = menus.iter().map(|menu| &menu.id[..]).collect();
    assert_eq!(menu_ids, ["a", "b", "c"]);
    let round = batch.round.clone().unwrap();
    assert_eq!((round.number, round.groups.len()), (1, 2));
    let old = [
        place("first", 1, 7),
        place("first", 1, 8),
        place("second", 1, 7),
        place("second", 1, 8),
    ];
    assert_eq!(places(&studio, BATCH), old);

    // The menus are not in the library any more, so the names come from the old batch.
    let image = batch.images[0].id.clone();
    let restored = studio.queue.restore_settings(&image).unwrap();
    assert_eq!(restored.deleted_menu_names, ["menu a", "menu b", "menu c"]);

    let content = BatchContent {
        prompts: batch.prompts[1..].to_vec(),
        settings: batch.settings,
    };
    studio.queue.save_batch(BATCH, content).unwrap();
    studio.submit_images(BATCH);
    studio.wait_until_done(BATCH).await;

    let new = [place("second", 2, 7), place("second", 2, 8)];
    for studio in [&studio, &studio.restart()] {
        assert_eq!(places(studio, BATCH), [&old[..], &new].concat());
    }
}

#[tokio::test(start_paused = true)]
async fn ac_76_interrupted_batch_of_the_old_version_draws_only_what_is_missing() {
    let studio = Studio::new();
    let status = json!({ "kind": "generating", "samplingStep": 0, "stage": "first" });
    write_batch(&studio, BATCH, "generate", prompts(), status.clone());
    write_image(&studio, 1, BATCH, (0, 0), "a lake");
    write_image(&studio, 2, BATCH, (1, 0), "a valley");
    write_batch(&studio, DIRECT, "direct", json!([]), status);
    write_image(&studio, 3, DIRECT, (0, 0), "a river");

    let studio = studio.restart();
    for id in [BATCH, DIRECT] {
        assert_eq!(reason_of(&studio.status(id)), "server 重新啟動");
        studio.queue.resume_batch(id).unwrap();
        studio.wait_until_done(id).await;
    }

    let jobs = studio.clients.jobs();
    let sent: Vec<(&str, u64)> = jobs
        .iter()
        .map(|job| (&job.prompt[..], job.seed.get()))
        .collect();
    assert_eq!(sent, [("a lake", 8), ("a valley", 8), ("a river", 8)]);
    // Each stage still has its own menus, in the order of the library.
    for job in &jobs {
        let second = job.second_stage.as_ref().unwrap();
        let loras = [&job.first_stage.loras, &second.stage.loras];
        let loras = loras.map(|loras| loras.iter().map(|lora| &lora.lora[..]).collect::<Vec<_>>());
        assert_eq!(loras, [[DUSK, INK], [MIST, INK]]);
    }
    assert_eq!(places(&studio, DIRECT), [(None, 1, 7), (None, 1, 8)]);
}

#[tokio::test(start_paused = true)]
async fn old_image_of_an_unreadable_batch_does_not_stop_the_others() {
    let studio = Studio::new();
    let broken = json!({ "version": 1, "prompts": ["no object"], "settings": {} });
    let path = studio.data_dir().join(format!("batches/{BATCH}.json"));
    fs::write(path, broken.to_string()).unwrap();
    write_image(&studio, 1, BATCH, (0, 0), "a lake");
    let record = studio.data_dir().join(format!("images/{:032x}.json", 1));
    let before = fs::read(&record).unwrap();
    let status = json!({ "kind": "interrupted", "reason": "x", "work": "images" });
    write_batch(&studio, DIRECT, "direct", json!([]), status);

    let studio = studio.restart();
    studio.queue.resume_batch(DIRECT).unwrap();
    studio.wait_until_done(DIRECT).await;

    // The user can still repair the batch, and the image then finds its prompt.
    assert_eq!(fs::read(&record).unwrap(), before);
    let missing = studio.queue.submit_batch(BATCH, Work::Images, None);
    assert!(missing.is_err());
}
