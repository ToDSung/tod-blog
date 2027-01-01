mod common;

use std::fs::{self, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

use common::create_junction;
use serde_json::{Value, json};
use studio_server::batch::ImageState;
use studio_server::store::{ImageError, ImageFile, ImageStore};
use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_DELETE, FILE_SHARE_READ};

fn file_json(batch_id: &str, prompt_index: u32, image_index: u32) -> Value {
    json!({
        "batchId": batch_id,
        "promptIndex": prompt_index,
        "imageIndex": image_index,
        "record": {
            "prompt": "清晨的湖泊",
            "template": "{清晨|黃昏}的湖泊",
            "negativePrompt": "",
            "modelSetId": "set-a",
            "modelSetName": "Set A",
            "steps": 5,
            "cfg": 1.5,
            "sampler": "euler",
            "scheduler": "simple",
            "loras": [{ "lora": "ink.safetensors", "weight": 0.8123, "drawn": true }],
            "secondStage": null,
            "width": 768,
            "height": 960,
            "dynamicSeed": null,
            "loraSeed": 22,
            "samplingSeed": 33
        }
    })
}

fn image_file(batch_id: &str, prompt_index: u32, image_index: u32) -> ImageFile {
    serde_json::from_value(file_json(batch_id, prompt_index, image_index)).unwrap()
}

/// Stands for a picture that ComfyUI has just written.
fn write_output(data_dir: &Path) -> PathBuf {
    let output_dir = data_dir.join("comfyui-output");
    fs::create_dir_all(&output_dir).unwrap();
    let picture = output_dir.join("output.png");
    fs::write(&picture, "picture").unwrap();
    picture
}

#[test]
fn added_image_is_equal_after_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = ImageStore::open(data_dir.path()).unwrap();
    let output = write_output(data_dir.path());

    let id = store.add(image_file("batch-1", 2, 1), &output).unwrap();

    assert!(!output.exists());
    for store in [store, ImageStore::open(data_dir.path()).unwrap()] {
        let image = store.get(&id).unwrap();
        assert_eq!(image.file, image_file("batch-1", 2, 1));
        assert_eq!(image.state, ImageState::Complete);
        let picture = store.picture_path(&id).unwrap();
        assert_eq!(fs::read(picture).unwrap(), b"picture");
    }
}

#[test]
fn record_has_the_name_of_the_picture_and_a_version() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = ImageStore::open(data_dir.path()).unwrap();
    let output = write_output(data_dir.path());

    let id = store.add(image_file("batch-1", 2, 1), &output).unwrap();

    let images_dir = data_dir.path().join("images");
    assert!(images_dir.join(format!("{id}.png")).is_file());
    let record = fs::read(images_dir.join(format!("{id}.json"))).unwrap();
    let mut expected = file_json("batch-1", 2, 1);
    expected["version"] = json!(1);
    assert_eq!(serde_json::from_slice::<Value>(&record).unwrap(), expected);
}

#[test]
fn record_without_a_picture_is_incomplete_after_a_restart() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = ImageStore::open(data_dir.path()).unwrap();
    let missing_output = data_dir.path().join("missing.png");

    let error = store
        .add(image_file("batch-1", 0, 0), &missing_output)
        .unwrap_err();

    assert_eq!(error, ImageError::PictureNotMoved);
    for store in [store, ImageStore::open(data_dir.path()).unwrap()] {
        let images = store.images_of("batch-1");
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].state, ImageState::Incomplete);
        let path = store.picture_path(&images[0].id);
        assert_eq!(path, Err(ImageError::NotFound));
    }
}

#[test]
fn picture_stays_in_the_output_when_the_record_cannot_be_written() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = ImageStore::open(data_dir.path()).unwrap();
    let output = write_output(data_dir.path());
    fs::remove_dir(data_dir.path().join("images")).unwrap();

    let error = store.add(image_file("batch-1", 0, 0), &output).unwrap_err();

    assert_eq!(error, ImageError::RecordNotSaved);
    assert!(output.exists());
    assert!(store.images_of("batch-1").is_empty());
}

