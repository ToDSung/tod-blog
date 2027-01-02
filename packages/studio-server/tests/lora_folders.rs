mod common;

use std::fs;
use std::path::PathBuf;

use common::create_junction;
use studio_server::lora::{LoraFolderError, LoraFolders};
use tempfile::TempDir;

fn add_file(path: PathBuf) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, "").unwrap();
}

/// `loras` holds one allowed file and the excluded folder `people` with one file.
fn sample_folders() -> (TempDir, PathBuf, LoraFolders) {
    let root = tempfile::tempdir().unwrap();
    let loras = root.path().join("loras");
    add_file(loras.join(r"style\ink-wash.safetensors"));
    add_file(loras.join(r"people\sample-face.safetensors"));
    let folders = LoraFolders::new(vec![loras.clone()], vec![loras.join("people")]);
    (root, loras, folders)
}

fn names(folders: &LoraFolders) -> Vec<String> {
    folders.scan().unwrap().into_iter().collect()
}

fn assert_excluded(folders: &LoraFolders, name: &str) {
    let result = folders.check(name);
    assert!(
        matches!(result, Err(LoraFolderError::Excluded { .. })),
        "{name}: {result:?}"
    );
}

#[test]
fn ac_28_parent_of_the_excluded_folder() {
    let (_root, _loras, folders) = sample_folders();

    assert_eq!(names(&folders), [r"style\ink-wash.safetensors"]);
    folders.check(r"style\ink-wash.safetensors").unwrap();
    assert_excluded(&folders, r"people\sample-face.safetensors");
    assert_excluded(&folders, r"PEOPLE\Sample-Face.safetensors");
}

#[test]
fn ac_28_junction_to_the_excluded_folder() {
    let (_root, loras, folders) = sample_folders();
    create_junction(&loras.join("friends"), &loras.join("people"));
    assert!(loras.join(r"friends\sample-face.safetensors").is_file());

    assert_eq!(names(&folders), [r"style\ink-wash.safetensors"]);
    assert_excluded(&folders, r"friends\sample-face.safetensors");
}

#[test]
fn ac_28_lora_dir_is_a_junction_to_the_excluded_folder() {
    let (root, loras, _) = sample_folders();
    let link = root.path().join("link");
    create_junction(&link, &loras.join("people"));
    let folders = LoraFolders::new(vec![link], vec![loras.join("people")]);

    assert!(names(&folders).is_empty());
    assert_excluded(&folders, "sample-face.safetensors");
}

#[test]
fn ac_28_excluded_folder_is_given_as_a_junction() {
    let (root, loras, _) = sample_folders();
    let link = root.path().join("link");
    create_junction(&link, &loras.join("people"));
    let folders = LoraFolders::new(vec![loras], vec![link]);

    assert_eq!(names(&folders), [r"style\ink-wash.safetensors"]);
    assert_excluded(&folders, r"people\sample-face.safetensors");
}

#[test]
fn ac_28_folder_becomes_a_junction_after_the_scan() {
    let (_root, loras, folders) = sample_folders();
    add_file(loras.join(r"later\sample-face.safetensors"));
    let name = r"later\sample-face.safetensors";
    assert!(folders.scan().unwrap().contains(name));
    folders.check(name).unwrap();

    fs::remove_dir_all(loras.join("later")).unwrap();
    create_junction(&loras.join("later"), &loras.join("people"));

    assert_excluded(&folders, name);
}

#[test]
fn ac_28_junction_out_of_lora_dirs() {
    let (root, loras, folders) = sample_folders();
    add_file(root.path().join(r"elsewhere\fog.safetensors"));
    create_junction(&loras.join("out"), &root.path().join("elsewhere"));

    assert_eq!(names(&folders), [r"style\ink-wash.safetensors"]);
    let result = folders.check(r"out\fog.safetensors");
    assert!(
        matches!(result, Err(LoraFolderError::OutsideLoraDirs { .. })),
        "{result:?}"
    );
}

