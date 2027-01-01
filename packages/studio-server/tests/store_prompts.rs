mod common;

use std::fs;
use std::path::Path;

use common::create_junction;
use serde_json::{Value, json};
use studio_server::store::{
    PromptFileError, PromptFiles, PromptKind, PromptTemplateContent, PromptTemplateError,
    PromptTemplateStore,
};
use tempfile::TempDir;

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

/// Holds `prompts/`, with `secret.txt` and `other/secret.txt` next to it.
fn folder_with_prompts(entries: &[(&str, &[u8])]) -> TempDir {
    let folder = tempfile::tempdir().unwrap();
    fs::create_dir_all(folder.path().join("prompts/sub")).unwrap();
    fs::create_dir(folder.path().join("other")).unwrap();
    fs::write(folder.path().join("secret.txt"), "秘密").unwrap();
    fs::write(folder.path().join("other/secret.txt"), "秘密").unwrap();
    for (name, content) in entries {
        fs::write(folder.path().join("prompts").join(name), content).unwrap();
    }
    folder
}

fn prompt_files(folder: &Path) -> PromptFiles {
    PromptFiles::new(vec![folder.join("prompts")])
}

fn names(files: &PromptFiles) -> Vec<String> {
    files.list().into_iter().map(|file| file.name).collect()
}

#[test]
fn text_files_below_every_folder_are_listed_and_read() {
    let first = folder_with_prompts(&[
        ("lake.txt", "湖泊".as_bytes()),
        ("sub/valley.TXT", "\u{feff}谷地\r\n".as_bytes()),
        ("notes.md", b"x"),
    ]);
    let second = folder_with_prompts(&[("lake.txt", "另一座湖泊".as_bytes())]);
    let files = PromptFiles::new(vec![
        first.path().join("prompts"),
        first.path().join("missing"),
        second.path().join("prompts"),
    ]);

    let list = files.list();

    assert_eq!(
        serde_json::to_value(&list).unwrap(),
        json!([
            { "id": "0/lake.txt", "name": "lake.txt" },
            { "id": "0/sub/valley.TXT", "name": "sub/valley.TXT" },
            { "id": "2/lake.txt", "name": "lake.txt" }
        ])
    );
    let texts: Vec<String> = list
        .iter()
        .map(|file| files.read(&file.id).unwrap())
        .collect();
    assert_eq!(texts, ["湖泊", "谷地\r\n", "另一座湖泊"]);
}

#[test]
fn ids_that_leave_the_folder_are_refused() {
    let folder = folder_with_prompts(&[("lake.txt", b"1"), ("notes.md", b"2")]);
    let files = prompt_files(folder.path());
    assert!(files.read("0/lake.txt").is_ok());
    let outside = folder.path().join("secret.txt").display().to_string();
    let inside = folder.path().join("prompts/lake.txt").display().to_string();

    for id in [
        "0/../secret.txt",
        r"0/..\secret.txt",
        "0/sub/../lake.txt",
        "0/sub/../../secret.txt",
        "0//lake.txt",
        "0/lake.txt:stream.txt",
        "0/notes.md",
        "0/sub",
        "0/",
        "0",
        "1/lake.txt",
        "-1/lake.txt",
        "lake.txt",
        "",
        &format!("0/{outside}"),
        &format!("0/{inside}"),
        &outside,
    ] {
        assert_eq!(files.read(id), Err(PromptFileError::NotFound), "{id}");
    }
}

#[test]
fn junction_that_leaves_the_folder_is_refused() {
    let folder = folder_with_prompts(&[("lake.txt", b"1")]);
    let prompts = folder.path().join("prompts");
    create_junction(&prompts.join("link"), &folder.path().join("other"));
    assert!(prompts.join("link/secret.txt").is_file());
    let files = prompt_files(folder.path());

    assert_eq!(names(&files), ["lake.txt"]);
    assert_eq!(
        files.read("0/link/secret.txt"),
        Err(PromptFileError::NotFound)
    );
}

#[test]
fn junction_to_its_own_parent_does_not_loop() {
    let folder = folder_with_prompts(&[("lake.txt", b"1")]);
    let prompts = folder.path().join("prompts");
    create_junction(&prompts.join("sub/up"), &prompts);

    assert_eq!(names(&prompt_files(folder.path())), ["lake.txt"]);
}

#[test]
fn file_that_is_not_utf8_is_refused() {
    let big5 = [0xb4, 0xfa, 0xb8, 0xd5];
    let folder = folder_with_prompts(&[("old.txt", &big5)]);

    let error = prompt_files(folder.path()).read("0/old.txt").unwrap_err();

    assert_eq!(
        error.to_string(),
        "文字檔「old.txt」不是 UTF-8 編碼，請另存成 UTF-8 再載入。"
    );
}
