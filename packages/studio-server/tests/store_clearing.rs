//! What `clear_on_exit` deletes, and above all what it does not.

mod common;

use std::fs::{self, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

use common::create_junction;
use studio_server::store::{clear, finish_clearing, mark_for_clearing};
use tempfile::TempDir;

const ID: &str = "0a1b2c3d4e5f60718293a4b5c6d7e8f9";
const FOLDERS: [&str; 4] = ["batches", "images", "references", "comfyui-output"];

/// The files that the server writes into the four folders.
fn own_files() -> Vec<String> {
    [
        "batches/ID.json",
        "batches/ID.json.tmp",
        "images/ID.json",
        "images/ID.json.tmp",
        "images/ID.png",
        "references/ID.png",
        "references/ID.jpg",
        "references/ID.webp",
        "references/ID.webp.tmp",
        "comfyui-output/ID_00001_.png",
        "comfyui-output/ID_123456_.png",
    ]
    .map(|name| name.replace("ID", ID))
    .to_vec()
}

/// Files of the server in other folders, and files of the user in the four folders.
fn other_files() -> Vec<String> {
    let mut files = vec![
        ".gitignore".to_string(),
        "notes.txt".to_string(),
        format!("{ID}.json"),
        "new-batch.json".to_string(),
        format!("lora-menus/{ID}.json"),
        "lora-menus/order.json".to_string(),
        format!("prompts/{ID}.json"),
        "logs/resources-2026-01-31.jsonl".to_string(),
        "logs/comfyui.log".to_string(),
        "engines/basalt.json".to_string(),
        format!("batches/{ID}.png"),
        format!("batches/{ID}_00001_.png"),
        format!("images/{ID}.jpg"),
        format!("images/{ID}.png.tmp"),
        format!("images/{ID}_00001_.png"),
        format!("references/{ID}.json"),
        format!("references/{ID}.gif"),
        format!("comfyui-output/{ID}.png"),
        format!("comfyui-output/{ID}_1_.png"),
        format!("comfyui-output/{ID}_0000a_.png"),
        format!("comfyui-output/{ID}_00001_.webp"),
        format!("comfyui-output/a{ID}_00001_.png"),
        "comfyui-output/ComfyUI_00001_.png".to_string(),
    ];
    for folder in FOLDERS {
        for name in [
            "lake.png".to_string(),
            "lake.json".to_string(),
            ID.to_string(),
            format!("{ID} copy.png"),
            format!("{ID}.json.bak"),
            format!("{}.json", &ID[1..]),
            format!("backup/{ID}.json"),
            format!("backup/{ID}.png"),
        ] {
            files.push(format!("{folder}/{name}"));
        }
    }
    files
}

fn write_files(data_dir: &Path, files: &[String]) {
    for file in files {
        let path = data_dir.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, file).unwrap();
    }
}

/// Every file below the folder, with `/` between the parts.
fn list(dir: &Path) -> Vec<String> {
    fn collect(root: &Path, dir: &Path, files: &mut Vec<String>) {
        for entry in fs::read_dir(dir).unwrap() {
            let entry = entry.unwrap();
            if entry.file_type().unwrap().is_dir() {
                collect(root, &entry.path(), files);
            } else {
                let path = entry.path();
                let name = path.strip_prefix(root).unwrap().to_str().unwrap();
                files.push(name.replace('\\', "/"));
            }
        }
    }
    let mut files = Vec::new();
    collect(dir, dir, &mut files);
    files.sort();
    files
}

fn sorted(mut files: Vec<String>) -> Vec<String> {
    files.sort();
    files
}

fn full_data_dir() -> TempDir {
    let data_dir = tempfile::tempdir().unwrap();
    write_files(data_dir.path(), &own_files());
    write_files(data_dir.path(), &other_files());
    data_dir
}

#[test]
fn ac_57_only_files_with_the_names_of_the_server_are_deleted() {
    let data_dir = full_data_dir();

    clear(data_dir.path(), true).unwrap();

    assert_eq!(list(data_dir.path()), sorted(other_files()));
}

#[test]
fn id_in_upper_case_is_kept() {
    let data_dir = tempfile::tempdir().unwrap();
    let file = format!("images/{}.png", ID.to_uppercase());
    write_files(data_dir.path(), std::slice::from_ref(&file));

    clear(data_dir.path(), true).unwrap();

    assert_eq!(list(data_dir.path()), [file]);
}