#[test]
fn names_that_scan_cannot_list_are_refused() {
    let (root, loras, folders) = sample_folders();
    add_file(root.path().join("fog.safetensors"));
    let absolute = loras.join(r"style\ink-wash.safetensors");

    for name in [
        "",
        absolute.to_str().unwrap(),
        r"..\fog.safetensors",
        r"style\..\style\ink-wash.safetensors",
        r"style\.\ink-wash.safetensors",
        r"style\\ink-wash.safetensors",
        r"\style\ink-wash.safetensors",
        "style/ink-wash.safetensors",
        "C:fog.safetensors",
        r"style\ink-wash.safetensors:other.safetensors",
        r"style\ink-wash",
        r"style.\ink-wash.safetensors",
        r"style \ink-wash.safetensors",
        r"style\ink-wash.safetensors.",
        r"style\ink-wash.safetensors ",
    ] {
        let result = folders.check(name);
        assert!(
            matches!(result, Err(LoraFolderError::InvalidName { .. })),
            "{name}: {result:?}"
        );
    }
}

#[test]
fn unresolved_paths_are_refused() {
    let (root, loras, folders) = sample_folders();
    let gone = root.path().join("gone");
    fs::create_dir(&gone).unwrap();
    create_junction(&loras.join("broken"), &gone);
    fs::remove_dir(&gone).unwrap();

    assert!(folders.check(r"style\no-such-file.safetensors").is_err());
    assert!(folders.check(r"broken\fog.safetensors").is_err());
    assert_eq!(names(&folders), [r"style\ink-wash.safetensors"]);

    for folders in [
        LoraFolders::new(vec![loras.clone()], vec![gone.clone()]),
        LoraFolders::new(vec![loras.clone(), gone], vec![loras.join("people")]),
        LoraFolders::new(vec![loras], vec![]),
    ] {
        assert!(folders.scan().is_err());
        assert!(folders.check(r"style\ink-wash.safetensors").is_err());
    }
}

#[test]
fn messages_do_not_show_absolute_paths() {
    let (root, loras, folders) = sample_folders();
    let gone = LoraFolders::new(vec![root.path().join("gone")], vec![loras.join("people")]);
    let absolute = loras.join(r"style\ink-wash.safetensors");

    let cases = [
        (
            folders.check(absolute.to_str().unwrap()),
            "LoRA「ink-wash.safetensors」的路徑格式不正確，必須是 lora_dirs 內的相對路徑。",
        ),
        (
            gone.check("fog.safetensors"),
            "設定檔的 lora_dirs 有無法開啟的資料夾，完整路徑寫在 server 的紀錄。",
        ),
        (
            folders.check(r"people\sample-face.safetensors"),
            r"LoRA「people\sample-face.safetensors」在 lora_exclude_dirs 排除的資料夾內，不能使用。",
        ),
    ];

    for (result, message) in cases {
        assert_eq!(result.unwrap_err().to_string(), message);
    }
}

#[test]
fn same_name_in_two_folders_is_listed_once_when_both_are_allowed() {
    let root = tempfile::tempdir().unwrap();
    let first = root.path().join("first");
    let second = root.path().join("second");
    for dir in [&first, &second] {
        add_file(dir.join("fog.safetensors"));
        add_file(dir.join(r"mixed\rain.safetensors"));
    }
    let folders = LoraFolders::new(vec![first, second.clone()], vec![second.join("mixed")]);

    assert_eq!(names(&folders), ["fog.safetensors"]);
    assert_excluded(&folders, r"mixed\rain.safetensors");
}

#[test]
fn scan_finds_new_files_and_ignores_other_types() {
    let (_root, loras, folders) = sample_folders();
    add_file(loras.join("notes.txt"));
    add_file(loras.join("Fog.SafeTensors"));

    assert_eq!(
        names(&folders),
        ["Fog.SafeTensors", r"style\ink-wash.safetensors"]
    );
}

#[test]
fn scan_ends_when_a_junction_points_to_its_parent() {
    let (_root, loras, folders) = sample_folders();
    create_junction(&loras.join(r"style\again"), &loras);

    assert_eq!(names(&folders), [r"style\ink-wash.safetensors"]);
}
