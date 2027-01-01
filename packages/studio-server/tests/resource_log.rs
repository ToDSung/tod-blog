use std::fs;
use std::path::Path;

use serde_json::json;
use studio_server::store::{Date, LocalTime, ResourceLog};

fn noon(year: u16, month: u16, day: u16) -> LocalTime {
    LocalTime {
        date: Date { year, month, day },
        hour: 12,
        minute: 0,
        second: 0,
        utc_offset_minutes: 480,
    }
}

fn names_in(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

#[test]
fn each_day_gets_its_own_file() {
    let data_dir = tempfile::tempdir().unwrap();
    let mut log = ResourceLog::new(data_dir.path());

    log.write(noon(2026, 12, 31), &json!({ "n": 1 })).unwrap();
    log.write(noon(2026, 12, 31), &json!({ "n": 2 })).unwrap();
    log.write(noon(2027, 1, 1), &json!({ "n": 3 })).unwrap();

    let logs_dir = data_dir.path().join("logs");
    let read = |name| fs::read_to_string(logs_dir.join(name)).unwrap();
    assert_eq!(read("resources-2026-12-31.jsonl"), "{\"n\":1}\n{\"n\":2}\n");
    assert_eq!(read("resources-2027-01-01.jsonl"), "{\"n\":3}\n");
}

#[test]
fn old_files_are_deleted_at_the_start_and_when_the_day_changes() {
    let data_dir = tempfile::tempdir().unwrap();
    let logs_dir = data_dir.path().join("logs");
    fs::create_dir(&logs_dir).unwrap();
    for name in [
        "resources-2026-01-29.jsonl",
        "resources-2026-01-30.jsonl",
        "resources-2026-01-31.jsonl",
    ] {
        fs::write(logs_dir.join(name), "").unwrap();
    }
    let mut log = ResourceLog::new(data_dir.path());

    // 30 days after January 30.
    log.write(noon(2026, 3, 1), &json!({})).unwrap();
    assert_eq!(
        names_in(&logs_dir),
        [
            "resources-2026-01-30.jsonl",
            "resources-2026-01-31.jsonl",
            "resources-2026-03-01.jsonl",
        ]
    );

    log.write(noon(2026, 3, 2), &json!({})).unwrap();
    assert_eq!(
        names_in(&logs_dir),
        [
            "resources-2026-01-31.jsonl",
            "resources-2026-03-01.jsonl",
            "resources-2026-03-02.jsonl",
        ]
    );
}

#[test]
fn other_files_are_never_deleted() {
    let data_dir = tempfile::tempdir().unwrap();
    let logs_dir = data_dir.path().join("logs");
    fs::create_dir(&logs_dir).unwrap();
    let mut others = [
        "Resources-2020-01-02.jsonl",
        "basalt-2020-01-01.log",
        "my-resources-2020-01-01.jsonl",
        "resources-+020-01-01.jsonl",
        "resources-2020-01-01-copy.jsonl",
        "resources-2020-01-01.jsonl.bak",
        "resources-2020-1-1.jsonl",
        "resources-2020-02-30.jsonl",
        "resources-2020-13-01.jsonl",
        "resources-2020-01.jsonl",
        "resources-65535-12-01.jsonl",
        "resources-.jsonl",
    ];
    others.sort();
    for name in others {
        fs::write(logs_dir.join(name), "").unwrap();
    }
    fs::write(logs_dir.join("resources-2020-01-01.jsonl"), "").unwrap();

    ResourceLog::new(data_dir.path())
        .write(noon(2026, 3, 1), &json!({}))
        .unwrap();

    let mut left = names_in(&logs_dir);
    left.retain(|name| name != "resources-2026-03-01.jsonl");
    assert_eq!(left, others);
}

#[test]
fn log_is_usable_after_a_failed_write() {
    let data_dir = tempfile::tempdir().unwrap();
    let logs_dir = data_dir.path().join("logs");
    fs::write(&logs_dir, "a file in place of the folder").unwrap();
    let mut log = ResourceLog::new(data_dir.path());

    let message = log
        .write(noon(2026, 3, 1), &json!({}))
        .unwrap_err()
        .to_string();
    assert!(
        message.contains(&logs_dir.display().to_string()),
        "{message}"
    );

    fs::remove_file(&logs_dir).unwrap();
    log.write(noon(2026, 3, 1), &json!({})).unwrap();
    assert_eq!(names_in(&logs_dir), ["resources-2026-03-01.jsonl"]);
}
