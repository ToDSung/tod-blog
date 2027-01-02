use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use super::Engine;

const MAX_LINES: usize = 200;
const MAX_LINE_CHARS: usize = 1_000;
const MAX_BYTES: u64 = 1024 * 1024;

/// Creates an empty output file and keeps the one of the previous start.
pub fn create(data_dir: &Path, engine: Engine) -> io::Result<File> {
    let path = path(data_dir, engine);
    fs::create_dir_all(data_dir.join("logs"))?;
    if let Err(error) = fs::rename(&path, path.with_extension("previous.log"))
        && error.kind() != io::ErrorKind::NotFound
    {
        tracing::warn!("cannot keep the previous output of {engine}: {error}");
    }
    File::create(path)
}

/// Returns no lines when the file does not exist.
pub fn read_last_lines(data_dir: &Path, engine: Engine) -> io::Result<Vec<String>> {
    let mut file = match File::open(path(data_dir, engine)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        result => result?,
    };
    let length = file.metadata()?.len();
    file.seek(SeekFrom::Start(length.saturating_sub(MAX_BYTES)))?;
    let mut bytes = Vec::new();
    file.take(MAX_BYTES).read_to_end(&mut bytes)?;

    let text = String::from_utf8_lossy(&bytes);
    // A progress bar rewrites its line with `\r`, so one line of the file can hold hundreds of them.
    let lines: Vec<&str> = text
        .split(['\r', '\n'])
        .filter(|line| !line.is_empty())
        .collect();
    let skipped = lines.len().saturating_sub(MAX_LINES);
    Ok(lines[skipped..].iter().map(|line| shorten(line)).collect())
}

fn shorten(line: &str) -> String {
    match line.char_indices().nth(MAX_LINE_CHARS) {
        Some((end, _)) => format!("{}…", &line[..end]),
        None => line.to_string(),
    }
}

fn path(data_dir: &Path, engine: Engine) -> PathBuf {
    data_dir.join("logs").join(format!("{}.log", engine.key()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn last_200_lines_are_returned_and_invalid_bytes_are_replaced() {
        let data_dir = tempfile::tempdir().unwrap();
        create(data_dir.path(), Engine::Basalt).unwrap();
        let mut bytes: Vec<u8> = (1..=249)
            .flat_map(|n| format!("{n}\r\n").into_bytes())
            .collect();
        bytes.extend(b"a\xffb");
        fs::write(path(data_dir.path(), Engine::Basalt), bytes).unwrap();

        let lines = read_last_lines(data_dir.path(), Engine::Basalt).unwrap();

        assert_eq!(lines.len(), 200);
        assert_eq!(lines[0], "51");
        assert_eq!(lines[199], "a\u{fffd}b");
    }

    #[test]
    fn progress_bars_are_split_and_long_lines_are_cut() {
        let data_dir = tempfile::tempdir().unwrap();
        create(data_dir.path(), Engine::ComfyUi).unwrap();
        let text = format!(
            "\r 50%\r100%\r\n\n{}\n{}\n",
            "圖".repeat(1_000),
            "圖".repeat(1_001)
        );
        fs::write(path(data_dir.path(), Engine::ComfyUi), text).unwrap();

        let lines = read_last_lines(data_dir.path(), Engine::ComfyUi).unwrap();

        let cut = format!("{}…", "圖".repeat(1_000));
        assert_eq!(lines, [" 50%", "100%", &"圖".repeat(1_000), &cut]);
    }

    #[test]
    fn output_of_the_previous_start_is_kept() {
        let data_dir = tempfile::tempdir().unwrap();
        for text in ["first", "second", "third"] {
            create(data_dir.path(), Engine::ComfyUi).unwrap();
            fs::write(path(data_dir.path(), Engine::ComfyUi), text).unwrap();
        }

        let logs = data_dir.path().join("logs");
        let read = |name| fs::read_to_string(logs.join(name)).unwrap();
        assert_eq!(read("comfyui.previous.log"), "second");
        assert_eq!(read("comfyui.log"), "third");
    }
}
