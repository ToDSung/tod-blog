use std::fs;

use serde_json::{Value, json};
use studio_server::store::{
    PromptKind, PromptTemplateContent, PromptTemplateError, PromptTemplateStore,
};

fn template(kind: PromptKind, name: &str, text: &str) -> PromptTemplateContent {
    PromptTemplateContent {
        kind,
        name: name.to_string(),
        text: text.to_string(),
    }
}

fn template_texts(store: &PromptTemplateStore) -> Vec<&str> {
    store
        .templates()
        .iter()
        .map(|template| template.content.text.as_str())
        .collect()
}

#[test]
fn template_with_the_same_kind_and_name_is_replaced() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = PromptTemplateStore::open(data_dir.path()).unwrap();
    store
        .save(template(PromptKind::User, "a 湖泊", "舊"))
        .unwrap();
    let id = store.templates()[0].id.clone();

    store
        .save(template(PromptKind::User, " a 湖泊 ", "新"))
        .unwrap();
    store
        .save(template(PromptKind::System, "b 湖泊", "系統"))
        .unwrap();
    store
        .save(template(PromptKind::User, "b 湖泊", "系統"))
        .unwrap();

    for store in [store, PromptTemplateStore::open(data_dir.path()).unwrap()] {
        assert_eq!(template_texts(&store), ["新", "系統", "系統"]);
        assert_eq!(store.templates()[0].id, id);
    }
}

#[test]
fn template_json_equals_the_ui_types() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = PromptTemplateStore::open(data_dir.path()).unwrap();
    store
        .save(template(PromptKind::System, "風景", "寫一句"))
        .unwrap();

    let saved = &store.templates()[0];
    assert_eq!(
        serde_json::to_value(saved).unwrap(),
        json!({ "id": saved.id, "kind": "system", "name": "風景", "text": "寫一句" })
    );
    let path = data_dir.path().join(format!("prompts/{}.json", saved.id));
    assert_eq!(
        serde_json::from_slice::<Value>(&fs::read(path).unwrap()).unwrap(),
        json!({ "version": 1, "kind": "system", "name": "風景", "text": "寫一句" })
    );
}

#[test]
fn template_needs_a_name() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = PromptTemplateStore::open(data_dir.path()).unwrap();

    let result = store.save(template(PromptKind::User, "  ", "文字"));

    assert_eq!(result, Err(PromptTemplateError::BlankName));
    assert!(store.templates().is_empty());
}

#[test]
fn unreadable_template_is_reported_and_left_alone() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = PromptTemplateStore::open(data_dir.path()).unwrap();
    store
        .save(template(PromptKind::User, "湖泊", "舊"))
        .unwrap();
    let id = &store.templates()[0].id;
    let path = data_dir.path().join(format!("prompts/{id}.json"));
    fs::write(&path, "{").unwrap();

    let mut store = PromptTemplateStore::open(data_dir.path()).unwrap();
    store
        .save(template(PromptKind::User, "湖泊", "新"))
        .unwrap();

    assert_eq!(store.unreadable_files().len(), 1);
    assert_eq!(template_texts(&store), ["新"]);
    assert_eq!(fs::read_to_string(&path).unwrap(), "{");
}

#[test]
fn second_file_of_a_template_is_reported_and_left_alone() {
    let data_dir = tempfile::tempdir().unwrap();
    PromptTemplateStore::open(data_dir.path()).unwrap();
    let first = "0".repeat(32);
    let second = "1".repeat(32);
    let text = r#"{ "version": 1, "kind": "user", "name": "湖泊", "text": "舊" }"#;
    let path = |id: &str| data_dir.path().join(format!("prompts/{id}.json"));
    fs::write(path(&first), text).unwrap();
    fs::write(path(&second), text).unwrap();

    let mut store = PromptTemplateStore::open(data_dir.path()).unwrap();
    store
        .save(template(PromptKind::User, "湖泊", "新"))
        .unwrap();

    for store in [store, PromptTemplateStore::open(data_dir.path()).unwrap()] {
        assert_eq!(template_texts(&store), ["新"]);
        let [duplicate] = store.unreadable_files() else {
            panic!("{:?}", store.unreadable_files());
        };
        assert_eq!(duplicate.path, format!("prompts/{second}.json"));
        assert_eq!(
            duplicate.reason,
            format!("種類與名稱和 prompts/{first}.json 相同")
        );
    }
    assert_eq!(fs::read_to_string(path(&second)).unwrap(), text);
}
