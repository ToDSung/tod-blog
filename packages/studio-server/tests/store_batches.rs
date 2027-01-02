use std::collections::BTreeSet;
use std::fs::{self, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use studio_server::batch::{
    Batch, BatchContent, BatchImage, BatchSettings, BatchStatus, ImageRecord, PendingWork,
};
use studio_server::store::{BatchError, BatchStore, NewBatch};
use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;

fn settings_json() -> Value {
    json!({
        "promptMode": "generate",
        "systemPrompt": "把主題改寫成一句提示詞。",
        "userPrompt": "{清晨|黃昏}的湖泊",
        "reference": { "id": "reference-1", "fileName": "湖泊.png" },
        "promptCount": 4,
        "dynamicPrompts": true,
        "dynamicSeed": { "mode": "random" },
        "drawAfterPrompts": true,
        "menuIds": ["menu-ink", "menu-weather"],
        "modelSetId": "set-a",
        "steps": 5,
        "cfg": 1.5,
        "sampler": "euler",
        "scheduler": "simple",
        "secondStage": {
            "enabled": true,
            "menuIds": ["menu-weather"],
            "modelSetId": "set-b",
            "steps": 8,
            "cfg": 1,
            "sampler": "dpmpp_2m",
            "scheduler": "normal",
            "upscale": 1.5,
            "denoise": 0.55
        },
        "loraSeed": { "mode": "fixed", "value": 9007199254740892_u64 },
        "negativePrompt": "模糊",
        "width": 768,
        "height": 960,
        "samplingSeed": { "mode": "fixed", "value": 0 },
        "imagesPerPrompt": 3
    })
}

/// The part of the settings that a prompt can have for itself.
fn image_settings_json() -> Value {
    let mut settings = settings_json();
    for key in [
        "promptMode",
        "systemPrompt",
        "userPrompt",
        "reference",
        "promptCount",
        "dynamicPrompts",
        "dynamicSeed",
        "drawAfterPrompts",
    ] {
        remove(&mut settings, "", key);
    }
    settings["imagesPerPrompt"] = json!(1);
    settings
}

fn record_json() -> Value {
    json!({
        "prompt": "清晨的湖泊",
        "template": "{清晨|黃昏}的湖泊",
        "negativePrompt": "模糊",
        "modelSetId": "set-a",
        "modelSetName": "Set A",
        "steps": 5,
        "cfg": 1.5,
        "sampler": "euler",
        "scheduler": "simple",
        "loras": [{ "lora": r"style\ink-wash.safetensors", "weight": 0.8123, "drawn": false }],
        "secondStage": {
            "modelSetId": "set-b",
            "modelSetName": "Set B",
            "steps": 8,
            "cfg": 1,
            "sampler": "dpmpp_2m",
            "scheduler": "normal",
            "loras": [{ "lora": "mist.safetensors", "weight": -0.25, "drawn": true }],
            "upscale": 2,
            "denoise": 0.5
        },
        "width": 768,
        "height": 960,
        "dynamicSeed": 11,
        "loraSeed": 22,
        "samplingSeed": 33
    })
}

fn menu_json(id: &str, lora: &str, file_missing: bool) -> Value {
    json!({
        "id": id,
        "name": "水墨",
        "draw": {
            "count": 2,
            "minMultiplier": 0.8,
            "maxMultiplier": 1.2,
            "scope": "ownAndPrevious"
        },
        "items": [{
            "id": "item-1",
            "enabled": true,
            "fileMissing": file_missing,
            "lora": lora,
            "weight": 0.35
        }]
    })
}

/// Has every field of `Batch` in types.ts, and `modelSetId`, which the UI ignores.
fn batch_json() -> Value {
    json!({
        "id": "batch-1",
        "name": "湖泊",
        "createdAt": "2026-12-31T20:10:00+08:00",
        "status": { "kind": "generating", "samplingStep": 2, "stage": "second" },
        "settings": settings_json(),
        "prompts": [
            { "id": "prompt-1", "text": "清晨的湖泊", "settings": null },
            { "id": "prompt-2", "text": "湖泊", "settings": image_settings_json() }
        ],
        "appliedMenus": [
            menu_json("menu-ink", "ink.safetensors", false),
            menu_json("menu-weather", "mist.safetensors", true)
        ],
        "round": {
            "number": 2,
            "groups": [
                { "promptId": "prompt-1", "imageCount": 3 },
                { "promptId": "prompt-2", "imageCount": 1 }
            ]
        },
        "images": [
            {
                "id": "image-1",
                "promptId": "prompt-1",
                "round": 1,
                "record": record_json(),
                "state": "complete"
            },
            {
                "id": "image-2",
                "promptId": null,
                "round": 2,
                "record": record_json(),
                "state": "incomplete"
            }
        ]
    })
}

fn origins_json() -> Value {
    json!({
        "prompt-1": { "dynamicSeed": 11, "template": "{清晨|黃昏}的湖泊" },
        "prompt-2": { "dynamicSeed": null, "template": "湖泊" }
    })
}

fn parse<T: DeserializeOwned>(json: Value) -> T {
    serde_json::from_value(json).unwrap()
}

/// Adds the fields that only the server has.
fn parse_batch(mut json: Value) -> Batch {
    json["promptOrigins"] = origins_json();
    json["redrawnRecord"] = record_json();
    parse(json)
}

fn remove(json: &mut Value, parent: &str, key: &str) {
    let fields = json.pointer_mut(parent).unwrap().as_object_mut().unwrap();
    assert!(fields.remove(key).is_some(), "{parent}/{key}");
}

/// JavaScript does not distinguish `1` from `1.0`, so the comparison must not either.
fn with_float_numbers(json: Value) -> Value {
    match json {
        Value::Number(number) => json!(number.as_f64().unwrap()),
        Value::Array(items) => items.into_iter().map(with_float_numbers).collect(),
        Value::Object(fields) => fields
            .into_iter()
            .map(|(key, value)| (key, with_float_numbers(value)))
            .collect(),
        other => other,
    }
}

fn assert_same_json(written: &impl Serialize, expected: Value) {
    let written = serde_json::to_value(written).unwrap();
    assert_eq!(with_float_numbers(written), with_float_numbers(expected));
}

fn batch_path(data_dir: &Path, id: &str) -> PathBuf {
    data_dir.join(format!("batches/{id}.json"))
}

fn create_draft(store: &mut BatchStore) -> String {
    store
        .create(NewBatch::draft(parse(settings_json())))
        .unwrap()
}

/// Stores a batch that has a value in every field.
fn create_full_batch(store: &mut BatchStore) -> Batch {
    let id = create_draft(store);
    let batch = Batch {
        id,
        ..parse_batch(batch_json())
    };
    store.save(batch.clone()).unwrap();
    batch
}

#[test]
fn batch_json_equals_the_ui_types() {
    let mut batch = parse_batch(batch_json());
    batch.id = "batch-1".to_string();
    let images: Vec<BatchImage> = parse(batch_json()["images"].clone());
    let existing = BTreeSet::from(["ink.safetensors".to_string()]);

    assert_same_json(&batch.view(images, &existing), batch_json());
}

#[test]
fn empty_values_are_written_as_null() {
    let mut json = batch_json();
    json["status"] = json!({ "kind": "draft" });
    json["appliedMenus"] = Value::Null;
    json["round"] = Value::Null;
    json["settings"]["reference"] = Value::Null;
    json["images"][0]["record"]["secondStage"] = Value::Null;
    json["images"][0]["record"]["dynamicSeed"] = Value::Null;
    let mut batch = parse_batch(json.clone());
    batch.id = "batch-1".to_string();
    let images: Vec<BatchImage> = parse(json["images"].clone());

    assert_same_json(&batch.view(images, &BTreeSet::new()), json);
}

#[test]
fn content_json_equals_the_ui_types() {
    let json = json!({
        "prompts": [{ "id": "prompt-1", "text": "晨霧", "settings": null }],
        "settings": settings_json()
    });

    assert_same_json(&parse::<BatchContent>(json.clone()), json);
}

#[test]
fn every_status_equals_the_ui_types() {
    for json in [
        json!({ "kind": "draft" }),
        json!({ "kind": "prompting", "regeneratingId": null }),
        json!({ "kind": "prompting", "regeneratingId": "prompt-1" }),
        json!({ "kind": "review" }),
        json!({ "kind": "queued", "work": "prompts", "regeneratingId": null }),
        json!({ "kind": "queued", "work": "images" }),
        json!({ "kind": "generating", "samplingStep": 0, "stage": "first" }),
        json!({ "kind": "paused", "since": "2026-12-31T20:10:00+08:00", "work": "images" }),
        json!({
            "kind": "interrupted",
            "reason": "引擎已停止",
            "work": "prompts",
            "regeneratingId": "prompt-1"
        }),
        json!({ "kind": "done" }),
        json!({ "kind": "cancelled" }),
    ] {
        assert_same_json(&parse::<BatchStatus>(json.clone()), json);
    }
}

#[test]
fn values_outside_the_ui_types_are_refused() {
    for (pointer, value) in [
        ("/secondStage/upscale", json!(3)),
        ("/promptMode", json!("other")),
        ("/samplingSeed", json!({ "mode": "fixed" })),
        ("/samplingSeed/value", json!(-1)),
        ("/samplingSeed/value", json!(9_007_199_254_740_893_u64)),
        ("/steps", json!(1.5)),
    ] {
        let mut settings = settings_json();
        *settings.pointer_mut(pointer).unwrap() = value;
        assert!(
            serde_json::from_value::<BatchSettings>(settings).is_err(),
            "{pointer}"
        );
    }
}

/// Otherwise a record without `secondStage` would be drawn with one stage.
#[test]
fn missing_nullable_keys_are_refused() {
    let mut full = batch_json();
    full["promptOrigins"] = origins_json();
    full["redrawnRecord"] = record_json();
    full["status"] = json!({ "kind": "prompting", "regeneratingId": null });
    parse::<Batch>(full.clone());

    for (parent, key) in [
        ("", "appliedMenus"),
        ("", "round"),
        ("/prompts/0", "settings"),
        ("/round/groups/0", "promptId"),
        ("", "redrawnRecord"),
        ("", "promptOrigins"),
        ("/promptOrigins/prompt-2", "dynamicSeed"),
        ("/settings", "reference"),
        ("/redrawnRecord", "secondStage"),
        ("/redrawnRecord", "dynamicSeed"),
        ("/status", "regeneratingId"),
    ] {
        let mut json = full.clone();
        remove(&mut json, parent, key);
        let result = serde_json::from_value::<Batch>(json);
        assert!(result.is_err(), "{parent}/{key}");
    }

    let mut queued = json!({ "kind": "queued", "work": "prompts", "regeneratingId": null });
    remove(&mut queued, "", "regeneratingId");
    assert!(serde_json::from_value::<BatchStatus>(queued).is_err());
}

#[test]
fn prompt_origins_survive_an_edit_and_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let mut batch = create_full_batch(&mut store);
    let content: BatchContent = parse(json!({
        "prompts": [
            { "id": "prompt-1", "text": "修改後的湖泊", "settings": null },
            { "id": "added", "text": "手動新增的 {山谷}", "settings": null }
        ],
        "settings": settings_json()
    }));

    batch.set_content(content.clone());
    store.save(batch).unwrap();

    let reopened = BatchStore::open(data_dir.path()).unwrap();
    let batch = &reopened.batches()[0];
    assert_eq!(batch.prompts, content.prompts);
    assert_same_json(&batch.prompt_origins, origins_json());
    assert_same_json(
        &batch.origin_of(&batch.prompts[0]),
        origins_json()["prompt-1"].clone(),
    );
    assert_same_json(
        &batch.origin_of(&batch.prompts[1]),
        json!({ "dynamicSeed": null, "template": "手動新增的 {山谷}" }),
    );
}