#[test]
fn folder_that_is_a_junction_is_not_followed() {
    for folder in FOLDERS {
        let data_dir = full_data_dir();
        let elsewhere = tempfile::tempdir().unwrap();
        let target = elsewhere.path().join("target");
        fs::rename(data_dir.path().join(folder), &target).unwrap();
        create_junction(&data_dir.path().join(folder), &target);
        let before = list(&target);

        clear(data_dir.path(), true).unwrap();

        assert_eq!(list(&target), before, "{folder}");
        assert!(fs::symlink_metadata(data_dir.path().join(folder)).is_ok());
        for other in FOLDERS.iter().filter(|other| **other != folder) {
            let own = own_files();
            let mut own = own.iter().filter(|file| file.starts_with(other));
            assert!(own.all(|file| !data_dir.path().join(file).exists()));
        }
    }
}

#[test]
fn junction_or_folder_with_the_name_of_a_picture_is_kept() {
    let data_dir = tempfile::tempdir().unwrap();
    let elsewhere = tempfile::tempdir().unwrap();
    let file = format!("{ID}.png");
    write_files(elsewhere.path(), std::slice::from_ref(&file));
    let images = data_dir.path().join("images");
    fs::create_dir_all(images.join(format!("{}.png", ID.replace('0', "1")))).unwrap();
    create_junction(&images.join(&file), elsewhere.path());

    clear(data_dir.path(), true).unwrap();

    assert_eq!(list(elsewhere.path()), [file]);
    assert_eq!(fs::read_dir(&images).unwrap().count(), 2);
}

#[test]
fn missing_folders_are_no_failure() {
    let data_dir = tempfile::tempdir().unwrap();

    clear(data_dir.path(), true).unwrap();
    clear(&data_dir.path().join("missing"), true).unwrap();
    finish_clearing(data_dir.path(), true).unwrap();

    assert!(list(data_dir.path()).is_empty());
}

/// Nobody can delete the file while the returned one is open.
fn hold(path: &Path) -> fs::File {
    let mut options = OpenOptions::new();
    options.read(true).share_mode(0).open(path).unwrap()
}

#[test]
fn ac_59_next_start_finishes_what_the_exit_could_not_delete() {
    let data_dir = full_data_dir();
    let held: PathBuf = data_dir.path().join(format!("images/{ID}.png"));
    let file = hold(&held);
    mark_for_clearing(data_dir.path()).unwrap();

    clear(data_dir.path(), true).unwrap_err();
    assert!(held.exists());
    // One file does not keep the others.
    assert!(!data_dir.path().join(format!("images/{ID}.json")).exists());
    assert!(
        !data_dir
            .path()
            .join(format!("references/{ID}.png"))
            .exists()
    );
    drop(file);
    finish_clearing(data_dir.path(), true).unwrap();

    assert_eq!(list(data_dir.path()), sorted(other_files()));
}

#[test]
fn marker_never_outlives_the_start() {
    let data_dir = full_data_dir();
    let held = data_dir.path().join(format!("images/{ID}.png"));
    let file = hold(&held);
    mark_for_clearing(data_dir.path()).unwrap();

    finish_clearing(data_dir.path(), true).unwrap();
    drop(file);
    // As after a crash of the server that has just started.
    write_files(data_dir.path(), &own_files());
    finish_clearing(data_dir.path(), true).unwrap();

    let all = [own_files(), other_files()].concat();
    assert_eq!(list(data_dir.path()), sorted(all));
}

#[test]
fn leftover_marker_deletes_nothing_when_the_setting_is_off() {
    let data_dir = full_data_dir();
    let before = list(data_dir.path());
    mark_for_clearing(data_dir.path()).unwrap();

    finish_clearing(data_dir.path(), false).unwrap();
    assert_eq!(list(data_dir.path()), before);
    finish_clearing(data_dir.path(), true).unwrap();

    assert_eq!(list(data_dir.path()), before);
}

#[test]
fn nothing_is_deleted_at_the_start_without_a_marker() {
    let data_dir = full_data_dir();
    let before = list(data_dir.path());

    finish_clearing(data_dir.path(), true).unwrap();

    assert_eq!(list(data_dir.path()), before);
}

#[test]
fn next_start_clears_again_when_an_engine_has_not_ended() {
    let data_dir = full_data_dir();
    mark_for_clearing(data_dir.path()).unwrap();

    clear(data_dir.path(), false).unwrap();
    assert!(!data_dir.path().join(format!("images/{ID}.png")).exists());
    let late = format!("comfyui-output/{ID}_00001_.png");
    write_files(data_dir.path(), std::slice::from_ref(&late));
    finish_clearing(data_dir.path(), true).unwrap();

    assert_eq!(list(data_dir.path()), sorted(other_files()));
}
