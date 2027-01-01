use std::collections::BTreeSet;
use std::fs::{self, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::Path;

use serde_json::{Value, json};
use studio_server::lora::{
    DrawScope, DrawSettings, LoraMenuContent, LoraMenuItem, MenuError, MenuStore, MissingLoras,
};
use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;

fn existing() -> BTreeSet<String> {
    BTreeSet::from([r"style\ink-wash.safetensors".to_string()])
}

fn sample_content() -> LoraMenuContent {
    LoraMenuContent {
        draw: DrawSettings {
            count: 2,
            min_multiplier: -0.5,
            max_multiplier: 1.25,
            scope: DrawScope::OwnAndPrevious,
        },
        items: vec![LoraMenuItem {
            id: "item-1".to_string(),
            enabled: true,
            lora: r"style\ink-wash.safetensors".to_string(),
            weight: 0.8123,
        }],
    }
}

fn ids(store: &MenuStore) -> Vec<String> {
    store.menus().map(|menu| menu.id.clone()).collect()
}

fn read_json(path: &Path) -> Value {
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}

#[test]
fn new_menu_draws_nothing() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();

    let id = store.create().unwrap();

    let menu = store.menus().next().unwrap();
    assert_eq!(menu.id, id);
    assert_eq!(menu.draw.count, 0);
    assert!(menu.items.is_empty());
}

#[test]
fn saved_menu_is_equal_after_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    store.rename(&id, "  Ink  ").unwrap();
    store
        .save_content(&id, sample_content(), &existing())
        .unwrap();

    let reopened = MenuStore::open(data_dir.path()).unwrap();

    let menu = reopened.menus().next().unwrap();
    assert_eq!(menu.id, id);
    assert_eq!(menu.name, "Ink");
    assert_eq!(menu.draw, sample_content().draw);
    assert_eq!(menu.items, sample_content().items);
}

#[test]
fn only_numbers_from_minus_10_to_10_are_saved() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    let content = |weight, min_multiplier, max_multiplier| {
        let mut content = sample_content();
        content.items[0].weight = weight;
        content.draw.min_multiplier = min_multiplier;
        content.draw.max_multiplier = max_multiplier;
        content
    };
    for limits in [content(-10.0, -10.0, 10.0), content(10.0, 10.0, -10.0)] {
        store.save_content(&id, limits, &existing()).unwrap();
    }
    let before = store.menus().next().unwrap().clone();

    for number in [-10.01, 10.01, 1e300, f64::INFINITY, f64::NAN] {
        for (refused, label) in [
            (
                content(number, 1.0, 1.0),
                r"LoRA「style\ink-wash.safetensors」的權重",
            ),
            (content(1.0, number, 1.0), "權重倍率下限"),
            (content(1.0, 1.0, number), "權重倍率上限"),
        ] {
            let error = store.save_content(&id, refused, &existing()).unwrap_err();
            let expected = format!("{label}要是 -10 到 10 之間的數字。");
            assert_eq!(error.to_string(), expected, "{number}");
        }
    }
    assert_eq!(*store.menus().next().unwrap(), before);
}

/// Without the `float_roundtrip` feature of serde_json, this weight changes when it is read.
#[test]
fn long_weight_is_equal_after_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    let mut content = sample_content();
    content.items[0].weight = 1.0 / 11.0;
    store
        .save_content(&id, content.clone(), &existing())
        .unwrap();

    let reopened = MenuStore::open(data_dir.path()).unwrap();

    assert_eq!(reopened.menus().next().unwrap().items, content.items);
}

#[test]
fn menu_file_has_a_version_and_camel_case_keys() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    store
        .save_content(&id, sample_content(), &existing())
        .unwrap();

    let path = data_dir.path().join(format!("lora-menus/{id}.json"));
    assert_eq!(
        read_json(&path),
        json!({
            "version": 1,
            "name": "新選單",
            "draw": {
                "count": 2,
                "minMultiplier": -0.5,
                "maxMultiplier": 1.25,
                "scope": "ownAndPrevious"
            },
            "items": [{
                "id": "item-1",
                "enabled": true,
                "lora": r"style\ink-wash.safetensors",
                "weight": 0.8123
            }]
        })
    );
}

#[test]
fn missing_files_are_marked_for_the_ui() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    store
        .save_content(&id, sample_content(), &existing())
        .unwrap();
    let menu = store.menus().next().unwrap();

    for (files, missing) in [(existing(), false), (BTreeSet::new(), true)] {
        let marked = serde_json::to_value(menu.mark_missing(&files)).unwrap();
        assert_eq!(
            marked["items"][0],
            json!({
                "id": "item-1",
                "enabled": true,
                "fileMissing": missing,
                "lora": r"style\ink-wash.safetensors",
                "weight": 0.8123
            })
        );
    }
}

#[test]
fn order_is_kept_after_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let a = store.create().unwrap();
    let b = store.create().unwrap();
    let c = store.create().unwrap();

    store.reorder(&[c.clone(), a.clone(), b.clone()]).unwrap();
    let copy = store.duplicate(&c).unwrap();
    store.delete(&a).unwrap();

    let expected = [c, copy, b];
    assert_eq!(ids(&store), expected);
    assert_eq!(ids(&MenuStore::open(data_dir.path()).unwrap()), expected);
}