#[test]
fn batches_of_the_same_second_keep_their_order_after_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    for _ in 0..8 {
        create_draft(&mut store);
        thread::sleep(Duration::from_millis(2));
    }

    let reopened = BatchStore::open(data_dir.path()).unwrap();

    assert_eq!(reopened.batches(), store.batches());
}

#[test]
fn extension_in_upper_case_is_read_too() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let id = create_draft(&mut store);
    let path = batch_path(data_dir.path(), &id);
    fs::rename(&path, path.with_extension("JSON")).unwrap();

    let reopened = BatchStore::open(data_dir.path()).unwrap();

    assert_eq!(reopened.batches(), store.batches());
}

#[test]
fn new_batch_is_named_after_its_creation_time() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();

    let id = create_draft(&mut store);

    let batch = store.get(&id).unwrap();
    // For example `2026-01-05T09:05:00.042+08:00` and `1/5 09:05`.
    let (date, time) = batch.created_at.split_once('T').unwrap();
    let mut parts = date.split('-').skip(1);
    let month = parts.next().unwrap().trim_start_matches('0');
    let day = parts.next().unwrap().trim_start_matches('0');
    assert_eq!(batch.name, format!("{month}/{day} {}", &time[..5]));
    assert_eq!(batch.status, BatchStatus::Draft);
}

