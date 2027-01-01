use std::env;
use std::fmt;
use std::fs::{self, DirEntry, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rand::TryRng;
use rand::rngs::SysRng;

use super::run::READY_TIMEOUT;

/// Names the program, because other programs also call themselves "studio".
const FILE_PREFIX: &str = "studio-server-";
const FILE_SUFFIX: &str = ".key";
const RANDOM_BYTES: usize = 32;
/// A younger file could belong to an engine that still starts.
const LEFTOVER_AGE: Duration = READY_TIMEOUT.saturating_add(Duration::from_secs(10 * 60));

/// The key that basalt expects with every request except `/health`.
#[derive(Clone)]
pub struct ApiKey(String);

impl ApiKey {
    pub fn random() -> io::Result<Self> {
        Ok(Self(random_hex()?))
    }

    /// Only for the `Authorization` header. Never log it or send it to the browser.
    pub fn secret(&self) -> &str {
        &self.0
    }

    /// Deletes the key files that a server left in `dir` when it ended without a cleanup.
    pub fn delete_leftover_files(dir: &Path) {
        let entries = match fs::read_dir(dir) {
            Ok(entries) => entries,
            Err(error) => {
                tracing::warn!("cannot look for leftover API key files: {error}");
                return;
            }
        };
        for entry in entries {
            if let Err(error) = entry.and_then(|entry| delete_leftover(&entry)) {
                tracing::warn!("cannot delete a leftover API key file: {error}");
            }
        }
    }
}

fn delete_leftover(entry: &DirEntry) -> io::Result<()> {
    if !entry.file_name().to_str().is_some_and(is_key_file_name) {
        return Ok(());
    }
    // Neither call follows a link.
    if !entry.file_type()?.is_file() {
        return Ok(());
    }
    let modified = entry.metadata()?.modified()?;
    // The error means that the time is in the future.
    if modified.elapsed().is_ok_and(|age| age > LEFTOVER_AGE) {
        fs::remove_file(entry.path())?;
    }
    Ok(())
}

fn is_key_file_name(name: &str) -> bool {
    name.strip_prefix(FILE_PREFIX)
        .and_then(|rest| rest.strip_suffix(FILE_SUFFIX))
        .is_some_and(|id| {
            id.len() == RANDOM_BYTES * 2
                && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        })
}

impl fmt::Debug for ApiKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ApiKey(hidden)")
    }
}

/// A file in the temp folder of the user. Dropping it deletes the file.
pub struct KeyFile {
    path: PathBuf,
}

impl KeyFile {
    pub fn create(key: &ApiKey) -> io::Result<Self> {
        let name = format!("{FILE_PREFIX}{}{FILE_SUFFIX}", random_hex()?);
        let path = env::temp_dir().join(name);
        let mut file = File::create_new(&path)?;
        let key_file = Self { path };
        file.write_all(key.secret().as_bytes())?;
        Ok(key_file)
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Does nothing when the file is already deleted.
    pub fn delete(&self) {
        if let Err(error) = fs::remove_file(&self.path)
            && error.kind() != io::ErrorKind::NotFound
        {
            tracing::error!("cannot delete the API key file: {error}");
        }
    }
}

impl Drop for KeyFile {
    fn drop(&mut self) {
        self.delete();
    }
}

fn random_hex() -> io::Result<String> {
    let mut bytes = [0; RANDOM_BYTES];
    SysRng
        .try_fill_bytes(&mut bytes)
        .map_err(|error| io::Error::other(error.to_string()))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_output_hides_the_key() {
        let key = ApiKey::random().unwrap();
        assert!(!format!("{key:?}").contains(key.secret()));
    }

    #[test]
    fn name_of_a_new_key_file_is_recognized_as_a_leftover() {
        let key_file = KeyFile::create(&ApiKey::random().unwrap()).unwrap();
        let name = key_file.path().file_name().unwrap().to_str().unwrap();
        assert!(is_key_file_name(name), "{name}");
    }

    #[test]
    fn keys_differ() {
        let [first, second] = [(); 2].map(|()| ApiKey::random().unwrap());
        assert_eq!(first.secret().len(), 64);
        assert_ne!(first.secret(), second.secret());
    }
}
