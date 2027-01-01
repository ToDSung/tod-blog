use std::fs;

use studio_server::store::{ReferenceError, ReferenceStore};

#[test]
fn format_comes_from_the_first_bytes() {
    let data_dir = tempfile::tempdir().unwrap();
    let store = ReferenceStore::open(data_dir.path()).unwrap();

    for (bytes, extension, media_type) in [
        (&b"\x89PNG\r\n\x1a\nrest"[..], "png", "image/png"),
        (&b"\xff\xd8\xff\xe0rest"[..], "jpg", "image/jpeg"),
        (&b"RIFF\x04\x00\x00\x00WEBPrest"[..], "webp", "image/webp"),
    ] {
        let reference = store.save(r"..\湖泊.gif", bytes).unwrap();

        assert_eq!(reference.file_name, r"..\湖泊.gif");
        let path = format!("references/{}.{extension}", reference.id);
        assert!(data_dir.path().join(path).is_file(), "{extension}");
        let reopened = ReferenceStore::open(data_dir.path()).unwrap();
        let file = reopened.read(&reference.id).unwrap();
        assert_eq!(file.bytes, bytes);
        assert_eq!(file.format.media_type(), media_type);
    }
}

#[test]
fn other_files_are_refused_whatever_their_name_is() {
    let data_dir = tempfile::tempdir().unwrap();
    let store = ReferenceStore::open(data_dir.path()).unwrap();

    for bytes in [&b""[..], b"GIF89a", b"\x89PNG", b"RIFF\x04\x00\x00\x00WAVE"] {
        let result = store.save("lake.png", bytes);
        assert_eq!(result, Err(ReferenceError::UnknownFormat), "{bytes:?}");
    }
    let references_dir = data_dir.path().join("references");
    assert_eq!(fs::read_dir(references_dir).unwrap().count(), 0);
}

#[test]
fn ids_cannot_leave_the_folder() {
    let data_dir = tempfile::tempdir().unwrap();
    let store = ReferenceStore::open(data_dir.path()).unwrap();
    fs::write(data_dir.path().join("outside.png"), "x").unwrap();
    let absolute = data_dir.path().join("outside").display().to_string();

    for id in [
        r"..\outside",
        "../outside",
        &absolute,
        "",
        "0123456789abcdef0123456789abcdef",
    ] {
        assert_eq!(store.read(id), Err(ReferenceError::NotFound), "{id}");
    }
}
