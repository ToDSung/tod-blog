use std::collections::HashSet;
use std::fmt;
use std::fs;
use std::io;
use std::path::{self, Path, PathBuf};

use serde::Deserialize;

use crate::batch::limits;

/// The paths are always absolute after `load`.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default = "default_data_dir")]
    pub data_dir: PathBuf,
    /// Deletes the batches and all pictures when the user ends the server (FR-9.10).
    #[serde(default)]
    pub clear_on_exit: bool,
    /// The export of `packages/studio`.
    pub ui_dir: Option<PathBuf>,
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
    /// The names that the user can choose.
    #[serde(default)]
    pub samplers: Vec<String>,
    #[serde(default)]
    pub schedulers: Vec<String>,
    #[serde(default)]
    pub model_sets: Vec<ModelSet>,
}

/// The file names are as ComfyUI lists them.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModelSet {
    /// Batches and image records refer to it.
    pub id: String,
    pub name: String,
    pub diffusion_model: String,
    pub text_encoder: String,
    pub vae: String,
    pub defaults: ModelSetDefaults,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModelSetDefaults {
    pub width: u32,
    pub height: u32,
    pub steps: u32,
    pub cfg: f64,
    pub sampler: String,
    pub scheduler: String,
}

impl ModelSet {
    /// Whether the two stages of a batch can use these sets, because they share the latent and
    /// the encoded prompts.
    pub fn can_combine_with(&self, other: &ModelSet) -> bool {
        self.text_encoder == other.text_encoder && self.vae == other.vae
    }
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
    UiNotBuilt {
        config_path: PathBuf,
        ui_dir: PathBuf,
    },
    UnnamedModelSet {
        config_path: PathBuf,
        /// From 1.
        position: usize,
    },
    DuplicateModelSet {
        config_path: PathBuf,
        id: String,
    },
    InvalidModelSetDefault {
        config_path: PathBuf,
        id: String,
        problem: String,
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
            ConfigError::UiNotBuilt {
                config_path,
                ui_dir,
            } => write!(
                f,
                "ui_dir in {} is {}, which has no index.html; build the UI with \
                 `pnpm -F studio build`, or remove ui_dir",
                config_path.display(),
                ui_dir.display()
            ),
            ConfigError::UnnamedModelSet {
                config_path,
                position,
            } => write!(
                f,
                "the id or the name of entry {position} of model_sets in {} is empty",
                config_path.display()
            ),
            ConfigError::DuplicateModelSet { config_path, id } => write!(
                f,
                "model_sets in {} uses the id '{id}' more than once; give each set its own id",
                config_path.display()
            ),
            ConfigError::InvalidModelSetDefault {
                config_path,
                id,
                problem,
            } => write!(
                f,
                "the defaults of the model set '{id}' in {} are invalid: {problem}",
                config_path.display()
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
    if let Some(ui_dir) = &mut config.ui_dir {
        resolve(ui_dir)?;
    }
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
    check_model_sets(&config, config_path)?;
    if contains_config_file(&config.data_dir, config_path) {
        return Err(ConfigError::DataDirHoldsConfig {
            config_path: config_path.to_path_buf(),
            data_dir: config.data_dir,
        });
    }
    if let Some(ui_dir) = &config.ui_dir
        && !ui_dir.join("index.html").is_file()
    {
        return Err(ConfigError::UiNotBuilt {
            config_path: config_path.to_path_buf(),
            ui_dir: ui_dir.clone(),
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

fn check_model_sets(config: &Config, config_path: &Path) -> Result<(), ConfigError> {
    let mut ids = HashSet::new();
    for (index, set) in config.model_sets.iter().enumerate() {
        if set.id.trim().is_empty() || set.name.trim().is_empty() {
            return Err(ConfigError::UnnamedModelSet {
                config_path: config_path.to_path_buf(),
                position: index + 1,
            });
        }
        if !ids.insert(&set.id) {
            return Err(ConfigError::DuplicateModelSet {
                config_path: config_path.to_path_buf(),
                id: set.id.clone(),
            });
        }
        if let Some(problem) = problem_of_defaults(&set.defaults, config) {
            return Err(ConfigError::InvalidModelSetDefault {
                config_path: config_path.to_path_buf(),
                id: set.id.clone(),
                problem,
            });
        }
    }
    Ok(())
}

fn problem_of_defaults(defaults: &ModelSetDefaults, config: &Config) -> Option<String> {
    for (key, side) in [("width", defaults.width), ("height", defaults.height)] {
        if !limits::is_valid_side(side) {
            return Some(format!(
                "{key} is {side}, but must be from {} to {} and a multiple of {}",
                limits::SIDE.start(),
                limits::SIDE.end(),
                limits::SIDE_MULTIPLE
            ));
        }
    }
    if !limits::STEPS.contains(&defaults.steps) {
        return Some(format!(
            "steps is {}, but must be from {} to {}",
            defaults.steps,
            limits::STEPS.start(),
            limits::STEPS.end()
        ));
    }
    if !limits::CFG.contains(&defaults.cfg) {
        return Some(format!(
            "cfg is {}, but must be from {} to {}",
            defaults.cfg,
            limits::CFG.start(),
            limits::CFG.end()
        ));
    }
    for (key, name, list_key, list) in [
        ("sampler", &defaults.sampler, "samplers", &config.samplers),
        (
            "scheduler",
            &defaults.scheduler,
            "schedulers",
            &config.schedulers,
        ),
    ] {
        if !list.contains(name) {
            return Some(format!("{key} is '{name}', which is not in {list_key}"));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn example_config_parses() {
        let config: Config = toml::from_str(include_str!("../studio.example.toml")).unwrap();

        assert_eq!(config.port, 4600);
        assert!(!config.clear_on_exit);
        assert_eq!(config.ui_dir, Some("../studio/out".into()));
        assert_eq!(config.lora_exclude_dirs.len(), 1);
        assert_eq!(config.thresholds, Thresholds::default());
        check_model_sets(&config, Path::new("studio.example.toml")).unwrap();
        let z_image = ModelSetDefaults {
            width: 768,
            height: 960,
            steps: 5,
            cfg: 1.0,
            sampler: "euler".into(),
            scheduler: "simple".into(),
        };
        assert!(config.model_sets.iter().all(|set| set.defaults == z_image));
        let [first, second] = &config.model_sets[..] else {
            panic!("{:?}", config.model_sets);
        };
        assert!(first.can_combine_with(second));
    }

    /// Two model sets whose defaults are at the limits, in a file that `load` accepts.
    fn model_sets_text(folder: &Path) -> String {
        format!(
            "lora_exclude_dirs = ['{}']\n\
             samplers = ['euler', 'heun']\nschedulers = ['simple']\n\
             [[model_sets]]\nid = 'one'\nname = 'One'\n\
             diffusion_model = 'one.safetensors'\ntext_encoder = 'text'\nvae = 'vae'\n\
             defaults = {{ width = 256, height = 2048, steps = 1, cfg = 0, \
             sampler = 'heun', scheduler = 'simple' }}\n\
             [[model_sets]]\nid = 'two'\nname = 'Two'\n\
             diffusion_model = 'two.safetensors'\ntext_encoder = 'text'\nvae = 'vae'\n\
             defaults = {{ width = 784, height = 1024, steps = 100, cfg = 100, \
             sampler = 'euler', scheduler = 'simple' }}",
            folder.display()
        )
    }

    #[test]
    fn model_sets_are_loaded_in_order() {
        let folder = tempfile::tempdir().unwrap();
        let config_path = folder.path().join("studio.toml");
        fs::write(&config_path, model_sets_text(folder.path())).unwrap();

        let config = load(&config_path).unwrap();

        assert_eq!(config.samplers, ["euler", "heun"]);
        assert_eq!(config.schedulers, ["simple"]);
        let ids: Vec<&str> = config
            .model_sets
            .iter()
            .map(|set| set.id.as_str())
            .collect();
        assert_eq!(ids, ["one", "two"]);
        assert_eq!(config.model_sets[0].diffusion_model, "one.safetensors");
        assert_eq!(config.model_sets[0].defaults.height, 2048);
    }

    #[test]
    fn invalid_model_set_is_refused_with_its_id_and_the_problem() {
        let folder = tempfile::tempdir().unwrap();
        let config_path = folder.path().join("studio.toml");
        let text = model_sets_text(folder.path());
        let cases = [
            ("id = 'two'", "id = 'one'", "'one'", "more than once"),
            ("id = 'two'", "id = ''", "entry 2", "is empty"),
            ("name = 'One'", "name = ' '", "entry 1", "is empty"),
            ("width = 784", "width = 240", "'two'", "width is 240"),
            ("width = 784", "width = 776", "'two'", "multiple of 16"),
            ("height = 1024", "height = 2064", "'two'", "height is 2064"),
            ("steps = 1,", "steps = 0,", "'one'", "steps is 0"),
            ("steps = 100", "steps = 101", "'two'", "steps is 101"),
            ("cfg = 100", "cfg = 100.5", "'two'", "cfg is 100.5"),
            ("cfg = 0", "cfg = -0.1", "'one'", "cfg is -0.1"),
            ("cfg = 0", "cfg = nan", "'one'", "cfg is NaN"),
            ("sampler = 'heun'", "sampler = 'ddim'", "'one'", "samplers"),
            (
                "sampler = 'euler', scheduler = 'simple'",
                "sampler = 'euler', scheduler = 'beta'",
                "'two'",
                "schedulers",
            ),
        ];

        for (valid, invalid, set, problem) in cases {
            assert_eq!(text.matches(valid).count(), 1, "{valid}");
            fs::write(&config_path, text.replace(valid, invalid)).unwrap();
            let message = load(&config_path).unwrap_err().to_string();
            let path = config_path.display().to_string();
            for part in [set, problem, &path] {
                assert!(message.contains(part), "{invalid}: {message}");
            }
        }
    }

    #[test]
    fn sets_combine_when_text_encoder_and_vae_are_the_same() {
        let folder = tempfile::tempdir().unwrap();
        let config: Config = toml::from_str(&model_sets_text(folder.path())).unwrap();
        let [one, two] = &config.model_sets[..] else {
            panic!("{:?}", config.model_sets);
        };
        let other_encoder = ModelSet {
            text_encoder: "other".into(),
            ..two.clone()
        };
        let other_vae = ModelSet {
            vae: "other".into(),
            ..two.clone()
        };

        assert!(one.can_combine_with(two));
        assert!(one.can_combine_with(one));
        assert!(!one.can_combine_with(&other_encoder));
        assert!(!one.can_combine_with(&other_vae));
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
    fn ui_dir_is_resolved_and_must_hold_an_export() {
        let folder = tempfile::tempdir().unwrap();
        let config_path = folder.path().join("studio.toml");
        let exclude_dir = folder.path().display();
        let text = format!("ui_dir = 'ui/out'\nlora_exclude_dirs = ['{exclude_dir}']");
        fs::write(&config_path, text).unwrap();
        let ui_dir = folder.path().join("ui").join("out");

        let message = load(&config_path).unwrap_err().to_string();
        for part in ["ui_dir", "pnpm -F studio build", ui_dir.to_str().unwrap()] {
            assert!(message.contains(part), "{message}");
        }

        fs::create_dir_all(&ui_dir).unwrap();
        fs::write(ui_dir.join("index.html"), "").unwrap();
        assert_eq!(load(&config_path).unwrap().ui_dir, Some(ui_dir));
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