#[test]
fn batch_is_equal_after_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let batch = create_full_batch(&mut store);

    let reopened = BatchStore::open(data_dir.path()).unwrap();

    assert_eq!(reopened.batches(), [batch]);
    assert!(reopened.unreadable_files().is_empty());
}

#[test]
fn batch_file_has_a_version_and_the_data_of_the_queue() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let batch = create_full_batch(&mut store);

    let file = fs::read(batch_path(data_dir.path(), &batch.id)).unwrap();

    let mut expected = batch_json();
    expected["version"] = json!(2);
    expected["promptOrigins"] = origins_json();
    expected["redrawnRecord"] = record_json();
    let fields = expected.as_object_mut().unwrap();
    fields.remove("id");
    fields.remove("images");
    for menu in fields["appliedMenus"].as_array_mut().unwrap() {
        let item = menu["items"][0].as_object_mut().unwrap();
        item.remove("fileMissing");
    }
    assert_same_json(&serde_json::from_slice::<Value>(&file).unwrap(), expected);
}

#[test]
fn redraw_keeps_the_record_and_the_menus() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let original = parse_batch(batch_json());
    let record: ImageRecord = parse(record_json());
    let queued = BatchStatus::Queued {
        pending: PendingWork::Images,
    };

    let new = NewBatch {
        status: queued.clone(),
        applied_menus: original.applied_menus.clone(),
        redrawn_record: Some(record.clone()),
        ..NewBatch::draft(original.settings)
    };
    store.create(new).unwrap();

    let reopened = BatchStore::open(data_dir.path()).unwrap();
    let batch = &reopened.batches()[0];
    assert_eq!(batch.status, queued);
    assert_eq!(batch.applied_menus, original.applied_menus);
    assert_eq!(batch.redrawn_record, Some(record));
}

