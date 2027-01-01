use std::fmt;
use std::fs;
use std::io;
use std::path::{self, Path, PathBuf};

use serde::Deserialize;

/// The paths are always absolute after `load`.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default = "default_data_dir")]
    pub data_dir: PathBuf,
    #[serde(default)]
    pub lora_dirs: Vec<PathBuf>,
    #[serde(default)]
    pub lora_exclude_dirs: Vec<PathBuf>,
    #[serde(default)]
    pub wildcard_dirs: Vec<PathBuf>,
    #[serde(default)]
    pub prompt_file_dirs: Vec<PathBuf>,
    #[serde(default)]
    pub thresholds: Thresholds,
    pub basalt: Option<BasaltConfig>,
    pub comfyui: Option<ComfyuiConfig>,
}

/// The paths are always absolute after `load`.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BasaltConfig {
    /// `bin\basalt.exe` in the release folder.
    pub program: PathBuf,
    pub model: PathBuf,
}

/// The paths are always absolute after `load`.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ComfyuiConfig {
    pub python: PathBuf,
    /// The folder that contains `main.py`.
    pub dir: PathBuf,
}

/// Available memory in MiB. VRAM has only a start threshold, because both engines fill it on purpose.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Thresholds {
    pub start_ram_mib: u64,
    pub start_commit_mib: u64,
    pub start_vram_mib: u64,
    pub warning_ram_mib: u64,
    pub warning_commit_mib: u64,
    pub critical_ram_mib: u64,
    pub critical_commit_mib: u64,
}

impl Default for Thresholds {
    fn default() -> Self {
        Self {
            start_ram_mib: 8_192,
            start_commit_mib: 24_576,
            start_vram_mib: 12_288,
            warning_ram_mib: 1_280,
            warning_commit_mib: 2_048,
            critical_ram_mib: 768,
            critical_commit_mib: 1_024,
        }
    }
}

fn default_port() -> u16 {
    4600
}

fn default_data_dir() -> PathBuf {
    "data".into()
}

#[derive(Debug)]
pub enum ConfigError {
    Unreadable {
        config_path: PathBuf,
        source: io::Error,
    },
    Invalid {
        config_path: PathBuf,
        source: toml::de::Error,
    },
    ExcludeDirsNotSet {
        config_path: PathBuf,
    },
    ExcludeDirNotFound {
        config_path: PathBuf,
        dir: PathBuf,
    },
    DataDirHoldsConfig {
        config_path: PathBuf,
        data_dir: PathBuf,
    },
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConfigError::Unreadable {
                config_path,
                source,
            } => write!(
                f,
                "cannot read the config file {}: {source}",
                config_path.display()
            ),
            ConfigError::Invalid {
                config_path,
                source,
            } => write!(f, "invalid config file {}: {source}", config_path.display()),
            ConfigError::ExcludeDirsNotSet { config_path } => write!(
                f,
                "lora_exclude_dirs is missing or empty in {}; list at least one folder",
                config_path.display()
            ),
            ConfigError::ExcludeDirNotFound { config_path, dir } => write!(
                f,
                "lora_exclude_dirs in {} lists a folder that does not exist: {}",
                config_path.display(),
                dir.display()
            ),
            ConfigError::DataDirHoldsConfig {
                config_path,
                data_dir,
            } => write!(
                f,
                "data_dir in {} is {}, which contains the config file; choose a separate folder",
                config_path.display(),
                data_dir.display()
            ),
        }
    }
}

impl std::error::Error for ConfigError {}

