use std::collections::BTreeSet;
use std::fmt;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf, Prefix};

/// The folders that Studio may and may not take LoRAs from.
pub struct LoraFolders {
    lora_dirs: Vec<PathBuf>,
    exclude_dirs: Vec<PathBuf>,
}

/// The UI shows these texts, so the cause and the full path of a failure go only to the log.
#[derive(Debug)]
pub enum LoraFolderError {
    NoExcludeDirs,
    FolderUnresolved { config_key: &'static str },
    FolderNotLocal { config_key: &'static str },
    InvalidName { name: String },
    NotFound { name: String },
    Unresolved { name: String },
    NotLocal { name: String },
    Excluded { name: String },
    OutsideLoraDirs { name: String },
}

impl fmt::Display for LoraFolderError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LoraFolderError::NoExcludeDirs => {
                write!(f, "設定檔的 lora_exclude_dirs 沒有列出資料夾。")
            }
            LoraFolderError::FolderUnresolved { config_key } => write!(
                f,
                "設定檔的 {config_key} 有無法開啟的資料夾，完整路徑寫在 server 的紀錄。"
            ),
            LoraFolderError::FolderNotLocal { config_key } => write!(
                f,
                "設定檔的 {config_key} 有網路路徑的資料夾，只能使用本機磁碟的資料夾，完整路徑寫在 server 的紀錄。"
            ),
            LoraFolderError::InvalidName { name } => {
                // The name can be an absolute path.
                let file_name = name.rsplit(['/', '\\']).next().unwrap_or_default();
                write!(
                    f,
                    "LoRA「{file_name}」的路徑格式不正確，必須是 lora_dirs 內的相對路徑。"
                )
            }
            LoraFolderError::NotFound { name } => write!(f, "缺少 LoRA 檔案：{name}。"),
            LoraFolderError::Unresolved { name } => {
                write!(f, "無法確認 LoRA「{name}」的實際位置，所以不能使用。")
            }
            LoraFolderError::NotLocal { name } => write!(
                f,
                "LoRA「{name}」的實際位置是網路路徑，不能使用。lora_dirs 只能使用本機磁碟的檔案。"
            ),
            LoraFolderError::Excluded { name } => {
                write!(
                    f,
                    "LoRA「{name}」在 lora_exclude_dirs 排除的資料夾內，不能使用。"
                )
            }
            LoraFolderError::OutsideLoraDirs { name } => {
                write!(f, "LoRA「{name}」不在 lora_dirs 的資料夾內，不能使用。")
            }
        }
    }
}

impl std::error::Error for LoraFolderError {}

impl LoraFolders {
    pub fn new(lora_dirs: Vec<PathBuf>, exclude_dirs: Vec<PathBuf>) -> Self {
        Self {
            lora_dirs,
            exclude_dirs,
        }
    }

    /// Lists the LoRA names that `check` accepts, as ComfyUI writes them on Windows.
    pub fn scan(&self) -> Result<BTreeSet<String>, LoraFolderError> {
        let folders = self.resolve()?;
        let mut names = BTreeSet::new();
        for dir in &folders.lora_dirs {
            collect_names(&folders, dir, "", &mut vec![dir.clone()], &mut names);
        }
        names.retain(|name| check_name(&folders, name).is_ok());
        Ok(names)
    }

    /// Call this right before every use of a LoRA, because the folders can change after a scan.
    pub fn check(&self, name: &str) -> Result<(), LoraFolderError> {
        check_name(&self.resolve()?, name)
    }

    fn resolve(&self) -> Result<RealFolders, LoraFolderError> {
        if self.exclude_dirs.is_empty() {
            return Err(LoraFolderError::NoExcludeDirs);
        }
        Ok(RealFolders {
            lora_dirs: resolve_all("lora_dirs", &self.lora_dirs)?,
            exclude_dirs: resolve_all("lora_exclude_dirs", &self.exclude_dirs)?,
        })
    }
}

fn resolve_all(
    config_key: &'static str,
    dirs: &[PathBuf],
) -> Result<Vec<PathBuf>, LoraFolderError> {
    dirs.iter()
        .map(|dir| {
            let real_path = fs::canonicalize(dir).map_err(|error| {
                tracing::error!("cannot resolve {} in {config_key}: {error}", dir.display());
                LoraFolderError::FolderUnresolved { config_key }
            })?;
            require_local(config_key, real_path)
        })
        .collect()
}

fn require_local(config_key: &'static str, real_path: PathBuf) -> Result<PathBuf, LoraFolderError> {
    if is_local(&real_path) {
        Ok(real_path)
    } else {
        tracing::error!("{} in {config_key} is not local", real_path.display());
        Err(LoraFolderError::FolderNotLocal { config_key })
    }
}

/// A share can lead to a local folder under another path, which would hide it from the exclusion.
fn is_local(real_path: &Path) -> bool {
    match real_path.components().next() {
        Some(Component::Prefix(prefix)) => {
            matches!(prefix.kind(), Prefix::VerbatimDisk(_) | Prefix::Disk(_))
        }
        _ => false,
    }
}