#[test]
fn batches_are_sorted_from_new_to_old_after_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    for day in ["02", "03", "01"] {
        let id = create_draft(&mut store);
        let mut batch = store.get(&id).unwrap().clone();
        batch.created_at = format!("2026-01-{day}T09:00:00+08:00");
        batch.name = day.to_string();
        store.save(batch).unwrap();
    }

    let reopened = BatchStore::open(data_dir.path()).unwrap();

    let names: Vec<&str> = reopened.batches().iter().map(|b| b.name.as_str()).collect();
    assert_eq!(names, ["03", "02", "01"]);
}

#[test]
fn deleted_batch_is_gone_after_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let deleted = create_draft(&mut store);
    let kept = create_draft(&mut store);

    store.delete(&deleted).unwrap();

    assert_eq!(store.get(&deleted), Err(BatchError::NotFound));
    let reopened = BatchStore::open(data_dir.path()).unwrap();
    assert_eq!(reopened.batches().len(), 1);
    assert_eq!(reopened.batches()[0].id, kept);
}

#[test]
fn interruption_before_the_rename_keeps_the_old_batch() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let old = create_full_batch(&mut store);
    let path = batch_path(data_dir.path(), &old.id);
    let old_file = fs::read(&path).unwrap();
    let mut changed = old.clone();
    changed.name = "海岸".to_string();

    // Windows refuses to replace a file that is open without FILE_SHARE_DELETE.
    let reader = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .open(&path)
        .unwrap();
    let error = store.save(changed).unwrap_err();
    drop(reader);

    assert_eq!(
        error.to_string(),
        "無法儲存批次「海岸」，原因寫在 server 的紀錄。"
    );
    assert_eq!(fs::read(&path).unwrap(), old_file);
    assert_eq!(store.get(&old.id).unwrap(), &old);

    // What a server that ended during the write leaves behind.
    fs::write(path.with_extension("json.tmp"), r#"{"version":1,"na"#).unwrap();
    let reopened = BatchStore::open(data_dir.path()).unwrap();
    assert_eq!(reopened.batches(), [old]);
    assert!(reopened.unreadable_files().is_empty());
}

