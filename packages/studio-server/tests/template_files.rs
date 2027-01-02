mod common;

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use common::create_junction;
use studio_server::template::{TemplateError, WildcardFiles, prepare};
use tempfile::TempDir;

/// Holds `wildcards/`, with `secret.txt` next to it.
fn folder_with_wildcards(entries: &[(&str, &[u8])]) -> TempDir {
    let folder = tempfile::tempdir().unwrap();
    fs::write(folder.path().join("secret.txt"), "秘密").unwrap();
    fs::create_dir_all(folder.path().join("wildcards/sub")).unwrap();
    for (name, content) in entries {
        fs::write(folder.path().join("wildcards").join(name), content).unwrap();
    }
    folder
}

fn expansions(text: &str, folder: &Path) -> Result<BTreeSet<String>, TemplateError> {
    let files = WildcardFiles::new(vec![folder.join("wildcards")]);
    let template = prepare(text, true, &files)?;
    Ok((0..100).map(|seed| template.expand(seed)).collect())
}

#[test]
fn ac_20_bom_and_crlf_are_not_part_of_a_line() {
    let content = "\u{feff}初雪\r\n\r\n晨霧\r\n".as_bytes();
    let folder = folder_with_wildcards(&[("weather.txt", content)]);

    let expected = BTreeSet::from(["初雪".to_string(), "晨霧".to_string()]);
    assert_eq!(expansions("__weather__", folder.path()), Ok(expected));
}

#[test]
fn ac_20_name_can_contain_subfolders() {
    let folder = folder_with_wildcards(&[("sub/light.txt", "月光".as_bytes())]);

    let expected = Ok(BTreeSet::from(["月光".to_string()]));
    assert_eq!(expansions("__sub/light__", folder.path()), expected);
    assert_eq!(expansions(r"__sub\light__", folder.path()), expected);
}

#[test]
fn ac_20_all_folders_are_searched_in_order() {
    let first = folder_with_wildcards(&[("a.txt", b"1")]);
    let second = folder_with_wildcards(&[("a.txt", b"2"), ("b.txt", b"3")]);
    let files = WildcardFiles::new(vec![
        first.path().join("wildcards"),
        second.path().join("wildcards"),
    ]);

    let template = prepare("__a__ __b__", true, &files).unwrap();

    assert_eq!(template.expand(0), "1 3");
}

#[test]
fn ac_21_names_that_leave_the_folder_are_not_found() {
    let folder = folder_with_wildcards(&[("weather.txt", "初雪".as_bytes())]);
    let absolute_outside = folder.path().join("secret").display().to_string();
    let absolute_inside = folder
        .path()
        .join("wildcards/weather")
        .display()
        .to_string();

    for name in [
        "../secret",
        r"..\secret",
        "sub/../../secret",
        "sub/../weather",
        "/secret",
        "sub",
        "",
        &absolute_outside,
        &absolute_inside,
    ] {
        let expected = TemplateError {
            message: format!("找不到 wildcard 檔案「{name}」"),
            position: 2,
        };
        let text = format!("a __{name}__");
        assert_eq!(expansions(&text, folder.path()), Err(expected), "{name}");
    }
}

#[test]
fn ac_21_junction_out_of_the_folder_is_not_found() {
    let folder = folder_with_wildcards(&[]);
    let link = folder.path().join("wildcards/link");
    create_junction(&link, folder.path());
    assert!(link.join("secret.txt").is_file());

    let expected = TemplateError {
        message: "找不到 wildcard 檔案「link/secret」".to_string(),
        position: 2,
    };
    assert_eq!(
        expansions("a __link/secret__", folder.path()),
        Err(expected)
    );
}

#[test]
fn ac_21_file_that_is_not_utf8_is_refused() {
    let big5 = [0xb4, 0xfa, 0xb8, 0xd5];
    let folder = folder_with_wildcards(&[("old.txt", &big5)]);

    let expected = TemplateError {
        message: "wildcard 檔案「old」不是 UTF-8 編碼".to_string(),
        position: 2,
    };
    assert_eq!(expansions("a __old__", folder.path()), Err(expected));
}
