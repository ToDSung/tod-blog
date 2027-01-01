use std::collections::BTreeSet;
use std::fs::{self, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::Path;
use std::time::{Duration, SystemTime};

use studio_server::engine::ApiKey;
use windows_sys::Win32::Storage::FileSystem::{
    FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
};

use crate::common::create_junction;

const MINUTE: Duration = Duration::from_secs(60);

fn key_file_name(digit: &str) -> String {
    format!("studio-server-{}.key", digit.repeat(64))
}

/// Works for a file, a folder and a junction.
fn set_age(path: &Path, age: Duration) {
    OpenOptions::new()
        .write(true)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .unwrap()
        .set_modified(SystemTime::now() - age)
        .unwrap();
}

#[test]
fn only_old_key_files_of_studio_are_deleted() {
    let folder = tempfile::tempdir().unwrap();
    let target = tempfile::tempdir().unwrap();
    let path = |name: &str| folder.path().join(name);
    let write = |name: &str, age| {
        fs::write(path(name), "content").unwrap();
        set_age(&path(name), age);
    };
    let old = 60 * MINUTE;

    write(&key_file_name("0"), old);
    write(&key_file_name("f"), old);

    let recent = key_file_name("1");
    write(&recent, 2 * MINUTE);
    let other_names = [
        key_file_name("A"),
        key_file_name("g"),
        format!("studio-{}.key", "2".repeat(64)),
        format!("studio-server-{}.key", "2".repeat(63)),
        format!("studio-server-{}.key", "2".repeat(65)),
        format!("studio-server-{}.key.bak", "2".repeat(64)),
        format!("my-studio-server-{}.key", "2".repeat(64)),
        "studio-server-.key".to_string(),
    ];
    for name in &other_names {
        write(name, old);
    }
    let directory = key_file_name("3");
    fs::create_dir(path(&directory)).unwrap();
    set_age(&path(&directory), old);
    let junction = key_file_name("4");
    create_junction(&path(&junction), target.path());
    set_age(&path(&junction), old);
    let nested = path("nested").join(key_file_name("5"));
    fs::create_dir(path("nested")).unwrap();
    fs::write(&nested, "content").unwrap();
    set_age(&nested, old);

    ApiKey::delete_leftover_files(folder.path());

    let remaining: BTreeSet<String> = fs::read_dir(folder.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    let mut expected = BTreeSet::from(other_names);
    expected.extend([recent, directory, junction, "nested".to_string()]);
    assert_eq!(remaining, expected);
    assert!(nested.exists());
}

#[test]
fn leftover_key_file_that_cannot_be_deleted_does_not_stop_the_others() {
    let folder = tempfile::tempdir().unwrap();
    let [locked, free] = ["0", "1"].map(|digit| folder.path().join(key_file_name(digit)));
    for path in [&locked, &free] {
        fs::write(path, "content").unwrap();
        set_age(path, 60 * MINUTE);
    }
    let _open = OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&locked)
        .unwrap();

    ApiKey::delete_leftover_files(folder.path());

    assert!(locked.exists());
    assert!(!free.exists());
}
