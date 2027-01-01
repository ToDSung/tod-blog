use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::EngineCommand;

/// Tells Python which venv it runs in. The `python.exe` of a venv sets the same variable.
const LAUNCHER_VARIABLE: &str = "__PYVENV_LAUNCHER__";

/// The `python.exe` of a venv only starts the base interpreter as a child. Windows starts that child
/// outside of our job when it comes from the Microsoft Store, so start the base interpreter directly.
pub fn skip_launcher(command: &mut EngineCommand) -> io::Result<()> {
    let Some(base) = base_interpreter(&command.program)? else {
        return Ok(());
    };
    let launcher = std::mem::replace(&mut command.program, base);
    let variable = (LAUNCHER_VARIABLE.into(), launcher.into());
    command.environment.push(variable);
    Ok(())
}

/// Returns `None` when the program is not the Python of a venv.
fn base_interpreter(program: &Path) -> io::Result<Option<PathBuf>> {
    let venv_dir = program.parent().and_then(Path::parent);
    let (Some(venv_dir), Some(name)) = (venv_dir, base_name(program)) else {
        return Ok(None);
    };
    let config_path = venv_dir.join("pyvenv.cfg");
    let config = match fs::read_to_string(&config_path) {
        Ok(config) => config,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    for line in config.lines() {
        if let Some((key, value)) = line.split_once('=')
            && key.trim() == "home"
        {
            return Ok(Some(Path::new(value.trim()).join(name)));
        }
    }
    let message = format!("{} has no home line", config_path.display());
    Err(io::Error::new(io::ErrorKind::InvalidData, message))
}

/// A venv can also hold `python3.exe` and `python3.13.exe`, which `home` does not always have.
fn base_name(program: &Path) -> Option<&'static str> {
    let name = program.file_name()?.to_str()?.to_ascii_lowercase();
    if !name.ends_with(".exe") {
        return None;
    }
    if name.starts_with("pythonw") {
        return Some("pythonw.exe");
    }
    name.starts_with("python").then_some("python.exe")
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;
    use std::fs::File;

    use super::*;

    /// Returns the program and the environment that the server would use.
    fn start_from_venv(name: &str) -> (PathBuf, PathBuf, Vec<(OsString, OsString)>) {
        let folder = tempfile::tempdir().unwrap();
        let config = "home = X:\\base\nversion = 3.13.9\n";
        fs::write(folder.path().join("pyvenv.cfg"), config).unwrap();
        let program = folder.path().join("Scripts").join(name);
        let mut command = EngineCommand {
            program: program.clone(),
            arguments: Vec::new(),
            working_dir: folder.path().to_path_buf(),
            environment: Vec::new(),
            output: File::create(folder.path().join("engine.log")).unwrap(),
        };
        skip_launcher(&mut command).unwrap();
        (program, command.program, command.environment)
    }

    #[test]
    fn python_of_a_venv_is_replaced() {
        let cases = [
            ("python.exe", r"X:\base\python.exe"),
            ("Python3.13.exe", r"X:\base\python.exe"),
            ("pythonw.exe", r"X:\base\pythonw.exe"),
            ("pythonw3.exe", r"X:\base\pythonw.exe"),
        ];
        for (name, base) in cases {
            let (launcher, program, environment) = start_from_venv(name);
            assert_eq!(program, Path::new(base));
            assert_eq!(environment, [(LAUNCHER_VARIABLE.into(), launcher.into())]);
        }
    }

    #[test]
    fn other_programs_of_a_venv_start_unchanged() {
        let (original, program, environment) = start_from_venv("basalt.exe");
        assert_eq!(program, original);
        assert!(environment.is_empty());
    }
}