/// The same folders without junctions and symbolic links.
struct RealFolders {
    lora_dirs: Vec<PathBuf>,
    exclude_dirs: Vec<PathBuf>,
}

#[derive(Debug, PartialEq)]
enum Placement {
    Allowed,
    NotLocal,
    Excluded,
    Outside,
}

impl RealFolders {
    fn placement(&self, real_path: &Path) -> Placement {
        let is_in = |dirs: &[PathBuf]| dirs.iter().any(|dir| real_path.starts_with(dir));
        if !is_local(real_path) {
            Placement::NotLocal
        } else if is_in(&self.exclude_dirs) {
            Placement::Excluded
        } else if is_in(&self.lora_dirs) {
            Placement::Allowed
        } else {
            Placement::Outside
        }
    }
}

fn check_name(folders: &RealFolders, name: &str) -> Result<(), LoraFolderError> {
    if !is_plain_name(name) {
        return Err(LoraFolderError::InvalidName { name: name.into() });
    }

    // ComfyUI may search the folders in another order, so every file with this name must pass.
    let mut found = false;
    for dir in &folders.lora_dirs {
        let path = dir.join(name);
        let real_path = match fs::canonicalize(&path) {
            Ok(real_path) => real_path,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => {
                tracing::warn!("cannot resolve {}: {error}", path.display());
                return Err(LoraFolderError::Unresolved { name: name.into() });
            }
        };
        match folders.placement(&real_path) {
            Placement::Allowed => found = found || real_path.is_file(),
            Placement::NotLocal => {
                return Err(LoraFolderError::NotLocal { name: name.into() });
            }
            Placement::Excluded => {
                return Err(LoraFolderError::Excluded { name: name.into() });
            }
            Placement::Outside => {
                return Err(LoraFolderError::OutsideLoraDirs { name: name.into() });
            }
        }
    }
    if found {
        Ok(())
    } else {
        Err(LoraFolderError::NotFound { name: name.into() })
    }
}

/// Accepts only the form that `scan` lists. A colon would start a drive or a data stream.
/// ComfyUI drops a dot or a space at the end of a part, and would then open another file.
fn is_plain_name(name: &str) -> bool {
    !name.contains(['/', ':'])
        && name
            .split('\\')
            .all(|part| !part.is_empty() && !part.ends_with(['.', ' ']))
        && is_lora_file(name)
}

fn is_lora_file(name: &str) -> bool {
    Path::new(name)
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("safetensors"))
}

/// Adds the LoRA files below `dir`. `ancestors` are real paths and stop a link from looping.
fn collect_names(
    folders: &RealFolders,
    dir: &Path,
    prefix: &str,
    ancestors: &mut Vec<PathBuf>,
    names: &mut BTreeSet<String>,
) {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) => {
            tracing::warn!("cannot read the LoRA folder {}: {error}", dir.display());
            return;
        }
    };
    for path in entries.flatten().map(|entry| entry.path()) {
        let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        let name = format!("{prefix}{file_name}");
        if !path.is_dir() {
            if is_lora_file(&name) {
                names.insert(name);
            }
            continue;
        }

        let Ok(real_path) = fs::canonicalize(&path) else {
            continue;
        };
        if folders.placement(&real_path) == Placement::Allowed && !ancestors.contains(&real_path) {
            ancestors.push(real_path);
            collect_names(folders, &path, &format!("{name}\\"), ancestors, names);
            ancestors.pop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exclusion_wins_over_lora_dirs() {
        let folders = RealFolders {
            lora_dirs: vec![
                PathBuf::from(r"X:\loras"),
                PathBuf::from(r"X:\loras\people"),
            ],
            exclude_dirs: vec![PathBuf::from(r"X:\loras\people")],
        };
        let cases = [
            (r"X:\loras\ink.safetensors", Placement::Allowed),
            (
                r"X:\loras\people-at-sea\ink.safetensors",
                Placement::Allowed,
            ),
            (r"X:\loras\people\face.safetensors", Placement::Excluded),
            (r"X:\other\ink.safetensors", Placement::Outside),
            (
                r"\\?\UNC\localhost\X$\loras\people\face.safetensors",
                Placement::NotLocal,
            ),
        ];

        for (path, expected) in cases {
            assert_eq!(folders.placement(Path::new(path)), expected, "{path}");
        }
    }

    #[test]
    fn ac_28_network_folders_are_refused() {
        for path in [r"\\?\UNC\localhost\X$\loras", r"\\localhost\X$\loras"] {
            let error = require_local("lora_exclude_dirs", path.into()).unwrap_err();
            assert!(
                matches!(error, LoraFolderError::FolderNotLocal { .. }),
                "{path}: {error:?}"
            );
            assert!(error.to_string().contains("lora_exclude_dirs"), "{error}");
        }
        for path in [r"\\?\X:\loras", r"X:\loras"] {
            assert!(require_local("lora_dirs", path.into()).is_ok(), "{path}");
        }
    }
}