#[test]
fn copy_has_the_same_content() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    store.rename(&id, "Ink").unwrap();
    store
        .save_content(&id, sample_content(), &existing())
        .unwrap();

    store.duplicate(&id).unwrap();

    let copy = store.menus().nth(1).unwrap();
    assert_eq!(copy.name, "Ink 複本");
    assert_eq!(copy.draw, sample_content().draw);
    assert_eq!(copy.items, sample_content().items);
}

#[test]
fn reorder_needs_every_menu_once() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let a = store.create().unwrap();
    let b = store.create().unwrap();

    for order in [
        vec![a.clone()],
        vec![a.clone(), a.clone()],
        vec![a.clone(), "other".to_string()],
        vec![a.clone(), b.clone(), a.clone()],
    ] {
        let result = store.reorder(&order);
        assert!(matches!(result, Err(MenuError::ListChanged)), "{order:?}");
    }
    assert_eq!(ids(&store), [a, b]);
}

#[test]
fn save_refuses_only_missing_loras_that_are_new() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    store
        .save_content(&id, sample_content(), &existing())
        .unwrap();

    let nothing = BTreeSet::new();
    store.save_content(&id, sample_content(), &nothing).unwrap();

    let mut content = sample_content();
    content.items[0].lora = "gone.safetensors".to_string();
    match store.save_content(&id, content, &nothing) {
        Err(MenuError::MissingLoras(missing)) => {
            assert_eq!(missing, MissingLoras(vec!["gone.safetensors".to_string()]));
        }
        other => panic!("{other:?}"),
    }
    assert_eq!(store.menus().next().unwrap().items, sample_content().items);
}

#[test]
fn unknown_id_and_blank_name_are_refused() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();

    for unknown in ["other", r"..\other", "order"] {
        let result = store.delete(unknown);
        assert!(
            matches!(result, Err(MenuError::NotFound { .. })),
            "{unknown}"
        );
    }
    assert!(matches!(store.rename(&id, "  "), Err(MenuError::BlankName)));
}

#[test]
fn unreadable_menu_is_reported_and_left_alone() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let a = store.create().unwrap();
    let broken = store.create().unwrap();
    let c = store.create().unwrap();
    let broken_path = data_dir.path().join(format!("lora-menus/{broken}.json"));

    for (text, reason) in [
        (r#"{"version":1,"name":"#, "第 1 行的內容不正確"),
        (r#"{"version":2}"#, "不支援版本 2"),
    ] {
        fs::write(&broken_path, text).unwrap();
        let mut store = MenuStore::open(data_dir.path()).unwrap();

        let mut readable = ids(&store);
        readable.reverse();
        store.reorder(&readable).unwrap();
        store.rename(&a, "Renamed").unwrap();

        let unreadable: Vec<_> = store.unreadable_menus().collect();
        assert_eq!(unreadable.len(), 1);
        assert_eq!(unreadable[0].id, broken);
        assert_eq!(unreadable[0].reason, reason);
        assert_eq!(fs::read_to_string(&broken_path).unwrap(), text);
    }

    let order = read_json(&data_dir.path().join("lora-menus/order.json"));
    assert_eq!(order["menuIds"], json!([a, broken, c]));
}

#[test]
fn restored_file_with_an_uppercase_extension_is_listed() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    let menus_dir = data_dir.path().join("lora-menus");
    for (from, to) in [
        (format!("{id}.json"), format!("{id}.JSON")),
        ("order.json".to_string(), "ORDER.JSON".to_string()),
    ] {
        fs::rename(menus_dir.join(from), menus_dir.join(to)).unwrap();
    }

    let mut reopened = MenuStore::open(data_dir.path()).unwrap();
    assert_eq!(ids(&reopened), std::slice::from_ref(&id));
    assert_eq!(reopened.unreadable_menus().count(), 0);

    reopened.rename(&id, "Renamed").unwrap();
    let reopened = MenuStore::open(data_dir.path()).unwrap();
    assert_eq!(ids(&reopened), [id]);
    assert_eq!(reopened.menus().next().unwrap().name, "Renamed");
}

#[test]
fn unreadable_order_is_reported_and_left_alone() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    let order_path = data_dir.path().join("lora-menus/order.json");
    fs::write(&order_path, "{").unwrap();

    let mut store = MenuStore::open(data_dir.path()).unwrap();

    assert!(store.order_problem().is_some());
    assert_eq!(ids(&store), std::slice::from_ref(&id));
    let result = store.create();
    assert!(
        matches!(result, Err(MenuError::OrderFileUnreadable { .. })),
        "{result:?}"
    );
    store.rename(&id, "Renamed").unwrap();
    assert_eq!(fs::read_to_string(&order_path).unwrap(), "{");
}

#[test]
fn interrupted_write_keeps_the_old_menu() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = MenuStore::open(data_dir.path()).unwrap();
    let id = store.create().unwrap();
    store.rename(&id, "Old").unwrap();

    let path = data_dir.path().join(format!("lora-menus/{id}.json"));
    let reader = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .open(&path)
        .unwrap();
    let message = store.rename(&id, "New").unwrap_err().to_string();
    drop(reader);
    assert_eq!(message, "無法儲存選單「New」，原因寫在 server 的紀錄。");
    assert_eq!(store.menus().next().unwrap().name, "Old");

    fs::write(path.with_extension("json.tmp"), r#"{"version":1,"#).unwrap();
    let reopened = MenuStore::open(data_dir.path()).unwrap();
    assert_eq!(reopened.menus().next().unwrap().name, "Old");
    assert_eq!(reopened.unreadable_menus().count(), 0);
}