#[test]
fn images_of_a_batch_are_in_the_order_of_its_prompts() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = ImageStore::open(data_dir.path()).unwrap();
    for (batch_id, prompt_index, image_index) in [
        ("batch-1", 1, 0),
        ("batch-2", 0, 0),
        ("batch-1", 0, 1),
        ("batch-1", 0, 0),
    ] {
        let output = write_output(data_dir.path());
        let file = image_file(batch_id, prompt_index, image_index);
        store.add(file, &output).unwrap();
    }

    let reopened = ImageStore::open(data_dir.path()).unwrap();

    let positions: Vec<(u32, u32)> = reopened
        .images_of("batch-1")
        .iter()
        .map(|image| (image.file.prompt_index, image.file.image_index))
        .collect();
    assert_eq!(positions, [(0, 0), (0, 1), (1, 0)]);
}

#[test]
fn only_incomplete_images_of_the_batch_are_deleted() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = ImageStore::open(data_dir.path()).unwrap();
    let missing_output = data_dir.path().join("missing.png");
    let output = write_output(data_dir.path());
    let complete = store.add(image_file("batch-1", 0, 0), &output).unwrap();
    for batch_id in ["batch-1", "batch-2"] {
        let result = store.add(image_file(batch_id, 0, 1), &missing_output);
        assert_eq!(result, Err(ImageError::PictureNotMoved));
    }

    store.delete_incomplete("batch-1").unwrap();

    for store in [store, ImageStore::open(data_dir.path()).unwrap()] {
        let images = store.images_of("batch-1");
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].id, complete);
        assert_eq!(store.images_of("batch-2").len(), 1);
    }
}

#[test]
fn picture_that_appears_later_keeps_its_record() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = ImageStore::open(data_dir.path()).unwrap();
    let missing_output = data_dir.path().join("missing.png");
    store
        .add(image_file("batch-1", 0, 0), &missing_output)
        .unwrap_err();
    let id = store.images_of("batch-1")[0].id.clone();
    let picture = data_dir.path().join(format!("images/{id}.png"));
    fs::write(&picture, "picture").unwrap();

    store.delete_incomplete("batch-1").unwrap();

    assert_eq!(store.get(&id).unwrap().state, ImageState::Complete);
    assert!(picture.with_extension("json").is_file());
}

#[test]
fn picture_that_cannot_be_checked_is_not_incomplete() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = ImageStore::open(data_dir.path()).unwrap();
    let output = write_output(data_dir.path());
    let id = store.add(image_file("batch-1", 0, 0), &output).unwrap();
    let picture = store.picture_path(&id).unwrap();
    fs::remove_file(&picture).unwrap();
    // Windows cannot resolve a junction that leads to itself, which is not the same as no file.
    create_junction(&picture, &picture);
    assert!(picture.try_exists().is_err());

    let mut reopened = ImageStore::open(data_dir.path()).unwrap();
    reopened.delete_incomplete("batch-1").unwrap();

    assert_eq!(reopened.get(&id).unwrap().state, ImageState::Complete);
    assert!(picture.with_extension("json").is_file());
}

/// Flushing needs write access and renaming does not, so refusing it shows that the store asks
/// for it before the rename. Whether the bytes reach the disk is out of reach for a test.
#[test]
fn picture_that_cannot_be_flushed_is_not_moved() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut store = ImageStore::open(data_dir.path()).unwrap();
    let output = write_output(data_dir.path());
    let reader = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_DELETE)
        .open(&output)
        .unwrap();

    let result = store.add(image_file("batch-1", 0, 0), &output);
    drop(reader);

    assert_eq!(result, Err(ImageError::PictureNotMoved));
    assert!(output.exists());
    assert_eq!(store.images_of("batch-1")[0].state, ImageState::Incomplete);
}

#[test]
fn unreadable_record_is_reported_and_left_alone() {
    let data_dir = tempfile::tempdir().unwrap();
    let images_dir = data_dir.path().join("images");
    fs::create_dir(&images_dir).unwrap();
    let id = "0123456789abcdef0123456789abcdef";
    let record = images_dir.join(format!("{id}.json"));
    fs::write(&record, r#"{"version":2}"#).unwrap();
    fs::write(images_dir.join(format!("{id}.png")), "picture").unwrap();

    let store = ImageStore::open(data_dir.path()).unwrap();

    assert_eq!(store.get(id), Err(ImageError::NotFound));
    assert_eq!(
        store.unreadable_files()[0].path,
        format!("images/{id}.json")
    );
    assert_eq!(store.unreadable_files()[0].reason, "不支援版本 2");
    assert_eq!(fs::read_to_string(&record).unwrap(), r#"{"version":2}"#);
}