#[test]
fn unreadable_batches_are_reported_and_left_alone() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let good = create_draft(&mut store);
    let broken = create_draft(&mut store);
    let broken_path = batch_path(data_dir.path(), &broken);

    for (text, reason) in [
        (r#"{"version":1,"#, "第 1 行不是正確的 JSON"),
        (r#"{"version":1}"#, "內容缺少欄位，或欄位的值不正確"),
        (r#"{"version":2}"#, "內容缺少欄位，或欄位的值不正確"),
        (r#"{"version":3}"#, "不支援版本 3"),
    ] {
        fs::write(&broken_path, text).unwrap();

        let mut store = BatchStore::open(data_dir.path()).unwrap();
        store.interrupt_after_restart();
        let batch = Batch {
            id: broken.clone(),
            ..store.get(&good).unwrap().clone()
        };
        assert_eq!(store.save(batch), Err(BatchError::NotFound));
        assert_eq!(store.delete(&broken), Err(BatchError::NotFound));
        create_draft(&mut store);

        let [unreadable] = store.unreadable_files() else {
            panic!("{:?}", store.unreadable_files());
        };
        assert_eq!(unreadable.path, format!("batches/{broken}.json"));
        assert_eq!(unreadable.reason, reason);
        assert!(store.get(&good).is_ok());
        assert_eq!(fs::read_to_string(&broken_path).unwrap(), text);
    }
}

#[test]
fn file_that_the_server_did_not_name_is_reported() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let id = create_draft(&mut store);
    let copy = data_dir.path().join("batches/copy.json");
    fs::copy(batch_path(data_dir.path(), &id), copy).unwrap();

    let reopened = BatchStore::open(data_dir.path()).unwrap();

    assert_eq!(reopened.batches().len(), 1);
    assert_eq!(reopened.unreadable_files()[0].path, "batches/copy.json");
}

#[test]
fn ids_cannot_leave_the_folder() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = BatchStore::open(data_dir.path()).unwrap();
    let batch = create_full_batch(&mut store);
    let outside = data_dir.path().join("outside.json");
    fs::write(&outside, "untouched").unwrap();

    for id in [r"..\outside", "../outside", ""] {
        let changed = Batch {
            id: id.to_string(),
            ..batch.clone()
        };
        assert_eq!(store.save(changed), Err(BatchError::NotFound), "{id}");
        assert_eq!(store.delete(id), Err(BatchError::NotFound), "{id}");
    }
    assert_eq!(fs::read_to_string(&outside).unwrap(), "untouched");
}

#[test]
fn restart_interrupts_only_unfinished_batches() {
    let whole_list = || PendingWork::Prompts {
        regenerating_id: None,
    };
    let one_prompt = || PendingWork::Prompts {
        regenerating_id: Some("prompt-1".to_string()),
    };
    let cases = [
        (json!({ "kind": "draft" }), None),
        (json!({ "kind": "review" }), None),
        (json!({ "kind": "done" }), None),
        (json!({ "kind": "cancelled" }), None),
        (
            json!({ "kind": "interrupted", "reason": "引擎已停止", "work": "images" }),
            None,
        ),
        (
            json!({ "kind": "prompting", "regeneratingId": "prompt-1" }),
            Some(one_prompt()),
        ),
        (
            json!({ "kind": "queued", "work": "prompts", "regeneratingId": null }),
            Some(whole_list()),
        ),
        (
            json!({ "kind": "generating", "samplingStep": 3, "stage": "first" }),
            Some(PendingWork::Images),
        ),
        (
            json!({ "kind": "paused", "since": "2026-12-31T20:10:00+08:00", "work": "images" }),
            Some(PendingWork::Images),
        ),
    ];

    for (status, pending) in cases {
        let data_dir = tempfile::tempdir().unwrap();
        let mut store = BatchStore::open(data_dir.path()).unwrap();
        let mut expected = create_full_batch(&mut store);
        expected.status = parse(status);
        store.save(expected.clone()).unwrap();

        let mut reopened = BatchStore::open(data_dir.path()).unwrap();
        assert_eq!(reopened.batches(), [expected.clone()]);
        reopened.interrupt_after_restart();

        if let Some(pending) = pending {
            expected.status = BatchStatus::Interrupted {
                reason: "server 重新啟動".to_string(),
                pending,
            };
        }
        assert_eq!(reopened.batches(), [expected.clone()]);
        let reopened = BatchStore::open(data_dir.path()).unwrap();
        assert_eq!(reopened.batches(), [expected]);
    }
}