/// Reads the config file and refuses one that leaves the LoRA exclusion switched off.
pub fn load(config_path: &Path) -> Result<Config, ConfigError> {
    let unreadable = |source| ConfigError::Unreadable {
        config_path: config_path.to_path_buf(),
        source,
    };
    let text = fs::read_to_string(config_path).map_err(unreadable)?;
    let mut config: Config = toml::from_str(&text).map_err(|source| ConfigError::Invalid {
        config_path: config_path.to_path_buf(),
        source,
    })?;
    // `join` and `absolute` leave a path that is already absolute unchanged.
    let resolve = |path: &mut PathBuf| {
        *path = path::absolute(config_path.with_file_name("").join(&path)).map_err(unreadable)?;
        Ok(())
    };
    resolve(&mut config.data_dir)?;
    if let Some(basalt) = &mut config.basalt {
        resolve(&mut basalt.program)?;
        resolve(&mut basalt.model)?;
    }
    if let Some(comfyui) = &mut config.comfyui {
        resolve(&mut comfyui.python)?;
        resolve(&mut comfyui.dir)?;
    }
    for dirs in [
        &mut config.lora_dirs,
        &mut config.lora_exclude_dirs,
        &mut config.wildcard_dirs,
        &mut config.prompt_file_dirs,
    ] {
        // An empty path would become the folder of the config file, so it stays empty and is refused.
        for dir in dirs.iter_mut().filter(|dir| !dir.as_os_str().is_empty()) {
            resolve(dir)?;
        }
    }
    check_exclude_dirs(&config, config_path)?;
    if contains_config_file(&config.data_dir, config_path) {
        return Err(ConfigError::DataDirHoldsConfig {
            config_path: config_path.to_path_buf(),
            data_dir: config.data_dir,
        });
    }
    Ok(config)
}

/// The `.gitignore` in such a data folder would hide the source files next to the config file.
fn contains_config_file(data_dir: &Path, config_path: &Path) -> bool {
    // `canonicalize` ignores the case and follows junctions. It fails for a folder that does not exist.
    match (fs::canonicalize(data_dir), fs::canonicalize(config_path)) {
        (Ok(data_dir), Ok(config_path)) => config_path.starts_with(data_dir),
        _ => false,
    }
}

