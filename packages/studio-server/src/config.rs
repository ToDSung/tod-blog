use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    #[serde(default = "default_port")]
    pub port: u16,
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
}

/// Available memory in MiB. VRAM has only a start threshold, because both engines fill it on purpose.
#[derive(Debug, PartialEq, Deserialize)]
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
        }
    }
}

impl std::error::Error for ConfigError {}

/// Reads the config file and refuses one that leaves the LoRA exclusion switched off.
pub fn load(config_path: &Path) -> Result<Config, ConfigError> {
    let text = fs::read_to_string(config_path).map_err(|source| ConfigError::Unreadable {
        config_path: config_path.to_path_buf(),
        source,
    })?;
    let config: Config = toml::from_str(&text).map_err(|source| ConfigError::Invalid {
        config_path: config_path.to_path_buf(),
        source,
    })?;
    check_exclude_dirs(&config, config_path)?;
    Ok(config)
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
            ("port = 4600", "data_dir"),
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