fn check_exclude_dirs(config: &Config, config_path: &Path) -> Result<(), ConfigError> {
    if config.lora_exclude_dirs.is_empty() {
        return Err(ConfigError::ExcludeDirsNotSet {
            config_path: config_path.to_path_buf(),
        });
    }
    for dir in &config.lora_exclude_dirs {
        if !dir.is_dir() {
            return Err(ConfigError::ExcludeDirNotFound {
                config_path: config_path.to_path_buf(),
                dir: dir.clone(),
            });
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn example_config_parses() {
        let config: Config = toml::from_str(include_str!("../studio.example.toml")).unwrap();

        assert_eq!(config.port, 4600);
        assert_eq!(config.lora_exclude_dirs.len(), 1);
        assert_eq!(config.thresholds, Thresholds::default());
    }

    #[test]
    fn omitted_keys_use_the_spec_defaults() {
        let config: Config =
            toml::from_str("data_dir = 'x'\n[thresholds]\nwarning_ram_mib = 1500").unwrap();

        assert_eq!(config.port, 4600);
        let expected = Thresholds {
            start_ram_mib: 8192,
            start_commit_mib: 24576,
            start_vram_mib: 12288,
            warning_ram_mib: 1500,
            warning_commit_mib: 2048,
            critical_ram_mib: 768,
            critical_commit_mib: 1024,
        };
        assert_eq!(config.thresholds, expected);
    }

    #[test]
    fn invalid_config_names_the_key_and_the_file() {
        let folder = tempfile::tempdir().unwrap();
        let config_path = folder.path().join("studio.toml");
        let cases = [
            ("data_dir = 'x'\nlora_exclude_dir = []", "lora_exclude_dir"),
            ("data_dir = 'x'\n[thresholds]\nstart_ram = 1", "start_ram"),
            ("data_dir = 'x'\nport = 'abc'", "port"),
        ];

        for (text, key) in cases {
            fs::write(&config_path, text).unwrap();
            let message = load(&config_path).unwrap_err().to_string();
            assert!(message.contains(key), "{message}");
            assert!(
                message.contains(&config_path.display().to_string()),
                "{message}"
            );
        }
    }

    #[test]
    fn data_dir_is_resolved_from_the_folder_of_the_config_file() {
        let folder = tempfile::tempdir().unwrap();
        let config_folder = folder.path().join("config");
        fs::create_dir(&config_folder).unwrap();
        let config_path = config_folder.join("studio.toml");
        let absolute = folder.path().join("elsewhere");
        let cases = [
            (String::new(), config_folder.join("data")),
            (
                "data_dir = 'my\\files'".to_string(),
                config_folder.join("my").join("files"),
            ),
            (
                "data_dir = '..\\shared'".to_string(),
                folder.path().join("shared"),
            ),
            (format!("data_dir = '{}'", absolute.display()), absolute),
        ];

        for (data_dir_line, expected) in cases {
            let exclude_dir = folder.path().display();
            let text = format!("{data_dir_line}\nlora_exclude_dirs = ['{exclude_dir}']");
            fs::write(&config_path, text).unwrap();
            assert_eq!(load(&config_path).unwrap().data_dir, expected);
        }
    }

    #[test]
    fn engine_paths_are_resolved_from_the_folder_of_the_config_file() {
        let folder = tempfile::tempdir().unwrap();
        let config_path = folder.path().join("studio.toml");
        let text = format!(
            "lora_exclude_dirs = ['{}']\n\
             [basalt]\nprogram = 'b\\bin\\basalt.exe'\nmodel = 'X:\\model'\n\
             [comfyui]\npython = 'python.exe'\ndir = 'comfy'",
            folder.path().display()
        );
        fs::write(&config_path, text).unwrap();

        let config = load(&config_path).unwrap();

        let basalt = BasaltConfig {
            program: folder.path().join("b").join("bin").join("basalt.exe"),
            model: "X:\\model".into(),
        };
        let comfyui = ComfyuiConfig {
            python: folder.path().join("python.exe"),
            dir: folder.path().join("comfy"),
        };
        assert_eq!(config.basalt, Some(basalt));
        assert_eq!(config.comfyui, Some(comfyui));
    }

    #[test]
    fn source_dirs_are_resolved_from_the_folder_of_the_config_file() {
        let folder = tempfile::tempdir().unwrap();
        let config_path = folder.path().join("studio.toml");
        fs::create_dir_all(folder.path().join("loras").join("people")).unwrap();
        let text = "lora_dirs = ['loras', 'X:\\more']\n\
             lora_exclude_dirs = ['loras\\people']\n\
             wildcard_dirs = ['wildcards']\n\
             prompt_file_dirs = ['..\\prompts']";
        fs::write(&config_path, text).unwrap();

        let config = load(&config_path).unwrap();

        let loras = folder.path().join("loras");
        assert_eq!(config.lora_exclude_dirs, [loras.join("people")]);
        assert_eq!(config.lora_dirs, [loras, "X:\\more".into()]);
        assert_eq!(config.wildcard_dirs, [folder.path().join("wildcards")]);
        let prompts = folder.path().with_file_name("prompts");
        assert_eq!(config.prompt_file_dirs, [prompts]);
    }

    #[test]
    fn empty_exclude_dir_is_refused() {
        let folder = tempfile::tempdir().unwrap();
        let config_path = folder.path().join("studio.toml");
        fs::write(&config_path, "lora_exclude_dirs = ['']").unwrap();

        let error = load(&config_path).unwrap_err();

        assert!(matches!(error, ConfigError::ExcludeDirNotFound { .. }));
    }

    #[test]
    fn data_dir_that_contains_the_config_file_is_refused() {
        let folder = tempfile::tempdir().unwrap();
        let config_folder = folder.path().join("config");
        fs::create_dir(&config_folder).unwrap();
        let config_path = config_folder.join("studio.toml");
        let upper_case = config_folder.display().to_string().to_uppercase();

        for data_dir in ["", ".", "..", "nowhere\\..", upper_case.as_str()] {
            let exclude_dir = folder.path().display();
            let text = format!("data_dir = '{data_dir}'\nlora_exclude_dirs = ['{exclude_dir}']");
            fs::write(&config_path, text).unwrap();
            let error = load(&config_path).unwrap_err();
            let ConfigError::DataDirHoldsConfig { data_dir, .. } = &error else {
                panic!("{error}");
            };
            let message = error.to_string();
            assert!(message.contains("data_dir"), "{message}");
            assert!(
                message.contains(&data_dir.display().to_string()),
                "{message}"
            );
        }
    }

    #[test]
    fn missing_config_file_is_named() {
        let folder = tempfile::tempdir().unwrap();
        let config_path = folder.path().join("studio.toml");

        let message = load(&config_path).unwrap_err().to_string();

        assert!(
            message.contains(&config_path.display().to_string()),
            "{message}"
        );
    }
}
